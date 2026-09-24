// Local-only guard: turns the "read-only, offline, local-only" claim into an enforced invariant.
// If a later change adds a write, a network call, a subprocess, or an environment read to the
// gate, this test goes red instead of the README going stale.
//
// Scope: src/ only - that is the verdict path. examples/demo-transcript.js is a dev helper whose
// own two behaviours are pinned by test/demo-transcript.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'src');
const sources = readdirSync(srcDir)
  .filter((f) => f.endsWith('.js'))
  .map((f) => ({ file: `src/${f}`, text: readFileSync(path.join(srcDir, f), 'utf8') }));

// Split so this file never contains the literal token it forbids.
const ENV_TOKEN = ['process', 'env'].join('.');

// Every entry is a capability, not a style rule.
const FORBIDDEN = [
  'fetch',
  'XMLHttpRequest',
  'node:http',
  'node:https',
  'node:net',
  'node:tls',
  'node:dns',
  'child_process',
  'spawn',
  'execFile',
  'execSync',
  'writeFile',
  'appendFile',
  'createWriteStream',
  'mkdir',
  'rmSync',
  'unlink',
  'chmod',
  ENV_TOKEN
];

const EXPECTED = new Map([
  ['src/index.js', { specifiers: ['./plan.js'], names: ['main'] }],
  ['src/plan.js', { specifiers: ['node:fs', 'node:url'], names: ['readFileSync', 'pathToFileURL'] }]
]);

test('the gate imports only a file read and a URL helper', () => {
  for (const { file, text } of sources) {
    const expectation = EXPECTED.get(file);
    assert.ok(expectation, `unexpected file on the verdict path: ${file}`);
    const specifiers = [...text.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]).sort();
    assert.deepEqual(specifiers, [...expectation.specifiers].sort(), `${file} imports changed`);
    const names = [...text.matchAll(/import\s+\{([^}]+)\}\s+from/g)]
      .flatMap((m) => m[1].split(',').map((s) => s.trim()))
      .filter(Boolean)
      .sort();
    assert.deepEqual(names, [...expectation.names].sort(), `${file} named imports changed`);
  }
});

test('no write, network, subprocess, or environment primitive in the gate', () => {
  for (const { file, text } of sources) {
    for (const needle of FORBIDDEN) {
      assert.ok(!text.includes(needle), `${file} must not reach for ${needle}`);
    }
  }
});

test('src/index.js is the CLI entry and delegates to main()', () => {
  const shim = sources.find((s) => s.file === 'src/index.js');
  assert.match(shim.text, /main\(process\.argv\)/, 'index.js must call main(process.argv)');
  assert.ok(!/PASS:/.test(shim.text), 'index.js must not print a static PASS string');
});
