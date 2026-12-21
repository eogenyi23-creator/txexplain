# Check command live run

**Date:** 2026-12-21
**Network:** Stellar Testnet (`Test SDF Network ; September 2015`)
**RPC:** `https://soroban-testnet.stellar.org`

Each row shows whether `checkEnvelope` fired the expected finding before submission,
what the network returned, and whether the prediction was right.

A submission the network refuses outright is recorded as
`REJECTED_AT_SUBMISSION` with the decoded result code; it never reached a ledger.

Account state note: the SRC, DST and ISS accounts were created in an earlier
run and are cached in a local key file (`.live-check-keys.json`, gitignored),
so their balances reflect payments made in earlier runs. Each scenario's
description states the balances that were read from the ledger in that run;
the live script derives each failing payment amount from the state it just
read and refuses to submit when a scenario's premise no longer holds, so the
descriptions cannot go stale.

| ID | Expected finding | Check fired | Network outcome | Prediction | Notes |
|----|-----------------|-------------|----------------|------------|-------|
| chk-1 | `LIKELY_BAD_SEQUENCE` | yes ✓ | REJECTED_AT_SUBMISSION (txBadSeq) | right ✓ | check fired LIKELY_BAD_SEQUENCE and network rejected the transaction at submission (txBadSeq) |
| chk-2 | `LIKELY_UNDERFUNDED_NATIVE` | yes ✓ | FAILED | right ✓ | check fired LIKELY_UNDERFUNDED_NATIVE and network confirmed the failure |
| chk-3 | `LIKELY_UNDERFUNDED_ASSET` | yes ✓ | FAILED | right ✓ | check fired LIKELY_UNDERFUNDED_ASSET and network confirmed the failure |
| chk-4 | `LIKELY_NO_TRUSTLINE` | yes ✓ | FAILED | right ✓ | check fired LIKELY_NO_TRUSTLINE and network confirmed the failure |
| chk-5 | `LIKELY_NO_DESTINATION` | yes ✓ | FAILED | right ✓ | check fired LIKELY_NO_DESTINATION and network confirmed the failure |
| chk-6 | `TIME_BOUNDS_EXPIRED` | yes ✓ | REJECTED_AT_SUBMISSION (txTooLate) | right ✓ | check fired TIME_BOUNDS_EXPIRED and network rejected the transaction at submission (txTooLate) |
| chk-7 | `NONE` | yes ✓ | SUCCESS | right ✓ | check produced no findings; network accepted the transaction |
| chk-8 | `NONE` | yes ✓ | SUCCESS | right ✓ | check produced no findings; network accepted the transaction |

## Scenario details

### chk-1: Bad sequence: tx sequence is currentSeq + 5, not currentSeq + 1

- **Expected finding:** `LIKELY_BAD_SEQUENCE`
- **Check output:** 1 finding(s): `LIKELY_BAD_SEQUENCE` (danger)
- **Network status:** REJECTED_AT_SUBMISSION (txBadSeq)
- **Hash:** `5fba18497ebe9110057bf1e2f7804f9bbb15f5523b77bc3d304b31b76d350531`
- **Prediction:** right — check fired LIKELY_BAD_SEQUENCE and network rejected the transaction at submission (txBadSeq)

### chk-2: Native payment of 9999 XLM exceeds spendable balance of 9995.9998699 XLM

- **Expected finding:** `LIKELY_UNDERFUNDED_NATIVE`
- **Check output:** 1 finding(s): `LIKELY_UNDERFUNDED_NATIVE` (danger)
- **Network status:** FAILED
- **Hash:** `5a0def9f028808d564ef8b1167b9a03a91ef009f0c2dfe3aee91fbcaef69b045`
- **Ledger:** 6360046
- **Prediction:** right — check fired LIKELY_UNDERFUNDED_NATIVE and network confirmed the failure

### chk-3: Asset payment of 200 CHKT exceeds source trustline balance of 199 CHKT

- **Expected finding:** `LIKELY_UNDERFUNDED_ASSET`
- **Check output:** 1 finding(s): `LIKELY_UNDERFUNDED_ASSET` (danger)
- **Network status:** FAILED
- **Hash:** `9b42bf51ea0dd46c450a973691d798520d3ffe85a7b1328e2722c71ee917a263`
- **Ledger:** 6360048
- **Prediction:** right — check fired LIKELY_UNDERFUNDED_ASSET and network confirmed the failure

### chk-4: Payment to destination that exists but has no trustline for CHKT

- **Expected finding:** `LIKELY_NO_TRUSTLINE`
- **Check output:** 1 finding(s): `LIKELY_NO_TRUSTLINE` (danger)
- **Network status:** FAILED
- **Hash:** `10f7d01a802504f58b5e4d55a73bef0c3b37fd1073da5507e4f083b4113bbf2d`
- **Ledger:** 6360053
- **Prediction:** right — check fired LIKELY_NO_TRUSTLINE and network confirmed the failure

### chk-5: XLM payment to an address that does not exist on the ledger

- **Expected finding:** `LIKELY_NO_DESTINATION`
- **Check output:** 1 finding(s): `LIKELY_NO_DESTINATION` (danger)
- **Network status:** FAILED
- **Hash:** `f4a25cb1471d454a3c89df201b080591702fef37b7c5e073fb413479c44a4d72`
- **Ledger:** 6360055
- **Prediction:** right — check fired LIKELY_NO_DESTINATION and network confirmed the failure

### chk-6: maxTime set to 2026-12-21T03:31:11.000Z (60s before latest ledger close)

- **Expected finding:** `TIME_BOUNDS_EXPIRED`
- **Check output:** 1 finding(s): `TIME_BOUNDS_EXPIRED` (danger)
- **Network status:** REJECTED_AT_SUBMISSION (txTooLate)
- **Hash:** `e17ee1ace1e903ca116833b898627cd4c21e5bef661a58155e6e7fe026eb82da`
- **Prediction:** right — check fired TIME_BOUNDS_EXPIRED and network rejected the transaction at submission (txTooLate)

### chk-7: Clean XLM payment that should succeed with no findings

- **Expected finding:** `NONE`
- **Check output:** 0 finding(s): none
- **Network status:** SUCCESS
- **Hash:** `f90fa87cadbcb8844f534621ee4f32802cd61dc5e04b4e306e4f882bcab7f4fe`
- **Ledger:** 6360069
- **Prediction:** right — check produced no findings; network accepted the transaction

### chk-8: Clean CHKT asset payment from SRC to DST (both have trustlines, SRC has balance)

- **Expected finding:** `NONE`
- **Check output:** 0 finding(s): none
- **Network status:** SUCCESS
- **Hash:** `3e4b4e1b5e9d539979ca9521d79e5e59256822feef9f78b0826933d1cec7119f`
- **Ledger:** 6360071
- **Prediction:** right — check produced no findings; network accepted the transaction

## Summary

- Right: 8/8
- Partial: 0/8
- Wrong: 0/8
