// budgetgate - fail-closed DEFAULTS: an unmodeled key, or a dry-run invocation handed a
// journal it would otherwise ignore, must exit 4 instead of passing quietly.
//
// Contract: docs/operations.md "Safe defaults (each asserted by `npm test`, not by convention)"
// and the AT-3 arm of the Test Designer's black-box suite (acceptance/at.acceptance.js): a
// field a reviewer believes is gating must never be dropped in silence. A `defaults:` block
// reads as a global ceiling, so ignoring it would make "never a silent pass" false.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'src', 'plan.js');
const ex = (n) => path.join(root, 'examples', n);

function run(args) {
  const r = spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });
  assert.equal(r.error, undefined, `spawn failed: ${r.error && r.error.message}`);
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}
const check = (declaration, journal) => run(['check', declaration, '--journal', journal]);

function withTempJson(contents, fn) {
  const p = path.join(os.tmpdir(), `budgetgate-fx-${process.pid}-${Math.random().toString(36).slice(2)}.json`);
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

function failClosed(r, label) {
  const both = r.out + r.err;
  assert.equal(r.code, 4, `${label}: expected exit 4, got ${r.code}\n${both}`);
  assert.match(both, /MALFORMED/, `${label}: expected a MALFORMED diagnostic\n${both}`);
  assert.doesNotMatch(r.out, /exit: 0\b/, `${label}: a failing run must never print exit: 0\n${both}`);
}

test('unmodeled declaration top-level key ("defaults") -> exit 4, named, never CLEAN', () => {
  withTempJson(
    {
      schema_version: 'budgetgate.declaration.v1',
      defaults: { wall_clock_s: 900 },
      jobs: [{ job: 'unit-tests', dimension: 'wall_clock_s', ceiling: 600, owner: 'ci-rota', reason: 'r' }]
    },
    (p) => {
      const r = check(p, ex('journal.pass.json'));
      failClosed(r, 'unmodeled declaration top-level key');
      assert.match(r.out, /unmodeled key "defaults"/);
    }
  );
});

test('unmodeled declaration row key ("enforce") -> exit 4, named', () => {
  withTempJson(
    {
      schema_version: 'budgetgate.declaration.v1',
      jobs: [
        {
          job: 'unit-tests',
          dimension: 'wall_clock_s',
          ceiling: 600,
          owner: 'ci-rota',
          reason: 'r',
          enforce: 'block'
        }
      ]
    },
    (p) => {
      const r = check(p, ex('journal.pass.json'));
      failClosed(r, 'unmodeled declaration row key');
      assert.match(r.out, /declaration\.jobs\[0\] has unmodeled key "enforce"/);
    }
  );
});

test('unmodeled journal top-level key -> exit 4, named', () => {
  withTempJson(
    { schema_version: 'budgetgate.journal.v1', unmodeled_key: 9, rows: [{ job: 'unit-tests', dimension: 'wall_clock_s', realized: 1 }] },
    (p) => {
      const r = check(ex('plan.json'), p);
      failClosed(r, 'unmodeled journal top-level key');
      assert.match(r.out, /journal has unmodeled key "unmodeled_key"/);
    }
  );
});

test('the one modeled optional key ("run") is still accepted; a malformed one is refused', () => {
  assert.equal(check(ex('plan.json'), ex('journal.pass.json')).code, 0, 'journal.pass.json carries run: and must stay CLEAN');
  withTempJson({ schema_version: 'budgetgate.journal.v1', run: 7, rows: [] }, (p) => {
    const r = check(ex('plan.json'), p);
    assert.equal(r.code, 4, 'a non-string run label is refused');
    assert.match(r.out, /journal\.run must be a non-empty string/);
  });
});

test('a dry-run invocation handed a journal fails closed instead of ignoring it', () => {
  assert.equal(run([ex('plan.json')]).code, 0, 'the documented demo path stays exit 0');
  assert.equal(run(['plan', ex('plan.json')]).code, 0);
  assert.equal(run([ex('plan.json'), ex('journal.over.json')]).code, 4, 'a second positional arg on the no-verb path must fail closed');
  assert.equal(run(['plan', ex('plan.json'), ex('journal.over.json')]).code, 4);
});

// The `check` branch must consume argv, not merely find an operand. A typo'd CI flag that is
// dropped while the gate still prints CLEAN is the silent pass the exit contract forbids, so the
// probes below put the stray token AFTER the operand. A leading unknown flag also exits 4, but for
// a different reason (its operand is missing), so a suite that only tests that shape can be green
// while the trailing-token hole is open.
const CHECK_ARGV_REFUSALS = [
  ['--bogus after the operand', ['check', ex('plan.json'), '--journal', ex('journal.pass.json'), '--bogus'], /unexpected argument "--bogus"/],
  ['extra positional after the operand', ['check', ex('plan.json'), '--journal', ex('journal.pass.json'), 'extra'], /unexpected argument "extra"/],
  [
    'duplicate --journal (first-wins is refused)',
    ['check', ex('plan.json'), '--journal', ex('journal.pass.json'), '--journal', ex('journal.over.json')],
    /unexpected argument "--journal"/
  ],
  [
    'leading unknown flag is refused, not read as a declaration',
    ['check', '--bogus', ex('plan.json'), '--journal', ex('journal.over.json')],
    /unexpected argument|must not start with/
  ]
];

for (const [label, argv, reason] of CHECK_ARGV_REFUSALS) {
  test(`check refuses an unconsumed token: ${label}`, () => {
    const r = run(argv);
    const both = r.out + r.err;
    assert.equal(r.code, 4, `${label}: expected exit 4, got ${r.code} :: ${both}`);
    assert.match(both, /malformed/i, `${label}: expected a malformed-invocation diagnostic`);
    assert.match(both, reason, `${label}: the diagnostic must name the offending token`);
    assert.doesNotMatch(r.out, /exit: 0/, `${label}: a dropped flag must never read as CLEAN`);
    assert.doesNotMatch(both, /cannot read/, `${label}: must be refused by the argv guard, not by an ENOENT on the flag`);
  });
}

test('the documented check forms are untouched by the argv guard', () => {
  assert.equal(check(ex('plan.json'), ex('journal.pass.json')).code, 0, 'pass stays 0');
  assert.equal(check(ex('plan.json'), ex('journal.over.json')).code, 2, 'over stays 2');
  assert.equal(check(ex('plan.json'), ex('journal.mixed.json')).code, 3, 'mixed stays 3');
});

test('operand-level failures are not the trailing-token guard (false-security cases)', () => {
  // Both exit 4, but because check never saw its --journal operand - not because a stray token was
  // refused. A suite that shipped only these would be green while the trailing-token hole was open.
  assert.match(run(['check', ex('plan.json'), '--journal']).out, /check needs/);
  assert.match(run(['check', '--journal', ex('journal.pass.json')]).out, /check needs|unexpected argument|must not start with/);
});
