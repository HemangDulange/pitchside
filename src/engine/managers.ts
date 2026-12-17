// AI managers (prompt 9): every AI club has a generated manager (name, nation, age, reputation,
// preferred style and formation). Boards sack them on results against expectation (a few checks a
// season and in the summer); vacancies are filled from the unemployed, by poaching from smaller
// clubs or with new names. Managers retire. Your head-to-head record against each one is kept, and
// the ones you meet most, beat you in finals or race you for titles become your rivals. Pure TS.
import { bestFormation } from './ai';
import type { Style } from './ai';
import { AI_MANAGERS, CAREER, SEASON } from './config';
import { compLabel } from './comps';
import { LEAGUE_INFO, TOP_LEAGUES, leagueClubs, leagueName, relegationSpots, tableOf } from './leagues';
import { youthName } from './names';
import { hashSeed, mulberry32 } from './rng';
import type { Rng } from './rng';
import { squadOf } from './season';
import type { AiManager, CupComp, FormationId, GameState, LeagueId } from './types';

const clampRep = (x: number) => Math.round(Math.min(AI_MANAGERS.max, Math.max(AI_MANAGERS.min, x)) * 10) / 10;

function managersOf(state: GameState): Record<number, AiManager> {
  return state.managers ?? (state.managers = {});
}

export function managerById(state: GameState, id: number | undefined | null): AiManager | null {
  return id != null ? state.managers?.[id] ?? null : null;
}

export function managerOf(state: GameState, clubId: number): AiManager | null {
  return managerById(state, state.clubs[clubId]?.managerId);
}

function pickStyle(rng: Rng): AiManager['style'] {
  const w = AI_MANAGERS.styleWeights;
  return (['attacking', 'balanced', 'defensive'] as const)[rng.weighted([w.attacking, w.balanced, w.defensive])];
}

function newManagerRecord(state: GameState, rng: Rng, rep: number, league: LeagueId): AiManager {
  const id = state.nextManagerId ?? 1;
  state.nextManagerId = id + 1;
  const { name, nation } = youthName(LEAGUE_INFO[league] ? league : 'GB1', rng);
  const m: AiManager = {
    id, name, nation, age: rng.int(AI_MANAGERS.startAge[0], AI_MANAGERS.startAge[1]), reputation: clampRep(rep),
    style: pickStyle(rng), clubId: null, spells: [], trophies: [], h2h: { w: 0, d: 0, l: 0 }, finals: 0, races: 0, sacked: 0,
  };
  managersOf(state)[id] = m;
  return m;
}

/** Put a manager in charge of a club (his shape: the best balanced formation for its squad now). */
function appoint(state: GameState, m: AiManager, clubId: number, how?: AiManager['spells'][number]['how']): void {
  if (m.clubId) leave(state, m, how ?? 'poached');
  m.clubId = clubId;
  m.since = { season: state.season, round: state.currentRound };
  m.spells.push({ clubId, from: state.season, to: null, fromRound: state.currentRound });
  const squad = squadOf(state, clubId);
  if (squad.length >= 11) m.formation = bestFormation('balanced', squad);
  state.clubs[clubId].managerId = m.id;
}

function leave(state: GameState, m: AiManager, how: AiManager['spells'][number]['how']): void {
  const club = m.clubId;
  if (club == null) return;
  const spell = m.spells.find((s) => s.to === null);
  if (spell) { spell.to = state.season; spell.toRound = state.currentRound; spell.how = how; }
  if (state.clubs[club]?.managerId === m.id) state.clubs[club].managerId = undefined;
  m.clubId = null;
  m.since = undefined;
  if (how === 'sacked') m.sacked++;
}

/** Managers for every AI club and an unemployed pool (new game, old saves). */
export function createManagers(state: GameState): void {
  const rng = mulberry32(hashSeed(state.seed, 'managers'));
  for (const c of Object.values(state.clubs)) {
    if (c.minnow || c.id === state.userClubId || c.managerId != null) continue;
    const m = newManagerRecord(state, rng, c.reputation + rng.range(AI_MANAGERS.repVsClub[0], AI_MANAGERS.repVsClub[1]), c.league);
    appoint(state, m, c.id);
    m.spells[0].from = state.season - rng.int(0, 3);
    m.since = { season: m.spells[0].from, round: 0 };
  }
  topUpUnemployed(state, rng);
}

function topUpUnemployed(state: GameState, rng: Rng): void {
  const out = Object.values(managersOf(state)).filter((m) => m.clubId == null && !m.retired).length;
  const reps = Object.values(state.clubs).filter((c) => !c.minnow && TOP_LEAGUES.includes(c.league)).map((c) => c.reputation);
  for (let i = out; i < AI_MANAGERS.unemployedPool; i++) {
    newManagerRecord(state, rng, rng.pick(reps) - rng.range(1, 6), rng.pick(TOP_LEAGUES));
  }
}

// ------------------------------------------------------------------ the AI's match style
/** How an AI club's manager tilts its team: an attacking one plays as if stronger, a defensive one weaker. */
export function managerPref(state: GameState, clubId: number): { shift: number; formation?: FormationId } | undefined {
  const m = managerOf(state, clubId);
  if (!m) return undefined;
  const shift = m.style === 'attacking' ? AI_MANAGERS.styleShift : m.style === 'defensive' ? -AI_MANAGERS.styleShift : 0;
  return { shift, formation: m.formation };
}

// ------------------------------------------------------------------ expectations and sackings
/** The place a club's reputation says it should finish in its league (1 = top). */
function expectedPlace(state: GameState, clubId: number, league: LeagueId): number {
  const ids = [...leagueClubs(state, league)].sort((a, b) => state.clubs[b].reputation - state.clubs[a].reputation);
  return ids.indexOf(clubId) + 1;
}

function newsWorthy(state: GameState, m: AiManager, clubId: number): boolean {
  return state.leagueClubIds.includes(clubId) || isRival(m) || (state.clubs[clubId]?.reputation ?? 0) >= 83;
}

function note(state: GameState, text: string): void {
  state.news.unshift({ season: state.season, round: state.currentRound, text });
  state.news = state.news.slice(0, 40);
}

/** Mid-season checks (AI_MANAGERS.checkpoints): sackings in the seven top divisions. */
export function managersWeekly(state: GameState): void {
  if (!state.managers || !AI_MANAGERS.checkpoints.includes(state.currentRound)) return;
  const rng = mulberry32(hashSeed(state.seed, 'board', state.season, state.currentRound));
  const vacant: number[] = [];
  for (const lg of TOP_LEAGUES) {
    const table = tableOf(state, lg);
    const spots = state.relegation ? relegationSpots(lg) : 0;
    table.forEach((row, i) => {
      const c = state.clubs[row.clubId];
      const m = managerOf(state, row.clubId);
      if (!m || c.id === state.userClubId) return;
      if (m.since && m.since.season === state.season && state.currentRound - m.since.round < AI_MANAGERS.honeymoonRounds) return;
      const gap = i + 1 - expectedPlace(state, c.id, lg);
      let p = 0;
      if (gap >= AI_MANAGERS.midGap) p = AI_MANAGERS.midBase + (gap - AI_MANAGERS.midGap) * AI_MANAGERS.midPerPlace;
      if (spots && i >= table.length - spots && gap >= 2) p += AI_MANAGERS.midDropZoneBonus;
      if (p > 0 && rng.chance(Math.min(AI_MANAGERS.midMax, p))) {
        if (newsWorthy(state, m, c.id)) note(state, `${m.name} has been sacked by ${c.shortName} (${ordinalOf(i + 1)} in ${leagueName(lg)}).`);
        leave(state, m, 'sacked');
        m.reputation = clampRep(m.reputation + AI_MANAGERS.repSacked);
        vacant.push(c.id);
      }
    });
  }
  fillVacancies(state, vacant, rng);
}

function ordinalOf(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/** Candidates for a club: the unemployed near its level, and managers of smaller clubs (poaching). */
function bestCandidate(state: GameState, clubId: number, rng: Rng, exclude: Set<number>): AiManager | null {
  const club = state.clubs[clubId];
  const all = Object.values(managersOf(state)).filter((m) => !m.retired && !exclude.has(m.id));
  const free = all.filter((m) => m.clubId == null && m.reputation >= club.reputation - AI_MANAGERS.hireBelow);
  const justHired = (m: AiManager) => !!m.since && m.since.season === state.season && m.since.round === state.currentRound;
  const poachable = all.filter((m) => m.clubId != null && m.clubId !== clubId && !justHired(m)
    && state.clubs[m.clubId].reputation <= club.reputation - AI_MANAGERS.poachGap && m.reputation >= club.reputation - AI_MANAGERS.hireBelow);
  const score = (m: AiManager) => m.reputation + rng.range(-1.5, 1.5);
  if (poachable.length && rng.chance(AI_MANAGERS.poachChance)) return poachable.sort((a, b) => score(b) - score(a))[0];
  if (free.length) return free.sort((a, b) => score(b) - score(a))[0];
  if (poachable.length) return poachable.sort((a, b) => score(b) - score(a))[0];
  return null;
}

/** The best AI candidate's reputation for a club (to compare with yours on the job market). */
function bestAiRep(state: GameState, clubId: number): number {
  const club = state.clubs[clubId];
  const reps = Object.values(managersOf(state)).filter((m) => !m.retired && (m.clubId == null || state.clubs[m.clubId].reputation <= club.reputation - AI_MANAGERS.poachGap))
    .map((m) => m.reputation).filter((r) => r >= club.reputation - AI_MANAGERS.hireBelow);
  return reps.length ? Math.max(...reps) : club.reputation - AI_MANAGERS.hireBelow;
}

/** Fill vacancies (a poached manager leaves a new one, filled in turn). */
export function fillVacancies(state: GameState, clubs: number[], rng: Rng): void {
  const queue = [...clubs];
  const held = new Set(state.heldVacancies ?? []);
  for (let guard = 0; queue.length && guard < 200; guard++) {
    const cid = queue.shift()!;
    const club = state.clubs[cid];
    if (!club || cid === state.userClubId || club.managerId != null || held.has(cid)) continue;
    let m = bestCandidate(state, cid, rng, new Set());
    if (!m) m = newManagerRecord(state, rng, club.reputation - rng.range(1, 5), club.league);
    const from = m.clubId;
    appoint(state, m, cid, 'poached');
    if (from != null) queue.push(from);
    const rival = isRival(m);
    if (rival) note(state, `Your old rival ${m.name} is the new ${club.shortName} manager.`);
    else if (newsWorthy(state, m, cid)) note(state, `${m.name} is the new ${club.shortName} manager${from != null ? `, poached from ${state.clubs[from].shortName}` : ''}.`);
  }
  topUpUnemployed(state, rng);
}

// ------------------------------------------------------------------ you against them
/** After one of your matches: the head-to-head with the opposing manager (and finals lost to him). */
export function recordUserMatch(state: GameState, oppId: number, gf: number, ga: number, final: boolean, lost: boolean): void {
  const m = managerOf(state, oppId);
  if (!m) return;
  if (gf > ga) m.h2h.l++;
  else if (gf < ga) m.h2h.w++;
  else m.h2h.d++;
  if (final && lost) m.finals++;
}

export function rivalScore(m: AiManager): number {
  return (m.h2h.w + m.h2h.d + m.h2h.l) / 10 + m.finals * 2 + m.races * 2;
}

export function isRival(m: AiManager): boolean {
  return rivalScore(m) >= AI_MANAGERS.rivalScore;
}

export function rivals(state: GameState, n = 5): AiManager[] {
  return Object.values(state.managers ?? {}).filter(isRival).sort((a, b) => rivalScore(b) - rivalScore(a)).slice(0, n);
}

// ------------------------------------------------------------------ the summer
/**
 * End of the season (called by endSeason, before the job market): trophies and reputations,
 * retirements, sackings and resignations; then your offers (after a sacking) or an approach from a
 * bigger club are held open, and every other vacancy is filled. Also Manager of the Season.
 * Returns the clubs that want you (empty = none).
 */
export function managersSeasonEnd(state: GameState, userSacked: boolean, fallback: () => number[] = () => [], centre?: number): number[] {
  if (!state.managers) return [];
  const rng = mulberry32(hashSeed(state.seed, 'managers-summer', state.season));
  const season = state.season;
  const tables = new Map(TOP_LEAGUES.map((lg) => [lg, tableOf(state, lg)]));
  // trophies: league titles and cups this season
  const winners: { clubId: number; title: string; league?: boolean }[] = [];
  for (const [lg, t] of tables) if (t.length && t[0].p > 0) winners.push({ clubId: t[0].clubId, title: `${leagueName(lg)} title`, league: true });
  for (const c of [state.cl, state.uel, state.uecl]) if (c?.winner) winners.push({ clubId: c.winner, title: c === state.cl ? 'Champions League' : c === state.uel ? 'Europa League' : 'Conference League' });
  for (const cup of Object.values(state.cups ?? {})) if (cup?.winner) winners.push({ clubId: cup.winner, title: cupName(cup.comp) });
  for (const w of winners) {
    const m = managerOf(state, w.clubId);
    if (!m) continue;
    m.trophies.push({ season, title: w.title, clubId: w.clubId });
    m.reputation = clampRep(m.reputation + (w.league ? AI_MANAGERS.repTitle : AI_MANAGERS.repCup));
    if (w.league) {
      const clubs = new Set(m.spells.map((s) => s.clubId)).size;
      if (clubs >= 2 && (isRival(m) || state.leagueClubIds.includes(w.clubId) || clubs >= 3)) {
        note(state, `${m.name} wins the ${w.title.replace(' title', '')} with his ${ordinalWord(clubs)} club.`);
      }
    }
  }
  // title races against you
  const main = tables.get(state.leagueId ?? 'GB1');
  if (main && main.length > 1) {
    const top2 = [main[0].clubId, main[1].clubId];
    if (top2.includes(state.userClubId)) {
      const other = top2.find((id) => id !== state.userClubId)!;
      const m = managerOf(state, other);
      if (m) m.races++;
    }
  }
  // reputation from the table, then everyone is a year older
  const vacant: number[] = [];
  for (const [lg, t] of tables) {
    const spots = state.relegation ? relegationSpots(lg) : 0;
    t.forEach((row, i) => {
      const m = managerOf(state, row.clubId);
      if (!m || row.clubId === state.userClubId) return;
      const gap = i + 1 - expectedPlace(state, row.clubId, lg);
      m.reputation = clampRep(m.reputation - gap * AI_MANAGERS.repPerPlace);
      // the board's verdict
      let p = 0;
      if (gap >= AI_MANAGERS.endGap) p = AI_MANAGERS.endBase + (gap - AI_MANAGERS.endGap) * AI_MANAGERS.endPerPlace;
      if (spots && i >= t.length - spots) p = Math.max(p, AI_MANAGERS.endRelegated);
      if (i === 0) p = 0;
      if (p > 0 && rng.chance(Math.min(AI_MANAGERS.endMax, p))) {
        if (newsWorthy(state, m, row.clubId)) note(state, `${m.name} has been sacked by ${state.clubs[row.clubId].shortName} after finishing ${ordinalOf(i + 1)}.`);
        leave(state, m, 'sacked');
        m.reputation = clampRep(m.reputation + AI_MANAGERS.repSacked);
        vacant.push(row.clubId);
      } else if (rng.chance(AI_MANAGERS.resignChance)) {
        leave(state, m, 'left');
        vacant.push(row.clubId);
      }
    });
  }
  for (const m of Object.values(state.managers)) {
    if (m.retired) continue;
    m.age++;
    let p = 0;
    for (const r of AI_MANAGERS.retirement) if (m.age >= r.age) p = r.p;
    if (p > 0 && rng.chance(p)) {
      const club = m.clubId;
      if (club != null) {
        if (newsWorthy(state, m, club)) note(state, `${m.name} retires as ${state.clubs[club].shortName} manager, aged ${m.age}.`);
        leave(state, m, 'retired');
        vacant.push(club);
      }
      m.retired = true;
    }
  }
  // Manager of the Season in each division (you included)
  const awards: NonNullable<import('./types').SeasonAwards['managers']> = [];
  for (const [lg, t] of tables) {
    if (!t.length || t[0].p === 0) continue;
    let best: { managerId: number; clubId: number; score: number; note: string } | null = null;
    t.forEach((row, i) => {
      const exp = expectedPlace(state, row.clubId, lg);
      const score = (exp - (i + 1)) + (i === 0 ? 4 : 0) + row.pts / 100;
      const mid = row.clubId === state.userClubId ? -1 : managerOf(state, row.clubId)?.id;
      if (mid == null) return;
      if (!best || score > best.score) best = { managerId: mid, clubId: row.clubId, score, note: `${ordinalOf(i + 1)} (expected ${ordinalOf(exp)})` };
    });
    if (best) {
      const b = best as { managerId: number; clubId: number; note: string };
      awards.push({ league: lg, managerId: b.managerId, clubId: b.clubId, note: b.note });
      const m = managerById(state, b.managerId);
      if (m) m.trophies.push({ season, title: `${leagueName(lg)} Manager of the Season`, clubId: b.clubId });
      else if (b.managerId === -1 && state.manager) state.manager.trophies.push({ season, title: `${leagueName(lg)} Manager of the Season`, clubId: b.clubId });
    }
  }
  const aw = state.awardsHistory?.find((a) => a.season === season);
  if (aw) aw.managers = awards;
  // you on the job market: held offers after a sacking, or an approach from a bigger club
  const offers = userJobMarket(state, vacant, userSacked, rng, fallback, centre);
  state.heldVacancies = offers.filter((id) => vacant.includes(id));
  fillVacancies(state, vacant, rng);
  return offers;
}

function ordinalWord(n: number): string {
  return ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh'][n] ?? `${n}th`;
}

function cupName(comp: string): string {
  return compLabel(comp as CupComp);
}

/**
 * After a sacking: the vacancies near your reputation (`centre`) where you beat the AI candidates;
 * if fewer than CAREER.jobOffers[0], clubs from the old list (`fallback`): their manager leaves by
 * mutual consent if you take the job. Not sacked: one approach from a bigger club with a vacancy,
 * if your reputation is high enough.
 */
function userJobMarket(state: GameState, vacant: number[], sacked: boolean, rng: Rng, fallback: () => number[], centre?: number): number[] {
  if (state.mode !== 'career') return [];
  const me = state.manager?.reputation ?? state.clubs[state.userClubId].reputation;
  const myClub = state.clubs[state.userClubId];
  const beats = (cid: number) => me + rng.range(-AI_MANAGERS.userNoise, AI_MANAGERS.userNoise) >= bestAiRep(state, cid) - AI_MANAGERS.userEdge;
  if (!sacked) {
    const bigger = vacant.filter((cid) => cid !== state.userClubId && state.clubs[cid].reputation >= myClub.reputation + AI_MANAGERS.approachMinStep
      && me >= state.clubs[cid].reputation - AI_MANAGERS.approachRepGap && beats(cid))
      .sort((a, b) => state.clubs[b].reputation - state.clubs[a].reputation);
    return bigger.slice(0, 1);
  }
  const c = centre ?? me;
  const real = vacant.filter((cid) => cid !== state.userClubId && Math.abs(state.clubs[cid].reputation - c) <= CAREER.jobOfferRepRange && beats(cid));
  const out = rng.shuffle([...real]).slice(0, CAREER.jobOffers[1]);
  if (out.length < CAREER.jobOffers[0]) {
    for (const id of fallback()) if (!out.includes(id) && out.length < CAREER.jobOffers[0]) out.push(id);
  }
  return out.sort((a, b) => state.clubs[b].reputation - state.clubs[a].reputation);
}

/** You take a job: the AI manager there (a fallback offer) leaves; the other held jobs are filled. */
export function userTakesJob(state: GameState, clubId: number, oldClub: number): void {
  const m = managerOf(state, clubId);
  if (m) leave(state, m, 'replaced');
  state.clubs[clubId].managerId = undefined;
  const rng = mulberry32(hashSeed(state.seed, 'take-job', state.season, clubId));
  const held = (state.heldVacancies ?? []).filter((id) => id !== clubId);
  state.heldVacancies = [];
  fillVacancies(state, [...held, oldClub], rng);
}

/** You turn the offers down (or end your career): the held jobs go to AI managers. */
export function releaseHeldJobs(state: GameState): void {
  const held = state.heldVacancies ?? [];
  state.heldVacancies = [];
  if (held.length) fillVacancies(state, held, mulberry32(hashSeed(state.seed, 'release-jobs', state.season)));
}

/** Season length in rounds for the "sack race" view: how long a manager has been in charge. */
export function roundsInCharge(state: GameState, m: AiManager): number {
  if (!m.since) return 0;
  return (state.season - m.since.season) * SEASON.rounds + state.currentRound - m.since.round;
}

/** The sack race in a league: AI managers by how far below target they are (worst first). */
export function sackRace(state: GameState, lg: LeagueId): { m: AiManager; clubId: number; pos: number; expected: number; gap: number }[] {
  const t = tableOf(state, lg);
  return t.map((row, i) => ({ row, i })).filter(({ row }) => row.clubId !== state.userClubId && managerOf(state, row.clubId))
    .map(({ row, i }) => {
      const expected = expectedPlace(state, row.clubId, lg);
      return { m: managerOf(state, row.clubId)!, clubId: row.clubId, pos: i + 1, expected, gap: i + 1 - expected };
    })
    .sort((a, b) => b.gap - a.gap);
}

export type { Style };
