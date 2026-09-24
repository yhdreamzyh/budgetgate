// budgetgate acceptance tests - black-box, contract level.
//
// Why these are not in test/: test/*.test.js imports src/plan.js directly and is
// authored by the same loop that wrote the engine. These spawn the CLI as a
// subprocess, so they exercise the operator-visible contract (argv -> table +
// exit code) through a different code path. Run them with:
//
//   node --test acceptance/at.test.js
//
// They are deliberately NOT part of `npm test`: AT-3 is expected to FAIL until
// the unmodeled-key guard lands (see acceptance/budgetgate-acceptance.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const F = (n) => path.join(here, 'fixtures', n);
const CLI = path.join(root, 'src', 'index.js');

function run(args) {
  try {
    const out = execFileSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
    return { code: 0, out };
  } catch (err) {
    return { code: err.status === undefined ? -1 : err.status, out: String(err.stdout ?? '') };
  }
}

// Read one row of the printed table: "job | dimension | declared | realized | verdict"
function row(out, job, dimension) {
  for (const line of out.split('\n')) {
    const c = line.split('|').map((s) => s.trim());
    if (c.length === 5 && c[0] === job && c[1] === dimension) {
      return { declared: c[2], realized: c[3], verdict: c[4] };
    }
  }
  return null;
}
const check = (d, j) => run(['check', F(d), '--journal', F(j)]);

// ---------------------------------------------------------------------------
// AT-1  Worst-verdict precedence: the exit code is a declared fold over the
//       verdicts, not "the first thing that went wrong".
//       Contract: 4 (malformed) > 3 (UNDECLARED|ABSENT) > 2 (OVER) > 0 (CLEAN).
// ---------------------------------------------------------------------------
test('AT-1 a gating UNDECLARED outranks an OVER: exit 3, and the OVER row is still visible', () => {
  const r = check('d.pair.json', 'j.over_plus_undeclared.json');
  assert.equal(r.code, 3, 'exit must be the worst verdict (3), not the first found (2)');
  assert.equal(row(r.out, 'unit-tests', 'wall_clock_s').verdict, 'OVER');
  assert.equal(row(r.out, 'rogue-nightly', 'wall_clock_s').verdict, 'UNDECLARED');
});

test('AT-1 boundary: realized === ceiling is PASS (ceiling is inclusive) and exits 0', () => {
  const r = check('d.pair.json', 'j.exact_ceiling.json');
  assert.equal(r.code, 0);
  assert.equal(row(r.out, 'unit-tests', 'wall_clock_s').verdict, 'PASS');
  assert.equal(row(r.out, 'e2e-suite', 'wall_clock_s').verdict, 'PASS');
});

// ---------------------------------------------------------------------------
// AT-2  Deleting the expensive row must not be a way to pass. A declared job
//       the journal never accounts for is ABSENT and gating (exit 3).
// ---------------------------------------------------------------------------
test('AT-2 a declared job missing from the journal is ABSENT and gating, not "fine"', () => {
  const r = check('d.pair.json', 'j.absent_e2e.json');
  assert.equal(r.code, 3, 'silently dropping a declared job must not reach exit 0');
  const e2e = row(r.out, 'e2e-suite', 'wall_clock_s');
  assert.equal(e2e.verdict, 'ABSENT');
  assert.equal(e2e.declared, '1800', 'the owed ceiling stays visible on the ABSENT row');
  assert.equal(e2e.realized, '-', 'no realized value exists, so the cell is explicitly empty');
});

// ---------------------------------------------------------------------------
// AT-3  Unmodeled input fails closed. The engine already refuses an unmodeled
//       *value* (string realized -> exit 4); an unmodeled *key* is currently
//       accepted silently and reported CLEAN. A declaration field a reviewer
//       believes is gating must never be dropped in silence.
// ---------------------------------------------------------------------------
test('AT-3 unmodeled declaration top-level key (e.g. "defaults") -> exit 4, never CLEAN', () => {
  const r = check('d.unmodeled_topkey.json', 'j.mapped_ok.json');
  assert.equal(r.code, 4, 'an unmodeled top-level key must be refused, not ignored');
});

test('AT-3 unmodeled job-row key (e.g. "enforce") -> exit 4, never CLEAN', () => {
  const r = check('d.unmodeled_rowkey.json', 'j.mapped_ok.json');
  assert.equal(r.code, 4, 'an unmodeled job-row key must be refused, not ignored');
});

test('AT-3 unmodeled journal top-level key -> exit 4, never CLEAN', () => {
  const r = check('d.mapped.json', 'j.unmodeled_topkey.json');
  assert.equal(r.code, 4, 'an unmodeled journal key must be refused, not ignored');
});

test('AT-3 mapped-value guard already holds: a string realized is exit 4, and unknown schema is exit 4', () => {
  assert.equal(check('d.mapped.json', 'j.realized_string.json').code, 4);
  assert.equal(check('d.schema_unknown.json', 'j.mapped_ok.json').code, 4);
});
