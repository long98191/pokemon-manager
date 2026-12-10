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
