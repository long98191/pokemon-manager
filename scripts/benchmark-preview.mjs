import {readFileSync,writeFileSync} from 'node:fs';
import {previewBenchmarkTeams} from './preview-benchmark-rosters.mjs';
import {championsDex} from '../src/teams/champions-engine.mjs';
import {rankOwnTeam,chooseOwnPreview} from '../src/ai/own-team-preview.mjs';
const argv=process.argv.slice(2);
if(argv.length&&(argv.length!==2||argv[0]!=='--out'||!argv[1]||argv[1].startsWith('--')))throw Error('Usage: --out filename.json');
const out=argv[1]||'reports/alpha6416-preview.json';
const teams=previewBenchmarkTeams(JSON.parse(readFileSync(new URL('../test/fixtures/own-preview-teams.json',import.meta.url),'utf8')));
const results=[];
for(const t of teams){
 const start=performance.now(),rank=rankOwnTeam(t.sets,championsDex),coldMs=performance.now()-start;
 const exact=(v,w)=>Object.entries(w).reduce((n,[k,x])=>n+x*v[k],0);
 const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-12;
 const valid=rank.rows.length===90&&new Set(rank.rows.map(x=>x.actionId)).size===90&&Math.abs(rank.rows.reduce((n,x)=>n+x.probability,0)-1)<1e-9&&rank.rows.every(x=>x.components.lead>0&&Number.isFinite(x.probability)&&x.probability>=0&&close(x.components.lead,exact(x.openingPlan.components,rank.componentWeights.lead))&&close(x.components.reserve,exact(x.details.reserve,rank.componentWeights.reserve))&&close(x.finalScore,exact(x.components,rank.weights)));
 if(!valid)throw Error('Invalid preview scores or distribution: '+t.title);
 const full=rankOwnTeam(t.sets,championsDex,{allPlanDiagnostics:true});
 for(let i=0;i<rank.rows.length;i++){if(rank.rows[i].actionId!==full.rows[i].actionId||rank.rows[i].probability!==full.rows[i].probability)throw Error('Diagnostics changed selection');rank.rows[i].details.openingDiagnostics=full.rows[i].details.openingDiagnostics;}
 const actions=rank.rows.map(x=>({id:x.actionId}));
 const args={actions,sets:t.sets,dex:championsDex,r:()=>.5,profile:{battling:{teamSelection:20}}};
 chooseOwnPreview(args);
 const begin=performance.now();
 for(let i=0;i<1000;i++)chooseOwnPreview(args);
 const cachedMs=(performance.now()-begin)/1000,leadPairs=new Map(),reservePairs=new Map();
 for(const row of rank.rows){
  const key=row.slots.slice(0,2).join(','),pair=leadPairs.get(key)||{lead:row.lead,probability:0};
  pair.probability+=row.probability;leadPairs.set(key,pair);
  const rk=row.slots.slice(2).join(','),rp=reservePairs.get(rk)||{reserve:row.reserve,probability:0};rp.probability+=row.probability;reservePairs.set(rk,rp);
 }
 results.push({title:t.title,url:t.url,sets:t.sets,coldMs,cachedMs,temperature:rank.temperature,revision:rank.revision,capacityModel:rank.capacityModel,personality:rank.personality,componentWeights:rank.componentWeights,openingPairs:rank.openingPairs,openingPlans:rank.openingPlans,weights:rank.weights,roles:rank.mons,validation:{uniqueConfigurations:90,nonzeroLeadScores:90,weightedFormulaPassed:true},reservePairs:[...reservePairs.values()].sort((a,b)=>b.probability-a.probability),pokemon:rank.mons.map((m,i)=>({name:m.name,lead:rank.rows.filter(x=>x.slots.slice(0,2).includes(i)).reduce((n,x)=>n+x.probability,0),reserve:rank.rows.filter(x=>x.slots.slice(2).includes(i)).reduce((n,x)=>n+x.probability,0),bring:rank.rows.filter(x=>x.slots.includes(i)).reduce((n,x)=>n+x.probability,0)})),top:rank.rows.slice(0,10),configurations:rank.rows,leadPairs:[...leadPairs.values()].sort((a,b)=>b.probability-a.probability),bring:rank.mons.map((m,i)=>({name:m.name,probability:rank.rows.filter(x=>x.slots.includes(i)).reduce((n,x)=>n+x.probability,0)}))});
}
writeFileSync(out,JSON.stringify({version:'0.2.0-beta.2-alpha.6.4.1.6',benchmark:'own-team-preview',teamSelection:20,personality:{aggression:10,riskTolerance:10,setupPreference:10,switchingTendency:10,predictionTendency:10},cachedIterations:1000,node:process.version,results},null,2)+'\n','utf8');
console.log('Preview benchmark saved to '+out);
