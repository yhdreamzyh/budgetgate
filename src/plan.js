#!/usr/bin/env node
// budgetgate - declared-cost admission gate.
// Local-only, offline, deterministic: reads two JSON files and writes nothing.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DECLARATION_SCHEMA = 'budgetgate.declaration.v1';
export const JOURNAL_SCHEMA = 'budgetgate.journal.v1';

// Exit contract. Precedence is declared, not inferred: 4 > 3 > 2 > 0.
export const EXIT = Object.freeze({
  CLEAN: 0, // every declared job accounted for and within its ceiling
  OVER: 2, // at least one realized value exceeded a declared ceiling
  UNACCOUNTED: 3, // at least one job UNDECLARED (ran, declared nothing) or ABSENT (declared, never accounted for)
  MALFORMED: 4 // malformed input or unknown schema_version - never a silent pass
});

const VERDICT = Object.freeze({ PASS: 'PASS', OVER: 'OVER', UNDECLARED: 'UNDECLARED', ABSENT: 'ABSENT' });

const isNonEmptyString = (v) => typeof v === 'string' && v.trim() !== '';
const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const key = (job, dimension) => `${job}\u0000${dimension}`;

function malformed(message) {
  const err = new Error(message);
  err.code = 'MALFORMED';
  return err;
}

// Modeled keys, per file and per row. An unmodeled key is REFUSED, not ignored: an ignored
// `defaults:` block reads to a reviewer as a global ceiling and would be dropped in silence,
// so "unknown input is exit 4, never a silent pass" would be false.
const DECLARATION_KEYS = Object.freeze(['schema_version', 'jobs']);
const DECLARATION_ROW_KEYS = Object.freeze(['job', 'dimension', 'ceiling', 'owner', 'reason']);
const JOURNAL_KEYS = Object.freeze(['schema_version', 'rows', 'run']);
const JOURNAL_ROW_KEYS = Object.freeze(['job', 'dimension', 'realized']);

function refuseUnmodeledKeys(obj, allowed, at) {
  for (const k of Object.keys(obj)) {
    if (!allowed.includes(k)) {
      throw malformed(`${at} has unmodeled key "${k}" - modeled keys are ${allowed.join(', ')} (refusing to ignore it)`);
    }
  }
}

export function parseDeclaration(raw) {
  const d = raw;
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw malformed('declaration is not a JSON object');
  refuseUnmodeledKeys(d, DECLARATION_KEYS, 'declaration');
  if (d.schema_version !== DECLARATION_SCHEMA) {
    throw malformed(`declaration schema_version must be "${DECLARATION_SCHEMA}" (saw ${JSON.stringify(d.schema_version)})`);
  }
  if (!Array.isArray(d.jobs) || d.jobs.length === 0) throw malformed('declaration.jobs must be a non-empty array');
  const seen = new Set();
  return d.jobs.map((row, i) => {
    const at = `declaration.jobs[${i}]`;
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw malformed(`${at} is not an object`);
    refuseUnmodeledKeys(row, DECLARATION_ROW_KEYS, at);
    // owner + reason are required so that a raised ceiling is visible in review.
    for (const field of ['job', 'dimension', 'owner', 'reason']) {
      if (!isNonEmptyString(row[field])) throw malformed(`${at}.${field} must be a non-empty string`);
    }
    if (!isFiniteNumber(row.ceiling) || row.ceiling < 0) throw malformed(`${at}.ceiling must be a number >= 0`);
    if (seen.has(key(row.job, row.dimension))) {
      throw malformed(`duplicate declaration key job=${row.job} dimension=${row.dimension}`);
    }
    seen.add(key(row.job, row.dimension));
    return { job: row.job, dimension: row.dimension, ceiling: row.ceiling, owner: row.owner, reason: row.reason };
  });
}

export function parseJournal(raw) {
  const j = raw;
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw malformed('journal is not a JSON object');
  refuseUnmodeledKeys(j, JOURNAL_KEYS, 'journal');
  // `run` is the one modeled optional key: a label for which run produced the journal.
  if ('run' in j && !isNonEmptyString(j.run)) throw malformed('journal.run must be a non-empty string when present');
  if (j.schema_version !== JOURNAL_SCHEMA) {
    throw malformed(`journal schema_version must be "${JOURNAL_SCHEMA}" (saw ${JSON.stringify(j.schema_version)})`);
  }
  if (!Array.isArray(j.rows)) throw malformed('journal.rows must be an array');
  const seen = new Set();
  return j.rows.map((row, i) => {
    const at = `journal.rows[${i}]`;
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw malformed(`${at} is not an object`);
    refuseUnmodeledKeys(row, JOURNAL_ROW_KEYS, at);
    for (const field of ['job', 'dimension']) {
      if (!isNonEmptyString(row[field])) throw malformed(`${at}.${field} must be a non-empty string`);
    }
    if (!isFiniteNumber(row.realized) || row.realized < 0) throw malformed(`${at}.realized must be a number >= 0`);
    if (seen.has(key(row.job, row.dimension))) {
      throw malformed(`duplicate journal key job=${row.job} dimension=${row.dimension} (refusing silent last-wins)`);
    }
    seen.add(key(row.job, row.dimension));
    return { job: row.job, dimension: row.dimension, realized: row.realized };
  });
}

export function compare(declaration, journal) {
  const byKey = new Map(journal.map((r) => [key(r.job, r.dimension), r]));
  const declaredKeys = new Set(declaration.map((r) => key(r.job, r.dimension)));
  const rows = [];

  for (const d of declaration) {
    const j = byKey.get(key(d.job, d.dimension));
    if (!j) {
      // Fail closed. A declared job that never appears in the journal is unaccounted for,
      // not "fine": otherwise deleting the expensive line is the cheapest way to pass.
      rows.push({ job: d.job, dimension: d.dimension, declared: d.ceiling, realized: null, verdict: VERDICT.ABSENT, owner: d.owner });
    } else if (j.realized > d.ceiling) {
      rows.push({ job: d.job, dimension: d.dimension, declared: d.ceiling, realized: j.realized, verdict: VERDICT.OVER, owner: d.owner });
    } else {
      // Ceiling is inclusive: realized === ceiling is PASS. Fixed by test, not by convention.
      rows.push({ job: d.job, dimension: d.dimension, declared: d.ceiling, realized: j.realized, verdict: VERDICT.PASS, owner: d.owner });
    }
  }

  for (const j of journal) {
    if (!declaredKeys.has(key(j.job, j.dimension))) {
      rows.push({ job: j.job, dimension: j.dimension, declared: null, realized: j.realized, verdict: VERDICT.UNDECLARED, owner: null });
    }
  }

  const count = (v) => rows.filter((r) => r.verdict === v).length;
  const counts = { PASS: count(VERDICT.PASS), OVER: count(VERDICT.OVER), UNDECLARED: count(VERDICT.UNDECLARED), ABSENT: count(VERDICT.ABSENT) };
  const code = counts.UNDECLARED + counts.ABSENT > 0 ? EXIT.UNACCOUNTED : counts.OVER > 0 ? EXIT.OVER : EXIT.CLEAN;
  return { rows, code, counts };
}

export function renderTable(rows) {
  const header = ['job', 'dimension', 'declared', 'realized', 'verdict'];
  const cells = rows.map((r) => [
    r.job,
    r.dimension,
    r.declared === null ? '-' : String(r.declared),
    r.realized === null ? '-' : String(r.realized),
    r.verdict
  ]);
  const widths = header.map((h, i) => Math.max(h.length, ...cells.map((c) => c[i].length)));
  const line = (c) => c.map((v, i) => v.padEnd(widths[i])).join(' | ').trimEnd();
  return [line(header), ...cells.map(line)].join('\n');
}

function readJson(filePath) {
  let text;
  try {
    text = readFileSync(filePath, 'utf8');
  } catch (err) {
    throw malformed(`cannot read ${filePath}: ${err.code || err.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw malformed(`${filePath} is not valid JSON: ${err.message}`);
  }
}

export function check(declarationPath, journalPath) {
  const declaration = parseDeclaration(readJson(declarationPath));
  const journal = parseJournal(readJson(journalPath));
  const result = compare(declaration, journal);
  const lines = [
    `declaration: ${declarationPath}`,
    `journal:     ${journalPath}`,
    '',
    renderTable(result.rows),
    '',
    `counts: PASS=${result.counts.PASS} OVER=${result.counts.OVER} UNDECLARED=${result.counts.UNDECLARED} ABSENT=${result.counts.ABSENT}`
  ];
  if (result.code === EXIT.UNACCOUNTED) {
    lines.push('verdict: UNACCOUNTED - a job ran undeclared, or was declared and never accounted for in the journal.');
  } else if (result.code === EXIT.OVER) {
    lines.push('verdict: OVER - a realized value exceeded its declared ceiling.');
  } else {
    lines.push('verdict: CLEAN - every declared job accounted for and within ceiling.');
  }
  lines.push(`exit: ${result.code}`);
  return { code: result.code, text: lines.join('\n') };
}

export function plan(declarationPath) {
  const declaration = parseDeclaration(readJson(declarationPath));
  const dimensions = [...new Set(declaration.map((d) => d.dimension))].sort();
  const owners = [...new Set(declaration.map((d) => d.owner))].sort();
  const lines = [
    '# budgetgate dry run - operational model (nothing is applied, nothing is written)',
    '',
    `declaration: ${declarationPath}  schema: ${DECLARATION_SCHEMA}`,
    `declared jobs: ${declaration.length}  dimensions: ${dimensions.join(', ')}  owners: ${owners.join(', ')}`,
    '',
    'gate position: between the job definition and the CI merge gate. It reads a committed',
    '  declaration plus a run journal and returns a per-job verdict a CI job can enforce.',
    'blast radius: read-only - two local JSON files, no network, no writes, no credentials.',
    'safe defaults: unknown schema_version or an unmodeled key -> exit 4; a declared job missing',
    '  from the journal -> ABSENT -> exit 3; duplicate (job, dimension) -> exit 4. There is no',
    '  silent pass.',
    'dry-run plan (what an operator does next, in order):',
    '  1) review the declaration diff - every ceiling carries owner + reason, so a raised',
    '     ceiling shows up in review instead of hiding inside a job definition;',
    '  2) run: node src/plan.js check <declaration.json> --journal <journal.json>;',
    '  3) read the table: job | dimension | declared | realized | verdict;',
    '  4) wire the exit code into CI (0 clean, 2 over, 3 unaccounted, 4 malformed).',
    'rollback path: the gate writes nothing, so rollback is reverting the declaration commit',
    '  and re-running the gate - see docs/rollback.md.',
    'upgrade note: declaration and journal carry pinned schema_version values; a new dimension',
    '  is additive, a changed meaning is a new version, and an unknown version is refused',
    '  (exit 4) rather than guessed - see docs/operations.md.',
    '',
    'declared ceilings:',
    ...declaration.map((d) => `  ${d.job} | ${d.dimension} | ${d.ceiling} | owner: ${d.owner} | reason: ${d.reason}`),
    '',
    'demo: `npm run demo` (this command) prints this operational model and exits 0. The verdict',
    '  path itself is exercised by the examples/journal.*.json fixtures and by `npm test`.'
  ];
  return { code: EXIT.CLEAN, text: lines.join('\n') };
}

function usage() {
  return [
    'budgetgate - declared-cost admission gate (local, offline, read-only)',
    '',
    'Usage:',
    '  node src/plan.js check <declaration.json> --journal <journal.json>',
    '  node src/plan.js plan  <declaration.json>   # dry run: operational model, no verdicts',
    '  node src/plan.js <declaration.json>         # same as plan (the npm run demo path)',
    '',
    `Declaration schema: ${DECLARATION_SCHEMA}`,
    `Journal schema:     ${JOURNAL_SCHEMA}`,
    'Exit codes: 0 clean | 2 over | 3 unaccounted (undeclared or absent) | 4 malformed.',
    'Precedence is declared: 4 > 3 > 2 > 0.'
  ].join('\n');
}

export function main(argv) {
  const args = argv.slice(2);
  try {
    if (args[0] === '-h' || args[0] === '--help') return { code: EXIT.CLEAN, text: usage() };
    if (args.length === 0) return { code: EXIT.MALFORMED, text: `malformed invocation: no arguments\n\n${usage()}` };
    if (args[0] === 'check') {
      const declarationPath = args[1];
      const ji = args.indexOf('--journal');
      if (!declarationPath || ji === -1 || !args[ji + 1]) {
        return { code: EXIT.MALFORMED, text: `malformed invocation: check needs <declaration.json> and --journal <journal.json>\n\n${usage()}` };
      }
      // `check` accepts exactly the declaration and one `--journal <path>` pair. Assert the
      // whole argv is consumed instead of merely finding an operand: a typo'd CI flag that is
      // dropped while the gate still prints CLEAN is the silent pass the exit contract forbids
      // ("unknown input is exit 4, never a silent pass"). Everything else is refused, not ignored.
      const consumed = new Set([1, ji, ji + 1]);
      const stray = args.filter((token, i) => i !== 0 && !consumed.has(i));
      if (stray.length > 0) {
        return { code: EXIT.MALFORMED, text: `malformed invocation: check ignores nothing - unexpected argument "${stray[0]}" (check takes <declaration.json> and --journal <journal.json>, nothing else)\n\n${usage()}` };
      }
      if (declarationPath.startsWith('-')) {
        return { code: EXIT.MALFORMED, text: `malformed invocation: the declaration path must not start with "-" (saw ${JSON.stringify(declarationPath)}); check takes <declaration.json> and --journal <journal.json>\n\n${usage()}` };
      }
      return check(declarationPath, args[ji + 1]);
    }
    if (args[0] === 'plan') {
      if (!args[1]) return { code: EXIT.MALFORMED, text: `malformed invocation: plan needs <declaration.json>\n\n${usage()}` };
      if (args.length > 2) return { code: EXIT.MALFORMED, text: `malformed invocation: plan takes exactly one <declaration.json> (saw ${args.length - 1}); the dry run never reads a journal\n\n${usage()}` };
      return plan(args[1]);
    }
    if (args.length > 1) {
      return { code: EXIT.MALFORMED, text: `malformed invocation: unexpected argument "${args[1]}" - a journal is only read by \`check <declaration.json> --journal <journal.json>\`; a bare path is the dry-run demo path\n\n${usage()}` };
    }
    return plan(args[0]);
  } catch (err) {
    if (err && err.code === 'MALFORMED') return { code: EXIT.MALFORMED, text: `MALFORMED: ${err.message}\nexit: ${EXIT.MALFORMED}` };
    throw err;
  }
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  const { code, text } = main(process.argv);
  if (text) console.log(text);
  process.exit(code);
}
