# Changelog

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
