# Claims audit

One row per factual statement made in the README and `docs/`. Every row names
the file that makes the claim and the test or command that proves it, as of
this commit. Test counts come from the current `npm test` run. Rows that are
not proven by a command or test say "not yet verified".

Current suite size as of this commit: **330 tests passing**
(`npm test`, output quoted in `docs/final-audit.md`), across nine test files:
`explain-envelope`, `explain-failure`, `preview-invoke`, `golden`, `cli`, `check`,
`evidence`, `web`, and `try`.

| # | Claim | Where | Evidence (as of this commit) |
|---|-------|-------|------------------------------|
| 1 | Node.js 22 or newer is required | README.md | `package.json` `engines.node = ">=22"`; CI matrix runs Node 22 and 24 (`.github/workflows/ci.yml`) |
| 2 | The package is not published to a registry | README.md | `npm view txexplain version` returns 404; README contains no install-from-registry commands |
| 3 | Build from checkout: `npm ci`, `npm run build`, then `node dist/src/cli.js ...` works | README.md | Both commands run clean in this commit's verification; `dist/src/cli.js` exists after build |
| 4 | The CLI works via `npm link` as `txexplain ...` | README.md, docs/cli.md | `bin` entry in `package.json` points at `./dist/src/cli.js`; link-run itself: not yet verified |
| 5 | `tx` explains a payment envelope and exits 0 | README.md, docs/cli.md | `test/cli.test.ts` "exits 0 and explains a payment" |
| 6 | Recorded payment example in the README is real CLI output | README.md | README block between `EXAMPLE:PAYMENT` markers equals the payment section of `docs/examples.md`; `node dist/scripts/run-examples.js --check` exits 0 |
| 7 | `examples/` holds five real XDR inputs (payment, account merge, risky account change, contract call, failed result) | README.md, docs/testing.md, docs/web.md | `ls examples/`; files regenerated deterministically by `scripts/run-examples.ts`; `node dist/scripts/run-examples.js --check` exits 0 |
| 8 | `npm run examples` writes true CLI output into `docs/examples.md` | README.md, docs/testing.md | `node dist/scripts/run-examples.js --check` exits 0 after running `npm run examples` |
| 9 | CI fails if `docs/examples.md` is stale | docs/testing.md, README.md | `.github/workflows/ci.yml` step "Check recorded CLI examples are up to date"; the script's `--check` mode diffs content and exits 1 |
| 10 | `npm run demo` runs offline and prints an explanation | README.md | `npm run demo` output captured in this commit's verification; `src/demo.ts` builds the transaction in-process |
| 11 | Demo account IDs differ between runs (random keypairs) | README.md | `src/demo.ts` calls `Keypair.random()`; two demo runs show different keys |
| 12 | Exit code 0 means success | README.md, docs/cli.md | `test/cli.test.ts` tx/result success cases assert status 0 |
| 13 | Exit code 2 for bad input / undecodable XDR | README.md, docs/cli.md | `test/cli.test.ts` "exits 2 on garbage XDR" |
| 14 | Exit code 3 for network errors | README.md, docs/cli.md | `test/cli.test.ts` "exits 3 on an unreachable RPC endpoint" |
| 15 | Exit code 4 for `PENDING` or `NOT_FOUND` | README.md, docs/cli.md | `test/cli.test.ts` hash-command cases assert status 4 for both states |
| 16 | `--json` prints `state: "not_final"` with status `PENDING`/`NOT_FOUND` for non-final lookups | README.md, docs/cli.md | `test/cli.test.ts` JSON case; `test/explain-failure.test.ts` not_final describe block |
| 17 | `--json` prints `state: "explained"` for decoded results | README.md, docs/cli.md | `test/explain-failure.test.ts` "result has state: explained" and RPC FAILED decode test |
| 18 | Unset time bounds are `null` in `--json` | README.md, docs/cli.md | `test/cli.test.ts` `--json` null assertion; `test/explain-envelope.test.ts` timeBounds block |
| 19 | Min time 0 prints "no start limit"; max time 0 prints "no expiry" | README.md (via example), docs/cli.md | `test/cli.test.ts` time-bound text cases; golden files carry `null` bounds |
| 20 | Severity labels in text output are `[INFO]`, `[WARN]`, `[DANGER]` | docs/cli.md, README example | `test/cli.test.ts` label cases for all three severities |
| 21 | Every listed operation kind gets a one-sentence explanation | README.md | `test/explain-envelope.test.ts` operations describe block — one `it` per kind |
| 22 | Every risk flag has a trigger test and a non-trigger test | docs/risk-flags.md | `test/explain-envelope.test.ts` risk-flags describe block — trigger plus non-trigger per flag |
| 23 | The `ACCOUNT_MERGE` flag test catches a mutated flag code | docs/testing.md | Mutation check executed in this commit: changing the flag code makes `npm run build && npm test` fail; restored afterwards |
| 24 | Unknown error codes fall back to "no explanation known" | docs/error-codes.md consumers | `test/explain-failure.test.ts` unknown-code test |
| 25 | Contract errors come from decoded `DiagnosticEvent` XDR, not text matching | README.md | `src/explain-failure.ts` `decodeDiagnosticEvents` uses `xdr.DiagnosticEvent.fromXDR` and `ScVal`/`ScError` accessors; tests build real event XDR |
| 26 | Every `ScError` kind (contract 3, wasm vm, auth, budget, storage, value) is extracted from topics/data | README.md | `test/explain-failure.test.ts` diagnostic-events describe block — one `it` per kind |
| 27 | A response with no diagnostic events yields no contract errors | README.md | `test/explain-failure.test.ts` empty-events case |
| 28 | An undecodable diagnostic event does not crash | README.md | `test/explain-failure.test.ts` undecodable-event case |
| 29 | Contract error numbers are reported as contract-defined without guessing | README.md, docs/cli.md | `test/explain-failure.test.ts` asserts the sentence names the contract-defined code and does not guess |
| 30 | `PENDING`/`NOT_FOUND` are returned as non-final results, not throws | README.md | `test/explain-failure.test.ts` not_final describe block |
| 31 | Simulation auth, return value, and events are read from both `results[]` and single `result` shapes, preferring `result` | README.md, docs/testing.md | `test/preview-invoke.test.ts` response-shape describe block; `test/evidence.test.ts` live-fixture tests confirm real server uses `results[]` |
| 32 | Multi-line simulator error strings still yield the contract error code | README.md | `test/preview-invoke.test.ts` multi-line error case and `parseContractError` multi-line test |
| 33 | Fee-bump wrapper results explain the inner transaction, marked as inner | README.md | `test/explain-failure.test.ts` fee-bump describe block, inner-sentence assertions |
| 34 | Inner operation failures inside fee-bump wrappers are decoded and explained | README.md | `test/explain-failure.test.ts` inner operation-results case (`paymentUnderfunded` inside `txFeeBumpInnerFailed`) |
| 35 | `previewInvoke` uses a raw JSON-RPC fetch, not the SDK RPC client | docs/testing.md | `src/rpc.ts` uses `fetch` directly; tests inject `rpcCallOverride` |
| 36 | Hash lookups call raw `getTransaction` JSON-RPC, not the SDK client | docs/testing.md | `src/explain-failure.ts` `fetchByHash` calls `rpcFn(url, "getTransaction", ...)`; fake-RPC tests drive it |
| 37 | Fixtures are deterministic across builds (fixed time-bound constants) | docs/testing.md | `test/fixtures/fixtures.ts` constants; `test/golden.test.ts` two-consecutive-builds tests for fixture XDR and result XDR |
| 38 | Golden test, update script, and `--check` compare the same serialised output | docs/testing.md | Both import `GOLDEN_CASES`/`serialise` from `test/fixtures/golden-cases.ts`; `node dist/scripts/update-golden.js --check` exits 0 twice and again after a delay |
| 39 | `docs/error-codes.md` is generated from the runtime's code tables | docs/error-codes.md | `node dist/scripts/gen-error-docs.js --check` exits 0; generator imports `TX_CODES`/`OP_CODES` from `src/error-codes.ts` |
| 40 | Golden files match computed output exactly (no stripping) | docs/testing.md | `test/golden.test.ts` compares `serialise(compute())` to file bytes; `--check` exits 0 |
| 41 | All tests run offline | docs/testing.md | Test files inject fake RPC or a loopback server (`test/cli.test.ts` binds 127.0.0.1 only); `test/evidence.test.ts` reads stored XDR and replays offline; suite passes with no external endpoint |
| 42 | Live testnet evidence exists: real transactions run, hashes recorded | README.md, docs/testnet-run.md | `evidence/run.json` contains 19 records; `test/evidence.test.ts` verifies stored hashes via SDK and replays explanations; full hash list in `docs/testnet-run.md` |
| 43 | An offline browser page exists: `web/dist/index.html` plus one local script | README.md, docs/web.md | `git ls-files \| grep -i '\.html$'` returns `web/index.template.html`; `npm run web:build` produces `web/dist/index.html` and `web/dist/index.js`; `test/web.test.ts` loads the built page in jsdom and passes all ten assertions |
| 44 | The contract-call demo uses a synthetic in-process invocation | README.md | `test/fixtures/fixtures.ts` `txInvokeContract` builds the invocation with the SDK locally |
| 45 | `npm audit` reports 2 high-severity findings in a TOML parser the pinned Stellar SDK depends on, and this project never parses TOML | README.md, SECURITY.md | `npm audit` output quoted in the PR body (as of this commit); no TOML parsing in `src/`, `test/`, or `scripts/` |
| 46 | CI runs on pushes to all branches and on pull requests | docs/testing.md | `.github/workflows/ci.yml` `on: push` (no branch filter) and `pull_request` |
| 47 | CI fails if `git status --porcelain` is non-empty after build and checks | docs/testing.md | `.github/workflows/ci.yml` final step exits 1 on any porcelain output; CI run itself: not yet verified on a push |
| 48 | CLI reads XDR from stdin when passed `-` | README.md, docs/cli.md | `echo "$(cat examples/payment.xdr)" \| node dist/src/cli.js tx -` exits 0 and prints the payment explanation; tested in this commit |
| 49 | Test counts quoted anywhere are the real current counts | README.md, docs/testing.md, CHANGELOG.md | This commit's `npm test`: 330 tests passing, quoted in `docs/final-audit.md`; earlier entries preserve counts recorded at their own date |
| 50 | The live server uses the `results[]` array shape (not `result` object) for successful simulations | docs/testnet-run.md, docs/testing.md | `evidence/simulations/5.json` and `11.json` have `results` arrays, no `result` key; asserted by `test/evidence.test.ts` fixture tests |
| 51 | Stored transaction hashes in evidence equal the SDK-computed hash of the signed envelope | docs/testnet-run.md | `test/evidence.test.ts` "stored hashes match signed XDR" suite — all 13 records with signed envelopes pass |
| 52 | No secret key appears in any evidence or simulation file | docs/testnet-run.md | `test/evidence.test.ts` secret-key scan suite — pattern `/S[A-Z2-7]{55}/` not found in any file |
| 53 | `explainEnvelope` output is stable under replay (same XDR → same output) | docs/testnet-run.md | `test/evidence.test.ts` envelope-replay suite — all 14 records with unsigned envelopes pass |
| 54 | `decodeResultXdr` output is stable under replay | docs/testnet-run.md | `test/evidence.test.ts` result-replay suite — all records with result XDR pass |
| 55 | `TIME_BOUNDS_EXPIRED` has severity "danger" in both `src/check.ts` and `docs/checks.md` | docs/checks.md, src/check.ts | `test/check.test.ts` "finding code severities match docs/checks.md table" suite — asserts every code's severity against the documented table |
| 56 | `CHECK_SEVERITY` is the single source of truth; every code in `CHECK_CODES` has an entry | src/check.ts | `test/check.test.ts` "every code in CHECK_CODES has an entry in CHECK_SEVERITY" |
| 57 | The `check` command was proved against the real Stellar testnet for all eight scenarios (six finding types and two clean transactions); every prediction was correct | docs/check-run.md | `evidence/check-run.json` stores signed envelopes, RPC logs, and network responses; `test/evidence.test.ts` replay suite re-derives hashes and re-runs `checkEnvelope` from the stored RPC log |
| 58 | No secret key appears in `evidence/check-run.json` | docs/check-run.md | `test/evidence.test.ts` "evidence/check-run.json contains no secret key patterns"; the rpcLog strips `headerXdr`/`metadataXdr` to avoid XDR false positives |
| 59 | `evidence/check-run.json` stored hashes match the SDK-recomputed hash of the signed envelope | docs/check-run.md | `test/evidence.test.ts` "check-run.json — stored hashes match signed XDR" suite |
| 60 | Offline replay of `checkEnvelope` from the stored rpcLog produces the same findings | docs/check-run.md | `test/evidence.test.ts` "check-run.json — offline checkEnvelope replay from rpcLog" suite |
| 61 | `.live-check-keys.json` is listed in `.gitignore` and is git-ignored | docs/check-run.md | `git check-ignore -v .live-check-keys.json` — quoted in PR body |
| 62 | The clone URL `https://github.com/eogenyi23-creator/txexplain` is the real repository URL | README.md | `git remote get-url origin` returns the same URL |
| 63 | `checkEnvelope` is exported in the library API | README.md | `src/index.ts` exports `checkEnvelope` and `CheckOptions`/`CheckResult`/`CheckFinding` from `./check.js` |
| 64 | `docs/walkthrough.md` command outputs are real CLI output | docs/walkthrough.md | Each command run from the built CLI on this commit; output is literal copy |
| 65 | A record with `kind: "setup"` is a valid evidence record kind; the schema test covers all three kinds | docs/testing.md | `test/evidence.test.ts` "kind values are only scenario, funding or setup" |
| 66 | Every number a `check-run.json` scenario description mentions (payment amounts, trustline and spendable balances, the sequence gap, the expired maxTime) matches the ledger state stored in that record's own rpcLog | docs/check-run.md | `test/evidence.test.ts` "descriptions match the stored rpcLog state" suite: per-record number checks plus a scenario-premise check (underfunded payments exceed the stored balances; chk-4 destination exists without a CHKT trustline; chk-5 destination absent) |
| 67 | The browser page works with no server and no network request: one HTML file plus one local script, no external font, stylesheet or request | README.md, docs/web.md | `test/web.test.ts` "no external resources or requests" suite (script/src assertions, fetch and `XMLHttpRequest.send` throwing guards, sole core-js `.open()` probe asserted); syscall-level offline run recorded in `docs/final-audit.md` |
| 68 | The browser page shows the same explanation text the CLI prints for the three example envelopes | README.md, docs/web.md | `test/web.test.ts` examples suite compares page text with the recorded CLI output in `docs/examples.md` |
| 69 | `npm run try` runs with no arguments and no network, prints one explanation and one matching evidence-hash recomputation, and exits 0 | README.md, docs/demo-script.md | `test/try.test.ts`; run repeated under the offline guard and strace in `docs/final-audit.md` |
| 70 | The TypeScript example in the README compiles | README.md | `npm run check:readme-examples` compiles every README ```typescript block that imports from `txexplain` with the project's strict options |
| 71 | `web/src/generated/examples.ts` is regenerated from `examples/` and CI fails when it is stale | docs/web.md | `node dist/scripts/web-build.js --check` (CI step "Check web example data is up to date") compares the committed module byte-for-byte with what `examples/` produces |
| 72 | `evidence/run.json` holds 19 records and `evidence/check-run.json` holds 8; the README tables list every one with ledger and hash | README.md | Record counts recounted from the JSON files in `docs/final-audit.md`; hash re-derivation for every stored hash asserted by `test/evidence.test.ts` hash suites |
| 73 | `package.json` declares name, version, description, license, repository URL, bugs URL and keywords, and the published file list contains no secret | docs/final-audit.md | `npm pkg get name version description license repository bugs keywords`; `npm pack --dry-run` output quoted in `docs/final-audit.md` |
| 74 | The four Quick start commands were run on a clean clone of this branch | README.md | Clean-clone run recorded step by step in `docs/final-audit.md` (audit item a) |
