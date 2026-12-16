# Testing guide

All tests are offline. No network calls are made in CI.

## Running tests

```
npm run build
npm test
```

## Test files

| File | What it covers |
|------|---------------|
| `test/explain-envelope.test.ts` | Every operation kind, every risk flag (trigger and non-trigger), fee-bump transactions, transaction metadata fields, robustness (garbage input, truncated XDR, 100-op tx, unicode memo) |
| `test/explain-failure.test.ts` | All listed transaction-level error codes, all listed operation-level error codes, contract error parsing, hash lookup (fake RPC) |
| `test/preview-invoke.test.ts` | Fake RPC responses: success with no auth, success with auth entries, success with sub-invocations, simulator error, network error, bad XDR input |
| `test/golden.test.ts` | Ten representative transactions and two failure XDRs compared against stored JSON snapshots |

## Fixtures

`test/fixtures/fixtures.ts` builds all test transactions in-process using the SDK. No pre-built XDR files are stored.

## Golden files

Stored in `test/fixtures/golden/`. To regenerate after a deliberate change to output format:

```
npm run update-golden
```

The CI workflow runs `node dist/scripts/update-golden.js --check` and fails if the files are stale.

## Mutation check

To verify that the `ACCOUNT_MERGE` flag test actually catches a regression:

1. Open `src/risk-flags.ts` and change `flagAccountMerge()` to return a flag with `code: "SOMETHING_ELSE"`.
2. Run `npm run build && npm test`.
3. The test `ACCOUNT_MERGE triggers` should fail with an assertion error.
4. Restore the original code and confirm tests pass again.

This check documents that the test is actually testing the flag code and not accidentally passing.

## Synthetic vs real RPC responses

The `previewInvoke` tests use synthetic canned responses (marked `synthetic` in the fixture variable names). Real testnet responses will be added in Part 2, alongside real transaction hashes.

## CI

The workflow in `.github/workflows/ci.yml` runs on Node 22 and Node 24. It runs `typecheck`, `build`, `test`, and checks that generated docs are not stale.
