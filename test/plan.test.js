import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'src', 'plan.js');
const fixture = (name) => path.join(root, 'examples', name);

function run(args) {
  const r = spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });
  assert.equal(r.error, undefined, `spawn failed: ${r.error}`);
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

const check = (declaration, journal) => run(['check', fixture(declaration), '--journal', fixture(journal)]);

function withTempFile(contents, fn) {
  const p = path.join(os.tmpdir(), `budgetgate-${process.pid}-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(p, JSON.stringify(contents));
  try {
    return fn(p);
  } finally {
    try {
      unlinkSync(p);
    } catch {
      /* best effort */
    }
  }
}

test('table header is exactly the documented five columns', () => {
  const { out } = check('plan.json', 'journal.pass.json');
  // Find the table header by value, not by position: the report has preamble lines above it.
  const header = out
    .split('\n')
    .find((line) => line.split('|').map((s) => s.trim()).join(',') === 'job,dimension,declared,realized,verdict');
  assert.ok(header, `header line not found in:\n${out}`);
});

test('happy path: every declared job accounted for and within ceiling -> exit 0', () => {
  const { code, out } = check('plan.json', 'journal.pass.json');
  assert.equal(code, 0);
  assert.match(out, /counts: PASS=4 OVER=0 UNDECLARED=0 ABSENT=0/);
  assert.match(out, /^exit: 0$/m);
  assert.match(out, /verdict: CLEAN/);
});

test('over ceiling -> exit 2 and the offending job is named', () => {
  const { code, out } = check('plan.json', 'journal.over.json');
  assert.equal(code, 2);
  assert.match(out, /docker-build\s+\|\s+runner_minutes\s+\|\s+20\s+\|\s+26\s+\|\s+OVER/);
  assert.match(out, /counts: PASS=3 OVER=1 UNDECLARED=0 ABSENT=0/);
});

test('a job that ran without a declaration -> exit 3', () => {
  const { code, out } = check('plan.json', 'journal.undeclared.json');
  assert.equal(code, 3);
  assert.match(out, /nightly-benchmark\s+\|\s+wall_clock_s\s+\|\s+-\s+\|\s+5400\s+\|\s+UNDECLARED/);
});

test('discriminating check: the passing journal minus one row flips 0 -> 3 as ABSENT', () => {
  // This is the perturbation probe. A row count alone would not distinguish "gate works"
  // from "gate never looks"; deleting the expensive job's line must not be a way to pass.
  const pass = check('plan.json', 'journal.pass.json');
  assert.equal(pass.code, 0);
  const truncated = check('plan.json', 'journal.truncated.json');
  assert.equal(truncated.code, 3, 'dropping a job from the journal must not pass the gate');
  assert.match(truncated.out, /e2e-suite\s+\|\s+wall_clock_s\s+\|\s+1800\s+\|\s+-\s+\|\s+ABSENT/);
  assert.match(truncated.out, /counts: PASS=3 OVER=0 UNDECLARED=0 ABSENT=1/);
});

test('journal.truncated.json is exactly journal.pass.json minus one row', () => {
  const pass = JSON.parse(readFileSync(fixture('journal.pass.json'), 'utf8'));
  const trunc = JSON.parse(readFileSync(fixture('journal.truncated.json'), 'utf8'));
  const missing = pass.rows.filter((r) => !trunc.rows.some((t) => t.job === r.job && t.dimension === r.dimension));
  assert.deepEqual(missing.map((r) => r.job), ['e2e-suite']);
});

test('unknown journal schema_version -> exit 4, never a silent pass', () => {
  withTempFile({ schema_version: 'budgetgate.journal.v2', rows: [] }, (p) => {
    const { code, out } = run(['check', fixture('plan.json'), '--journal', p]);
    assert.equal(code, 4);
    assert.match(out, /MALFORMED/);
  });
});

test('duplicate (job, dimension) in the journal -> exit 4 instead of silent last-wins', () => {
  withTempFile(
    {
      schema_version: 'budgetgate.journal.v1',
      rows: [
        { job: 'docker-build', dimension: 'runner_minutes', realized: 5 },
        { job: 'docker-build', dimension: 'runner_minutes', realized: 99 }
      ]
    },
    (p) => {
      const { code, out } = run(['check', fixture('plan.json'), '--journal', p]);
      assert.equal(code, 4);
      assert.match(out, /duplicate journal key/);
    }
  );
});

test('a declaration row without owner or reason -> exit 4', () => {
  withTempFile({ schema_version: 'budgetgate.declaration.v1', jobs: [{ job: 'x', dimension: 'y', ceiling: 1 }] }, (p) => {
    const { code, out } = run(['check', p, '--journal', fixture('journal.pass.json')]);
    assert.equal(code, 4);
    assert.match(out, /owner must be a non-empty string/);
  });
});

test('ceiling is inclusive: realized === ceiling is PASS', () => {
  withTempFile(
    {
      schema_version: 'budgetgate.journal.v1',
      rows: [{ job: 'unit-tests', dimension: 'wall_clock_s', realized: 600 }]
    },
    (p) => {
      const { code, out } = run(['check', fixture('plan.json'), '--journal', p]);
      // three other jobs are now ABSENT, so the run is unaccounted: 3, and the boundary row is PASS
      assert.equal(code, 3);
      assert.match(out, /unit-tests\s+\|\s+wall_clock_s\s+\|\s+600\s+\|\s+600\s+\|\s+PASS/);
    }
  );
});

test('demo path (npm run demo) prints model, blast radius, dry-run plan, rollback, upgrade note -> exit 0', () => {
  const { code, out } = run([fixture('plan.json')]);
  assert.equal(code, 0);
  for (const needle of ['operational model', 'blast radius', 'safe defaults', 'dry-run plan', 'rollback path', 'upgrade note']) {
    assert.ok(out.includes(needle), `demo output is missing: ${needle}`);
  }
});

test('a malformed invocation exits 4 rather than doing nothing quietly', () => {
  assert.equal(run(['check']).code, 4);
  assert.equal(run([]).code, 4);
  assert.equal(run(['--help']).code, 0);
});
