import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {regulationFormat} from '../src/teams/formats.mjs';
import {championsEngine} from '../src/teams/champions-engine.mjs';
import {loadTeamPool} from '../src/teams/team-pool.mjs';
import {addPastes,fetchPaste,parseArgs,pasteIds,unmega} from '../scripts/add-pastes-to-pool.mjs';
import {addEventTeams,listPaste,parseArgs as eventArgs} from '../scripts/add-event-teams.mjs';

const format=regulationFormat('M-C'),{teams:all,...head}=loadTeamPool(format);
const bare=t=>{const {text,...rest}=t;return rest;},replays=all.filter(t=>!t.paste);
const small={...head,teams:replays.slice(0,4).map(bare)},fresh=replays[4];
const hidden=text=>text.replace(/^EVs:.*\n/gm,'').replace(/^.* Nature.*\n/gm,'');

test('reads each paste link once',()=>{
 const a='0123456789abcdef',b='fedcba9876543210';
 assert.deepEqual(pasteIds(`https://pokepast.es/${a}\nhttps://pokepast.es/${b}\nhttps://pokepast.es/${a}/raw`),[a,b]);
 assert.throws(()=>parseArgs(['--links','x','--cache','y','--format','gen9ou']));
});

test('new teams join the pool with their own spreads, once',()=>{
 const pastes=[{id:'new',paste:fresh.text},{id:'again',paste:fresh.text},{id:'short',paste:fresh.text.split('\n\n')[0]}];
 const {pool,report}=addPastes(small,pastes);
 assert.equal(report.added,1);assert.equal(report.repeated,1);assert.equal(report.rejected.length,1);
 const t=pool.teams.at(-1);
 assert.equal(t.title,'Paste new');assert.deepEqual(t.sources,{paste:1});
 assert.ok(t.provenance.every(p=>p==='sheet/given'),t.provenance.join());
 assert.deepEqual(t.sets.map(s=>s.evs),fresh.sets.map(s=>s.evs));
 assert.deepEqual(pool.teams.slice(0,4),small.teams);assert.equal(small.teams.length,4);
 assert.deepEqual(addPastes(pool,pastes).pool,pool,'a second run changes nothing');
});

test('a paste without spreads gets guessed ones',()=>{
 const {pool,report}=addPastes(small,[{id:'open',paste:hidden(fresh.text)}]);
 assert.equal(report.added,1);assert.ok(pool.teams.at(-1).provenance.every(p=>!p.endsWith('/given')));
});

test('a team the pool has takes real spreads and keeps its title',()=>{
 const old=replays[0],{pool,report}=addPastes(small,[{id:'known',paste:old.text}]);
 assert.equal(report.known,1);assert.equal(report.added,0);assert.equal(pool.teams.length,4);
 assert.equal(pool.teams[0].title,old.title);assert.equal(pool.teams[0].games,old.games);
 assert.ok(pool.teams[0].provenance.every(p=>p==='sheet/given'));
 const kept=addPastes(small,[{id:'known',paste:hidden(old.text)}]).pool.teams[0];
 assert.deepEqual(kept.sets,small.teams[0].sets);assert.deepEqual(kept.provenance,small.teams[0].provenance);
});

test('a Mega forme written as the species becomes the Pokémon that holds the stone',()=>{
 const {dex}=championsEngine(format),mega=replays.find(t=>t.sets.some(s=>s.item==='Salamencite')),i=mega.sets.findIndex(s=>s.item==='Salamencite');
 const as=(species,ability)=>unmega([{...mega.sets[i],species,ability}],dex,replays)[0];
 assert.deepEqual(as('Salamence-Mega','Moxie'),{...mega.sets[i],ability:'Moxie'});
 assert.equal(as('Salamence-Mega','Aerilate').ability,'Intimidate');
 assert.equal(unmega([{species:'Floette-Mega',item:'Floettite',ability:'Fairy Aura',moves:[]}],dex,replays)[0].species,'Floette-Eternal');
 assert.equal(unmega([{species:'Palafin-Hero',item:'Mystic Water',ability:'Zero to Hero',moves:[]}],dex,replays)[0].species,'Palafin','formes that only exist in battle too');
 assert.deepEqual(unmega(mega.sets,dex,replays),mega.sets);
});

test('downloads a paste once and retries',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'pastes-'));let calls=0;
 const get=async()=>{if(++calls===1)return {ok:false,status:503};return {ok:true,json:async()=>({title:'T',author:'A',notes:'',paste:'x'})};};
 try{
  assert.equal((await fetchPaste('a',dir,{get,pause:1})).paste,'x');assert.equal(calls,2);
  await fetchPaste('a',dir,{get});assert.equal(calls,2);
 }finally{rmSync(dir,{recursive:true});}
});

test('an event\'s open team lists join the pool as event teams',()=>{
 const {dex}=championsEngine(format);
 // A sheet as Limitless shows it: names as the game writes them, no Stat Points.
 const sheet=t=>t.sets.map(s=>({species:s.species==='Floette-Eternal'?'Eternal Flower Floette':s.species,slug:s.species.toLowerCase(),item:s.item,ability:s.ability,nature:s.nature,moves:s.moves}));
 const floette=replays.find((t,i)=>i>4&&t.sets.some(s=>s.species==='Floette-Eternal'));
 const lists=[{place:1,sets:sheet(fresh)},{place:2,sets:sheet(fresh)},{place:3,sets:sheet(floette)},{place:4,sets:sheet(fresh).slice(0,5)},
  {place:5,sets:sheet(replays[0])},{place:6,sets:sheet(fresh).map((s,i)=>i?s:{...s,item:'Held Item:'})}];
 const {pool,report}=addEventTeams(small,lists,'lv');
 assert.deepEqual(report.incomplete,['lv-0004','lv-0006']);
 assert.equal(report.added,2);assert.equal(report.repeated,1);assert.equal(report.known,1);assert.equal(report.rejected.length,0);
 const t=pool.teams.at(-2);
 assert.equal(t.title,'Event lv-0001');assert.equal(t.event,'lv');assert.deepEqual(t.sources,{event:1});assert.equal(t.paste,undefined);
 assert.deepEqual(t.sets.map(s=>s.nature),fresh.sets.map(s=>s.nature),'natures as shown');
 assert.ok(t.provenance.every(p=>!p.endsWith('/given')),'Stat Points guessed');
 assert.ok(pool.teams.at(-1).sets.some(s=>s.species==='Floette-Eternal'),'a shown name the dex lacks is read from its slug');
 assert.equal(pool.teams[0].title,small.teams[0].title);assert.equal(pool.teams[0].event,'lv');
 assert.equal(pool.counts.events,3);
 assert.deepEqual(addEventTeams(pool,lists,'lv').pool,pool,'a second run changes nothing');
 assert.equal(listPaste(sheet(fresh).map((s,i)=>i?s:{...s,moves:['Protect','-','-','-']}),dex),null);
 assert.throws(()=>eventArgs(['--lists','x','--event','Las Vegas','--format',format]));
});
