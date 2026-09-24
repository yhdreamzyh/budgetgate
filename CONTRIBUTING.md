# Contributing

Thanks for improving budgetgate.

Before opening a pull request, run:

```bash
npm test
npm run pack:smoke
```

Contributions should include a fixture when changing verdict or exit-code
behavior, and must keep the tool local-only.

## Release checks

A release candidate must reproduce all of these locally before it is proposed for
publishing:

```bash
npm test
npm run demo
npm run pack:smoke
node src/plan.js check examples/plan.json --journal examples/journal.undeclared.json   # rc 3
node src/plan.js check examples/plan.json --journal examples/journal.over.json         # rc 2
```

Any change to an exit code, a verdict name, or a `schema_version` literal is a
contract change: update `docs/operations.md`, the fixtures, and `CHANGELOG.md` in
the same commit. The rollback point for a release is enumerated in
`output/external-signal/agent-work/he-ling/budgetgate-release-1790182000/rollback.md`.
