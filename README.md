# Pitchside

**Football management, minus the paperwork.** A football management sim that runs in the browser:
real clubs and squads from Europe's seven big leagues, a match engine tuned against real
results, and careers that run for decades.

**Play it: [hemangdulange.github.io/pitchside](https://hemangdulange.github.io/pitchside/)**
(no sign-up; your saves stay in your browser)

![The hub: league table, predictions, next match](docs/screenshots/hub.png)

| Live match | Finances |
|---|---|
| ![A live match with commentary and stats](docs/screenshots/match.png) | ![The finances page: income, costs, sponsor, stadium](docs/screenshots/finances.png) |

## What's in it

- **176 clubs and about 5,800 real players** from the Premier League, LaLiga, Serie A, the
  Bundesliga, Ligue 1, the Eredivisie and Liga Portugal (end of 2025/26 squads), plus their
  second divisions for promotion and relegation.
- **A full season around you.** All seven leagues play every week. There are domestic cups and
  super cups, the Champions League (the new league phase), the Europa League, the Conference League
  and the Club World Cup.
- **Live matches** with minute-by-minute commentary, stats, substitutions and tactics changes,
  or **Quick sim** and **Sim to** for the rest of the season.
- **Career mode** for as many seasons as you like. You get board targets, sackings and job
  offers, rival AI managers who are hired and fired, ageing and youth intake, and players who retire.
- **Transfers, contracts and loans.** You bid and negotiate personal terms, renew contracts and
  sign pre-contracts. You have a wage budget, a 25-man registration rule and squad limits. AI clubs
  buy to fill the gaps in their squads.
- **Club finances.** TV, matchday and commercial income, wages and running costs every week, and a
  shirt sponsor to choose each summer. You can build stadium upgrades, and the board meets you
  halfway through the season and judges your books.
- **Records** for every season: tables, champions, awards, all-time top scorers (retired
  legends included), club histories and your own manager career.

## How the match engine is tuned

The engine is plain TypeScript with no UI. `scripts/calibrate.ts` plays hundreds of seasons and
checks the results against real seasons in every league. The latest 60-season run:

| Premier League | Pitchside | Real 2025/26 | Real average, 2021/22–2025/26 |
|---|---|---|---|
| Goals per game | 2.71 | 2.75 | 2.93 |
| Draws | 27.8% | 27.4% | |
| Champion's points | 84 | 85 | 88 |
| 17th place points | 39.6 | 41 | 38 |
| Top scorer's goals | 26.5–27.0 | | 28.4 |
| Final table vs the real 2025/26 table (rank correlation, 1 = identical) | 0.72–0.81 | | |

Some of the mechanics behind these numbers:
- Each club's real form over the last three seasons is blended into its strength for the first
  few seasons, then fades out.
- Clubs fighting relegation raise their game in the run-in, and mid-table sides with nothing to
  play for ease off.
- League-specific scoring and drawing rates.

All tuning numbers are in one file, `src/engine/config.ts`.

## Run it yourself

You need [Node.js](https://nodejs.org) 22 or later.

```bash
git clone https://github.com/HemangDulange/pitchside.git
cd pitchside
npm install
npm run dev          # then open http://localhost:5173
```

| Command | What it does |
|---|---|
| `npm run dev` | the game, with live reload |
| `npm run build` | a production build in `dist/` |
| `npm test` | the engine tests (about a minute) |
| `npm run test:season` | a whole simulated season and summer, with every rule check |
| `npx tsx scripts/calibrate.ts --seasons 60` | the match engine against real seasons |
| `npx tsx scripts/calibrate.ts --quick` | career mode over 20 seasons (transfers, managers, money) |

Tests run on GitHub Actions on every push. Every push to `main` also deploys the game to
GitHub Pages. [TESTING.md](TESTING.md) explains what each test covers.

## How it's built

- **React 19 + TypeScript + Vite**, with **Zustand** for state. Saves live in the browser's
  IndexedDB (via idb-keyval), with export and import for backups.
- **`src/engine/`** is the whole game as pure TypeScript: the match engine, fixtures, cups and
  Europe, transfers, contracts, finances, AI clubs and managers. It runs in Node for the tests and
  calibration, and in web workers for quick sims and predictions.
- **`src/screens/`** and **`src/components/`** hold the UI.
- **`pipeline/build_data.py`** builds the club, player and real-results data in `public/data/`
  from the open Transfermarkt dataset. Player ratings are derived from market values,
  minutes and results.
- **vitest** for the tests and **oxlint** for linting.

## Data and disclaimer

Club and player data come from the open Transfermarkt dataset (snapshot of July 2026, squads at
the end of 2025/26). Ratings, wages and budgets are the game's own estimates.

Unofficial fan-made game for personal use. Not affiliated with the Premier League, any league,
club or player.
