// Draft mode: spin a historical PL club-season, pick one player per spin into a formation,
// then the drafted XI (plus depth from the spun clubs' leftovers) replaces your club's squad.
import { autoSetPieces } from './setpieces';
import { autoPick } from './ai';
import { modelValue } from './career';
import { BENCH_SIZE, DRAFT } from './config';
import { SUB_GROUP, effectiveRating, slotRoles } from './positions';
import type { Rng } from './rng';
import { emptyClFields, emptySeasonStats, expectedPosition } from './season';
import type { FormationId, GameState, PlayerState, PosGroup, SubPosition } from './types';

export interface HistoryPlayer {
  id: number;
  name: string;
  pos: PosGroup;
  sub: SubPosition;
  age: number;
  ovr: number;
  pot: number;
  att: number;
  pas: number;
  def: number;
  phy: number;
  gk: number;
  img: string | null;
  nation: string | null;
  foot: string | null;
  height: number | null;
  apps: number;
  goals: number;
  assists: number;
  value: number;
}

export interface HistoryClub {
  id: number;
  name: string;
  shortName: string;
  badge: string;
  players: HistoryPlayer[];
}

export interface HistorySeason {
  season: number;
  label: string;
  clubs: HistoryClub[];
}

export interface HistoryIndex {
  seasons: { season: number; label: string; clubs: { id: number; shortName: string; players: number }[] }[];
}

export interface Spin {
  season: number;
  label: string;
  clubId: number;
  clubName: string;
  badge: string;
  players: HistoryPlayer[];
}

export interface DraftPick {
  slot: number;
  player: HistoryPlayer;
  season: number;
  label: string;
  clubId: number;
  clubName: string;
}

export interface DraftState {
  formation: FormationId;
  picks: (DraftPick | null)[];
  spins: Spin[];          // every spin you picked from (their leftovers fill the bench)
  current: Spin | null;
  rerollsLeft: number;
}

export function newDraft(formation: FormationId): DraftState {
  return { formation, picks: Array(11).fill(null), spins: [], current: null, rerollsLeft: DRAFT.rerolls };
}

/** Random PL club + season (uniform season, then uniform club). */
export function pickSpinTarget(index: HistoryIndex, rng: Rng): { season: number; clubId: number } {
  const s = rng.pick(index.seasons);
  const c = rng.pick(s.clubs);
  return { season: s.season, clubId: c.id };
}

export function makeSpin(season: HistorySeason, clubId: number): Spin {
  const club = season.clubs.find((c) => c.id === clubId) ?? season.clubs[0];
  return {
    season: season.season, label: season.label, clubId: club.id, clubName: club.shortName,
    badge: club.badge, players: [...club.players].sort((a, b) => b.ovr - a.ovr),
  };
}

export function draftedIds(d: DraftState): Set<number> {
  return new Set(d.picks.filter((p): p is DraftPick => !!p).map((p) => p.player.id));
}

export function openSlots(d: DraftState): number[] {
  return d.picks.map((p, i) => (p ? -1 : i)).filter((i) => i >= 0);
}

/** Best open slot for a player (highest effective rating). */
export function bestSlotFor(d: DraftState, p: HistoryPlayer): number {
  const roles = slotRoles(d.formation);
  let best = -1, bestV = -999;
  for (const i of openSlots(d)) {
    const v = effectiveRating({ ...p, fitness: 100 }, roles[i]);
    if (v > bestV) { bestV = v; best = i; }
  }
  return best;
}

export function draftComplete(d: DraftState): boolean {
  return d.picks.every((p) => p !== null);
}

function toState(state: GameState, h: HistoryPlayer, clubId: number): PlayerState {
  const id = state.nextPlayerId++;
  return {
    id, name: h.name, clubId, age: h.age, dob: null, pos: SUB_GROUP[h.sub], sub: h.sub, foot: h.foot,
    height: h.height, nation: h.nation, img: h.img,
    ovr: h.ovr, pot: Math.max(h.ovr, h.pot), att: h.att, pas: h.pas, def: h.def, phy: h.phy, gk: h.gk,
    value: modelValue(state.valueModel, h.ovr, h.age, h.pot), contractYears: DRAFT.contractYears,
    fitness: 100, form: [], injuryWeeks: 0, injury: null, suspension: 0, seasonYellows: 0,
    loanFrom: null, listed: false, youth: false, season: emptySeasonStats(), prevSeasonMinutes: 0, ...emptyClFields(),
  };
}

/**
 * Replace the user's squad with the drafted XI plus depth from the spun clubs' leftovers
 * (best remaining, at least DRAFT.minKeepers keepers in the squad, no duplicate people).
 */
export function applyDraft(state: GameState, d: DraftState): void {
  const clubId = state.userClubId;
  for (const id of Object.keys(state.players)) {
    if (state.players[Number(id)].clubId === clubId) delete state.players[Number(id)];
  }
  const used = new Set<number>();
  const xi: PlayerState[] = [];
  const picks = d.picks as DraftPick[];
  for (const pk of picks) {
    used.add(pk.player.id);
    const p = toState(state, pk.player, clubId);
    state.players[p.id] = p;
    xi[pk.slot] = p;
  }
  // depth: best leftovers from the spun club-seasons
  const pool: HistoryPlayer[] = [];
  for (const s of d.spins) for (const p of s.players) if (!used.has(p.id)) pool.push(p);
  pool.sort((a, b) => b.ovr - a.ovr);
  const depth: HistoryPlayer[] = [];
  const keepers = picks.filter((p) => p.player.sub === 'Goalkeeper').length;
  const add = (p: HistoryPlayer) => { if (!used.has(p.id)) { used.add(p.id); depth.push(p); } };
  for (const p of pool) {
    if (keepers + depth.filter((x) => x.sub === 'Goalkeeper').length >= DRAFT.minKeepers) break;
    if (p.sub === 'Goalkeeper') add(p);
  }
  const groupCount = (g: PosGroup) => xi.filter((p) => SUB_GROUP[p.sub] === g).length + depth.filter((p) => SUB_GROUP[p.sub] === g).length;
  for (const [g, min] of DRAFT.minPerGroup) {
    for (const p of pool) {
      if (groupCount(g) >= min) break;
      if (SUB_GROUP[p.sub] === g) add(p);
    }
  }
  for (const p of pool) {
    if (depth.length >= DRAFT.depthPlayers) break;
    if (p.sub !== 'Goalkeeper') add(p);
  }
  const depthStates = depth.map((h) => toState(state, h, clubId));
  for (const p of depthStates) state.players[p.id] = p;

  // line-up exactly as drafted; bench = best 7 of the depth (one keeper)
  const sq = [...xi, ...depthStates];
  const pick = autoPick(d.formation, sq);
  const benchFromDepth = pick.bench.filter((id) => !xi.some((p) => p.id === id)).slice(0, BENCH_SIZE);
  state.userSetup = {
    formation: d.formation,
    lineup: xi.map((p) => p.id),
    bench: benchFromDepth,
    tactics: state.userSetup.tactics,
    setPieces: autoSetPieces(xi),
  };

  // reputation and board target follow the new squad
  const top = [...sq].sort((a, b) => b.ovr - a.ovr).slice(0, 15);
  state.clubs[clubId].reputation = Math.round((top.reduce((s, p) => s + p.ovr, 0) / top.length) * 10) / 10;
  state.expectedPos = expectedPosition(state, clubId);
  state.draft = {
    formation: d.formation,
    picks: picks.map((pk) => ({
      slot: pk.slot, pid: xi[pk.slot].id, name: pk.player.name, ovr: pk.player.ovr,
      from: pk.clubName, fromId: pk.clubId, season: pk.label,
    })),
  };
  state.news.unshift({ season: state.season, round: 0, text: `Draft complete: your ${d.formation} XI averages ${(xi.reduce((s, p) => s + p.ovr, 0) / 11).toFixed(1)}. Chase 38-0!` });
}

export function rolesFor(formation: FormationId) {
  return slotRoles(formation);
}
