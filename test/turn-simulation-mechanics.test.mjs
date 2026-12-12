// Turn-simulation mechanics added in Alpha.6.5.4.6.2: stat changes from
// attacking moves and weather-dependent accuracy. Legacy baselines keep the
// old simulator, and the point-build role template stays frozen.
import test from 'node:test';
import assert from 'node:assert/strict';
import {simulateSequence,attackStatChanges} from '../src/ai/doubles-alpha62-sequence.mjs';
import {alpha5Config,resolveAlpha6Tuning} from '../src/ai/doubles-tuning.mjs';
import {moveAccuracy} from '../src/ai/damage-distribution.mjs';
import {estimator} from '../src/ai/doubles-agent.mjs';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {publicSheet,inferredSpread} from '../src/ai/doubles-knowledge.mjs';

const profile={battling:{damageCalculation:20,battleKnowledge:20,tacticalCoordination:20,prediction:20},personality:{}},config=alpha5Config(profile,resolveAlpha6Tuning());
const mon=(name,spe,extra={})=>({name,species:'Garchomp',hp:100,types:['Normal'],stats:{hp:150,spe},boosts:{},...extra});
const changes=id=>attackStatChanges(dex.moves.get(id));
const hit=(side,slot,target,extra={})=>({side,slot,kind:'attack',move:'tackle',priority:0,targets:[{side:1-side,slot:target}],...extra});
const spread=(side,slot,extra={})=>hit(side,slot,0,{spread:true,targets:[{side:1-side,slot:0},{side:1-side,slot:1}],...extra});
// A lowered Defense makes the next hit stronger, so a drop shows up in HP.
const damage=(a,b)=>({rolls:[(b.boosts?.def||0)<0?.6:.4],accuracy:1});
const run=(board,events,extra={})=>simulateSequence({board,events,config,damage,speed:p=>p?.stats?.spe||0,damageCorrections:true,...extra});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
const duel=user=>[[user,null],[mon('foe',100),null]];

test('move data yields user and secondary stat changes',()=>{
 assert.deepEqual(changes('closecombat'),{user:{def:-1,spd:-1},secondary:[]});
 assert.deepEqual(changes('dracometeor').user,{spa:-2});
 assert.deepEqual(changes('scaleshot').user,{def:-1,spe:1});
 assert.deepEqual(changes('snarl').secondary,[{chance:1,boosts:{spa:-1},self:false}]);
 assert.deepEqual(changes('flamecharge').secondary,[{chance:1,boosts:{spe:1},self:true}]);
 assert.equal(changes('earthquake'),null);
});

test('Close Combat lowers the user before a slower foe hits back',()=>{
 const events=()=>[hit(0,0,0,{move:'closecombat',statChanges:changes('closecombat')}),hit(1,0,0)];
 const r=run(duel(mon('user',200)),events());
 assert.deepEqual(r.remaining[0].p.boosts,{def:-1,spd:-1});near(r.remaining[0].hp,.4);
 // Legacy baselines keep the old simulator.
 const legacy=run(duel(mon('user',200)),events(),{damageCorrections:false});
 assert.deepEqual(legacy.remaining[0].p.boosts,{});near(legacy.remaining[0].hp,.6);
});

test('White Herb restores the drop once and is consumed',()=>{
 const r=run(duel(mon('user',200,{item:'whiteherb'})),[hit(0,0,0,{move:'closecombat',statChanges:changes('closecombat')}),hit(1,0,0)]);
 assert.deepEqual(r.remaining[0].p.boosts,{def:0,spd:0});assert.equal(r.remaining[0].p.itemRemoved,true);near(r.remaining[0].hp,.6);
});

test('no self drop when the target protects or the move cannot land',()=>{
 const cc=hit(0,0,0,{move:'closecombat',statChanges:changes('closecombat')});
 const guarded=run(duel(mon('user',200)),[cc,{side:1,slot:0,kind:'protect',move:'protect',priority:4}]);
 assert.deepEqual(guarded.remaining[0].p.boosts,{});
 const miss=run(duel(mon('user',200)),[cc],{damage:()=>({rolls:[.4],accuracy:.4})});
 assert.deepEqual(miss.remaining[0].p.boosts,{});
});

test('target drops apply per target and respect Covert Cloak, Shield Dust and Sheer Force',()=>{
 const snarl=()=>spread(0,0,{move:'snarl',statChanges:changes('snarl')});
 const r=run([[mon('a',200),null],[mon('b',100),mon('c',100,{item:'covertcloak'})]],[snarl()]);
 assert.deepEqual(r.remaining[2].p.boosts,{spa:-1});assert.deepEqual(r.remaining[3].p.boosts,{});
 const dust=run([[mon('a',200),null],[mon('b',100,{ability:'shielddust'}),null]],[snarl()]);
 assert.deepEqual(dust.remaining[2].p.boosts,{});
 const sheer=run([[mon('a',200,{ability:'sheerforce'}),null],[mon('b',100),mon('c',100)]],[snarl()]);
 assert.deepEqual(sheer.remaining[2].p.boosts,{});assert.deepEqual(sheer.remaining[3].p.boosts,{});
});

test('chance-based secondaries follow the 50% rule and self boosts apply',()=>{
 const moonblast=run(duel(mon('a',200)),[hit(0,0,0,{move:'moonblast',statChanges:changes('moonblast')})]);
 assert.deepEqual(moonblast.remaining[2].p.boosts,{});
 const charge=run(duel(mon('a',200)),[hit(0,0,0,{move:'flamecharge',statChanges:changes('flamecharge')})]);
 assert.deepEqual(charge.remaining[0].p.boosts,{spe:1});
});

test('Icy Wind lowers Speed once on both the corrected and legacy paths',()=>{
 const icy=()=>spread(0,0,{move:'icywind',speedDrop:true,statChanges:changes('icywind')});
 for(const damageCorrections of [true,false]){
  const r=run([[mon('a',200),null],[mon('b',100),mon('c',100)]],[icy()],{damageCorrections});
  assert.deepEqual(r.remaining[2].p.boosts,{spe:-1});assert.deepEqual(r.remaining[3].p.boosts,{spe:-1});
 }
});

test('weather sets Blizzard, Thunder, Hurricane and Storm accuracy',()=>{
 const m=id=>dex.moves.get(id),none={ability:'',item:''},acc=(id,weather,a=none,b=none)=>moveAccuracy(m(id),{weather},a,b);
 near(acc('blizzard','Snow'),1);near(acc('blizzard',undefined),.7);near(acc('blizzard','Rain'),.7);
 near(acc('blizzard','Snow',{ability:'Cloud Nine',item:''}),.7);
 near(acc('thunder','Rain'),1);near(acc('thunder','Sun'),.5);near(acc('hurricane','Heavy Rain'),1);
 near(acc('thunder','Rain',none,{ability:'',item:'Utility Umbrella'}),.7);
 near(acc('bleakwindstorm','Rain'),1);near(acc('bleakwindstorm','Sun'),.8);
 near(acc('earthquake','Rain'),1);
});

test('snow from the battle log reaches the corrected calculator',()=>{
 const sets=[{species:'Froslass',name:'Froslass',moves:['Blizzard','Protect'],item:'Never-Melt Ice',ability:'Snow Cloak',evs:{hp:2,spa:32,spe:32},nature:'Timid',level:50}];
 const own={name:'Froslass',species:'Froslass',hp:100,types:['Ice','Ghost'],item:'nevermeltice',ability:'snowcloak',boosts:{},level:50};
 const foe={name:'Garchomp',species:'Garchomp',hp:100,types:['Dragon','Ground'],boosts:{},level:50,sheet:publicSheet([{species:'Garchomp',moves:['Earthquake'],item:'Sitrus Berry',ability:'Rough Skin',evs:{hp:32,atk:32},nature:'Adamant'}])[0]};
 const accuracy=(weather,corrected)=>{
  const view={phase:'move',turn:1,field:{weather,conditions:{}},ownSideConditions:{},opponent:{sideConditions:{},pokemon:[foe]},activeOwn:[own,null],activeOpp:[foe,null],own:[own]};
  return estimator(view,sets,3,false,!corrected).damage(own,foe,dex.moves.get('blizzard'),false,false,{...view.field,sideConditions:[{},{}]}).accuracy;
 };
 near(accuracy('Snowscape',true),1);near(accuracy(null,true),.7);
 // The legacy estimator is frozen and keeps the move's listed accuracy.
 assert.notEqual(accuracy('Snowscape',false),1);
});

test('the point-build role template stays move-blind for the baseline',()=>{
 const sheet=publicSheet([{species:'Froslass',moves:['Blizzard','Hex','Aurora Veil','Protect'],item:'Froslassite',ability:'Snow Cloak',evs:{hp:26,spa:9,spd:15,spe:15},nature:'Timid'}])[0];
 const x=inferredSpread(dex,{species:'Froslass',sheet},[]);
 assert.equal(x.source,'role hypothesis');assert.equal(x.nature,'Timid');assert.deepEqual(x.sp,{hp:2,atk:32,spe:32});
});
