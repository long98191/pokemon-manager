import test from 'node:test';
import assert from 'node:assert/strict';
import {createPool, workerHeapMb, WORKER_HEAP_MB} from '../src/parallel/pool.mjs';

const module = new URL('./fixtures/parallel-jobs.mjs', import.meta.url);

test('workers start on demand, stay alive and are reused', async () => {
  const pool = createPool({module, setup: {scale: 2}, workers: 2});
  try {
    assert.equal(pool.size(), 0);
    const first = await pool.run({value: 1});
    assert.equal(first.value, 2);
    assert.equal(pool.size(), 1, 'one job needs one worker');
    const again = await pool.run({value: 5});
    assert.equal(again.thread, first.thread, 'an idle worker is reused');
    const many = await Promise.all([1, 2, 3, 4, 5, 6].map(value => pool.run({value, delay: 20})));
    assert.deepEqual(many.map(r => r.value), [2, 4, 6, 8, 10, 12]);
    assert.ok(pool.size() <= 2);
  } finally {
    await pool.close();
  }
});

test('a failing job rejects only itself', async () => {
  const pool = createPool({module, setup: {scale: 1}, workers: 1});
  try {
    await assert.rejects(pool.run({value: 1, fail: true}), /job failed/);
    assert.equal((await pool.run({value: 3})).value, 3);
  } finally {
    await pool.close();
  }
});

test('setup failure rejects every job; close rejects waiting jobs', async () => {
  const broken = createPool({module, setup: {scale: 1, failSetup: true}, workers: 2});
  await assert.rejects(broken.run({value: 1}), /setup failed/);
  await assert.rejects(broken.run({value: 2}), /setup failed/);
  await broken.close();

  const pool = createPool({module, setup: {scale: 1}, workers: 1});
  const running = assert.rejects(pool.run({value: 1, delay: 200}), /closed/), waiting = assert.rejects(pool.run({value: 2}), /closed/);
  await pool.close();
  await running;
  await waiting;
  await assert.rejects(pool.run({value: 3}), /closed/);
});

test('workers get a heap limit, which POKEMON_WORKER_HEAP_MB sets', async () => {
  assert.equal(workerHeapMb({}), WORKER_HEAP_MB);
  assert.equal(workerHeapMb({POKEMON_WORKER_HEAP_MB: '0'}), 0);
  assert.equal(workerHeapMb({POKEMON_WORKER_HEAP_MB: '1024'}), 1024);
  assert.throws(() => workerHeapMb({POKEMON_WORKER_HEAP_MB: 'lots'}), /whole number/);
  // --max-old-space-size in NODE_OPTIONS overrides a worker's own limit.
  if (/max-old-space-size/.test(process.env.NODE_OPTIONS || '')) return;
  for (const heapMb of [256, 0]) {
    const pool = createPool({module, setup: {scale: 1}, workers: 1, heapMb});
    try {
      const {heapLimitMb} = await pool.run({heapLimit: true});
      if (heapMb) assert.ok(heapLimitMb >= heapMb && heapLimitMb < heapMb + 128, `limit ${heapLimitMb} MiB`);
      else assert.ok(heapLimitMb > 384, `no limit: ${heapLimitMb} MiB`);
    } finally {
      await pool.close();
    }
  }
});
