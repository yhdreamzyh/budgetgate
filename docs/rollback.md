# budgetgate Rollback

## Invariant

The gate writes nothing, so there is no runtime state to undo. The only artifact that can drift
is the declaration file, and therefore rollback is a declaration revert - not a redeploy.

## Triggers

- `npm test` goes red, or one of the `examples/journal.*.json` fixtures stops producing its
  expected exit code.
- A ceiling changed in the same commit as the journal that exceeded it (after-the-fact ceiling).
- The exit-code contract changes without a `schema_version` bump.

## Steps

1. Restore the previous declaration:
   `git -C <project> checkout <last-good-rev> -- examples/plan.json`
   (or `git revert <commit>` when the bad declaration is already merged).
2. Re-run the gate against the restored declaration and the *same* journal:
   `node src/plan.js check examples/plan.json --journal examples/journal.over.json`
3. Record the before/after exit codes as rollback evidence, then re-open the ceiling change as a
   separate, reviewed commit that names its owner and reason.

## Rehearsal (offline, no network)

```
node src/plan.js check examples/plan.json --journal examples/journal.pass.json   # expect exit 0
node src/plan.js check examples/plan.json --journal examples/journal.over.json   # expect exit 2
node src/plan.js check examples/plan.json --journal examples/journal.undeclared.json  # expect 3
node src/plan.js check examples/plan.json --journal examples/journal.truncated.json   # expect 3
npm test
```

## What rollback does not do

It does not refund the overspend and it does not re-judge the run: it only restores the review
baseline so the ceiling debate happens in the open. The rollback path is rehearsed above with
committed fixtures, so a maintainer can confirm it works before trusting it.
