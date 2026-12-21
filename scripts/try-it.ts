/**
 * One-command try-it: no arguments, no network.
 *
 * Run with: npm run try
 *
 * Builds the project if needed, prints the explanation for one committed
 * example envelope, then recomputes the transaction hash for one stored
 * evidence record and compares it with the hash the network returned.
 * Exits 0 when both parts succeed.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { explainEnvelope } from "../src/index.js";
import type {
  ExplainResult,
  FeeBumpExplainResult,
  OperationSummary,
} from "../src/types.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const root = resolve(__dirname, "../..");

interface RunRecord {
  id: string;
  description: string;
  networkPassphrase: string;
  txHash: string | null;
  signedEnvelopeXdr: string | null;
}

function ensureBuild(): void {
  if (existsSync(resolve(root, "dist/src/cli.js"))) return;
  console.log("dist/src/cli.js missing — running npm run build first");
  const run = spawnSync("npm", ["run", "build"], { cwd: root, stdio: "inherit" });
  if (run.status !== 0) {
    console.error("npm run build failed");
    process.exit(1);
  }
}

function envelopeLines(result: ExplainResult | FeeBumpExplainResult): string[] {
  const lines: string[] = [];
  const classic = (r: ExplainResult): string[] => {
    const out = [
      "Transaction",
      `  Network    : ${r.network}`,
      `  Source     : ${r.source}`,
      `  Fee        : ${r.fee}`,
      `  Memo       : ${r.memo}`,
    ];
    if (r.timeBounds) {
      out.push(`  Valid from : ${r.timeBounds.minTime ?? "no start limit"}`);
      out.push(`  Valid to   : ${r.timeBounds.maxTime ?? "no expiry"}`);
    }
    out.push("");
    out.push(`Operations (${r.operations.length}):`);
    r.operations.forEach((op: OperationSummary, i: number) => {
      out.push(`  ${i + 1}. ${op.sentence}`);
      if (op.sourceOverride) out.push(`     (source: ${op.sourceOverride})`);
    });
    const flags = [...r.flags];
    for (const op of r.operations) flags.push(...op.flags);
    if (flags.length > 0) {
      out.push("");
      out.push("Risk flags:");
      for (const f of flags) out.push(`  [${f.severity.toUpperCase()}] [${f.code}] ${f.message}`);
    }
    return out;
  };
  if ("kind" in result && result.kind === "fee-bump") {
    lines.push("Fee-bump transaction");
    lines.push(...classic(result.inner));
    return lines;
  }
  lines.push(...classic(result as ExplainResult));
  return lines;
}

function main(): void {
  ensureBuild();

  const xdr = readFileSync(resolve(root, "examples/payment.xdr"), "utf8").trim();
  console.log("Example: examples/payment.xdr\n");
  console.log(envelopeLines(explainEnvelope(xdr, { networkPassphrase: Networks.TESTNET })).join("\n"));

  const records = JSON.parse(
    readFileSync(resolve(root, "evidence/run.json"), "utf8")
  ) as RunRecord[];
  const record = records.find(
    (r) => r.txHash && r.signedEnvelopeXdr && r.networkPassphrase === Networks.TESTNET
  );
  if (!record) {
    console.error("evidence/run.json holds no record with a stored hash and signed envelope");
    process.exit(1);
  }
  const tx = TransactionBuilder.fromXDR(
    record.signedEnvelopeXdr!,
    record.networkPassphrase
  ) as unknown as { hash(): { toString(encoding: "hex"): string } };
  const computed = tx.hash().toString("hex");

  console.log("\nEvidence hash check");
  console.log(`  Record           : ${record.id} — ${record.description}`);
  console.log(`  Stored txHash    : ${record.txHash}`);
  console.log(`  Recomputed hash  : ${computed}`);
  if (computed !== record.txHash) {
    console.error("  Result           : MISMATCH");
    process.exit(1);
  }
  console.log("  Result           : recomputed hash matches the stored evidence record");
}

main();
