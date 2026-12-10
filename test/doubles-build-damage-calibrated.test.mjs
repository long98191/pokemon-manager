import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalibratedEstimator,createProjectionStore,refinementBudget} from '../src/ai/doubles-build-damage-calibrated.mjs';
import {disclosedInvestment} from '../src/ai/doubles-build-priors.mjs';
const sp={hp:32,atk:0,def:16,spa:0,spd:18,spe:0},prior=disclosedInvestment(sp),a={species:'A',hp:100,sheet:{species:'A',nature:'Serious'}},b={species:'B',hp:40,sheet:{species:'B',nature:'Serious'}},m={id:'dragonclaw',category:'Physical',basePower:80},dex={species:{get:()=>({baseStats:{hp:80,atk:100,def:80,spa:60,spd:80,spe:100}})},natures:{get:()=>({})}};
test('actual partial HP and nominal accuracy preserved; cache scoped to state',()=>{
 let calls=0;const estimator=()=>({damage:(_a,q)=>{calls++;return {rolls:[.3,.5],weights:[.5,.5],accuracy:.8,maxHP:187};},metrics:()=>({calls,fallbacks:0,hits:0}),failures:[]});
 const ref=createCalibratedEstimator({estimator,dex,view:{field:{}},sets:[],priors:new Map([['b',prior]]),mode:'fixed8'}),x=ref.damage(a,b,m);
 assert.ok(Math.abs(x.damage-.32)<1e-9);assert.ok(Math.abs(x.ko-.4)<1e-9);assert.ok(Math.abs(x.accuracy-.8)<1e-9);assert.equal(x,ref.damage(a,b,m));assert.equal(calls,1);
 assert.ok(Math.abs(ref.damage(a,{...b,hp:60},m).ko)<1e-9);assert.equal(calls,2);
});
test('calibrated refinement uses actual threshold and ignores miss-only uncertainty',()=>{
 const d={rolls:[.03,.09],weights:[.5,.5],accuracy:.8};assert.equal(refinementBudget(d,.065),32);assert.equal(refinementBudget(d,.5),8);assert.equal(refinementBudget(d,.065,{bothHidden:true}),16);assert.equal(refinementBudget({rolls:[.1],weights:[1],accuracy:.5},.1),8);
});
test('projection store caches by prior identity, axes and budget',()=>{const p=createProjectionStore();assert.equal(p.get(prior,['hp','def'],8),p.get(prior,['def','hp'],8));assert.equal(p.metrics.hits,1);assert.equal(p.metrics.misses,1);});
