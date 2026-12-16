/**
 * Tests for previewInvoke with canned (synthetic) RPC responses.
 * No real network calls are made.
 *
 * The fake simulation responses in this file are marked "synthetic" —
 * they were constructed by hand to exercise the decoding logic.
 * Real testnet responses will be added in Part 2.
 */

import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import {
  SorobanDataBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { previewInvoke } from "../src/preview-invoke.js";
import type { RpcCallFn, PreviewResult, PreviewError } from "../src/types.js";
import { txInvokeContract, TESTNET } from "./fixtures/fixtures.js";

// ----- helpers -----

/**
 * Builds a minimal fake SorobanTransactionData base64 (synthetic).
 */
function buildFakeTransactionData(readOnly: number, readWrite: number): string {
  const builder = new SorobanDataBuilder();
  const roKeys = Array.from({ length: readOnly }, (_, i) =>
    xdr.LedgerKey.account(
      new xdr.LedgerKeyAccount({
        accountId: xdr.PublicKey.publicKeyTypeEd25519(Buffer.alloc(32, i + 1)),
      })
    )
  );
  const rwKeys = Array.from({ length: readWrite }, (_, i) =>
    xdr.LedgerKey.account(
      new xdr.LedgerKeyAccount({
        accountId: xdr.PublicKey.publicKeyTypeEd25519(Buffer.alloc(32, i + 100)),
      })
    )
  );
  builder.setReadOnly(roKeys as Parameters<SorobanDataBuilder["setReadOnly"]>[0]);
  builder.setReadWrite(rwKeys as Parameters<SorobanDataBuilder["setReadWrite"]>[0]);
  return builder.build().toXDR("base64");
}

/**
 * Builds a minimal fake SorobanAuthorizationEntry base64 (synthetic).
 * Uses sorobanCredentialsSourceAccount so no address key is needed.
 */
function buildFakeSorobanAuth(hasSubInvocations: boolean): string {
  const contractFn = new xdr.InvokeContractArgs({
    contractAddress: xdr.ScAddress.scAddressTypeContract(Buffer.alloc(32, 0xab)),
    functionName: "transfer",
    args: [],
  });

  const authFn =
    xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(contractFn);

  const subInvs: xdr.SorobanAuthorizedInvocation[] = [];
  if (hasSubInvocations) {
    const subFn = new xdr.InvokeContractArgs({
      contractAddress: xdr.ScAddress.scAddressTypeContract(Buffer.alloc(32, 0xcd)),
      functionName: "approve",
      args: [],
    });
    const subAuthFn =
      xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(subFn);
    subInvs.push(
      new xdr.SorobanAuthorizedInvocation({
        function: subAuthFn,
        subInvocations: [],
      })
    );
  }

  const rootInvocation = new xdr.SorobanAuthorizedInvocation({
    function: authFn,
    subInvocations: subInvs,
  });

  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation,
  });

  return entry.toXDR("base64");
}

function makeRpcFn(response: unknown): RpcCallFn {
  return async (_url, _method, _params) => response;
}

// ----- synthetic canned responses -----

let SIM_SUCCESS_SIMPLE: unknown;
let SIM_WITH_AUTH: unknown;
let SIM_WITH_SUB_INVOCATIONS: unknown;

before(() => {
  SIM_SUCCESS_SIMPLE = {
    results: [
      {
        xdr: "AAAAAQAAAAAAAAAB",
        auth: [],
      },
    ],
    transactionData: buildFakeTransactionData(1, 1),
    minResourceFee: "12345",
    cost: { cpuInsns: "500000", memBytes: "2048" },
    events: [],
  };

  SIM_WITH_AUTH = {
    results: [
      {
        xdr: "AAAAAQAAAAAAAAAB",
        auth: [buildFakeSorobanAuth(false)],
      },
    ],
    transactionData: buildFakeTransactionData(0, 2),
    minResourceFee: "50000",
    cost: { cpuInsns: "1000000", memBytes: "4096" },
    events: [],
  };

  SIM_WITH_SUB_INVOCATIONS = {
    results: [
      {
        xdr: "AAAAAQAAAAAAAAAB",
        auth: [buildFakeSorobanAuth(true)],
      },
    ],
    transactionData: buildFakeTransactionData(1, 2),
    minResourceFee: "80000",
    cost: { cpuInsns: "2000000", memBytes: "8192" },
    events: [],
  };
});

// ----- tests -----

describe("previewInvoke — success, no auth (synthetic)", () => {
  it("returns ok:true with contract info", async () => {
    const xdrStr = txInvokeContract();
    const result = await previewInvoke(xdrStr, {
      rpcUrl: "http://fake",
      networkPassphrase: TESTNET,
      rpcCallOverride: makeRpcFn(SIM_SUCCESS_SIMPLE),
    });
    assert.ok(result.ok, `expected ok:true, got: ${(result as PreviewError).reason}`);
    const r = result as PreviewResult;
    assert.ok(r.contractAddress.length > 0, "contract address should be set");
    assert.equal(r.functionName, "transfer");
    assert.ok(Array.isArray(r.args));
    assert.equal(r.auth.length, 0);
    assert.equal(r.fees.minResourceFee, "12345");
    assert.equal(r.fees.instructions, 500000);
    assert.equal(r.footprint.readOnly, 1);
    assert.equal(r.footprint.readWrite, 1);
  });
});

describe("previewInvoke — with auth entries (synthetic)", () => {
  it("returns auth entries with address and function", async () => {
    const xdrStr = txInvokeContract();
    const result = await previewInvoke(xdrStr, {
      rpcUrl: "http://fake",
      networkPassphrase: TESTNET,
      rpcCallOverride: makeRpcFn(SIM_WITH_AUTH),
    });
    assert.ok(result.ok, `expected ok:true, got: ${(result as PreviewError).reason}`);
    const r = result as PreviewResult;
    assert.equal(r.auth.length, 1);
    assert.equal(r.auth[0]!.function, "transfer");
    assert.equal(r.auth[0]!.hasSubInvocations, false);
  });
});

describe("previewInvoke — with sub-invocations (synthetic)", () => {
  it("flags sub-invocations and reports them", async () => {
    const xdrStr = txInvokeContract();
    const result = await previewInvoke(xdrStr, {
      rpcUrl: "http://fake",
      networkPassphrase: TESTNET,
      rpcCallOverride: makeRpcFn(SIM_WITH_SUB_INVOCATIONS),
    });
    assert.ok(result.ok, `expected ok:true, got: ${(result as PreviewError).reason}`);
    const r = result as PreviewResult;
    assert.equal(r.auth.length, 1);
    assert.equal(r.auth[0]!.hasSubInvocations, true);
    assert.equal(r.auth[0]!.subInvocations.length, 1);
    assert.equal(r.auth[0]!.subInvocations[0]!.function, "approve");
  });
});

describe("previewInvoke — error from simulator", () => {
  it("returns ok:false with reason from contract error", async () => {
    const xdrStr = txInvokeContract();
    const result = await previewInvoke(xdrStr, {
      rpcUrl: "http://fake",
      networkPassphrase: TESTNET,
      rpcCallOverride: makeRpcFn({ error: "Error(Contract, #3)" }),
    });
    assert.ok(!result.ok, "expected ok:false");
    const r = result as PreviewError;
    assert.ok(r.reason.length > 0, "reason should be set");
    assert.match(r.reason, /Contract error code #3/);
  });
});

describe("previewInvoke — network error", () => {
  it("returns ok:false on network failure", async () => {
    const xdrStr = txInvokeContract();
    const failFn: RpcCallFn = async () => {
      throw new Error("ECONNREFUSED connection refused");
    };
    const result = await previewInvoke(xdrStr, {
      rpcUrl: "http://fake",
      networkPassphrase: TESTNET,
      rpcCallOverride: failFn,
    });
    assert.ok(!result.ok, "expected ok:false on network error");
    assert.match((result as PreviewError).reason, /ECONNREFUSED/);
  });
});

describe("previewInvoke — bad XDR", () => {
  it("returns ok:false on garbage XDR", async () => {
    const result = await previewInvoke("GARBAGE_XDR", {
      rpcUrl: "http://fake",
      networkPassphrase: TESTNET,
      rpcCallOverride: makeRpcFn(SIM_SUCCESS_SIMPLE),
    });
    assert.ok(!result.ok, "expected ok:false on bad XDR");
  });
});
