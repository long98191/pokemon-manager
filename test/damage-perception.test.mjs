// Damage Calculation perception (Alpha.6.5.4.6.3): the corrected simulator
// widens the real rolls by DC instead of narrowing them, so a lower DC is less
// sure about KOs, never more. Legacy baselines keep the quantised path.
import test from 'node:test';
import assert from 'node:assert/strict';
import {hitOutcome,hitOutcomeOptimized,perceivedRoll,simulateSequence,createSequenceMetrics} from '../src/ai/doubles-alpha62-sequence.mjs';
import {alpha5Config,resolveAlpha6Tuning,damagePerceptionWidth} from '../src/ai/doubles-tuning.mjs';

const near=(a,b,e=1e-8)=>assert.ok(Math.abs(a-b)<e,a+' != '+b);
const DC=Array.from({length:20},(_,i)=>i+1);
const profile=dc=>({battling:{damageCalculation:dc,battleKnowledge:20,tacticalCoordination:20,prediction:20},personality:{}});
// The audit's example: a move rolling 44–52% over 16 rolls.
const move={rolls:Array.from({length:16},(_,i)=>.44+.08*i/15),accuracy:1};

test('perception width never rises with DC and is exact from DC 16',()=>{
 const w=DC.map(dc=>damagePerceptionWidth(dc));
 for(let i=1;i<w.length;i++)assert.ok(w[i]<=w[i-1]+1e-12,'DC '+(i+1));
 near(w[0],.35);near(w[8],.10);near(w[11],.05);for(const x of w.slice(15))assert.equal(x,0);
 assert.ok(damagePerceptionWidth(1,'gentle')<w[0]&&damagePerceptionWidth(1,'challenging')>w[0]);
 assert.equal(damagePerceptionWidth(1,{damagePrecisionFloor:1}),0);
 for(const dc of DC)near(alpha5Config(profile(dc),resolveAlpha6Tuning()).damageWidth,damagePerceptionWidth(dc));
});

test('no DC sees a 0% or 100% KO where the real rolls say otherwise',()=>{
 for(const dc of DC){
  const width=damagePerceptionWidth(dc),at50=hitOutcome(move,.5,1,width).ko,at47=hitOutcome(move,.47,1,width).ko;
  assert.ok(at50>0&&at50<1&&at47>0&&at47<1,'DC '+dc);
  if(dc>=16){near(at50,.25);near(at47,.625);}
 }
 // The old quantised path (still used by legacy baselines) shows the bug.
 for(const dc of [1,10,19]){const {precision}=alpha5Config(profile(dc),resolveAlpha6Tuning());assert.equal(hitOutcome(move,.5,precision).ko,0);}
});

test('widening keeps the mean and matches the uniform closed form',()=>{
 for(const width of [0,.05,.2,.35])near(hitOutcome(move,2,1,width).damage,.48);
 const [useful,ko]=perceivedRoll(.5,.52,.1);
 near(ko,(.55-(.52-1e-8))/.1);near(useful,((.52*.52-.45*.45)/2+.52*(.55-.52))/.1);
 assert.deepEqual(perceivedRoll(0,.5,.2),[0,0]);near(hitOutcome({rolls:[.6],accuracy:.5},.6,1,.1).ko,.5*(.66-(.6-1e-8))/.12);near(hitOutcome({rolls:[.6],accuracy:.5},.5,1,.1).ko,.5);
});

test('allocation-light outcomes match the reference with widening',()=>{
 const distributions=[{damage:.45},{rolls:[0,.2,.5,.9],accuracy:.75},{rolls:[0,.3,.6,.9],weights:[1,2,3,4],accuracy:.8},{rolls:[],damage:.4},move];
 const cache=new WeakMap(),metrics=createSequenceMetrics();
 for(const d of distributions)for(const width of [.017,.1,.35])for(const scale of [1,1.5])for(const remaining of [0,.25,.5,.9,1]){
  const scaled={...d,...(Array.isArray(d.rolls)?{rolls:d.rolls.map(x=>x*scale)}:{damage:d.damage*scale})},expected=hitOutcome(scaled,remaining,.5,width),actual=hitOutcomeOptimized(d,remaining,.5,scale,cache,metrics,width);
  near(actual.damage,expected.damage);near(actual.ko,expected.ko);
 }
});

test('the corrected simulator widens and legacy baselines keep the old path',()=>{
 const config={...alpha5Config(profile(9),resolveAlpha6Tuning())},mon=(name,hp,spe)=>({name,species:'Garchomp',hp,types:['Normal'],stats:{hp:150,spe},boosts:{}});
 const run=(damageCorrections,optimizeSequence)=>simulateSequence({board:[[mon('a',100,200),null],[mon('b',50,100),null]],events:[{side:0,slot:0,kind:'attack',move:'tackle',priority:0,targets:[{side:1,slot:0}]}],config,damage:()=>move,speed:p=>p?.stats?.spe||0,damageCorrections,optimizeSequence});
 for(const optimizeSequence of [false,true]){
  near(run(true,optimizeSequence).features.ko,hitOutcome(move,.5,1,config.damageWidth).ko);
  assert.equal(run(false,optimizeSequence).features.ko,hitOutcome(move,.5,config.precision).ko);
 }
});
