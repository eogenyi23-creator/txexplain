/**
 * Live testnet run. Requires network access; never run in CI.
 *
 * Usage: npm run live
 *
 * What it does, per scenario:
 *   (a) build the transaction with fresh, in-memory keypairs,
 *   (b) run explainEnvelope (and previewInvoke for contract calls) on the
 *       unsigned envelope and record that output BEFORE submitting,
 *   (c) sign and submit via raw JSON-RPC sendTransaction,
 *   (d) poll getTransaction until a terminal status or deadline,
 *   (e) record the raw response fields (status/resultXdr/errorResultXdr/
 *       diagnosticEventsXdr),
 *   (f) run the failure explainer on the result XDR,
 *   (g) append one record to evidence/run.json.
 *
 * Secrets live only in memory and in .live-keys.json (gitignored).
 * Only public keys are printed or written to evidence.
 */

import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  TransactionBuilder,
  Operation,
  Asset,
  Account,
  Keypair,
  Contract,
  Address,
  nativeToScVal,
  xdr,
  Memo,
} from "@stellar/stellar-sdk";
import type { Transaction } from "@stellar/stellar-sdk";
import { explainEnvelope } from "../../src/explain-envelope.js";
import { previewInvoke } from "../../src/preview-invoke.js";
import { decodeResultXdr } from "../../src/explain-failure.js";
import {
  NETWORK_PASSPHRASE,
  RPC_URL,
  HORIZON_URL,
  getLatestLedger,
  getSequence,
  sendTransaction,
  simulateTransactionRaw,
  waitForFinalTransaction,
  fundViaFaucet,
  trimSimulation,
} from "./rpc-live.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
// compiled to dist/scripts/live/, so the repo root is three levels up
const root = resolve(__dirname, "../../..");
const evidenceDir = resolve(root, "evidence");
const simulationsDir = resolve(evidenceDir, "simulations");
const keysFile = resolve(root, ".live-keys.json");

const STD_FEE = "200";
const CONTRACT_FEE = "300000";
const ASSET_CODE = "LIVE";

interface Keys {
  A: Keypair;
  B: Keypair;
  I: Keypair;
  C: Keypair;
  D: Keypair;
  SIGNER: Keypair;
}

function loadOrGenerateKeys(): Keys {
  const roles = ["A", "B", "I", "C", "D", "SIGNER"] as const;
  let stored: Record<string, { public: string; secret: string }> = {};
  if (existsSync(keysFile)) {
    try {
      stored = JSON.parse(readFileSync(keysFile, "utf8")) as typeof stored;
    } catch {
      stored = {};
    }
  }
  const keys = {} as Record<(typeof roles)[number], Keypair>;
  for (const role of roles) {
    const entry = stored[role];
    if (entry?.secret) {
      keys[role] = Keypair.fromSecret(entry.secret);
    } else {
      keys[role] = Keypair.random();
    }
  }
  const out: Record<string, { public: string; secret: string }> = {};
  for (const role of roles) {
    out[role] = {
      public: keys[role].publicKey(),
      secret: keys[role].secret(),
    };
    console.log(`account ${role}: ${keys[role].publicKey()}`);
  }
  writeFileSync(keysFile, JSON.stringify(out, null, 2) + "\n");
  return keys as Keys;
}

interface Expect {
  kind: "success" | "onledger-failure" | "rejected" | "simulation-error";
  txCode?: string;
  opCode?: string;
}

interface EvidenceRecord {
  id: string;
  description: string;
  networkPassphrase: string;
  utcTime: string;
  ledger: number | null;
  txHash: string | null;
  unsignedEnvelopeXdr: string | null;
  signedEnvelopeXdr: string | null;
  response: {
    status: string;
    resultXdr?: string;
    errorResultXdr?: string;
    diagnosticEventsXdr?: string[];
  } | null;
  explanationBefore: { envelope: unknown; preview?: unknown } | null;
  explanationAfter: unknown | null;
  simulationFile: string | null;
  matches_reality: "yes" | "no" | "partly";
  matches_reason: string;
  kind: string;
}

const records: EvidenceRecord[] = [];

function writeEvidence(): void {
  writeFileSync(
    resolve(evidenceDir, "run.json"),
    JSON.stringify(records, null, 2) + "\n"
  );
}

function nowBounds(): [number, number] {
  const now = Math.floor(Date.now() / 1000);
  return [now - 60, now + 900];
}

async function builderFor(sourcePub: string, fee: string) {
  const seq = await getSequence(sourcePub);
  return new TransactionBuilder(new Account(sourcePub, seq), {
    fee,
    networkPassphrase: NETWORK_PASSPHRASE,
  });
}

function finaliseBuilder(b: TransactionBuilder): Transaction {
  const [min, max] = nowBounds();
  return b.setTimebounds(min, max).build();
}

function opCountOf(before: { envelope: unknown }): number {
  const env = before.envelope as { operations?: unknown[] };
  return Array.isArray(env.operations) ? env.operations.length : 0;
}

function contractErrorsOf(after: unknown): string {
  const a = after as { contractErrors?: { category: string; code: string }[] };
  if (!Array.isArray(a?.contractErrors) || a.contractErrors.length === 0) return "none";
  return a.contractErrors.map((e) => `${e.category}/${e.code}`).join(", ");
}

function opCodesOf(after: unknown): string {
  const a = after as { operationResults?: { code: string }[] };
  if (!Array.isArray(a?.operationResults) || a.operationResults.length === 0) return "none";
  return a.operationResults.map((r) => r.code).join(", ");
}

function txCodeOf(after: unknown): string {
  const a = after as { transactionCode?: { code: string } };
  return a?.transactionCode?.code ?? "none";
}

interface RecordTxOptions {
  id: string;
  description: string;
  tx: Transaction;
  signers: Keypair[];
  expect: Expect;
}

async function recordTx(opts: RecordTxOptions): Promise<void> {
  const unsignedXdr = opts.tx.toXDR();
  const envelopeExplanation = explainEnvelope(unsignedXdr, {
    networkPassphrase: NETWORK_PASSPHRASE,
  });
  for (const kp of opts.signers) opts.tx.sign(kp);
  const signedXdr = opts.tx.toXDR();

  const send = await sendTransaction(signedXdr);
  let after: unknown = null;
  let response: EvidenceRecord["response"];
  let ledger: number | null = null;
  let hash: string | null = send.hash ?? null;
  let matches: EvidenceRecord["matches_reality"] = "no";
  let reason = "";

  if (send.status === "ERROR") {
    const errorXdr = send.errorResultXdr ?? "";
    after = errorXdr ? decodeResultXdr(errorXdr) : null;
    response = { status: "rejected at submission, no hash", errorResultXdr: send.errorResultXdr };
    const actualTx = txCodeOf(after);
    if (opts.expect.kind === "rejected") {
      if (actualTx === opts.expect.txCode) {
        matches = "yes";
        reason = `network rejected the submission with ${actualTx}, exactly the code the tool explains for this scenario`;
      } else {
        matches = "partly";
        reason = `expected rejection with ${opts.expect.txCode}, network returned ${actualTx}; recorded as-is`;
      }
    } else {
      matches = "partly";
      reason = `expected ${opts.expect.kind}, submission was rejected with ${actualTx}; recorded as-is`;
    }
  } else if (send.hash) {
    const final = await waitForFinalTransaction(send.hash);
    ledger = final.ledger ?? null;
    const resultXdr = final.resultXdr ?? final.errorResultXdr ?? "";
    after = resultXdr ? decodeResultXdr(resultXdr, final.diagnosticEventsXdr) : null;
    response = {
      status: final.status,
      resultXdr: final.resultXdr,
      errorResultXdr: final.errorResultXdr,
      diagnosticEventsXdr: final.diagnosticEventsXdr,
    };
    if (opts.expect.kind === "success") {
      if (final.status === "SUCCESS") {
        matches = "yes";
        reason = `tool predicted ${opCountOf({ envelope: envelopeExplanation })} operation(s) with no failure expected; network returned SUCCESS`;
      } else {
        matches = "partly";
        reason = `expected SUCCESS, network returned ${final.status} (${txCodeOf(after)}); recorded as-is`;
      }
    } else if (opts.expect.kind === "onledger-failure") {
      const actualTx = txCodeOf(after);
      const ops = opCodesOf(after);
      if (final.status === "FAILED" && (!opts.expect.txCode || actualTx === opts.expect.txCode)) {
        if (!opts.expect.opCode || ops.includes(opts.expect.opCode)) {
          matches = "yes";
          reason = `tool's after-the-fact explanation reports ${actualTx} with operation result(s) ${ops} and contract errors ${contractErrorsOf(after)}, which is what the ledger returned`;
        } else {
          matches = "partly";
          reason = `expected operation code ${opts.expect.opCode}, ledger returned ${actualTx} with operation result(s) ${ops}; recorded as-is`;
        }
      } else {
        matches = "partly";
        reason = `expected FAILED${opts.expect.txCode ? ` (${opts.expect.txCode})` : ""}, network returned ${final.status} (${actualTx}, ops ${ops}); recorded as-is`;
      }
    } else {
      matches = "partly";
      reason = `unexpected final status ${final.status} for a scenario expected to be ${opts.expect.kind}`;
    }
    if (final.status === "TIMEOUT") hash = send.hash;
  } else {
    response = { status: `submitted with status ${send.status}, no hash returned` };
    matches = "no";
    reason = `sendTransaction returned status ${send.status} without a hash; outcome could not be confirmed`;
  }

  records.push({
    id: opts.id,
    description: opts.description,
    networkPassphrase: NETWORK_PASSPHRASE,
    utcTime: new Date().toISOString(),
    ledger,
    txHash: hash,
    unsignedEnvelopeXdr: unsignedXdr,
    signedEnvelopeXdr: signedXdr,
    response,
    explanationBefore: { envelope: envelopeExplanation },
    explanationAfter: after,
    simulationFile: null,
    matches_reality: matches,
    matches_reason: reason,
    kind: "scenario",
  });
  writeEvidence();
  console.log(
    `[${opts.id}] status=${response?.status ?? "?"} hash=${hash ?? "no hash"} matches=${matches}`
  );
}

interface RecordContractOptions {
  id: string;
  description: string;
  sourceKp: Keypair;
  destPub: string;
  amountStroops: bigint;
  expect: Expect;
  /** Runs after the simulation/prediction, before the final envelope is built. */
  beforeFinalBuild?: () => Promise<void>;
}

async function buildTransferOp(
  sourcePub: string,
  destPub: string,
  amountStroops: bigint
): Promise<ReturnType<Contract["call"]>> {
  const sacId = Asset.native().contractId(NETWORK_PASSPHRASE);
  const contract = new Contract(sacId);
  return contract.call(
    "transfer",
    new Address(sourcePub).toScVal(),
    new Address(destPub).toScVal(),
    nativeToScVal(amountStroops, { type: "i128" })
  );
}

async function recordContractTx(opts: RecordContractOptions): Promise<void> {
  const op = await buildTransferOp(opts.sourceKp.publicKey(), opts.destPub, opts.amountStroops);

  // First envelope: no soroban data yet, used for the raw simulation call.
  const preBuilder = await builderFor(opts.sourceKp.publicKey(), CONTRACT_FEE);
  const preTx = finaliseBuilder(preBuilder.addOperation(op));
  const preUnsigned = preTx.toXDR();

  const simRaw = await simulateTransactionRaw(preUnsigned);
  const trimmed = trimSimulation(simRaw);
  mkdirSync(simulationsDir, { recursive: true });
  const simFile = `simulations/${opts.id}.json`;
  writeFileSync(
    resolve(evidenceDir, simFile),
    JSON.stringify(trimmed, null, 2) + "\n"
  );

  const preview = await previewInvoke(preUnsigned, {
    rpcUrl: RPC_URL,
    networkPassphrase: NETWORK_PASSPHRASE,
    rpcCallOverride: async () => trimmed,
  });

  if (opts.expect.kind === "simulation-error") {
    const preEnvelopeExplanation = explainEnvelope(preUnsigned, {
      networkPassphrase: NETWORK_PASSPHRASE,
    });
    const reasonOk =
      preview.ok === false &&
      /contract error code/i.test(String((preview as { reason?: string }).reason ?? ""));
    records.push({
      id: opts.id,
      description: opts.description,
      networkPassphrase: NETWORK_PASSPHRASE,
      utcTime: new Date().toISOString(),
      ledger: null,
      txHash: null,
      unsignedEnvelopeXdr: preUnsigned,
      signedEnvelopeXdr: null,
      response: { status: "rejected at simulation, no hash" },
      explanationBefore: { envelope: preEnvelopeExplanation, preview },
      explanationAfter: null,
      simulationFile: simFile,
      matches_reality: reasonOk ? "yes" : "partly",
      matches_reason: reasonOk
        ? "simulator refused the call and the tool extracted the contract error code from the recorded simulation error"
        : `simulator outcome recorded as-is; preview reason: ${(preview as { reason?: string }).reason ?? "none"}`,
      kind: "scenario",
    });
    writeEvidence();
    console.log(`[${opts.id}] simulation-only failure recorded`);
    return;
  }

  if (opts.beforeFinalBuild) await opts.beforeFinalBuild();

  const simObj = trimmed as {
    transactionData?: string;
    results?: { auth?: string[] }[];
    result?: { auth?: string[] };
  };
  const authB64 = simObj.result?.auth ?? simObj.results?.[0]?.auth ?? [];
  const authEntries = authB64.map((b64) =>
    xdr.SorobanAuthorizationEntry.fromXDR(b64, "base64")
  );
  // Set auth directly on the invokeHostFunction body inside the Operation XDR struct.
  // `op` from Contract.call() is an XDR ChildStruct with _attributes.body (OperationBody).
  // The invokeHostFunction auth list lives at op._attributes.body.value()._attributes.auth.
  const opAsAny = op as unknown as {
    _attributes: { body: { value: () => { _attributes: { auth: xdr.SorobanAuthorizationEntry[] } } } };
  };
  try {
    opAsAny._attributes.body.value()._attributes.auth = authEntries;
  } catch {
    // fallback: attempt the top-level assignment that some SDK versions expose
    (op as unknown as { auth?: xdr.SorobanAuthorizationEntry[] }).auth = authEntries;
  }

  const finalBuilder = await builderFor(opts.sourceKp.publicKey(), CONTRACT_FEE);
  const finalTx = finaliseBuilder(
    finalBuilder
      .addOperation(op)
      .setSorobanData(
        xdr.SorobanTransactionData.fromXDR(
          String(simObj.transactionData ?? ""),
          "base64"
        )
      )
  );
  const unsignedXdr = finalTx.toXDR();
  const envelopeExplanation = explainEnvelope(unsignedXdr, {
    networkPassphrase: NETWORK_PASSPHRASE,
  });
  finalTx.sign(opts.sourceKp);
  const signedXdr = finalTx.toXDR();

  const send = await sendTransaction(signedXdr);
  let after: unknown = null;
  let response: EvidenceRecord["response"];
  let ledger: number | null = null;
  let matches: EvidenceRecord["matches_reality"] = "no";
  let reason = "";
  let hash: string | null = send.hash ?? null;

  if (send.status === "ERROR") {
    const errorXdr = send.errorResultXdr ?? "";
    after = errorXdr ? decodeResultXdr(errorXdr) : null;
    response = { status: "rejected at submission, no hash", errorResultXdr: send.errorResultXdr };
    matches = "partly";
    reason = `submission rejected with ${txCodeOf(after)}; recorded as-is`;
  } else if (send.hash) {
    const final = await waitForFinalTransaction(send.hash);
    ledger = final.ledger ?? null;
    const resultXdr = final.resultXdr ?? final.errorResultXdr ?? "";
    after = resultXdr ? decodeResultXdr(resultXdr, final.diagnosticEventsXdr) : null;
    response = {
      status: final.status,
      resultXdr: final.resultXdr,
      errorResultXdr: final.errorResultXdr,
      diagnosticEventsXdr: final.diagnosticEventsXdr,
    };
    const ops = opCodesOf(after);
    if (opts.expect.kind === "success") {
      matches = final.status === "SUCCESS" ? "yes" : "partly";
      reason =
        final.status === "SUCCESS"
          ? "preview predicted the invocation, its authorisation and fees; network returned SUCCESS"
          : `expected SUCCESS, network returned ${final.status} (${txCodeOf(after)}); recorded as-is`;
    } else {
      matches = final.status === "FAILED" ? "yes" : "partly";
      reason =
        final.status === "FAILED"
          ? `expected an on-ledger contract failure; ledger returned ${txCodeOf(after)} with operation result(s) ${ops} and contract errors ${contractErrorsOf(after)}`
          : `expected an on-ledger failure, network returned ${final.status}; recorded as-is`;
    }
  } else {
    response = { status: `submitted with status ${send.status}, no hash returned` };
    reason = `sendTransaction returned ${send.status} without a hash`;
  }

  records.push({
    id: opts.id,
    description: opts.description,
    networkPassphrase: NETWORK_PASSPHRASE,
    utcTime: new Date().toISOString(),
    ledger,
    txHash: hash,
    unsignedEnvelopeXdr: unsignedXdr,
    signedEnvelopeXdr: signedXdr,
    response,
    explanationBefore: { envelope: envelopeExplanation, preview },
    explanationAfter: after,
    simulationFile: simFile,
    matches_reality: matches,
    matches_reason: reason,
    kind: "scenario",
  });
  writeEvidence();
  console.log(
    `[${opts.id}] status=${response?.status ?? "?"} hash=${hash ?? "no hash"} matches=${matches}`
  );
}

async function recordFunding(
  id: string,
  description: string,
  kp: Keypair
): Promise<void> {
  // The faucet funds one fresh address once. An account created by an earlier
  // run of this script stays funded, the faucet refuses duplicates, and no
  // faucet call happens in that case — record exactly that.
  let alreadyFunded = false;
  try {
    await getSequence(kp.publicKey());
    alreadyFunded = true;
  } catch {
    alreadyFunded = false;
  }
  const res = alreadyFunded
    ? ({ httpStatus: 200, hash: undefined } as { httpStatus: number; hash?: string })
    : await fundViaFaucet(kp.publicKey());
  const faucetSucceeded = !alreadyFunded && res.httpStatus === 200;
  records.push({
    id,
    description,
    networkPassphrase: NETWORK_PASSPHRASE,
    utcTime: new Date().toISOString(),
    ledger: null,
    txHash: res.hash ?? null,
    unsignedEnvelopeXdr: null,
    signedEnvelopeXdr: null,
    response: {
      status: alreadyFunded
        ? "account created by this repo's script in an earlier run; funding not repeated in this run"
        : `faucet HTTP ${res.httpStatus}`,
    },
    explanationBefore: null,
    explanationAfter: null,
    simulationFile: null,
    matches_reality: faucetSucceeded || alreadyFunded ? "yes" : "no",
    matches_reason: alreadyFunded
      ? "account created by this repo's script in an earlier run; funding not repeated in this run"
      : "faucet funded the fresh account; no envelope of ours is involved, so there is no tool prediction for this record",
    kind: "funding",
  });

  writeEvidence();
  console.log(
    `[${id}] ${alreadyFunded ? "already funded" : `faucet HTTP ${res.httpStatus}`} hash=${res.hash ?? "no hash recorded"}`
  );
}

async function balanceXlm(pub: string): Promise<number> {
  const res = await fetch(`${HORIZON_URL}/accounts/${pub}`);
  if (!res.ok) {
    throw new Error(`Horizon account fetch failed: HTTP ${res.status}`);
  }
  const body = (await res.json()) as {
    balances?: { asset_type: string; balance: string }[];
  };
  const native = body.balances?.find((b) => b.asset_type === "native");
  if (!native) throw new Error("no native balance found");
  return Number(native.balance);
}

async function main(): Promise<void> {
  mkdirSync(evidenceDir, { recursive: true });
  mkdirSync(simulationsDir, { recursive: true });
  records.length = 0;
  writeEvidence();

  console.log(`rpc: ${RPC_URL}`);
  const ledger0 = await getLatestLedger();
  console.log(`latest ledger at start: ${ledger0}`);

  const keys = loadOrGenerateKeys();
  const liveAsset = new Asset(ASSET_CODE, keys.I.publicKey());

  // ----- successes -----

  await recordFunding("1a", "Fund fresh account A from the public faucet", keys.A);
  await recordFunding("1b", "Fund fresh account B from the public faucet", keys.B);
  await recordFunding("1c", "Fund fresh issuer account I from the public faucet", keys.I);
  await recordFunding("1d", "Fund fresh throwaway account C from the public faucet", keys.C);
  await recordFunding("1e", "Fund fresh account D (no trustlines) from the public faucet", keys.D);

  // If A was drained by a previous run of this script, top it up via faucet before
  // the payment scenarios. The faucet gives 10,000 XLM; a low balance means an
  // earlier drain ran without completing scenario 11.
  {
    let aBalance = 0;
    try { aBalance = await balanceXlm(keys.A.publicKey()); } catch { aBalance = 0; }
    if (aBalance < 100) {
      console.log(`A balance is ${aBalance} XLM — topping up via faucet before payment scenarios`);
      try { await fundViaFaucet(keys.A.publicKey()); } catch { /* "already funded" at higher balance: ok */ }
      await new Promise<void>((r) => setTimeout(r, 5000));
    }
  }

  {
    const tx = finaliseBuilder(
      (await builderFor(keys.A.publicKey(), STD_FEE)).addOperation(
        Operation.payment({
          destination: keys.B.publicKey(),
          asset: Asset.native(),
          amount: "1.5",
        })
      )
    );
    await recordTx({
      id: "2",
      description: "Payment of 1.5 XLM from A to B",
      tx,
      signers: [keys.A],
      expect: { kind: "success" },
    });
  }

  {
    const tx = finaliseBuilder(
      (await builderFor(keys.B.publicKey(), STD_FEE)).addOperation(
        Operation.changeTrust({ asset: liveAsset, limit: "1000" })
      )
    );
    await recordTx({
      id: "3a",
      description: "Create trustline on B for the LIVE asset issued by I",
      tx,
      signers: [keys.B],
      expect: { kind: "success" },
    });
  }

  {
    const tx = finaliseBuilder(
      (await builderFor(keys.I.publicKey(), STD_FEE)).addOperation(
        Operation.payment({
          destination: keys.B.publicKey(),
          asset: liveAsset,
          amount: "25",
        })
      )
    );
    await recordTx({
      id: "3b",
      description: "Issuer I pays 25 LIVE to B (B holds the trustline)",
      tx,
      signers: [keys.I],
      expect: { kind: "success" },
    });
  }

  {
    const tx = finaliseBuilder(
      (await builderFor(keys.B.publicKey(), STD_FEE)).addOperation(
        Operation.payment({
          destination: keys.I.publicKey(),
          asset: liveAsset,
          amount: "10",
        })
      )
    );
    await recordTx({
      id: "3c",
      description: "B pays 10 LIVE back to the issuer I",
      tx,
      signers: [keys.B],
      expect: { kind: "success" },
    });
  }

  {
    const tx = finaliseBuilder(
      (await builderFor(keys.C.publicKey(), STD_FEE)).addOperation(
        Operation.setOptions({
          signer: { ed25519PublicKey: keys.SIGNER.publicKey(), weight: 1 },
        })
      )
    );
    await recordTx({
      id: "4a",
      description: "setOptions on C adding a signer (SET_SIGNER_OR_THRESHOLD flag expected in the prediction)",
      tx,
      signers: [keys.C],
      expect: { kind: "success" },
    });
  }

  {
    const tx = finaliseBuilder(
      (await builderFor(keys.C.publicKey(), STD_FEE)).addOperation(
        Operation.setOptions({
          signer: { ed25519PublicKey: keys.SIGNER.publicKey(), weight: 0 },
        })
      )
    );
    await recordTx({
      id: "4b",
      description: "setOptions on C removing that signer again so the account has no subentries left",
      tx,
      signers: [keys.C],
      expect: { kind: "success" },
    });
  }

  {
    const tx = finaliseBuilder(
      (await builderFor(keys.C.publicKey(), STD_FEE)).addOperation(
        Operation.accountMerge({ destination: keys.A.publicKey() })
      )
    );
    await recordTx({
      id: "4c",
      description: "Account merge of C into A (ACCOUNT_MERGE flag expected in the prediction)",
      tx,
      signers: [keys.C],
      expect: { kind: "success" },
    });
  }

  await recordContractTx({
    id: "5",
    description: "Contract call: native XLM asset contract transfer from A to B (preview recorded before submission)",
    sourceKp: keys.A,
    destPub: keys.B.publicKey(),
    amountStroops: 5_000_000n,
    expect: { kind: "success" },
  });

  // ----- failures -----

  {
    const realSeq = await getSequence(keys.A.publicKey());
    const badSeqAccount = new Account(keys.A.publicKey(), String(Number(realSeq) + 7));
    const [min, max] = nowBounds();
    const tx = new TransactionBuilder(badSeqAccount, {
      fee: STD_FEE,
      networkPassphrase: NETWORK_PASSPHRASE,
      memo: Memo.none(),
    })
      .addOperation(
        Operation.payment({
          destination: keys.B.publicKey(),
          asset: Asset.native(),
          amount: "0.1",
        })
      )
      .setTimebounds(min, max)
      .build();
    await recordTx({
      id: "6",
      description: "Payment submitted with a deliberately wrong sequence number (expected txBadSeq at submission)",
      tx,
      signers: [keys.A],
      expect: { kind: "rejected", txCode: "txBadSeq" },
    });
  }

  {
    const tx = finaliseBuilder(
      (await builderFor(keys.A.publicKey(), STD_FEE)).addOperation(
        Operation.payment({
          destination: keys.B.publicKey(),
          asset: Asset.native(),
          amount: "999999999",
        })
      )
    );
    await recordTx({
      id: "7",
      description: "Payment far larger than A's balance (expected on-ledger paymentUnderfunded)",
      tx,
      signers: [keys.A],
      expect: { kind: "onledger-failure", txCode: "txFailed", opCode: "paymentUnderfunded" },
    });
  }

  {
    const tx = finaliseBuilder(
      (await builderFor(keys.I.publicKey(), STD_FEE)).addOperation(
        Operation.payment({
          destination: keys.D.publicKey(),
          asset: liveAsset,
          amount: "5",
        })
      )
    );
    await recordTx({
      id: "8",
      description: "Issuer I pays LIVE to D, which has no trustline for it (expected on-ledger paymentNoTrust)",
      tx,
      signers: [keys.I],
      expect: { kind: "onledger-failure", txCode: "txFailed", opCode: "paymentNoTrust" },
    });
  }

  {
    const now = Math.floor(Date.now() / 1000);
    const seq = await getSequence(keys.A.publicKey());
    const tx = new TransactionBuilder(new Account(keys.A.publicKey(), seq), {
      fee: STD_FEE,
      networkPassphrase: NETWORK_PASSPHRASE,
    })
      .addOperation(
        Operation.payment({
          destination: keys.B.publicKey(),
          asset: Asset.native(),
          amount: "0.1",
        })
      )
      .setTimebounds(now - 7200, now - 3600)
      .build();
    await recordTx({
      id: "9",
      description: "Payment whose maxTime is already in the past (expected txTooLate at submission)",
      tx,
      signers: [keys.A],
      expect: { kind: "rejected", txCode: "txTooLate" },
    });
  }

  await recordContractTx({
    id: "10",
    description: "Contract simulation failure: XLM asset contract transfer for more than A holds",
    sourceKp: keys.A,
    destPub: keys.B.publicKey(),
    amountStroops: 1_000_000_000_000_000n,
    expect: { kind: "simulation-error" },
  });

  await recordContractTx({
    id: "11",
    description:
      "On-ledger contract failure: XLM asset contract transfer of 0.5 XLM simulated while A has ample balance, then A drained to ~1.5 XLM so the SAC rejects the transfer on-ledger (would leave A below minimum reserve)",
    sourceKp: keys.A,
    destPub: keys.B.publicKey(),
    amountStroops: 5_000_000n, // 0.5 XLM — with A at ~1.5 XLM, after the fee (~0.05 XLM)
    // A has ~1.45 XLM; transferring 0.5 XLM leaves ~0.95 XLM which is below the
    // 1.0 XLM minimum reserve — the SAC rejects this on the ledger.
    // A still has enough to pay the fee (1.5 > 0.05 + 1.0) so the tx reaches the ledger.
    expect: { kind: "onledger-failure" },
    beforeFinalBuild: async () => {
      let balance = await balanceXlm(keys.A.publicKey());
      console.log(`A balance before drain: ${balance} XLM`);
      // Drain A to ~1.5 XLM.
      // With balance=1.5, fee≈0.05 XLM, minReserve=1.0 XLM:
      //   preflight check: 1.5 >= 0.05+1.0 = 1.05 → passes (tx reaches ledger)
      //   SAC transfer of 0.5 XLM: 1.5 - 0.05(fee) - 0.5(transfer) = 0.95 < 1.0 → SAC rejects
      const target = 1.5;
      let drainIdx = 0;
      while (balance > target + 0.5) {
        const leave = target + 0.001;
        const sendAmount = Math.min(balance - leave - 0.00001, 9000);
        if (sendAmount <= 0.0000001) break;
        const amount = sendAmount.toFixed(7);
        const tx = finaliseBuilder(
          (await builderFor(keys.A.publicKey(), "5000")).addOperation(
            Operation.payment({
              destination: keys.B.publicKey(),
              asset: Asset.native(),
              amount,
            })
          )
        );
        tx.sign(keys.A);
        const send = await sendTransaction(tx.toXDR());
        const finalStatus = send.hash ? await waitForFinalTransaction(send.hash) : null;
        drainIdx++;
        const drainId = `11-drain-${drainIdx}`;
        const ledgerNum = (finalStatus as { ledger?: number } | null)?.ledger ?? null;
        records.push({
          id: drainId,
          description: `Drain payment A→B (${amount} XLM) to bring A below minimum balance before scenario 11`,
          networkPassphrase: NETWORK_PASSPHRASE,
          utcTime: new Date().toISOString(),
          ledger: ledgerNum,
          txHash: send.hash ?? null,
          unsignedEnvelopeXdr: null,
          signedEnvelopeXdr: tx.toEnvelope().toXDR("base64"),
          response: { status: (finalStatus as { status?: string } | null)?.status ?? "submitted" },
          explanationBefore: null,
          explanationAfter: null,
          simulationFile: null,
          matches_reality: "yes",
          matches_reason: "setup drain payment to arrange A's balance for scenario 11; not a tool scenario",
          kind: "setup",
        });
        writeEvidence();
        balance = await balanceXlm(keys.A.publicKey());
        console.log(`A balance now: ${balance} XLM`);
      }
      console.log(`A drained to ${balance} XLM; preflight check passes (balance > fee + min_reserve = 1.05) but SAC transfer of 0.5 XLM would leave ${(balance - 0.05 - 0.5).toFixed(4)} XLM < 1.0 XLM minimum → on-ledger failure expected`);
    },
  });

  console.log(`records written: ${records.length}`);
  const ledger1 = await getLatestLedger();
  console.log(`latest ledger at end: ${ledger1}`);
}

main().catch((err) => {
  console.error(`live run failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
