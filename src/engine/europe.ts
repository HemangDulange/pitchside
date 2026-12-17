// The three UEFA club competitions (2024+ format), one shared implementation:
// Champions League and Europa League: 36-team league phase, 8 games (2 opponents per pot);
// Conference League: 36 teams, 6 games (1 opponent per pot of 6).
// Then knockout play-offs (9th-24th), round of 16, quarter-finals, semi-finals and a one-off final.
// The knockout helpers (ties, aggregate, extra time, penalties, result processing) are shared with
// the domestic cups. Pure TypeScript: no React.
import { CAREER, CL, EURO, EURO_FILL, EURO_ORDER, FOREIGN, SEASON } from './config';
import type { EuroConfig } from './config';
import { addYellow, banIn, compStats, setBan, serveBan } from './comps';
import { seasonDates } from './fixtures';
import { isTopLeague, LEAGUE_INFO } from './leagues';
import { simulateMatch } from './match';
import type { MatchOptions } from './match';
import { hashSeed, mulberry32 } from './rng';
import type { Rng } from './rng';
import { aiTeamInput, computeTable, squadsByClub, userTeamInput } from './season';
import type {
  ClStage, ClState, ClTie, CupComp, CupFixture, EuroComp, Fixture, GameState, LeagueId, MatchResult, TableRow,
} from './types';

export const STAGE_LABEL: Record<ClStage, string> = {
  league: 'League phase',
  playoff: 'Knockout play-offs',
  r16: 'Round of 16',
  qf: 'Quarter-finals',
  sf: 'Semi-finals',
  final: 'Final',
};

// ------------------------------------------------------------------ competitions
export const EURO_COMPS: EuroComp[] = [...EURO_ORDER];

export function euroCfg(comp: EuroComp): EuroConfig {
  return EURO[comp];
}

export function compOf(cl: ClState): EuroComp {
  return cl.comp ?? 'ucl';
}

/** This season's state of a competition (null when it is not running, e.g. an old save's first season). */
export function euroState(state: GameState, comp: EuroComp): ClState | null {
  if (comp === 'ucl') return state.cl ?? null;
  return state[comp] ?? null;
}

export function setEuroState(state: GameState, comp: EuroComp, cl: ClState | null): void {
  if (comp === 'ucl') state.cl = cl;
  else state[comp] = cl;
}

/** Every competition running this season, Champions League first. */
export function activeEuro(state: GameState): ClState[] {
  return EURO_COMPS.map((c) => euroState(state, c)).filter((x): x is ClState => !!x);
}

/** The European competition a club plays in this season, if any. */
export function clubEuro(state: GameState, clubId: number): ClState | null {
  return activeEuro(state).find((cl) => cl.clubs.includes(clubId)) ?? null;
}

// ------------------------------------------------------------------ dates & slots
export function slotDateFor(cfg: { schedule: { afterRound: number; dayOffset: number }[] }, season: number, slot: number): string {
  const s = cfg.schedule[slot];
  const d = new Date(seasonDates(season)[Math.max(0, s.afterRound)] + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + s.dayOffset);
  return d.toISOString().slice(0, 10);
}

export function clSlotDate(season: number, slot: number, comp: EuroComp = 'ucl'): string {
  return slotDateFor(euroCfg(comp), season, slot);
}

export function slotIndex(stage: ClStage, leg: 0 | 1 | 2, comp: EuroComp = 'ucl'): number {
  return euroCfg(comp).schedule.findIndex((s) => s.stage === stage && s.leg === leg);
}

export function slotLabel(slot: number, comp: EuroComp = 'ucl'): string {
  const cfg = euroCfg(comp);
  const s = cfg.schedule[slot];
  if (s.stage === 'league') return `${cfg.name} · Matchday ${s.matchday}`;
  if (s.stage === 'final') return `${cfg.name} · Final`;
  return `${cfg.name} · ${STAGE_LABEL[s.stage]}, ${s.leg === 1 ? '1st' : '2nd'} leg`;
}

export function fixturesInSlot(cl: ClState, slot: number): CupFixture[] {
  return cl.fixtures.filter((f) => f.slot === slot);
}

/** European slots due before the next league round, in date order. */
export function dueEuroSlots(state: GameState): { comp: EuroComp; slot: number; date: string }[] {
  const out: { comp: EuroComp; slot: number; date: string }[] = [];
  for (const cl of activeEuro(state)) {
    const comp = compOf(cl);
    euroCfg(comp).schedule.forEach((s, i) => {
      if (s.afterRound !== state.currentRound - 1) return;
      if (fixturesInSlot(cl, i).some((f) => !f.played)) out.push({ comp, slot: i, date: clSlotDate(cl.season, i, comp) });
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** The first Champions League slot due before the next league round (kept for old callers). */
export function dueClSlot(state: GameState): number | null {
  return dueEuroSlots(state).find((x) => x.comp === 'ucl')?.slot ?? null;
}

/** Unplayed European slots scheduled right after this league round, in date order. */
export function euroSlotsAfterRound(state: GameState, round: number): { comp: EuroComp; slot: number; date: string }[] {
  const out: { comp: EuroComp; slot: number; date: string }[] = [];
  for (const cl of activeEuro(state)) {
    const comp = compOf(cl);
    euroCfg(comp).schedule.forEach((s, i) => {
      if (s.afterRound === round && fixturesInSlot(cl, i).some((f) => !f.played)) out.push({ comp, slot: i, date: clSlotDate(cl.season, i, comp) });
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export function clSlotAfterRound(state: GameState, round: number): boolean {
  return euroSlotsAfterRound(state, round).length > 0;
}

export function userEuroFixture(state: GameState, comp: EuroComp, slot: number): CupFixture | undefined {
  return euroState(state, comp)?.fixtures.find((f) => f.slot === slot && !f.played
    && (f.home === state.userClubId || f.away === state.userClubId));
}

export function userClFixture(state: GameState, slot: number): CupFixture | undefined {
  return userEuroFixture(state, 'ucl', slot);
}

// ------------------------------------------------------------------ qualification
/** 36 qualifiers: the top N of each league table (CL.allocation). Missing tables fall back to reputation. */
export function qualifyForCl(state: GameState, tables: Partial<Record<LeagueId, number[]>>): number[] {
  return qualifyForEurope(state, tables).ucl;
}

/**
 * Next season's three competitions from the final tables. Each league's clubs are taken in table
 * order: its Champions League places first, then its Europa League places, then its Conference
 * League places (config allocation). Places left over go to the next-best clubs across the leagues
 * (best finishing position first, then reputation), skipping relegated clubs and EURO_FILL.excludeLeagues.
 * Missing tables (old data) fall back to reputation order.
 */
export function qualifyForEurope(state: GameState, tables: Partial<Record<LeagueId, number[]>>): Record<EuroComp, number[]> {
  const out = { ucl: [] as number[], uel: [] as number[], uecl: [] as number[] };
  const taken = new Set<number>();
  const orders = new Map<string, number[]>();
  const leagues = new Set<string>(EURO_ORDER.flatMap((c) => Object.keys(euroCfg(c).allocation)));
  for (const lg of leagues) {
    const inLeague = (id: number) => state.clubs[id]?.league === lg;
    let order = (tables[lg as LeagueId] ?? []).filter(inLeague);
    const extra = Object.values(state.clubs).filter((c) => inLeague(c.id) && !order.includes(c.id))
      .sort((a, b) => b.reputation - a.reputation).map((c) => c.id);
    order = [...order, ...extra];
    orders.set(lg, order);
  }
  // 1. allocated places, competition by competition
  for (const comp of EURO_ORDER) {
    const cfg = euroCfg(comp);
    for (const [lg, n] of Object.entries(cfg.allocation)) {
      const order = (orders.get(lg) ?? []).filter((id) => !taken.has(id));
      for (const id of order.slice(0, n)) { out[comp].push(id); taken.add(id); }
    }
    // 2. leftover places. The Champions League keeps its original rule (reputation among the
    //    non-PL top divisions); the others go by finishing position, then reputation.
    if (out[comp].length < cfg.teams) {
      if (comp === 'ucl') {
        const extra = Object.values(state.clubs)
          .filter((c) => !taken.has(c.id) && c.league !== 'GB1' && isTopLeague(c.league))
          .sort((a, b) => b.reputation - a.reputation).map((c) => c.id);
        for (const id of extra.slice(0, cfg.teams - out[comp].length)) { out[comp].push(id); taken.add(id); }
      } else {
        const cands: { id: number; pos: number; rep: number }[] = [];
        for (const [lg, order] of orders) {
          if (EURO_FILL.excludeLeagues.includes(lg)) continue;
          const relegated = EURO_FILL.skipRelegated && state.relegation ? relegationCount(lg) : 0;
          order.slice(0, order.length - relegated).forEach((id, i) => {
            if (!taken.has(id)) cands.push({ id, pos: i + 1, rep: state.clubs[id].reputation });
          });
        }
        cands.sort((a, b) => a.pos - b.pos || b.rep - a.rep);
        for (const c of cands.slice(0, cfg.teams - out[comp].length)) { out[comp].push(c.id); taken.add(c.id); }
        // still short (there are only seven leagues in the game): the strongest second-division
        // clubs stand in for the smaller nations' clubs (not those of an excluded league's pool)
        if (out[comp].length < cfg.teams) {
          const pool = Object.values(state.clubs).filter((c) => {
            const parent = LEAGUE_INFO[c.league]?.parent;
            return !taken.has(c.id) && parent && !EURO_FILL.excludeLeagues.includes(parent);
          })
            .sort((a, b) => b.reputation - a.reputation).map((c) => c.id);
          for (const id of pool.slice(0, cfg.teams - out[comp].length)) { out[comp].push(id); taken.add(id); }
        }
      }
    }
    out[comp] = out[comp].slice(0, cfg.teams);
  }
  return out;
}

function relegationCount(lg: string): number {
  return lg === 'GB1' ? CAREER.relegationSpots : FOREIGN.relegation[lg] ?? 0;
}

// ------------------------------------------------------------------ league-phase draw
interface DrawCtx {
  leagueOf: (id: number) => string;
  sameLeague: boolean;     // last-resort fallback: allow same-league pairings
  opp: Map<number, Set<number>>;
  count: Map<number, Map<string, number>>;
  limit: number;
}

function canPair(c: DrawCtx, a: number, b: number): boolean {
  if (a === b) return false;
  const la = c.leagueOf(a);
  const lb = c.leagueOf(b);
  if (la === lb && !c.sameLeague) return false;
  if (c.opp.get(a)!.has(b)) return false;
  if ((c.count.get(a)!.get(lb) ?? 0) >= c.limit) return false;
  if ((c.count.get(b)!.get(la) ?? 0) >= c.limit) return false;
  return true;
}

function addPair(c: DrawCtx, a: number, b: number): void {
  c.opp.get(a)!.add(b);
  c.opp.get(b)!.add(a);
  const ca = c.count.get(a)!;
  const cb = c.count.get(b)!;
  ca.set(c.leagueOf(b), (ca.get(c.leagueOf(b)) ?? 0) + 1);
  cb.set(c.leagueOf(a), (cb.get(c.leagueOf(a)) ?? 0) + 1);
}

function removePair(c: DrawCtx, a: number, b: number): void {
  c.opp.get(a)!.delete(b);
  c.opp.get(b)!.delete(a);
  const ca = c.count.get(a)!;
  const cb = c.count.get(b)!;
  ca.set(c.leagueOf(b), (ca.get(c.leagueOf(b)) ?? 1) - 1);
  cb.set(c.leagueOf(a), (cb.get(c.leagueOf(a)) ?? 1) - 1);
}

/** Each team in the pot hosts one pot-mate and visits another: a random 9-cycle. */
function drawSamePot(c: DrawCtx, pot: number[], rng: Rng, games: [number, number][]): boolean {
  for (let attempt = 0; attempt < 400; attempt++) {
    const order = rng.shuffle([...pot]);
    const added: [number, number][] = [];
    let ok = true;
    for (let i = 0; i < order.length; i++) {
      const a = order[i];
      const b = order[(i + 1) % order.length];
      if (!canPair(c, a, b)) { ok = false; break; }
      addPair(c, a, b);
      added.push([a, b]);
    }
    if (ok) {
      games.push(...added);
      return true;
    }
    for (const [a, b] of added) removePair(c, a, b);
  }
  return false;
}

/** A perfect matching where every team in `hosts` hosts one team from `guests`. */
function drawMatching(c: DrawCtx, hosts: number[], guests: number[], rng: Rng, games: [number, number][]): boolean {
  const order = rng.shuffle([...hosts]);
  const used = new Set<number>();
  const res: [number, number][] = [];
  let budget = 20000;
  const dfs = (i: number): boolean => {
    if (i === order.length) return true;
    if (--budget <= 0) return false;
    const a = order[i];
    for (const b of rng.shuffle([...guests])) {
      if (used.has(b) || !canPair(c, a, b)) continue;
      addPair(c, a, b);
      used.add(b);
      res.push([a, b]);
      if (dfs(i + 1)) return true;
      res.pop();
      used.delete(b);
      removePair(c, a, b);
    }
    return false;
  };
  if (dfs(0)) {
    games.push(...res);
    return true;
  }
  return false;
}

/** Gives every club an equal number of home and away games: orient each edge along an Euler circuit. */
function balanceVenues(games: [number, number][]): [number, number][] {
  const adj = new Map<number, { e: number; to: number }[]>();
  games.forEach(([a, b], e) => {
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a)!.push({ e, to: b });
    adj.get(b)!.push({ e, to: a });
  });
  const used = new Array(games.length).fill(false);
  const out: [number, number][] = new Array(games.length);
  const ptr = new Map<number, number>();
  for (const start of adj.keys()) {
    // Hierholzer: walk until stuck, orienting each edge in the direction walked
    const stack = [start];
    while (stack.length) {
      const v = stack[stack.length - 1];
      const list = adj.get(v)!;
      let i = ptr.get(v) ?? 0;
      while (i < list.length && used[list[i].e]) i++;
      ptr.set(v, i);
      if (i === list.length) { stack.pop(); continue; }
      const { e, to } = list[i];
      used[e] = true;
      out[e] = [v, to];
      stack.push(to);
    }
  }
  return out;
}

/** One opponent per pot (Conference League): a perfect matching inside each pot and between every two pots. */
function drawOnePerPot(c: DrawCtx, pots: number[][], rng: Rng, games: [number, number][]): boolean {
  for (const pot of pots) {
    // perfect matching inside the pot: pair the pot with itself, each pair once
    const order = rng.shuffle([...pot]);
    const res: [number, number][] = [];
    const used = new Set<number>();
    let budget = 20000;
    const dfs = (): boolean => {
      const a = order.find((x) => !used.has(x));
      if (a === undefined) return true;
      if (--budget <= 0) return false;
      used.add(a);
      for (const b of rng.shuffle(order.filter((x) => !used.has(x)))) {
        if (!canPair(c, a, b)) continue;
        addPair(c, a, b); used.add(b); res.push([a, b]);
        if (dfs()) return true;
        res.pop(); used.delete(b); removePair(c, a, b);
      }
      used.delete(a);
      return false;
    };
    if (!dfs()) return false;
    games.push(...res);
  }
  for (let i = 0; i < pots.length; i++) {
    for (let j = i + 1; j < pots.length; j++) {
      if (!drawMatching(c, pots[i], pots[j], rng, games)) return false;
    }
  }
  return true;
}

function drawLeaguePhase(cfg: EuroConfig, pots: number[][], leagueOf: (id: number) => string, rng: Rng): [number, number][] {
  const all = pots.flat();
  // country protection first; relaxed step by step if a pot is too one-league-heavy to satisfy it
  const levels: [number, boolean][] = [[cfg.maxOpponentsPerLeague, false], [cfg.maxOpponentsPerLeague + 1, false], [8, false], [8, true]];
  for (const [limit, sameLeague] of levels) {
    for (let attempt = 0; attempt < 120; attempt++) {
      const c: DrawCtx = {
        leagueOf, limit, sameLeague,
        opp: new Map(all.map((id) => [id, new Set<number>()])),
        count: new Map(all.map((id) => [id, new Map<string, number>()])),
      };
      const games: [number, number][] = [];
      let ok = true;
      if (cfg.gamesPerPot === 1) {
        ok = drawOnePerPot(c, pots, rng, games);
        if (ok) return balanceVenues(games);
        continue;
      }
      for (let i = 0; i < pots.length && ok; i++) ok = drawSamePot(c, pots[i], rng, games);
      for (let i = 0; i < pots.length && ok; i++) {
        for (let j = i + 1; j < pots.length && ok; j++) {
          ok = drawMatching(c, pots[i], pots[j], rng, games) && drawMatching(c, pots[j], pots[i], rng, games);
        }
      }
      if (ok) return games;
    }
  }
  throw new Error(`${cfg.name} draw failed`);
}

/** Split the 144 games into 8 matchdays where every team plays exactly once. */
function scheduleMatchdays(games: [number, number][], teams: number[], rng: Rng): number[] | null {
  const md = new Array(games.length).fill(-1);
  const byTeam = new Map<number, number[]>(teams.map((t) => [t, []]));
  games.forEach(([a, b], i) => { byTeam.get(a)!.push(i); byTeam.get(b)!.push(i); });
  const rounds = Math.round((games.length * 2) / teams.length);
  for (let r = 0; r < rounds; r++) {
    const matched = new Set<number>();
    const chosen: number[] = [];
    let budget = 50000;
    const options = (t: number) => byTeam.get(t)!.filter((g) => md[g] === -1 && !matched.has(games[g][0] === t ? games[g][1] : games[g][0]));
    const dfs = (): boolean => {
      if (matched.size === teams.length) return true;
      if (--budget <= 0) return false;
      // most constrained unmatched team first
      let pick = -1, best = 99;
      for (const t of teams) {
        if (matched.has(t)) continue;
        const n = options(t).length;
        if (n < best) { best = n; pick = t; }
        if (n === 0) return false;
      }
      for (const g of rng.shuffle(options(pick))) {
        const [a, b] = games[g];
        matched.add(a); matched.add(b); md[g] = r; chosen.push(g);
        if (dfs()) return true;
        chosen.pop(); md[g] = -1; matched.delete(a); matched.delete(b);
      }
      return false;
    };
    if (!dfs()) return null;
  }
  return md;
}

function pay(state: GameState, cl: ClState, clubId: number, amount: number): void {
  if (!state.clubs[clubId]) return;
  state.clubs[clubId].budget += amount;
  cl.earnings[clubId] = (cl.earnings[clubId] ?? 0) + amount;
}

function makeFixture(cl: ClState, stage: ClStage, slot: number, home: number, away: number, tieId: string | null): CupFixture {
  const comp = compOf(cl);
  const s = euroCfg(comp).schedule[slot];
  return {
    id: `${comp}-${cl.season}-${stage}-${s.leg}-${s.matchday}-${home}-${away}`,
    stage, slot, matchday: s.matchday, leg: s.leg, tieId,
    date: clSlotDate(cl.season, slot, comp), home, away, neutral: stage === 'final',
    played: false, hg: 0, ag: 0, aet: false, pens: null, goals: [],
  };
}

/** Create this season's Champions League (kept for old callers). */
export function createCl(state: GameState, clubs: number[], seed: number): ClState {
  return createEuro(state, 'ucl', clubs, seed);
}

/** Create a competition for this season: pots by reputation, league-phase draw and calendar. */
export function createEuro(state: GameState, comp: EuroComp, clubs: number[], seed: number): ClState {
  const cfg = euroCfg(comp);
  const rng = mulberry32(hashSeed(seed, comp, state.season));
  const sorted = [...clubs].sort((a, b) => state.clubs[b].reputation - state.clubs[a].reputation);
  const pots: number[][] = [];
  for (let i = 0; i < sorted.length; i += cfg.potSize) pots.push(sorted.slice(i, i + cfg.potSize));
  const leagueOf = (id: number) => state.clubs[id].league;
  let games: [number, number][] = [];
  let mds: number[] | null = null;
  for (let attempt = 0; attempt < 30 && !mds; attempt++) {
    games = drawLeaguePhase(cfg, pots, leagueOf, rng);
    mds = scheduleMatchdays(games, sorted, rng);
  }
  if (!mds) throw new Error(`${cfg.name} schedule failed`);
  const cl: ClState = {
    season: state.season, clubs: sorted, pots, fixtures: [], ties: [], rank: null, winner: null, earnings: {},
  };
  if (comp !== 'ucl') cl.comp = comp;
  games.forEach(([h, a], i) => {
    const slot = cfg.schedule.findIndex((s) => s.stage === 'league' && s.matchday === mds![i] + 1);
    cl.fixtures.push(makeFixture(cl, 'league', slot, h, a, null));
  });
  for (const id of sorted) pay(state, cl, id, cfg.prize.participation);
  return cl;
}

// ------------------------------------------------------------------ tables & ties
export function clTable(cl: ClState): TableRow[] {
  const fx: Fixture[] = cl.fixtures.filter((f) => f.stage === 'league').map((f) => ({
    id: f.id, round: f.matchday, date: f.date, home: f.home, away: f.away, played: f.played,
    hg: f.hg, ag: f.ag, goals: [],
  }));
  return computeTable(fx, cl.clubs);
}

/** Aggregate for a tie: [high, low] goals, and the shoot-out if there was one. */
/** Shared knockout helper (European and domestic cups). */
export interface KnockoutTie { id: string; high: number; low: number }

export function tieScore(cl: { fixtures: CupFixture[] }, tie: KnockoutTie): { high: number; low: number; pens: [number, number] | null; played: number } {
  const legs = cl.fixtures.filter((f) => f.tieId === tie.id && f.played);
  let high = 0, low = 0;
  let pens: [number, number] | null = null;
  for (const f of legs) {
    if (f.home === tie.high) { high += f.hg; low += f.ag; } else { high += f.ag; low += f.hg; }
    if (f.pens) pens = f.home === tie.high ? [f.pens[0], f.pens[1]] : [f.pens[1], f.pens[0]];
  }
  return { high, low, pens, played: legs.length };
}

export function tieWinner(cl: { fixtures: CupFixture[] }, tie: KnockoutTie): number {
  const s = tieScore(cl, tie);
  if (s.high !== s.low) return s.high > s.low ? tie.high : tie.low;
  if (s.pens) return s.pens[0] > s.pens[1] ? tie.high : tie.low;
  return tie.high;
}

function better(cl: ClState, a: number, b: number): [number, number] {
  const ra = cl.rank?.[a] ?? 99;
  const rb = cl.rank?.[b] ?? 99;
  return ra <= rb ? [a, b] : [b, a];
}

function addTie(cl: ClState, stage: ClTie['stage'], order: number, a: number, b: number): ClTie {
  const [high, low] = better(cl, a, b);
  const tie: ClTie = { id: `${stage}-${order}`, stage, order, high, low, winner: null };
  const comp = compOf(cl);
  cl.ties.push(tie);
  if (stage === 'final') {
    cl.fixtures.push(makeFixture(cl, 'final', slotIndex('final', 0, comp), high, low, tie.id));
  } else {
    cl.fixtures.push(makeFixture(cl, stage, slotIndex(stage, 1, comp), low, high, tie.id));
    cl.fixtures.push(makeFixture(cl, stage, slotIndex(stage, 2, comp), high, low, tie.id));
  }
  return tie;
}

/** Called after the last slot of a stage: settle ties, pay prize money, draw the next round. */
function progress(state: GameState, cl: ClState, stage: ClStage, rng: Rng): void {
  const cfg = euroCfg(compOf(cl));
  if (stage === 'league') {
    const table = clTable(cl);
    cl.rank = {};
    table.forEach((r, i) => { cl.rank![r.clubId] = i + 1; });
    const at = (pos: number) => table[pos - 1].clubId;
    for (let pos = 1; pos <= cfg.directToR16; pos++) pay(state, cl, at(pos), cfg.prize.r16);
    // play-offs: 9/10 v 23/24, 11/12 v 21/22, 13/14 v 19/20, 15/16 v 17/18
    const groups: [number[], number[]][] = [[[9, 10], [23, 24]], [[11, 12], [21, 22]], [[13, 14], [19, 20]], [[15, 16], [17, 18]]];
    for (const [seeded, unseeded] of groups) {
      const u = rng.shuffle([...unseeded]);
      addTie(cl, 'playoff', seeded[0], at(seeded[0]), at(u[0]));
      addTie(cl, 'playoff', seeded[1], at(seeded[1]), at(u[1]));
    }
    return;
  }
  const ties = cl.ties.filter((t) => t.stage === stage);
  for (const t of ties) t.winner = tieWinner(cl, t);
  const win = (order: number) => ties.find((t) => t.order === order)!.winner!;
  if (stage === 'playoff') {
    const table = clTable(cl);
    const at = (pos: number) => table[pos - 1].clubId;
    // seeds 1/2 meet the 15/16 v 17/18 winners, 3/4 the 13/14 ties, 5/6 the 11/12 ties, 7/8 the 9/10 ties
    const map: [number[], number[]][] = [[[1, 2], [15, 16]], [[3, 4], [13, 14]], [[5, 6], [11, 12]], [[7, 8], [9, 10]]];
    for (const [seeds, pts] of map) {
      const p = rng.shuffle([...pts]);
      addTie(cl, 'r16', seeds[0], at(seeds[0]), win(p[0]));
      addTie(cl, 'r16', seeds[1], at(seeds[1]), win(p[1]));
      pay(state, cl, win(p[0]), cfg.prize.r16);
      pay(state, cl, win(p[1]), cfg.prize.r16);
    }
  } else if (stage === 'r16') {
    const pairs = [[1, 8], [4, 5], [2, 7], [3, 6]];
    pairs.forEach(([a, b], i) => {
      addTie(cl, 'qf', i + 1, win(a), win(b));
      pay(state, cl, win(a), cfg.prize.qf);
      pay(state, cl, win(b), cfg.prize.qf);
    });
  } else if (stage === 'qf') {
    [[1, 2], [3, 4]].forEach(([a, b], i) => {
      addTie(cl, 'sf', i + 1, win(a), win(b));
      pay(state, cl, win(a), cfg.prize.sf);
      pay(state, cl, win(b), cfg.prize.sf);
    });
  } else if (stage === 'sf') {
    addTie(cl, 'final', 1, win(1), win(2));
    pay(state, cl, win(1), cfg.prize.final);
    pay(state, cl, win(2), cfg.prize.final);
  } else if (stage === 'final') {
    cl.winner = win(1);
    pay(state, cl, cl.winner, cfg.prize.winner);
  }
}

// ------------------------------------------------------------------ playing a slot
/** Knockout settings for a cup fixture: a one-off game (final, domestic single games) or the 2nd leg. */
export function knockoutOptions(cl: { fixtures: CupFixture[] }, f: CupFixture): MatchOptions['knockout'] {
  if (f.stage === 'final' || f.leg === 0 && f.stage !== 'league') return { previous: [0, 0], twoLegged: false };
  if (f.leg !== 2) return undefined;
  const first = cl.fixtures.find((x) => x.tieId === f.tieId && x.leg === 1);
  if (!first) return undefined;
  // first leg: home = this tie's away side
  return { previous: [first.ag, first.hg], twoLegged: true };
}

/**
 * Stats, form, fitness, cards, bans and injuries from a cup game (any competition other than the
 * league). Each competition's yellow cards and bans are counted separately (comps.ts).
 */
export function applyCupResult(state: GameState, f: CupFixture, res: MatchResult, rngSeed: number, comp: CupComp = 'ucl', yellowBan = CL.yellowBanThreshold): void {
  const rng = mulberry32(hashSeed(rngSeed, 'ucl-discipline'));
  f.played = true;
  f.hg = res.homeGoals;
  f.ag = res.awayGoals;
  f.aet = res.aet;
  f.pens = res.pens;
  f.goals = res.goals.map((g) => ({ pid: g.pid, assist: g.assist, minute: g.minute, clubId: g.side === 0 ? f.home : f.away }));
  const conceded: [number, number] = [res.awayGoals, res.homeGoals];
  for (const line of res.players) {
    const p = state.players[line.pid];
    if (!p) continue;
    const s = compStats(p, comp);
    s.apps++;
    if (line.started) s.starts++;
    s.minutes += line.minutes;
    s.goals += line.goals;
    s.assists += line.assists;
    s.ratingSum += line.rating;
    if (line.started && line.minutes >= 60 && conceded[line.side] === 0
      && ['Goalkeeper', 'Centre-Back', 'Left-Back', 'Right-Back'].includes(p.sub)) s.cleanSheets++;
    p.form = [...p.form, line.rating].slice(-SEASON.formLength);
    p.fitness = Math.max(0, Math.min(100, line.fitnessEnd));
    if (line.red) {
      s.reds++;
      setBan(p, comp, banIn(p, comp) + (line.yellow ? 1 : rng.int(1, 3)));
    } else if (line.yellow) {
      s.yellows++;
      if (addYellow(p, comp) % yellowBan === 0) setBan(p, comp, banIn(p, comp) + 1);
    }
  }
  for (const inj of res.injuries) {
    const p = state.players[inj.pid];
    if (!p) continue;
    p.injuryWeeks = Math.max(p.injuryWeeks, inj.weeks);
    p.injury = inj.injury;
  }
}

/**
 * Play every remaining fixture in a European slot. If `user` is given, that fixture's result comes
 * from the user's live match; every other fixture is simulated. `userAi` lets the AI run the user's
 * club (used by Node scripts). Then stage progression. Fitness recovery is the calendar's job (game.ts).
 */
export function playEuroSlot(
  state: GameState, comp: EuroComp, slot: number,
  user?: { fixtureId: string; result: MatchResult },
  userAi = false,
): { f: CupFixture; res: MatchResult }[] {
  const cl = euroState(state, comp)!;
  const cfg = euroCfg(comp);
  const fx = fixturesInSlot(cl, slot).filter((f) => !f.played);
  const squads = squadsByClub(state);
  const sims: { f: CupFixture; res: MatchResult }[] = [];
  for (const f of fx) {
    if (user && f.id === user.fixtureId) continue;
    const input = (club: number, opp: number, home: boolean) =>
      club === state.userClubId
        ? userTeamInput(state, true, comp)
        : aiTeamInput(state, club, opp, home, squads, undefined, comp);
    if (!userAi && (f.home === state.userClubId || f.away === state.userClubId)) continue;
    const res = simulateMatch(input(f.home, f.away, !f.neutral), input(f.away, f.home, false), hashSeed(state.seed, f.id), {
      commentary: false, neutral: f.neutral, knockout: knockoutOptions(cl, f),
    });
    sims.push({ f, res });
  }
  // bans in this competition are served by clubs playing in this slot
  const playing = new Set(fx.flatMap((f) => [f.home, f.away]));
  for (const id in state.players) {
    const p = state.players[id];
    if (playing.has(p.clubId) && banIn(p, comp) > 0) serveBan(p, comp);
  }
  const all = user ? [{ f: fx.find((x) => x.id === user.fixtureId)!, res: user.result }, ...sims] : sims;
  for (const { f, res } of all) {
    if (!f) continue;
    applyCupResult(state, f, res, hashSeed(state.seed, 'ucl', f.id), comp, cfg.yellowBanThreshold);
    if (f.stage === 'league') {
      if (f.hg > f.ag) pay(state, cl, f.home, cfg.prize.leagueWin);
      else if (f.hg < f.ag) pay(state, cl, f.away, cfg.prize.leagueWin);
      else { pay(state, cl, f.home, cfg.prize.leagueDraw); pay(state, cl, f.away, cfg.prize.leagueDraw); }
    }
  }
  // stage complete?
  const s = cfg.schedule[slot];
  const stageDone = cl.fixtures.filter((f) => f.stage === s.stage).every((f) => f.played);
  let lastSlot = -1;
  cfg.schedule.forEach((x, i) => { if (x.stage === s.stage) lastSlot = i; });
  const lastSlotOfStage = lastSlot === slot;
  const drawKey = comp === 'ucl' ? 'ucl-draw' : `${comp}-draw`;
  if (stageDone && lastSlotOfStage) progress(state, cl, s.stage, mulberry32(hashSeed(state.seed, drawKey, state.season, s.stage)));
  return all;
}

/** Champions League slot (kept for old callers). */
export function playClSlot(
  state: GameState, slot: number,
  user?: { fixtureId: string; result: MatchResult },
  userAi = false,
): { f: CupFixture; res: MatchResult }[] {
  return playEuroSlot(state, 'ucl', slot, user, userAi);
}

/** How far a club got this season (for the season-end screen and history). */
export function clStageReached(cl: ClState, clubId: number): string | null {
  if (!cl.clubs.includes(clubId)) return null;
  if (cl.winner === clubId) return 'Winners';
  const order: ClTie['stage'][] = ['final', 'sf', 'qf', 'r16', 'playoff'];
  for (const st of order) {
    const t = cl.ties.find((x) => x.stage === st && (x.high === clubId || x.low === clubId));
    if (t) {
      if (st === 'final') return t.winner === null ? 'Final' : 'Runners-up';
      if (t.winner === null) return STAGE_LABEL[st];
      if (t.winner !== clubId) return `Out in the ${STAGE_LABEL[st].toLowerCase()}`;
    }
  }
  if (cl.rank) {
    const r = cl.rank[clubId];
    return r > euroCfg(compOf(cl)).playoffTo ? `Out in the league phase (${r}th)` : STAGE_LABEL.league;
  }
  return STAGE_LABEL.league;
}

export const euroStageReached = clStageReached;

/** Real 2025/26 tables -> 2026/27 qualifiers (season 1). */
export function tablesFromStatic(tables: Partial<Record<LeagueId, { clubId: number }[]>> | undefined): Partial<Record<LeagueId, number[]>> {
  const out: Partial<Record<LeagueId, number[]>> = {};
  if (!tables) return out;
  for (const [lg, rows] of Object.entries(tables)) out[lg as LeagueId] = (rows ?? []).map((r) => r.clubId);
  return out;
}
