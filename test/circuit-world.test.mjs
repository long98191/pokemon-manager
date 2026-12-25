import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_CIRCUIT, validateCircuit} from '../src/circuit/config.mjs';
import {NAMES, generateWorld, advanceWorld, addHuman, addTeamBuilding, worldSummary, skillRating, battlerProfile, displayName, flag} from '../src/circuit/world.mjs';
import {BATTLING_ATTRIBUTES, PERSONALITY_ATTRIBUTES, normalizeBattlerProfile} from '../src/ai/battler-profile.mjs';

const C = DEFAULT_CIRCUIT;
const world = generateWorld(C, {seed: 1});
const nameKey = p => `${p.given}|${p.family}`.toLowerCase();
const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
const corr = (xs, ys) => {
  const mx = mean(xs), my = mean(ys);
  let sxy = 0, sxx = 0, syy = 0;
  xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; syy += (ys[i] - my) ** 2; });
  return sxy / Math.sqrt(sxx * syy);
};

test('name tables cover every nationality, with room for every region', () => {
  const users = {};
  for (const region of Object.values(C.regions)) {
    const total = Object.values(region.nationalities).reduce((a, b) => a + b, 0);
    for (const [code, w] of Object.entries(region.nationalities)) {
      const nat = NAMES.nationalities[code];
      assert.ok(nat, `no name tables for ${code}`);
      const langTotal = Object.values(nat.languages).reduce((a, b) => a + b, 0);
      for (const [lang, lw] of Object.entries(nat.languages)) {
        assert.ok(NAMES.languages[lang], `${code} uses unknown language ${lang}`);
        users[lang] = (users[lang] || 0) + region.pool * (w / total) * (lw / langTotal);
      }
    }
  }
  for (const [lang, t] of Object.entries(NAMES.languages)) {
    for (const list of [t.given.m, t.given.f, t.family]) {
      assert.ok(list.length >= 10, `${lang} list too short`);
      assert.equal(new Set(list).size, list.length, `${lang} has a repeated name`);
    }
    // At least 3 full names per expected player (with players abroad on top).
    const combos = (t.given.m.length + t.given.f.length) * t.family.length;
    assert.ok(combos >= 3 * 1.1 * (users[lang] || 0), `${lang}: ${combos} names for ${Math.round(users[lang])} players`);
  }
});

test('generateWorld fills each region and is the same for the same seed', () => {
  for (const [code, region] of Object.entries(C.regions))
    assert.equal(world.players.filter(p => p.residence === code).length, region.pool, code);
  assert.equal(world.players.length, 17000);
  assert.equal(new Set(world.players.map(p => p.id)).size, world.players.length);
  assert.equal(new Set(world.players.map(nameKey)).size, world.players.length, 'full names are unique');
  assert.equal(JSON.stringify(generateWorld(C, {seed: 1})), JSON.stringify(world));
  const other = generateWorld(C, {seed: 2});
  assert.notDeepEqual(other.players.slice(0, 20).map(nameKey), world.players.slice(0, 20).map(nameKey));
  assert.throws(() => generateWorld(C, {}), /seed/);
  const summary = worldSummary(world, C);
  const abroad = summary.all.abroad / summary.all.players;
  assert.ok(abroad > 0.02 && abroad < 0.04, `abroad share ${abroad}`);
  // Japan's lock checks residence: every JP resident lives in JP, whatever their nationality.
  assert.ok(world.players.some(p => p.residence === 'NA' && p.nationality === 'JP'));
});

test('battling attributes follow the log-normal design (median 6, sigma 0.5)', () => {
  const s = worldSummary(world, C).all.share;
  // Design doc: 10% of values are 3 or lower, half 6 or lower, 90% 11 or lower, 99% 19 or lower.
  assert.ok(s.upTo3 > 0.11 && s.upTo3 < 0.17, `<=3: ${s.upTo3}`);
  assert.ok(s.upTo6 > 0.52 && s.upTo6 < 0.60, `<=6: ${s.upTo6}`);
  assert.ok(s.upTo11 > 0.88 && s.upTo11 < 0.93, `<=11: ${s.upTo11}`);
  assert.ok(s.upTo19 > 0.98 && s.upTo19 < 0.997, `<=19: ${s.upTo19}`);
  const q = worldSummary(world, C);
  assert.ok(q.JP.quantiles.p50 > q.NA.quantiles.p50, 'Japan is a slightly stronger pool');
  // Attributes share talent: any two correlate at about 0.64 on the log scale.
  const ln = k => world.players.map(p => Math.log(p.battling[k]));
  const r = corr(ln('damageCalculation'), ln('prediction'));
  assert.ok(r > 0.55 && r < 0.7, `attribute correlation ${r}`);
  // Personality is style, not strength.
  const talent = world.players.map(p => p.talent);
  for (const k of PERSONALITY_ATTRIBUTES) {
    const v = world.players.map(p => p.personality[k]);
    assert.ok(Math.abs(corr(talent, v)) < 0.05, `${k} tracks talent`);
    assert.ok(Math.min(...v) >= C.players.personality.min && Math.max(...v) <= C.players.personality.max);
  }
});

test('stored ratings are the rounding of the stored talent and aptitude', () => {
  for (const p of world.players.slice(0, 2000)) {
    const shift = C.regions[p.residence].skillShift;
    BATTLING_ATTRIBUTES.forEach((k, i) => assert.equal(p.battling[k], skillRating(C.players.skill, shift, p.talent, p.aptitude[i])));
    const profile = battlerProfile(p);
    assert.deepEqual(normalizeBattlerProfile(profile), profile);
  }
  assert.equal(skillRating(C.players.skill, 0, 0, 0), 6);
  assert.equal(skillRating(C.players.skill, 0, 9, 0), 20);
  assert.equal(skillRating(C.players.skill, 0, -9, 0), 1);
});

test('Team Building: drawn with its own loading on talent, draw and stream, never in battle', () => {
  const tb = {...C.players.skill, loading: C.players.teamBuilding.loading};
  for (const p of world.players.slice(0, 2000)) {
    assert.equal(p.building.teamBuilding, skillRating(tb, C.regions[p.residence].skillShift, p.talent, p.buildAptitude));
    assert.equal(JSON.stringify(battlerProfile(p)).includes('teamBuilding'), false);
  }
  const talent = world.players.map(p => p.talent), v = world.players.map(p => Math.log(p.building.teamBuilding));
  const r = corr(talent, v);
  // At the config's loading (0 since Circuit.9: real events' best players did not bring higher-rated teams).
  assert.ok(Math.abs(r - C.players.teamBuilding.loading) < 0.05, `Team Building tracks talent at ${r}`);
  // Saves made before the attribute get the same rating, and every other draw is unchanged.
  const old = structuredClone(world);
  for (const p of old.players) { delete p.building; delete p.buildAptitude; }
  assert.deepEqual(addTeamBuilding(old, C), world);
  // It drifts between seasons like the battling draws; the human has none.
  const a = generateWorld(C, {seed: 9});
  addHuman(a, C, {name: 'Ash', residence: 'NA'});
  const first = new Map(a.players.map(p => [p.id, p.buildAptitude]));
  advanceWorld(a, C);
  const kept = a.players.filter(p => !p.human && first.has(p.id));
  const rr = corr(kept.map(p => first.get(p.id)), kept.map(p => p.buildAptitude));
  assert.ok(rr > 0.9 && rr < 0.99, `Team Building carry ${rr}`);
  assert.ok(a.players.filter(p => !p.human).every(p => p.building.teamBuilding === skillRating(tb, C.regions[p.residence].skillShift, p.talent, p.buildAptitude)));
  assert.equal(a.players.find(p => p.human).building, undefined);
});

test('stronger players are likelier to grind', () => {
  const share = (ps, tier) => ps.filter(p => p.tier === tier).length / ps.length;
  const ps = world.players;
  assert.ok(Math.abs(share(ps, 'grinder') - 0.05) < 0.01, `grinders ${share(ps, 'grinder')}`);
  assert.ok(Math.abs(share(ps, 'regular') - 0.25) < 0.02, `regulars ${share(ps, 'regular')}`);
  const sorted = [...ps].sort((a, b) => b.talent - a.talent);
  const top = sorted.slice(0, ps.length / 50), bottom = sorted.slice(ps.length / 2);
  assert.ok(share(top, 'grinder') > 0.09, `top 2% grind ${share(top, 'grinder')}`);
  assert.ok(share(bottom, 'grinder') < 0.03, `bottom half grind ${share(bottom, 'grinder')}`);
});

test('names follow nationality: Polish feminine forms, Japanese order on request', () => {
  const polish = NAMES.languages.polish;
  for (const p of world.players.filter(p => p.nationality === 'PL')) {
    const female = polish.given.f.includes(p.given);
    if (/(ski|cki|dzki)$/.test(p.family)) assert.ok(!female, `${p.given} ${p.family}`);
    if (/(ska|cka|dzka)$/.test(p.family)) assert.ok(female, `${p.given} ${p.family}`);
  }
  const jp = world.players.find(p => p.nationality === 'JP');
  assert.equal(displayName(jp), `${jp.given} ${jp.family}`);
  assert.equal(displayName(jp, {familyFirst: true}), `${jp.family} ${jp.given}`);
  const us = world.players.find(p => p.nationality === 'US');
  assert.equal(displayName(us, {familyFirst: true}), `${us.given} ${us.family}`);
  assert.equal(flag('JP'), '\u{1F1EF}\u{1F1F5}');
});

test('advanceWorld retires, drifts and refills, keeping the pool steady', () => {
  const w = generateWorld(C, {seed: 5});
  const twin = generateWorld(C, {seed: 5});
  const seen = new Set(w.players.map(p => p.id));
  const start = w.year;
  for (let season = 0; season < 8; season++) {
    const before = new Map(w.players.map(p => [p.id, p]));
    const {retired, joined} = advanceWorld(w, C);
    advanceWorld(twin, C);
    assert.equal(retired.length, joined.length);
    const rate = retired.length / before.size;
    assert.ok(rate > 0.10 && rate < 0.14, `retired ${rate}`);
    for (const id of joined) { assert.ok(!seen.has(id), 'ids are never reused'); seen.add(id); }
    for (const [code, region] of Object.entries(C.regions))
      assert.equal(w.players.filter(p => p.residence === code).length, region.pool, code);
    assert.equal(new Set(w.players.map(nameKey)).size, w.players.length, 'active names stay unique');
  }
  assert.equal(w.year, start + 8);
  assert.equal(JSON.stringify(w), JSON.stringify(twin), 'seasons replay from the seed');
  assert.equal(w.retired.length, new Set(w.retired.map(r => r.id)).size);
  assert.ok(w.retired.every(r => r.given && r.family && r.retired >= start));
  // Skill drifts, but the pool keeps its shape.
  const z = w.players.map(p => p.talent), mz = mean(z);
  const sd = Math.sqrt(mean(z.map(x => (x - mz) ** 2)));
  assert.ok(Math.abs(mz) < 0.05 && Math.abs(sd - 1) < 0.05, `talent mean ${mz} sd ${sd}`);
  const s = worldSummary(w, C);
  assert.ok(Math.abs(s.all.share.upTo6 - 0.56) < 0.03, `<=6 after 8 seasons: ${s.all.share.upTo6}`);
  assert.ok(Math.abs(s.all.tiers.grinder / s.all.players - 0.05) < 0.01, 'grinder share holds');
  for (const p of w.players.slice(0, 500)) {
    const shift = C.regions[p.residence].skillShift;
    BATTLING_ATTRIBUTES.forEach((k, i) => assert.equal(p.battling[k], skillRating(C.players.skill, shift, p.talent, p.aptitude[i])));
  }
  // Year-to-year, players mostly keep their level: talent correlates at about 0.97.
  const a = generateWorld(C, {seed: 9}), firstYear = new Map(a.players.map(p => [p.id, p.talent]));
  advanceWorld(a, C);
  const kept = a.players.filter(p => firstYear.has(p.id));
  const r = corr(kept.map(p => firstYear.get(p.id)), kept.map(p => p.talent));
  assert.ok(r > 0.95 && r < 0.99, `talent carry ${r}`);
});

test('validateCircuit checks the player settings', () => {
  const bad = change => {
    const c = structuredClone(C);
    change(c);
    return () => validateCircuit(c);
  };
  assert.throws(bad(c => { c.players.skill.loading = 1.5; }), /loading/);
  assert.throws(bad(c => { delete c.regions.EU.pool; }), /pool size/);
  assert.throws(bad(c => { c.regions.LA.nationalities = {}; }), /nationality/);
  assert.throws(bad(c => { c.players.tiers.regular.chance = undefined; }), /remainder/);
  assert.throws(bad(c => { c.players.turnover.retire = 2; }), /turnover/);
});
