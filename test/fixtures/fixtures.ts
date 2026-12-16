/**
 * Builds test transactions using the Stellar SDK.
 * All fixtures are created in-memory — no network calls.
 */

import {
  TransactionBuilder,
  Keypair,
  Networks,
  Operation,
  Asset,
  Account,
  Claimant,
  Address,
  nativeToScVal,
  xdr,
  Contract,
  Memo,
} from "@stellar/stellar-sdk";

export const TESTNET = Networks.TESTNET;

/**
 * Fixed time bounds used in every fixture so that serialised XDR is
 * deterministic across builds and machines.
 *
 * MIN_TIME = 0  (no start limit)
 * MAX_TIME = 2_000_000_000  (2033-05-18, well past the present)
 */
export const FIXTURE_MIN_TIME = 0;
export const FIXTURE_MAX_TIME = 2_000_000_000;

// Fixed keypairs for reproducibility in golden tests
export const KP_SRC = Keypair.fromSecret("SAJIO6XYLFAR46VJF2UCQN3NWTHZQFNXYMZCUEOSIW5EEAF4JJ6ZCGHS");
export const KP_DEST = Keypair.fromSecret("SDYVIMD25Y4U2UOGBSUKX3F3KKFH3JN53QYDXDM2EWABLEFJPFDUVM6T");
export const KP_ISSUER = Keypair.fromSecret("SCEBIS2Y56E56HB4PGJWFOXS4I6XY3PXV5SPYJRUND5G53LU7IJD65T7");
export const KP_EXTRA = Keypair.fromSecret("SCIECZU25G5MCHVSHXHJBSCIJBUMFY74OATTWBP4QSWW6UHPXDL3UQVR");

export const USDC = new Asset("USDC", KP_ISSUER.publicKey());
export const BTC = new Asset("BTC", KP_ISSUER.publicKey());
export const ETH = new Asset("ETH", KP_ISSUER.publicKey());

export const CONTRACT_ID_BYTES = Buffer.alloc(32, 0xab);
export const CONTRACT_ADDR = Address.contract(CONTRACT_ID_BYTES).toString();

export function makeAccount(kp: Keypair, seq = "100"): Account {
  return new Account(kp.publicKey(), seq);
}

// ----- individual operation transactions -----

export function txPayment(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.payment({
      destination: KP_DEST.publicKey(),
      asset: Asset.native(),
      amount: "10",
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txPaymentAsset(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.payment({
      destination: KP_DEST.publicKey(),
      asset: USDC,
      amount: "100.5",
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txCreateAccount(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.createAccount({
      destination: KP_DEST.publicKey(),
      startingBalance: "1",
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txChangeTrustAdd(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.changeTrust({
      asset: USDC,
      limit: "10000",
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txChangeTrustUnlimited(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.changeTrust({
      asset: USDC,
      // No limit — SDK defaults to max (triggers UNKNOWN_ASSET_TRUSTLINE)
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txChangeTrustRemove(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.changeTrust({
      asset: USDC,
      limit: "0",
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txAccountMerge(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.accountMerge({
      destination: KP_DEST.publicKey(),
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txSetOptionsAddSigner(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.setOptions({
      signer: { ed25519PublicKey: KP_EXTRA.publicKey(), weight: 2 },
      masterWeight: 1,
      lowThreshold: 1,
      medThreshold: 2,
      highThreshold: 3,
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txSetOptionsHomeDomain(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.setOptions({
      homeDomain: "example.com",
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txSetOptionsClawback(): string {
  const src = makeAccount(KP_SRC);
  // AuthClawbackEnabledFlag = 8
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.setOptions({
      setFlags: 8, // AuthClawbackEnabledFlag
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txManageSellOffer(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.manageSellOffer({
      selling: USDC,
      buying: Asset.native(),
      amount: "100",
      price: "1.5",
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txManageBuyOffer(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.manageBuyOffer({
      selling: Asset.native(),
      buying: USDC,
      buyAmount: "50",
      price: "1.5",
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txCreatePassiveSellOffer(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.createPassiveSellOffer({
      selling: USDC,
      buying: Asset.native(),
      amount: "50",
      price: "2",
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txPathPaymentStrictReceive(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(),
      sendMax: "10",
      destination: KP_DEST.publicKey(),
      destAsset: USDC,
      destAmount: "100",
      path: [BTC],
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txPathPaymentStrictReceiveNoLimit(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(),
      sendMax: "9999999", // triggers PATH_PAYMENT_NO_LIMIT
      destination: KP_DEST.publicKey(),
      destAsset: USDC,
      destAmount: "100",
      path: [],
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txPathPaymentStrictSend(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.pathPaymentStrictSend({
      sendAsset: Asset.native(),
      sendAmount: "10",
      destination: KP_DEST.publicKey(),
      destAsset: USDC,
      destMin: "90",
      path: [],
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txPathPaymentStrictSendNoLimit(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.pathPaymentStrictSend({
      sendAsset: Asset.native(),
      sendAmount: "10",
      destination: KP_DEST.publicKey(),
      destAsset: USDC,
      destMin: "0.0000001", // 1 stroop — triggers PATH_PAYMENT_NO_LIMIT
      path: [],
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txManageDataSet(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.manageData({
      name: "myKey",
      value: Buffer.from("hello world"),
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txManageDataDelete(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.manageData({
      name: "myKey",
      value: null,
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txBumpSequence(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.bumpSequence({
      bumpTo: "9999999",
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txCreateClaimableBalance(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.createClaimableBalance({
      asset: Asset.native(),
      amount: "5",
      claimants: [new Claimant(KP_DEST.publicKey())],
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txClaimClaimableBalance(): string {
  const src = makeAccount(KP_SRC);
  const balanceId = "00000000" + "a".repeat(64); // fake balance ID (64 hex digits for the hash part)
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.claimClaimableBalance({
      balanceId,
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txBeginSponsoring(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.beginSponsoringFutureReserves({
      sponsoredId: KP_DEST.publicKey(),
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txEndSponsoring(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.endSponsoringFutureReserves({}))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txClawback(): string {
  const src = makeAccount(KP_ISSUER);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.clawback({
      asset: USDC,
      from: KP_DEST.publicKey(),
      amount: "50",
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txSetTrustLineFlags(): string {
  const src = makeAccount(KP_ISSUER);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.setTrustLineFlags({
      trustor: KP_DEST.publicKey(),
      asset: USDC,
      flags: {
        authorized: true,
        authorizedToMaintainLiabilities: false,
        clawbackEnabled: false,
      },
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export const FAKE_POOL_ID = "a".repeat(64);

export function txLiquidityPoolDeposit(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.liquidityPoolDeposit({
      liquidityPoolId: FAKE_POOL_ID,
      maxAmountA: "100",
      maxAmountB: "100",
      minPrice: "0.1",
      maxPrice: "10",
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txLiquidityPoolWithdraw(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.liquidityPoolWithdraw({
      liquidityPoolId: FAKE_POOL_ID,
      amount: "10",
      minAmountA: "5",
      minAmountB: "5",
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txInvokeContract(): string {
  const src = makeAccount(KP_SRC);
  const contract = new Contract(CONTRACT_ADDR);
  const fn = contract.call(
    "transfer",
    nativeToScVal(KP_DEST.publicKey(), { type: "address" }),
    nativeToScVal(1000n, { type: "i128" }),
  );
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(fn)
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txFeeBump(): string {
  const src = makeAccount(KP_SRC);
  const inner = new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.payment({
      destination: KP_DEST.publicKey(),
      asset: Asset.native(),
      amount: "1",
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build();
  inner.sign(KP_SRC);
  const fb = TransactionBuilder.buildFeeBumpTransaction(
    KP_EXTRA,
    "200",
    inner,
    TESTNET
  );
  return fb.toXDR();
}

export function txLargeFee(): string {
  const src = makeAccount(KP_SRC);
  // fee = 100 * 100 * 100 + 1 = 1 000 001 (> 100x base for 1 op)
  return new TransactionBuilder(src, { fee: "1000001", networkPassphrase: TESTNET })
    .addOperation(Operation.payment({
      destination: KP_DEST.publicKey(),
      asset: Asset.native(),
      amount: "1",
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txNotLargeFee(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.payment({
      destination: KP_DEST.publicKey(),
      asset: Asset.native(),
      amount: "1",
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txSourceOverride(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.payment({
      source: KP_EXTRA.publicKey(), // different from tx source
      destination: KP_DEST.publicKey(),
      asset: Asset.native(),
      amount: "1",
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txManyOps(): string {
  const src = makeAccount(KP_SRC);
  const builder = new TransactionBuilder(src, { fee: "10000", networkPassphrase: TESTNET });
  for (let i = 0; i < 100; i++) {
    builder.addOperation(Operation.manageData({
      name: `key${i}`,
      value: Buffer.from(`value${i}`),
    }));
  }
  return builder.setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME).build().toXDR();
}

export function txUnicodeMemo(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, {
    fee: "100",
    networkPassphrase: TESTNET,
    memo: Memo.text("こんにちは 🌟"),
  })
    .addOperation(Operation.payment({
      destination: KP_DEST.publicKey(),
      asset: Asset.native(),
      amount: "1",
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

export function txInflation(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.inflation({}))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

/** Fixture with no expiry (maxTime = 0, minTime = 100). */
export function txNoExpiry(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.inflation({}))
    .setTimebounds(100, 0)
    .build()
    .toXDR();
}

export function txRevokeSponsorship(): string {
  const src = makeAccount(KP_SRC);
  return new TransactionBuilder(src, { fee: "100", networkPassphrase: TESTNET })
    .addOperation(Operation.revokeAccountSponsorship({
      account: KP_DEST.publicKey(),
    }))
    .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
    .build()
    .toXDR();
}

// ----- TransactionResult XDR builders -----

export function resultXdr(txCodeName: string): string {
  const result = new xdr.TransactionResult({
    feeCharged: xdr.Int64.fromString("100"),
    result: (xdr.TransactionResultResult as unknown as Record<string, () => unknown>)[txCodeName]?.() as ReturnType<typeof xdr.TransactionResultResult.txBadSeq>,
    ext: xdr.TransactionResultExt.fromXDR(Buffer.from([0, 0, 0, 0])),
  });
  return result.toXDR("base64");
}

export function resultXdrFailed(opTypeName: string, opCodeName: string): string {
  const opResult = buildOperationResult(opTypeName, opCodeName);

  const result = new xdr.TransactionResult({
    feeCharged: xdr.Int64.fromString("100"),
    result: xdr.TransactionResultResult.txFailed([opResult]),
    ext: xdr.TransactionResultExt.fromXDR(Buffer.from([0, 0, 0, 0])),
  });
  return result.toXDR("base64");
}

/**
 * Builds a single OperationResult for the given operation type and result code.
 * Shared by the plain txFailed builder and the fee-bump inner-result builders.
 */
function buildOperationResult(opTypeName: string, opCodeName: string): ReturnType<typeof xdr.OperationResult.opInner> {
  const tr = xdr.OperationResultTr;
  // Cast result types through unknown to avoid strict null issues with the
  // dynamic index access pattern.
  type AnyFn = () => unknown;
  const methodMap: Record<string, () => ReturnType<typeof xdr.OperationResult.opInner>> = {
    payment: () => xdr.OperationResult.opInner(
      tr.payment(((xdr.PaymentResult as unknown as Record<string, AnyFn>)[opCodeName]?.() as xdr.PaymentResult))
    ),
    createAccount: () => xdr.OperationResult.opInner(
      tr.createAccount(((xdr.CreateAccountResult as unknown as Record<string, AnyFn>)[opCodeName]?.() as xdr.CreateAccountResult))
    ),
    changeTrust: () => xdr.OperationResult.opInner(
      tr.changeTrust(((xdr.ChangeTrustResult as unknown as Record<string, AnyFn>)[opCodeName]?.() as xdr.ChangeTrustResult))
    ),
    manageSellOffer: () => xdr.OperationResult.opInner(
      tr.manageSellOffer(buildManageOfferResult("manageSellOffer", opCodeName))
    ),
    pathPaymentStrictReceive: () => xdr.OperationResult.opInner(
      tr.pathPaymentStrictReceive(buildPathPaymentReceiveResult(opCodeName))
    ),
    setOptions: () => xdr.OperationResult.opInner(
      tr.setOptions(((xdr.SetOptionsResult as unknown as Record<string, AnyFn>)[opCodeName]?.() as xdr.SetOptionsResult))
    ),
    accountMerge: () => xdr.OperationResult.opInner(
      tr.accountMerge(buildAccountMergeResult(opCodeName))
    ),
    manageData: () => xdr.OperationResult.opInner(
      tr.manageData(((xdr.ManageDataResult as unknown as Record<string, AnyFn>)[opCodeName]?.() as xdr.ManageDataResult))
    ),
    bumpSequence: () => xdr.OperationResult.opInner(
      tr.bumpSequence(((xdr.BumpSequenceResult as unknown as Record<string, AnyFn>)[opCodeName]?.() as xdr.BumpSequenceResult))
    ),
    claimClaimableBalance: () => xdr.OperationResult.opInner(
      tr.claimClaimableBalance(((xdr.ClaimClaimableBalanceResult as unknown as Record<string, AnyFn>)[opCodeName]?.() as xdr.ClaimClaimableBalanceResult))
    ),
    invokeHostFunction: () => xdr.OperationResult.opInner(
      tr.invokeHostFunction(((xdr.InvokeHostFunctionResult as unknown as Record<string, AnyFn>)[opCodeName]?.() as xdr.InvokeHostFunctionResult))
    ),
  };

  const opResult = methodMap[opTypeName]?.();
  if (!opResult) {
    throw new Error(`No result builder for op type: ${opTypeName}`);
  }
  return opResult;
}

function buildManageOfferResult(type: string, code: string): xdr.ManageSellOfferResult {
  const ManageOfferResult = type === "manageSellOffer" ? xdr.ManageSellOfferResult : xdr.ManageBuyOfferResult;
  if (code === "manageSellOfferSuccess") {
    return (xdr.ManageSellOfferResult as unknown as { manageSellOfferSuccess: (v: unknown) => xdr.ManageSellOfferResult }).manageSellOfferSuccess(
      new xdr.ManageOfferSuccessResult({
        offersClaimed: [],
        offer: xdr.ManageOfferSuccessResultOffer.manageOfferDeleted(),
      })
    );
  }
  if (code === "manageBuyOfferSuccess") {
    return (xdr.ManageBuyOfferResult as unknown as { manageBuyOfferSuccess: (v: unknown) => xdr.ManageSellOfferResult }).manageBuyOfferSuccess(
      new xdr.ManageOfferSuccessResult({
        offersClaimed: [],
        offer: xdr.ManageOfferSuccessResultOffer.manageOfferDeleted(),
      })
    );
  }
  return ((ManageOfferResult as unknown as Record<string, () => xdr.ManageSellOfferResult>)[code]?.() as xdr.ManageSellOfferResult);
}

function buildPathPaymentReceiveResult(code: string): xdr.PathPaymentStrictReceiveResult {
  if (code === "pathPaymentStrictReceiveSuccess") {
    return xdr.PathPaymentStrictReceiveResult.pathPaymentStrictReceiveSuccess(
      new xdr.PathPaymentStrictReceiveResultSuccess({
        offers: [],
        last: new xdr.SimplePaymentResult({
          destination: xdr.PublicKey.publicKeyTypeEd25519(Buffer.alloc(32)),
          asset: xdr.Asset.assetTypeCreditAlphanum4(new xdr.AlphaNum4({
            assetCode: Buffer.from("USDC"),
            issuer: xdr.PublicKey.publicKeyTypeEd25519(Buffer.alloc(32)),
          })),
          amount: xdr.Int64.fromString("0"),
        }),
      })
    );
  }
  if (code === "pathPaymentStrictReceiveNoIssuer") {
    return xdr.PathPaymentStrictReceiveResult.pathPaymentStrictReceiveNoIssuer(
      xdr.Asset.assetTypeNative()
    );
  }
  return ((xdr.PathPaymentStrictReceiveResult as unknown as Record<string, () => xdr.PathPaymentStrictReceiveResult>)[code]?.() as xdr.PathPaymentStrictReceiveResult);
}

function buildAccountMergeResult(code: string): xdr.AccountMergeResult {
  if (code === "accountMergeSuccess") {
    return xdr.AccountMergeResult.accountMergeSuccess(xdr.Int64.fromString("0"));
  }
  return ((xdr.AccountMergeResult as unknown as Record<string, () => xdr.AccountMergeResult>)[code]?.() as xdr.AccountMergeResult);
}

// ----- DiagnosticEvent XDR builders (for contract-error tests) -----

/**
 * Builds a base64-encoded DiagnosticEvent containing a single ScError in the
 * event topic. `codeArg` is a plain uint32 for sceContract; pass any ScErrorCode
 * value for all other types.
 */
export function diagnosticEventWithScError(
  scErrorType: "sceContract" | "sceWasmVm" | "sceAuth" | "sceBudget" | "sceStorage" | "sceValue",
  codeArg: number | ReturnType<typeof xdr.ScErrorCode.scecArithDomain>
): string {
  let err: ReturnType<typeof xdr.ScError.sceWasmVm>;
  if (scErrorType === "sceContract") {
    err = xdr.ScError.sceContract(codeArg as number);
  } else {
    type ScErrorBuilderFn = (c: ReturnType<typeof xdr.ScErrorCode.scecArithDomain>) => ReturnType<typeof xdr.ScError.sceWasmVm>;
    err = (xdr.ScError as unknown as Record<string, ScErrorBuilderFn>)[scErrorType]!(
      codeArg as ReturnType<typeof xdr.ScErrorCode.scecArithDomain>
    );
  }

  const val = xdr.ScVal.scvError(err);
  const v0data = new xdr.ContractEventV0({ topics: [val], data: xdr.ScVal.scvVoid() });
  const body = new (xdr.ContractEventBody as unknown as new (sw: number, v: unknown) => typeof xdr.ContractEventBody.prototype)(0, v0data);
  const ep = new (xdr.ExtensionPoint as unknown as new (sw: number, v: unknown) => typeof xdr.ExtensionPoint.prototype)(0, undefined);

  const event = new xdr.ContractEvent({
    ext: ep as unknown as xdr.ExtensionPoint,
    contractId: null,
    type: xdr.ContractEventType.contract(),
    body: body as unknown as xdr.ContractEventBody,
  });

  const diagEvent = new xdr.DiagnosticEvent({
    inSuccessfulContractCall: false,
    event,
  });
  return diagEvent.toXDR("base64");
}

// ----- Fee-bump result XDR builders -----

export function resultXdrFeeBumpInnerSuccess(): string {
  const innerResult = new xdr.InnerTransactionResult({
    feeCharged: xdr.Int64.fromString("100"),
    result: xdr.InnerTransactionResultResult.txSuccess([]),
    ext: xdr.InnerTransactionResultExt.fromXDR(Buffer.from([0, 0, 0, 0])),
  });
  const innerPair = new xdr.InnerTransactionResultPair({
    transactionHash: Buffer.alloc(32),
    result: innerResult,
  });
  const result = new xdr.TransactionResult({
    feeCharged: xdr.Int64.fromString("200"),
    result: xdr.TransactionResultResult.txFeeBumpInnerSuccess(innerPair),
    ext: xdr.TransactionResultExt.fromXDR(Buffer.from([0, 0, 0, 0])),
  });
  return result.toXDR("base64");
}

export function resultXdrFeeBumpInnerFailed(innerCode: string): string {
  return resultXdrFeeBumpInner(
    (xdr.InnerTransactionResultResult as unknown as Record<string, () => unknown>)[innerCode]?.() as ReturnType<typeof xdr.InnerTransactionResultResult.txBadSeq>
  );
}

/**
 * Fee-bump wrapper whose inner transaction failed with an operation-level
 * failure (txFailed with operation results inside).
 */
export function resultXdrFeeBumpInnerFailedOps(opTypeName: string, opCodeName: string): string {
  const innerOps = buildOperationResult(opTypeName, opCodeName);
  return resultXdrFeeBumpInner(
    xdr.InnerTransactionResultResult.txFailed([innerOps])
  );
}

function resultXdrFeeBumpInner(
  innerResultValue: ReturnType<typeof xdr.InnerTransactionResultResult.txBadSeq>
): string {
  const innerResult = new xdr.InnerTransactionResult({
    feeCharged: xdr.Int64.fromString("100"),
    result: innerResultValue,
    ext: xdr.InnerTransactionResultExt.fromXDR(Buffer.from([0, 0, 0, 0])),
  });
  const innerPair = new xdr.InnerTransactionResultPair({
    transactionHash: Buffer.alloc(32),
    result: innerResult,
  });
  const result = new xdr.TransactionResult({
    feeCharged: xdr.Int64.fromString("200"),
    result: xdr.TransactionResultResult.txFeeBumpInnerFailed(innerPair),
    ext: xdr.TransactionResultExt.fromXDR(Buffer.from([0, 0, 0, 0])),
  });
  return result.toXDR("base64");
}

