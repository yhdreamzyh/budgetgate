// budgetgate - failure-path regression tests (Bug Hunter, card project-implementation-02-41a8bff1).
//
// Additive to test/plan.test.js (Implementation Lead). Scope of THIS file:
//   missing config, malformed config, path boundaries, invalid CLI args,
//   deliberately weak inputs, and the exit-code PRECEDENCE.
//
// Contract under test (documented in src/plan.js usage()):
//   0 clean | 2 over | 3 unaccounted (UNDECLARED or ABSENT) | 4 malformed;
//   precedence 4 > 3 > 2 > 0.
//
// Every negative path must be fail-closed AND deterministic: exit 4 (never 0),
// a MALFORMED diagnostic, no stack trace, identical output on a second run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'src', 'plan.js');
const fix = (n) => path.join(root, 'test', 'fixtures', n);
const ex = (n) => path.join(root, 'examples', n);
const missing = path.join(root, 'test', 'fixtures', 'does-not-exist.json');

function run(args) {
  const r = spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });
  assert.equal(r.error, undefined, `spawn failed: ${r.error && r.error.message}`);
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}
const check = (declaration, journal) => run(['check', declaration, '--journal', journal]);

// fail-closed assertion shared by every negative path
function failClosed(r, label) {
  const both = r.out + r.err;
  assert.equal(r.code, 4, `${label}: expected exit 4, got ${r.code}\n${both}`);
  assert.match(both, /MALFORMED/, `${label}: expected a MALFORMED diagnostic\n${both}`);
  assert.doesNotMatch(r.out, /exit: 0\b/, `${label}: a failing run must never print exit: 0`);
  assert.doesNotMatch(both, /\n\s+at\s+\S/, `${label}: must not leak a stack trace\n${both}`);
}

function withTempJson(contents, fn) {
  const p = path.join(os.tmpdir(), `budgetgate-fx-${process.pid}-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(p, typeof contents === 'string' ? contents : JSON.stringify(contents));
  try { return fn(p); } finally { try { unlinkSync(p); } catch { /* best effort */ } }
}

// --- missing config / path boundaries ---------------------------------------

test('missing declaration file -> exit 4, names the path', () => {
  const r = check(missing, ex('journal.pass.json'));
  failClosed(r, 'missing declaration');
  assert.match(r.out, /cannot read/);
  assert.match(r.out, /does-not-exist\.json/);
});

test('missing journal file -> exit 4', () => {
  failClosed(check(ex('plan.json'), missing), 'missing journal');
});

test('a directory passed as --journal -> exit 4, not a crash', () => {
  failClosed(check(ex('plan.json'), root), 'directory as journal');
});

test('a failing run is deterministic: same code and byte-identical output twice', () => {
  const a = check(missing, ex('journal.pass.json'));
  const b = check(missing, ex('journal.pass.json'));
  assert.equal(a.code, b.code);
  assert.equal(a.out, b.out);
  assert.equal(a.err, b.err);
});

// --- malformed config -------------------------------------------------------

test('declaration that is not valid JSON -> exit 4', () => {
  const r = check(fix('declaration.bad-json.json'), ex('journal.pass.json'));
  failClosed(r, 'bad-json declaration');
  assert.match(r.out, /not valid JSON/);
});

test('journal that is not valid JSON -> exit 4', () => {
  const r = check(ex('plan.json'), fix('journal.bad-json.json'));
  failClosed(r, 'bad-json journal');
  assert.match(r.out, /not valid JSON/);
});

test('declaration that is a JSON array (not an object) -> exit 4', () => {
  const r = check(fix('declaration.array.json'), ex('journal.pass.json'));
  failClosed(r, 'array declaration');
  assert.match(r.out, /not a JSON object/);
});

test('unknown declaration schema_version -> exit 4', () => {
  const r = check(fix('declaration.schema-unknown.json'), ex('journal.pass.json'));
  failClosed(r, 'unknown declaration schema');
  assert.match(r.out, /schema_version/);
});

test('declaration.jobs empty -> exit 4', () => {
  const r = check(fix('declaration.empty-jobs.json'), ex('journal.pass.json'));
  failClosed(r, 'empty jobs');
  assert.match(r.out, /non-empty array/);
});

test('duplicate (job, dimension) in the declaration -> exit 4', () => {
  const r = check(fix('declaration.dup-key.json'), ex('journal.pass.json'));
  failClosed(r, 'duplicate declaration key');
  assert.match(r.out, /duplicate declaration key/);
});

test('journal.rows is not an array -> exit 4', () => {
  const r = check(ex('plan.json'), fix('journal.rows-not-array.json'));
  failClosed(r, 'rows not array');
  assert.match(r.out, /rows must be an array/);
});

// --- deliberately weak inputs ----------------------------------------------

test('whitespace-only job name -> exit 4', () => {
  const r = check(fix('declaration.weak-input.json'), ex('journal.pass.json'));
  failClosed(r, 'whitespace job');
  assert.match(r.out, /job must be a non-empty string/);
});

test('negative ceiling -> exit 4', () => {
  const r = check(fix('declaration.negative-ceiling.json'), ex('journal.pass.json'));
  failClosed(r, 'negative ceiling');
  assert.match(r.out, /ceiling must be a number >= 0/);
});

test('journal realized given as a numeric string -> exit 4 (no silent coercion)', () => {
  const r = check(ex('plan.json'), fix('journal.string-realized.json'));
  failClosed(r, 'string realized');
  assert.match(r.out, /realized must be a number >= 0/);
});

test('journal row missing dimension -> exit 4', () => {
  failClosed(check(ex('plan.json'), fix('journal.missing-dimension.json')), 'missing dimension');
});

test('ceiling exactly 0 with realized 0 is a PASS (0 is a ceiling, not "absent")', () => {
  withTempJson({ schema_version: 'budgetgate.declaration.v1', jobs: [{ job: 'zero', dimension: 'd', ceiling: 0, owner: 'o', reason: 'r' }] }, (d) => {
    withTempJson({ schema_version: 'budgetgate.journal.v1', rows: [{ job: 'zero', dimension: 'd', realized: 0 }] }, (j) => {
      const r = run(['check', d, '--journal', j]);
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /zero\s+\|\s+d\s+\|\s+0\s+\|\s+0\s+\|\s+PASS/);
    });
  });
});

// --- invalid CLI args -------------------------------------------------------

test('invalid invocations fail closed (exit 4); --help/-h exit 0', () => {
  assert.equal(run(['check']).code, 4, 'check with no args');
  assert.equal(run(['check', ex('plan.json')]).code, 4, 'check without --journal');
  assert.equal(run(['check', ex('plan.json'), '--journal']).code, 4, 'check with dangling --journal');
  assert.equal(run(['check', '--journal', ex('journal.pass.json')]).code, 4, '--journal used as declaration');
  assert.equal(run(['plan']).code, 4, 'plan without a path');
  assert.equal(run([]).code, 4, 'no arguments at all');
  assert.equal(run(['definitely-not-a-subcommand']).code, 4, 'unknown token treated as a path must fail closed');
  assert.equal(run(['--help']).code, 0);
  assert.equal(run(['-h']).code, 0);
});

// --- check must CONSUME its argv, not merely find a --journal operand --------
// Rationale (argv fail-open, card budgetgate-01): the check branch used to accept any token
// after `--journal <value>`, so a typo'd CI flag was dropped while the gate still printed
// CLEAN -> the silent pass the exit contract forbids. A probe that only puts the unknown
// token BEFORE the operand goes green for the wrong reason (args[1] becomes a nonexistent
// path); these pin the tail, which is where the real gap was.
test('check refuses ANY unconsumed argv token, not just a missing operand (never a silent pass)', () => {
  const valid = ['check', ex('plan.json'), '--journal', ex('journal.pass.json')];
  assert.equal(run(valid).code, 0, 'the modeled invocation still runs');
  const refused = [
    [...valid, '--bogus'],                       // trailing unknown flag  -> was rc 0
    [...valid, 'extra'],                         // trailing positional    -> was rc 0
    [...valid, '--journal'],                     // dangling second operand-> was rc 0
    [...valid, '--journal', ex('journal.over.json')], // duplicated flag  -> was rc 0
    ['check', ex('plan.json'), '--bogus', '--journal', ex('journal.pass.json')], // unknown token before operand
  ];
  for (const argv of refused) {
    const r = run(argv);
    assert.equal(r.code, 4, `expected exit 4 for: ${argv.join(' ')}\n${r.out}${r.err}`);
    assert.doesNotMatch(r.out, /exit: 0\b/, `a refused invocation must not print exit: 0: ${argv.join(' ')}`);
    assert.doesNotMatch(r.out, /verdict: CLEAN/, `a refused invocation must not emit a CLEAN verdict: ${argv.join(' ')}`);
    assert.match(r.out + r.err, /malformed invocation|MALFORMED/, `expected a malformed diagnostic: ${argv.join(' ')}`);
  }
  // the two probes that already failed closed must keep failing closed (correct code, and now
  // for a named reason rather than a missing operand / nonexistent path)
  assert.equal(run(['check', ex('plan.json'), '--jurnal', ex('journal.pass.json')]).code, 4, 'misspelled flag');
  assert.equal(run(['check', '--bogus', ex('plan.json'), '--journal', ex('journal.pass.json')]).code, 4, 'flag before declaration');
});

// --- exit-code precedence (unspecified in the selection snapshot) -----------

test('precedence: UNDECLARED outranks OVER -> exit 3, and the OVER row is still printed', () => {
  const r = check(fix('declaration.mixed.json'), fix('journal.mixed.undeclared-and-over.json'));
  assert.equal(r.code, 3, r.out);
  assert.match(r.out, /counts: PASS=0 OVER=1 UNDECLARED=1 ABSENT=1/);
  assert.match(r.out, /a\s+\|\s+d\s+\|\s+10\s+\|\s+11\s+\|\s+OVER/);
  assert.match(r.out, /b\s+\|\s+d\s+\|\s+-\s+\|\s+1\s+\|\s+UNDECLARED/);
});

test('precedence: ABSENT outranks OVER -> exit 3', () => {
  const r = check(fix('declaration.mixed.json'), fix('journal.mixed.over-and-absent.json'));
  assert.equal(r.code, 3, r.out);
  assert.match(r.out, /counts: PASS=0 OVER=1 UNDECLARED=0 ABSENT=1/);
});

test('precedence: OVER with every job accounted for -> exit 2', () => {
  const r = check(fix('declaration.mixed.json'), fix('journal.mixed.over-only.json'));
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /counts: PASS=1 OVER=1 UNDECLARED=0 ABSENT=0/);
});

// --- additional adversarial coverage (Bug Hunter, card project-implementation-02-41a8bff1) ---
// Rationale: the first block covered the --journal side of each boundary; these pin the
// symmetric declaration-side path, the empty/string JSON shapes, the declaration-side
// coercion skip, and the property that a failing run never emits a half verdict table.

test('a directory passed as the DECLARATION (not just --journal) -> exit 4, not a crash', () => {
  const r = check(root, ex('journal.pass.json'));
  failClosed(r, 'directory as declaration');
  assert.match(r.out, /cannot read/);
});

test('a zero-byte declaration file -> exit 4 (empty is malformed, never a silent pass)', () => {
  withTempJson('', (p) => {
    const r = check(p, ex('journal.pass.json'));
    failClosed(r, 'empty declaration');
    assert.match(r.out, /not valid JSON/);
  });
});

test('a declaration that is a bare JSON string -> exit 4', () => {
  withTempJson('"hello"', (p) => {
    const r = check(p, ex('journal.pass.json'));
    failClosed(r, 'string declaration');
    assert.match(r.out, /not a JSON object/);
  });
});

test('a journal that is a bare JSON string -> exit 4', () => {
  withTempJson('"hi"', (p) => {
    const r = check(ex('plan.json'), p);
    failClosed(r, 'string journal');
    assert.match(r.out, /not a JSON object/);
  });
});

test('declaration ceiling given as a numeric string -> exit 4 (no silent coercion)', () => {
  withTempJson(
    { schema_version: 'budgetgate.declaration.v1', jobs: [{ job: 'x', dimension: 'd', ceiling: '600', owner: 'o', reason: 'r' }] },
    (p) => {
      const r = check(p, ex('journal.pass.json'));
      failClosed(r, 'string ceiling');
      assert.match(r.out, /ceiling must be a number >= 0/);
    }
  );
});

test('journal realized negative -> exit 4', () => {
  withTempJson(
    { schema_version: 'budgetgate.journal.v1', rows: [{ job: 'unit-tests', dimension: 'wall_clock_s', realized: -1 }] },
    (p) => {
      const r = check(ex('plan.json'), p);
      failClosed(r, 'negative realized');
      assert.match(r.out, /realized must be a number >= 0/);
    }
  );
});

test('a malformed run prints no partial verdict table (a CI cannot parse a half table)', () => {
  const r = check(missing, ex('journal.pass.json'));
  assert.equal(r.code, 4, r.out + r.err);
  const both = r.out + r.err;
  assert.doesNotMatch(both, /declared\s*\|\s*realized/, 'a failing run must not emit the verdict table');
  assert.doesNotMatch(both, /^exit: 0$/m);
});
