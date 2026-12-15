import test from 'node:test';
import assert from 'node:assert/strict';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {productionCompetitiveSources} from '../src/ai/doubles-speed-action.mjs';
import {publicBuild} from '../src/ai/doubles-speed-priors.mjs';
import {createSpreadGuesser,legalSpread,roleNature,MIN_SPENT} from '../src/teams/spread-guesser.mjs';
import {loadTeamPool} from '../src/teams/team-pool.mjs';
import {showdownValidate} from '../src/teams/validator.mjs';
import {gameKind,sheetsOf,poolText} from '../scripts/build-team-pool.mjs';
import {STAT_KEYS} from '../src/teams/stats.mjs';

const replica=productionCompetitiveSources(dex).audit.accepted,total=sp=>STAT_KEYS.reduce((n,k)=>n+sp[k],0);
const hide=(sets,{nature=false}={})=>sets.map(s=>({...s,evs:undefined,...(nature?{nature:''}:{})}));
const sample=createSpreadGuesser({dex}),likely=createSpreadGuesser({dex,mode:'likely'});

test('a set registered by a replica team borrows one of that set\'s real spreads',()=>{
 const key=s=>JSON.stringify(publicBuild(s,dex)),real=new Map();
 for(const t of replica)for(const s of t.sets){const k=key(s);if(!real.has(k))real.set(k,new Set());real.get(k).add(JSON.stringify(STAT_KEYS.map(x=>s.evs[x])));}
 for(const guesser of [sample,likely])for(const t of replica.slice(0,20)){
  const g=guesser.guessTeam(hide(t.sets),{seed:5});
  g.sets.forEach((s,i)=>{assert.equal(g.provenance[i].nature,'sheet');assert.equal(g.provenance[i].spread,'replica');assert.ok(real.get(key(t.sets[i])).has(JSON.stringify(STAT_KEYS.map(x=>s.evs[x]))),t.title+' '+s.species);});
 }
});

test('guessed natures exist and guessed spreads are legal and spend nearly every point',()=>{
 const odd=t=>t.sets.map(s=>({...s,evs:undefined,nature:'',item:s.item?'Big Root':'',moves:[...s.moves].reverse().slice(0,3).concat('Protect')}));
 for(const t of replica.slice(0,30))for(const guesser of [sample,likely]){
  const g=guesser.guessTeam(odd(t),{seed:9});
  for(const [i,s] of g.sets.entries()){assert.ok(dex.natures.get(s.nature).exists,s.nature);assert.ok(legalSpread(s.evs));assert.ok(total(s.evs)>=MIN_SPENT,JSON.stringify(s.evs));assert.notEqual(g.provenance[i].nature,'sheet');}
 }
});

test('sheet natures and given spreads are kept; results repeat by seed and vary between seeds',()=>{
 const t=replica[0],given=sample.guessTeam(t.sets,{seed:1});
 assert.deepEqual(given.sets.map(s=>s.evs),t.sets.map(s=>s.evs));assert.ok(given.provenance.every(p=>p.spread==='given'&&p.nature==='sheet'));
 const odd=replica.slice(0,40).map(x=>x.sets.map(s=>({...s,evs:undefined,item:'Big Root'})));
 const run=seed=>odd.map(sets=>sample.guessTeam(sets,{seed}).sets.map(s=>s.evs));
 assert.deepEqual(run(3),run(3));assert.notDeepEqual(run(3),run(4));
});

test('nature evidence is used from the most specific match down to a role default',()=>{
 const s={species:'Garchomp',item:'Big Root',ability:'Rough Skin',moves:['Earthquake','Dragon Claw','Rock Slide','Protect'],nature:''};
 const taught=createSpreadGuesser({dex,natureExamples:[{...s,nature:'Lax'},{...s,nature:'Lax'},{...s,nature:'Naive'}]});
 assert.deepEqual(taught.guessNature(s),{nature:'Lax',source:'build'});
 assert.equal(sample.guessNature(s).source,'species-moves');
 const odd={...s,moves:['Protect','Sandstorm','Substitute','Toxic']},item=replica.flatMap(t=>t.sets).find(x=>x.species==='Garchomp'&&x.item).item;
 assert.equal(sample.guessNature({...odd,item}).source,'species-item');assert.equal(sample.guessNature(odd).source,'species');
 assert.equal(roleNature(dex,{species:'Garchomp',moves:['Earthquake','Protect']}),'Jolly');
 assert.equal(roleNature(dex,{species:'Torkoal',moves:['Eruption','Protect']}),'Modest');
 assert.equal(roleNature(dex,{species:'Sinistcha',moves:['Rage Powder','Trick Room']}),'Bold');
});

test('pool script reads game kinds, sheets and winners',()=>{
 const log='|rated|Tournament battle\n|showteam|p1|Garchomp||SitrusBerry|RoughSkin|Earthquake,Protect|Jolly|||||50|\n|showteam|p2|Sneasler||WhiteHerb|Unburden|FakeOut,Protect||||||50|\n|win|p2';
 assert.equal(gameKind(log),'tournament');assert.equal(gameKind('|rated|\n'),'ladder');assert.equal(gameKind('|gametype|doubles'),'unrated');assert.equal(gameKind('|rated|National Pokemon Association'),'other');
 const {sheets,winner}=sheetsOf(log);assert.equal(winner,'p2');assert.ok(sheets.p1.startsWith('Garchomp||SitrusBerry'));assert.ok(sheets.p2.startsWith('Sneasler'));
 const text=poolText({schema:'x',teams:[{a:1},{b:2}]});assert.deepEqual(JSON.parse(text),{schema:'x',teams:[{a:1},{b:2}]});assert.equal(text.split('\n').length,5);
});

test('the committed pool loads, and its teams are legal',()=>{
 const pool=loadTeamPool();if(!pool)return;
 assert.ok(pool.teams.length>=1000);assert.equal(new Set(pool.teams.map(t=>t.title)).size,pool.teams.length);
 for(const t of pool.teams){assert.equal(t.sets.length,6);assert.ok(t.games>=1&&t.wins<=t.games);for(const s of t.sets){assert.ok(legalSpread(s.evs)&&total(s.evs)>0);assert.ok(dex.natures.get(s.nature).exists);}}
 for(const t of pool.teams.filter((_,i)=>i%200===0))assert.doesNotThrow(()=>showdownValidate(t.text,pool.format),t.title);
});
