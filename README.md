# txexplain

A TypeScript library and CLI that explains Stellar transactions in plain English.

**Who it is for:** wallet developers, users who want to understand what they are signing, and developers debugging failed transactions.

---

## What it does

**Before signing** — give it a transaction envelope as base64 XDR and it tells you what each operation does, in one sentence per operation, plus risk flags.

**Before submitting a contract call** — it simulates the invocation and reports what the contract will read and write, what authorisation is needed, and what events it will emit.

**After a failure** — give it a failed transaction hash or a result XDR and it explains the error code in plain words and tells you what to try.

---

## Install

```
npm install txexplain
```

Or run directly without installing:

```
npx txexplain tx <xdr>
```

---

## Usage examples

### Explain a transaction before signing

```
$ txexplain tx <base64-xdr> --network testnet
```

Output:
```
Transaction
  Network    : Test SDF Network ; September 2015
  Source     : GDUV…UAMO
  Fee        : 100 stroops
  Memo       : none

Operations (1):
  1. Pay 42.5 XLM to GAH7…IGUS.

Risk flags:
  (none)
```

### Explain a failed transaction

```
$ txexplain hash <txhash> --rpc https://soroban-testnet.stellar.org
```

Output:
```
Transaction result
  Code    : txBadSeq
  What    : The transaction sequence number does not match the account's current sequence.
  Try     : Reload the account and rebuild the transaction with the current sequence number.
```

### Explain a result XDR directly

```
$ txexplain result <base64-result-xdr>
```

---

## How to run the demo

```
npm run demo
```

This builds a sample multi-operation transaction in-process (no network call) and prints its explanation. Expected output:

```
Operations (4):
  1. Pay 42.5 XLM to ...
  2. Add or update trustline for USDC:... with a limit of 10000.
  3. Pay 100 USDC:... to ...
  4. Create a claimable balance of 5 XLM for ...
```

---

## CLI reference

```
txexplain tx <xdr> [--network testnet|public|<passphrase>] [--json]
txexplain preview <xdr> --rpc <url> [--network ...] [--json]
txexplain hash <txhash> --rpc <url> [--json]
txexplain result <resultXdr> [--json]
```

Pass `-` as the XDR argument to read from stdin.

**Exit codes:** 0 success, 2 bad input, 3 network error.

**`--json`** prints stable machine-readable JSON instead of human text.

---

## Library API

```typescript
import { explainEnvelope, previewInvoke, explainFailure } from "txexplain";
import { Networks } from "@stellar/stellar-sdk";

// Explain a transaction envelope
const result = explainEnvelope(base64Xdr, { networkPassphrase: Networks.TESTNET });

// Preview a contract call (requires a live RPC URL)
const preview = await previewInvoke(base64Xdr, {
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: Networks.TESTNET,
});

// Explain a failure by hash
const failure = await explainFailure(
  { hash: "abc123..." },
  { rpcUrl: "https://soroban-testnet.stellar.org" }
);

// Explain a failure from a result XDR
const failure2 = await explainFailure({ resultXdr: base64ResultXdr }, {});
```

---

## What is not done yet

- **Live testnet evidence.** No real transaction hashes or contract calls have been run against testnet. That comes in Part 2.
- **Web page.** There is no browser UI. It does not exist yet.
- **Custom contract fixture.** The contract-call demo uses a synthetic invocation built in-process, not a deployed testnet contract.

---

## Docs

- [Risk flags](docs/risk-flags.md) — all flag codes, severities, and trigger rules
- [Error codes](docs/error-codes.md) — generated table of all covered error codes
- [Testing](docs/testing.md) — how tests are structured and how to run mutation checks
- [Claims audit](docs/claims-audit.md) — every factual claim and its evidence

---

## License

MIT
