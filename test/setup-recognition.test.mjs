// Alpha.6.5.14: in real battle states the primary AI prices a setup move by
// what faces it. Scripted opponent, every legal plan scored (benchmarkExhaustive).
import test from 'node:test';
import assert from 'node:assert/strict';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {chooseDoubles} from '../src/ai/doubles-agent.mjs';
import {teamText} from '../src/teams/team-pool.mjs';
import {PRIMARY_DOUBLES_POLICY} from '../src/ai/doubles-policies.mjs';

const ev=(x={})=>({hp:0,atk:0,def:0,spa:0,spd:0,spe:0,...x});
const SETS={
 scizor:{species:'Scizor',ability:'Technician',item:'Lum Berry',moves:['Bullet Punch','Close Combat','Swords Dance','Protect'],nature:'Adamant',evs:ev({hp:32,atk:32,def:2})},
 sinistcha:{species:'Sinistcha',ability:'Hospitality',item:'Leftovers',moves:['Protect','Rage Powder','Matcha Gotcha','Life Dew'],nature:'Bold',evs:ev({hp:32,def:16,spd:18})},
 garchomp:{species:'Garchomp',ability:'Rough Skin',item:'Shell Bell',moves:['Protect','Dragon Claw','Earthquake','Rock Slide'],nature:'Jolly',evs:ev({hp:2,atk:32,spe:32})},
 kingambit:{species:'Kingambit',ability:'Defiant',item:'Black Glasses',moves:['Protect','Kowtow Cleave','Sucker Punch','Iron Head'],nature:'Adamant',evs:ev({hp:32,atk:32,spd:2})},
 incineroar:{species:'Incineroar',ability:'Intimidate',item:'Sitrus Berry',moves:['Fake Out','Flare Blitz','Darkest Lariat','Protect'],nature:'Adamant',evs:ev({hp:32,atk:32,spd:2})},
 milotic:{species:'Milotic',ability:'Competitive',item:'Mystic Water',moves:['Icy Wind','Scald','Protect','Recover'],nature:'Bold',evs:ev({hp:32,def:21,spd:1,spe:12})},
 aerodactyl:{species:'Aerodactyl',ability:'Unnerve',item:'White Herb',moves:['Tailwind','Rock Slide','Dual Wingbeat','Protect'],nature:'Jolly',evs:ev({hp:2,atk:32,spe:32})},
};
const team=(...names)=>teamText(names.map(n=>structuredClone(SETS[n])));
const AI=team('sinistcha','scizor','garchomp','kingambit','milotic','aerodactyl');
const profile=(r=12)=>({battling:{damageCalculation:r,battleKnowledge:r,prediction:r,teamSelection:r,tacticalCoordination:r},personality:{aggression:10,riskTolerance:10,predictionTendency:10,switchingTendency:10,setupPreference:10}});
async function capture(opponent){
 let state=null;
 await doublesBattle({a:{id:'A',name:'AI',team:AI,battlerProfile:profile()},b:{id:'B',name:'Script',team:opponent,battlerProfile:profile()},seed:41,sheetMode:'open',manualId:'B',agents:{A:PRIMARY_DOUBLES_POLICY},tuningByPlayer:{A:'standard'},fixedPreview:{A:'1234'},timeoutMs:120000,
  onChoice:view=>view.phase==='preview'?'team 1234':'__forfeit__',
  onBenchmarkDecision:ctx=>{if(!state&&ctx.playerId==='A'&&ctx.view.phase==='move'&&!ctx.view.forced)state=structuredClone({view:(({debug,actions,...v})=>v)(ctx.view),actions:ctx.actions,sets:ctx.sets,history:ctx.history});}});
 assert.ok(state);return state;
}
function plans(state,policy=PRIMARY_DOUBLES_POLICY,r=12,exhaustive=true){
 const d=chooseDoubles({...state,r:()=>.5,policy,profile:profile(r),diagnostics:true,benchmarkExhaustive:exhaustive}),parts=new Map(state.actions.map(a=>[a.id,a.parts||[]]));
 return d.candidates.map(c=>({...c,parts:parts.get(c.actionId)}));
}
const find=(rows,a,b)=>rows.find(x=>x.parts[0]?.move===a&&x.parts[1]?.move===b&&!x.parts.some(p=>p.mega));

test('Swords Dance is worth more behind Rage Powder, and less to a Pokemon about to fall',{timeout:300000},async()=>{
 const state=await capture(team('garchomp','kingambit','milotic','aerodactyl','scizor','sinistcha'));
 const rows=plans(state),gain=(rs,partner)=>find(rs,partner,'swordsdance').features.support-find(rs,partner,'protect').features.support;
 assert.ok(gain(rows,'ragepowder')>gain(rows,'matchagotcha'),`${gain(rows,'ragepowder')} against ${gain(rows,'matchagotcha')}`);
 assert.ok(gain(rows,'matchagotcha')>0);
 const before=plans(state,'attributes-redirection');
 assert.ok(gain(before,'ragepowder')<=gain(before,'matchagotcha')+1e-9,'the baseline saw no difference');
 const weak=structuredClone(state);for(const p of [...weak.view.own,...weak.view.activeOwn])if(p?.species==='Scizor')p.hp=12;
 assert.ok(gain(plans(weak),'matchagotcha')<.5*gain(rows,'matchagotcha'));
});

test('no Swords Dance in front of Fire types that knock Scizor out',{timeout:300000},async()=>{
 const state=await capture(team('incineroar','garchomp','milotic','aerodactyl','scizor','sinistcha'));
 for(const r of [12,20]){const best=plans(state,PRIMARY_DOUBLES_POLICY,r)[0];assert.notEqual(best.parts[1]?.move,'swordsdance',best.label);}
});

// Alpha.6.5.15: the plans the AI simulates on its own (no exhaustive search).
test('from Tactical Coordination 13 the AI simulates a combo behind Rage Powder',{timeout:300000},async()=>{
 const state=await capture(team('garchomp','kingambit','milotic','aerodactyl','scizor','sinistcha')),has=(policy,r)=>!!find(plans(state,policy,r,false),'ragepowder','swordsdance');
 assert.ok(has(PRIMARY_DOUBLES_POLICY,13)&&has(PRIMARY_DOUBLES_POLICY,20));
 assert.equal(plans(state,PRIMARY_DOUBLES_POLICY,13,false).length,12);
 for(const r of [1,12])assert.deepEqual(plans(state,PRIMARY_DOUBLES_POLICY,r,false).map(x=>x.actionId),plans(state,'attributes-setup-price',r,false).map(x=>x.actionId));
});

// A read shows the foe's real action, so a setup move can turn up that no sheet
// or threat list names. It used to stop the battle when no other Pokemon on the
// field had a setup move.
test('a setup move known only from a read is priced like any other',{timeout:300000},async()=>{
 const state=await capture(team('scizor','garchomp','milotic','aerodactyl','kingambit','sinistcha')),v=state.view;
 for(const p of [...v.activeOwn,...v.own])p.moves=(p.moves||[]).filter(m=>!/swords\s*dance/i.test(typeof m==='string'?m:m?.id||m?.move||''));
 for(const p of [...v.activeOpp,...v.opponent.pokemon]){delete p.sheet;p.revealedMoves=[];}
 const read=move=>chooseDoubles({...state,r:()=>.5,policy:PRIMARY_DOUBLES_POLICY,profile:profile(20),diagnostics:true,benchmarkExhaustive:true,readAction:{parts:[{slot:0,kind:'move',move},{slot:1,kind:'pass'}]}}).candidates;
 const support=rows=>Math.max(...rows.map(x=>x.features.support));
 assert.ok(support(read('swordsdance'))<support(read('protect')),'the foe\'s boost costs our plans');
});
