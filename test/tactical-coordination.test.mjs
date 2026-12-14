import test from 'node:test';
import assert from 'node:assert/strict';
import {counterplayWeights} from '../src/ai/doubles-alpha62-agent.mjs';
import {alpha5Config,resolveAlpha6Tuning} from '../src/ai/doubles-tuning.mjs';
import {planDodges} from '../scripts/evaluator-diagnostics-core.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {championsPreset} from '../src/teams/champions-presets.mjs';

// Alpha.6.5.6.1: Tactical Coordination's counterplay check.
const attack=slot=>({side:1,slot,kind:'attack',move:'tackle',part:{targetLoc:1}});
const protect=slot=>({side:1,slot,kind:'protect',move:'protect',part:{}});
const switchOut=slot=>({side:1,slot,kind:'switch',replacement:{id:'z'},part:{}});
// The worked example of the proposal: four response pairs of X (slot 0) and Y (slot 1).
const PAIRS=[[attack(0),attack(1)],[protect(0),attack(1)],[switchOut(0),attack(1)],[attack(0),protect(1)]];
const PROBABILITY=[.55,.25,.10,.10];
const runs=values=>PAIRS.map((events,i)=>({s:{events,weight:PROBABILITY.at(i)},v:values.at(i)}));
const DOUBLE=[1.05,-.30,.30,1.25],SPLIT=[.85,.05,.35,.75];
const close=(a,b,eps=1e-4)=>assert.ok(Math.abs(a-b)<eps,a+' is not '+b);
const sum=xs=>xs.reduce((n,x)=>n+x,0);

test('a counterplay weight of 0 keeps the response model weights',()=>{
  assert.deepEqual(counterplayWeights(runs(DOUBLE),x=>x.v,0),PROBABILITY);
});

test('worked example: X protecting rises from 25% to 38% of Double\'s weight and 32% of Split\'s',()=>{
  const d=counterplayWeights(runs(DOUBLE),x=>x.v,.5),s=counterplayWeights(runs(SPLIT),x=>x.v,.5);
  close(d.at(1),.3845);close(s.at(1),.3225);close(sum(d),1);close(sum(s),1);
  const score=(w,v)=>sum(w.map((x,i)=>x*v.at(i)));
  assert.ok(score(PROBABILITY,DOUBLE)>score(PROBABILITY,SPLIT),'today Double scores higher');
  assert.ok(score(d,DOUBLE)<score(s,SPLIT),'with counterplay Split scores higher');
});

test('speed hypotheses of one response pair move together and the total weight is kept',()=>{
  // Pair A has two Speed hypotheses worth 1 and 0 (pair value .6); pair B is worth .6 too,
  // so the opponent's choice does not matter and nothing moves.
  const a=[attack(0),attack(1)],b=[protect(0),attack(1)];
  const even=[{s:{events:a,weight:.3},v:1},{s:{events:a,weight:.2},v:0},{s:{events:b,weight:.5},v:.6}];
  assert.deepEqual(counterplayWeights(even,x=>x.v,2),[.3,.2,.5]);
  // Pair B worth less: both hypotheses of A shrink by the same factor.
  const uneven=[{s:{events:a,weight:.3},v:1},{s:{events:a,weight:.2},v:0},{s:{events:b,weight:.5},v:0}];
  const w=counterplayWeights(uneven,x=>x.v,2);
  close(w.at(0)/w.at(1),1.5);assert.ok(w.at(2)>.5);close(sum(w),1);
});

test('a single response pair is left alone',()=>{
  const one=[{s:{events:PAIRS.at(0),weight:.6},v:1},{s:{events:PAIRS.at(0),weight:.4},v:-1}];
  assert.deepEqual(counterplayWeights(one,x=>x.v,4),[.6,.4]);
});

test('Tactical Coordination sets the counterplay weight in equal steps from 0 at TC 1',()=>{
  const t=resolveAlpha6Tuning(),at=tc=>alpha5Config({battling:{tacticalCoordination:tc},personality:{}},t).counterplay;
  assert.equal(at(1),0);close(at(20),t.counterplayWeight);close(at(12),t.counterplayWeight*11/19);
  close(at(3)-at(2),at(20)-at(19));
});

test('plan dodges count single-target attacks into a Protect or a switch',()=>{
  const outcome={mons:new Map([['p2:X',{side:'p2',pos:'a',action:'protect'}],['p2:Y',{side:'p2',pos:'b',action:'switch'}],['p1:A',{side:'p1',pos:'a',action:'tackle'}]])};
  const all=()=>true,hit=(...locs)=>locs.map(targetLoc=>({kind:'move',move:'tackle',targetLoc}));
  assert.deepEqual(planDodges({parts:hit(1,1),outcome,side:'p1',singleTarget:all}),{attacks:2,dodged:2,doubled:1,doubledDodged:1});
  assert.deepEqual(planDodges({parts:hit(1,2),outcome,side:'p1',singleTarget:all}),{attacks:2,dodged:2,doubled:0,doubledDodged:0});
  const attacked={mons:new Map([['p2:X',{side:'p2',pos:'a',action:'tackle'}],['p2:Y',{side:'p2',pos:'b',action:'protect'}]])};
  assert.deepEqual(planDodges({parts:hit(1,2),outcome:attacked,side:'p1',singleTarget:all}),{attacks:2,dodged:1,doubled:0,doubledDodged:0});
  // Spread moves, status moves and switches are not single-target attacks.
  assert.deepEqual(planDodges({parts:[{kind:'move',move:'earthquake',targetLoc:0},{kind:'switch'}],outcome,side:'p1',singleTarget:m=>m!=='earthquake'}),{attacks:0,dodged:0,doubled:0,doubledDodged:0});
});

test('at TC 1 the counterplay check plays exactly like the 6.5.5.5 primary',async()=>{
  const profile={battling:{damageCalculation:12,battleKnowledge:12,prediction:12,teamSelection:12,tacticalCoordination:1},personality:{}};
  const play=policy=>doublesBattle({a:{id:'a',name:'A',team:championsPreset('Balance'),battlerProfile:profile},b:{id:'b',name:'B',team:championsPreset('Rain'),battlerProfile:profile},seed:3,agents:{a:policy,b:'attributes-beam-coordination'},timeoutMs:300000});
  const [now,before]=[await play('attributes-counterplay'),await play('attributes-beam-coordination')];
  assert.equal(now.aiStats.errors,0);
  assert.deepEqual(now.log,before.log);
});
