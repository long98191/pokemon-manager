// Alpha.6.5.8: the primary AI recognizes Encore and Taunt opportunities and
// priority blockers in its action evaluator. Each test plays a real battle
// against a scripted opponent up to the decision in question, then scores
// every legal plan of the captured state (benchmarkExhaustive) at several
// ratings. Long asked for recognition checks, not win rates (16 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {chooseDoubles} from '../src/ai/doubles-agent.mjs';
import {teamText} from '../src/teams/team-pool.mjs';
import {PRIMARY_DOUBLES_POLICY} from '../src/ai/doubles-policies.mjs';

const ev=(x={})=>({hp:0,atk:0,def:0,spa:0,spd:0,spe:0,...x});
const SETS={
 whimsicott:{species:'Whimsicott',ability:'Prankster',item:'Focus Sash',moves:['Encore','Taunt','Moonblast','Protect'],nature:'Timid',evs:ev({hp:2,spa:32,spe:32})},
 kingambitAI:{species:'Kingambit',ability:'Defiant',item:'Black Glasses',moves:['Kowtow Cleave','Sucker Punch','Iron Head','Protect'],nature:'Adamant',evs:ev({hp:32,atk:32,spd:2})},
 incineroar:{species:'Incineroar',ability:'Intimidate',item:'Sitrus Berry',moves:['Fake Out','Flare Blitz','Darkest Lariat','Protect'],nature:'Careful',evs:ev({hp:32,def:16,spd:18})},
 garchomp:{species:'Garchomp',ability:'Rough Skin',item:'Shell Bell',moves:['Protect','Dragon Claw','Earthquake','Rock Slide'],nature:'Jolly',evs:ev({hp:2,atk:32,spe:32})},
 scizor:{species:'Scizor',ability:'Technician',item:'Lum Berry',moves:['Bullet Punch','Close Combat','Swords Dance','Protect'],nature:'Adamant',evs:ev({hp:32,atk:32,def:2})},
 kingambit:{species:'Kingambit',ability:'Defiant',item:'Lum Berry',moves:['Swords Dance','Kowtow Cleave','Sucker Punch','Protect'],nature:'Adamant',evs:ev({hp:32,atk:32,spd:2})},
 sinistcha:{species:'Sinistcha',ability:'Hospitality',item:'Leftovers',moves:['Trick Room','Rage Powder','Matcha Gotcha','Life Dew'],nature:'Bold',evs:ev({hp:32,def:16,spd:18})},
 farigiraf:{species:'Farigiraf',ability:'Armor Tail',item:'Sitrus Berry',moves:['Trick Room','Psychic','Helping Hand','Protect'],nature:'Bold',evs:ev({hp:32,def:23,spd:11})},
 milotic:{species:'Milotic',ability:'Competitive',item:'Mystic Water',moves:['Icy Wind','Scald','Protect','Recover'],nature:'Bold',evs:ev({hp:32,def:21,spd:1,spe:12})},
 aerodactyl:{species:'Aerodactyl',ability:'Unnerve',item:'White Herb',moves:['Tailwind','Rock Slide','Dual Wingbeat','Protect'],nature:'Jolly',evs:ev({hp:2,atk:32,spe:32})},
 hatterene:{species:'Hatterene',ability:'Magic Bounce',item:'Fairy Feather',moves:['Trick Room','Psychic','Dazzling Gleam','Protect'],nature:'Quiet',evs:ev({hp:32,spa:32,def:2})},
};
// Six Pokemon a team: the four named (brought, in order) and two that stay home.
const team=(...names)=>teamText([...names,'milotic','aerodactyl'].map(n=>structuredClone(SETS[n])));
const AI=team('whimsicott','kingambitAI','incineroar','garchomp');
const profile=(r=20)=>({battling:{damageCalculation:r,battleKnowledge:r,prediction:r,teamSelection:r,tacticalCoordination:r},personality:{aggression:10,riskTolerance:10,predictionTendency:10,switchingTendency:10,setupPreference:10}});
const profileWith=(bk,tc)=>({...profile(12),battling:{...profile(12).battling,battleKnowledge:bk,tacticalCoordination:tc}});

// The scripted side's legal action that uses these moves (any target, no Mega).
const pick=(view,moves)=>{if(!moves)return view.actions[0].id;const a=view.actions.find(x=>x.parts?.length===moves.length&&x.parts.every((p,i)=>p.kind==='move'&&p.move===moves[i]&&!p.mega));assert.ok(a,'scripted action '+moves);return a.id;};
// Plays until the AI's move decision on `turn` and returns that state.
async function capture({opponent,script,turn}){
 let state=null;
 await doublesBattle({a:{id:'A',name:'AI',team:AI,battlerProfile:profile()},b:{id:'B',name:'Script',team:opponent,battlerProfile:profile()},seed:41,sheetMode:'open',manualId:'B',agents:{A:PRIMARY_DOUBLES_POLICY},tuningByPlayer:{A:'standard'},fixedPreview:{A:'1234'},timeoutMs:120000,benchmarkDecisionDiagnostics:false,
  onChoice:view=>{if(view.phase==='preview')return 'team 1234';if(state||view.turn>turn)return '__forfeit__';return pick(view,script[view.turn]);},
  onBenchmarkDecision:ctx=>{if(!state&&ctx.playerId==='A'&&ctx.view.phase==='move'&&!ctx.view.forced&&ctx.view.turn===turn)state=structuredClone({view:(({debug,actions,...v})=>v)(ctx.view),actions:ctx.actions,sets:ctx.sets,history:ctx.history});}});
 assert.ok(state,'captured the decision on turn '+turn);
 return state;
}
// Every legal plan scored, best first, with what each plan does.
function score(state,battlerProfile){
 const d=chooseDoubles({...state,r:()=>.5,policy:PRIMARY_DOUBLES_POLICY,profile:battlerProfile,diagnostics:true,benchmarkExhaustive:true});
 const parts=new Map(state.actions.map(a=>[a.id,a.parts||[]]));
 const rows=d.candidates.map(c=>({...c,parts:parts.get(c.actionId)}));
 const uses=(row,move,target)=>row.parts.some(p=>p.kind==='move'&&p.move===move&&(target==null||p.targetLoc===target));
 return {chosen:rows.find(x=>x.actionId===d.actionId),rows,uses,best:(move,target)=>rows.find(x=>uses(x,move,target))};
}

test('Encore a Pokemon that just used Swords Dance, but not a Dark type',{timeout:300000},async()=>{
 // Turn 1: Garchomp attacks, Scizor sets up. Turn 2: the AI decides; locking
 // Scizor into Swords Dance for the next turns beats every attack.
 const state=await capture({opponent:team('garchomp','scizor','incineroar','sinistcha'),script:{1:['rockslide','swordsdance']},turn:2});
 for(const r of [12,20]){
  const s=score(state,profile(r));
  assert.ok(s.uses(s.chosen,'encore',2),`rating ${r}: chose ${s.chosen.label}`);
  assert.ok(s.best('encore',2).features.support>0,'the lock is valued');
 }
 // Ally Encore is never a plan.
 assert.ok(!score(state,profile(20)).rows.some(x=>x.parts.some(p=>p.move==='encore'&&p.targetLoc<0)));
 // Kingambit is Dark: a Prankster Encore fails, and the AI knows it at every rating.
 const dark=await capture({opponent:team('garchomp','kingambit','incineroar','sinistcha'),script:{1:['protect','swordsdance']},turn:2});
 for(const r of [1,12,20]){const s=score(dark,profile(r));assert.equal(s.best('encore',2).features.support,0);assert.ok(!s.uses(s.chosen,'encore',2));}
});

test('Taunt the Trick Room setter, and the Taunt really stops Trick Room',{timeout:300000},async()=>{
 const opponent=team('sinistcha','garchomp','kingambit','incineroar');
 const state=await capture({opponent,script:{},turn:1});
 const s=score(state,profile(20));
 assert.ok(s.uses(s.chosen,'taunt',1),`chose ${s.chosen.label}`);
 // The real battle: Sinistcha's Trick Room fails after a Prankster Taunt.
 let log=[];
 await doublesBattle({a:{id:'A',name:'AI',team:AI,battlerProfile:profile()},b:{id:'B',name:'Script',team:opponent,battlerProfile:profile()},seed:41,sheetMode:'open',manualId:'B',agents:{A:PRIMARY_DOUBLES_POLICY},tuningByPlayer:{A:'standard'},fixedPreview:{A:'1234'},timeoutMs:120000,benchmarkDecisionDiagnostics:false,
  onChoice:view=>view.phase==='preview'?'team 1234':view.turn>=2?'__forfeit__':pick(view,['trickroom','protect']),onUpdate:()=>{}}).then(r=>{log=r.log;});
 assert.ok(log.some(l=>/^\|cant\|p2a: Sinistcha\|move: Taunt\|Trick Room/.test(l)),'Trick Room stopped by Taunt');
});

test('no Taunt into a target with no status moves, at any rating',{timeout:300000},async()=>{
 // Turn 1 against two attackers whose sheets show no status move but Protect;
 // Garchomp and Kingambit after Protect is used up still have nothing to deny.
 const opponent=team('garchomp','kingambitAI','incineroar','sinistcha');
 const state=await capture({opponent,script:{},turn:1});
 for(const [bk,tc] of [[1,1],[4,4],[8,8],[12,12],[20,20]]){
  const s=score(state,profileWith(bk,tc));
  assert.ok(!s.uses(s.chosen,'taunt'),`BK ${bk} TC ${tc}: chose ${s.chosen.label}`);
 }
});

test('priority blockers: no Prankster Taunt into an Armor Tail side once Battle Knowledge knows it',{timeout:300000},async()=>{
 const opponent=team('farigiraf','sinistcha','garchomp','kingambit');
 const state=await capture({opponent,script:{},turn:1});
 const known=score(state,profileWith(12,12)),unaware=score(state,profileWith(8,12));
 for(const target of [1,2]){
  assert.equal(known.best('taunt',target).features.support,0,'BK 12 knows Armor Tail stops it');
  assert.ok(unaware.best('taunt',target).features.support>0,'BK 8 expects it to work');
 }
 assert.ok(!known.uses(known.chosen,'taunt'),`BK 12 chose ${known.chosen.label}`);
});

test('Magic Bounce: no Taunt into Hatterene at Battle Knowledge 13+',{timeout:300000},async()=>{
 const opponent=team('hatterene','garchomp','kingambit','incineroar');
 const state=await capture({opponent,script:{},turn:1});
 const known=score(state,profileWith(13,12)),unaware=score(state,profileWith(12,12));
 assert.ok(known.best('taunt',1).features.support<0,'BK 13 expects the Taunt back');
 assert.ok(unaware.best('taunt',1).features.support>0,'BK 12 expects it to work');
});
