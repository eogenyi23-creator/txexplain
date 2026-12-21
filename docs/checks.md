# Pre-send check findings

Each finding is worded "likely" — never "will fail". The check reads ledger state
only through raw JSON-RPC `getLedgerEntries` (account and trustline keys built
with the Stellar SDK). Time bounds are compared against the RPC's latest ledger
close time, never the local clock. State changes from earlier operations in a
multi-operation transaction are not simulated; each operation is checked against
the snapshot taken before any of them is applied.

| Code | Severity | Trigger | Blind spots |
|------|----------|---------|-------------|
| `LIKELY_BAD_SEQUENCE` | danger | Transaction sequence is not the account's current sequence + 1. | Does not check sub-entry reserves or sponsorship gaps. |
| `LIKELY_UNDERFUNDED_NATIVE` | danger | A native payment or create-account amount exceeds what the source can spend (balance minus the minimum balance for its sub-entries minus fee; selling liabilities are not considered unless read separately). | Does not consider outgoing trustline liabilities or offers. |
| `LIKELY_UNDERFUNDED_ASSET` | danger | An asset payment exceeds the source's trustline balance (source is not the issuer). | Does not consider selling liabilities, offers, or path payments. The source must be a non-issuer trustline holder. |
| `LIKELY_NO_TRUSTLINE` | danger | Destination account has no trustline for the asset (destination is not the issuer). | Does not check if the destination is the issuer (in which case no trustline is needed). |
| `LIKELY_NO_DESTINATION` | danger | Destination account does not exist for a payment (not for create-account). | Does not apply to `createAccount` operations. |
| `TIME_BOUNDS_EXPIRED` | danger | The envelope's `maxTime` is non-zero and is at or before the RPC's latest ledger close time. An expired transaction will be rejected by the network. | Compared against the RPC's close time only, never the local clock. |
| `TIME_BOUNDS_NOT_YET_VALID` | warn | The envelope's `minTime` is non-zero and is after the RPC's latest ledger close time. | Compared against the RPC's close time only, never the local clock. |
| `FEE_BELOW_MINIMUM` | warn | Fee lower than base fee times operations (use 100 stroops as documented default, overridable). | Does not consider fee-bump inner transactions or resource fees. |
| `CHECK_INCOMPLETE` | warn | A lookup failed or an operation kind is not covered; says which. A transaction with several operations is checked per operation but state changes from earlier operations are **not** simulated; say so in the output when there is more than one operation. | Does not simulate multi-operation state changes. |

## Notes

- All rules live in `src/check.ts`. Each is a pure function that takes only the
  information it needs to evaluate.
- The check **never** says "will fail" — every finding is worded "likely".
- Time bounds are compared against the RPC's latest ledger close time, never the
  local clock.
- For multi-operation transactions, each operation is checked against the ledger
  snapshot taken before any operation was applied; state changes from earlier
  operations are not simulated. The result notes this when there is more than one
  operation.
- `LIKELY_NO_DESTINATION` does not apply to `createAccount` operations.
- `LIKELY_UNDERFUNDED_NATIVE` for asset payments does not consider selling
  liabilities or offers unless they are read from ledger state.
- `LIKELY_NO_TRUSTLINE` only triggers when the destination is not the issuer;
  if the destination IS the issuer, no trustline is needed and this flag will
  not fire.
- Fee computation uses the documented base fee of 100 stroops × number of
  operations; this is overridable via `baseFeeStroops` in `CheckOptions`.
