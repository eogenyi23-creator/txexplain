/**
 * Golden-file tests: compares computed JSON output against stored snapshots.
 *
 * To regenerate: npm run update-golden
 * Tests fail if output drifts from the stored files.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Networks } from "@stellar/stellar-sdk";
import { explainEnvelope } from "../src/explain-envelope.js";
import { decodeResultXdr } from "../src/explain-failure.js";
import {
  txPayment,
  txPaymentAsset,
  txAccountMerge,
  txSetOptionsAddSigner,
  txChangeTrustUnlimited,
  txPathPaymentStrictReceiveNoLimit,
  txInvokeContract,
  txFeeBump,
  txLargeFee,
  txManyOps,
  resultXdr,
  resultXdrFailed,
} from "./fixtures/fixtures.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
// test files compile to dist/test/ so go up two levels to reach project root
const goldenDir = resolve(__dirname, "../../test/fixtures/golden");

const opts = { networkPassphrase: Networks.TESTNET };

function loadGolden(name: string): unknown {
  const path = resolve(goldenDir, `${name}.json`);
  assert.ok(existsSync(path), `Golden file missing: ${name}.json — run npm run update-golden`);
  return normalise(JSON.parse(readFileSync(path, "utf8")));
}

function normalise(data: unknown): unknown {
  // Strip timeBounds (time-sensitive) and sourceOverride: undefined (JSON.stringify omits undefined)
  if (data !== null && typeof data === "object" && !Array.isArray(data)) {
    const d = data as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(d)) {
      if (k === "timeBounds") continue;
      if (v === undefined) continue;
      out[k] = normalise(v);
    }
    return out;
  }
  if (Array.isArray(data)) return (data as unknown[]).map(normalise);
  return data;
}

function actual(name: string): unknown {
  switch (name) {
    case "payment-xlm": return normalise(explainEnvelope(txPayment(), opts));
    case "payment-asset": return normalise(explainEnvelope(txPaymentAsset(), opts));
    case "account-merge": return normalise(explainEnvelope(txAccountMerge(), opts));
    case "set-options-signer": return normalise(explainEnvelope(txSetOptionsAddSigner(), opts));
    case "change-trust-unlimited": return normalise(explainEnvelope(txChangeTrustUnlimited(), opts));
    case "path-payment-no-limit": return normalise(explainEnvelope(txPathPaymentStrictReceiveNoLimit(), opts));
    case "invoke-contract": return normalise(explainEnvelope(txInvokeContract(), opts));
    case "fee-bump": return normalise(explainEnvelope(txFeeBump(), opts));
    case "large-fee": return normalise(explainEnvelope(txLargeFee(), opts));
    case "many-ops": {
      const r = explainEnvelope(txManyOps(), opts);
      return { opCount: (r as { operations: unknown[] }).operations.length };
    }
    case "txbadseq": return decodeResultXdr(resultXdr("txBadSeq"));
    case "payment-underfunded": return decodeResultXdr(resultXdrFailed("payment", "paymentUnderfunded"));
    default: throw new Error(`Unknown golden case: ${name}`);
  }
}

const goldenCases = [
  "payment-xlm",
  "payment-asset",
  "account-merge",
  "set-options-signer",
  "change-trust-unlimited",
  "path-payment-no-limit",
  "invoke-contract",
  "fee-bump",
  "large-fee",
  "many-ops",
  "txbadseq",
  "payment-underfunded",
];

describe("golden tests", () => {
  for (const name of goldenCases) {
    it(`${name} matches golden file`, () => {
      const got = actual(name);
      const want = loadGolden(name);
      assert.deepStrictEqual(got, want);
    });
  }
});
