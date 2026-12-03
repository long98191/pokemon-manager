import {performance} from 'node:perf_hooks';
import {writeFileSync} from 'node:fs';
import {cpus} from 'node:os';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {championsPreset} from '../src/teams/champions-presets.mjs';
import {hash} from '../src/util.mjs';
const args=process.argv.slice(2),arg=(k,d)=>{const i=args.indexOf('--'+k);return i<0?d:args[i+1];};
const games=Number(arg('games','1')),warmup=Number(arg('warmup','0')),policyA=arg('a','random'),policyB=arg('b',policyA),seed=Number(arg('seed','2027')),styleA=arg('team-a','Balance'),styleB=arg('team-b',styleA);
if(!Number.isInteger(games)||games<1||games>10000||!Number.isInteger(warmup)||warmup<0||!['random','greedy','tactical'].includes(policyA)||!['random','greedy','tactical'].includes(policyB))throw Error('Invalid benchmark arguments');
const setup=performance.now(),a={id:'A',name:'A',team:championsPreset(styleA)},b={id:'B',name:'B',team:championsPreset(styleB)},setupMs=performance.now()-setup;
const records=[],decisionTimes=[];
const stats=x=>{const s=[...x].sort((a,b)=>a-b);const q=p=>s[Math.max(0,Math.ceil(p*s.length)-1)];return s.length?{mean:s.reduce((a,b)=>a+b,0)/s.length,median:s.length%2?s[(s.length-1)/2]:(s[s.length/2-1]+s[s.length/2])/2,p95:q(.95),max:s.at(-1)}:null;};
async function one(i){const t=performance.now(),swapped=i%2===1,matchSeed=hash(seed,Math.floor(i/2));try{const r=await doublesBattle({a:swapped?b:a,b:swapped?a:b,seed:matchSeed,agents:{A:policyA,B:policyB},timeoutMs:60000});const {decisionTimes:times,...metrics}=r.aiStats;return {i,seed:matchSeed,winner:r.winner,turns:r.turns,wallMs:performance.now()-t,simulationMs:r.simulationMs,metrics,times};}catch(e){return {i,seed:matchSeed,error:String(e.message||e),wallMs:performance.now()-t};}}
for(let i=0;i<warmup;i++){const r=await one(-2-i);if(r.error)throw Error('Warmup failed: '+r.error);}
const start=performance.now();for(let i=0;i<games;i++){const r=await one(i);if(r.times){decisionTimes.push(...r.times);delete r.times;}records.push(r);console.error('Battle '+(i+1)+'/'+games+': '+(r.error||r.wallMs.toFixed(2)+' ms, '+r.turns+' turns'));}
const completed=records.filter(r=>!r.error),sum=k=>completed.reduce((n,r)=>n+(r.metrics[k]||0),0),elapsed=performance.now()-start,wins=completed.filter(r=>r.winner==='A').length,losses=completed.filter(r=>r.winner==='B').length,draws=completed.length-wins-losses;
const report={format:'gen9championsvgc2026regma',version:'0.2.0-beta.2-alpha.3',node:process.version,cpu:cpus()[0]?.model,seed,policyA,policyB,styleA,styleB,games,warmup,setupMs,elapsedMs:elapsed,completed:completed.length,failures:games-completed.length,wins,losses,draws,battleMs:stats(completed.map(r=>r.wallMs)),turns:stats(completed.map(r=>r.turns)),decisionMs:stats(decisionTimes),battlesPerSecond:completed.length/(elapsed/1000),damageCalls:sum('damageCalls'),fallbacks:sum('approximateCalls'),cacheHits:sum('cacheHits'),jointCandidates:sum('expanded'),retained:sum('retained'),rejectedChoices:sum('errors'),records};
console.log(JSON.stringify(report,null,2));const out=arg('out',null);if(out)writeFileSync(out,JSON.stringify(report,null,2));if(report.failures)process.exitCode=1;
