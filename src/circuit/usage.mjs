// Pokémon usage at one event, from its record (archive.mjs): which species
// the field brought and, for each, the items, abilities, natures and moves on
// its sets, with how many of those teams made the top cut.
//
//   usageStats(record, poolTeams, dex, {scope: 'all' | 'day2' | 'cut', megas})
//
// Shares are of the teams counted. A team the record cannot match (an older
// pool) is left out and counted in `unknown`.
import {recordRows} from './archive.mjs';
import {editedSets} from './team-edits.mjs';

const tally = (map, key) => { if (key) map.set(key, (map.get(key) || 0) + 1); };
const top = (map, n, total) => [...map].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n)
  .map(([name, count]) => ({name, count, share: count / total}));

// Which usage scopes an event has: the whole field always; Day 2 and the
// top cut when the event has them, true once they have started (a closed
// event's record) and false before. Day 2 is left out for records that
// predate Day 2 marks.
export function usageStages(record) {
  const live = record.live;
  const hasDay2 = !!record.format?.swiss?.day2 && (live || record.columns.includes('day2'));
  const hasCut = !!(record.bracket?.size || record.format?.cut?.size);
  const out = {all: true};
  if (hasDay2) out.day2 = live ? !!live.day2 : true;
  if (hasCut) out.cut = live ? !!live.cut : true;
  return out;
}

// usageStats(record, poolTeams, dex, {scope: 'all' | 'day2' | 'cut', megas, teamSets})
// megas: count only Mega Evolutions (sets holding a Mega Stone), by their
// Mega forme. A live record (record.live, from the event in progress) marks
// who made Day 2 and the top cut itself and has no places yet.
// teamSets(text) -> sets, for the human's own team (Showdown export text).
export function usageStats(record, poolTeams, dex, {scope = 'all', megas = false, teamSets = () => []} = {}) {
  const cutSize = record.bracket?.size || record.format?.cut?.size || 0;
  const rows = recordRows(record);
  const inCut = r => (record.live ? !!r.cut : cutSize > 0 && r.place <= cutSize);
  const counted = scope === 'cut' ? rows.filter(inCut) : scope === 'day2' ? rows.filter(r => r.day2) : rows;
  const samePool = record.pool == null || record.pool === poolTeams?.length;
  const species = new Map();
  let teams = 0, unknown = 0;
  for (const r of counted) {
    const sets = r.team === -1 ? teamSets(record.humanTeam?.text || '')
      : samePool && r.team != null ? editedSets(poolTeams[r.team]?.sets, record.edits?.[r.id]) : null;
    if (!sets?.length) { unknown++; continue; }
    teams++;
    for (const set of sets) {
      let name = dex.species.get(set.species)?.name || set.species;
      if (megas) {
        const stone = dex.items.get(set.item || '');
        const forme = stone?.megaStone && (stone.megaStone[name] || stone.megaStone[dex.species.get(name)?.baseSpecies]);
        if (!forme) continue;
        name = dex.species.get(forme)?.name || forme;
      }
      if (!species.has(name)) species.set(name, {count: 0, cut: 0, places: 0, placed: 0, items: new Map(), abilities: new Map(), natures: new Map(), moves: new Map()});
      const s = species.get(name);
      s.count++;
      if (inCut(r)) s.cut++;
      if (r.place != null) { s.places += r.place; s.placed++; }
      tally(s.items, set.item);
      tally(s.abilities, set.ability);
      tally(s.natures, set.nature);
      for (const m of set.moves || []) tally(s.moves, dex.moves.get(m)?.name || m);
    }
  }
  const list = [...species].map(([name, s]) => ({name, types: dex.species.get(name)?.types || [], count: s.count, share: teams ? s.count / teams : 0,
    cut: s.cut, averagePlace: s.placed ? Math.round(s.places / s.placed) : null,
    items: top(s.items, 6, s.count), abilities: top(s.abilities, 3, s.count), natures: top(s.natures, 4, s.count), moves: top(s.moves, 10, s.count)}))
    .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1));
  return {event: record.event, scope, megas, live: !!record.live, field: record.field, cut: record.live ? rows.filter(inCut).length : cutSize,
    stages: usageStages(record), teams, unknown, species: list};
}
