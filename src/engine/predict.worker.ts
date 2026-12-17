// Web worker: runs the season predictions off the main thread (see predict.ts).
import { runPredictions } from './predict';
import type { PredictInput } from './predict';

self.onmessage = (e: MessageEvent<PredictInput>) => {
  const result = runPredictions(e.data, (done, total) => self.postMessage({ type: 'progress', done, total }));
  self.postMessage({ type: 'done', result });
};
