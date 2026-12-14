// Team Selection win-rate ladder: each rating against a TS 12 control, both
// sides picking their own team at preview (no fixed preview), other battle
// attributes 12, personality 10, open sheets, primary policy, single games.
//
// benchmark:attributes cannot measure Team Selection: it gives both sides the
// same fixed preview from a neutral bank. Here only the preview differs, so
// the battle AI is identical on both sides.
//
// Teams: random pairs from the Regulation M-A replica teams
// (data/competitive/reg-ma/replica-teams.json) that import unchanged. Each
// block draws two distinct teams and plays four games on one battle seed:
// each team as the test side, each side as p1. Every rating cell reuses the
// same blocks, so cells share teams and random numbers. Blocks are
// independent draws, so intervals treat them as one stratum.
import {readFileSync,writeFileSync,appendFileSync,existsSync,renameSync} from 'node:fs';
import {cpus} from 'node:os';
import {championsDex as dex,ChampionsTeams} from '../src/teams/champions-engine.mjs';
import {DEVELOPMENT_FORMAT} from '../src/teams/formats.mjs';
import {showdownValidate} from '../src/teams/validator.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {publicSheet} from '../src/ai/doubles-knowledge.mjs';
import {BATTLING_ATTRIBUTES,PERSONALITY_ATTRIBUTES,normalizeBattlerProfile} from '../src/ai/battler-profile.mjs';
import {rankOpponentAwarePreview,chooseOpponentAwarePreview,OPPONENT_PREVIEW_REVISION} from '../src/ai/opponent-aware-preview.mjs';
import {PRIMARY_DOUBLES_POLICY,doublesPolicy} from '../src/ai/doubles-policies.mjs';
import {blunderChance} from '../src/ai/preview-blunders.mjs';
import {hash,rng} from '../src/util.mjs';
import {canonicalAction,mean,stats,entropy} from './preview-competition-core.mjs';
import {blockInference} from './attribute-benchmark-core.mjs';
import {isEntryModule,parseWorkers} from './parallel-games.mjs';
import {createPool} from '../src/parallel/pool.mjs';

export const TEAM_SELECTION_BENCHMARK_REVISION='team-selection-ladder-3';
const CONTROL=12,EXPERT=20,SOURCE=new URL('../data/competitive/reg-ma/replica-teams.json',import.meta.url);
const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');

export function selectionProfile(ts){
 return normalizeBattlerProfile({battling:Object.fromEntries(BATTLING_ATTRIBUTES.map(k=>[k,k==='teamSelection'?ts:12])),personality:Object.fromEntries(PERSONALITY_ATTRIBUTES.map(k=>[k,10]))});
}
// Replica teams whose import leaves every registered field unchanged (teams
// that register a Mega form directly are changed by the importer and skipped).
export function loadReplicaTeams(){
 const raw=JSON.parse(readFileSync(SOURCE,'utf8')),sig=s=>JSON.stringify([id(s.species),id(s.item),id(s.ability),id(s.nature),s.level||50,(s.moves||[]).map(id),['hp','atk','def','spa','spd','spe'].map(k=>s.evs?.[k]||0)]),teams=[],skipped=[];
 for(const t of raw){try{const text=ChampionsTeams.export(structuredClone(t.sets)).replace(/^Stat Points:/gm,'EVs:'),packed=showdownValidate(text,DEVELOPMENT_FORMAT),sets=ChampionsTeams.unpack(packed);
  if(!sets||sets.length!==6||t.sets.some((s,i)=>sig(s)!==sig(sets[i])))throw Error('import changed registered data');teams.push({title:t.title,text,sets});}catch(e){skipped.push({title:t.title,reason:String(e.message||e).slice(0,120)});}}
 return {teams,skipped,source:raw.length};
}
export function parseArgs(args){
 const o={ratings:'1,4,8,16,20',rounds:15,'blocks-per-round':20,seed:2027,workers:'auto',out:'reports/team-selection-ladder.json'},keys=new Set([...Object.keys(o),'stop-ci']),seen=new Set();
 for(let i=0;i<args.length;i++){const k=args[i].slice(2);if(!args[i].startsWith('--')||seen.has(k))throw Error('Unknown or duplicate option '+args[i]);seen.add(k);
  if(k==='resume'){o.resume=true;continue;}if(!keys.has(k))throw Error('Unknown option --'+k);const v=args[++i];if(!v||v.startsWith('--'))throw Error('Missing --'+k);o[k]=v;}
 o.ratings=String(o.ratings).split(',').map(Number);if(!o.ratings.length||o.ratings.some(r=>!Number.isInteger(r)||r<1||r>20||r===CONTROL)||new Set(o.ratings).size!==o.ratings.length)throw Error('Invalid --ratings (1..20, not '+CONTROL+')');o.ratings.sort((a,b)=>a-b);
 for(const [k,min,max] of [['rounds',2,1000],['blocks-per-round',2,1000],['seed',0,4294967295]]){if(!/^\d+$/.test(String(o[k]))||+o[k]<min||+o[k]>max)throw Error('Invalid --'+k);o[k]=+o[k];}
 if(o['stop-ci']!==undefined){const x=Number(o['stop-ci']);if(!(x>0&&x<=.5))throw Error('Invalid --stop-ci');o['stop-ci']=x;}
 o.workers=parseWorkers(o.workers,32);return o;
}
// Base blocks: a random pair of distinct teams and one battle seed each.
export function baseBlocks(o,n){
 const blocks=[],seeds=new Set();
 for(let round=0;round<o.rounds;round++)for(let j=0;j<o['blocks-per-round'];j++){
  const key=round+'-'+j,r=rng(hash(o.seed,'team-selection-pair',key)),a=Math.floor(r()*n);let b=Math.floor(r()*(n-1));if(b>=a)b++;
  let seed=hash(o.seed,'team-selection-block',key);while(seeds.has(seed))seed=(seed+1)>>>0;seeds.add(seed);
  blocks.push({id:key,index:round,a,b,seed,games:[{test:a,control:b,p1:a,p2:b},{test:a,control:b,p1:b,p2:a},{test:b,control:a,p1:a,p2:b},{test:b,control:a,p1:b,p2:a}].map((g,i)=>({...g,id:key+'-'+i}))});
 }
 return blocks;
}
export function schedule(o,n){return o.ratings.flatMap(rating=>baseBlocks(o,n).map(b=>({...b,rating,id:'ts'+rating+'/'+b.id,baseId:b.id})));}

// Worker side: one job is one game.
export async function createJobRunner({teams}){
 const view=k=>({sheetMode:'open',opponent:{pokemon:publicSheet(teams[k].sets,'open').map(sheet=>({species:sheet.species,sheet}))}});
 const blunders=doublesPolicy(PRIMARY_DOUBLES_POLICY).options.previewBlunders;
 return async job=>{
  const {rating,test,control,p1,p2,seed}=job,ts={[test]:rating,[control]:CONTROL},ranks=new Map();
  const rank=(k,opp,r)=>{const key=k+':'+opp+':'+r;let x=ranks.get(key);if(!x){const q=rankOpponentAwarePreview({sets:teams[k].sets,view:view(opp),dex,profile:selectionProfile(r)});x={mode:q.mode,rows:new Map(q.rows.map((row,i)=>[row.actionId,{rank:i+1,score:row.finalScore}])),best:q.rows[0].finalScore,entropy:entropy(q.rows.map(row=>row.probability))};ranks.set(key,x);}return x;};
  const player=k=>({id:'R'+k,name:teams[k].title,team:teams[k].text,battlerProfile:selectionProfile(ts[k])});
  try{
   const start=performance.now(),r=await doublesBattle({a:player(p1),b:player(p2),seed,sheetMode:'open',agents:{['R'+test]:PRIMARY_DOUBLES_POLICY,['R'+control]:PRIMARY_DOUBLES_POLICY},tuningByPlayer:{['R'+test]:'standard',['R'+control]:'standard'},timeoutMs:60000}),wallMs=performance.now()-start;
   if(r.winner!==null&&!['R'+test,'R'+control].includes(r.winner))throw Error('Unexpected winner '+r.winner);
   const side=k=>{const sel=r.aiStats.byPlayer['R'+k]?.selection;if(!sel)throw Error('No preview selection recorded');const actionId=canonicalAction(sel.slots),opp=k===test?control:test,own=rank(k,opp,ts[k]),ex=rank(k,opp,EXPERT);
    // Integrity: the battle's pick is the one this rating's selector draws from the game's preview stream.
    const chance=blunders===true?blunderChance(ts[k]):Number.isFinite(blunders)?blunders:0,expected=chooseOpponentAwarePreview({actions:[...own.rows.keys()].map(a=>({id:a,slots:a.slice(5).split('').map(x=>+x-1)})),sets:teams[k].sets,view:view(opp),dex,r:rng(hash(seed,'R'+k+'-preview')),profile:selectionProfile(ts[k]),...(chance>0?{blunder:{chance,r:rng(hash(seed,'R'+k+'-preview-blunders'))}}:{})}).actionId;
    return {team:k,actionId,mode:own.mode,blunder:r.aiStats.byPlayer['R'+k].previewBlunders>0,matchesSelector:canonicalAction(expected.slice(5).split('').map(x=>+x-1))===actionId,nativeRank:own.rows.get(actionId).rank,nativeEntropy:own.entropy,expertRank:ex.rows.get(actionId).rank,expertScore:ex.rows.get(actionId).score,expertRegret:ex.best-ex.rows.get(actionId).score};};
   return {id:job.id,winner:r.winner===null?null:r.winner==='R'+test?'test':'control',turns:r.turns,wallMs,test:side(test),control:side(control)};
  }catch(e){return {id:job.id,error:String(e.stack||e).slice(0,2000)};}
 };
}

const point=w=>w===null?.5:w==='test'?1:0,ok=b=>b.results.every(g=>!g.error),rate=b=>mean(b.results.map(g=>point(g.winner)));
const ONE='all';// one stratum: blocks are independent random draws
function summarize(blocks,o){
 const good=blocks.filter(ok);
 const cells=o.ratings.map(rating=>{const bs=good.filter(b=>b.rating===rating),games=bs.flatMap(b=>b.results),test=games.map(g=>g.test),control=games.map(g=>g.control),inf=blockInference(bs.map(b=>({pair:ONE,value:rate(b)-.5})),hash(o.seed,'ts',rating));
  return {rating,blocks:bs.length,failedBlocks:blocks.filter(b=>b.rating===rating&&!ok(b)).length,games:games.length,wins:games.filter(g=>g.winner==='test').length,draws:games.filter(g=>g.winner===null).length,winRate:mean(games.map(g=>point(g.winner))),confidence95:inf?.confidence95?.map(v=>.5+v)??null,standardError:inf?.standardError??null,pValue:inf?.pValue??null,
   bySide:['p1','p2'].map(s=>{const a=bs.flatMap(b=>b.results.filter((g,i)=>(b.games[i].p1===b.games[i].test)===(s==='p1')));return {side:s,games:a.length,winRate:mean(a.map(g=>point(g.winner)))};}),
   selection:{test:{meanExpertRank:mean(test.map(s=>s.expertRank)),meanExpertRegret:mean(test.map(s=>s.expertRegret)),meanNativeEntropy:mean(test.map(s=>s.nativeEntropy)),blunderRate:mean(test.map(s=>Number(!!s.blunder))),ownOnlyFallbacks:test.filter(s=>s.mode!=='fast').length},control:{meanExpertRank:mean(control.map(s=>s.expertRank)),meanExpertRegret:mean(control.map(s=>s.expertRegret))}},
   integrity:{selectorMismatches:games.filter(g=>!g.test.matchesSelector||!g.control.matchesSelector).length},performance:{wallMs:stats(games.map(g=>g.wallMs)),turns:stats(games.map(g=>g.turns))}};});
 const byBase=r=>new Map(good.filter(b=>b.rating===r).map(b=>[b.baseId,b])),endpoint=(x,y)=>{const lo=byBase(x),hi=byBase(y);return blockInference([...lo.keys()].filter(k=>hi.has(k)).map(k=>({pair:ONE,value:rate(hi.get(k))-rate(lo.get(k))})),hash(o.seed,'ts-endpoints',x,y));};
 const ratings=[...o.ratings,CONTROL].sort((a,b)=>a-b),curve=ratings.map(r=>r===CONTROL?.5:cells.find(c=>c.rating===r).winRate),mx=mean(ratings),my=mean(curve);
 // Does the TS 20 preview score of a pick predict the game? Within (team, opponent) strata, both sides' picks; descriptive.
 const obs=good.flatMap(b=>b.results.flatMap(g=>[['test',1],['control',0]].map(([k,s])=>({stratum:g[k].team+':'+(k==='test'?g.control.team:g.test.team),x:g[k].expertScore,rank:g[k].expertRank,y:g.winner===null?.5:Number((g.winner==='test')===(s===1))}))));
 const strata=new Map();for(const r of obs){const a=strata.get(r.stratum)||[];a.push(r);strata.set(r.stratum,a);}let xx=0,yy=0,xy=0;for(const a of strata.values()){const ax=mean(a.map(r=>r.x)),ay=mean(a.map(r=>r.y));for(const r of a){xx+=(r.x-ax)**2;yy+=(r.y-ay)**2;xy+=(r.x-ax)*(r.y-ay);}}
 const top=obs.filter(r=>r.rank<=10),rest=obs.filter(r=>r.rank>45);
 return {cells,curve:{ratings,winRate:curve,slopePerPoint:curve.reduce((n,v,i)=>n+(ratings[i]-mx)*(v-my),0)/ratings.reduce((n,r)=>n+(r-mx)**2,0),endpoint:endpoint(o.ratings[0],o.ratings.at(-1)),pairs:o.ratings.flatMap((x,i)=>o.ratings.slice(i+1).map(y=>({low:x,high:y,...endpoint(x,y)})))},
  calibration:{observations:obs.length,withinStratumCorrelation:xx&&yy?xy/Math.sqrt(xx*yy):null,expertTop10:{n:top.length,winRate:mean(top.map(r=>r.y))},expertBottomHalf:{n:rest.length,winRate:mean(rest.map(r=>r.y))},note:'Picks ranked by the TS 20 preview evaluator against that opponent; win rate of the side that made the pick. Descriptive, not causal.'}};
}

if(isEntryModule(import.meta.url)){
 const o=parseArgs(process.argv.slice(2)),{teams,skipped,source}=loadReplicaTeams(),blocks=schedule(o,teams.length),path=o.out+'.checkpoint.jsonl';
 console.error(`Replica teams: ${teams.length} of ${source} import unchanged`);
 const header={revision:TEAM_SELECTION_BENCHMARK_REVISION,config:{ratings:o.ratings,rounds:o.rounds,blocksPerRound:o['blocks-per-round'],seed:o.seed,stopCI:o['stop-ci']??null},previewRevision:OPPONENT_PREVIEW_REVISION,policy:PRIMARY_DOUBLES_POLICY,teams:teams.length};
 const done=new Map();
 if(existsSync(path)){if(!o.resume)throw Error('Checkpoint exists; use --resume or another --out');const lines=readFileSync(path,'utf8').trimEnd().split('\n');if(JSON.stringify(JSON.parse(lines.shift()))!==JSON.stringify(header))throw Error('Checkpoint settings differ');for(const l of lines){if(!l.endsWith('}'))continue;const b=JSON.parse(l);done.set(b.id,b);}}
 else writeFileSync(path,JSON.stringify(header)+'\n',{flag:'wx'});
 const pool=createPool({module:import.meta.url,setup:{teams},workers:o.workers}),start=performance.now();let stopAfter=null,lastCheck=null;
 try{
  for(let round=0;round<o.rounds;round++){
   const todo=blocks.filter(b=>b.index===round&&!done.has(b.id));
   await Promise.all(todo.map(async b=>{const results=await Promise.all(b.games.map(g=>pool.run({id:b.rating+'/'+g.id,rating:b.rating,test:g.test,control:g.control,p1:g.p1,p2:g.p2,seed:b.seed})));const rec={...b,results};appendFileSync(path,JSON.stringify(rec)+'\n');done.set(b.id,rec);}));
   const played=blocks.filter(b=>b.index<=round).map(b=>done.get(b.id)),errors=played.filter(b=>!ok(b)).length,halfWidths=Object.fromEntries(o.ratings.map(r=>{const se=blockInference(played.filter(b=>b.rating===r&&ok(b)).map(b=>({pair:ONE,value:rate(b)-.5})),0,0)?.standardError;return [r,Number.isFinite(se)?1.96*se:null];}));
   lastCheck={rounds:round+1,halfWidths};
   console.error(`Round ${round+1}/${o.rounds}: ${played.length*4} games, ${errors} failed blocks, ${((performance.now()-start)/1000).toFixed(0)} s, 95% half-widths `+o.ratings.map(r=>'TS'+r+' '+(halfWidths[r]*100).toFixed(1)+' ('+(100*mean(played.filter(b=>b.rating===r&&ok(b)).map(rate))).toFixed(1)+'%)').join(', '));
   if(round>=1&&o['stop-ci']&&Object.values(halfWidths).every(w=>w!==null&&w<=o['stop-ci'])&&round+1<o.rounds){stopAfter=round+1;break;}
  }
 }finally{await pool.close();}
 const used=blocks.filter(b=>stopAfter===null||b.index<stopAfter).map(b=>done.get(b.id)).filter(Boolean),summary=summarize(used,o);
 const report={revision:TEAM_SELECTION_BENCHMARK_REVISION,format:DEVELOPMENT_FORMAT,policy:PRIMARY_DOUBLES_POLICY,previewRevision:OPPONENT_PREVIEW_REVISION,config:header.config,control:CONTROL,teamSource:'data/competitive/reg-ma/replica-teams.json',teamsUsable:teams.length,teamsSkipped:skipped,node:process.version,cpu:cpus()[0]?.model,workers:o.workers,elapsedMs:performance.now()-start,
  stopping:o['stop-ci']?{rule:'95% half-width of every rated cell\'s win rate at most the target, checked after each whole round from the second',target:o['stop-ci'],roundsPlanned:o.rounds,roundsPlayed:stopAfter??o.rounds,stoppedEarly:stopAfter!==null,lastCheck}:null,
  errors:used.flatMap(b=>b.results.filter(g=>g.error).map(g=>({block:b.id,game:g.id,error:g.error}))),
  notes:['Both sides use the primary policy with identical battle profiles (other attributes 12, personality 10); only Team Selection differs, and each side picks its own team at preview from its own preview stream.','Single games; draws count half. Intervals are normal intervals over independent blocks of four games (two random replica teams, each played by both ratings from both sides). A block with any failed game is left out of every summary for that rating.','Expert rank/score: the pick\'s place in the TS 20 ranking against that opponent (reference only, never used to choose).'],
  teamTitles:teams.map(t=>t.title),...summary,blocks:used};
 writeFileSync(o.out+'.tmp',JSON.stringify(report)+'\n');renameSync(o.out+'.tmp',o.out);
 console.log(JSON.stringify({out:o.out,stopping:report.stopping,errors:report.errors.length,curve:report.curve,cells:report.cells.map(({bySide,performance,...c})=>c),calibration:report.calibration},null,1));
}
