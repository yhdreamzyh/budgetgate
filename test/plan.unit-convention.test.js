// budgetgate - the unit convention, pinned by fixtures instead of prose.
//
// The gate compares two numbers only when the full (job, dimension) key matches exactly. The unit
// is not a field: it is baked into the dimension key (`wall_clock_s`, `runner_minutes`). Two
// consequences a reviewer should be able to regress-test:
//   1. a key carrying no unit at all is still compared, as bare numbers - 120 next to 3600 is an
//      overrun whatever the two scales were;
//   2. the same scale written under two different key names is never compared at all, it falls
//      through to UNDECLARED / ABSENT.
// README "What this does not prove" and SPEC "What the wedge is not" state this; these arms are
// the assertion behind those sentences.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'src', 'plan.js');
const fx = (n) => path.join(root, 'test', 'fixtures', n);

function check(declaration, journal) {
  const r = spawnSync(process.execPath, [cli, 'check', declaration, '--journal', journal], {
    cwd: root,
    encoding: 'utf8'
  });
  assert.equal(r.error, undefined, `spawn failed: ${r.error && r.error.message}`);
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

test('no unit in the key -> bare-number comparison: 120 vs 3600 is OVER, exit 2', () => {
  const r = check(fx('declaration.unit-unbound.json'), fx('journal.unit-unbound.json'));
  const m = /counts: PASS=(\d+) OVER=(\d+) UNDECLARED=(\d+) ABSENT=(\d+)/.exec(r.out);
  assert.ok(m, `check prints a machine-readable counts line\n${r.out}`);
  assert.equal(Number(m[2]), 1, `the 120 vs 3600 pair was compared as numbers\n${r.out}`);
  assert.equal(
    r.code,
    2,
    `OVER exits 2, i.e. the numbers WERE compared although the key names no unit\n${r.out}${r.err}`
  );
});

test('unit written into a different key name -> never compared (exit 3, not 2)', () => {
  const r = check(fx('declaration.unit-key-mismatch.json'), fx('journal.unit-key-mismatch.json'));
  const m = /counts: PASS=(\d+) OVER=(\d+) UNDECLARED=(\d+) ABSENT=(\d+)/.exec(r.out);
  assert.ok(m, `check prints a machine-readable counts line\n${r.out}`);
  assert.equal(
    Number(m[2]),
    0,
    `clock_s vs clock is not a comparison: no OVER verdict may appear\n${r.out}`
  );
  assert.equal(
    r.code,
    3,
    `the pair is unaccounted (UNDECLARED/ABSENT), so the run exits 3, not 2\n${r.out}${r.err}`
  );
});
