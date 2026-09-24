import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const run = (journal) =>
  spawnSync(process.execPath, ['src/plan.js', 'check', 'examples/plan.json', '--journal', journal], {
    encoding: 'utf8'
  });

test('mixed OVER + UNDECLARED journal exits 3: exit 2 alone never means "only over"', () => {
  const r = run('examples/journal.mixed.json');
  const m = /counts: PASS=(\d+) OVER=(\d+) UNDECLARED=(\d+) ABSENT=(\d+)/.exec(r.stdout);
  assert.ok(m, 'check prints a machine-readable counts line');
  assert.ok(Number(m[2]) >= 1, 'fixture carries at least one OVER');
  assert.ok(Number(m[3]) >= 1, 'fixture carries at least one UNDECLARED');
  assert.equal(r.status, 3, 'severity precedence 3 > 2 is pinned by a fixture, not only documented');
});
