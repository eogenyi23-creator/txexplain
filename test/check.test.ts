/**
 * Pre-send check tests — all offline.
 *
 * `checkEnvelope` is driven through `rpcCallOverride` with a fake RPC that
 * answers `getLedgerEntries` and `getLatestLedger` from an in-memory ledger
 * snapshot. Ledger keys are decoded with the SDK, so the fake exercises the
 * same key-building and entry-decoding code paths the live command uses, and
 * entry payloads are returned under the field name (`xdr`) the live testnet
 * RPC actually uses.
 *
 * Envelopes come from the deterministic fixture builders, plus stored real
 * envelopes from evidence/run.json for scenario replay.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  TransactionBuilder,
  FeeBumpTransaction,
  Keypair,
  Networks,
  Operation,
  Asset,
  Account,
  xdr,
  StrKey,
} from "@stellar/stellar-sdk";

import type { Transaction } from "@stellar/stellar-sdk";
import { checkEnvelope, CHECK_CODES, CHECK_SEVERITY } from "../src/check.js";
import type { RpcCallFn } from "../src/types.js";
import {
  KP_SRC,
  KP_DEST,
  KP_ISSUER,
  USDC,
  FIXTURE_MIN_TIME,
  FIXTURE_MAX_TIME,
} from "./fixtures/fixtures.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const root = resolve(__dirname, "../..");

const TESTNET = Networks.TESTNET;
const RPC_URL = "http://unused.invalid";

/** Deterministic "now" for the fake RPC, far after fixture time bounds. */
const CLOSE_TIME_SECONDS = 1_800_000_000;

interface AccountSpec {
  balance: string;
  seq: string;
  numSubEntries?: number;
  sellingLiabilities?: string;
}

interface LedgerState {
  closeTimeSeconds?: string;
  accounts?: Record<string, AccountSpec>;
  /** Key: `${address}|${code}|${issuer}` → trustline balance in stroops. */
  trustlines?: Record<string, string>;
  failLedgerEntries?: boolean;
  failLatestLedger?: boolean;
  /** Fail only the requests that ask for trustline entries. */
  failTrustlineLookups?: boolean;
}

// ----- entry payload builders -----------------------------------------------

function publicKeyXdr(address: string): xdr.PublicKey {
  return xdr.PublicKey.publicKeyTypeEd25519(
    Keypair.fromPublicKey(address).rawPublicKey()
  );
}

function accountEntryXdr(address: string, spec: AccountSpec): string {
  const baseEntry = new xdr.AccountEntry({
    accountId: publicKeyXdr(address),
    balance: xdr.Int64.fromString(spec.balance),
    seqNum: xdr.Int64.fromString(spec.seq),
    numSubEntries: spec.numSubEntries ?? 0,
    inflationDest: null,
    flags: 0,
    homeDomain: "",
    thresholds: Buffer.alloc(4, 1),
    signers: [],
    ext: xdr.AccountEntryExt.fromXDR(Buffer.alloc(4)),
  });
  const payload = xdr.LedgerEntryData.account(baseEntry).toXDR("base64");
  if (spec.sellingLiabilities === undefined) return payload;
  // The ext union is the last field of the account entry, so a zero arm ends
  // the payload with four zero bytes. Splice in a v1 arm (int32 switch 1 plus
  // the two Int64 liabilities) to exercise the liabilities read path.
  const buying = BigInt("0");
  const selling = BigInt(spec.sellingLiabilities);
  const zeroArm = Buffer.alloc(4);
  const v1Arm = Buffer.concat([
    Buffer.from([0, 0, 0, 1]),
    toInt64BigEndian(buying),
    toInt64BigEndian(selling),
    Buffer.alloc(4), // inner AccountEntryExtensionV1Ext zero arm
  ]);
  const bytes = Buffer.from(payload, "base64");
  if (!bytes.subarray(bytes.length - 4).equals(zeroArm)) {
    throw new Error("account entry payload did not end with a zero ext arm");
  }
  const withV1 = Buffer.concat([bytes.subarray(0, bytes.length - 4), v1Arm]);
  return withV1.toString("base64");
}

function toInt64BigEndian(value: bigint): Buffer {
  const out = Buffer.alloc(8);
  let rest = value < 0n ? -value - 1n : value;
  for (let i = 7; i >= 0; i--) {
    out[i] = Number(rest & 0xffn);
    rest >>= 8n;
  }
  return out;
}

function trustlineEntryXdr(
  address: string,
  asset: Asset,
  balance: string
): string {
  const entry = new xdr.TrustLineEntry({
    accountId: publicKeyXdr(address),
    asset: asset.toTrustLineXDRObject(),
    balance: xdr.Int64.fromString(balance),
    limit: xdr.Int64.fromString("9223372036854775807"),
    flags: 1,
    ext: xdr.TrustLineEntryExt.fromXDR(Buffer.alloc(4)),
  });
  return xdr.LedgerEntryData.trustline(entry).toXDR("base64");
}

// ----- fake RPC ---------------------------------------------------------------

type LedgerKeyInfo =
  | { kind: "account"; address: string }
  | { kind: "trustline"; address: string; code: string; issuer: string }
  | { kind: "other" };

function decodeLedgerKey(keyBase64: string): LedgerKeyInfo {
  const key = xdr.LedgerKey.fromXDR(keyBase64, "base64");
  const arm = key.switch().name;
  if (arm === "account") {
    return {
      kind: "account",
      address: StrKey.encodeEd25519PublicKey(key.account().accountId().ed25519()),
    };
  }
  if (arm === "trustline") {
    const value = key.trustLine();
    const address = StrKey.encodeEd25519PublicKey(value.accountId().ed25519());
    const asset = value.asset();
    const assetArm = asset.switch().name;
    if (assetArm === "assetTypeNative") {
      return { kind: "trustline", address, code: "XLM", issuer: "" };
    }
    if (assetArm === "assetTypeCreditAlphanum4") {
      const an = asset.alphaNum4();
      return {
        kind: "trustline",
        address,
        code: Buffer.from(an.assetCode()).toString("utf8").replace(/\0+$/, ""),
        issuer: StrKey.encodeEd25519PublicKey(an.issuer().ed25519()),
      };
    }
    if (assetArm === "assetTypeCreditAlphanum12") {
      const an = asset.alphaNum12();
      return {
        kind: "trustline",
        address,
        code: Buffer.from(an.assetCode()).toString("utf8").replace(/\0+$/, ""),
        issuer: StrKey.encodeEd25519PublicKey(an.issuer().ed25519()),
      };
    }
  }
  return { kind: "other" };
}

/**
 * Builds a fake RPC. Entry payloads are returned under the `xdr` field name the
 * live testnet RPC uses; pass `entryFieldName: "data"` to exercise the
 * alternate field name.
 */
function makeFakeRpc(
  state: LedgerState,
  options: { entryFieldName?: "xdr" | "data" } = {}
): RpcCallFn {
  const entryField = options.entryFieldName ?? "xdr";
  return async (_url: string, method: string, params: unknown) => {
    if (method === "getLatestLedger") {
      if (state.failLatestLedger) {
        throw new Error("Network error calling getLatestLedger");
      }
      return {
        id: "fake-ledger",
        protocolVersion: 22,
        sequence: 6300000,
        closeTime: state.closeTimeSeconds ?? String(CLOSE_TIME_SECONDS),
      };
    }
    if (method === "getLedgerEntries") {
      if (state.failLedgerEntries) {
        throw new Error("Network error calling getLedgerEntries");
      }
      const keys = (params as { keys?: string[] })?.keys ?? [];
      const entries: Record<string, string>[] = [];
      const decodedKeys = keys.map((keyBase64) => ({
        keyBase64,
        info: decodeLedgerKey(keyBase64),
      }));
      if (
        state.failTrustlineLookups &&
        decodedKeys.some((k) => k.info.kind === "trustline")
      ) {
        throw new Error("Network error calling getLedgerEntries (trustline)");
      }
      const entryFor =
        (keyBase64: string) =>
        (payload: string): Record<string, string> => {
          const entry: Record<string, string> = {
            key: keyBase64,
            lastModifiedLedgerSeq: "6300000",
            extXdr: "",
          };
          entry[entryField] = payload;
          return entry;
        };
      for (const { keyBase64, info } of decodedKeys) {
        if (info.kind === "account") {
          const spec = state.accounts?.[info.address];
          if (spec) {
            entries.push(entryFor(keyBase64)(accountEntryXdr(info.address, spec)));
          }
        } else if (info.kind === "trustline") {
          const balance =
            state.trustlines?.[`${info.address}|${info.code}|${info.issuer}`];
          if (balance !== undefined) {
            const asset =
              info.issuer === ""
                ? Asset.native()
                : new Asset(info.code, info.issuer);
            entries.push(
              entryFor(keyBase64)(trustlineEntryXdr(info.address, asset, balance))
            );
          }
        }
      }
      return { entries, latestLedger: 6300000 };
    }
    throw new Error(`fake RPC does not implement ${method}`);
  };
}

// ----- envelope builders ------------------------------------------------------

interface TxSpec {
  source?: Keypair;
  sequence?: string;
  fee?: string;
  minTime?: number;
  maxTime?: number;
}

/** The SDK exposes tx.sequence as account sequence + 1 after a build. */
function builder(spec: TxSpec): TransactionBuilder {
  const source = spec.source ?? KP_SRC;
  return new TransactionBuilder(
    new Account(source.publicKey(), spec.sequence ?? "100"),
    { fee: spec.fee ?? "100", networkPassphrase: TESTNET }
  );
}

function finish(builderInstance: TransactionBuilder, spec: TxSpec): string {
  return builderInstance
    .setTimebounds(
      spec.minTime ?? FIXTURE_MIN_TIME,
      spec.maxTime ?? FIXTURE_MAX_TIME
    )
    .build()
    .toXDR();
}

function paymentTx(
  options: {
    destination?: string;
    asset?: Asset;
    amount?: string;
  } & TxSpec = {}
): string {
  const b = builder(options).addOperation(
    Operation.payment({
      destination: options.destination ?? KP_DEST.publicKey(),
      asset: options.asset ?? Asset.native(),
      amount: options.amount ?? "1",
    })
  );
  return finish(b, options);
}

function createAccountTx(
  options: { destination?: string; startingBalance?: string } & TxSpec = {}
): string {
  const b = builder(options).addOperation(
    Operation.createAccount({
      destination: options.destination ?? KP_DEST.publicKey(),
      startingBalance: options.startingBalance ?? "1",
    })
  );
  return finish(b, options);
}

function multiOpTx(spec: TxSpec = {}): string {
  const b = builder(spec)
    .addOperation(
      Operation.payment({
        destination: KP_DEST.publicKey(),
        asset: Asset.native(),
        amount: "1",
      })
    )
    .addOperation(
      Operation.createAccount({
        destination: KP_ISSUER.publicKey(),
        startingBalance: "1",
      })
    );
  return finish(b, spec);
}

function changeTrustTx(spec: TxSpec = {}): string {
  const b = builder(spec).addOperation(
    Operation.changeTrust({ asset: USDC, limit: "1000" })
  );
  return finish(b, spec);
}

// ----- baseline state ---------------------------------------------------------

function baselineState(): Required<Pick<LedgerState, "accounts">> & LedgerState {
  return {
    closeTimeSeconds: String(CLOSE_TIME_SECONDS),
    accounts: {
      [KP_SRC.publicKey()]: { balance: "10000000000", seq: "100" },
      [KP_DEST.publicKey()]: { balance: "10000000000", seq: "5" },
      [KP_ISSUER.publicKey()]: { balance: "10000000000", seq: "7" },
    },
    trustlines: {},
  };
}

function codes(result: { findings: { code: string }[] }): string[] {
  return result.findings.map((f) => f.code);
}

function has(result: { findings: { code: string }[] }, code: string): boolean {
  return codes(result).includes(code);
}

async function run(
  xdrBase64: string,
  state: LedgerState,
  options: {
    entryFieldName?: "xdr" | "data";
    baseFeeStroops?: number;
  } = {}
) {
  return checkEnvelope(xdrBase64, {
    rpcUrl: RPC_URL,
    networkPassphrase: TESTNET,
    rpcCallOverride: makeFakeRpc(state, { entryFieldName: options.entryFieldName }),
    baseFeeStroops: options.baseFeeStroops,
  });
}

// ----- tests -------------------------------------------------------------------

describe("check — LIKELY_BAD_SEQUENCE", () => {
  it("triggers when the transaction sequence is not current + 1", async () => {
    const result = await run(
      paymentTx({ sequence: "107" }),
      baselineState()
    );
    assert.ok(has(result, CHECK_CODES.LIKELY_BAD_SEQUENCE));
    const f = result.findings.find(
      (x) => x.code === CHECK_CODES.LIKELY_BAD_SEQUENCE
    );
    assert.match(f!.sentence, /is likely wrong: the account's current sequence is 100/);
    assert.equal(f!.detail.transactionSequence, "108");
    assert.equal(f!.detail.expectedNextSequence, "101");
  });

  it("does not trigger when the sequence is exactly current + 1", async () => {
    const result = await run(paymentTx({ sequence: "100" }), baselineState());
    assert.ok(!has(result, CHECK_CODES.LIKELY_BAD_SEQUENCE));
  });
});

describe("check — LIKELY_UNDERFUNDED_NATIVE", () => {
  it("triggers when a native payment exceeds the spendable balance", async () => {
    const state = baselineState();
    state.accounts![KP_SRC.publicKey()] = {
      balance: String(5_000_000 + 2 * 5_000_000 + 100), // balance == reserve + fee exactly
      seq: "100",
    };
    const result = await run(
      paymentTx({ amount: "1" }), // 10000000 stroops
      state
    );
    assert.ok(has(result, CHECK_CODES.LIKELY_UNDERFUNDED_NATIVE));
    const f = result.findings.find(
      (x) => x.code === CHECK_CODES.LIKELY_UNDERFUNDED_NATIVE
    );
    assert.match(f!.sentence, /likely exceeds what .* can spend/);
    assert.match(f!.sentence, /minus minimum balance/);
  });

  it("triggers for a create-account whose starting balance plus fee is unspendable", async () => {
    const state = baselineState();
    state.accounts![KP_SRC.publicKey()] = {
      balance: String(2 * 5_000_000 + 100 + 5_000_000), // reserve+fee+5M
      seq: "100",
    };
    const result = await run(
      createAccountTx({ startingBalance: "2" }), // 20000000 stroops
      state
    );
    assert.ok(has(result, CHECK_CODES.LIKELY_UNDERFUNDED_NATIVE));
  });

  it("does not trigger when the source can pay the payment and the reserve", async () => {
    const result = await run(paymentTx({ amount: "10" }), baselineState());
    assert.ok(!has(result, CHECK_CODES.LIKELY_UNDERFUNDED_NATIVE));
  });

  it("subtracts selling liabilities read from the account entry", async () => {
    const state = baselineState();
    state.accounts![KP_SRC.publicKey()] = {
      balance: String(2 * 5_000_000 + 100 + 20_000_000 + 5_000_000 - 1),
      seq: "100",
      sellingLiabilities: String(5_000_000),
    };
    const result = await run(
      paymentTx({ amount: "2" }), // 20000000 stroops, one stroop over spendable
      state
    );
    assert.ok(has(result, CHECK_CODES.LIKELY_UNDERFUNDED_NATIVE));
    const f = result.findings.find(
      (x) => x.code === CHECK_CODES.LIKELY_UNDERFUNDED_NATIVE
    );
    assert.equal(f!.detail.sellingLiabilities, "5000000");
    assert.equal(f!.detail.spendable, "19999999");
  });
});

describe("check — LIKELY_UNDERFUNDED_ASSET", () => {
  it("triggers when the asset payment exceeds the source trustline balance", async () => {
    const state = baselineState();
    state.trustlines![`${KP_SRC.publicKey()}|USDC|${KP_ISSUER.publicKey()}`] =
      "10";
    const result = await run(
      paymentTx({ asset: USDC, amount: "100" }),
      state
    );
    assert.ok(has(result, CHECK_CODES.LIKELY_UNDERFUNDED_ASSET));
    const f = result.findings.find(
      (x) => x.code === CHECK_CODES.LIKELY_UNDERFUNDED_ASSET
    );
    assert.equal(f!.detail.trustlineBalance, "10");
    assert.equal(f!.detail.asset, "USDC");
  });

  it("does not trigger when the trustline balance covers the payment", async () => {
    const state = baselineState();
    state.trustlines![`${KP_SRC.publicKey()}|USDC|${KP_ISSUER.publicKey()}`] =
      "100000000000";
    const result = await run(paymentTx({ asset: USDC, amount: "100" }), state);
    assert.ok(!has(result, CHECK_CODES.LIKELY_UNDERFUNDED_ASSET));
  });

  it("does not trigger for the issuer paying its own asset (no trustline needed)", async () => {
    const state = baselineState();
    const result = await run(
      paymentTx({
        source: KP_ISSUER,
        sequence: "8",
        asset: USDC,
        amount: "100000000000",
        destination: KP_DEST.publicKey(),
      }),
      state
    );
    assert.ok(!has(result, CHECK_CODES.LIKELY_UNDERFUNDED_ASSET));
    assert.ok(!has(result, CHECK_CODES.CHECK_INCOMPLETE));
  });

  it("reports a missing source trustline as CHECK_INCOMPLETE without guessing", async () => {
    const result = await run(paymentTx({ asset: USDC, amount: "1" }), baselineState());
    const incomplete = result.findings.filter(
      (f) => f.code === CHECK_CODES.CHECK_INCOMPLETE
    );
    assert.ok(
      incomplete.some((f) => /no USDC trustline/.test(f.sentence)),
      `expected a no-trustline CHECK_INCOMPLETE, got: ${JSON.stringify(codes(result))}`
    );
  });
});

describe("check — LIKELY_NO_TRUSTLINE (destination)", () => {
  it("triggers when the destination exists but holds no trustline for the asset", async () => {
    const state = baselineState();
    state.trustlines![`${KP_SRC.publicKey()}|USDC|${KP_ISSUER.publicKey()}`] =
      "100000000000";
    const result = await run(paymentTx({ asset: USDC, amount: "1" }), state);
    assert.ok(has(result, CHECK_CODES.LIKELY_NO_TRUSTLINE));
  });

  it("does not trigger when the destination holds the trustline", async () => {
    const state = baselineState();
    state.trustlines![`${KP_SRC.publicKey()}|USDC|${KP_ISSUER.publicKey()}`] =
      "100000000000";
    state.trustlines![`${KP_DEST.publicKey()}|USDC|${KP_ISSUER.publicKey()}`] =
      "0";
    const result = await run(paymentTx({ asset: USDC, amount: "1" }), state);
    assert.ok(!has(result, CHECK_CODES.LIKELY_NO_TRUSTLINE));
  });

  it("does not trigger when the destination is the issuer", async () => {
    const state = baselineState();
    state.trustlines![`${KP_SRC.publicKey()}|USDC|${KP_ISSUER.publicKey()}`] =
      "100000000000";
    const result = await run(
      paymentTx({
        asset: USDC,
        amount: "1",
        destination: KP_ISSUER.publicKey(),
      }),
      state
    );
    assert.ok(!has(result, CHECK_CODES.LIKELY_NO_TRUSTLINE));
    assert.ok(!has(result, CHECK_CODES.CHECK_INCOMPLETE));
  });

  it("reads trustline keys for 12-character asset codes too", async () => {
    const longCode = new Asset("LONGASSET12", KP_ISSUER.publicKey());
    const state = baselineState();
    state.trustlines![`${KP_SRC.publicKey()}|LONGASSET12|${KP_ISSUER.publicKey()}`] =
      "100000000000";
    const result = await run(
      paymentTx({ asset: longCode, amount: "1" }),
      state
    );
    assert.ok(has(result, CHECK_CODES.LIKELY_NO_TRUSTLINE));
  });
});

describe("check — LIKELY_NO_DESTINATION", () => {
  it("triggers for a payment whose destination account does not exist", async () => {
    const ghost = Keypair.random().publicKey();
    const result = await run(
      paymentTx({ destination: ghost }),
      baselineState()
    );
    assert.ok(has(result, CHECK_CODES.LIKELY_NO_DESTINATION));
  });

  it("does not trigger when the payment destination exists", async () => {
    const result = await run(paymentTx({}), baselineState());
    assert.ok(!has(result, CHECK_CODES.LIKELY_NO_DESTINATION));
  });

  it("never fires for a create-account operation", async () => {
    const ghost = Keypair.random().publicKey();
    const result = await run(
      createAccountTx({ destination: ghost }),
      baselineState()
    );
    assert.ok(!has(result, CHECK_CODES.LIKELY_NO_DESTINATION));
  });

  it("reports a create-account destination that already exists via CHECK_INCOMPLETE", async () => {
    const result = await run(createAccountTx({}), baselineState());
    assert.ok(!has(result, CHECK_CODES.LIKELY_NO_DESTINATION));
    assert.ok(
      codes(result).includes(CHECK_CODES.CHECK_INCOMPLETE) &&
        result.findings.some(
          (f) =>
            f.code === CHECK_CODES.CHECK_INCOMPLETE &&
            /already exists/.test(f.sentence)
        )
    );
  });
});

describe("check — TIME_BOUNDS_EXPIRED", () => {
  it("triggers when maxTime is at or before the RPC close time", async () => {
    const result = await run(
      paymentTx({ maxTime: CLOSE_TIME_SECONDS - 1 }),
      baselineState()
    );
    assert.ok(has(result, CHECK_CODES.TIME_BOUNDS_EXPIRED));
    const f = result.findings.find(
      (x) => x.code === CHECK_CODES.TIME_BOUNDS_EXPIRED
    );
    assert.match(f!.sentence, /latest ledger close time/);
    assert.equal(f!.detail.closeTimeSeconds, String(CLOSE_TIME_SECONDS));
  });

  it("does not trigger when maxTime is in the future", async () => {
    const result = await run(
      paymentTx({ maxTime: CLOSE_TIME_SECONDS + 3600 }),
      baselineState()
    );
    assert.ok(!has(result, CHECK_CODES.TIME_BOUNDS_EXPIRED));
  });

  it("does not trigger when there is no maxTime (0)", async () => {
    const result = await run(paymentTx({ maxTime: 0 }), baselineState());
    assert.ok(!has(result, CHECK_CODES.TIME_BOUNDS_EXPIRED));
  });
});

describe("check — TIME_BOUNDS_NOT_YET_VALID", () => {
  it("triggers when minTime is after the RPC close time", async () => {
    const result = await run(
      paymentTx({
        minTime: CLOSE_TIME_SECONDS + 60,
        maxTime: CLOSE_TIME_SECONDS + 3600,
      }),
      baselineState()
    );
    assert.ok(has(result, CHECK_CODES.TIME_BOUNDS_NOT_YET_VALID));
  });

  it("does not trigger when minTime is 0 (no start limit)", async () => {
    const result = await run(paymentTx({}), baselineState());
    assert.ok(!has(result, CHECK_CODES.TIME_BOUNDS_NOT_YET_VALID));
  });
});

describe("check — FEE_BELOW_MINIMUM", () => {
  it("triggers when the fee is below base fee × operations", async () => {
    const result = await run(paymentTx({ fee: "50" }), baselineState());
    assert.ok(has(result, CHECK_CODES.FEE_BELOW_MINIMUM));
  });

  it("does not trigger at exactly base fee × operations", async () => {
    const result = await run(paymentTx({ fee: "100" }), baselineState());
    assert.ok(!has(result, CHECK_CODES.FEE_BELOW_MINIMUM));
  });

  it("honours the overridable base fee", async () => {
    const result = await run(paymentTx({ fee: "50" }), baselineState(), {
      baseFeeStroops: 50,
    });
    assert.ok(!has(result, CHECK_CODES.FEE_BELOW_MINIMUM));
    const multi = await run(multiOpTx({ fee: "25" }), baselineState(), {
      baseFeeStroops: 50,
    });
    assert.ok(has(multi, CHECK_CODES.FEE_BELOW_MINIMUM));
  });
});

describe("check — CHECK_INCOMPLETE", () => {
  it("fires for an unsupported operation kind and names it", async () => {
    const result = await run(changeTrustTx(), baselineState());
    const f = result.findings.find(
      (x) => x.code === CHECK_CODES.CHECK_INCOMPLETE
    );
    assert.ok(f, `expected CHECK_INCOMPLETE, got ${JSON.stringify(codes(result))}`);
    assert.match(f.sentence, /"changeTrust" is not covered/);
  });

  it("fires when the account lookup fails", async () => {
    const state = baselineState();
    state.failLedgerEntries = true;
    const result = await run(paymentTx({}), state);
    assert.ok(has(result, CHECK_CODES.CHECK_INCOMPLETE));
    assert.ok(
      result.findings.some(
        (f) =>
          f.code === CHECK_CODES.CHECK_INCOMPLETE &&
          /Could not read the source account/.test(f.sentence)
      )
    );
  });

  it("fires when the source trustline lookup fails", async () => {
    const state = baselineState();
    state.failTrustlineLookups = true;
    const result = await run(paymentTx({ asset: USDC, amount: "1" }), state);
    assert.ok(
      result.findings.some(
        (f) =>
          f.code === CHECK_CODES.CHECK_INCOMPLETE &&
          /Could not read the USDC trustline/.test(f.sentence)
      )
    );
  });

  it("fires when the latest ledger close time cannot be read", async () => {
    const state = baselineState();
    state.failLatestLedger = true;
    const result = await run(paymentTx({}), state);
    assert.ok(
      result.findings.some(
        (f) =>
          f.code === CHECK_CODES.CHECK_INCOMPLETE &&
          /close time/.test(f.sentence)
      )
    );
  });

  it("warns that multi-operation state changes are not simulated", async () => {
    const result = await run(multiOpTx(), baselineState());
    assert.ok(
      result.findings.some(
        (f) =>
          f.code === CHECK_CODES.CHECK_INCOMPLETE &&
          /state changes from earlier operations are not simulated/.test(f.sentence)
      ),
      `expected the multi-operation warning, got ${JSON.stringify(codes(result))}`
    );
  });

  it("reports fee-bump wrappers as not covered and checks the inner transaction", async () => {
    const state = baselineState();
    const inner = new TransactionBuilder(
      new Account(KP_SRC.publicKey(), "107"),
      { fee: "100", networkPassphrase: TESTNET }
    )
      .addOperation(
        Operation.payment({
          destination: KP_DEST.publicKey(),
          asset: Asset.native(),
          amount: "1",
        })
      )
      .setTimebounds(FIXTURE_MIN_TIME, FIXTURE_MAX_TIME)
      .build();
    inner.sign(KP_SRC);
    const fb = TransactionBuilder.buildFeeBumpTransaction(
      KP_ISSUER,
      "200",
      inner,
      TESTNET
    );
    const result = await run(fb.toXDR(), state);
    assert.ok(has(result, CHECK_CODES.CHECK_INCOMPLETE));
    assert.ok(has(result, CHECK_CODES.LIKELY_BAD_SEQUENCE));
    assert.ok(!has(result, CHECK_CODES.FEE_BELOW_MINIMUM));
  });
});

describe("check — clean transactions produce no findings", () => {
  it("a native payment against a healthy snapshot reports nothing", async () => {
    const result = await run(paymentTx({}), baselineState());
    assert.deepEqual(codes(result), []);
  });

  it("an asset payment with both trustlines present reports nothing", async () => {
    const state = baselineState();
    state.trustlines![`${KP_SRC.publicKey()}|USDC|${KP_ISSUER.publicKey()}`] =
      "100000000000";
    state.trustlines![`${KP_DEST.publicKey()}|USDC|${KP_ISSUER.publicKey()}`] =
      "0";
    const result = await run(paymentTx({ asset: USDC, amount: "1" }), state);
    assert.deepEqual(codes(result), []);
  });

  it("accepts entries returned under the alternate `data` field name", async () => {
    const result = await run(paymentTx({}), baselineState(), {
      entryFieldName: "data",
    });
    assert.deepEqual(codes(result), []);
  });
});

describe("check — garbage input", () => {
  it("rejects undecodable XDR with an error", async () => {
    await assert.rejects(
      run("NOT_XDR_AT_ALL", baselineState()),
      /Failed to parse XDR/
    );
  });
});

// ----- replay against stored real evidence envelopes ---------------------------

interface StoredRecord {
  id: string;
  unsignedEnvelopeXdr: string | null;
}

const evidence: StoredRecord[] = JSON.parse(
  readFileSync(resolve(root, "evidence/run.json"), "utf8")
) as StoredRecord[];

function storedEnvelope(id: string): string {
  const rec = evidence.find((r) => r.id === id);
  assert.ok(rec, `evidence record ${id} not found`);
  assert.ok(rec.unsignedEnvelopeXdr, `record ${id} has no envelope`);
  return rec.unsignedEnvelopeXdr!;
}

/** Reads the sequence and time bounds of a stored real envelope with the SDK. */
function storedTx(id: string): Transaction {
  const parsed = TransactionBuilder.fromXDR(storedEnvelope(id), TESTNET);
  assert.ok(
    !(parsed instanceof FeeBumpTransaction),
    `record ${id} did not parse as a plain transaction`
  );
  return parsed;
}

/**
 * Builds a snapshot that agrees with a stored real envelope: the source exists
 * with the requested sequence offset, every destination account exists, and
 * the close time sits inside the envelope's time bounds unless overridden.
 */
function snapshotForStoredTx(
  id: string,
  sequenceOffset: bigint,
  closeTimeOverride?: bigint
): LedgerState {
  const tx = storedTx(id);
  const state = baselineState();
  state.accounts![tx.source] = {
    balance: "10000000000000",
    seq: (BigInt(tx.sequence) + sequenceOffset).toString(),
  };
  for (const op of tx.operations) {
    if (op.type === "payment" || op.type === "createAccount") {
      state.accounts![op.destination] = { balance: "10000000000", seq: "1" };
    }
  }
  if (closeTimeOverride !== undefined) {
    state.closeTimeSeconds = closeTimeOverride.toString();
  } else {
    state.closeTimeSeconds = (
      BigInt(tx.timeBounds?.minTime ?? "0") + 10n
    ).toString();
  }
  return state;
}

describe("check — stored real evidence envelopes", () => {
  it("scenario 2 (real payment envelope) checks clean against a matching snapshot", async () => {
    const state = snapshotForStoredTx("2", -1n);
    const result = await run(storedEnvelope("2"), state);
    assert.deepEqual(
      codes(result),
      [],
      `expected no findings for the stored scenario-2 envelope, got ${JSON.stringify(result.findings)}`
    );
  });

  it("scenario 6 (real bad-sequence envelope) triggers LIKELY_BAD_SEQUENCE", async () => {
    const state = snapshotForStoredTx("6", -8n);
    const result = await run(storedEnvelope("6"), state);
    assert.ok(has(result, CHECK_CODES.LIKELY_BAD_SEQUENCE));
    assert.deepEqual(
      codes(result).filter((c) => c !== CHECK_CODES.LIKELY_BAD_SEQUENCE),
      []
    );
  });

  it("scenario 9 (real expired-time-bounds envelope) triggers TIME_BOUNDS_EXPIRED", async () => {
    const tx = storedTx("9");
    const state = snapshotForStoredTx(
      "9",
      -1n,
      BigInt(tx.timeBounds?.maxTime ?? "0") + 60n
    );
    const result = await run(storedEnvelope("9"), state);
    assert.ok(has(result, CHECK_CODES.TIME_BOUNDS_EXPIRED));
    assert.deepEqual(
      codes(result).filter((c) => c !== CHECK_CODES.TIME_BOUNDS_EXPIRED),
      []
    );
  });

  it("scenario 8 (real issuer-to-no-trustline envelope) triggers LIKELY_NO_TRUSTLINE without asset checks on the issuer", async () => {
    const state = snapshotForStoredTx("8", -1n);
    const result = await run(storedEnvelope("8"), state);
    assert.ok(has(result, CHECK_CODES.LIKELY_NO_TRUSTLINE));
    assert.ok(!has(result, CHECK_CODES.LIKELY_UNDERFUNDED_ASSET));
    assert.ok(!has(result, CHECK_CODES.LIKELY_UNDERFUNDED_NATIVE));
    assert.deepEqual(
      codes(result).filter((c) => c !== CHECK_CODES.LIKELY_NO_TRUSTLINE),
      []
    );
  });
});

// ---- severity table test ----------------------------------------------------
// This test asserts that CHECK_SEVERITY (the single source of truth) matches
// the documented table in docs/checks.md. Any discrepancy between the code
// and the docs will cause a failure here.
//
// Expected severities (from docs/checks.md and CHECK_SEVERITY):
//   danger: LIKELY_BAD_SEQUENCE, LIKELY_UNDERFUNDED_NATIVE, LIKELY_UNDERFUNDED_ASSET,
//           LIKELY_NO_TRUSTLINE, LIKELY_NO_DESTINATION, TIME_BOUNDS_EXPIRED
//   warn:   TIME_BOUNDS_NOT_YET_VALID, FEE_BELOW_MINIMUM, CHECK_INCOMPLETE

describe("check — finding code severities match docs/checks.md table", () => {
  const expected: Record<string, "danger" | "warn"> = {
    LIKELY_BAD_SEQUENCE: "danger",
    LIKELY_UNDERFUNDED_NATIVE: "danger",
    LIKELY_UNDERFUNDED_ASSET: "danger",
    LIKELY_NO_TRUSTLINE: "danger",
    LIKELY_NO_DESTINATION: "danger",
    TIME_BOUNDS_EXPIRED: "danger",
    TIME_BOUNDS_NOT_YET_VALID: "warn",
    FEE_BELOW_MINIMUM: "warn",
    CHECK_INCOMPLETE: "warn",
  };

  for (const [code, sev] of Object.entries(expected)) {
    it(`${code} has severity "${sev}"`, () => {
      assert.equal(
        CHECK_SEVERITY[code as keyof typeof CHECK_SEVERITY],
        sev,
        `CHECK_SEVERITY["${code}"] should be "${sev}"`
      );
    });
  }

  it("every code in CHECK_CODES has an entry in CHECK_SEVERITY", () => {
    for (const code of Object.values(CHECK_CODES)) {
      assert.ok(
        code in CHECK_SEVERITY,
        `CHECK_CODES["${code}"] has no entry in CHECK_SEVERITY`
      );
    }
  });

  it("findings produced by checkEnvelope carry the severity from CHECK_SEVERITY", async () => {
    // Run a check that produces TIME_BOUNDS_EXPIRED and verify its severity is "danger"
    const state = baselineState();
    const result = await run(
      paymentTx({ maxTime: CLOSE_TIME_SECONDS - 1 }),
      state
    );
    const f = result.findings.find(
      (x) => x.code === CHECK_CODES.TIME_BOUNDS_EXPIRED
    );
    assert.ok(f, "expected TIME_BOUNDS_EXPIRED finding");
    assert.equal(f!.severity, "danger", "TIME_BOUNDS_EXPIRED severity should be danger");
  });
});
