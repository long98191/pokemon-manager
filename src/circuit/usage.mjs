// Pokémon usage at one event, from its record (archive.mjs): which species
// the field brought and, for each, the items, abilities, natures and moves on
// its sets, with how many of those teams made the top cut.
//
//   usageStats(record, poolTeams, dex, {scope: 'all' | 'cut'})
//
// Shares are of the teams counted. A team the record cannot match (an older
// pool) is left out and counted in `unknown`.
import {recordRows} from './archive.mjs';

const tally = (map, key) => { if (key) map.set(key, (map.get(key) || 0) + 1); };
const top = (map, n, total) => [...map].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n)
  .map(([name, count]) => ({name, count, share: count / total}));

// teamSets(text) -> sets, for the human's own team (Showdown export text).
export function usageStats(record, poolTeams, dex, {scope = 'all', teamSets = () => []} = {}) {
  const cut = record.bracket?.size || record.format?.cut?.size || 0;
  const rows = recordRows(record);
  const counted = scope === 'cut' ? rows.filter(r => r.place <= cut) : rows;
  const samePool = record.pool == null || record.pool === poolTeams?.length;
  const species = new Map();
  let teams = 0, unknown = 0;
  for (const r of counted) {
    const sets = r.team === -1 ? teamSets(record.humanTeam?.text || '')
      : samePool && r.team != null ? poolTeams[r.team]?.sets : null;
    if (!sets?.length) { unknown++; continue; }
    teams++;
    const inCut = cut && r.place <= cut;
    for (const set of sets) {
      const name = dex.species.get(set.species)?.name || set.species;
      if (!species.has(name)) species.set(name, {count: 0, cut: 0, places: 0, items: new Map(), abilities: new Map(), natures: new Map(), moves: new Map()});
      const s = species.get(name);
      s.count++;
      if (inCut) s.cut++;
      s.places += r.place;
      tally(s.items, set.item);
      tally(s.abilities, set.ability);
      tally(s.natures, set.nature);
      for (const m of set.moves || []) tally(s.moves, dex.moves.get(m)?.name || m);
    }
  }
  const list = [...species].map(([name, s]) => ({name, types: dex.species.get(name)?.types || [], count: s.count, share: teams ? s.count / teams : 0,
    cut: s.cut, averagePlace: Math.round(s.places / s.count),
    items: top(s.items, 6, s.count), abilities: top(s.abilities, 3, s.count), natures: top(s.natures, 4, s.count), moves: top(s.moves, 10, s.count)}))
    .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1));
  return {event: record.event, scope, field: record.field, cut, teams, unknown, species: list};
}
