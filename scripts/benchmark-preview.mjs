import {readFileSync,writeFileSync} from 'node:fs';
import {championsDex} from '../src/teams/champions-engine.mjs';
import {rankOwnTeam,chooseOwnPreview} from '../src/ai/own-team-preview.mjs';
const argv=process.argv.slice(2);
if(argv.length&&(argv.length!==2||argv[0]!=='--out'||!argv[1]||argv[1].startsWith('--')))throw Error('Usage: --out filename.json');
const out=argv[1]||'alpha6413-preview.json';
const teams=JSON.parse(readFileSync(new URL('../test/fixtures/own-preview-teams.json',import.meta.url),'utf8'));
const results=[];
for(const t of teams){
 const start=performance.now(),rank=rankOwnTeam(t.sets,championsDex),coldMs=performance.now()-start;
 const actions=rank.rows.map(x=>({id:x.actionId}));
 const args={actions,sets:t.sets,dex:championsDex,r:()=>.5,profile:{battling:{teamSelection:20}}};
 chooseOwnPreview(args);
 const begin=performance.now();
 for(let i=0;i<1000;i++)chooseOwnPreview(args);
 const cachedMs=(performance.now()-begin)/1000,leadPairs=new Map();
 for(const row of rank.rows){
  const key=row.slots.slice(0,2).join(','),pair=leadPairs.get(key)||{lead:row.lead,probability:0};
  pair.probability+=row.probability;leadPairs.set(key,pair);
 }
 results.push({title:t.title,url:t.url,sets:t.sets,coldMs,cachedMs,temperature:rank.temperature,revision:rank.revision,personality:rank.personality,turn2Limits:rank.turn2Limits,continuationEvaluations:rank.continuationEvaluations,componentWeights:rank.componentWeights,openingPairs:rank.openingPairs,openingPlans:rank.openingPlans,weights:rank.weights,roles:rank.mons,top:rank.rows.slice(0,10),configurations:rank.rows,leadPairs:[...leadPairs.values()].sort((a,b)=>b.probability-a.probability),bring:rank.mons.map((m,i)=>({name:m.name,probability:rank.rows.filter(x=>x.slots.includes(i)).reduce((n,x)=>n+x.probability,0)}))});
}
writeFileSync(out,JSON.stringify({version:'0.2.0-beta.2-alpha.6.4.1.3',benchmark:'own-team-preview',teamSelection:20,personality:{aggression:10,riskTolerance:10,setupPreference:10,switchingTendency:10,predictionTendency:10},cachedIterations:1000,node:process.version,results},null,2)+'\n','utf8');
console.log('Preview benchmark saved to '+out);
