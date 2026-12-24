// Alpha.6.5.8: the primary AI recognizes Encore and Taunt opportunities and
// priority blockers in its action evaluator (6.5.9.1: Disable, 6.5.9.2: Imprison). Each test plays a real battle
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
 // No setup move: since 6.5.14 one is priced, which the older primaries do not do.
 scizorNoSetup:{species:'Scizor',ability:'Technician',item:'Lum Berry',moves:['Bullet Punch','Close Combat','X-Scissor','Protect'],nature:'Adamant',evs:ev({hp:32,atk:32,def:2})},
 kingambit:{species:'Kingambit',ability:'Defiant',item:'Lum Berry',moves:['Swords Dance','Kowtow Cleave','Sucker Punch','Protect'],nature:'Adamant',evs:ev({hp:32,atk:32,spd:2})},
 sinistcha:{species:'Sinistcha',ability:'Hospitality',item:'Leftovers',moves:['Trick Room','Rage Powder','Matcha Gotcha','Life Dew'],nature:'Bold',evs:ev({hp:32,def:16,spd:18})},
 // The Disable tests' own Sinistcha leaves Trick Room home: since 6.5.11 the AI
 // sets its own room, which would change how their scripted turns play out.
 sinistchaAI:{species:'Sinistcha',ability:'Hospitality',item:'Leftovers',moves:['Protect','Rage Powder','Matcha Gotcha','Life Dew'],nature:'Bold',evs:ev({hp:32,def:16,spd:18})},
 farigiraf:{species:'Farigiraf',ability:'Armor Tail',item:'Sitrus Berry',moves:['Trick Room','Psychic','Helping Hand','Protect'],nature:'Bold',evs:ev({hp:32,def:23,spd:11})},
 milotic:{species:'Milotic',ability:'Competitive',item:'Mystic Water',moves:['Icy Wind','Scald','Protect','Recover'],nature:'Bold',evs:ev({hp:32,def:21,spd:1,spe:12})},
 aerodactyl:{species:'Aerodactyl',ability:'Unnerve',item:'White Herb',moves:['Tailwind','Rock Slide','Dual Wingbeat','Protect'],nature:'Jolly',evs:ev({hp:2,atk:32,spe:32})},
 farigirafAI:{species:'Farigiraf',ability:'Armor Tail',item:'Leftovers',moves:['Imprison','Trick Room','Hyper Voice','Helping Hand'],nature:'Quiet',evs:ev({hp:32,spa:32,def:2})},
 sableye:{species:'Sableye',ability:'Prankster',item:'Mental Herb',moves:['Disable','Night Shade','Fake Out','Protect'],nature:'Careful',evs:ev({hp:32,def:16,spd:18})},
 basculegion:{species:'Basculegion',ability:'Adaptability',item:'Choice Scarf',moves:['Wave Crash','Last Respects','Aqua Jet','Flip Turn'],nature:'Jolly',evs:ev({hp:32,atk:32,spe:2})},
 hatterene:{species:'Hatterene',ability:'Magic Bounce',item:'Fairy Feather',moves:['Trick Room','Psychic','Dazzling Gleam','Protect'],nature:'Quiet',evs:ev({hp:32,spa:32,def:2})},
};
// Six Pokemon a team: the four named (brought, in order) and two that stay home.
const team=(...names)=>teamText([...names,'milotic','aerodactyl'].map(n=>structuredClone(SETS[n])));
const AI=team('whimsicott','kingambitAI','incineroar','garchomp'),DISABLER=team('sableye','sinistchaAI','incineroar','garchomp'),JAILER=team('farigirafAI','kingambitAI','incineroar','garchomp');
// Since 6.5.12 stopping a room is worth something only when the room would
// hurt us: the Imprison tests lead Farigiraf and Incineroar against a slower
// setter (Hatterene and Kingambit).
const JAILER_FAST=team('farigirafAI','incineroar','kingambitAI','garchomp'),SLOW_SETTER=team('hatterene','kingambit','sinistcha','incineroar');
const profile=(r=20)=>({battling:{damageCalculation:r,battleKnowledge:r,prediction:r,teamSelection:r,tacticalCoordination:r},personality:{aggression:10,riskTolerance:10,predictionTendency:10,switchingTendency:10,setupPreference:10}});
const profileWith=(bk,tc)=>({...profile(12),battling:{...profile(12).battling,battleKnowledge:bk,tacticalCoordination:tc}});

// The scripted side's legal action that uses these moves (any target, no Mega).
const pick=(view,moves)=>{if(!moves)return view.actions[0].id;const a=view.actions.find(x=>x.parts?.length===moves.length&&x.parts.every((p,i)=>p.kind==='move'&&p.move===moves[i]&&!p.mega));assert.ok(a,'scripted action '+moves);return a.id;};
// Plays until the AI's move decision on `turn` and returns that state.
// policy plays the turns before it (the state is always scored by the primary
// unless a test says otherwise).
async function capture({opponent,script,turn,ai=AI,aiProfile=profile(),policy=PRIMARY_DOUBLES_POLICY}){
 let state=null;
 await doublesBattle({a:{id:'A',name:'AI',team:ai,battlerProfile:aiProfile},b:{id:'B',name:'Script',team:opponent,battlerProfile:profile()},seed:41,sheetMode:'open',manualId:'B',agents:{A:policy},tuningByPlayer:{A:'standard'},fixedPreview:{A:'1234'},timeoutMs:120000,benchmarkDecisionDiagnostics:false,
  onChoice:view=>{if(view.phase==='preview')return 'team 1234';if(state||view.turn>turn)return '__forfeit__';return view.forced?view.actions[0].id:pick(view,script[view.turn]);},
  onBenchmarkDecision:ctx=>{if(!state&&ctx.playerId==='A'&&ctx.view.phase==='move'&&!ctx.view.forced&&ctx.view.turn===turn)state=structuredClone({view:(({debug,actions,...v})=>v)(ctx.view),actions:ctx.actions,sets:ctx.sets,history:ctx.history});}});
 assert.ok(state,'captured the decision on turn '+turn);
 return state;
}
// The same plan with Protect in place of slot 0's move: since 6.5.12 an
// opposing Trick Room adds support to every plan, so a move's own support is
// measured against this control.
const control=(s,row)=>s.rows.find(x=>x.parts[0]?.kind==='move'&&x.parts[0].move==='protect'&&x.parts[1]?.kind===row.parts[1]?.kind&&x.parts[1]?.move===row.parts[1]?.move&&x.parts[1]?.targetLoc===row.parts[1]?.targetLoc&&x.parts[1]?.teamSlot===row.parts[1]?.teamSlot);
const own=(s,row)=>row.features.support-control(s,row).features.support;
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
 const state=await capture({opponent:team('garchomp','scizor','incineroar','sinistcha'),script:{1:['rockslide','swordsdance']},turn:2,policy:'attributes-redirection'});
 assert.equal(state.view.activeOpp[1].boosts.atk,1,'Swords Dance went up after Intimidate; the primary since 6.5.14 would Taunt it on turn 1');
 for(const r of [12,20]){
  const s=score(state,profile(r));
  assert.ok(s.uses(s.chosen,'encore',2),`rating ${r}: chose ${s.chosen.label}`);
  assert.ok(s.best('encore',2).features.support>0,'the lock is valued');
 }
 // Ally Encore is never a plan.
 assert.ok(!score(state,profile(20)).rows.some(x=>x.parts.some(p=>p.move==='encore'&&p.targetLoc<0)));
 // Kingambit is Dark: a Prankster Encore fails, and the AI knows it at every rating.
 const dark=await capture({opponent:team('garchomp','kingambitAI','incineroar','sinistcha'),script:{1:['protect','protect']},turn:2});
 // It used Protect and has no setup move, which since 6.5.14 would cost every plan.
 for(const r of [1,12,20]){const s=score(dark,profile(r));assert.equal(s.best('encore',2).features.support,0);assert.ok(!s.uses(s.chosen,'encore',2));}
});

test('Taunt the Trick Room setter, and the Taunt really stops Trick Room',{timeout:300000},async()=>{
 // Since 6.5.12 the setter is worth stopping only when the room would hurt
 // us: Whimsicott leads with Garchomp against Sinistcha and Kingambit.
 const opponent=team('sinistcha','kingambit','garchomp','incineroar'),ai=team('whimsicott','garchomp','incineroar','kingambitAI');
 const state=await capture({ai,opponent,script:{},turn:1});
 const s=score(state,profile(20));
 assert.ok(s.uses(s.chosen,'taunt',1),`chose ${s.chosen.label}`);
 // The real battle: Sinistcha's Trick Room fails after a Prankster Taunt.
 let log=[];
 await doublesBattle({a:{id:'A',name:'AI',team:ai,battlerProfile:profile()},b:{id:'B',name:'Script',team:opponent,battlerProfile:profile()},seed:41,sheetMode:'open',manualId:'B',agents:{A:PRIMARY_DOUBLES_POLICY},tuningByPlayer:{A:'standard'},fixedPreview:{A:'1234'},timeoutMs:120000,benchmarkDecisionDiagnostics:false,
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
  assert.ok(Math.abs(own(known,known.best('taunt',target)))<.02,'BK 12 knows Armor Tail stops it');
  assert.ok(own(unaware,unaware.best('taunt',target))>.05,'BK 8 expects it to work');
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

// Alpha.6.5.9.1: Disable.
test('Disable the choice-locked attacker, not a Pokemon whose other moves are as good',{timeout:300000},async()=>{
 // Turn 1: Scarf Basculegion uses Wave Crash, Garchomp Protects. Turn 2:
 // Basculegion is locked into Wave Crash, so a Disable leaves it nothing.
 const state=await capture({ai:DISABLER,opponent:team('basculegion','garchomp','sinistcha','incineroar'),script:{1:['wavecrash','protect']},turn:2});
 for(const [bk,tc] of [[12,12],[12,1],[8,12],[20,20]]){
  const s=score(state,profileWith(bk,tc));
  // At TC 20 the counterplay check expects the locked Pokemon to switch out,
  // which wastes the Disable, so the trainer plays safe; it still ranks the
  // Disable on Basculegion above every other Disable.
  if(tc<20)assert.ok(s.uses(s.chosen,'disable',1),`BK ${bk} TC ${tc}: chose ${s.chosen.label}`);
  assert.ok(s.best('disable',1).score>s.best('disable',2).score,`BK ${bk} TC ${tc}`);
  if(tc>1)assert.ok(s.best('disable',1).features.support>0,'the Disabled turns are valued');
  // Disabling Garchomp's Protect takes nothing it needs.
  assert.ok(!(s.best('disable',2).features.support>0));
 }
 // Ally Disable is never a plan.
 assert.ok(!score(state,profile(20)).rows.some(x=>x.parts.some(p=>p.move==='disable'&&p.targetLoc<0)));
});

test('no Disable into a Pokemon that has not moved, at any rating',{timeout:300000},async()=>{
 const state=await capture({ai:DISABLER,opponent:team('basculegion','garchomp','sinistcha','incineroar'),script:{},turn:1});
 for(const [bk,tc] of [[1,1],[4,4],[8,8],[12,12],[20,20]]){
  const s=score(state,profileWith(bk,tc));
  assert.ok(!s.uses(s.chosen,'disable'),`BK ${bk}: chose ${s.chosen.label}`);
  for(const t of [1,2])assert.ok(s.best('disable',t).features.support<=0,`BK ${bk} target ${t}`);
 }
});

test('BK 9+ sees Armor Tail stop a Prankster Disable',{timeout:300000},async()=>{
 const state=await capture({ai:DISABLER,opponent:team('basculegion','farigiraf','garchomp','sinistcha'),script:{1:['wavecrash','helpinghand']},turn:2});
 // The Disable plans with an attacking partner, so only the Disable can add support.
 const disable=s=>s.rows.find(x=>s.uses(x,'disable',1)&&s.uses(x,'matchagotcha'));
 // BK 12 counts the Disable only in the few scenarios where Farigiraf leaves
 // the field before it (a switch), BK 8 in every one.
 const at=s=>own(s,disable(s)),known=at(score(state,profileWith(12,12))),unaware=at(score(state,profileWith(8,12)));
 assert.ok(unaware>0);assert.ok(known<.1*unaware,`BK 12 ${known}, BK 8 ${unaware}`);
});

test('a Prankster Disable really stops the locked Wave Crash',{timeout:300000},async()=>{
 const opponent=team('basculegion','garchomp','sinistcha','incineroar');
 let after=null;
 const {log}=await doublesBattle({a:{id:'A',name:'AI',team:DISABLER,battlerProfile:profileWith(12,12)},b:{id:'B',name:'Script',team:opponent,battlerProfile:profile()},seed:41,sheetMode:'open',manualId:'B',agents:{A:PRIMARY_DOUBLES_POLICY},tuningByPlayer:{A:'standard'},fixedPreview:{A:'1234'},timeoutMs:120000,benchmarkDecisionDiagnostics:false,
  onChoice:view=>{if(view.phase==='preview')return 'team 1234';if(view.turn>=3){after??=view;return '__forfeit__';}return view.forced?view.actions[0].id:pick(view,view.turn===1?['wavecrash','protect']:['wavecrash','dragonclaw']);}});
 // The observation keeps which move is Disabled, for prediction.
 assert.equal(after.activeOwn[0].volatiles.Disable,'wavecrash');
 assert.ok(log.some(l=>/^\|-start\|p2a: Basculegion\|Disable\|Wave Crash/.test(l)),'Disable landed on Wave Crash');
 assert.ok(log.some(l=>/^\|cant\|p2a: Basculegion\|Disable\|Wave Crash/.test(l)),'Wave Crash stopped this turn');
});

test('prediction drops a Disabled foe\'s Disabled move',{timeout:300000},async()=>{
 const state=await capture({ai:DISABLER,aiProfile:profileWith(12,12),opponent:team('basculegion','garchomp','sinistcha','incineroar'),script:{1:['wavecrash','protect'],2:['wavecrash','dragonclaw']},turn:3});
 assert.equal(state.view.activeOpp[0].volatiles.Disable,'wavecrash');
 const d=chooseDoubles({...state,r:()=>.5,policy:PRIMARY_DOUBLES_POLICY,profile:profileWith(12,12),diagnostics:true});
 assert.ok(!d.predictions[0].some(x=>x.move==='wavecrash'),JSON.stringify(d.predictions[0].map(x=>x.move||x.kind)));
 // The 6.5.8 baseline still expects the Wave Crash.
 const old=chooseDoubles({...state,r:()=>.5,policy:'attributes-encore-taunt',profile:profileWith(12,12),diagnostics:true});
 assert.ok(old.predictions[0].some(x=>x.move==='wavecrash'));
});

test('without Disable, Cursed Body, Imprison or Torment in the game, the primary plays exactly like the 6.5.8, 6.5.9.1 and 6.5.9.2 primaries',{timeout:300000},async()=>{
 const play=policy=>doublesBattle({a:{id:'A',name:'A',team:AI,battlerProfile:profile(12)},b:{id:'B',name:'B',team:team('garchomp','scizorNoSetup','incineroar','sinistcha'),battlerProfile:profile(12)},seed:43,sheetMode:'open',agents:{A:policy,B:policy},tuningByPlayer:{A:'standard',B:'standard'},timeoutMs:120000});
 const [now,before,disable,imprison]=[await play(PRIMARY_DOUBLES_POLICY),await play('attributes-encore-taunt'),await play('attributes-disable'),await play('attributes-imprison')];
 assert.equal(now.aiStats.errors,0);assert.ok(now.turns>2);
 assert.deepEqual(now.log,before.log);assert.deepEqual(now.log,disable.log);assert.deepEqual(now.log,imprison.log);
});

// Alpha.6.5.9.2: Imprison.
test('Imprison a Trick Room setter whose room would hurt us, and the setter then cannot choose Trick Room',{timeout:300000},async()=>{
 const state=await capture({ai:JAILER_FAST,opponent:SLOW_SETTER,script:{},turn:1});
 for(const [bk,tc] of [[12,12],[20,20]]){
  const s=score(state,profileWith(bk,tc));
  assert.ok(s.uses(s.chosen,'imprison'),`BK ${bk} TC ${tc}: chose ${s.chosen.label}`);
  assert.ok(s.best('imprison').features.support>0);
 }
 // Against Sinistcha and Garchomp the room would help Farigiraf and
 // Kingambit: no value in stopping it, and the AI sets its own instead.
 const helps=await capture({ai:JAILER,opponent:team('sinistcha','garchomp','kingambit','incineroar'),script:{},turn:1});
 for(const [bk,tc] of [[12,12],[20,20]]){
  const s=score(helps,profileWith(bk,tc));
  assert.ok(!s.uses(s.chosen,'imprison'),`BK ${bk} TC ${tc}: chose ${s.chosen.label}`);
  // Imprison stops the room, so it gains nothing from an opposing room that goes up.
  assert.ok(!(s.best('imprison').features.support>.01),`BK ${bk} TC ${tc}: Imprison ${s.best('imprison').features.support}`);
 }
 // The real battle: the AI Imprisons on turn 1 (with a Fake Out on Hatterene,
 // so both of them Protect), and on turn 2 the game no longer lets Hatterene
 // choose Trick Room (an Imprisoned move is left out of the request).
 let log=[],turn2=null;
 await doublesBattle({a:{id:'A',name:'AI',team:JAILER_FAST,battlerProfile:profileWith(12,12)},b:{id:'B',name:'Script',team:SLOW_SETTER,battlerProfile:profile()},seed:41,sheetMode:'open',manualId:'B',agents:{A:PRIMARY_DOUBLES_POLICY},tuningByPlayer:{A:'standard'},fixedPreview:{A:'1234'},timeoutMs:120000,benchmarkDecisionDiagnostics:false,
  onChoice:view=>{if(view.phase==='preview')return 'team 1234';if(view.turn>=2){turn2??=view.actions;return '__forfeit__';}return view.forced?view.actions[0].id:pick(view,['protect','protect']);}}).then(r=>{log=r.log;});
 assert.ok(log.some(l=>/^\|move\|p1a: Farigiraf\|Imprison/.test(l)),'the AI Imprisoned on turn 1');
 assert.ok(turn2?.length&&!turn2.some(x=>x.parts?.some(p=>p.kind==='move'&&p.move==='trickroom')),'Trick Room is no longer a choice');
});

test('no Imprison when the foes share no move with the user, at any rating',{timeout:300000},async()=>{
 const state=await capture({ai:JAILER,opponent:team('garchomp','scizor','kingambitAI','incineroar'),script:{},turn:1});
 for(const [bk,tc] of [[1,1],[4,4],[8,8],[12,12],[20,20]]){
  const s=score(state,profileWith(bk,tc));
  assert.ok(!s.uses(s.chosen,'imprison'),`BK ${bk}: chose ${s.chosen.label}`);
  assert.ok(!(s.best('imprison').features.support>0));
 }
});

test('prediction drops the moves an Imprisoning user shares with a foe',{timeout:300000},async()=>{
 const state=await capture({ai:JAILER_FAST,aiProfile:profileWith(12,12),opponent:SLOW_SETTER,script:{1:['protect','protect']},turn:2});
 assert.ok(state.view.activeOwn[0].volatiles.Imprison);
 const d=chooseDoubles({...state,r:()=>.5,policy:PRIMARY_DOUBLES_POLICY,profile:profileWith(12,12),diagnostics:true});
 assert.ok(!d.predictions[0].some(x=>x.move==='trickroom'),JSON.stringify(d.predictions[0].map(x=>x.move||x.kind)));
});

// Alpha.6.5.9.3: Torment, prediction rule only (no pool team carries it).
test('prediction drops a Tormented foe\'s last move',{timeout:300000},async()=>{
 const state=await capture({opponent:team('garchomp','scizor','incineroar','sinistcha'),script:{1:['rockslide','swordsdance']},turn:2});
 const moves=policy=>{const d=chooseDoubles({...state,r:()=>.5,policy,profile:profileWith(12,12),diagnostics:true});return d.predictions[0].map(x=>x.move);};
 assert.ok(moves(PRIMARY_DOUBLES_POLICY).includes('rockslide'),'expected before the Torment');
 const opp=state.view.activeOpp.map((p,i)=>i===0?{...p,volatiles:{...p.volatiles,Torment:true}}:p);
 const tormented={...state,view:{...state.view,activeOpp:opp,opponent:{...state.view.opponent,pokemon:state.view.opponent.pokemon.map(p=>p.id===opp[0].id?opp[0]:p)}}};
 const d=chooseDoubles({...tormented,r:()=>.5,policy:PRIMARY_DOUBLES_POLICY,profile:profileWith(12,12),diagnostics:true});
 assert.ok(!d.predictions[0].some(x=>x.move==='rockslide'));
 const old=chooseDoubles({...tormented,r:()=>.5,policy:'attributes-imprison',profile:profileWith(12,12),diagnostics:true});
 assert.ok(old.predictions[0].some(x=>x.move==='rockslide'));
});
