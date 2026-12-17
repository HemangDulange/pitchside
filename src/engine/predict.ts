// Season predictions: quick-simulate the rest of the season many times with a Poisson score model
// (not the full match engine, which would take minutes) and count titles, top-4 finishes,
// relegations and Champions League wins. The model's settings (PREDICT in config.ts) are fitted to
// the engine: goals ~ Poisson(exp(c + home/2 + slope x strength gap + form)), with a random hidden
// form per club and run, like MATCH.seasonFormSd. Pure TypeScript, runs in a web worker.
import { leagueClubs, leagueFixtures, relegationSpots } from './leagues';
import { CL, PREDICT } from './config';
import { TOP_LEAGUES } from './leagues';
import { mulberry32 } from './rng';
import type { Rng } from './rng';
import type { GameState, Predictions, PredictionRow } from './types';

/** Fixture as [home index, away index, played (0/1), home goals, away goals]. */
type Fx = [number, number, number, number, number];

export interface PredictInput {
  season: number;
  fromRound: number;
  seed: number;
  runs: number;
  userClubId: number;
  aiForm: boolean;
  leagues: { id: string; clubs: number[]; strength: number[]; fixtures: Fx[]; goals: number; relSpots: number }[];
  cl: { clubs: number[]; strength: number[]; fixtures: Fx[] } | null;
}

/** A club's strength: average Overall of its best PREDICT.squadTopN players who are not injured. */
function strengthOf(state: GameState): Map<number, number> {
  const byClub = new Map<number, number[]>();
  for (const p of Object.values(state.players)) {
    if (!p.clubId || p.injuryWeeks > 0) continue;
    let arr = byClub.get(p.clubId);
    if (!arr) byClub.set(p.clubId, (arr = []));
    arr.push(p.ovr);
  }
  const out = new Map<number, number>();
  for (const [id, arr] of byClub) {
    arr.sort((a, b) => b - a);
    const top = arr.slice(0, PREDICT.squadTopN);
    out.set(id, top.reduce((s, x) => s + x, 0) / Math.max(1, top.length));
  }
  return out;
}

export function buildPredictInput(state: GameState, runs = PREDICT.runs): PredictInput {
  const str = strengthOf(state);
  const leagues = TOP_LEAGUES.map((id) => {
    const clubs = leagueClubs(state, id);
    const fx = leagueFixtures(state, id);
    const idx = new Map(clubs.map((c, i) => [c, i]));
    return {
      id,
      clubs,
      strength: clubs.map((c) => str.get(c) ?? 70),
      fixtures: fx.filter((f) => idx.has(f.home) && idx.has(f.away))
        .map((f) => [idx.get(f.home)!, idx.get(f.away)!, f.played ? 1 : 0, f.hg, f.ag] as Fx),
      goals: PREDICT.goalsPerGame[id] ?? 2.75,
      relSpots: relegationSpots(id),
    };
  }).filter((l) => l.clubs.length > 1);
  let cl: PredictInput['cl'] = null;
  if (state.cl && state.cl.ties.length === 0) {
    const clubs = state.cl.clubs;
    const idx = new Map(clubs.map((c, i) => [c, i]));
    cl = {
      clubs,
      strength: clubs.map((c) => str.get(c) ?? 75),
      fixtures: state.cl.fixtures.filter((f) => f.stage === 'league')
        .map((f) => [idx.get(f.home)!, idx.get(f.away)!, f.played ? 1 : 0, f.hg, f.ag] as Fx),
    };
  }
  return {
    season: state.season, fromRound: state.currentRound, seed: (state.seed ^ (state.season * 7919) ^ state.currentRound) >>> 0,
    runs, userClubId: state.userClubId, aiForm: state.difficulty?.aiForm ?? true, leagues, cl,
  };
}

function poisson(rng: Rng, lambda: number): number {
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do { k++; p *= rng.next(); } while (p > L && k < 20);
  return k - 1;
}

/** Score one game: [home goals, away goals]. neutral = no home advantage. */
function score(rng: Rng, c: number, sh: number, sa: number, fh: number, fa: number, neutral = false): [number, number] {
  const h = neutral ? 0 : PREDICT.homeAdvantage / 2;
  const d = PREDICT.slope * (sh - sa) + fh - fa;
  return [poisson(rng, Math.exp(c + h + d)), poisson(rng, Math.exp(c - h - d))];
}

/** Log-mean so that two equal sides average `gpg` goals a game with the home advantage. */
function baseLog(gpg: number): number {
  return Math.log(gpg / (2 * Math.cosh(PREDICT.homeAdvantage / 2)));
}

/** Final table order for one simulated run: points, goal difference, goals, then a coin flip. */
function rankTable(n: number, fx: Fx[], rng: Rng, c: number, str: number[], form: number[]): number[] {
  const pts = new Array(n).fill(0), gd = new Array(n).fill(0), gf = new Array(n).fill(0);
  for (const [h, a, played, hg0, ag0] of fx) {
    const [hg, ag] = played ? [hg0, ag0] : score(rng, c, str[h], str[a], form[h], form[a]);
    gf[h] += hg; gf[a] += ag; gd[h] += hg - ag; gd[a] += ag - hg;
    if (hg > ag) pts[h] += 3; else if (hg < ag) pts[a] += 3; else { pts[h]++; pts[a]++; }
  }
  const tie = Array.from({ length: n }, () => rng.next());
  return Array.from({ length: n }, (_, i) => i).sort((x, y) => pts[y] - pts[x] || gd[y] - gd[x] || gf[y] - gf[x] || tie[x] - tie[y]);
}

/** Two legs (the better seed `hi` at home second); a level aggregate goes to the stronger side more often. */
function tie(rng: Rng, c: number, hi: number, lo: number, str: number[], form: number[]): number {
  const [a1, b1] = score(rng, c, str[lo], str[hi], form[lo], form[hi]);
  const [b2, a2] = score(rng, c, str[hi], str[lo], form[hi], form[lo]);
  const hiAgg = b1 + b2, loAgg = a1 + a2;
  if (hiAgg !== loAgg) return hiAgg > loAgg ? hi : lo;
  const pHi = 1 / (1 + Math.exp(-PREDICT.slope * (str[hi] - str[lo])));
  return rng.next() < 0.5 * pHi + 0.25 ? hi : lo;
}

export function runPredictions(input: PredictInput, onProgress?: (done: number, total: number) => void): Predictions {
  const t0 = Date.now();
  const rng = mulberry32(input.seed || 1);
  const sd = input.aiForm ? PREDICT.formSd : 0;
  const formFor = (clubs: number[]) => clubs.map((id) => (id === input.userClubId ? 0 : rng.normal(0, sd)));
  const counts = input.leagues.map((l) => l.clubs.map(() => ({ title: 0, top4: 0, rel: 0, pos: 0 })));
  const clCount = input.cl ? input.cl.clubs.map(() => ({ win: 0, final: 0 })) : [];
  for (let run = 0; run < input.runs; run++) {
    input.leagues.forEach((l, li) => {
      const n = l.clubs.length;
      const order = rankTable(n, l.fixtures, rng, baseLog(l.goals), l.strength, formFor(l.clubs));
      order.forEach((ci, pos) => {
        const c = counts[li][ci];
        c.pos += pos + 1;
        if (pos === 0) c.title++;
        if (pos < 4) c.top4++;
        if (pos >= n - l.relSpots) c.rel++;
      });
    });
    if (input.cl) {
      const { clubs, strength, fixtures } = input.cl;
      const form = formFor(clubs);
      const c = baseLog(2.9);
      const order = rankTable(clubs.length, fixtures, rng, c, strength, form);
      const direct = order.slice(0, CL.directToR16);
      const po = order.slice(CL.directToR16, CL.playoffTo);
      // play-offs: 9 v 24, 10 v 23, ... (the better seed at home second)
      const poWinners = Array.from({ length: po.length / 2 }, (_, i) => tie(rng, c, po[i], po[po.length - 1 - i], strength, form));
      // round of 16: seed 1 v the winner of 16 v 17 ... seed 8 v the winner of 9 v 24
      let round = direct.map((s, i) => tie(rng, c, s, poWinners[poWinners.length - 1 - i], strength, form));
      const bracket = [0, 7, 3, 4, 1, 6, 2, 5];
      round = bracket.map((i) => round[i]);
      while (round.length > 2) {
        const next: number[] = [];
        for (let i = 0; i < round.length; i += 2) next.push(tie(rng, c, round[i], round[i + 1], strength, form));
        round = next;
      }
      const [x, y] = round;
      clCount[x].final++; clCount[y].final++;
      const [gx, gy] = score(rng, c, strength[x], strength[y], form[x], form[y], true);
      const winner = gx !== gy ? (gx > gy ? x : y) : (rng.next() < 1 / (1 + Math.exp(-PREDICT.slope * (strength[x] - strength[y]))) ? x : y);
      clCount[winner].win++;
    }
    if (onProgress && (run + 1) % 25 === 0) onProgress(run + 1, input.runs);
  }
  const R = input.runs;
  const leagues: Record<string, PredictionRow[]> = {};
  input.leagues.forEach((l, li) => {
    leagues[l.id] = l.clubs.map((clubId, ci) => {
      const c = counts[li][ci];
      return { clubId, title: c.title / R, top4: c.top4 / R, rel: c.rel / R, avgPos: c.pos / R };
    }).sort((a, b) => a.avgPos - b.avgPos);
  });
  const cl = input.cl ? input.cl.clubs.map((clubId, i) => ({ clubId, win: clCount[i].win / R, final: clCount[i].final / R }))
    .sort((a, b) => b.win - a.win || b.final - a.final) : [];
  return { season: input.season, runs: R, fromRound: input.fromRound, ms: Date.now() - t0, leagues, cl };
}
