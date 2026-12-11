import test from 'node:test';
import assert from 'node:assert/strict';
import {STAT_KEYS,LEGAL_VECTOR_COUNT,UNIFORM_STAT_MARGINAL,legalInvestment,jointProbability,marginal,sampleInvestment,ruleDistribution,buildJointPriorDatabase,disclosedInvestment,projectStats} from '../src/ai/doubles-build-priors.mjs';
const sp=(hp,atk,def,spa,spd,spe)=>({hp,atk,def,spa,spd,spe}),base={exists:true,name:'Testmon',id:'testmon',baseStats:sp(80,100,80,60,80,100)},nature={exists:true,plus:'atk',minus:'spa'},dex={species:{get:()=>base},natures:{get:()=>nature}};
const a=sp(2,32,0,0,0,32),b=sp(32,0,16,0,18,0),unusual=sp(1,2,3,4,5,6);
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-9,JSON.stringify({x,y}));
test('legal investment includes unspent points; rejects overflow and absent coordinates',()=>{assert.ok(legalInvestment(a));assert.ok(legalInvestment(unusual));assert.ok(!legalInvestment(sp(32,32,32,0,0,0)));assert.ok(!legalInvestment({hp:0}));assert.ok(!legalInvestment(sp(33,0,0,0,0,0)));});
test('implicit legal uniform distribution has exact combinatorial count and normalized marginals',()=>{
 // Inclusion-exclusion: total weak compositions with slack; subtract >=33
 // in one coordinate and add intersections of two (sum=66).
 const choose=(n,k)=>{let x=1;for(let i=1;i<=k;i++)x=x*(n-i+1)/i;return Math.round(x);};
 assert.equal(LEGAL_VECTOR_COUNT,choose(72,6)-6*choose(39,6)+15);near(UNIFORM_STAT_MARGINAL.reduce((n,x)=>n+x,0),1);
});
test('rule distribution preserves joint legality, positive unusual support and deterministic samples',()=>{
 const d=ruleDistribution(base);near(d.background,.1);assert.ok(jointProbability(d,unusual)>0);assert.equal(jointProbability(d,sp(32,32,32,0,0,0)),0);
 for(const k of STAT_KEYS)near(marginal(d,k).reduce((n,x)=>n+x,0),1);
 let x=12;const rng=()=>((x=(Math.imul(x,1664525)+1013904223)>>>0)/2**32);for(let i=0;i<500;i++)assert.ok(legalInvestment(sampleInvestment(d,rng)));
 assert.deepEqual(sampleInvestment(d,()=>.999999),sampleInvestment(d,()=>.999999));
});
test('ladder mass not renormalized; joint duplicates merged; replica associations retained',()=>{
 const archive={pokemon:[{rank:1,name:'Testmon',listedMassPct:40,spreads:[{sp:a,usagePct:25},{sp:b,usagePct:15}]}]},ladder={metadata:{mappings:[{rank:1,name:'Testmon',targets:['testmon']}],excluded:[]}};
 const s={species:'Testmon',nature:'Adamant',item:'',ability:'Pressure',moves:['Tackle'],evs:a},teams=[{sets:[s]},{sets:[s]}],input={dex,teams,legalSpecies:[base],archive,ladder};
 const db=buildJointPriorDatabase(input),p=db.profiles.testmon;near(p.effectiveCount,1);near(p.ladder.unlistedMass,.6);assert.equal(db.index.testmon.length,2);assert.equal(db.source.uniqueReplicaBuilds,1);
 near(jointProbability(p.distributions.ladder,a),.8*jointProbability(p.distributions.replica,a)+.125);
 near(jointProbability(p.distributions.ladder,b),.8*jointProbability(p.distributions.replica,b)+.075);
 near(p.distributions.ladder.background,.8*p.distributions.replica.background);
 assert.deepEqual(buildJointPriorDatabase(input),db);
 const zero=buildJointPriorDatabase({...input,config:{ladderWeight:0}});near(jointProbability(zero.profiles.testmon.distributions.ladder,a),jointProbability(p.distributions.replica,a));
});
test('disclosed spread is exact; nature stat projection uses Champions formula',()=>{const d=disclosedInvestment(a);assert.equal(jointProbability(d,a),1);assert.equal(jointProbability(d,b),0);const p=projectStats(d,dex,'Testmon','Adamant');near(p.atk.find(x=>x.value===167).probability,1);near(p.hp.find(x=>x.value===157).probability,1);});
