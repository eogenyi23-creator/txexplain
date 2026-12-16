/**
 * Risk flag definitions and evaluation.
 *
 * Each rule is small and independently testable. See docs/risk-flags.md for
 * the documented rule list.
 */

import type { RiskFlag } from "./types.js";
import { MAX_TRUSTLINE_LIMIT } from "./format.js";

// ----- flag code constants -----

export const FLAG_ACCOUNT_MERGE = "ACCOUNT_MERGE";
export const FLAG_SET_SIGNER_OR_THRESHOLD = "SET_SIGNER_OR_THRESHOLD";
export const FLAG_SET_HOME_DOMAIN_OR_FLAGS = "SET_HOME_DOMAIN_OR_FLAGS";
export const FLAG_UNKNOWN_ASSET_TRUSTLINE = "UNKNOWN_ASSET_TRUSTLINE";
export const FLAG_CLAWBACK_ENABLED_BY_ISSUER = "CLAWBACK_ENABLED_BY_ISSUER";
export const FLAG_PATH_PAYMENT_NO_LIMIT = "PATH_PAYMENT_NO_LIMIT";
export const FLAG_SOURCE_OVERRIDE = "SOURCE_OVERRIDE";
export const FLAG_CONTRACT_CALL = "CONTRACT_CALL";
export const FLAG_CONTRACT_AUTH_SUB_INVOCATIONS = "CONTRACT_AUTH_SUB_INVOCATIONS";
export const FLAG_LARGE_FEE = "LARGE_FEE";

/** Network base fee per operation in stroops. */
export const NETWORK_BASE_FEE = 100;

/** Multiplier above which a fee is considered large. */
export const LARGE_FEE_MULTIPLIER = 100;

/**
 * "Absurdly permissive" threshold for path payment.
 * sendMax >= 1 000 000 XLM is treated as no meaningful send limit.
 * destMin <= 0.0000001 (1 stroop) is treated as no meaningful dest guarantee.
 */
export const PATH_PAYMENT_MAX_SEND = 1_000_000;
export const PATH_PAYMENT_MIN_DEST_STROOPS = 0.0000001; // 1 stroop

export function flagAccountMerge(): RiskFlag {
  return {
    code: FLAG_ACCOUNT_MERGE,
    severity: "danger",
    message:
      "Account merge moves all funds to the destination and permanently closes this account.",
  };
}

export function flagSetSignerOrThreshold(): RiskFlag {
  return {
    code: FLAG_SET_SIGNER_OR_THRESHOLD,
    severity: "danger",
    message:
      "This operation changes signers, master weight, or signing thresholds — it alters who controls the account.",
  };
}

export function flagSetHomeDomainOrFlags(): RiskFlag {
  return {
    code: FLAG_SET_HOME_DOMAIN_OR_FLAGS,
    severity: "warn",
    message:
      "This operation changes the home domain or account flags.",
  };
}

export function flagUnknownAssetTrustline(): RiskFlag {
  return {
    code: FLAG_UNKNOWN_ASSET_TRUSTLINE,
    severity: "warn",
    message:
      "Trustline limit is set to the maximum (unlimited). Verify this asset and issuer before trusting.",
  };
}

export function flagClawbackEnabledByIssuer(): RiskFlag {
  return {
    code: FLAG_CLAWBACK_ENABLED_BY_ISSUER,
    severity: "warn",
    message:
      "This operation enables clawback on the account, allowing asset issuers to reclaim tokens without consent.",
  };
}

export function flagPathPaymentNoLimit(): RiskFlag {
  return {
    code: FLAG_PATH_PAYMENT_NO_LIMIT,
    severity: "warn",
    message:
      "Path payment send-max or dest-min is set to an extreme value, offering no meaningful slippage protection.",
  };
}

export function flagSourceOverride(overrideSource: string): RiskFlag {
  return {
    code: FLAG_SOURCE_OVERRIDE,
    severity: "info",
    message: `This operation uses a different source account (${overrideSource}) than the transaction envelope.`,
  };
}

export function flagContractCall(): RiskFlag {
  return {
    code: FLAG_CONTRACT_CALL,
    severity: "info",
    message:
      "This operation invokes a smart contract. Verify the contract address and function before signing.",
  };
}

export function flagContractAuthSubInvocations(): RiskFlag {
  return {
    code: FLAG_CONTRACT_AUTH_SUB_INVOCATIONS,
    severity: "warn",
    message:
      "The authorisation tree contains sub-invocations, meaning the contract will call other contracts on your behalf.",
  };
}

export function flagLargeFee(fee: number, opCount: number): RiskFlag {
  const expected = NETWORK_BASE_FEE * opCount;
  return {
    code: FLAG_LARGE_FEE,
    severity: "warn",
    message: `Fee of ${fee} stroops is more than ${LARGE_FEE_MULTIPLIER}x the base fee (${expected} stroops for ${opCount} operation${opCount === 1 ? "" : "s"}).`,
  };
}

// ----- path-payment limit check -----

/**
 * Returns true if the sendMax value is so high it provides no slippage
 * protection for a strict-receive path payment.
 */
export function isPathPaymentNoLimitSend(sendMax: string): boolean {
  return parseFloat(sendMax) >= PATH_PAYMENT_MAX_SEND;
}

/**
 * Returns true if the destMin value provides no slippage protection
 * for a strict-send path payment (1 stroop or less).
 */
export function isPathPaymentNoLimitDest(destMin: string): boolean {
  return parseFloat(destMin) <= PATH_PAYMENT_MIN_DEST_STROOPS;
}

// ----- trustline limit check -----

export function isTrustlineMaxLimit(limit: string): boolean {
  return limit === MAX_TRUSTLINE_LIMIT;
}

// ----- large fee check -----

export function isLargeFee(feeStroops: number, opCount: number): boolean {
  return feeStroops > NETWORK_BASE_FEE * opCount * LARGE_FEE_MULTIPLIER;
}
