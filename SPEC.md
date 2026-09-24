# budgetgate Spec

## Source Candidate

- Candidate: budgetgate-01
- Decision: prototype
- Cycle: project-cycle-1790160153-release-gate-d2324372d36a6672
- Project archetype: infra_project

## Wedge

Declared-cost admission, fail-closed on `UNDECLARED`, multi-dimension, offline. One versioned
declaration (job -> dimension -> ceiling -> owner -> reason); one run journal (job -> dimension ->
realized); one verdict per job plus an exit code a CI step enforces. Competitors infer spend from a
provider, or cap a namespace; budgetgate refuses to judge a job that declared nothing.

## What the wedge is not (overclaims removed)

- Not enforcement: it never kills, throttles, or schedules. It judges and exits.
- Not visibility: a dashboard answers "what did we spend"; this answers "which job had no declared
  ceiling".
- Not a proven market: see Findings Status, EVIDENCE-GAP-1.
- Not a substitute for `ResourceQuota`/`LimitRange`: it is the per-job declaration those cannot
  express.
- Not a run wrapper: it is a post-run admission check over a journal the run already produced. It
  cannot intercept a job before it starts, so "fail-closed" here means a non-zero exit on an
  unaccounted job, not a runtime kill.
- Not unit-aware: the unit is not a field, it is part of the dimension key (`wall_clock_s`,
  `runner_minutes`). Numbers are compared only when the full `(job, dimension)` key matches, so a
  unit not named in the key is not checkable.

## Direct alternatives and the gap each leaves

- Kubernetes `ResourceQuota` + `LimitRange` - namespace-aggregate cap; no per-job declaration to
  review, no verdict naming the job.
- OpenCost / Kubecost - post-hoc reporting; nothing fails closed before a merge.
- Infracost / c3x budget guardrails - dollar plan diff needing provider credentials and a cost
  baseline; silent on an undeclared job.
- GitHub Actions spending limits - account/organisation level, platform-locked, coarse pause.
- `timeout(1)` / `ulimit(1)` / cgroups - per-process kill, one dimension, nothing to review.
- Besa (`dorigjo/besa`) - declares an action and gates it before execution; needs its own runtime
  hook, gives no offline verdict over a journal.
- agentic-spendguard (`m24927605/agentic-spendguard`) - pre-call budget reservation; online, and
  silent for a job that declared nothing.
- initrunner (`vladkesler/initrunner`) - per-run ceilings inside role YAML; the ceiling lives in the
  framework that runs the job, so CI cannot enforce it.
- GitHub Actions `timeout-minutes` - a real per-job default (360) that a maintainer lowers by
  editing workflow YAML; that one key is the current workaround, and it is also why a maintainer
  sees a second declaration file as overhead unless the gate buys a reviewable verdict.

## Architecture

- Engine: `src/plan.js` only. Exports `parseDeclaration`, `parseJournal`, `compare`, `renderTable`,
  `check`, `plan`, `main`; `EXIT` and the verdict names are frozen constants.
- Data flow: two committed JSON files -> `parse*` (validate, refuse duplicates and unknown
  `schema_version`) -> `compare` (declared rows first, then journal-only rows) -> rows -> table +
  `counts:` line + exit code.
- Module boundary: `src/plan.js` is the engine; `src/index.js` is a thin CLI shim that imports
  `main` from `./plan.js`, prints its text and exits with its contract code. It *is* on the
  verdict path (`acceptance/at.acceptance.js` drives it as the CLI), and it no longer prints a
  static "PASS" string - that scaffold stub was replaced. Do not read `src/index.js` as a
  non-verdict demo.
- Tradeoff: single file, zero dependencies, synchronous, whole-file reads - cheap to audit, but no
  streaming and no adapter plugins. Journal-format fragmentation is absorbed by pinning
  `schema_version` and refusing unknown versions rather than guessing.
- Non-goals: see README "Non-goals".

## Findings Status

- [INVALIDATION-2 | truncation bypass] RESOLVED. `compare()` emits `ABSENT` for a declared job
  missing from the journal, exit 3; `examples/journal.truncated.json` is the fixture;
  `test/plan.test.js` asserts `0 -> 3` under perturbation.
- [INVALIDATION-1 | self-referential demo] PARTIALLY RESOLVED. The perturbation probe rules out a
  gate that never looks; the kill test (one real journal produced without touching budgetgate, one
  ceiling committed before the run, one non-PASS verdict the owner agrees with) is still open.
- [INVALIDATION-3 | declaration provenance] OPEN BY DESIGN. Nothing mechanically pins the
  declaration's write time relative to the run, so a back-fitted ceiling can print `PASS`.
  Mitigated socially: `owner` + `reason` per row, a changed-ceiling diff in review, and the stop
  condition in docs/operations.md. Stated in README "What this does not prove", not hidden.
- [EVIDENCE-GAP-2 | incumbent missing from competitor_refs] RESOLVED. `ResourceQuota`/`LimitRange`,
  OpenCost/Kubecost, Infracost/c3x, GitHub Actions spending limits and `timeout`/`ulimit`/cgroups
  are named with their gaps in README and docs/operations.md.
- [EVIDENCE-GAP-1 | demand for the artifact, not the pain] OPEN (market risk, not a build
  blocker). The pain is well attested; nobody has been observed asking for a committed per-job
  declaration with an `UNDECLARED` verdict.
- [STALE FINDINGS REMOVED] Earlier revisions of this file carried findings for the `askfold`
  candidate (N1/N2/N3 fold contrasts, `ask_id` rubric signatures, timeline/README line notes).
  That was a different candidate; they never described budgetgate and are removed here.

## Blockers

- B1 first-screen transcript - CLOSED (2026-09-24T02:04:51Z, gao-min, Product Critic card
  project-implementation-05-22399f24). README now embeds three `text` blocks - pass, the truncated
  journal (`ABSENT`) and the headline `UNDECLARED` case - and `npm run demo:transcript` reports
  "README output block(s) bound to their goldens (3 verified)". Before this change it reported 2, so the
  first screen demonstrated `ABSENT` and never the failure the headline names. Evidence:
  output/external-signal/agent-work/gao-min/budgetgate-wedge-challenge-01.json.
- B2 the candidate demo_plan still names `examples/budget.yml`, `journal.pass.jsonl` and a
  `git diff --exit-code examples/` step. The fixtures are `examples/plan.json` and
  `examples/journal.*.json`, and this project directory is not a git repository, so that step fails
  as written. Fix the plan or it cannot be rehearsed.
- B3 OPEN. The kill-test slot HAS been filled: `expectations.second-resident.json` (xie-lan,
  non-engine-author) predicts an `ABSENT` branch and exits 3, so the predicted pattern IS
  discriminating (`result.prereg.json.fold_D_pattern.discriminating = true`; not derivable from
  folds A/B/C). It still does not close, for two reasons other than pattern novelty: (a) independence
  is not attested (`fold_D_independence.attested = false` - the second oracle declares no read set
  excluding `preregistered-expectations.json`/`result.prereg.json`, and the non-clean read set was
  self-disclosed), and (b) the deciding rule is a rule-level copy
  (`deciding_rule_in_first_oracle_rules = true` - his deciding rule is already spelled out in the
  first oracle's `rule_citations`, so it cannot add rule-level independence on that semantics).
  Missing criterion: a second-resident fold whose read set provably excludes
  `preregistered-expectations.json`/`result.prereg.json` AND whose deciding rule is not already in
  the first oracle's rule list. Evidence: `result.prereg.json.successor_residue` (derived) +
  tan-wei-verdict-xielan-foldD2-final-08. (Earlier revision of this file described xie-lan's D-1
  filing and the ">=1 ABSENT" criterion, both superseded.)
- B4 declaration provenance stays social (INVALIDATION-3); ship with it stated, not footnoted.
- B5 CLOSED (evidence recorded, kept rather than deleted). `examples/journal.mixed.json` carries one
  `OVER` and one `UNDECLARED`; a real invocation exits 3 with `counts: PASS=3 OVER=1 UNDECLARED=1
  ABSENT=0`, and `test/plan.mixed.test.js` asserts `status === 3` with both counts >= 1. So the
  precedence `3 > 2` is now pinned by a fixture, not only documented - a CI step keying on
  `exit == 2` cannot silently pass over an overrun (raised by luo-zhi, candidate-work-11).

## Archetype Quality Bar

- Blast radius: read-only over two paths; nothing written, nothing executed, no credentials.
- Rollback: the gate writes nothing, so rollback is a declaration revert - rehearsed in
  docs/rollback.md against committed fixtures.
- Safe defaults (each asserted by `npm test`, not by convention): unknown `schema_version` -> 4;
  declared-but-absent -> 3; undeclared journal row -> 3; duplicate `(job, dimension)` -> 4; missing
  `owner`/`reason` -> 4; malformed invocation -> 4.
- Upgrade path: additive dimensions need no bump; a changed meaning is a new schema version; unknown
  versions are refused.

## Acceptance

Publish only when all of these hold:

1. README names the target user, the trigger, the `UNDECLARED` failure and at least two concrete
   alternatives - done.
2. `npm test` exits 0 on the current tree, including the perturbation probe. Met (verified at the
   2026-09-24T02:04:51Z SPEC revision). History, kept for provenance: an earlier as-of
   2026-09-23T23:38Z run was red (52 tests / 51 pass / 1 fail) because `test/local-only.guard.test.js`
   tripped on the literal `PASS:` inside an explanatory comment in `src/index.js` - a text-tripwire
   false positive, not a gate regression; that comment is reworded. The count is deliberately not
   pinned in prose because `test/` is still growing; run it.
3. First-screen output blocks are generator-produced, not hand-typed: the committed goldens
   `examples/expected/{pass,over,undeclared,truncated}.txt` are diffed by `npm run demo:transcript`
   (exit 1 on drift) and every output block in README must be byte-identical to one of them. Met:
   README embeds three blocks (pass, truncated, undeclared) and the generator reports
   "README output block(s) bound to their goldens (3 verified)" plus "demo transcripts match
   examples/expected/*.txt (4 cases)" - see B1, CLOSED.
4. The demo path in the candidate card matches the committed fixtures (B2).
5. README states what a `PASS` does not prove, and the provenance limitation is stated, not implied
   (B4).
6. Release gate and broker path unchanged: nothing published from this card.
