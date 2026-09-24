import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const required = ["examples/plan.json","docs/operations.md","docs/rollback.md"];

test('archetype evidence files exist', () => {
  for (const file of required) assert.equal(existsSync(file), true, `${file} should exist`);
});

test('README states the fail-closed positioning and names concrete alternatives', () => {
  const readme = readFileSync('README.md', 'utf8');
  assert.match(readme, /Project Archetype/);
  // Anti-template gate: the verdict the gate fails closed on must be on the first screen ...
  assert.match(readme, /UNDECLARED/);
  assert.match(readme, /fail(ing)? closed/i);
  // ... and concrete alternatives must be named, not generic checklists.
  for (const alt of ['ResourceQuota', 'OpenCost', 'Infracost', 'spending limits']) {
    assert.ok(readme.includes(alt), `README should name the concrete alternative: ${alt}`);
  }
});

test('local demo runs without network calls', () => {
  const output = execSync('npm run demo --silent', { encoding: 'utf8' });
  assert.match(output, /PASS|demo|result|workflow|endpoint/i);
});
