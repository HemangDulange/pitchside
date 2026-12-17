// The other top divisions (LaLiga, Serie A, Bundesliga, Ligue 1, Eredivisie, Liga Portugal).
// They play round by round alongside the Premier League with the same match engine, so their
// tables, scorers, fatigue, injuries and bans are real. Pure TypeScript: no React.
import { CAREER, FOREIGN, SEASON } from './config';
import { generateFixtures, seasonDates } from './fixtures';
import { simulateMatch } from './match';
import { hashSeed } from './rng';
import type { Rng } from './rng';
import type { Style } from './ai';
import { aiTeamInput, applyResult, computeTable, leagueMatchOptions, mainLeague, serveSuspensions, squadsByClub, tieRule } from './season';
import type {
  Fixture, FormationId, ForeignLeague, GameState, LeagueHistoryEntry, LeagueId, PlayoffLeg, RelegationPlayoff, TableRow,
} from './types';

export interface LeagueInfo {
  name: string;
  short: string;      // three-letter country code
  country: string;
  pool: LeagueId | null;    // where its relegated clubs go
  parent: LeagueId | null;  // for a pool: the league it feeds
}

export const LEAGUE_INFO: Record<LeagueId, LeagueInfo> = {
  GB1: { name: 'Premier League', short: 'ENG', country: 'England', pool: 'ENG2', parent: null },
  ES1: { name: 'LaLiga', short: 'ESP', country: 'Spain', pool: 'ES2', parent: null },
  IT1: { name: 'Serie A', short: 'ITA', country: 'Italy', pool: 'IT2', parent: null },
  L1: { name: 'Bundesliga', short: 'GER', country: 'Germany', pool: 'L2', parent: null },
  FR1: { name: 'Ligue 1', short: 'FRA', country: 'France', pool: 'FR2', parent: null },
  NL1: { name: 'Eredivisie', short: 'NED', country: 'Netherlands', pool: 'NL2', parent: null },
  PO1: { name: 'Liga Portugal', short: 'POR', country: 'Portugal', pool: 'PO2', parent: null },
  ENG2: { name: 'Championship', short: 'ENG', country: 'England', pool: null, parent: 'GB1' },
  ES2: { name: 'LaLiga 2', short: 'ESP', country: 'Spain', pool: null, parent: 'ES1' },
  IT2: { name: 'Serie B', short: 'ITA', country: 'Italy', pool: null, parent: 'IT1' },
  L2: { name: '2. Bundesliga', short: 'GER', country: 'Germany', pool: null, parent: 'L1' },
  FR2: { name: 'Ligue 2', short: 'FRA', country: 'France', pool: null, parent: 'FR1' },
  NL2: { name: 'Eerste Divisie', short: 'NED', country: 'Netherlands', pool: null, parent: 'NL1' },
  PO2: { name: 'Liga Portugal 2', short: 'POR', country: 'Portugal', pool: null, parent: 'PO1' },
  ENG3: { name: 'English lower leagues', short: 'ENG', country: 'England', pool: null, parent: null },
  ES3: { name: 'Spanish lower leagues', short: 'ESP', country: 'Spain', pool: null, parent: null },
  IT3: { name: 'Italian lower leagues', short: 'ITA', country: 'Italy', pool: null, parent: null },
  L3: { name: 'German lower leagues', short: 'GER', country: 'Germany', pool: null, parent: null },
  FR3: { name: 'French lower leagues', short: 'FRA', country: 'France', pool: null, parent: null },
  NL3: { name: 'Dutch lower leagues', short: 'NED', country: 'Netherlands', pool: null, parent: null },
  PO3: { name: 'Portuguese lower leagues', short: 'POR', country: 'Portugal', pool: null, parent: null },
  WLD: { name: 'Rest of the world', short: 'WLD', country: 'World', pool: null, parent: null },
};

/** The six top divisions that play alongside the Premier League. */
export const FOREIGN_LEAGUES: LeagueId[] = ['ES1', 'IT1', 'L1', 'FR1', 'NL1', 'PO1'];
export const TOP_LEAGUES: LeagueId[] = ['GB1', ...FOREIGN_LEAGUES];

export function leagueName(id: LeagueId | string | undefined): string {
  return (id && LEAGUE_INFO[id as LeagueId]?.name) || String(id ?? '');
}

export function isTopLeague(id: LeagueId | string | undefined): boolean {
  return TOP_LEAGUES.includes(id as LeagueId);
}

// ------------------------------------------------------------------ calendar
/**
 * Which PL round each of the league's own rounds is played alongside. A 20-club league plays every
 * PL weekend; an 18-club league (34 rounds) skips FOREIGN.blankRounds.
 */
export function roundMap(nClubs: number): number[] {
  const rounds = (nClubs + (nClubs % 2)) - 1;
  const total = rounds * 2;
  const all = Array.from({ length: SEASON.rounds }, (_, i) => i);
  if (total >= SEASON.rounds) return all.slice(0, total);
  const blanks = new Set(FOREIGN.blankRounds.slice(0, SEASON.rounds - total));
  // more blanks needed than configured: spread the rest evenly
  for (let i = 1; blanks.size < SEASON.rounds - total; i++) blanks.add(Math.round((i * SEASON.rounds) / (SEASON.rounds - total + 1)) % SEASON.rounds);
  return all.filter((r) => !blanks.has(r)).slice(0, total);
}

export function makeLeagueFixtures(state: GameState, league: LeagueId, clubIds: number[], season: number): Fixture[] {
  const base = generateFixtures(clubIds, season, hashSeed(state.seed, 'fixtures', league, season));
  const map = roundMap(clubIds.length);
  const dates = seasonDates(season);
  return base.map((f) => ({ ...f, id: `${league}-${f.id}`, round: map[f.round], date: dates[map[f.round]] }));
}

/** The six divisions other than the user's (the user's own lives in state.fixtures). */
export function otherLeagues(state: GameState): LeagueId[] {
  const main = mainLeague(state);
  return TOP_LEAGUES.filter((l) => l !== main);
}

/** Relegation places of a division (when relegation is on). */
export function relegationSpots(lg: LeagueId | string): number {
  return lg === 'GB1' ? CAREER.relegationSpots : FOREIGN.relegation[lg] ?? 0;
}

/** League round number (1-based) of a week, for a division of n clubs (18-club leagues skip weeks). */
export function leagueRoundOf(nClubs: number, week: number): number {
  const i = roundMap(nClubs).indexOf(week);
  return i >= 0 ? i + 1 : 0;
}

/** Fixtures of the user's division. The Premier League keeps its original draw (and calibration). */
export function mainLeagueFixtures(state: GameState, league: LeagueId, clubIds: number[], season: number): Fixture[] {
  if (league === 'GB1') return generateFixtures(clubIds, season, hashSeed(state.seed, 'fixtures', season));
  return makeLeagueFixtures(state, league, clubIds, season);
}

/** The other six divisions as they stand in the club records (club.league). */
export function createForeignLeagues(state: GameState): ForeignLeague[] {
  const clubs = Object.values(state.clubs);
  return otherLeagues(state).map((id) => {
    const clubIds = clubs.filter((c) => c.league === id).map((c) => c.id);
    const pool = LEAGUE_INFO[id].pool;
    const poolIds = clubs.filter((c) => c.league === pool).map((c) => c.id);
    return { id, clubIds, poolIds, fixtures: clubIds.length >= 2 ? makeLeagueFixtures(state, id, clubIds, state.season) : [] };
  });
}

export function foreignLeague(state: GameState, id: LeagueId): ForeignLeague | undefined {
  return state.leagues?.find((l) => l.id === id);
}

/** Fixtures of any top division (the PL included). */
export function leagueFixtures(state: GameState, id: LeagueId): Fixture[] {
  return id === mainLeague(state) ? state.fixtures : foreignLeague(state, id)?.fixtures ?? [];
}

export function leagueClubs(state: GameState, id: LeagueId): number[] {
  return id === mainLeague(state) ? state.leagueClubIds : foreignLeague(state, id)?.clubIds ?? [];
}

/** The user's division as a ForeignLeague record (rollover treats all seven alike). */
export function mainAsLeague(state: GameState): ForeignLeague {
  return { id: mainLeague(state), clubIds: state.leagueClubIds, poolIds: state.poolClubIds, fixtures: state.fixtures };
}

/** Make `league` the user's division: the current one joins the other six, `league` leaves them. */
export function setMainLeague(state: GameState, league: LeagueId): void {
  const current = mainLeague(state);
  if (league === current) return;
  const target = foreignLeague(state, league);
  if (!target) throw new Error(`League ${league} not found`);
  state.leagues = [...(state.leagues ?? []).filter((l) => l.id !== league), mainAsLeague(state)]
    .sort((a, b) => TOP_LEAGUES.indexOf(a.id) - TOP_LEAGUES.indexOf(b.id));
  state.leagueId = league;
  state.leagueClubIds = target.clubIds;
  state.poolClubIds = target.poolIds;
  state.fixtures = target.fixtures;
}

export function tableOf(state: GameState, id: LeagueId): TableRow[] {
  return computeTable(leagueFixtures(state, id), leagueClubs(state, id), state.clubs, tieRule(id));
}

/** A club's top division and its current position there (null for pool clubs). */
export function clubStanding(state: GameState, clubId: number): { league: LeagueId; pos: number; of: number; played: number } | null {
  const lg = state.clubs[clubId]?.league;
  if (!lg || !isTopLeague(lg)) return null;
  const table = tableOf(state, lg);
  const i = table.findIndex((r) => r.clubId === clubId);
  if (i < 0) return null;
  return { league: lg, pos: i + 1, of: table.length, played: table[i].p };
}

/** Goals and assists from a league's fixtures (exact, whoever the player plays for now). */
export function leagueScorers(fixtures: Fixture[]): { pid: number; clubId: number; goals: number; assists: number }[] {
  const m = new Map<number, { pid: number; clubId: number; goals: number; assists: number }>();
  const get = (pid: number, clubId: number) => {
    let r = m.get(pid);
    if (!r) m.set(pid, (r = { pid, clubId, goals: 0, assists: 0 }));
    return r;
  };
  for (const f of fixtures) {
    if (!f.played) continue;
    for (const g of f.goals) {
      get(g.pid, g.clubId).goals++;
      if (g.assist != null) get(g.assist, g.clubId).assists++;
    }
  }
  return [...m.values()];
}

// ------------------------------------------------------------------ playing a round
/**
 * Play every foreign fixture alongside PL round `round`: AI team selection, the full match engine,
 * then the same result processing as the PL (stats, form, fitness, cards, bans, injuries).
 * `light` (old-save upgrade only) keeps the results but leaves fitness, injuries and bans untouched.
 */
export function playForeignRound(state: GameState, round: number, light = false): number {
  const todo: Fixture[] = [];
  for (const lg of state.leagues ?? []) for (const f of lg.fixtures) if (f.round === round && !f.played) todo.push(f);
  if (!todo.length) return 0;
  const squads = squadsByClub(state);
  const cache = new Map<number, Partial<Record<Style, FormationId>>>();
  const sims = todo.map((f) => {
    const home = aiTeamInput(state, f.home, f.away, true, squads, cache);
    const away = aiTeamInput(state, f.away, f.home, false, squads, cache);
    const opts = leagueMatchOptions(state.clubs[f.home].league);
    return { f, res: simulateMatch(home, away, hashSeed(state.seed, state.season, f.id), { commentary: false, ...opts }) };
  });
  const playing = new Set(todo.flatMap((f) => [f.home, f.away]));
  if (light) {
    for (const { f, res } of sims) {
      const keep = res.players.map((l) => {
        const p = state.players[l.pid];
        return p ? { p, fitness: p.fitness, inj: p.injuryWeeks, injury: p.injury, ban: p.suspension, y: p.seasonYellows } : null;
      });
      applyResult(state, f, res, hashSeed(state.seed, 'disc', f.id));
      for (const k of keep) {
        if (!k) continue;
        k.p.fitness = k.fitness; k.p.injuryWeeks = k.inj; k.p.injury = k.injury; k.p.suspension = k.ban; k.p.seasonYellows = k.y;
      }
    }
    return sims.length;
  }
  serveSuspensions(state, playing);
  for (const { f, res } of sims) applyResult(state, f, res, hashSeed(state.seed, 'disc', f.id));
  return sims.length;
}

/** Make sure every foreign fixture has been played (safety net before a rollover). */
export function finishForeignLeagues(state: GameState): void {
  const rounds = new Set<number>();
  for (const lg of state.leagues ?? []) for (const f of lg.fixtures) if (!f.played) rounds.add(f.round);
  for (const r of [...rounds].sort((a, b) => a - b)) playForeignRound(state, r);
}

// ------------------------------------------------------------------ end of season
/** Champions, runners-up and top scorers of all seven top divisions (once per season). */
export function recordLeagueHistory(state: GameState): void {
  if (!state.leagueHistory) state.leagueHistory = [];
  if (state.leagueHistory.some((h) => h.season === state.season)) return;
  for (const id of TOP_LEAGUES) {
    const fx = leagueFixtures(state, id);
    if (!fx.length || fx.some((f) => !f.played)) continue;
    const table = tableOf(state, id);
    const best = leagueScorers(fx).sort((a, b) => b.goals - a.goals || b.assists - a.assists)[0];
    const p = best ? state.players[best.pid] : undefined;
    const entry: LeagueHistoryEntry = {
      season: state.season, league: id, champion: table[0].clubId, runnerUp: table[1].clubId,
      championPts: table[0].pts,
      topScorer: best && best.goals > 0 ? { pid: best.pid, name: p?.name ?? 'Unknown', clubId: best.clubId, goals: best.goals } : null,
    };
    state.leagueHistory.push(entry);
  }
}

export interface LeagueMoves {
  league: LeagueId;
  champion: number;
  relegated: number[];
  promoted: number[];
  playoff?: RelegationPlayoff;
}

export function hasPlayoff(league: LeagueId | string): boolean {
  return FOREIGN.relegationPlayoff && FOREIGN.playoffLeagues.includes(league);
}

/** The relegation play-off: leg 1 at the pool club, leg 2 at the top-flight club, then the winner. */
export function playRelegationPlayoff(state: GameState, league: LeagueId, topClub: number, poolClub: number): RelegationPlayoff {
  const squads = squadsByClub(state);
  const legs: PlayoffLeg[] = [];
  const play = (home: number, away: number, leg: number, knockout?: { previous: [number, number]; twoLegged: boolean }) => {
    const res = simulateMatch(
      aiTeamInput(state, home, away, true, squads), aiTeamInput(state, away, home, false, squads),
      hashSeed(state.seed, 'playoff', state.season, league, leg), { commentary: false, knockout },
    );
    legs.push({ home, away, hg: res.homeGoals, ag: res.awayGoals, aet: res.aet, pens: res.pens });
    return res;
  };
  const first = play(poolClub, topClub, 1);
  const second = play(topClub, poolClub, 2, { previous: [first.awayGoals, first.homeGoals], twoLegged: true });
  const topAgg = second.homeGoals + first.awayGoals;
  const poolAgg = second.awayGoals + first.homeGoals;
  const topWins = topAgg !== poolAgg ? topAgg > poolAgg : !!second.pens && second.pens[0] > second.pens[1];
  return { season: state.season, league, topClub, poolClub, legs, winner: topWins ? topClub : poolClub };
}

/**
 * Relegation and promotion in the six foreign leagues: the bottom FOREIGN.relegation[league] go into
 * that league's pool and the strongest pool clubs (reputation + a little luck) come up. With
 * relegation play-offs on (FOREIGN.relegationPlayoff), the last of those places is decided by a
 * two-legged play-off between the club just above the direct relegation places and the next-best
 * pool club.
 */
/**
 * Relegation and promotion for the given divisions (default: the six other than the user's; rollover
 * passes all seven). A pool club the user has just taken over goes up first (forceUp).
 */
export function foreignRelegation(state: GameState, rng: Rng, relegation: boolean, leagues: ForeignLeague[] = state.leagues ?? [], forceUp: number | null = null): LeagueMoves[] {
  const out: LeagueMoves[] = [];
  for (const lg of leagues) {
    const table = computeTable(lg.fixtures, lg.clubIds, state.clubs, tieRule(lg.id));
    const moves: LeagueMoves = { league: lg.id, champion: table[0]?.clubId ?? 0, relegated: [], promoted: [] };
    const n = Math.min(relegationSpots(lg.id), lg.poolIds.length);
    if (relegation && n > 0) {
      const po = hasPlayoff(lg.id) && table.length > n;
      const direct = po ? n - 1 : n;
      const down = direct > 0 ? table.slice(-direct).map((r) => r.clubId) : [];
      const key = new Map(lg.poolIds.map((id) => [id, state.clubs[id].reputation + rng.range(0, 3)]));
      const ranked = [...lg.poolIds].sort((a, b) => key.get(b)! - key.get(a)!);
      if (forceUp !== null && ranked.includes(forceUp)) {
        ranked.splice(ranked.indexOf(forceUp), 1);
        ranked.unshift(forceUp);
      }
      const up = ranked.slice(0, direct);
      if (po && ranked[direct] !== undefined) {
        const playoff = playRelegationPlayoff(state, lg.id, table[table.length - direct - 1].clubId, ranked[direct]);
        moves.playoff = playoff;
        if (!state.playoffs) state.playoffs = [];
        state.playoffs.push(playoff);
        if (playoff.winner === playoff.poolClub) {
          down.push(playoff.topClub);
          up.push(playoff.poolClub);
        }
      }
      const pool = LEAGUE_INFO[lg.id].pool!;
      lg.clubIds = lg.clubIds.filter((id) => !down.includes(id)).concat(up);
      lg.poolIds = lg.poolIds.filter((id) => !up.includes(id)).concat(down);
      for (const id of down) state.clubs[id].league = pool;
      for (const id of up) state.clubs[id].league = lg.id;
      moves.relegated = down;
      moves.promoted = up;
    }
    out.push(moves);
  }
  return out;
}

export function foreignPrizeMoney(pos: number, league?: LeagueId | string): number {
  const scale = (league ? FOREIGN.prizeScale[league] : undefined) ?? 1;
  return Math.max(0, Math.round(scale * (FOREIGN.prizeMoneyFirst - FOREIGN.prizeMoneyStep * (pos - 1)) / 100_000) * 100_000);
}

/** New fixtures for next season (after relegation has changed the clubs). */
export function newForeignSeason(state: GameState): void {
  for (const lg of state.leagues ?? []) {
    lg.fixtures = lg.clubIds.length >= 2 ? makeLeagueFixtures(state, lg.id, lg.clubIds, state.season) : [];
  }
}

export interface SplitRow { clubId: number; p: number; w: number; d: number; l: number; gf: number; ga: number; pts: number; xgf: number; xga: number; xgn: number }

/**
 * Extra tables from a league's results: home games only, away games only, form (each club's last
 * `formGames` games) and xG for / against (games with stored xG).
 */
export function splitTables(fixtures: Fixture[], clubIds: number[], formGames = 6): Record<'home' | 'away' | 'form' | 'xg', SplitRow[]> {
  const blank = (clubId: number): SplitRow => ({ clubId, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0, xgf: 0, xga: 0, xgn: 0 });
  const mk = () => new Map(clubIds.map((id) => [id, blank(id)]));
  const home = mk(), away = mk(), form = mk(), xg = mk();
  const add = (r: SplitRow, gf: number, ga: number) => {
    r.p++; r.gf += gf; r.ga += ga;
    if (gf > ga) { r.w++; r.pts += 3; } else if (gf === ga) { r.d++; r.pts++; } else r.l++;
  };
  const played = fixtures.filter((f) => f.played).sort((a, b) => a.round - b.round);
  const recent = new Map<number, Fixture[]>();
  for (const f of played) {
    const h = home.get(f.home), a = away.get(f.away);
    if (h) add(h, f.hg, f.ag);
    if (a) add(a, f.ag, f.hg);
    for (const id of [f.home, f.away]) {
      if (!recent.has(id)) recent.set(id, []);
      recent.get(id)!.push(f);
      const x = xg.get(id);
      if (x) add(x, id === f.home ? f.hg : f.ag, id === f.home ? f.ag : f.hg);
      if (x && f.xg) {
        x.xgf += id === f.home ? f.xg[0] : f.xg[1];
        x.xga += id === f.home ? f.xg[1] : f.xg[0];
        x.xgn++;
      }
    }
  }
  for (const [id, list] of recent) {
    const r = form.get(id);
    if (!r) continue;
    for (const f of list.slice(-formGames)) add(r, id === f.home ? f.hg : f.ag, id === f.home ? f.ag : f.hg);
  }
  const byPts = (m: Map<number, SplitRow>) => [...m.values()].sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);
  return {
    home: byPts(home), away: byPts(away), form: byPts(form),
    xg: [...xg.values()].sort((a, b) => (b.xgf - b.xga) - (a.xgf - a.xga)),
  };
}
