// A pool of worker threads that run jobs from one module.
//
// The module exports `createJobRunner(setup)`, which prepares whatever a job
// needs (dex, priors, models) once per worker and returns `async job => result`.
// Jobs and results must be structured-cloneable plain data. Workers start on
// demand, stay alive between jobs and do not keep the process alive while
// idle. A job that throws rejects only its own promise; the worker carries on.
//
// Games are memory-bound, so each one slows down when others run beside it,
// and hyperthreads and efficiency cores add little. Measured on 120 games of
// benchmark:attributes: a 4-vCPU cloud container ran 2.2 times faster with 4
// workers than 1; a 16-thread i5-13400F (6 performance and 4 efficiency
// cores) ran 2.0 times faster with 8 workers and only 1.6 times with 16.
// Each worker loads its own data and takes 3 to 4 s before its first game.
import {Worker} from 'node:worker_threads';
import {availableParallelism, totalmem} from 'node:os';

const WORKER_ENTRY = new URL('./worker.mjs', import.meta.url);

// A worker holding the dex, priors and build models peaks near 0.8 GiB.
const WORKER_MEMORY = 2 ** 30;

// Each worker's old-generation heap limit in MiB. Without one, V8 lets a
// worker's heap grow to a quarter of the machine's memory or more before it
// collects garbage, though a worker holds about 0.3 GiB of live data, so 8
// workers could take over 10 GB. POKEMON_WORKER_HEAP_MB overrides it (0 for
// no limit). A worker that runs out is replaced and its job fails.
export const WORKER_HEAP_MB = 768;
export function workerHeapMb(env = process.env) {
  const value = env.POKEMON_WORKER_HEAP_MB;
  if (value === undefined || value === '') return WORKER_HEAP_MB;
  if (!/^\d+$/.test(value)) throw Error('POKEMON_WORKER_HEAP_MB must be a whole number');
  return Number(value);
}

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

const toError = e => Object.assign(Error(e?.message ?? String(e)), e?.stack ? {stack: e.stack} : {});

/**
 * @param {object} o
 * @param {URL|string} o.module   module exporting createJobRunner(setup)
 * @param {*} [o.setup]           plain data passed to createJobRunner in every worker
 * @param {number} [o.workers]    most workers to run at once (default defaultWorkers())
 * @param {number} [o.heapMb]     each worker's old-generation heap limit in MiB (default workerHeapMb(), 0 for none)
 * @returns {{run: (job) => Promise, close: () => Promise<void>, size: () => number}}
 */
export function createPool({module, setup, workers = defaultWorkers(), heapMb = workerHeapMb()}) {
  const limit = Math.max(1, workers | 0), queue = [], all = new Set(), idle = [];
  let closed = false, setupError = null, nextId = 0;

  function spawn() {
    const worker = new Worker(WORKER_ENTRY, {workerData: {module: String(module), setup},
      ...(heapMb > 0 ? {resourceLimits: {maxOldGenerationSizeMb: heapMb}} : {})});
    const slot = {worker, current: null};
    all.add(slot);
    const retire = error => {
      if (!all.delete(slot)) return;
      const i = idle.indexOf(slot);
      if (i >= 0) idle.splice(i, 1);
      if (slot.current) slot.current.reject(error);
      slot.current = null;
      worker.terminate().catch(() => {});
      pump();
    };
    worker.on('message', message => {
      if (message.ready) return release(slot);
      if (message.fatal) {
        // Setup failed: every worker would fail the same way, so fail all work.
        setupError = Error('Worker setup failed: ' + message.fatal);
        retire(setupError);
        for (const job of queue.splice(0)) job.reject(setupError);
        return;
      }
      const job = slot.current;
      slot.current = null;
      if (job && job.id === message.id) 'error' in message ? job.reject(toError(message.error)) : job.resolve(message.result);
      release(slot);
    });
    worker.on('error', error => retire(error));
    worker.on('exit', code => retire(Error(`Worker exited with code ${code}`)));
  }

  function release(slot) {
    if (!all.has(slot)) return;
    slot.worker.unref();
    idle.push(slot);
    pump();
  }

  function pump() {
    if (closed) return;
    if (setupError) {
      for (const job of queue.splice(0)) job.reject(setupError);
      return;
    }
    while (queue.length && idle.length) {
      const slot = idle.shift(), job = queue.shift();
      slot.current = job;
      slot.worker.ref();
      slot.worker.postMessage({id: job.id, job: job.job});
    }
    // Start more workers only for work that is waiting and not yet covered
    // by workers that are still starting.
    const starting = [...all].filter(s => !s.current && !idle.includes(s)).length;
    for (let n = Math.min(queue.length - starting, limit - all.size); n > 0; n--) spawn();
  }

  return {
    run(job) {
      if (closed) return Promise.reject(Error('Pool is closed'));
      if (setupError) return Promise.reject(setupError);
      return new Promise((resolve, reject) => {
        queue.push({id: nextId++, job, resolve, reject});
        pump();
      });
    },
    // Live workers (busy, idle or starting).
    size: () => all.size,
    async close() {
      if (closed) return;
      closed = true;
      const error = Error('Pool is closed');
      for (const job of queue.splice(0)) job.reject(error);
      const slots = [...all];
      all.clear();
      idle.length = 0;
      for (const slot of slots) if (slot.current) slot.current.reject(error);
      await Promise.all(slots.map(slot => slot.worker.terminate().catch(() => {})));
    },
  };
}
