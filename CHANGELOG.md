# Changelog

All notable changes to this project are documented here. This project follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

### Added

- Real MIT license text in `LICENSE`, plus `license`, `description`, and
  `engines.node >= 18` in `package.json`.
- Least-privilege CI (`permissions: contents: read`), concurrency cancellation,
  `fail-fast: false`, and a `npm run demo` step, so the operational-model artifact
  the README links to is verified in CI and not only on a laptop.
- Dependency update policy (`.github/dependabot.yml`) for npm and GitHub Actions.
- Non-public security reporting path in `SECURITY.md` (there is no public issue
  tracker before first publication), plus a supported-versions statement.
- budgetgate-specific issue template. It retires scaffold wording about a
  "README fixture", which belongs to a different archetype and misnames the inputs
  (a declaration and a run journal).

### Fixed

- `check` now refuses any argv token it does not consume - a trailing unknown
  flag, an extra positional, or a duplicated `--journal` - with exit 4 and a
  named diagnostic. Previously such a token was dropped while the gate still
  printed CLEAN, which made the documented "never a silent pass" claim false on
  the argv surface. Regression coverage lives in
  `test/plan.failure.test.js` ("check refuses ANY unconsumed argv token").

### Known issues

- None open at the revision below. `npm test` exits 0 with every test passing
  (no hard-coded count here: the number drifts as tests are added, so the claim
  is the predicate `exit 0`, not a snapshot), and `npm run demo` exits 0. The
  fail-closed exit contract (0 clean / 2 over / 3 unaccounted / 4 malformed) is
  asserted by `examples/journal.*.json`.

### Fixed

- `src/index.js` was a scaffold stub that printed `PASS: ...` lines while running
  nothing, so it reported success without producing a verdict. It now delegates to
  the real `main()` in `src/plan.js` and exits with the real contract code.

## 0.1.0

- Initial local infra_project prototype: declaration and journal parsing, per-job
  verdict table (`job | dimension | declared | realized | verdict`), and the
  declared exit-code precedence 4 > 3 > 2 > 0.
