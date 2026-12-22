import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {FORMATS,REGULATIONS,DEVELOPMENT_FORMAT,regulationFormat,getFormat} from '../src/teams/formats.mjs';
import {championsEngine,championsDex} from '../src/teams/champions-engine.mjs';
import {dexFormat} from '../src/teams/dex-format.mjs';
import {showdownValidate} from '../src/teams/validator.mjs';
import {catalog,validateDraft} from '../src/teams/catalog.mjs';
import {loadTeamPool,teamText} from '../src/teams/team-pool.mjs';
import {productionCompetitiveSources} from '../src/ai/doubles-speed-action.mjs';
import {normalizeBattlerProfile} from '../src/ai/battler-profile.mjs';
import {PRIMARY_DOUBLES_POLICY} from '../src/ai/doubles-policies.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {regulationTeams} from './fixtures/regulation-teams.mjs';

const [MA,MB,MC,MD]=REGULATIONS.map(regulationFormat);
const pool=loadTeamPool().teams;
const legal=id=>new Set(catalog(id).species.filter(s=>!s.banned).map(s=>s.name));
const legalItems=id=>new Set(catalog(id).items.filter(s=>!s.banned).map(s=>s.name));
const side=(id,team)=>({id,name:id,team,battlerProfile:normalizeBattlerProfile({})});
const play=(formatId,a,b,seed)=>doublesBattle({a:side('A',a),b:side('B',b),seed,...(formatId?{formatId}:{}),agents:{A:PRIMARY_DOUBLES_POLICY,B:PRIMARY_DOUBLES_POLICY},tuningByPlayer:{A:'standard',B:'standard'},timeoutMs:60000});
const events=r=>r.log.filter(l=>!l.startsWith('|t:|'));

test('M-A stays the default and the other regulations are formats of their own',()=>{
 assert.equal(DEVELOPMENT_FORMAT,MA);
 assert.equal(championsEngine().dex,championsDex);
 for(const [i,id] of [MA,MB,MC,MD].entries()){assert.equal(getFormat(id).regulation,REGULATIONS[i]);assert.ok(FORMATS[id].champions);}
 assert.throws(()=>regulationFormat('M-Z'),/Unknown regulation/);
 assert.throws(()=>championsEngine('gen9ou'),/not a Champions format/);
});

test('each regulation has its own dex object that names it',()=>{
 const dexes=[MA,MB,MC,MD].map(id=>championsEngine(id).dex);
 assert.equal(new Set(dexes).size,4);
 assert.deepEqual(dexes.map(dexFormat),[MA,MB,MC,MD]);
 assert.equal(dexFormat({}),MA);
});

test('every regulation keeps the earlier Pokémon and items and adds its own',()=>{
 const species=[MA,MB,MC,MD].map(legal),items=[MA,MB,MC,MD].map(legalItems);
 for(let i=1;i<4;i++){
  assert.deepEqual([...species[i-1]].filter(s=>!species[i].has(s)),[]);
  assert.deepEqual([...items[i-1]].filter(s=>!items[i].has(s)),[]);
 }
 const firstIn=(sets,name)=>REGULATIONS[sets.findIndex(s=>s.has(name))];
 assert.equal(firstIn(species,'Incineroar'),'M-A');
 assert.equal(firstIn(species,'Metagross'),'M-B');
 assert.equal(firstIn(species,'Rillaboom'),'M-C');
 assert.equal(firstIn(species,'Heatran'),'M-D');
 assert.equal(firstIn(items,'Life Orb'),'M-B');
 assert.equal(firstIn(items,'Rocky Helmet'),'M-C');
 assert.equal(firstIn(items,'Assault Vest'),'M-D');
});

test('team validation follows the regulation',()=>{
 const text=teamText(regulationTeams['M-D'][0]);
 assert.ok(showdownValidate(text,MD));
 for(const id of [MA,MB,MC])assert.equal(validateDraft(text,id).valid,false,id);
 for(const id of [MA,MB,MC,MD])assert.ok(showdownValidate(pool[0].text,id),id);
});

test('the AI priors use the species legal in the regulation being played',()=>{
 const names=id=>new Set(productionCompetitiveSources(championsEngine(id).dex).legalSpecies.map(s=>s.name));
 const ma=names(MA),mc=names(MC),md=names(MD);
 assert.ok(!ma.has('Rillaboom')&&mc.has('Rillaboom')&&!mc.has('Heatran')&&md.has('Heatran'));
});

test('games run in every regulation, and games of two regulations at once do not affect each other',async()=>{
 const teams={[MB]:regulationTeams['M-B'],[MC]:regulationTeams['M-C'],[MD]:regulationTeams['M-D']};
 for(const [id,[a,b]] of Object.entries(teams)){
  const r=await play(id,teamText(a),teamText(b),41);
  assert.equal(r.formatId,id);assert.equal(r.aiStats.errors,0);assert.ok(r.turns>0);teams[id]={a,b,log:events(r)};
 }
 const alone=await play(null,pool[0].text,pool[7].text,43);assert.equal(alone.formatId,MA);
 const md=teams[MD],[again,late]=await Promise.all([play(MA,pool[0].text,pool[7].text,43),play(MD,teamText(md.a),teamText(md.b),41)]);
 assert.deepEqual(events(again),events(alone));
 assert.deepEqual(events(late),md.log);
});
