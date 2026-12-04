import {readFileSync} from 'node:fs';
import {championsDex} from '../src/teams/champions-engine.mjs';
import {rankOwnTeam,chooseOwnPreview} from '../src/ai/own-team-preview.mjs';
const teams=JSON.parse(readFileSync(new URL('../test/fixtures/own-preview-teams.json',import.meta.url),'utf8'));
for(const t of teams){const start=performance.now(),rank=rankOwnTeam(t.sets,championsDex),coldMs=performance.now()-start;const actions=rank.rows.map(x=>({id:x.actionId}));const args={actions,sets:t.sets,dex:championsDex,r:()=>.5,profile:{battling:{teamSelection:20}}};chooseOwnPreview(args);const begin=performance.now();for(let i=0;i<1000;i++)chooseOwnPreview(args);console.log(JSON.stringify({title:t.title,url:t.url,coldMs,cachedMs:(performance.now()-begin)/1000,temperature:rank.temperature,weights:rank.weights,top:rank.rows.slice(0,10),bring:rank.mons.map((m,i)=>({name:m.name,probability:rank.rows.filter(x=>x.slots.includes(i)).reduce((n,x)=>n+x.probability,0)}))}));}
