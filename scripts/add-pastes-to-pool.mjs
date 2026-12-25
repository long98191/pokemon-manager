// Add teams from pokepast.es to a regulation's AI team pool.
//
//   npm run add:pastes -- --links <file with paste links> --cache <folder> --format gen9championsvgc2026regmc
//     [--pool <team-pool.json>] [--seed 2027]
//
// Each paste is downloaded once into --cache (`<id>.json`), so a second run
// only asks for what is missing (behind a proxy, set NODE_USE_ENV_PROXY=1). A paste has to hold six Pokémon, be legal in
// the regulation, and be new. Real natures and Stat Points are kept; the spread guesser fills in what a paste leaves out,
// as for replay sheets. A team the pool already has (same species, items,
// abilities and moves) is not added twice, but takes the paste's natures and
// Stat Points where the pool only had guesses.
//
// Teams the pool has keep their titles, so rating games still match them; new
// ones are 'Paste <id>' at the end, with source 'paste'. Running it again
// changes nothing. `npm run build:team-pool` writes the pool from replays
// alone: run this again after it.
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {championsEngine} from '../src/teams/champions-engine.mjs';
import {getFormat} from '../src/teams/formats.mjs';
import {showdownValidate} from '../src/teams/validator.mjs';
import {createSpreadGuesser,legalSpread} from '../src/teams/spread-guesser.mjs';
import {STAT_KEYS} from '../src/teams/stats.mjs';
import {teamPoolFile} from '../src/teams/team-pool.mjs';
import {hash} from '../src/util.mjs';
import {TEAM_POOL_SCHEMA,poolText,teamKey} from './build-team-pool.mjs';
import {isEntryModule} from './parallel-games.mjs';

export function parseArgs(args){
 const o={links:null,cache:null,format:null,pool:null,seed:2027};
 for(let i=0;i<args.length;i+=2){const k=args[i].slice(2),v=args[i+1];if(!args[i].startsWith('--')||!Object.hasOwn(o,k)||v==null)throw Error('Invalid option '+args[i]);o[k]=k==='seed'?Number(v):v;}
 for(const k of ['links','cache','format'])if(!o[k])throw Error('--'+k+' is required');
 if(!getFormat(o.format).champions)throw Error('--format takes a Champions regulation');
 o.pool??=teamPoolFile(o.format);
 return o;
}
// The distinct paste ids in a text, in order.
export const pasteIds=text=>[...new Set([...text.matchAll(/pokepast\.es\/([0-9a-f]{16})(?![0-9a-f])/g)].map(m=>m[1]))];

const wait=ms=>new Promise(r=>setTimeout(r,ms));
export async function fetchPaste(id,cache,{get=fetch,tries=3,pause=1000}={}){
 const file=join(cache,id+'.json');
 if(existsSync(file))return JSON.parse(readFileSync(file,'utf8'));
 for(let n=1;;n++){
  try{
   const r=await get('https://pokepast.es/'+id+'/json',{signal:AbortSignal.timeout(30000)});
   if(!r.ok)throw Error('HTTP '+r.status);
   const {title,author,notes,paste}=await r.json();
   if(typeof paste!=='string')throw Error('no team text');
   const out={id,title,author,notes,paste};writeFileSync(file,JSON.stringify(out));return out;
  }catch(e){if(n>=tries)throw Error(id+': '+e.message);await wait(pause*2**(n-1));}
 }
}

const spent=evs=>STAT_KEYS.reduce((t,k)=>t+(evs?.[k]||0),0);
const hasSpread=s=>legalSpread(s.evs)&&spent(s.evs)>0;
// A paste's team text -> sets, keeping only what the pool stores.
export function readPaste(paste,Teams){
 const sets=Teams.import(paste.replace(/\r/g,'').replace(/^Stat Points:/gm,'EVs:'));
 if(sets?.length!==6)throw Error('not six Pokémon ('+(sets?.length||0)+')');
 return sets.map(s=>{
  const evs=Object.fromEntries(STAT_KEYS.map(k=>[k,s.evs?.[k]||0]));
  // Main series EVs (up to 252 a stat, 508 in all) have no exact Stat Points.
  const points=spent(evs)>0&&legalSpread(evs);
  return {species:s.species,item:s.item||'',ability:s.ability||'',moves:[...s.moves],nature:s.nature||'',...(points?{evs}:{}),...(s.gender?{gender:s.gender}:{})};
 });
}

// Some pastes write the Mega forme as the species ('Salamence-Mega', often with
// the Mega's ability). A Pokémon is registered as it starts the battle: its base
// forme, with the ability most pool sets of it and its stone have when the
// paste names one it can't have before it Mega Evolves. The same goes for other
// formes that only exist in battle (Palafin-Hero).
export function unmega(sets,dex,poolTeams){
 return sets.map(s=>{
  const mega=dex.species.get(s.species);
  if(!mega.exists||!(mega.battleOnly||/^(.+-)?Mega(-[XYZ])?$/.test(mega.forme)))return s;
  const base=dex.species.get(mega.battleOnly||mega.changesFrom||mega.baseSpecies),own=Object.values(base.abilities);
  if(own.includes(s.ability))return {...s,species:base.name};
  const same=poolTeams.flatMap(t=>t.sets).filter(x=>x.species===base.name&&own.includes(x.ability)),stone=same.filter(x=>x.item===s.item),n=new Map();
  for(const x of stone.length?stone:same)n.set(x.ability,(n.get(x.ability)||0)+1);
  return {...s,species:base.name,ability:[...n].sort((a,b)=>b[1]-a[1])[0]?.[0]??own[0]};
 });
}

/**
 * @param {object} pool     a team pool file's content; not changed
 * @param {Array}  pastes   [{id, paste}]
 * @param {string} [event]  the teams are an event's team lists (scripts/add-event-teams.mjs): they are marked
 *                          `event` (and titled 'Event <id>') instead of `paste`
 * @returns {{pool:object, report:{added:number, known:number, improved:number, repeated:number, rejected:object[]}}}
 */
export function addPastes(pool,pastes,{seed=2027,event=null}={}){
 const {dex,Teams}=championsEngine(pool.format);
 const teams=structuredClone(pool.teams),byKey=new Map(teams.map(t=>[teamKey(t.sets,dex),t]));
 const report={added:0,known:0,improved:0,repeated:0,rejected:[]},read=[];
 for(const p of pastes){
  try{read.push({id:p.id,sets:unmega(readPaste(p.paste,Teams),dex,pool.teams)});}
  catch(e){report.rejected.push({id:p.id,reason:String(e.message).split('\n')[0]});}
 }
 const shown=teams.flatMap(t=>t.sets.filter((_,i)=>t.provenance[i].startsWith('sheet/')));
 const guesser=createSpreadGuesser({dex,natureExamples:[...shown,...read.flatMap(p=>p.sets.filter(s=>s.nature))],mode:'sample'}),seen=new Set();
 for(const {id,sets} of read){
  const key=teamKey(sets,dex),old=byKey.get(key);
  // Later copies of a team in the same batch: the first one stands.
  if(seen.has(key)){report.repeated++;continue;}
  const from=old?sets.map(s=>{
   const i=old.sets.findIndex(x=>x.species===s.species);
   return i<0||hasSpread(s)?s:{...old.sets[i],provenance:old.provenance[i]};
  }):sets;
  const guess=guesser.guessTeam(from,{seed:hash(seed,key)});
  const next=guess.sets.map(s=>({species:s.species,ability:s.ability,item:s.item,moves:s.moves,nature:s.nature,evs:s.evs,...(s.gender?{gender:s.gender}:{})}));
  const provenance=guess.provenance.map((p,i)=>from[i].provenance??p.nature+'/'+p.spread);
  try{showdownValidate(Teams.export(structuredClone(next)).replace(/^Stat Points:/gm,'EVs:'),pool.format);}
  catch(e){report.rejected.push({id,reason:String(e.message||e).split('\n')[0].replace(/^.*?:\s*/,'')});continue;}
  seen.add(key);
  if(old){
   report.known++;
   if(from.some(s=>!s.provenance)&&JSON.stringify([old.sets,old.provenance])!==JSON.stringify([next,provenance])){old.sets=next;old.provenance=provenance;report.improved++;}
   if(event){old.sources={...old.sources,event:1};old.event??=event;}
   else{old.sources={...old.sources,paste:1};old.paste??=id;}
  }else{
   const t={title:(event?'Event ':'Paste ')+id,id:hash(TEAM_POOL_SCHEMA,key).toString(36),games:0,wins:0,sources:event?{event:1}:{paste:1},...(event?{event}:{paste:id}),provenance,sets:next};
   teams.push(t);byKey.set(key,t);report.added++;
  }
 }
 const setProvenance={};for(const t of teams)for(const p of t.provenance)setProvenance[p]=(setProvenance[p]||0)+1;
 const fromPastes=teams.filter(t=>t.paste).length,fromEvents=teams.filter(t=>t.event).length;
 return {pool:{...pool,counts:{...pool.counts,teams:teams.length,pastes:fromPastes,...(fromEvents?{events:fromEvents}:{}),setProvenance},teams},report};
}

if(isEntryModule(import.meta.url)){
 const o=parseArgs(process.argv.slice(2)),ids=pasteIds(readFileSync(o.links,'utf8'));
 mkdirSync(o.cache,{recursive:true});
 const found=new Map(),failed=[],queue=[...ids];
 // A few at a time, to go easy on the site.
 await Promise.all(Array.from({length:4},async()=>{
  for(let id;(id=queue.shift());){
   const cached=existsSync(join(o.cache,id+'.json'));
   try{found.set(id,await fetchPaste(id,o.cache));}catch(e){failed.push(e.message);}
   if(!cached)await wait(150);
  }
 }));
 const pastes=ids.filter(id=>found.has(id)).map(id=>found.get(id));
 const {pool,report}=addPastes(JSON.parse(readFileSync(o.pool,'utf8')),pastes,{seed:o.seed});
 if(report.added||report.known)writeFileSync(o.pool,poolText(pool));
 console.log(JSON.stringify({links:ids.length,read:pastes.length,failed,...report,teams:pool.teams.length},null,1));
 if(failed.length)process.exitCode=1;
}
