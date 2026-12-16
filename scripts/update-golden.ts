/**
 * Regenerates the golden JSON files in test/fixtures/golden/.
 * Run with: npm run update-golden
 * Tests fail if the committed files differ from the generated ones.
 */

import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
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
} from "../test/fixtures/fixtures.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
// scripts are compiled to dist/scripts/ so we need to go up two levels to reach project root
const root = resolve(__dirname, "../..");
const goldenDir = resolve(root, "test/fixtures/golden");

if (!existsSync(goldenDir)) {
  mkdirSync(goldenDir, { recursive: true });
}

const opts = { networkPassphrase: Networks.TESTNET };

const cases: Array<{ name: string; data: unknown }> = [
  { name: "payment-xlm", data: explainEnvelope(txPayment(), opts) },
  { name: "payment-asset", data: explainEnvelope(txPaymentAsset(), opts) },
  { name: "account-merge", data: explainEnvelope(txAccountMerge(), opts) },
  { name: "set-options-signer", data: explainEnvelope(txSetOptionsAddSigner(), opts) },
  { name: "change-trust-unlimited", data: explainEnvelope(txChangeTrustUnlimited(), opts) },
  { name: "path-payment-no-limit", data: explainEnvelope(txPathPaymentStrictReceiveNoLimit(), opts) },
  { name: "invoke-contract", data: explainEnvelope(txInvokeContract(), opts) },
  { name: "fee-bump", data: explainEnvelope(txFeeBump(), opts) },
  { name: "large-fee", data: explainEnvelope(txLargeFee(), opts) },
  { name: "many-ops", data: (() => { const r = explainEnvelope(txManyOps(), opts); return { opCount: (r as { operations: unknown[] }).operations.length }; })() },
  { name: "txbadseq", data: decodeResultXdr(resultXdr("txBadSeq")) },
  { name: "payment-underfunded", data: decodeResultXdr(resultXdrFailed("payment", "paymentUnderfunded")) },
];

const checkMode = process.argv.includes("--check");
let drift = false;

for (const { name, data } of cases) {
  const json = JSON.stringify(data, null, 2) + "\n";
  const path = resolve(goldenDir, `${name}.json`);
  if (checkMode) {
    if (!existsSync(path)) {
      console.error(`Missing golden file: ${name}.json`);
      drift = true;
    } else {
      const existing = readFileSync(path, "utf8");
      if (existing !== json) {
        console.error(`Golden file differs: ${name}.json`);
        drift = true;
      }
    }
  } else {
    writeFileSync(path, json);
    console.log(`Wrote ${name}.json`);
  }
}

if (checkMode) {
  if (drift) {
    console.error("Golden files are stale. Run npm run update-golden to regenerate.");
    process.exit(1);
  }
  console.log("All golden files are up to date.");
}
