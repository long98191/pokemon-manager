// Job module for test/parallel-games.test.mjs.
import {threadId} from 'node:worker_threads';
import {getHeapStatistics} from 'node:v8';
import {setTimeout as delay} from 'node:timers/promises';

export async function createJobRunner(setup) {
  if (setup.failSetup) throw Error('setup failed');
  return async job => {
    await delay(job.delay || 0);
    if (job.fail) throw Error('job failed');
    if (job.heapLimit) return {heapLimitMb: getHeapStatistics().heap_size_limit / 2 ** 20};
    return {value: job.value * setup.scale, thread: threadId};
  };
}
