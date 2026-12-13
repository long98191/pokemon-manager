// Worker entry for scripts/parallel-games.mjs. Prepares one job runner from
// the benchmark module, then plays jobs as the main thread sends them.
import {parentPort, workerData} from 'node:worker_threads';

let run;
try {
  const {createJobRunner} = await import(workerData.module);
  run = await createJobRunner(workerData.setup);
} catch (error) {
  parentPort.postMessage({fatal: String(error?.stack || error)});
}
if (run) {
  parentPort.on('message', async ({index, job}) => {
    // Job-level failures are part of the result (benchmarks record them as
    // errors); only an exception escaping here would stop the worker.
    parentPort.postMessage({index, result: await run(job)});
  });
  parentPort.postMessage({ready: true});
}
