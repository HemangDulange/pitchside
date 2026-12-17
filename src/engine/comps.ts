// Per-competition player bookkeeping: stats, yellow cards and bans. The Champions League keeps its
// original fields (clStats, clYellows, clSuspension); every other cup competition lives in the
// cupStats / cupYellows / cupBans maps, so each competition's bans are separate.
import { CUPS, EURO } from './config';
import type { Competition, CupComp, PlayerState, SeasonStats } from './types';

/** Display name of a cup competition. */
export function compLabel(comp: CupComp): string {
  return (EURO as Record<string, { name: string }>)[comp]?.name ?? (CUPS as Record<string, { name: string }>)[comp]?.name ?? comp;
}

/** Short tag (UCL, UEL, UECL ...). */
export function compShort(comp: CupComp): string {
  return (EURO as Record<string, { short: string }>)[comp]?.short ?? (CUPS as Record<string, { short: string }>)[comp]?.short ?? comp.toUpperCase();
}

export function emptySeasonStatsLocal(): SeasonStats {
  return { apps: 0, starts: 0, minutes: 0, goals: 0, assists: 0, yellows: 0, reds: 0, ratingSum: 0, cleanSheets: 0 };
}

/** A player's stats in a cup competition this season (created on first use). */
export function compStats(p: PlayerState, comp: CupComp): SeasonStats {
  if (comp === 'ucl') return p.clStats;
  const m = p.cupStats ?? (p.cupStats = {});
  return m[comp] ?? (m[comp] = emptySeasonStatsLocal());
}

/** Read-only: stats or null when the player has not played in it. */
export function compStatsIfAny(p: PlayerState, comp: CupComp): SeasonStats | null {
  if (comp === 'ucl') return p.clStats ?? null;
  return p.cupStats?.[comp] ?? null;
}

/** Matches left to serve in a competition ('league' = the domestic league). */
export function banIn(p: PlayerState, comp: Competition): number {
  if (comp === 'league') return p.suspension;
  if (comp === 'ucl') return p.clSuspension ?? 0;
  return p.cupBans?.[comp] ?? 0;
}

export function setBan(p: PlayerState, comp: CupComp, n: number): void {
  if (comp === 'ucl') { p.clSuspension = n; return; }
  const m = p.cupBans ?? (p.cupBans = {});
  if (n > 0) m[comp] = n;
  else delete m[comp];
}

/** Add a yellow card in a cup competition; returns the season's count there. */
export function addYellow(p: PlayerState, comp: CupComp): number {
  if (comp === 'ucl') return ++p.clYellows;
  const m = p.cupYellows ?? (p.cupYellows = {});
  m[comp] = (m[comp] ?? 0) + 1;
  return m[comp]!;
}

/** Serve one match of a ban in `comp` (the club played a game in it). */
export function serveBan(p: PlayerState, comp: CupComp): void {
  const b = banIn(p, comp);
  if (b > 0) setBan(p, comp, b - 1);
}

/** Display name for a ResultRef competition code ('UCL', 'UEL', 'UECL' or a league id). */
export function resultCompName(code: string, leagueName: (id: string) => string): string {
  const e = [...Object.values(EURO), ...Object.values(CUPS)].find((x) => x.short === code);
  return e ? e.name : leagueName(code);
}
