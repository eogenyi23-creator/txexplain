# Changelog

## 2026-12-21 — check-run descriptions match the stored ledger state

### Fixed

- `evidence/check-run.json`: chk-3's description said the source CHKT trustline
  balance was 100 CHKT, but the ledger entries stored in that record's own
  rpcLog decode to a trustline balance of 1,990,000,000 stroops (199 CHKT);
  the description now says 199 CHKT. chk-2's description named no numbers at
  all; it now states the payment (9999 XLM) and the spendable balance
  (9995.9998699 XLM) read in that run, matching the stored account entry.
  These are the only changes to the records — hashes, envelopes, ledgers,
  findings, rpcLogs and prediction reasons are byte-identical. chk-1's stated
  sequence gap (currentSeq + 5) and chk-6's stated maxTime timestamp were
  verified against the stored account sequence and latest-ledger close time and
  needed no change.

- `docs/check-run.md`: the chk-2 and chk-3 scenario titles are regenerated from
  the corrected descriptions, and a new paragraph states plainly that the SRC,
  DST and ISS accounts were created in an earlier run and are cached in a local
  key file, so balances reflect earlier runs, and that each scenario's
  description states the balances read from the ledger in that run.

- `scripts/live/run-check.ts`: scenario amounts are no longer fixed numbers.
  chk-2 pays spendable balance + 1 XLM and chk-3 pays trustline balance + 1
  CHKT, both computed from the ledger entries read immediately before building
  the transaction; descriptions are generated from those numbers, so they
  cannot go stale. Before submitting, each scenario asserts its premise still
  holds — sequence gap ≠ 1, underfunded payments exceed the stored balances,
  chk-4's destination exists without a CHKT trustline, chk-5's destination is
  absent, chk-6's maxTime precedes the latest close, clean scenarios are
  affordable, and the expected finding actually fired (or none fired for clean
  scenarios) — and the run stops with a clear message when one does not. The
  header comment now says keys are cached and reused across runs, so balances
  reflect earlier runs.

### Added

- `test/evidence.test.ts`: offline replay of `evidence/check-run.json` now
  decodes every record's stored rpcLog ledger entries (account sequence,
  native balance, trustline balances) and checks that every number the
  description mentions matches that stored state: payment amounts equal the
  envelope's operation amounts, stated balances equal the stored trustline or
  spendable balances, the sequence gap matches the stored account sequence, and
  chk-6's maxTime timestamp matches the stored close time − 60. A separate
  premise test re-checks the underfunding and destination-existence premises
  against the stored entries. Test count: 310 → 319; counts in
  `docs/claims-audit.md`, `docs/walkthrough.md` and `docs/testing.md` updated
  to match. `src/check.ts` now exports its account/trustline ledger-key
  builders and base-reserve constant so the live script and the tests derive
  state with the same code the checker uses.

## 2026-12-21 — record submission rejections as REJECTED_AT_SUBMISSION

### Fixed

- `scripts/live/run-check.ts`: when `sendTransaction` returns `ERROR` with an
  `errorResultXdr` (the network refuses the transaction outright), the record
  was labelled `TIMEOUT` after polling `getTransaction` to the deadline, and
  the note said the network "confirmed the failure". Those transactions never
  reach a ledger. The script now decodes the stored `errorResultXdr` with
  `decodeResultXdr`, records the network status `REJECTED_AT_SUBMISSION` plus
  the decoded result code in a new `networkResponse.errorResultCode` field,
  skips the pointless `getTransaction` polling, and words the prediction reason
  as "network rejected the transaction at submission (<code>)".

- `evidence/check-run.json`: chk-1 and chk-6 updated in place from their stored
  `errorResultXdr` (no new network run): chk-1 decodes to `txBadSeq`, chk-6 to
  `txTooLate`; both now carry `REJECTED_AT_SUBMISSION`, the decoded
  `errorResultCode`, and the corrected prediction reason. No other record, hash,
  ledger, finding or rpcLog entry was touched.

- `docs/check-run.md`: chk-1 and chk-6 rows and scenario sections now show
  `REJECTED_AT_SUBMISSION (txBadSeq)` / `REJECTED_AT_SUBMISSION (txTooLate)`
  instead of `TIMEOUT`, with notes saying the network rejected the transaction
  at submission. The generator in `run-check.ts` produces exactly this wording,
  and a header line explains what `REJECTED_AT_SUBMISSION` means.

### Added

- `test/evidence.test.ts`: offline replay now also verifies the submission
  rejections — every `REJECTED_AT_SUBMISSION` record must store an
  `errorResultXdr` with no ledger and no `resultXdr`, `decodeResultXdr` on that
  XDR must yield the stored `errorResultCode` (txBadSeq for chk-1, txTooLate
  for chk-6), and the prediction reason must name the decoded code. Test count:
  304 → 310; counts in `docs/claims-audit.md`, `docs/walkthrough.md` and
  `docs/testing.md` updated to match.

## 2026-12-21 — finish check and polish

### Fixed

- `docs/testnet-run.md` table: record 1d still showed the old faucet hash
  (`2857294b68e3860b1cfc`). The corresponding `evidence/run.json` record already
  had `txHash: null`; the markdown table now says "no hash stored (faucet tx)"
  to match.

- `evidence/check-run.json` rpcLog entries for `getLatestLedger` previously
  stored `headerXdr` and `metadataXdr` fields, which are large XDR blobs that
  produce false-positive matches for the secret-key scan regex. Those fields are
  now stripped before storage. The stripped `closeTime` and `sequence` fields
  are sufficient for the offline replay. The existing evidence was cleaned
  retroactively; `run-check.ts` now strips them on every new run.

### Added

- `test/evidence.test.ts` — offline replay of `evidence/check-run.json`:
  18 new tests (hash re-derivation for all 8 records, `checkEnvelope` re-run
  from stored rpcLog with findings comparison, secret-key scan, all-predictions-
  are-right check). Test count: 286 → 304.

- `docs/walkthrough.md` — five-minute try-it using `examples/` and stored
  evidence only. Every command output is real output from the built CLI on this
  commit.

- `README.md`:
  - Replaced `<repository-url>` placeholder with the real clone URL
    (`https://github.com/eogenyi23-creator/txexplain`).
  - Added `checkEnvelope` to the library API example.
  - Added links to `docs/checks.md`, `docs/check-run.md`, `docs/how-it-works.md`,
    and `docs/walkthrough.md`.

- `docs/claims-audit.md`: 11 new rows (55–65) for new statements introduced in
  this commit. Test count updated to 304.

- `docs/testing.md`: updated check.test.ts and evidence.test.ts descriptions to
  reflect the severity table test and the check-run.json replay suite.

## 2026-12-21 — fix broken main: check module type errors and test failures

### Fixed

Type errors introduced when `src/check.ts` was added in `f6b2ff0`:

- **`src/check.ts` — `xdr.LedgerKey.account` call** (TS2322, was line 105):
  `xdr.LedgerKey.account({ accountId: xdr.PublicKey.publicKeyTypeEd25519(...) })`
  passed the `PublicKey` value directly where `@stellar/stellar-sdk` 13.3.0
  expects an `xdr.LedgerKeyAccount` object. Fixed by extracting a `publicKeyXdr`
  helper and calling `xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId:
  publicKeyXdr(address) }))`. Same pattern applied to the trustline key builder
  with `xdr.LedgerKeyTrustLine`. The trustline key builder in the original also
  returned an empty string as a stub; replaced with a correct implementation.

- **`src/check.ts` — `op.destination` typed `unknown`** (TS2322, was lines 239 and 301):
  Operations were cast through `any` / `unknown` so `op.destination` was
  untyped. Replaced the cast-based loop with a `normaliseOperation` function
  that accepts `Operation` from the SDK and uses `if (op.type === "payment")` /
  `if (op.type === "createAccount")` guards; inside each branch the SDK narrows
  the type and `destination` is `string`. No `any`, no `@ts-ignore`.

- **`src/check.ts` — `stroopsFromDecimalString` passed `string | undefined`**
  (TS2345, was line 206): The original code read `op.amount` without narrowing,
  yielding `string | undefined`. Fixed by narrowing inside the type-guarded
  branch where `op.amount` is `string`.

- **`src/cli.ts` — `CheckResult` and `decodeResultXdr`**: The original imported
  `CheckResult` from `./types.js`; `CheckResult` was added to `types.ts` as a
  partial duplicate of the definition in `check.ts`. Fixed by removing
  `CheckResult`, `CheckFinding`, and `CheckOptions` from `types.ts` and
  importing them from `check.ts` wherever they are needed. `decodeResultXdr`
  was used via a dynamic `await import(...)` in a code path that is not async;
  fixed by importing it statically from `./explain-failure.js` alongside
  `explainFailure`.

- **`src/index.ts` — duplicate exports**: `CheckResult`, `CheckFinding`,
  `CheckOptions` were exported from both `./types.js` and `./check.js`, causing
  TS2300. Fixed by exporting them from `./check.js` only.

- **`test/check.test.ts`**: Added a full offline test suite (43 cases) covering
  every finding code, clean-transaction baselines, fee-bump wrappers, and four
  stored real-evidence envelopes. The suite uses a mock `rpcCallOverride` and
  never contacts the network.

Test counts: 232 pass before this change (no check tests existed on main);
275 pass after (43 new check tests, all passing). 0 fail before; 0 fail after.

## 2026-12-16 — real testnet evidence

### Added

- Live testnet run (`npm run live`): all 11 scenarios (successes and failures)
  sent to the real Stellar testnet and recorded in `evidence/run.json` with
  full before/after explanations, raw RPC responses, and `matches_reality: "yes"`
  for every record.
- `evidence/simulations/` holds the trimmed raw `simulateTransaction` responses
  for the three contract-call scenarios.
- `test/evidence.test.ts`: offline replay suite — required-field checks,
  secret-key scan, SDK-computed hash verification, `explainEnvelope` replay,
  `decodeResultXdr` replay, and `previewInvoke` against three real testnet
  fixtures. 69 new tests (232 total).
- Three real testnet simulation fixtures in `test/fixtures/`:
  `real-testnet-success-with-auth.json`, `real-testnet-error.json`,
  `real-testnet-success-no-auth.json`.
- `npm run verify-evidence`: re-checks stored hashes against live RPC and
  Horizon; reports `ok`, `partially available`, or `not found` per record.
- `docs/testnet-run.md`: full table of hashes, explorer links, exact commands,
  and an honest "what did not match" section.
- `docs/live-notes.md`: network observations — RPC field names, minimum balance
  behaviour, auth entry placement, simulation response shapes, fees and timing.

### Fixed (discovered by running against real network)

- `scripts/live/rpc-live.ts` `getSequence`: `getLedgerEntries` returns the
  account XDR under the field name `xdr`, not `data`; both are now accepted.
- `scripts/live/rpc-live.ts` `getSequence`: `AccountEntry.seqNum()` not
  `.seq()`.
- `scripts/live/run-live.ts` contract-call auth: `Contract.call()` returns a
  raw XDR `ChildStruct`; auth must be placed at
  `op._attributes.body.value()._attributes.auth`, not at the top level of
  the returned struct.
- Drain loop for scenario 11: draining to the Stellar minimum balance (~1 XLM)
  produced `txInsufficientBalance` pre-flight rejections instead of on-ledger
  contract failures; target now ~1.5 XLM so the preflight passes but the SAC
  rejects the transfer on-ledger.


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
