# Risk flags

Each flag has a stable `code`, a `severity` (`info`, `warn`, or `danger`), and a human-readable message. Flags are attached to individual operations or to the transaction as a whole.

## Flag definitions

| Code | Severity | Trigger |
|------|----------|---------|
| `ACCOUNT_MERGE` | danger | The operation type is `accountMerge`. Merging permanently closes the source account and moves all funds. |
| `SET_SIGNER_OR_THRESHOLD` | danger | A `setOptions` operation changes `masterWeight`, any threshold, or adds or removes a signer. This alters who controls the account. |
| `SET_HOME_DOMAIN_OR_FLAGS` | warn | A `setOptions` operation sets `homeDomain`, `setFlags`, or `clearFlags`. |
| `UNKNOWN_ASSET_TRUSTLINE` | warn | A `changeTrust` operation sets the trustline limit to the maximum value (`922337203685.4775807`), meaning no effective limit. |
| `CLAWBACK_ENABLED_BY_ISSUER` | warn | A `setOptions` operation sets the `auth_clawback_enabled` flag on the account. |
| `PATH_PAYMENT_NO_LIMIT` | warn | A path payment's `sendMax` is at or above 1,000,000 XLM (strict receive), or `destMin` is at or below 1 stroop / 0.0000001 (strict send). Either value provides no meaningful slippage protection. |
| `SOURCE_OVERRIDE` | info | An operation specifies a `source` account that differs from the transaction-level source account. |
| `CONTRACT_CALL` | info | The operation type is `invokeHostFunction`. Always flagged so the signer knows a smart contract is being called. |
| `CONTRACT_AUTH_SUB_INVOCATIONS` | warn | The simulation's authorisation entries contain sub-invocations, meaning the contract will call other contracts under the signer's authorisation. |
| `LARGE_FEE` | warn | The transaction fee is more than 100 times the network base fee (100 stroops) multiplied by the number of operations. |

## Notes

- All rules live in `src/risk-flags.ts`. Each is a pure function that takes only the information it needs to evaluate.
- Tests for every rule are in `test/explain-envelope.test.ts`: one test that builds a transaction that triggers the flag, and one that does not.
- The `PATH_PAYMENT_NO_LIMIT` thresholds are documented constants in `src/risk-flags.ts`: `PATH_PAYMENT_MAX_SEND = 1_000_000` and `PATH_PAYMENT_MIN_DEST_STROOPS = 0.0000001`.
