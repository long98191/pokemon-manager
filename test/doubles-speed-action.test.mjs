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
