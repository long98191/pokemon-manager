import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

// The page imports these through the server's routes (server.mjs).
const ROUTES = {'battle-commentary.js': 'commentary.mjs', 'turn-playback.js': 'turn-playback.mjs', 'game-recap.js': 'game-recap.mjs'};
registerHooks({resolve(specifier, context, next) {
  const name = specifier.replace(/^\.\//, '');
  if (ROUTES[name] && context.parentURL?.endsWith('/public/doubles-ui.js')) return next(new URL('../src/battle/' + ROUTES[name], import.meta.url).href, context);
  return next(specifier, context);
}});
const {renderDoubles} = await import('../public/doubles-ui.js');

// Issue 87: the open team sheet shows natures (publicSheet), so the team
// preview lists the opponent's.
test('the team preview shows the natures on the opponent\'s open team sheet', () => {
  const sheet = {species: 'Garchomp', moveNames: ['Earthquake'], itemName: 'Life Orb', abilityName: 'Rough Skin', nature: 'Jolly'};
  const v = {token: 't1', phase: 'preview', turn: 0, sheetMode: 'open', actions: [], own: [{species: 'Staraptor', types: ['Normal', 'Flying'], hp: 100, itemName: 'Choice Scarf'}],
    ownDetails: [{ability: 'Intimidate', moves: []}], moveTypes: {Earthquake: 'Ground'},
    opponent: {pokemon: [{species: 'Garchomp', types: ['Dragon', 'Ground'], hp: 100, sheet, revealedMoves: [], boosts: {}, volatiles: {}}]}};
  const html = renderDoubles(v);
  assert.match(html, /Life Orb · Rough Skin · Jolly nature/);
});
