/**
 * Network helpers for the live testnet run.
 *
 * Every RPC call goes through the raw JSON-RPC helper in src/rpc.ts — never
 * through an SDK server client. Faucet funding uses plain HTTP GET.
 */

import { rpcCall } from "../../src/rpc.js";
import { Keypair, xdr } from "@stellar/stellar-sdk";

export const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";

export const RPC_URL =
  process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org";
export const FAUCET_URL =
  process.env.FRIENDBOT_URL ?? "https://friendbot.stellar.org";
export const HORIZON_URL =
  process.env.HORIZON_URL ?? "https://horizon-testnet.stellar.org";
export const POLL_DEADLINE_MS = Number(process.env.LIVE_DEADLINE_MS ?? 60_000);

export async function getLatestLedger(): Promise<number> {
  const res = (await rpcCall(RPC_URL, "getLatestLedger", {})) as {
    sequence?: number;
  };
  if (typeof res.sequence !== "number") {
    throw new Error(`getLatestLedger returned unexpected shape: ${JSON.stringify(res)}`);
  }
  return res.sequence;
}

export async function getSequence(address: string): Promise<string> {
  const kp = Keypair.fromPublicKey(address);
  const key = xdr.LedgerKey.account(
    new xdr.LedgerKeyAccount({
      accountId: xdr.PublicKey.publicKeyTypeEd25519(kp.rawPublicKey()),
    })
  ).toXDR("base64");
  const res = (await rpcCall(RPC_URL, "getLedgerEntries", {
    keys: [key],
  })) as {
    entries?: { xdr?: string; data?: string }[];
  };
  const entry = res.entries?.[0];
  // The RPC server returns the field as "xdr" (not "data"); accept both.
  const entryXdr = entry?.xdr ?? entry?.data;
  if (!entryXdr) {
    throw new Error(`getLedgerEntries returned no account entry for ${address}`);
  }
  const accountEntry = xdr.LedgerEntryData.fromXDR(
    entryXdr,
    "base64"
  ).account();
  return accountEntry.seqNum().toString();
}

export interface SendResult {
  status: string;
  hash?: string;
  errorResultXdr?: string;
  diagnosticEventsXdr?: string[];
  raw: unknown;
}

export async function sendTransaction(envelopeXdr: string): Promise<SendResult> {
  const res = (await rpcCall(RPC_URL, "sendTransaction", {
    transaction: envelopeXdr,
  })) as Record<string, unknown>;
  const trimmed: SendResult = {
    status: String(res.status ?? "UNKNOWN"),
    raw: res,
  };
  if (typeof res.hash === "string") trimmed.hash = res.hash;
  if (typeof res.errorResultXdr === "string") trimmed.errorResultXdr = res.errorResultXdr;
  if (Array.isArray(res.diagnosticEventsXdr)) trimmed.diagnosticEventsXdr = res.diagnosticEventsXdr as string[];
  return trimmed;
}

export async function simulateTransactionRaw(
  envelopeXdr: string
): Promise<unknown> {
  return rpcCall(RPC_URL, "simulateTransaction", {
    transaction: envelopeXdr,
    resourceConfig: { instructionLeeway: 3000000 },
  });
}

export interface FinalTx {
  status: "SUCCESS" | "FAILED" | "TIMEOUT";
  ledger?: number;
  resultXdr?: string;
  errorResultXdr?: string;
  diagnosticEventsXdr?: string[];
  raw: unknown;
}

/** Polls getTransaction until a terminal status or the deadline. */
export async function waitForFinalTransaction(
  hash: string
): Promise<FinalTx> {
  const deadline = Date.now() + POLL_DEADLINE_MS;
  let last: Record<string, unknown> = {};
  for (;;) {
    const res = (await rpcCall(RPC_URL, "getTransaction", { hash })) as Record<
      string,
      unknown
    >;
    last = res;
    const status = String(res.status ?? "UNKNOWN");
    if (status === "SUCCESS" || status === "FAILED") {
      const out: FinalTx = { status, raw: res };
      if (typeof res.ledger === "number") out.ledger = res.ledger;
      if (typeof res.resultXdr === "string") out.resultXdr = res.resultXdr;
      if (typeof res.errorResultXdr === "string") out.errorResultXdr = res.errorResultXdr;
      if (Array.isArray(res.diagnosticEventsXdr)) {
        out.diagnosticEventsXdr = res.diagnosticEventsXdr as string[];
      }
      return out;
    }
    if (status !== "PENDING" && status !== "NOT_FOUND") {
      // Unknown status: treat as terminal with raw payload for the report.
      return { status: "TIMEOUT", raw: res };
    }
    if (Date.now() > deadline) {
      void last;
      return { status: "TIMEOUT", raw: res };
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

export interface FaucetResult {
  httpStatus: number;
  hash?: string;
}

export async function fundViaFaucet(address: string): Promise<FaucetResult> {
  const url = `${FAUCET_URL}/?addr=${encodeURIComponent(address)}`;
  let lastError = "unknown error";
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await fetch(url);
      const bodyText = await res.text();
      let hash: string | undefined;
      try {
        const body = JSON.parse(bodyText) as Record<string, unknown>;
        if (typeof body.hash === "string") hash = body.hash;
      } catch {
        // faucet may answer with non-JSON on some errors; hash stays undefined
      }
      if (res.ok) return { httpStatus: res.status, hash };
      lastError = `HTTP ${res.status}: ${bodyText.slice(0, 120)}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`faucet funding failed for ${address}: ${lastError}`);
}

/** Trims a raw simulateTransaction result to the fields the tool reads. */
export function trimSimulation(sim: unknown): Record<string, unknown> {
  const s = (sim ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of [
    "error",
    "results",
    "result",
    "transactionData",
    "minResourceFee",
    "cost",
    "events",
    "restorePreamble",
    "stateChanges",
  ]) {
    if (s[key] !== undefined) out[key] = s[key];
  }
  return out;
}
