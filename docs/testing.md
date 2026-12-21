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
| `test/check.test.ts` | The pre-send check (`checkEnvelope`) against a fake RPC built in the test: one trigger and one non-trigger test per finding code, issuer special cases (source issuer skips asset-balance checks, destination issuer skips trustline checks), multi-operation warning, fee-bump wrapper handling, lookup failures producing `CHECK_INCOMPLETE`, the overridable base fee, account-entry selling-liability reading, replay of four stored real evidence envelopes (scenarios 2, 6, 8, 9), and a severity table test asserting every code in `CHECK_SEVERITY` matches the documented table in `docs/checks.md` |

| `test/evidence.test.ts` | Evidence replay: loads every record in `evidence/run.json`, replays `explainEnvelope` and `decodeResultXdr` on the stored XDR, asserts outputs match stored before/after explanations, verifies stored hashes via the SDK, scans evidence and simulation files for secret-key patterns; also runs `previewInvoke` against the three real testnet simulation fixtures (`real-testnet-*.json`); also replays every record in `evidence/check-run.json` offline (hash re-derivation, `checkEnvelope` re-run from stored rpcLog, findings comparison, secret-key scan, all-right-predictions check, decoding of each stored `errorResultXdr` for `REJECTED_AT_SUBMISSION` records against the stored `errorResultCode`, and verification that every number mentioned in a scenario description matches the ledger state decoded from that record's stored rpcLog). |
| `test/web.test.ts` | Loads the built browser page (`web/dist/index.html` + bundle) in jsdom and drives it like a user: for each of the three example envelopes the page's explanation text must equal the recorded CLI output in `docs/examples.md`, the shown hash must equal the SDK-recomputed hash, "Copy as JSON" must expose exactly the `explainEnvelope` result, the three input errors (empty input, malformed base64, unsupported envelope) must show their messages, the example buttons must load their envelopes, and the page must reference no external resource and issue no network request (`fetch`/`XMLHttpRequest.send`), with the SDK's core-js `.open()`-only probe called out and asserted to be the sole URL ever opened |
| `test/try.test.ts` | Runs the built `npm run try` script as a child process and asserts it exits 0, prints the payment example's explanation, and reports that the recomputed evidence hash matches the stored record |

## Fixtures

`test/fixtures/fixtures.ts` builds all test transactions in-process using the SDK. No pre-built XDR files are stored for tests. Every fixture sets fixed time bounds (`FIXTURE_MIN_TIME = 0`, `FIXTURE_MAX_TIME = 2000000000`) instead of `setTimeout`, so fixture XDR and explained output are byte-for-byte deterministic across builds and machines. `test/golden.test.ts` fails if any fixture produces different XDR or output on two consecutive builds.

Three real testnet simulation fixtures are stored in `test/fixtures/`:

| File | Source scenario | Shape |
|------|----------------|-------|
| `real-testnet-success-with-auth.json` | Scenario 5 (SAC transfer, success) | `results[]` array with one auth entry |
| `real-testnet-error.json` | Scenario 10 (SAC simulation failure) | `error` string only |
| `real-testnet-success-no-auth.json` | Scenario 11 (SAC transfer, drained account) | `results[]` array, no auth |

These confirm that `soroban-testnet.stellar.org` uses the `results[]` array shape (not the `result` object shape).

## Golden files

Stored in `test/fixtures/golden/`. To regenerate after a deliberate change to output format:

```
npm run update-golden
```

The CI workflow runs `node dist/scripts/update-golden.js --check` and fails if the files are stale.

## Evidence records

`evidence/run.json` holds an append-only list of records. Each record carries a
`kind` field with exactly one of these values:

| Value | Meaning |
|-------|---------|
| `scenario` | A numbered tool scenario: an envelope was built, explained before submission, submitted, and the outcome recorded |
| `funding` | A faucet funding step for an account used by the scenarios (`1a`–`1e`); no envelope of ours is involved |
| `setup` | A transaction submitted by the live script purely to arrange account state (for example a drain payment), not one of the numbered scenarios |

`matches_reality` on a record asserts, and only asserts, the following:

- `"yes"`: the record's expectation matched what was recorded. For a
  `scenario` record this means the stored before-explanation describes the
  stored envelope exactly (replayed offline by `test/evidence.test.ts`), the
  stored after-explanation was produced from the stored result XDR of the
  recorded network response, and the network outcome matched the expectation
  the live script declared for that scenario (success, a specific rejection
  code, an on-ledger failure with a specific operation result, or a simulation
  error). It does **not** mean the tool predicted the failure before sending,
  and it does not assert anything about transactions other than the one stored.
- `"partly"`: the outcome differed from the declared expectation in a recorded
  way; the record is kept as-is and the reason says how it differed.
- `"no"`: the outcome could not be confirmed (for example the submission
  returned no hash).

A record that stores a `txHash` must also store the `signedEnvelopeXdr` it was
computed from, unless it is explicitly marked `unverifiable_offline: true` with
a reason; `test/evidence.test.ts` fails otherwise, and it re-derives every
stored hash with the SDK.

## Evidence tests


`test/evidence.test.ts` runs entirely offline from the stored `evidence/run.json` and the three real simulation fixtures. It:

1. Checks all required fields are present and non-null in every record.
2. Scans `evidence/run.json` and all `evidence/simulations/*.json` for strings matching the Stellar secret key pattern (`S` + 55 base32 characters).
3. For each record with a signed envelope XDR and a stored hash, computes `Transaction.hash()` via the SDK and asserts it equals the stored value.
4. For each record with an unsigned envelope XDR, re-runs `explainEnvelope` and deep-equals the result against the stored before-explanation.
5. For each record with a result XDR (or errorResultXdr), re-runs `decodeResultXdr` and deep-equals the result against the stored after-explanation.
6. Runs `previewInvoke` against each real simulation fixture and asserts expected properties.

`test/evidence.test.ts` also replays `evidence/check-run.json` offline: it
re-derives each stored hash from the signed envelope, re-runs `checkEnvelope`
against a fake RPC built from the stored `rpcLog`, decodes each stored
`errorResultXdr` with `decodeResultXdr` and checks the decoded code matches the
record's `errorResultCode` for submissions the network refused outright
(`REJECTED_AT_SUBMISSION`), asserts every stored prediction is "right", and —
for every record — decodes the ledger entries stored in that record's own
`rpcLog` (account sequence, native balance, trustline balances) and checks that
every number the scenario description mentions (payment amounts, trustline and
spendable balances, the sequence gap, the expired maxTime) matches that stored
state, including the scenario premises (underfunded payments exceed the stored
balances, destination-existence states).

### Adding a new evidence scenario

1. Add the scenario to `scripts/live/run-live.ts` following the pattern of existing scenarios.
2. Run `npm run live` (network required).
3. Copy the relevant simulation file to `test/fixtures/real-testnet-<description>.json` if it represents a new response shape.
4. Add a test for the new fixture in `test/evidence.test.ts` under "real testnet simulation fixtures".
5. Run `npm test` to confirm all evidence tests pass.

## Recorded CLI examples

`examples/` holds three real XDR inputs (a payment, an account merge, a failed result) regenerated from the deterministic fixtures on every run of `npm run examples`. That script runs the built CLI on each file and writes the true output into `docs/examples.md`. `node dist/scripts/run-examples.js --check` fails if `docs/examples.md` is stale.

## Mutation check

To verify that the `ACCOUNT_MERGE` flag test actually catches a regression:

1. Open `src/risk-flags.ts` and change `flagAccountMerge()` to return a flag with `code: "SOMETHING_ELSE"`.
2. Run `npm run build && npm test`.
3. The test `ACCOUNT_MERGE triggers` should fail with an assertion error.
4. Restore the original code and confirm tests pass again.

This check documents that the test is actually testing the flag code and not accidentally passing.

## Synthetic vs real RPC responses

The `previewInvoke` tests use synthetic canned responses (marked `synthetic` in the fixture variable names). Three real testnet simulation responses are stored in `test/fixtures/real-testnet-*.json` and exercised by `test/evidence.test.ts`. See `docs/testnet-run.md` for details on the response shapes the live server actually sends.

## CI

The workflow in `.github/workflows/ci.yml` runs on every push (all branches) and on pull requests, on Node 22 and Node 24. It runs `typecheck`, `build`, `test`, checks that generated docs are not stale, checks the golden files and the recorded CLI examples, and finally fails if `git status --porcelain` reports any change after those steps.
