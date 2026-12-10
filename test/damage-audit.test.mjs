import test from 'node:test';
import assert from 'node:assert/strict';
import {compareDamage,summarizeDamage} from '../scripts/damage-audit-core.mjs';
test('integer HP roll membership and conditional KO distinguish accuracy',()=>{
 const x=compareDamage({estimate:{rolls:[.4,.5,.6],accuracy:.8},maxHP:100,beforeHP:50,afterHP:0});
 assert.deepEqual(x.distinctRolls,[40,50]);assert.equal(x.conditionalKO,2/3);assert.equal(x.koProbability,2/3*.8);assert.equal(x.exactRoll,true);
});
test('within range does not imply exact discrete roll membership',()=>{
 const x=compareDamage({estimate:{rolls:[.4,.6]},maxHP:100,beforeHP:100,afterHP:50});
 assert.equal(x.withinRange,true);assert.equal(x.exactRoll,false);assert.equal(x.distance,10);
});
test('fallback and excluded outcomes cannot masquerade as verified rolls',()=>{
 const base={maxHP:100,beforeHP:100,afterHP:50};
 const a=compareDamage({...base,estimate:{damage:.5}}),b=compareDamage({...base,estimate:{rolls:[.5]},eligible:false});
 const s=summarizeDamage([a,b]);assert.equal(s.unavailable,1);assert.equal(s.excluded,1);assert.equal(s.available,0);assert.equal(s.meanNearestRollErrorHP,null);
});
test('invalid observations rejected',()=>assert.throws(()=>compareDamage({maxHP:100,beforeHP:40,afterHP:50})));

import {combineHits,hitCountBranches,moveOverrides} from '../src/ai/damage-distribution.mjs';
import {hitOutcome} from '../src/ai/doubles-alpha62-sequence.mjs';
test('independent two-hit rolls convolve with multiplicity',()=>{assert.deepEqual(combineHits([[10,20],[10,20]]),[{damage:20,weight:.25},{damage:30,weight:.5},{damage:40,weight:.25}]);});
test('weighted KO and mean are preserved in action evaluation',()=>{const r=hitOutcome({rolls:[.2,.4],weights:[.75,.25],accuracy:.8},.3,1);assert.ok(Math.abs(r.damage-.18)<1e-9);assert.ok(Math.abs(r.ko-.2)<1e-9);});
test('variable and multiaccuracy branches sum to one',()=>{for(const x of [hitCountBranches({multihit:[2,5]},'','',.9),hitCountBranches({multihit:3,multiaccuracy:true},'','',.9)])assert.ok(Math.abs(x.reduce((n,r)=>n+r.weight,0)-1)<1e-9);assert.deepEqual(hitCountBranches({multihit:[2,5]},'Skill Link','',1),[{hits:5,weight:1}]);});
test('Dex flags are supplied for unsupported moves and single-target spread retains doubles field',()=>{const g={moves:{get:()=>undefined}},m={id:'dualchop',target:'allAdjacentFoes',flags:{contact:1},multihit:2,basePower:40,type:'Dragon',category:'Physical'};const r=moveOverrides(g,m,{spreadTargets:1});assert.equal(r.flags.contact,1);assert.equal(r.multihit,2);assert.equal(r.target,'any');});
