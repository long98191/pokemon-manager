import {showdownBattle,showdownValidate} from '../src/showdown.mjs';
import {archetypes,exportTeam} from '../src/data.mjs';
import {hash} from '../src/util.mjs';
import {performance} from 'node:perf_hooks';
const args=process.argv.slice(2),arg=(n,d)=>{const i=args.indexOf('--'+n);return i<0?d:args[i+1];};
const games=Number(arg('games','32')),skill=Number(arg('new','4')),other=Number(arg('legacy','4')),opponent=arg('opponent','legacy'),seed=Number(arg('seed','2027')),teamA=arg('team-a',null),teamB=arg('team-b',null);
if(!Number.isInteger(games)||games<2||games>10000||![1,2,3,4].includes(skill)||![1,2,3,4].includes(other)||!['legacy','advanced'].includes(opponent))throw Error('Invalid benchmark arguments');
const names=Object.keys(archetypes);for(const n of [teamA,teamB])if(n&&!names.includes(n))throw Error('Unknown team '+n);
const roster=n=>exportTeam(archetypes[n]);for(const n of names)showdownValidate(roster(n));
const totals={wins:0,losses:0,draws:0,failures:0,turns:0,decisions:0,damageCalls:0,approximateCalls:0,decisionMs:0,errors:0},start=performance.now();
for(let i=0;i<games;i++){
 const j=Math.floor(i/2),swap=i%2===1,ta=teamA||names[j%names.length],tb=teamB||teamA||ta;
 const a={id:'new',name:'New AI',team:roster(swap?tb:ta),skill,style:swap?tb:ta},b={id:'baseline',name:'Comparison AI',team:roster(swap?ta:tb),skill:other,style:swap?ta:tb};
 try{
 const result=await showdownBattle({a:swap?b:a,b:swap?a:b,seed:hash(seed,j),agents:{new:'advanced',baseline:opponent},diagnostics:true,timeoutMs:60000});
 totals[result.winner==='new'?'wins':result.winner==='baseline'?'losses':'draws']++;totals.turns+=result.turns;
 for(const k of ['decisions','damageCalls','approximateCalls','decisionMs','errors'])totals[k]+=result.aiStats?.[k]||0;
 }catch(e){totals.failures++;console.error('Match '+(i+1)+' failed: '+e.message);}
 if((i+1)%10===0)console.error((i+1)+' / '+games+' complete');
}
const completed=games-totals.failures,decisive=totals.wins+totals.losses,p=decisive?totals.wins/decisive:0,z=1.96,den=1+z*z/Math.max(1,decisive),mid=(p+z*z/(2*Math.max(1,decisive)))/den,margin=z*Math.sqrt(p*(1-p)/Math.max(1,decisive)+z*z/(4*Math.max(1,decisive)**2))/den;
console.log(JSON.stringify({games,skill,opponent,other,seed,teamA,teamB,...totals,winRate:decisive?p:null,decisiveWinRateWilson95:decisive?[mid-margin,mid+margin]:null,averageTurns:completed?totals.turns/completed:null,meanDecisionMs:totals.decisions?totals.decisionMs/totals.decisions:null,wallMs:performance.now()-start},null,2));
if(totals.failures)process.exitCode=1;
