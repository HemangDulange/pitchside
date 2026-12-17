// Runs "Sim to…" in a web worker: the save goes over once, the matches are played there, and the new
// state comes back once and is saved. Falls back to the main thread when Worker is unavailable.
import { useEffect, useState } from 'react';
import { estimateMatches, simUntil } from '../engine/sim';
import type { SimOutcome, SimStep, SimTarget } from '../engine/sim';
import type { SimWorkerIn, SimWorkerOut } from '../engine/sim.worker';
import { useStore } from './gameStore';

export interface SimRun {
  running: boolean;
  stopping: boolean;
  target: SimTarget | null;
  steps: SimStep[];
  expected: number;
  outcome: SimOutcome | null;
  ms: number;
  where: 'worker' | 'main' | null;
  error: string | null;
}

const IDLE: SimRun = { running: false, stopping: false, target: null, steps: [], expected: 0, outcome: null, ms: 0, where: null, error: null };
let run: SimRun = IDLE;
let worker: Worker | null = null;
let mainStop = false;
const listeners = new Set<(r: SimRun) => void>();

function emit(next: Partial<SimRun>) {
  run = { ...run, ...next };
  for (const l of listeners) l(run);
}

export function startSim(target: SimTarget): void {
  const store = useStore.getState();
  const game = store.game;
  if (!game || run.running) return;
  const opts = { target, stopBeforeBig: game.options?.stopBeforeBig ?? true };
  emit({ ...IDLE, running: true, target, expected: estimateMatches(game, target) });
  const t0 = performance.now();

  const finish = async (outcome: SimOutcome, ms: number) => {
    emit({ running: false, stopping: false, outcome, ms });
    await useStore.getState().save();
  };

  if (typeof Worker === 'undefined') {
    // main thread: the same loop, one match per tick
    emit({ where: 'main' });
    mainStop = false;
    void simUntil(game, opts, {
      onStep: (step) => { emit({ steps: [...run.steps, step] }); useStore.setState({ rev: useStore.getState().rev + 1 }); },
      shouldStop: () => mainStop,
    }).then((o) => finish(o, performance.now() - t0));
    return;
  }

  emit({ where: 'worker' });
  worker = new Worker(new URL('../engine/sim.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<SimWorkerOut>) => {
    const m = e.data;
    if (m.type === 'step') emit({ steps: [...run.steps, m.step] });
    else if (m.type === 'done') {
      worker?.terminate();
      worker = null;
      // swap the played state in (the old object is dropped)
      useStore.setState({ game: m.state, rev: useStore.getState().rev + 1 });
      void finish(m.outcome, m.ms);
    } else {
      worker?.terminate();
      worker = null;
      emit({ running: false, error: m.message });
    }
  };
  worker.onerror = (e) => {
    worker?.terminate();
    worker = null;
    emit({ running: false, error: e.message || 'The sim worker failed.' });
  };
  worker.postMessage({ type: 'start', state: game, opts } satisfies SimWorkerIn);
}

/** Finish the current match and stop (everything played so far is kept). */
export function stopSim(): void {
  if (!run.running) return;
  emit({ stopping: true });
  if (worker) worker.postMessage({ type: 'stop' } satisfies SimWorkerIn);
  else mainStop = true;
}

export function closeSim(): void {
  if (run.running) return;
  emit(IDLE);
}

export function useSimRun(): SimRun {
  const [s, set] = useState(run);
  useEffect(() => {
    listeners.add(set);
    return () => { listeners.delete(set); };
  }, []);
  return s;
}
