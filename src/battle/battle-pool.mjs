// Plays unattended tournament matches on worker threads (src/parallel/pool.mjs).
// Each worker loads the Showdown engine once and then plays whatever matches
// it is given; a match's result depends only on its options and seed, so
// where it is played does not change it.
import {createPool, defaultWorkers} from '../parallel/pool.mjs';

// Worker side: one engine per worker.
export async function createJobRunner() {
  const {showdownBattle} = await import('../showdown.mjs');
  return opts => showdownBattle(opts);
}

// Workers for the game: POKEMON_BATTLE_WORKERS if set (0 or 1 plays matches
// on the server's own thread), otherwise defaultWorkers().
export function battleWorkers(env = process.env) {
  const value = env.POKEMON_BATTLE_WORKERS;
  if (value === undefined || value === '') return defaultWorkers();
  if (!/^\d+$/.test(value)) throw Error('POKEMON_BATTLE_WORKERS must be a whole number');
  return Number(value);
}

// Options must be plain data: no onChoice or onUpdate (manual matches are
// played on the main thread).
export function createBattlePool({workers = battleWorkers()} = {}) {
  const pool = createPool({module: import.meta.url, workers});
  return {battle: opts => pool.run(opts), close: () => pool.close(), size: () => pool.size(), workers};
}
