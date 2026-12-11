// Focused authentic Champions regression, not a strength benchmark.
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {championsDex as dex,ChampionsTeams} from '../src/teams/champions-engine.mjs';
import {showdownValidate} from '../src/teams/validator.mjs';
import {DEVELOPMENT_FORMAT} from '../src/teams/formats.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {attributeProfile} from './attribute-benchmark-core.mjs';
import {publicSheet} from '../src/ai/doubles-knowledge.mjs';
import {rankOpponentAwarePreview,chooseOpponentAwarePreview} from '../src/ai/opponent-aware-preview.mjs';
import {hash,rng} from '../src/util.mjs';
let seeds=2,out='reports/alpha6521-observation.json',seed=2027;for(let i=2;i<process.argv.length;i++){const k=process.argv[i],v=process.argv[++i];if(k==='--out'&&v)out=v;else if(k==='--seeds'&&/^\d+$/.test(v)&&+v>=1&&+v<=100)seeds=+v;else if(k==='--seed'&&/^\d+$/.test(v)&&+v<=4294967295)seed=+v;else throw Error('Invalid option '+k);}
const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,''),sig=s=>JSON.stringify([id(s.species),id(s.item),id(s.ability),id(s.nature),s.level||50,(s.moves||[]).map(id),['hp','atk','def','spa','spd','spe'].map(k=>s.evs?.[k]||0)]);
const raw=JSON.parse(readFileSync(new URL('../test/fixtures/own-preview-teams.json',import.meta.url),'utf8')),profile=attributeProfile(),teams=raw.map(t=>{const team=ChampionsTeams.export(structuredClone(t.sets)).replace(/^Stat Points:/gm,'EVs:'),sets=ChampionsTeams.unpack(showdownValidate(team,DEVELOPMENT_FORMAT));if(sets.length!==6||t.sets.some((s,i)=>sig(s)!==sig(sets[i])))throw Error('Fixture import changed '+t.title);return {...t,team,sets};});
if(teams.length!==6||teams[5].title!=='UB_Slow Perish')throw Error('Unexpected fixtures');
const view=t=>({sheetMode:'open',opponent:{pokemon:publicSheet(t.sets,'open').map(sheet=>({species:sheet.species,sheet}))}}),records=[],failures=[],counts={observations:0,natureChecks:0,privacyChecks:0,ledgerChecks:0,trapChecks:0,confirmedTrapChecks:0,events:0,abilities:0,moves:0,heals:0},started=performance.now();
for(let i=0;i<5;i++){
 const input={sets:teams[i].sets,view:view(teams[5]),dex,profile,opponentSelection:10},rank=rankOpponentAwarePreview(input),actions=rank.rows.map(r=>({id:r.actionId,slots:r.slots}));
 for(const mode of ['trap','offense'])for(let j=0;j<seeds;j++){
 const s=hash(seed,i,mode,j),pick=chooseOpponentAwarePreview({...input,actions,r:rng(hash(s,'R'+i+'-preview'))}).actionId.slice(5),fixedPreview={['R'+i]:pick,R5:mode==='trap'?'2316':'5624'};
 for(const reverse of [false,true]){
 const p=k=>({id:'R'+k,name:teams[k].title,team:teams[k].team,battlerProfile:profile}),errors=[],local={observations:0,natureChecks:0,privacyChecks:0,ledgerChecks:0,trapChecks:0,confirmedTrapChecks:0,events:0,abilities:0,moves:0,heals:0},last=new Map(),checks=[];
 try{const r=await doublesBattle({a:p(reverse?5:i),b:p(reverse?i:5),seed:s,fixedPreview,sheetMode:'open',timeoutMs:60000,onChoiceRejection:e=>errors.push(e),onBenchmarkDecision:({view,playerId,trapSlots,requestFlags})=>{
 local.observations++;if(view.phase==='move'){for(const i of trapSlots){local.trapChecks++;if(view.slots[i]?.some(p=>p.kind==='switch'))checks.push('Known Shadow Tag switch offered');}for(const [i,a] of requestFlags.entries())if(a.trapped){local.confirmedTrapChecks++;if(view.slots[i]?.some(p=>p.kind==='switch'))checks.push('Confirmed trapped switch offered');}}const other=playerId==='R5'?teams[i]:teams[5],sheets=publicSheet(other.sets);
 for(const q of view.opponent.pokemon){if(!q.sheet)continue;const expected=sheets.find(x=>x.species===q.sheet.species);local.natureChecks++;if(!expected||expected.nature!==q.sheet.nature)checks.push('Nature mismatch');local.privacyChecks++;if(q.sheet.sp!==undefined||q.sheet.stats!==undefined||q.stats!==undefined)checks.push('Hidden stats exposed');}
 const e=view.battleEvents||[],prior=last.get(playerId)||0;local.ledgerChecks++;if(e.length<prior||e.some((x,k)=>!x.before||!x.after||x.raw!==view.log[x.sequence-1]||k&&x.sequence<=e[k-1].sequence))checks.push('Invalid event ledger');for(const x of e.slice(prior)){local.events++;local.abilities+=Number(x.tag==='-ability');local.moves+=Number(x.tag==='move');local.heals+=Number(x.tag==='-heal');}last.set(playerId,e.length);
 }});
 const record={opponent:teams[i].title,mode,seed:s,reverse,fixedPreview,winner:r.winner,turns:r.turns,errors,knownTrapBlocks:Object.values(r.aiStats.byPlayer).reduce((n,p)=>n+p.knownTrapBlocks,0),checks,...local};records.push(record);for(const k in counts)counts[k]+=local[k];if(errors.length||checks.length||r.aiStats.errors)failures.push({opponent:record.opponent,mode,seed:s,reverse,errors,checks,simulatorErrors:r.aiStats.errors});console.error(records.length+'/'+(20*seeds),record.opponent,mode,'rejections',errors.length);
 }catch(e){failures.push({opponent:teams[i].title,mode,seed:s,reverse,error:String(e.stack||e),errors});}
 }}}
const report={version:'alpha.6.5.2.1',seed,seeds,planned:20*seeds,completed:records.length,elapsedMs:performance.now()-started,counts,knownTrapBlocks:records.reduce((n,g)=>n+g.knownTrapBlocks,0),rejections:records.reduce((n,g)=>n+g.errors.length,0),failures,records};
report.trapCoverage=counts.trapChecks+counts.confirmedTrapChecks>0;report.passed=report.completed===report.planned&&!failures.length&&counts.natureChecks>0&&counts.privacyChecks>0&&counts.moves>0&&counts.ledgerChecks>0&&report.trapCoverage;
writeFileSync(out+'.tmp',JSON.stringify(report,null,2)+'\n');renameSync(out+'.tmp',out);console.log(JSON.stringify({...report,records:undefined},null,2));if(!report.passed)process.exitCode=1;
