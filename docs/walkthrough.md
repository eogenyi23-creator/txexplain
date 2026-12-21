# Five-minute walkthrough (no network needed)

Everything in this walkthrough uses files already in the repository and the
compiled output of `npm run build`. No network call is made.

## 1. Build

```
npm ci
```

`npm ci` runs `prepare`, which compiles the TypeScript source into `dist/` and
bundles the browser page into `web/dist/`. No separate build step is needed.
If you want to rebuild manually (for example after editing source):

```
npm run build
npm run web:build
```

## 2. Explain a payment envelope

`examples/payment.xdr` holds a real XDR envelope stored in the repository.
Run the `tx` command on it:

```
node dist/src/cli.js tx "$(cat examples/payment.xdr)" --network testnet
```

Output:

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

## 3. Explain an account-merge envelope (with a risk flag)

```
node dist/src/cli.js tx "$(cat examples/account-merge.xdr)" --network testnet
```

Output:

```
Transaction
  Network    : Test SDF Network ; September 2015
  Source     : GDUC…VOI5
  Fee        : 100 stroops
  Memo       : none
  Valid from : no start limit
  Valid to   : 2033-05-18T03:33:20.000Z

Operations (1):
  1. Merge this account into GDV4…Q5AU, sending all funds and closing the account.

Risk flags:
  [DANGER] [ACCOUNT_MERGE] Account merge moves all funds to the destination and permanently closes this account.
```

## 4. Explain a failed-transaction result XDR

`examples/failed-payment-result.xdr` holds a real result XDR from a transaction
that failed on-ledger with `paymentUnderfunded`. Run `result` on it:

```
node dist/src/cli.js result "$(cat examples/failed-payment-result.xdr)"
```

Output:

```
Transaction result
  Code    : txFailed
  What    : One or more operations failed.
  Try     : Check each operation result below for the specific cause.

Operation results:
  1. [paymentUnderfunded] The source account does not have enough of the asset to send.
     Try: Top up the balance or reduce the payment amount.
```

## 5. Replay the stored testnet evidence offline

The full live-run evidence is in `evidence/run.json`. Every record there —
including before-explanations, after-explanations, and stored hashes — is
verified offline by the test suite:

```
npm test
```

Expected output ends with:

```
ℹ tests 330
ℹ pass 330
ℹ fail 0
```

No network is needed. The tests read the stored XDR and replay the explainer
logic in-process.

## 6. See the JSON output

Add `--json` to any command to get machine-readable output:

```
node dist/src/cli.js tx "$(cat examples/payment.xdr)" --network testnet --json
```

Output:

```json
{
  "network": "Test SDF Network ; September 2015",
  "source": "GDUC…VOI5",
  "fee": "100 stroops",
  "memo": "none",
  "timeBounds": {
    "minTime": null,
    "maxTime": "2033-05-18T03:33:20.000Z"
  },
  "operations": [
    {
      "kind": "payment",
      "sentence": "Pay 10 XLM to GDV4…Q5AU.",
      "details": {
        "destination": "GDV4V3HTZEUJ6X4HR4LTW7PBM4I5Y5PQGXWBE6DMKRAENCYPXKHGQ5AU",
        "asset": "XLM",
        "amount": "10"
      },
      "flags": []
    }
  ],
  "flags": []
}
```

## What to try next

- Run `npm run demo` to see the multi-operation demo (no network, random keypairs).
- Read [docs/testnet-run.md](testnet-run.md) for a full record of the real live run with hashes.
- Read [docs/checks.md](checks.md) for the pre-send check finding codes.
- Run `npm run live:check` (network required) to prove `check` against the real testnet.
