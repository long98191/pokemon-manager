// Alpha.6.5.12.1: the battle log names snow 'Snowscape' and the AI's own
// weather events (Snow Warning, the Snowscape move) call it 'Snow'. The turn
// simulator took Snowscape under snow from the log for a new weather and
// scored it as a productive support move. Everything else (Blizzard's
// accuracy, Ice types' Defence, Slush Rush) already read both names.
import test from 'node:test';
import assert from 'node:assert/strict';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {chooseDoubles} from '../src/ai/doubles-agent.mjs';
import {teamText} from '../src/teams/team-pool.mjs';
import {PRIMARY_DOUBLES_POLICY} from '../src/ai/doubles-policies.mjs';
const ev=(x={})=>({hp:0,atk:0,def:0,spa:0,spd:0,spe:0,...x});
const S={
 abomasnow:{species:'Abomasnow',ability:'Snow Warning',item:'Abomasite',moves:['Blizzard','Protect','Ice Shard','Snowscape'],nature:'Modest',evs:ev({hp:32,spa:32,spd:2})},
 froslass:{species:'Froslass',ability:'Cursed Body',item:'Focus Sash',moves:['Blizzard','Aurora Veil','Shadow Ball','Protect'],nature:'Timid',evs:ev({hp:2,spa:32,spe:32})},
 scizor:{species:'Scizor',ability:'Technician',item:'Lum Berry',moves:['Bullet Punch','Close Combat','Swords Dance','Protect'],nature:'Adamant',evs:ev({hp:32,atk:32,def:2})},
 kingambit:{species:'Kingambit',ability:'Defiant',item:'Black Glasses',moves:['Kowtow Cleave','Sucker Punch','Iron Head','Protect'],nature:'Adamant',evs:ev({hp:32,atk:32,spd:2})},
 garchomp:{species:'Garchomp',ability:'Rough Skin',item:'Choice Scarf',moves:['Earthquake','Dragon Claw','Rock Slide','Iron Head'],nature:'Adamant',evs:ev({hp:4,atk:30,spe:32})},
 incineroar:{species:'Incineroar',ability:'Intimidate',item:'Shuca Berry',moves:['Fake Out','Flare Blitz','Parting Shot','Darkest Lariat'],nature:'Adamant',evs:ev({hp:32,atk:32,spe:2})},
 dragonite:{species:'Dragonite',ability:'Multiscale',item:'Lum Berry',moves:['Extreme Speed','Dragon Claw','Protect','Fire Punch'],nature:'Adamant',evs:ev({hp:32,atk:32,spd:2})},
 milotic:{species:'Milotic',ability:'Competitive',item:'Mystic Water',moves:['Icy Wind','Scald','Protect','Recover'],nature:'Bold',evs:ev({hp:32,def:21,spd:1,spe:12})},
 aerodactyl:{species:'Aerodactyl',ability:'Unnerve',item:'White Herb',moves:['Tailwind','Rock Slide','Dual Wingbeat','Protect'],nature:'Jolly',evs:ev({hp:2,atk:32,spe:32})},
};
const team=(...n)=>teamText([...n,'milotic','aerodactyl'].map(k=>structuredClone(S[k])));
const prof=r=>({battling:{damageCalculation:r,battleKnowledge:r,prediction:r,teamSelection:r,tacticalCoordination:r},personality:{aggression:10,riskTolerance:10,predictionTendency:10,switchingTendency:10,setupPreference:10}});

test('the AI scores a snowy board the same whether the weather reads Snowscape or Snow',{timeout:300000},async()=>{
 let st=null;
 await doublesBattle({a:{id:'A',name:'AI',team:team('abomasnow','froslass','scizor','garchomp'),battlerProfile:prof(12)},b:{id:'B',name:'S',team:team('garchomp','incineroar','dragonite','kingambit'),battlerProfile:prof(12)},seed:7,sheetMode:'open',manualId:'B',agents:{A:PRIMARY_DOUBLES_POLICY},tuningByPlayer:{A:'standard'},fixedPreview:{A:'1234'},timeoutMs:120000,benchmarkDecisionDiagnostics:false,
  onChoice:v=>v.phase==='preview'?'team 1234':st?'__forfeit__':v.actions[0].id,
  onBenchmarkDecision:c=>{if(!st&&c.playerId==='A'&&c.view.phase==='move'&&!c.view.forced)st=structuredClone({view:(({debug,actions,...v})=>v)(c.view),actions:c.actions,sets:c.sets,history:c.history});}});
 assert.equal(st?.view.field.weather,'Snowscape','Snow Warning set snow before the first move decision');
 const run=(policy,w)=>{const s=structuredClone(st);s.view.field.weather=w;const d=chooseDoubles({...s,r:()=>.5,policy,profile:prof(12),diagnostics:true,benchmarkExhaustive:true});return new Map(d.candidates.map(c=>[c.label,c]));};
 const differ=policy=>{const a=run(policy,'Snowscape'),b=run(policy,'Snow');return [...a].filter(([k,x])=>Math.abs(x.score-b.get(k).score)>1e-9).map(([k])=>k);};
 assert.deepEqual(differ(PRIMARY_DOUBLES_POLICY),[]);
 const old=differ('attributes-opponent-room');
 assert.ok(old.length>0&&old.every(k=>k.includes('Snowscape')),'the 6.5.12 primary misread only Snowscape plans');
 const snowscape=[...run(PRIMARY_DOUBLES_POLICY,'Snowscape').values()].filter(x=>x.label.includes('Snowscape'));
 assert.ok(snowscape.length>0&&snowscape.every(x=>x.features.productiveSupport===0&&x.features.ineffective>0),'Snowscape under snow does nothing');
});
