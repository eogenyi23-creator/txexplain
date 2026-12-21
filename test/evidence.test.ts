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
import { TransactionBuilder, Networks } from "@stellar/stellar-sdk";
import { explainEnvelope } from "../src/explain-envelope.js";
import { decodeResultXdr } from "../src/explain-failure.js";
import { previewInvoke } from "../src/preview-invoke.js";
import { checkEnvelope } from "../src/check.js";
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

