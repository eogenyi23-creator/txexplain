# Testnet run

**Date:** 2026-12-16  
**Network:** Stellar Testnet (`Test SDF Network ; September 2015`)  
**RPC:** `https://soroban-testnet.stellar.org`  
**Faucet:** `https://friendbot.stellar.org`

---

## Exact commands

```
# build
npm ci
npm run build

# run against testnet (network required, never in CI)
npm run live

# replay offline
npm test

# re-check hashes against live RPC and Horizon (network required)
npm run verify-evidence
```

---

## Results table

| ID | Description | Hash (first 20 chars) | Ledger | Outcome | Matches? |
|----|-------------|----------------------|--------|---------|----------|
| 1a | Fund A from faucet | no hash (already funded) | — | already funded | yes |
| 1b | Fund B from faucet | no hash (already funded) | — | already funded | yes |
| 1c | Fund I from faucet | no hash (already funded) | — | already funded | yes |
| 1d | Fund C from faucet | no hash stored (faucet tx) | — | faucet HTTP 200 | yes |
| 1e | Fund D from faucet | no hash (already funded) | — | already funded | yes |
| 2  | XLM payment A→B (1.5 XLM) | caa3cb640713d0abe002 | 6281186 | SUCCESS | yes |
| 3a | Trustline B for LIVE/I | 0993b3cca7078e6be336 | 6281187 | SUCCESS | yes |
| 3b | Issuer I pays 25 LIVE to B | 77ea11f43bdf2d0f849c | 6281188 | SUCCESS | yes |
| 3c | B pays 10 LIVE back to I | f3d17ce07729ddeaeb0c | 6281189 | SUCCESS | yes |
| 4a | setOptions C adds signer | 46258bfeffb0d719f638 | 6281190 | SUCCESS | yes |
| 4b | setOptions C removes signer | 288eec51603c80d364e4 | 6281191 | SUCCESS | yes |
| 4c | Account merge C→A | 83d9be050ff40b518854 | 6281192 | SUCCESS | yes |
| 5  | SAC transfer A→B (preview + submit) | d396bd32a3480a2bf818 | 6281193 | SUCCESS | yes |
| 6  | Bad sequence (rejected) | 18aa577941594a41f69c | no ledger | rejected (txBadSeq) | yes |
| 7  | Overpayment (underfunded) | 2cabe320d453a114e67c | 6281194 | FAILED (paymentUnderfunded) | yes |
| 8  | No-trustline payment | 974d53ee7b7ae26ca1a4 | 6281195 | FAILED (paymentNoTrust) | yes |
| 9  | Expired maxTime (rejected) | 986c868ed05d1673490b | no ledger | rejected (txTooLate) | yes |
| 10 | SAC simulation failure | no hash | no ledger | rejected at simulation | yes |
| 11 | SAC on-ledger failure | 8a34130a17552df382b5 | 6281199 | FAILED (invokeHostFunctionTrapped) | yes |

Explorer links (testnet):

- [2 — XLM payment](https://stellar.expert/explorer/testnet/tx/caa3cb640713d0abe0023eb34ff0c4982a21487d09e45a9174f80ffdbf681828)
- [3a — trustline](https://stellar.expert/explorer/testnet/tx/0993b3cca7078e6be336682fd6fc4201e1fb6f073bf197f4fd096130b1ada944)
- [3b — issuer pays](https://stellar.expert/explorer/testnet/tx/77ea11f43bdf2d0f849c425a088c96c39f753804d326f50dc001ff993ffc0655)
- [3c — pays back](https://stellar.expert/explorer/testnet/tx/f3d17ce07729ddeaeb0cf2358d792f8833b8bc1837c6da1dbd0404664ba09ab6)
- [4a — set signer](https://stellar.expert/explorer/testnet/tx/46258bfeffb0d719f6383a169172b56255f725d3217992e17650f699bcb7abf0)
- [4b — remove signer](https://stellar.expert/explorer/testnet/tx/288eec51603c80d364e4bb662b3be2ec6977bc852d7de32e8dd086011a4ad74e)
- [4c — account merge](https://stellar.expert/explorer/testnet/tx/83d9be050ff40b518854be8847a587be07179ccd99ff67592f64ff5ab5569555)
- [5 — SAC transfer](https://stellar.expert/explorer/testnet/tx/d396bd32a3480a2bf81886cd062b47ac878d0668252806323928bd99e1011017)
- [7 — underfunded](https://stellar.expert/explorer/testnet/tx/2cabe320d453a114e67cd8bbee60c7d9ec1bf7c9cb1472dbbdf113851800126d)
- [8 — no trustline](https://stellar.expert/explorer/testnet/tx/974d53ee7b7ae26ca1a4b37ce05cb2cf577a2e92c2aacbdfa56118fe7b8a4ff1)
- [11 — SAC on-ledger failure](https://stellar.expert/explorer/testnet/tx/8a34130a17552df382b56700862efb82ac01cc64895eb098b0f7c53451c5f411)

---

## Simulation response shape

The live testnet RPC server (`soroban-testnet.stellar.org`) returned the **`results[]` array shape** for all successful simulations (not the `result` object shape). The `previewInvoke` function accepts both; it prefers `result` when both are present and falls back to `results[0]`. This was confirmed by inspecting `evidence/simulations/5.json` and `evidence/simulations/11.json`.

The error response (simulation failure, scenario 10) returned only `error` (a string) and `events` — no `results` or `result` field. The existing `parseContractError` function correctly extracts the error code from this string.

---

## What did not match

All 19 records have `matches_reality: "yes"`. Two scenarios produced unexpected outcomes during development that led to code fixes (see below).

For scenarios 6 to 9 and 11, the "before" explanation describes the transaction correctly but cannot know it will fail, because the envelope alone does not contain account state — balance, sequence number, and trustline entries are not embedded in the XDR. The failure is explained after the fact from the result XDR. The `check` command (documented in [`docs/checks.md`](checks.md)) covers the cases that can be detected from account state before submission: bad sequence, insufficient balance, missing trustline, missing destination, and expired time bounds.

Scenario 11 depends on a series of setup payments that drained the source account A from its funded balance down to ~1.5 XLM. Those drain transactions sit between the ledgers of scenarios 8 and 11 and are not recorded in the original evidence run. A future run of the script will record each drain payment as a record with `kind: "setup"` so the gap in the ledger sequence is accounted for.

---

## What surprised us on the real network (and what changed)

### 1. `getLedgerEntries` returns `xdr`, not `data`

The Stellar RPC spec uses the field name `xdr` for the ledger entry payload, but the initial code looked for `data`. This caused `getSequence` to throw "no account entry" for all accounts and then `fundViaFaucet` to be called on already-funded accounts, returning a 400 error.

**Fix:** `rpc-live.ts` now accepts both `xdr` and `data` field names:
```ts
const entryXdr = entry?.xdr ?? entry?.data;
```

### 2. SAC auth entry must be set via the XDR object's internal attribute path

`Contract.call()` returns a raw XDR `ChildStruct`, not a decoded SDK operation. Setting `.auth` on the top level of that struct had no effect — the auth list that matters is inside `_attributes.body.value()._attributes.auth`. When auth was set at the wrong level, the submitted transaction carried an empty auth list and the SAC rejected it with "Unauthorized function call for address …" (Auth error code 6).

**Fix:** `run-live.ts` now sets auth via the correct internal path, with a fallback:
```ts
opAsAny._attributes.body.value()._attributes.auth = authEntries;
```

### 3. Minimum balance prevents draining below 1 XLM

Scenario 11 required draining account A below the amount needed for the contract transfer. The Stellar minimum balance for a plain account is 1 XLM (2 × 0.5 XLM base reserve). An attempt to drain A below this caused the drain loop to stall (each transaction only paid the fee and sent 0 effective XLM) and eventually produced `txInsufficientBalance` pre-flight rejections instead of on-ledger contract failures.

**Fix:** Drain A to ~1.5 XLM. With that balance, the preflight check passes (1.5 > fee + min_reserve = ~1.05 XLM) but the SAC transfer of 0.5 XLM would leave ~0.95 XLM — below the 1.0 XLM minimum reserve — so the contract rejects the transfer on the ledger with error code 10 (`invokeHostFunctionTrapped`).

### 4. The `seq` method on AccountEntry is `seqNum`, not `seq`

The TypeScript SDK's `xdr.AccountEntry` exposes the sequence number as `seqNum()`, not `seq()`. The initial code used `seq()`, which TypeScript flagged and the build failed.

**Fix:** Renamed to `seqNum()`.

### 5. Fees

The SAC `transfer` base fee was set to `300000` stroops (0.03 XLM). The `minResourceFee` returned by the testnet was 12,602 stroops (~0.00126 XLM) for scenario 5. Total fee was approximately 0.031 XLM — consistent with what the preview predicted.

### 6. Timing

The testnet produced a final status (SUCCESS or FAILED) within 2–6 seconds of submission in every case. The 60-second deadline was never reached. Each ledger closes approximately every 5 seconds.

---

## Offline replay

```
npm test
```

`test/evidence.test.ts` loads `evidence/run.json`, replays `explainEnvelope` on the stored unsigned XDR and `decodeResultXdr` on the stored result XDR, and asserts each output matches what was stored at run time. It also verifies stored hashes against the SDK-computed hash of the signed XDR, and scans all evidence and simulation files for secret-key patterns.

The three real simulation fixtures (`test/fixtures/real-testnet-*.json`) are replayed through `previewInvoke` offline.

---

## Note on evidence longevity

RPC servers keep only recent transaction history, and the Stellar testnet is occasionally reset. A "not found" from `npm run verify-evidence` does not mean the evidence is fake — the stored XDR still replays offline via `npm test`. See `README.md` for more detail.
