import test from 'node:test';
import assert from 'node:assert/strict';
import {DEVELOPMENT_FORMAT} from '../src/teams/formats.mjs';
import {championsDex,ChampionsTeams} from '../src/teams/champions-engine.mjs';
import {championsPreset} from '../src/teams/champions-presets.mjs';
import {showdownValidate,showdownBattle} from '../src/showdown.mjs';
import {Generations} from '@smogon/calc';
test('historical Reg M-A and Champions calculator are available',()=>{assert.equal(championsDex.formats.get(DEVELOPMENT_FORMAT).gameType,'doubles');assert.equal(Generations.get(0).num,0);for(const style of ['Balance','Hyper offense','Bulky offense','Stall','Rain','Sun','Trick room','Sand'])assert.equal(ChampionsTeams.unpack(showdownValidate(championsPreset(style),DEVELOPMENT_FORMAT)).length,6);});
const players=()=>({a:{id:'a',name:'A',team:championsPreset('Balance')},b:{id:'b',name:'B',team:championsPreset('Balance')}});
test('random joint choices finish authentic Reg M-A doubles', {timeout:90000},async()=>{const r=await showdownBattle({...players(),formatId:DEVELOPMENT_FORMAT,seed:42,agents:{a:'random',b:'random'},timeoutMs:60000});assert.ok(['a','b',null].includes(r.winner));assert.ok(r.turns>0);assert.ok(r.log.some(l=>l.startsWith('|switch|p1b:')));assert.ok(r.simulationMs>=0);assert.equal(r.aiStats.errors,0);});
test('tactical AI completes authentic doubles with calculator calls', {timeout:90000},async()=>{const r=await showdownBattle({...players(),formatId:DEVELOPMENT_FORMAT,seed:43,agents:{a:'tactical',b:'tactical'},timeoutMs:60000});assert.ok(r.aiStats.damageCalls>0);assert.ok(r.aiStats.damageCalls>r.aiStats.approximateCalls);assert.equal(r.aiStats.errors,0);});
test('manual preview forfeit records opposing winner', {timeout:90000},async()=>{const r=await showdownBattle({...players(),formatId:DEVELOPMENT_FORMAT,seed:44,manualId:'a',onChoice:v=>{assert.equal(v.actions.length,360);return '__forfeit__';},agents:{b:'random'},timeoutMs:60000});assert.equal(r.winner,'b');assert.equal(r.forfeit,true);});

test('all M-A presets contain unique legal items and 66 Stat Points per set',()=>{for(const style of ['Balance','Hyper offense','Bulky offense','Stall','Rain','Sun','Trick room','Sand']){const sets=ChampionsTeams.unpack(showdownValidate(championsPreset(style),DEVELOPMENT_FORMAT));assert.equal(new Set(sets.map(s=>s.item)).size,6);for(const s of sets){assert.equal(Object.values(s.evs).reduce((a,b)=>a+b,0),66);assert.ok(Object.values(s.evs).every(v=>v<=32));assert.ok(!championsDex.species.get(s.species).isNonstandard);assert.ok(!championsDex.items.get(s.item).isNonstandard);assert.ok(!['Clear Amulet','Choice Specs','Life Orb','Damp Rock'].includes(s.item));if(s.species==='Incineroar')assert.ok(!s.moves.includes('Knock Off'));}}});
