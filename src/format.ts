/**
 * Formatting utilities for amounts, keys, and assets.
 */

import { Asset } from "@stellar/stellar-sdk";

/** Maximum trustline limit (MAX_INT64 / 10^7). */
export const MAX_TRUSTLINE_LIMIT = "922337203685.4775807";

/**
 * Format a strops string as XLM with up to 7 decimals, trailing zeros stripped.
 * The SDK already returns amounts as decimal strings like "10.0000000".
 */
export function formatAmount(amount: string): string {
  // Remove trailing zeros after decimal point
  const n = parseFloat(amount);
  if (isNaN(n)) return amount;
  // Format to 7 decimal places then strip trailing zeros
  let s = n.toFixed(7);
  s = s.replace(/\.?0+$/, "");
  return s || "0";
}

/**
 * Format an asset as "XLM" or "CODE:GSHORT...WXYZ".
 */
export function formatAsset(asset: Asset): string {
  if (asset.isNative()) return "XLM";
  const issuer = asset.getIssuer();
  return `${asset.getCode()}:${shortKey(issuer)}`;
}

/**
 * Shorten a G... key to GABC…WXYZ form.
 */
export function shortKey(key: string): string {
  if (key.length <= 12) return key;
  return `${key.slice(0, 4)}…${key.slice(-4)}`;
}

/**
 * Shorten a contract C... address the same way.
 */
export function shortAddress(addr: string): string {
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 4)}…${addr.slice(-4)}`;
}

/**
 * Format a bigint or number as a plain string (no scientific notation).
 */
export function formatBigInt(v: bigint | number): string {
  if (typeof v === "bigint") return v.toString();
  return String(v);
}

/**
 * Format bytes as a hex string.
 */
export function formatBytes(v: Uint8Array | Buffer): string {
  return Buffer.from(v).toString("hex");
}

/**
 * Decode a potentially-unknown value returned by scValToNative into something
 * printable.  Addresses get shortened; bigints become strings; Uint8Arrays
 * become hex; everything else goes through JSON.stringify with a replacer.
 */
export function formatNativeValue(v: unknown): unknown {
  if (v === null || v === undefined) return v;
  if (typeof v === "bigint") return v.toString();
  if (v instanceof Uint8Array || Buffer.isBuffer(v)) return formatBytes(v as Uint8Array);
  if (typeof v === "string") {
    // Looks like a Stellar key?
    if (/^G[A-Z2-7]{55}$/.test(v) || /^C[A-Z2-7]{55}$/.test(v)) {
      return shortAddress(v);
    }
    return v;
  }
  if (Array.isArray(v)) return v.map(formatNativeValue);
  if (typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      out[k] = formatNativeValue(val);
    }
    return out;
  }
  return v;
}
