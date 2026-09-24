# budgetgate

Declared-cost gate, post-run: **fail closed on the job that declared no ceiling.**

`node src/plan.js check <declaration.json> --journal <journal.json>` reads two committed local JSON
files and prints one verdict per job - `PASS`, `OVER`, `UNDECLARED`, `ABSENT` - plus the exit code
a CI step can enforce. Local, offline, read-only: no network calls, no credentials, nothing written. Run it from a checkout; no `budgetgate` binary is installed. Do not read `post-run` as a downgrade: Besa and agentic-spendguard admit *before* the call and own that category; what budgetgate owns is a committed per-job declaration plus a verdict a reviewer can read in a diff.

## Who this is for

The maintainer of one shared finite budget - self-hosted CI runner minutes, wall-clock, API/token
spend - spread across many jobs. Concretely: the person who cannot answer "which job overspent?"
until the queue backs up or the monthly bill arrives, and who is currently throttling by hand.

Trigger: a job or an agent starts consuming a dimension nobody ever gave it a ceiling for. Today
you learn that from the bill, or from a queue that stopped moving - never from a verdict that names
the job.

## The failure this targets is UNDECLARED, not OVER

An implicit default and a chosen ceiling look identical until work dies with no verdict. So the
gate refuses to judge a job that declared nothing (`UNDECLARED`, exit 3) and refuses to accept a
declaration the journal cannot account for (`ABSENT`, exit 3). Exceeding a declared ceiling is
`OVER`, exit 2. Unknown `schema_version`, an unmodeled key (top level or in a row - a `defaults:`
block is refused by name, not ignored), or malformed input is exit 4, never a silent pass.

Why this shape of failure is worth a tool:

- A container default quietly capped every background task at 120s, and "the hard half was teaching
  the jobs how to die" - Norman Engineering, https://norman.finance/de/en/blog/deadline-nobody-chose
  (retrieved_at_unix=1790179421)
- Two budgets that race are never reconciled in one declaration: the agent's budget ticks from the
  first emitted token, the tool's timeout from the request -
  https://tianpan.co/blog/2026/06/03/the-agent-wall-clock-budget-that-raced-your-tools-own-timeout
  (retrieved_at_unix=1790179421)
- Teams still lose the budget to long/flaky matrices and long parallel jobs, then fall back to slow
  manual throttles - there is no per-job declared-ceiling artifact to block a merge -
  https://zop.dev/resources/blogs/cicd-infrastructure-cost-budget-leak-pipelines (retrieved_at_unix=1790179421)

## Why not just a platform cap? (direct alternatives)

| Alternative | What it actually does | What it does not give you |
| --- | --- | --- |
| Kubernetes `ResourceQuota` + `LimitRange` | Namespace-aggregate ceiling, enforced by the platform | No per-job declaration to review and no verdict naming the job; a job can sit under namespace quota and still have no ceiling of its own |
| OpenCost / Kubecost | Post-hoc spend reporting | Answers "what did we spend", not "which job ran with no declared ceiling"; nothing fails closed before a merge |
| Infracost / c3x budget guardrails | Dollar-denominated plan diff; needs provider credentials and a cost baseline | Silent for a job that declared nothing; online and provider-coupled |
| GitHub Actions spending limits | Account/organisation-level coarse pause | Platform-locked; cannot express a per-job wall-clock or runner-minute ceiling; not runnable locally |
| `timeout(1)` / `ulimit(1)` / cgroups | Per-process kill on a single dimension | No reviewable declaration artifact, no per-job report, no `UNDECLARED` verdict |
| Besa (`dorigjo/besa`) | Declares an action and checks it is within budget; gate before execution | Targets agent tool calls through its own runtime hook; not a committed per-job declaration plus a run journal you can review in a diff |
| agentic-spendguard (`m24927605/agentic-spendguard`) | True pre-call admission: reserves budget before the provider is called | Online reservation service; no offline verdict over a run journal, and no `UNDECLARED` for a job that declared nothing |
| initrunner (`vladkesler/initrunner`) | Per-run ceilings in role YAML (`max_tool_calls`, `timeout_seconds`) | Ceilings live inside the framework that executes the run; nothing enforces them from CI and no verdict names a job that declared none |

budgetgate does not replace any of those. It is the part they do not provide: a declared,
reviewable, per-job ceiling with a fail-closed verdict a reviewer can read in a diff.

Scope honesty: budgetgate is a **post-run admission check, not a run wrapper**. It reads a journal
the run already produced, so it cannot stop a job before it starts. Besa and agentic-spendguard
intercept before execution; this MVP does not, and does not claim to. What it adds is the offline,
diffable artifact - a committed declaration plus a verdict that names the job - which is what makes
it enforceable from CI and reviewable in a diff.

## What this does not prove

Read this before trusting a green run.

- A `PASS` says the declared dimensions were respected. It never says the declared ceiling was the
  *right* one.
- The gate cannot tell a ceiling chosen before the run from one back-fitted to it. That judgement
  stays with the reviewer: declarations carry `owner` + `reason` so a raise is visible, and
  docs/operations.md states the stop condition - never raise a ceiling in the same commit as the
  journal that made it fail.
- This is a local prototype whose fixtures and parser share one author. The perturbation probe
  below rules out a gate that never looks; it does not yet prove the gate catches a real undeclared
  job from an unaffiliated journal.
- Numbers are compared only when `(job, dimension)` match exactly; the unit is part of the dimension
  key (`wall_clock_s`, `runner_minutes`), so a unit not named in the key is not checkable.

## Quickstart

Node.js 18+ (uses `node:test`). No runtime dependencies - there is nothing to install.

```bash
npm test        # all tests pass, exit 0
npm run demo    # dry run: prints the operational model, exit 0
npm run demo:transcript   # diff the captured verdicts against examples/expected/*.txt, exit 0
```

The verdict path, against the committed fixtures:

```bash
node src/plan.js check examples/plan.json --journal examples/journal.pass.json        # exit 0  CLEAN
node src/plan.js check examples/plan.json --journal examples/journal.over.json        # exit 2  OVER
node src/plan.js check examples/plan.json --journal examples/journal.undeclared.json  # exit 3  UNDECLARED
node src/plan.js check examples/plan.json --journal examples/journal.truncated.json   # exit 3  ABSENT
```

Exit contract: `0` clean | `2` over | `3` unaccounted (undeclared or absent) | `4` malformed.
Precedence is declared, not inferred: **4 > 3 > 2 > 0** - an unaccounted job makes the report
itself incomplete, so it outranks a plain overrun.
In CI, branch on a non-zero exit, never on `exit == 2`: the code is a severity rank
(`4 > 3 > 2 > 0`) and a run that is both `OVER` and `UNDECLARED` exits 3, so keying on `== 2`
silently drops a real overrun. The finding set (`PASS`/`OVER`/`UNDECLARED`/`ABSENT`) is on the
`counts:` line. This ordering will not change without a major-version bump.

## Expected output

Captured from the binary by `npm run demo:transcript`, which diffs each block byte-for-byte
against `examples/expected/*.txt` and exits non-zero on drift - not hand-written. Happy path - `node src/plan.js check examples/plan.json --journal examples/journal.pass.json`, exit 0:

```text
declaration: examples/plan.json
journal:     examples/journal.pass.json

job          | dimension      | declared | realized | verdict
unit-tests   | wall_clock_s   | 600      | 231      | PASS
e2e-suite    | wall_clock_s   | 1800     | 1088     | PASS
docker-build | runner_minutes | 20       | 17       | PASS
api-build    | api_tokens     | 250000   | 184210   | PASS

counts: PASS=4 OVER=0 UNDECLARED=0 ABSENT=0
verdict: CLEAN - every declared job accounted for and within ceiling.
exit: 0
```

The discriminating case - `node src/plan.js check examples/plan.json --journal examples/journal.truncated.json`, exit 3. The truncated journal is the pass fixture with the `e2e-suite` row deleted, and that job is still named:

```text
declaration: examples/plan.json
journal:     examples/journal.truncated.json

job          | dimension      | declared | realized | verdict
unit-tests   | wall_clock_s   | 600      | 231      | PASS
e2e-suite    | wall_clock_s   | 1800     | -        | ABSENT
docker-build | runner_minutes | 20       | 17       | PASS
api-build    | api_tokens     | 250000   | 184210   | PASS

counts: PASS=3 OVER=0 UNDECLARED=0 ABSENT=1
verdict: UNACCOUNTED - a job ran undeclared, or was declared and never accounted for in the journal.
exit: 3
```

The headline case - `node src/plan.js check examples/plan.json --journal examples/journal.undeclared.json`, exit 3. This journal accounts for every declared job and adds one row nobody ever gave a ceiling to, and the verdict names that job:

```text
declaration: examples/plan.json
journal:     examples/journal.undeclared.json

job               | dimension      | declared | realized | verdict
unit-tests        | wall_clock_s   | 600      | 231      | PASS
e2e-suite         | wall_clock_s   | 1800     | 1088     | PASS
docker-build      | runner_minutes | 20       | 17       | PASS
api-build         | api_tokens     | 250000   | 184210   | PASS
nightly-benchmark | wall_clock_s   | -        | 5400     | UNDECLARED

counts: PASS=4 OVER=0 UNDECLARED=1 ABSENT=0
verdict: UNACCOUNTED - a job ran undeclared, or was declared and never accounted for in the journal.
exit: 3
```

What a first-time user should learn from these three screens:

- The verdict names the job. A row is never just "over budget": `UNDECLARED` means no ceiling existed to exceed, which is the failure this tool exists to surface.
- The ceiling is inclusive. `docker-build | 20 | 17` is `PASS`; the same row at `26` is `OVER`. That boundary is asserted in `npm test`, not left to convention.
- Deleting the expensive row does not help. `journal.truncated.json` drops `e2e-suite` from the passing journal and the gate still exits non-zero, naming the job `ABSENT`.
- A `PASS` only says the declared dimensions were respected; it never says the declared ceiling
  was the *right* one. The gate cannot tell a chosen ceiling from one back-fitted to it - see
  "What this does not prove".
- First value is one command over two committed JSON files: no install step, no network, nothing written.

## The discriminating check

A gate that only ever agrees with its author is not a gate. `npm test` runs a perturbation probe:
`examples/journal.truncated.json` is `examples/journal.pass.json` with the `e2e-suite` row deleted,
and the verdict must flip `0 -> 3` with that job named `ABSENT`. Deleting the expensive line is
therefore not a way to pass.

## Project Archetype

Concrete operational model for this gate: runbook, safe defaults and blast radius in
docs/operations.md; rollback is a declaration revert, rehearsed against committed fixtures in
docs/rollback.md; upgrade is additive (a new dimension needs no bump, an unknown schema_version exits 4).

## Non-goals

- Not a spend reporter or dashboard: it prints verdicts, not trends.
- Not a scheduler, kill-switch, or runtime: it never executes, throttles, or kills a job.
- Not a provider integration: no billing API, no credentials, no hosted counter.
- Not a replacement for platform caps: it is the per-job declaration a namespace cap cannot express.
- Not an oracle: it judges the declaration you committed, not the one you should have committed.

## Maintenance and versioning

- `budgetgate.declaration.v1` and `budgetgate.journal.v1` are pinned literals. A new dimension is
  additive; changing the meaning of an existing dimension is a new schema version; an unknown
  version is refused with exit 4 rather than guessed.
- Pre-1.0, the compatibility promise is the CLI surface (`check`, `plan`, the exit contract). The
  human-readable report text is not part of it.
- Contributions: CONTRIBUTING.md - Security: SECURITY.md - Bugs and proposals: .github/ templates.

## Verification

- `npm test` - all tests pass, exit 0. The count is deliberately not pinned in prose because `test/` is still growing; run it. Covers the happy path, all four exit codes, the perturbation probe,
  duplicate-key refusal, a declaration row missing `owner`/`reason`, the inclusive ceiling boundary,
  and a malformed invocation.
- `npm run demo:transcript` - regenerates the three output blocks above from the binary and fails on
  any drift from `examples/expected/*.txt` (`--write` rewrites the goldens).
- `npm run pack:smoke` - `npm pack --dry-run` shows the publish shape (src, test, examples, docs,
  governance).

## Safety

Local prototype only. It reads local files, writes nothing, makes no network calls, and performs no
repository, issue, PR, release, or package actions.

## License

MIT.
