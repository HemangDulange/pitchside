// Set-piece takers and captain: skills, auto-pick and the "next best on the pitch" rule.
import { SET_PIECES } from './config';
import type { EnginePlayer, PlayerState, SetPieces } from './types';

export type SetPieceJob = 'penalty' | 'freeKick' | 'corner';
type Skilled = Pick<EnginePlayer, 'att' | 'pas' | 'sub'>;

const BLEND: Record<SetPieceJob, [number, number]> = {
  penalty: SET_PIECES.penaltyBlend,
  freeKick: SET_PIECES.freeKickBlend,
  corner: SET_PIECES.cornerBlend,
};

/** How good a player is at a set-piece job (0-99). */
export function setPieceSkill(p: Skilled, job: SetPieceJob): number {
  const [a, b] = BLEND[job];
  return a * p.att + b * p.pas;
}

export function captainScore(p: Pick<PlayerState, 'ovr' | 'age'>): number {
  return p.ovr + SET_PIECES.captainAgeBonus * Math.max(0, p.age - 24);
}

export const EMPTY_SET_PIECES: SetPieces = { penalty: null, freeKick: null, corner: null, captain: null };

/** Best taker for each job (outfield players only) and the captain, from the given players. */
export function autoSetPieces(players: PlayerState[]): SetPieces {
  const outfield = players.filter((p) => p.sub !== 'Goalkeeper');
  const best = (job: SetPieceJob) =>
    outfield.reduce<PlayerState | null>((b, p) => (!b || setPieceSkill(p, job) > setPieceSkill(b, job) ? p : b), null)?.id ?? null;
  const cap = players.reduce<PlayerState | null>((b, p) => (!b || captainScore(p) > captainScore(b) ? p : b), null);
  return { penalty: best('penalty'), freeKick: best('freeKick'), corner: best('corner'), captain: cap?.id ?? null };
}

/** The chosen taker if he is among `onPitch`, else the best outfield player there for the job. */
export function resolveTaker<T extends EnginePlayer>(onPitch: T[], chosen: number | null | undefined, job: SetPieceJob): T | null {
  if (chosen != null) {
    const p = onPitch.find((x) => x.id === chosen);
    if (p) return p;
  }
  let best: T | null = null;
  for (const p of onPitch) {
    if (p.sub === 'Goalkeeper') continue;
    if (!best || setPieceSkill(p, job) > setPieceSkill(best, job)) best = p;
  }
  return best ?? onPitch[0] ?? null;
}

/** Shoot-out order: chosen penalty taker, then the captain, then by penalty skill; keeper last. */
export function shootoutOrder<T extends EnginePlayer>(onPitch: T[], sp: SetPieces | undefined): T[] {
  const keeperLast = (p: T) => (p.sub === 'Goalkeeper' ? 1 : 0);
  const rest = [...onPitch].sort((a, b) => keeperLast(a) - keeperLast(b) || setPieceSkill(b, 'penalty') - setPieceSkill(a, 'penalty'));
  const first: T[] = [];
  for (const id of [sp?.penalty, sp?.captain]) {
    const p = id != null ? rest.find((x) => x.id === id) : undefined;
    if (p && !first.includes(p)) first.push(p);
  }
  return [...first, ...rest.filter((p) => !first.includes(p))];
}
