// Worker entry for src/parallel/pool.mjs. Prepares one job runner from the
// job module, then runs jobs as the main thread sends them.
import {parentPort, workerData} from 'node:worker_threads';

let run;
try {
  const {createJobRunner} = await import(workerData.module);
  run = await createJobRunner(workerData.setup);
} catch (error) {
  parentPort.postMessage({fatal: String(error?.stack || error)});
}
if (run) {
  parentPort.on('message', async ({id, job}) => {
    let reply;
    try {
      reply = {id, result: await run(job)};
    } catch (error) {
      reply = {id, error: {message: String(error?.message ?? error), stack: error?.stack}};
    }
    parentPort.postMessage(reply);
  });
  parentPort.postMessage({ready: true});
}
