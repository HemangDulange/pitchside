// History of a save: players' season-by-season careers, records, finished tables, the manager's
// career and the end-of-season awards. Written once per season (archiveSeason, at the end of it);
// the screens add the season in progress live with the helpers below. Pure TypeScript.
import { AWARDS, MANAGER } from './config';
import { mainLeague } from './season';
import { retiredLine } from './compact';
import { compLabel } from './comps';
import { activeCups, cupCfg } from './cups';
import { activeEuro, clStageReached, compOf, euroCfg } from './europe';
import { TOP_LEAGUES, leagueFixtures, leagueName, tableOf } from './leagues';
import type {
  CupComp, CareerRow, Fixture, GameState, LeagueId, ManagerState, PlayerState, PosGroup, ResultRef, RunRef, SaveRecords, SeasonAwards,
  SeasonSummary,
} from './types';

const KEEP = 10;

export function emptyRecords(): SaveRecords {
  return { biggestWins: [], longestUnbeaten: [], longestWinning: [], clubs: {} };
}

export function newManager(state: GameState): ManagerState {
  const club = state.clubs[state.userClubId];
  return {
    reputation: clampRep((club?.reputation ?? 75) + MANAGER.startOffset),
    games: 0, w: 0, d: 0, l: 0, trophies: [], spells: [{ clubId: state.userClubId, from: state.season, to: null }],
    seasons: [], sackings: 0,
  };
}

function clampRep(x: number): number {
  return Math.round(Math.min(MANAGER.max, Math.max(MANAGER.min, x)) * 10) / 10;
}

// ------------------------------------------------------------------ facts from one season's fixtures
const better = (a: ResultRef, b: ResultRef) =>
  Math.abs(b.hg - b.ag) - Math.abs(a.hg - a.ag) || (b.hg + b.ag) - (a.hg + a.ag);

function topRuns(list: RunRef[]): RunRef[] {
  return [...list].sort((a, b) => b.n - a.n || a.season - b.season).slice(0, KEEP);
}

/** Records from the season in progress (or just finished): every top division and the Champions League. */
export function seasonFacts(state: GameState): SaveRecords {
  const out = emptyRecords();
  const results: ResultRef[] = [];
  const addResult = (comp: string, f: { home: number; away: number; hg: number; ag: number }) => {
    const r: ResultRef = { season: state.season, comp, home: f.home, away: f.away, hg: f.hg, ag: f.ag };
    results.push(r);
    if (r.hg === r.ag) return;
    const [winner, loser] = r.hg > r.ag ? [r.home, r.away] : [r.away, r.home];
    const cw = (out.clubs[winner] ??= {});
    const cl = (out.clubs[loser] ??= {});
    if (!cw.bigWin || better(r, cw.bigWin) < 0) cw.bigWin = r;
    if (!cl.bigLoss || better(r, cl.bigLoss) < 0) cl.bigLoss = r;
  };
  for (const lg of TOP_LEAGUES) {
    const fx = leagueFixtures(state, lg).filter((f) => f.played).sort((a, b) => a.round - b.round);
    for (const f of fx) addResult(lg, f);
    const runs = leagueRuns(fx);
    for (const [clubId, r] of runs) {
      out.longestUnbeaten.push({ clubId, season: state.season, league: lg, n: r.bestUnbeaten });
      out.longestWinning.push({ clubId, season: state.season, league: lg, n: r.bestWin });
    }
  }
  for (const cl of activeEuro(state)) {
    const code = euroCfg(compOf(cl)).short;
    for (const f of cl.fixtures) if (f.played) addResult(code, f);
  }
  // domestic cups: only games between two real clubs (not the generated lower-league sides)
  for (const cup of activeCups(state)) {
    const code = cupCfg(cup.comp).short;
    for (const f of cup.fixtures) if (f.played && !state.clubs[f.home]?.minnow && !state.clubs[f.away]?.minnow) addResult(code, f);
  }
  out.biggestWins = results.filter((r) => r.hg !== r.ag).sort(better).slice(0, KEEP);
  out.longestUnbeaten = topRuns(out.longestUnbeaten);
  out.longestWinning = topRuns(out.longestWinning);
  return out;
}

function leagueRuns(fx: Fixture[]): Map<number, { unbeaten: number; win: number; bestUnbeaten: number; bestWin: number }> {
  const m = new Map<number, { unbeaten: number; win: number; bestUnbeaten: number; bestWin: number }>();
  const step = (club: number, gf: number, ga: number) => {
    let r = m.get(club);
    if (!r) m.set(club, (r = { unbeaten: 0, win: 0, bestUnbeaten: 0, bestWin: 0 }));
    if (gf > ga) { r.unbeaten++; r.win++; } else if (gf === ga) { r.unbeaten++; r.win = 0; } else { r.unbeaten = 0; r.win = 0; }
    r.bestUnbeaten = Math.max(r.bestUnbeaten, r.unbeaten);
    r.bestWin = Math.max(r.bestWin, r.win);
  };
  for (const f of fx) { step(f.home, f.hg, f.ag); step(f.away, f.ag, f.hg); }
  return m;
}

export function mergeRecords(a: SaveRecords, b: SaveRecords): SaveRecords {
  const clubs: SaveRecords['clubs'] = { ...a.clubs };
  for (const [id, r] of Object.entries(b.clubs)) {
    const cur = { ...(clubs[Number(id)] ?? {}) };
    if (r.bigWin && (!cur.bigWin || better(r.bigWin, cur.bigWin) < 0)) cur.bigWin = r.bigWin;
    if (r.bigLoss && (!cur.bigLoss || better(r.bigLoss, cur.bigLoss) < 0)) cur.bigLoss = r.bigLoss;
    clubs[Number(id)] = cur;
  }
  return {
    biggestWins: [...a.biggestWins, ...b.biggestWins].sort(better).slice(0, KEEP),
    longestUnbeaten: topRuns([...a.longestUnbeaten, ...b.longestUnbeaten]),
    longestWinning: topRuns([...a.longestWinning, ...b.longestWinning]),
    clubs,
  };
}

/** Stored records plus the season in progress (if it is not archived yet). */
export function liveRecords(state: GameState): SaveRecords {
  const stored = state.records ?? emptyRecords();
  return state.archivedSeason === state.season ? stored : mergeRecords(stored, seasonFacts(state));
}

// ------------------------------------------------------------------ players
function avg(sum: number, n: number): number {
  return n > 0 ? Math.round((sum / n) * 100) / 100 : 0;
}

export function careerRowNow(state: GameState, p: PlayerState): CareerRow {
  const s = p.season;
  const c = p.clStats;
  return {
    s: state.season, c: p.clubId, lg: state.clubs[p.clubId]?.league ?? '', ov: p.ovr,
    a: s.apps, g: s.goals, as: s.assists, r: avg(s.ratingSum, s.apps), cs: s.cleanSheets, m: s.minutes,
    ca: c.apps, cg: c.goals, cas: c.assists, cr: avg(c.ratingSum, c.apps), ccs: c.cleanSheets,
    ...otherComps(p),
  };
}

/** Stats in the competitions other than the league and the Champions League. */
function otherComps(p: PlayerState): Pick<CareerRow, 'x'> {
  const x: NonNullable<CareerRow['x']> = {};
  for (const [comp, st] of Object.entries(p.cupStats ?? {})) {
    if (!st || st.apps === 0) continue;
    x[comp as CupComp] = [st.apps, st.goals, st.assists, avg(st.ratingSum, st.apps), st.cleanSheets];
  }
  return Object.keys(x).length ? { x } : {};
}

/** Apps, goals and assists in the other competitions of a career row. */
function otherTotals(r: CareerRow): [number, number, number] {
  let a = 0, g = 0, as = 0;
  for (const v of Object.values(r.x ?? {})) if (v) { a += v[0]; g += v[1]; as += v[2]; }
  return [a, g, as];
}

/** Finished seasons plus the one in progress (when it is not archived yet). */
export function playerCareer(state: GameState, p: PlayerState): CareerRow[] {
  const rows = [...(p.career ?? [])];
  if (state.archivedSeason !== state.season && !rows.some((r) => r.s === state.season)) rows.push(careerRowNow(state, p));
  return rows;
}

/** League titles and Champions Leagues won by the player's club in seasons he finished there, plus awards. */
export function playerHonours(state: GameState, p: PlayerState): { season: number; title: string }[] {
  const out: { season: number; title: string }[] = [];
  for (const r of p.career ?? []) {
    const h = state.leagueHistory?.find((x) => x.season === r.s && x.league === r.lg);
    if (h && h.champion === r.c) out.push({ season: r.s, title: `${leagueName(r.lg)} champion` });
    const cl = state.clHistory?.find((x) => x.season === r.s);
    if (cl && cl.winner === r.c && r.ca > 0) out.push({ season: r.s, title: 'Champions League winner' });
    for (const [comp, list] of Object.entries(state.cupHistory ?? {})) {
      const h = list?.find((x) => x.season === r.s);
      if (h && h.winner === r.c && (r.x?.[comp as CupComp]?.[0] ?? 0) > 0) out.push({ season: r.s, title: `${compLabel(comp as CupComp)} winner` });
    }
  }
  for (const sum of state.history ?? []) {
    for (const a of sum.awards ?? []) if (a.pid === p.id) out.push({ season: sum.season, title: `${leagueName(sum.league ?? 'GB1')} ${a.title}` });
  }
  for (const aw of state.awardsHistory ?? []) {
    if (aw.poty[0]?.pid === p.id) out.push({ season: aw.season, title: 'European Player of the Year' });
    else if (aw.poty.some((x) => x.pid === p.id)) out.push({ season: aw.season, title: `European Player of the Year: ${aw.poty.findIndex((x) => x.pid === p.id) + 1}${aw.poty.findIndex((x) => x.pid === p.id) === 1 ? 'nd' : 'rd'}` });
    for (const [lg, xi] of Object.entries(aw.tots)) if (xi.includes(p.id)) out.push({ season: aw.season, title: `${leagueName(lg)} Team of the Season` });
  }
  return out.sort((a, b) => b.season - a.season || a.title.localeCompare(b.title));
}

export interface AllTimeLine { pid: number; apps: number; goals: number; assists: number; seasons: number }

/** All-time totals (league, Champions League and every other competition) for every player in the save (optionally for one club). */
export function allTimeTotals(state: GameState, clubId?: number): AllTimeLine[] {
  const out: AllTimeLine[] = [];
  for (const p of Object.values(state.players)) {
    let apps = 0, goals = 0, assists = 0, seasons = 0;
    for (const r of playerCareer(state, p)) {
      if (clubId !== undefined && r.c !== clubId) continue;
      const [xa, xg, xas] = otherTotals(r);
      apps += r.a + r.ca + xa; goals += r.g + r.cg + xg; assists += r.as + r.cas + xas;
      if (r.a + r.ca + xa > 0) seasons++;
    }
    if (apps > 0) out.push({ pid: p.id, apps, goals, assists, seasons });
  }
  // retired players the records keep (compact.ts)
  for (const r of Object.values(state.retired ?? {})) {
    const line = retiredLine(r, clubId);
    if (line.apps > 0) out.push({ pid: r.id, ...line });
  }
  return out;
}

// ------------------------------------------------------------------ clubs
export function clubSeasons(state: GameState, clubId: number): { season: number; league: string; pos: number; of: number; pts: number; live?: boolean }[] {
  type Row = { season: number; league: string; pos: number; of: number; pts: number; live?: boolean };
  const out: Row[] = (state.seasonTables ?? []).flatMap((t) => {
    const i = t.order.indexOf(clubId);
    return i < 0 ? [] : [{ season: t.season, league: t.league, pos: i + 1, of: t.order.length, pts: t.pts[i] }];
  });
  const lg = state.clubs[clubId]?.league;
  if (lg && TOP_LEAGUES.includes(lg) && !out.some((x) => x.season === state.season)) {
    const t = tableOf(state, lg);
    const i = t.findIndex((r) => r.clubId === clubId);
    if (i >= 0 && t[i].p > 0) out.push({ season: state.season, league: lg, pos: i + 1, of: t.length, pts: t[i].pts, live: true });
  }
  return out.sort((a, b) => a.season - b.season);
}

export function clubTrophies(state: GameState, clubId: number): { season: number; title: string }[] {
  const out: { season: number; title: string }[] = [];
  for (const h of state.leagueHistory ?? []) if (h.champion === clubId) out.push({ season: h.season, title: `${leagueName(h.league)} champions` });
  for (const h of state.clHistory ?? []) if (h.winner === clubId) out.push({ season: h.season, title: 'Champions League winners' });
  for (const [comp, list] of Object.entries(state.cupHistory ?? {})) {
    for (const h of list ?? []) if (h.winner === clubId) out.push({ season: h.season, title: `${compLabel(comp as CupComp)} winners` });
  }
  return out.sort((a, b) => b.season - a.season);
}

/** Most league titles, Champions Leagues and other trophies (by competition) in this save. */
export function trophyCounts(state: GameState): { clubId: number; league: number; cl: number; other: Partial<Record<CupComp, number>>; total: number }[] {
  type Row = { clubId: number; league: number; cl: number; other: Partial<Record<CupComp, number>>; total: number };
  const m = new Map<number, Row>();
  const get = (id: number) => m.get(id) ?? (m.set(id, { clubId: id, league: 0, cl: 0, other: {}, total: 0 }), m.get(id)!);
  for (const h of state.leagueHistory ?? []) { get(h.champion).league++; get(h.champion).total++; }
  for (const h of state.clHistory ?? []) { get(h.winner).cl++; get(h.winner).total++; }
  for (const [comp, list] of Object.entries(state.cupHistory ?? {})) {
    for (const h of list ?? []) {
      const r = get(h.winner);
      r.other[comp as CupComp] = (r.other[comp as CupComp] ?? 0) + 1;
      r.total++;
    }
  }
  return [...m.values()].sort((a, b) => b.league + b.cl - (a.league + a.cl) || b.cl - a.cl || b.total - a.total);
}

// ------------------------------------------------------------------ manager
function userRecord(state: GameState): { w: number; d: number; l: number } {
  const u = state.userClubId;
  let w = 0, d = 0, l = 0;
  const fx = [...state.fixtures, ...activeEuro(state).flatMap((cl) => cl.fixtures), ...activeCups(state).flatMap((c) => c.fixtures)];
  for (const f of fx) {
    if (!f.played || (f.home !== u && f.away !== u)) continue;
    const gf = f.home === u ? f.hg : f.ag;
    const ga = f.home === u ? f.ag : f.hg;
    if (gf > ga) w++; else if (gf === ga) d++; else l++;
  }
  return { w, d, l };
}

/** Manager totals including the season in progress. */
export function liveManager(state: GameState): ManagerState {
  const m = state.manager ?? newManager(state);
  if (state.archivedSeason === state.season) return m;
  const r = userRecord(state);
  return { ...m, games: m.games + r.w + r.d + r.l, w: m.w + r.w, d: m.d + r.d, l: m.l + r.l };
}

// ------------------------------------------------------------------ awards
const XI_SHAPE: [PosGroup, number][] = [['Goalkeeper', 1], ['Defender', 4], ['Midfield', 3], ['Attack', 3]];

export function teamOfTheSeason(state: GameState, league: string): number[] {
  const lg = league as LeagueId;
  const clubs = new Set(TOP_LEAGUES.includes(lg) ? tableOf(state, lg).map((r) => r.clubId) : []);
  const games = (clubs.size - 1) * 2;
  const minMinutes = AWARDS.totsMinMinutesShare * games * 90;
  const pool = Object.values(state.players).filter((p) => clubs.has(p.clubId) && p.season.minutes >= minMinutes && p.season.apps > 0);
  const xi: number[] = [];
  for (const [pos, n] of XI_SHAPE) {
    pool.filter((p) => p.pos === pos)
      .sort((a, b) => b.season.ratingSum / b.season.apps - a.season.ratingSum / a.season.apps || b.ovr - a.ovr)
      .slice(0, n).forEach((p) => xi.push(p.id));
  }
  return xi;
}

export function playerOfTheYear(state: GameState): SeasonAwards['poty'] {
  const scored: SeasonAwards['poty'] = [];
  for (const p of Object.values(state.players)) {
    const lg = state.clubs[p.clubId]?.league;
    if (!lg || !TOP_LEAGUES.includes(lg) || p.season.apps === 0) continue;
    const n = tableOf(state, lg).length;
    if (p.season.minutes < AWARDS.potyMinMinutesShare * (n - 1) * 2 * 90) continue;
    const rating = p.season.ratingSum / p.season.apps;
    const stage = state.cl ? clStageReached(state.cl, p.clubId) : null;
    const bonus = stage && p.clStats.apps > 0 ? AWARDS.potyClBonus[stage] ?? 0 : 0;
    const contrib = p.season.goals + p.season.assists + p.clStats.goals + p.clStats.assists;
    const score = rating * AWARDS.potyRatingWeight + contrib * AWARDS.potyContributionWeight + bonus;
    const note = `${rating.toFixed(2)} avg in ${leagueName(lg)}, ${p.season.goals + p.clStats.goals} goals, ${p.season.assists + p.clStats.assists} assists${stage && p.clStats.apps > 0 ? `, Champions League: ${stage}` : ''}`;
    scored.push({ pid: p.id, clubId: p.clubId, score: Math.round(score * 100) / 100, note });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, 3);
}

// ------------------------------------------------------------------ the end-of-season archive
/**
 * Write this season into the save's history: every player's season line, the records, all seven
 * final tables, the awards, and the manager's season (reputation, trophies). Runs once per season
 * (endSeason; rolloverSeason calls it again as a safety net for older saves).
 */
export function archiveSeason(state: GameState, summary?: SeasonSummary): void {
  if (state.archivedSeason === state.season) return;
  const season = state.season;
  // players
  for (const p of Object.values(state.players)) {
    const top = TOP_LEAGUES.includes(state.clubs[p.clubId]?.league ?? '');
    if (!top && p.season.apps === 0 && p.clStats.apps === 0 && p.clubId !== state.userClubId) continue;
    (p.career ??= []).push(careerRowNow(state, p));
  }
  // records and tables
  state.records = mergeRecords(state.records ?? emptyRecords(), seasonFacts(state));
  state.seasonTables ??= [];
  for (const lg of TOP_LEAGUES) {
    const t = tableOf(state, lg);
    if (!t.length || t.every((r) => r.p === 0)) continue;
    state.seasonTables.push({ season, league: lg, order: t.map((r) => r.clubId), pts: t.map((r) => r.pts) });
  }
  // awards
  state.awardsHistory ??= [];
  if (!state.awardsHistory.some((a) => a.season === season)) {
    const tots: Record<string, number[]> = {};
    for (const lg of TOP_LEAGUES) tots[lg] = teamOfTheSeason(state, lg);
    state.awardsHistory.push({ season, tots, poty: playerOfTheYear(state) });
  }
  // manager
  const m = state.manager ?? newManager(state);
  const r = userRecord(state);
  m.games += r.w + r.d + r.l; m.w += r.w; m.d += r.d; m.l += r.l;
  const sum = summary ?? state.history?.[state.history.length - 1];
  const club = state.userClubId;
  let delta = 0;
  if (sum && sum.season === season) {
    m.seasons.push({
      season, clubId: club, league: sum.league ?? mainLeague(state), pos: sum.userPos, expected: sum.expectedPos,
      verdict: sum.verdict, tone: sum.verdictTone, ...r,
    });
    const diff = sum.expectedPos - sum.userPos;
    delta += diff >= 0 ? diff * MANAGER.perPlaceAboveTarget : -diff * MANAGER.perPlaceBelowTarget;
    if (sum.userPos === 1) {
      m.trophies.push({ season, title: `${leagueName(sum.league ?? mainLeague(state))} title`, clubId: club });
      delta += MANAGER.leagueTitle;
    }
  }
  if (state.cl) {
    const stage = clStageReached(state.cl, club);
    if (stage === 'Winners') { m.trophies.push({ season, title: 'Champions League', clubId: club }); delta += MANAGER.clWin; }
    else if (stage === 'Runners-up') delta += MANAGER.clFinal;
  }
  for (const cl of activeEuro(state)) {
    const comp = compOf(cl);
    if (comp === 'ucl' || cl.winner !== club) continue;
    m.trophies.push({ season, title: compLabel(comp), clubId: club });
    delta += MANAGER.cupWin[comp] ?? 0;
  }
  for (const cup of activeCups(state)) {
    if (cup.winner !== club) continue;
    m.trophies.push({ season, title: compLabel(cup.comp), clubId: club });
    delta += MANAGER.cupWin[cup.comp] ?? MANAGER.domesticCupWin;
  }
  if (state.phase === 'sacked') {
    m.sackings++;
    delta += MANAGER.sacked;
    const spell = m.spells.find((s) => s.to === null);
    if (spell) spell.to = season;
  }
  m.reputation = clampRep(m.reputation + delta);
  state.manager = m;
  state.archivedSeason = season;
}

/** Old saves: rebuild what can be rebuilt from the season summaries (v5 migration). */
export function managerFromHistory(state: GameState): ManagerState {
  const m = newManager(state);
  const first = state.history?.[0];
  if (first?.clubId) m.reputation = clampRep((state.clubs[first.clubId]?.reputation ?? 75) + MANAGER.startOffset);
  m.spells = [];
  // a season that has ended but is not archived yet is left to archiveSeason (it adds it at rollover)
  for (const s of (state.history ?? []).filter((x) => x.season < state.season)) {
    const club = s.clubId ?? state.userClubId;
    const last = m.spells[m.spells.length - 1];
    if (!last || last.clubId !== club) {
      if (last && last.to === null) last.to = s.season - 1;
      m.spells.push({ clubId: club, from: s.season, to: null });
    }
    const w = s.record.w, d = s.record.d, l = s.record.l;
    m.games += w + d + l; m.w += w; m.d += d; m.l += l;
    m.seasons.push({ season: s.season, clubId: club, league: s.league ?? 'GB1', pos: s.userPos, expected: s.expectedPos, verdict: s.verdict, tone: s.verdictTone, w, d, l });
    if (s.userPos === 1) m.trophies.push({ season: s.season, title: `${leagueName(s.league ?? 'GB1')} title`, clubId: club });
    if (s.clWinner === club) m.trophies.push({ season: s.season, title: 'Champions League', clubId: club });
    for (const c of s.cups ?? []) if (c.winner === club) m.trophies.push({ season: s.season, title: compLabel(c.comp), clubId: club });
    const diff = s.expectedPos - s.userPos;
    m.reputation = clampRep(m.reputation + (diff >= 0 ? diff * MANAGER.perPlaceAboveTarget : -diff * MANAGER.perPlaceBelowTarget)
      + (s.userPos === 1 ? MANAGER.leagueTitle : 0) + (s.clWinner === club ? MANAGER.clWin : 0));
  }
  const last = m.spells[m.spells.length - 1];
  if (!last || last.clubId !== state.userClubId) m.spells.push({ clubId: state.userClubId, from: state.season, to: null });
  return m;
}
