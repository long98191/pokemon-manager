// Alpha.6.5.10.1: sleep, poison and paralysis moves. The turn simulator used
// to know only Will-O-Wisp and Thunder Wave, so Sleep Powder did nothing
// wherever it was aimed and a plan that slept the AI's own partner tied with
// one that slept a foe (an in-game report: Venusaur Sleep Powdering its own
// Mega Charizard Y). Real players aim Sleep Powder at a foe every time.
import test from 'node:test';
import assert from 'node:assert/strict';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {chooseDoubles} from '../src/ai/doubles-agent.mjs';
import {teamText} from '../src/teams/team-pool.mjs';
import {PRIMARY_DOUBLES_POLICY} from '../src/ai/doubles-policies.mjs';
import {statusMoveLands,wakeChance} from '../src/ai/doubles-status-moves.mjs';

const near=(a,b,eps=1e-9)=>assert.ok(Math.abs(a-b)<eps,`${a} vs ${b}`);

test('sleep lasts one to three move attempts, so the chance to wake grows with each one spent asleep',()=>{
 assert.equal(wakeChance({status:'par'}),1);
 assert.equal(wakeChance({status:'slp',sleepChecks:0}),0);
 near(wakeChance({status:'slp',sleepChecks:1}),1/3);
 near(wakeChance({status:'slp'}),1/3);
 near(wakeChance({status:'slp',sleepChecks:2}),1/2);
 assert.equal(wakeChance({status:'slp',sleepChecks:3}),1);
 // Early Bird spends two attempts' worth of sleep each turn.
 near(wakeChance({status:'slp',sleepChecks:0,ability:'Early Bird'}),1/3);
 assert.equal(wakeChance({status:'slp',sleepChecks:1,ability:'Early Bird'}),1);
});

test('status moves follow the game\'s immunities',()=>{
 const mon=(types,x={})=>({species:'X',types,hp:100,...x}),venusaur=mon(['Grass','Poison']);
 assert.ok(statusMoveLands('Sleep Powder',mon(['Fire','Flying']),venusaur));
 assert.ok(!statusMoveLands('Sleep Powder',mon(['Grass']),venusaur),'powder misses Grass types');
 assert.ok(!statusMoveLands('Spore',mon(['Water'],{item:'Safety Goggles'}),venusaur),'Safety Goggles');
 assert.ok(!statusMoveLands('Spore',mon(['Water'],{ability:'Overcoat'}),venusaur),'Overcoat');
 assert.ok(statusMoveLands('Hypnosis',mon(['Grass']),venusaur),'Hypnosis is not a powder');
 assert.ok(!statusMoveLands('Hypnosis',mon(['Normal'],{ability:'Insomnia'}),venusaur));
 assert.ok(!statusMoveLands('Hypnosis',mon(['Normal']),venusaur,{conditions:{'Electric Terrain':1}}),'Electric Terrain keeps the grounded awake');
 assert.ok(statusMoveLands('Hypnosis',mon(['Normal','Flying']),venusaur,{conditions:{'Electric Terrain':1}}));
 assert.ok(!statusMoveLands('Toxic',mon(['Steel']),venusaur));
 assert.ok(statusMoveLands('Toxic',mon(['Steel']),mon(['Poison'],{ability:'Corrosion'})));
 assert.ok(!statusMoveLands('Glare',mon(['Electric']),venusaur));
 assert.ok(!statusMoveLands('Sleep Powder',mon(['Water'],{status:'par'}),venusaur),'one status at a time');
 assert.ok(!statusMoveLands('Sleep Powder',mon(['Steel'],{ability:'Good as Gold'}),venusaur));
 assert.ok(!statusMoveLands('Yawn',mon(['Water'],{volatiles:{Yawn:true}}),venusaur));
 assert.ok(!statusMoveLands('Thunder Wave',mon(['Ground']),venusaur));
});

// A real battle up to the AI's first move decision, then every legal plan scored.
const ev=(x={})=>({hp:0,atk:0,def:0,spa:0,spd:0,spe:0,...x});
const SETS={
 venusaur:{species:'Venusaur',ability:'Chlorophyll',item:'Sitrus Berry',moves:['Sludge Bomb','Energy Ball','Protect','Sleep Powder'],nature:'Modest',evs:ev({hp:32,def:7,spa:18,spe:9})},
 charizard:{species:'Charizard',ability:'Blaze',item:'Charizardite Y',moves:['Overheat','Heat Wave','Solar Beam','Protect'],nature:'Modest',evs:ev({hp:30,def:1,spa:15,spd:1,spe:19})},
 garchomp:{species:'Garchomp',ability:'Rough Skin',item:'Choice Scarf',moves:['Earthquake','Dragon Claw','Rock Slide','Iron Head'],nature:'Adamant',evs:ev({hp:4,atk:30,spe:32})},
 machamp:{species:'Machamp',ability:'No Guard',item:'Scope Lens',moves:['Bullet Punch','Dynamic Punch','Stone Edge','Bulk Up'],nature:'Adamant',evs:ev({hp:32,atk:32,spd:2})},
 archaludon:{species:'Archaludon',ability:'Stamina',item:'Leftovers',moves:['Electro Shot','Flash Cannon','Dragon Pulse','Protect'],nature:'Modest',evs:ev({hp:32,def:19,spa:15})},
 incineroar:{species:'Incineroar',ability:'Intimidate',item:'Shuca Berry',moves:['Fake Out','Flare Blitz','Parting Shot','Darkest Lariat'],nature:'Adamant',evs:ev({hp:32,atk:32,spe:2})},
 scizor:{species:'Scizor',ability:'Technician',item:'Lum Berry',moves:['Bullet Punch','Close Combat','Swords Dance','Protect'],nature:'Adamant',evs:ev({hp:32,atk:32,def:2})},
 milotic:{species:'Milotic',ability:'Competitive',item:'Mystic Water',moves:['Icy Wind','Scald','Protect','Recover'],nature:'Bold',evs:ev({hp:32,def:21,spd:1,spe:12})},
 aerodactyl:{species:'Aerodactyl',ability:'Unnerve',item:'White Herb',moves:['Tailwind','Rock Slide','Dual Wingbeat','Protect'],nature:'Jolly',evs:ev({hp:2,atk:32,spe:32})},
};
const team=(...names)=>teamText([...names,'milotic','aerodactyl'].map(n=>structuredClone(SETS[n])));
const profile=r=>({battling:{damageCalculation:r,battleKnowledge:r,prediction:r,teamSelection:r,tacticalCoordination:r},personality:{aggression:10,riskTolerance:10,predictionTendency:10,switchingTendency:10,setupPreference:10}});
async function capture(){
 let state=null;
 await doublesBattle({a:{id:'A',name:'AI',team:team('venusaur','charizard','garchomp','machamp'),battlerProfile:profile(12)},b:{id:'B',name:'Script',team:team('archaludon','incineroar','scizor','garchomp'),battlerProfile:profile(12)},seed:43,sheetMode:'open',manualId:'B',agents:{A:PRIMARY_DOUBLES_POLICY},tuningByPlayer:{A:'standard'},fixedPreview:{A:'1234'},timeoutMs:120000,benchmarkDecisionDiagnostics:false,
  onChoice:view=>view.phase==='preview'?'team 1234':state||view.turn>1?'__forfeit__':view.actions[0].id,
  onBenchmarkDecision:ctx=>{if(!state&&ctx.playerId==='A'&&ctx.view.phase==='move'&&!ctx.view.forced)state=structuredClone({view:(({debug,actions,...v})=>v)(ctx.view),actions:ctx.actions,sets:ctx.sets,history:ctx.history});}});
 assert.ok(state,'captured the first move decision');
 return state;
}
function score(state,policy,r){
 const d=chooseDoubles({...state,r:()=>.5,policy,profile:profile(r),diagnostics:true,benchmarkExhaustive:true});
 const parts=new Map(state.actions.map(a=>[a.id,a.parts||[]]));
 const rows=d.candidates.map(c=>({...c,parts:parts.get(c.actionId)}));
 const sleep=t=>rows.filter(x=>x.parts.some(p=>p.move==='sleeppowder'&&(t>0?p.targetLoc===t:p.targetLoc<0)));
 return {chosen:rows.find(x=>x.actionId===d.actionId),rows,sleep};
}

test('Venusaur never puts its partner to sleep; the previous AI saw Sleep Powder at the partner and at a foe as equal',{timeout:300000},async()=>{
 const state=await capture();
 // The previous primary: Sleep Powder does nothing in the simulator, so the
 // same partner move scores the same with Sleep Powder at the ally or at Incineroar.
 const old=score(state,'attributes-fixed-damage',12),same=(x,y)=>JSON.stringify(x.parts.filter(p=>p.move!=='sleeppowder'))===JSON.stringify(y.parts.filter(p=>p.move!=='sleeppowder'));
 const ally=old.sleep(-2);assert.ok(ally.length,'the previous AI considered Sleep Powder at the partner');
 const pair=ally.map(a=>[a,old.sleep(2).find(f=>same(a,f))]).find(([,f])=>f);
 assert.ok(pair,'paired plans');near(pair[0].score,pair[1].score,1e-6);
 for(const r of [1,12,20]){
  const s=score(state,PRIMARY_DOUBLES_POLICY,r);
  assert.equal(s.sleep(-2).length,0,`rating ${r}: no plan sleeps the partner`);
  assert.ok(!s.chosen.parts.some(p=>p.move==='sleeppowder'&&p.targetLoc<0),`rating ${r}: chose ${s.chosen.label}`);
  // Sleeping a foe that has not moved yet is worth something now.
  const best=Math.max(...s.sleep(1).map(x=>x.features.support));
  assert.ok(best>0,`rating ${r}: Sleep Powder support ${best}`);
 }
});

test('without a sleep, poison or paralysis move in the game, the primary plays exactly like the 6.5.10 primary',{timeout:300000},async()=>{
 const play=policy=>doublesBattle({a:{id:'A',name:'A',team:team('charizard','garchomp','machamp','scizor'),battlerProfile:profile(12)},b:{id:'B',name:'B',team:team('archaludon','incineroar','scizor','garchomp'),battlerProfile:profile(12)},seed:43,sheetMode:'open',agents:{A:policy,B:policy},tuningByPlayer:{A:'standard',B:'standard'},timeoutMs:120000});
 const [now,before]=[await play(PRIMARY_DOUBLES_POLICY),await play('attributes-fixed-damage')];
 assert.equal(now.aiStats.errors,0);assert.ok(now.turns>2);
 assert.deepEqual(now.log,before.log);
});
