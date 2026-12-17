// Calibrate the match engine against the real 2025/26 Premier League.
//
//   npx tsx scripts/calibrate.ts                  (300 seasons, ~25 minutes)
//   npx tsx scripts/calibrate.ts --seasons 60     (quicker check, ~5 minutes)
//   npx tsx scripts/calibrate.ts --seasons 60 --seed 7
//   npx tsx scripts/calibrate.ts --no-cl          (no midweek European games at all)
//   npx tsx scripts/calibrate.ts --no-cups        (no domestic cups)
//   npx tsx scripts/calibrate.ts --club "Real Madrid"  (the user's club, and so the game's main
//                                                  division, in another league: the PL then plays as
//                                                  one of the other six; all clubs stay AI-run)
//   npx tsx scripts/calibrate.ts --no-foreign     (Premier League (+ CL) only: much faster, but the
//                                                  foreign CL clubs then never play at the weekend)
//   npx tsx scripts/calibrate.ts --career 60 --club "Arsenal"   (career mode instead: 60 seasons of the
//                                                  real game flow with rollovers, the user's club on
//                                                  Quick sim; reports managerial changes, free
//                                                  transfers, loans and wage bills per league)
//
// Every club auto-picks its XI with AI tactics each round; fatigue, injuries and suspensions carry
// over between rounds. LaLiga, Serie A, the Bundesliga, Ligue 1, the Eredivisie and Liga Portugal
// play their rounds on the same weekends, exactly as in the game.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Style } from '../src/engine/ai';
import { newGame } from '../src/engine/career';
import { AI, EURO, FORM, MATCH, TACTIC_EFFECTS } from '../src/engine/config';
import { FOREIGN_LEAGUES, LEAGUE_INFO, createForeignLeagues, leagueClubs, isTopLeague, leagueFixtures, leagueName, mainAsLeague, makeLeagueFixtures, playForeignRound } from '../src/engine/leagues';
import { generateFixtures } from '../src/engine/fixtures';
import { simulateMatch } from '../src/engine/match';
import { hashSeed } from '../src/engine/rng';
import {
  aiTeamInput, applyResult, computeTable, emptyClFields, emptySeasonStats, leagueMatchOptions, mainLeague, serveSuspensions, squadsByClub, tieRule,
} from '../src/engine/season';
import { clockAfterRound, clockAfterSlot, dueSlots, playSlot, recoverUntil, roundDate, slotFixtures } from '../src/engine/calendar';
import { EURO_COMPS, clStageReached, createEuro, euroState, setEuroState } from '../src/engine/europe';
import { DOM_CUPS, KNOCKOUT_CUPS, createCups, cupCfg, cupState } from '../src/engine/cups';
import type { ClState, ClubData, EuroComp, FormationId, GameState, LeagueId, PlayerData, PlayerState, ResultData } from '../src/engine/types';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = resolve(here, '..', 'public', 'data');
const args = process.argv.slice(2);
const argVal = (name: string, def: number) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? Number(args[i + 1]) : def;
};
const SEASONS = argVal('--seasons', 300);
/** Real recent form (prompt 11; optional): club strength in the first seasons. */
const leagueForm = (() => {
  try {
    const f = JSON.parse(readFileSync(resolve(dataDir, 'league_form.json'), 'utf8'));
    return { seasons: f.seasons as number[], leagues: f.leagues };
  } catch {
    return undefined;
  }
})();
const SEED = argVal('--seed', 2026);
const WITH_CL = !args.includes('--no-cl');
const WITH_FOREIGN = !args.includes('--no-foreign');
const CLUB_ARG = (() => { const i = args.indexOf('--club'); return i >= 0 ? args[i + 1] : null; })();


const TARGET = {
  goalsPerGame: 2.75,
  home: 42.6, draw: 27.4, away: 30.0,
  champion: [80, 95, 85], fourth: 65, seventeenth: 41, last: [20, 30],
  spearman: 0.70,
  goldenBoot: [22, 30],
};

// ------------------------------------------------------------------ career mode (prompt 9; parallel in prompt 11)
//   --career N         N seasons in all
//   --workers W        worker threads (default: CPU cores - 1, at most 4). W > 1 runs W careers of
//                      N/W seasons with different seeds at once and merges them; --workers 1 is one
//                      career of N seasons, exactly as before
//   --seeds K          K careers (default: one per worker)
//   --quick            20 seasons as 2 careers of 10
//   --manager reasonable | passive (default) | both    the test manager (career-run.ts)
const QUICK = args.includes('--quick');
const CAREER_SEASONS = QUICK ? 20 : argVal('--career', 0);
if (CAREER_SEASONS > 0) {
  const kinds = (() => {
    const i = args.indexOf('--manager');
    const v = i >= 0 ? args[i + 1] : 'passive';
    return v === 'both' ? ['passive', 'reasonable'] : [v === 'reasonable' ? 'reasonable' : 'passive'];
  })() as ('passive' | 'reasonable')[];
  for (const kind of kinds) await runCareers(CAREER_SEASONS, kind);
  process.exit(0);
}

async function runCareers(total: number, manager: 'passive' | 'reasonable'): Promise<void> {
  const { availableParallelism } = await import('node:os');
  const { Worker } = await import('node:worker_threads');
  const { runCareerSim, mergeStats } = await import('./career-run');
  const { leagueName } = await import('../src/engine/leagues');
  const cores = availableParallelism();
  const workers = Math.max(1, Math.min(4, argVal('--workers', QUICK ? Math.min(2, Math.max(1, cores - 1)) : Math.max(1, cores - 1))));
  const careers = Math.max(1, argVal('--seeds', QUICK ? 2 : workers));
  const per = Math.ceil(total / careers);
  const club = CLUB_ARG ?? 'Arsenal';
  const seedOf = (k: number) => (k === 0 ? SEED : hashSeed(SEED, 'career', k));
  // --checkpoint DIR: each career saves its progress there every 5 seasons and resumes from it
  const cpDir = (() => { const i = args.indexOf('--checkpoint'); return i >= 0 ? args[i + 1] : null; })();
  const checkpointOf = (k: number) => (cpDir ? resolve(cpDir, `career-${club.replace(/\W+/g, '_')}-${seedOf(k)}-${manager}-${per}${args.includes('--save-sizes') ? '-sizes' : ''}.json`) : undefined);
  const t0 = Date.now();
  const doneBy = new Array(careers).fill(0);
  let lastShown = 0;
  const progress = (k: number, done: number, managing: string) => {
    doneBy[k] = done;
    const sum = doneBy.reduce((a, b) => a + b, 0);
    if (sum - lastShown < 5 && sum < per * careers) return;
    lastShown = sum;
    const secs = (Date.now() - t0) / 1000;
    const left = sum ? (secs / sum) * (per * careers - sum) : 0;
    const who = careers === 1 ? `, managing ${managing}` : '';
    console.log(careers === 1 && workers === 1
      ? `  ${sum}/${per} seasons (${secs.toFixed(0)}s)${who}`
      : `  ${sum}/${per * careers} seasons (${secs.toFixed(0)}s, ~${Math.round(left)}s left)${who}`);
  };
  let stats;
  // --save-sizes (one career in this thread): the save's size and load time after 30 and 60 seasons
  // --save-sizes: the run keeps everything (no compaction; it changes nothing in the game itself), and
  // after 30 and 60 seasons the save is measured as the old code would have it (no retired players,
  // nothing compacted) and as the new code has it (compactSave)
  const sizes: string[] = [];
  const { SAVE_COMPACT } = await import('../src/engine/config');
  if (args.includes('--save-sizes')) SAVE_COMPACT.enabled = false;
  const onSeason = args.includes('--save-sizes') ? async (st: GameState, done: number) => {
    if (done !== 30 && done !== 60) return;
    const { gzipSync } = await import('node:zlib');
    const { migrateGame } = await import('../src/engine/career');
    const { compactSave } = await import('../src/engine/compact');
    const clubsD = JSON.parse(readFileSync(resolve(dataDir, 'clubs.json'), 'utf8')).clubs;
    const before: GameState = { ...st, retired: undefined };
    const after: GameState = structuredClone(st);
    compactSave(after, true);
    const measure = (label: string, g: GameState) => {
      const json = JSON.stringify(g);
      let ms = Infinity;
      for (let i = 0; i < 3; i++) {
        const t1 = performance.now();
        migrateGame(JSON.parse(json), { clubs: clubsD, players: [] });
        ms = Math.min(ms, performance.now() - t1);
      }
      const top = Object.entries(g).map(([k, v]) => [k, JSON.stringify(v ?? null).length] as [string, number]).sort((a, b) => b[1] - a[1]).slice(0, 4)
        .map(([k, n]) => `${k} ${(n / 1e6).toFixed(2)}`).join(', ');
      sizes.push(`  ${label} after ${done} seasons: ${(json.length / 1e6).toFixed(2)} MB (${(gzipSync(json).length / 1e6).toFixed(2)} MB gzipped), parse + migrate ${ms.toFixed(0)} ms; biggest parts (MB): ${top}`);
    };
    measure('before', before);
    measure('after ', after);
    sizes.push(`  (after: ${Object.keys(after.retired ?? {}).length} retired players kept for the records)`);
    for (const line of sizes.slice(-3)) console.log(`  [save size]${line}`);
  } : undefined;
  if (careers === 1 || workers === 1) {
    // in this thread, one career after another (one career = exactly the old single-thread run)
    const all = [];
    for (let k = 0; k < careers; k++) {
      all.push(await runCareerSim({ dataDir, club, seasons: per, seed: seedOf(k), manager, leagueForm, onProgress: (d, m) => progress(k, d, m), onSeason, checkpoint: checkpointOf(k) }));
    }
    stats = mergeStats(all);
  } else {
    const queue = Array.from({ length: careers }, (_, k) => k);
    const results: Awaited<ReturnType<typeof runCareerSim>>[] = [];
    const runOne = (k: number) => new Promise<void>((res, rej) => {
      const w = new Worker(new URL('./career-worker.ts', import.meta.url), {
        workerData: { index: k, dataDir, club, seasons: per, seed: seedOf(k), manager, leagueForm, checkpoint: checkpointOf(k) },
      });
      w.on('message', (msg) => {
        if (msg.kind === 'progress') progress(k, msg.done, msg.managing);
        else if (msg.kind === 'done') { results[k] = msg.stats; res(); }
      });
      w.on('error', rej);
      w.on('exit', (code) => { if (code !== 0 && !results[k]) rej(new Error(`career worker ${k} stopped (${code})`)); });
    });
    const lanes = Array.from({ length: Math.min(workers, careers) }, async () => {
      for (let k = queue.shift(); k !== undefined; k = queue.shift()) await runOne(k);
    });
    await Promise.all(lanes);
    stats = mergeStats(results);
  }
  const n = stats.seasons;
  const mins = ((Date.now() - t0) / 60000).toFixed(1);
  const how = careers === 1 ? '' : ` (${careers} careers of ${per}, ${Math.min(workers, careers)} worker${workers > 1 ? 's' : ''})`;
  console.log(`\nCareer mode: ${n} seasons from ${stats.clubName}${how} (seed ${SEED}) in ${mins} min${manager === 'reasonable' ? ', reasonable test manager' : ''}`);
  console.log(`Super cups played ${stats.superCups} (${(stats.superCups / n).toFixed(1)}/season), Club World Cups ${stats.cwc}, your sackings ${stats.sacked}`);
  console.log(`AI squads at season end: average ${(stats.squadSum / Math.max(1, stats.squadN)).toFixed(1)}, largest ${stats.squadMax}, club-seasons over 25 seniors ${stats.overSenior}`);
  const fin = stats.finance;
  if (fin.length) {
    const avg = (f: (x: { op: number; exp: number; effect: number }) => number) => fin.reduce((s2, x) => s2 + f(x), 0) / fin.length;
    console.log(`Your books: operating result €${(avg((x) => x.op) / 1e6).toFixed(1)}m against €${(avg((x) => x.exp) / 1e6).toFixed(1)}m expected; budget effect €${(avg((x) => x.effect) / 1e6).toFixed(1)}m a season (range €${(Math.min(...fin.map((x) => x.effect)) / 1e6).toFixed(1)}m to €${(Math.max(...fin.map((x) => x.effect)) / 1e6).toFixed(1)}m)`);
  }
  console.log('League          Mgr changes  Free moves  To free agency  Loans out  Wage bill/budget (median, % of clubs over)');
  for (const [lg, r] of Object.entries(stats.leagues)) {
    const sorted = [...r.ratio].sort((a, b) => a - b);
    const med = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
    console.log(`${leagueName(lg).padEnd(15)} ${(r.changes / n).toFixed(1).padStart(11)}  ${(r.free / n).toFixed(1).padStart(10)}  ${(r.released / n).toFixed(1).padStart(14)}  ${(r.loans / n).toFixed(1).padStart(9)}  ${med.toFixed(2).padStart(6)}  ${(100 * r.over / Math.max(1, r.clubs)).toFixed(0).padStart(4)}%`);
  }
  // prompt 11: AI transfers per league and squads short in a position group (needs.ts)
  const shortPct = (100 * stats.belowMin) / Math.max(1, stats.clubSeasons);
  const by = Object.entries(stats.belowMinBy).sort((a, b) => b[1] - a[1]).map(([g, k]) => `${g} ${k}`).join(', ');
  console.log(`${shortPct < 5 ? 'OK ' : '!! '}AI club-seasons ending below a position minimum (2 GK, 4 CB, 3 FB, 4 CM, 3 W/AM, 2 ST): ${shortPct.toFixed(1)}% (target under 5%)${by ? `: ${by}` : ''}`);
  console.log('League          AI transfers/season   Below minimum');
  for (const [lg, r] of Object.entries(stats.leagues)) {
    console.log(`${leagueName(lg).padEnd(15)} ${(r.transfers / n).toFixed(1).padStart(19)}   ${(100 * r.belowMin / Math.max(1, r.clubSeasons)).toFixed(1).padStart(12)}%`);
  }
  if (sizes.length) console.log(`Save size (one career):\n${sizes.join('\n')}`);
  console.log(`You: ${stats.trophies} trophies (${stats.leagueTitles} league titles), ${stats.sacked} sackings in ${n} seasons; last club ${stats.lastClub}${manager === 'reasonable' ? `; ${stats.signings} signings` : ''}`);
}

// ------------------------------------------------------------------ load
const clubs: ClubData[] = JSON.parse(readFileSync(resolve(dataDir, 'clubs.json'), 'utf8')).clubs;
const players: PlayerData[] = JSON.parse(readFileSync(resolve(dataDir, 'players.json'), 'utf8')).players;
const results: ResultData[] = JSON.parse(readFileSync(resolve(dataDir, 'pl_2025_results.json'), 'utf8')).results;
const tables2025 = JSON.parse(readFileSync(resolve(dataDir, 'league_tables_2025.json'), 'utf8')).tables;
/** Average points by finishing position and goals/game, 2021/22-2025/26 (pipeline: league_targets.json). */
type LeagueTarget = { clubs: number; seasons: number[]; pts: number[]; goalsPerGame: number; topScorer?: number };
let leagueTargets: Record<string, LeagueTarget> = {};
try {
  leagueTargets = JSON.parse(readFileSync(resolve(dataDir, 'league_targets.json'), 'utf8')).leagues;
} catch {
  console.log('(public/data/league_targets.json missing: run py pipeline\\build_data.py for the 5-season targets)');
}
/** Tolerances for the other leagues (vs the 5-season averages). */
const FOREIGN_TOL = { pts: 4, goals: 0.1 };

const pl = clubs.filter((c) => c.league === 'GB1');
const plIds = pl.map((c) => c.id);
const plSet = new Set(plIds);
const name = new Map(pl.map((c) => [c.id, c.shortName]));

// real 2025/26 table
const realFixtures = results.map((r) => ({
  id: String(r.id), round: 0, date: r.date, home: r.home, away: r.away, played: true, hg: r.hg, ag: r.ag, goals: [],
}));
const realTable = computeTable(realFixtures, plIds);
const realPos = new Map(realTable.map((r, i) => [r.clubId, i + 1]));
const realPts = new Map(realTable.map((r) => [r.clubId, r.pts]));
let realGoals = 0, realH = 0, realD = 0;
for (const r of results) {
  realGoals += r.hg + r.ag;
  if (r.hg > r.ag) realH++; else if (r.hg === r.ag) realD++;
}

// base state: PL clubs (+ the 36 Champions League clubs from the real 2025/26 tables, + every club
// of the other six top divisions)
const mainClub = CLUB_ARG
  ? clubs.find((c) => isTopLeague(c.league) && (c.shortName.toLowerCase() === CLUB_ARG.toLowerCase() || c.name.toLowerCase() === CLUB_ARG.toLowerCase()))
    ?? clubs.find((c) => isTopLeague(c.league) && c.shortName.toLowerCase().startsWith(CLUB_ARG.toLowerCase()))
  : null;
if (CLUB_ARG && !mainClub) throw new Error(`No top-division club matches ${CLUB_ARG}`);
const full: GameState = newGame(
  { clubs, players, tables2025, leagueForm },
  { mode: 'single', start: 'existing', relegation: false, userClubId: mainClub?.id ?? plIds[0], seed: SEED },
);
const MAIN = mainLeague(full);
const mainIds = full.leagueClubIds;
const plIsMain = MAIN === 'GB1';
if (!plIsMain) console.log(`Main division: ${leagueName(MAIN)} (user's club ${mainClub!.shortName}); the Premier League plays as one of the other six.`);
const clClubs = WITH_CL && full.cl ? full.cl.clubs : [];
const euroClubs: Record<EuroComp, number[]> = { ucl: clClubs, uel: [], uecl: [] };
if (WITH_CL) for (const c of EURO_COMPS) euroClubs[c] = euroState(full, c)?.clubs ?? [];
const foreignClubs = WITH_FOREIGN ? clubs.filter((c) => c.league !== 'GB1' && isTopLeague(c.league)).map((c) => c.id) : [];
const WITH_CUPS = !args.includes('--no-cups');
const keep = new Set([...plIds, ...mainIds, ...EURO_COMPS.flatMap((c) => euroClubs[c]), ...foreignClubs,
  ...(WITH_CUPS ? clubs.filter((c) => !isTopLeague(c.league)).map((c) => c.id) : [])]);
const base: GameState = { ...full, players: {}, userClubId: -1 };
for (const id in full.players) if (keep.has(full.players[id].clubId)) base.players[id] = full.players[id];
const basePlayers: Record<number, PlayerState> = JSON.parse(JSON.stringify(base.players));

function freshPlayers(): Record<number, PlayerState> {
  const out: Record<number, PlayerState> = {};
  for (const id in basePlayers) {
    const b = basePlayers[id];
    out[id] = { ...b, form: [], season: emptySeasonStats(), ...emptyClFields() };
  }
  return out;
}

// ------------------------------------------------------------------ run
const finishSum = new Map<number, number>(plIds.map((id) => [id, 0]));
const ptsSum = new Map<number, number>(plIds.map((id) => [id, 0]));
const titles = new Map<number, number>(plIds.map((id) => [id, 0]));
const posPts: number[][] = Array.from({ length: 20 }, () => []);
let games = 0, goals = 0, hw = 0, dr = 0, aw = 0, shots = 0, onT = 0, xg = 0, yel = 0, reds = 0, inj = 0;
let possSpread = 0;
const bootGoals: number[] = [];
const champGoals: number[] = [];
let homeGoals = 0, awayGoals = 0;
const clWinners = new Map<number, number>();
const plClStages = new Map<string, number>();
let clKo = 0, clEt = 0, clPens = 0;
// Europa League and Conference League: winners by league, deciders
const euroStats: Record<'uel' | 'uecl', { winners: Map<number, number>; ko: number; et: number; pens: number }> = {
  uel: { winners: new Map(), ko: 0, et: 0, pens: 0 },
  uecl: { winners: new Map(), ko: 0, et: 0, pens: 0 },
};
// midweek load: league points per game right after a Tuesday (UCL) or Thursday (UEL/UECL) game,
// against the same clubs' league weekends with no midweek game
const midweek = { tue: [0, 0], thu: [0, 0], restTue: [0, 0], restThu: [0, 0] };
// domestic cups: winners by kind of club, upsets (the lower-division side wins a tie between levels)
const TOP6_REP = 81;
const cupStats: Record<string, { winners: Map<string, number>; plWins: number; cross: number; upsets: number; plCross: number; plUpsets: number; plVsLow: number; plLostLow: number; games: number; et: number; pens: number }> = {};
for (const c of KNOCKOUT_CUPS) cupStats[c] = { winners: new Map(), plWins: 0, cross: 0, upsets: 0, plCross: 0, plUpsets: 0, plVsLow: 0, plLostLow: 0, games: 0, et: 0, pens: 0 };
let clashes = 0;
// rating sensitivity: goals ~ Poisson(exp(a + home + slope * (own rep - opp rep))), as fitted on real
// results by the pipeline (European games 2022/23-2025/26: slope 0.066; league games 2025/26: 0.063)
const repOf = new Map(clubs.map((c) => [c.id, c.reputation]));
const slopeObs: Record<'league' | 'cl', number[][]> = { league: [], cl: [] };
const addObs = (kind: 'league' | 'cl', h: number, a: number, hg: number, ag: number, neutral = false) => {
  const d = (repOf.get(h) ?? 70) - (repOf.get(a) ?? 70);
  slopeObs[kind].push([neutral ? 0 : 1, d, hg], [0, -d, ag]);
};
/** Poisson IRLS for (intercept, home, slope); returns the slope and its standard error. */
function poissonSlope(obs: number[][]): [number, number] {
  let b = [Math.log(Math.max(0.1, obs.reduce((x, o) => x + o[2], 0) / Math.max(1, obs.length))), 0, 0];
  let inv: number[][] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let it = 0; it < 30; it++) {
    const H = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    const g = [0, 0, 0];
    for (const [home, d, y] of obs) {
      const x = [1, home, d];
      const mu = Math.exp(b[0] + b[1] * home + b[2] * d);
      for (let i = 0; i < 3; i++) {
        g[i] += x[i] * (y - mu);
        for (let j = 0; j < 3; j++) H[i][j] += x[i] * x[j] * mu;
      }
    }
    // 3x3 inverse
    const [[a, bb, c], [dd, e, f], [gg, h, k]] = H;
    const det = a * (e * k - f * h) - bb * (dd * k - f * gg) + c * (dd * h - e * gg);
    inv = [
      [(e * k - f * h) / det, (c * h - bb * k) / det, (bb * f - c * e) / det],
      [(f * gg - dd * k) / det, (a * k - c * gg) / det, (c * dd - a * f) / det],
      [(dd * h - e * gg) / det, (bb * gg - a * h) / det, (a * e - bb * dd) / det],
    ];
    const step = inv.map((row) => row[0] * g[0] + row[1] * g[1] + row[2] * g[2]);
    b = b.map((v, i) => v + step[i]);
    if (Math.max(...step.map(Math.abs)) < 1e-9) break;
  }
  return [b[2], Math.sqrt(inv[2][2])];
}
// the other leagues: points by finishing position, goals, titles
const fPosPts = new Map<LeagueId, number[][]>();
const fGoals = new Map<LeagueId, [number, number]>();
const fTitles = new Map<LeagueId, Map<number, number>>();
const fBoot = new Map<LeagueId, number[]>();

const t0 = Date.now();
for (let s = 0; s < SEASONS; s++) {
  const state: GameState = {
    ...base,
    players: freshPlayers(),
    fixtures: plIsMain ? generateFixtures(plIds, 2026, hashSeed(SEED, 'cal-fixtures', s)) : [],
    seed: hashSeed(SEED, 'cal', s),
    currentRound: 0,
    cl: null,
    uel: null,
    uecl: null,
    cups: {},
    clock: undefined,
    leagues: [],
  };
  if (!plIsMain) state.fixtures = makeLeagueFixtures(state, MAIN, mainIds, 2026);
  if (WITH_FOREIGN) state.leagues = createForeignLeagues(state);
  if (WITH_CL) for (const c of EURO_COMPS) setEuroState(state, c, createEuro(state, c, euroClubs[c], state.seed));
  if (WITH_CUPS) createCups(state);
  const tueClubs = new Set(euroClubs.ucl);
  const thuClubs = new Set([...euroClubs.uel, ...euroClubs.uecl]);
  let playedMidweek = new Set<number>();   // clubs that played between the previous round and this one
  const formationCache = new Map<number, Partial<Record<Style, FormationId>>>();
  // pre-season one-off trophies (super cups, the UEFA Super Cup) before the first weekend
  for (let ref = dueSlots(state)[0]; ref; ref = dueSlots(state)[0]) {
    const clubsIn = slotFixtures(state, ref).filter((f) => !f.played).flatMap((f) => [f.home, f.away]);
    playSlot(state, ref, undefined, true);
    clockAfterSlot(state, ref, clubsIn);
  }
  for (let round = 0; round < 38; round++) {
    const squads = squadsByClub(state);
    const fx = state.fixtures.filter((f) => f.round === round);
    const sims = fx.map((f) => {
      const home = aiTeamInput(state, f.home, f.away, true, squads, formationCache);
      const away = aiTeamInput(state, f.away, f.home, false, squads, formationCache);
      return { f, res: simulateMatch(home, away, hashSeed(state.seed, f.id), { commentary: false, ...leagueMatchOptions(MAIN) }) };
    });
    serveSuspensions(state, new Set(fx.flatMap((f) => [f.home, f.away])));
    for (const { f, res } of sims) {
      applyResult(state, f, res, hashSeed(state.seed, 'd', f.id));
      if (!plIsMain) continue;   // PL match stats are counted below from its fixtures
      games++;
      goals += res.homeGoals + res.awayGoals;
      homeGoals += res.homeGoals;
      awayGoals += res.awayGoals;
      if (res.homeGoals > res.awayGoals) hw++; else if (res.homeGoals === res.awayGoals) dr++; else aw++;
      shots += res.stats.shots[0] + res.stats.shots[1];
      onT += res.stats.onTarget[0] + res.stats.onTarget[1];
      xg += res.stats.xg[0] + res.stats.xg[1];
      yel += res.stats.yellows[0] + res.stats.yellows[1];
      reds += res.stats.reds[0] + res.stats.reds[1];
      inj += res.injuries.length;
      possSpread += Math.abs(res.stats.possession[0] - 50);
    }
    if (WITH_FOREIGN) playForeignRound(state, round);
    // league points this weekend for the European clubs, split by whether they played in midweek
    const allLeague = [...state.fixtures.filter((f) => f.round === round), ...state.leagues.flatMap((l) => l.fixtures.filter((f) => f.round === round))];
    for (const f of allLeague) {
      for (const [id, gf, ga] of [[f.home, f.hg, f.ag], [f.away, f.ag, f.hg]] as [number, number, number][]) {
        const pts = gf > ga ? 3 : gf === ga ? 1 : 0;
        const bucket = tueClubs.has(id) ? (playedMidweek.has(id) ? midweek.tue : midweek.restTue)
          : thuClubs.has(id) ? (playedMidweek.has(id) ? midweek.thu : midweek.restThu) : null;
        if (bucket) { bucket[0] += pts; bucket[1]++; }
      }
    }
    playedMidweek = new Set();
    // the calendar, exactly as in the game (calendar.ts): recovery spread over the days between games
    clockAfterRound(state, round, []);
    state.currentRound = round + 1;
    const first = dueSlots(state)[0];
    recoverUntil(state, first ? first.date : roundDate(state, state.currentRound), true);
    for (let ref = dueSlots(state)[0]; ref; ref = dueSlots(state)[0]) {
      recoverUntil(state, ref.date, false);
      const clubsIn = slotFixtures(state, ref).filter((f) => !f.played).flatMap((f) => [f.home, f.away]);
      playSlot(state, ref, undefined, true);
      clockAfterSlot(state, ref, clubsIn);
      for (const id of clubsIn) playedMidweek.add(id);
    }
    recoverUntil(state, roundDate(state, state.currentRound), false);
  }
  if (WITH_CUPS) {
    for (const c of KNOCKOUT_CUPS) {
      const cup = cupState(state, c);
      if (!cup) continue;
      const st = cupStats[c];
      // the cup's own country: its top division and promotion pool
      const lgId = cupCfg(c).league as LeagueId;
      const topSet = new Set(leagueClubs(state, lgId));
      const poolId = LEAGUE_INFO[lgId].pool;
      const inPool = (id: number) => state.clubs[id]?.league === poolId;
      const isEng = lgId === 'GB1';
      if (cup.winner) {
        const w = state.clubs[cup.winner];
        const bucket = w.minnow ? 'Lower-league club' : inPool(w.id) ? `${LEAGUE_INFO[poolId!].name} pool`
          : isEng ? ((repOf.get(w.id) ?? 0) >= TOP6_REP ? 'PL big six (rep 81+)' : 'Other PL club') : `${leagueName(lgId)} club`;
        st.winners.set(bucket, (st.winners.get(bucket) ?? 0) + 1);
        if (topSet.has(w.id)) st.plWins++;
      }
      for (const t of cup.ties) {
        if (!t.winner) continue;
        const a = state.clubs[t.high], b = state.clubs[t.low];
        const levelOf = (x: typeof a) => (topSet.has(x.id) ? 0 : inPool(x.id) ? 1 : 2);
        if (levelOf(a) === levelOf(b)) continue;
        st.cross++;
        const higher = levelOf(a) < levelOf(b) ? a : b;
        if (t.winner !== higher.id) st.upsets++;
        if (topSet.has(higher.id)) {
          st.plCross++;
          if (t.winner !== higher.id) st.plUpsets++;
          const lower = higher === a ? b : a;
          if (lower.minnow) { st.plVsLow++; if (t.winner !== higher.id) st.plLostLow++; }
        }
      }
      const fx = cup.fixtures.filter((f) => f.played);
      st.games += fx.length;
      st.et += fx.filter((f) => f.aet).length;
      st.pens += fx.filter((f) => f.pens).length;
    }
    // no club plays twice within 2 days (every competition)
    const dates = new Map<number, string[]>();
    const add = (id: number, d: string) => { if (!state.clubs[id]?.minnow) (dates.get(id) ?? dates.set(id, []).get(id)!).push(d); };
    for (const f of state.fixtures) { add(f.home, f.date); add(f.away, f.date); }
    for (const lg of state.leagues) for (const f of lg.fixtures) { add(f.home, f.date); add(f.away, f.date); }
    for (const c of EURO_COMPS) for (const f of euroState(state, c)?.fixtures ?? []) { add(f.home, f.date); add(f.away, f.date); }
    for (const c of DOM_CUPS) for (const f of cupState(state, c)?.fixtures ?? []) { add(f.home, f.date); add(f.away, f.date); }
    for (const ds of dates.values()) {
      ds.sort();
      for (let i = 1; i < ds.length; i++) {
        const gap = (Date.parse(ds[i]) - Date.parse(ds[i - 1])) / 86400000;
        if (gap < 2) clashes++;
      }
    }
  }
  for (const c of ['uel', 'uecl'] as const) {
    const cl: ClState | null = euroState(state, c);
    if (!cl) continue;
    const st = euroStats[c];
    if (cl.winner) st.winners.set(cl.winner, (st.winners.get(cl.winner) ?? 0) + 1);
    const kos = cl.fixtures.filter((f) => f.stage !== 'league' && (f.leg === 2 || f.stage === 'final'));
    st.ko += kos.length;
    st.et += kos.filter((f) => f.aet).length;
    st.pens += kos.filter((f) => f.pens).length;
  }
  if (state.cl) {
    const cl = state.cl;
    if (cl.winner) clWinners.set(cl.winner, (clWinners.get(cl.winner) ?? 0) + 1);
    for (const id of cl.clubs) {
      if (!plSet.has(id)) continue;
      const st = clStageReached(cl, id) ?? '-';
      const key = st.startsWith('Out in the league') ? 'Out in the league phase' : st;
      plClStages.set(key, (plClStages.get(key) ?? 0) + 1);
    }
    for (const f of cl.fixtures) if (f.played && !f.aet) addObs('cl', f.home, f.away, f.hg, f.ag, f.neutral);
    const kos = cl.fixtures.filter((f) => f.stage !== 'league' && (f.leg === 2 || f.stage === 'final'));
    clKo += kos.length;
    clEt += kos.filter((f) => f.aet).length;
    clPens += kos.filter((f) => f.pens).length;
  }
  for (const f of state.fixtures) addObs('league', f.home, f.away, f.hg, f.ag);
  for (const lg of state.leagues) for (const f of lg.fixtures) addObs('league', f.home, f.away, f.hg, f.ag);
  const plFixtures = leagueFixtures(state, 'GB1');
  if (!plIsMain) {
    for (const f of plFixtures) {
      games++;
      goals += f.hg + f.ag;
      homeGoals += f.hg;
      awayGoals += f.ag;
      if (f.hg > f.ag) hw++; else if (f.hg === f.ag) dr++; else aw++;
      xg += (f.xg?.[0] ?? 0) + (f.xg?.[1] ?? 0);
    }
  }
  const table = computeTable(plFixtures, plIds);
  table.forEach((r, i) => {
    finishSum.set(r.clubId, finishSum.get(r.clubId)! + i + 1);
    ptsSum.set(r.clubId, ptsSum.get(r.clubId)! + r.pts);
    posPts[i].push(r.pts);
  });
  titles.set(table[0].clubId, titles.get(table[0].clubId)! + 1);
  champGoals.push(table[0].gf);
  let topG = 0;
  for (const id in state.players) if (plSet.has(state.players[id].clubId)) topG = Math.max(topG, state.players[id].season.goals);
  bootGoals.push(topG);
  for (const lg of [...(plIsMain ? [] : [mainAsLeague(state)]), ...state.leagues.filter((l) => l.id !== 'GB1')]) {
    const t = computeTable(lg.fixtures, lg.clubIds, undefined, tieRule(lg.id));
    if (!fPosPts.has(lg.id)) {
      fPosPts.set(lg.id, t.map(() => []));
      fGoals.set(lg.id, [0, 0]);
      fTitles.set(lg.id, new Map());
      fBoot.set(lg.id, []);
    }
    t.forEach((r, i) => fPosPts.get(lg.id)![i].push(r.pts));
    const g = fGoals.get(lg.id)!;
    g[0] += t.reduce((x, r) => x + r.gf, 0);
    g[1] += lg.fixtures.length;
    const ti = fTitles.get(lg.id)!;
    ti.set(t[0].clubId, (ti.get(t[0].clubId) ?? 0) + 1);
    const ids = new Set(lg.clubIds);
    let best = 0;
    for (const id in state.players) if (ids.has(state.players[id].clubId)) best = Math.max(best, state.players[id].season.goals);
    fBoot.get(lg.id)!.push(best);
  }
  if ((s + 1) % Math.max(1, Math.floor(SEASONS / 10)) === 0) {
    const el = (Date.now() - t0) / 1000;
    process.stdout.write(`  ${s + 1}/${SEASONS} seasons  (${el.toFixed(0)}s, ~${((el / (s + 1)) * (SEASONS - s - 1)).toFixed(0)}s left)\n`);
  }
}
const secs = (Date.now() - t0) / 1000;

// ------------------------------------------------------------------ report
const pct = (n: number) => (100 * n) / games;
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const gpg = goals / games;
const H = pct(hw), D = pct(dr), A = pct(aw);
const champ = mean(posPts[0]), fourth = mean(posPts[3]), sev = mean(posPts[16]), last = mean(posPts[19]);

const rows = plIds.map((id) => ({
  id, name: name.get(id)!, rep: pl.find((c) => c.id === id)!.reputation,
  avgPos: finishSum.get(id)! / SEASONS, avgPts: ptsSum.get(id)! / SEASONS,
  real: realPos.get(id)!, realPts: realPts.get(id)!, titles: titles.get(id)!,
})).sort((a, b) => a.avgPos - b.avgPos);

function ranks(v: number[]): number[] {
  const idx = v.map((x, i) => [x, i] as [number, number]).sort((a, b) => a[0] - b[0]);
  const r = new Array(v.length).fill(0);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
}
function pearson(x: number[], y: number[]): number {
  const mx = mean(x), my = mean(y);
  let n = 0, dx = 0, dy = 0;
  for (let i = 0; i < x.length; i++) {
    n += (x[i] - mx) * (y[i] - my);
    dx += (x[i] - mx) ** 2;
    dy += (y[i] - my) ** 2;
  }
  return n / Math.sqrt(dx * dy);
}
const rho = pearson(ranks(rows.map((r) => r.avgPos)), ranks(rows.map((r) => r.real)));
// ceiling: how well the strength the engine plays with (reputation = avg top-15 Overall, plus the
// real recent form of prompt 11) orders the real table; and the ratings alone, for reference
const formOf = (id: number) => (full.realForm?.[id] ?? 0) * (FORM.decay[0] ?? 0);
const rhoRep = pearson(ranks(rows.map((r) => -(r.rep + formOf(r.id)))), ranks(rows.map((r) => r.real)));
const rhoRatings = pearson(ranks(rows.map((r) => -r.rep)), ranks(rows.map((r) => r.real)));

const ok = (cond: boolean) => (cond ? 'OK ' : '!! ');
const f1 = (x: number) => x.toFixed(1);
console.log(`\nPitchside calibration: ${SEASONS} seasons, ${games.toLocaleString()} matches in ${secs.toFixed(1)}s (seed ${SEED})\n`);
console.log('Metric                      Sim      Target     Real 25/26');
console.log(`${ok(Math.abs(gpg - TARGET.goalsPerGame) <= 0.1)}Goals per game          ${gpg.toFixed(2).padStart(6)}   ${TARGET.goalsPerGame.toFixed(2).padStart(6)}     ${(realGoals / results.length).toFixed(2)}`);
console.log(`${ok(Math.abs(H - TARGET.home) <= 2)}Home wins %            ${f1(H).padStart(6)}   ${f1(TARGET.home).padStart(6)}     ${f1((100 * realH) / results.length)}`);
console.log(`${ok(Math.abs(D - TARGET.draw) <= 2)}Draws %                ${f1(D).padStart(6)}   ${f1(TARGET.draw).padStart(6)}     ${f1((100 * realD) / results.length)}`);
console.log(`${ok(Math.abs(A - TARGET.away) <= 2)}Away wins %            ${f1(A).padStart(6)}   ${f1(TARGET.away).padStart(6)}     ${f1((100 * (results.length - realH - realD)) / results.length)}`);
console.log(`${ok(champ >= TARGET.champion[0] && champ <= TARGET.champion[1])}Champion points        ${f1(champ).padStart(6)}   ${'80-95'.padStart(6)}     ${realTable[0].pts}`);
console.log(`${ok(Math.abs(fourth - TARGET.fourth) <= 4)}4th place points       ${f1(fourth).padStart(6)}   ${String(TARGET.fourth).padStart(6)}     ${realTable[3].pts}`);
console.log(`${ok(Math.abs(sev - TARGET.seventeenth) <= 4)}17th place points      ${f1(sev).padStart(6)}   ${String(TARGET.seventeenth).padStart(6)}     ${realTable[16].pts}`);
console.log(`${ok(last >= TARGET.last[0] && last <= TARGET.last[1])}Last place points      ${f1(last).padStart(6)}   ${'20-30'.padStart(6)}     ${realTable[19].pts}`);
const gb = mean(bootGoals);
console.log(`${ok(gb >= TARGET.goldenBoot[0] && gb <= TARGET.goldenBoot[1])}Golden Boot (goals)    ${f1(gb).padStart(6)}   ${'22-30'.padStart(6)}     ${leagueTargets.GB1?.topScorer !== undefined ? `${leagueTargets.GB1.topScorer.toFixed(1)} (Premier League real average 2021/22-2025/26)` : ''}`);
console.log(`${ok(rho >= TARGET.spearman)}Spearman sim vs real   ${rho.toFixed(3).padStart(6)}   ${'>=0.70'.padStart(6)}   (avg finishing position vs real 2025/26 table)`);
console.log(`${ok(rhoRep >= TARGET.spearman)}Spearman rep vs real   ${rhoRep.toFixed(3).padStart(6)}   ${'>=0.70'.padStart(6)}   (reputation + real form (FORM) vs real table: the strength ceiling)`);
console.log(`   Spearman ratings only  ${rhoRatings.toFixed(3).padStart(6)}            (reputation alone, no real form)`);
console.log('');
console.log(`   Home goals/game ${(homeGoals / games).toFixed(2)}   away goals/game ${(awayGoals / games).toFixed(2)}`);
if (plIsMain) {
  console.log(`   Shots/game ${(shots / games).toFixed(1)}   on target ${(onT / games).toFixed(1)}   xG/game ${(xg / games).toFixed(2)}   xG/shot ${(xg / shots).toFixed(3)}`);
  console.log(`   Yellows/game ${(yel / games).toFixed(2)}   reds/game ${(reds / games).toFixed(3)}   injuries/team/game ${(inj / games / 2).toFixed(3)}`);
  console.log(`   Avg |possession - 50| ${(possSpread / games).toFixed(1)} pts`);
} else {
  console.log(`   xG/game ${(xg / games).toFixed(2)}   (the PL plays as one of the other six here: shots, cards and possession are not collected)`);
}
console.log(`   Champion goals ${mean(champGoals).toFixed(0)} (real 2025/26: ${realTable[0].gf})`);
{
  const [ls, lse] = poissonSlope(slopeObs.league);
  const cs = slopeObs.cl.length ? poissonSlope(slopeObs.cl) : [NaN, NaN];
  console.log(`   Rating sensitivity (goals x e^(slope per Overall point of squad gap)): league games ${ls.toFixed(3)} ± ${lse.toFixed(3)}`
    + `${WITH_CL ? `, Champions League ${cs[0].toFixed(3)} ± ${cs[1].toFixed(3)}` : ''}   (real: league 0.063, European 0.066)`);
}

if (WITH_CL) {
  const clName = new Map(clubs.map((c) => [c.id, c.shortName]));
  const top = [...clWinners.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const plWins = [...clWinners.entries()].filter(([id]) => plSet.has(id)).reduce((s, [, n]) => s + n, 0);
  console.log(`\nChampions League (${clClubs.length} clubs; PL entrants ${clClubs.filter((id) => plSet.has(id)).map((id) => clName.get(id)).join(', ')})`);
  console.log(`   Winners: ${top.map(([id, n]) => `${clName.get(id)} ${(100 * n / SEASONS).toFixed(0)}%`).join(', ')}`);
  const plShare = 100 * plWins / SEASONS;
  console.log(`${ok(plShare >= 25 && plShare <= 33)}PL clubs win it ${plShare.toFixed(1)}% of seasons (target 25-33%; real 2010-2025: ~27%)`);
  const bigWinners = [...clWinners.entries()].filter(([, n]) => n / SEASONS > 0.05);
  const bigLeagues = new Set(bigWinners.map(([id]) => clubs.find((c) => c.id === id)?.league));
  console.log(`${ok(bigWinners.length >= 5 && bigLeagues.size >= 3)}${bigWinners.length} clubs win it more than 5% of seasons, from ${bigLeagues.size} leagues (target 5+ from 3+)`);
  console.log(`   PL entrants reached: ${[...plClStages.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${(100 * n / (SEASONS * 4)).toFixed(0)}%`).join(', ')}`);
  console.log(`   Knockout deciders: ${(100 * clEt / Math.max(1, clKo)).toFixed(0)}% go to extra time, ${(100 * clPens / Math.max(1, clKo)).toFixed(0)}% to penalties (real: ~20% / ~10%)`);
}

if (WITH_CL) {
  const clName = new Map(clubs.map((c) => [c.id, c.shortName]));
  const leagueOfClub = new Map(clubs.map((c) => [c.id, c.league]));
  for (const c of ['uel', 'uecl'] as const) {
    const st = euroStats[c];
    const byLeague = new Map<string, number>();
    for (const [id, n] of st.winners) byLeague.set(leagueOfClub.get(id) ?? '?', (byLeague.get(leagueOfClub.get(id) ?? '?') ?? 0) + n);
    const top = [...st.winners.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    console.log(`\n${EURO[c].name} (${euroClubs[c].length} clubs; PL entrants ${euroClubs[c].filter((id) => plSet.has(id)).map((id) => clName.get(id)).join(', ') || 'none'})`);
    console.log(`   Winners by league: ${[...byLeague.entries()].sort((a, b) => b[1] - a[1]).map(([lg, n]) => `${leagueName(lg)} ${(100 * n / SEASONS).toFixed(0)}%`).join(', ')}`);
    console.log(`   Top winners: ${top.map(([id, n]) => `${clName.get(id)} ${(100 * n / SEASONS).toFixed(0)}%`).join(', ')}`);
    console.log(`   Knockout deciders: ${(100 * st.et / Math.max(1, st.ko)).toFixed(0)}% go to extra time, ${(100 * st.pens / Math.max(1, st.ko)).toFixed(0)}% to penalties (real: ~20% / ~10%)`);
  }
  const ppg = (b: number[]) => (b[1] ? b[0] / b[1] : NaN);
  const tueGap = ppg(midweek.tue) - ppg(midweek.restTue);
  const thuGap = ppg(midweek.thu) - ppg(midweek.restThu);
  console.log(`\nMidweek load (league points per game at the weekend after a midweek game vs weekends with none)`);
  console.log(`   Tuesday (UCL) clubs:     ${ppg(midweek.tue).toFixed(2)} vs ${ppg(midweek.restTue).toFixed(2)}  (${tueGap >= 0 ? '+' : ''}${tueGap.toFixed(2)})`);
  console.log(`   Thursday (UEL/UECL):     ${ppg(midweek.thu).toFixed(2)} vs ${ppg(midweek.restThu).toFixed(2)}  (${thuGap >= 0 ? '+' : ''}${thuGap.toFixed(2)})`);
  console.log(`${ok(thuGap - tueGap >= -0.12)}Thursday penalty beyond Tuesday's: ${(thuGap - tueGap).toFixed(2)} pts/game (target: no worse than -0.12; real studies find a small effect)`);
}

if (WITH_CUPS) {
  for (const c of KNOCKOUT_CUPS) {
    const st = cupStats[c];
    const lgId = cupCfg(c).league as LeagueId;
    console.log(`\n${cupCfg(c).name} (${leagueName(lgId)})`);
    console.log(`   Winners: ${[...st.winners.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${(100 * n / SEASONS).toFixed(0)}%`).join(', ')}`);
    const plShare = 100 * st.plWins / SEASONS;
    if (c === 'fac') console.log(`${ok(plShare >= 85)}PL clubs win it ${plShare.toFixed(0)}% of seasons (benchmark ~90%; every winner since 2000 was a PL club, 2 of 52 finalists were not)`);
    else if (c === 'efl') console.log(`   PL clubs win it ${plShare.toFixed(0)}% of seasons (real since 2000: ~96%)`);
    else console.log(`   ${leagueName(lgId)} clubs win it ${plShare.toFixed(0)}% of seasons`);
    console.log(`   Upsets: the lower-division side wins ${(100 * st.upsets / Math.max(1, st.cross)).toFixed(0)}% of ties between levels; top-division clubs lose ${(100 * st.plUpsets / Math.max(1, st.plCross)).toFixed(0)}% of their ties against lower-division clubs (${(100 * (st.plUpsets - st.plLostLow) / Math.max(1, st.plCross - st.plVsLow)).toFixed(0)}% v pool clubs, ${(100 * st.plLostLow / Math.max(1, st.plVsLow)).toFixed(0)}% v lower-league clubs)`);
    console.log(`   Games ${(st.games / SEASONS).toFixed(0)}/season: ${(100 * st.et / Math.max(1, st.games)).toFixed(0)}% extra time, ${(100 * st.pens / Math.max(1, st.games)).toFixed(0)}% penalties`);
  }
  console.log(`${ok(clashes === 0)}Clubs playing twice within 2 days: ${clashes}`);
}

if (WITH_FOREIGN) {
  const clName = new Map(clubs.map((c) => [c.id, c.shortName]));
  console.log('\nOther leagues: sim / real average 2021/22-2025/26 (OK = all within ±4 pts and ±0.1 goals)');
  console.log('                       Champion    4th         Last safe   Last        Goals/game    Top scorer (sim / real)');
  for (const id of FOREIGN_LEAGUES) {
    const pp = fPosPts.get(id);
    const t = leagueTargets[id];
    if (!pp) continue;
    const n = pp.length;
    const g = fGoals.get(id)!;
    const gpgL = g[0] / g[1];
    const real = (i: number) => (t && t.pts.length === n ? t.pts[i] : (tables2025[id]?.[i]?.pts ?? NaN));
    const cell = (i: number) => `${mean(pp[i]).toFixed(0).padStart(3)} / ${real(i).toFixed(0).padEnd(5)}`;
    const good = [0, 3, n - 4, n - 1].every((i) => Math.abs(mean(pp[i]) - real(i)) <= FOREIGN_TOL.pts)
      && (!t || Math.abs(gpgL - t.goalsPerGame) <= FOREIGN_TOL.goals);
    const titles = [...fTitles.get(id)!.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
      .map(([c, k]) => `${clName.get(c)} ${(100 * k / SEASONS).toFixed(0)}%`).join(', ');
    console.log(`${ok(good)}${leagueName(id).padEnd(18)} ${cell(0)}  ${cell(3)}  ${cell(n - 4)}  ${cell(n - 1)}  ${gpgL.toFixed(2)} / ${(t?.goalsPerGame ?? NaN).toFixed(2)}   ${mean(fBoot.get(id)!).toFixed(1).padStart(4)} / ${t?.topScorer?.toFixed(1) ?? '-'}`);
    console.log(`      titles: ${titles}`);
    if (args.includes('--curves')) {
      console.log(`      sim  ${pp.map((x) => mean(x).toFixed(0).padStart(3)).join('')}`);
      console.log(`      real ${pp.map((_, i) => real(i).toFixed(0).padStart(3)).join('')}`);
    }
  }
  console.log('   (Ligue 1 averages 2023/24-2025/26 only: it had 20 clubs before. FOREIGN.goalScale tunes goals/game.)');
}

console.log('\nAverage points by finishing position');
console.log('   ' + posPts.map((p, i) => `${i + 1}:${mean(p).toFixed(0)}`).join('  '));
if (leagueTargets.GB1) console.log('   real 2021/22-2025/26: ' + leagueTargets.GB1.pts.map((p, i) => `${i + 1}:${p.toFixed(0)}`).join('  '));

console.log('\nClub                        Rep   AvgPos  AvgPts   Real  RealPts  Diff   Titles');
for (const r of rows) {
  const diff = r.avgPos - r.real;
  console.log(`${r.name.padEnd(26)} ${r.rep.toFixed(1).padStart(5)}  ${r.avgPos.toFixed(1).padStart(6)}  ${r.avgPts.toFixed(1).padStart(6)}  ${String(r.real).padStart(5)}  ${String(r.realPts).padStart(7)}  ${(diff >= 0 ? '+' : '') + diff.toFixed(1).padStart(5)}  ${(100 * r.titles / SEASONS).toFixed(1).padStart(5)}%`);
}

// ------------------------------------------------------------------ advice
console.log('\nSuggested config.ts changes');
const tips: string[] = [];
if (gpg < TARGET.goalsPerGame - 0.1) tips.push(`Goals low (${gpg.toFixed(2)}): raise MATCH.xgMean from ${MATCH.xgMean} to ~${(MATCH.xgMean * TARGET.goalsPerGame / gpg).toFixed(3)}.`);
if (gpg > TARGET.goalsPerGame + 0.1) tips.push(`Goals high (${gpg.toFixed(2)}): lower MATCH.xgMean from ${MATCH.xgMean} to ~${(MATCH.xgMean * TARGET.goalsPerGame / gpg).toFixed(3)}.`);
if (H - A < (TARGET.home - TARGET.away) - 3) tips.push('Home edge too small: raise MATCH.homeChanceMult (+0.02 steps) or MATCH.homePossessionBonus.');
if (H - A > (TARGET.home - TARGET.away) + 3) tips.push('Home edge too big: lower MATCH.homeChanceMult (-0.02 steps).');
if (D > TARGET.draw + 2) tips.push('Too many draws: more goals or a wider strength spread (raise MATCH.chanceK) both reduce draws.');
if (D < TARGET.draw - 2) tips.push('Too few draws: lower MATCH.chanceK slightly, or lower goals per game.');
if (champ < TARGET.champion[0] || last > TARGET.last[1]) tips.push('Table too compressed: raise MATCH.chanceK (+0.005) and/or MATCH.possessionK (+0.003), or MATCH.xgSkillK.');
if (champ > TARGET.champion[1]) tips.push('Champion too strong: lower MATCH.chanceK (-0.005) and/or MATCH.possessionK.');
if (last < TARGET.last[0] || sev < TARGET.seventeenth - 3) tips.push(`Bottom of the table too weak: make sitting deep pay off more for weak sides. Lower TACTIC_EFFECTS.mentality.defensive.chanceAgainst (now ${TACTIC_EFFECTS.mentality.defensive.chanceAgainst}) by 0.04, or raise AI.weakerThreshold (now ${AI.weakerThreshold}) towards -1 so more underdogs park the bus. MATCH.diffSaturation (now ${MATCH.diffSaturation}) barely moves it.`);
if (rho < TARGET.spearman) {
  if (rho >= rhoRep - 0.03) tips.push(`Spearman ${rho.toFixed(2)} < 0.75, but the engine already matches the ratings' own ordering (${rhoRep.toFixed(2)}). Engine constants cannot fix this: the Overall model in pipeline/build_data.py has to carry more 2025/26 team performance.`);
  else tips.push(`Spearman ${rho.toFixed(2)} is below the ratings' ceiling (${rhoRep.toFixed(2)}): raise MATCH.chanceK (+0.005) so results follow strength more closely.`);
}
if (mean(bootGoals) > TARGET.goldenBoot[1]) tips.push(`Golden Boot ${mean(bootGoals).toFixed(1)} is high: lower SHOOTER_WEIGHTS.ST or SHOOTER_ATT_POWER so goals spread across the team.`);
if (mean(bootGoals) < TARGET.goldenBoot[0]) tips.push(`Golden Boot ${mean(bootGoals).toFixed(1)} is low: raise SHOOTER_WEIGHTS.ST or SHOOTER_ATT_POWER.`);
if (yel / games < 3.2 || yel / games > 3.8) tips.push(`Yellows ${(yel / games).toFixed(2)}/game: scale DISCIPLINE.yellowsPerMatch by ${(3.5 / (yel / games)).toFixed(2)}.`);
if (!tips.length) tips.push('Everything is inside the target bands. Leave config.ts as it is.');
for (const t of tips) console.log(' - ' + t);
