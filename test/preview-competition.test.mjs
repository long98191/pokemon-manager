import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {hash,rng} from '../src/util.mjs';
import {previewBenchmarkTeams} from '../scripts/preview-benchmark-rosters.mjs';
import {WEIGHT_PROFILES,parseCompetitionArgs,makeBlocks,canonicalAction,compactDistribution,scoreChoice,summarizeCompetition} from '../scripts/preview-competition-core.mjs';
test('default skill experiment schedules 2000 games and 500 distinct seed blocks',()=>{
 const o=parseCompetitionArgs([]),blocks=makeBlocks(5,o['games-per-matchup'],o.seed,hash),games=blocks.flatMap(b=>b.games);
 assert.equal(blocks.length,500);assert.equal(games.length,2000);assert.equal(new Set(blocks.map(b=>b.seed)).size,500);assert.equal(new Set(games.map(g=>g.id)).size,2000);
 for(let i=0;i<5;i++){assert.equal(games.filter(g=>g.test===i).length,400);assert.equal(games.filter(g=>g.control===i).length,400);for(let j=0;j<5;j++)if(i!==j){const rows=games.filter(g=>g.test===i&&g.control===j);assert.equal(rows.length,100);assert.equal(rows.filter(g=>g.p1===i).length,50);}}
 assert.deepEqual(blocks,makeBlocks(5,100,o.seed,hash));
});
test('each block swaps both roster skill and simulator side',()=>{for(const b of makeBlocks(6,2,2027,hash)){assert.equal(b.games.length,4);assert.equal(b.games.filter(g=>g.test===b.a).length,2);assert.equal(b.games.filter(g=>g.p1===b.a).length,2);assert.equal(new Set(b.games.map(g=>g.test+':'+g.p1)).size,4);}});
test('strict options and canonical choices',()=>{
 assert.equal(parseCompetitionArgs(['--workers','4','--repair-fixtures','--resume']).workers,4);
 for(const args of [['--games-per-matchup','3'],['--selection-test','1'],['--workers','0'],['--seed','4294967296'],['--wat'],['--out'],['--resume','--resume']])assert.throws(()=>parseCompetitionArgs(args));
 assert.equal(canonicalAction([3,1,5,0]),'team 2416');assert.throws(()=>canonicalAction([1,1,2,3]));
});
test('report uses actual winner group, half-point draws, and balanced roster contrast',()=>{
 const teams=[{title:'A',sets:Array.from({length:6},(_,i)=>({species:'A'+i}))},{title:'B',sets:Array.from({length:6},(_,i)=>({species:'B'+i}))}];
 const row={ownScore:.5,matchupScore:.6,finalScore:.52,rank:1,regret:0,matchupComponents:{lead:.5,offense:.6,defense:.7,speed:.8}},scores={native:row,expert:row};
 const blocks=makeBlocks(2,4,10,hash).map(b=>({...b,records:b.games.map((g,i)=>({id:g.id,winner:i===3?null:'test',test:{team:g.test,opponent:g.control,side:g.p1===g.test?'p1':'p2',slots:[0,1,2,3],scores,previewMs:1},control:{team:g.control,opponent:g.test,side:g.p1===g.control?'p1':'p2',slots:[0,1,2,4],scores,previewMs:1},metrics:{damageCalls:2},wallMs:10,turns:5}))}));
 const s=summarizeCompetition(blocks,teams,rng(1));assert.equal(s.overall.games,8);assert.equal(s.overall.wins,6);assert.equal(s.overall.draws,2);assert.equal(s.overall.pointRate,.875);assert.equal(s.paired.seedBlocks,2);assert.equal(s.performance.damageCalls,16);assert.equal(s.byRoster[0].testGames,4);assert.equal(s.directional[0].selection.test.uniqueConfigurations,1);assert.equal(s.calibration.utility.withinStratumCorrelation,null);
});
test('common expert scores and regret are independent of native selection ratings',()=>{
 const native={rows:[{actionId:'a',finalScore:.7},{actionId:'b',finalScore:.6}],expectedOwn:.5,expectedMatchup:.5,expectedUtility:.65};
 const expert={rows:[{actionId:'b',finalScore:.8},{actionId:'a',finalScore:.5}]},r=scoreChoice(native,expert,'a');
 assert.equal(r.native.rank,1);assert.equal(r.expert.rank,2);assert.ok(Math.abs(r.expert.regret-.3)<1e-12);assert.throws(()=>scoreChoice(native,expert,'c'));
});

test('shared competition fixtures retain the approved Floette and Perish corrections',()=>{
 const teams=JSON.parse(readFileSync(new URL('./fixtures/own-preview-teams.json',import.meta.url),'utf8'));
 assert.equal(teams.length,6);
 const floette=teams.find(t=>t.title==='Logane Floette').sets.find(s=>s.species==='Floette-Eternal');
 assert.equal(floette.name,'Floette-Eternal');assert.equal(floette.ability,'Flower Veil');assert.equal(floette.item,'Floettite');
 const perish=teams.find(t=>t.title==='UB_Slow Perish').sets;
 assert.equal(perish.find(s=>s.species==='Incineroar').item,'Shuca Berry');assert.equal(perish.find(s=>s.species==='Kingambit').item,'Chople Berry');
 for(const t of teams){assert.equal(t.sets.length,6);assert.equal(new Set(t.sets.map(s=>s.item)).size,6);}
});

test('five preview rosters leave all six shared battle fixtures intact',()=>{
 const all=JSON.parse(readFileSync(new URL('./fixtures/own-preview-teams.json',import.meta.url),'utf8')),selected=previewBenchmarkTeams(all);
 assert.equal(all.length,6);assert.equal(selected.length,5);assert.ok(all.some(t=>t.title==='UB_Slow Perish'));assert.ok(!selected.some(t=>t.title==='UB_Slow Perish'));
 assert.deepEqual(selected.map(t=>t.title),all.slice(0,5).map(t=>t.title));
});
test('controlled profile weights are normalized; direct comparison permits equal skill only for distinct weights',()=>{
 assert.equal(Object.keys(WEIGHT_PROFILES).length,5);
 for(const w of Object.values(WEIGHT_PROFILES))assert.ok(Math.abs(Object.values(w).reduce((a,b)=>a+b,0)-1)<1e-12);
 assert.equal(parseCompetitionArgs(['--selection-control','20','--weights-test','no-speed'])['selection-control'],20);
 assert.throws(()=>parseCompetitionArgs(['--selection-control','20']));assert.throws(()=>parseCompetitionArgs(['--weights-test','unknown']));
});
