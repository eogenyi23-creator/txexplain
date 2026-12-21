# The offline browser page

## What it is

`web/dist/index.html` plus one JavaScript file (`web/dist/index.js`) built by
`npm run web:build`. The page reuses the library's own explanation code —
`explainEnvelope` from `src/` — bundled with esbuild. No framework, no server,
no network request.

## What it does

Paste a base64 transaction envelope, choose the network passphrase (Testnet or
public), press **Explain**, and the page shows:

- the same plain-English operation sentences the `tx` command prints,
- the risk flags with their severity (`[INFO]`, `[WARN]`, `[DANGER]`),
- the transaction hash recomputed from the envelope,
- a **Copy as JSON** button that exposes the full explanation object.

Three buttons load committed example envelopes taken from `examples/`: a
payment, a risky account change (`setOptions` adding a signer) and a contract
call.

## What it does not do

The page explains the envelope only. It does **not** check live account
balances or likely failures — that is the `check` command — and it does **not**
simulate contract invocations — that is the `preview` command. Both of those
need the command-line tool and an RPC URL. The page says so on screen.

## Opening it locally

Build once, then open the file directly — no web server is needed and none
should be used, since serving the page over HTTP adds nothing and the page
never makes a request:

```
npm run build
npm run web:build
# then open this file in a browser:
#   web/dist/index.html
```

On Linux from the repository root, for example:

```
xdg-open web/dist/index.html
```

Keyboard use: every control is a native labelled element (`label for=…`,
`<button>`, `<select>`), so Tab reaches the textarea, the network selector, the
example buttons, Explain and Copy-as-JSON in order, and Enter/Space activates
the focused button. Focus is shown with a high-contrast outline. The page loads
no external font, stylesheet or script.

## How it stays offline

- `web/index.template.html` is the whole page; the only script reference is
  `<script src="./index.js">`, a relative reference to the sibling bundle.
- The bundle is produced by esbuild from `web/src/main.ts`, which imports the
  same modules the CLI uses.
- One caveat, recorded honestly: the Stellar SDK bundle ships core-js, whose
  capability probe calls `XMLHttpRequest.open("GET", "https://example.com")`
  once at load and never `.send()`s it. `open()` alone issues no request —
  nothing leaves the page. The browser tests assert that no `fetch` call and no
  `XMLHttpRequest.send()` ever happen, and that no other URL is ever opened.

## Tests

`npm run web:test` loads the built page in jsdom and asserts, for each of the
three example envelopes, that the page's explanation text equals the recorded
CLI output for the same input (`docs/examples.md`), that the shown hash equals
the SDK-recomputed hash, that "Copy as JSON" exposes exactly the object
`explainEnvelope` returns, and that the three input errors (empty input,
malformed base64, an envelope the parser rejects) show their messages. It also
asserts the page references no external resource and issues no network request.

`scripts/web-build.ts --check` fails when the committed
`web/src/generated/examples.ts` is out of date with `examples/`; CI runs it
before the type check so the generated module is always in step.
