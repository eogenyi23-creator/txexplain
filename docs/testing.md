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
| `test/explain-envelope.test.ts` | Every operation kind, every risk flag (trigger and non-trigger), fee-bump transactions, transaction metadata fields, time-bound null/ISO behaviour, robustness (garbage input, truncated XDR, 100-op tx, unicode memo) |
| `test/explain-failure.test.ts` | All listed transaction-level error codes, all listed operation-level error codes, contract errors decoded from diagnostic-event XDR (one per ScError kind), undecodable events, PENDING/NOT_FOUND non-final results, simulator error-string parsing, fee-bump wrapper results including inner operation failures |
| `test/preview-invoke.test.ts` | Fake RPC responses: success with no auth, success with auth entries, success with sub-invocations, simulator error (single- and multi-line), network error, bad XDR input, both simulation response shapes (`results[]` array and single `result` object) |
| `test/golden.test.ts` | Twelve golden cases compared against stored JSON snapshots, plus determinism tests that fail if any fixture or result-XDR builder produces different output/XDR on two consecutive builds |
| `test/cli.test.ts` | The built CLI run as a child process: exit codes (0, 2, 3, 4), time-bound text ("no start limit"/"no expiry"), severity labels ([INFO]/[WARN]/[DANGER]), `--json` null time bounds and `state: not_final`; uses only a loopback HTTP server started inside the test |

## Fixtures

`test/fixtures/fixtures.ts` builds all test transactions in-process using the SDK. No pre-built XDR files are stored for tests. Every fixture sets fixed time bounds (`FIXTURE_MIN_TIME = 0`, `FIXTURE_MAX_TIME = 2000000000`) instead of `setTimeout`, so fixture XDR and explained output are byte-for-byte deterministic across builds and machines. `test/golden.test.ts` fails if any fixture produces different XDR or output on two consecutive builds.

## Golden files

Stored in `test/fixtures/golden/`. To regenerate after a deliberate change to output format:

```
npm run update-golden
```

The CI workflow runs `node dist/scripts/update-golden.js --check` and fails if the files are stale.

## Recorded CLI examples

`examples/` holds three real XDR inputs (a payment, an account merge, a failed
result) regenerated from the deterministic fixtures on every run of
`npm run examples`. That script runs the built CLI on each file and writes the
true output into `docs/examples.md`. `node dist/scripts/run-examples.js --check`
fails if `docs/examples.md` is stale.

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

The workflow in `.github/workflows/ci.yml` runs on every push (all branches) and on pull requests, on Node 22 and Node 24. It runs `typecheck`, `build`, `test`, checks that generated docs are not stale, checks the golden files and the recorded CLI examples, and finally fails if `git status --porcelain` reports any change after those steps.
