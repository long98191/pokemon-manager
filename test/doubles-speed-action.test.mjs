import test from 'node:test';
import assert from 'node:assert/strict';
import {compressSpeedRows,actionSpeedScenarios,buildActionSpeedContext,relationOK} from '../src/ai/doubles-speed-action.mjs';
test('weighted order classes retain mass and actual representatives',()=>{
 const rows=[{signature:'slow',weight:.3,pair:[110]},{signature:'slow',weight:.1,pair:[145]},{signature:'fast',weight:.6,pair:[170]}];
 const r=compressSpeedRows(rows,2);assert.equal(r.length,2);assert.ok(Math.abs(r.find(x=>x.signature==='slow').weight-.4)<1e-9);assert.equal(r.find(x=>x.signature==='fast').pair[0],170);
});
test('global scenario cap and probability normalization',()=>{
 const ctx={config:{mode:'probabilistic'},hypotheses:n=>Array.from({length:n},(_,i)=>({weight:1/n,tieOrder:i%2}))};
 const responses=Array.from({length:2},()=>[{kind:'attack',weight:.7},{kind:'tailwind',weight:.3}]);
 for(let cap=1;cap<=24;cap++){const r=actionSpeedScenarios(responses,{t:{scenarioCap:cap,predictionConfidence:.72}},ctx);assert.ok(r.length<=cap);assert.ok(Math.abs(r.reduce((n,x)=>n+x.weight,0)-1)<1e-9);}
});
test('BK 1 disregards stats, BK 3 uses base-stat direction with neutral ties',()=>{
 const dex={species:{get:s=>({baseStats:{spe:s==='Fast'?150:50}})}},view={sheetMode:'open'};
 const mk=battleKnowledge=>buildActionSpeedContext({dex,view,sets:[],profile:{battling:{battleKnowledge}}});
 const a=mk(1),b=mk(3),p={species:'Fast',hp:100},q={species:'Slow',hp:100};
 for(const h of a.hypotheses(2))assert.equal(a.speed(h,p,0,null,{},[]),a.speed(h,q,1,null,{},[]));
 const hs=b.hypotheses(4);assert.equal(hs.reduce((n,h)=>n+(b.speed(h,p,0,null,{},[])>b.speed(h,q,1,null,{},[])?h.weight:0),0),.75);
});
test('historical ordering retains equality and respects Trick Room',()=>{
 const a={nature:100,sp:0},b={nature:100,sp:32},r={earlierSpeeds:{'100:0':100},laterSpeeds:{'100:32':132}};
 assert.equal(relationOK(r,a,b),false);assert.equal(relationOK({...r,trickRoom:true},a,b),true);
});

// Exercise the real pinned Dex and the sequential chooser, rather than only
// the compression helper. Full sheets are controlled diagnostic inputs.
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {simulateSequence} from '../src/ai/doubles-alpha62-sequence.mjs';
const make=(species,side,sp,suffix,extra={})=>{
 const speed=dex.species.get(species).baseStats.spe+20+sp;
 return {species,name:species,observationId:side+suffix,id:side+suffix,hp:100,active:true,types:dex.species.get(species).types,ability:side==='own'?'none':undefined,item:side==='own'?'':undefined,stats:side==='own'?{spe:speed,hp:150}:undefined,sheet:side==='opp'?{species,nature:'Serious',sp:{spe:sp},ability:'none',item:''}:undefined,...extra};
};
function fixture(a,b,partner=null,field={conditions:{}}){
 const view={perspective:'p1',sheetMode:'full',activeOwn:[a,partner],activeOpp:[b,null],own:[a,...(partner?[partner]:[])],opponent:{pokemon:[b],sideConditions:{}},ownSideConditions:{},field,battleEvents:[]};
 const sets=view.own.map(p=>({species:p.species,name:p.name,nature:'Serious',evs:{spe:p.stats.spe-dex.species.get(p.species).baseStats.spe-20}}));
 return {view,sets};
}
function evaluate(a,b,events,partner=null,field={conditions:{}},bk=20){
 const {view,sets}=fixture(a,b,partner,field),ctx=buildActionSpeedContext({dex,view,sets,profile:{battling:{battleKnowledge:bk}}});
 const hs=ctx.hypotheses(4),out=hs.map(h=>({weight:h.weight,...simulateSequence({board:[view.activeOwn,view.activeOpp],events,damage:()=>({rolls:[1],accuracy:1,damage:1}),speed:(p,s,e,c,board)=>ctx.speed(h,p,s,e,c,board),actionSpeed:true,ignoreRoom:bk<5,config:{precision:1},tieOrder:h.tieOrder,trickRoom:!!field.conditions['Trick Room'],field,sideConditions:[{},{}]})}));
 return {out,ko:out.reduce((n,r)=>n+r.weight*r.features.ko,0),lost:out.reduce((n,r)=>n+r.weight*r.features.lost,0)};
}
const atk=(side,slot=0,priority=0)=>({side,slot,kind:'attack',move:'tackle',priority,targets:[{side:1-side,slot:0}]});
test('actual sequential score: guaranteed faster attack denies opposing KO; Trick Room reverses it',()=>{
 const a=make('Garchomp','own',32,'a'),b=make('Sinistcha','opp',0,'a');
 assert.equal(evaluate(a,b,[atk(0),atk(1)]).ko,1);
 assert.equal(evaluate(a,b,[atk(0),atk(1)]).lost,0);
 assert.equal(evaluate(a,b,[atk(0),atk(1)],null,{conditions:{'Trick Room':true}}).lost,1);
 assert.equal(evaluate(a,b,[atk(0),atk(1)],null,{conditions:{}},1).ko,.5);
 assert.equal(evaluate(a,b,[atk(0),atk(1,0,1)]).lost,1);
});
test('actual sequential score: Tailwind allows slower ally to KO before foe acts',()=>{
 const a=make('Sinistcha','own',0,'a'),b=make('Garchomp','opp',0,'a'),partner=make('Aerodactyl','own',32,'b');
 const r=evaluate(a,b,[atk(0),atk(1),{side:0,slot:1,kind:'tailwind',priority:0,utility:0}],partner);
 assert.equal(r.ko,1);assert.equal(r.lost,0);
});
test('actual sequential score: exact tie weights remain symmetric',()=>{
 const a=make('Garchomp','own',0,'a'),b=make('Garchomp','opp',0,'a'),r=evaluate(a,b,[atk(0),atk(1)]);
 assert.equal(r.ko,.5);assert.equal(r.lost,.5);
});

import {compressOrderClasses,orderMoment} from '../src/ai/doubles-speed-compression.mjs';
import {selectCalibratedBeam} from '../src/ai/doubles-alpha62-agent.mjs';
test('calibrated order classes preserve rare probability and coalesce duplicates',()=>{
 const rows=[{vector:[1,0],weight:.05,pair:[100]},{vector:[1,0],weight:.05,pair:[101]},{vector:[0,0],weight:.9,pair:[140]}];const out=compressOrderClasses(rows,4);assert.equal(out.length,2);assert.ok(Math.abs(orderMoment(out,2)[0]-.1)<1e-12);
});
test('over-budget compression preserves deterministic comparisons and normalizes',()=>{
 const rows=[{vector:[1,0,0],weight:.4},{vector:[1,1,0],weight:.3},{vector:[1,0,1],weight:.2},{vector:[1,1,1],weight:.1}];for(const cap of [1,2,3,4]){const out=compressOrderClasses(rows,cap,[12,1,1]);assert.ok(out.length<=cap);assert.ok(Math.abs(out.reduce((n,x)=>n+x.weight,0)-1)<1e-9);assert.ok(Math.abs(orderMoment(out,3)[0]-1)<1e-9);assert.ok(out.every(x=>rows.some(r=>r.vector===x.vector)));}
});
test('calibrated beam retains Protect and partner attack in both orientations',()=>{
 const atk={kind:'attack',part:{targetLoc:1}},protect={kind:'protect'},rows=Array.from({length:40},(_,i)=>({a:{id:'attack'+i},events:[atk,atk],cheap:100-i}));rows.push({a:{id:'protect-left'},events:[protect,atk],cheap:-1},{a:{id:'protect-right'},events:[atk,protect],cheap:-2});const out=selectCalibratedBeam(rows,23);assert.equal(out.length,23);assert.ok(out.some(x=>x.a.id==='protect-left'));assert.ok(out.some(x=>x.a.id==='protect-right'));assert.equal(new Set(out.map(x=>x.a.id)).size,23);
});

import {speedModifierSignature,speedModifierContext} from '../src/ai/doubles-speed.mjs';
test('compact modifier signature distinguishes relevant state and ignores history-only clone fields',()=>{
 const p=make('Garchomp','own',20,'0',{ability:'Unburden',item:'',itemRemoved:true,unburdenActive:false}),q=make('Garchomp','opp',0,'1',{sheet:{species:'Garchomp',nature:'Serious',ability:'Neutralizing Gas',item:''}}),args={dex,pokemon:p,side:'own',mode:'full',field:{conditions:{}},conditions:{},board:[{pokemon:p,side:'own'},{pokemon:q,side:'opponent'}],events:[]};
 const key=x=>speedModifierSignature(x),base=key(args);
 assert.equal(key({...args,pokemon:{...p,moveUses:{tackle:5},revealedMoves:['tackle']}}),base);
 for(const patch of [{unburdenActive:true},{status:'par'},{boosts:{spe:1}},{itemSuppressed:true},{abilitySuppressed:true},{transformed:true},{identityUncertain:true},{volatiles:{Embargo:true}},{observationId:'other'}])assert.notEqual(key({...args,pokemon:{...p,...patch}}),base);
 for(const patch of [{field:{weather:'RainDance',conditions:{}}},{field:{conditions:{'Electric Terrain':1}}},{field:{conditions:{'Magic Room':1}}},{conditions:{Tailwind:1}},{board:[{pokemon:p,side:'own'}]}])assert.notEqual(key({...args,...patch}),base);
 const clone={...args,pokemon:{...p,moveUses:{tackle:5}}};assert.deepEqual(speedModifierContext(clone),speedModifierContext(args));
});

test('coverage scenarios keep pairs until the target mass and spend the rest on Speed hypotheses (Alpha.6.5.5.1)',async()=>{
 const {coverageSpeedScenarios}=await import('../src/ai/doubles-speed-action.mjs');
 const ctx={hypotheses:k=>Array.from({length:Math.min(k,3)},(_,i)=>({weight:1/Math.min(k,3),tieOrder:i%2,id:i}))};
 const pair=(w,name)=>({events:[{kind:'attack',move:name},{kind:'pass'}],weight:w});
 const pairs=[pair(.1,'d'),pair(.5,'a'),pair(.25,'b'),pair(.15,'c')];
 // 80% target: a (.5) + b (.25) = .75 < .8, so c joins: three pairs.
 let {rs,out}=coverageSpeedScenarios(pairs,ctx,{target:.8,budget:12});
 assert.deepEqual(rs.map(r=>r.events[0].move),['a','b','c']);
 assert.ok(Math.abs(ctx.coverage.mass-.9)<1e-12);
 // Budget 12: one hypothesis each, the remaining nine fill the likeliest pairs up to the three available.
 assert.deepEqual(rs.map((_,i)=>out.filter(s=>s.pair===i).length),[3,3,3]);
 assert.ok(Math.abs(out.reduce((n,s)=>n+s.weight,0)-1)<1e-12,'weights are the renormalised pair weights, no top-pair bonus');
 assert.ok(Math.abs(out.filter(s=>s.pair===0).reduce((n,s)=>n+s.weight,0)-.5/.9)<1e-12);
 // A tight budget caps the pairs and leaves one hypothesis each.
 ({rs,out}=coverageSpeedScenarios(pairs,ctx,{target:.99,budget:2}));
 assert.equal(rs.length,2);assert.equal(out.length,2);
 // Budget 4 with two pairs: the top pair gets the spare hypotheses first.
 ({rs,out}=coverageSpeedScenarios(pairs,ctx,{target:.7,budget:4}));
 assert.deepEqual(rs.map((_,i)=>out.filter(s=>s.pair===i).length),[3,1]);
});
