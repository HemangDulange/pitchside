# Testing Pitchside

The engine (`src/engine`) is plain TypeScript, so it is tested in Node with [vitest](https://vitest.dev).
The screens are checked by hand in the browser (`npm run dev`).

## Commands

| Command | What it runs | Time |
|---|---|---|
| `npm test` | the fast group: `tests/*.test.ts` | about a minute |
| `npm run test:season` | the slow group: `tests/season/*.test.ts` (a whole season and a summer) | about a minute |
| `npm run test:watch` | the fast group, re-run on every save | |
| `npx vitest run --project fast tests/finances.test.ts` | one file | |

The same fast checks run on GitHub on every push and pull request (`.github/workflows/test.yml`):
type check (`npx tsc -b`), lint (`npx oxlint`) and `npm test`. The season group runs there when
you start the workflow by hand (Actions > Tests > Run workflow).

## What each file covers

| File | Covers |
|---|---|
| `tests/rules.test.ts` | the fixture calendars of every league and cup, the European entrants, and the rule checks in `src/engine/checks.ts` |
| `tests/sim.test.ts` | the match engine: the same seed gives the same match, and the goals, home wins and draws stay in range |
| `tests/contracts.test.ts` | contract talks, renewals, wage budgets and the squad limits |
| `tests/loans.test.ts` | loans in and out, recalls and the squad limits on loans |
| `tests/finances.test.ts` | the books: weekly income and costs, gate money, the board's verdict and the budget effect |
| `tests/business.test.ts` | stadium upgrades, the shirt sponsor deal and the mid-season board meeting |
| `tests/managers.test.ts` | AI managers: sackings, appointments, the unemployed pool |
| `tests/strength.test.ts` | real recent form in club strength (and how it fades), AI squads filling their position gaps, the relegation run-in |
| `tests/saves.test.ts` | old saves (`tests/fixtures/save-v*.json.gz`) load, migrate to the current version and play on; long-career saves are compacted without losing what the Records pages show |
| `tests/formulas.test.ts` | snapshots of key formulas (wages, wage budgets, revenue, TV money) |
| `tests/season/season.test.ts` | a whole season played with "Sim to", then the summer rollover, with every rule check |

Shared helpers (the real data files, a fresh game for a club, loading an old save) are in `tests/helpers.ts`.

## The formula snapshots

`tests/formulas.test.ts` records the outputs of a few formulas in `tests/__snapshots__/formulas.test.ts.snap`.
If you change a number in `src/engine/config.ts` that feeds them, the test fails and shows exactly
which outputs moved.

- If you meant the change, update the snapshot: `npx vitest run --project fast -u`, then check the
  diff of the `.snap` file before you commit it.
- If you did not mean it, the failing test has caught a mistake: undo the change.

Never update the snapshots just to make a red test go green without reading the diff.

## Calibration (not part of the tests)

Calibration is slower and statistical, so it is a script, not a test:

```
npx tsx scripts/calibrate.ts --seasons 60                     # the match engine vs the real 2025/26 season
npx tsx scripts/calibrate.ts --seasons 60 --club "Real Madrid"
npx tsx scripts/calibrate.ts --quick                          # career mode: 20 seasons (2 careers of 10)
npx tsx scripts/calibrate.ts --career 60 --club "Arsenal"     # career mode: one worker per spare CPU core
npx tsx scripts/calibrate.ts --career 60 --workers 1          # one long career (the old single-thread run)
npx tsx scripts/calibrate.ts --career 60 --manager both       # the passive and the reasonable test manager
npx tsx scripts/calibrate.ts --career 60 --workers 1 --save-sizes   # also the save's size and load time after 30 and 60 seasons
npx tsx scripts/calibrate.ts --career 60 --checkpoint "calib-cp"    # saves progress every 5 seasons; run again to resume
```

## Old saves

When a change alters what is saved, bump `SAVE_VERSION` in `src/engine/career.ts`, add the upgrade
to `migrateGame`, and add a gzipped save of the previous version to `tests/fixtures/` so
`tests/saves.test.ts` keeps loading it.
