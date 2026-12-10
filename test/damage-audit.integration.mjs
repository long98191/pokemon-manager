import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtures,runDamageFixture} from '../scripts/damage-audit-fixtures.mjs';
test('production estimator audit captures actual pinned-engine HP and cache reuse',{timeout:30000},async()=>{
 const f=fixtures.find(x=>x.id==='physical-neutral'),r=await runDamageFixture(f,2027);
 assert.equal(r.executed,true);assert.ok(r.beforeHP>r.afterHP);assert.ok(r.maxHP>0);assert.equal(r.statsCheck.engineHP,r.statsCheck.formulaHP);assert.equal(r.cacheStable,true);assert.ok(r.calculator.hits>=1);assert.equal(r.fullEstimate.rolls?.length>0,true);assert.equal(r.full.observed,r.beforeHP-r.afterHP);
 // A mismatch is an audit finding, not a fixture harness failure.
});
