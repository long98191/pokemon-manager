// Regulation M-A replica teams (data/competitive/reg-ma/replica-teams.json):
// the teams whose import leaves every registered field unchanged. Teams that
// register a Mega form directly are changed by the importer and skipped (890
// of 948 import unchanged).
import {readFileSync} from 'node:fs';
import {ChampionsTeams} from './champions-engine.mjs';
import {DEVELOPMENT_FORMAT} from './formats.mjs';
import {showdownValidate} from './validator.mjs';

const SOURCE = new URL('../../data/competitive/reg-ma/replica-teams.json', import.meta.url);
const id = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const signature = s => JSON.stringify([id(s.species), id(s.item), id(s.ability), id(s.nature), s.level || 50, (s.moves || []).map(id),
  ['hp', 'atk', 'def', 'spa', 'spd', 'spe'].map(k => s.evs?.[k] || 0)]);

// {teams: [{title, text, sets}], skipped: [{title, reason}], source: count}.
// Takes about a second: load once.
export function loadReplicaTeams() {
  const raw = JSON.parse(readFileSync(SOURCE, 'utf8')), teams = [], skipped = [];
  for (const t of raw) {
    try {
      const text = ChampionsTeams.export(structuredClone(t.sets)).replace(/^Stat Points:/gm, 'EVs:');
      const sets = ChampionsTeams.unpack(showdownValidate(text, DEVELOPMENT_FORMAT));
      if (!sets || sets.length !== 6 || t.sets.some((s, i) => signature(s) !== signature(sets[i]))) throw Error('import changed registered data');
      teams.push({title: t.title, text, sets});
    } catch (e) {
      skipped.push({title: t.title, reason: String(e.message || e).slice(0, 120)});
    }
  }
  return {teams, skipped, source: raw.length};
}
