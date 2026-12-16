/**
 * Decodes a failed transaction and explains it in plain English.
 */

import { xdr } from "@stellar/stellar-sdk";
import type {
  FailureOptions,
  FailureResult,
  FailureEntry,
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
): Promise<FailureResult> {
  const rpcFn: RpcCallFn = options.rpcCallOverride ?? defaultRpcCall;

  let resultXdrB64: string;

  if (input.hash) {
    if (!options.rpcUrl) {
      throw new Error("rpcUrl is required when providing a transaction hash");
    }
    resultXdrB64 = await fetchResultXdrByHash(input.hash, options.rpcUrl, rpcFn);
  } else if (input.resultXdr) {
    resultXdrB64 = input.resultXdr;
  } else {
    throw new Error("Provide either resultXdr or hash");
  }

  return decodeResultXdr(resultXdrB64);
}

export function decodeResultXdr(resultXdrB64: string): FailureResult {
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
  const contractErrors: string[] = [];

  if (txCodeName === "txFailed" || txCodeName === "txSuccess") {
    // The TypeScript types for XDR unions don't expose all methods, so we use unknown cast
    const resultUnion = result.result() as unknown as { results: () => unknown[] };
    let opResultsArr: unknown[];
    try {
      opResultsArr = resultUnion.results();
    } catch {
      opResultsArr = [];
    }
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

          // Check for contract errors in invokeHostFunction
          if (opTypeName === "invokeHostFunction" && opCode === "invokeHostFunctionTrapped") {
            contractErrors.push(
              "Contract execution trapped. Run with an RPC endpoint to get diagnostic events."
            );
          }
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
  }

  return {
    transactionCode: txEntry,
    operationResults,
    contractErrors,
    raw: resultXdrB64,
  };
}

/**
 * Extracts the string name of an operation's specific result code.
 * tr() on an OperationResult returns an OperationResultTr instance whose
 * *Result accessor methods expose the specific result sub-union.
 */
function getOpResultCode(tr: unknown, opTypeName: string): string {
  // Cast to a loose record of callable accessors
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
 * Extracts contract error info from a diagnostic event string.
 * Handles Error(Contract, #N), Error(WasmVm, ...), etc.
 */
export function parseContractError(errorStr: string): string {
  // Match Error(Category, ...) patterns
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

async function fetchResultXdrByHash(
  hash: string,
  rpcUrl: string,
  rpcFn: RpcCallFn
): Promise<string> {
  const raw = await rpcFn(rpcUrl, "getTransaction", [{ hash }]);

  const response = raw as {
    status?: string;
    resultXdr?: string;
    errorResultXdr?: string;
    envelopeXdr?: string;
  };

  const status = response.status;

  if (status === "NOT_FOUND") {
    throw new Error("Transaction not found (may not yet be on the ledger or was never submitted).");
  }
  if (status === "PENDING") {
    throw new Error("Transaction is not final yet (status: PENDING).");
  }
  if (status === "FAILED") {
    const xdrStr = response.resultXdr ?? response.errorResultXdr;
    if (!xdrStr) {
      throw new Error("Transaction failed but no resultXdr was returned by the RPC.");
    }
    return xdrStr;
  }
  if (status === "SUCCESS") {
    const xdrStr = response.resultXdr;
    if (!xdrStr) {
      throw new Error("Transaction succeeded but no resultXdr was returned.");
    }
    return xdrStr;
  }

  throw new Error(`Unexpected transaction status: ${String(status)}`);
}
