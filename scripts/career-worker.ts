// Worker thread for calibrate.ts --career --workers N: runs one career (career-run.ts) and posts
// its progress and its numbers back to the main thread.
import { parentPort, workerData } from 'node:worker_threads';
import { runCareerSim } from './career-run';
import type { CareerOptions } from './career-run';

const opts = workerData as Omit<CareerOptions, 'onProgress'> & { index: number };
const stats = await runCareerSim({
  ...opts,
  onProgress: (done, managing, ms) => parentPort?.postMessage({ kind: 'progress', index: opts.index, done, managing, ms }),
});
parentPort?.postMessage({ kind: 'done', index: opts.index, stats });
