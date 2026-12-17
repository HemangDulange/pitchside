// Things that need the user's answer: contract talks, pre-contract approaches, loan recalls, bids and
// job approaches. They show on the Hub and stop "Sim to…" runs (alert.stop). Pure TypeScript.
import type { Alert, GameState } from './types';

export function openAlerts(state: GameState): Alert[] {
  return (state.alerts ?? []).filter((a) => !a.resolved && a.season === state.season);
}

/** Add an alert (an open one with the same id is replaced). */
export function addAlert(state: GameState, a: Omit<Alert, 'season' | 'round'>): void {
  const list = state.alerts ?? (state.alerts = []);
  const i = list.findIndex((x) => x.id === a.id && !x.resolved);
  const full: Alert = { ...a, season: state.season, round: state.currentRound };
  if (i >= 0) list[i] = full;
  else list.push(full);
  // keep this season's alerts and a few old ones
  if (list.length > 80) state.alerts = list.filter((x) => !x.resolved || x.season === state.season).slice(-80);
}

export function resolveAlert(state: GameState, id: string): void {
  for (const a of state.alerts ?? []) if (a.id === id) a.resolved = true;
}

export function resolveAlertsFor(state: GameState, pid: number, kind?: Alert['kind']): void {
  for (const a of state.alerts ?? []) if (a.pid === pid && (!kind || a.kind === kind)) a.resolved = true;
}
