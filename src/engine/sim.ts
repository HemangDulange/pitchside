// "Sim to…": play the user's matches one after another exactly as the Quick sim button does
// (playUserMatchInstant), until a target is reached or something needs the user. Pure TypeScript:
// the same loop runs in the web worker (sim.worker.ts), on the main thread as a fallback and in the
// Node scripts, so the results are identical whichever way it runs.
import { nextUserEvent, playUserMatchInstant } from './game';
import type { NextEvent } from './game';
import { openAlerts } from './alerts';
import { currentWindow } from './transfers';
import { SEASON } from './config';
import type { Competition, CupFixture, Fixture, GameState } from './types';

export type SimTarget = 'match' | 'week' | 'month' | 'window' | 'season';

export const SIM_TARGETS: { id: SimTarget; label: string }[] = [
  { id: 'match', label: 'Next match' },
  { id: 'week', label: 'End of this week' },
  { id: 'month', label: 'End of the month' },
  { id: 'window', label: 'Next transfer window' },
  { id: 'season', label: 'End of the season' },
];

export interface SimOptions {
  target: SimTarget;
  /** Stop before a final or the first leg of a two-legged knockout tie (not before the first match). */
  stopBeforeBig: boolean;
}

/** One played match, for the progress list. */
export interface SimStep {
  date: string;
  comp: Competition;
  label: string;
  home: number;
  away: number;
  hg: number;
  ag: number;
  pens: [number, number] | null;
}

export interface SimOutcome {
  steps: SimStep[];
  /** Why it stopped before the target (null = target reached or season over). */
  stop: string | null;
  errors: string[] | null;
}

const over = (s: GameState) => s.phase === 'seasonEnd' || s.phase === 'sacked' || s.phase === 'gameOver';

function endOfWeek(iso: string): string {
  const d = new Date(iso + 'T00:00:00Z');
  const dow = d.getUTCDay();                   // 0 = Sunday
  d.setUTCDate(d.getUTCDate() + (dow === 0 ? 0 : 7 - dow));
  return d.toISOString().slice(0, 10);
}

function endOfMonth(iso: string): string {
  const d = new Date(iso.slice(0, 7) + '-01T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}

/** Date of the user's next match without changing anything (blank weeks are skipped when played). */
export function nextUserDate(state: GameState): string | null {
  const ev = nextUserEvent(state);
  if (ev) return ev.date;
  const f = state.fixtures.filter((x) => !x.played && (x.home === state.userClubId || x.away === state.userClubId))
    .sort((a, b) => a.round - b.round)[0];
  return f?.date ?? null;
}

/** A final, or the first leg of a two-legged tie (Europe or a domestic cup). */
export function isBigMatch(ev: NextEvent | null): boolean {
  if (!ev || ev.kind !== 'cup') return false;
  return ev.fixture.stage === 'final' || ev.fixture.leg === 1;
}

/** The last date the run may play up to (null = no date limit). */
export function targetDate(state: GameState, target: SimTarget): string | null {
  const first = nextUserDate(state);
  if (!first) return null;
  if (target === 'week') return endOfWeek(first);
  if (target === 'month') return endOfMonth(first);
  return null;
}

/** How many of the user's matches the run is expected to play (for the progress bar). */
export function estimateMatches(state: GameState, target: SimTarget): number {
  if (target === 'match') return 1;
  const limit = targetDate(state, target);
  const uid = state.userClubId;
  const dates: string[] = state.fixtures.filter((f) => !f.played && (f.home === uid || f.away === uid)).map((f) => f.date);
  for (const comp of [state.cl, state.uel, state.uecl, ...Object.values(state.cups ?? {})]) {
    for (const f of comp?.fixtures ?? []) if (!f.played && (f.home === uid || f.away === uid)) dates.push(f.date);
  }
  if (target === 'window') {
    // up to the January window (after the configured round) when it is still ahead
    const jan = state.fixtures.filter((f) => f.round === SEASON.januaryAfterRound && (f.home === uid || f.away === uid))[0]?.date;
    return dates.filter((d) => !jan || d <= jan).length || 1;
  }
  return dates.filter((d) => !limit || d <= limit).length || 1;
}

/** Something the user has to deal with before the run carries on (null = nothing). */
export function attentionReason(state: GameState, alertsAtStart: Set<string>): string | null {
  if (state.phase === 'sacked') return 'The board has made a decision about your future.';
  const fresh = openAlerts(state).filter((a) => a.stop && !alertsAtStart.has(a.id));
  if (fresh.length) return fresh[0].text;
  if ((state.jobOffers?.length ?? 0) > 0 && state.phase !== 'seasonEnd') return 'A club has asked to speak to you.';
  return null;
}

function stepOf(ev: NextEvent, res: { homeGoals: number; awayGoals: number; pens: [number, number] | null }): SimStep {
  return {
    date: ev.date,
    comp: ev.kind === 'cup' ? ev.comp : 'league',
    label: ev.label,
    home: ev.fixture.home,
    away: ev.fixture.away,
    hg: res.homeGoals,
    ag: res.awayGoals,
    pens: res.pens ?? null,
  };
}

/**
 * The loop as a generator: it yields after every match, and returns why it ended. The worker and the
 * main-thread fallback drive it with a pause between matches (so Stop can get through); the Node
 * scripts drive it straight through. Either way it is the same sequence of Quick sims.
 */
export function* simSteps(state: GameState, opts: SimOptions, shouldStop?: () => boolean): Generator<SimStep, SimOutcome, void> {
  const steps: SimStep[] = [];
  const limit = targetDate(state, opts.target);
  const alertsAtStart = new Set(openAlerts(state).map((a) => a.id));
  const startWindow = currentWindow(state);
  for (let guard = 0; guard < 200; guard++) {
    if (over(state)) return { steps, stop: null, errors: null };
    if (steps.length > 0) {
      if (opts.target === 'match') return { steps, stop: null, errors: null };
      if (shouldStop?.()) return { steps, stop: 'Stopped.', errors: null };
      const why = attentionReason(state, alertsAtStart);
      const w = currentWindow(state);
      const windowOpened = !!w && w !== startWindow;
      if (why) return { steps, stop: windowOpened ? `${why} (The January transfer window is open too.)` : why, errors: null };
      if (windowOpened) return { steps, stop: opts.target === 'window' ? null : 'The January transfer window is open.', errors: null };
      const date = nextUserDate(state);
      if (limit && date && date > limit) return { steps, stop: null, errors: null };
      const next = nextUserEvent(state);
      if (opts.stopBeforeBig && isBigMatch(next)) return { steps, stop: `Stopped before the big one: ${next!.label}.`, errors: null };
    }
    const ev = nextUserEvent(state);
    const out = playUserMatchInstant(state);
    if ('error' in out) return { steps, stop: null, errors: out.error };
    const played: NextEvent = ev && ev.fixture.id === out.prep.fixture.id ? ev : out.prep.comp === 'league'
      ? { kind: 'league', fixture: out.prep.fixture as Fixture, label: out.prep.label, date: out.prep.fixture.date }
      : { kind: 'cup', comp: out.prep.comp, fixture: out.prep.fixture as CupFixture, slot: out.prep.slot ?? 0, label: out.prep.label, date: out.prep.fixture.date };
    const step = stepOf(played, out.result);
    steps.push(step);
    yield step;
  }
  return { steps, stop: null, errors: null };
}

/** Async driver: a pause after each match so a Stop request (worker message or button) gets through. */
export async function simUntil(
  state: GameState, opts: SimOptions,
  hooks: { onStep?: (s: SimStep, done: number) => void; shouldStop?: () => boolean } = {},
): Promise<SimOutcome> {
  const it = simSteps(state, opts, hooks.shouldStop);
  let done = 0;
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
    hooks.onStep?.(r.value, ++done);
    await new Promise((res) => setTimeout(res, 0));
  }
}

/** Synchronous driver for the Node scripts. */
export function simUntilSync(state: GameState, opts: SimOptions): SimOutcome {
  const it = simSteps(state, opts);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}
