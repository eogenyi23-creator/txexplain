/**
 * Browser entry point for txexplain.
 *
 * Reuses explainEnvelope from src/ — no copied explanation logic. Everything
 * runs locally in the page: no server, no fetch, no external resource.
 */

import { Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { explainEnvelope } from "../../src/index.js";
import type {
  ExplainResult,
  FeeBumpExplainResult,
  OperationSummary,
  RiskFlag,
} from "../../src/types.js";
import { EXAMPLES } from "./generated/examples.js";

const EMPTY_INPUT_MESSAGE = "Paste a base64 transaction envelope first.";
const BAD_BASE64_MESSAGE = "That input is not valid base64.";
const ENVELOPE_ERROR_PREFIX = "Could not read this as a Stellar transaction envelope:";

function passphraseFor(select: HTMLSelectElement): string {
  return select.value === "public" ? Networks.PUBLIC : Networks.TESTNET;
}

function isBase64Shape(input: string): boolean {
  return /^[A-Za-z0-9+/=\s]+$/.test(input);
}

function decodeBase64(input: string): string | null {
  try {
    // atob tolerates some padding errors; round-trip through encodeURIComponent
    // is not needed for the page, we only need "did it decode at all".
    const binary = window.atob(input.replace(/\s+/g, ""));
    return binary.length >= 0 ? binary : null;
  } catch {
    return null;
  }
}

function envelopeText(
  result: ExplainResult | FeeBumpExplainResult
): string {
  const lines: string[] = [];

  const emitClassic = (r: ExplainResult): void => {
    lines.push("Transaction");
    lines.push(`  Network    : ${r.network}`);
    lines.push(`  Source     : ${r.source}`);
    lines.push(`  Fee        : ${r.fee}`);
    lines.push(`  Memo       : ${r.memo}`);
    if (r.timeBounds) {
      lines.push(`  Valid from : ${r.timeBounds.minTime ?? "no start limit"}`);
      lines.push(`  Valid to   : ${r.timeBounds.maxTime ?? "no expiry"}`);
    }
    lines.push("");
    lines.push(`Operations (${r.operations.length}):`);
    r.operations.forEach((op: OperationSummary, index: number) => {
      lines.push(`  ${index + 1}. ${op.sentence}`);
      if (op.sourceOverride) {
        lines.push(`     (source: ${op.sourceOverride})`);
      }
    });
    const allFlags = [...r.flags];
    for (const op of r.operations) allFlags.push(...op.flags);
    if (allFlags.length > 0) {
      lines.push("");
      lines.push("Risk flags:");
      for (const f of allFlags) {
        lines.push(`  [${severityLabel(f)}] [${f.code}] ${f.message}`);
      }
    }
  };

  if ("kind" in result && result.kind === "fee-bump") {
    lines.push("Fee-bump transaction");
    lines.push(`  Fee source : ${result.feeSource}`);
    lines.push(`  Base fee   : ${result.baseFee}`);
    if (result.flags.length > 0) {
      lines.push("");
      lines.push("Transaction flags:");
      for (const f of result.flags) {
        lines.push(`  [${severityLabel(f)}] ${f.message}`);
      }
    }
    lines.push("");
    lines.push("Inner transaction:");
    emitClassic(result.inner);
  } else {
    emitClassic(result as ExplainResult);
  }

  return lines.join("\n");
}

function severityLabel(flag: RiskFlag): string {
  return flag.severity.toUpperCase();
}

function showError(message: string): void {
  const output = requireElement("output");
  const error = requireElement("error");
  output.hidden = true;
  error.hidden = false;
  error.textContent = message;
}

function requireElement(id: string): HTMLElement {
  const el = window.document.getElementById(id);
  if (!el) throw new Error(`missing element #${id}`);
  return el;
}

function render(result: ExplainResult | FeeBumpExplainResult, hash: string): void {
  const error = requireElement("error");
  error.hidden = true;
  error.textContent = "";

  const explanation = requireElement("explanation") as HTMLPreElement;
  explanation.textContent = envelopeText(result);

  const flagsList = requireElement("flags");
  flagsList.replaceChildren();

  const allFlags: RiskFlag[] = [];
  if ("kind" in result && result.kind === "fee-bump") {
    allFlags.push(...result.flags, ...result.inner.flags);
    for (const op of result.inner.operations) allFlags.push(...op.flags);
  } else {
    const classic = result as ExplainResult;
    allFlags.push(...classic.flags);
    for (const op of classic.operations) allFlags.push(...op.flags);
  }

  if (allFlags.length === 0) {
    const item = window.document.createElement("li");
    item.textContent = "No risk flags for this envelope.";
    flagsList.append(item);
  } else {
    for (const flag of allFlags) {
      const item = window.document.createElement("li");
      const severity = window.document.createElement("span");
      severity.className = `severity severity-${flag.severity}`;
      severity.textContent = `[${severityLabel(flag)}]`;
      item.append(severity);
      item.append(` [${flag.code}] ${flag.message}`);
      flagsList.append(item);
    }
  }

  const hashElement = requireElement("hash");
  hashElement.textContent = hash;

  const jsonElement = requireElement("json") as HTMLPreElement;
  jsonElement.textContent = JSON.stringify(result, null, 2);

  requireElement("output").hidden = false;
}

function transactionHash(xdr: string, passphrase: string): string {
  const tx = TransactionBuilder.fromXDR(xdr, passphrase) as unknown as {
    hash(): { toString(encoding: "hex"): string };
  };
  return tx.hash().toString("hex");
}

function explain(): void {
  const textarea = requireElement("xdr") as HTMLTextAreaElement;
  const raw = textarea.value.trim();
  if (raw === "") {
    showError(EMPTY_INPUT_MESSAGE);
    return;
  }
  if (!isBase64Shape(raw)) {
    showError(BAD_BASE64_MESSAGE);
    return;
  }
  if (decodeBase64(raw) === null) {
    showError(BAD_BASE64_MESSAGE);
    return;
  }
  const passphrase = passphraseFor(
    requireElement("network") as HTMLSelectElement
  );
  let result: ExplainResult | FeeBumpExplainResult;
  let hash: string;
  try {
    result = explainEnvelope(raw, { networkPassphrase: passphrase });
    hash = transactionHash(raw, passphrase);
  } catch (err) {
    showError(
      `${ENVELOPE_ERROR_PREFIX} ${err instanceof Error ? err.message : String(err)}`
    );
    return;
  }
  render(result, hash);
}

function loadExample(exampleId: string): void {
  const example = EXAMPLES.find((e) => e.id === exampleId);
  if (!example) return;
  const textarea = requireElement("xdr") as HTMLTextAreaElement;
  textarea.value = example.xdr;
}

function copyJson(): void {
  const jsonElement = requireElement("json") as HTMLPreElement;
  const text = jsonElement.textContent ?? "";
  const status = requireElement("copy-status");
  const copied = (() => {
    try {
      if (window.document.queryCommandSupported?.("copy")) {
        const helper = window.document.createElement("textarea");
        helper.value = text;
        helper.setAttribute("readonly", "");
        helper.style.position = "fixed";
        helper.style.left = "-9999px";
        window.document.body.append(helper);
        helper.select();
        const ok = window.document.execCommand("copy");
        helper.remove();
        return ok;
      }
    } catch {
      // fall through to the status message below
    }
    return false;
  })();
  status.textContent = copied
    ? "JSON copied."
    : "JSON shown below — select it to copy.";
  jsonElement.hidden = false;
}

function wire(): void {
  requireElement("explain").addEventListener("click", explain);
  requireElement("copy-json").addEventListener("click", copyJson);
  for (const example of EXAMPLES) {
    requireElement(`example-${example.id}`).addEventListener("click", () =>
      loadExample(example.id)
    );
  }
}

wire();
