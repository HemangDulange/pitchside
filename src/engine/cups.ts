// Domestic knockout cups (FA Cup, League Cup; config CUPS). Built on the shared knockout code in
// europe.ts (ties, aggregate, extra time, penalties, result processing) and the calendar.
// Entrants: the top division, its promotion pool and generated lower-league clubs ("minnows"):
// simple clubs with a rating and a squad generated from their seed for every match. They never
// play in a league. Pure TypeScript: no React.
import { CLUB_WORLD_CUP, CUP_ROTATION, CUPS, MINNOWS } from './config';
import type { CupConfig, CupEntry, CupRoundConfig } from './config';
import { aiPickTeam, buildTeamInput, isAvailable } from './ai';
import { subRatingsFor } from './career';
import { banIn, serveBan } from './comps';
import { activeEuro, applyCupResult, knockoutOptions, slotDateFor, tieScore, tieWinner } from './europe';
import { LEAGUE_INFO, TOP_LEAGUES, leagueClubs } from './leagues';
import { simulateMatch } from './match';
import type { MatchOptions } from './match';
import { managerPref } from './managers';
import { minnowClubName, nationName, youthName } from './names';
import { slotRoles } from './positions';
import { hashSeed, mulberry32 } from './rng';
import type { Rng } from './rng';
import { clubForm, squadOf, squadsByClub, userTeamInput } from './season';
import type {
  ClubState, CupFixture, CupRoundId, CupTie, DomCupId, DomCupState, EnginePlayer, GameState, LeagueId, MatchResult,
  PlayerState, Role, SubPosition, TeamInput,
} from './types';

export const DOM_CUPS = Object.keys(CUPS) as DomCupId[];
/** The knockout cups with a draw (FA Cup, Copa del Rey ...). */
export const KNOCKOUT_CUPS = DOM_CUPS.filter((c) => !(CUPS[c] as CupConfig).kind);
/** The one-off trophies with fixed entrants (super cups, UEFA Super Cup, Club World Cup). */
export const SUPER_CUPS = DOM_CUPS.filter((c) => !!(CUPS[c] as CupConfig).kind);

export function isSuperCup(comp: string): boolean {
  return comp in CUPS && !!(CUPS as Record<string, CupConfig>)[comp].kind;
}

export function cupCfg(comp: DomCupId): CupConfig {
  return CUPS[comp];
}

export function isDomCup(comp: string): comp is DomCupId {
  return comp in CUPS;
}

/** This season's state of a cup (null when it is not running, e.g. an old save's first season). */
export function cupState(state: GameState, comp: DomCupId): DomCupState | null {
  return state.cups?.[comp] ?? null;
}

export function activeCups(state: GameState): DomCupState[] {
  return DOM_CUPS.map((c) => cupState(state, c)).filter((x): x is DomCupState => !!x);
}

// ------------------------------------------------------------------ slots (one per leg)
export interface CupSlot { round: CupRoundConfig; roundIdx: number; leg: 0 | 1 | 2; afterRound: number; dayOffset: number }

export function cupSlots(comp: DomCupId): CupSlot[] {
  const out: CupSlot[] = [];
  cupCfg(comp).rounds.forEach((round, roundIdx) => {
    round.dates.forEach(([afterRound, dayOffset], i) => {
      out.push({ round, roundIdx, leg: round.dates.length === 1 ? 0 : ((i + 1) as 1 | 2), afterRound, dayOffset });
    });
  });
  return out;
}

export function cupSlotDate(comp: DomCupId, season: number, slot: number): string {
  return slotDateFor({ schedule: cupSlots(comp) }, season, slot);
}

export function cupSlotLabel(comp: DomCupId, slot: number): string {
  const s = cupSlots(comp)[slot];
  const legs = s.leg ? `, ${s.leg === 1 ? '1st' : '2nd'} leg` : '';
  return `${cupCfg(comp).name} · ${s.round.label}${legs}`;
}

export function cupRoundLabel(comp: DomCupId, round: CupRoundId): string {
  return cupCfg(comp).rounds.find((r) => r.id === round)?.label ?? round;
}

/** Cup slots due before the next league round, with their dates. */
export function dueCupSlots(state: GameState): { comp: DomCupId; slot: number; date: string }[] {
  return cupSlotsAfterRound(state, state.currentRound - 1);
}

export function cupSlotsAfterRound(state: GameState, round: number): { comp: DomCupId; slot: number; date: string }[] {
  const out: { comp: DomCupId; slot: number; date: string }[] = [];
  for (const cup of activeCups(state)) {
    cupSlots(cup.comp).forEach((s, i) => {
      if (s.afterRound === round && cup.fixtures.some((f) => f.slot === i && !f.played)) {
        out.push({ comp: cup.comp, slot: i, date: cupSlotDate(cup.comp, cup.season, i) });
      }
    });
  }
  return out;
}

export function userCupFixture(state: GameState, comp: DomCupId, slot: number): CupFixture | undefined {
  return cupState(state, comp)?.fixtures.find((f) => f.slot === slot && !f.played
    && (f.home === state.userClubId || f.away === state.userClubId));
}

// ------------------------------------------------------------------ minnows
function minnowId(i: number): number {
  return 9_000_000 + i;
}

/** Generated lower-league clubs (once per save; ratings by tier, MINNOWS in config.ts). */
export function ensureMinnows(state: GameState, league: LeagueId): number[] {
  const existing = Object.values(state.clubs).filter((c) => c.minnow && c.league === league).map((c) => c.id);
  if (existing.length >= MINNOWS.count) return existing;
  const rng = mulberry32(hashSeed(state.seed, 'minnows', league));
  const taken = new Set(Object.values(state.clubs).map((c) => c.name));
  const base = Object.values(state.clubs).filter((c) => c.minnow).length;
  // ratings sit below the country's promotion pool
  const parent = (Object.keys(LEAGUE_INFO) as LeagueId[]).find((l) => LEAGUE_INFO[l].country === LEAGUE_INFO[league].country && LEAGUE_INFO[l].parent);
  const poolReps = Object.values(state.clubs).filter((c) => c.league === parent).map((c) => c.reputation);
  const poolAvg = poolReps.length ? poolReps.reduce((a, b) => a + b, 0) / poolReps.length : 72;
  let i = 0;
  for (const tier of MINNOWS.tiers) {
    for (let k = 0; k < tier.n; k++, i++) {
      const id = minnowId(base + i);
      const name = minnowClubName(league, rng, taken);
      const rating = Math.round((poolAvg - rng.range(tier.below[0], tier.below[1])) * 10) / 10;
      const club: ClubState = {
        id, name, shortName: name, code: name.slice(0, 3).toUpperCase(), league, badge: '', stadium: null,
        budget: 0, reputation: rating, minnow: true,
      };
      state.clubs[id] = club;
    }
  }
  return Object.values(state.clubs).filter((c) => c.minnow && c.league === league).map((c) => c.id);
}

const ROLE_SUB: Record<Role, SubPosition> = {
  GK: 'Goalkeeper', CB: 'Centre-Back', LB: 'Left-Back', RB: 'Right-Back', LWB: 'Left-Back', RWB: 'Right-Back',
  DM: 'Defensive Midfield', CM: 'Central Midfield', AM: 'Attacking Midfield', LM: 'Left Midfield', RM: 'Right Midfield',
  LW: 'Left Winger', RW: 'Right Winger', ST: 'Centre-Forward',
};
const BENCH_SUBS: SubPosition[] = ['Goalkeeper', 'Centre-Back', 'Central Midfield', 'Right Winger', 'Centre-Forward'];

/** A minnow's squad for this season: the same players every match (generated from its seed). */
export function minnowSquad(state: GameState, clubId: number): EnginePlayer[] {
  const club = state.clubs[clubId];
  const rng = mulberry32(hashSeed(state.seed, 'minnow-squad', clubId, state.season));
  const roles = slotRoles(MINNOWS.formation);
  const subs = [...roles.map((r) => ROLE_SUB[r]), ...BENCH_SUBS];
  return subs.map((sub, i) => {
    const ovr = Math.round(club.reputation + rng.range(-MINNOWS.squadSpread, MINNOWS.squadSpread));
    const r = subRatingsFor(ovr, sub, rng);
    const name = club.nation ? nationName(club.nation, rng) : youthName(club.league, rng).name;
    return { id: 9_500_000 + (clubId - 9_000_000) * 32 + i, name, sub, ovr, ...r, fitness: 100 };
  });
}

/** Name of any player in a cup fixture (real or generated). */
export function cupPlayerName(state: GameState, pid: number, clubId: number): string {
  const p = state.players[pid];
  if (p) return p.name;
  if (state.clubs[clubId]?.minnow) return minnowSquad(state, clubId).find((x) => x.id === pid)?.name ?? 'Unknown';
  return 'Unknown';
}

function minnowInput(state: GameState, clubId: number, oppId: number): TeamInput {
  const club = state.clubs[clubId];
  const squad = minnowSquad(state, clubId);
  // the AI's usual underdog rule: sit deep against a clearly stronger side
  const underdog = (state.clubs[oppId]?.reputation ?? club.reputation) - club.reputation > MINNOWS.parkTheBusGap;
  return {
    clubId, name: club.name, shortName: club.shortName, formation: MINNOWS.formation,
    xi: squad.slice(0, 11), bench: squad.slice(11),
    tactics: underdog
      ? { mentality: 'defensive', pressing: 'mid', tempo: 'normal', width: 'normal', line: 'deep' }
      : { mentality: 'balanced', pressing: 'mid', tempo: 'normal', width: 'normal', line: 'normal' },
    ai: true,
  };
}

// ------------------------------------------------------------------ AI rotation
/** How many of its best players an AI club rests against this opponent (CUP_ROTATION). */
export function rotationCount(own: number, opp: number): number {
  const gap = own - opp - CUP_ROTATION.startGap;
  if (gap <= 0) return 0;
  return Math.min(CUP_ROTATION.max, Math.floor(gap / CUP_ROTATION.perPlayer) + 1);
}

/** The club's squad without its `n` best players (the keeper too from CUP_ROTATION.keeperFrom). */
export function rotatedSquad(squad: PlayerState[], n: number): PlayerState[] {
  if (n <= 0) return squad;
  const fit = squad.filter((p) => isAvailable(p, 'league'));
  const outfield = fit.filter((p) => p.sub !== 'Goalkeeper').sort((a, b) => b.ovr - a.ovr);
  const keepers = fit.filter((p) => p.sub === 'Goalkeeper').sort((a, b) => b.ovr - a.ovr);
  const rest = new Set(outfield.slice(0, n).map((p) => p.id));
  if (n >= CUP_ROTATION.keeperFrom && keepers.length > 1) rest.add(keepers[0].id);
  const left = squad.filter((p) => !rest.has(p.id));
  // never below a full XI plus a few
  return left.filter((p) => isAvailable(p, 'league')).length >= 14 ? left : squad;
}

function teamFor(state: GameState, comp: DomCupId, clubId: number, oppId: number, home: boolean, rotate: boolean,
  squads: Map<number, PlayerState[]>, userAi: boolean): TeamInput {
  const club = state.clubs[clubId];
  if (club.minnow) return minnowInput(state, clubId, oppId);
  if (clubId === state.userClubId) return userTeamInput(state, userAi, comp);
  let squad = (squads.get(clubId) ?? squadOf(state, clubId)).filter((p) => p.loanFrom !== oppId);
  const opp = state.clubs[oppId];
  if (rotate) squad = rotatedSquad(squad, rotationCount(club.reputation, opp.reputation));
  const { setup } = aiPickTeam(squad, club.reputation, opp.reputation, home, undefined, comp, managerPref(state, clubId));
  const input = buildTeamInput(club, setup, state.players, true, comp);
  input.form = clubForm(state, clubId);
  return input;
}

/** The AI side of the user's cup match (rotation included). */
export function cupOpponentInput(state: GameState, comp: DomCupId, f: CupFixture, oppId: number): TeamInput {
  const s = cupSlots(comp)[f.slot];
  return teamFor(state, comp, oppId, state.userClubId, f.home === oppId && !f.neutral, s.round.rotate, squadsByClub(state), false);
}

// ------------------------------------------------------------------ entrants and draws
function entrantsFor(state: GameState, cfg: CupConfig, groups: CupEntry[]): number[] {
  const top = leagueClubs(state, cfg.league as LeagueId);
  const euro = new Set(activeEuro(state).flatMap((cl) => cl.clubs));
  const poolId = LEAGUE_INFO[cfg.league as LeagueId]?.pool;
  const pool = Object.values(state.clubs).filter((c) => c.league === poolId).map((c) => c.id);
  const out: number[] = [];
  for (const g of groups) {
    if (g === 'top') out.push(...top);
    else if (g === 'topEuro') out.push(...top.filter((id) => euro.has(id)));
    else if (g === 'topNonEuro') out.push(...top.filter((id) => !euro.has(id)));
    else if (g === 'pool') out.push(...pool);
  }
  return [...new Set(out)];
}

/** Number of clubs in each round, worked back from the final (2) and the entrants of each round. */
function roundSizes(state: GameState, cfg: CupConfig): number[] {
  const n = cfg.rounds.length;
  const sizes = new Array(n).fill(0);
  sizes[n - 1] = 2;
  for (let k = n - 2; k >= 0; k--) {
    const next = cfg.rounds[k + 1];
    const entering = entrantsFor(state, cfg, next.enter ?? []).length + (typeof next.minnows === 'number' ? next.minnows : 0);
    sizes[k] = 2 * (sizes[k + 1] - entering);
  }
  return sizes;
}

function pay(state: GameState, cup: DomCupState, clubId: number, amount: number): void {
  if (!state.clubs[clubId] || state.clubs[clubId].minnow || amount <= 0) return;
  state.clubs[clubId].budget += amount;
  cup.earnings[clubId] = (cup.earnings[clubId] ?? 0) + amount;
}

/** Minnows taken in order: the strongest first for later rounds (they are the better clubs). */
function takeMinnows(state: GameState, cup: DomCupState, cfg: CupConfig, n: number, strongest: boolean): number[] {
  const all = ensureMinnows(state, cfg.minnowLeague as LeagueId)
    .filter((id) => !cup.entered.includes(id))
    .sort((a, b) => state.clubs[b].reputation - state.clubs[a].reputation);
  return (strongest ? all : all.reverse()).slice(0, Math.max(0, n));
}

function makeFixture(cup: DomCupState, slot: number, home: number, away: number, tieId: string): CupFixture {
  const s = cupSlots(cup.comp)[slot];
  return {
    id: `${cup.comp}-${cup.season}-${s.round.id}-${s.leg}-${home}-${away}`,
    stage: s.round.id, slot, matchday: 0, leg: s.leg, tieId,
    date: cupSlotDate(cup.comp, cup.season, slot), home, away, neutral: !!s.round.neutral,
    played: false, hg: 0, ag: 0, aet: false, pens: null, goals: [],
  };
}

/** Random draw of a round: home side = first drawn. */
function drawRound(cup: DomCupState, roundIdx: number, clubs: number[], rng: Rng): void {
  const cfg = cupCfg(cup.comp);
  const round = cfg.rounds[roundIdx];
  const slots = cupSlots(cup.comp).map((s, i) => ({ s, i })).filter((x) => x.s.roundIdx === roundIdx);
  const order = rng.shuffle([...clubs]);
  for (let t = 0; t + 1 < order.length; t += 2) {
    const [a, b] = [order[t], order[t + 1]];
    const tie: CupTie = { id: `${round.id}-${t / 2 + 1}`, round: round.id, order: t / 2 + 1, high: a, low: b, winner: null };
    cup.ties.push(tie);
    if (slots.length === 1) cup.fixtures.push(makeFixture(cup, slots[0].i, a, b, tie.id));
    else {
      cup.fixtures.push(makeFixture(cup, slots[0].i, b, a, tie.id));
      cup.fixtures.push(makeFixture(cup, slots[1].i, a, b, tie.id));
    }
  }
}

/** Create this season's cup and draw its first round. */
export function createCup(state: GameState, comp: DomCupId): DomCupState {
  const cfg = cupCfg(comp);
  const cup: DomCupState = { comp, season: state.season, fixtures: [], ties: [], entered: [], winner: null, runnerUp: null, earnings: {} };
  ensureMinnows(state, cfg.minnowLeague as LeagueId);
  const sizes = roundSizes(state, cfg);
  const first = cfg.rounds[0];
  const clubs = entrantsFor(state, cfg, first.enter ?? []);
  const fill = first.minnows === 'fill' ? sizes[0] - clubs.length : first.minnows ?? 0;
  // round-one minnows are the weakest when later rounds bring in more of them
  const laterMinnows = cfg.rounds.slice(1).some((r) => typeof r.minnows === 'number' && r.minnows > 0);
  clubs.push(...takeMinnows(state, cup, cfg, fill, !laterMinnows));
  cup.entered.push(...clubs);
  drawRound(cup, 0, clubs, mulberry32(hashSeed(state.seed, comp, state.season, 'draw', 0)));
  return cup;
}

/** Every domestic cup for the season (old saves get them from their next season), and the
 *  one-off trophies whose entrants come from last season (`seed`; null = from reputations). */
export function createCups(state: GameState, seed: SuperCupSeed | null = null): void {
  state.cups = {};
  for (const comp of KNOCKOUT_CUPS) state.cups[comp] = createCup(state, comp);
  for (const comp of SUPER_CUPS) {
    if (comp === 'cwc') continue;   // drawn in June (createClubWorldCup)
    const clubs = superCupEntrants(state, comp, seed);
    if (clubs.length >= 2) state.cups[comp] = createFixedCup(state, comp, clubs);
  }
}

// ------------------------------------------------------------------ one-off trophies
/** What last season left behind for the super cups: final tables, cup finalists, European winners. */
export interface SuperCupSeed {
  tables: Partial<Record<LeagueId, number[]>>;
  cups: Partial<Record<DomCupId, { winner: number; runnerUp: number }>>;
  ucl: number | null;
  uel: number | null;
}

/** Clubs by reputation, for a season with no table to go on (none of it real). */
function byReputation(state: GameState, league: LeagueId): number[] {
  return leagueClubs(state, league).sort((a, b) => state.clubs[b].reputation - state.clubs[a].reputation);
}

/** Entrants in seeded order: super2 [champion, cup winner]; super4 [champion, cup runner-up, cup
 *  winner, league runner-up] (semi-finals 1v2 and 3v4); usc [UCL winner, UEL winner]. A club that
 *  qualifies twice is replaced by the next club in the league table. */
export function superCupEntrants(state: GameState, comp: DomCupId, seed: SuperCupSeed | null): number[] {
  const cfg = cupCfg(comp);
  const exists = (id: number | null | undefined): id is number => id != null && !!state.clubs[id];
  if (cfg.kind === 'usc') {
    const champs = TOP_LEAGUES.map((lg) => (seed?.tables[lg] ?? byReputation(state, lg))[0]).filter(exists)
      .sort((a, b) => state.clubs[b].reputation - state.clubs[a].reputation);
    const out: number[] = [];
    for (const id of [seed?.ucl, seed?.uel, ...champs]) if (exists(id) && !out.includes(id) && out.length < 2) out.push(id);
    return out;
  }
  const lg = cfg.league as LeagueId;
  const table = (seed?.tables[lg] ?? []).filter(exists);
  const order = table.length ? table : byReputation(state, lg);
  const cup = cfg.fromCup ? seed?.cups[cfg.fromCup as DomCupId] : undefined;
  const wanted = cfg.kind === 'super2'
    ? [order[0], cup?.winner]
    : [order[0], cup?.runnerUp, cup?.winner, order[1]];
  const out: number[] = [];
  let next = 1;
  for (const id of wanted) {
    if (exists(id) && !out.includes(id)) { out.push(id); continue; }
    while (next < order.length && out.includes(order[next])) next++;
    if (next < order.length) out.push(order[next++]);
  }
  return out.filter((id, i) => out.indexOf(id) === i);
}

/** A one-off trophy with fixed pairings in its first round (1v2, 3v4 ...). */
export function createFixedCup(state: GameState, comp: DomCupId, clubs: number[]): DomCupState {
  const cup: DomCupState = { comp, season: state.season, fixtures: [], ties: [], entered: [...clubs], winner: null, runnerUp: null, earnings: {} };
  const round = cupCfg(comp).rounds[0];
  for (let t = 0; t + 1 < clubs.length; t += 2) {
    const tie: CupTie = { id: `${round.id}-${t / 2 + 1}`, round: round.id, order: t / 2 + 1, high: clubs[t], low: clubs[t + 1], winner: null };
    cup.ties.push(tie);
    cup.fixtures.push(makeFixture(cup, 0, clubs[t], clubs[t + 1], tie.id));
  }
  return cup;
}

/** Is there a Club World Cup at the end of this season? */
export function isClubWorldCupSeason(season: number): boolean {
  return season >= CLUB_WORLD_CUP.firstSeason && (season - CLUB_WORLD_CUP.firstSeason) % CLUB_WORLD_CUP.everyYears === 0;
}

/** The generated rest-of-the-world clubs (once per save; rating and players' nation in config). */
export function ensureWorldClubs(state: GameState): number[] {
  const out: number[] = [];
  const base = Object.values(state.clubs).filter((c) => c.minnow).length;
  let k = 0;
  for (const w of CLUB_WORLD_CUP.world) {
    const have = Object.values(state.clubs).find((c) => c.minnow && c.league === 'WLD' && c.name === w.name);
    if (have) { out.push(have.id); continue; }
    const id = minnowId(base + k++);
    state.clubs[id] = {
      id, name: w.name, shortName: w.name, code: w.name.slice(0, 3).toUpperCase(), league: 'WLD', badge: '', stadium: null,
      budget: 0, reputation: w.rating, minnow: true, nation: w.nation,
    };
    out.push(id);
  }
  return out;
}

/**
 * Draw the Club World Cup once the European finals are done (career seasons from
 * CLUB_WORLD_CUP.firstSeason, every four years). 8 European clubs (recent Champions League winners,
 * then the best by reputation, at most two per league) each play one of the 8 world clubs.
 */
export function createClubWorldCup(state: GameState): DomCupState | null {
  if (!isClubWorldCupSeason(state.season) || state.cups?.cwc) return null;
  const cfg = CLUB_WORLD_CUP;
  const winners = [state.cl?.winner, ...[...state.clHistory].reverse().map((h) => h.winner)].filter((x): x is number => x != null && !!state.clubs[x]);
  const perLeague = new Map<string, number>();
  const euro: number[] = [];
  const add = (id: number) => {
    const lg = state.clubs[id].league;
    if (euro.includes(id) || (perLeague.get(lg) ?? 0) >= cfg.maxPerCountry || euro.length >= cfg.european) return;
    euro.push(id);
    perLeague.set(lg, (perLeague.get(lg) ?? 0) + 1);
  };
  for (const id of [...new Set(winners)].slice(0, cfg.recentWinners)) add(id);
  const rest = Object.values(state.clubs).filter((c) => !c.minnow && TOP_LEAGUES.includes(c.league)).sort((a, b) => b.reputation - a.reputation);
  for (const c of rest) add(c.id);
  const world = ensureWorldClubs(state);
  const rng = mulberry32(hashSeed(state.seed, 'cwc', state.season));
  const w = rng.shuffle([...world]);
  const e = rng.shuffle([...euro]);
  const clubs: number[] = [];
  for (let i = 0; i < Math.min(e.length, w.length); i++) clubs.push(e[i], w[i]);
  const cup = createFixedCup(state, 'cwc', clubs);
  (state.cups ??= {}).cwc = cup;
  return cup;
}

/** After the last leg of a round: winners, prize money and the next draw. */
function progressCup(state: GameState, cup: DomCupState, roundIdx: number): void {
  const cfg = cupCfg(cup.comp);
  const round = cfg.rounds[roundIdx];
  const ties = cup.ties.filter((t) => t.round === round.id);
  for (const t of ties) t.winner = tieWinner(cup, t);
  const winners = ties.map((t) => t.winner!);
  if (round.id === 'final') {
    const t = ties[0];
    cup.winner = t.winner;
    cup.runnerUp = t.winner === t.high ? t.low : t.high;
    pay(state, cup, cup.winner!, cfg.winnerPrize);
    pay(state, cup, cup.runnerUp, cfg.runnerUpPrize);
    return;
  }
  for (const id of winners) pay(state, cup, id, round.prize);
  const next = cfg.rounds[roundIdx + 1];
  const clubs = [...winners, ...entrantsFor(state, cfg, next.enter ?? []).filter((id) => !cup.entered.includes(id))];
  if (typeof next.minnows === 'number') clubs.push(...takeMinnows(state, cup, cfg, next.minnows, true));
  for (const id of clubs) if (!cup.entered.includes(id)) cup.entered.push(id);
  drawRound(cup, roundIdx + 1, clubs, mulberry32(hashSeed(state.seed, cup.comp, state.season, 'draw', roundIdx + 1)));
}

// ------------------------------------------------------------------ playing a slot
export function cupKnockoutOptions(cup: DomCupState, f: CupFixture): MatchOptions['knockout'] {
  const s = cupSlots(cup.comp)[f.slot];
  const ko = knockoutOptions(cup, f);
  if (!ko) return ko;
  return { ...ko, noExtraTime: !s.round.extraTime };
}

/** Play every remaining fixture of a cup slot (the user's comes from the live match). */
export function playCupSlot(
  state: GameState, comp: DomCupId, slot: number,
  user?: { fixtureId: string; result: MatchResult }, userAi = false,
): { f: CupFixture; res: MatchResult }[] {
  const cup = cupState(state, comp)!;
  const cfg = cupCfg(comp);
  const s = cupSlots(comp)[slot];
  const fx = cup.fixtures.filter((f) => f.slot === slot && !f.played);
  const squads = squadsByClub(state);
  const sims: { f: CupFixture; res: MatchResult }[] = [];
  for (const f of fx) {
    if (user && f.id === user.fixtureId) continue;
    if (!userAi && (f.home === state.userClubId || f.away === state.userClubId)) continue;
    const home = teamFor(state, comp, f.home, f.away, !f.neutral, s.round.rotate, squads, true);
    const away = teamFor(state, comp, f.away, f.home, false, s.round.rotate, squads, true);
    const res = simulateMatch(home, away, hashSeed(state.seed, f.id), {
      commentary: false, neutral: f.neutral, knockout: cupKnockoutOptions(cup, f),
    });
    sims.push({ f, res });
  }
  // bans in this cup are served by clubs playing in this slot
  const playing = new Set(fx.flatMap((f) => [f.home, f.away]));
  for (const id in state.players) {
    const p = state.players[id];
    if (playing.has(p.clubId) && banIn(p, comp) > 0) serveBan(p, comp);
  }
  const all = user ? [{ f: fx.find((x) => x.id === user.fixtureId)!, res: user.result }, ...sims] : sims;
  for (const { f, res } of all) {
    if (!f) continue;
    applyCupResult(state, f, res, hashSeed(state.seed, comp, f.id), comp, cfg.yellowBanThreshold);
  }
  // round complete?
  const roundSlots = cupSlots(comp).map((x, i) => ({ x, i })).filter((y) => y.x.roundIdx === s.roundIdx);
  const lastSlot = roundSlots[roundSlots.length - 1].i;
  if (slot === lastSlot && cup.fixtures.filter((f) => f.stage === s.round.id).every((f) => f.played)) progressCup(state, cup, s.roundIdx);
  return all;
}

/** How far a club got (null = not in it). */
export function cupStageReached(cup: DomCupState, clubId: number): string | null {
  if (!cup.entered.includes(clubId)) return null;
  if (cup.winner === clubId) return 'Winners';
  if (cup.runnerUp === clubId) return 'Runners-up';
  const cfg = cupCfg(cup.comp);
  const ties = cup.ties.filter((t) => t.high === clubId || t.low === clubId);
  const last = ties[ties.length - 1];
  if (!last) return 'Not yet in';
  const label = cfg.rounds.find((r) => r.id === last.round)?.label ?? last.round;
  if (last.winner === null) return label;
  if (last.winner !== clubId) return `Out in the ${label.toLowerCase()}`;
  return label;
}

/** A tie's aggregate (for the UI). */
export function cupTieScore(cup: DomCupState, tie: CupTie) {
  return tieScore(cup, tie);
}

/** "Enters in the third round (9 Jan)" for a club that has not entered yet; null if it never will. */
export function cupEntryNote(state: GameState, cup: DomCupState, clubId: number): string | null {
  if (cup.entered.includes(clubId)) return null;
  const cfg = cupCfg(cup.comp);
  const slots = cupSlots(cup.comp);
  for (let i = 0; i < cfg.rounds.length; i++) {
    const r = cfg.rounds[i];
    if (!r.enter || !entrantsFor(state, cfg, r.enter).includes(clubId)) continue;
    if (cup.ties.some((t) => t.round === r.id)) return null;   // that draw has been made without it
    const slot = slots.findIndex((s) => s.roundIdx === i);
    const d = new Date(cupSlotDate(cup.comp, cup.season, slot) + 'T00:00:00Z');
    return `Enters in the ${r.label.toLowerCase()} (${d.getUTCDate()} ${d.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })})`;
  }
  return null;
}

/** One-line format description from the config (for the Cups page). */
export function cupDescription(comp: DomCupId): string {
  const cfg = cupCfg(comp);
  if (cfg.kind) {
    const lg = LEAGUE_INFO[cfg.league as LeagueId];
    const from = cfg.fromCup ? cupCfg(cfg.fromCup as DomCupId).name : '';
    const how = 'Single games at a neutral ground that go straight to penalties after 90 minutes.';
    if (cfg.kind === 'super2') return `${lg.name} champions v ${from} winners (the league runners-up if one club won both). ${how}`;
    if (cfg.kind === 'super4') return `Four clubs: ${lg.name} 1st and 2nd and the ${from} finalists (the next league finisher fills a gap), semi-finals and a final in January. ${how}`;
    if (cfg.kind === 'usc') return `Champions League winners v Europa League winners. ${how}`;
    return `Every four years in June: 8 European clubs (recent Champions League winners, then the best by reputation, at most two per league) and 8 clubs from the rest of the world, whose squads are generated. ${how}`;
  }
  const lg = LEAGUE_INFO[cfg.league as LeagueId];
  const pool = lg.pool ? LEAGUE_INFO[lg.pool].name : '';
  const entry = cfg.rounds.map((r) => (r.enter?.length ? `${r.enter.map((e) => (e === 'top' ? lg.name : e === 'topEuro' ? `${lg.name} clubs in Europe` : e === 'topNonEuro' ? `the other ${lg.name} clubs` : `the ${pool} pool`)).join(' and ')} enter in the ${r.label.toLowerCase()}` : '')).filter(Boolean).join('; ');
  const single = cfg.rounds.filter((r) => r.dates.length === 1 && r.id !== 'final');
  const et = single.every((r) => r.extraTime) ? 'single games with extra time and penalties' : single.every((r) => !r.extraTime) ? 'single games that go straight to penalties' : 'single games';
  const twoLeg = cfg.rounds.filter((r) => r.dates.length === 2).map((r) => r.label.toLowerCase());
  const neutral = cfg.rounds.filter((r) => r.neutral).map((r) => r.label.toLowerCase());
  return `${entry}, with generated lower-league clubs filling the draw. ${et[0].toUpperCase()}${et.slice(1)}${twoLeg.length ? `; two-legged ${twoLeg.join(' and ')}` : ''}; ${neutral.join(' and ')} at a neutral ground.`;
}
