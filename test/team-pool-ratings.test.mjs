import test from 'node:test';
import assert from 'node:assert/strict';
import {fit} from '../scripts/fit-team-pool-ratings.mjs';
import {schedule} from '../scripts/benchmark-team-pool.mjs';
import {battleSpecies} from '../src/teams/team-pool.mjs';
import {teamRating} from '../src/circuit/teams.mjs';
import {rng, hash} from '../src/util.mjs';

const ELO = 400 / Math.LN10;
const SPECIES = ['Garchomp', 'Incineroar', 'Rillaboom', 'Amoonguss', 'Tyranitar', 'Dragonite', 'Kingambit', 'Sneasler', 'Talonflame', 'Gengar',
  'Charizard', 'Venusaur', 'Gyarados', 'Pelipper', 'Archaludon', 'Sinistcha', 'Whimsicott', 'Maushold', 'Floette-Eternal', 'Rotom-Wash',
  'Aerodactyl', 'Corviknight', 'Excadrill', 'Hatterene', 'Torkoal', 'Snorlax', 'Glimmora', 'Starmie', 'Scizor', 'Sylveon'];

test('battleSpecies merges cosmetic formes only', () => {
  assert.equal(battleSpecies('Vivillon-Fancy'), 'vivillon');
  assert.equal(battleSpecies('Sinistcha-Masterpiece'), 'sinistcha');
  assert.equal(battleSpecies('Maushold Four'), battleSpecies('Maushold-Four'));
  assert.equal(battleSpecies('Rotom-Wash'), 'rotomwash');
  assert.equal(battleSpecies('Floette Eternal'), 'floetteeternal');
  assert.throws(() => battleSpecies('Missingno Prime'), /Unknown species/);
});

test('rating games: two games a block, distinct teams, both sides', () => {
  const blocks = schedule({blocks: 50, seed: 1}, 10);
  for (const b of blocks) {
    assert.equal(b.games.length, 2);
    assert.notEqual(b.games[0].teamA, b.games[0].teamB);
    assert.deepEqual(b.games.map(g => g.p1), ['A', 'B']);
    assert.ok(Object.values(b.A.battling).every(v => v === 12) && Object.values(b.B.battling).every(v => v === 12));
  }
  assert.deepEqual(schedule({blocks: 50, seed: 1}, 10), blocks, 'seeded');
});

// Species ratings come back from games played by them.
test('species ratings recover the species strength behind the games', () => {
  const r = rng(hash('team-pool-ratings-test'));
  const normal = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const truth = new Map(SPECIES.map(s => [battleSpecies(s), 30 * normal()]));
  const teams = Array.from({length: 200}, (_, i) => {
    const pickFrom = [...SPECIES], sets = [];
    for (let k = 0; k < 6; k++) sets.push({species: pickFrom.splice(Math.floor(r() * pickFrom.length), 1)[0]});
    return {title: 'T' + i, sets};
  });
  const value = t => t.sets.reduce((s, x) => s + truth.get(battleSpecies(x.species)), 0);
  const pool = [];
  for (let b = 0; b < 1500; b++) {
    const x = teams[Math.floor(r() * teams.length)];
    let y = teams[Math.floor(r() * teams.length)];
    while (y === x) y = teams[Math.floor(r() * teams.length)];
    for (const side of [1, -1]) {
      const p = 1 / (1 + Math.exp(-(value(x) - value(y)) / ELO));
      pool.push({block: 'p' + b, src: 'pool', off: 0, side, y: Number(r() < p),
        a: x.sets.map(s => battleSpecies(s.species)), b: y.sets.map(s => battleSpecies(s.species))});
    }
  }
  const result = fit({pool}, teams, {matchupSd: 0});
  const pearson = (xs, ys) => {
    const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
    let sxy = 0, sxx = 0, syy = 0;
    xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; syy += (ys[i] - my) ** 2; });
    return sxy / Math.sqrt(sxx * syy);
  };
  const ids = [...truth.keys()];
  assert.ok(pearson(ids.map(s => truth.get(s)), ids.map(s => result.species[s].elo)) > 0.85);
  const ratings = {species: result.species, center: result.center};
  const rated = teams.map(t => teamRating(t, ratings));
  assert.ok(pearson(teams.map(value), rated) > 0.9);
  assert.ok(Math.abs(rated.reduce((a, b) => a + b) / rated.length) < 0.5, 'the pool average is 0 (ratings are rounded)');
  // True quality spreads around the ratings by their posterior SD.
  assert.ok(result.pool.posteriorSd > 0 && result.pool.posteriorSd < result.pool.sdRated);
  assert.ok(Math.abs(result.pool.sdTrue - Math.hypot(result.pool.sdRated, result.pool.posteriorSd)) < 0.2);
  assert.ok(result.crossValidatedLogLoss.grid.every(g => g.logLoss < result.crossValidatedLogLoss.sideOnly));
});
