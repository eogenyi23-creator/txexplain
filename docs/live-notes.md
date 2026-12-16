# Live run notes

Observations from running `npm run live` against the real Stellar testnet. These are facts that were not obvious from reading the documentation and that required code changes.

## RPC field name: `xdr` not `data`

`getLedgerEntries` returns each entry with the field name `xdr` (not `data`). The initial implementation looked for `entry.data` and threw "no account entry" for every account, even funded ones. The fix accepts both names and prefers `xdr`.

## `AccountEntry.seqNum()` not `.seq()`

The Stellar SDK's `xdr.AccountEntry` type exposes the sequence number as `seqNum()`. TypeScript caught the wrong name at build time.

## `Contract.call()` returns a raw XDR struct, not a decoded SDK op

`Contract.call()` returns an `xdr.Operation` `ChildStruct`. The decoded operation you get back from `TransactionBuilder.fromXDR(tx.toXDR(), …).operations[0]` has an `auth` property, but the struct returned by `Contract.call()` does not expose it at the top level. Auth must be set at `op._attributes.body.value()._attributes.auth`. Setting it anywhere else has no effect on the serialised transaction and the SAC rejects the submission with an "Unauthorized function call" error.

## `sorobanCredentialsSourceAccount` works without `authorizeEntry`

For the native XLM SAC `transfer`, the simulation returned an auth entry with `sorobanCredentialsSourceAccount`. This credential type does not need an explicit signature — it declares that the transaction source account is the invoker. It works as-is provided the auth entry is correctly placed in the transaction (see above). Calling `authorizeEntry()` on it does not change anything for this credential type.

## Simulation response shape: `results[]` array

Every successful `simulateTransaction` response from `soroban-testnet.stellar.org` used the `results[]` array shape (not the `result` object shape). The `previewInvoke` function already supported both; this confirms the array shape is what the production testnet sends.

## Error simulation response: only `error` and `events`

When simulation fails (scenario 10), the response contains only `error` (a string starting with `HostError: Error(Contract, #10)`) and `events`. There is no `results` or `result` field.

## Minimum balance blocks drain below 1 XLM

An account with no subentries has a minimum balance of 1 XLM (2 × 0.5 XLM base reserve). A payment that would leave the account below this threshold is rejected with `paymentUnderfunded` on the ledger. This made scenario 11 (drain then fail contract) harder than expected:

- Draining to 0.15 XLM failed immediately — every drain tx failed because the minimum reserve check blocked any drain that would leave less than 1 XLM.
- Draining to exactly 1.001 XLM still caused `txInsufficientBalance` pre-flight rejections for the subsequent contract transaction, because `fee + min_reserve ≈ 1.05 XLM > 1.001`.
- The working target: drain to ~1.5 XLM. With that balance: `1.5 > fee (0.031) + min_reserve (1.0) = 1.031` so the preflight passes, but the SAC transfer of 0.5 XLM would leave `1.5 - 0.031 - 0.5 = 0.969 XLM < 1.0` so the contract rejects it on the ledger.

## Fees

- Base fee for a plain payment: 100 stroops minimum (we used 200 for all standard transactions).
- Base fee for a contract call: 300,000 stroops (0.03 XLM) — this is the declared max; actual charged is lower.
- `minResourceFee` for the SAC `transfer`: ~12,600 stroops (~0.00126 XLM) in the scenario 5 simulation.
- Total actual fee for scenario 5 (contract transfer): 31,282 stroops (~0.0031 XLM) per the ledger result.

## Timing

- Ledger close time: approximately 5 seconds.
- Every transaction reached a final status (SUCCESS or FAILED) within 2–6 seconds of submission.
- The `waitForFinalTransaction` poller with a 60-second deadline never timed out.

## Faucet behaviour

- The faucet gives 10,000 XLM per account per request.
- It returns HTTP 400 with `"account already funded to starting balance"` if the account already exists on the ledger, even if the balance is well below the original amount. This is a one-per-account limit, not a balance top-up service.
- The script now checks the account's on-chain sequence before calling the faucet and skips the call if the account exists. If a previous run drained account A below 100 XLM, the script attempts a faucet call and silently ignores the 400 error (since the faucet won't re-fund it).

## Rate limits

No rate limiting was observed during this run, which submitted approximately 20 transactions across all scenarios.
