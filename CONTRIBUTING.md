# Contributing

## Setup

```
npm ci
npm run build
npm test
```

## Rules

- Work on a branch. Open a draft PR. Never push to `main` and never merge without review.
- Run `npm run typecheck` and `npm test` before every commit.
- If you add a new error code or risk flag, update the matching docs and test.
- If you change output format, regenerate golden files with `npm run update-golden` and commit the new files.
- If you change the error code table, regenerate `docs/error-codes.md` with `npm run docs:errors` and commit it.
- Never commit secrets or private keys.

## Commit messages

Use short, plain imperative sentences. No prefixes like `feat:` or `fix:`.
