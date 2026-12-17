// Formations, slot roles and out-of-position logic.
import { FITNESS, POSITION_FIT, POSITION_PENALTY } from './config';
import type { FormationId, PosGroup, Role, SubPosition } from './types';

export interface Slot {
  role: Role;
  x: number; // 0 (left touchline) .. 100 (right touchline)
  y: number; // 0 (own goal line) .. 100 (opponent goal line)
}

const GK: Slot = { role: 'GK', x: 50, y: 3 };

export const FORMATIONS: Record<FormationId, Slot[]> = {
  '4-3-3': [
    GK,
    { role: 'LB', x: 14, y: 27 }, { role: 'CB', x: 38, y: 22 }, { role: 'CB', x: 62, y: 22 }, { role: 'RB', x: 86, y: 27 },
    { role: 'CM', x: 28, y: 50 }, { role: 'DM', x: 50, y: 42 }, { role: 'CM', x: 72, y: 50 },
    { role: 'LW', x: 16, y: 76 }, { role: 'ST', x: 50, y: 84 }, { role: 'RW', x: 84, y: 76 },
  ],
  '4-2-3-1': [
    GK,
    { role: 'LB', x: 14, y: 27 }, { role: 'CB', x: 38, y: 22 }, { role: 'CB', x: 62, y: 22 }, { role: 'RB', x: 86, y: 27 },
    { role: 'DM', x: 37, y: 44 }, { role: 'DM', x: 63, y: 44 },
    { role: 'LW', x: 16, y: 68 }, { role: 'AM', x: 50, y: 66 }, { role: 'RW', x: 84, y: 68 },
    { role: 'ST', x: 50, y: 86 },
  ],
  '4-4-2': [
    GK,
    { role: 'LB', x: 14, y: 27 }, { role: 'CB', x: 38, y: 22 }, { role: 'CB', x: 62, y: 22 }, { role: 'RB', x: 86, y: 27 },
    { role: 'LM', x: 14, y: 56 }, { role: 'CM', x: 38, y: 50 }, { role: 'CM', x: 62, y: 50 }, { role: 'RM', x: 86, y: 56 },
    { role: 'ST', x: 38, y: 82 }, { role: 'ST', x: 62, y: 82 },
  ],
  '3-5-2': [
    GK,
    { role: 'CB', x: 28, y: 23 }, { role: 'CB', x: 50, y: 20 }, { role: 'CB', x: 72, y: 23 },
    { role: 'LWB', x: 10, y: 52 }, { role: 'CM', x: 32, y: 54 }, { role: 'DM', x: 50, y: 42 }, { role: 'CM', x: 68, y: 54 }, { role: 'RWB', x: 90, y: 52 },
    { role: 'ST', x: 38, y: 82 }, { role: 'ST', x: 62, y: 82 },
  ],
  '3-4-3': [
    GK,
    { role: 'CB', x: 28, y: 23 }, { role: 'CB', x: 50, y: 20 }, { role: 'CB', x: 72, y: 23 },
    { role: 'LWB', x: 12, y: 50 }, { role: 'CM', x: 38, y: 48 }, { role: 'CM', x: 62, y: 48 }, { role: 'RWB', x: 88, y: 50 },
    { role: 'LW', x: 18, y: 76 }, { role: 'ST', x: 50, y: 84 }, { role: 'RW', x: 82, y: 76 },
  ],
  '5-3-2': [
    GK,
    { role: 'LWB', x: 10, y: 34 }, { role: 'CB', x: 30, y: 22 }, { role: 'CB', x: 50, y: 19 }, { role: 'CB', x: 70, y: 22 }, { role: 'RWB', x: 90, y: 34 },
    { role: 'CM', x: 30, y: 52 }, { role: 'DM', x: 50, y: 45 }, { role: 'CM', x: 70, y: 52 },
    { role: 'ST', x: 38, y: 80 }, { role: 'ST', x: 62, y: 80 },
  ],
};

export const FORMATION_IDS = Object.keys(FORMATIONS) as FormationId[];

export function slotRoles(formation: FormationId): Role[] {
  return FORMATIONS[formation].map((s) => s.role);
}

export const SUB_SHORT: Record<SubPosition, string> = {
  'Goalkeeper': 'GK', 'Centre-Back': 'CB', 'Left-Back': 'LB', 'Right-Back': 'RB',
  'Defensive Midfield': 'DM', 'Central Midfield': 'CM', 'Attacking Midfield': 'AM',
  'Left Midfield': 'LM', 'Right Midfield': 'RM', 'Left Winger': 'LW', 'Right Winger': 'RW',
  'Second Striker': 'SS', 'Centre-Forward': 'CF',
};

export const SUB_GROUP: Record<SubPosition, PosGroup> = {
  'Goalkeeper': 'Goalkeeper', 'Centre-Back': 'Defender', 'Left-Back': 'Defender', 'Right-Back': 'Defender',
  'Defensive Midfield': 'Midfield', 'Central Midfield': 'Midfield', 'Attacking Midfield': 'Midfield',
  'Left Midfield': 'Midfield', 'Right Midfield': 'Midfield', 'Left Winger': 'Attack', 'Right Winger': 'Attack',
  'Second Striker': 'Attack', 'Centre-Forward': 'Attack',
};

export const ALL_SUBS = Object.keys(SUB_SHORT) as SubPosition[];

export type FitLevel = 'natural' | 'adjacent' | 'unrelated' | 'outfieldInGoal' | 'keeperOutfield';

export function fitLevel(role: Role, sub: SubPosition): FitLevel {
  if (role === 'GK') return sub === 'Goalkeeper' ? 'natural' : 'outfieldInGoal';
  if (sub === 'Goalkeeper') return 'keeperOutfield';
  const fit = POSITION_FIT[role];
  if (fit.natural.includes(sub)) return 'natural';
  if (fit.adjacent.includes(sub)) return 'adjacent';
  return 'unrelated';
}

export function positionPenalty(role: Role, sub: SubPosition): number {
  return POSITION_PENALTY[fitLevel(role, sub)];
}

export function fitnessPenalty(fitness: number): number {
  return fitness < FITNESS.penaltyThreshold
    ? (FITNESS.penaltyThreshold - fitness) * FITNESS.penaltyPerPoint
    : 0;
}

interface RatedLike {
  ovr: number;
  sub: SubPosition;
  fitness: number;
}

/** Overall adjusted for position only (what the squad screen shows per slot). */
export function slotRating(p: { ovr: number; sub: SubPosition }, role: Role): number {
  return p.ovr + positionPenalty(role, p.sub);
}

/** Overall adjusted for position and fitness (used by the engine and the AI). */
export function effectiveRating(p: RatedLike, role: Role): number {
  return p.ovr + positionPenalty(role, p.sub) - fitnessPenalty(p.fitness);
}

/** Natural role for a sub-position (used to place bench players). */
export function naturalRole(sub: SubPosition): Role {
  switch (sub) {
    case 'Goalkeeper': return 'GK';
    case 'Centre-Back': return 'CB';
    case 'Left-Back': return 'LB';
    case 'Right-Back': return 'RB';
    case 'Defensive Midfield': return 'DM';
    case 'Central Midfield': return 'CM';
    case 'Attacking Midfield': return 'AM';
    case 'Left Midfield': return 'LM';
    case 'Right Midfield': return 'RM';
    case 'Left Winger': return 'LW';
    case 'Right Winger': return 'RW';
    case 'Second Striker': return 'ST';
    case 'Centre-Forward': return 'ST';
  }
}

/**
 * Greedy best-XI assignment: repeatedly take the highest effective rating
 * among all remaining (slot, player) pairs.
 */
export function greedyAssign<T extends RatedLike & { id: number }>(
  roles: Role[],
  players: T[],
  useFitness = true,
): (T | null)[] {
  const pairs: { s: number; p: number; v: number }[] = [];
  for (let s = 0; s < roles.length; s++) {
    for (let p = 0; p < players.length; p++) {
      const pl = players[p];
      const v = useFitness ? effectiveRating(pl, roles[s]) : slotRating(pl, roles[s]);
      pairs.push({ s, p, v });
    }
  }
  pairs.sort((a, b) => b.v - a.v || a.s - b.s || players[a.p].id - players[b.p].id);
  const result: (T | null)[] = roles.map(() => null);
  const usedP = new Set<number>();
  let filled = 0;
  for (const pr of pairs) {
    if (filled === roles.length) break;
    if (result[pr.s] !== null || usedP.has(pr.p)) continue;
    result[pr.s] = players[pr.p];
    usedP.add(pr.p);
    filled++;
  }
  return result;
}
