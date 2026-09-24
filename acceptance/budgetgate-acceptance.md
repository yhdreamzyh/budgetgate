# budgetgate acceptance tests (AT-1..AT-3)

Card: `candidate-work-08-f3b9221d` (Test Designer, "Verifiable Core Path"). Cycle
`project-cycle-1790160153-release-gate-d2324372d36a6672`, candidate `budgetgate-01`.

Run: `node --test acceptance/at.test.js`

These are black-box tests: they spawn `src/index.js` as a subprocess and read the
operator-visible table + exit code. That is a different code path from
`test/*.test.js`, which imports `src/plan.js` in-process and was authored by the
same loop that wrote the engine. Fixtures in `acceptance/fixtures/`.

The exit contract under test (from `src/plan.js` `EXIT`, precedence `4 > 3 > 2 > 0`):

| code | meaning |
| --- | --- |
| 0 | every declared job accounted for and within ceiling (CLEAN) |
| 2 | at least one realized value exceeded a declared ceiling (OVER) |
| 3 | at least one job UNDECLARED (ran, declared nothing) or ABSENT (declared, never accounted for) |
| 4 | malformed input or unknown schema (MALFORMED) - never a silent pass |

## AT-1 Worst-verdict precedence, and the inclusive boundary

- Fixtures: `d.pair.json` + `j.over_plus_undeclared.json`, and `d.pair.json` + `j.exact_ceiling.json`.
- Pass: mixed journal -> **exit 3**; the `OVER` row and the `UNDECLARED` row both appear
  in the table. Exact-ceiling journal -> **exit 0**, both rows `PASS`.
- Why: the exit code is a fold over all verdicts. Reporting the *first* problem found
  (exit 2 here) would let a CI gate stop at `OVER` and never surface the undeclared job.
- Edge cases pinned: `realized === ceiling` is PASS (inclusive, not `<`); a job whose
  dimension differs from the declaration is UNDECLARED, not PASS.

## AT-2 Deleting the expensive row must not be a way to pass

- Fixtures: `d.pair.json` + `j.absent_e2e.json` (journal accounts for `unit-tests` only).
- Pass: **exit 3**, and the `e2e-suite` row reads `declared 1800 | realized - | ABSENT`.
- Why: if a declared job that never appears in the journal were treated as fine, the
  cheapest way to satisfy the gate would be to stop emitting the expensive job's row.
  This is the one criterion the current engine already implements
  (`src/plan.js` line ~87, `VERDICT.ABSENT`).
- Edge case pinned: the owed ceiling stays visible on an ABSENT row, so a reviewer can
  tell "never ran" from "ran cheap".

## AT-3 Unmodeled input fails closed - currently FAILING (this is the demo of the gap)

- Fixtures: `d.unmodeled_topkey.json` (`"defaults"`), `d.unmodeled_rowkey.json`
  (`"enforce": "block"`), `j.unmodeled_topkey.json` (`"unmodeled_key": 9`).
- Pass: each of the three **exits 4**, never 0.
- Measured today (v18.19.1, `node src/index.js check ...`): all three **exit 0 / CLEAN**.
  The engine already refuses an unmodeled *value* (`realized: "1"` -> exit 4, pinned by
  the 4th assertion in the same test) but silently drops an unmodeled *key*.
- Why it matters: a declaration is a review artifact. A reviewer who reads
  `"defaults": {"wall_clock_s": 10}` or `"enforce": "block"` believes something is being
  gated; the CLI reports CLEAN. This does **not** let an overspend through (the offending
  row would still be UNDECLARED or OVER), so it is a trust/review defect rather than a
  wrong verdict - hence a quality-debt card, not a release blocker.
- Remediation shape: allowlist the modeled keys (`declaration: {schema_version, jobs}`,
  `job row: {job, dimension, ceiling, owner, reason}`, `journal: {schema_version, run, rows}`,
  `journal row: {job, dimension, realized}`) and return exit 4 with the offending key named,
  mirroring how `compose-rehearse` routes an unmodeled key to INCOMPLETE.

## Pass/fail criteria for the card

- **build-ready** when AT-1 and AT-2 pass (they do) and AT-3's three assertions pass.
- AT-3 failing is the "fails before implementation" signal this card asked for; it is
  expected to fail until the unmodeled-key guard lands.
