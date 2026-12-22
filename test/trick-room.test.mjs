// Alpha.6.5.11: the AI sets its own Trick Room. Before this the room was worth
// a flat 0.06 x Battle Knowledge skill whether or not the AI's side was slower,
// so it set the room on 5% of the sides that brought it (real players 31%),
// and using Trick Room while its own room was up (which ends it) scored as the
// same bonus. Long asked for recognition tests, not win rates.
import test from 'node:test';
import assert from 'node:assert/strict';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {DoublesObservation} from '../src/battle/doubles-observation.mjs';
import {championsDex} from '../src/teams/champions-engine.mjs';
import {chooseDoubles} from '../src/ai/doubles-agent.mjs';
import {teamText} from '../src/teams/team-pool.mjs';
import {PRIMARY_DOUBLES_POLICY} from '../src/ai/doubles-policies.mjs';
import {raceWeight,pairSwing,roomKnowledge,roomForesight,roomState,ROOM_TURNS,TRICK_ROOM_WEIGHTS} from '../src/ai/doubles-trick-room.mjs';

const BASELINE='attributes-status-moves';
const near=(a,b,eps=1e-9)=>assert.ok(Math.abs(a-b)<eps,`${a} vs ${b}`);

test('a KO on the first hit denies a whole action; later or never, less or nothing',()=>{
 assert.equal(raceWeight(1),1);
 near(raceWeight(2),TRICK_ROOM_WEIGHTS.discount);
 assert.ok(raceWeight(4)>0&&raceWeight(4)<raceWeight(3));
 assert.equal(raceWeight(ROOM_TURNS+1),0,'a KO the room does not last for');
 assert.equal(raceWeight(Infinity),0);
 // Both sides one-shot each other: moving first is worth both actions.
 const hit=dmg=>({dmg,value:dmg});
 near(pairSwing({xy:hit(1),yx:hit(1),outX:1,outY:1,hpX:1,hpY:1}),2);
 // Neither can hurt the other: order does not matter.
 assert.equal(pairSwing({xy:hit(0),yx:hit(0),outX:1,outY:1,hpX:1,hpY:1}),0);
});

test('Battle Knowledge decides what the trainer prices; Tactical Coordination how much of it',()=>{
 assert.deepEqual([1,4,5,8,9,12,13,20].map(r=>{const k=roomKnowledge(r);return [k.leads,k.bench,k.modifiers];}),
  [[false,false,false],[false,false,false],[true,false,false],[true,false,false],[true,true,false],[true,true,false],[true,true,true],[true,true,true]]);
 assert.equal(roomForesight(1),.5);assert.equal(roomForesight(20),1);
});

test('the view records who set the room and when, and the turns of it left',()=>{
 const o=new DoublesObservation('p1',championsDex);
 for(const l of ['|turn|3','|-fieldstart|move: Trick Room|[of] p1a: Hatterene'])o.ingest(l);
 assert.deepEqual(o.fieldStarts['Trick Room'],{turn:3,side:'p1'});
 assert.equal(o.field.conditions['Trick Room'],true,'other code still tests the flag');
 const view=turn=>({turn,perspective:'p1',field:o.field,fieldStarts:o.fieldStarts});
 assert.deepEqual(roomState(view(4)),{owner:'own',left:4});
 assert.deepEqual(roomState(view(7)),{owner:'own',left:1});
 assert.equal(roomState({...view(4),perspective:'p2'}).owner,'opponent');
 o.ingest('|-fieldend|move: Trick Room');
 assert.equal(o.fieldStarts['Trick Room'],undefined);assert.equal(roomState(view(8)),null);
});

// Real battles up to a decision, then every legal plan scored.
const ev=(x={})=>({hp:0,atk:0,def:0,spa:0,spd:0,spe:0,...x});
const SETS={
 hatterene:{species:'Hatterene',ability:'Magic Bounce',item:'Fairy Feather',moves:['Trick Room','Psychic','Dazzling Gleam','Protect'],nature:'Quiet',evs:ev({hp:32,spa:32,def:2})},
 kingambit:{species:'Kingambit',ability:'Defiant',item:'Lum Berry',moves:['Swords Dance','Kowtow Cleave','Sucker Punch','Protect'],nature:'Adamant',evs:ev({hp:32,atk:32,spd:2})},
 sinistcha:{species:'Sinistcha',ability:'Hospitality',item:'Leftovers',moves:['Trick Room','Rage Powder','Matcha Gotcha','Life Dew'],nature:'Bold',evs:ev({hp:32,def:16,spd:18})},
 incineroar:{species:'Incineroar',ability:'Intimidate',item:'Sitrus Berry',moves:['Fake Out','Flare Blitz','Darkest Lariat','Protect'],nature:'Careful',evs:ev({hp:32,def:16,spd:18})},
 farigiraf:{species:'Farigiraf',ability:'Armor Tail',item:'Sitrus Berry',moves:['Trick Room','Psychic','Helping Hand','Protect'],nature:'Bold',evs:ev({hp:32,def:23,spd:11})},
 garchomp:{species:'Garchomp',ability:'Rough Skin',item:'Shell Bell',moves:['Protect','Dragon Claw','Earthquake','Rock Slide'],nature:'Jolly',evs:ev({hp:2,atk:32,spe:32})},
 basculegion:{species:'Basculegion',ability:'Adaptability',item:'Choice Scarf',moves:['Wave Crash','Last Respects','Aqua Jet','Flip Turn'],nature:'Jolly',evs:ev({hp:32,atk:32,spe:2})},
 scizor:{species:'Scizor',ability:'Technician',item:'Lum Berry',moves:['Bullet Punch','Close Combat','Swords Dance','Protect'],nature:'Adamant',evs:ev({hp:32,atk:32,def:2})},
 kingambitB:{species:'Kingambit',ability:'Defiant',item:'Black Glasses',moves:['Kowtow Cleave','Sucker Punch','Iron Head','Protect'],nature:'Adamant',evs:ev({hp:32,atk:32,spd:2})},
 milotic:{species:'Milotic',ability:'Competitive',item:'Mystic Water',moves:['Icy Wind','Scald','Protect','Recover'],nature:'Bold',evs:ev({hp:32,def:21,spd:1,spe:12})},
 aerodactyl:{species:'Aerodactyl',ability:'Unnerve',item:'White Herb',moves:['Tailwind','Rock Slide','Dual Wingbeat','Protect'],nature:'Jolly',evs:ev({hp:2,atk:32,spe:32})},
};
// Six Pokemon a team: the four named (brought, in order) and two that stay home.
const team=(...names)=>teamText([...names,'milotic','aerodactyl'].map(n=>structuredClone(SETS[n])));
const profile=r=>({battling:{damageCalculation:r,battleKnowledge:r,prediction:r,teamSelection:r,tacticalCoordination:r},personality:{aggression:10,riskTolerance:10,predictionTendency:10,switchingTendency:10,setupPreference:10}});
const SLOW=team('hatterene','kingambit','sinistcha','incineroar'),FAST=team('garchomp','basculegion','scizor','kingambitB');
// The AI's state at its move decision on turn `turn`; the scripted side plays
// its first listed action (or the one `pick` names) until then.
async function capture(ai,script,{turn=1,seed=41,rating=20,pick=null}={}){
 let state=null;
 await doublesBattle({a:{id:'A',name:'AI',team:ai,battlerProfile:profile(rating)},b:{id:'B',name:'Script',team:script,battlerProfile:profile(12)},seed,sheetMode:'open',manualId:'B',agents:{A:PRIMARY_DOUBLES_POLICY},tuningByPlayer:{A:'standard'},fixedPreview:{A:'1234'},timeoutMs:120000,
  onChoice:view=>view.phase==='preview'?'team 1234':state||view.turn>turn?'__forfeit__':(pick&&view.actions.find(pick)||view.actions[0]).id,
  onBenchmarkDecision:ctx=>{if(!state&&ctx.playerId==='A'&&ctx.view.phase==='move'&&!ctx.view.forced&&ctx.view.turn===turn)state=structuredClone({view:(({debug,actions,...v})=>v)(ctx.view),actions:ctx.actions,sets:ctx.sets,history:ctx.history});}});
 assert.ok(state,`captured the AI's turn ${turn} decision`);
 return state;
}
function score(state,r,policy=PRIMARY_DOUBLES_POLICY){
 const d=chooseDoubles({...state,r:()=>.5,policy,profile:profile(r),diagnostics:true,benchmarkExhaustive:true});
 const labels=new Map(state.actions.map(a=>[a.id,a.label])),parts=new Map(state.actions.map(a=>[a.id,a.parts||[]]));
 const rows=d.candidates.map(c=>({...c,label:labels.get(c.actionId),parts:parts.get(c.actionId)})).sort((a,b)=>b.score-a.score);
 const room=rows.filter(x=>x.parts.some(p=>p.move==='trickroom'));
 return {d,rows,room,chosen:rows.find(x=>x.actionId===d.actionId),price:d.config.room?.price,rank:room.length?rows.indexOf(room[0])+1:null};
}

test('a slow lead sets Trick Room against faster foes; a fast lead does not',{timeout:300000},async()=>{
 const slow=await capture(SLOW,FAST);
 // The previous primary: the room is a small flat bonus and loses to attacking.
 const old=score(slow,12,BASELINE);
 assert.ok(old.rank>5,`previous primary ranks Trick Room ${old.rank}`);
 for(const r of [12,20]){const s=score(slow,r);
  assert.ok(s.price>1,`rating ${r}: price ${s.price}`);
  assert.ok(s.chosen.parts.some(p=>p.move==='trickroom'),`rating ${r}: chose ${s.chosen.label}`);}
 const bk5=score(slow,5);assert.ok(bk5.rank<=3,`BK 5 ranks Trick Room ${bk5.rank}`);
 // BK 1-4: a flat value because the brought team is slower.
 const bk1=score(slow,1);assert.ok(bk1.d.config.room.flat&&bk1.d.config.room.slower);near(bk1.price,TRICK_ROOM_WEIGHTS.flat*roomForesight(1));

 const fast=await capture(team('farigiraf','garchomp','basculegion','scizor'),team('hatterene','kingambitB','sinistcha','incineroar'));
 for(const r of [5,12,20]){const s=score(fast,r);
  assert.ok(s.price<0,`rating ${r}: price ${s.price}`);
  assert.ok(s.room[0].score<s.rows[0].score,`rating ${r}: best Trick Room plan ${s.room[0]?.label} ${s.room[0]?.score} vs ${s.rows[0].label} ${s.rows[0].score}`);}
});

test('no trainer reverses its own room, and a slow side sets it again once it ends',{timeout:300000},async()=>{
 // The scripted side Protects with both on turn 1, so the setter is healthy on turn 2.
 const state=await capture(SLOW,team('garchomp','scizor','basculegion','kingambitB'),{turn:2,pick:a=>a.parts?.every(p=>p.kind==='move'&&p.move==='protect')});
 assert.equal(roomState(state.view)?.owner,'own','the AI set the room on turn 1');
 for(const r of [1,12,20])assert.equal(score(state,r).room.length,0,`rating ${r}: no plan uses Trick Room under its own room`);
 // The previous primary scored ending its own room as a bonus.
 const old=score(state,20,BASELINE);
 assert.ok(old.room.length&&old.room[0].features.support>0,'previous primary: Trick Room under its own room scored as support');
 // The same board once the room has ended.
 const {['Trick Room']:_,...conditions}=state.view.field.conditions,ended={...state,view:{...state.view,field:{...state.view.field,conditions},fieldStarts:{}}};
 for(const r of [12,20]){const s=score(ended,r);assert.ok(s.price>0&&s.rank<=2,`rating ${r}: price ${s.price}, rank ${s.rank}`);}
});

test('the room goes to the setter that will get it up',{timeout:300000},async()=>{
 // Hatterene faces Incineroar's Fake Out; Sinistcha is safe to set the room.
 const state=await capture(team('hatterene','sinistcha','kingambit','incineroar'),team('incineroar','scizor','garchomp','basculegion'));
 for(const r of [12,20]){const s=score(state,r),by=slot=>s.room.filter(x=>x.parts.filter(p=>p.move==='trickroom').length===1&&x.parts[slot]?.move==='trickroom');
  const sup=xs=>Math.max(...xs.map(x=>x.features.support));
  assert.ok(sup(by(1))>2*sup(by(0)),`rating ${r}: Sinistcha's room ${sup(by(1))} vs Hatterene's ${sup(by(0))}`);
  assert.ok(s.chosen.parts[1]?.move==='trickroom',`rating ${r}: chose ${s.chosen.label}`);
  assert.ok(!s.room.some(x=>x.parts.every(p=>p.move==='trickroom')),'never sets the room and ends it in one turn');}
});

test('without Trick Room in the game, the primary plays exactly like the 6.5.10.1 primary',{timeout:300000},async()=>{
 const play=policy=>doublesBattle({a:{id:'A',name:'A',team:team('garchomp','basculegion','scizor','kingambitB'),battlerProfile:profile(12)},b:{id:'B',name:'B',team:team('kingambitB','incineroar','garchomp','scizor'),battlerProfile:profile(12)},seed:43,sheetMode:'open',agents:{A:policy,B:policy},tuningByPlayer:{A:'standard',B:'standard'},timeoutMs:120000});
 const [now,before]=[await play(PRIMARY_DOUBLES_POLICY),await play(BASELINE)];
 assert.equal(now.aiStats.errors,0);assert.ok(now.turns>2);
 assert.deepEqual(now.log,before.log);
});
