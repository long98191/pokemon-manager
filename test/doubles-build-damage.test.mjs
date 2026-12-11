import test from 'node:test';
import assert from 'node:assert/strict';
import {STAT_KEYS,legalInvestment,ruleDistribution,disclosedInvestment} from '../src/ai/doubles-build-priors.mjs';
import {conditionedMarginals,reconcileSpeed} from '../src/ai/doubles-build-conditioning.mjs';
import {projectInvestment,createDamageReference,unconditionalDamage,compareDistributions,koAt,damageDependencies} from '../src/ai/doubles-build-damage.mjs';
const sp=(hp,atk,def,spa,spd,spe)=>({hp,atk,def,spa,spd,spe}),a=sp(2,32,0,0,0,32),b=sp(32,0,16,0,18,0),near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,JSON.stringify({x,y}));
const base={baseStats:sp(80,100,80,60,80,100)};
test('exact projections reproduce marginals including speed-conditioned background',()=>{
 const d=ruleDistribution(base),r=reconcileSpeed(d,Array.from({length:33},(_,i)=>(i+1)/561));
 for(const x of [d,r])for(const axes of [[],['atk'],['hp','def'],['hp','spe'],['hp','def','spe']]){
  const p=projectInvestment(x,axes);near(p.mass,1);near(p.backgroundMass,x.background);assert.ok(p.rows.every(y=>legalInvestment(y.sp)));for(const k of axes){const m=Array(33).fill(0);for(const y of p.rows)m[y.sp[k]]+=y.probability;for(const [i,v] of conditionedMarginals(x)[k].entries())near(m[i],v);}
 }
});
test('exact grouping merges identical axes and keeps correlations',()=>{const d={explicit:[{sp:a,probability:.5},{sp:b,probability:.5}],background:0};assert.equal(projectInvestment(d,['hp','def']).rows.length,2);assert.equal(projectInvestment(d,[]).rows.length,1);assert.equal(projectInvestment(disclosedInvestment(a),['atk']).rows[0].sp.atk,32);});
test('weighted misses and proper scores',()=>{const d=unconditionalDamage({rolls:[.4,.6],weights:[.25,.75],accuracy:.8});near(koAt(d,.5),.6);const r=compareDistributions(d,d,[.5]);near(r.excessCRPS,0);near(r.wasserstein,0);near(r.thresholds[0].brier,.24);});
test('dependency classification is conservative',()=>{const p={sheet:{ability:'pressure'}};assert.deepEqual(damageDependencies({id:'bodypress',category:'Physical'},p,p),{attacker:['def'],defender:['hp','def']});assert.deepEqual(damageDependencies({id:'foulplay',category:'Physical'},p,p).defender,['hp','atk','def']);assert.equal(damageDependencies({id:'unknown',category:'Physical'},p,p),null);});
test('combined hits use same defender hypothesis and per-build normalization',()=>{
 const d={explicit:[{sp:a,probability:.5},{sp:b,probability:.5}],background:0},att={species:'A',hp:100,sheet:{nature:'Serious'}},target={species:'B',hp:100,sheet:{nature:'Serious'}},move={id:'dragonclaw',category:'Physical',basePower:80};
 const estimator=()=>({damage:(_a,q)=>({rolls:[q.sheet.sp.def===0?.6:.2],accuracy:1}),metrics:()=>({}),failures:[]});
 const ref=createDamageReference({estimator,view:{field:{}}}),r=ref.combined({a:att,second:att,b:target,move,secondMove:move,defenderPrior:d});
 near(koAt(r,1),.5);assert.deepEqual(r.rolls,[.4,1.2]);assert.throws(()=>ref.evaluate({a:att,b:{...target,stats:{}},move,defenderPrior:d}),/Hidden/);
});

import {smoothInvestment} from '../src/ai/doubles-build-conditioning.mjs';
test('precomputed background projection is exactly equal to original summation',()=>{
 const d=reconcileSpeed(smoothInvestment(ruleDistribution({baseStats:{hp:80,atk:100,def:80,spa:60,spd:80,spe:100}})),Array.from({length:33},(_,i)=>(i+1)/561));
 for(const axes of [[],['atk'],['hp','def'],['hp','def','spd'],['hp','atk','spe']])assert.deepEqual(projectInvestment(d,axes),projectInvestment(d,axes,{optimized:false}));
});
