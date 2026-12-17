#!/usr/bin/env node
/**
 * txexplain CLI
 *
 * Usage:
 *   txexplain tx <xdr> [--network testnet|public|<passphrase>] [--json]
 *   txexplain preview <xdr> --rpc <url> [--network ...] [--json]
 *   txexplain check <xdr> --rpc <url> [--network ...] [--json]
 *   txexplain hash <txhash> --rpc <url> [--json]
 *   txexplain result <resultXdr> [--json]
 *
 * XDR can be supplied as an argument or read from stdin by passing "-".
 * Exit codes: 0 success, 2 bad input, 3 network error, 4 not yet final.
 */

import { readFileSync } from "node:fs";
import { Networks } from "@stellar/stellar-sdk";
import { explainEnvelope } from "./explain-envelope.js";
import { previewInvoke } from "./preview-invoke.js";
import { checkEnvelope } from "./check.js";
import { explainFailure } from "./explain-failure.js";
import type {
  ExplainResult,
  FeeBumpExplainResult,
  OperationSummary,
  RiskFlag,
  PreviewResult,
  PreviewError,
  FailureResult,
  NotFinalResult,
  CheckResult,
} from "./types.js";

const isTTY = process.stdout.isTTY;

function coloured(text: string, code: number): string {
  if (!isTTY) return text;
  return `\x1b[${code}m${text}\x1b[0m`;
}
function bold(t: string) { return coloured(t, 1); }
function red(t: string) { return coloured(t, 31); }
function yellow(t: string) { return coloured(t, 33); }
function cyan(t: string) { return coloured(t, 36); }
function dim(t: string) { return coloured(t, 2); }

function severityLabel(s: string): string {
  if (s === "danger") return red(`[DANGER]`);
  if (s === "warn") return yellow(`[WARN]`);
  return dim(`[INFO]`);
}

function readXdr(arg: string): string {
  if (arg === "-") {
    return readFileSync("/dev/stdin", "utf8").trim();
  }
  return arg.trim();
}

function resolveNetwork(flag?: string): string {
  if (!flag) return Networks.TESTNET;
  const lower = flag.toLowerCase();
  if (lower === "testnet") return Networks.TESTNET;
  if (lower === "public" || lower === "mainnet") return Networks.PUBLIC;
  if (lower === "futurenet") return Networks.FUTURENET;
  return flag; // treat as raw passphrase
}

function parseArgs(argv: string[]): {
  command: string;
  xdr?: string;
  hash?: string;
  rpc?: string;
  network?: string;
  json: boolean;
} {
  const args = argv.slice(2);
  const command = args[0] ?? "";
  let xdr: string | undefined;
  let hash: string | undefined;
  let rpc: string | undefined;
  let network: string | undefined;
  let json = false;

  for (let i = 1; i < args.length; i++) {
    const a = args[i] ?? "";
    if (a === "--json") {
      json = true;
    } else if (a === "--network" || a === "-n") {
      network = args[++i];
    } else if (a === "--rpc" || a === "-r") {
      rpc = args[++i];
    } else if (!a.startsWith("--")) {
      if (command === "hash") {
        hash = a;
      } else {
        xdr = a;
      }
    }
  }

  return { command, xdr, hash, rpc, network, json };
}

function printEnvelope(result: ExplainResult | FeeBumpExplainResult): void {
  if ("kind" in result && result.kind === "fee-bump") {
    const fb = result;
    console.log(bold("Fee-bump transaction"));
    console.log(`  Fee source : ${fb.feeSource}`);
    console.log(`  Base fee   : ${fb.baseFee}`);
    if (fb.flags.length > 0) {
      console.log(bold("\nTransaction flags:"));
      for (const f of fb.flags) {
        console.log(`  ${severityLabel(f.severity)} ${f.message}`);
      }
    }
    console.log(bold("\nInner transaction:"));
    printEnvelope(fb.inner);
    return;
  }

  const r = result as ExplainResult;
  console.log(bold("Transaction"));
  console.log(`  Network    : ${r.network}`);
  console.log(`  Source     : ${r.source}`);
  console.log(`  Fee        : ${r.fee}`);
  console.log(`  Memo       : ${r.memo}`);
  if (r.timeBounds) {
    console.log(`  Valid from : ${r.timeBounds.minTime ?? "no start limit"}`);
    console.log(`  Valid to   : ${r.timeBounds.maxTime ?? "no expiry"}`);
  }

  console.log(bold(`\nOperations (${r.operations.length}):`));
  for (const [i, op] of r.operations.entries()) {
    printOperation(i + 1, op);
  }

  const allFlags = [...r.flags];
  for (const op of r.operations) allFlags.push(...op.flags);
  if (allFlags.length > 0) {
    console.log(bold("\nRisk flags:"));
    for (const f of allFlags) {
      console.log(`  ${severityLabel(f.severity)} [${f.code}] ${f.message}`);
    }
  }
}

function printOperation(n: number, op: OperationSummary): void {
  console.log(`  ${cyan(String(n) + ".")} ${op.sentence}`);
  if (op.sourceOverride) {
    console.log(dim(`     (source: ${op.sourceOverride})`));
  }
}

function printPreview(result: PreviewResult): void {
  console.log(bold("Contract preview"));
  console.log(`  Contract   : ${result.contractAddress}`);
  console.log(`  Function   : ${result.functionName}`);
  if (result.args.length > 0) {
    console.log(bold("\nArguments:"));
    for (const [i, arg] of result.args.entries()) {
      console.log(`  ${i + 1}. [${arg.type}] ${JSON.stringify(arg.value)}`);
    }
  }
  if (result.auth.length > 0) {
    console.log(bold("\nAuthorisation required:"));
    for (const a of result.auth) {
      console.log(`  ${a.address} must authorise "${a.function}"`);
      if (a.hasSubInvocations) {
        console.log(yellow("    (contains sub-invocations)"));
        printSubInvocations(a.subInvocations, 4);
      }
    }
  }
  console.log(bold("\nLedger footprint:"));
  console.log(`  Read-only  : ${result.footprint.readOnly} entries`);
  console.log(`  Read-write : ${result.footprint.readWrite} entries`);
  console.log(bold("\nFees:"));
  console.log(`  Min resource fee : ${result.fees.minResourceFee} stroops`);
  if (result.fees.instructions !== undefined) {
    console.log(`  Instructions     : ${result.fees.instructions}`);
  }
  if (result.events.length > 0) {
    console.log(bold("\nEvents:"));
    for (const e of result.events) {
      const contract = e.contractId ? ` (${e.contractId})` : "";
      console.log(`  [${e.type}]${contract} topics=${JSON.stringify(e.topics)} data=${JSON.stringify(e.data)}`);
    }
  }
}

function printSubInvocations(subs: { function: string; subInvocations: typeof subs }[], indent: number): void {
  for (const s of subs) {
    console.log(" ".repeat(indent) + `→ "${s.function}"`);
    if (s.subInvocations.length > 0) {
      printSubInvocations(s.subInvocations, indent + 2);
    }
  }
}

function printCheck(result: CheckResult): void {
  if (result.findings.length === 0) {
    console.log("No findings: nothing likely to go wrong based on current ledger state.");
    return;
  }
  console.log(`Check findings (${result.findings.length}):`);
  for (const f of result.findings) {
    console.log(`  ${severityLabel(f.severity)} [${f.code}] ${f.sentence}`);
  }
}

function printFailure(result: FailureResult): void {
  const { transactionCode, operationResults, contractErrors } = result;
  console.log(bold("Transaction result"));
  console.log(`  Code    : ${red(transactionCode.code)}`);
  console.log(`  What    : ${transactionCode.sentence}`);
  console.log(`  Try     : ${transactionCode.hint}`);
  if (operationResults.length > 0) {
    console.log(bold("\nOperation results:"));
    for (const [i, op] of operationResults.entries()) {
      console.log(`  ${i + 1}. [${op.code}] ${op.sentence}`);
      console.log(`     Try: ${op.hint}`);
    }
  }
  if (contractErrors.length > 0) {
    console.log(bold("\nContract errors:"));
    for (const e of contractErrors) {
      console.log(`  ${yellow(`[${e.category}]`)} ${e.sentence}`);
    }
  }
}

function printRiskFlags(flags: RiskFlag[]): void {
  for (const f of flags) {
    console.log(`  ${severityLabel(f.severity)} [${f.code}] ${f.message}`);
  }
}
void printRiskFlags; // used if needed

async function main(): Promise<void> {
  const { command, xdr: xdrArg, hash, rpc, network, json } = parseArgs(process.argv);

  if (!command || command === "help" || command === "--help") {
    printHelp();
    process.exit(0);
  }

  const networkPassphrase = resolveNetwork(network);

  if (command === "tx") {
    if (!xdrArg) {
      console.error("Error: XDR argument is required. Use - to read from stdin.");
      process.exit(2);
    }
    let xdr: string;
    try {
      xdr = readXdr(xdrArg);
    } catch {
      console.error("Error: could not read XDR from stdin.");
      process.exit(2);
    }

    let result: ExplainResult | FeeBumpExplainResult;
    try {
      result = explainEnvelope(xdr, { networkPassphrase });
    } catch (err) {
      console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(2);
    }

    if (json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      printEnvelope(result);
    }
    process.exit(0);
  }

  if (command === "preview") {
    if (!xdrArg) {
      console.error("Error: XDR argument is required.");
      process.exit(2);
    }
    if (!rpc) {
      console.error("Error: --rpc <url> is required for preview.");
      process.exit(2);
    }
    let xdrStr: string;
    try {
      xdrStr = readXdr(xdrArg);
    } catch {
      console.error("Error: could not read XDR from stdin.");
      process.exit(2);
    }

    let result: PreviewResult | PreviewError;
    try {
      result = await previewInvoke(xdrStr, { rpcUrl: rpc, networkPassphrase });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes("network") || msg.toLowerCase().includes("fetch")) {
        console.error(`Network error: ${msg}`);
        process.exit(3);
      }
      console.error(`Error: ${msg}`);
      process.exit(2);
    }

    if (json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      if (result.ok) {
        printPreview(result);
      } else {
        console.error(`Preview failed: ${result.reason}`);
        process.exit(2);
      }
    }
    process.exit(0);
  }

  if (command === "check") {
    if (!xdrArg) {
      console.error("Error: XDR argument is required. Use - to read from stdin.");
      process.exit(2);
    }
    if (!rpc) {
      console.error("Error: --rpc <url> is required for check.");
      process.exit(2);
    }
    let xdrStr: string;
    try {
      xdrStr = readXdr(xdrArg);
    } catch {
      console.error("Error: could not read XDR from stdin.");
      process.exit(2);
    }

    let result: CheckResult;
    try {
      result = await checkEnvelope(xdrStr, {
        rpcUrl: rpc,
        networkPassphrase: networkPassphrase,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes("network") || msg.toLowerCase().includes("fetch")) {
        console.error(`Network error: ${msg}`);
        process.exit(3);
      }
      console.error(`Error: ${msg}`);
      process.exit(2);
    }

    if (json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      printCheck(result);
    }
    process.exit(result.findings.length === 0 ? 0 : 1);
  }

  if (command === "hash") {
    if (!hash) {
      console.error("Error: transaction hash is required.");
      process.exit(2);
    }
    if (!rpc) {
      console.error("Error: --rpc <url> is required for hash lookup.");
      process.exit(2);
    }

    let result: FailureResult | NotFinalResult;
    try {
      result = await explainFailure({ hash }, { rpcUrl: rpc });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes("network") || msg.toLowerCase().includes("fetch")) {
        console.error(`Network error: ${msg}`);
        process.exit(3);
      }
      console.error(`Error: ${msg}`);
      process.exit(2);
    }

    if (result.state === "not_final") {
      if (json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(result.message);
      }
      process.exit(4);
    }

    if (json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      printFailure(result as FailureResult);
    }
    process.exit(0);
  }

  if (command === "result") {
    if (!xdrArg) {
      console.error("Error: result XDR argument is required.");
      process.exit(2);
    }
    let xdrStr: string;
    try {
      xdrStr = readXdr(xdrArg);
    } catch {
      console.error("Error: could not read XDR from stdin.");
      process.exit(2);
    }

    let result: FailureResult;
    try {
      const { decodeResultXdr } = await import("./explain-failure.js");
      result = decodeResultXdr(xdrStr);
    } catch (err) {
      console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(2);
    }

    if (json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      printFailure(result);
    }
    process.exit(0);
  }

  console.error(`Unknown command: "${command}". Run with no arguments for help.`);
  process.exit(2);
}

function printHelp(): void {
  console.log(`
txexplain — explains Stellar transactions in plain English

Usage:
  txexplain tx <xdr> [--network testnet|public|<passphrase>] [--json]
  txexplain preview <xdr> --rpc <url> [--network ...] [--json]
  txexplain check <xdr> --rpc <url> [--network ...] [--json]
  txexplain hash <txhash> --rpc <url> [--json]
  txexplain result <resultXdr> [--json]

Pass - as the XDR argument to read from stdin.

Exit codes:
  0  Success
  2  Bad input or parse error
  3  Network error
  4  Transaction not yet final (PENDING or NOT_FOUND)
`.trim());
}

main().catch((err) => {
  console.error(`Unexpected error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(2);
});
