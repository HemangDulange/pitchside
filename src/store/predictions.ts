// Runs the season predictions in a web worker (no blocking) and stores them in the save.
import { useEffect, useState } from 'react';
import { buildPredictInput, runPredictions } from '../engine/predict';
import type { Predictions } from '../engine/types';
import { useStore } from './gameStore';

export interface PredictionJob { running: boolean; done: number; total: number; error: string | null }

let job: { key: string; worker: Worker | null } | null = null;
const listeners = new Set<(j: PredictionJob) => void>();
let state: PredictionJob = { running: false, done: 0, total: 0, error: null };
function emit(next: Partial<PredictionJob>) {
  state = { ...state, ...next };
  for (const l of listeners) l(state);
}

function finish(key: string, result: Predictions) {
  if (job?.key !== key) return;
  job = null;
  const s = useStore.getState();
  if (!s.game || `${s.game.season}-${s.game.seed}` !== key) return;
  s.mutate((g) => { g.predictions = result; });
  void s.save();
  emit({ running: false, done: result.runs, total: result.runs });
}

/** Start the predictions for the current season unless they exist or are already running. */
export function ensurePredictions(): void {
  const { game } = useStore.getState();
  if (!game || game.phase !== 'season' && game.phase !== 'preseason') return;
  if (game.predictions?.season === game.season) return;
  const key = `${game.season}-${game.seed}`;
  if (job?.key === key) return;
  job?.worker?.terminate();
  const input = buildPredictInput(game);
  emit({ running: true, done: 0, total: input.runs, error: null });
  if (typeof Worker === 'undefined') {
    job = { key, worker: null };
    setTimeout(() => finish(key, runPredictions(input)), 0);
    return;
  }
  const worker = new Worker(new URL('../engine/predict.worker.ts', import.meta.url), { type: 'module' });
  job = { key, worker };
  worker.onmessage = (e: MessageEvent<{ type: 'progress'; done: number; total: number } | { type: 'done'; result: Predictions }>) => {
    if (e.data.type === 'progress') emit({ done: e.data.done, total: e.data.total });
    else { worker.terminate(); finish(key, e.data.result); }
  };
  worker.onerror = (e) => {
    worker.terminate();
    job = null;
    emit({ running: false, error: e.message || 'The prediction worker failed.' });
  };
  worker.postMessage(input);
}

/** Progress of the running prediction job (and kicks one off when the season has none). */
export function usePredictionJob(): PredictionJob {
  const [s, set] = useState(state);
  const season = useStore((st) => st.game?.season);
  const has = useStore((st) => st.game?.predictions?.season === st.game?.season);
  useEffect(() => {
    listeners.add(set);
    return () => { listeners.delete(set); };
  }, []);
  useEffect(() => { if (!has) ensurePredictions(); }, [season, has]);
  return s;
}
