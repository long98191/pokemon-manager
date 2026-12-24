import test from 'node:test';
import assert from 'node:assert/strict';
import {simulateSequence} from '../src/ai/doubles-alpha62-sequence.mjs';
import {disruptionContext} from '../src/ai/doubles-disruption.mjs';
import {createRequire} from 'node:module';
import {regulationFormat} from '../src/teams/formats.mjs';
import {championsEngine} from '../src/teams/champions-engine.mjs';

// Alpha.6.5.13.2: in the turn simulator Follow Me and Rage Powder draw
// single-target status moves too, and Stalwart, Propeller Tail and Snipe Shot
// keep their target. The last test checks the same cases in the game itself.
const mon=(name,spe,x={})=>({name,id:name,species:name,hp:100,maxHP:200,types:['Normal'],ability:'pressure',stats:{hp:200,spe},boosts:{},volatiles:{},...x});
const hit={kind:'attack',move:'tackle',type:'Normal',targets:[{side:0,slot:1}],part:{targetLoc:2}};
const status=(move,x)=>({kind:'support',move,accuracy:1,utility:.12,part:{targetLoc:2},...x});
const burn=status('willowisp',{targetStatus:'brn'}),spore=status('spore',{statusMove:true,targetStatus:'slp'});
// Slot 0 redirects; the foe aims `foe` at slot 1. Returns our two Pokemon after the turn.
function play(foe,{attacker={},powder=true,redirection=true,events=[],disruption}={}){
 return simulateSequence({board:[[mon('Redirector',50),mon('Partner',60)],[mon('Foe',100,attacker),mon('Other',90)]],
  events:[{side:0,slot:0,kind:'redirect',move:powder?'ragepowder':'followme',priority:2,powder},...events,{side:1,slot:0,priority:0,...foe}],
  config:{t:{},speed:1,mechanics:1,statusMoves:true,redirection,...(disruption?{disruption}:{})},damage:()=>({damage:.4,ko:0,accuracy:1,min:.4,max:.4}),speed:p=>p?.stats?.spe||0,damageCorrections:true});
}
const statuses=r=>r.remaining.slice(0,2).map(x=>x.p.status||'');
const hurt=r=>r.remaining.slice(0,2).map(x=>x.hp<1);

test('redirection draws single-target status moves',()=>{
 for(const powder of [true,false]){
  assert.deepEqual(statuses(play(burn,{powder})),['brn','']);
  assert.deepEqual(statuses(play(spore,{powder})),['slp','']);
 }
 assert.deepEqual(statuses(play(burn,{redirection:false})),['','brn'],'the baseline keeps the old rule');
 assert.deepEqual(statuses(play({...burn,priority:3})),['','brn'],'a move before the redirection is not drawn');
});

test('Grass types, Overcoat and Safety Goggles ignore Rage Powder but not Follow Me',()=>{
 for(const attacker of [{types:['Grass']},{ability:'overcoat'},{item:'safetygoggles'}]){
  assert.deepEqual(statuses(play(burn,{attacker})),['','brn']);
  assert.deepEqual(statuses(play(burn,{attacker,powder:false})),['brn','']);
 }
});

test('Stalwart, Propeller Tail and Snipe Shot keep their target',()=>{
 assert.deepEqual(hurt(play(hit)),[true,false]);
 for(const powder of [true,false]){
  assert.deepEqual(hurt(play(hit,{attacker:{ability:'stalwart'},powder})),[false,true]);
  assert.deepEqual(hurt(play(hit,{attacker:{ability:'propellertail'},powder})),[false,true]);
  assert.deepEqual(hurt(play({...hit,move:'snipeshot'},{powder})),[false,true]);
  assert.deepEqual(statuses(play(burn,{attacker:{ability:'stalwart'},powder})),['','brn']);
 }
 assert.deepEqual(hurt(play(hit,{attacker:{ability:'stalwart'},redirection:false})),[true,false],'the baseline keeps the old rule');
});

test('a Taunt aimed at the partner lands on the redirecting Pokemon',()=>{
 const disruption={...disruptionContext({battling:{battleKnowledge:12,tacticalCoordination:12}}),denialValue:()=>.1,cancelValue:()=>.1,knownMoves:()=>[]};
 const taunted=o=>play({kind:'support',move:'taunt',taunt:true,disrupt:true,accuracy:1,part:{targetLoc:2}},{disruption,...o}).remaining.slice(0,2).map(x=>!!x.p.volatiles?.Taunt);
 assert.deepEqual(taunted(),[true,false]);
 assert.deepEqual(taunted({redirection:false}),[false,true]);
});

test('the game plays these rules the same way',()=>{
 const format=regulationFormat('M-D'),engine=championsEngine(format),sim=createRequire(import.meta.url)('@pkmn/sim-champions-latest');
 const set=(species,ability,moves)=>({name:species,species,ability,moves,item:'',nature:'Serious',level:50,evs:{hp:32,atk:0,def:0,spa:0,spd:0,spe:0}});
 // The Pokemon the foe's move, aimed at our second slot, is played on.
 const drawn=(user,redirector)=>{
  const battle=new sim.Battle({formatid:format,format:engine.simDex.formats.get(format),seed:[1,2,3,4],
   p1:{name:'A',team:sim.Teams.pack([redirector,set('Snorlax','Immunity',['Protect','Body Slam'])])},p2:{name:'B',team:sim.Teams.pack([user,set('Milotic','Marvel Scale',['Recover'])])}});
  battle.makeChoices('team 12','team 12');
  battle.makeChoices('move 1, move 2 2','move 1 2, move 1');
  const line=battle.log.find(l=>l.startsWith('|move|p2a:'));
  assert.ok(line,battle.log.join('\n'));
  return line.split('|')[4].slice(0,3);
 };
 const powder=set('Volcarona','Flame Body',['Rage Powder']),follow=set('Clefable','Unaware',['Follow Me']);
 for(const r of [powder,follow]){
  assert.equal(drawn(set('Rotom-Wash','Levitate',['Will-O-Wisp']),r),'p1a');
  assert.equal(drawn(set('Rotom-Wash','Levitate',['Thunderbolt']),r),'p1a');
  assert.equal(drawn(set('Archaludon','Stalwart',['Flash Cannon']),r),'p1b');
  assert.equal(drawn(set('Archaludon','Stamina',['Flash Cannon']),r),'p1a');
 }
 assert.equal(drawn(set('Venusaur','Overgrow',['Leech Seed']),powder),'p1b','Rage Powder does not draw a Grass type');
 assert.equal(drawn(set('Venusaur','Overgrow',['Leech Seed']),follow),'p1a');
});
