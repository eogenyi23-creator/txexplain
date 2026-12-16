/**
 * Thin JSON-RPC client over fetch.
 * Tests can inject a fake via the rpcCallOverride option.
 */

import type { RpcCallFn } from "./types.js";

let _reqId = 1;

/**
 * Make a raw JSON-RPC 2.0 call and return the result.
 * Params are passed through verbatim: Soroban RPC expects a params *object*
 * per method, so callers pass e.g. { hash } or { transaction }.
 * Throws on network errors, non-200 responses, and JSON-RPC errors.
 */
export const rpcCall: RpcCallFn = async (
  url: string,
  method: string,
  params: unknown
): Promise<unknown> => {
  const id = _reqId++;
  const body = JSON.stringify({
    jsonrpc: "2.0",
    id,
    method,
    params,
  });

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
  } catch (err) {
    throw new Error(
      `Network error calling ${method}: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (!response.ok) {
    throw new Error(
      `RPC server returned HTTP ${response.status} for method ${method}`
    );
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch (err) {
    throw new Error(
      `Failed to parse RPC response for ${method}: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  const rpcResponse = json as {
    id?: number;
    result?: unknown;
    error?: { code: number; message: string; data?: unknown };
  };

  if (rpcResponse.error) {
    throw new Error(
      `RPC error ${rpcResponse.error.code}: ${rpcResponse.error.message}`
    );
  }

  return rpcResponse.result;
};
