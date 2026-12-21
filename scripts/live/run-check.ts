/**
 * Live check-command proof: runs `checkEnvelope` against the real Stellar
 * testnet for each finding code, then submits the transaction and records
 * whether the check's prediction matched what the network did.
 *
 * Usage:  npm run live:check
 *
 * Keys are created in an earlier run and cached in .live-check-keys.json
 * (gitignored), then reused on every later run: account and trustline balances
 * therefore reflect payments made in earlier runs. Each scenario reads the
 * state it needs from the ledger just before building its transaction,
 * derives the payment amount from that state (e.g. trustline balance + 1 CHKT,
 * spendable balance + 1 XLM), asserts the scenario's premise still holds, and
 * states the numbers it read in the stored description, so descriptions
 * cannot go stale.
 *
 * Secret keys are never printed and never written to any evidence file.
 *
 * Output:
 *   evidence/check-run.json — one record per scenario
 *   docs/check-run.md       — human-readable results table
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
  Networks,
  xdr,
} from "@stellar/stellar-sdk";
import type { Transaction } from "@stellar/stellar-sdk";
import {
  checkEnvelope,
  accountLedgerKey,
  trustlineLedgerKey,
  DEFAULT_BASE_RESERVE_STROOPS,
} from "../../src/check.js";
import { decodeResultXdr } from "../../src/explain-failure.js";
import { rpcCall } from "../../src/rpc.js";
import {
  NETWORK_PASSPHRASE,
  RPC_URL,
  getLatestLedger,
  getSequence,
  sendTransaction,
  waitForFinalTransaction,
  fundViaFaucet,
} from "./rpc-live.js";
import type { CheckFinding, CheckResult } from "../../src/check.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const root = resolve(__dirname, "../../..");
const evidenceDir = resolve(root, "evidence");
const keysFile = resolve(root, ".live-check-keys.json");

// ---- key management ---------------------------------------------------------

interface KeyStore {
  SRC: { public: string; secret: string };
  DST: { public: string; secret: string };
  ISS: { public: string; secret: string };
}

function loadOrGenerateKeys(): {
  src: Keypair;
  dst: Keypair;
  iss: Keypair;
} {
  let stored: Partial<KeyStore> = {};
  if (existsSync(keysFile)) {
    try {
      stored = JSON.parse(readFileSync(keysFile, "utf8")) as Partial<KeyStore>;
    } catch {
      stored = {};
    }
  }
  const src = stored.SRC?.secret
    ? Keypair.fromSecret(stored.SRC.secret)
    : Keypair.random();
  const dst = stored.DST?.secret
    ? Keypair.fromSecret(stored.DST.secret)
    : Keypair.random();
  const iss = stored.ISS?.secret
    ? Keypair.fromSecret(stored.ISS.secret)
    : Keypair.random();

  // Write back (secrets stay in this file only, never in evidence)
  const out: KeyStore = {
    SRC: { public: src.publicKey(), secret: src.secret() },
    DST: { public: dst.publicKey(), secret: dst.secret() },
    ISS: { public: iss.publicKey(), secret: iss.secret() },
  };
  writeFileSync(keysFile, JSON.stringify(out, null, 2) + "\n");

  // Print only public keys
  console.log(`SRC: ${src.publicKey()}`);
  console.log(`DST: ${dst.publicKey()}`);
  console.log(`ISS: ${iss.publicKey()}`);
  return { src, dst, iss };
}

// ---- helpers ----------------------------------------------------------------

async function builderFor(pub: string, fee = "200"): Promise<TransactionBuilder> {
  const seq = await getSequence(pub);
  return new TransactionBuilder(new Account(pub, seq), {
    fee,
    networkPassphrase: NETWORK_PASSPHRASE,
  });
}

function withTimebounds(b: TransactionBuilder, minTime = 0, maxTime = 0): Transaction {
  if (maxTime === 0) {
    // open-ended: expire far in the future
    return b.setTimeout(600).build();
  }
  return b.setTimebounds(minTime, maxTime).build();
}

// ---- ledger state reads (numbers come from the ledger, never from a constant)

const FEE_STROOPS = 200n; // matches builderFor's default fee
const STROOPS_PER_UNIT = 10_000_000n; // 1 XLM / 1 CHKT = 10^7 stroops

/** Reads the raw entry XDRs for the given ledger keys, keyed by ledger key. */
async function fetchEntries(keys: string[]): Promise<Map<string, string>> {
  const res = (await rpcCall(RPC_URL, "getLedgerEntries", { keys })) as {
    entries?: { key?: string; xdr?: string; data?: string }[];
  };
  const out = new Map<string, string>();
  for (const e of res.entries ?? []) {
    const payload = e.xdr ?? e.data;
    if (typeof e.key === "string" && typeof payload === "string") {
      out.set(e.key, payload);
    }
  }
  return out;
}

function requireEntry(id: string, key: string, map: Map<string, string>): string {
  const entry = map.get(key);
  if (!entry) {
    throw new Error(
      `scenario ${id}: premise does not hold — no ledger entry for key ${key}; refusing to submit`
    );
  }
  return entry;
}

function decodeAccountEntry(entryXdr: string): {
  sequence: string;
  balanceStroops: bigint;
  numSubEntries: number;
} {
  const a = xdr.LedgerEntryData.fromXDR(entryXdr, "base64").account();
  return {
    sequence: a.seqNum().toString(),
    balanceStroops: BigInt(a.balance().toString()),
    numSubEntries: Number(a.numSubEntries()),
  };
}

function decodeTrustlineEntry(entryXdr: string): { balanceStroops: bigint } {
  const t = xdr.LedgerEntryData.fromXDR(entryXdr, "base64").trustLine();
  return { balanceStroops: BigInt(t.balance().toString()) };
}

/** Mirrors the spendable calculation in src/check.ts (native underfunding). */
function spendableStroops(acct: {
  balanceStroops: bigint;
  numSubEntries: number;
}): bigint {
  const minimumBalance =
    BigInt(DEFAULT_BASE_RESERVE_STROOPS) * (2n + BigInt(acct.numSubEntries));
  return acct.balanceStroops - minimumBalance - FEE_STROOPS;
}

/** Formats a stroops BigInt as whole units with up to 7 decimals, trimmed. */
function unitsFromStroops(stroops: bigint): string {
  const whole = stroops / STROOPS_PER_UNIT;
  const frac = (stroops % STROOPS_PER_UNIT).toString().padStart(7, "0");
  return frac.replace(/0+$/, "") === ""
    ? whole.toString()
    : `${whole}.${frac.replace(/0+$/, "")}`;
}

function stroopsFromWholeUnits(units: bigint): bigint {
  return units * STROOPS_PER_UNIT;
}

/** Stops the run with a clear message when a scenario's premise no longer holds. */
function premise(id: string, message: string, holds: boolean): void {
  if (!holds) {
    throw new Error(
      `scenario ${id}: premise does not hold — ${message}; refusing to submit`
    );
  }
}

async function readAccountState(id: string, pub: string) {
  const key = accountLedgerKey(pub);
  const entries = await fetchEntries([key]);
  const entry = requireEntry(id, key, entries);
  const acct = decodeAccountEntry(entry);
  return { ...acct, spendable: spendableStroops(acct) };
}

async function readTrustlineState(id: string, pub: string, asset: Asset) {
  const key = trustlineLedgerKey(pub, asset);
  const entries = await fetchEntries([key]);
  const entry = requireEntry(id, key, entries);
  return decodeTrustlineEntry(entry);
}

// ---- record type ------------------------------------------------------------

interface CheckRecord {
  id: string;
  expectedFinding: string;
  description: string;
  networkPassphrase: string;
  utcTime: string;
  ledger: number | null;
  txHash: string | null;
  signedEnvelopeXdr: string;
  checkOutput: CheckResult;
  /** Raw RPC calls made by checkEnvelope, for offline replay. */
  rpcLog: Array<{ method: string; params: unknown; result: unknown }>;
  networkResponse: {
    status: string;
    resultXdr: string | null;
    errorResultXdr: string | null;
    /** Decoded transaction result code when status is REJECTED_AT_SUBMISSION. */
    errorResultCode: string | null;
    diagnosticEventsXdr: string[] | null;
    getTransactionRaw: unknown;
  };
  prediction: "right" | "wrong" | "partial";
  predictionReason: string;
}

const records: CheckRecord[] = [];

function writeEvidence(): void {
  writeFileSync(
    resolve(evidenceDir, "check-run.json"),
    JSON.stringify(records, null, 2) + "\n"
  );
}

// ---- fund & setup -----------------------------------------------------------

async function ensureFunded(pub: string, label: string): Promise<void> {
  try {
    await getSequence(pub);
    console.log(`${label} already funded`);
    return;
  } catch {
    // not funded
  }
  console.log(`funding ${label} via faucet…`);
  const res = await fundViaFaucet(pub);
  console.log(`${label} faucet → HTTP ${res.httpStatus} hash=${res.hash ?? "none"}`);
  // Wait a beat for the ledger to close
  await new Promise((r) => setTimeout(r, 5000));
}

// ---- run one scenario -------------------------------------------------------

async function runScenario(opts: {
  id: string;
  expectedFinding: string;
  description: string;
  tx: Transaction;
  signer: Keypair;
  submitExpected: boolean; // false for time-bounds-expired (network will reject immediately)
}): Promise<void> {
  const { id, expectedFinding, description, tx, signer } = opts;
  console.log(`\n=== ${id}: ${description} ===`);

  tx.sign(signer);
  const signedXdr = tx.toEnvelope().toXDR("base64");

  // Intercept RPC calls to record ledger entry responses for offline replay.
  // Strip fields that are not needed for replay (headerXdr, metadataXdr) so
  // the stored JSON stays small and does not contain large XDR blobs that
  // would produce false-positive matches in the secret-key scan.
  const rpcLog: Array<{ method: string; params: unknown; result: unknown }> = [];
  const interceptingRpc = async (
    url: string,
    method: string,
    params: unknown
  ): Promise<unknown> => {
    const result = await rpcCall(url, method, params);
    // For offline replay we only need closeTime (and sequence) from
    // getLatestLedger; drop headerXdr and metadataXdr.
    let stored: unknown = result;
    if (method === "getLatestLedger" && result !== null && typeof result === "object") {
      const r = result as Record<string, unknown>;
      stored = { id: r.id, protocolVersion: r.protocolVersion, sequence: r.sequence, closeTime: r.closeTime };
    }
    rpcLog.push({ method, params, result: stored });
    return result;
  };

  // Run check before submitting
  const checkOutput = await checkEnvelope(signedXdr, {
    rpcUrl: RPC_URL,
    networkPassphrase: NETWORK_PASSPHRASE,
    rpcCallOverride: interceptingRpc,
  });

  const fired = checkOutput.findings.map((f) => f.code as string);
  console.log(`  check fired: [${fired.join(", ")}]`);

  // Premise gate: the scenario is only worth submitting if the check still
  // sees the condition it was built to trigger (or, for clean scenarios, none).
  if (expectedFinding === "NONE") {
    premise(
      id,
      `clean scenario, but the check produced findings: [${fired.join(", ") || "none"}]`,
      fired.length === 0
    );
  } else {
    premise(
      id,
      `expected finding ${expectedFinding} did not fire (check fired: [${fired.join(", ") || "none"}]); the scenario's premise is stale — rebuild its amount from the ledger state just read`,
      fired.includes(expectedFinding)
    );
  }

  // Submit
  const send = await sendTransaction(signedXdr);
  console.log(`  send status: ${send.status} hash=${send.hash ?? "none"}`);

  // A submission the network refuses outright (sendTransaction returns ERROR
  // with an errorResultXdr, e.g. txBadSeq or txTooLate) never reaches a
  // ledger. Decode the result and record REJECTED_AT_SUBMISSION instead of
  // polling getTransaction until it times out.
  const rejectedAtSubmission =
    send.status === "ERROR" && typeof send.errorResultXdr === "string";
  let submissionResultCode: string | null = null;
  if (rejectedAtSubmission) {
    submissionResultCode = decodeResultXdr(send.errorResultXdr!).transactionCode.code;
    console.log(`  rejected at submission (${submissionResultCode})`);
  }

  let final = null as Awaited<ReturnType<typeof waitForFinalTransaction>> | null;
  if (send.hash && !rejectedAtSubmission) {
    final = await waitForFinalTransaction(send.hash);
    console.log(`  final status: ${final.status} ledger=${final.ledger ?? "none"}`);
  }

  // Assess prediction
  const checkFiredExpected = fired.includes(expectedFinding);
  let prediction: "right" | "wrong" | "partial";
  let predictionReason: string;

  if (expectedFinding === "NONE") {
    // Clean scenario — expect no findings
    if (fired.length === 0) {
      prediction = "right";
      predictionReason = "check produced no findings; network accepted the transaction";
    } else {
      prediction = "wrong";
      predictionReason = `check produced unexpected findings: [${fired.join(", ")}]`;
    }
  } else if (checkFiredExpected) {
    // Check fired the right code — was the network outcome consistent?
    const networkStatus = final?.status ?? send.status;
    if (rejectedAtSubmission) {
      prediction = "right";
      predictionReason = `check fired ${expectedFinding} and network rejected the transaction at submission (${submissionResultCode})`;
    } else if (networkStatus === "FAILED") {
      prediction = "right";
      predictionReason = `check fired ${expectedFinding} and network confirmed the failure`;
    } else if (networkStatus === "SUCCESS") {
      prediction = "partial";
      predictionReason = `check fired ${expectedFinding} but network accepted the transaction (false positive)`;
    } else {
      prediction = "right";
      predictionReason = `check fired ${expectedFinding} and network rejected the transaction`;
    }
  } else {
    prediction = "wrong";
    predictionReason = `check did NOT fire ${expectedFinding}; check fired: [${fired.join(", ")}]`;
  }

  console.log(`  prediction: ${prediction} — ${predictionReason}`);

  const rec: CheckRecord = {
    id,
    expectedFinding,
    description,
    networkPassphrase: NETWORK_PASSPHRASE,
    utcTime: new Date().toISOString(),
    ledger: final?.ledger ?? null,
    txHash: send.hash ?? null,
    signedEnvelopeXdr: signedXdr,
    checkOutput,
    rpcLog,
    networkResponse: {
      status: rejectedAtSubmission ? "REJECTED_AT_SUBMISSION" : final?.status ?? send.status,
      resultXdr: final?.resultXdr ?? null,
      errorResultXdr: final?.errorResultXdr ?? send.errorResultXdr ?? null,
      errorResultCode: submissionResultCode,
      diagnosticEventsXdr: final?.diagnosticEventsXdr ?? send.diagnosticEventsXdr ?? null,
      getTransactionRaw: final?.raw ?? null,
    },
    prediction,
    predictionReason,
  };

  records.push(rec);
  writeEvidence();
}

// ---- main -------------------------------------------------------------------

async function main(): Promise<void> {
  mkdirSync(evidenceDir, { recursive: true });
  records.length = 0;

  const { src, dst, iss } = loadOrGenerateKeys();
  const testAsset = new Asset("CHKT", iss.publicKey());

  // Fund all three accounts
  await ensureFunded(src.publicKey(), "SRC");
  await ensureFunded(dst.publicKey(), "DST");
  await ensureFunded(iss.publicKey(), "ISS");

  // Get current ledger state for reference
  const latestLedger = await getLatestLedger();
  console.log(`\nLatest ledger: ${latestLedger}`);

  // ---- SETUP: trustlines for asset scenarios --------------------------------

  // DST needs a trustline for CHKT

  {
    const b = await builderFor(dst.publicKey());
    const tx = withTimebounds(
      b.addOperation(Operation.changeTrust({ asset: testAsset, limit: "1000" }))
    );
    tx.sign(dst);
    const send = await sendTransaction(tx.toEnvelope().toXDR("base64"));
    if (send.hash) {
      const f = await waitForFinalTransaction(send.hash);
      console.log(`\nDST trustline for CHKT: ${f.status}`);
    }
  }

  // ISS sends CHKT to SRC (so SRC needs a trustline first)
  // SRC trustline
  {
    const b = await builderFor(src.publicKey());
    const tx = withTimebounds(
      b.addOperation(Operation.changeTrust({ asset: testAsset, limit: "1000" }))
    );
    tx.sign(src);
    const send = await sendTransaction(tx.toEnvelope().toXDR("base64"));
    if (send.hash) {
      const f = await waitForFinalTransaction(send.hash);
      console.log(`SRC trustline for CHKT: ${f.status}`);
    }
  }

  // ISS sends 100 CHKT to SRC so SRC has an asset balance
  {
    const b = await builderFor(iss.publicKey());
    const tx = withTimebounds(
      b.addOperation(
        Operation.payment({
          destination: src.publicKey(),
          asset: testAsset,
          amount: "100",
        })
      )
    );
    tx.sign(iss);
    const send = await sendTransaction(tx.toEnvelope().toXDR("base64"));
    if (send.hash) {
      const f = await waitForFinalTransaction(send.hash);
      console.log(`ISS→SRC 100 CHKT: ${f.status}`);
    }
  }

  // Wait for all setup to settle
  await new Promise((r) => setTimeout(r, 3000));

  // ---- Scenario 1: LIKELY_BAD_SEQUENCE ------------------------------------
  // Build a tx with a sequence that is not currentSeq + 1. The gap is stated
  // in the description from the numbers read here.
  {
    const currentSeq = await getSequence(src.publicKey());
    const gap = 5n;
    const txSeq = BigInt(currentSeq) + gap;
    premise(
      "chk-1",
      `tx sequence ${txSeq} is currentSeq + 1 (${BigInt(currentSeq) + 1n})`,
      txSeq !== BigInt(currentSeq) + 1n
    );
    const b = new TransactionBuilder(new Account(src.publicKey(), (txSeq - 1n).toString()), {
      fee: "200",
      networkPassphrase: NETWORK_PASSPHRASE,
    });
    const tx = b
      .addOperation(
        Operation.payment({
          destination: dst.publicKey(),
          asset: Asset.native(),
          amount: "0.0000001",
        })
      )
      .setTimeout(600)
      .build();
    await runScenario({
      id: "chk-1",
      expectedFinding: "LIKELY_BAD_SEQUENCE",
      description: `Bad sequence: tx sequence is currentSeq + ${gap}, not currentSeq + 1`,
      tx,
      signer: src,
      submitExpected: false,
    });
  }

  // Wait between scenarios
  await new Promise((r) => setTimeout(r, 3000));

  // ---- Scenario 2: LIKELY_UNDERFUNDED_NATIVE ------------------------------
  // SRC tries to send 1 XLM more than it can spend: the amount and the
  // spendable balance both come from the account entry read here.
  {
    const acct = await readAccountState("chk-2", src.publicKey());
    const amountStroops = acct.spendable + stroopsFromWholeUnits(1n);
    premise(
      "chk-2",
      `payment ${amountStroops} stroops is not greater than spendable ${acct.spendable} stroops`,
      amountStroops > acct.spendable
    );
    const b = await builderFor(src.publicKey());
    const tx = withTimebounds(
      b.addOperation(
        Operation.payment({
          destination: dst.publicKey(),
          asset: Asset.native(),
          amount: unitsFromStroops(amountStroops),
        })
      )
    );
    await runScenario({
      id: "chk-2",
      expectedFinding: "LIKELY_UNDERFUNDED_NATIVE",
      description: `Native payment of ${unitsFromStroops(amountStroops)} XLM exceeds spendable balance of ${unitsFromStroops(acct.spendable)} XLM`,
      tx,
      signer: src,
      submitExpected: false,
    });
  }

  await new Promise((r) => setTimeout(r, 3000));

  // ---- Scenario 3: LIKELY_UNDERFUNDED_ASSET --------------------------------
  // SRC tries to pay 1 CHKT more than its CHKT trustline holds: both numbers
  // come from the trustline entry read here.
  {
    const tl = await readTrustlineState("chk-3", src.publicKey(), testAsset);
    const amountStroops = tl.balanceStroops + stroopsFromWholeUnits(1n);
    premise(
      "chk-3",
      `payment ${amountStroops} stroops is not greater than trustline balance ${tl.balanceStroops} stroops`,
      amountStroops > tl.balanceStroops
    );
    const b = await builderFor(src.publicKey());
    const tx = withTimebounds(
      b.addOperation(
        Operation.payment({
          destination: dst.publicKey(),
          asset: testAsset,
          amount: unitsFromStroops(amountStroops),
        })
      )
    );
    await runScenario({
      id: "chk-3",
      expectedFinding: "LIKELY_UNDERFUNDED_ASSET",
      description: `Asset payment of ${unitsFromStroops(amountStroops)} CHKT exceeds source trustline balance of ${unitsFromStroops(tl.balanceStroops)} CHKT`,
      tx,
      signer: src,
      submitExpected: false,
    });
  }

  await new Promise((r) => setTimeout(r, 3000));

  // ---- Scenario 4: LIKELY_NO_TRUSTLINE ------------------------------------
  // SRC pays CHKT to a fresh account that has NO trustline for CHKT
  // Use ISS (issuer) as the source — no, ISS doesn't trigger LIKELY_NO_TRUSTLINE for itself
  // Instead: build a fresh account with no trustlines, and have SRC pay it
  // We'll use a fresh key for the "no-trustline" destination
  {
    const noTrustDst = Keypair.random();
    console.log(`\nno-trustline-DST: ${noTrustDst.publicKey()}`);
    // Fund the no-trustline-DST so the account exists (but has no CHKT trustline)
    await ensureFunded(noTrustDst.publicKey(), "noTrustDST");
    await new Promise((r) => setTimeout(r, 3000));

    const destAcctKey = accountLedgerKey(noTrustDst.publicKey());
    const destTlKey = trustlineLedgerKey(noTrustDst.publicKey(), testAsset);
    const destEntries = await fetchEntries([destAcctKey, destTlKey]);
    premise(
      "chk-4",
      `destination ${noTrustDst.publicKey()} has no account entry`,
      destEntries.has(destAcctKey)
    );
    premise(
      "chk-4",
      `destination ${noTrustDst.publicKey()} already has a CHKT trustline`,
      !destEntries.has(destTlKey)
    );

    const b = await builderFor(src.publicKey());
    const tx = withTimebounds(
      b.addOperation(
        Operation.payment({
          destination: noTrustDst.publicKey(),
          asset: testAsset,
          amount: "1",
        })
      )
    );
    await runScenario({
      id: "chk-4",
      expectedFinding: "LIKELY_NO_TRUSTLINE",
      description: "Payment to destination that exists but has no trustline for CHKT",
      tx,
      signer: src,
      submitExpected: false,
    });
  }

  await new Promise((r) => setTimeout(r, 3000));

  // ---- Scenario 5: LIKELY_NO_DESTINATION ----------------------------------
  // SRC pays to an address that does not exist on the ledger
  {
    const ghost = Keypair.random();
    console.log(`\nghost: ${ghost.publicKey()}`);
    const ghostAcctKey = accountLedgerKey(ghost.publicKey());
    const ghostEntries = await fetchEntries([ghostAcctKey]);
    premise(
      "chk-5",
      `destination ${ghost.publicKey()} unexpectedly has an account entry`,
      !ghostEntries.has(ghostAcctKey)
    );
    const b = await builderFor(src.publicKey());
    const tx = withTimebounds(
      b.addOperation(
        Operation.payment({
          destination: ghost.publicKey(),
          asset: Asset.native(),
          amount: "1",
        })
      )
    );
    await runScenario({
      id: "chk-5",
      expectedFinding: "LIKELY_NO_DESTINATION",
      description: "XLM payment to an address that does not exist on the ledger",
      tx,
      signer: src,
      submitExpected: false,
    });
  }

  await new Promise((r) => setTimeout(r, 3000));

  // ---- Scenario 6: TIME_BOUNDS_EXPIRED ------------------------------------
  // maxTime = latest ledger close time - 60 seconds (definitely in the past)
  {
    const ledgerRes = await rpcCall(RPC_URL, "getLatestLedger", {}) as Record<string, unknown>;
    const closeTime = Number(ledgerRes.closeTime ?? "0");
    const expiredMaxTime = closeTime - 60;
    premise(
      "chk-6",
      `maxTime ${expiredMaxTime} is not before latest close time ${closeTime}`,
      expiredMaxTime < closeTime
    );

    const b = await builderFor(src.publicKey());
    const tx = b
      .addOperation(
        Operation.payment({
          destination: dst.publicKey(),
          asset: Asset.native(),
          amount: "0.0000001",
        })
      )
      .setTimebounds(0, expiredMaxTime)
      .build();

    await runScenario({
      id: "chk-6",
      expectedFinding: "TIME_BOUNDS_EXPIRED",
      description: `maxTime set to ${new Date(expiredMaxTime * 1000).toISOString()} (60s before latest ledger close)`,
      tx,
      signer: src,
      submitExpected: false,
    });
  }

  await new Promise((r) => setTimeout(r, 3000));

  // ---- Scenario 7: Clean XLM payment (no findings) ------------------------
  {
    const acct = await readAccountState("chk-7", src.publicKey());
    const amountStroops = 1n; // 0.0000001 XLM
    premise(
      "chk-7",
      `spendable ${acct.spendable} stroops cannot cover payment ${amountStroops} stroops plus fee ${FEE_STROOPS} stroops`,
      acct.spendable > amountStroops + FEE_STROOPS
    );
    const b = await builderFor(src.publicKey());
    const tx = withTimebounds(
      b.addOperation(
        Operation.payment({
          destination: dst.publicKey(),
          asset: Asset.native(),
          amount: "0.0000001",
        })
      )
    );
    await runScenario({
      id: "chk-7",
      expectedFinding: "NONE",
      description: "Clean XLM payment that should succeed with no findings",
      tx,
      signer: src,
      submitExpected: true,
    });
  }

  await new Promise((r) => setTimeout(r, 3000));

  // ---- Scenario 8: Clean asset payment (no findings) ----------------------
  {
    const tl = await readTrustlineState("chk-8", src.publicKey(), testAsset);
    const amountStroops = stroopsFromWholeUnits(1n); // 1 CHKT
    premise(
      "chk-8",
      `trustline balance ${tl.balanceStroops} stroops cannot cover payment ${amountStroops} stroops`,
      tl.balanceStroops >= amountStroops
    );
    const b = await builderFor(src.publicKey());
    const tx = withTimebounds(
      b.addOperation(
        Operation.payment({
          destination: dst.publicKey(),
          asset: testAsset,
          amount: "1",
        })
      )
    );
    await runScenario({
      id: "chk-8",
      expectedFinding: "NONE",
      description: "Clean CHKT asset payment from SRC to DST (both have trustlines, SRC has balance)",
      tx,
      signer: src,
      submitExpected: true,
    });
  }

  // Write evidence and generate docs
  writeEvidence();
  writeDocs();

  console.log(`\nDone. ${records.length} records written to evidence/check-run.json`);
  console.log("See docs/check-run.md for the results table.");
}

// ---- docs generation --------------------------------------------------------

function writeDocs(): void {
  const lines: string[] = [
    "# Check command live run",
    "",
    `**Date:** ${new Date().toISOString().slice(0, 10)}`,
    `**Network:** Stellar Testnet (\`${Networks.TESTNET}\`)`,
    `**RPC:** \`${RPC_URL}\``,
    "",
    "Each row shows whether `checkEnvelope` fired the expected finding before submission,",
    "what the network returned, and whether the prediction was right.",
    "",
    "Account state note: the SRC, DST and ISS accounts were created in an earlier",
    "run and are cached in a local key file (`.live-check-keys.json`, gitignored),",
    "so their balances reflect payments made in earlier runs. Each scenario's",
    "description states the balances that were read from the ledger in that run;",
    "the live script derives each failing payment amount from the state it just",
    "read and refuses to submit when a scenario's premise no longer holds, so the",
    "descriptions cannot go stale.",
    "",
    "A submission the network refuses outright is recorded as",
    "`REJECTED_AT_SUBMISSION` with the decoded result code; it never reached a ledger.",
    "",
    "| ID | Expected finding | Check fired | Network outcome | Prediction | Notes |",
    "|----|-----------------|-------------|----------------|------------|-------|",
  ];

  for (const r of records) {
    const firedCodes = r.checkOutput.findings.map((f: CheckFinding) => f.code as string);
    const checkFiredExpected =
      r.expectedFinding === "NONE"
        ? firedCodes.length === 0
        : firedCodes.includes(r.expectedFinding);
    const checkCell = checkFiredExpected ? "yes ✓" : `no ✗ (got: ${firedCodes.join(", ") || "none"})`;
    const networkCell = r.networkResponse.errorResultCode
      ? `${r.networkResponse.status} (${r.networkResponse.errorResultCode})`
      : r.networkResponse.status;
    const predCell = r.prediction === "right" ? "right ✓" : r.prediction === "wrong" ? "wrong ✗" : "partial ~";
    lines.push(
      `| ${r.id} | \`${r.expectedFinding}\` | ${checkCell} | ${networkCell} | ${predCell} | ${r.predictionReason} |`
    );
  }

  lines.push("");
  lines.push("## Scenario details");
  lines.push("");
  for (const r of records) {
    lines.push(`### ${r.id}: ${r.description}`);
    lines.push("");
    lines.push(`- **Expected finding:** \`${r.expectedFinding}\``);
    lines.push(`- **Check output:** ${r.checkOutput.findings.length} finding(s): ${r.checkOutput.findings.map((f: CheckFinding) => `\`${f.code}\` (${f.severity})`).join(", ") || "none"}`);
    lines.push(
      `- **Network status:** ${r.networkResponse.errorResultCode ? `${r.networkResponse.status} (${r.networkResponse.errorResultCode})` : r.networkResponse.status}`
    );
    if (r.txHash) lines.push(`- **Hash:** \`${r.txHash}\``);
    if (r.ledger) lines.push(`- **Ledger:** ${r.ledger}`);
    lines.push(`- **Prediction:** ${r.prediction} — ${r.predictionReason}`);
    lines.push("");
  }

  const summary = {
    right: records.filter((r) => r.prediction === "right").length,
    wrong: records.filter((r) => r.prediction === "wrong").length,
    partial: records.filter((r) => r.prediction === "partial").length,
  };
  lines.push("## Summary");
  lines.push("");
  lines.push(`- Right: ${summary.right}/${records.length}`);
  lines.push(`- Partial: ${summary.partial}/${records.length}`);
  lines.push(`- Wrong: ${summary.wrong}/${records.length}`);
  if (summary.wrong > 0) {
    lines.push("");
    lines.push("**Note:** Any wrong prediction is a bug in `src/check.ts` or `docs/checks.md` and must be investigated.");
  }
  lines.push("");

  writeFileSync(resolve(root, "docs/check-run.md"), lines.join("\n"));
}

main().catch((err) => {
  console.error(`live:check failed: ${err instanceof Error ? err.message : String(err)}`);
  if (err instanceof Error && err.stack) console.error(err.stack);
  process.exit(1);
});
