/**
 * Pre-send check: look at real account state and say what is likely to go wrong.
 * Never says "will fail" — every finding is worded "likely".
 *
 * Ledger state is read only through raw JSON-RPC `getLedgerEntries`, with the
 * ledger keys built with the Stellar SDK (account keys and trustline keys).
 * Time bounds are compared against the close time reported by the RPC's
 * `getLatestLedger`, never against the local clock.
 *
 * State changes from earlier operations in a multi-operation transaction are
 * not simulated: each operation is checked against the snapshot taken before
 * any of them is applied, and the result says so when there is more than one
 * operation.
 */

import {
  Asset,
  FeeBumpTransaction,
  Keypair,
  Transaction,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import type { Operation } from "@stellar/stellar-sdk";
import type { RpcCallFn } from "./types.js";
import { rpcCall as defaultRpcCall } from "./rpc.js";
import { shortKey } from "./format.js";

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

/**
 * The documented severity for each finding code.
 * This is the single source of truth: `docs/checks.md` is generated from this
 * table (the markdown table must match it exactly), and the test asserts it.
 *
 * Rationale for severities:
 *   danger — the network will reject or fail the transaction if the condition holds
 *   warn   — the condition is a problem but may still allow submission (e.g. fee
 *            may still be accepted by some validators; check is incomplete so the
 *            tool cannot be sure)
 */
export const CHECK_SEVERITY: Readonly<Record<CheckCode, CheckSeverity>> = {
  LIKELY_BAD_SEQUENCE: "danger",
  LIKELY_UNDERFUNDED_NATIVE: "danger",
  LIKELY_UNDERFUNDED_ASSET: "danger",
  LIKELY_NO_TRUSTLINE: "danger",
  LIKELY_NO_DESTINATION: "danger",
  TIME_BOUNDS_EXPIRED: "danger",
  TIME_BOUNDS_NOT_YET_VALID: "warn",
  FEE_BELOW_MINIMUM: "warn",
  CHECK_INCOMPLETE: "warn",
};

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
  /** Documented default: 100 stroops. Overridable for tests and other networks. */
  baseFeeStroops?: number;
  /** Documented default: 5,000,000 stroops (0.5 XLM). Overridable for tests. */
  baseReserveStroops?: number;
}

export interface CheckResult {
  findings: CheckFinding[];
}

/**
 * Converts a decimal XLM amount string (for example "0.1" or "5.0000000") to
 * an exact integer number of stroops. Throws on anything that is not a plain
 * decimal with at most seven fractional digits.
 */
function stroopsFromDecimalString(value: string): bigint {
  const match = /^(-?)(\d+)(?:\.(\d{1,7})?)?$/.exec(value.trim());
  if (!match) {
    throw new Error(`cannot read amount "${value}" as a stroop count`);
  }
  const negative = match[1] === "-";
  const whole = match[2] ?? "0";
  const fraction = (match[3] ?? "").padEnd(7, "0");
  const stroops = BigInt(whole) * 10_000_000n + BigInt(fraction);
  return negative ? -stroops : stroops;
}

/**
 * A single payment or create-account operation narrowed to its real shape.
 * Every other operation kind is reported as CHECK_INCOMPLETE instead of being
 * guessed at.
 */
type CheckedOperation =
  | {
      type: "payment";
      source?: string;
      destination: string;
      asset: Asset;
      amountStroops: bigint;
    }
  | {
      type: "createAccount";
      source?: string;
      destination: string;
      startingBalanceStroops: bigint;
    }
  | {
      type: "other";
      unsupportedKind: string;
      source?: string;
    };

interface ParsedOperation {
  kind: string;
  source?: string;
  op: CheckedOperation;
}

interface ParsedTransaction {
  source: string;
  feeStroops: bigint;
  sequence: bigint;
  timeBounds: { minTime: bigint; maxTime: bigint } | null;
  operations: ParsedOperation[];
}

/**
 * Reads the arm name of an XDR union switch whose accessor returns either the
 * raw numeric switch value or an enum member carrying a `name`.
 */
function armName(switchValue: unknown): string {
  if (typeof switchValue === "object" && switchValue !== null && "name" in switchValue) {
    const name = (switchValue as { name?: unknown }).name;
    return typeof name === "string" ? name : "";
  }
  return "";
}

function severityFor(code: CheckCode): CheckSeverity {
  return CHECK_SEVERITY[code];
}

function finding(
  code: CheckCode,
  sentence: string,
  detail: Record<string, unknown>
): CheckFinding {
  return { code, severity: severityFor(code), sentence, detail };
}

function parseEnvelope(xdrBase64: string, networkPassphrase: string) {
  if (!xdrBase64 || typeof xdrBase64 !== "string") {
    throw new Error("xdrBase64 must be a non-empty string");
  }
  try {
    return TransactionBuilder.fromXDR(xdrBase64, networkPassphrase);
  } catch (err) {
    throw new Error(
      `Failed to parse XDR: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

function normaliseOperation(op: Operation): ParsedOperation {
  const source = op.source;
  if (op.type === "payment") {
    return {
      kind: "payment",
      source,
      op: {
        type: "payment",
        source,
        destination: op.destination,
        asset: op.asset,
        amountStroops: stroopsFromDecimalString(op.amount),
      },
    };
  }
  if (op.type === "createAccount") {
    return {
      kind: "createAccount",
      source,
      op: {
        type: "createAccount",
        source,
        destination: op.destination,
        startingBalanceStroops: stroopsFromDecimalString(op.startingBalance),
      },
    };
  }
  return {
    kind: op.type,
    source,
    op: { type: "other", unsupportedKind: op.type, source },
  };
}

function parseTransaction(
  parsed: Transaction | FeeBumpTransaction,
  networkPassphrase: string
): { tx: ParsedTransaction; feeBumpWrapper: boolean } {
  if (parsed instanceof FeeBumpTransaction) {
    // The inner transaction carries the operations; the wrapper's fee semantics
    // (feeSource plus inner fee) are not covered by the documented rules.
    const inner = parseTransaction(parsed.innerTransaction, networkPassphrase);
    return { tx: inner.tx, feeBumpWrapper: true };
  }
  const tx = parsed as Transaction;
  const timeBounds = tx.timeBounds
    ? {
        minTime: BigInt(tx.timeBounds.minTime),
        maxTime: BigInt(tx.timeBounds.maxTime),
      }
    : null;
  return {
    tx: {
      source: tx.source,
      feeStroops: BigInt(tx.fee),
      sequence: BigInt(tx.sequence),
      timeBounds,
      operations: tx.operations.map(normaliseOperation),
    },
    feeBumpWrapper: false,
  };
}

// ----- ledger key builders (SDK-built, raw JSON-RPC only) --------------------

function publicKeyXdr(address: string): xdr.PublicKey {
  return xdr.PublicKey.publicKeyTypeEd25519(
    Keypair.fromPublicKey(address).rawPublicKey()
  );
}

export function accountLedgerKey(address: string): string {
  return xdr.LedgerKey.account(
    new xdr.LedgerKeyAccount({ accountId: publicKeyXdr(address) })
  ).toXDR("base64");
}

export function trustlineLedgerKey(address: string, asset: Asset): string {
  return xdr.LedgerKey.trustline(
    new xdr.LedgerKeyTrustLine({
      accountId: publicKeyXdr(address),
      asset: asset.toTrustLineXDRObject(),
    })
  ).toXDR("base64");
}

// ----- RPC reads --------------------------------------------------------------

interface LedgerEntryPayload {
  /** The base64 XDR of the entry, taken from the live-observed `xdr` field. */
  entryXdr: string;
}

async function readLedgerEntries(
  rpcFn: RpcCallFn,
  url: string,
  keys: string[]
): Promise<LedgerEntryPayload[]> {
  const res = await rpcFn(url, "getLedgerEntries", { keys });
  const entries = (res as { entries?: unknown })?.entries;
  if (!Array.isArray(entries)) {
    throw new Error("getLedgerEntries returned no entries array");
  }
  const out: LedgerEntryPayload[] = [];
  for (const entry of entries) {
    if (entry === null || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    // The live server names the payload field "xdr"; some deployments use "data".
    const payload =
      typeof record["xdr"] === "string"
        ? record["xdr"]
        : typeof record["data"] === "string"
          ? record["data"]
          : undefined;
    if (payload !== undefined) out.push({ entryXdr: payload });
  }
  return out;
}

interface AccountState {
  balanceStroops: bigint;
  sequence: bigint;
  numSubEntries: number;
  sellingLiabilitiesStroops: bigint;
}

function accountStateFromEntry(entryXdr: string): AccountState | null {
  const data = xdr.LedgerEntryData.fromXDR(entryXdr, "base64");
  if (armName(data.switch()) !== "account") return null;
  const account = data.account();
  let sellingLiabilities = 0n;
  try {
    const ext = account.ext();
    // The ext union's switch accessor returns the raw arm value; the v1 arm is 1.
    if (Number(ext.switch()) === 1) {
      const liabilities = ext.v1().liabilities();
      sellingLiabilities = BigInt(liabilities.selling().toString());
    }
  } catch {
    // Accounts with no v1 extension carry no liabilities fields.
  }
  return {
    balanceStroops: BigInt(account.balance().toString()),
    sequence: BigInt(account.seqNum().toString()),
    numSubEntries: Number(account.numSubEntries()),
    sellingLiabilitiesStroops: sellingLiabilities,
  };
}

function trustlineBalanceFromEntry(entryXdr: string): bigint | null {
  const data = xdr.LedgerEntryData.fromXDR(entryXdr, "base64");
  if (armName(data.switch()) !== "trustline") return null;
  const trustline = data.trustLine();
  return BigInt(trustline.balance().toString());
}

async function latestLedgerCloseTimeSeconds(
  rpcFn: RpcCallFn,
  url: string
): Promise<bigint | undefined> {
  const res = await rpcFn(url, "getLatestLedger", {});
  const record = (res ?? {}) as Record<string, unknown>;
  // The live server returns closeTime as epoch seconds in a string field.
  const raw =
    typeof record["closeTime"] === "string" || typeof record["closeTime"] === "number"
      ? record["closeTime"]
      : typeof record["timestamp"] === "string" || typeof record["timestamp"] === "number"
        ? record["timestamp"]
        : undefined;
  if (raw === undefined) return undefined;
  const value = BigInt(raw);
  return value > 0n ? value : undefined;
}

// ----- the check ---------------------------------------------------------------

export async function checkEnvelope(
  xdrBase64: string,
  options: CheckOptions
): Promise<CheckResult> {
  const rpcFn: RpcCallFn = options.rpcCallOverride ?? defaultRpcCall;
  const baseFee = BigInt(options.baseFeeStroops ?? DEFAULT_BASE_FEE_STROOPS);
  const baseReserve = BigInt(
    options.baseReserveStroops ?? DEFAULT_BASE_RESERVE_STROOPS
  );

  const parsed = parseEnvelope(xdrBase64, options.networkPassphrase);
  const { tx, feeBumpWrapper } = parseTransaction(parsed, options.networkPassphrase);

  const findings: CheckFinding[] = [];

  if (feeBumpWrapper) {
    findings.push(
      finding(
        CHECK_CODES.CHECK_INCOMPLETE,
        "This is a fee-bump wrapper; only the inner transaction is checked and the wrapper's fee and fee-source semantics are not covered.",
        { reason: "fee-bump wrappers are not covered" }
      )
    );
  }

  if (tx.timeBounds) {
    let closeTime: bigint | undefined;
    try {
      closeTime = await latestLedgerCloseTimeSeconds(rpcFn, options.rpcUrl);
    } catch {
      closeTime = undefined;
    }
    if (closeTime === undefined) {
      findings.push(
        finding(
          CHECK_CODES.CHECK_INCOMPLETE,
          "Could not read the latest ledger close time from the RPC, so time bounds could not be checked.",
          { reason: "getLatestLedger returned no usable close time" }
        )
      );
    } else {
      const closeTimeIso = new Date(Number(closeTime) * 1000).toISOString();
      if (tx.timeBounds.maxTime !== 0n && tx.timeBounds.maxTime <= closeTime) {
        findings.push(
          finding(
            CHECK_CODES.TIME_BOUNDS_EXPIRED,
            `Transaction likely expired: maxTime ${new Date(
              Number(tx.timeBounds.maxTime) * 1000
            ).toISOString()} is at or before the latest ledger close time ${closeTimeIso}.`,
            {
              maxTime: tx.timeBounds.maxTime.toString(),
              closeTimeSeconds: closeTime.toString(),
            }
          )
        );
      }
      if (tx.timeBounds.minTime !== 0n && tx.timeBounds.minTime > closeTime) {
        findings.push(
          finding(
            CHECK_CODES.TIME_BOUNDS_NOT_YET_VALID,
            `Transaction likely not yet valid: minTime ${new Date(
              Number(tx.timeBounds.minTime) * 1000
            ).toISOString()} is after the latest ledger close time ${closeTimeIso}.`,
            {
              minTime: tx.timeBounds.minTime.toString(),
              closeTimeSeconds: closeTime.toString(),
            }
          )
        );
      }
    }
  }

  let account: AccountState | undefined;
  try {
    const entries = await readLedgerEntries(rpcFn, options.rpcUrl, [
      accountLedgerKey(tx.source),
    ]);
    account = entries[0] ? accountStateFromEntry(entries[0].entryXdr) ?? undefined : undefined;
  } catch {
    account = undefined;
  }

  if (!account) {
    findings.push(
      finding(
        CHECK_CODES.CHECK_INCOMPLETE,
        `Could not read the source account ${shortKey(tx.source)} from the ledger, so sequence, balance, sub-entry and payment checks are unavailable.`,
        { account: tx.source, reason: "getLedgerEntries returned no account entry" }
      )
    );
  } else {
    if (account.sequence + 1n !== tx.sequence) {
      findings.push(
        finding(
          CHECK_CODES.LIKELY_BAD_SEQUENCE,
          `Transaction sequence ${tx.sequence} is likely wrong: the account's current sequence is ${account.sequence}, so the next transaction should use sequence ${account.sequence + 1n}.`,
          {
            account: tx.source,
            transactionSequence: tx.sequence.toString(),
            currentSequence: account.sequence.toString(),
            expectedNextSequence: (account.sequence + 1n).toString(),
          }
        )
      );
    }

    const minimumBalance =
      baseReserve * (2n + BigInt(account.numSubEntries));
    const spendable =
      account.balanceStroops -
      account.sellingLiabilitiesStroops -
      minimumBalance -
      tx.feeStroops;

    for (const parsedOp of tx.operations) {
      const op = parsedOp.op;
      const opSource = op.source ?? tx.source;

      if (op.type === "payment") {
        if (op.asset.isNative()) {
          if (spendable < op.amountStroops) {
            findings.push(
              finding(
                CHECK_CODES.LIKELY_UNDERFUNDED_NATIVE,
                `Native payment of ${op.amountStroops} stroops likely exceeds what ${shortKey(opSource)} can spend: balance ${account.balanceStroops} stroops minus selling liabilities ${account.sellingLiabilitiesStroops} stroops minus minimum balance ${minimumBalance} stroops (base reserve ${baseReserve} stroops × (2 + ${account.numSubEntries} sub-entries)) minus fee ${tx.feeStroops} stroops leaves ${spendable} stroops. Buying liabilities and trustline selling liabilities are not read separately.`,
                {
                  operation: "payment",
                  asset: "XLM",
                  amount: op.amountStroops.toString(),
                  source: opSource,
                  destination: op.destination,
                  balance: account.balanceStroops.toString(),
                  numSubEntries: account.numSubEntries,
                  baseReserve: baseReserve.toString(),
                  minimumBalance: minimumBalance.toString(),
                  sellingLiabilities: account.sellingLiabilitiesStroops.toString(),
                  fee: tx.feeStroops.toString(),
                  spendable: spendable.toString(),
                }
              )
            );
          }
        } else {
          const asset = op.asset;
          const issuer = asset.getIssuer();
          const code = asset.getCode();
          if (opSource !== issuer) {
            let trustlineBalance: bigint | null | undefined;
            try {
              const entries = await readLedgerEntries(rpcFn, options.rpcUrl, [
                trustlineLedgerKey(opSource, asset),
              ]);
              trustlineBalance = entries[0]
                ? trustlineBalanceFromEntry(entries[0].entryXdr)
                : null;
            } catch {
              trustlineBalance = undefined;
            }
            if (trustlineBalance === undefined) {
              findings.push(
                finding(
                  CHECK_CODES.CHECK_INCOMPLETE,
                  `Could not read the ${code} trustline of source ${shortKey(opSource)}, so the asset balance could not be compared with the payment amount.`,
                  {
                    operation: "payment",
                    asset: code,
                    source: opSource,
                    reason: "getLedgerEntries lookup failed",
                  }
                )
              );
            } else if (trustlineBalance === null) {
              findings.push(
                finding(
                  CHECK_CODES.CHECK_INCOMPLETE,
                  `Source ${shortKey(opSource)} has no ${code} trustline on the ledger, so the payment is likely to fail and the asset balance could not be compared.`,
                  {
                    operation: "payment",
                    asset: code,
                    source: opSource,
                    reason: "no trustline entry for the source",
                  }
                )
              );
            } else if (trustlineBalance < op.amountStroops) {
              findings.push(
                finding(
                  CHECK_CODES.LIKELY_UNDERFUNDED_ASSET,
                  `Asset payment of ${op.amountStroops} stroops of ${code} likely exceeds the ${code} trustline balance ${trustlineBalance} stroops of source ${shortKey(opSource)} (the source is not the issuer). Selling liabilities on the trustline are not read separately.`,
                  {
                    operation: "payment",
                    asset: code,
                    issuer,
                    amount: op.amountStroops.toString(),
                    source: opSource,
                    destination: op.destination,
                    trustlineBalance: trustlineBalance.toString(),
                  }
                )
              );
            }
          }
        }

        // Destination existence and destination trustline.
        let destinationExists: boolean | undefined;
        try {
          const entries = await readLedgerEntries(rpcFn, options.rpcUrl, [
            accountLedgerKey(op.destination),
          ]);
          destinationExists = entries.length > 0;
        } catch {
          destinationExists = undefined;
        }
        if (destinationExists === false) {
          findings.push(
            finding(
              CHECK_CODES.LIKELY_NO_DESTINATION,
              `Destination ${shortKey(op.destination)} likely does not exist on the ledger, so a payment to it is likely to fail.`,
              {
                operation: "payment",
                destination: op.destination,
                source: opSource,
              }
            )
          );
        } else if (destinationExists === undefined) {
          findings.push(
            finding(
              CHECK_CODES.CHECK_INCOMPLETE,
              `Could not confirm whether payment destination ${shortKey(op.destination)} exists.`,
              {
                operation: "payment",
                destination: op.destination,
                reason: "getLedgerEntries lookup failed",
              }
            )
          );
        } else if (!op.asset.isNative()) {
          const asset = op.asset;
          const issuer = asset.getIssuer();
          const code = asset.getCode();
          if (op.destination !== issuer) {
            let hasTrustline: boolean | undefined;
            try {
              const entries = await readLedgerEntries(rpcFn, options.rpcUrl, [
                trustlineLedgerKey(op.destination, asset),
              ]);
              hasTrustline = entries.length > 0;
            } catch {
              hasTrustline = undefined;
            }
            if (hasTrustline === false) {
              findings.push(
                finding(
                  CHECK_CODES.LIKELY_NO_TRUSTLINE,
                  `Destination ${shortKey(op.destination)} likely has no ${code} trustline (it is not the issuer), so the payment is likely to fail.`,
                  {
                    operation: "payment",
                    asset: code,
                    issuer,
                    destination: op.destination,
                    source: opSource,
                  }
                )
              );
            } else if (hasTrustline === undefined) {
              findings.push(
                finding(
                  CHECK_CODES.CHECK_INCOMPLETE,
                  `Could not confirm whether destination ${shortKey(op.destination)} holds a ${code} trustline.`,
                  {
                    operation: "payment",
                    asset: code,
                    destination: op.destination,
                    reason: "getLedgerEntries lookup failed",
                  }
                )
              );
            }
          }
        }
      } else if (op.type === "createAccount") {
        const cost = op.startingBalanceStroops + tx.feeStroops;
        if (spendable < cost) {
          findings.push(
            finding(
              CHECK_CODES.LIKELY_UNDERFUNDED_NATIVE,
              `Create account likely exceeds what ${shortKey(opSource)} can spend: starting balance ${op.startingBalanceStroops} stroops plus fee ${tx.feeStroops} stroops is ${cost} stroops, but only ${spendable} stroops is spendable (balance ${account.balanceStroops} stroops minus selling liabilities ${account.sellingLiabilitiesStroops} stroops minus minimum balance ${minimumBalance} stroops minus fee).`,
              {
                operation: "createAccount",
                source: opSource,
                destination: op.destination,
                startingBalance: op.startingBalanceStroops.toString(),
                fee: tx.feeStroops.toString(),
                minimumBalance: minimumBalance.toString(),
                spendable: spendable.toString(),
              }
            )
          );
        }
        let destinationExists: boolean | undefined;
        try {
          const entries = await readLedgerEntries(rpcFn, options.rpcUrl, [
            accountLedgerKey(op.destination),
          ]);
          destinationExists = entries.length > 0;
        } catch {
          destinationExists = undefined;
        }
        if (destinationExists === true) {
          findings.push(
            finding(
              CHECK_CODES.CHECK_INCOMPLETE,
              `Create-account destination ${shortKey(op.destination)} already exists on the ledger, so the operation is likely to fail; this sits outside the documented LIKELY_NO_DESTINATION rule, which covers missing payment destinations only.`,
              {
                operation: "createAccount",
                destination: op.destination,
                reason: "destination account already exists",
              }
            )
          );
        } else if (destinationExists === undefined) {
          findings.push(
            finding(
              CHECK_CODES.CHECK_INCOMPLETE,
              `Could not confirm whether create-account destination ${shortKey(op.destination)} exists.`,
              {
                operation: "createAccount",
                destination: op.destination,
                reason: "getLedgerEntries lookup failed",
              }
            )
          );
        }
      } else {
        findings.push(
          finding(
            CHECK_CODES.CHECK_INCOMPLETE,
            `Operation type "${op.unsupportedKind}" is not covered by the pre-send check; it was not evaluated against ledger state.`,
            { operation: op.unsupportedKind, source: opSource, reason: "unsupported operation kind" }
          )
        );
      }
    }
  }

  if (!feeBumpWrapper) {
    const minimumFee = baseFee * BigInt(Math.max(1, tx.operations.length));
    if (tx.feeStroops < minimumFee) {
      findings.push(
        finding(
          CHECK_CODES.FEE_BELOW_MINIMUM,
          `Fee of ${tx.feeStroops} stroops is likely below the minimum of ${minimumFee} stroops (base fee ${baseFee} stroops × ${Math.max(1, tx.operations.length)} operation${tx.operations.length === 1 ? "" : "s"}).`,
          {
            fee: tx.feeStroops.toString(),
            baseFee: baseFee.toString(),
            operationCount: Math.max(1, tx.operations.length),
            minimumFee: minimumFee.toString(),
          }
        )
      );
    }
  }

  if (tx.operations.length > 1) {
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
