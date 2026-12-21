# npm run try — demo script

`npm run try` is the one-command entry point for someone who has just cloned the
repository and wants to see the tool work before reading anything else.

## What it does

The script (`scripts/try-it.ts`) performs two things, in order, with no
arguments and no network call:

1. **Explains an envelope.** It reads `examples/payment.xdr` — a committed
   real testnet transaction — and calls `explainEnvelope`, then prints the
   result in the same format the CLI `tx` command uses.

2. **Verifies an evidence hash.** It reads record 2 from `evidence/run.json`,
   recomputes the transaction hash from the stored signed envelope using the
   Stellar SDK, and compares it with the stored `txHash`. A mismatch exits
   non-zero.

## Exact output from this commit

Captured by running `npm run try` on the built source (`dist/`) in this
commit:

```
Example: examples/payment.xdr

Transaction
  Network    : Test SDF Network ; September 2015
  Source     : GDUC…VOI5
  Fee        : 100 stroops
  Memo       : none
  Valid from : no start limit
  Valid to   : 2033-05-18T03:33:20.000Z

Operations (1):
  1. Pay 10 XLM to GDV4…Q5AU.

Evidence hash check
  Record           : 2 — Payment of 1.5 XLM from A to B
  Stored txHash    : caa3cb640713d0abe0023eb34ff0c4982a21487d09e45a9174f80ffdbf681828
  Recomputed hash  : caa3cb640713d0abe0023eb34ff0c4982a21487d09e45a9174f80ffdbf681828
  Result           : recomputed hash matches the stored evidence record
```

Exit code: 0.

## Network isolation

`unshare -n` is not available in this environment (operation not permitted).
The script was traced with `strace -e trace=network`; no `connect`, `send`,
`recv` or related network syscall appeared in the output. The script reads only
committed files in `examples/` and `evidence/`.

## Test coverage

`test/try.test.ts` runs the built script as a child process and asserts:

- exit code is 0,
- stdout contains `Example: examples/payment.xdr`,
- stdout contains `Pay 10 XLM to GDV4…Q5AU.`,
- stdout contains `Evidence hash check`,
- stdout contains `recomputed hash matches the stored evidence record`,
- both hash lines contain a 64-character hex string.

This test is included in the `npm test` suite (330 tests, 0 failures) and runs
in the CI pipeline.
