import {championsDex,ChampionsTeams,ChampionsStreams} from '../teams/champions-engine.mjs';
import {showdownValidate} from '../teams/validator.mjs';
import {DEVELOPMENT_FORMAT} from '../teams/formats.mjs';
import {rng,hash} from '../util.mjs';
import {DoublesObservation} from './doubles-observation.mjs';
import {doublesActions} from './doubles-requests.mjs';
import {battlerProfileFor} from '../ai/battler-profile.mjs';
import {chooseDoubles} from '../ai/doubles-agent.mjs';
export async function doublesBattle({a,b,seed,manualId,onChoice,onUpdate,timeoutMs=30000,agents={},diagnostics=false}){
 const started=performance.now(),players=[a,b],sides=['p1','p2'],packed=players.map(p=>showdownValidate(p.team,DEVELOPMENT_FORMAT)),sets=packed.map(p=>ChampionsTeams.unpack(p));
 const streams=ChampionsStreams.getPlayerStreams(new ChampionsStreams.BattleStream({},championsDex)),log=[],traces=[],jobs=[];
 const stats={decisions:0,damageCalls:0,approximateCalls:0,cacheHits:0,expanded:0,retained:0,responses:0,decisionMs:0,decisionTimes:[],errors:0};
 let turn=0,done=false,timer,waiting=0,forfeit=false,resolve,reject,cancel;
 const result=new Promise((r,j)=>{resolve=r;reject=j;});result.catch(()=>{});
 const cancelled=new Promise(r=>{cancel=r;});
 function finish(error,winner){if(done)return;done=true;clearTimeout(timer);cancel();if(error)reject(error);else resolve({winner,turns:turn,log:[...log],formatId:DEVELOPMENT_FORMAT,aiVersion:'beta.2-alpha.4',forfeit,aiStats:{...stats},simulationMs:performance.now()-started});}
 function touch(){clearTimeout(timer);if(!done&&!waiting)timer=setTimeout(()=>finish(Error('Doubles simulation timed out')),timeoutMs);}
 const watch=fn=>jobs.push(fn().catch(e=>finish(e)));
 watch(async()=>{for await(const _ of streams.omniscient){}});
 watch(async()=>{for await(const chunk of streams.spectator){for(const line of chunk.split('\n')){if(!line.startsWith('|')||/^\|(request|split|debug|showteam|t:)\|/.test(line))continue;log.push(line);if(line.startsWith('|turn|'))turn=+line.split('|')[2];if(line.startsWith('|win|')||/^\|tie\|?$/.test(line)){const winner=line.startsWith('|win|')?players[sides.indexOf(line.slice(5))]?.id:null;if(winner===undefined)throw Error('Unknown winner');finish(null,winner);return;}}touch();}if(!done)finish(Error('Battle ended without result'));});
 for(const [i,side] of sides.entries())watch(async()=>{
 const player=players[i],stream=streams[side],r=rng(hash(seed,player.id)),tracker=new DoublesObservation(side,championsDex);
 const profile=battlerProfileFor(player,0);
 let req,rev=0,scheduled=false,rejected=new Set(),last=null,error=null,retries=0;
 function schedule(){if(scheduled||done)return;scheduled=true;setImmediate(()=>{scheduled=false;void decide().catch(e=>finish(e));});}
 async function decide(){
 if(done||!req||req.wait)return;
 const revision=rev,view=tracker.snapshot(req),{actions,slots}=doublesActions(req,view,rejected);
 if(!actions.length)throw Error('No legal doubles actions');
 Object.assign(view,{actions,slots,choiceError:error,formatId:DEVELOPMENT_FORMAT,names:{p1:a.name,p2:b.name},canForfeit:true,debug:diagnostics?traces.filter(t=>t.turn<view.turn).slice(-30):null});
 let choice;
 if(player.id===manualId){waiting++;touch();try{choice=await Promise.race([Promise.resolve().then(()=>onChoice(view)),cancelled]);}finally{waiting--;touch();}}
 else{const start=performance.now(),policy=agents[player.id]||process.env.POKEMON_DOUBLES_AI||'attributes';if(!['random','greedy','tactical','attributes'].includes(policy))throw Error('Unknown doubles AI policy');const d=chooseDoubles({view,actions,sets:sets[i],r,policy,profile,diagnostics}),ms=performance.now()-start;choice=d.actionId;stats.decisions++;stats.decisionMs+=ms;stats.decisionTimes.push(ms);stats.damageCalls+=d.metrics.calls;stats.approximateCalls+=d.metrics.fallbacks;stats.cacheHits+=d.metrics.hits;stats.expanded+=d.metrics.expanded;stats.retained+=d.metrics.retained;stats.responses+=d.metrics.responses||0;if(diagnostics){const trace={side,turn:view.turn,policy,ms,decision:d};traces.push(trace);if(traces.length>100)traces.shift();onUpdate?.(trace);}}
 if(done||revision!==rev)return;
 if(choice==='__forfeit__'&&player.id===manualId){forfeit=true;log.push('|message|'+player.name+' forfeited.');await streams.omniscient.write('>forcelose '+side);return;}
 if(!actions.some(a=>a.id===choice))throw Error('Unavailable joint choice');last=choice;await stream.write(choice);touch();
 }
 for await(const chunk of stream){if(done)break;for(const line of chunk.split('\n')){
 if(line.startsWith('|request|')){req=JSON.parse(line.slice(9));rev++;if(!error){rejected=new Set();retries=0;last=null;}if(req&&!req.wait)schedule();}
 else if(line.startsWith('|error|')){error=line.slice(7);stats.errors++;if(!/^\[(Invalid|Unavailable) choice\]/i.test(error)||++retries>8)throw Error(error+' [side '+side+', turn '+tracker.turn+', submitted '+JSON.stringify(last)+']');if(last)rejected.add(last);rev++;if(/^\[Invalid choice\]/i.test(error))schedule();}
 else{tracker.ingest(line);if(/^\|(turn|switch|drag|move)\|/.test(line)){error=null;rejected=new Set();retries=0;last=null;}}
 }touch();}
 });
 touch();
 try{const r=rng(seed);await streams.omniscient.write('>start '+JSON.stringify({formatid:DEVELOPMENT_FORMAT,seed:Array.from({length:4},()=>Math.floor(r()*65536))})+'\n>player p1 '+JSON.stringify({name:'p1',team:packed[0]})+'\n>player p2 '+JSON.stringify({name:'p2',team:packed[1]}));return await result;}catch(e){finish(e);throw e;}finally{done=true;clearTimeout(timer);cancel();try{await streams.omniscient.writeEnd?.();}catch{}await Promise.allSettled(jobs);}
}
