// Web worker for "Sim to…": receives the whole GameState, plays the user's matches with the same loop
// as the main thread (sim.ts), reports every match and sends the new state back once at the end.
import { simUntil } from './sim';
import type { SimOptions, SimOutcome, SimStep } from './sim';
import type { GameState } from './types';

export type SimWorkerIn = { type: 'start'; state: GameState; opts: SimOptions } | { type: 'stop' };
export type SimWorkerOut =
  | { type: 'step'; step: SimStep; done: number }
  | { type: 'done'; state: GameState; outcome: SimOutcome; ms: number }
  | { type: 'error'; message: string };

let stopRequested = false;

self.onmessage = async (e: MessageEvent<SimWorkerIn>) => {
  if (e.data.type === 'stop') { stopRequested = true; return; }
  stopRequested = false;
  const { state, opts } = e.data;
  const t0 = performance.now();
  try {
    const outcome = await simUntil(state, opts, {
      onStep: (step, done) => self.postMessage({ type: 'step', step, done } satisfies SimWorkerOut),
      shouldStop: () => stopRequested,
    });
    self.postMessage({ type: 'done', state, outcome, ms: performance.now() - t0 } satisfies SimWorkerOut);
  } catch (err) {
    self.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) } satisfies SimWorkerOut);
  }
};
