import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {duel, duelTrace, duelCache, duelGrid, twoAnswers, teamWeather, matchWeather, DUEL_REVISION, WEATHER_IDS} from '../src/teams/duel.mjs';
import {loadDuelLibrary, libraryLookup, openLibrary, packLayers, poolBuilds, buildKey, quantize, DUEL_STEPS} from '../src/teams/duel-library.mjs';
import {teamMatchup, loadTeamMatchupModel, teamMatchupFile} from '../src/teams/team-matchup.mjs';
import {fitMatchup, TEAM_MATCHUP_REVISION} from '../scripts/fit-team-matchup.mjs';
import {calculateMatchup} from '../src/calc/damage-calc.mjs';
import {REGULATIONS, regulationFormat} from '../src/teams/formats.mjs';
import {loadTeamPool, battleSpecies} from '../src/teams/team-pool.mjs';

const S = {
  roseliChomp: {species: 'Garchomp', item: 'Roseli Berry', ability: 'Rough Skin', nature: 'Adamant', evs: {hp: 8, atk: 26, def: 0, spa: 0, spd: 0, spe: 32}, moves: ['Poison Jab', 'Earthquake', 'Rock Slide', 'Dragon Claw']},
  sitrusChomp: {species: 'Garchomp', item: 'Sitrus Berry', ability: 'Rough Skin', nature: 'Adamant', evs: {hp: 32, atk: 15, def: 0, spa: 0, spd: 0, spe: 19}, moves: ['Protect', 'Dragon Claw', 'Earthquake', 'Rock Slide']},
  floette: {species: 'Floette-Eternal', item: 'Floettite', ability: 'Flower Veil', nature: 'Modest', evs: {hp: 16, atk: 0, def: 22, spa: 5, spd: 1, spe: 22}, moves: ['Light of Ruin', 'Moonblast', 'Dazzling Gleam', 'Protect']},
  acroSneasler: {species: 'Sneasler', item: 'White Herb', ability: 'Unburden', nature: 'Jolly', evs: {hp: 24, atk: 11, def: 0, spa: 0, spd: 4, spe: 25}, moves: ['Close Combat', 'Dire Claw', 'Acrobatics', 'Fake Out']},
  sneasler: {species: 'Sneasler', item: 'White Herb', ability: 'Unburden', nature: 'Adamant', evs: {hp: 32, atk: 0, def: 28, spa: 0, spd: 0, spe: 6}, moves: ['Fake Out', 'Dire Claw', 'Close Combat', 'Protect']},
  incineroar: {species: 'Incineroar', item: 'Shuca Berry', ability: 'Intimidate', nature: 'Careful', evs: {hp: 32, atk: 0, def: 14, spa: 0, spd: 20, spe: 0}, moves: ['Fake Out', 'Flare Blitz', 'Parting Shot', 'Protect']},
  dragonite: {species: 'Dragonite', item: 'Dragon Fang', ability: 'Multiscale', nature: 'Jolly', evs: {hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32}, moves: ['Dragon Claw', 'Extreme Speed', 'Low Kick', 'Protect']},
  megaDragonite: {species: 'Dragonite', item: 'Dragoninite', ability: 'Multiscale', nature: 'Modest', evs: {hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32}, moves: ['Draco Meteor', 'Hurricane', 'Thunder', 'Protect']},
  charizard: {species: 'Charizard', item: 'Charizardite Y', ability: 'Blaze', nature: 'Modest', evs: {hp: 32, atk: 0, def: 9, spa: 1, spd: 0, spe: 24}, moves: ['Weather Ball', 'Heat Wave', 'Solar Beam', 'Protect']},
  pelipper: {species: 'Pelipper', item: 'Focus Sash', ability: 'Drizzle', nature: 'Modest', evs: {hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32}, moves: ['Hurricane', 'Weather Ball', 'Tailwind', 'Protect']},
  zoroark: {species: 'Zoroark-Hisui', item: 'Focus Sash', ability: 'Illusion', nature: 'Timid', evs: {hp: 0, atk: 0, def: 2, spa: 32, spd: 1, spe: 31}, moves: ['Bitter Malice', 'Icy Wind', 'Protect', 'Hyper Voice']},
  scarfChomp: {species: 'Garchomp', item: 'Choice Scarf', ability: 'Rough Skin', nature: 'Jolly', evs: {hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32}, moves: ['Dragon Claw', 'Earthquake', 'Rock Slide', 'Stomping Tantrum']},
  basculegion: {species: 'Basculegion', item: 'Focus Sash', ability: 'Adaptability', nature: 'Jolly', evs: {hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32}, moves: ['Liquidation', 'Last Respects', 'Aqua Jet', 'Protect']},
  kingambit: {species: 'Kingambit', item: 'Black Glasses', ability: 'Defiant', nature: 'Adamant', evs: {hp: 30, atk: 32, def: 1, spa: 0, spd: 0, spe: 3}, moves: ['Kowtow Cleave', 'Sucker Punch', 'Iron Head', 'Protect']},
};
const sets = Object.values(S);
const near = (x, y, msg) => assert.ok(Math.abs(x - y) < 1e-9, msg ?? `${x} is not ${y}`);

test('a duel and its reverse add up to 1, in every weather', () => {
  for (const weather of ['', 'Sun', 'Snow']) for (let i = 0; i < sets.length; i += 2) for (let j = 1; j < sets.length; j += 3) {
    const v = duel(sets[i], sets[j], {weather});
    assert.ok(v >= 0 && v <= 1);
    assert.ok(Math.abs(v + duel(sets[j], sets[i], {weather}) - 1) < 1e-9, `${sets[i].species} / ${sets[j].species} ${weather}`);
  }
  assert.equal(duel(S.kingambit, S.kingambit), 0.5);
  assert.throws(() => duel(S.kingambit, S.floette, {weather: 'Snowscape'}), /Unknown weather/);
});

test('Roseli Berry Garchomp counters Mega Floette: it takes Light of Ruin, whose recoil knocks Floette out', () => {
  const roseli = duel(S.roseliChomp, S.floette);
  assert.ok(roseli - duel(S.sitrusChomp, S.floette) > 0.3);
  assert.ok(roseli - duel({...S.roseliChomp, item: 'Sitrus Berry'}, S.floette) > 0.1, 'the berry, not only Poison Jab');
  const last = duelTrace(S.roseliChomp, S.floette).fights[0].events.at(-1);
  assert.equal(last.move, 'Light of Ruin');
  assert.deepEqual(last.hp, [0, 0]);
});

test('Acrobatics Unburden Sneasler beats a standard Sneasler', () => {
  const v = duel(S.acroSneasler, S.sneasler);
  assert.ok(v > 0.7);
  assert.ok(v - duel({...S.acroSneasler, ability: 'Poison Touch'}, S.sneasler) > 0.2, 'Unburden after the herb is gone');
});

test('Focus Sash leaves a full-HP Pokémon at 1 HP once', () => {
  const [first, , third] = duelTrace(S.basculegion, S.kingambit).fights[0].events;
  assert.equal(first.move, 'Sucker Punch');
  near(first.hp[0], 0.01);
  assert.equal(third.hp[0], 0);
  assert.ok(duel(S.basculegion, S.kingambit) > duel({...S.basculegion, item: 'Leftovers'}, S.kingambit) + 0.1);
});

test('Intimidate lowers Attack, except through Clear Amulet', () => {
  const blaze = {...S.incineroar, ability: 'Blaze'};
  assert.ok(duel(S.dragonite, S.incineroar) < duel(S.dragonite, blaze) - 0.05);
  assert.equal(duel({...S.dragonite, item: 'Clear Amulet'}, S.incineroar), duel({...S.dragonite, item: 'Clear Amulet'}, blaze));
});

test('Multiscale halves only the hit taken at full HP', () => {
  const hits = duelTrace(S.incineroar, S.dragonite).fights[0].events.filter(e => e.move === 'Flare Blitz');
  assert.ok(Math.abs(hits[1].damage / hits[0].damage - 2) < 1e-9);
});

test('Draco Meteor lowers its user\'s Special Attack and Icy Wind the target\'s Speed', () => {
  const draco = duelTrace(S.megaDragonite, S.incineroar).fights[0].events.filter(e => e.side === 0);
  assert.equal(draco[0].move, 'Draco Meteor');
  assert.equal(draco[0].stages[0].spa, -2);
  assert.ok(Math.abs(draco[1].damage / draco[0].damage - 0.5) < 1e-9);
  const icy = duelTrace(S.zoroark, S.scarfChomp).fights[0].events;
  assert.equal(icy[0].side, 1, 'Choice Scarf Garchomp moves first');
  assert.equal(icy[1].move, 'Icy Wind');
  assert.equal(icy[1].stages[1].spe, -1);
  assert.equal(icy[2].side, 0, 'and second once slowed');
});

test('weather comes from setter abilities, Megas included; two setters cancel out', () => {
  assert.equal(teamWeather([S.incineroar, S.charizard]), 'Sun');
  assert.equal(matchWeather([S.charizard], [S.incineroar]), 'Sun');
  assert.equal(matchWeather([S.charizard], [S.pelipper]), '');
  assert.equal(matchWeather([S.pelipper], [S.pelipper]), 'Rain');
  assert.ok(duel(S.charizard, S.sitrusChomp, {weather: 'Sun'}) > duel(S.charizard, S.sitrusChomp));
});

test('the calculator\'s brief mode gives the same numbers without the sentences', () => {
  const full = calculateMatchup({sides: [S.roseliChomp, S.floette]}), brief = calculateMatchup({sides: [S.roseliChomp, S.floette], brief: true});
  assert.deepEqual(brief.results.map(r => r.map(m => m.rolls)), full.results.map(r => r.map(m => m.rolls)));
  assert.ok(full.results[0][0].desc && !brief.results[0][0].desc);
});

test('two answers: the mean of each side\'s two best duels against each opposing Pokémon, as a difference', () => {
  assert.equal(twoAnswers([[1, 0], [0, 1]]), 0);
  assert.equal(twoAnswers([[1, 1], [1, 1]]), 1);
  const a = [S.roseliChomp, S.acroSneasler, S.charizard], b = [S.floette, S.sneasler, S.incineroar];
  const ab = twoAnswers(duelGrid(a, b)), ba = twoAnswers(duelGrid(b, a));
  assert.ok(Math.abs(ab + ba) < 1e-9);
  const cache = duelCache();
  const exact = duelGrid(a, b);
  duelGrid(a, b, {lookup: cache}).forEach((row, i) => row.forEach((v, j) => near(v, exact[i][j])));
  near(cache(b[0], a[0], 'Sun'), 1 - duel(a[0], b[0], {weather: 'Sun'}));
  assert.equal(cache({...S.kingambit}, S.kingambit), 0.5);
});

test('stored layers give back every duel in every weather', () => {
  const n = 4, value = (i, j, w) => ((i * 7 + j * 3 + w * 11) % 9) / 8;
  const rows = [0, 1, 2].map(i => ({i, values: WEATHER_IDS.map((_, w) => Uint8Array.from({length: n - i - 1}, (_, k) => quantize(value(i, i + 1 + k, w))))}));
  const lib = openLibrary({format: regulationFormat('M-A'), builds: [0, 1, 2, 3].map(i => ({key: 'b' + i}))}, packLayers(rows, n));
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) WEATHER_IDS.forEach((weather, w) => {
    const want = i === j ? 0.5 : i < j ? quantize(value(i, j, w)) / DUEL_STEPS : 1 - quantize(value(j, i, w)) / DUEL_STEPS;
    assert.equal(lib.value(i, j, weather), want);
  });
  assert.throws(() => openLibrary({builds: [{key: 'a'}, {key: 'b'}]}, new Uint8Array(3)), /rebuild/);
});

test('builds merge cosmetic formes and take the spread their sets use most', () => {
  const vivillon = {species: 'Vivillon', item: 'Focus Sash', ability: 'Compound Eyes', moves: ['Hurricane', 'Sleep Powder', 'Protect', 'Rage Powder']};
  assert.equal(buildKey({...vivillon, species: 'Vivillon-Fancy'}), buildKey(vivillon));
  assert.notEqual(buildKey({...vivillon, moves: ['Hurricane', 'Sleep Powder', 'Protect', 'Tailwind']}), buildKey(vivillon));
  const team = sets => ({sets});
  const a = {...S.kingambit, evs: {...S.kingambit.evs, spe: 0}};
  const {builds, slots} = poolBuilds({teams: [team([S.kingambit, S.floette]), team([a, {...S.floette}]), team([a])]});
  assert.equal(slots, 5);
  assert.deepEqual(builds.map(b => b.count), [3, 2]);
  assert.equal(builds[0].set.evs.spe, 0);
});

// The committed libraries must match the current duels (rebuild them with
// npm run build:duel-library when the duels change, and bump DUEL_REVISION).
for (const regulation of REGULATIONS) {
  test(`the committed ${regulation} duel library is up to date`, () => {
    const formatId = regulationFormat(regulation), lib = loadDuelLibrary(formatId);
    assert.ok(lib, 'no duel library: npm run build:duel-library -- --format ' + formatId);
    assert.equal(lib.duelRevision, DUEL_REVISION);
    assert.equal(lib.format, formatId);
    assert.equal(lib.mostUsed, 1000);
    assert.ok(lib.coverage > 0.6 && lib.coverage < 0.9, String(lib.coverage));
    const pool = loadTeamPool(formatId);
    assert.equal(lib.pool.teams, pool.teams.length, 'the pool was rebuilt: rebuild the library');
    const covered = new Set(lib.builds.map(b => battleSpecies(b.set.species, formatId)));
    assert.ok(pool.teams.every(t => t.sets.every(s => covered.has(battleSpecies(s.species, formatId)))), 'every pool species has a build');
    const top = new Set(lib.builds.slice(0, 1000).map(b => battleSpecies(b.set.species, formatId))), rest = lib.builds.slice(1000).map(b => battleSpecies(b.set.species, formatId));
    assert.ok(rest.every(x => !top.has(x)) && new Set(rest).size === rest.length, 'past the 1,000, one build per species left out');
    let seed = 7;
    const next = k => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % k;
    for (let t = 0; t < 12; t++) {
      const i = next(lib.size), j = next(lib.size), weather = WEATHER_IDS[next(WEATHER_IDS.length)];
      const want = i === j ? 0.5 : duel(lib.builds[i].set, lib.builds[j].set, {weather, formatId});
      assert.ok(Math.abs(lib.value(i, j, weather) - want) <= 0.5 / DUEL_STEPS + 1e-9, `${lib.builds[i].key} / ${lib.builds[j].key} ${weather}`);
    }
    // Pool sets look up their build; others are worked out.
    const lookup = libraryLookup(lib), set = pool.teams[0].sets.find(s => lib.index.has(buildKey(s, formatId)));
    const other = {...S.kingambit, moves: ['Kowtow Cleave', 'Sucker Punch', 'Low Kick', 'Protect'], item: 'Rocky Helmet'};
    const i = lib.index.get(buildKey(set, formatId)), j = lib.index.get(buildKey(pool.teams[1].sets[0], formatId));
    if (j !== undefined) assert.equal(lookup(set, pool.teams[1].sets[0]), lib.value(i, j));
    assert.equal(lookup(set, other), duel(set, other, {formatId}));
  });
}

test('the fitted team matchup model is current, and other regulations use M-A\'s', () => {
  const model = loadTeamMatchupModel();
  assert.equal(model.revision, TEAM_MATCHUP_REVISION);
  assert.equal(model.duelRevision, DUEL_REVISION);
  assert.ok(model.two.eloPerSd > 30 && model.two.eloPerSd < 150);
  assert.ok(model.crossValidatedLogLoss.speciesAndDuel.all < model.crossValidatedLogLoss.species.all);
  assert.equal(loadTeamMatchupModel(regulationFormat('M-D')), model);
  assert.match(String(teamMatchupFile(regulationFormat('M-D'))), /team-matchup-reg-md\.json$/);
  const a = [S.roseliChomp, S.acroSneasler, S.incineroar], b = [S.floette, S.sneasler, S.kingambit];
  const m = teamMatchup(a, b, {lookup: duelCache()});
  assert.equal(m.weather, '');
  assert.equal(Math.sign(m.elo), Math.sign(m.two));
  assert.ok(Math.abs(m.elo - m.two / model.two.sd * model.two.eloPerSd) < 1e-9);
  assert.equal(teamMatchup(a, b, {model: null}).elo, null);
});

test('the matchup fit finds a duel term that decides games', () => {
  let seed = 11;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const rows = [], two = [];
  for (let i = 0; i < 1500; i++) {
    const t = (rand() - 0.5) * 0.4, p = 1 / (1 + Math.exp(-4 * t));
    rows.push({block: 'p' + Math.floor(i / 2), src: 'pool', off: 0, side: i % 2 ? 1 : -1, y: rand() < p ? 1 : 0, a: ['x', 'y'], b: ['y', 'z'], teams: ['A' + i, 'B' + i]});
    two.push(t);
  }
  const fit = fitMatchup(rows, two, {sharedSd: 25, ownSd: 15});
  assert.ok(fit.two.coef > 0.3);
  assert.ok(fit.crossValidatedLogLoss.speciesAndDuel.all < fit.crossValidatedLogLoss.species.all);
  assert.equal(fit.games.pool, 1500);
});

test('the duel library file lists its builds most used first', () => {
  const meta = JSON.parse(readFileSync(new URL('../data/competitive/reg-ma/duel-library.json', import.meta.url), 'utf8'));
  for (let i = 1; i < meta.builds.length; i++) assert.ok(meta.builds[i - 1].count >= meta.builds[i].count);
});
