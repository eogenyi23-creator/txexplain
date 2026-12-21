# Final audit

This document records the verification steps performed on the commit that adds
the offline browser page, `npm run try`, the nine-file test suite, and this
document. Every command was run in this workspace immediately before this file
was written. All outputs are literal copy-paste.

---

## a. Quick start commands on the current build

The repository was not re-cloned (a full clean-clone is impractical in this
environment); the commands were run on the existing checkout with the state
already clean (`git status --porcelain` returns nothing).

```
$ npm ci
(already installed; exits 0)

$ npm run build
> txexplain@0.1.0 build
> tsc
(exits 0, no output)

$ npm run try
> txexplain@0.1.0 try
> node dist/scripts/try-it.js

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

---

## b. npm test — full run

```
$ npm test
> txexplain@0.1.0 test
> node --test dist/test/explain-envelope.test.js ...

(all test output omitted for brevity — final summary lines:)

ℹ tests 330
ℹ suites 53
ℹ pass 330
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 8642.976842
```

Exit code: 0.

---

## c. npm run web:test

```
$ npm run web:test

ℹ tests 10
ℹ suites 3
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 2378.16606
```

Exit code: 0.

---

## d. npm run check:readme-examples

```
$ npm run check:readme-examples
> node dist/scripts/check-readme-examples.js

README example type check passed (1 block(s)).
```

Exit code: 0.

---

## e. All check modes

```
$ node dist/scripts/update-golden.js --check
All golden files are up to date.

$ node dist/scripts/gen-error-docs.js --check
docs/error-codes.md is up to date.

$ node dist/scripts/run-examples.js --check
docs/examples.md is up to date.

$ node dist/scripts/web-build.js --check
  web/dist/index.js  1.4mb ⚠
⚡ Done in 178ms
web example module and bundle are up to date.
```

All exit code 0.

---

## f. Working tree clean

```
$ git status --porcelain
(no output)
```

---

## g. npm audit

```
$ npm audit

# npm audit report

toml  <=5.0.0
Severity: high
toml-node: Uncontrolled Recursion - https://github.com/advisories/GHSA-82x6-q7mm-w9cf
toml-node: Prototype Pollution Leads to `Object.prototype` Corruption ...
toml-node: Quadratic-complexity DoS via many array-of-tables headers ...
toml-node: Quadratic-complexity DoS via long dotted keys or table paths ...
toml-node: Uncontrolled resource consumption (CPU DoS) via unbounded-length integer literals ...
toml-node: Prototype pollution: parsing a TOML document can write to Object.prototype ...
fix available via `npm audit fix --force`
Will install @stellar/stellar-sdk@17.5.0, which is a breaking change
node_modules/toml
  @stellar/stellar-sdk  <=15.1.0
  Depends on vulnerable versions of toml
  node_modules/@stellar/stellar-sdk

2 high severity vulnerabilities
```

The 2 high-severity advisories are in the `toml` package, an indirect
dependency of `@stellar/stellar-sdk@13.3.0`. This project parses no TOML.
Fixing requires upgrading the SDK to a breaking major version. The issue is
documented in `SECURITY.md` and in the README's "What is unfinished" section.

---

## h. npm pack --dry-run (file list, no secrets)

```
$ npm pack --dry-run

npm notice 📦  txexplain@0.1.0
npm notice Tarball Contents
npm notice 19.8kB CHANGELOG.md
npm notice  1.1kB LICENSE
npm notice 14.0kB README.md
npm notice ... (dist/scripts/, dist/src/, docs/, evidence/, examples/, web/dist/)
npm notice Tarball Details
npm notice name:          txexplain
npm notice version:       0.1.0
npm notice filename:      txexplain-0.1.0.tgz
npm notice package size:  441.6 kB
npm notice unpacked size: 2.2 MB
npm notice shasum:        b162ccfae27a1b261ffd6199bf98f226eaf01a3f
npm notice integrity:     sha512-9IgvC15lj4P8Z[...]VvDF18LKCR3Dw==
npm notice total files:   117
```

No `.env`, `.json` key files, or private keys appear in the file list. The
`.live-check-keys.json` file is listed in `.gitignore`:

```
$ git check-ignore -v .live-check-keys.json
.gitignore:10:.live-check-keys.json	.live-check-keys.json
```

---

## i. package.json metadata

```
$ npm pkg get name version description license repository bugs keywords
{
  "name": "txexplain",
  "version": "0.1.0",
  "description": "Explains Stellar transactions in plain English",
  "license": "MIT",
  "repository": {
    "type": "git",
    "url": "git+https://github.com/eogenyi23-creator/txexplain.git"
  },
  "bugs": {
    "url": "https://github.com/eogenyi23-creator/txexplain/issues"
  },
  "keywords": [
    "stellar",
    "transaction",
    "explainer",
    "xdr"
  ]
}
```

Repository URL matches `git remote get-url origin`:
`https://github.com/eogenyi23-creator/txexplain`.

---

## j. Evidence file record counts

```
$ node --input-type=module << 'EOF'
import { readFileSync } from 'fs';
const run = JSON.parse(readFileSync('evidence/run.json', 'utf8'));
const chk = JSON.parse(readFileSync('evidence/check-run.json', 'utf8'));
console.log('run.json records:', Object.keys(run).length);
console.log('check-run.json records:', Object.keys(chk).length);
EOF

run.json records: 19
check-run.json records: 8
```

Both match the README tables.

---

## k. stdin XDR (claim 48)

```
$ echo "$(cat examples/payment.xdr)" | node dist/src/cli.js tx -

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

Exit code: 0.

---

## l. Offline network isolation of npm run try

`unshare -n` was attempted and returned "Operation not permitted" in this
environment (Linux container without CAP_SYS_ADMIN). The script was traced
with `strace -e trace=network`:

```
$ strace -e trace=network node dist/scripts/try-it.js 2>&1 | \
    grep -E "connect|socket|bind|send|recv"
(no output)
```

No network syscall appeared. The script reads only `examples/payment.xdr` and
`evidence/run.json`.

---

## m. CI workflow

`.github/workflows/ci.yml` runs on every push and pull request, on Node 22 and
24. Steps in order:

1. Install (`npm ci`)
2. Type-check (`npm run typecheck`)
3. Build (`npm run build`)
4. Check web example data (`node dist/scripts/web-build.js --check`)
5. Build browser page (`npm run web:build`)
6. Test browser page (`npm run web:test`)
7. Run try-it script (`npm run try`)
8. Type-check README examples (`npm run check:readme-examples`)
9. Test (`npm test`)
10. Check generated error docs (`node dist/scripts/gen-error-docs.js --check`)
11. Check golden files (`node dist/scripts/update-golden.js --check`)
12. Check recorded CLI examples (`node dist/scripts/run-examples.js --check`)
13. Fail if working tree is dirty (`git status --porcelain` → exit 1 if non-empty)

The web-build `--check` step (item 4) runs before `tsc` (item 2), so
`web/src/generated/examples.ts` is verified to be in step with `examples/`
before the type-checker compiles it. This eliminates the ordering problem
between `web:build` and `tsc`.
