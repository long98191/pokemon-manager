import test from 'node:test';
import assert from 'node:assert/strict';
import {availableParallelism} from 'node:os';
import {runJobs, parseWorkers, defaultWorkers, defaultWorkersFor, isEntryModule} from '../scripts/parallel-games.mjs';
import {createJobRunner} from './fixtures/parallel-jobs.mjs';

const module = new URL('./fixtures/parallel-jobs.mjs', import.meta.url);
// Later jobs finish first, so results arrive out of order.
const jobs = Array.from({length: 9}, (_, i) => ({value: i, delay: (9 - i) * 15}));

test('worker results are delivered in job order', async () => {
  const seen = [];
  const results = await runJobs({jobs, workers: 3, module, setup: {scale: 2}, onResult: (r, i, job) => seen.push([i, r.value, job.value])});
  assert.deepEqual(results.map(r => r.value), jobs.map(j => j.value * 2));
  assert.deepEqual(seen, jobs.map((j, i) => [i, j.value * 2, j.value]));
  assert.ok(new Set(results.map(r => r.thread)).size > 1, 'jobs should spread over several workers');
  assert.ok(results.every(r => r.thread !== 0), 'jobs should run off the main thread');
});

test('one worker runs inline with the given job runner', async () => {
  const seen = [];
  const results = await runJobs({jobs, workers: 1, module, createJobRunner, setup: {scale: 3}, onResult: (_, i) => seen.push(i)});
  assert.deepEqual(results.map(r => r.value), jobs.map(j => j.value * 3));
  assert.deepEqual(seen, jobs.map((_, i) => i));
  assert.ok(results.every(r => r.thread === 0));
});

test('no jobs, no workers', async () => {
  assert.deepEqual(await runJobs({jobs: [], workers: 4, module, setup: {scale: 1}}), []);
});

test('a failing job or setup rejects the run', async () => {
  await assert.rejects(runJobs({jobs: [{value: 1}, {value: 2, fail: true}, {value: 3}], workers: 2, module, setup: {scale: 1}}), /job failed/);
  await assert.rejects(runJobs({jobs: [{value: 1}, {value: 2}], workers: 2, module, setup: {scale: 1, failSetup: true}}), /setup failed/);
});

test('worker counts', () => {
  assert.ok(defaultWorkers() >= 1 && defaultWorkers() <= availableParallelism());
  const GiB = 2 ** 30;
  // Half the threads, at least 4 where there are 4, capped by memory.
  for (const [threads, memory, expected] of [[1, 8, 1], [2, 8, 2], [4, 16, 4], [8, 16, 4], [12, 32, 6], [16, 32, 8], [16, 8, 6], [32, 128, 16], [4, 1, 1]])
    assert.equal(defaultWorkersFor(threads, memory * GiB), expected, `${threads} threads, ${memory} GiB`);
  assert.equal(parseWorkers('auto'), defaultWorkers());
  assert.equal(parseWorkers(undefined, 1), 1);
  assert.equal(parseWorkers('3'), 3);
  for (const bad of ['0', '1.5', '-2', 'x', '65']) assert.throws(() => parseWorkers(bad), /--workers/);
  assert.throws(() => parseWorkers('33', 32), /1\.\.32/);
});

test('an imported module is not the entry module', () => {
  assert.equal(isEntryModule(module), false);
});
