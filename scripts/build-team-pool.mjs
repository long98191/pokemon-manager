// Build the AI team pool from open-sheet Showdown replays.
//
//   npm run build:team-pool -- --replays <ots-format.jsonl[.gz]> [--out data/competitive/<regulation>/team-pool.json]
//     [--format gen9championsvgc2026regma] [--sources tournament,ladder] [--ladder-top 0.25]
//     [--ladder-min <rating>] [--bo3-min <rating>] [--mode sample] [--seed 2027]
//
// Input: the files `npm run replays:download -- fetch` writes (one game a line,
// account names already removed). Every game in them has open team sheets.
// Sources:
//   tournament  Showdown room tournament games (`|rated|Tournament battle`)
//   ladder      rated ladder games in the top --ladder-top share by rating
//               (best-of-3 games, <format>bo3, have a ladder and a cutoff of their
//               own). When the files hold only the high-rated games, give the full
//               ladder's cutoff with --ladder-min and --bo3-min.
//   unrated     challenges outside ladder and tournaments (off by default)
// Each distinct team (same species, items, abilities and moves) is kept once,
// with how often it was seen and won. Natures come from the sheets when shown
// (a set's most common one); every sheet that shows natures, from any source,
// also teaches the spread guesser (src/teams/spread-guesser.mjs), which fills
// in the hidden natures and all Stat Points. Teams the pinned validator
// rejects are left out and counted.
import {createReadStream,writeFileSync,mkdirSync} from 'node:fs';
import {createGunzip} from 'node:zlib';
import {createInterface} from 'node:readline';
import {dirname} from 'node:path';
import {championsEngine} from '../src/teams/champions-engine.mjs';
import {DEVELOPMENT_FORMAT,getFormat} from '../src/teams/formats.mjs';
import {showdownValidate} from '../src/teams/validator.mjs';
import {publicBuild} from '../src/ai/doubles-speed-priors.mjs';
import {createSpreadGuesser,GUESS_MODES,SPREAD_GUESSER_REVISION} from '../src/teams/spread-guesser.mjs';
import {regulationFolder} from '../src/teams/team-pool.mjs';
import {hash} from '../src/util.mjs';
import {isEntryModule} from './parallel-games.mjs';

export const TEAM_POOL_SCHEMA='team-pool-1';
export const SOURCES=Object.freeze(['tournament','ladder','unrated']);

export function parseArgs(args){
 const o={replays:null,out:null,format:DEVELOPMENT_FORMAT,sources:'tournament,ladder','ladder-top':.25,'ladder-min':0,'bo3-min':0,mode:'sample',seed:2027};
 for(let i=0;i<args.length;i+=2){const k=args[i].slice(2),v=args[i+1];if(!args[i].startsWith('--')||!Object.hasOwn(o,k)||v==null)throw Error('Invalid option '+args[i]);o[k]=typeof o[k]==='number'?Number(v):v;}
 if(!o.replays)throw Error('--replays is required');
 o.replays=o.replays.split(',');o.sources=o.sources.split(',');
 if(!o.sources.length||o.sources.some(s=>!SOURCES.includes(s)))throw Error('--sources takes '+SOURCES.join(', '));
 if(!(o['ladder-top']>0&&o['ladder-top']<=1))throw Error('--ladder-top must be in (0, 1]');
 if(!GUESS_MODES.includes(o.mode))throw Error('--mode takes '+GUESS_MODES.join(', '));
 if(!getFormat(o.format).champions)throw Error('--format takes a Champions regulation');
 o.out??=`data/competitive/${regulationFolder(o.format)}/team-pool.json`;
 return o;
}

// 'tournament' | 'ladder' | 'unrated' | 'other' (named tours such as National Pokemon Association)
export function gameKind(log){
 const m=/^\|rated\|(.*)$/m.exec(log);
 if(!m)return 'unrated';
 return m[1]==='Tournament battle'?'tournament':m[1]===''?'ladder':'other';
}
export function sheetsOf(log){
 const sheets={};let winner=null;
 for(const line of log.split('\n')){
  if(line.startsWith('|showteam|')){const side=line.split('|')[2];sheets[side]=line.slice(('|showteam|'+side+'|').length);}
  else if(line.startsWith('|win|'))winner=line.slice(5).trim();
 }
 return {sheets,winner};
}
const ladderCutoff=(ratings,top)=>{const r=ratings.filter(x=>x>0).sort((a,b)=>a-b);return r.length?r[Math.min(r.length-1,Math.floor((1-top)*r.length))]:Infinity;};
const clean=s=>({species:s.species,item:s.item||'',ability:s.ability||'',moves:[...s.moves],nature:s.nature||'',...(s.gender?{gender:s.gender}:{})});
export const teamKey=(sets,dex)=>JSON.stringify(sets.map(s=>{const b=publicBuild(s,dex);return [b.species,b.item,b.ability,b.moves];}).sort((a,b)=>JSON.stringify(a)<JSON.stringify(b)?-1:1));

async function* lines(path){
 const input=createReadStream(path),stream=path.endsWith('.gz')?input.pipe(createGunzip()):input;
 for await(const line of createInterface({input:stream,crlfDelay:Infinity}))if(line.trim())yield line;
}

export async function buildTeamPool(o){
 const {dex,Teams}=championsEngine(o.format);
 const games=[];
 for(const path of o.replays)for await(const line of lines(path)){const r=JSON.parse(line);const bo3=String(r.id).startsWith(o.format+'bo3-');if(!bo3&&!String(r.id).startsWith(o.format+'-'))continue;games.push({id:r.id,bo3,rating:Number(r.rating)||0,kind:gameKind(r.log),...sheetsOf(r.log)});}
 const kinds=Object.fromEntries([...SOURCES,'other'].map(k=>[k,games.filter(g=>g.kind===k).length]));
 const cutoffOf=(bo3,min)=>min||ladderCutoff(games.filter(g=>g.kind==='ladder'&&g.bo3===bo3).map(g=>g.rating),o['ladder-top']);
 const cutoff=cutoffOf(false,o['ladder-min']),bo3Cutoff=cutoffOf(true,o['bo3-min']);
 const keep=g=>o.sources.includes(g.kind)&&(g.kind!=='ladder'||g.rating>0&&g.rating>=(g.bo3?bo3Cutoff:cutoff));
 const teams=new Map(),examples=[],failures={unpack:0,size:0};let sheets=0;
 for(const g of games)for(const [side,packed] of Object.entries(g.sheets)){
  let sets;try{sets=Teams.unpack(packed);}catch{failures.unpack++;continue;}
  if(!sets||sets.length!==6){failures.size++;continue;}
  sets=sets.map(clean);for(const s of sets)if(s.nature)examples.push(s);
  if(!keep(g))continue;sheets++;
  const key=teamKey(sets,dex);let t=teams.get(key);
  if(!t)teams.set(key,t={key,sets,natures:sets.map(()=>new Map()),games:0,wins:0,sources:{},bestRating:0});
  t.games++;if(g.winner===side)t.wins++;t.sources[g.kind]=(t.sources[g.kind]||0)+1;if(g.kind==='ladder')t.bestRating=Math.max(t.bestRating,g.rating);
  // Slot order can differ between sheets of one team: match by species.
  for(const s of sets){const i=t.sets.findIndex(x=>x.species===s.species);if(i>=0&&s.nature)t.natures[i].set(s.nature,(t.natures[i].get(s.nature)||0)+1);}
 }
 const guesser=createSpreadGuesser({dex,natureExamples:examples,mode:o.mode}),out=[],rejected={};
 const ordered=[...teams.values()].sort((a,b)=>b.games-a.games||(a.key<b.key?-1:1));
 for(const t of ordered){
  const shown=t.natures.map(c=>[...c].sort((a,b)=>b[1]-a[1])[0]?.[0]||''),guess=guesser.guessTeam(t.sets.map((s,i)=>({...s,nature:shown[i]})),{seed:hash(o.seed,t.key)});
  const sets=guess.sets.map(s=>({species:s.species,ability:s.ability,item:s.item,moves:s.moves,nature:s.nature,evs:s.evs,...(s.gender?{gender:s.gender}:{})}));
  try{showdownValidate(Teams.export(structuredClone(sets)).replace(/^Stat Points:/gm,'EVs:'),o.format);}
  catch(e){const reason=String(e.message||e).split('\n')[0].replace(/^.*?:\s*/,'').slice(0,80);rejected[reason]=(rejected[reason]||0)+1;continue;}
  out.push({title:'Pool '+String(out.length+1).padStart(4,'0'),id:hash(TEAM_POOL_SCHEMA,t.key).toString(36),games:t.games,wins:t.wins,sources:t.sources,...(t.bestRating?{bestRating:t.bestRating}:{}),provenance:guess.provenance.map(p=>p.nature+'/'+p.spread),sets});
 }
 const provenance={};for(const t of out)for(const p of t.provenance)provenance[p]=(provenance[p]||0)+1;
 return {schema:TEAM_POOL_SCHEMA,format:o.format,guesser:SPREAD_GUESSER_REVISION,
  config:{sources:o.sources,ladderTop:o['ladder-top'],ladderCutoffRating:Number.isFinite(cutoff)?cutoff:null,...(games.some(g=>g.bo3)?{bo3CutoffRating:Number.isFinite(bo3Cutoff)?bo3Cutoff:null}:{}),mode:o.mode,seed:o.seed},
  input:{files:o.replays.map(p=>p.split('/').at(-1)),games:games.length,kinds,sheetsKept:sheets,natureExamples:examples.length,unreadableSheets:failures},
  counts:{teams:out.length,rejected:Object.values(rejected).reduce((a,b)=>a+b,0),rejectedReasons:rejected,setProvenance:provenance},
  notes:['Each team is a distinct species, item, ability and moves combination; games and wins count every sheet of it in the kept games.','provenance per set: nature source (sheet, build, species-moves, species-item, species, role) / spread source (replica, model).'],
  teams:out};
}

// One team a line, so a rebuild diffs team by team.
export function poolText(pool){const {teams,...head}=pool;return JSON.stringify({...head,teams:[]}).replace(/\[\]\}$/,'[\n'+teams.map(t=>JSON.stringify(t)).join(',\n')+'\n]}')+'\n';}

if(isEntryModule(import.meta.url)){
 const o=parseArgs(process.argv.slice(2)),started=performance.now(),pool=await buildTeamPool(o);
 mkdirSync(dirname(o.out),{recursive:true});writeFileSync(o.out,poolText(pool));
 const {teams,...summary}=pool;console.log(JSON.stringify({...summary,elapsedMs:Math.round(performance.now()-started)},null,1));
}
