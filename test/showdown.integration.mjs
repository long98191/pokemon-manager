// Run explicitly after npm install. It is intentionally excluded from npm test.
import test from 'node:test';import assert from 'node:assert/strict';
import {Controller} from '../src/controller.mjs';
import {archetypes,exportTeam} from '../src/data.mjs';import {showdownBattle,showdownValidate} from '../src/showdown.mjs';
test('all presets are legal Gen 9 OU teams',async t=>{for(const [name,roster] of Object.entries(archetypes))await t.test(name,()=>assert.doesNotThrow(()=>showdownValidate(exportTeam(roster))));});
test('career creation validates all 33 trainers and saves the initial state',()=>{let saved;const c=new Controller({mode:'showdown',battle:showdownBattle,validate:showdownValidate,save:s=>{saved=s;}});c.action('new',{name:'Test',seed:42});assert.equal(c.state.trainers.length,33);assert.equal(saved,c.state);});
test('Gen 9 OU rejects Yawn; corrected Sun and Trick room presets pass',()=>{for(const name of ['Sun','Trick room']){const text=exportTeam(archetypes[name]);assert.match(text,/^- Body Press$/m);assert.doesNotThrow(()=>showdownValidate(text));const illegal=text.replace(/(Torkoal @[^\n]*[\s\S]*?^- )Body Press$/m,'$1Yawn');assert.notEqual(illegal,text);assert.throws(()=>showdownValidate(illegal),/Yawn|Sleep/i);}});
test('two AI trainers complete a real Showdown battle', {timeout:40000},async()=>{let a={id:'a',name:'A',team:exportTeam(archetypes.Balance),skill:3,style:'Balance'},b={id:'b',name:'B',team:exportTeam(archetypes.Rain),skill:4,style:'Rain'};let result=await showdownBattle({a,b,seed:42});assert.ok(['a','b',null].includes(result.winner));assert.ok(result.turns>0);assert.ok(result.log.length>0);});
test('manual choices use Showdown request options',{timeout:40000},async()=>{let a={id:'a',name:'A',team:exportTeam(archetypes.Balance),skill:3,style:'Balance'},b={id:'b',name:'B',team:exportTeam(archetypes.Rain),skill:4,style:'Rain'},count=0;let result=await showdownBattle({a,b,seed:42,manualId:'a',onChoice:async v=>{count++;return (v.actions.find(x=>x.kind==='move')||v.actions[0]).id;}});assert.ok(count>0);assert.ok(['a','b',null].includes(result.winner));});

test('real manual battle supplies both previews, stable opponent observations and terminal replay', {timeout:60000},async()=>{
 const a={id:'a',name:'A',team:exportTeam(archetypes.Balance),skill:3,style:'Balance'};
 const b={id:'b',name:'B',team:exportTeam(archetypes.Rain),skill:4,style:'Rain'};
 let preview=false,observed=false;
 const result=await showdownBattle({a,b,seed:93,manualId:'a',onChoice:async v=>{
   if(v.phase==='preview'){preview=true;assert.equal(v.own.length,6);assert.equal(v.opponent.pokemon.length,6);assert.ok(v.opponent.pokemon.every(p=>p.revealedMoves.length===0&&p.hp===null));}
   if(v.opponent.activeId){observed=true;assert.ok(v.opponent.pokemon.some(p=>p.active));assert.ok(v.opponent.pokemon.every(p=>!('maxHP' in p)&&!('stats' in p)));}
   return (v.actions.find(x=>x.kind==='move')||v.actions[0]).id;
 }});
 assert.ok(preview&&observed);assert.equal(result.formatId,'gen9ou');assert.ok(result.log.some(x=>/^\|(win|tie)(\||$)/.test(x)));
});

test('Showdown catalog, learnsets and set import/export',async()=>{const {catalog,speciesDetails,importSets,exportSets,validateDraft}=await import('../src/teams/catalog.mjs');const c=catalog('gen9ou');assert.ok(c.species.length>100);assert.ok(c.species.some(x=>x.name==='Great Tusk'));assert.ok(c.items.some(x=>x.name==='Leftovers'));const t=await speciesDetails('gen9ou','Torkoal');assert.ok(t.abilities.some(a=>a.name==='Drought'));assert.ok(t.moves.some(m=>m.name==='Body Press'));assert.ok(!t.moves.some(m=>m.name==='Yawn'&&!m.banned));const sets=importSets(exportTeam(archetypes.Balance));sets[0].name='Tusk';sets[0].teraType='Water';sets[0].ivs={...sets[0].ivs,atk:0};const exported=exportSets(sets),roundtrip=importSets(exported);assert.equal(roundtrip[0].name,'Tusk');assert.equal(roundtrip[0].teraType,'Water');assert.equal(roundtrip[0].ivs.atk,0);assert.equal(validateDraft(exported,'gen9ou').valid,true);assert.equal(validateDraft('','gen9ou').valid,false);assert.throws(()=>catalog('gen9doublesou'),/Unsupported/);});

test('format catalog identifies banned and eligible species',async()=>{const {catalog,speciesDetails}=await import('../src/teams/catalog.mjs');const c=catalog('gen9ou');assert.equal(c.species.find(s=>s.name==='Great Tusk').banned,false);assert.equal(c.species.find(s=>s.name==='Miraidon').banned,true);assert.equal((await speciesDetails('gen9ou','Miraidon')).banned,true);});
