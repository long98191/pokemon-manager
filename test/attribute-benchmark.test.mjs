import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAttributeArgs,attributeProfile,experiments,baseSchedule,experimentSchedule,perishSelection,observedActions,decisionSummary,blockInference,compactDecision,summarizeAttributes,summarizeFrozen} from '../scripts/attribute-benchmark-core.mjs';
import {alpha5Config,resolveAlpha6Tuning} from '../src/ai/doubles-tuning.mjs';
test('default schedule 15600 games, one neutral cell, matched four-game blocks',()=>{const o=parseAttributeArgs([]),bank=baseSchedule(o),blocks=experimentSchedule(o,bank);assert.equal(bank.length,150);assert.equal(experiments(o).length,26);assert.equal(blocks.length*4,15600);assert.equal(new Set(blocks.map(b=>b.id)).size,blocks.length);for(const b of blocks){const e=bank.find(x=>x.id===b.baseId);assert.equal(b.seed,e.seed);assert.deepEqual(b.games.map(({id,...g})=>g),e.games.map(({id,...g})=>g));}});
test('personality baseline cell reused and strict arguments',()=>{const o=parseAttributeArgs(['--group','personality']);assert.equal(experiments(o).length,11);assert.equal(experimentSchedule(o,baseSchedule(o)).length*4,6600);for(const a of [['--attribute','teamSelection'],['--ratings','1,1'],['--ratings','0'],['--seed','4294967296'],['--workers','0'],['--group','bad'],['--resume','--resume']])assert.throws(()=>parseAttributeArgs(a));});
test('each profile changes exactly one attribute and config only intended fields',()=>{const base=attributeProfile(),c=alpha5Config(base,resolveAlpha6Tuning()),keys={damageCalculation:['precision','damageWidth','noise'],battleKnowledge:['speed','mechanics'],prediction:['prediction','responseCap'],switching:['switching'],tacticalCoordination:['coordination','beam','noise'],aggression:['aggression'],riskTolerance:['risk'],predictionTendency:['anticipation'],switchingTendency:['switchPreference'],setupPreference:['setup']};for(const group of ['battling','personality'])for(const k of Object.keys(base[group]).filter(k=>k!=='teamSelection'))for(const r of [1,20]){const p=attributeProfile(group,k,r);assert.deepEqual(p,{...base,[group]:{...base[group],[k]:r}});const d=alpha5Config(p,resolveAlpha6Tuning());for(const x of Object.keys(c))if(!keys[k].includes(x))assert.deepEqual(d[x],c[x]);}});
test('Perish stratified selections preserve intended pairs',()=>{const t={title:'UB_Slow Perish',sets:['Incineroar','Gengar','Sinistcha','Kingambit','Tyranitar','Kommo-o'].map(species=>({species}))};assert.deepEqual(perishSelection(t,{index:0}),{source:'perish-trap',actionId:'team 2316'});assert.deepEqual(perishSelection(t,{index:1}),{source:'perish-offense',actionId:'team 5624'});assert.equal(perishSelection(t,{index:2}),null);});
test('observed move identities censor unexecuted slots and exclude pivot switches',()=>{const t=observedActions(['|switch|p1a: A|A|100/100','|turn|1','|switch|p2a: B|B|100/100','|move|p1a: A|Parting Shot|p2b: C','|switch|p1a: D|D|100/100','|cant|p2b: C|flinch','|turn|2','|move|p2b: C|Protect|p2b: C']);assert.equal(t.turns['1:p2:0'],'switch');assert.equal(t.turns['1:p1:0'],'partingshot');assert.equal(t.turns['1:p2:1'],undefined);assert.equal(t.turns['2:p2:1'],'protect');});
test('prediction diagnostics aggregate joint variants and use observed denominators',()=>{const d=compactDecision({actionId:'a',deterministicBest:'b',metrics:{},predictions:[[{kind:'switch',weight:.4},{kind:'attack',move:'tackle',weight:.6}],[]],candidates:[{actionId:'a',samples:[{weight:.25,events:[{slot:0,kind:'switch'}]},{weight:.75,events:[{slot:0,kind:'switch'}]}]}]});assert.deepEqual(d.joint,[{actions:['switch','pass'],weight:1}]);const r=decisionSummary([{...d,phase:'move',turn:1,ms:1,parts:[],eligibleSwitchSlots:0}],observedActions(['|turn|1','|switch|p2a: B|B|100/100']),'p2','p1');assert.equal(r.predictionSlots,1);assert.equal(r.responseHits,1);assert.equal(r.actualActionProbabilitySum,.4);assert.equal(r.jointObserved,0);assert.equal(r.noiseChanged,1);});
test('seed-block inference uses paired units and handles unestimable strata',()=>{const x=blockInference([{pair:'a',value:.25},{pair:'a',value:.25}],42,100);assert.equal(x.estimate,.25);assert.deepEqual(x.confidence95,[.25,.25]);assert.equal(blockInference([{pair:'a',value:0}],42,100).confidence95,null);});

test('observed switch entry damage counts HP losses and censors later pivot entries',()=>{const q=observedActions(['|turn|1','|switch|p2a: B|B|90/100','|-damage|p2a: B|60/100','|-heal|p2a: B|80/100','|move|p1a: A|Tackle|p2a: B','|-damage|p2a: B|0 fnt','|faint|p2a: B','|switch|p2a: C|C|100/100','|turn|2']);assert.equal(q.sides.p2.switchEntries.length,1);assert.ok(Math.abs(q.sides.p2.switchEntries[0].damage-1.1)<1e-9);assert.equal(q.sides.p2.switchEntries[0].ko,true);});
test('frozen summary compares the same state to its neutral rating',()=>{const o=parseAttributeArgs(['--attribute','prediction','--ratings','1,20']);const r=(rating,actionId)=>({rating,actionId,deterministicBest:actionId,referenceRegret:.1,metrics:{retained:12}});const out=summarizeFrozen([{cases:[{attribute:'prediction',ratings:[r(1,'a'),r(12,'b'),r(20,'b')]}]}],o)[0];assert.equal(out.states,1);assert.equal(out.ratings[0].actionChangeRate,1);assert.equal(out.ratings[2].actionChangeRate,0);});
test('early stopping: option, round order and the interval rule', async () => {
  const {parseAttributeArgs, seedRounds, roundOrder, stoppingCheck, experimentSchedule, baseSchedule} = await import('../scripts/attribute-benchmark-core.mjs');
  assert.equal(parseAttributeArgs(['--stop-ci', '0.05'])['stop-ci'], 0.05);
  assert.equal(parseAttributeArgs([])['stop-ci'], undefined);
  for (const bad of ['0', '0.6', 'x', '-0.1', '1e-2']) assert.throws(() => parseAttributeArgs(['--stop-ci', bad]), /stop-ci/);
  const o = parseAttributeArgs(['--attribute', 'prediction', '--ratings', '1,20', '--seeds-per-pair', '3']);
  const blocks = experimentSchedule(o, baseSchedule(o).map(b => ({...b, picks: {}})));
  assert.deepEqual(seedRounds(blocks), [0, 1, 2]);
  const ordered = roundOrder(blocks);
  assert.equal(ordered.length, blocks.length);
  assert.ok(ordered.every((b, i) => i === 0 || ordered[i - 1].index <= b.index), 'seed rounds are played in order');
  assert.deepEqual(ordered.filter(b => b.index === 0).map(b => b.id), blocks.filter(b => b.index === 0).map(b => b.id), 'schedule order within a round');
  // Every test game won except one per pair: narrow enough at 0.2, not at 0.01.
  const played = blocks.filter(b => b.index <= 1).map(b => ({...b, records: b.games.map((g, k) => ({winner: b.index === 1 && k === 0 ? 'control' : 'test'}))}));
  const check = stoppingCheck(played, o, .2);
  assert.deepEqual(Object.keys(check.halfWidths).sort(), ['prediction-1', 'prediction-20']);
  assert.ok(check.stop);
  assert.equal(stoppingCheck(played, o, .01).stop, false);
  // One block per pair has no variance estimate, so it never stops.
  assert.equal(stoppingCheck(played.filter(b => b.index === 0), o, .5).stop, false);
});
