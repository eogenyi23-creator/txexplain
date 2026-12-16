/**
 * Explains a Stellar transaction envelope from base64 XDR.
 */

import {
  TransactionBuilder,
  Transaction,
  FeeBumpTransaction,
  Asset,
  Address,
  AuthClawbackEnabledFlag,
  AuthRequiredFlag,
  AuthRevocableFlag,
  AuthImmutableFlag,
} from "@stellar/stellar-sdk";
import type {
  ExplainOptions,
  ExplainResult,
  FeeBumpExplainResult,
  OperationSummary,
  RiskFlag,
} from "./types.js";
import { formatAmount, formatAsset, shortKey } from "./format.js";
import {
  flagAccountMerge,
  flagSetSignerOrThreshold,
  flagSetHomeDomainOrFlags,
  flagUnknownAssetTrustline,
  flagClawbackEnabledByIssuer,
  flagPathPaymentNoLimit,
  flagSourceOverride,
  flagContractCall,
  flagLargeFee,
  isPathPaymentNoLimitSend,
  isPathPaymentNoLimitDest,
  isTrustlineMaxLimit,
  isLargeFee,
} from "./risk-flags.js";

// Type helper — the SDK operation union uses a discriminated type field
// but TypeScript doesn't know the shapes without casting.
// We use unknown + runtime checks.
type AnyOp = {
  type: string;
  source?: string;
  [key: string]: unknown;
};

function formatMemo(memo: { type: string; value?: unknown }): string {
  switch (memo.type) {
    case "none":
      return "none";
    case "text": {
      const v = memo.value;
      if (typeof v === "string") return `text:"${v}"`;
      if (v instanceof Buffer || v instanceof Uint8Array)
        return `text:"${Buffer.from(v).toString("utf8")}"`;
      return "text";
    }
    case "id":
      return `id:${String(memo.value)}`;
    case "hash":
      return `hash:${Buffer.from(memo.value as Uint8Array).toString("hex").slice(0, 16)}…`;
    case "return":
      return `return:${Buffer.from(memo.value as Uint8Array).toString("hex").slice(0, 16)}…`;
    default:
      return memo.type;
  }
}

export function explainEnvelope(
  xdrBase64: string,
  options: ExplainOptions
): ExplainResult | FeeBumpExplainResult {
  if (!xdrBase64 || typeof xdrBase64 !== "string") {
    throw new Error("xdrBase64 must be a non-empty string");
  }

  let parsed: Transaction | FeeBumpTransaction;
  try {
    parsed = TransactionBuilder.fromXDR(xdrBase64, options.networkPassphrase);
  } catch (err) {
    throw new Error(
      `Failed to parse XDR: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (parsed instanceof FeeBumpTransaction) {
    return explainFeeBump(parsed, options);
  }

  return explainTransaction(parsed as Transaction, options);
}

function explainFeeBump(
  fb: FeeBumpTransaction,
  options: ExplainOptions
): FeeBumpExplainResult {
  const feeStroops = Number(fb.fee);
  const inner = explainTransaction(fb.innerTransaction as Transaction, options);
  const flags: RiskFlag[] = [];

  // Large fee check: compare against inner tx op count
  const opCount = Math.max(1, (inner as ExplainResult).operations.length);
  if (isLargeFee(feeStroops, opCount)) {
    flags.push(flagLargeFee(feeStroops, opCount));
  }

  return {
    kind: "fee-bump",
    feeSource: shortKey(fb.feeSource),
    baseFee: formatAmount(String(feeStroops / 1e7)) + " XLM",
    inner: inner as ExplainResult,
    flags,
  };
}

function explainTransaction(
  tx: Transaction,
  options: ExplainOptions
): ExplainResult {
  const feeStroops = Number(tx.fee);
  const opCount = Math.max(1, tx.operations.length);
  const txFlags: RiskFlag[] = [];

  if (isLargeFee(feeStroops, opCount)) {
    txFlags.push(flagLargeFee(feeStroops, opCount));
  }

  const operations: OperationSummary[] = tx.operations.map((op) =>
    explainOperation(op as AnyOp, tx.source)
  );

  // Collect all op-level flags into tx-level for top-level summary
  // (ops keep their own flags too)

  const timeBounds = tx.timeBounds
    ? {
        minTime:
          Number(tx.timeBounds.minTime) === 0
            ? null
            : new Date(Number(tx.timeBounds.minTime) * 1000).toISOString(),
        maxTime:
          Number(tx.timeBounds.maxTime) === 0
            ? null
            : new Date(Number(tx.timeBounds.maxTime) * 1000).toISOString(),
      }
    : null;

  return {
    network: options.networkPassphrase,
    source: shortKey(tx.source),
    fee: `${feeStroops} stroops`,
    memo: formatMemo(tx.memo as { type: string; value?: unknown }),
    timeBounds,
    operations,
    flags: txFlags,
  };
}

function explainOperation(op: AnyOp, txSource: string): OperationSummary {
  const flags: RiskFlag[] = [];

  if (op.source && op.source !== txSource) {
    flags.push(flagSourceOverride(shortKey(op.source as string)));
  }

  const sourceOverride = op.source ? shortKey(op.source as string) : undefined;

  switch (op.type) {
    case "payment":
      return explainPayment(op, flags, sourceOverride);
    case "pathPaymentStrictReceive":
      return explainPathPaymentStrictReceive(op, flags, sourceOverride);
    case "pathPaymentStrictSend":
      return explainPathPaymentStrictSend(op, flags, sourceOverride);
    case "createAccount":
      return explainCreateAccount(op, flags, sourceOverride);
    case "changeTrust":
      return explainChangeTrust(op, flags, sourceOverride);
    case "manageSellOffer":
      return explainManageSellOffer(op, flags, sourceOverride);
    case "manageBuyOffer":
      return explainManageBuyOffer(op, flags, sourceOverride);
    case "createPassiveSellOffer":
      return explainCreatePassiveSellOffer(op, flags, sourceOverride);
    case "setOptions":
      return explainSetOptions(op, flags, sourceOverride);
    case "accountMerge":
      return explainAccountMerge(op, flags, sourceOverride);
    case "manageData":
      return explainManageData(op, flags, sourceOverride);
    case "bumpSequence":
      return explainBumpSequence(op, flags, sourceOverride);
    case "createClaimableBalance":
      return explainCreateClaimableBalance(op, flags, sourceOverride);
    case "claimClaimableBalance":
      return explainClaimClaimableBalance(op, flags, sourceOverride);
    case "beginSponsoringFutureReserves":
      return explainBeginSponsoring(op, flags, sourceOverride);
    case "endSponsoringFutureReserves":
      return explainEndSponsoring(flags, sourceOverride);
    case "revokeSponsorship":
    case "revokeAccountSponsorship":
    case "revokeOfferSponsorship":
    case "revokeDataSponsorship":
    case "revokeClaimableBalanceSponsorship":
    case "revokeTrustlineSponsorship":
    case "revokeSignerSponsorship":
      return explainRevokeSponsorship(op, flags, sourceOverride);
    case "clawback":
      return explainClawback(op, flags, sourceOverride);
    case "clawbackClaimableBalance":
      return explainClawbackClaimableBalance(op, flags, sourceOverride);
    case "setTrustLineFlags":
      return explainSetTrustLineFlags(op, flags, sourceOverride);
    case "liquidityPoolDeposit":
      return explainLiquidityPoolDeposit(op, flags, sourceOverride);
    case "liquidityPoolWithdraw":
      return explainLiquidityPoolWithdraw(op, flags, sourceOverride);
    case "invokeHostFunction":
      return explainInvokeHostFunction(op, flags, sourceOverride);
    case "extendFootprintTtl":
      return explainExtendFootprintTtl(op, flags, sourceOverride);
    case "restoreFootprint":
      return explainRestoreFootprint(op, flags, sourceOverride);
    case "inflation":
      return {
        kind: "inflation",
        sentence: "Trigger the inflation mechanism.",
        details: {},
        flags,
        sourceOverride,
      };
    case "allowTrust":
      return explainAllowTrust(op, flags, sourceOverride);
    default:
      return {
        kind: "unsupported",
        sentence: `Unsupported operation type: ${op.type}.`,
        details: { rawType: op.type },
        flags,
        sourceOverride,
      };
  }
}

function explainPayment(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  const asset = op.asset as Asset;
  const dest = shortKey(op.destination as string);
  const amount = formatAmount(op.amount as string);
  const assetStr = formatAsset(asset);
  return {
    kind: "payment",
    sentence: `Pay ${amount} ${assetStr} to ${dest}.`,
    details: {
      destination: op.destination,
      asset: assetStr,
      amount: formatAmount(op.amount as string),
    },
    flags,
    sourceOverride,
  };
}

function explainPathPaymentStrictReceive(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  const destAsset = formatAsset(op.destAsset as Asset);
  const destAmount = formatAmount(op.destAmount as string);
  const dest = shortKey(op.destination as string);
  const sendMax = op.sendMax as string;
  const sendAsset = formatAsset(op.sendAsset as Asset);

  if (isPathPaymentNoLimitSend(sendMax)) {
    flags.push(flagPathPaymentNoLimit());
  }

  return {
    kind: "pathPaymentStrictReceive",
    sentence: `Send up to ${formatAmount(sendMax)} ${sendAsset} along a path so that ${dest} receives exactly ${destAmount} ${destAsset}.`,
    details: {
      destination: op.destination,
      sendAsset,
      sendMax: formatAmount(sendMax),
      destAsset,
      destAmount,
      path: ((op.path as Asset[]) ?? []).map(formatAsset),
    },
    flags,
    sourceOverride,
  };
}

function explainPathPaymentStrictSend(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  const sendAsset = formatAsset(op.sendAsset as Asset);
  const sendAmount = formatAmount(op.sendAmount as string);
  const dest = shortKey(op.destination as string);
  const destAsset = formatAsset(op.destAsset as Asset);
  const destMin = op.destMin as string;

  if (isPathPaymentNoLimitDest(destMin)) {
    flags.push(flagPathPaymentNoLimit());
  }

  return {
    kind: "pathPaymentStrictSend",
    sentence: `Send exactly ${sendAmount} ${sendAsset} along a path so that ${dest} receives at least ${formatAmount(destMin)} ${destAsset}.`,
    details: {
      destination: op.destination,
      sendAsset,
      sendAmount,
      destAsset,
      destMin: formatAmount(destMin),
      path: ((op.path as Asset[]) ?? []).map(formatAsset),
    },
    flags,
    sourceOverride,
  };
}

function explainCreateAccount(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  const dest = shortKey(op.destination as string);
  const startBalance = formatAmount(op.startingBalance as string);
  return {
    kind: "createAccount",
    sentence: `Create account ${dest} with a starting balance of ${startBalance} XLM.`,
    details: {
      destination: op.destination,
      startingBalance: startBalance,
    },
    flags,
    sourceOverride,
  };
}

function explainChangeTrust(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  const limit = op.limit as string;
  const line = op.line as Asset | { getLiquidityPoolParameters?: () => unknown };

  let assetStr: string;
  if (line instanceof Asset) {
    assetStr = formatAsset(line);
  } else {
    // Liquidity pool asset
    assetStr = "liquidity pool shares";
  }

  if (limit === "0" || limit === "0.0000000") {
    return {
      kind: "changeTrust",
      sentence: `Remove trustline for ${assetStr}.`,
      details: { asset: assetStr, limit: "0" },
      flags,
      sourceOverride,
    };
  }

  if (isTrustlineMaxLimit(limit)) {
    flags.push(flagUnknownAssetTrustline());
  }

  return {
    kind: "changeTrust",
    sentence: `Add or update trustline for ${assetStr} with a limit of ${formatAmount(limit)}.`,
    details: { asset: assetStr, limit: formatAmount(limit) },
    flags,
    sourceOverride,
  };
}

function explainManageSellOffer(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  const selling = formatAsset(op.selling as Asset);
  const buying = formatAsset(op.buying as Asset);
  const amount = formatAmount(op.amount as string);
  const price = op.price as string;
  const offerId = op.offerId as string | number;

  if (amount === "0" || amount === "0.0000000") {
    return {
      kind: "manageSellOffer",
      sentence: `Cancel sell offer #${offerId}.`,
      details: { offerId: String(offerId) },
      flags,
      sourceOverride,
    };
  }
  const verb = String(offerId) === "0" ? "Create" : "Update";
  return {
    kind: "manageSellOffer",
    sentence: `${verb} sell offer: sell ${amount} ${selling} for ${buying} at a price of ${price}.`,
    details: { selling, buying, amount, price, offerId: String(offerId) },
    flags,
    sourceOverride,
  };
}

function explainManageBuyOffer(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  const selling = formatAsset(op.selling as Asset);
  const buying = formatAsset(op.buying as Asset);
  const buyAmount = formatAmount(op.buyAmount as string);
  const price = op.price as string;
  const offerId = op.offerId as string | number;

  if (buyAmount === "0" || buyAmount === "0.0000000") {
    return {
      kind: "manageBuyOffer",
      sentence: `Cancel buy offer #${offerId}.`,
      details: { offerId: String(offerId) },
      flags,
      sourceOverride,
    };
  }
  const verb = String(offerId) === "0" ? "Create" : "Update";
  return {
    kind: "manageBuyOffer",
    sentence: `${verb} buy offer: buy ${buyAmount} ${buying} with ${selling} at a price of ${price}.`,
    details: { selling, buying, buyAmount, price, offerId: String(offerId) },
    flags,
    sourceOverride,
  };
}

function explainCreatePassiveSellOffer(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  const selling = formatAsset(op.selling as Asset);
  const buying = formatAsset(op.buying as Asset);
  const amount = formatAmount(op.amount as string);
  const price = op.price as string;
  return {
    kind: "createPassiveSellOffer",
    sentence: `Create a passive sell offer: sell ${amount} ${selling} for ${buying} at a price of ${price} (will not cross existing offers).`,
    details: { selling, buying, amount, price },
    flags,
    sourceOverride,
  };
}

function explainSetOptions(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  const changes: string[] = [];
  const details: Record<string, unknown> = {};

  let signerOrThresholdChanged = false;
  let homeDomainOrFlagsChanged = false;

  if (op.masterWeight !== undefined) {
    changes.push(`set master weight to ${op.masterWeight}`);
    details["masterWeight"] = op.masterWeight;
    signerOrThresholdChanged = true;
  }
  if (op.lowThreshold !== undefined) {
    changes.push(`set low threshold to ${op.lowThreshold}`);
    details["lowThreshold"] = op.lowThreshold;
    signerOrThresholdChanged = true;
  }
  if (op.medThreshold !== undefined) {
    changes.push(`set medium threshold to ${op.medThreshold}`);
    details["medThreshold"] = op.medThreshold;
    signerOrThresholdChanged = true;
  }
  if (op.highThreshold !== undefined) {
    changes.push(`set high threshold to ${op.highThreshold}`);
    details["highThreshold"] = op.highThreshold;
    signerOrThresholdChanged = true;
  }
  if (op.signer !== undefined) {
    const signer = op.signer as { ed25519PublicKey?: string; sha256Hash?: Buffer; preAuthTx?: Buffer; weight: number };
    const keyDesc = signer.ed25519PublicKey
      ? shortKey(signer.ed25519PublicKey)
      : signer.sha256Hash
        ? `sha256:${Buffer.from(signer.sha256Hash).toString("hex").slice(0, 8)}…`
        : `preauth:${Buffer.from(signer.preAuthTx!).toString("hex").slice(0, 8)}…`;
    if (signer.weight === 0) {
      changes.push(`remove signer ${keyDesc}`);
    } else {
      changes.push(`add/update signer ${keyDesc} with weight ${signer.weight}`);
    }
    details["signer"] = { key: keyDesc, weight: signer.weight };
    signerOrThresholdChanged = true;
  }
  if (op.homeDomain !== undefined) {
    changes.push(`set home domain to "${op.homeDomain}"`);
    details["homeDomain"] = op.homeDomain;
    homeDomainOrFlagsChanged = true;
  }
  if (op.setFlags !== undefined) {
    const flagNames = describeAuthFlags(op.setFlags as number);
    changes.push(`set flags: ${flagNames.join(", ")}`);
    details["setFlags"] = flagNames;
    homeDomainOrFlagsChanged = true;

    // Check for clawback
    if ((op.setFlags as number) & AuthClawbackEnabledFlag) {
      flags.push(flagClawbackEnabledByIssuer());
    }
  }
  if (op.clearFlags !== undefined) {
    const flagNames = describeAuthFlags(op.clearFlags as number);
    changes.push(`clear flags: ${flagNames.join(", ")}`);
    details["clearFlags"] = flagNames;
    homeDomainOrFlagsChanged = true;
  }
  if (op.inflationDest !== undefined) {
    changes.push(`set inflation destination to ${shortKey(op.inflationDest as string)}`);
    details["inflationDest"] = op.inflationDest;
  }

  if (signerOrThresholdChanged) {
    flags.push(flagSetSignerOrThreshold());
  }
  if (homeDomainOrFlagsChanged) {
    flags.push(flagSetHomeDomainOrFlags());
  }

  const sentence =
    changes.length === 0
      ? "Set options (no changes specified)."
      : `Set options: ${changes.join("; ")}.`;

  return {
    kind: "setOptions",
    sentence,
    details,
    flags,
    sourceOverride,
  };
}

function describeAuthFlags(flags: number): string[] {
  const names: string[] = [];
  if (flags & AuthRequiredFlag) names.push("auth_required");
  if (flags & AuthRevocableFlag) names.push("auth_revocable");
  if (flags & AuthImmutableFlag) names.push("auth_immutable");
  if (flags & AuthClawbackEnabledFlag) names.push("clawback_enabled");
  if (names.length === 0) names.push(String(flags));
  return names;
}

function explainAccountMerge(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  flags.push(flagAccountMerge());
  const dest = shortKey(op.destination as string);
  return {
    kind: "accountMerge",
    sentence: `Merge this account into ${dest}, sending all funds and closing the account.`,
    details: { destination: op.destination },
    flags,
    sourceOverride,
  };
}

function explainManageData(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  const name = op.name as string;
  const value = op.value as Buffer | null | undefined;

  if (!value || (Buffer.isBuffer(value) && value.length === 0)) {
    return {
      kind: "manageData",
      sentence: `Delete data entry "${name}".`,
      details: { name },
      flags,
      sourceOverride,
    };
  }

  const displayValue = Buffer.isBuffer(value)
    ? tryUtf8(value) ?? `0x${value.toString("hex")}`
    : String(value);

  return {
    kind: "manageData",
    sentence: `Set data entry "${name}" to ${displayValue}.`,
    details: { name, value: displayValue },
    flags,
    sourceOverride,
  };
}

function tryUtf8(buf: Buffer): string | null {
  try {
    const s = buf.toString("utf8");
    // Only treat as UTF-8 if it's printable ASCII or common unicode
    if (/^[\x20-\x7E\u00A0-\uFFFF]*$/.test(s)) return `"${s}"`;
    return null;
  } catch {
    return null;
  }
}

function explainBumpSequence(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  return {
    kind: "bumpSequence",
    sentence: `Bump sequence number to at least ${op.bumpTo}.`,
    details: { bumpTo: String(op.bumpTo) },
    flags,
    sourceOverride,
  };
}

function explainCreateClaimableBalance(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  const asset = formatAsset(op.asset as Asset);
  const amount = formatAmount(op.amount as string);
  const claimants = (op.claimants as Array<{ destination: string }>).map((c) =>
    shortKey(c.destination)
  );
  return {
    kind: "createClaimableBalance",
    sentence: `Create a claimable balance of ${amount} ${asset} for ${claimants.join(", ")}.`,
    details: { asset, amount, claimants },
    flags,
    sourceOverride,
  };
}

function explainClaimClaimableBalance(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  const balanceId = op.balanceId as string;
  return {
    kind: "claimClaimableBalance",
    sentence: `Claim claimable balance ${balanceId.slice(0, 16)}….`,
    details: { balanceId },
    flags,
    sourceOverride,
  };
}

function explainBeginSponsoring(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  const sponsoredId = shortKey(op.sponsoredId as string);
  return {
    kind: "beginSponsoringFutureReserves",
    sentence: `Begin sponsoring future reserves for account ${sponsoredId}.`,
    details: { sponsoredId: op.sponsoredId },
    flags,
    sourceOverride,
  };
}

function explainEndSponsoring(
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  return {
    kind: "endSponsoringFutureReserves",
    sentence: "End the current sponsoring-future-reserves block.",
    details: {},
    flags,
    sourceOverride,
  };
}

function explainRevokeSponsorship(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  // The SDK uses per-subtype names but they all decode the same fields
  const details: Record<string, unknown> = {};
  let sentence = "Revoke sponsorship.";

  if (op.account) {
    details["account"] = op.account;
    sentence = `Revoke sponsorship of account ${shortKey(op.account as string)}.`;
  } else if (op.trustline) {
    const tl = op.trustline as { accountId: string; asset: Asset };
    details["trustline"] = { accountId: tl.accountId, asset: formatAsset(tl.asset) };
    sentence = `Revoke sponsorship of trustline for ${shortKey(tl.accountId)}.`;
  } else if (op.offer) {
    const offer = op.offer as { sellerId: string; offerId: string };
    details["offer"] = offer;
    sentence = `Revoke sponsorship of offer #${offer.offerId} from ${shortKey(offer.sellerId)}.`;
  } else if (op.seller && op.offerId !== undefined) {
    // revokeOfferSponsorship
    details["seller"] = op.seller;
    details["offerId"] = op.offerId;
    sentence = `Revoke sponsorship of offer #${String(op.offerId)} from ${shortKey(op.seller as string)}.`;
  } else if (op.data) {
    const data = op.data as { accountId: string; dataName: string };
    details["data"] = data;
    sentence = `Revoke sponsorship of data entry "${data.dataName}" on ${shortKey(data.accountId)}.`;
  } else if (op.name !== undefined && op.account === undefined && op.claimableBalance === undefined) {
    // revokeDataSponsorship
    details["name"] = op.name;
    sentence = `Revoke sponsorship of data entry "${String(op.name)}".`;
  } else if (op.claimableBalance) {
    details["claimableBalance"] = op.claimableBalance;
    sentence = `Revoke sponsorship of claimable balance.`;
  } else if (op.liquidityPool) {
    details["liquidityPool"] = op.liquidityPool;
    sentence = `Revoke sponsorship of liquidity pool.`;
  } else if (op.signer) {
    const signer = op.signer as { accountId?: string; signerKey?: string; ed25519PublicKey?: string };
    details["signer"] = signer;
    const signerKey = signer.signerKey ?? signer.ed25519PublicKey ?? "unknown";
    const accountId = signer.accountId ?? "unknown";
    sentence = `Revoke sponsorship of signer ${shortKey(signerKey)} on ${shortKey(accountId)}.`;
  }

  return {
    kind: "revokeSponsorship",
    sentence,
    details,
    flags,
    sourceOverride,
  };
}

function explainClawback(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  const asset = formatAsset(op.asset as Asset);
  const amount = formatAmount(op.amount as string);
  const from = shortKey(op.from as string);
  return {
    kind: "clawback",
    sentence: `Claw back ${amount} ${asset} from ${from}.`,
    details: { asset, amount, from: op.from },
    flags,
    sourceOverride,
  };
}

function explainClawbackClaimableBalance(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  return {
    kind: "clawbackClaimableBalance",
    sentence: `Claw back claimable balance ${(op.balanceId as string).slice(0, 16)}….`,
    details: { balanceId: op.balanceId },
    flags,
    sourceOverride,
  };
}

function explainSetTrustLineFlags(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  const trustor = shortKey(op.trustor as string);
  const asset = formatAsset(op.asset as Asset);
  const setFlags = op.setFlags as number | undefined;
  const clearFlags = op.clearFlags as number | undefined;
  const changes: string[] = [];
  if (setFlags) changes.push(`set: ${describeTrustlineFlags(setFlags).join(", ")}`);
  if (clearFlags) changes.push(`clear: ${describeTrustlineFlags(clearFlags).join(", ")}`);
  return {
    kind: "setTrustLineFlags",
    sentence: `Modify trustline flags for ${trustor} on asset ${asset}: ${changes.join("; ") || "no changes"}.`,
    details: {
      trustor: op.trustor,
      asset,
      setFlags: setFlags ? describeTrustlineFlags(setFlags) : [],
      clearFlags: clearFlags ? describeTrustlineFlags(clearFlags) : [],
    },
    flags,
    sourceOverride,
  };
}

function describeTrustlineFlags(f: number): string[] {
  const names: string[] = [];
  if (f & 1) names.push("authorized");
  if (f & 2) names.push("authorized_to_maintain_liabilities");
  if (f & 4) names.push("clawback_enabled");
  if (names.length === 0) names.push(String(f));
  return names;
}

function explainLiquidityPoolDeposit(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  const poolId = (op.liquidityPoolId as string).slice(0, 16) + "…";
  const maxA = formatAmount(op.maxAmountA as string);
  const maxB = formatAmount(op.maxAmountB as string);
  return {
    kind: "liquidityPoolDeposit",
    sentence: `Deposit up to ${maxA} and ${maxB} into liquidity pool ${poolId}.`,
    details: {
      liquidityPoolId: op.liquidityPoolId,
      maxAmountA: maxA,
      maxAmountB: maxB,
      minPrice: op.minPrice,
      maxPrice: op.maxPrice,
    },
    flags,
    sourceOverride,
  };
}

function explainLiquidityPoolWithdraw(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  const poolId = (op.liquidityPoolId as string).slice(0, 16) + "…";
  const amount = formatAmount(op.amount as string);
  const minA = formatAmount(op.minAmountA as string);
  const minB = formatAmount(op.minAmountB as string);
  return {
    kind: "liquidityPoolWithdraw",
    sentence: `Withdraw ${amount} pool shares from liquidity pool ${poolId}, receiving at least ${minA} and ${minB}.`,
    details: {
      liquidityPoolId: op.liquidityPoolId,
      amount,
      minAmountA: minA,
      minAmountB: minB,
    },
    flags,
    sourceOverride,
  };
}

function explainInvokeHostFunction(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  flags.push(flagContractCall());

  const func = op.func as {
    switch: () => { name: string };
    invokeContract?: () => {
      contractAddress: () => unknown;
      functionName: () => { toString: () => string };
      args: () => unknown[];
    };
    createContract?: () => unknown;
    uploadContractWasm?: () => unknown;
  };

  const funcType = func.switch().name;

  if (funcType === "hostFunctionTypeInvokeContract" && func.invokeContract) {
    const ic = func.invokeContract();
    let contractAddr = "unknown";
    try {
      contractAddr = Address.fromScAddress(ic.contractAddress() as Parameters<typeof Address.fromScAddress>[0]).toString();
    } catch {
      // keep unknown
    }
    const fnName = ic.functionName().toString();
    const short = shortKey(contractAddr);
    return {
      kind: "invokeHostFunction",
      sentence: `Call function "${fnName}" on contract ${short}.`,
      details: {
        contractAddress: contractAddr,
        functionName: fnName,
        argCount: ic.args().length,
        hostFunctionType: funcType,
      },
      flags,
      sourceOverride,
    };
  }

  if (funcType === "hostFunctionTypeCreateContract") {
    return {
      kind: "invokeHostFunction",
      sentence: "Deploy a new smart contract.",
      details: { hostFunctionType: funcType },
      flags,
      sourceOverride,
    };
  }

  if (funcType === "hostFunctionTypeUploadContractWasm") {
    return {
      kind: "invokeHostFunction",
      sentence: "Upload WebAssembly bytecode for a smart contract.",
      details: { hostFunctionType: funcType },
      flags,
      sourceOverride,
    };
  }

  if (funcType === "hostFunctionTypeCreateContractV2") {
    return {
      kind: "invokeHostFunction",
      sentence: "Deploy a new smart contract (v2).",
      details: { hostFunctionType: funcType },
      flags,
      sourceOverride,
    };
  }

  return {
    kind: "invokeHostFunction",
    sentence: `Invoke host function (${funcType}).`,
    details: { hostFunctionType: funcType },
    flags,
    sourceOverride,
  };
}

function explainExtendFootprintTtl(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  return {
    kind: "extendFootprintTtl",
    sentence: `Extend the time-to-live of ledger entries by ${op.extendTo} ledgers.`,
    details: { extendTo: op.extendTo },
    flags,
    sourceOverride,
  };
}

function explainRestoreFootprint(
  _op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  return {
    kind: "restoreFootprint",
    sentence: "Restore archived ledger entries.",
    details: {},
    flags,
    sourceOverride,
  };
}

function explainAllowTrust(
  op: AnyOp,
  flags: RiskFlag[],
  sourceOverride?: string
): OperationSummary {
  const trustor = shortKey(op.trustor as string);
  const assetCode = op.assetCode as string;
  const authorize = op.authorize as boolean | number;
  const verb = authorize ? "Authorize" : "Revoke authorisation on";
  return {
    kind: "allowTrust",
    sentence: `${verb} trustline for asset ${assetCode} held by ${trustor}.`,
    details: { trustor: op.trustor, assetCode, authorize },
    flags,
    sourceOverride,
  };
}
