// Job module for test/parallel-games.test.mjs.
import {threadId} from 'node:worker_threads';
import {setTimeout as delay} from 'node:timers/promises';

export async function createJobRunner(setup) {
  if (setup.failSetup) throw Error('setup failed');
  return async job => {
    await delay(job.delay || 0);
    if (job.fail) throw Error('job failed');
    return {value: job.value * setup.scale, thread: threadId};
  };
}
