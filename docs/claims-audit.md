# Claims audit

Each row is a factual claim made in the README or docs, with the file and evidence.

| # | Claim | File | Evidence |
|---|-------|------|----------|
| 1 | `explainEnvelope` covers all listed operation types | README.md | `test/explain-envelope.test.ts` — one test per op kind, all pass |
| 2 | Every risk flag has a trigger test and a non-trigger test | docs/risk-flags.md | `test/explain-envelope.test.ts` describe block "risk flags" — 20 tests |
| 3 | Unknown operation types produce `kind: "unsupported"` and never crash | README.md | `src/explain-envelope.ts` default case in switch; robustness tests in `test/explain-envelope.test.ts` |
| 4 | 110 offline tests in Part 1 | README.md | `npm test` output: 122 tests pass (110 original + 12 golden) |
| 5 | Unknown error codes return "no explanation known" | README.md | `test/explain-failure.test.ts` — "returns 'no explanation known' for unknown code" |
| 6 | `previewInvoke` uses raw JSON-RPC fetch, not the SDK RPC client | README.md | `src/rpc.ts` — uses `fetch` directly; `src/preview-invoke.ts` calls `rpcFn` |
| 7 | `explainFailure` with a hash never calls the SDK's `server.getTransaction` | README.md | `src/explain-failure.ts` — calls `rpcFn(url, "getTransaction", ...)` raw; no `Server` import |
| 8 | `npm run demo` prints an explanation without a network call | README.md | `src/demo.ts` — builds transaction in-process; `npm run demo` output verified locally |
| 9 | `docs/error-codes.md` is generated from the same data the code uses | docs/error-codes.md | `scripts/gen-error-docs.ts` imports `TX_CODES` and `OP_CODES` from `src/error-codes.ts`; CI checks staleness |
| 10 | Golden files match computed output | test/fixtures/golden/ | `test/golden.test.ts` — 12 golden tests pass |
| 11 | No live testnet evidence in Part 1 | README.md | All tests are offline; no RPC URLs in test code except injected fake |
| 12 | The web page does not exist yet | README.md | No `index.html` or web build in the repo |
