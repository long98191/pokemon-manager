// The end-of-game recap: what each Pokémon did over a game, from the public
// battle log (a replay's spectator log, HP as a share of 100).
//
//   gameRecap(log) -> {mons: [{id, side, name, species, dealt, received,
//     dealtTo: {id: hp}, receivedFrom: {source: hp}, boosts, boostsTo: {id: stages},
//     boostStats: {stat: stages}, drops, dropsTo: {id: stages}, dropStats}],
//     other: {received}}
//
// Damage is HP lost, in % of the target's max HP (100 = one full Pokémon).
// A move's damage counts for the Pokémon that used it; damage an ability or
// item deals counts for its holder ("[of]"); recoil, Life Orb and confusion
// count against the Pokémon itself (source "self"); weather, status, hazards
// and the rest have source "other". Boosts count stat stages a Pokémon gave
// itself or its partner; drops count stages it took from opponents (by a
// move, or an ability such as Intimidate). Stages a Pokémon's own move costs
// it (Close Combat) are neither.

const SELF_SOURCES = /^(Recoil|item: Life Orb|confusion|Struggle|Mind Blown|Steel Beam|highjumpkick|jumpkick|Chloroblast)$/i;

export function gameRecap(log) {
  const mons = new Map();
  const hp = new Map();
  const nameOf = ident => String(ident || '').replace(/^(p[1-4])[a-d]?: /, '$1: ');
  const mon = ident => {
    const id = nameOf(ident);
    if (!mons.has(id)) {
      mons.set(id, {id, side: id.slice(0, 2), name: id.slice(4), species: id.slice(4), dealt: 0, received: 0, dealtTo: {}, receivedFrom: {},
        boosts: 0, boostsTo: {}, boostStats: {}, drops: 0, dropsTo: {}, dropStats: {}});
    }
    return mons.get(id);
  };
  const other = {received: 0};
  const add = (o, k, v) => { o[k] = (o[k] || 0) + v; };
  const percent = text => {
    const [raw, st] = String(text || '').split(' ');
    if (st === 'fnt' || raw === '0') return 0;
    // At exactly 20% and 50% the simulator adds a colour letter ("20/100r").
    const m = /^(\d+)\/(\d+)[gyr]?$/.exec(raw);
    return m && +m[2] > 0 ? 100 * m[1] / m[2] : null;
  };
  let actor = null;
  for (const line of log || []) {
    if (!line?.startsWith('|')) continue;
    const [, tag, a, b, c, ...rest] = line.split('|');
    const tags = [b, c, ...rest].filter(Boolean);
    const from = tags.find(t => t.startsWith('[from]'))?.slice(7).trim() || '';
    const of = tags.find(t => t.startsWith('[of]'))?.slice(5).trim() || '';
    switch (tag) {
      case 'turn': case 'upkeep': actor = null; break;
      case 'switch': case 'drag': case 'replace': {
        const m = mon(a);
        m.species = String(b || '').split(',')[0] || m.species;
        hp.set(m.id, percent(c) ?? 100);
        if (tag !== 'replace') actor = null;
        break;
      }
      case 'detailschange': mon(a).species = String(b || '').split(',')[0] || mon(a).species; break;
      case 'move': actor = mon(a).id; break;
      case '-ability': actor = mon(a).id; break;
      case '-heal': case '-sethp': { const m = mon(a), v = percent(b); if (v != null) hp.set(m.id, v); break; }
      case '-damage': {
        const m = mon(a), next = percent(b);
        if (next == null) break;
        const lost = Math.max(0, (hp.get(m.id) ?? 100) - next);
        hp.set(m.id, next);
        if (!lost) break;
        let src;
        if (!from) src = actor && actor !== m.id ? actor : actor === m.id ? 'self' : 'other';
        else if (SELF_SOURCES.test(from)) src = 'self';
        else if (of && /^(ability|item): /.test(from)) src = nameOf(of) === m.id ? 'self' : mon(of).id;
        else src = 'other';
        m.received += lost;
        add(m.receivedFrom, src, lost);
        if (src === 'other') other.received += lost;
        else if (src !== 'self') { const s = mons.get(src); s.dealt += lost; add(s.dealtTo, m.id, lost); }
        break;
      }
      case '-boost': case '-unboost': {
        const m = mon(a), n = Number(c) || 0;
        if (!n) break;
        // Who caused it: an ability or item's holder, else the Pokémon acting.
        let src = from ? (of ? mon(of).id : m.id) : actor;
        if (!src) break;
        const s = mons.get(src);
        if (tag === '-boost' && s.side === m.side) { s.boosts += n; add(s.boostsTo, m.id, n); add(s.boostStats, b, n); }
        if (tag === '-unboost' && s.side !== m.side) { s.drops += n; add(s.dropsTo, m.id, n); add(s.dropStats, b, n); }
        break;
      }
      default:
    }
  }
  return {mons: [...mons.values()], other};
}
