---
name: Bug report
about: Report a reproducible local failure
labels: bug
---

## Command

```bash
node src/plan.js check <declaration.json> --journal <journal.json>
```

## Fixture

Attach the smallest declaration + journal pair that reproduces the wrong verdict
(`examples/plan.json` plus one `examples/journal.*.json` is usually enough).

## Expected behavior

State the verdict and exit code you expected (0 clean / 2 over / 3 unaccounted /
4 malformed) and the verdict and exit code you got.
