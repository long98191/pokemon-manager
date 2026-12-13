import test from 'node:test';
import assert from 'node:assert/strict';
import {turnOutcomes,evaluateForecast,koCalibration,damageError,predictionScore,parseHP,summarizeDiagnostics} from '../scripts/evaluator-diagnostics-core.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {championsPreset} from '../src/teams/champions-presets.mjs';
import {DAMAGE_BENCHMARK_BASELINE} from '../src/ai/doubles-policies.mjs';

const LOG=[
 '|start',
 '|switch|p1a: Whimsicott|Whimsicott, L50, F|100/100',
 '|switch|p1b: Kingambit|Kingambit, L50, F|100/100',
 '|switch|p2a: Pelipper|Pelipper, L50, M|100/100',
 '|switch|p2b: Milotic|Milotic, L50, M|100/100',
 '|turn|1',
 '|switch|p2b: Garchomp|Garchomp, L50, M|100/100',
 '|move|p1a: Whimsicott|Moonblast|p2a: Pelipper',
 '|-damage|p2a: Pelipper|64/100',
 '|move|p2a: Pelipper|Weather Ball|p1b: Kingambit',
 '|-damage|p1b: Kingambit|0 fnt',
 '|faint|p1b: Kingambit',
 '|cant|p1b: Kingambit|flinch',
 '|upkeep',
 '|-damage|p2a: Pelipper|58/100|[from] Sandstorm',
 '|switch|p1b: Garchomp|Garchomp, L50, F|100/100',
 '|turn|2',
 '|move|p2a: Pelipper|Protect|p2a: Pelipper',
 '|move|p1a: Whimsicott|Moonblast|p2a: Pelipper',
 '|-activate|p2a: Pelipper|move: Protect',
 '|win|p1',
];

test('turn outcomes read start and end HP, faints, hits and actions from the log',()=>{
 assert.equal(parseHP('64/100'),.64);assert.equal(parseHP('0 fnt'),0);assert.equal(parseHP('41/100 par'),.41);
 const t=turnOutcomes(LOG),one=t.get(1),two=t.get(2);
 assert.deepEqual([...one.mons.keys()].sort(),['p1:Kingambit','p1:Whimsicott','p2:Milotic','p2:Pelipper']);
 const pel=one.mons.get('p2:Pelipper');assert.equal(pel.startHP,1);assert.equal(pel.endHP,.58);assert.equal(pel.hits,1,'residual damage is not a move hit');assert.equal(pel.action,'weatherball');assert.deepEqual(pel.target,{side:'p1',pos:'b'});assert.equal(pel.spread,false);
 assert.equal(one.mons.get('p2:Milotic').action,'switch','voluntary switch before upkeep');
 const gam=one.mons.get('p1:Kingambit');assert.equal(gam.fainted,true);assert.equal(gam.endHP,0);assert.equal(gam.action,null,'fainted before acting; the later cant line does not count');
 assert.equal(one.mons.get('p1:Whimsicott').action,'moonblast');
 assert.ok(two.mons.has('p1:Garchomp')&&two.mons.has('p2:Garchomp'),'replacements are active next turn');
 assert.equal(two.mons.get('p2:Pelipper').action,'protect');assert.equal(two.mons.get('p2:Pelipper').endHP,.58,'the final turn closes at the win line');
});

test('conditional forecast keeps only scenarios matching the realised opponent actions',()=>{
 const mon=(side,slot,name,ko,hpLost)=>({side,slot,name,species:name,startHP:1,ko,hpLost,switched:false});
 const forecast={scenarios:[
  {weight:.75,events:[{side:1,slot:0,kind:'attack',move:'weatherball'},{side:1,slot:1,kind:'attack',move:'scald'}],mons:[mon(0,0,'Whimsicott',0,.2),mon(0,1,'Kingambit',1,1),mon(1,0,'Pelipper',0,.4),mon(1,1,'Milotic',0,0)]},
  {weight:.25,events:[{side:1,slot:0,kind:'protect',move:'protect'},{side:1,slot:1,kind:'switch'}],mons:[mon(0,0,'Whimsicott',0,0),mon(0,1,'Kingambit',0,0),mon(1,0,'Pelipper',0,0),{...mon(1,1,'Milotic',0,0),switched:true}]},
 ],predictions:[[{kind:'attack',move:'weatherball',weight:.6},{kind:'protect',move:'protect',weight:.4}],[{kind:'attack',move:'scald',weight:.9},{kind:'switch',weight:.1}]]};
 const e=evaluateForecast({forecast,side:'p1',outcome:turnOutcomes(LOG).get(1)});
 // Realised: Pelipper used Weather Ball (matches scenario 1), Milotic switched (matches scenario 2) -> no joint match.
 assert.equal(e.matchedScenarios,0);
 const kingambit=e.mons.find(m=>m.name==='Kingambit');assert.equal(kingambit.ko,.75);assert.equal(kingambit.fainted,1);assert.equal(kingambit.koConditional,null);
 const pel=e.mons.find(m=>m.name==='Pelipper');assert.equal(pel.side,'opponent');assert.ok(Math.abs(pel.lost-.3)<1e-12);assert.ok(Math.abs(pel.realLost-.42)<1e-12);
 assert.deepEqual(e.predictions.map(p=>[p.action,+p.probability.toFixed(3),p.topHit]),[['weatherball',.6,true],['switch',.1,false]]);
 const only=evaluateForecast({forecast:{...forecast,scenarios:forecast.scenarios.map(s=>({...s,events:s.events.filter(x=>x.slot===0)}))},side:'p1',outcome:{...turnOutcomes(LOG).get(1),mons:new Map([...turnOutcomes(LOG).get(1).mons].filter(([k])=>k!=='p2:Milotic'))}});
 assert.equal(only.matchedScenarios,1);assert.equal(only.mons.find(m=>m.name==='Kingambit').koConditional,1);
 // The realised Weather Ball targeted our slot b (targetLoc 2); a scenario aiming it at slot a does not match.
 const aimed=loc=>({...forecast,scenarios:forecast.scenarios.map(s=>({...s,events:s.events.filter(x=>x.slot===0).map(x=>x.move==='weatherball'?{...x,targetLoc:loc}:x)}))});
 const outcome1={...turnOutcomes(LOG).get(1),mons:new Map([...turnOutcomes(LOG).get(1).mons].filter(([k])=>k!=='p2:Milotic'))};
 assert.equal(evaluateForecast({forecast:aimed(2),side:'p1',outcome:outcome1}).matchedScenarios,1);
 assert.equal(evaluateForecast({forecast:aimed(1),side:'p1',outcome:outcome1}).matchedScenarios,0);
});

test('calibration, damage error and prediction scores',()=>{
 const c=koCalibration([{ko:0,fainted:0},{ko:.01,fainted:1},{ko:.5,fainted:1},{ko:.5,fainted:0},{ko:.99,fainted:0},{ko:1,fainted:1}]);
 assert.equal(c.n,6);assert.equal(c.ruledOutButFainted,1);assert.equal(c.certainButSurvived,1);
 assert.ok(Math.abs(c.predictedRate-3/6)<1e-12&&Math.abs(c.realizedRate-.5)<1e-12);
 assert.equal(c.bins.reduce((n,b)=>n+b.n,0),6);
 const d=damageError([{lost:.5,realLost:.4},{lost:.2,realLost:.4}]);assert.ok(Math.abs(d.bias+.05)<1e-12&&Math.abs(d.mae-.15)<1e-12);
 const p=predictionScore([{probability:.5,topHit:true,action:'x'},{probability:0,topHit:false,action:'switch'}]);
 assert.equal(p.missRate,.5);assert.equal(p.topAccuracy,.5);assert.ok(Math.abs(p.logLoss-(Math.log(2)+Math.log(1000))/2)<1e-12);
});

test('prediction scores per kind, target and confidence (Alpha.6.5.5.0)',()=>{
 const forecast={scenarios:[{weight:1,events:[],mons:[{side:1,slot:0,name:'Pelipper',species:'Pelipper',startHP:1,ko:.4,hpLost:.5,switched:false}]}],
  predictions:[[{kind:'attack',move:'weatherball',targetLoc:1,weight:.3},{kind:'attack',move:'weatherball',targetLoc:2,weight:.1},{kind:'protect',move:'protect',weight:.5},{kind:'switch',weight:.1}],[]]};
 const one=turnOutcomes(LOG).get(1),outcome={...one,mons:new Map([...one.mons].filter(([k])=>k!=='p2:Milotic'))};
 const e=evaluateForecast({forecast,side:'p1',outcome});
 const p=e.predictions[0];
 assert.equal(p.kind,'attack');assert.ok(Math.abs(p.probability-.4)<1e-12);assert.equal(p.top,'protect');assert.equal(p.topHit,false);
 assert.ok(Math.abs(p.kinds.attack-.4)<1e-12&&Math.abs(p.kinds.protect-.5)<1e-12&&Math.abs(p.kinds.switch-.1)<1e-12&&p.kinds.status===0);
 assert.ok(Math.abs(p.targetProbability-.25)<1e-12,'Weather Ball hit our slot b: .1 of its .4');
 assert.equal(e.mons[0].actionKind,'attack');
 const s=predictionScore(e.predictions);
 assert.equal(s.byKind.attack.reliability.n,1);assert.ok(Math.abs(s.byKind.protect.reliability.predictedRate-.5)<1e-12);assert.equal(s.byKind.protect.reliability.realizedRate,0);
 assert.equal(s.byKind.attack.whenRealized.n,1);assert.equal(s.byKind.protect.whenRealized.n,0);
 assert.equal(s.target.n,1);assert.equal(s.target.accuracy,0);assert.ok(Math.abs(s.confidence.predictedRate-.5)<1e-12);assert.equal(s.confidence.realizedRate,0);
 const t=evaluateForecast({forecast,side:'p1',outcome:turnOutcomes(LOG).get(2),moveKind:m=>m==='protect'?'protect':'attack'});
 assert.equal(t.predictions[0].kind,'protect');assert.equal(t.mons[0].actionKind,'protect');
 const sum=summarizeDiagnostics([t]);assert.equal(sum.koByOpponentAction.protect.n,1);assert.ok(Math.abs(sum.koByOpponentAction.protect.forecastKOs-.4)<1e-12);assert.equal(sum.koByOpponentAction.protect.fainted,0);
});

test('outcome forecasts do not change decisions',async()=>{
 const team=championsPreset('Balance'),other=championsPreset('Rain'),run=async forecast=>{const picks=[];let forecasts=0;
  await doublesBattle({a:{id:'a',name:'A',team,skill:2},b:{id:'b',name:'B',team:other,skill:2},seed:21,agents:{a:DAMAGE_BENCHMARK_BASELINE,b:DAMAGE_BENCHMARK_BASELINE},benchmarkOptionsByPlayer:forecast?{a:{outcomeForecast:true},b:{outcomeForecast:true}}:{},benchmarkDecisionDiagnostics:false,timeoutMs:60000,onBenchmarkDecision:ctx=>{picks.push(ctx.playerId+':'+ctx.view.turn+':'+ctx.decision.actionId);if(ctx.decision.forecast){forecasts++;const f=ctx.decision.forecast;assert.equal(f.actionId,ctx.decision.actionId);const w=f.scenarios.reduce((n,s)=>n+s.weight,0);assert.ok(Math.abs(w-1)<1e-6,'scenario weights sum to 1');for(const s of f.scenarios)for(const m of s.mons)assert.ok(m.ko>=0&&m.ko<=1&&m.hpLost>=0&&m.hpLost<=m.startHP+1e-9);}}});
  return {picks,forecasts};};
 const off=await run(false),on=await run(true);
 assert.deepEqual(on.picks,off.picks);assert.equal(off.forecasts,0);assert.ok(on.forecasts>0);
});
