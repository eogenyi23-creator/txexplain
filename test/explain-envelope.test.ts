/**
 * Tests for explainEnvelope.
 * All fixtures are built in-process — no network calls.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { explainEnvelope } from "../src/explain-envelope.js";
import type { ExplainResult, FeeBumpExplainResult } from "../src/types.js";
import {
  txPayment,
  txPaymentAsset,
  txCreateAccount,
  txChangeTrustAdd,
  txChangeTrustUnlimited,
  txChangeTrustRemove,
  txAccountMerge,
  txSetOptionsAddSigner,
  txSetOptionsHomeDomain,
  txSetOptionsClawback,
  txManageSellOffer,
  txManageBuyOffer,
  txCreatePassiveSellOffer,
  txPathPaymentStrictReceive,
  txPathPaymentStrictReceiveNoLimit,
  txPathPaymentStrictSend,
  txPathPaymentStrictSendNoLimit,
  txManageDataSet,
  txManageDataDelete,
  txBumpSequence,
  txCreateClaimableBalance,
  txClaimClaimableBalance,
  txBeginSponsoring,
  txEndSponsoring,
  txClawback,
  txSetTrustLineFlags,
  txLiquidityPoolDeposit,
  txLiquidityPoolWithdraw,
  txInvokeContract,
  txFeeBump,
  txLargeFee,
  txNotLargeFee,
  txSourceOverride,
  txManyOps,
  txUnicodeMemo,
  txInflation,
  txRevokeSponsorship,
  txNoExpiry,
  TESTNET,
  CONTRACT_ADDR,
  KP_DEST,
} from "./fixtures/fixtures.js";

const opts = { networkPassphrase: TESTNET };

function explain(xdr: string): ExplainResult {
  const r = explainEnvelope(xdr, opts);
  if ("kind" in r && r.kind === "fee-bump") throw new Error("unexpected fee-bump");
  return r as ExplainResult;
}

describe("explainEnvelope — operations", () => {
  it("payment XLM", () => {
    const r = explain(txPayment());
    assert.equal(r.operations.length, 1);
    const op = r.operations[0]!;
    assert.equal(op.kind, "payment");
    assert.match(op.sentence, /Pay/);
    assert.match(op.sentence, /XLM/);
    assert.match(op.sentence, /10/);
  });

  it("payment asset", () => {
    const r = explain(txPaymentAsset());
    const op = r.operations[0]!;
    assert.equal(op.kind, "payment");
    assert.match(op.sentence, /USDC/);
    assert.match(op.sentence, /100\.5/);
  });

  it("createAccount", () => {
    const r = explain(txCreateAccount());
    const op = r.operations[0]!;
    assert.equal(op.kind, "createAccount");
    assert.match(op.sentence, /Create account/);
    assert.match(op.sentence, /1 XLM/);
  });

  it("changeTrust add", () => {
    const r = explain(txChangeTrustAdd());
    const op = r.operations[0]!;
    assert.equal(op.kind, "changeTrust");
    assert.match(op.sentence, /trustline/);
    assert.match(op.sentence, /USDC/);
    assert.match(op.sentence, /10000/);
    // should NOT trigger UNKNOWN_ASSET_TRUSTLINE
    assert.equal(op.flags.filter(f => f.code === "UNKNOWN_ASSET_TRUSTLINE").length, 0);
  });

  it("changeTrust remove", () => {
    const r = explain(txChangeTrustRemove());
    const op = r.operations[0]!;
    assert.equal(op.kind, "changeTrust");
    assert.match(op.sentence, /Remove trustline/);
  });

  it("accountMerge", () => {
    const r = explain(txAccountMerge());
    const op = r.operations[0]!;
    assert.equal(op.kind, "accountMerge");
    assert.match(op.sentence, /Merge/);
    assert.equal(op.flags.filter(f => f.code === "ACCOUNT_MERGE").length, 1);
    assert.equal(op.flags[0]!.severity, "danger");
  });

  it("setOptions add signer", () => {
    const r = explain(txSetOptionsAddSigner());
    const op = r.operations[0]!;
    assert.equal(op.kind, "setOptions");
    assert.match(op.sentence, /signer/);
    const signerFlag = op.flags.find(f => f.code === "SET_SIGNER_OR_THRESHOLD");
    assert.ok(signerFlag, "expected SET_SIGNER_OR_THRESHOLD flag");
    assert.equal(signerFlag!.severity, "danger");
  });

  it("setOptions home domain", () => {
    const r = explain(txSetOptionsHomeDomain());
    const op = r.operations[0]!;
    const domainFlag = op.flags.find(f => f.code === "SET_HOME_DOMAIN_OR_FLAGS");
    assert.ok(domainFlag, "expected SET_HOME_DOMAIN_OR_FLAGS flag");
    assert.equal(domainFlag!.severity, "warn");
  });

  it("setOptions clawback enabled", () => {
    const r = explain(txSetOptionsClawback());
    const op = r.operations[0]!;
    const cb = op.flags.find(f => f.code === "CLAWBACK_ENABLED_BY_ISSUER");
    assert.ok(cb, "expected CLAWBACK_ENABLED_BY_ISSUER flag");
    assert.equal(cb!.severity, "warn");
  });

  it("manageSellOffer create", () => {
    const r = explain(txManageSellOffer());
    const op = r.operations[0]!;
    assert.equal(op.kind, "manageSellOffer");
    assert.match(op.sentence, /sell/i);
    assert.match(op.sentence, /USDC/);
  });

  it("manageBuyOffer create", () => {
    const r = explain(txManageBuyOffer());
    const op = r.operations[0]!;
    assert.equal(op.kind, "manageBuyOffer");
    assert.match(op.sentence, /buy/i);
  });

  it("createPassiveSellOffer", () => {
    const r = explain(txCreatePassiveSellOffer());
    const op = r.operations[0]!;
    assert.equal(op.kind, "createPassiveSellOffer");
    assert.match(op.sentence, /passive/i);
  });

  it("pathPaymentStrictReceive", () => {
    const r = explain(txPathPaymentStrictReceive());
    const op = r.operations[0]!;
    assert.equal(op.kind, "pathPaymentStrictReceive");
    assert.match(op.sentence, /path/i);
    assert.match(op.sentence, /USDC/);
  });

  it("pathPaymentStrictSend", () => {
    const r = explain(txPathPaymentStrictSend());
    const op = r.operations[0]!;
    assert.equal(op.kind, "pathPaymentStrictSend");
    assert.match(op.sentence, /exactly/i);
  });

  it("manageData set", () => {
    const r = explain(txManageDataSet());
    const op = r.operations[0]!;
    assert.equal(op.kind, "manageData");
    assert.match(op.sentence, /Set data/);
    assert.match(op.sentence, /myKey/);
    assert.match(op.sentence, /hello world/);
  });

  it("manageData delete", () => {
    const r = explain(txManageDataDelete());
    const op = r.operations[0]!;
    assert.equal(op.kind, "manageData");
    assert.match(op.sentence, /Delete data/);
  });

  it("bumpSequence", () => {
    const r = explain(txBumpSequence());
    const op = r.operations[0]!;
    assert.equal(op.kind, "bumpSequence");
    assert.match(op.sentence, /sequence/i);
    assert.match(op.sentence, /9999999/);
  });

  it("createClaimableBalance", () => {
    const r = explain(txCreateClaimableBalance());
    const op = r.operations[0]!;
    assert.equal(op.kind, "createClaimableBalance");
    assert.match(op.sentence, /claimable balance/i);
    assert.match(op.sentence, /5 XLM/);
  });

  it("claimClaimableBalance", () => {
    const r = explain(txClaimClaimableBalance());
    const op = r.operations[0]!;
    assert.equal(op.kind, "claimClaimableBalance");
    assert.match(op.sentence, /Claim/i);
  });

  it("beginSponsoringFutureReserves", () => {
    const r = explain(txBeginSponsoring());
    const op = r.operations[0]!;
    assert.equal(op.kind, "beginSponsoringFutureReserves");
    assert.match(op.sentence, /sponsor/i);
  });

  it("endSponsoringFutureReserves", () => {
    const r = explain(txEndSponsoring());
    const op = r.operations[0]!;
    assert.equal(op.kind, "endSponsoringFutureReserves");
    assert.match(op.sentence, /end/i);
  });

  it("clawback", () => {
    const r = explain(txClawback());
    const op = r.operations[0]!;
    assert.equal(op.kind, "clawback");
    assert.match(op.sentence, /Claw back/i);
    assert.match(op.sentence, /USDC/);
    assert.match(op.sentence, /50/);
  });

  it("setTrustLineFlags", () => {
    const r = explain(txSetTrustLineFlags());
    const op = r.operations[0]!;
    assert.equal(op.kind, "setTrustLineFlags");
    assert.match(op.sentence, /trustline flags/i);
  });

  it("liquidityPoolDeposit", () => {
    const r = explain(txLiquidityPoolDeposit());
    const op = r.operations[0]!;
    assert.equal(op.kind, "liquidityPoolDeposit");
    assert.match(op.sentence, /Deposit/i);
    assert.match(op.sentence, /pool/i);
  });

  it("liquidityPoolWithdraw", () => {
    const r = explain(txLiquidityPoolWithdraw());
    const op = r.operations[0]!;
    assert.equal(op.kind, "liquidityPoolWithdraw");
    assert.match(op.sentence, /Withdraw/i);
  });

  it("invokeHostFunction", () => {
    const r = explain(txInvokeContract());
    const op = r.operations[0]!;
    assert.equal(op.kind, "invokeHostFunction");
    assert.match(op.sentence, /transfer/);
    // CONTRACT_ADDR is the contract address
    const shortContractAddr = CONTRACT_ADDR.slice(0, 4) + "…" + CONTRACT_ADDR.slice(-4);
    assert.match(op.sentence, new RegExp(shortContractAddr.replace("…", ".*")));
    const contractFlag = op.flags.find(f => f.code === "CONTRACT_CALL");
    assert.ok(contractFlag, "expected CONTRACT_CALL flag");
    assert.equal(contractFlag!.severity, "info");
  });

  it("inflation", () => {
    const r = explain(txInflation());
    const op = r.operations[0]!;
    assert.equal(op.kind, "inflation");
    assert.match(op.sentence, /inflation/i);
  });

  it("revokeSponsorship", () => {
    const r = explain(txRevokeSponsorship());
    const op = r.operations[0]!;
    assert.equal(op.kind, "revokeSponsorship");
    assert.match(op.sentence, /sponsor/i);
  });
});

describe("explainEnvelope — risk flags", () => {
  it("ACCOUNT_MERGE triggers", () => {
    const r = explain(txAccountMerge());
    const flags = r.operations[0]!.flags;
    assert.ok(flags.some(f => f.code === "ACCOUNT_MERGE"), "ACCOUNT_MERGE should fire");
  });

  it("ACCOUNT_MERGE does not trigger on payment", () => {
    const r = explain(txPayment());
    const allFlags = r.operations.flatMap(op => op.flags);
    assert.ok(!allFlags.some(f => f.code === "ACCOUNT_MERGE"), "ACCOUNT_MERGE should not fire");
  });

  it("SET_SIGNER_OR_THRESHOLD triggers on signer change", () => {
    const r = explain(txSetOptionsAddSigner());
    const allFlags = r.operations.flatMap(op => op.flags);
    assert.ok(allFlags.some(f => f.code === "SET_SIGNER_OR_THRESHOLD"));
  });

  it("SET_SIGNER_OR_THRESHOLD does not trigger on home domain change", () => {
    const r = explain(txSetOptionsHomeDomain());
    const allFlags = r.operations.flatMap(op => op.flags);
    assert.ok(!allFlags.some(f => f.code === "SET_SIGNER_OR_THRESHOLD"));
  });

  it("SET_HOME_DOMAIN_OR_FLAGS triggers on home domain change", () => {
    const r = explain(txSetOptionsHomeDomain());
    const allFlags = r.operations.flatMap(op => op.flags);
    assert.ok(allFlags.some(f => f.code === "SET_HOME_DOMAIN_OR_FLAGS"));
  });

  it("SET_HOME_DOMAIN_OR_FLAGS does not trigger on payment", () => {
    const r = explain(txPayment());
    const allFlags = r.operations.flatMap(op => op.flags);
    assert.ok(!allFlags.some(f => f.code === "SET_HOME_DOMAIN_OR_FLAGS"));
  });

  it("UNKNOWN_ASSET_TRUSTLINE triggers on max limit", () => {
    const r = explain(txChangeTrustUnlimited());
    const allFlags = r.operations.flatMap(op => op.flags);
    assert.ok(allFlags.some(f => f.code === "UNKNOWN_ASSET_TRUSTLINE"));
  });

  it("UNKNOWN_ASSET_TRUSTLINE does not trigger on limited trustline", () => {
    const r = explain(txChangeTrustAdd());
    const allFlags = r.operations.flatMap(op => op.flags);
    assert.ok(!allFlags.some(f => f.code === "UNKNOWN_ASSET_TRUSTLINE"));
  });

  it("CLAWBACK_ENABLED_BY_ISSUER triggers when enabling clawback", () => {
    const r = explain(txSetOptionsClawback());
    const allFlags = r.operations.flatMap(op => op.flags);
    assert.ok(allFlags.some(f => f.code === "CLAWBACK_ENABLED_BY_ISSUER"));
  });

  it("CLAWBACK_ENABLED_BY_ISSUER does not trigger on home domain change", () => {
    const r = explain(txSetOptionsHomeDomain());
    const allFlags = r.operations.flatMap(op => op.flags);
    assert.ok(!allFlags.some(f => f.code === "CLAWBACK_ENABLED_BY_ISSUER"));
  });

  it("PATH_PAYMENT_NO_LIMIT triggers on extreme sendMax", () => {
    const r = explain(txPathPaymentStrictReceiveNoLimit());
    const allFlags = r.operations.flatMap(op => op.flags);
    assert.ok(allFlags.some(f => f.code === "PATH_PAYMENT_NO_LIMIT"), "expected PATH_PAYMENT_NO_LIMIT");
  });

  it("PATH_PAYMENT_NO_LIMIT does not trigger on reasonable sendMax", () => {
    const r = explain(txPathPaymentStrictReceive());
    const allFlags = r.operations.flatMap(op => op.flags);
    assert.ok(!allFlags.some(f => f.code === "PATH_PAYMENT_NO_LIMIT"), "PATH_PAYMENT_NO_LIMIT should not fire");
  });

  it("PATH_PAYMENT_NO_LIMIT triggers on zero destMin", () => {
    const r = explain(txPathPaymentStrictSendNoLimit());
    const allFlags = r.operations.flatMap(op => op.flags);
    assert.ok(allFlags.some(f => f.code === "PATH_PAYMENT_NO_LIMIT"), "expected PATH_PAYMENT_NO_LIMIT for zero destMin");
  });

  it("PATH_PAYMENT_NO_LIMIT does not trigger on reasonable destMin", () => {
    const r = explain(txPathPaymentStrictSend());
    const allFlags = r.operations.flatMap(op => op.flags);
    assert.ok(!allFlags.some(f => f.code === "PATH_PAYMENT_NO_LIMIT"), "PATH_PAYMENT_NO_LIMIT should not fire");
  });

  it("SOURCE_OVERRIDE triggers when op has different source", () => {
    const r = explain(txSourceOverride());
    const allFlags = r.operations.flatMap(op => op.flags);
    assert.ok(allFlags.some(f => f.code === "SOURCE_OVERRIDE"), "expected SOURCE_OVERRIDE");
  });

  it("SOURCE_OVERRIDE does not trigger when sources match", () => {
    const r = explain(txPayment());
    const allFlags = r.operations.flatMap(op => op.flags);
    assert.ok(!allFlags.some(f => f.code === "SOURCE_OVERRIDE"), "SOURCE_OVERRIDE should not fire");
  });

  it("CONTRACT_CALL triggers on invoke", () => {
    const r = explain(txInvokeContract());
    const allFlags = r.operations.flatMap(op => op.flags);
    assert.ok(allFlags.some(f => f.code === "CONTRACT_CALL"), "expected CONTRACT_CALL");
  });

  it("CONTRACT_CALL does not trigger on payment", () => {
    const r = explain(txPayment());
    const allFlags = r.operations.flatMap(op => op.flags);
    assert.ok(!allFlags.some(f => f.code === "CONTRACT_CALL"), "CONTRACT_CALL should not fire");
  });

  it("LARGE_FEE triggers on excessive fee", () => {
    const r = explain(txLargeFee());
    assert.ok(r.flags.some(f => f.code === "LARGE_FEE"), "expected LARGE_FEE at tx level");
  });

  it("LARGE_FEE does not trigger on normal fee", () => {
    const r = explain(txNotLargeFee());
    assert.ok(!r.flags.some(f => f.code === "LARGE_FEE"), "LARGE_FEE should not fire");
  });
});

describe("explainEnvelope — fee-bump", () => {
  it("parses a fee-bump transaction", () => {
    const raw = explainEnvelope(txFeeBump(), opts);
    assert.ok("kind" in raw, "expected fee-bump result");
    const r = raw as FeeBumpExplainResult;
    assert.equal(r.kind, "fee-bump");
    assert.ok(r.feeSource.length > 0);
    assert.ok(r.inner.operations.length > 0);
  });
});

describe("explainEnvelope — transaction metadata", () => {
  it("includes source, fee, memo, network", () => {
    const r = explain(txPayment());
    assert.match(r.source, /^G[A-Z2-7]{3}…[A-Z2-7]{4}$/);
    assert.match(r.fee, /stroops/);
    assert.equal(r.memo, "none");
    assert.ok(r.network.length > 0);
  });

  it("unicode memo does not crash", () => {
    const r = explain(txUnicodeMemo());
    assert.match(r.memo, /text:/);
  });

  it("100-operation transaction does not crash", () => {
    const r = explain(txManyOps());
    assert.equal(r.operations.length, 100);
  });
});

describe("explainEnvelope — robustness", () => {
  it("throws on empty string", () => {
    assert.throws(() => explainEnvelope("", opts), /xdrBase64 must be/);
  });

  it("throws on garbage base64", () => {
    assert.throws(() => explainEnvelope("AAAAAAAAAAAAAAAA", opts), /Failed to parse/);
  });

  it("throws on truncated XDR", () => {
    const full = txPayment();
    const truncated = full.slice(0, 20);
    assert.throws(() => explainEnvelope(truncated, opts), /Failed to parse/);
  });
});

describe("explainEnvelope — timeBounds display (item 5)", () => {
  it("minTime is null when minTime is 0 (no start limit)", () => {
    // All fixtures use FIXTURE_MIN_TIME = 0
    const r = explain(txPayment());
    assert.ok(r.timeBounds !== null, "timeBounds should be present");
    assert.equal(r.timeBounds!.minTime, null, "minTime 0 should be null");
  });

  it("maxTime is an ISO string when maxTime is non-zero", () => {
    const r = explain(txPayment());
    assert.ok(r.timeBounds !== null);
    assert.ok(typeof r.timeBounds!.maxTime === "string", "maxTime should be an ISO string");
    assert.match(r.timeBounds!.maxTime!, /^\d{4}-\d{2}-\d{2}T/);
  });

  it("maxTime is null when maxTime is 0 (no expiry)", () => {
    const r = explain(txNoExpiry());
    assert.ok(r.timeBounds !== null, "timeBounds should be present");
    assert.equal(r.timeBounds!.maxTime, null, "maxTime 0 should be null (no expiry)");
  });

  it("minTime is an ISO string when minTime is non-zero", () => {
    const r = explain(txNoExpiry());
    assert.ok(r.timeBounds !== null);
    assert.ok(typeof r.timeBounds!.minTime === "string", "minTime should be an ISO string");
    assert.match(r.timeBounds!.minTime!, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(r.timeBounds!.minTime, "1970-01-01T00:01:40.000Z");
  });
});
