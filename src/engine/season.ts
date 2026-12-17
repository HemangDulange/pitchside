// Season flow: tables, applying results, between-round processing, awards, board verdict.
import { banIn, compLabel } from './comps';
import { aiPickTeam, buildTeamInput, isAvailable } from './ai';
import { managerPref } from './managers';
import type { Style } from './ai';
import { BENCH_SIZE, BOARD, CAREER, DIFFICULTY, DISCIPLINE, EURO_LEAGUE_FORM, FITNESS, FOREIGN, FORM, MATCH, MATCH_RUN_IN, SEASON, TIEBREAK, SQUAD } from './config';
import { realFormPoints, strengthRating } from './form';
import { relegationSpots } from './leagues';
import { simulateMatch } from './match';
import { greedyAssign, slotRoles } from './positions';
import { hashSeed, mulberry32 } from './rng';
import type {
  Award, BoardPatience, LeagueId, Competition, Difficulty, Fixture, FormationId, GameState, MatchResult, PlayerState, SeasonSummary, TableRow, TeamInput,
} from './types';

// ------------------------------------------------------------------ helpers
export function squadOf(state: GameState, clubId: number): PlayerState[] {
  const out: PlayerState[] = [];
  for (const id in state.players) {
    const p = state.players[id];
    if (p.clubId === clubId) out.push(p);
  }
  return out;
}

export function squadsByClub(state: GameState): Map<number, PlayerState[]> {
  const m = new Map<number, PlayerState[]>();
  for (const id in state.players) {
    const p = state.players[id];
    if (!p.clubId) continue;
    let arr = m.get(p.clubId);
    if (!arr) m.set(p.clubId, (arr = []));
    arr.push(p);
  }
  return m;
}

export function emptySeasonStats() {
  return { apps: 0, starts: 0, minutes: 0, goals: 0, assists: 0, yellows: 0, reds: 0, ratingSum: 0, cleanSheets: 0 };
}

/** Champions League fields every new player starts with. */
export function emptyClFields() {
  return { clStats: emptySeasonStats(), clYellows: 0, clSuspension: 0, cupStats: {}, cupYellows: {}, cupBans: {} };
}

export function roundFixtures(state: GameState, round: number): Fixture[] {
  return state.fixtures.filter((f) => f.round === round);
}

export function userFixture(state: GameState, round = state.currentRound): Fixture | undefined {
  return state.fixtures.find((f) => f.round === round && (f.home === state.userClubId || f.away === state.userClubId));
}

// ------------------------------------------------------------------ table
export type TieRule = 'gd' | 'h2h';

/** The tie-break rule of a league (config TIEBREAK); 'gd' for anything not listed. */
export function tieRule(league: string | undefined): TieRule {
  return (league && TIEBREAK[league]) || 'gd';
}

export function computeTable(
  fixtures: Fixture[], clubIds: number[], names?: Record<number, { shortName: string }>, rule: TieRule = 'gd',
): TableRow[] {
  const rows = new Map<number, TableRow>();
  for (const id of clubIds) {
    rows.set(id, { clubId: id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0, form: [] });
  }
  const played = fixtures.filter((f) => f.played).sort((a, b) => a.round - b.round);
  for (const f of played) {
    const h = rows.get(f.home);
    const a = rows.get(f.away);
    if (!h || !a) continue;
    h.p++; a.p++;
    h.gf += f.hg; h.ga += f.ag; a.gf += f.ag; a.ga += f.hg;
    if (f.hg > f.ag) { h.w++; a.l++; h.pts += 3; h.form.push('W'); a.form.push('L'); }
    else if (f.hg < f.ag) { a.w++; h.l++; a.pts += 3; a.form.push('W'); h.form.push('L'); }
    else { h.d++; a.d++; h.pts++; a.pts++; h.form.push('D'); a.form.push('D'); }
  }
  const out = [...rows.values()];
  for (const r of out) {
    r.gd = r.gf - r.ga;
    r.form = r.form.slice(-SEASON.formLength);
  }
  const last = (x: TableRow, y: TableRow) =>
    names ? names[x.clubId].shortName.localeCompare(names[y.clubId].shortName) : x.clubId - y.clubId;
  const byGd = (x: TableRow, y: TableRow) => y.gd - x.gd || y.gf - x.gf || last(x, y);
  out.sort((x, y) => y.pts - x.pts || byGd(x, y));
  if (rule === 'h2h') {
    // re-order each group of clubs level on points by their mini-league
    for (let i = 0; i < out.length;) {
      let j = i + 1;
      while (j < out.length && out[j].pts === out[i].pts) j++;
      if (j - i > 1) out.splice(i, j - i, ...headToHead(out.slice(i, j), played, byGd));
      i = j;
    }
  }
  return out;
}

/**
 * Order clubs level on points by the games between them: head-to-head points, then head-to-head
 * goal difference, then `fallback` (overall goal difference, goals scored). Only once every one of
 * those games has been played (home and away); until then the fallback alone decides.
 */
function headToHead(group: TableRow[], played: Fixture[], fallback: (x: TableRow, y: TableRow) => number): TableRow[] {
  const ids = new Set(group.map((r) => r.clubId));
  const games = played.filter((f) => ids.has(f.home) && ids.has(f.away));
  if (games.length < group.length * (group.length - 1)) return [...group].sort(fallback);
  const pts = new Map<number, number>();
  const gd = new Map<number, number>();
  for (const id of ids) { pts.set(id, 0); gd.set(id, 0); }
  for (const f of games) {
    gd.set(f.home, gd.get(f.home)! + f.hg - f.ag);
    gd.set(f.away, gd.get(f.away)! + f.ag - f.hg);
    if (f.hg > f.ag) pts.set(f.home, pts.get(f.home)! + 3);
    else if (f.hg < f.ag) pts.set(f.away, pts.get(f.away)! + 3);
    else { pts.set(f.home, pts.get(f.home)! + 1); pts.set(f.away, pts.get(f.away)! + 1); }
  }
  return [...group].sort((x, y) =>
    pts.get(y.clubId)! - pts.get(x.clubId)! || gd.get(y.clubId)! - gd.get(x.clubId)! || fallback(x, y));
}

/** The user's division (the Premier League in saves before v9). */
export function mainLeague(state: GameState): LeagueId {
  return state.leagueId ?? 'GB1';
}

/** Places at the bottom of the user's division that mean relegation for the user (a relegation
 *  play-off place counts: the board does not wait for it). Same numbers as leagues.relegationSpots. */
export function userRelegationPlaces(state: GameState): number {
  const lg = mainLeague(state);
  return lg === 'GB1' ? CAREER.relegationSpots : FOREIGN.relegation[lg] ?? 0;
}

/** League games per club in the user's division (38 in a 20-club league, 34 in an 18-club one). */
export function seasonGames(state: GameState): number {
  const n = state.leagueClubIds.length;
  return (n + (n % 2) - 1) * 2;
}

export function leagueTable(state: GameState): TableRow[] {
  return computeTable(state.fixtures, state.leagueClubIds, state.clubs, tieRule(mainLeague(state)));
}

// ------------------------------------------------------------------ teams for a fixture
export function aiTeamInput(
  state: GameState, clubId: number, oppId: number, home: boolean,
  squads?: Map<number, PlayerState[]>, formationCache?: Map<number, Partial<Record<Style, FormationId>>>,
  comp: Competition = 'league',
): TeamInput {
  const club = state.clubs[clubId];
  const opp = state.clubs[oppId];
  // a loanee cannot face his parent club
  const squad = (squads?.get(clubId) ?? squadOf(state, clubId)).filter((p) => p.loanFrom !== oppId);
  let cache = formationCache?.get(clubId);
  if (formationCache && !cache) formationCache.set(clubId, (cache = {}));
  const { setup } = aiPickTeam(squad, club.reputation, opp.reputation, home, cache, comp, managerPref(state, clubId));
  const input = buildTeamInput(club, setup, state.players, true, comp);
  input.form = clubForm(state, clubId) + euroLeagueForm(state, clubId, comp) + runInDrive(state, clubId, comp);
  return input;
}

const runInCache = new Map<string, { pts: Map<number, number>; safety: number; europe: number }>();
/**
 * The run-in (MATCH_RUN_IN): in the last weeks of a league season an AI club fighting relegation
 * (close to the last safe place and not yet cut adrift) plays a little above itself, and one with
 * nothing left to play for (safe, and well off the European places) a little below. Real tables
 * bunch up around the safety line because of it.
 */
export function runInDrive(state: GameState, clubId: number, comp: Competition = 'league'): number {
  const R = MATCH_RUN_IN;
  if (!R.enabled || comp !== 'league' || clubId === state.userClubId) return 0;
  const lg = state.clubs[clubId]?.league;
  if (!lg) return 0;
  let fixtures: Fixture[], ids: number[];
  if (lg === mainLeague(state)) { fixtures = state.fixtures; ids = state.leagueClubIds; }
  else {
    const L = state.leagues?.find((l) => l.id === lg);
    if (!L) return 0;
    fixtures = L.fixtures; ids = L.clubIds;
  }
  if (!ids.includes(clubId) || ids.length < 10) return 0;
  let played = 0;
  for (const f of fixtures) if (f.played) played++;
  const roundsLeft = (fixtures.length - played) / (ids.length / 2);
  if (roundsLeft > R.lastRounds || roundsLeft <= 0) return 0;
  const key = `${state.seed}|${state.season}|${lg}|${played}`;
  let t = runInCache.get(key);
  if (!t) {
    const table = computeTable(fixtures, ids, undefined, tieRule(lg));
    const spots = relegationSpots(lg) || (ids.length >= 20 ? 3 : 2);
    t = {
      pts: new Map(table.map((r) => [r.clubId, r.pts])),
      safety: table[Math.max(0, ids.length - spots - 1)].pts,
      europe: table[Math.min(table.length - 1, R.europePlaces - 1)].pts,
    };
    if (runInCache.size > 400) runInCache.clear();
    runInCache.set(key, t);
  }
  const pts = t.pts.get(clubId) ?? 0;
  if (pts <= t.safety + R.dangerPoints && t.safety - pts <= R.hopeGap) return R.fight;
  if (pts > t.safety + R.safeBy && pts < t.europe - R.chaseGap) return -R.coast;
  return 0;
}

/**
 * Hidden season form of an AI club (MATCH.seasonFormSd): fixed for the whole season, league and
 * Champions League alike. The club makes e^form times the chances and concedes e^-form times. Ratings never explain everything
 * (a new manager, a settled squad, an injury crisis); this is the part they miss. The user's
 * club has none: its form is whatever the user makes of it.
 */
export function clubForm(state: GameState, clubId: number): number {
  const lift = lowerHalfLift(state, clubId) + leagueSqueeze(state, clubId);
  if (!MATCH.seasonFormSd || clubId === state.userClubId || !difficultyOf(state).aiForm) return lift;
  // the random part, centred on the club's real recent form (form.ts; fades over the first seasons)
  const mean = realFormPoints(state, clubId) * FORM.pointsToForm;
  return lift + mulberry32(hashSeed(state.seed, 'form', state.season, clubId)).normal(mean, MATCH.seasonFormSd);
}

const shapeCache = new Map<string, { median: number; topCut: number }>();
function leagueShape(state: GameState, league: string): { median: number; topCut: number } {
  const key = `${state.seed}|${state.season}|${league}`;
  let v = shapeCache.get(key);
  if (!v) {
    const reps = Object.values(state.clubs).filter((c) => c.league === league && !c.minnow).map((c) => c.reputation).sort((a, b) => b - a);
    v = reps.length
      ? { median: reps[Math.floor(reps.length / 2)], topCut: reps[Math.min(reps.length - 1, Math.max(0, FOREIGN.squeezeTop - 1))] }
      : { median: 0, topCut: 0 };
    if (shapeCache.size > 500) shapeCache.clear();
    shapeCache.set(key, v);
  }
  return v;
}

/** FOREIGN.lowerHalfLift: a club below its league's median reputation plays a little stronger. */
export function lowerHalfLift(state: GameState, clubId: number): number {
  const club = state.clubs[clubId];
  const k = club ? FOREIGN.lowerHalfLift[club.league] ?? 0 : 0;
  if (!k) return 0;
  return Math.max(0, leagueShape(state, club.league).median - club.reputation) * k * FORM.pointsToForm;
}

/** FOREIGN.squeeze: below a league's top FOREIGN.squeezeTop, AI clubs play this share closer to the
 *  league's median (the mid-table pulled down, the bottom pulled up): a tighter middle and bottom. */
export function leagueSqueeze(state: GameState, clubId: number): number {
  const club = state.clubs[clubId];
  const k = club ? FOREIGN.squeeze[club.league] ?? 0 : 0;
  if (!k || clubId === state.userClubId) return 0;
  const { median, topCut } = leagueShape(state, club.league);
  if (club.reputation >= topCut) return 0;
  return (median - club.reputation) * k * FORM.pointsToForm;
}

/** Strength offset of a league's clubs in European games (EURO_LEAGUE_FORM; 0 for most). */
export function euroLeagueForm(state: GameState, clubId: number, comp: Competition): number {
  if (comp !== 'ucl' && comp !== 'uel' && comp !== 'uecl') return 0;
  return EURO_LEAGUE_FORM[state.clubs[clubId]?.league] ?? 0;
}

export function userTeamInput(state: GameState, ai = false, comp: Competition = 'league'): TeamInput {
  const club = state.clubs[state.userClubId];
  const input = buildTeamInput(club, state.userSetup, state.players, ai, comp);
  const form = clubForm(state, state.userClubId) + euroLeagueForm(state, state.userClubId, comp);
  if (form) input.form = form;
  return input;
}

/** Problems that stop the user's team from kicking off. */
export function userSetupProblems(state: GameState, comp: Competition = 'league'): string[] {
  const probs: string[] = [];
  const { lineup, bench } = state.userSetup;
  const filled = lineup.filter((id) => id != null).length;
  if (filled < 11) probs.push(`Only ${filled} of 11 starting slots are filled.`);
  for (const id of [...lineup, ...bench]) {
    if (id == null) continue;
    const p = state.players[id];
    if (!p || p.clubId !== state.userClubId) probs.push('A selected player is no longer at the club.');
    else if (p.injuryWeeks > 0) probs.push(`${p.name} is injured (${p.injuryWeeks} wk).`);
    else if (p.unregistered) probs.push(`${p.name} is not registered (only ${SQUAD.maxSenior} senior players can be).`);
    else if (comp === 'league' && p.suspension > 0) probs.push(`${p.name} is suspended (${p.suspension} match${p.suspension > 1 ? 'es' : ''}).`);
    else if (comp !== 'league' && banIn(p, comp) > 0) probs.push(`${p.name} is suspended in the ${compLabel(comp)} (${banIn(p, comp)} match${banIn(p, comp) > 1 ? 'es' : ''}).`);
  }
  return [...new Set(probs)];
}

// ------------------------------------------------------------------ results
export function applyResult(state: GameState, f: Fixture, res: MatchResult, rngSeed: number): void {
  const rng = mulberry32(hashSeed(rngSeed, 'discipline'));
  f.played = true;
  f.hg = res.homeGoals;
  f.ag = res.awayGoals;
  f.goals = res.goals.map((g) => ({
    pid: g.pid, assist: g.assist, minute: g.minute, clubId: g.side === 0 ? f.home : f.away,
  }));
  f.xg = [res.stats.xg[0], res.stats.xg[1]];
  const conceded: [number, number] = [res.awayGoals, res.homeGoals];
  for (const line of res.players) {
    const p = state.players[line.pid];
    if (!p) continue;
    const s = p.season;
    s.apps++;
    if (line.started) s.starts++;
    s.minutes += line.minutes;
    s.goals += line.goals;
    s.assists += line.assists;
    s.ratingSum += line.rating;
    if (line.started && line.minutes >= 60 && conceded[line.side] === 0
      && ['Goalkeeper', 'Centre-Back', 'Left-Back', 'Right-Back'].includes(p.sub)) s.cleanSheets++;
    p.form = [...p.form, line.rating].slice(-SEASON.formLength);
    p.fitness = Math.max(FITNESS.minFitness, Math.min(100, line.fitnessEnd));
    if (line.red) {
      s.reds++;
      const second = line.yellow; // a red after a yellow in the same match = second booking
      p.suspension += second ? DISCIPLINE.secondYellowBan
        : rng.int(DISCIPLINE.redBanMatches[0], DISCIPLINE.redBanMatches[1]);
    } else if (line.yellow) {
      s.yellows++;
      p.seasonYellows++;
      if (p.seasonYellows % DISCIPLINE.yellowBanThreshold === 0) p.suspension += 1;
    }
  }
  for (const inj of res.injuries) {
    const p = state.players[inj.pid];
    if (!p) continue;
    p.injuryWeeks = Math.max(p.injuryWeeks, inj.weeks);
    p.injury = inj.injury;
  }
}

/** Serve one match of suspension for players of clubs that play this round (before results are applied). */
export function serveSuspensions(state: GameState, clubIds: Set<number>): void {
  for (const id in state.players) {
    const p = state.players[id];
    if (p.suspension > 0 && clubIds.has(p.clubId)) p.suspension--;
  }
}

/** Weekly processing between rounds: fitness recovery and injury countdowns. */
/**
 * Recovery between games. `fraction` of a week passes (1 = a normal week; a midweek game splits the
 * week into CL.recoveryBeforeMidweek + CL.recoveryAfterMidweek). Injuries count down once per week.
 */
export function betweenRounds(state: GameState, fraction = 1, tickInjuries = true): void {
  for (const id in state.players) {
    const p = state.players[id];
    if (p.injuryWeeks > 0) {
      if (tickInjuries) {
        p.injuryWeeks--;
        if (p.injuryWeeks === 0) {
          p.injury = null;
          p.fitness = Math.min(p.fitness, FITNESS.injuredRecoveryCap);
        }
      }
      p.fitness = Math.min(100, p.fitness + FITNESS.weeklyRecovery * 0.5 * fraction);
    } else {
      p.fitness = Math.min(100, p.fitness + FITNESS.weeklyRecovery * fraction);
    }
  }
}

/** Simulate every fixture of the round except `skipId` (the user's live match). */
export function simulateOtherFixtures(state: GameState, round: number, skipId: string | null): { f: Fixture; res: MatchResult }[] {
  const squads = squadsByClub(state);
  const out: { f: Fixture; res: MatchResult }[] = [];
  for (const f of roundFixtures(state, round)) {
    if (f.played || f.id === skipId) continue;
    const seed = hashSeed(state.seed, state.season, f.id);
    const home = f.home === state.userClubId ? userTeamInput(state, true) : aiTeamInput(state, f.home, f.away, true, squads);
    const away = f.away === state.userClubId ? userTeamInput(state, true) : aiTeamInput(state, f.away, f.home, false, squads);
    const res = simulateMatch(home, away, seed, { commentary: false, ...leagueMatchOptions(mainLeague(state)) });
    out.push({ f, res });
  }
  return out;
}

/** A division's scoring character (FOREIGN.goalScale; the Premier League is the reference, 1). */
export function leagueXgScale(league: LeagueId | string): number {
  return FOREIGN.goalScale[league] ?? 1;
}

/** Match options for a league game in a division: its scoring and drawing character. */
export function leagueMatchOptions(league: LeagueId | string): { xgScale: number; levelLateMult: number } {
  return { xgScale: leagueXgScale(league), levelLateMult: FOREIGN.levelLate[league] ?? MATCH.levelLateChanceMult };
}

/** Fix the user's XI after injuries/suspensions: keep valid picks, fill gaps greedily. */
export function repairUserSetup(state: GameState, comp: Competition = 'league', exclude?: Set<number>): string[] {
  const squad = squadOf(state, state.userClubId).filter((p) => isAvailable(p, comp) && !exclude?.has(p.id));
  const ok = new Set(squad.map((p) => p.id));
  const s = state.userSetup;
  const notes: string[] = [];
  const roles = slotRoles(s.formation);
  while (s.lineup.length < roles.length) s.lineup.push(null);
  s.lineup = s.lineup.slice(0, roles.length).map((id) => (id != null && ok.has(id) ? id : null));
  s.bench = s.bench.filter((id) => ok.has(id) && !s.lineup.includes(id));
  // fill empty slots with the best remaining players (bench first, then reserves)
  const empty = s.lineup.map((id, i) => (id == null ? i : -1)).filter((i) => i >= 0);
  if (empty.length) {
    const used = new Set(s.lineup.filter((x): x is number => x != null));
    const pool = squad.filter((p) => !used.has(p.id));
    const picks = greedyAssign(empty.map((i) => roles[i]), pool, true);
    empty.forEach((slot, k) => {
      const p = picks[k];
      if (p) {
        s.lineup[slot] = p.id;
        notes.push(`${p.name} comes into the XI.`);
      }
    });
    s.bench = s.bench.filter((id) => !s.lineup.includes(id));
  }
  // top the bench back up to BENCH_SIZE
  if (s.bench.length < BENCH_SIZE) {
    const used = new Set([...s.lineup.filter((x): x is number => x != null), ...s.bench]);
    const rest = squad.filter((p) => !used.has(p.id)).sort((a, b) => b.ovr - a.ovr);
    if (!s.bench.some((id) => state.players[id]?.sub === 'Goalkeeper')) {
      const gk = rest.find((p) => p.sub === 'Goalkeeper');
      if (gk && s.bench.length < BENCH_SIZE) s.bench.push(gk.id);
    }
    for (const p of rest) {
      if (s.bench.length >= BENCH_SIZE) break;
      if (!s.bench.includes(p.id) && p.sub !== 'Goalkeeper') s.bench.push(p.id);
    }
  }
  return notes;
}

// ------------------------------------------------------------------ 38-0 tracker
export interface Tracker {
  played: number;
  w: number;
  d: number;
  l: number;
  unbeaten: number;
  winRun: number;
  perfectAlive: boolean;
  invincibleAlive: boolean;
  bestUnbeaten: number;      // longest unbeaten run this season
  bestWinRun: number;        // longest winning run this season
  /** The first dropped points: which game (1-based league game number), opponent, result, score. */
  perfectEnded: { game: number; opp: number; result: 'D' | 'L'; gf: number; ga: number } | null;
}

export function tracker(state: GameState): Tracker {
  const mine = state.fixtures
    .filter((f) => f.played && (f.home === state.userClubId || f.away === state.userClubId))
    .sort((a, b) => a.round - b.round);
  let w = 0, d = 0, l = 0, unbeaten = 0, winRun = 0, bestUnbeaten = 0, bestWinRun = 0;
  let perfectEnded: Tracker['perfectEnded'] = null;
  mine.forEach((f, i) => {
    const home = f.home === state.userClubId;
    const gf = home ? f.hg : f.ag;
    const ga = home ? f.ag : f.hg;
    if (gf > ga) { w++; unbeaten++; winRun++; }
    else if (gf === ga) { d++; unbeaten++; winRun = 0; }
    else { l++; unbeaten = 0; winRun = 0; }
    bestUnbeaten = Math.max(bestUnbeaten, unbeaten);
    bestWinRun = Math.max(bestWinRun, winRun);
    if (!perfectEnded && gf <= ga) perfectEnded = { game: i + 1, opp: home ? f.away : f.home, result: gf === ga ? 'D' : 'L', gf, ga };
  });
  return {
    played: mine.length, w, d, l, unbeaten, winRun, perfectAlive: w === mine.length, invincibleAlive: l === 0,
    bestUnbeaten, bestWinRun, perfectEnded,
  };
}

// ------------------------------------------------------------------ end of season
export function expectedPosition(state: GameState, clubId: number): number {
  // the other clubs with their real recent form (early seasons); the user's club on its rating
  const key = (id: number) => (id === state.userClubId ? state.clubs[id].reputation : strengthRating(state, id));
  const sorted = [...state.leagueClubIds].sort((a, b) => key(b) - key(a));
  return sorted.indexOf(clubId) + 1;
}

export const DEFAULT_DIFFICULTY: Difficulty = { patience: 'normal', budgetMult: 1, aiForm: true };

export function difficultyOf(state: GameState): Difficulty {
  return state.difficulty ?? DEFAULT_DIFFICULTY;
}

export function boardVerdict(
  pos: number, expected: number, patience: BoardPatience = 'normal',
): { verdict: string; tone: SeasonSummary['verdictTone'] } {
  const diff = pos - expected;
  const t = DIFFICULTY.patience[patience];
  if (pos === 1) return { verdict: 'Champions! The board is ecstatic. You have exceeded every expectation.', tone: 'great' };
  if (diff <= BOARD.outstanding) return { verdict: `Outstanding. The board expected around ${ordinal(expected)} and you delivered ${ordinal(pos)}.`, tone: 'great' };
  if (diff <= t.met) return { verdict: `Expectations met. The board wanted around ${ordinal(expected)}; ${ordinal(pos)} is acceptable.`, tone: 'good' };
  if (diff <= t.disappointing) return { verdict: `Disappointing. ${ordinal(pos)} is below the board's target of ${ordinal(expected)}.`, tone: 'bad' };
  return { verdict: `Unacceptable. The board expected ${ordinal(expected)}, and ${ordinal(pos)} has them questioning your future.`, tone: 'awful' };
}

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function seasonAwards(state: GameState): Award[] {
  const league = new Set(state.leagueClubIds);
  // players at PL clubs, plus anyone with league games who is now outside the other top divisions
  // (sold to a pool club, released); players at LaLiga, Serie A ... clubs have their own seasons
  const foreign = new Set((state.leagues ?? []).flatMap((l) => l.clubIds));
  const ps = Object.values(state.players).filter((p) => league.has(p.clubId) || (p.season.apps > 0 && !foreign.has(p.clubId)));
  const awards: Award[] = [];
  const avg = (p: PlayerState) => (p.season.apps ? p.season.ratingSum / p.season.apps : 0);
  const best = <T,>(arr: T[], score: (x: T) => number): T | undefined =>
    arr.reduce<T | undefined>((b, x) => (b === undefined || score(x) > score(b) ? x : b), undefined);

  const pots = best(ps.filter((p) => p.season.apps >= 19), avg);
  if (pots) awards.push({ title: 'Player of the Season', pid: pots.id, value: `${avg(pots).toFixed(2)} avg rating` });
  const boot = best(ps, (p) => p.season.goals * 10000 - p.season.minutes / 100);
  if (boot && boot.season.goals > 0) awards.push({ title: 'Golden Boot', pid: boot.id, value: `${boot.season.goals} goals` });
  const play = best(ps, (p) => p.season.assists * 10000 - p.season.minutes / 100);
  if (play && play.season.assists > 0) awards.push({ title: 'Playmaker', pid: play.id, value: `${play.season.assists} assists` });
  const glove = best(ps.filter((p) => p.sub === 'Goalkeeper'), (p) => p.season.cleanSheets * 100 + avg(p));
  if (glove) awards.push({ title: 'Golden Glove', pid: glove.id, value: `${glove.season.cleanSheets} clean sheets` });
  const young = best(ps.filter((p) => p.age <= 21 && p.season.apps >= 10), avg);
  if (young) awards.push({ title: 'Young Player of the Season', pid: young.id, value: `${avg(young).toFixed(2)} avg rating` });
  return awards;
}

export function buildSeasonSummary(state: GameState, expectedPos: number): SeasonSummary {
  const table = leagueTable(state);
  const pos = table.findIndex((r) => r.clubId === state.userClubId) + 1;
  const { verdict, tone } = boardVerdict(pos, expectedPos, difficultyOf(state).patience);
  const t = tracker(state);
  return {
    season: state.season,
    clubId: state.userClubId,
    league: mainLeague(state),
    table,
    userPos: pos,
    expectedPos,
    verdict,
    verdictTone: tone,
    awards: seasonAwards(state),
    champion: table[0].clubId,
    relegated: state.relegation ? table.slice(-userRelegationPlaces(state)).map((r) => r.clubId) : [],
    promoted: [],
    record: { w: t.w, d: t.d, l: t.l },
    runs: { bestUnbeaten: t.bestUnbeaten, bestWinRun: t.bestWinRun, perfectTo: t.perfectEnded ? t.perfectEnded.game - 1 : t.w },
  };
}
