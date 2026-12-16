// Alpha.6.5.8: Encore, Taunt and priority blockers in the turn simulator, and
// how Battle Knowledge and Tactical Coordination gate them. Rules follow the
// pinned simulator (@pkmn/sim-champions data/moves.js, abilities.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {simulateSequence} from '../src/ai/doubles-alpha62-sequence.mjs';
import {alpha5Config,resolveAlpha6Tuning} from '../src/ai/doubles-tuning.mjs';
import {disruptionContext,disruptionKnowledge,disruptionForesight,statusValue,futureFactor,priorityBlock,disruptionMoves,disruptionRules,disabledMove,DISRUPTION_WEIGHTS} from '../src/ai/doubles-disruption.mjs';
import {disruptionSetup,disruptionQuick} from '../src/ai/doubles-alpha62-agent.mjs';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';

const profile=(bk=20,tc=20)=>({battling:{damageCalculation:20,battleKnowledge:bk,tacticalCoordination:tc,prediction:20},personality:{}});
const mon=(name,spe,extra={})=>({name,species:name,hp:100,types:['Normal'],stats:{hp:150,spe},boosts:{},volatiles:{},...extra});
// A stand-in for disruptionSetup: fixed values, so the tests read the simulator alone.
const context=(bk=20,tc=20,extra={})=>disruptionContext(profile(bk,tc),{last:[['',''],['','']],lockValue:()=>.5,lockGap:()=>.5,denialValue:()=>.3,denialPerTurn:()=>.3,cancelValue:m=>statusValue(m),encoreable:m=>m!=='encore',disableValue:(side,slot,move,turns)=>.1*turns,disableable:m=>m!=='struggle',knownMoves:()=>['imprison','trickroom','psychic','protect'],imprisonValue:()=>.2,
 encoredEvent:(side,slot,move,orig)=>move==='protect'?{side,slot,kind:'protect',move,priority:orig.priority,success:1/3}:{side,slot,kind:'attack',move,priority:orig.priority,targets:[{side:1-side,slot:0}]},...extra});
const config=dis=>({...alpha5Config(profile(),resolveAlpha6Tuning()),...(dis?{disruption:dis}:{})});
const run=(board,events,dis,extra={})=>simulateSequence({board,events,config:config(dis),damage:()=>({rolls:[.4],accuracy:1}),speed:p=>p?.stats?.spe||0,damageCorrections:true,...extra});
const taunt=(slot=0,target=1,priority=1)=>({side:0,slot,kind:'support',move:'taunt',priority,part:{targetLoc:target},accuracy:1,disrupt:true,taunt:true,utility:0});
const encore=(slot=0,target=1,priority=1)=>({side:0,slot,kind:'support',move:'encore',priority,part:{targetLoc:target},accuracy:1,disrupt:true,encore:true,utility:0});
const hit=(side,slot,target,extra={})=>({side,slot,kind:'attack',move:'tackle',priority:0,targets:[{side:1-side,slot:target}],...extra});
const disable=(slot=0,target=1,priority=1)=>({side:0,slot,kind:'support',move:'disable',priority,part:{targetLoc:target},accuracy:1,disrupt:true,disable:true,utility:0});
const imprison=(slot=0)=>({side:0,slot,kind:'support',move:'imprison',priority:0,part:{},accuracy:1,disrupt:true,imprison:true,utility:0,effect:1});
const room=(side=1,slot=0)=>({side,slot,kind:'trickroom',move:'trickroom',priority:-7,utility:.06});

test('Battle Knowledge tiers and Tactical Coordination foresight',()=>{
 assert.deepEqual([1,4,5,8,9,12,13,20].map(x=>disruptionKnowledge(x).tier),['basics','basics','same turn','same turn','blockers','blockers','full','full']);
 assert.equal(disruptionKnowledge(4).sameTurn,false);assert.equal(disruptionKnowledge(8).blockers,false);assert.equal(disruptionKnowledge(12).reflect,false);assert.equal(disruptionKnowledge(13).reflect,true);
 assert.equal(disruptionForesight(1),0);assert.equal(disruptionForesight(20),1);
});

test('a Prankster Taunt that goes first stops the target\'s Trick Room this turn (BK 5+)',()=>{
 const board=[[mon('Whimsicott',100,{ability:'prankster'}),null],[mon('Setter',30),null]];
 const known=run(board,[taunt(),room()],context(20));
 assert.equal(known.field.conditions['Trick Room'],false);
 assert.ok(known.execution.some(x=>x.side===1&&x.cancelled==='taunt'));
 assert.ok(known.features.support>.3,'credited for the cancelled Trick Room and the turns denied');
 // BK 1-4: the trainer expects the Taunt to act only from next turn.
 const basic=run(board,[taunt(),room()],context(4));
 assert.equal(basic.field.conditions['Trick Room'],true);
 // A Taunt after the target moved stops nothing this turn.
 const late=run([[mon('Whimsicott',100),null],[mon('Setter',200),null]],[taunt(0,1,0),{side:1,slot:0,kind:'tailwind',move:'tailwind',priority:0,utility:.1}],context(20));
 assert.equal(late.field.sideConditions[1].Tailwind,1);
});

test('Taunt fails on a Dark type from Prankster and through Oblivious',()=>{
 const p=mon('Whimsicott',100,{ability:'prankster'});
 const dark=run([[p,null],[mon('Kingambit',30,{types:['Dark','Steel']}),null]],[taunt(),room()],context(20));
 assert.equal(dark.field.conditions['Trick Room'],true);assert.equal(dark.features.support,0);assert.ok(dark.features.ineffective>0);
 const oblivious=run([[p,null],[mon('Slowbro',30,{ability:'oblivious'}),null]],[taunt(),room()],context(20));
 assert.equal(oblivious.field.conditions['Trick Room'],true);
});

test('an Encore that goes first rewrites the target\'s move this turn',()=>{
 const board=[[mon('Whimsicott',100,{ability:'prankster'}),mon('Partner',90)],[mon('Garchomp',120),null]];
 const dis=context(20,20,{last:[['',''],['protect','']]});
 const base=run(board,[hit(1,0,1)],null);
 assert.ok(base.features.incoming>0);
 // Locked into Protect, the attack never comes.
 const r=run(board,[encore(),hit(1,0,1)],dis);
 assert.equal(r.features.incoming,0);
 assert.ok(r.execution.some(x=>x.side===1&&x.move==='protect'));
 assert.ok(r.features.support>=.5-1e-9,'lock value for the next turns');
 // BK 1-4: the lock is expected from next turn only, so the attack still lands.
 const basic=run(board,[encore(),hit(1,0,1)],context(4,20,{last:[['',''],['protect','']]}));
 assert.ok(basic.features.incoming>0);
});

test('Encore fails without a last move, on Encore itself and on an Encored target',()=>{
 const board=[[mon('Whimsicott',100,{ability:'prankster'}),null],[mon('Foe',50),null]];
 for(const [last,vol] of [['',{}],['encore',{}],['protect',{encore:true}]]){
  const b=[[board[0][0],null],[{...board[1][0],volatiles:vol},null]];
  const r=run(b,[encore()],context(20,20,{last:[['',''],[last,'']]}));
  assert.equal(r.features.support,0,last);assert.ok(r.features.ineffective>0,last);
 }
});

test('the opponent\'s Encore counts against us',()=>{
 const board=[[mon('Kingambit',50),null],[mon('Whimsicott',100,{ability:'prankster'}),null]];
 const e={...encore(0,1),side:1};
 // We Protected last turn and attack now: the Encore goes first and locks us into Protect.
 const r=run(board,[e,hit(0,0,0)],context(20,20,{last:[['protect',''],['','']]}));
 assert.ok(r.features.support<0);assert.equal(r.features.damage,0);
});

test('Armor Tail, Queenly Majesty and Dazzling stop priority moves at BK 9+',()=>{
 const p=mon('Whimsicott',100,{ability:'prankster'});
 for(const ability of ['armortail','queenlymajesty','dazzling']){
  // The guard on the target's partner protects the target too.
  const board=[[p,null],[mon('Setter',30),mon('Guard',40,{ability})]];
  const known=run(board,[taunt(),room()],context(12));
  assert.equal(known.field.conditions['Trick Room'],true,ability);assert.equal(known.features.support,0,ability);
  const unaware=run(board,[taunt(),room()],context(8));
  assert.equal(unaware.field.conditions['Trick Room'],false,ability);
 }
 // Priority attacks too: Fake Out into an Armor Tail side does nothing.
 const fake=hit(0,0,0,{move:'fakeout',priority:3,flinch:true});
 const guarded=run([[mon('Incineroar',60),null],[mon('Foe',80),mon('Farigiraf',40,{ability:'armortail'})]],[fake,hit(1,0,0)],context(12));
 assert.equal(guarded.features.damage,0);assert.ok(guarded.features.incoming>0,'no flinch');
 // Mold Breaker ignores the guard.
 const breaker=run([[mon('Excadrill',60,{ability:'moldbreaker'}),null],[mon('Foe',80),mon('Farigiraf',40,{ability:'armortail'})]],[fake],context(12));
 assert.ok(breaker.features.damage>0);
});

test('Psychic Terrain stops priority moves into grounded targets only',()=>{
 assert.equal(priorityBlock({source:mon('a'),target:mon('b'),priority:1,field:{conditions:{'Psychic Terrain':true}}}),'terrain');
 assert.equal(priorityBlock({source:mon('a'),target:mon('b',1,{types:['Flying']}),priority:1,field:{conditions:{'Psychic Terrain':true}}}),'');
 assert.equal(priorityBlock({source:mon('a'),target:mon('b'),priority:0,field:{conditions:{'Psychic Terrain':true}}}),'');
 const r=run([[mon('Whimsicott',100,{ability:'prankster'}),null],[mon('Setter',30),null]],[taunt(),room()],context(12),{field:{conditions:{'Psychic Terrain':true}}});
 assert.equal(r.field.conditions['Trick Room'],true);
});

test('Magic Bounce reflects Taunt and Mental Herb cancels it at BK 13+',()=>{
 const p=mon('Whimsicott',100,{ability:'prankster'});
 const bounce=run([[p,null],[mon('Hatterene',30,{ability:'magicbounce'}),null]],[taunt(),{side:0,slot:0,kind:'tailwind',move:'tailwind',priority:1,utility:.1}],context(13));
 assert.ok(bounce.remaining[0].p.volatiles.Taunt,'the user is Taunted');assert.ok(bounce.features.support<0);
 const herb=run([[p,null],[mon('Setter',30,{item:'mentalherb'}),null]],[taunt(),room()],context(13));
 assert.equal(herb.field.conditions['Trick Room'],true);assert.equal(herb.remaining[2].p.itemRemoved,true);
 const unaware=run([[p,null],[mon('Setter',30,{item:'mentalherb'}),null]],[taunt(),room()],context(12));
 assert.equal(unaware.field.conditions['Trick Room'],false);
});

test('older policies are unchanged: no disruption context, no Encore or Taunt rules',()=>{
 const board=[[mon('Whimsicott',100,{ability:'prankster'}),null],[mon('Setter',30),null]];
 const r=run(board,[taunt(),room()],null);
 assert.equal(r.field.conditions['Trick Room'],true);
});

// disruptionSetup: the values come from the Pokemon's own moves.
const view=(opp,last=[['',''],['','']],extra={})=>{const own=[{...mon('Whimsicott',116,{ability:'prankster',types:['Grass','Fairy']}),moves:['encore','taunt','moonblast','protect'],active:true},{...mon('Garchomp',102,{types:['Ground','Dragon']}),moves:['earthquake','dragonclaw','protect','rockslide'],active:true}];
 return {phase:'move',turn:3,own,activeOwn:own,activeOpp:opp,opponent:{pokemon:opp,sideConditions:{}},ownSideConditions:{},field:{conditions:{}},log:[],...extra};};
const est={damage:(p,q,m)=>({damage:m.basePower?.3:0,ko:0})};
const foe=(name,moves,extra={})=>({...mon(name,80,{types:['Normal']}),sheet:{moves},seen:true,active:true,...extra});

test('Taunt is worth nothing against a target with no status moves, at every rating',()=>{
 for(const [bk,tc] of [[1,1],[12,12],[20,20]]){
  const v=view([foe('Attacker',['closecombat','knockoff','uturn','suckerpunch']),foe('Other',['flamethrower','airslash','heatwave','solarbeam'])]);
  const ctx=disruptionSetup(disruptionContext(profile(bk,tc)),{view:v,dex,est,c:config(),last:[['',''],['','']],sets:[]});
  ctx.pred=[[{kind:'attack',move:'closecombat',weight:1}],[{kind:'attack',move:'flamethrower',weight:1}]];
  assert.equal(ctx.denialPerTurn(1,0),0);assert.equal(ctx.denialValue(1,0,3),0);
  const events=[{side:0,slot:0,kind:'support',move:'taunt',priority:1,part:{targetLoc:1},disrupt:true},{side:0,slot:1,kind:'attack',move:'earthquake',part:{}}];
  const get=part=>({x:{utility:part.move==='taunt'?.12:0}});
  // The quick score loses the old flat Taunt bonus and gains nothing.
  assert.ok(disruptionQuick(ctx,events,get,[{move:'taunt'},{move:'earthquake'}],v)<=-.12+1e-9);
 }
});

test('Taunt into a likely Trick Room setter and Encore after Protect are valued',()=>{
 const v=view([foe('Setter',['trickroom','protect','psychic','followme']),foe('Attacker',['closecombat','knockoff','uturn','protect'])],[['',''],['','protect']]);
 const ctx=disruptionSetup(disruptionContext(profile(12,12)),{view:v,dex,est,c:config(),last:[['',''],['','protect']],sets:[]});
 ctx.pred=[[{kind:'trickroom',move:'trickroom',weight:.6},{kind:'attack',move:'psychic',weight:.4}],[{kind:'attack',move:'closecombat',weight:1}]];
 assert.ok(ctx.denialPerTurn(1,0)>.1);
 assert.ok(ctx.lockGap(1,1,'protect')>=.3-1e-9,'locked into Protect, it loses its best attack');
 assert.equal(ctx.lockGap(1,1,'closecombat'),0,'locked into its best attack, nothing lost');
 assert.ok(ctx.lockValue(1,1,'protect',2)>0);
 // TC 1 sees no value in the next turns.
 const blind=disruptionSetup(disruptionContext(profile(12,1)),{view:v,dex,est,c:config(),last:[['',''],['','protect']],sets:[]});
 assert.equal(blind.lockValue(1,1,'protect',2),0);
 assert.ok(futureFactor(2,DISRUPTION_WEIGHTS)>0);
});

// Alpha.6.5.9.1: Disable and Cursed Body.
test('a Disable that goes first stops the target repeating its move this turn (BK 5+)',()=>{
 const board=[[mon('Sableye',50,{ability:'prankster',types:['Dark','Ghost']}),null],[mon('Garchomp',100),null]];
 const dis=bk=>context(bk,20,{last:[['',''],['tackle','']]});
 const r=run(board,[disable(),hit(1,0,0)],dis(20));
 assert.equal(r.features.incoming,0);assert.ok(r.execution.some(x=>x.side===1&&x.cancelled==='disable'));
 assert.equal(r.remaining[2].p.volatiles.Disable,'tackle');
 assert.ok(Math.abs(r.features.support-.3)<1e-9,'3 turns after this one');
 // Another move still comes.
 assert.ok(run(board,[disable(),hit(1,0,0,{move:'earthquake'})],dis(20)).features.incoming>0);
 // BK 1-4 expects the Disable to act from next turn only.
 assert.ok(run(board,[disable(),hit(1,0,0)],dis(4)).features.incoming>0);
 // After the target moved: no stop this turn, one more turn Disabled.
 const late=run([[mon('Sableye',50),null],[mon('Garchomp',100),null]],[disable(0,1,0),hit(1,0,0)],dis(20));
 assert.ok(late.features.incoming>0);assert.ok(Math.abs(late.features.support-.4)<1e-9);
 // The opponent's Disable counts against us and stops our attack.
 const theirs=run([[mon('Garchomp',100),null],[mon('Sableye',50,{ability:'prankster'}),null]],[{...disable(0,1),side:1},hit(0,0,0)],context(20,20,{last:[['tackle',''],['','']]}));
 assert.equal(theirs.features.damage,0);assert.ok(theirs.features.support<0);assert.ok(theirs.features.ineffective>0);
});

test('Disable fails without a last move, on Struggle, on a Disabled target, on a Dark type and into Armor Tail',()=>{
 const p=mon('Sableye',50,{ability:'prankster'});
 for(const [last,target,bk] of [['',mon('Foe',100),20],['struggle',mon('Foe',100),20],['tackle',mon('Foe',100,{volatiles:{Disable:'earthquake'}}),20],['tackle',mon('Kingambit',100,{types:['Dark','Steel']}),1]]){
  const r=run([[p,null],[target,null]],[disable(),hit(1,0,0)],context(bk,20,{last:[['',''],[last,'']]}));
  assert.equal(r.features.support,0,last+' '+target.name);assert.ok(r.features.ineffective>0);assert.ok(r.features.incoming>0);
 }
 const board=[[p,null],[mon('Foe',100),mon('Farigiraf',40,{ability:'armortail'})]];
 assert.equal(run(board,[disable(),hit(1,0,0)],context(12,20,{last:[['',''],['tackle','']]})).features.support,0);
 assert.ok(run(board,[disable(),hit(1,0,0)],context(8,20,{last:[['',''],['tackle','']]})).features.support>0);
});

test('Cursed Body: hitting it costs the attacker a Disabled move at BK 13+',()=>{
 const gengar=mon('Gengar',110,{ability:'cursedbody',types:['Ghost','Poison']});
 const ours=run([[mon('Garchomp',100),null],[gengar,null]],[hit(0,0,0)],context(13));
 assert.ok(Math.abs(ours.features.support+.3*.3)<1e-9,'30% of the next 3 turns');
 assert.equal(run([[mon('Garchomp',100),null],[gengar,null]],[hit(0,0,0)],context(12)).features.support,0);
 // Already Disabled, Aroma Veil on the attacker's side, Mental Herb: no cost.
 assert.equal(run([[mon('Garchomp',100,{volatiles:{Disable:'rockslide'}}),null],[gengar,null]],[hit(0,0,0)],context(13)).features.support,0);
 assert.equal(run([[mon('Garchomp',100),mon('Alcremie',50,{ability:'aromaveil'})],[gengar,null]],[hit(0,0,0)],context(13)).features.support,0);
 assert.equal(run([[mon('Garchomp',100,{item:'mentalherb'}),null],[gengar,null]],[hit(0,0,0)],context(13)).features.support,0);
 // The opponent hitting our Cursed Body Pokemon counts for us.
 assert.ok(run([[gengar,null],[mon('Garchomp',100),null]],[hit(1,0,0)],context(13)).features.support>0);
});

test('the 6.5.8 baseline plays Disable as a generic status move',()=>{
 assert.deepEqual([...disruptionMoves('encore-taunt')],['encore','taunt']);assert.ok(disruptionMoves(true).has('disable'));assert.equal(disruptionMoves(false),null);
 const board=[[mon('Sableye',50,{ability:'prankster'}),null],[mon('Garchomp',100),null]];
 const old=context(20,20,{last:[['',''],['tackle','']],moves:disruptionMoves('encore-taunt')});
 const r=run(board,[{...disable(),disrupt:false,disable:false},hit(1,0,0)],old);
 assert.ok(r.features.incoming>0);assert.ok(!r.remaining[2].p.volatiles.Disable);
 assert.equal(run([[mon('Garchomp',100),null],[mon('Gengar',110,{ability:'cursedbody'}),null]],[hit(0,0,0)],{...old,knowledge:disruptionKnowledge(20)}).features.support,0);
});

test('Disable is worth the gap to the next best move; a choice-locked Pokemon has none',()=>{
 assert.equal(disabledMove({volatiles:{Disable:'Wave Crash'}}),'wavecrash');assert.equal(disabledMove({volatiles:{Disable:true}}),'');assert.equal(disabledMove({volatiles:{}}),'');
 const v=view([foe('Basculegion',['wavecrash','lastrespects','aquajet','flipturn'],{item:'choicescarf'}),foe('Chomp',['earthquake','dragonclaw','rockslide','protect'])]);
 const dmg={wavecrash:.6,lastrespects:.2,aquajet:.15,flipturn:.1,earthquake:.5,dragonclaw:.45,rockslide:.4};
 const e2={damage:(p,q,m)=>({damage:dmg[m.id]??0,ko:0})};
 const ctx=disruptionSetup(disruptionContext(profile(12,12)),{view:v,dex,est:e2,c:config(),last:[['',''],['wavecrash','dragonclaw']],sets:[]});
 assert.ok(Math.abs(ctx.disableGap(1,0,'wavecrash')-.6)<1e-9,'locked: the whole move');
 // Spread moves count on both our Pokemon: Earthquake 1.0, Rock Slide 0.8.
 assert.ok(Math.abs(ctx.disableGap(1,1,'earthquake')-.2)<1e-9,'Rock Slide is nearly as good');
 assert.equal(ctx.disableGap(1,1,'dragonclaw'),0,'not its best move');
 assert.equal(ctx.disableGap(1,1,'protect'),0);
 assert.ok(ctx.disableValue(1,0,'wavecrash',3)>ctx.disableValue(1,1,'earthquake',3));
 // TC 1 sees nothing in the next turns.
 assert.equal(disruptionSetup(disruptionContext(profile(12,1)),{view:v,dex,est:e2,c:config(),last:[['',''],['wavecrash','dragonclaw']],sets:[]}).disableValue(1,0,'wavecrash',3),0);
});

// Alpha.6.5.9.2: Imprison.
test('Imprison before the opposing Trick Room stops it this turn (BK 5+), through Protect and Armor Tail',()=>{
 const board=[[mon('Farigiraf',40,{ability:'armortail'}),null],[mon('Setter',30),mon('Guard',50,{ability:'armortail'})]];
 const r=run(board,[imprison(),room()],context(20));
 assert.equal(r.field.conditions['Trick Room'],false);assert.ok(r.execution.some(x=>x.side===1&&x.cancelled==='imprison'));
 assert.ok(r.remaining[0].p.volatiles.Imprison);assert.ok(r.features.support>.2,'the next turns and the cancelled Trick Room');
 // A move the user does not know still works.
 assert.equal(run(board,[imprison(),{...room(),move:'tailwind',kind:'tailwind'}],context(20)).field.sideConditions[1].Tailwind,1);
 // BK 1-4 expects it to act from next turn only.
 assert.equal(run(board,[imprison(),room()],context(4)).field.conditions['Trick Room'],true);
 // Already Imprisoning: nothing more.
 const again=run([[mon('Farigiraf',40,{volatiles:{Imprison:true}}),null],[mon('Setter',30),null]],[imprison(),room()],context(20));
 assert.equal(again.features.support,0);assert.ok(again.features.ineffective>0);
});

test('a Prankster Taunt that goes first stops the Imprison',()=>{
 const board=[[mon('Farigiraf',40),null],[mon('Whimsicott',100,{ability:'prankster'}),mon('Setter',30)]];
 const r=run(board,[{...taunt(0,1),side:1},imprison(),room(1,1)],context(20));
 assert.ok(r.execution.some(x=>x.side===0&&x.move==='imprison'&&x.cancelled==='taunt'));assert.equal(r.field.conditions['Trick Room'],true);
});

test('the 6.5.9.1 baseline plays Imprison as a generic status move',()=>{
 assert.deepEqual([...disruptionMoves('disable')],['encore','taunt','disable']);assert.ok(disruptionMoves(true).has('imprison'));
 const r=run([[mon('Farigiraf',40),null],[mon('Setter',30),null]],[{...imprison(),disrupt:false,imprison:false},room()],context(20,20,{moves:disruptionMoves('disable')}));
 assert.equal(r.field.conditions['Trick Room'],true);
});

test('Imprison is worth the shared moves the foes would use, nothing without one',()=>{
 const own=[{...mon('Farigiraf',40,{types:['Normal','Psychic']}),moves:['imprison','trickroom','psychic','protect'],active:true},{...mon('Garchomp',102,{types:['Ground','Dragon']}),moves:['earthquake','dragonclaw','protect','rockslide'],active:true}];
 const mk=opp=>({...view(opp),own,activeOwn:own});
 const est2={damage:(p,q,m)=>({damage:m.basePower?.3:0,ko:0})};
 for(const [bk,tc] of [[1,1],[12,12],[20,20]]){
  const v=mk([foe('Attacker',['closecombat','knockoff','uturn','suckerpunch']),foe('Other',['flamethrower','airslash','heatwave','solarbeam'])]);
  const ctx=disruptionSetup(disruptionContext(profile(bk,tc)),{view:v,dex,est:est2,c:config(),last:[['',''],['','']],sets:[]});
  ctx.pred=[[{kind:'attack',move:'closecombat',weight:1}],[{kind:'attack',move:'flamethrower',weight:1}]];
  assert.equal(ctx.imprisonPerTurn(0,0),0);assert.equal(ctx.imprisonValue(0,0),0);assert.equal(ctx.imprisonNowValue(0,0),0);
 }
 const v=mk([foe('Setter',['trickroom','psychic','protect','followme']),foe('Other',['flamethrower','airslash','heatwave','solarbeam'])]);
 const ctx=disruptionSetup(disruptionContext(profile(12,12)),{view:v,dex,est:est2,c:config(),last:[['',''],['','']],sets:[]});
 ctx.pred=[[{kind:'trickroom',move:'trickroom',weight:.6},{kind:'attack',move:'psychic',weight:.4}],[{kind:'attack',move:'flamethrower',weight:1}]];
 // Trick Room is denied (0.22); Psychic (0.3) leaves Follow Me (0.18) as the best unshared option.
 assert.ok(Math.abs(ctx.imprisonPerTurn(0,0)-(.6*.22+.4*.12))<1e-9);
 assert.ok(ctx.imprisonValue(0,0)>0);assert.ok(ctx.imprisonNowValue(0,0)>0,'Trick Room goes after a priority-0 Imprison');
});

test('Torment is a prediction rule of the current primary only',()=>{
 assert.ok(disruptionRules(true).has('torment'));assert.ok(!disruptionMoves(true).has('torment'));
 for(const old of ['encore-taunt','disable','imprison'])assert.equal(disruptionRules(old).size,0,old);
 assert.equal(disruptionRules(false),null);
});
