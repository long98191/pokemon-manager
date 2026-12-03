import {BattleStreams,Dex,Teams} from '@pkmn/sim';
import {rng,hash} from '../util.mjs';
import {getFormat} from '../teams/formats.mjs';
import {showdownValidate} from '../teams/validator.mjs';
import {legalActions} from './requests.mjs';
import {BattleObservation} from './observation.mjs';
import {chooseAI} from '../ai/heuristic.mjs';
import {chooseAdvanced} from '../ai/agent.mjs';
import {enrichObservation} from '../ai/knowledge.mjs';

// A single lifecycle for manual and unattended games. Only private player streams
// reach their own decision controller; the spectator stream owns replay + result.
export async function showdownBattle({a,b,seed,formatId,manualId,onChoice,onUpdate,timeoutMs=30000,agents={},diagnostics=false}) {
  const format=getFormat(formatId);
  const teams=[showdownValidate(a.team,format.id),showdownValidate(b.team,format.id)];
  const ownSets=teams.map(t=>Teams.unpack(t));
  const policies=[a,b].map(p=>agents[p.id]||process.env.POKEMON_AI||'advanced');
  if(policies.some(p=>!['advanced','legacy'].includes(p)))throw Error('Unknown AI policy');
  const stats={decisions:0,damageCalls:0,approximateCalls:0,decisionMs:0,errors:0};
  const streams=BattleStreams.getPlayerStreams(new BattleStreams.BattleStream());
  const sides=['p1','p2'],players=[a,b],log=[];
  let turn=0,settled=false,manualWaiting=0,timer;
  let resolveResult,rejectResult,release;
  const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});
  // Attach rejection handler immediately, including during initial stream writes.
  result.catch(()=>{});
  const cancelled=new Promise(resolve=>{release=resolve;});
  function stop(error,winner) {
    if(settled)return;settled=true;clearTimeout(timer);release();
    if(error)rejectResult(error);else resolveResult({winner,turns:turn,log:[...log],formatId:format.id,aiVersion:'beta.1',...(diagnostics?{aiStats:{...stats}}:{})});
  }
  function touch() {
    clearTimeout(timer);
    if(!settled&&!manualWaiting)timer=setTimeout(()=>stop(Error('Showdown battle timed out. Retry this round.')),timeoutMs);
  }
  touch();
  const jobs=[];
  const watch=fn=>{const p=fn().catch(e=>stop(e));jobs.push(p);return p;};
  watch(async()=>{for await(const _ of streams.omniscient){/* drain privileged stream; never expose it */}});
  watch(async()=>{
    for await(const chunk of streams.spectator){
      for(const line of chunk.split('\n')){
        if(!line.startsWith('|')||/^\|(request|t:|split|debug)\|/.test(line))continue;
        log.push(line);
        if(line.startsWith('|turn|'))turn=Number(line.split('|')[2]);
        if(line.startsWith('|win|')||line==='|tie'){
          const winner=line==='|tie'?null:line.slice(5);
          if(winner!==null&&!sides.includes(winner))throw Error('Unexpected Showdown winner: '+winner);
          stop(null,winner===null?null:players[sides.indexOf(winner)].id);return;
        }
      }
      touch();
    }
    if(!settled)stop(Error('Simulator ended without a result'));
  });
  for(const [i,side] of sides.entries())watch(async()=>{
    const stream=streams[side],player=players[i],r=rng(hash(seed,player.id)),tracker=new BattleObservation(side);
    let request=null,rejected=new Set(),lastChoice=null,error=null,retries=0,revision=0,scheduled=false;
    // Defer decision dispatch until queued protocol updates have been ingested,
    // because a private request can precede the corresponding public update.
    function schedule(){
      if(scheduled||settled)return;scheduled=true;
      setImmediate(()=>{scheduled=false;void decide().catch(e=>stop(e));});
    }
    async function decide(){
      if(settled||!request||request.wait)return;
      const current=revision;
      tracker.request(request);
      const actions=legalActions(request,rejected);
      if(!actions.length)throw Error('Showdown rejected all supported choices for '+side);
      const enriched=actions.map(a=>{if(!a.move)return a;const m=Dex.moves.get(a.move);return {...a,name:m.name||a.name,type:m.type,category:m.category,power:m.basePower,accuracy:m.accuracy,priority:m.priority,description:m.shortDesc||m.desc||''};});
      const view=enrichObservation({...tracker.snapshot(enriched,error),perspective:side,formatId:format.id,names:{p1:players[0].name,p2:players[1].name}});
      let choice;
      if(player.id===manualId){
        if(typeof onChoice!=='function')throw Error('Manual controller is missing');
        manualWaiting++;touch();
        try{choice=await Promise.race([Promise.resolve().then(()=>onChoice(view)),cancelled]);}
        finally{manualWaiting--;touch();}
      }else{
        const start=performance.now();
        if(policies[i]==='legacy')choice=chooseAI(request,actions,view.opponent.activeId?view.opponent.name:'',player.skill,r,player.style);
        else{
          const decision=chooseAdvanced({player:{id:player.id,skill:player.skill,style:player.style,aiProfile:player.aiProfile},ownSets:ownSets[i],view,actions:enriched,r,seed,diagnostics});
          choice=decision.actionId;
          stats.damageCalls+=decision.metrics.calls;
          stats.approximateCalls+=decision.metrics.fallbacks;
          // Debug traces are emitted only after decisions on explicit request, never in the public view.
          if(diagnostics&&typeof onUpdate==='function')onUpdate({side,turn:view.turn,decision});
        }
        stats.decisions++;stats.decisionMs+=performance.now()-start;
      }
      if(settled||current!==revision)return;
      if(!actions.some(a=>a.id===choice))throw Error('Controller returned an unavailable action');
      lastChoice=choice;
      await stream.write(choice);
      touch();
    }
    for await(const chunk of stream){
      if(settled)break;
      for(const line of chunk.split('\n')){
        if(line.startsWith('|request|')){
          const next=JSON.parse(line.slice(9));
          if(!next||next.wait){request=next;revision++;continue;}
          if(!error){rejected=new Set();retries=0;lastChoice=null;}
          request=next;revision++;schedule();
        }else if(line.startsWith('|error|')){
          error=line.slice(7);stats.errors++;
          if(!/^\[(Invalid|Unavailable) choice\]/i.test(error)||!request||++retries>8)throw Error(error);
          if(lastChoice)rejected.add(lastChoice);
          revision++;
          // Unavailable choice must be followed by an updated request.
          if(/^\[Invalid choice\]/i.test(error))schedule();
        }else{
          tracker.ingest(line);
          if(line.startsWith('|turn|')||/^\|(switch|drag|move)\|/.test(line)){
            error=null;retries=0;rejected=new Set();lastChoice=null;
          }
        }
      }
      touch();
    }
  });
  try{
    const r=rng(seed);
    await streams.omniscient.write('>start '+JSON.stringify({formatid:format.id,seed:Array.from({length:4},()=>Math.floor(r()*65536))})+'\n>player p1 '+JSON.stringify({name:'p1',team:teams[0]})+'\n>player p2 '+JSON.stringify({name:'p2',team:teams[1]}));
    return await result;
  }catch(e){stop(e);throw e;}
  finally{
    clearTimeout(timer);settled=true;release();
    // Closing the underlying stream releases all consumers; don't allow a cleanup
    // error to replace the original battle result/error.
    try{await streams.omniscient.writeEnd?.();}catch{}
    await Promise.allSettled(jobs);
  }
}
