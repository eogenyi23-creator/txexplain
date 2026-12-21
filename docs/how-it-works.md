# How it works

## Modules

```
src/
  cli.ts            command-line entry point; dispatches to the library
  explain-envelope.ts  parse an XDR envelope into human-readable output
  explain-failure.ts   decode result XDR and look up transactions by hash
  preview-invoke.ts    simulate a contract call and interpret the result
  check.ts             pre-send check: read ledger state and flag likely problems
  risk-flags.ts        all risk flag rules (called from explain-envelope.ts)
  format.ts            formatting helpers (shortKey, formatAmount, …)
  rpc.ts               thin raw JSON-RPC wrapper (used by check.ts and rpc-live.ts)
  types.ts             shared TypeScript interfaces
  index.ts             public library exports
```

## Data flow: `tx` command

```
  stdin / argument
       │ base64 XDR
       ▼
  explainEnvelope(xdr, { networkPassphrase })
       │   TransactionBuilder.fromXDR → Transaction | FeeBumpTransaction
       │   for each operation: formatOperation + risk-flags.ts rules
       │   format timeBounds as ISO strings or null
       ▼
  ExplainResult | FeeBumpExplainResult
       │ JSON or text
       ▼
  stdout
```

No network call. Everything is derived from the XDR bytes.

## Data flow: `preview` command

```
  stdin / argument
       │ base64 XDR
       ▼
  previewInvoke(xdr, { rpcUrl, networkPassphrase })
       │   POST simulateTransaction to rpcUrl (raw JSON-RPC)
       │   extract auth entries, footprint, fees, events from the response
       │   accepts both results[] array shape and result object shape
       ▼
  PreviewResult | PreviewError
       │ JSON or text
       ▼
  stdout
```

One network call: `simulateTransaction`.

## Data flow: `hash` command

```
  txhash argument
       │
       ▼
  explainFailure({ hash }, { rpcUrl })
       │   POST getTransaction to rpcUrl (raw JSON-RPC)
       │   if PENDING or NOT_FOUND → return { state: "not_final" }
       │   if SUCCESS or FAILED → decodeResultXdr(resultXdr | errorResultXdr)
       │       XDR decode → transaction code + per-operation codes
       │       extract ScError entries from diagnosticEventsXdr
       ▼
  FailureResult | NotFinalResult
       │ JSON or text
       ▼
  stdout
```

## Data flow: `check` command

```
  stdin / argument
       │ base64 XDR
       ▼
  checkEnvelope(xdr, { rpcUrl, networkPassphrase })
       │   parse XDR → list of operations (payment, createAccount, or "other")
       │   POST getLedgerEntries(accountKey(source)) → account state
       │   for each payment/createAccount:
       │     POST getLedgerEntries(trustlineLedgerKey(source, asset))
       │     POST getLedgerEntries(accountLedgerKey(destination))
       │     POST getLedgerEntries(trustlineLedgerKey(destination, asset))
       │   POST getLatestLedger → close time (for time-bounds check)
       │   compare each value against the documented thresholds
       │   each finding is worded "likely" — never "will fail"
       ▼
  CheckResult { findings: CheckFinding[] }
       │ JSON or text; exit 0 for no findings, 1 for findings
       ▼
  stdout
```

Multiple network calls: one `getLedgerEntries` for the source account, one or two per operation (source trustline, destination account, destination trustline), and one `getLatestLedger`. All reads go through raw JSON-RPC, not through the SDK's RPC server client.

## Why raw JSON-RPC instead of the SDK's server client

The SDK's `rpc.Server` class requires the full `StellarSdk` bundle with an `EventSource` polyfill, adds a large dependency surface, and abstracts over the wire format in ways that obscure what fields the server actually returns. `check.ts` reads ledger entries and interprets their raw base64 XDR itself; using the SDK server client would hide that XDR decoding behind a different abstraction that conflates "query the network" with "decode the response."

Using `rpcCall` from `src/rpc.ts` (a 15-line `fetch` wrapper) keeps the network layer transparent, testable with any mock that returns a plain object, and free of the event-source dependency.

## Where risk flags live

All 10 risk flag rules are in `src/risk-flags.ts`. Each rule is a function that takes an `Operation` and the full `Transaction` and returns a `RiskFlag[]`. `explainEnvelope` calls them and attaches the results to the operation summary and to the top-level transaction summary.

| Flag | Trigger location |
|------|----------------|
| `ACCOUNT_MERGE` | `flagAccountMerge` |
| `SET_SIGNER_OR_THRESHOLD` | `flagSetSignerOrThreshold` |
| `SET_HOME_DOMAIN_OR_FLAGS` | `flagSetHomeDomainOrFlags` |
| `UNKNOWN_ASSET_TRUSTLINE` | `flagUnknownAssetTrustline` |
| `CLAWBACK_ENABLED_BY_ISSUER` | `flagClawbackEnabledByIssuer` |
| `PATH_PAYMENT_NO_LIMIT` | `flagPathPaymentNoLimit` |
| `SOURCE_OVERRIDE` | `flagSourceOverride` |
| `CONTRACT_CALL` | `flagContractCall` |
| `LARGE_FEE` | `flagLargeFee` |
| (fee-bump) | inside `explainEnvelope` |
