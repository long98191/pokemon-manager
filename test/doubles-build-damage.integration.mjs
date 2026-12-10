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
