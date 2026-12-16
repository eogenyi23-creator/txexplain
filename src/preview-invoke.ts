/**
 * Previews a contract invocation by simulating it via JSON-RPC.
 */

import {
  xdr,
  Address,
  scValToNative,
  SorobanDataBuilder,
  TransactionBuilder,
  Networks,
} from "@stellar/stellar-sdk";
import type {
  PreviewOptions,
  PreviewResult,
  PreviewError,
  AuthEntry,
  ArgDecoded,
  SimEvent,
  RpcCallFn,
  RiskFlag,
} from "./types.js";
import { rpcCall as defaultRpcCall } from "./rpc.js";
import { shortAddress, formatNativeValue } from "./format.js";
import { flagContractAuthSubInvocations } from "./risk-flags.js";
import { parseContractError } from "./explain-failure.js";

/** Shape returned by simulateTransaction RPC method */
interface SimulateResponse {
  error?: string;
  /** Array form (older/common RPC servers) */
  results?: Array<{
    xdr?: string;
    auth?: string[];
    events?: string[];
  }>;
  /** Single-object form (some RPC servers) */
  result?: {
    xdr?: string;
    auth?: string[];
    events?: string[];
  };
  transactionData?: string;
  minResourceFee?: string;
  cost?: {
    cpuInsns?: string;
    memBytes?: string;
  };
  events?: string[];
}

export async function previewInvoke(
  xdrBase64: string,
  options: PreviewOptions
): Promise<PreviewResult | PreviewError> {
  const rpcFn: RpcCallFn = options.rpcCallOverride ?? defaultRpcCall;

  // Decode the invokeHostFunction op to get static info
  let contractAddress = "unknown";
  let functionName = "unknown";
  let args: ArgDecoded[] = [];

  try {
    const info = extractInvokeInfo(xdrBase64, options.networkPassphrase);
    contractAddress = info.contractAddress;
    functionName = info.functionName;
    args = info.args;
  } catch (err) {
    return {
      ok: false,
      reason: `Could not parse XDR: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  // Call simulateTransaction
  let simRaw: unknown;
  try {
    simRaw = await rpcFn(options.rpcUrl, "simulateTransaction", {
      transaction: xdrBase64,
      resourceConfig: { instructionLeeway: 3000000 },
    });
  } catch (err) {
    return {
      ok: false,
      reason: `Network error: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const sim = simRaw as SimulateResponse;

  if (sim.error) {
    return {
      ok: false,
      reason: parseContractError(sim.error),
    };
  }

  // Prefer sim.result (single-object form) when both exist; fall back to results[0]
  const firstResult = sim.result ?? sim.results?.[0];

  // Decode auth entries
  const authEntries: AuthEntry[] = [];
  const riskFlags: RiskFlag[] = [];

  if (firstResult?.auth) {
    for (const authB64 of firstResult.auth) {
      try {
        const entry = decodeAuthEntry(authB64);
        authEntries.push(entry);
        if (entry.hasSubInvocations) {
          riskFlags.push(flagContractAuthSubInvocations());
        }
      } catch {
        authEntries.push({
          address: "unknown",
          function: "unknown",
          args: [],
          hasSubInvocations: false,
          subInvocations: [],
        });
      }
    }
  }

  // Deduplicate risk flags
  void riskFlags; // kept for future use; not in PreviewResult type yet

  // Decode footprint
  let readOnly = 0;
  let readWrite = 0;
  if (sim.transactionData) {
    try {
      // SorobanDataBuilder.fromXDR returns SorobanTransactionData (raw XDR), not a builder
      const txData = SorobanDataBuilder.fromXDR(sim.transactionData) as unknown as {
        resources: () => { footprint: () => { readOnly: () => unknown[]; readWrite: () => unknown[] } };
      };
      readOnly = txData.resources().footprint().readOnly().length;
      readWrite = txData.resources().footprint().readWrite().length;
    } catch {
      // leave at 0
    }
  }

  // Decode events (prefer top-level events, then result.events, then results[0].events)
  const events: SimEvent[] = [];
  const eventSources = sim.events ?? firstResult?.events ?? [];
  for (const eventB64 of eventSources) {
    try {
      events.push(decodeEvent(eventB64));
    } catch {
      events.push({ type: "unknown", topics: [], data: null });
    }
  }

  // Fees
  const minResourceFee = sim.minResourceFee ?? "0";
  const cost = sim.cost;

  return {
    ok: true,
    contractAddress,
    functionName,
    args,
    auth: authEntries,
    footprint: { readOnly, readWrite },
    fees: {
      minResourceFee,
      instructions: cost?.cpuInsns ? parseInt(cost.cpuInsns, 10) : undefined,
      readBytes: cost?.memBytes ? parseInt(cost.memBytes, 10) : undefined,
    },
    events,
  };
}

function extractInvokeInfo(
  xdrBase64: string,
  networkPassphrase: string
): {
  contractAddress: string;
  functionName: string;
  args: ArgDecoded[];
} {
  // Try the provided passphrase first, then fall back to known ones
  const passphrases = [
    networkPassphrase,
    Networks.TESTNET,
    Networks.PUBLIC,
    Networks.FUTURENET,
    Networks.SANDBOX,
  ].filter((p, i, a) => p && a.indexOf(p) === i);

  let tx: ReturnType<typeof TransactionBuilder.fromXDR> | undefined;
  for (const net of passphrases) {
    try {
      tx = TransactionBuilder.fromXDR(xdrBase64, net);
      break;
    } catch {
      // try next
    }
  }

  if (!tx) {
    throw new Error("Could not parse XDR with any known network passphrase");
  }

  type AnyOp = { type: string; func?: unknown };
  const ops = (tx as unknown as { operations: AnyOp[] }).operations;
  const invokeOp = ops.find((o) => o.type === "invokeHostFunction");
  if (!invokeOp) {
    throw new Error("No invokeHostFunction operation found in the transaction");
  }

  const func = invokeOp.func as {
    switch: () => { name: string };
    invokeContract?: () => {
      contractAddress: () => Parameters<typeof Address.fromScAddress>[0];
      functionName: () => { toString: () => string };
      args: () => Parameters<typeof scValToNative>[0][];
    };
  };

  const funcType = func.switch().name;
  if (funcType !== "hostFunctionTypeInvokeContract" || !func.invokeContract) {
    throw new Error(`Expected invokeContract function type, got ${funcType}`);
  }

  const ic = func.invokeContract();
  const contractAddress = Address.fromScAddress(ic.contractAddress()).toString();
  const fnName = ic.functionName().toString();
  const rawArgs = ic.args();
  const args: ArgDecoded[] = rawArgs.map((a) => {
    try {
      const native = scValToNative(a);
      return { type: a.switch().name as string, value: formatNativeValue(native) };
    } catch {
      return { type: "unknown", value: null };
    }
  });

  return { contractAddress, functionName: fnName, args };
}

type XdrInvocation = ReturnType<typeof xdr.SorobanAuthorizationEntry.prototype.rootInvocation>;

function decodeAuthEntry(authB64: string): AuthEntry {
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(authB64, "base64");
  const credentials = entry.credentials();
  const credType = credentials.switch().name;

  let address = "source account";
  if (credType === "sorobanCredentialsAddress") {
    const addrCreds = credentials.address();
    try {
      address = shortAddress(Address.fromScAddress(addrCreds.address()).toString());
    } catch {
      address = "unknown address";
    }
  }

  const rootInvocation = entry.rootInvocation();
  const invEntry = decodeInvocation(rootInvocation);

  return {
    address,
    function: invEntry.function,
    args: invEntry.args,
    hasSubInvocations: invEntry.hasSubInvocations,
    subInvocations: invEntry.subInvocations,
  };
}

// Use a loose type for the invocation object from the SDK
type LooseInvocation = {
  function: () => {
    switch: () => { name: string };
    contractFn?: () => {
      functionName: () => { toString: () => string };
      args: () => Parameters<typeof scValToNative>[0][];
    };
  };
  subInvocations: () => LooseInvocation[];
};

function decodeInvocation(invocation: LooseInvocation): AuthEntry {
  const fn = invocation.function();
  const fnType = fn.switch().name;

  let functionName = fnType;
  let args: unknown[] = [];

  if (fnType === "sorobanAuthorizedFunctionTypeContractFn" && fn.contractFn) {
    const contractFn = fn.contractFn();
    try {
      functionName = contractFn.functionName().toString();
    } catch {
      functionName = "unknown";
    }
    try {
      args = contractFn.args().map((a) => {
        try {
          return formatNativeValue(scValToNative(a));
        } catch {
          return null;
        }
      });
    } catch {
      args = [];
    }
  }

  const subInvocationsXdr = invocation.subInvocations();
  const subInvocations: AuthEntry[] = subInvocationsXdr.map((sub) =>
    decodeInvocation(sub)
  );

  return {
    address: "",
    function: functionName,
    args,
    hasSubInvocations: subInvocations.length > 0,
    subInvocations,
  };
}

function decodeEvent(eventB64: string): SimEvent {
  const event = xdr.DiagnosticEvent.fromXDR(eventB64, "base64");
  const innerEvent = event.event();
  const eventType = innerEvent.type().name;

  let contractId: string | undefined;
  try {
    const cid = innerEvent.contractId();
    if (cid) {
      contractId = shortAddress(Address.contract(cid).toString());
    }
  } catch {
    // no contract id
  }

  let topics: unknown[] = [];
  let data: unknown = null;

  try {
    const body = innerEvent.body();
    const v0 = body.v0();
    topics = v0.topics().map((t: Parameters<typeof scValToNative>[0]) => {
      try {
        return formatNativeValue(scValToNative(t));
      } catch {
        return null;
      }
    });
    data = formatNativeValue(scValToNative(v0.data()));
  } catch {
    // ignore decode errors
  }

  return { type: eventType, contractId, topics, data };
}

// Suppress unused import warning — XdrInvocation is used only as a type alias
void (undefined as unknown as XdrInvocation);
