/**
 * Evidence replay tests.
 *
 * Every record in evidence/run.json is loaded and replayed offline:
 *   - Required fields are validated (no network needed).
 *   - Stored hashes are verified against the SDK-derived hash of the signed XDR.
 *   - explainEnvelope is re-run on the stored unsigned XDR and the output is
 *     compared to the stored before-explanation.
 *   - decodeResultXdr / explainFailure is re-run on stored result XDR and
 *     compared to the stored after-explanation.
 *   - No secret keys appear anywhere in evidence files or simulation files.
 *
 * Also:
 *   - The three real testnet simulation fixtures are run through previewInvoke
 *     offline to verify the tool handles the shapes the live server actually sends.
 *   - Every record in evidence/check-run.json is replayed offline: the hash is
 *     re-derived from the stored signed envelope, and checkEnvelope is re-run
 *     with a fake RPC built from the stored rpcLog, then compared with the
 *     stored findings.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { TransactionBuilder, Networks, Keypair, xdr } from "@stellar/stellar-sdk";
import { explainEnvelope } from "../src/explain-envelope.js";
import { decodeResultXdr } from "../src/explain-failure.js";
import { previewInvoke } from "../src/preview-invoke.js";
import { checkEnvelope, DEFAULT_BASE_RESERVE_STROOPS } from "../src/check.js";
import type { CheckFinding } from "../src/check.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
// dist/test/ → repo root is two levels up
const root = resolve(__dirname, "../..");
const evidenceDir = resolve(root, "evidence");

// Secret-key pattern: S + 55 base32 chars (Stellar secret key format)
const SECRET_KEY_RE = /S[A-Z2-7]{55}/;

interface EvidenceRecord {
  id: string;
  kind: "scenario" | "funding" | "setup";
  description: string;
  networkPassphrase: string;
  utcTime: string;
  ledger: number | null;
  txHash: string | null;
  /** Present only when a hash cannot be re-derived from a stored envelope. */
  unverifiable_offline?: boolean;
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
}


const records: EvidenceRecord[] = JSON.parse(
  readFileSync(resolve(evidenceDir, "run.json"), "utf8")
) as EvidenceRecord[];

// ---- required-fields check -----------------------------------------------
describe("evidence/run.json — required fields", () => {
  const required: (keyof EvidenceRecord)[] = [
    "id",
    "description",
    "networkPassphrase",
    "utcTime",
    "matches_reality",
    "matches_reason",
    "kind",
  ];

  for (const rec of records) {
    it(`record ${rec.id} has all required fields`, () => {
      for (const field of required) {
        assert.notEqual(
          rec[field],
          undefined,
          `record ${rec.id} is missing field "${field}"`
        );
        assert.notEqual(
          rec[field],
          null,
          `record ${rec.id} has null "${field}"`
        );
      }
    });
  }

  it("matches_reality values are only yes/no/partly", () => {
    for (const rec of records) {
      assert.ok(
        ["yes", "no", "partly"].includes(rec.matches_reality),
        `record ${rec.id} matches_reality="${rec.matches_reality}" is invalid`
      );
    }
  });

  it("kind values are only scenario, funding or setup", () => {
    for (const rec of records) {
      assert.ok(
        ["scenario", "funding", "setup"].includes(rec.kind),
        `record ${rec.id} kind="${String(rec.kind)}" is invalid`
      );
    }
  });

  it("every record carries a non-empty matches_reason sentence", () => {
    for (const rec of records) {
      assert.ok(
        rec.matches_reason.trim().length > 0,
        `record ${rec.id} has an empty matches_reason`
      );
    }
  });

  it("no record stores a hash that cannot be re-derived from a signed envelope", () => {
    for (const rec of records) {
      if (!rec.txHash) continue;
      if (rec.unverifiable_offline === true) continue;
      assert.ok(
        rec.signedEnvelopeXdr,
        `record ${rec.id} stores txHash but no signedEnvelopeXdr; set txHash to null or mark the record unverifiable_offline: true`
      );
    }
  });
});

// ---- no-secret check ---------------------------------------------------------
describe("evidence files — no secret keys", () => {
  it("evidence/run.json contains no secret key patterns", () => {
    const raw = readFileSync(resolve(evidenceDir, "run.json"), "utf8");
    assert.ok(
      !SECRET_KEY_RE.test(raw),
      "evidence/run.json contains a string matching a Stellar secret key pattern"
    );
  });

  const simDir = resolve(evidenceDir, "simulations");
  let simFiles: string[] = [];
  try {
    simFiles = readdirSync(simDir).filter((f) => f.endsWith(".json"));
  } catch {
    // simulations dir may not exist in a fresh clone before the live run
  }

  for (const fname of simFiles) {
    it(`simulations/${fname} contains no secret key patterns`, () => {
      const raw = readFileSync(resolve(simDir, fname), "utf8");
      assert.ok(
        !SECRET_KEY_RE.test(raw),
        `simulations/${fname} contains a string matching a Stellar secret key pattern`
      );
    });
  }
});

// ---- hash integrity ----------------------------------------------------------
describe("evidence/run.json — stored hashes match signed XDR", () => {
  const withSignedEnv = records.filter(
    (r) => r.signedEnvelopeXdr && r.txHash
  );

  for (const rec of withSignedEnv) {
    it(`record ${rec.id}: hash(signedXdr) === stored txHash`, () => {
      const tx = TransactionBuilder.fromXDR(
        rec.signedEnvelopeXdr!,
        Networks.TESTNET
      );
      const computed = tx.hash().toString("hex");
      assert.equal(
        computed,
        rec.txHash,
        `record ${rec.id}: computed hash ${computed.slice(0, 20)}… ≠ stored ${rec.txHash!.slice(0, 20)}…`
      );
    });
  }
});

// ---- before-explanation replay -----------------------------------------------
describe("evidence/run.json — explainEnvelope replay", () => {
  const withEnvelope = records.filter(
    (r) => r.unsignedEnvelopeXdr && r.explanationBefore?.envelope
  );

  for (const rec of withEnvelope) {
    it(`record ${rec.id}: explainEnvelope output matches stored before-explanation`, () => {
      const result = explainEnvelope(rec.unsignedEnvelopeXdr!, {
        networkPassphrase: rec.networkPassphrase,
      });
      // Compare the full serialised output
      assert.deepEqual(
        JSON.parse(JSON.stringify(result)),
        JSON.parse(JSON.stringify(rec.explanationBefore!.envelope))
      );
    });
  }
});

// ---- after-explanation replay ------------------------------------------------
describe("evidence/run.json — decodeResultXdr replay", () => {
  const withResult = records.filter((r) => {
    const resultXdr =
      r.response?.resultXdr ?? r.response?.errorResultXdr;
    return resultXdr && r.explanationAfter;
  });

  for (const rec of withResult) {
    it(`record ${rec.id}: decodeResultXdr output matches stored after-explanation`, () => {
      const resultXdr =
        rec.response!.resultXdr ?? rec.response!.errorResultXdr!;
      const diagEvents = rec.response?.diagnosticEventsXdr;
      const result = decodeResultXdr(resultXdr, diagEvents);
      assert.deepEqual(
        JSON.parse(JSON.stringify(result)),
        JSON.parse(JSON.stringify(rec.explanationAfter))
      );
    });
  }
});

// ---- real testnet simulation fixtures ----------------------------------------
describe("real testnet simulation fixtures — previewInvoke offline", () => {
  // These fixtures were copied from live simulation responses.
  // We use the unsigned XDR from the corresponding evidence records to replay offline.

  // Fixtures live in test/fixtures/; compiled to dist/test/ so go two levels up then into test/fixtures/
  const fixtureDir = resolve(__dirname, "../../test/fixtures");

  // Helper: load a fixture and the corresponding evidence record
  function loadFixture(fname: string): Record<string, unknown> {
    return JSON.parse(
      readFileSync(resolve(fixtureDir, fname), "utf8")
    ) as Record<string, unknown>;
  }

  function envelopeForRecord(id: string): string {
    const rec = records.find((r) => r.id === id);
    assert.ok(rec, `evidence record ${id} not found`);
    assert.ok(rec.unsignedEnvelopeXdr, `record ${id} has no unsignedEnvelopeXdr`);
    return rec.unsignedEnvelopeXdr!;
  }

  // Scenario 5: success with auth — the live server uses the results[] array shape
  it("real-testnet-success-with-auth.json: previewInvoke returns ok:true with auth and footprint", async () => {
    const sim = loadFixture("real-testnet-success-with-auth.json");
    // Confirm this fixture uses the results[] array shape (not result object)
    assert.ok(
      Array.isArray(sim.results),
      "fixture should use results[] array shape (as the live server returns)"
    );
    assert.ok(
      sim.result === undefined,
      "fixture should NOT have a result object (live server uses results[])"
    );

    const xdrBase64 = envelopeForRecord("5");
    const result = await previewInvoke(xdrBase64, {
      rpcUrl: "unused",
      networkPassphrase: Networks.TESTNET,
      rpcCallOverride: async () => sim,
    });

    assert.ok(result.ok === true, `expected ok:true, got: ${JSON.stringify(result)}`);
    if (result.ok) {
      assert.ok(result.auth.length > 0, "expected at least one auth entry");
      const firstAuth = result.auth[0];
      assert.ok(firstAuth, "first auth entry must exist");
      assert.equal(firstAuth.function, "transfer");
      assert.ok(result.footprint.readOnly >= 0);
      assert.ok(result.footprint.readWrite > 0);
      assert.ok(Number(result.fees.minResourceFee) > 0);
    }
  });

  // Scenario 10: error — simulator error string with contract error code
  it("real-testnet-error.json: previewInvoke returns ok:false with contract error in reason", async () => {
    const sim = loadFixture("real-testnet-error.json");
    assert.ok(typeof sim.error === "string", "fixture should have error string");

    const xdrBase64 = envelopeForRecord("10");
    const result = await previewInvoke(xdrBase64, {
      rpcUrl: "unused",
      networkPassphrase: Networks.TESTNET,
      rpcCallOverride: async () => sim,
    });

    assert.ok(result.ok === false, `expected ok:false, got: ${JSON.stringify(result)}`);
    if (!result.ok) {
      assert.ok(
        /contract error code/i.test(result.reason),
        `expected "Contract error code" in reason, got: ${result.reason}`
      );
    }
  });

  // Scenario 11: success with no auth (SAC on-ledger transfer — auth is attached
  // from simulation but results[0].auth may be empty after drain)
  it("real-testnet-success-no-auth.json: previewInvoke returns ok:true with footprint", async () => {
    const sim = loadFixture("real-testnet-success-no-auth.json");
    assert.ok(
      Array.isArray(sim.results),
      "fixture should use results[] array shape"
    );

    const xdrBase64 = envelopeForRecord("11");
    const result = await previewInvoke(xdrBase64, {
      rpcUrl: "unused",
      networkPassphrase: Networks.TESTNET,
      rpcCallOverride: async () => sim,
    });

    assert.ok(result.ok === true, `expected ok:true, got: ${JSON.stringify(result)}`);
    if (result.ok) {
      assert.ok(result.footprint.readOnly >= 0);
      assert.ok(result.footprint.readWrite >= 0);
    }
  });

  // Confirm the tool handles results[] array shape (the shape the live server uses)
  it("results[] array shape is accepted (live server shape)", async () => {
    const sim = loadFixture("real-testnet-success-with-auth.json");
    const xdrBase64 = envelopeForRecord("5");
    const result = await previewInvoke(xdrBase64, {
      rpcUrl: "unused",
      networkPassphrase: Networks.TESTNET,
      rpcCallOverride: async () => sim,
    });
    assert.ok(result.ok === true);
  });

  // Confirm the tool also handles single result object shape
  it("single result object shape is also accepted", async () => {
    // Convert the results[] fixture to result object shape
    const sim = loadFixture("real-testnet-success-with-auth.json");
    const resultsArray = sim.results as unknown[];
    const asResultObject = {
      ...sim,
      result: resultsArray[0],
      results: undefined,
    };
    const xdrBase64 = envelopeForRecord("5");
    const result = await previewInvoke(xdrBase64, {
      rpcUrl: "unused",
      networkPassphrase: Networks.TESTNET,
      rpcCallOverride: async () => asResultObject,
    });
    assert.ok(result.ok === true);
  });
});

// ---- check-run.json offline replay ------------------------------------------
// evidence/check-run.json holds a record per live check scenario. Each record
// stores:
//   - signedEnvelopeXdr: the signed envelope that was checked
//   - txHash: the hash the network returned (or null if the network rejected it)
//   - checkOutput: the findings produced by checkEnvelope at run time
//   - rpcLog: the sequence of raw JSON-RPC calls and responses that
//             checkEnvelope made; replaying these offline proves that the
//             same findings are produced from the same ledger state

interface CheckRunRpcEntry {
  method: string;
  params: unknown;
  result: unknown;
}

interface CheckRunRecord {
  id: string;
  expectedFinding: string;
  description: string;
  networkPassphrase: string;
  signedEnvelopeXdr: string;
  txHash: string | null;
  ledger?: number | null;
  networkResponse: {
    status: string;
    resultXdr?: string | null;
    errorResultXdr?: string | null;
    /** Decoded TransactionResult code, present iff status is REJECTED_AT_SUBMISSION. */
    errorResultCode?: string | null;
  };
  checkOutput: { findings: CheckFinding[] };
  rpcLog: CheckRunRpcEntry[];
  prediction: "right" | "wrong" | "partial";
  predictionReason: string;
}

const checkRunRecords: CheckRunRecord[] = JSON.parse(
  readFileSync(resolve(evidenceDir, "check-run.json"), "utf8")
) as CheckRunRecord[];

describe("evidence/check-run.json — no secret keys", () => {
  it("evidence/check-run.json contains no secret key patterns", () => {
    const raw = readFileSync(resolve(evidenceDir, "check-run.json"), "utf8");
    assert.ok(
      !SECRET_KEY_RE.test(raw),
      "evidence/check-run.json contains a string matching a Stellar secret key pattern"
    );
  });
});

describe("evidence/check-run.json — stored hashes match signed XDR", () => {
  for (const rec of checkRunRecords) {
    if (!rec.signedEnvelopeXdr || !rec.txHash) continue;
    it(`record ${rec.id}: hash(signedEnvelopeXdr) === stored txHash`, () => {
      const tx = TransactionBuilder.fromXDR(
        rec.signedEnvelopeXdr,
        Networks.TESTNET
      );
      const computed = tx.hash().toString("hex");
      assert.equal(
        computed,
        rec.txHash,
        `record ${rec.id}: computed hash ${computed.slice(0, 20)}… ≠ stored ${rec.txHash!.slice(0, 20)}…`
      );
    });
  }
});

describe("evidence/check-run.json — offline checkEnvelope replay from rpcLog", () => {
  for (const rec of checkRunRecords) {
    it(`record ${rec.id} (${rec.description}): replay produces same findings`, async () => {
      // Build a fake RPC that replays the stored rpcLog in order. Each call
      // consumes the next matching entry from the log.
      const log = [...rec.rpcLog];
      let callIndex = 0;
      const replayRpc = async (
        _url: string,
        method: string,
        _params: unknown
      ): Promise<unknown> => {
        const entry = log[callIndex++];
        if (!entry) {
          throw new Error(
            `replay: no more rpcLog entries for record ${rec.id} (call ${callIndex - 1}, method ${method})`
          );
        }
        if (entry.method !== method) {
          throw new Error(
            `replay: expected method "${entry.method}" but got "${method}" at index ${callIndex - 1}`
          );
        }
        return entry.result;
      };

      const result = await checkEnvelope(rec.signedEnvelopeXdr, {
        rpcUrl: "http://replay.invalid",
        networkPassphrase: rec.networkPassphrase,
        rpcCallOverride: replayRpc,
      });

      // Compare finding codes (order and content must match).
      const replayedCodes = result.findings.map((f) => f.code);
      const storedCodes = rec.checkOutput.findings.map((f) => f.code);
      assert.deepEqual(
        replayedCodes,
        storedCodes,
        `record ${rec.id}: replayed findings [${replayedCodes.join(",")}] ≠ stored [${storedCodes.join(",")}]`
      );
    });
  }

  it("every prediction in check-run.json is 'right'", () => {
    for (const rec of checkRunRecords) {
      assert.equal(
        rec.prediction,
        "right",
        `record ${rec.id}: prediction="${rec.prediction}" — ${rec.predictionReason}`
      );
    }
  });
});

describe("evidence/check-run.json — submission rejections", () => {
  const rejected = checkRunRecords.filter(
    (rec) => rec.networkResponse?.status === "REJECTED_AT_SUBMISSION"
  );

  it("records rejected at submission exist (chk-1 txBadSeq, chk-6 txTooLate)", () => {
    assert.ok(rejected.length > 0, "expected at least one REJECTED_AT_SUBMISSION record");
    const byId = new Map(rejected.map((rec) => [rec.id, rec]));
    assert.equal(byId.get("chk-1")?.networkResponse.errorResultCode, "txBadSeq");
    assert.equal(byId.get("chk-6")?.networkResponse.errorResultCode, "txTooLate");
  });

  it("a stored errorResultXdr with no ledger result means the tx never reached a ledger", () => {
    // Records whose failure was confirmed on-ledger (chk-2 … chk-5) also store
    // an errorResultXdr; only submission rejections have neither a ledger nor
    // a getTransaction result.
    for (const rec of rejected) {
      assert.ok(rec.networkResponse.errorResultXdr, `record ${rec.id} has no errorResultXdr`);
      assert.equal(rec.ledger ?? null, null, `record ${rec.id} unexpectedly reached a ledger`);
      assert.equal(
        rec.networkResponse.resultXdr ?? null,
        null,
        `record ${rec.id} unexpectedly has a resultXdr`
      );
    }
  });

  for (const rec of rejected) {
    it(`record ${rec.id}: decodeResultXdr(errorResultXdr) code === stored errorResultCode`, () => {
      const decoded = decodeResultXdr(rec.networkResponse.errorResultXdr!);
      assert.equal(
        decoded.transactionCode.code,
        rec.networkResponse.errorResultCode,
        `record ${rec.id}: decoded "${decoded.transactionCode.code}" ≠ stored "${rec.networkResponse.errorResultCode}"`
      );
    });

    it(`record ${rec.id}: predictionReason names the decoded result code`, () => {
      assert.ok(
        rec.predictionReason.includes(`(${rec.networkResponse.errorResultCode})`),
        `record ${rec.id}: predictionReason does not name ${rec.networkResponse.errorResultCode}: ${rec.predictionReason}`
      );
    });
  }
});

// ---- check-run.json descriptions vs stored rpcLog state ----------------------
// Every number a scenario description mentions (payment amounts, trustline and
// spendable balances, the sequence gap, the expired maxTime) is re-derived
// offline from the record's own stored rpcLog ledger entries and envelope, and
// must match what the description claims.

const STROOPS_PER_UNIT = 10_000_000n;
const LIVE_FEE_STROOPS = 200n;

function unitsToStroops(units: string): bigint {
  const parts = units.split(".");
  const whole = parts[0] ?? "0";
  const frac = parts[1] ?? "";
  return (
    BigInt(whole) * STROOPS_PER_UNIT +
    BigInt((frac + "0000000").slice(0, 7))
  );
}

function rawAccountKey(pub: string): string {
  return Buffer.from(Keypair.fromPublicKey(pub).rawPublicKey()).toString("base64");
}

interface StoredAccount {
  sequence: string;
  balanceStroops: bigint;
  subEntries: number;
}

interface StoredState {
  closeTime: bigint | null;
  accounts: Map<string, StoredAccount>;
  /** key: `${rawAccountKey}|${assetCode}` → trustline balance in stroops */
  trustlines: Map<string, bigint>;
}

function trustlineAssetCode(tl: { asset: () => unknown }): string {
  const asset = tl.asset() as {
    switch: () => { name: string };
    alphaNum4?: () => { assetCode: () => Uint8Array | Buffer | null };
    alphaNum12?: () => { assetCode: () => Uint8Array | Buffer | null };
  };
  const arm = asset.switch().name;
  if (!/Alphanum/.test(arm)) return "native";
  const value =
    typeof asset.alphaNum4 === "function"
      ? asset.alphaNum4()
      : asset.alphaNum12
        ? asset.alphaNum12()
        : undefined;
  const bytes = value?.assetCode();
  if (!bytes) return "unknown";
  return Buffer.from(bytes).toString("utf8").replace(/\0+$/, "");
}

function decodeStoredState(rec: CheckRunRecord): StoredState {
  const state: StoredState = {
    closeTime: null,
    accounts: new Map(),
    trustlines: new Map(),
  };
  for (const entry of rec.rpcLog ?? []) {
    const result = entry.result as
      | { closeTime?: string }
      | { entries?: { xdr?: string; data?: string }[] }
      | null;
    if (entry.method === "getLatestLedger" && result) {
      const closeTime = (result as { closeTime?: string }).closeTime;
      if (typeof closeTime === "string") state.closeTime = BigInt(closeTime);
    }
    if (entry.method !== "getLedgerEntries") continue;
    for (const ent of ((result as { entries?: { xdr?: string; data?: string }[] }).entries ?? [])) {
      const payload = ent.xdr ?? ent.data;
      if (typeof payload !== "string") continue;
      const data = xdr.LedgerEntryData.fromXDR(payload, "base64");
      const arm = data.switch().name;
      if (arm === "account") {
        const a = data.account();
        state.accounts.set(
          Buffer.from(a.accountId().ed25519()).toString("base64"),
          {
            sequence: a.seqNum().toString(),
            balanceStroops: BigInt(a.balance().toString()),
            subEntries: Number(a.numSubEntries()),
          }
        );
      } else if (arm === "trustline") {
        const tl = data.trustLine();
        state.trustlines.set(
          `${Buffer.from(tl.accountId().ed25519()).toString("base64")}|${trustlineAssetCode(tl)}`,
          BigInt(tl.balance().toString())
        );
      }
    }
  }
  return state;
}

function storedSpendable(state: StoredState, pub: string): bigint {
  const acct = state.accounts.get(rawAccountKey(pub));
  assert.ok(acct, `no stored account entry for source ${pub}`);
  const minimumBalance =
    BigInt(DEFAULT_BASE_RESERVE_STROOPS) * (2n + BigInt(acct.subEntries));
  return acct.balanceStroops - minimumBalance - LIVE_FEE_STROOPS;
}

interface StoredPayment {
  destination: string;
  assetCode: string; // "XLM" for native, otherwise the asset code
  amountStroops: bigint;
}

function classicTxOf(rec: CheckRunRecord): {
  source: string;
  sequence: string;
  timeBounds?: { maxTime: string };
} {
  return TransactionBuilder.fromXDR(
    rec.signedEnvelopeXdr,
    Networks.TESTNET
  ) as unknown as {
    source: string;
    sequence: string;
    timeBounds?: { maxTime: string };
  };
}

function storedPayments(rec: CheckRunRecord): StoredPayment[] {
  const tx = TransactionBuilder.fromXDR(rec.signedEnvelopeXdr, Networks.TESTNET);
  return tx.operations
    .filter((op) => (op.type as string) === "payment")
    .map((op) => {
      const payment = op as unknown as {
        destination: string;
        asset: { code?: string; issuer?: string } | null;
        amount: string;
      };
      const assetCode = payment.asset?.issuer ? (payment.asset.code as string) : "XLM";
      return {
        destination: payment.destination,
        assetCode,
        amountStroops: unitsToStroops(payment.amount),
      };
    });
}

describe("evidence/check-run.json — descriptions match the stored rpcLog state", () => {
  const paymentsByRecord = new Map(
    checkRunRecords.map((rec) => [rec.id, storedPayments(rec)])
  );

  function sourceOf(rec: CheckRunRecord): string {
    return classicTxOf(rec).source;
  }

  for (const rec of checkRunRecords) {
    it(`record ${rec.id}: description numbers match decoded rpcLog state`, () => {
      const state = decodeStoredState(rec);
      const tx = classicTxOf(rec);
      const payments = paymentsByRecord.get(rec.id) ?? [];
      const source = tx.source;
      const sourceKey = rawAccountKey(source);
      const desc = rec.description;

      // Every "payment of N <unit>" must equal a payment operation amount.
      const paymentMatches = [
        ...desc.matchAll(/payment of ([\d.]+) (CHKT|XLM)/g),
      ];
      for (const m of paymentMatches) {
        const claimedAmount = m[1] ?? "";
        const claimedUnit = m[2] ?? "";
        const op = payments.find((p) => p.assetCode === claimedUnit);
        assert.ok(
          op,
          `record ${rec.id}: description mentions a payment of ${claimedUnit} but the envelope has no such payment operation`
        );
        assert.equal(
          unitsToStroops(claimedAmount).toString(),
          op!.amountStroops.toString(),
          `record ${rec.id}: description says payment of ${claimedAmount} ${claimedUnit} but the envelope pays ${op!.amountStroops} stroops`
        );
      }

      // Every "balance of N <unit>" must equal the stored ledger state.
      const balanceMatches = [
        ...desc.matchAll(/balance of ([\d.]+) (CHKT|XLM)/g),
      ];
      for (const m of balanceMatches) {
        const claimedAmount = m[1] ?? "";
        const claimedUnit = m[2] ?? "";
        const expected =
          claimedUnit === "CHKT"
            ? state.trustlines.get(`${sourceKey}|CHKT`)
            : storedSpendable(state, source);
        assert.ok(
          expected !== undefined,
          `record ${rec.id}: no stored ${claimedUnit === "CHKT" ? "CHKT trustline" : "account"} state for the source`
        );
        assert.equal(
          unitsToStroops(claimedAmount).toString(),
          expected!.toString(),
          `record ${rec.id}: description says balance of ${claimedAmount} ${claimedUnit} but the stored rpcLog state says ${expected} stroops`
        );
      }

      // Sequence gap: "currentSeq + N" must equal tx.sequence - stored sequence.
      const gapMatch = desc.match(/currentSeq \+ (\d+)/);
      if (gapMatch) {
        const acct = state.accounts.get(sourceKey);
        assert.ok(acct, `record ${rec.id}: no stored account entry for the source`);
        const gap = BigInt(tx.sequence) - BigInt(acct!.sequence);
        const claimedGap = gapMatch[1] ?? "";
        assert.equal(
          gap.toString(),
          claimedGap,
          `record ${rec.id}: description says currentSeq + ${claimedGap} but the stored sequence gap is ${gap}`
        );
      }

      // Expired time bound: the ISO timestamp and the 60s offset must both
      // match the stored latest-ledger close time and the envelope's maxTime.
      const timeMatch = desc.match(/set to (\S+?) \(60s before latest ledger close\)/);
      if (timeMatch) {
        const claimedTimestamp = timeMatch[1] ?? "";
        assert.ok(state.closeTime !== null, `record ${rec.id}: no stored closeTime`);
        const maxTime = BigInt(tx.timeBounds?.maxTime ?? "-1");
        assert.equal(
          maxTime.toString(),
          (state.closeTime! - 60n).toString(),
          `record ${rec.id}: envelope maxTime ${maxTime} ≠ stored closeTime - 60 (${state.closeTime! - 60n})`
        );
        assert.equal(
          new Date(Number(maxTime) * 1000).toISOString(),
          claimedTimestamp,
          `record ${rec.id}: description timestamp ${claimedTimestamp} does not match maxTime ${maxTime}`
        );
      }
    });
  }

  it("scenario premises hold against the stored rpcLog state", () => {
    for (const rec of checkRunRecords) {
      const state = decodeStoredState(rec);
      const source = sourceOf(rec);
      const sourceKey = rawAccountKey(source);
      const payments = paymentsByRecord.get(rec.id) ?? [];

      if (rec.expectedFinding === "LIKELY_UNDERFUNDED_NATIVE") {
        const spendable = storedSpendable(state, source);
        const native = payments.find((p) => p.assetCode === "XLM");
        assert.ok(native, `record ${rec.id}: no native payment operation`);
        assert.ok(
          native!.amountStroops > spendable,
          `record ${rec.id}: native payment ${native!.amountStroops} stroops does not exceed stored spendable ${spendable} stroops`
        );
      }

      if (rec.expectedFinding === "LIKELY_UNDERFUNDED_ASSET") {
        const balance = state.trustlines.get(`${sourceKey}|CHKT`);
        const asset = payments.find((p) => p.assetCode === "CHKT");
        assert.ok(balance !== undefined, `record ${rec.id}: no stored CHKT trustline for the source`);
        assert.ok(asset, `record ${rec.id}: no CHKT payment operation`);
        assert.ok(
          asset!.amountStroops > balance!,
          `record ${rec.id}: CHKT payment ${asset!.amountStroops} stroops does not exceed stored trustline balance ${balance} stroops`
        );
      }

      if (rec.expectedFinding === "LIKELY_NO_DESTINATION") {
        const dest = payments[0]?.destination;
        assert.ok(dest, `record ${rec.id}: no payment destination`);
        assert.ok(
          !state.accounts.has(rawAccountKey(dest!)),
          `record ${rec.id}: description says the destination does not exist, but its account entry is present in the rpcLog`
        );
      }

      if (rec.expectedFinding === "LIKELY_NO_TRUSTLINE") {
        const dest = payments[0]?.destination;
        assert.ok(dest, `record ${rec.id}: no payment destination`);
        const destKey = rawAccountKey(dest!);
        assert.ok(
          state.accounts.has(destKey),
          `record ${rec.id}: description says the destination exists, but its account entry is absent from the rpcLog`
        );
        assert.ok(
          !state.trustlines.has(`${destKey}|CHKT`),
          `record ${rec.id}: description says the destination has no CHKT trustline, but a CHKT trustline entry is present`
        );
      }
    }
  });
});

