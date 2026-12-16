/**
 * Decodes a failed transaction and explains it in plain English.
 */

import { xdr } from "@stellar/stellar-sdk";
import type {
  FailureOptions,
  FailureResult,
  NotFinalResult,
  FailureEntry,
  ContractErrorEntry,
  RpcCallFn,
} from "./types.js";
import { lookupTxCode, lookupOpCode } from "./error-codes.js";
import { rpcCall as defaultRpcCall } from "./rpc.js";

/** Contract error categories that have generic explanations. */
const CONTRACT_ERROR_CATEGORIES: Record<string, string> = {
  Contract:
    "The contract returned an application-level error. The numeric code is defined by the contract itself; consult the contract documentation to interpret it.",
  WasmVm:
    "The WebAssembly VM encountered a fatal error (e.g. out of memory, invalid instruction). This usually indicates a contract bug.",
  Auth: "An authorisation check failed inside the contract. The caller may be missing a required signature or permission.",
  Budget:
    "The contract exceeded the CPU or memory budget allocated for this transaction.",
  Storage:
    "A storage operation failed (key not found, type mismatch, etc.).",
  Value:
    "A value conversion or type error occurred inside the contract.",
  Context:
    "An invalid operation was attempted relative to the host context.",
  Object:
    "An object handle was invalid or of the wrong type.",
  Crypto:
    "A cryptographic operation inside the contract failed.",
  Events:
    "An event emission failed inside the contract.",
  Ledger:
    "A ledger access error occurred (archived entry, missing entry, etc.).",
};

export async function explainFailure(
  input: { resultXdr?: string; hash?: string },
  options: FailureOptions
): Promise<FailureResult | NotFinalResult> {
  const rpcFn: RpcCallFn = options.rpcCallOverride ?? defaultRpcCall;

  let resultXdrB64: string;
  let diagnosticEventsXdr: string[] | undefined;

  if (input.hash) {
    if (!options.rpcUrl) {
      throw new Error("rpcUrl is required when providing a transaction hash");
    }
    const fetched = await fetchByHash(input.hash, options.rpcUrl, rpcFn);
    if ("state" in fetched && fetched.state === "not_final") {
      return fetched as NotFinalResult;
    }
    resultXdrB64 = (fetched as { resultXdr: string; diagnosticEventsXdr?: string[] }).resultXdr;
    diagnosticEventsXdr = (fetched as { resultXdr: string; diagnosticEventsXdr?: string[] }).diagnosticEventsXdr;
  } else if (input.resultXdr) {
    resultXdrB64 = input.resultXdr;
  } else {
    throw new Error("Provide either resultXdr or hash");
  }

  return decodeResultXdr(resultXdrB64, diagnosticEventsXdr);
}

export function decodeResultXdr(
  resultXdrB64: string,
  diagnosticEventsXdr?: string[]
): FailureResult {
  let result: ReturnType<typeof xdr.TransactionResult.fromXDR>;
  try {
    result = xdr.TransactionResult.fromXDR(resultXdrB64, "base64");
  } catch (err) {
    throw new Error(
      `Failed to decode TransactionResult XDR: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  const txCodeName = result.result().switch().name as string;
  const txEntry = lookupTxCode(txCodeName);

  const operationResults: FailureEntry[] = [];
  let contractErrors: ContractErrorEntry[] = [];

  // Decode inner transaction for fee-bump results
  if (txCodeName === "txFeeBumpInnerFailed" || txCodeName === "txFeeBumpInnerSuccess") {
    let innerResult: FailureResult | undefined;
    try {
      const resultUnion = result.result() as unknown as {
        innerResultPair: () => {
          result: () => InnerTransactionResultXdr;
        };
      };
      const innerRes = resultUnion.innerResultPair().result();
      innerResult = explainInnerTransactionResult(innerRes);
    } catch {
      // Cannot decode the inner result — explain the wrapper only.
    }

    return {
      state: "explained",
      transactionCode: txEntry,
      operationResults: [],
      contractErrors,
      raw: resultXdrB64,
      innerResult,
    };
  }

  if (txCodeName === "txFailed" || txCodeName === "txSuccess") {
    const resultUnion = result.result() as unknown as { results: () => unknown[] };
    let opResultsArr: unknown[];
    try {
      opResultsArr = resultUnion.results();
    } catch {
      opResultsArr = [];
    }
    operationResults.push(...decodeOperationResults(opResultsArr));
  }

  // Decode diagnostic events when provided (hash lookup path)
  if (diagnosticEventsXdr && diagnosticEventsXdr.length > 0) {
    contractErrors = decodeDiagnosticEvents(diagnosticEventsXdr);
  }

  return {
    state: "explained",
    transactionCode: txEntry,
    operationResults,
    contractErrors,
    raw: resultXdrB64,
  };
}

type InnerTransactionResultXdr = {
  result: () => { switch: () => { name: string } } & { results?: () => unknown[] };
  toXDR: (format: string) => string;
};

/**
 * Decodes an InnerTransactionResult from a fee-bump wrapper and explains the
 * inner failure, including its per-operation results when present.
 */
function explainInnerTransactionResult(innerRes: InnerTransactionResultXdr): FailureResult {
  const innerCodeName = innerRes.result().switch().name as string;
  const innerEntry = lookupTxCode(innerCodeName);

  const operationResults: FailureEntry[] = [];
  if (innerCodeName === "txFailed" || innerCodeName === "txSuccess") {
    try {
      const innerUnion = innerRes.result() as unknown as { results: () => unknown[] };
      operationResults.push(...decodeOperationResults(innerUnion.results()));
    } catch {
      // No operation results on this inner transaction.
    }
  }

  let raw = "";
  try {
    raw = innerRes.toXDR("base64");
  } catch {
    raw = "";
  }

  return {
    state: "explained",
    transactionCode: {
      ...innerEntry,
      sentence: `Inner transaction: ${innerEntry.sentence}`,
    },
    operationResults,
    contractErrors: [],
    raw,
  };
}

/**
 * Turns raw OperationResult XDR objects into explained failure entries.
 * Shared by the top-level and fee-bump inner decoding paths.
 */
function decodeOperationResults(opResultsArr: unknown[]): FailureEntry[] {
  const operationResults: FailureEntry[] = [];
  for (const opResultRaw of opResultsArr) {
    const opResult = opResultRaw as {
      switch: () => { name: string };
      tr: () => unknown;
    };
    const opSwitch = opResult.switch().name as string;
    if (opSwitch === "opInner") {
      try {
        const tr = opResult.tr() as unknown;
        const opTypeName = (tr as { switch: () => { name: string } }).switch().name as string;
        const opCode = getOpResultCode(tr as unknown, opTypeName);
        const entry = lookupOpCode(opTypeName, opCode);
        operationResults.push(entry);
      } catch {
        operationResults.push({
          code: "opInner",
          sentence: "Could not decode operation result.",
          hint: "The operation result XDR may be malformed.",
        });
      }
    } else if (opSwitch === "opBadAuth") {
      operationResults.push({
        code: "opBadAuth",
        sentence: "This operation has insufficient authorisation.",
        hint: "Check that the right signers have signed for this operation.",
      });
    } else if (opSwitch === "opNoAccount") {
      operationResults.push({
        code: "opNoAccount",
        sentence: "The operation source account does not exist.",
        hint: "Create the operation source account before submitting.",
      });
    } else if (opSwitch === "opNotSupported") {
      operationResults.push({
        code: "opNotSupported",
        sentence: "This operation type is not supported by the current ledger version.",
        hint: "Check the network protocol version.",
      });
    } else if (opSwitch === "opTooManySubentries") {
      operationResults.push({
        code: "opTooManySubentries",
        sentence: "The account has too many subentries.",
        hint: "Remove trustlines, offers, or data entries to free up space.",
      });
    } else if (opSwitch === "opExceededWorkLimit") {
      operationResults.push({
        code: "opExceededWorkLimit",
        sentence: "The operation exceeded the work limit.",
        hint: "Simplify the operation or split across multiple transactions.",
      });
    } else {
      operationResults.push({
        code: opSwitch,
        sentence: `no explanation known for operation status "${opSwitch}".`,
        hint: "Check the Stellar developer documentation.",
      });
    }
  }
  return operationResults;
}

/**
 * Decode diagnostic event XDR and extract every ScError found in topics or data.
 * Uses the XDR type directly — no regex over text.
 */
function decodeDiagnosticEvents(eventsXdr: string[]): ContractErrorEntry[] {
  const errors: ContractErrorEntry[] = [];

  for (const eventB64 of eventsXdr) {
    let event: xdr.DiagnosticEvent;
    try {
      event = xdr.DiagnosticEvent.fromXDR(eventB64, "base64");
    } catch {
      // Undecodable event: skip gracefully
      continue;
    }

    try {
      const inner = event.event();
      const body = inner.body();
      const v0 = body.v0();
      const topics = v0.topics();
      const data = v0.data();

      // Inspect each topic and the data value for ScError
      const scVals: xdr.ScVal[] = [...topics, data];
      for (const val of scVals) {
        const entry = extractScError(val);
        if (entry) errors.push(entry);
      }
    } catch {
      // Partial decode failure: skip this event
    }
  }

  return errors;
}

/**
 * If `val` is an ScError, return a ContractErrorEntry; otherwise return null.
 */
function extractScError(val: xdr.ScVal): ContractErrorEntry | null {
  try {
    if (val.switch().name !== "scvError") return null;
    const scErr = val.error();
    const typeName = scErr.switch().name as string;

    // Map XDR arm names to human-readable category names
    const categoryMap: Record<string, string> = {
      sceContract: "Contract",
      sceWasmVm: "WasmVm",
      sceAuth: "Auth",
      sceBudget: "Budget",
      sceStorage: "Storage",
      sceValue: "Value",
      sceContext: "Context",
      sceObject: "Object",
      sceCrypto: "Crypto",
      sceEvents: "Events",
      sceLedger: "Ledger",
    };

    const category = categoryMap[typeName] ?? typeName;
    const explanation =
      CONTRACT_ERROR_CATEGORIES[category] ??
      `Unknown error category "${category}".`;

    // Contract errors use contractCode() (which is an application-defined uint32).
    // All other categories use code() which is an ScErrorCode enum value.
    let codeNum: number;
    if (typeName === "sceContract") {
      const scErrAsUnion = scErr as unknown as { contractCode: () => number };
      codeNum = scErrAsUnion.contractCode();
    } else {
      const scErrAsUnion = scErr as unknown as { code: () => { value: number } };
      codeNum = scErrAsUnion.code().value;
    }

    let sentence: string;
    if (category === "Contract") {
      sentence = `Contract error code #${codeNum}: ${explanation}`;
    } else {
      sentence = `${category} error (code ${codeNum}): ${explanation}`;
    }

    return { category, code: String(codeNum), sentence };
  } catch {
    return null;
  }
}

/**
 * Extracts contract error info from a diagnostic event string.
 * Handles Error(Contract, #N), Error(WasmVm, ...), etc.
 * Used by previewInvoke to parse the simulator error field.
 */
export function parseContractError(errorStr: string): string {
  // Try to find Error(Category, ...) patterns in potentially multi-line strings
  const match = /Error\((\w+),\s*#?(\w+)\)/.exec(errorStr);
  if (!match) {
    return `Unrecognised contract error: ${errorStr}`;
  }
  const [, category, code] = match;
  const explanation =
    CONTRACT_ERROR_CATEGORIES[category ?? ""] ??
    `Unknown error category "${category}".`;

  if (category === "Contract") {
    return `Contract error code #${code}: ${explanation}`;
  }
  return `${category} error (code ${code}): ${explanation}`;
}

/**
 * Extracts the string name of an operation's specific result code.
 */
function getOpResultCode(tr: unknown, opTypeName: string): string {
  const t = tr as Record<string, () => { switch: () => { name: string } }>;
  try {
    switch (opTypeName) {
      case "createAccount": return t["createAccountResult"]!().switch().name;
      case "payment": return t["paymentResult"]!().switch().name;
      case "pathPaymentStrictReceive": return t["pathPaymentStrictReceiveResult"]!().switch().name;
      case "manageSellOffer": return t["manageSellOfferResult"]!().switch().name;
      case "createPassiveSellOffer": return t["createPassiveSellOfferResult"]!().switch().name;
      case "setOptions": return t["setOptionsResult"]!().switch().name;
      case "changeTrust": return t["changeTrustResult"]!().switch().name;
      case "allowTrust": return t["allowTrustResult"]!().switch().name;
      case "accountMerge": return t["accountMergeResult"]!().switch().name;
      case "inflation": return t["inflationResult"]!().switch().name;
      case "manageData": return t["manageDataResult"]!().switch().name;
      case "bumpSequence": return t["bumpSeqResult"]!().switch().name;
      case "manageBuyOffer": return t["manageBuyOfferResult"]!().switch().name;
      case "pathPaymentStrictSend": return t["pathPaymentStrictSendResult"]!().switch().name;
      case "createClaimableBalance": return t["createClaimableBalanceResult"]!().switch().name;
      case "claimClaimableBalance": return t["claimClaimableBalanceResult"]!().switch().name;
      case "beginSponsoringFutureReserves": return t["beginSponsoringFutureReservesResult"]!().switch().name;
      case "endSponsoringFutureReserves": return t["endSponsoringFutureReservesResult"]!().switch().name;
      case "revokeSponsorship": return t["revokeSponsorshipResult"]!().switch().name;
      case "clawback": return t["clawbackResult"]!().switch().name;
      case "clawbackClaimableBalance": return t["clawbackClaimableBalanceResult"]!().switch().name;
      case "setTrustLineFlags": return t["setTrustLineFlagsResult"]!().switch().name;
      case "liquidityPoolDeposit": return t["liquidityPoolDepositResult"]!().switch().name;
      case "liquidityPoolWithdraw": return t["liquidityPoolWithdrawResult"]!().switch().name;
      case "invokeHostFunction": return t["invokeHostFunctionResult"]!().switch().name;
      case "extendFootprintTtl": return t["extendFootprintTtlResult"]!().switch().name;
      case "restoreFootprint": return t["restoreFootprintResult"]!().switch().name;
      default: return opTypeName;
    }
  } catch {
    return opTypeName;
  }
}

/**
 * Fetches transaction result from RPC by hash.
 * Returns a NotFinalResult for PENDING/NOT_FOUND, throws on network errors.
 */
async function fetchByHash(
  hash: string,
  rpcUrl: string,
  rpcFn: RpcCallFn
): Promise<{ resultXdr: string; diagnosticEventsXdr?: string[] } | NotFinalResult> {
  const raw = await rpcFn(rpcUrl, "getTransaction", [{ hash }]);

  const response = raw as {
    status?: string;
    resultXdr?: string;
    errorResultXdr?: string;
    envelopeXdr?: string;
    diagnosticEventsXdr?: string[];
  };

  const status = response.status;

  if (status === "NOT_FOUND") {
    return {
      state: "not_final",
      status: "NOT_FOUND",
      message: "Transaction not found — it may not yet be on the ledger or was never submitted.",
    };
  }
  if (status === "PENDING") {
    return {
      state: "not_final",
      status: "PENDING",
      message: "Transaction is not final yet (status: PENDING).",
    };
  }
  if (status === "FAILED") {
    const xdrStr = response.resultXdr ?? response.errorResultXdr;
    if (!xdrStr) {
      throw new Error("Transaction failed but no resultXdr was returned by the RPC.");
    }
    return { resultXdr: xdrStr, diagnosticEventsXdr: response.diagnosticEventsXdr };
  }
  if (status === "SUCCESS") {
    const xdrStr = response.resultXdr;
    if (!xdrStr) {
      throw new Error("Transaction succeeded but no resultXdr was returned.");
    }
    return { resultXdr: xdrStr, diagnosticEventsXdr: response.diagnosticEventsXdr };
  }

  throw new Error(`Unexpected transaction status: ${String(status)}`);
}
