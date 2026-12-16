/**
 * Shared golden-test case list and serialiser.
 *
 * Both `test/golden.test.ts` and `scripts/update-golden.ts` import from here
 * so the case list, the serialiser, and the fixture calls are defined once and
 * cannot drift between the two files.
 */

import { Networks } from "@stellar/stellar-sdk";
import { explainEnvelope } from "../../src/explain-envelope.js";
import { decodeResultXdr } from "../../src/explain-failure.js";
import {
  txPayment,
  txPaymentAsset,
  txAccountMerge,
  txSetOptionsAddSigner,
  txChangeTrustUnlimited,
  txPathPaymentStrictReceiveNoLimit,
  txInvokeContract,
  txFeeBump,
  txLargeFee,
  txManyOps,
  resultXdr,
  resultXdrFailed,
} from "./fixtures.js";

export const GOLDEN_OPTS = { networkPassphrase: Networks.TESTNET };

/** Serialise golden data to canonical JSON (no stripping — data must be deterministic). */
export function serialise(data: unknown): string {
  return JSON.stringify(data, null, 2) + "\n";
}

export interface GoldenCase {
  name: string;
  compute: () => unknown;
}

export const GOLDEN_CASES: GoldenCase[] = [
  {
    name: "payment-xlm",
    compute: () => explainEnvelope(txPayment(), GOLDEN_OPTS),
  },
  {
    name: "payment-asset",
    compute: () => explainEnvelope(txPaymentAsset(), GOLDEN_OPTS),
  },
  {
    name: "account-merge",
    compute: () => explainEnvelope(txAccountMerge(), GOLDEN_OPTS),
  },
  {
    name: "set-options-signer",
    compute: () => explainEnvelope(txSetOptionsAddSigner(), GOLDEN_OPTS),
  },
  {
    name: "change-trust-unlimited",
    compute: () => explainEnvelope(txChangeTrustUnlimited(), GOLDEN_OPTS),
  },
  {
    name: "path-payment-no-limit",
    compute: () => explainEnvelope(txPathPaymentStrictReceiveNoLimit(), GOLDEN_OPTS),
  },
  {
    name: "invoke-contract",
    compute: () => explainEnvelope(txInvokeContract(), GOLDEN_OPTS),
  },
  {
    name: "fee-bump",
    compute: () => explainEnvelope(txFeeBump(), GOLDEN_OPTS),
  },
  {
    name: "large-fee",
    compute: () => explainEnvelope(txLargeFee(), GOLDEN_OPTS),
  },
  {
    name: "many-ops",
    compute: () => {
      const r = explainEnvelope(txManyOps(), GOLDEN_OPTS);
      return { opCount: (r as { operations: unknown[] }).operations.length };
    },
  },
  {
    name: "txbadseq",
    compute: () => decodeResultXdr(resultXdr("txBadSeq")),
  },
  {
    name: "payment-underfunded",
    compute: () => decodeResultXdr(resultXdrFailed("payment", "paymentUnderfunded")),
  },
];
