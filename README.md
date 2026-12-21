# txexplain

A TypeScript library, command-line tool and offline browser page that explain Stellar transactions in plain English.

## What it does

Three real runs, copied from this repository's recorded output (`npm run examples` regenerates them; the full transcripts are in [docs/examples.md](docs/examples.md)):

**1. Explain an envelope before signing** — `node dist/src/cli.js tx "$(cat examples/payment.xdr)" --network testnet` prints:

```
Transaction
  Network    : Test SDF Network ; September 2015
  Source     : GDUC…VOI5
  Fee        : 100 stroops
  Memo       : none
  Valid from : no start limit
  Valid to   : 2033-05-18T03:33:20.000Z

Operations (1):
  1. Pay 10 XLM to GDV4…Q5AU.
```

**2. Flag a risky account change** — `node dist/src/cli.js tx "$(cat examples/set-options.xdr)" --network testnet` prints the same header plus:

```
Operations (1):
  1. Set options: set master weight to 1; set low threshold to 1; set medium threshold to 2; set high threshold to 3; add/update signer GACK…V6GG with weight 2.

Risk flags:
  [DANGER] [SET_SIGNER_OR_THRESHOLD] This operation changes signers, master weight, or signing thresholds — it alters who controls the account.
```

**3. Explain a failed transaction from its result XDR** — `node dist/src/cli.js result "$(cat examples/failed-payment-result.xdr)"` prints:

```
Transaction result
  Code    : txFailed
  What    : One or more operations failed.
  Try     : Check each operation result below for the specific cause.

Operation results:
  1. [paymentUnderfunded] The source account does not have enough of the asset to send.
     Try: Top up the balance or reduce the payment amount.
```

## Who it is for

- A wallet developer who wants plain-English operation sentences and risk flags to show next to a signing prompt.
- Someone holding a base64 envelope (from a wallet export, a support ticket or a block explorer) who wants to know what it does without reading XDR.
- A developer debugging a failed testnet submission who has a result XDR or a transaction hash and wants the error code explained.

## Quick start

```
git clone https://github.com/eogenyi23-creator/txexplain
cd txexplain
npm ci
npm run try
```

`npm run try` builds if needed and prints one explanation and one evidence-hash recomputation; it makes no network call. Each of these four commands was run on a clean clone of this branch before this README was written.

## Using it

### Command line

After `npm run build`, the tool is `node dist/src/cli.js <command>` (also `txexplain` after `npm link`). Commands and exit codes are documented in [docs/cli.md](docs/cli.md).

- `tx` — explain an envelope, offline:

  ```
  node dist/src/cli.js tx "$(cat examples/contract-call.xdr)" --network testnet
  ```

- `result` — explain a transaction result XDR, offline:

  ```
  node dist/src/cli.js result "$(cat examples/failed-payment-result.xdr)"
  ```

- `preview` — simulate a contract invocation; needs an RPC URL:

  ```
  node dist/src/cli.js preview "$(cat examples/contract-call.xdr)" --rpc https://soroban-testnet.stellar.org --network testnet
  ```

- `check` — read ledger state and flag likely pre-send problems; needs an RPC URL:

  ```
  node dist/src/cli.js check "$(cat examples/payment.xdr)" --rpc https://soroban-testnet.stellar.org --network testnet
  ```

- `hash` — look up a submitted transaction and explain its outcome; needs an RPC URL and the transaction still being in the RPC's history:

  ```
  node dist/src/cli.js hash caa3cb640713d0abe0023eb34ff0c4982a21487d09e45a9174f80ffdbf681828 --rpc https://soroban-testnet.stellar.org
  ```

Recorded offline transcripts for `tx` and `result` (five envelopes in total) are in [docs/examples.md](docs/examples.md).

### Library API

The README's TypeScript examples are compiled by `npm run check:readme-examples` on every run of that script; the block below is the one it checks:

```typescript
import { explainEnvelope, explainFailure } from "txexplain";
import { Networks } from "@stellar/stellar-sdk";
import { readFileSync } from "node:fs";

async function main(): Promise<void> {
  const xdr = readFileSync("examples/payment.xdr", "utf8").trim();

  // Explain an envelope — synchronous, no network call
  const explained = explainEnvelope(xdr, { networkPassphrase: Networks.TESTNET });
  const operations = "operations" in explained
    ? explained.operations
    : explained.inner.operations;
  for (const op of operations) {
    console.log(op.sentence);
  }

  // Explain a failure from a stored result XDR — also no network call
  const resultXdr = readFileSync("examples/failed-payment-result.xdr", "utf8").trim();
  const failure = await explainFailure({ resultXdr }, {});
  console.log(failure.state === "explained" ? failure.transactionCode.code : failure.status);
}

void main();
```

`previewInvoke` and `checkEnvelope` are exported from the same entry point; their options are documented in [docs/cli.md](docs/cli.md) and [docs/checks.md](docs/checks.md).

### Browser page

`npm run web:build` bundles the page into `web/dist/index.html` plus one JavaScript file. Open `web/dist/index.html` directly in a browser, paste a base64 envelope, press Explain, and read the same sentences, risk flags and transaction hash that `tx` prints. The page explains the envelope only — it does not check live account state and does not simulate contract calls — and it loads no external script, font or request. See [docs/web.md](docs/web.md).

## Real testnet evidence

The tool has been run against the real Stellar testnet. `evidence/run.json` holds 19 records and `evidence/check-run.json` holds 8; every record is listed below with its scenario, ledger and transaction hash. Explorer links point at the testnet explorer page for that transaction. The public RPC keeps only recent history and the testnet is occasionally reset, so an explorer link may stop resolving; the stored envelopes, results and raw responses still replay offline through `npm test`, and `npm run verify-evidence` re-checks the hashes against a live RPC (network required).

### evidence/run.json (19 records)

| Record | Scenario | Ledger | Transaction hash | Outcome |
|--------|----------|--------|------------------|---------|
| 1a | Fund account A from the faucet | — | no hash | already funded; no faucet call made |
| 1b | Fund account B from the faucet | — | no hash | already funded; no faucet call made |
| 1c | Fund issuer account I from the faucet | — | no hash | already funded; no faucet call made |
| 1d | Fund throwaway account C from the faucet | — | no hash | faucet HTTP 200 |
| 1e | Fund account D (no trustlines) from the faucet | — | no hash | already funded; no faucet call made |
| 2 | Payment of 1.5 XLM from A to B | 6281186 | [caa3cb64…](https://stellar.expert/explorer/testnet/tx/caa3cb640713d0abe0023eb34ff0c4982a21487d09e45a9174f80ffdbf681828) | SUCCESS |
| 3a | Create trustline on B for the LIVE asset issued by I | 6281187 | [0993b3cc…](https://stellar.expert/explorer/testnet/tx/0993b3cca7078e6be336682fd6fc4201e1fb6f073bf197f4fd096130b1ada944) | SUCCESS |
| 3b | Issuer I pays 25 LIVE to B | 6281188 | [77ea11f4…](https://stellar.expert/explorer/testnet/tx/77ea11f43bdf2d0f849c425a088c96c39f753804d326f50dc001ff993ffc0655) | SUCCESS |
| 3c | B pays 10 LIVE back to issuer I | 6281189 | [f3d17ce0…](https://stellar.expert/explorer/testnet/tx/f3d17ce07729ddeaeb0cf2358d792f8833b8bc1837c6da1dbd0404664ba09ab6) | SUCCESS |
| 4a | setOptions on C adding a signer | 6281190 | [46258bfe…](https://stellar.expert/explorer/testnet/tx/46258bfeffb0d719f6383a169172b56255f725d3217992e17650f699bcb7abf0) | SUCCESS |
| 4b | setOptions on C removing that signer | 6281191 | [288eec51…](https://stellar.expert/explorer/testnet/tx/288eec51603c80d364e4bb662b3be2ec6977bc852d7de32e8dd086011a4ad74e) | SUCCESS |
| 4c | Account merge of C into A | 6281192 | [83d9be05…](https://stellar.expert/explorer/testnet/tx/83d9be050ff40b518854be8847a587be07179ccd99ff67592f64ff5ab5569555) | SUCCESS |
| 5 | Contract call: SAC XLM transfer from A to B | 6281193 | [d396bd32…](https://stellar.expert/explorer/testnet/tx/d396bd32a3480a2bf81886cd062b47ac878d0668252806323928bd99e1011017) | SUCCESS |
| 6 | Payment with a deliberately wrong sequence | — | [18aa5779…](https://stellar.expert/explorer/testnet/tx/18aa577941594a41f69caa7d1687a7df72337e54c955c9c2df2856f406cdba45) | txBadSeq at submission |
| 7 | Payment far larger than A's balance | 6281194 | [2cabe320…](https://stellar.expert/explorer/testnet/tx/2cabe320d453a114e67cd8bbee60c7d9ec1bf7c9cb1472dbbdf113851800126d) | FAILED |
| 8 | LIVE payment to D, which has no trustline | 6281195 | [974d53ee…](https://stellar.expert/explorer/testnet/tx/974d53ee7b7ae26ca1a4b37ce05cb2cf577a2e92c2aacbdfa56118fe7b8a4ff1) | FAILED |
| 9 | Payment whose maxTime is already in the past | — | [986c868e…](https://stellar.expert/explorer/testnet/tx/986c868ed05d1673490b0c734d4eb51cedff897a35f11d24e3d3d8889eb336c6) | txTooLate at submission |
| 10 | Contract simulation failure (over-spend) | — | no hash | rejected at simulation |
| 11 | On-ledger contract failure (SAC reserve check) | 6281199 | [8a34130a…](https://stellar.expert/explorer/testnet/tx/8a34130a17552df382b56700862efb82ac01cc64895eb098b0f7c53451c5f411) | FAILED |

### evidence/check-run.json (8 records)

| Record | Scenario | Ledger | Transaction hash | Outcome |
|--------|----------|--------|------------------|---------|
| chk-1 | Bad sequence (currentSeq + 5) | — | [5fba1849…](https://stellar.expert/explorer/testnet/tx/5fba18497ebe9110057bf1e2f7804f9bbb15f5523b77bc3d304b31b76d350531) | REJECTED_AT_SUBMISSION (txBadSeq) |
| chk-2 | Native payment above spendable balance | 6360046 | [5a0def9f…](https://stellar.expert/explorer/testnet/tx/5a0def9f028808d564ef8b1167b9a03a91ef009f0c2dfe3aee91fbcaef69b045) | FAILED |
| chk-3 | Asset payment above trustline balance | 6360048 | [9b42bf51…](https://stellar.expert/explorer/testnet/tx/9b42bf51ea0dd46c450a973691d798520d3ffe85a7b1328e2722c71ee917a263) | FAILED |
| chk-4 | Payment to a destination without the asset trustline | 6360053 | [10f7d01a…](https://stellar.expert/explorer/testnet/tx/10f7d01a802504f58b5e4d55a73bef0c3b37fd1073da5507e4f083b4113bbf2d) | FAILED |
| chk-5 | Payment to a destination that does not exist | 6360055 | [f4a25cb1…](https://stellar.expert/explorer/testnet/tx/f4a25cb1471d454a3c89df201b080591702fef37b7c5e073fb413479c44a4d72) | FAILED |
| chk-6 | Expired maxTime | — | [e17ee1ac…](https://stellar.expert/explorer/testnet/tx/e17ee1ace1e903ca116833b898627cd4c21e5bef661a58155e6e7fe026eb82da) | REJECTED_AT_SUBMISSION (txTooLate) |
| chk-7 | Clean XLM payment | 6360069 | [f90fa87c…](https://stellar.expert/explorer/testnet/tx/f90fa87cadbcb8844f534621ee4f32802cd61dc5e04b4e306e4f882bcab7f4fe) | SUCCESS |
| chk-8 | Clean CHKT asset payment | 6360071 | [3e4b4e1b…](https://stellar.expert/explorer/testnet/tx/3e4b4e1b5e9d539979ca9521d79e5e59256822feef9f78b0826933d1cec7119f) | SUCCESS |

Full detail for the check run, including every finding and the decoded rejection codes, is in [docs/check-run.md](docs/check-run.md); the transaction run is documented in [docs/testnet-run.md](docs/testnet-run.md).

## What is unfinished, limited or not covered

- Nothing here has been audited for use with real funds. Treat every explanation and flag as a reading aid, not as a security review.
- `check` covers only `payment` and `createAccount` operations; every other operation kind yields a `CHECK_INCOMPLETE` finding rather than an assessment.
- Multi-operation transactions are not simulated: each operation is checked against the ledger snapshot taken before any operation is applied, and earlier operations' effects are ignored.
- `check` does not read trustline selling liabilities, buying liabilities, open offers or the trustline limit; only the trustline balance is compared with the payment amount.
- `check` does not cover Soroban contract invocations or fee-bump wrapper semantics.
- `preview` needs a live RPC endpoint and cannot run offline.
- The browser page explains the envelope only; it performs no ledger-state check and no contract simulation.
- The package is not published to npm; it must be built from source.

More planned work and possible extensions are listed in [ROADMAP.md](ROADMAP.md); the per-finding blind spots are listed in [docs/checks.md](docs/checks.md).

## How it was built and tested

- `npm test` runs 330 tests across nine test files, all offline: operation sentences for every supported operation kind, every risk flag with a trigger and a non-trigger test, every documented transaction and operation error code, contract errors decoded from diagnostic-event XDR, preview behaviour against fake RPC responses, the pre-send check against a fake RPC, CLI exit codes, full offline replay of both evidence files, the browser page against jsdom, and the try-it script.
- Golden tests compare twelve stored snapshots against freshly built fixture transactions, and fail if any fixture's XDR or explained output is not byte-for-byte reproducible across builds.
- Evidence tests re-derive every stored transaction hash from its signed envelope, re-run `checkEnvelope` from the stored raw RPC logs, decode every stored rejection XDR, and check every number mentioned in a scenario description against the stored ledger state.
- Browser tests load the built page in jsdom, drive it like a user, and require its explanation text to equal the recorded CLI output for the same envelopes.
- Every factual claim in this README and in `docs/` is listed with its proof in [docs/claims-audit.md](docs/claims-audit.md). The final commit-by-commit audit of this branch is in [docs/final-audit.md](docs/final-audit.md).

## Contributing, security, licence

- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md)
- Security reporting: [SECURITY.md](SECURITY.md)
- Licence: MIT — [LICENSE](LICENSE)

Changelog: [CHANGELOG.md](CHANGELOG.md). Roadmap: [ROADMAP.md](ROADMAP.md).
