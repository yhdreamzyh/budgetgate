# budgetgate Operations

## What the gate is, and where it sits

`node src/plan.js check <declaration.json> --journal <journal.json>` sits between the job definition
and the CI merge gate. It reads two committed local files - a declaration (job -> dimension ->
ceiling -> owner -> reason) and a run journal (job -> dimension -> realized) - and prints one
row per job: `job | dimension | declared | realized | verdict`. It writes nothing and makes no
network calls, so it is safe to run in review, in CI, and on a laptop.

## The failure it targets

The unaccounted budget, not the exceeded one. An implicit default and a chosen ceiling look
identical until work dies with no verdict, so the gate refuses to judge a job that declared
nothing (`UNDECLARED`) and refuses to accept a declaration it cannot account for in the journal
(`ABSENT`). Both are exit 3.

## Runbook

1. Review the declaration diff. Every ceiling carries an owner and a reason, so a raised ceiling
   is visible in review instead of hidden in a job definition.
2. Run `node src/plan.js check <declaration.json> --journal <journal.json>`.
3. Read the table and the `counts:` line; find the first non-PASS row.
4. Wire the exit code into CI: 0 clean, 2 over, 3 unaccounted, 4 malformed.

Precedence is declared, not inferred: **4 > 3 > 2 > 0**. If a run is both over budget and
unaccounted for, the unaccounted verdict wins, because an unaccounted job means the report
itself is incomplete.

## Safe defaults (each asserted by `npm test`, not by convention)

- unknown `schema_version` on either file -> exit 4
- a declared job missing from the journal -> `ABSENT` -> exit 3
- a journal job with no declaration -> `UNDECLARED` -> exit 3
- duplicate `(job, dimension)` in either file -> exit 4, instead of silent last-wins
- an unmodeled key on either file, top level or in a row -> exit 4, instead of a silent default
- a declaration row without `owner` or `reason` -> exit 4
- `realized === ceiling` -> `PASS` (the ceiling is inclusive)
- a malformed invocation -> exit 4, so the gate never reports success by doing nothing

## Blast radius

Read-only over two paths. Nothing is written, nothing is executed, no credentials or provider
APIs are touched. The worst case is a wrong verdict, and it is reviewable in the diff.

## Direct alternatives, and what each one does not cover

- **Kubernetes `ResourceQuota` + `LimitRange`**: a namespace ceiling enforced by the platform.
  It caps aggregate consumption, but it is not a per-job declaration: there is nothing to review
  per change, and no verdict naming the job. A job can stay under namespace quota and still have
  no ceiling of its own.
- **OpenCost / Kubecost**: post-hoc spend reporting. Answers "what did we spend", not "which job
  ran without a declared ceiling"; nothing fails closed before a merge.
- **Infracost / c3x budget guardrails**: dollar-denominated plan diffs that need provider
  credentials and a cost baseline, and stay silent for a job that declared nothing.
- **GitHub Actions spending limits**: account/organisation level, a coarse pause, platform-locked,
  and not runnable locally.
- **`timeout(1)` / `ulimit(1)` / cgroups**: per-process kill on a single dimension, with no
  reviewable declaration artifact and no per-job report.

budgetgate is not a replacement for those; it is the part they do not provide - a declared,
reviewable, per-job ceiling with a fail-closed verdict.

## Upgrade path

`budgetgate.declaration.v1` and `budgetgate.journal.v1` are pinned literals. Adding a new
dimension is additive and needs no version bump; changing the meaning of an existing dimension
is a new schema version; an unknown version is refused with exit 4 rather than guessed. A
declaration committed before the run needs no migration when the journal gains rows.

## Stop conditions

If a ceiling is raised in the same commit as the journal that made it fail, treat the declaration
as after-the-fact and revert it: the gate cannot tell a chosen ceiling from a discovered one, so
that judgement stays with the reviewer. See docs/rollback.md.
