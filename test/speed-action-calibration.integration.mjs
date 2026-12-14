import test from 'node:test';
import assert from 'node:assert/strict';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {chooseDoubles} from '../src/ai/doubles-agent.mjs';
import {rankOpponentAwarePreview,chooseOpponentAwarePreview} from '../src/ai/opponent-aware-preview.mjs';
import {publicSheet} from '../src/ai/doubles-knowledge.mjs';
import {createSpeedPriorModel,excludeEvaluationTeams} from '../src/ai/doubles-speed-priors.mjs';
import {audit,databaseFor} from '../scripts/speed-prior-data.mjs';
import {prepareSpeedBenchmarkTeam} from '../scripts/speed-benchmark-import.mjs';
import {sampleSpeedTeams,crossSpeedBlocks} from '../scripts/speed-benchmark-schedule.mjs';
import {attributeProfile} from '../scripts/attribute-benchmark-core.mjs';
import {hash,rng} from '../src/util.mjs';
import {resolveAlpha6Tuning} from '../src/ai/doubles-tuning.mjs';
const eligible=[];
for(const t of audit.accepted){try{if(t.sets.some(s=>{const f=dex.species.get(s.species);return f.isMega||f.battleOnly||/-mega(?:-|$)/i.test(f.name||'');}))continue;eligible.push(prepareSpeedBenchmarkTeam(t));}catch{}}
const neutral=attributeProfile(),profile={...neutral,battling:{...neutral.battling,battleKnowledge:20}},tuning={...resolveAlpha6Tuning(),noviceNoise:0,eliteNoise:0};
function selection(teams,k,opp,seed){const input={sets:teams[k].sets,view:{sheetMode:'open',opponent:{pokemon:publicSheet(teams[opp].sets).map(sheet=>({species:sheet.species,sheet}))}},dex,profile:neutral,opponentSelection:10},rank=rankOpponentAwarePreview(input);return chooseOpponentAwarePreview({...input,actions:rank.rows.map(r=>({id:r.actionId,slots:r.slots})),r:rng(hash(seed,'R'+k+'-preview'))}).actionId.slice(5);}
const fixtures=[
 {name:'Floette/Venusaur defensive Earth Power',n:1,opponent:1,block:'0-1-0',own:['Floette-Eternal','Venusaur'],foes:['Sneasler','Dragonite'],expected:'move 4, move 3 1 mega'},
 {name:'Floette/Archaludon defensive Draco Meteor',n:3,opponent:5,block:'0-5-0',own:['Floette-Eternal','Archaludon'],foes:['Sneasler','Incineroar'],expected:'move 4 mega, move 2 1'}
];
for(const fixture of fixtures)test('real chooser regression: '+fixture.name,{timeout:90000},async()=>{
 const {groupA,groupB}=sampleSpeedTeams(eligible,fixture.n,2029),teams=[...groupA,...groupB],titles=new Set(teams.map(t=>t.title)),split=excludeEvaluationTeams(audit.accepted,audit.accepted.filter(t=>titles.has(t.title)),dex),priorModel=createSpeedPriorModel({dex,database:databaseFor(split.teams)}),block=crossSpeedBlocks(fixture.n,1,2027).find(b=>b.id===fixture.block),op=fixture.opponent;
 assert.ok(block);const player=k=>({id:'R'+k,name:teams[k].title,team:teams[k].team,battlerProfile:neutral});
 const fixedPreview={R0:selection(teams,0,op,block.seed),['R'+op]:selection(teams,op,0,block.seed)};
 let checked=false;
 await doublesBattle({a:player(0),b:player(op),seed:block.seed,sheetMode:'open',fixedPreview,priorModel,agents:{R0:'attributes-speed-v43',['R'+op]:'attributes-speed-legacy'},timeoutMs:60000,onBenchmarkDecision:ctx=>{
  if(checked||ctx.playerId!=='R0'||ctx.view.phase!=='move'||ctx.view.turn!==1)return;checked=true;
  assert.deepEqual(ctx.view.activeOwn.map(p=>p.species),fixture.own);assert.deepEqual(ctx.view.activeOpp.map(p=>p.species),fixture.foes);
  assert.ok(ctx.actions.some(a=>a.id===fixture.expected),'reference action must be legal');
  const seed=hash(block.seed,ctx.playerId,ctx.view.turn,'eye'),input={view:ctx.view,actions:ctx.actions,sets:ctx.sets,history:ctx.history,priorModel,diagnostics:true,tuning,profile,policy:'attributes'};
  const bounded=chooseDoubles({...input,r:rng(seed)}),exhaustive=chooseDoubles({...input,r:rng(seed),benchmarkExhaustive:true});
  assert.ok(bounded.beamActionIds.includes(fixture.expected),'missing reference defensive action: '+fixture.expected+'; retained '+bounded.beamActionIds.join('; '));
  const regret=exhaustive.candidates[0].score-bounded.candidates[0].score;assert.ok(regret<=.25+1e-9,'beam regret '+regret);assert.equal(bounded.metrics.retained,12);// Alpha.6.5.6.1: one 12-plan beam at every rating.
 }});assert.ok(checked,'Turn 1 fixture not captured');
});
