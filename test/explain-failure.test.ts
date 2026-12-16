/**
 * Tests for explainFailure / decodeResultXdr.
 * All XDRs are built in-process — no network calls.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { decodeResultXdr, explainFailure, parseContractError } from "../src/explain-failure.js";
import { resultXdr, resultXdrFailed } from "./fixtures/fixtures.js";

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
      // Should NOT be "no explanation known" for listed codes
      assert.ok(
        !r.transactionCode.sentence.includes("no explanation known"),
        `expected known sentence for ${code}, got: ${r.transactionCode.sentence}`
      );
    });
  }

  it("returns 'no explanation known' for unknown code", async () => {
    // Inject a fake result with an unknown code name via raw XDR manipulation
    // We use txSuccess but then override the code — instead just test via lookupTxCode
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
});

describe("explainFailure — hash lookup", () => {
  it("returns not-final on PENDING status", async () => {
    const fakeFn = async () => ({ status: "PENDING" });
    await assert.rejects(
      () => explainFailure({ hash: "abc123" }, { rpcUrl: "http://fake", rpcCallOverride: fakeFn as unknown as import("../src/types.js").RpcCallFn }),
      /not final/
    );
  });

  it("returns not-found on NOT_FOUND status", async () => {
    const fakeFn = async () => ({ status: "NOT_FOUND" });
    await assert.rejects(
      () => explainFailure({ hash: "abc123" }, { rpcUrl: "http://fake", rpcCallOverride: fakeFn as unknown as import("../src/types.js").RpcCallFn }),
      /not found/i
    );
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
    assert.equal(result.transactionCode.code, "txBadSeq");
  });
});
