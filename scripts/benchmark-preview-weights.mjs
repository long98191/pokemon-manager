// Orchestrate paired competition runs without changing production weights.
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,existsSync,renameSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {WEIGHT_PROFILES,parseCompetitionArgs,mean} from './preview-competition-core.mjs';
const args=process.argv.slice(2),forward=[],seen=new Set();let mode='skill',out='reports/alpha64212-preview-weights.json';
for(let i=0;i<args.length;i++){
 const k=args[i];if(seen.has(k))throw Error('Duplicate option '+k);seen.add(k);
 if(k==='--resume'){forward.push(k);continue;}
 const v=args[++i];if(!v||v.startsWith('--'))throw Error('Missing value '+k);
 if(k==='--mode'){mode=v;continue;}if(k==='--out'){out=v;continue;}
 if(!['--games-per-matchup','--battle-attributes','--personality','--prediction-tendency','--opponent-selection','--seed','--workers'].includes(k))throw Error('Unknown option '+k);
 forward.push(k,v);
}
if(!['skill','head-to-head'].includes(mode))throw Error('Mode must be skill or head-to-head');
const opts=parseCompetitionArgs(forward),resume=!!opts.resume,stem=out.replace(/\.json$/,'');
if(existsSync(out)&&!resume)throw Error('Suite output exists: use --resume or another --out');
const profiles=Object.keys(WEIGHT_PROFILES).filter(n=>mode==='skill'||n!=='current'),runs=[];
const path=fileURLToPath(new URL('./benchmark-preview-competition.mjs',import.meta.url));
function verify(r,n){
 const c=r.config;if(!r.complete||r.completed!==20*opts['games-per-matchup']||c.gamesPerMatchup!==opts['games-per-matchup']||c.seed!==opts.seed||c.test!==20||c.control!==(mode==='skill'?1:20)||c.battleAttributes!==opts['battle-attributes']||c.personality!==opts.personality||c.predictionTendency!==opts['prediction-tendency']||c.opponentSelection!==opts['opponent-selection']||c.weightProfiles.test!==n||c.weightProfiles.control!==(mode==='skill'?n:'current')||JSON.stringify(c.matchupWeights.test)!==JSON.stringify(WEIGHT_PROFILES[n])||JSON.stringify(c.matchupWeights.control)!==JSON.stringify(WEIGHT_PROFILES[mode==='skill'?n:'current'])||r.teams.length!==5||r.teams.some(t=>t.title==='UB_Slow Perish'))throw Error('Incompatible completed report '+n);
}
for(const n of profiles){
 const file=stem+'-'+mode+'-'+n+'.json',childArgs=forward.filter(x=>x!=='--resume');
 if(resume&&existsSync(file+'.checkpoint.jsonl'))childArgs.push('--resume');
 childArgs.push('--selection-test','20','--selection-control',mode==='skill'?'1':'20','--weights-test',n,'--weights-control',mode==='skill'?n:'current','--out',file);
 // Always go through the child checkpoint fingerprint validation, even on resume.
 const child=spawnSync(process.execPath,[path,...childArgs],{stdio:'inherit'});
 if(child.error||child.status!==0)throw Error('Profile '+n+' failed: '+(child.error||child.status)+'; resume with the same arguments');
 const r=JSON.parse(readFileSync(file,'utf8'));verify(r,n);runs.push({name:n,file,report:r});
}
const first=runs[0].report,rosterKey=r=>JSON.stringify(r.teams.map(t=>[t.title,t.sets]));
for(const {report:r} of runs)if(rosterKey(r)!==rosterKey(first))throw Error('Roster mismatch across profiles');
const blockMap=r=>{const map=new Map();for(const g of r.records){let b=map.get(g.blockId);if(!b){b={seed:g.seed,rows:[]};map.set(g.blockId,b);}b.rows.push(g);}return map;};
const base=blockMap(first);
function blockDelta(r){
 const m=blockMap(r);if(m.size!==base.size)throw Error('Seed block count mismatch');
 const deltas=[];for(const [id,a] of base){const b=m.get(id);if(!b||a.seed!==b.seed||a.rows.length!==4||b.rows.length!==4||a.rows.some((g,i)=>g.id!==b.rows[i].id||g.test.team!==b.rows[i].test.team||g.control.team!==b.rows[i].control.team||g.test.side!==b.rows[i].test.side))throw Error('Schedule mismatch '+id);
  const point=g=>g.winner===null?.5:Number(g.winner==='test');deltas.push({pair:id.split('-').slice(0,2).join('-'),delta:mean(b.rows.map(point))-mean(a.rows.map(point))});
 }
 const groups=new Map();for(const d of deltas){if(!groups.has(d.pair))groups.set(d.pair,[]);groups.get(d.pair).push(d.delta);}
 const delta=mean(deltas.map(d=>d.delta));let variance=0;for(const a of groups.values()){if(a.length<2)return {delta,confidence95:null};const mu=mean(a);variance+=(a.length/deltas.length)**2*a.reduce((s,v)=>s+(v-mu)**2,0)/(a.length-1)/a.length;}
 const se=Math.sqrt(variance);return {delta,confidence95:[delta-1.96*se,delta+1.96*se],method:'Paired stratified seed-block normal CI; exploratory, unadjusted for multiple profiles'};
}
const summary={mode,profiles:WEIGHT_PROFILES,config:first.config,rosters:first.teams.map(t=>t.title),battles:runs.reduce((n,x)=>n+x.report.completed,0),runs:runs.map(({name,file,report:r})=>({name,file,weights:r.config.matchupWeights,overall:r.overall,paired:r.paired,deltaVsCurrent:mode==='skill'?blockDelta(r):null,byRoster:r.byRoster.map(({team,title,testPointRate,controlPointRate,skillContrast})=>({team,title,testPointRate,controlPointRate,skillContrast})),directional:r.directional.map(({test,control,wins,losses,draws,winRate,pointRate})=>({test,control,wins,losses,draws,winRate,pointRate})),calibration:r.calibration,performance:r.performance})),notes:['Skill mode tests 20 vs 1 with identical weights within each run; paired deltas compare against current weights on the same schedule. Head-to-head tests each alternative at skill 20 vs current weights at skill 20.','No production weights changed. Perish fixture is reserved for future battle-AI tests.','Confidence intervals are exploratory and unadjusted for multiple comparisons; validate the selected candidate on held-out seeds/rosters.']};
writeFileSync(out+'.tmp',JSON.stringify(summary,null,2)+'\n');renameSync(out+'.tmp',out);
console.log(JSON.stringify({out,mode,battles:summary.battles,runs:summary.runs.map(({name,overall,deltaVsCurrent})=>({name,overall,deltaVsCurrent}))},null,2));
