# Changelog

## 2026-12-16 — review-gap fixes

### Fixed

- Fixtures no longer use wall-clock time bounds: every fixture sets fixed
  constants, so golden checks are deterministic across runs and machines.
- The golden test, the update script, and `--check` mode now share one case
  list and serialiser (`test/fixtures/golden-cases.ts`) and compare exactly the
  same serialised output; `timeBounds` stripping was removed.
- Time-bound output: min time 0 prints "no start limit" and max time 0 prints
  "no expiry"; `--json` emits `null` for unset bounds instead of an epoch date.
- Severity labels in text output are consistent: `[INFO]`, `[WARN]`, `[DANGER]`.
- `PENDING` and `NOT_FOUND` hash lookups no longer throw; they return a
  `state: "not_final"` result, and the CLI exits with code 4 after printing the
  message. Exit code 4 is documented in the README and the CLI reference.
- Fee-bump result wrappers (`txFeeBumpInnerSuccess`, `txFeeBumpInnerFailed`)
  now decode and explain the inner transaction, including inner operation
  failures, marked as inner-transaction explanations.

### Added

- Contract errors are decoded from `DiagnosticEvent` XDR using the decoded XDR
  types (not text matching): every `ScError` in event topics and data is
  reported as a structured `{ category, code, sentence }` entry. Contract error
  numbers are reported as contract-defined without guessing a meaning.
- Simulation responses are accepted in both the `results[]` array shape and the
  single `result` object shape for auth, return value, and events, preferring
  `result` when both are present; multi-line simulator error strings still
  yield the contract error code.
- Recorded examples: `examples/` holds three real XDR inputs (payment, account
  merge, failed result) and `npm run examples` runs the CLI on each and writes
  the true output to `docs/examples.md`; `node dist/scripts/run-examples.js
  --check` fails when that file is stale.
- CLI test suite (`test/cli.test.ts`) covering exit codes 0/2/3/4, JSON shape,
  time-bound text, and severity labels, using only a loopback HTTP server.
- Determinism tests that fail if any fixture produces different XDR or output
  on two consecutive builds.
- `package.json` now declares `engines` (Node >= 22) and a `files` list; the
  README documents building from a checkout instead of install/publish commands
  that were not true, and links the CLI reference and recorded examples.
- CI runs on pushes to all branches and on pull requests, checks generated docs,
  golden files, and recorded examples for staleness, and fails if
  `git status --porcelain` is non-empty afterwards.
- `docs/claims-audit.md` rewritten with one row per factual statement, real
  test counts, and explicit "not yet verified" markers.
- 163 tests pass as of this commit (`npm test`).

Note: entries dated earlier in this file are unchanged by this commit.

## 2026-12-16

### Added

- Core library: `explainEnvelope`, `previewInvoke`, `explainFailure` / `decodeResultXdr`
- CLI: `txexplain tx`, `txexplain preview`, `txexplain hash`, `txexplain result`
- All 10 risk flags with trigger/non-trigger tests
- Error code coverage for all listed transaction-level and operation-level codes
- Offline tests: 122 tests across envelope, failure, preview, and golden suites
- Golden file infrastructure with `npm run update-golden`
- Generated `docs/error-codes.md` via `npm run docs:errors` with CI staleness check
- CI workflow for Node 22 and Node 24
