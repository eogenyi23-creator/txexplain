# Roadmap

This lists next steps and known limits. Items are marked **planned** when they are likely to be worked on and **possible** when they are worth considering but not yet prioritised. Nothing here is committed.

---

## Known limits

- `check` covers only `payment` and `createAccount` operations. Every other operation kind produces a `CHECK_INCOMPLETE` finding rather than an assessment.
- `check` does not simulate state changes from earlier operations in a multi-operation transaction. Each operation is evaluated against the ledger snapshot taken before any of them was applied.
- `check` does not read trustline selling liabilities, buying liabilities, open offers, or the trustline limit separately. Only the trustline balance is compared with the payment amount.
- `check` does not cover Soroban contract invocations or fee-bump wrapper semantics.
- The `preview` command requires a live RPC endpoint and cannot run offline.
- No browser interface. The tool is a Node.js CLI and library only.
- The package is not published to npm. It must be built from source.

---

## Planned

- Extend `check` to cover `changeTrust` (would the trustline exceed the limit?), `manageSellOffer`, and `pathPayment` operations.
- Add a `--base-fee` flag to the `check` CLI command so users can pass a current base fee from a network fee stats endpoint.
- Document the `rpcCallOverride` hook so library users can substitute their own transport.

## Possible

- A simple HTML/CSS page that accepts a transaction envelope and runs `explainEnvelope` in the browser via a bundled build.
- Multi-operation simulation: take account state after each operation and feed it into the next check.
- A `--watch` mode that reads XDR from stdin and re-explains on each new line.
