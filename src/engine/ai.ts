// AI team selection and tactics, plus helpers shared with the user's auto-pick.
import { banIn } from './comps';
import { AI, BENCH_SIZE, DEFAULT_TACTICS } from './config';
import { FORMATIONS, effectiveRating, greedyAssign, slotRoles } from './positions';
import type { Competition, EnginePlayer, FormationId, PlayerState, Tactics, TeamInput, TeamSetup } from './types';

export type Style = 'attacking' | 'balanced' | 'defensive';

/** Fit and not suspended for this competition (league and Champions League bans are separate). */
export function isAvailable(p: PlayerState, comp: Competition = 'league'): boolean {
  return p.injuryWeeks <= 0 && banIn(p, comp) <= 0 && !p.unregistered;
}

export function toEngine(p: PlayerState): EnginePlayer {
  return {
    id: p.id, name: p.name, sub: p.sub, ovr: p.ovr, att: p.att, pas: p.pas,
    def: p.def, phy: p.phy, gk: p.gk, fitness: p.fitness,
  };
}

/** Greedy XI for a formation, then the best 7 of the rest on the bench (at least one keeper). */
export function autoPick(formation: FormationId, squad: PlayerState[], comp: Competition = 'league'): { lineup: (number | null)[]; bench: number[] } {
  const avail = squad.filter((p) => isAvailable(p, comp));
  const roles = slotRoles(formation);
  const xi = greedyAssign(roles, avail, true);
  const used = new Set(xi.filter(Boolean).map((p) => p!.id));
  const rest = avail.filter((p) => !used.has(p.id))
    .sort((a, b) => (b.ovr - (b.fitness < 70 ? 70 - b.fitness : 0)) - (a.ovr - (a.fitness < 70 ? 70 - a.fitness : 0)));
  const bench: number[] = [];
  const gk = rest.find((p) => p.sub === 'Goalkeeper');
  if (gk) bench.push(gk.id);
  for (const p of rest) {
    if (bench.length >= BENCH_SIZE) break;
    if (p.sub === 'Goalkeeper') continue;
    bench.push(p.id);
  }
  return { lineup: xi.map((p) => (p ? p.id : null)), bench };
}

export function xiScore(formation: FormationId, squad: PlayerState[], comp: Competition = 'league'): number {
  const roles = slotRoles(formation);
  const xi = greedyAssign(roles, squad.filter((p) => isAvailable(p, comp)), true);
  let s = 0;
  xi.forEach((p, i) => { s += p ? effectiveRating(p, roles[i]) : 30; });
  return s;
}

export function styleFor(ownRep: number, oppRep: number, home: boolean): Style {
  const rel = ownRep - oppRep + (home ? AI.homeEdge : -AI.homeEdge);
  if (rel >= AI.strongerThreshold) return 'attacking';
  if (rel <= AI.weakerThreshold) return 'defensive';
  return 'balanced';
}

export function tacticsFor(style: Style, ownRep: number): Tactics {
  const press = ownRep >= 80 ? 'high' : ownRep <= 74 ? 'low' : 'mid';
  if (style === 'attacking') {
    return { mentality: 'attacking', pressing: ownRep >= 76 ? 'high' : 'mid', tempo: 'fast', width: 'wide', line: 'high' };
  }
  if (style === 'defensive') {
    return { mentality: 'defensive', pressing: press === 'high' ? 'mid' : 'low', tempo: 'normal', width: 'narrow', line: 'deep' };
  }
  return { ...DEFAULT_TACTICS, pressing: press };
}

/** Best formation for a style (callers may cache this per club per season). */
export function bestFormation(style: Style, squad: PlayerState[]): FormationId {
  let best: FormationId = AI.formationsByStyle[style][0] as FormationId;
  let bestScore = -Infinity;
  for (const f of AI.formationsByStyle[style] as readonly FormationId[]) {
    if (!FORMATIONS[f]) continue;
    const sc = xiScore(f, squad);
    if (sc > bestScore) { bestScore = sc; best = f; }
  }
  return best;
}

export interface AiPick {
  setup: TeamSetup;
  style: Style;
}

/** AI picks XI, bench and tactics based on the relative strength of the opponent. */
export function aiPickTeam(
  squad: PlayerState[],
  ownRep: number,
  oppRep: number,
  home: boolean,
  formationCache?: Partial<Record<Style, FormationId>>,
  comp: Competition = 'league',
  pref?: { shift: number; formation?: FormationId },
): AiPick {
  // the manager's taste (managers.ts): an attacking one plays as if stronger; his own shape in balanced games
  const style = styleFor(ownRep + (pref?.shift ?? 0), oppRep, home);
  let formation = formationCache?.[style] ?? (style === 'balanced' ? pref?.formation : undefined);
  if (!formation) {
    formation = bestFormation(style, squad);
    if (formationCache) formationCache[style] = formation;
  }
  const { lineup, bench } = autoPick(formation, squad, comp);
  return { setup: { formation, lineup, bench, tactics: tacticsFor(style, ownRep) }, style };
}

/** Build the engine input from a team setup. */
export function buildTeamInput(
  club: { id: number; name: string; shortName: string },
  setup: TeamSetup,
  players: Record<number, PlayerState>,
  ai: boolean,
  comp: Competition = 'league',
): TeamInput {
  const xi = setup.lineup.map((id) => (id != null && players[id] ? toEngine(players[id]) : null));
  const bench = setup.bench.filter((id) => players[id] && isAvailable(players[id], comp)).map((id) => toEngine(players[id]));
  return {
    clubId: club.id, name: club.name, shortName: club.shortName, formation: setup.formation,
    xi, bench, tactics: setup.tactics, ai, setPieces: setup.setPieces,
  };
}
