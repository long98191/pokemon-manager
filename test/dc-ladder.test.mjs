// Damage Calculation ladder (Alpha.6.5.4.4): how each DC computes damage, how
// unsure it is, and how much observed damage it learns from. Battle Knowledge
// decides which battle mechanics the estimate knows (6.5.4.4.1).
import test from 'node:test';
import assert from 'node:assert/strict';
import {dcLadder,dcEvidence,clampDC,DC_TIERS,DC_RECOGNITION,BK_RECOGNITION,BK_WIDTH_BANDS,bkWidthBand,DC_LADDER_FIT} from '../src/ai/doubles-dc-ladder.mjs';
import {attackQuality,primitiveDamage,qualitativeEstimator,primitiveEstimator,perceiveEstimator,typeMultiplier} from '../src/ai/doubles-dc-estimators.mjs';
import {hitOutcome,simulateSequence} from '../src/ai/doubles-alpha62-sequence.mjs';
import {alpha5Config,resolveAlpha6Tuning,damageWidthScale} from '../src/ai/doubles-tuning.mjs';
import {estimator,chooseDoubles} from '../src/ai/doubles-agent.mjs';
import {createBuildPosteriorTracker} from '../src/ai/doubles-build-posterior.mjs';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {championsPreset} from '../src/teams/champions-presets.mjs';
import {DAMAGE_BENCHMARK_BASELINE,PRIMARY_DOUBLES_POLICY} from '../src/ai/doubles-policies.mjs';

const near=(a,b,e=1e-8)=>assert.ok(Math.abs(a-b)<e,a+' != '+b);
const DC=Array.from({length:20},(_,i)=>i+1);
const profile=(dc,bk=20)=>({battling:{damageCalculation:dc,battleKnowledge:bk,tacticalCoordination:20,prediction:20},personality:{}});

test('tiers, recognition and evidence follow the ladder table',()=>{
 assert.deepEqual(DC.map(dc=>dcLadder(dc).tier),[...Array(2).fill('none'),...Array(2).fill('primitive'),...Array(4).fill('basic'),...Array(4).fill('competent'),...Array(3).fill('advanced'),...Array(4).fill('expert'),'elite']);
 assert.deepEqual(DC_TIERS.map(t=>[t.from,t.to]),[[1,2],[3,4],[5,8],[9,12],[13,15],[16,19],[20,20]]);
 assert.deepEqual({...DC_RECOGNITION},{stab:2,baseStats:4,stages:5,burn:6});
 assert.deepEqual({...BK_RECOGNITION},{weather:7,screens:8,helpingHand:9,spread:9,items:10,abilities:11,survival:13});
 assert.deepEqual(DC.map(bkWidthBand),[0,0,0,0,0,0,7,8,9,10,11,11,11,11,11,11,11,11,11,11]);
 for(const dc of DC)for(const bk of [1,7,9,12,13,20]){
  const l=dcLadder(dc,{bk});
  assert.ok(Object.isFrozen(l)&&Object.isFrozen(l.modifiers),'DC '+dc+' is immutable');
  for(const [k,from] of Object.entries(DC_RECOGNITION))assert.equal(l.modifiers[k],dc>=from,'DC '+dc+' '+k);
  for(const [k,from] of Object.entries(BK_RECOGNITION))if(k!=='survival')assert.equal(l.modifiers[k],bk>=from,'DC '+dc+' BK '+bk+' '+k);
  assert.equal(l.survival,bk>=13);assert.equal(l.bk,bk);assert.equal(l.band,bkWidthBand(bk));
 }
 for(const dc of DC){
  const l=dcLadder(dc);
  assert.equal(l.qualitative,dc<=2);assert.equal(l.prior.speed,dc>=16);
  assert.equal(l.estimate,dc<=2?'qualitative':dc<=4?'primitive':dc<=8?'role':'posterior');
  assert.equal(l.prior.layer,dc<=8?null:dc<=12?'smoothed':dc<=15?'context':'speed-reconciled');
  assert.equal(l.primitiveScale==null,!(dc===3||dc===4));
 }
 assert.deepEqual(DC.map(dc=>dcEvidence(dc).window),[0,0,0,0,0,0,0,0,1,1,1,1,2,4,5,Infinity,Infinity,Infinity,Infinity,Infinity]);
 assert.deepEqual([9,10,11,12].map(dc=>dcEvidence(dc).temper),[.4,.6,.8,1]);
 assert.equal(dcLadder(16).evidence.window,Infinity);assert.equal(dcLadder(16).evidence.temper,1);
 assert.equal(clampDC(0),1);assert.equal(clampDC(25),20);assert.equal(clampDC(undefined),10);assert.equal(clampDC(7.6),8);
});

test('fitted widths cover every DC and Battle Knowledge band and never rise with either',()=>{
 const W=(dc,bk)=>dcLadder(dc,{bk}).width,BK=[1,7,8,9,10,11,20];
 for(const bk of BK){
  assert.deepEqual([W(1,bk),W(2,bk)],[0,0]);
  for(let dc=3;dc<=20;dc++){
   const w=W(dc,bk),band=bkWidthBand(bk);assert.ok(w>=0&&w<1,'DC '+dc+' BK '+bk);
   if(dc<=15)near(w,DC_LADDER_FIT.widths[dc][band]);
   else near(w,band===BK_WIDTH_BANDS.at(-1)?0:DC_LADDER_FIT.widths[16][band]);
   assert.ok(w<=W(dc-1,bk)+1e-12||dc===3,'DC '+dc+' BK '+bk+' rises with DC');
  }
 }
 for(let dc=3;dc<=20;dc++)for(let i=1;i<BK.length;i++)assert.ok(W(dc,BK[i])<=W(dc,BK[i-1])+1e-12,'DC '+dc+' rises with BK '+BK[i]);
 // Primitive DCs use no mechanics: one width for every band.
 for(const dc of [3,4])assert.ok(new Set(BK.map(bk=>W(dc,bk))).size===1&&DC_LADDER_FIT.primitiveScale[dc]>0);
 // With every mechanic known, DC 16-20 are exact.
 for(const dc of [16,18,20])for(const bk of [11,15,20])assert.equal(W(dc,bk),0);
 assert.throws(()=>dcLadder(7,{fit:{widths:{},primitiveScale:{}}}),/Missing Damage Calculation width for DC 7/);
 // Tuning presets scale the fitted widths as they scaled the interim anchors.
 for(const preset of ['gentle','challenging']){const k=damageWidthScale(resolveAlpha6Tuning(preset));near(dcLadder(8,{widthScale:k}).width,Math.min(.9,k*W(8,20)));assert.equal(dcLadder(16,{widthScale:k}).width,0);}
 assert.ok(damageWidthScale('gentle')<1&&damageWidthScale('challenging')>1);
});

test('DC 1-2 rank attacks by power class, type and STAB with no KO numbers',()=>{
 const garchomp={species:'Garchomp',types:['Dragon','Ground'],hp:100},heatran={species:'Heatran',types:['Fire','Steel'],hp:100},talonflame={species:'Talonflame',types:['Fire','Flying'],hp:100};
 const eq=dex.moves.get('earthquake'),claw=dex.moves.get('dragonclaw'),rock=dex.moves.get('rocktomb'),swords=dex.moves.get('swordsdance');
 const dc1=dcLadder(1).modifiers,dc2=dcLadder(2).modifiers;
 near(attackQuality(dex,garchomp,heatran,eq,dc1),.45*4);near(attackQuality(dex,garchomp,heatran,eq,dc2),.45*4*1.5);
 near(attackQuality(dex,garchomp,heatran,claw,dc2),.3*.5*1.5);near(attackQuality(dex,garchomp,talonflame,rock,dc2),.3*4);near(attackQuality(dex,garchomp,heatran,dex.moves.get('quickattack'),dc2),.15*.5);
 assert.equal(attackQuality(dex,garchomp,talonflame,eq,dc2),0);assert.equal(attackQuality(dex,garchomp,heatran,swords,dc2),0);
 const est=qualitativeEstimator({dex,ladder:dcLadder(2)}),d=est.damage(garchomp,heatran,eq);
 assert.equal(d.ko,0);assert.ok(d.qualitative);near(d.damage,.45*4*1.5);
 assert.deepEqual(est.damage(garchomp,{...heatran,fainted:true},eq),{damage:0,ko:0});
});

test('DC 3-4 primitive damage: power x type x STAB, then base stats, scaled by the fit',()=>{
 const garchomp={species:'Garchomp',types:['Dragon','Ground'],hp:100},amoonguss={species:'Amoonguss',types:['Grass','Poison'],hp:100};
 const eq=dex.moves.get('earthquake'),a=dex.species.get('Garchomp').baseStats,b=dex.species.get('Amoonguss').baseStats;
 const l3=dcLadder(3),l4=dcLadder(4);
 near(typeMultiplier(dex,'Ground',amoonguss),1);
 near(primitiveDamage(dex,garchomp,amoonguss,eq,l3.modifiers,l3.primitiveScale),l3.primitiveScale*100*1.5);
 near(primitiveDamage(dex,garchomp,amoonguss,eq,l4.modifiers,l4.primitiveScale),l4.primitiveScale*100*1.5*a.atk/b.def*100/b.hp);
 const est=primitiveEstimator({dex,ladder:l4}),d=est.damage(garchomp,{...amoonguss,hp:10},eq);
 assert.ok(d.ko>0&&d.ko<=1);near(d.ko,hitOutcome({rolls:d.rolls,accuracy:1},.1,1,l4.width).ko);
});

test('the perception wrapper widens KO chances and keeps expected damage',()=>{
 const base={damage:(p,q)=>({damage:.48,ko:0,rolls:Array.from({length:16},(_,i)=>.44+.08*i/15),accuracy:1}),metrics:()=>({})};
 assert.equal(perceiveEstimator(base,0),base);
 for(const width of [.05,.2]){
  const d=perceiveEstimator(base,width).damage({hp:100},{hp:50});
  near(d.damage,.48);near(d.ko,hitOutcome(d,.5,1,width).ko);assert.ok(d.ko>0&&d.ko<1);
 }
});

test('the estimator leaves out modifiers the trainer does not know',()=>{
 const own={name:'Garchomp',species:'Garchomp',hp:100,item:'Choice Band',ability:'Rough Skin',boosts:{atk:2},status:'brn',types:['Dragon','Ground']};
 const foe={name:'Incineroar',species:'Incineroar',hp:100,boosts:{},types:['Fire','Dark'],sheet:{species:'Incineroar',nature:'Careful',item:'assaultvest',ability:'intimidate',moves:['fakeout']}};
 const dnite={name:'Dragonite',species:'Dragonite',hp:100,boosts:{},types:['Dragon','Flying'],sheet:{species:'Dragonite',nature:'Adamant',item:'lumberry',ability:'multiscale',moves:['extremespeed']}};
 const view={phase:'move',field:{weather:'SunnyDay',conditions:{}},ownSideConditions:{},opponent:{sideConditions:{Reflect:1},pokemon:[foe,dnite]},activeOwn:[own,null],activeOpp:[foe,dnite],own:[own]};
 const sets=[{name:'Garchomp',species:'Garchomp',item:'Choice Band',ability:'Rough Skin',nature:'Jolly',evs:{hp:0,atk:32,def:0,spa:0,spd:0,spe:32},moves:['earthquake','dragonclaw','firefang']}];
 const eq=dex.moves.get('earthquake'),fire=dex.moves.get('firefang'),claw=dex.moves.get('dragonclaw');
 const dmg=(perception,q,m)=>{const e=estimator(view,sets,3,false,false,{perception});const d=e.damage(own,q,m);assert.equal(e.failures.length,0);return d.damage;};
 const all=dmg(null,foe,eq);
 near(dmg(dcLadder(20).modifiers,foe,eq),all);
 assert.ok(dmg({items:false},foe,eq)<all*.8,'Choice Band ignored');
 assert.ok(dmg({stages:false},foe,eq)<all*.6,'+2 ignored');
 assert.ok(dmg({burn:false},foe,eq)>all*1.8,'burn ignored');
 assert.ok(dmg({screens:false},foe,eq)>all*1.4,'Reflect ignored');
 assert.ok(dmg({weather:false},foe,fire)<dmg(null,foe,fire)*.8,'sun ignored');
 assert.ok(dmg({abilities:false},dnite,claw)>dmg(null,dnite,claw)*1.8,'Multiscale ignored');
});

const mon=(name,hp,spe,extra={})=>({name,species:'Garchomp',hp,types:['Normal'],stats:{hp:150,spe},boosts:{},...extra});
const run=({dc,perception,board,events,damage})=>{
 const config={...alpha5Config(profile(dc),resolveAlpha6Tuning()),damageWidth:0,...(perception?{perception}:{})};
 return simulateSequence({board,events,config,damage,speed:p=>p?.stats?.spe||0,damageCorrections:true});
};
const attack=(side,slot,target,extra={})=>({side,slot,kind:'attack',move:'tackle',priority:0,targets:[target],...extra});

test('the simulator at DC 1-2 estimates no HP loss, KOs or incoming damage',()=>{
 const board=[[mon('a',100,200),mon('b',100,150)],[mon('x',30,100),mon('y',100,50)]];
 const events=[attack(0,0,{side:1,slot:0}),attack(1,1,{side:0,slot:1})];
 const damage=()=>({rolls:[.9],accuracy:1,damage:.9});
 const exact=run({dc:20,board,events,damage}),none=run({dc:1,perception:{qualitative:true,survival:false,helpingHand:false},board,events,damage});
 assert.ok(exact.features.ko>0&&exact.features.incoming>0);
 assert.equal(none.features.ko,0);assert.equal(none.features.incoming,0);assert.equal(none.features.lost,0);near(none.features.damage,.9);
});

test('survival effects count only from BK 13; Helping Hand only from BK 9',()=>{
 assert.equal(dcLadder(20,{bk:12}).survival,false);assert.equal(dcLadder(3,{bk:13}).survival,true);
 assert.equal(dcLadder(20,{bk:8}).modifiers.helpingHand,false);assert.equal(dcLadder(5,{bk:9}).modifiers.helpingHand,true);
 const damage=()=>({rolls:[1.2],accuracy:1,damage:1.2});
 for(const [extra,label] of [[{item:'focussash'},'Sash'],[{ability:'sturdy'},'Sturdy']]){
  const board=[[mon('a',100,200),null],[mon('x',100,100,extra),null]],events=[attack(0,0,{side:1,slot:0})];
  assert.equal(run({dc:13,perception:{qualitative:false,survival:true,helpingHand:true},board,events,damage}).features.ko,0,label+' at BK 13');
  assert.equal(run({dc:12,perception:{qualitative:false,survival:false,helpingHand:true},board,events,damage}).features.ko,1,label+' at BK 12');
 }
 const half=()=>({rolls:[.6],accuracy:1,damage:.6}),berryBoard=[[mon('a',100,200),null],[mon('x',100,100,{item:'sitrusberry'}),null]];
 const berry=survival=>run({dc:survival?13:12,perception:{survival},board:berryBoard,events:[attack(0,0,{side:1,slot:0})],damage:half}).remaining[2].hp;
 near(berry(true),.65);near(berry(false),.4);
 const hh=[[mon('a',100,200),mon('b',100,250)],[mon('x',100,100),null]],hhEvents=[{side:0,slot:1,kind:'helpinghand',move:'helpinghand',priority:5},attack(0,0,{side:1,slot:0})];
 const low=()=>({rolls:[.4],accuracy:1,damage:.4});
 near(run({dc:9,perception:{helpingHand:true},board:hh,events:hhEvents,damage:low}).features.damage,.6);
 near(run({dc:8,perception:{helpingHand:false},board:hh,events:hhEvents,damage:low}).features.damage,.4);
});

let captured;
const capture=async()=>{
 if(captured)return captured;
 const team=championsPreset('Balance');let state;
 await doublesBattle({a:{id:'a',name:'A',team,skill:2},b:{id:'b',name:'B',team,skill:2},seed:7,agents:{a:DAMAGE_BENCHMARK_BASELINE,b:'greedy'},benchmarkOptionsByPlayer:{a:{captureDamageEvidence:true}},timeoutMs:120000,onBenchmarkDecision:ctx=>{
  if(ctx.playerId==='a'&&ctx.view.phase==='move'&&!ctx.view.forced&&ctx.view.turn>=3&&!state)state=structuredClone({view:(({debug,actions,...v})=>v)(ctx.view),actions:ctx.actions,sets:ctx.sets,history:ctx.history});
 }});
 assert.ok(state,'captured a late move decision');
 return captured=state;
};

test('the primary policy chooses at every tier and Battle Knowledge',async()=>{
 const state=await capture(),ids=new Set(state.actions.map(a=>a.id));
 for(const [dc,bk] of [[1,20],[2,1],[4,20],[8,20],[8,1],[9,20],[12,8],[13,20],[15,12],[16,20],[20,20],[20,1],[20,10]]){
  const out=chooseDoubles({...state,r:()=>.5,policy:PRIMARY_DOUBLES_POLICY,profile:profile(dc,bk)});
  assert.ok(ids.has(out.actionId),'DC '+dc+' BK '+bk);
 }
});

test('lower DC learns from the latest hits only, tempered',async()=>{
 const state=await capture(),prepare=dcLadder(20);
 const observations=ladder=>{
  const tracker=createBuildPosteriorTracker(),est=(v,s,e,c,l,o)=>estimator(v,s,e,c,l,o);
  const {summary}=tracker.observe({view:state.view,dex,sets:state.sets,estimator:est,...(ladder?{layer:ladder.prior.layer,window:ladder.evidence.window,temper:ladder.evidence.temper}:{})});
  return summary;
 };
 const all=observations(prepare),used=Object.values(all).map(x=>x.observations);
 assert.ok(used.some(n=>n>=2),'the captured state has repeated hits on one opponent: '+JSON.stringify(all));
 for(const dc of [5,9,13,14]){
  const l=dcLadder(dc),s=observations(l);
  for(const [k,x] of Object.entries(s))assert.ok(x.observations<=Math.min(l.evidence.window,all[k].observations),'DC '+dc+' '+k);
  if(l.evidence.window>0)assert.ok(Object.values(s).some(x=>x.observations>0),'DC '+dc+' reads its latest hits');
 }
});
