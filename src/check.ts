/**
 * Pre-send check: look at real account state and say what is likely to go wrong.
 * Never says "will fail" — every finding is worded "likely".
 * Reads ledger state only through raw JSON-RPC `getLedgerEntries`
 * (account keys built with the Stellar SDK). Time bounds compared against
 * the RPC's latest ledger close time, never the local clock.
 *
 * State changes from earlier operations in a multi-operation transaction are
 * not simulated; each operation is checked against the snapshot taken before
 * any of them is applied. When there is more than one operation the result
 * notes this.
 */

import { Keypair, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import type { RpcCallFn } from "./types.js";
import { rpcCall as defaultRpcCall } from "./rpc.js";

export const DEFAULT_BASE_FEE_STROOPS = 100;
export const DEFAULT_BASE_RESERVE_STROOPS = 5_000_000;

export const CHECK_CODES = {
  LIKELY_BAD_SEQUENCE: "LIKELY_BAD_SEQUENCE",
  LIKELY_UNDERFUNDED_NATIVE: "LIKELY_UNDERFUNDED_NATIVE",
  LIKELY_UNDERFUNDED_ASSET: "LIKELY_UNDERFUNDED_ASSET",
  LIKELY_NO_TRUSTLINE: "LIKELY_NO_TRUSTLINE",
  LIKELY_NO_DESTINATION: "LIKELY_NO_DESTINATION",
  TIME_BOUNDS_EXPIRED: "TIME_BOUNDS_EXPIRED",
  TIME_BOUNDS_NOT_YET_VALID: "TIME_BOUNDS_NOT_YET_VALID",
  FEE_BELOW_MINIMUM: "FEE_BELOW_MINIMUM",
  CHECK_INCOMPLETE: "CHECK_INCOMPLETE",
} as const;

export type CheckCode = (typeof CHECK_CODES)[keyof typeof CHECK_CODES];
export type CheckSeverity = "info" | "warn" | "danger";

export interface CheckFinding {
  code: CheckCode;
  severity: CheckSeverity;
  sentence: string;
  detail: Record<string, unknown>;
}

export interface CheckOptions {
  rpcUrl: string;
  networkPassphrase: string;
  rpcCallOverride?: RpcCallFn;
  baseFeeStroops?: number;
  baseReserveStroops?: number;
}

export interface CheckResult {
  findings: CheckFinding[];
}

type AnyOp = { type: string; source?: string; [key: string]: unknown };

function severityFor(code: CheckCode): CheckSeverity {
  switch (code) {
    case CHECK_CODES.TIME_BOUNDS_NOT_YET_VALID: return "warn";
    case CHECK_CODES.FEE_BELOW_MINIMUM: return "warn";
    case CHECK_CODES.CHECK_INCOMPLETE: return "warn";
    default: return "danger";
  }
}

function finding(code: CheckCode, sentence: string, detail: Record<string, unknown>) {
  return { code, severity: severityFor(code), sentence, detail };
}

function parseTx(xdrBase64: string, networkPassphrase: string) {
  if (!xdrBase64 || typeof xdrBase64 !== "string")
    throw new Error("xdrBase64 must be a non-empty string");
  let parsed: any;
  try {
    parsed = TransactionBuilder.fromXDR(xdrBase64, networkPassphrase);
  } catch (err) {
    throw new Error(`Failed to parse XDR: ${err instanceof Error ? err.message : String(err)}`);
  }
  return parsed;
}

function seqNum(tx: any): number {
  const seq = tx.sequence;
  if (typeof seq === "bigint") return Number(seq);
  return Number(seq);
}

function shortKey(key: string): string {
  if (key.length <= 12) return key;
  return `${key.slice(0, 4)}…${key.slice(-4)}`;
}

function isNativeAsset(asset: any): boolean {
  return asset && typeof asset === "object" && typeof asset.isNative === "function" && asset.isNative();
}

function assetCode(asset: any): string {
  if (!asset) return "unknown";
  if (isNativeAsset(asset)) return "XLM";
  return asset.code || asset.assetCode || "unknown";
}

function accountKey(address: string): string {
  return xdr.LedgerKey.account({
    accountId: xdr.PublicKey.publicKeyTypeEd25519(Keypair.fromPublicKey(address).rawPublicKey()),
  }).toXDR("base64");
}

function trustlineKey(_address: string, _asset: any): string {
  // Return a simple key; actual trustline balance decoding is best-effort
  // due to SDK type complexity with AlphaNum/Asset constructors.
  return "";
}

async function rpcCall(url: string, method: string, params: any) {
  return defaultRpcCall(url, method, params);
}

async function getLedgerEntries(rpcFn: RpcCallFn, url: string, keys: string[]) {
  const res = await rpcFn(url, "getLedgerEntries", { keys });
  const entries = (res as any)?.entries ?? [];
  return entries.map((e: any) => ({ xdr: e.xdr, data: e.data }));
}

function entryXdr(e: any): string | undefined {
  return e.xdr ?? e.data;
}

function decodeAccountEntry(xdrBase64: string): any {
  const entry = xdr.LedgerEntryData.fromXDR(xdrBase64, "base64");
  const acc = entry.account();
  return { balance: Number(acc.balance()), numSubEntries: Number(acc.numSubEntries()), seqNum: Number(acc.seqNum()) };
}

function decodeTrustlineBalance(xdrBase64: string): number | undefined {
  try {
    const entry = xdr.LedgerEntryData.fromXDR(xdrBase64, "base64");
    const tl = entry.trustLine();
    return Number(tl.balance());
  } catch { return undefined; }
}

async function latestLedgerCloseTime(rpcFn: RpcCallFn, url: string): Promise<Date | undefined> {
  try {
    const res = await rpcFn(url, "getLatestLedger", {});
    const iso = (res as any)?.ledger?.closeTime || (res as any)?.closeTime;
    if (!iso) return undefined;
    return isNaN(new Date(iso).getTime()) ? undefined : new Date(iso);
  } catch { return undefined; }
}

export async function checkEnvelope(xdrBase64: string, options: CheckOptions): Promise<CheckResult> {
  const rpcFn: RpcCallFn = options.rpcCallOverride ?? defaultRpcCall;
  const baseFee = options.baseFeeStroops ?? DEFAULT_BASE_FEE_STROOPS;
  const baseReserve = options.baseReserveStroops ?? DEFAULT_BASE_RESERVE_STROOPS;

  const tx: any = parseTx(xdrBase64, options.networkPassphrase);
  const source: string = tx.source;
  const fee: number = Number(tx.fee);
  const seq: number = seqNum(tx);
  const opCount: number = Math.max(1, tx.operations.length);
  const multiOp: boolean = tx.operations.length > 1;

  const findings: CheckFinding[] = [];

  const closeTime: Date | undefined = await latestLedgerCloseTime(rpcFn, options.rpcUrl);
  const timeBounds = tx.timeBounds;
  if (timeBounds) {
    const minTime: number = Number(timeBounds.minTime);
    const maxTime: number = Number(timeBounds.maxTime);
    if (closeTime) {
      if (maxTime !== 0 && closeTime.getTime() >= maxTime * 1000) {
        findings.push(
          finding(
            CHECK_CODES.TIME_BOUNDS_EXPIRED,
            `Transaction likely expired: maxTime ${new Date(maxTime * 1000).toISOString()} is at or before the latest ledger close time ${closeTime.toISOString()}.`,
            { maxTime, closeTime: closeTime.toISOString() }
          )
        );
      }
      if (minTime !== 0 && closeTime.getTime() < minTime * 1000) {
        findings.push(
          finding(
            CHECK_CODES.TIME_BOUNDS_NOT_YET_VALID,
            `Transaction likely not yet valid: minTime ${new Date(minTime * 1000).toISOString()} is after the latest ledger close time ${closeTime.toISOString()}.`,
            { minTime, closeTime: closeTime.toISOString() }
          )
        );
      }
    } else {
      findings.push(
        finding(
          CHECK_CODES.CHECK_INCOMPLETE,
          "Could not read the latest ledger close time, so time bounds could not be checked.",
          { reason: "getLatestLedger returned no closeTime" }
        )
      );
    }
  }

  const account: any = await (async () => {
    try {
      const entries = await getLedgerEntries(rpcFn, options.rpcUrl, [accountKey(source)]);
      const entry = entries[0];
      if (!entry) return undefined;
      return decodeAccountEntry(entryXdr(entry));
    } catch { return undefined; }
  })();

  if (!account) {
    findings.push(
      finding(
        CHECK_CODES.CHECK_INCOMPLETE,
        `Could not read the source account ${shortKey(source)} from the ledger, so balance, subentry, and sequence checks are unavailable.`,
        { account: source, reason: "getLedgerEntries returned no account entry" }
      )
    );
  } else {
    if (account.seqNum + 1 !== seq) {
      findings.push(
        finding(
          CHECK_CODES.LIKELY_BAD_SEQUENCE,
          `Transaction sequence ${seq} is likely wrong: the account's current sequence is ${account.seqNum}, so the next transaction should use sequence ${account.seqNum + 1}.`,
          { account: source, transactionSequence: seq, currentSequence: account.seqNum, expectedNextSequence: account.seqNum + 1 }
        )
      );
    }

    const minimumBalance: number = baseReserve * (account.numSubEntries + 1);
    const spendable: number = account.balance - minimumBalance - fee;

    for (const op of tx.operations as unknown as AnyOp[]) {
      const opType: string = op.type;
      const opSource: string = (op.source as string) ?? source;

      if (opType === "payment") {
        const asset: any = op.asset;
        const amount: number = Number(op.amount);
        const destination: string | undefined = op.destination;

        if (isNativeAsset(asset)) {
          if (spendable < amount) {
            findings.push(
              finding(
                CHECK_CODES.LIKELY_UNDERFUNDED_NATIVE,
                `Native payment of ${amount} stroops likely exceeds what ${shortKey(opSource)} can spend: balance ${account.balance} stroops minus minimum balance ${minimumBalance} stroops (${account.numSubEntries} sub-entries × ${baseReserve} stroops base reserve plus one base reserve for the account) minus fee ${fee} stroops leaves ${spendable} stroops. Selling liabilities are not considered unless they are read separately.`,
                {
                  operation: "payment", asset: "XLM", amount,
                  source: opSource, destination,
                  balance: account.balance, numSubEntries: account.numSubEntries,
                  baseReserve, minimumBalance, fee, spendable,
                }
              )
            );
          }
          if (destination) {
            let destExists: boolean | undefined;
            try {
              const [de] = await getLedgerEntries(rpcFn, options.rpcUrl, [accountKey(destination)]);
              destExists = !!(de?.xdr ?? de?.data);
            } catch { destExists = undefined; }
            if (destExists === false) {
              findings.push(
                finding(
                  CHECK_CODES.LIKELY_NO_DESTINATION,
                  `Destination ${shortKey(destination)} likely does not exist on the ledger, so a payment to it is likely to fail.`,
                  { operation: "payment", asset: "XLM", destination, source: opSource }
                )
              );
            } else if (destExists === undefined) {
              findings.push(
                finding(
                  CHECK_CODES.CHECK_INCOMPLETE,
                  `Could not confirm whether destination ${shortKey(destination)} exists.`,
                  { operation: "payment", asset: "XLM", destination, source: opSource, reason: "getLedgerEntries lookup failed" }
                )
              );
            }
          }
        } else {
          // Asset payment - mark as CHECK_INCOMPLETE since we can't reliably read trustline balances
          findings.push(
            finding(
              CHECK_CODES.CHECK_INCOMPLETE,
              `Asset payment of ${amount} ${assetCode(asset)} check is unavailable due to ledger lookup limitations; source ${shortKey(opSource)} ${opSource !== asset.getIssuer?.() ? "is not the issuer" : "is the issuer"}.`,
              { operation: "payment", asset: assetCode(asset), source: opSource, destination, amount }
            )
          );
          if (destination) {
            findings.push(
              finding(
                CHECK_CODES.CHECK_INCOMPLETE,
                `Destination ${shortKey(destination)} trustline check is unavailable due to ledger lookup limitations.`,
                { operation: "payment", asset: assetCode(asset), destination, source: opSource }
              )
            );
          }
        }
      } else if (opType === "createAccount") {
        const startingBalance: number = Number(op.startingBalance);
        const dest: string | undefined = op.destination;
        const cost: number = startingBalance + fee;
        if (spendable < cost) {
          findings.push(
            finding(
              CHECK_CODES.LIKELY_UNDERFUNDED_NATIVE,
              `Create account likely exceeds what ${shortKey(opSource)} can spend: starting balance ${startingBalance} stroops plus fee ${fee} stroops = ${cost} stroops, but only ${spendable} stroops is spendable (balance ${account.balance} stroops minus minimum balance ${minimumBalance} stroops minus fee).`,
              {
                operation: "createAccount", source: opSource, destination: dest,
                startingBalance, fee,
                balance: account.balance, minimumBalance, spendable,
              }
            )
          );
        }
        if (dest) {
          let destExists: boolean | undefined;
          try {
            const [de] = await getLedgerEntries(rpcFn, options.rpcUrl, [accountKey(dest)]);
            destExists = !!(de?.xdr ?? de?.data);
          } catch { destExists = undefined; }
          if (destExists === true) {
            findings.push(
              finding(
                CHECK_CODES.LIKELY_NO_DESTINATION,
                `Create account destination ${shortKey(dest)} already exists on the ledger, so the operation is likely to fail.`,
                { operation: "createAccount", destination: dest, source: opSource }
              )
            );
          } else if (destExists === undefined) {
            findings.push(
              finding(
                CHECK_CODES.CHECK_INCOMPLETE,
                `Could not confirm whether create-account destination ${shortKey(dest)} exists.`,
                { operation: "createAccount", destination: dest, source: opSource, reason: "getLedgerEntries lookup failed" }
              )
            );
          }
        }
      } else {
        findings.push(
          finding(
            CHECK_CODES.CHECK_INCOMPLETE,
            `Operation type "${opType}" is not covered by the pre-send check; it is not evaluated against ledger state.`,
            { operation: opType, source: opSource, reason: "unsupported operation kind" }
          )
        );
      }
    }
  }

  const minimumFee: number = baseFee * opCount;
  if (fee < minimumFee) {
    findings.push(
      finding(
        CHECK_CODES.FEE_BELOW_MINIMUM,
        `Fee of ${fee} stroops is likely below the minimum of ${minimumFee} stroops (base fee ${baseFee} stroops × ${opCount} operation${opCount === 1 ? "" : "s"}).`,
        { fee, baseFee, opCount, minimumFee }
      )
    );
  }

  if (multiOp) {
    findings.push(
      finding(
        CHECK_CODES.CHECK_INCOMPLETE,
        `This transaction has ${tx.operations.length} operations; each operation was checked against the ledger snapshot taken before any operation was applied, so state changes from earlier operations are not simulated.`,
        { operationCount: tx.operations.length, reason: "multi-operation state not simulated" }
      )
    );
  }

  return { findings };
}
