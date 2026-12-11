import test from 'node:test';
import assert from 'node:assert/strict';
import {STAT_KEYS,legalInvestment,ruleDistribution,buildJointPriorDatabase,jointProbability,marginal} from '../src/ai/doubles-build-priors.mjs';
import {neighbours,smoothInvestment,conditionedMarginals,conditionedProbability,reconcileSpeed,sampleConditioned,buildFeatures,createBuildConditioningModel} from '../src/ai/doubles-build-conditioning.mjs';
const sp=(hp,atk,def,spa,spd,spe)=>({hp,atk,def,spa,spd,spe}),a=sp(2,32,0,0,0,32),b=sp(32,0,16,0,18,0),near=(x,y)=>assert.ok(Math.abs(x-y)<1e-9,JSON.stringify({x,y}));
const base={exists:true,name:'Testmon',id:'testmon',baseSpecies:'Testmon',baseStats:sp(80,100,80,60,80,100)},other={...base,name:'Othermon',id:'othermon',baseSpecies:'Othermon'};
const dex={species:{get:s=>String(s).toLowerCase()==='othermon'?other:base},natures:{get:n=>({exists:true,plus:n==='impish'?'def':'atk',minus:'spa'})},items:{get:()=>({})},moves:{get:m=>({category:m==='bodypress'||m==='foulplay'||m==='tackle'?'Physical':'Status'})}};
test('legal neighbourhood conserves budget including slack and has normalized mass',()=>{for(const seed of [a,b,sp(0,0,0,0,0,0),sp(32,32,0,0,0,0)])for(const width of [2,4,8]){const rows=neighbours(seed,width);near(rows.reduce((n,r)=>n+r.probability,0),1);assert.ok(rows.every(r=>legalInvestment(r.sp)));assert.equal(new Set(rows.map(r=>JSON.stringify(r.sp))).size,rows.length);}});
test('smoothing preserves global mass and improves nearby support without mutating baseline',()=>{const d=ruleDistribution(base),copy=JSON.stringify(d),s=smoothInvestment(d),x=sp(2,31,1,0,0,32);assert.ok(conditionedProbability(s,x)>jointProbability(d,x));assert.equal(JSON.stringify(d),copy);for(const k of STAT_KEYS)near(conditionedMarginals(s)[k].reduce((n,x)=>n+x,0),1);assert.ok(s.background>=.02-1e-9);});
test('baseline adapter reproduces joint-v1 marginals and probabilities',()=>{const d=ruleDistribution(base);near(conditionedProbability(d,a),jointProbability(d,a));for(const k of STAT_KEYS)for(const [i,p] of marginal(d,k).entries())near(conditionedMarginals(d)[k][i],p);});
test('speed reconciliation preserves exact conditional joint ratios including background',()=>{const d=smoothInvestment(ruleDistribution(base)),p=Array.from({length:33},(_,i)=>(i+1)/561),r=reconcileSpeed(d,p);for(const [i,x] of conditionedMarginals(r).spe.entries())near(x,p[i]);const x=sp(1,2,3,4,5,6),y=sp(2,3,4,5,6,6);near(conditionedProbability(r,x)/conditionedProbability(r,y),conditionedProbability(d,x)/conditionedProbability(d,y));for(const k of STAT_KEYS)near(conditionedMarginals(r)[k].reduce((n,x)=>n+x,0),1);let seed=42;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);for(let i=0;i<200;i++)assert.ok(legalInvestment(sampleConditioned(r,rng)));});
test('nonstandard attacks are not ordinary Attack signals',()=>{const f=buildFeatures(dex,{species:'Testmon',nature:'Impish',moves:['Body Press','Foul Play','Fake Out','Protect']});assert.equal(f.atk,0);assert.equal(f.def,1);assert.equal(f.independent,1);});
test('conditioning uses public features only, masks same species and is deterministic',()=>{
 const set=(species,evs)=>({species,nature:'Impish',item:'Sitrus Berry',ability:'Pressure',moves:['Tackle','Protect','Recover','Fake Out'],evs});
 const s=set('Testmon',a),t=set('Othermon',b),archive={pokemon:[{rank:1,name:'Testmon',listedMassPct:50,spreads:[{sp:a,usagePct:50}]}]},ladder={metadata:{mappings:[{rank:1,name:'Testmon',targets:['testmon']}],excluded:[]}};
 const db=buildJointPriorDatabase({dex,teams:[{sets:[s,t]}],legalSpecies:[base,other],archive,ladder}),model=createBuildConditioningModel({dex,database:db});
 const input={...s,evs:undefined},r=model.infer(input,{roster:[input]});assert.equal(r,model.infer({...input,evs:b,stats:{hp:999}},{roster:[{...input,evs:b}]}));assert.equal(r.models['joint-v1'],db.profiles.testmon.distributions.ladder);
 const masked=model.infer(input,{roster:[input],maskSpecies:true});assert.equal(masked.rawObserved.size,0);assert.ok(!masked.transferSpecies.includes('testmon'));assert.ok(masked.transferSpecies.includes('othermon'));
 for(const d of Object.values(r.models))for(const k of STAT_KEYS)near(conditionedMarginals(d)[k].reduce((n,x)=>n+x,0),1);
});

test('lazy conditioning is exactly equivalent to eager, and speed updates reuse context',()=>{
 const set=(species,evs)=>({species,nature:'Impish',item:'Sitrus Berry',ability:'Pressure',moves:['Tackle','Protect'],evs});
 const s=set('Testmon',a),otherSet=set('Othermon',b),archive={pokemon:[{rank:1,name:'Testmon',listedMassPct:50,spreads:[{sp:a,usagePct:50}]}]},ladder={metadata:{mappings:[{rank:1,name:'Testmon',targets:['testmon']}],excluded:[]}};
 const db=buildJointPriorDatabase({dex,teams:[{sets:[s,otherSet]}],legalSpecies:[base,other],archive,ladder}),eager=createBuildConditioningModel({dex,database:db,optimized:false}),lazy=createBuildConditioningModel({dex,database:db}),speed=Array(33).fill(1/33),input={...s,evs:undefined},options={roster:[input],speed};
 const x=lazy.infer(input,options),y=eager.infer(input,options);assert.equal(lazy.metrics.smoothingCalls,0);
 assert.deepEqual(x.models['speed-reconciled'],y.models['speed-reconciled']);assert.equal(lazy.metrics.smoothingCalls,1);assert.equal(lazy.metrics.conditioningCalls,1);
 const speed2=Array.from({length:33},(_,i)=>(i+1)/561),z=lazy.infer(input,{...options,speed:speed2});assert.equal(z.models.context,x.models.context);assert.deepEqual(z.models['speed-reconciled'],eager.infer(input,{...options,speed:speed2}).models['speed-reconciled']);assert.equal(lazy.metrics.smoothingCalls,1);assert.equal(lazy.metrics.contextHits,1);
 assert.deepEqual(JSON.parse(JSON.stringify(x.models)),JSON.parse(JSON.stringify(y.models)));assert.equal(lazy.metrics.smoothingCalls,4);
 for(const maskSpecies of [true,false])assert.deepEqual(JSON.parse(JSON.stringify(lazy.infer(input,{...options,maskSpecies}).models)),JSON.parse(JSON.stringify(eager.infer(input,{...options,maskSpecies}).models)));
});
import {mirrorSet} from '../src/ai/doubles-knowledge.mjs';
test('mirror indexing preserves first match, wildcard nature and mutable roster changes',()=>{
 const sets=[{species:'Testmon',item:'Sitrus Berry',ability:'Pressure',nature:'Jolly',moves:['Protect','Tackle']},{species:'Testmon',item:'Sitrus Berry',ability:'Pressure',nature:'Adamant',moves:['Tackle','Protect']}],sheet={species:'Testmon',item:'sitrusberry',ability:'pressure',moves:['tackle','protect']},p={sheet};
 assert.equal(mirrorSet(p,null,sets),sets[0]);sheet.nature='Adamant';assert.equal(mirrorSet(p,null,sets),sets[1]);sets[1].moves[0]='Splash';assert.equal(mirrorSet(p,null,sets),null);delete sheet.nature;assert.equal(mirrorSet(p,null,sets),sets[0]);sets.reverse();assert.equal(mirrorSet(p,null,sets),sets[1]);
});

test('lazy target speed is snapshotted before caller mutation',()=>{
 const s={species:'Testmon',nature:'Impish',item:'Sitrus Berry',ability:'Pressure',moves:['Tackle'],evs:a},archive={pokemon:[{rank:1,name:'Testmon',listedMassPct:50,spreads:[{sp:a,usagePct:50}]}]},ladder={metadata:{mappings:[{rank:1,name:'Testmon',targets:['testmon']}],excluded:[]}};
 const db=buildJointPriorDatabase({dex,teams:[{sets:[s]}],legalSpecies:[base],archive,ladder}),model=createBuildConditioningModel({dex,database:db}),speed=Array(33).fill(1/33),r=model.infer(s,{speed});speed[0]=0;for(const x of conditionedMarginals(r.models['speed-reconciled']).spe)near(x,1/33);
});

test('incomplete public sheet without moves cannot produce a mirror hypothesis',()=>{assert.equal(mirrorSet({sheet:{species:'Testmon',nature:'Impish'}},null,[]),null);assert.equal(mirrorSet({sheet:{species:'Testmon',nature:'Impish'}},null,[{species:'Testmon',nature:'Impish',moves:[]}]),null);});
