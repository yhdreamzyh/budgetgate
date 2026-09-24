# Security

budgetgate is local-only by default. It reads two local files - a declaration and
a run journal - writes nothing, does not execute repository code, does not call
GitHub, and does not upload files. The worst case is a wrong verdict, and it is
reviewable in the declaration diff.

## Read and write boundary (audited)

The `src/` half below is enforced by `test/local-only.guard.test.js`; the helper half is evidenced by
the probe artifacts recorded against card `project-implementation-07-f51ed4f0`.

- Read set: exactly the two paths named on the command line. The tool does not resolve them inside a
  project root and does not confine them - a caller may pass an absolute path, or a path that goes
  through a symlink, and that target is what gets read. No path is ever derived from file
  *contents*, so a value inside a declaration or a journal can never redirect a read.
- Write set of the gate (`src/`): empty. `src/` imports only `readFileSync` and `pathToFileURL`.
- Write set of the shipped dev helper `examples/demo-transcript.js`: it creates
  `examples/expected/` and, only with `--write`, rewrites the four golden `.txt` files. Both are
  literal joins under the checkout, never a path taken from argv, so it cannot write outside the
  project. `npm test` runs that helper, so "the checkout is byte-identical after this command" holds
  for the gate and `npm run demo`, and is not claimed for the test suite.
- The gate makes no network calls, no hosted-service calls, reads no configuration or environment
  values, and starts no subprocess. The helper starts only `process.execPath src/plan.js` with fixed
  arguments.
- Known non-guarantee (helper robustness, not a gate boundary change): the helper's verify path
  creates `examples/expected/` even when it only diffs, and exits 1 with an unhandled read error if a
  golden is missing.

## Reporting privately

This project has no public issue tracker before its first publication, so do not
file a public issue for a security report. Report privately instead: open a draft
security advisory on the publishing account, or contact the maintainer named as
the `publish_plan` owner in the release evidence, with

- the minimal declaration + journal pair that reproduces the issue,
- the exact command you ran and its exit code, and
- the code revision you ran it against (the `code revision` line in `CHANGELOG.md`).

Never include credentials or real spend data in a report; the tool does not need
them.

## Supported versions

Only the latest published revision is supported. Because the tool is offline and
has no server component, a fix ships as a new revision rather than a backport.
`budgetgate.declaration.v1` and `budgetgate.journal.v1` stay readable across
revisions; see the upgrade path in `docs/operations.md`.
