// Import only explicitly invested Champions sets. No EV conversion or guessed spreads.
import {existsSync,readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {championsDex as dex,championsValidator,ChampionsTeams} from '../src/teams/champions-engine.mjs';
import {auditReplicaTeams,fullBuildKey} from '../src/ai/doubles-speed-priors.mjs';
const dir=new URL('../data/competitive/reg-ma/',import.meta.url);
const file=n=>new URL(n,dir);
const keys=['hp','atk','def','spa','spd','spe'];
const stats={hp:'hp',atk:'atk',def:'def',spa:'spa',spd:'spd',spe:'spe'};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const readJSON=(name,fallback)=>existsSync(file(name))?JSON.parse(readFileSync(file(name),'utf8')):fallback;
const atomic=(name,obj)=>{const p=file(name),t=new URL(p.href+'.tmp');writeFileSync(t,JSON.stringify(obj,null,2)+'\n');renameSync(t,p);};
export const teamKey=t=>JSON.stringify(t.sets.map(fullBuildKey).sort());
export const validateTeam=sets=>championsValidator.validateTeam(ChampionsTeams.import(ChampionsTeams.export(sets.map(s=>({...s,name:s.species,level:50}))).replace(/^Stat Points:/gm,'EVs:')));
function canonical(table,value,label){
 const entry=table.get(value);if(!entry?.exists)throw Error('Unknown '+label+': '+value);return entry.name;
}
export function parseInvestments(block){
 const lines=block.split('\n').map(s=>s.trim());
 const investments=lines.filter(s=>/^(?:EVs|Stat Points|SP):/i.test(s));
 if(investments.length!==1)throw Error('Expected one explicit investment line');
 const evs=Object.fromEntries(keys.map(k=>[k,0])),seen=new Set();
 const raw=investments[0].replace(/^[^:]+:\s*/,'');
 for(const part of raw.split('/')){
  const m=part.trim().match(/^(\d+)\s+(HP|Atk|Def|SpA|SpD|Spe)$/i);
  if(!m)throw Error('Malformed investment: '+part);
  const k=stats[m[2].toLowerCase()],v=Number(m[1]);
  if(seen.has(k)||!Number.isInteger(v)||v>32)throw Error('Duplicate stat or non-Champions investment: '+part);
  seen.add(k);evs[k]=v;
 }
 const total=keys.reduce((n,k)=>n+evs[k],0);
 if(total>66||total===0)throw Error('Invalid or uninvested SP total: '+total);
 return evs;
}
export function parsePaste(raw,url){
 if(!/^https:\/\/pokepast\.es\/[a-f0-9]{16}$/.test(url))throw Error('Invalid source URL');
 const clean=raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
 if(!clean||/<(?:!doctype|html|pre)[\s>]/i.test(clean))throw Error('Expected plain Pokepaste team text');
 const blocks=clean.split(/\n[ \t]*\n+/).filter(Boolean);
 if(blocks.length!==6)throw Error('Expected six complete Pokemon blocks; found '+blocks.length);
 const sets=blocks.map(block=>{
  const evs=parseInvestments(block),lines=block.split('\n').map(s=>s.trim());
  if(lines.filter(s=>/^Ability:\s*\S/i.test(s)).length!==1)throw Error('Missing or ambiguous ability');
  if(lines.filter(s=>/^[A-Za-z]+ Nature$/i.test(s)).length!==1)throw Error('Missing or ambiguous nature');
  if(lines.filter(s=>/^-\s+\S/.test(s)).length!==4)throw Error('Expected four explicit moves');
  const levels=lines.filter(s=>/^Level:/i.test(s));
  if(levels.length>1||levels.some(s=>!/^Level:\s*50$/i.test(s)))throw Error('Non-level-50 set');
  const ivs=lines.filter(s=>/^IVs:/i.test(s));
  if(ivs.length>1||ivs.some(s=>s.replace(/^IVs:\s*/i,'').split('/').some(p=>!/^31\s+(HP|Atk|Def|SpA|SpD|Spe)$/i.test(p.trim()))))throw Error('Nonstandard IVs: cannot represent in Champions');
  const parsed=ChampionsTeams.import(block.replace(/^(?:Stat Points|SP):/gmi,'EVs:'));
  if(!parsed||parsed.length!==1)throw Error('Unparseable Pokemon block');
  const s=parsed[0];
  if(!s.species||!s.ability||!s.nature||s.moves?.length!==4)throw Error('Incomplete parsed set');
  return {species:canonical(dex.species,s.species,'species'),ability:canonical(dex.abilities,s.ability,'ability'),item:s.item?canonical(dex.items,s.item,'item'):'',moves:s.moves.map(m=>canonical(dex.moves,m,'move')),nature:canonical(dex.natures,s.nature,'nature'),evs};
 });
 const team={title:'Pokepaste '+url.split('/').at(-1),source:url,sets};
 const audit=auditReplicaTeams({dex,teams:[team],validateTeam});
 if(audit.accepted.length!==1)throw Error(audit.rejected.flatMap(x=>x.errors).join('; ')||'Illegal team');
 return team;
}
async function download(url,cache,offline){
 const p=new URL(url.split('/').at(-1)+'.txt',cache);
 if(existsSync(p))return readFileSync(p,'utf8');
 if(offline)throw Error('Not in cache');
 let error;
 for(let attempt=0;attempt<3;attempt++){
  try{
   const response=await fetch(url+'/raw',{signal:AbortSignal.timeout(15000),redirect:'error',headers:{Accept:'text/plain','User-Agent':'PokemonManager-competitive-team-import/1.0'}});
   if(!response.ok){
    const e=Error('HTTP '+response.status);
    if(response.status!==429&&response.status<500){e.permanent=true;throw e;}
    const retry=Number(response.headers.get('retry-after'));
    if(Number.isFinite(retry)&&retry>0)await wait(Math.min(retry,60)*1000);
    throw e;
   }
   const raw=await response.text();
   if(!raw.trim()||raw.length>100000||/<(?:!doctype|html)[\s>]/i.test(raw))throw Error('Invalid raw response');
   const tmp=new URL(p.href+'.tmp');writeFileSync(tmp,raw);renameSync(tmp,p);return raw;
  }catch(e){error=e;if(e.permanent)break;await wait(1000*(attempt+1));}
 }
 throw error;
}
async function main(){
 const args=process.argv.slice(2),allowed=new Set(['--offline','--allow-partial']);
 if(args.some(x=>!allowed.has(x)))throw Error('Usage: node scripts/import-pokepaste-teams.mjs [--offline] [--allow-partial]');
 const urls=readFileSync(file('pokepaste-sources.txt'),'utf8').trim().split(/\s+/);
 if(!urls.length||new Set(urls).size!==urls.length||urls.some(u=>!/^https:\/\/pokepast\.es\/[a-f0-9]{16}$/.test(u)))throw Error('Invalid or duplicate source manifest');
 const originals=readJSON('replica-teams.json',null);if(!Array.isArray(originals)||!originals.length)throw Error('Missing existing replica teams');
 const old=readJSON('pokepaste-teams.json',[]);
 const cache=new URL('.pokepaste-cache/',dir);mkdirSync(cache,{recursive:true});
 const outcomes=new Array(urls.length);let cursor=0,done=0;
 await Promise.all(Array.from({length:4},async()=>{
  for(;;){
   const i=cursor++;if(i>=urls.length)return;
   const url=urls[i];let raw;
   try{raw=await download(url,cache,args.includes('--offline'));}
   catch(e){outcomes[i]={url,status:'fetch-error',reason:e.message};}
   if(raw!==undefined){
    try{outcomes[i]={url,status:'valid',team:parsePaste(raw,url)};}
    catch(e){outcomes[i]={url,status:'rejected',reason:e.message};}
   }
   if(++done%25===0||done===urls.length)console.log('Processed '+done+'/'+urls.length);
   if(!args.includes('--offline'))await wait(300);
  }
 }));
 // Merge by full normalized set signature, independent of roster and moveset order.
 // Existing replica records take precedence. Distinct investment spreads are not duplicates.
 const seen=new Map(originals.map(t=>[teamKey(t),t.title])),accepted=[];
 const previous=new Map(old.map(t=>[t.source,t]));
 for(const row of outcomes){
  if(row.status==='fetch-error'&&previous.has(row.url)){
   row.team=previous.get(row.url);row.status='retained-previous';
  }
  if(!row.team)continue;
  const k=teamKey(row.team);
  if(seen.has(k)){row.status='duplicate';row.duplicateOf=seen.get(k);}
  else{seen.set(k,row.team.title);accepted.push(row.team);if(row.status==='valid')row.status='accepted';}
  delete row.team;
 }
 const mergedAudit=auditReplicaTeams({dex,teams:[...originals,...accepted],validateTeam});
 if(mergedAudit.rejected.length)throw Error('Merged audit failed: '+JSON.stringify(mergedAudit.rejected));
 const counts={};for(const row of outcomes)counts[row.status]=(counts[row.status]||0)+1;
 const incomplete=Boolean(counts['fetch-error']||counts['retained-previous']);
 const report={sourceCount:urls.length,originalTeams:originals.length,importedTeams:accepted.length,mergedTeams:originals.length+accepted.length,mergedSets:mergedAudit.sets,counts,incomplete,outcomes};
 atomic('pokepaste-import-report.json',report);
 // Save partial results separately unless explicitly authorized; do not silently replace a good corpus.
 if(incomplete&&!args.includes('--allow-partial')){
  atomic('pokepaste-partial-teams.json',accepted);
  console.error('Fetch failures: staged partial results only. Retry or explicitly use --allow-partial.');
  process.exitCode=1;
 }else if(!accepted.length){console.error('No new legal unique teams; leaving existing corpus unchanged.');process.exitCode=1;}
 else atomic('pokepaste-teams.json',accepted);
 console.log(JSON.stringify({...report,outcomes:undefined},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
