// Shared parallel runner for benchmark games (and any other independent jobs).
//
// A benchmark script describes its work as a list of plain-data jobs and
// exports `createJobRunner(setup)`, which prepares whatever a game needs
// (teams, priors, models) once and returns `async job => result`.
// runJobs then plays the jobs on worker threads and hands results back
// strictly in job order, so reports, checkpoints and summaries are the same
// as a one-at-a-time run whatever the worker count.
//
// Games are memory-bound, so each one slows down when others run beside it,
// and hyperthreads and efficiency cores add little. Measured on 120 games of
// benchmark:attributes: a 4-vCPU cloud container ran 2.2 times faster with 4
// workers than 1; a 16-thread i5-13400F (6 performance and 4 efficiency
// cores) ran 2.0 times faster with 8 workers and only 1.6 times with 16.
// Each worker loads its own data and takes 3 to 4 s before its first game,
// which matters only for short runs.
import {Worker, isMainThread} from 'node:worker_threads';
import {availableParallelism, totalmem} from 'node:os';
import {realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const WORKER_ENTRY = new URL('./parallel-games-worker.mjs', import.meta.url);

// True when the module at `url` is the script node was started with. A
// benchmark guards its main code with this, not with isMainThread alone, so
// that importing it (from a worker, a test or another script) only defines
// createJobRunner and never starts a run.
export function isEntryModule(url) {
  if (!isMainThread || !process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(url)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

// A worker holding the dex, priors and build models peaks near 0.8 GiB.
const WORKER_MEMORY = 2 ** 30;

// Default: half the logical cores (about one per physical core), but at
// least 4 where there are 4, and only as many as can each have about 1 GiB
// within three quarters of the machine's memory.
export function defaultWorkersFor(threads, memory) {
  const byCores = Math.max(Math.min(4, threads), Math.ceil(threads / 2));
  return Math.max(1, Math.min(byCores, Math.floor(memory * 0.75 / WORKER_MEMORY)));
}

export function defaultWorkers() {
  return defaultWorkersFor(availableParallelism(), totalmem());
}

// Accepts a positive integer, or 'auto' (the default) for defaultWorkers().
export function parseWorkers(value, max = 64) {
  if (value === undefined || value === null || value === '' || value === 'auto') return Math.min(defaultWorkers(), max);
  const n = /^\d+$/.test(String(value)) ? Number(value) : NaN;
  if (!(n >= 1 && n <= max)) throw Error(`Invalid --workers (1..${max} or auto)`);
  return n;
}

/**
 * Run jobs and deliver results in job order.
 *
 * @param {object} o
 * @param {Array} o.jobs                 plain-data jobs (structured-cloneable)
 * @param {number} o.workers             worker count; 1 runs inline on this thread
 * @param {URL|string} o.module          module exporting createJobRunner(setup)
 * @param {*} o.setup                    plain data passed to createJobRunner in every worker
 * @param {Function} [o.createJobRunner] the module's own export, for the inline (1 worker) run;
 *                                       a script that runs itself must pass it, because importing
 *                                       a module from its own top-level await never settles
 * @param {Function} [o.onResult]        (result, index, job) => void, called in job order
 * @returns {Promise<Array>}             results in job order
 */
export async function runJobs({jobs, workers = 1, module, setup, createJobRunner, onResult = () => {}}) {
  const results = new Array(jobs.length);
  let next = 0;
  const deliver = (() => {
    const done = new Array(jobs.length).fill(false);
    return (index, result) => {
      results[index] = result;
      done[index] = true;
      while (next < jobs.length && done[next]) {
        onResult(results[next], next, jobs[next]);
        next++;
      }
    };
  })();

  const count = Math.min(Math.max(1, workers | 0), jobs.length);
  if (count <= 1) {
    const create = createJobRunner ?? (await import(String(module))).createJobRunner;
    const run = await create(setup);
    for (let i = 0; i < jobs.length; i++) deliver(i, await run(jobs[i]));
    return results;
  }

  let dispatched = 0;
  await Promise.all(Array.from({length: count}, () => new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_ENTRY, {workerData: {module: String(module), setup}});
    let current = -1, failed = false;
    const fail = error => {
      if (failed) return;
      failed = true;
      worker.terminate().finally(() => reject(error));
    };
    const send = () => {
      if (dispatched >= jobs.length) {
        current = -1;
        worker.terminate().then(() => resolve());
        return;
      }
      current = dispatched++;
      worker.postMessage({index: current, job: jobs[current]});
    };
    worker.on('message', message => {
      if (message.ready) return send();
      if (message.fatal) return fail(Error('Worker setup failed: ' + message.fatal));
      try {
        deliver(message.index, message.result);
      } catch (error) {
        return fail(error);
      }
      send();
    });
    worker.on('error', fail);
    worker.on('exit', code => {
      if (!failed && current !== -1) fail(Error(`Worker exited with code ${code} during job ${current}`));
    });
  })));
  return results;
}
