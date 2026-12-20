# Pre-send check findings

`txexplain check <xdr> --rpc <url>` reads the transaction envelope, then reads
real ledger state over raw JSON-RPC `getLedgerEntries` (account and trustline
ledger keys built with the Stellar SDK) and the latest ledger close time from
`getLatestLedger`. Every finding is worded "likely": the check never says a
transaction "will fail".

State changes from earlier operations in a multi-operation transaction are not
simulated. Each operation is checked against the snapshot taken before any of
them was applied, and whenever the transaction has more than one operation the
result includes a `CHECK_INCOMPLETE` finding that says so.

Library entry point: `checkEnvelope(xdrBase64, { rpcUrl, networkPassphrase,
rpcCallOverride?, baseFeeStroops?, baseReserveStroops? })`, which returns
`{ findings: [{ code, severity, sentence, detail }] }`. All rules live in
`src/check.ts`; all rules are exercised offline by `test/check.test.ts`.

## Finding codes

| Code | Severity | Exact trigger rule | Blind spots |
|------|----------|--------------------|-------------|
| `LIKELY_BAD_SEQUENCE` | danger | The transaction sequence is not the account's current on-ledger sequence + 1. | Cannot see in-flight transactions already submitted with the same sequence. |
| `LIKELY_UNDERFUNDED_NATIVE` | danger | A native payment amount, or a create-account starting balance plus the transaction fee, exceeds the source's spendable stroops. Spendable = account balance − account-level selling liabilities (read from the account entry's v1 extension when present, otherwise treated as 0) − minimum balance − transaction fee, where minimum balance = base reserve × (2 + number of sub-entries) with a documented default base reserve of 5,000,000 stroops. | Buying liabilities are not read; trustline selling liabilities and open offers are not read; the account-level selling-liability figure is skipped when the entry carries no v1 extension; op-level source accounts are checked against the transaction source's snapshot. |
| `LIKELY_UNDERFUNDED_ASSET` | danger | A non-native payment amount exceeds the source's trustline balance for that asset, and the source is not the asset issuer. | Trustline selling liabilities and the trustline limit are not compared separately; path payments are not covered. |
| `LIKELY_NO_TRUSTLINE` | danger | The destination account exists, is not the asset issuer, and has no trustline entry for the payment asset. | Does not check whether the trustline is authorised, at its limit, or frozen; issuer destinations are skipped because no trustline is needed. |
| `LIKELY_NO_DESTINATION` | danger | A payment destination has no account entry on the ledger. | Fires for payments only. A `createAccount` whose destination already exists is reported as `CHECK_INCOMPLETE` with its own sentence, deliberately outside this rule. |
| `TIME_BOUNDS_EXPIRED` | warn | The envelope's `maxTime` is non-zero and is at or before the close time of the RPC's latest ledger. | Compared against the RPC's close time only, never the local clock; ledger-bound preconditions are not checked. |
| `TIME_BOUNDS_NOT_YET_VALID` | warn | The envelope's `minTime` is non-zero and is after the close time of the RPC's latest ledger. | Same as above. |
| `FEE_BELOW_MINIMUM` | warn | The transaction fee is below base fee × operation count, with a documented default base fee of 100 stroops, overridable via `baseFeeStroops`. | Does not model Soroban resource fees or fee-bump wrappers. |
| `CHECK_INCOMPLETE` | warn | A lookup failed (network error, missing account entry, unreadable close time), an operation kind is not one of `payment`/`createAccount`, the transaction is a fee-bump wrapper, or the transaction has more than one operation. The sentence names which case applies. | Everything the sentence names: the check deliberately reports what it could not evaluate instead of guessing. |

## Operation coverage

Only `payment` and `createAccount` operations are evaluated against ledger
state. Every other operation kind (for example `changeTrust`, `manageData`,
`invokeHostFunction`) produces a `CHECK_INCOMPLETE` finding that names the kind.

## Fee-bump wrappers

A fee-bump envelope is reported as `CHECK_INCOMPLETE`: only the inner
transaction is checked, and the wrapper's fee-source semantics are not covered.
The inner transaction's own fee is checked against the same minimum-fee rule.

## Exit codes

| Code | Meaning |
|------|---------|
| 0 | The check ran and produced no findings |
| 1 | The check ran and produced findings (all worded "likely") |
| 2 | Bad input: missing arguments or XDR that cannot be decoded |
| 3 | Network error: the RPC endpoint could not be reached or returned an HTTP or JSON-RPC error |
