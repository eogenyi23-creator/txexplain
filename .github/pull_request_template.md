## What this changes

<!-- One paragraph. What does this PR do and why? -->

## Checklist

- [ ] `npm run build` passes
- [ ] `npm test` passes (all tests, no skips)
- [ ] Docs updated (`docs/cli.md`, `docs/checks.md`, `docs/testing.md` as appropriate)
- [ ] A row added to `docs/claims-audit.md` for every new factual claim
- [ ] An entry appended to `CHANGELOG.md` (dated with `date -u +%F`, append only)
- [ ] No secret keys anywhere in the diff (`git diff main | grep -c 'S[A-Z2-7]\{55\}'` returns 0)
- [ ] No attribution lines in commits or files (no "Co-Authored-By", no tool names)
