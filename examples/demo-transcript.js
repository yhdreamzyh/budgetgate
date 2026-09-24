#!/usr/bin/env node
// Captures the real `check` output for every committed journal and either writes it
// to examples/expected/<name>.txt (--write) or diffs it against those goldens.
// It also diffs the ```text blocks quoted in README.md against those goldens, so a
// README block that drifts from the binary fails here instead of shipping quietly.
// Nothing in this pipeline is hand-written.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const declaration = 'examples/plan.json';
const cases = [
  ['pass', 'examples/journal.pass.json'],
  ['over', 'examples/journal.over.json'],
  ['undeclared', 'examples/journal.undeclared.json'],
  ['truncated', 'examples/journal.truncated.json'],
];

const write = process.argv.includes('--write');
const expectedDir = join(projectRoot, 'examples', 'expected');
mkdirSync(expectedDir, { recursive: true });

let drifted = 0;
for (const [name, journal] of cases) {
  const result = spawnSync(
    process.execPath,
    ['src/plan.js', 'check', declaration, '--journal', journal],
    { cwd: projectRoot, encoding: 'utf8' },
  );
  const captured = result.stdout;
  const file = join(expectedDir, `${name}.txt`);
  if (write) { writeFileSync(file, captured); continue; }
  if (readFileSync(file, 'utf8') !== captured) {
    drifted += 1;
    console.error(`DRIFT: examples/expected/${name}.txt no longer matches the binary`);
  }
}

// The README quotes some of these goldens. Verify the quoted blocks byte-for-byte
// too, otherwise the README copy is a third copy that nothing pins. Each block is
// bound to the case named on its own command line (`journal.<name>.json`), not to
// "some golden": membership alone lets a block be swapped for another case's output
// and still pass, which is exactly the drift this check exists to catch.
const readme = readFileSync(join(projectRoot, 'README.md'), 'utf8');
const sectionStart = readme.indexOf('\n## Expected output');
if (sectionStart === -1) {
  drifted += 1;
  console.error('DRIFT: README.md has no "## Expected output" section to verify');
} else {
  const goldens = new Map(
    cases.map(([name]) => [name, readFileSync(join(expectedDir, `${name}.txt`), 'utf8')]),
  );
  const section = readme.slice(sectionStart);
  const blockPattern = /```text\r?\n([\s\S]*?)```/g;
  let blockCount = 0;
  for (const match of section.matchAll(blockPattern)) {
    blockCount += 1;
    const block = match[1];
    const named = [...section.slice(0, match.index).matchAll(/journal\.([A-Za-z0-9_]+)\.json/g)];
    const boundName = named.length > 0 ? named[named.length - 1][1] : null;
    if (boundName !== null && goldens.has(boundName)) {
      if (goldens.get(boundName) !== block) {
        drifted += 1;
        console.error(
          `DRIFT: README.md text block #${blockCount} does not match examples/expected/${boundName}.txt named on its own command line`,
        );
      }
    } else if (![...goldens.values()].includes(block)) {
      drifted += 1;
      console.error(
        `DRIFT: README.md text block #${blockCount} matches no examples/expected/*.txt golden and its block names no journal.<name>.json`,
      );
    }
  }
  if (blockCount === 0) {
    drifted += 1;
    console.error('DRIFT: README.md "## Expected output" quotes no ```text block');
  }
  if (blockCount > 0 && drifted === 0) {
    console.log(`README output block(s) bound to their goldens (${blockCount} verified)`);
  }
}

if (write) console.log(`wrote ${cases.length} golden(s) under examples/expected/`);
else if (drifted > 0) process.exit(1);
else console.log(`demo transcripts match examples/expected/*.txt (${cases.length} cases)`);
