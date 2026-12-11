import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalibratedEstimator,createProjectionStore,refinementBudget} from '../src/ai/doubles-build-damage-calibrated.mjs';
import {disclosedInvestment} from '../src/ai/doubles-build-priors.mjs';
const sp={hp:32,atk:0,def:16,spa:0,spd:18,spe:0},prior=disclosedInvestment(sp),a={species:'A',hp:100,sheet:{species:'A',nature:'Serious'}},b={species:'B',hp:40,sheet:{species:'B',nature:'Serious'}},m={id:'dragonclaw',category:'Physical',basePower:80},dex={species:{get:()=>({baseStats:{hp:80,atk:100,def:80,spa:60,spd:80,spe:100}})},natures:{get:()=>({})}};
test('actual partial HP and nominal accuracy preserved; cache scoped to state',()=>{
 let calls=0;const estimator=()=>({damage:(_a,q)=>{calls++;return {rolls:[.3,.5],weights:[.5,.5],accuracy:.8,maxHP:187};},metrics:()=>({calls,fallbacks:0,hits:0}),failures:[]});
 const ref=createCalibratedEstimator({estimator,dex,view:{field:{}},sets:[],priors:new Map([['b',prior]]),mode:'fixed8',pipeline:false}),x=ref.damage(a,b,m);
 assert.ok(Math.abs(x.damage-.32)<1e-9);assert.ok(Math.abs(x.ko-.4)<1e-9);assert.ok(Math.abs(x.accuracy-.8)<1e-9);assert.equal(x,ref.damage(a,b,m));assert.equal(calls,1);
 assert.ok(Math.abs(ref.damage(a,{...b,hp:60},m).ko)<1e-9);assert.equal(calls,2);
});
test('calibrated refinement uses actual threshold and ignores miss-only uncertainty',()=>{
 const d={rolls:[.03,.09],weights:[.5,.5],accuracy:.8};assert.equal(refinementBudget(d,.065),32);assert.equal(refinementBudget(d,.5),8);assert.equal(refinementBudget(d,.065,{bothHidden:true}),16);assert.equal(refinementBudget({rolls:[.1],weights:[1],accuracy:.5},.1),8);
});
test('projection store caches by prior identity, axes and budget',()=>{const p=createProjectionStore();assert.equal(p.get(prior,['hp','def'],8),p.get(prior,['def','hp'],8));assert.equal(p.metrics.hits,1);assert.equal(p.metrics.misses,1);});

import {opponentSequenceStats,sequenceMaxHP} from '../src/ai/doubles-knowledge.mjs';
import {simulateSequence} from '../src/ai/doubles-alpha62-sequence.mjs';
import {alpha5Config,resolveAlpha6Tuning} from '../src/ai/doubles-tuning.mjs';
const cfg=alpha5Config({battling:{damageCalculation:20,battleKnowledge:20,tacticalCoordination:20,prediction:20},personality:{}},resolveAlpha6Tuning());
test('opponent enrichment separates inferred and disclosed stats and preserves HP denominator',()=>{
 const q=opponentSequenceStats(dex,{...b,max:100},[]);assert.equal(q.stats,undefined);assert.equal(q.inferredMaxHP,q.inferredStats.hp);assert.equal(sequenceMaxHP(q),q.inferredMaxHP);assert.equal(b.inferredStats,undefined);
 const full=opponentSequenceStats(dex,{...b,sheet:{...b.sheet,sp}},[]);assert.equal(full.stats.hp,187);assert.equal(sequenceMaxHP(full),187);
 const raw={...b,stats:{hp:999}};assert.equal(opponentSequenceStats(dex,raw,[]).stats.hp,999);
});
test('sequential mixtures handle enriched active opponents, switch-ins and both directions',()=>{
 const own={...a,hp:100,stats:{hp:155},types:['Normal']},foe=opponentSequenceStats(dex,{...b,hp:100,types:['Normal']},[]),reserve=opponentSequenceStats(dex,{...b,id:'reserve',hp:100,types:['Normal']},[]);
 let projected=0,calls=0;const estimator=()=>({damage:(x,y)=>{calls++;const q=x.sheet?.sp?x:y;if(q.sheet?.sp){assert.equal(q.inferredStats,undefined);assert.equal(q.inferredMaxHP,undefined);projected++;}return {rolls:[.15],accuracy:1,maxHP:155+(y.sheet?.sp?.hp||0)};},metrics:()=>({calls,hits:0,fallbacks:0}),failures:[]});
 const ref=createCalibratedEstimator({estimator,dex,view:{field:{}},sets:[],priors:new Map([['b',prior]]),mode:'fixed8',pipeline:false});
 ref.setPhase('preliminary');ref.damage(own,foe,m);
 ref.setPhase('sequential');const attack=(side,slot,target)=>({side,slot,kind:'attack',move:m.id,targets:[{side:1-side,slot:target}]});
 const run=(events)=>simulateSequence({board:[[own,null],[foe,null]],events,config:cfg,speed:(_p,side)=>side===0?200:100,damage:(x,y,e,side,ctx)=>ref.damage(x,y,m,e.side===1,side===e.side,ctx),field:{conditions:{}},sideConditions:[{},{}]});
 run([attack(0,0,0),attack(1,0,0)]);run([attack(0,0,0),{side:1,slot:0,kind:'switch',replacement:reserve}]);
 ref.setPhase('complete');const x=ref.metrics().competitive;assert.equal(x.phases.sequential.eligible,3);assert.equal(x.phases.sequential.covered,3);assert.equal(x.phases.sequential.coverage,1);assert.equal(x.fallbackReasons['undisclosed-stats'],undefined);assert.ok(projected>0);
});
test('hidden raw stats rejected, known full-sheet requests bypass mixtures',()=>{
 let calls=0;const estimator=()=>({damage:()=>{calls++;return {rolls:[.1],accuracy:1,maxHP:155};},metrics:()=>({calls,hits:0,fallbacks:0}),failures:[]});
 const ref=createCalibratedEstimator({estimator,dex,view:{field:{}},sets:[],priors:new Map([['b',prior]]),mode:'fixed8',pipeline:false});
 ref.setPhase('sequential');ref.damage(a,{...b,stats:{hp:999}},m);ref.damage(a,{...b,sheet:{...b.sheet,sp}},m);
 const x=ref.metrics().competitive;assert.equal(x.fallbackReasons['undisclosed-stats'],1);assert.equal(x.fallbackReasons.known,1);assert.equal(x.eligible,0);assert.equal(x.mixtures,0);
});
