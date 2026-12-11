import test from 'node:test';
import assert from 'node:assert/strict';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {publicSheet} from '../src/ai/doubles-knowledge.mjs';
import {estimator} from '../src/ai/doubles-agent.mjs';
import {disclosedInvestment} from '../src/ai/doubles-build-priors.mjs';
import {createDamageReference,compareDistributions} from '../src/ai/doubles-build-damage.mjs';
const sp=(hp,atk,def,spa,spd,spe)=>({hp,atk,def,spa,spd,spe});
const a={species:'Garchomp',nature:'Serious',ability:'Pressure',item:'',moves:['Dragon Claw'],evs:sp(2,32,0,0,0,32)},b={species:'Incineroar',nature:'Serious',ability:'Pressure',item:'',moves:['Splash'],evs:sp(32,2,16,0,10,6)};
const mon=(s,mode)=>({species:s.species,name:s.species,types:dex.species.get(s.species).types,hp:100,boosts:{},sheet:publicSheet([s],mode)[0]});
test('point prior reproduces full-sheet ordinary damage in both directions',()=>{
 const view={field:{conditions:{}},ownSideConditions:{},opponent:{sideConditions:{}}},ref=createDamageReference({estimator,view,sets:[a]}),move=dex.moves.get('Dragon Claw');
 const full=ref.evaluate({a:mon(a,'full'),b:mon(b,'full'),move}),projected=ref.evaluate({a:mon(a,'full'),b:mon(b,'open'),move,defenderPrior:disclosedInvestment(b.evs)});
 assert.ok(compareDistributions(projected,full).wasserstein<1e-10);
 const incoming=createDamageReference({estimator,view,sets:[b]}),f=incoming.evaluate({a:mon(a,'full'),b:mon(b,'full'),move,foe:true}),p=incoming.evaluate({a:mon(a,'open'),b:mon(b,'full'),move,foe:true,attackerPrior:disclosedInvestment(a.evs)});
 assert.ok(compareDistributions(p,f).wasserstein<1e-10);
});

import {createOptimizedDamageReference} from '../src/ai/doubles-build-damage-optimized.mjs';
import {ruleDistribution} from '../src/ai/doubles-build-priors.mjs';
test('lossless optimization matches real calculator across HP and Defense projections',{timeout:60000},()=>{
 const view={field:{conditions:{}},ownSideConditions:{},opponent:{sideConditions:{}}},move=dex.moves.get('Dragon Claw'),prior=ruleDistribution(dex.species.get(b.species)),args={a:mon(a,'full'),b:mon(b,'open'),move,defenderPrior:prior};
 const exact=createDamageReference({estimator,view,sets:[a]}),opt=createOptimizedDamageReference({estimator,dex,view,sets:[a]});
 const x=exact.evaluate(args),y=opt.evaluate(args),error=compareDistributions(y,x,[.25,.5,.75,1]);
 assert.ok(error.wasserstein<1e-9);assert.ok(error.thresholds.every(k=>k.error<1e-9));assert.equal(exact.calculator().fallbacks,0);assert.equal(opt.calculator().fallbacks,0);assert.equal(exact.calculator().calls,1089);assert.equal(opt.calculator().calls,33);
});

import {createFactoredEstimator,canFactorHP} from '../src/ai/doubles-build-damage-optimized.mjs';
import {unconditionalDamage} from '../src/ai/doubles-build-damage.mjs';
test('partial HP factoring and compact keys match previous calculator',{timeout:60000},()=>{
 const view={field:{conditions:{}},ownSideConditions:{},opponent:{sideConditions:{}}},sets=[a],old=estimator(view,sets,3,false),next=createFactoredEstimator({estimator,dex,view,sets,pipeline:true}),move=dex.moves.get('Dragon Claw'),x=mon(a,'full');
 for(const hp of [100,99,75,50,25,1])for(const points of [0,16,32]){
  const y={...mon(b,'full'),hp,sheet:{...mon(b,'full').sheet,sp:sp(points,0,16,0,0,0)}};
  for(const ahp of [100,33]){const attacker={...x,hp:ahp},expected=old.damage(attacker,y,move),actual=next.damage(attacker,y,move);assert.ok(compareDistributions(unconditionalDamage(actual),unconditionalDamage(expected),[hp/100]).wasserstein<1e-9);assert.ok(Math.abs(actual.ko-expected.ko)<1e-9);}
 }
 assert.ok(next.reuse.partialFactored>0);assert.ok(next.reuse.rawCacheHits>0);assert.ok(next.metrics().calls<old.metrics().calls);
 const y={...mon(b,'full'),hp:50};for(const ability of ['Multiscale','Shadow Shield','Tera Shell','Sturdy'])assert.equal(canFactorHP(x,{...y,revealedAbility:ability},move,false,false,{partial:true,dex}),false);
 const cached=estimator(view,sets,3,false,false,{pipeline:true});const p=cached.damage(x,y,move);const q=cached.damage({...x,revealedMoves:['tackle'],moveUses:{tackle:5}},{...y,inferredStats:{hp:900},entryMoves:[]},move);assert.equal(p,q);assert.equal(cached.metrics().hits,1);
});
test('real ordinary variable-hit distributions match reference',{timeout:60000},()=>{
 const view={field:{conditions:{}},ownSideConditions:{},opponent:{sideConditions:{}}},sets=[a],old=estimator(view,sets,3,false),next=estimator(view,sets,3,false,false,{pipeline:true});
 for(const name of ['Bullet Seed','Rock Blast','Icicle Spear'])for(const hp of [100,40])for(const item of ['', 'Loaded Dice']){
  const x={...mon(a,'full'),item},y={...mon(b,'full'),hp},m=dex.moves.get(name),r=old.damage(x,y,m),s=next.damage(x,y,m);assert.ok(compareDistributions(unconditionalDamage(s),unconditionalDamage(r),[hp/100]).wasserstein<1e-9,name);assert.ok(Math.abs(s.ko-r.ko)<1e-9);
 }
 assert.equal(old.metrics().fallbacks,0);assert.equal(next.metrics().fallbacks,0);assert.ok(next.metrics().calcInvocations<old.metrics().calcInvocations);
});

test('mechanical key separates all consumed state inputs',{timeout:60000},()=>{
 const view={field:{conditions:{}},ownSideConditions:{},opponent:{sideConditions:{}}},ref=estimator(view,[a],3,false,false,{pipeline:true}),x=mon(a,'full'),y=mon(b,'full'),m=dex.moves.get('Earthquake'),ctx={conditions:{},spreadTargets:2,sideConditions:[{},{}]};
 const key=(p=x,q=y,field=ctx)=>ref.mechanicalKey(p,q,m,false,false,field),base=key();
 for(const k of [key({...x,boosts:{atk:1}}),key({...x,status:'brn'}),key({...x,hp:33}),key({...x,item:'Life Orb'}),key({...x,revealedAbility:'Blaze'}),key(x,{...y,hp:50}),key(x,y,{...ctx,spreadTargets:1}),key(x,y,{...ctx,helpingHand:1}),key(x,y,{...ctx,weather:'RainDance'}),key(x,y,{...ctx,conditions:{'Grassy Terrain':1}}),key(x,y,{...ctx,sideConditions:[{},{Reflect:1}]}),key({...x,volatiles:{embargo:true}})])assert.notEqual(k,base);
 assert.equal(key({...x,entryMoves:['protect'],moveUses:{protect:1}}, {...y,inferredStats:{hp:900}}),base);
});

import {createCalibratedEstimator} from '../src/ai/doubles-build-damage-calibrated.mjs';
test('real conditional exact damage matches uncompressed joint at partial HP',{timeout:60000},()=>{
 const view={field:{conditions:{}},ownSideConditions:{},opponent:{sideConditions:{}}},priors=new Map([['incineroar',ruleDistribution(dex.species.get('Incineroar'))]]),x=mon(a,'full'),m=dex.moves.get('Dragon Claw');
 for(const hp of [100,43]){
  const y={...mon(b,'open'),hp},make=(mode,pipeline)=>createCalibratedEstimator({estimator,dex,view,sets:[a],priors,mode,pipeline});
  const old=make('exact',false),next=make('conditional-exact',true),r=old.damage(x,y,m),s=next.damage(x,y,m),e=compareDistributions(unconditionalDamage(s),unconditionalDamage(r),[hp/100]);
  assert.equal(next.metrics().competitive.conditionalMixtures,1);assert.ok(e.wasserstein<1e-9);assert.ok(e.thresholds[0].error<1e-9);assert.equal(next.metrics().fallbacks,0);assert.ok(next.metrics().calls<=33);
 }
});
