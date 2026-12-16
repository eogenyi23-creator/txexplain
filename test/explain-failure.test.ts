/**
 * Tests for explainFailure / decodeResultXdr.
 * All XDRs are built in-process — no network calls.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { decodeResultXdr, explainFailure, parseContractError } from "../src/explain-failure.js";
import {
  resultXdr,
  resultXdrFailed,
  diagnosticEventWithScError,
  resultXdrFeeBumpInnerSuccess,
  resultXdrFeeBumpInnerFailed,
  resultXdrFeeBumpInnerFailedOps,
} from "./fixtures/fixtures.js";
import { xdr } from "@stellar/stellar-sdk";

describe("decodeResultXdr — transaction codes", () => {
  const txCodes = [
    "txBadSeq",
    "txInsufficientFee",
    "txInsufficientBalance",
    "txBadAuth",
    "txTooLate",
    "txTooEarly",
    "txNoAccount",
    "txNotSupported",
    "txBadSponsorship",
    "txMalformed",
    "txSorobanInvalid",
    "txBadMinSeqAgeOrGap",
    "txBadAuthExtra",
    "txInternalError",
    "txMissingOperation",
  ];

  for (const code of txCodes) {
    it(`explains ${code}`, () => {
      const r = decodeResultXdr(resultXdr(code));
      assert.equal(r.transactionCode.code, code);
      assert.ok(r.transactionCode.sentence.length > 0, "sentence should be non-empty");
      assert.ok(r.transactionCode.hint.length > 0, "hint should be non-empty");
      assert.ok(
        !r.transactionCode.sentence.includes("no explanation known"),
        `expected known sentence for ${code}, got: ${r.transactionCode.sentence}`
      );
    });
  }

  it("returns 'no explanation known' for unknown code", async () => {
    const { lookupTxCode } = await import("../src/error-codes.js");
    const entry = lookupTxCode("txSomeUnknownCode");
    assert.match(entry.sentence, /no explanation known/);
  });
});

describe("decodeResultXdr — operation codes (txFailed)", () => {
  const paymentCodes = [
    "paymentUnderfunded",
    "paymentNoDestination",
    "paymentNoTrust",
    "paymentNotAuthorized",
    "paymentLineFull",
    "paymentNoIssuer",
    "paymentSrcNoTrust",
    "paymentSrcNotAuthorized",
    "paymentMalformed",
  ];

  for (const code of paymentCodes) {
    it(`payment/${code}`, () => {
      const r = decodeResultXdr(resultXdrFailed("payment", code));
      assert.equal(r.transactionCode.code, "txFailed");
      assert.equal(r.operationResults.length, 1);
      const opResult = r.operationResults[0]!;
      assert.equal(opResult.code, code);
      assert.ok(!opResult.sentence.includes("no explanation known"), `no entry for payment/${code}`);
    });
  }

  it("createAccount/createAccountLowReserve", () => {
    const r = decodeResultXdr(resultXdrFailed("createAccount", "createAccountLowReserve"));
    assert.equal(r.operationResults[0]!.code, "createAccountLowReserve");
  });

  it("createAccount/createAccountAlreadyExist", () => {
    const r = decodeResultXdr(resultXdrFailed("createAccount", "createAccountAlreadyExist"));
    assert.equal(r.operationResults[0]!.code, "createAccountAlreadyExist");
  });

  it("changeTrust/changeTrustNoIssuer", () => {
    const r = decodeResultXdr(resultXdrFailed("changeTrust", "changeTrustNoIssuer"));
    assert.equal(r.operationResults[0]!.code, "changeTrustNoIssuer");
  });

  it("setOptions/setOptionsLowReserve", () => {
    const r = decodeResultXdr(resultXdrFailed("setOptions", "setOptionsLowReserve"));
    assert.equal(r.operationResults[0]!.code, "setOptionsLowReserve");
  });

  it("accountMerge/accountMergeHasSubEntries", () => {
    const r = decodeResultXdr(resultXdrFailed("accountMerge", "accountMergeHasSubEntries"));
    assert.equal(r.operationResults[0]!.code, "accountMergeHasSubEntries");
  });

  it("manageData/manageDataLowReserve", () => {
    const r = decodeResultXdr(resultXdrFailed("manageData", "manageDataLowReserve"));
    assert.equal(r.operationResults[0]!.code, "manageDataLowReserve");
  });

  it("bumpSequence/bumpSequenceBadSeq", () => {
    const r = decodeResultXdr(resultXdrFailed("bumpSequence", "bumpSequenceBadSeq"));
    assert.equal(r.operationResults[0]!.code, "bumpSequenceBadSeq");
  });

  it("claimClaimableBalance/claimClaimableBalanceDoesNotExist", () => {
    const r = decodeResultXdr(resultXdrFailed("claimClaimableBalance", "claimClaimableBalanceDoesNotExist"));
    assert.equal(r.operationResults[0]!.code, "claimClaimableBalanceDoesNotExist");
  });

  const invokeHostFunctionCodes = [
    "invokeHostFunctionMalformed",
    "invokeHostFunctionTrapped",
    "invokeHostFunctionResourceLimitExceeded",
    "invokeHostFunctionEntryArchived",
    "invokeHostFunctionInsufficientRefundableFee",
  ];

  for (const code of invokeHostFunctionCodes) {
    it(`invokeHostFunction/${code}`, () => {
      const r = decodeResultXdr(resultXdrFailed("invokeHostFunction", code));
      assert.equal(r.operationResults[0]!.code, code);
      assert.ok(!r.operationResults[0]!.sentence.includes("no explanation known"), `no entry for ${code}`);
    });
  }
});

describe("decodeResultXdr — robustness", () => {
  it("throws on empty string", () => {
    assert.throws(() => decodeResultXdr(""), /Failed to decode/);
  });

  it("throws on garbage base64", () => {
    assert.throws(() => decodeResultXdr("AAAAAAAAAAAAAAAA"), /Failed to decode/);
  });
});

describe("parseContractError", () => {
  it("parses Error(Contract, #3)", () => {
    const r = parseContractError("Error(Contract, #3)");
    assert.match(r, /Contract error code #3/);
    assert.match(r, /application-level/);
  });

  it("parses Error(WasmVm, ...)", () => {
    const r = parseContractError("Error(WasmVm, #0)");
    assert.match(r, /WasmVm/);
    assert.match(r, /WebAssembly/);
  });

  it("parses Error(Auth, ...)", () => {
    const r = parseContractError("Error(Auth, #1)");
    assert.match(r, /Auth/);
    assert.match(r, /authoris/i);
  });

  it("parses Error(Budget, ...)", () => {
    const r = parseContractError("Error(Budget, #0)");
    assert.match(r, /Budget/);
    assert.match(r, /budget/i);
  });

  it("handles unknown error string", () => {
    const r = parseContractError("some garbage");
    assert.match(r, /Unrecognised/);
  });

  it("parses multi-line error string (item 4 — realistic simulator error)", () => {
    const multiLine = "HostError: Error(Contract, #3)\n\nEvent log (newest first):\n   0: ...\n";
    const r = parseContractError(multiLine);
    assert.match(r, /Contract error code #3/);
  });
});

describe("explainFailure — hash lookup", () => {
  it("returns not_final for PENDING status (item 3)", async () => {
    const fakeFn = async () => ({ status: "PENDING" });
    const result = await explainFailure(
      { hash: "abc123" },
      { rpcUrl: "http://fake", rpcCallOverride: fakeFn as unknown as import("../src/types.js").RpcCallFn }
    );
    assert.equal(result.state, "not_final");
    assert.equal((result as import("../src/types.js").NotFinalResult).status, "PENDING");
    assert.match((result as import("../src/types.js").NotFinalResult).message, /not final|PENDING/);
  });

  it("returns not_final for NOT_FOUND status (item 3)", async () => {
    const fakeFn = async () => ({ status: "NOT_FOUND" });
    const result = await explainFailure(
      { hash: "abc123" },
      { rpcUrl: "http://fake", rpcCallOverride: fakeFn as unknown as import("../src/types.js").RpcCallFn }
    );
    assert.equal(result.state, "not_final");
    assert.equal((result as import("../src/types.js").NotFinalResult).status, "NOT_FOUND");
    assert.match((result as import("../src/types.js").NotFinalResult).message, /not found|NOT_FOUND/i);
  });

  it("throws when no rpcUrl given for hash", async () => {
    await assert.rejects(
      () => explainFailure({ hash: "abc123" }, {}),
      /rpcUrl is required/
    );
  });

  it("decodes FAILED result from RPC", async () => {
    const xdrStr = resultXdr("txBadSeq");
    const fakeFn = async () => ({ status: "FAILED", resultXdr: xdrStr });
    const result = await explainFailure(
      { hash: "abc123" },
      { rpcUrl: "http://fake", rpcCallOverride: fakeFn as unknown as import("../src/types.js").RpcCallFn }
    );
    assert.ok(result.state === "explained", "expected explained state");
    assert.equal(result.transactionCode.code, "txBadSeq");
  });

  it("decodes diagnostic events from RPC FAILED response (item 2)", async () => {
    const xdrStr = resultXdr("txBadSeq");
    const contractEvent = diagnosticEventWithScError("sceContract", 3);
    const fakeFn = async () => ({
      status: "FAILED",
      resultXdr: xdrStr,
      diagnosticEventsXdr: [contractEvent],
    });
    const result = await explainFailure(
      { hash: "abc123" },
      { rpcUrl: "http://fake", rpcCallOverride: fakeFn as unknown as import("../src/types.js").RpcCallFn }
    );
    assert.ok(result.state === "explained");
    assert.equal(result.contractErrors.length, 1);
    assert.equal(result.contractErrors[0]!.category, "Contract");
    assert.equal(result.contractErrors[0]!.code, "3");
  });
});

describe("decodeResultXdr — diagnostic events (item 2)", () => {
  it("extracts Contract error code 3 from diagnostic event topic", () => {
    const eventB64 = diagnosticEventWithScError("sceContract", 3);
    const r = decodeResultXdr(resultXdr("txBadSeq"), [eventB64]);
    assert.equal(r.contractErrors.length, 1);
    const ce = r.contractErrors[0]!;
    assert.equal(ce.category, "Contract");
    assert.equal(ce.code, "3");
    assert.match(ce.sentence, /Contract error code #3/);
    assert.match(ce.sentence, /application-level/);
    assert.ok(!ce.sentence.includes("guess"), "must not guess meaning");
  });

  it("extracts WasmVm error from diagnostic event", () => {
    const eventB64 = diagnosticEventWithScError("sceWasmVm", xdr.ScErrorCode.scecArithDomain());
    const r = decodeResultXdr(resultXdr("txBadSeq"), [eventB64]);
    assert.equal(r.contractErrors.length, 1);
    const ce = r.contractErrors[0]!;
    assert.equal(ce.category, "WasmVm");
    assert.match(ce.sentence, /WasmVm/);
    assert.match(ce.sentence, /WebAssembly/);
  });

  it("extracts Auth error from diagnostic event", () => {
    const eventB64 = diagnosticEventWithScError("sceAuth", xdr.ScErrorCode.scecArithDomain());
    const r = decodeResultXdr(resultXdr("txBadSeq"), [eventB64]);
    const ce = r.contractErrors[0]!;
    assert.equal(ce.category, "Auth");
    assert.match(ce.sentence, /authoris/i);
  });

  it("extracts Budget error from diagnostic event", () => {
    const eventB64 = diagnosticEventWithScError("sceBudget", xdr.ScErrorCode.scecArithDomain());
    const r = decodeResultXdr(resultXdr("txBadSeq"), [eventB64]);
    assert.equal(r.contractErrors[0]!.category, "Budget");
  });

  it("extracts Storage error from diagnostic event", () => {
    const eventB64 = diagnosticEventWithScError("sceStorage", xdr.ScErrorCode.scecArithDomain());
    const r = decodeResultXdr(resultXdr("txBadSeq"), [eventB64]);
    assert.equal(r.contractErrors[0]!.category, "Storage");
  });

  it("extracts Value error from diagnostic event", () => {
    const eventB64 = diagnosticEventWithScError("sceValue", xdr.ScErrorCode.scecArithDomain());
    const r = decodeResultXdr(resultXdr("txBadSeq"), [eventB64]);
    assert.equal(r.contractErrors[0]!.category, "Value");
  });

  it("returns empty contractErrors when no diagnostic events provided", () => {
    const r = decodeResultXdr(resultXdr("txBadSeq"));
    assert.equal(r.contractErrors.length, 0);
  });

  it("does not crash on an undecodable diagnostic event", () => {
    // Garbage base64 must be skipped, not thrown
    const r = decodeResultXdr(resultXdr("txBadSeq"), ["AAAA", "not-valid-xdr=="]);
    assert.ok(Array.isArray(r.contractErrors));
    assert.equal(r.contractErrors.length, 0);
  });

  it("result has state: explained", () => {
    const r = decodeResultXdr(resultXdr("txBadSeq"));
    assert.equal(r.state, "explained");
  });
});

describe("decodeResultXdr — not_final states (item 3)", () => {
  it("PENDING does not throw — returns state: not_final with status PENDING", async () => {
    const fakeFn = async () => ({ status: "PENDING" });
    const result = await explainFailure(
      { hash: "abc123" },
      { rpcUrl: "http://fake", rpcCallOverride: fakeFn as unknown as import("../src/types.js").RpcCallFn }
    );
    assert.equal(result.state, "not_final");
    if (result.state === "not_final") {
      assert.equal(result.status, "PENDING");
      assert.ok(result.message.length > 0);
    }
  });

  it("NOT_FOUND does not throw — returns state: not_final with status NOT_FOUND", async () => {
    const fakeFn = async () => ({ status: "NOT_FOUND" });
    const result = await explainFailure(
      { hash: "abc123" },
      { rpcUrl: "http://fake", rpcCallOverride: fakeFn as unknown as import("../src/types.js").RpcCallFn }
    );
    assert.equal(result.state, "not_final");
    if (result.state === "not_final") {
      assert.equal(result.status, "NOT_FOUND");
    }
  });
});

describe("decodeResultXdr — fee-bump results (item 6)", () => {
  it("txFeeBumpInnerSuccess: top-level code is decoded and known", () => {
    const r = decodeResultXdr(resultXdrFeeBumpInnerSuccess());
    assert.equal(r.transactionCode.code, "txFeeBumpInnerSuccess");
    assert.ok(r.transactionCode.sentence.length > 0);
    assert.ok(!r.transactionCode.sentence.includes("no explanation known"));
  });

  it("txFeeBumpInnerSuccess: innerResult sentence mentions inner transaction", () => {
    const r = decodeResultXdr(resultXdrFeeBumpInnerSuccess());
    assert.ok(r.innerResult !== undefined, "innerResult should be present");
    assert.match(r.innerResult!.transactionCode.sentence, /inner transaction/i);
  });

  it("txFeeBumpInnerFailed: top-level code is decoded and known", () => {
    const r = decodeResultXdr(resultXdrFeeBumpInnerFailed("txBadSeq"));
    assert.equal(r.transactionCode.code, "txFeeBumpInnerFailed");
    assert.ok(!r.transactionCode.sentence.includes("no explanation known"));
  });

  it("txFeeBumpInnerFailed: innerResult explains inner txBadSeq", () => {
    const r = decodeResultXdr(resultXdrFeeBumpInnerFailed("txBadSeq"));
    assert.ok(r.innerResult !== undefined, "innerResult should be present for failed fee-bump");
    assert.match(r.innerResult!.transactionCode.sentence, /inner transaction/i);
    assert.match(r.innerResult!.transactionCode.sentence, /sequence/i);
  });

  it("txFeeBumpInnerFailed: inner operation results are decoded and explained", () => {
    const r = decodeResultXdr(resultXdrFeeBumpInnerFailedOps("payment", "paymentUnderfunded"));
    assert.equal(r.transactionCode.code, "txFeeBumpInnerFailed");
    assert.ok(r.innerResult !== undefined, "innerResult should be present");
    const inner = r.innerResult!;
    assert.match(inner.transactionCode.code === undefined ? "" : inner.transactionCode.sentence, /inner transaction/i);
    assert.equal(inner.transactionCode.code, "txFailed");
    assert.equal(inner.operationResults.length, 1);
    assert.equal(inner.operationResults[0]!.code, "paymentUnderfunded");
    assert.ok(!inner.operationResults[0]!.sentence.includes("no explanation known"));
    assert.ok(inner.raw.length > 0, "inner raw result XDR should be preserved");
  });
});
