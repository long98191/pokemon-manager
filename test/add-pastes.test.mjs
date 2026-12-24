import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {regulationFormat} from '../src/teams/formats.mjs';
import {championsEngine} from '../src/teams/champions-engine.mjs';
import {loadTeamPool} from '../src/teams/team-pool.mjs';
import {addPastes,fetchPaste,parseArgs,pasteIds,unmega} from '../scripts/add-pastes-to-pool.mjs';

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
