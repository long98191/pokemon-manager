// Parallel runner for benchmark games (and any other independent jobs).
//
// A benchmark script describes its work as a list of plain-data jobs and
// exports `createJobRunner(setup)`, which prepares whatever a game needs
// (teams, priors, models) once and returns `async job => result`.
// runJobs then plays the jobs on a worker pool (src/parallel/pool.mjs) and
// hands results back strictly in job order, so reports, checkpoints and
// summaries are the same as a one-at-a-time run whatever the worker count.
import {isMainThread} from 'node:worker_threads';
import {realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createPool, defaultWorkers, defaultWorkersFor} from '../src/parallel/pool.mjs';

export {defaultWorkers, defaultWorkersFor};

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

// Accepts a positive integer, or 'auto' (the default) for defaultWorkers().
export function parseWorkers(value, max = 64) {
  if (value === undefined || value === null || value === '' || value === 'auto') return Math.min(defaultWorkers(), max);
  const n = /^\d+$/.test(String(value)) ? Number(value) : NaN;
  if (!(n >= 1 && n <= max)) throw Error(`Invalid --workers (1..${max} or auto)`);
  return n;
}

/**
 * Run jobs and deliver results in job order. The first failing job rejects
 * the run.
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
  const results = new Array(jobs.length), done = new Array(jobs.length).fill(false);
  let next = 0;
  const deliver = (index, result) => {
    results[index] = result;
    done[index] = true;
    while (next < jobs.length && done[next]) {
      onResult(results[next], next, jobs[next]);
      next++;
    }
  };

  const count = Math.min(Math.max(1, workers | 0), jobs.length);
  if (count <= 1) {
    const create = createJobRunner ?? (await import(String(module))).createJobRunner;
    const run = await create(setup);
    for (let i = 0; i < jobs.length; i++) deliver(i, await run(jobs[i]));
    return results;
  }

  const pool = createPool({module, setup, workers: count});
  try {
    await Promise.all(jobs.map((job, i) => pool.run(job).then(result => deliver(i, result))));
  } finally {
    await pool.close();
  }
  return results;
}
