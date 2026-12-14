import {alpha5Config,neutralSkill,alpha5Weights} from '../doubles-tuning.mjs';
import {clamp01,isLive,monHP,moveID,protection,spreadMove,simulateSequence} from '../doubles-sequence.mjs';
const pools=new WeakMap(),id=moveID;
const support=new Set(['tailwind','trickroom','fakeout','followme','ragepowder','helpinghand','wideguard','willowisp','thunderwave','taunt','partingshot']);
const boosting=new Set(['swordsdance','dragondance','nastyplot','calmmind','bulkup','quiverdance','agility','shellsmash']);
const typeMult=(dex,t,q)=>(q?.types||dex.species.get(q?.species||'').types||[]).reduce((n,x)=>n*(dex.getImmunity(t,x)?2**dex.getEffectiveness(t,x):0),1);
const species=(dex,p)=>dex.species.get(p.species);
function learnset(dex,p){
 let cache=pools.get(dex);if(!cache)pools.set(dex,cache=new Map());
 const sp=species(dex,p),key=sp.id||id(p.species);if(cache.has(key))return cache.get(key);
 let moves=[];try{const pool=dex.species.getMovePool?.(key),fmt=dex.formats?.get?.('gen9championsvgc2026regma'),rules=fmt?dex.formats.getRuleTable?.(fmt):null;if(pool&&typeof pool[Symbol.iterator]==='function')moves=[...pool].map(x=>dex.moves.get(x)).filter(m=>m.exists&&!m.isNonstandard&&!rules?.isBanned?.('move:'+m.id)&&m.category!=='Status'&&m.basePower>0&&!['self','adjacentAlly','adjacentAllyOrSelf','randomNormal'].includes(m.target));}catch{}
 cache.set(key,moves);return moves;
}
export function legalThreatMoves(dex,p,targets,c){
 const known=(p.revealedMoves||[]).map(x=>dex.moves.get(x)).filter(m=>m.exists&&m.category!=='Status');
 if(new Set((p.revealedMoves||[]).map(id)).size>=4)return known.map(move=>({move,source:'revealed'}));
 const sp=species(dex,p),types=p.types||sp.types||[],physical=(sp.baseStats?.atk||0)>=(sp.baseStats?.spa||0);
 const rank=m=>(m.basePower||0)*(types.includes(m.type)?1.5:1)*(m.category===(physical?'Physical':'Special')?1:.65)*(typeof m.accuracy==='number'?m.accuracy/100:1)*Math.max(.1,...targets.filter(isLive).map(q=>typeMult(dex,m.type,q)))*(m.id==='fakeout'?.5:1);
 const guesses=learnset(dex,p).filter(m=>!known.some(k=>k.id===m.id)).sort((a,b)=>rank(b)-rank(a)||a.id.localeCompare(b.id)).slice(0,Math.max(2,c.responseCap));
 return [...known.map(move=>({move,source:'revealed'})),...guesses.map(move=>({move,source:'learnset hypothesis'}))];
}
function normalize(rows,cap){const x=rows.filter(r=>Number.isFinite(r.weight)&&r.weight>0).sort((a,b)=>b.weight-a.weight).slice(0,cap),s=x.reduce((n,r)=>n+r.weight,0);return s?x.map(r=>({...r,weight:r.weight/s})):[];}
function lastMoves(view){
 const out=[['',''],['','']];for(const line of view.log||[]){const [,tag,who,move]=line.split('|');if(!/^p[12][ab]: /.test(who||''))continue;const s=who.slice(0,2)===view.perspective?0:1,i=who[2]==='b'?1:0;if(['switch','drag','replace'].includes(tag))out[s][i]='';if(tag==='move')out[s][i]=move;}
 return out;
}
function priority(m,p){const a=id(p?.ability||p?.revealedAbility);return (m.priority||0)+(m.category==='Status'&&a==='prankster'?1:0)+(m.type==='Flying'&&a==='galewings'&&monHP(p)>=1?1:0);}
function eventFor(view,dex,side,slot,part,m,c,last){
 const own=side===0?view.activeOwn:view.activeOpp,foes=side===0?view.activeOpp:view.activeOwn,p=own[slot],e={side,slot,move:m?.id||part.move||'',priority:m?priority(m,p):0,kind:part.kind,part};
 if(part.kind==='pass')return e;
 if(part.kind==='switch'){e.replacement=part.replacement||view.own[part.teamSlot];if(side===0&&isLive(e.replacement)){
  const vs=x=>foes.filter(isLive).reduce((n,f)=>n+Math.max(0,...(x.types||[]).map(t=>typeMult(dex,t,f)))-.75*Math.max(0,...(f.types||[]).map(t=>typeMult(dex,t,x))),0)/Math.max(1,foes.filter(isLive).length);
  e.position=.12*(vs(e.replacement)-(isLive(p)?vs(p):0))*(.5+.5*neutralSkill(c.t));e.resource=view.forced?0:c.t.switchPenalty;}
 return e;}
 if(!m||!isLive(p))return {...e,kind:'pass'};
 if(part.mega&&typeof part.megaSpecies==='string'){const sp=dex.species.get(part.megaSpecies);if(sp.exists)e.megaMon={...p,species:sp.name,types:sp.types,ability:sp.abilities?.[0],stats:{...p.stats,spe:(p.stats?.spe||species(dex,p).baseStats.spe+20)+(sp.baseStats.spe-species(dex,p).baseStats.spe)}};}
 e.resource=part.mega?c.t.megaCost:0;
 if(part.pp!=null&&part.pp<=2)e.resource+=c.t.lowPPCost;
 if(protection.has(m.id)){e.kind='protect';e.success=protection.has(id(last))?1/3:1;e.resource+=protection.has(id(last))?.09:.015;return e;}
 if(m.id==='wideguard')return {...e,kind:'wideguard'};
 if(m.id==='helpinghand')return {...e,kind:'helpinghand'};
 if(m.id==='tailwind'&&(side===0?view.ownSideConditions:view.opponent.sideConditions)?.Tailwind)return {...e,kind:'support',utility:0};
 if(m.id==='tailwind')return {...e,kind:'tailwind',utility:(side===0?view.ownSideConditions:view.opponent.sideConditions)?.Tailwind?0:.12*c.speed};
 if(m.id==='trickroom')return {...e,kind:'trickroom',utility:.06*c.speed};
 if(m.heal&&m.category==='Status')return {...e,kind:'heal',heal:m.heal[0]/m.heal[1]};
 if(m.category==='Status'){
  let utility=0;if(boosting.has(m.id)){const boost=Object.values(p.boosts||{}).reduce((n,v)=>n+Math.max(0,v),0);utility=c.t.setupValue*Math.max(0,1-boost/6);}
  else if(['willowisp','thunderwave','taunt'].includes(m.id)){const q=foes[(part.targetLoc||1)-1];if(isLive(q)&&!(m.id==='taunt'?q.volatiles?.Taunt:q.status)&&!(m.id==='willowisp'&&q.types?.includes('Fire'))&&!(m.id==='thunderwave'&&(q.types?.includes('Electric')||q.types?.includes('Ground'))))utility=.12*c.mechanics;}
  else if(m.id==='partingshot')utility=.07*neutralSkill(c.t);
  if(['followme','ragepowder'].includes(m.id))return {...e,kind:'redirect',powder:m.id==='ragepowder'};
  return {...e,kind:'support',utility};
 }
 e.kind='attack';e.spread=spreadMove(m.target||part.target);e.targets=e.spread?[0,1].map(slot=>({side:1-side,slot})):part.targetLoc>0?[{side:1-side,slot:part.targetLoc-1}]:part.targetLoc<0?[{side,slot:-part.targetLoc-1}]:[];
 if(['allAdjacent','all'].includes(m.target||part.target))e.targets.push({side,slot:1-slot});
 e.flinch=m.id==='fakeout'&&!last;e.invalid=m.id==='fakeout'&&!!last;e.conditional=m.id==='suckerpunch';e.speedDrop=['icywind','electroweb','bulldoze'].includes(m.id);return e;
}
function rawSpeed(dex,p,side,view,c,offset=0){
 if(!isLive(p))return 0;let value=side===0&&p.stats?.spe?p.stats.spe:(species(dex,p).baseStats?.spe||80)+20+16+offset;
 const b=p.boosts?.spe||0;value*=b>=0?(2+b)/2:2/(2-b);if(p.status==='par')value*=.5;
 if((side===0?view.ownSideConditions:view.opponent.sideConditions)?.Tailwind)value*=2;
 const a=id(p.ability||p.revealedAbility),w=id(view.field.weather);if((a==='swiftswim'&&w==='raindance')||(a==='chlorophyll'&&w==='sunnyday')||(a==='sandrush'&&w==='sandstorm')||(a==='slushrush'&&w==='snow'))value*=2;
 return value;
}
function predict(view,dex,est,c,last){
 return view.activeOpp.map((p,i)=>{
  if(!isLive(p))return [{kind:'pass',side:1,slot:i,weight:1}];
  const rows=[];
  for(const {move:m,source} of legalThreatMoves(dex,p,view.activeOwn,c)){
   if(m.id==='fakeout'&&last[1][i])continue;
   const targets=view.activeOwn.flatMap((q,j)=>isLive(q)?[{j,...est.damage(p,q,m,true)}]:[]);
   for(const ts of (spreadMove(m.target)?[targets]:targets.map(t=>[t]))){if(!ts.length)continue;const e=eventFor(view,dex,1,i,{kind:'move',move:m.id,targetLoc:ts[0].j+1,target:m.target},m,c,last[1][i]);
    const value=ts.reduce((n,t)=>n+Math.min(monHP(view.activeOwn[t.j]),t.damage)+.55*t.ko,0);
    rows.push({...e,source,weight:(source==='revealed'?1:.5)*(.02+value)**2});}
  }
  const attackMax=Math.max(.03,...rows.map(x=>x.weight));
  if((p.revealedMoves||[]).some(x=>protection.has(id(x)))&&!protection.has(id(last[1][i])))rows.push({...eventFor(view,dex,1,i,{kind:'move',move:'protect'},dex.moves.get('Protect'),c,last[1][i]),source:'revealed',weight:attackMax*.12*(1+.5*(1-monHP(p)))*c.anticipation});
  const reserve=view.opponent.pokemon.filter(q=>isLive(q)&&q.seen&&!q.active&&!view.activeOpp.some(x=>x?.id===q.id));
  if(reserve.length&&monHP(p)<.55){const q=reserve.sort((a,b)=>monHP(b)-monHP(a))[0];rows.push({...eventFor(view,dex,1,i,{kind:'switch',replacement:q},null,c,last[1][i]),source:'seen reserve',weight:attackMax*.10*c.anticipation});}
  const selected=normalize(rows,c.responseCap);return selected.length?selected:[{kind:'pass',side:1,slot:i,source:'unknown',weight:1}];
 });
}
export function jointScenarios(responses,c){
 const pairs=[];for(const a of responses[0])for(const b of responses[1]){if(a.kind==='switch'&&b.kind==='switch'&&a.replacement?.id===b.replacement?.id)continue;pairs.push({events:[a,b],weight:a.weight*b.weight});}
 const normalized=normalize(pairs,Math.max(1,Math.floor(c.t.scenarioCap/2)));
 if(!normalized.length)return [{events:[],weight:1,offset:0,tieOrder:0}];
 if(c.t.scenarioCap===1)return [{events:normalized[0].events,weight:1,offset:0,tieOrder:0}];
 return normalized.flatMap((s,i)=>{const w=s.weight*c.t.predictionConfidence+(i===0?1-c.t.predictionConfidence:0),offset=8+8*(1-c.speed);return [{events:s.events,weight:w/2,offset:-offset,tieOrder:0},{events:s.events,weight:w/2,offset,tieOrder:1}];});
}
function preview({view,actions,sets,dex,c,r,diagnostics,profile}){
 const mons=view.own,foes=view.opponent.pokemon||[],q=mons.map(p=>{
  const s=sets.find(x=>id(x.name||x.species)===id(p.name)||id(x.species)===id(p.species)),moves=(s?.moves||[]).map(x=>dex.moves.get(x)),attacks=moves.filter(m=>m.category!=='Status'&&m.basePower>0),sp=species(dex,p);
  return {support:moves.some(m=>support.has(m.id)),speed:(sp.baseStats?.spe||80)/150,mega:!!dex.items.get(p.item||'').megaStone,match:foes.map(f=>Math.max(0,...attacks.map(m=>typeMult(dex,m.type,f)*(p.types?.includes(m.type)?1.5:1)*(m.basePower||0)/100))),weak:foes.map(f=>Math.max(0,...(f.types||[]).map(t=>typeMult(dex,t,p))))};
 });
 const uniq=new Map();for(const a of actions){const s=a.slots||[],key=[s.slice(0,2).sort().join(','),s.slice(2).sort().join(',')].join('|');if(!uniq.has(key))uniq.set(key,a);}
 const quick=a=>a.slots.reduce((n,i,j)=>n+(j<2?1:.5)*(q[i].speed+.22*Number(q[i].support)),0);
 const candidates=[...uniq.values()].map(a=>({a,cheap:quick(a)})).sort((a,b)=>b.cheap-a.cheap).slice(0,c.previewCap);
 const rows=candidates.map(({a,cheap})=>{const s=a.slots,lead=s.slice(0,2),coverage=foes.reduce((n,_,j)=>n+Math.max(...s.map(i=>q[i].match[j]||0)),0)/Math.max(1,foes.length),leadCoverage=foes.reduce((n,_,j)=>n+Math.max(...lead.map(i=>q[i].match[j]||0)),0)/Math.max(1,foes.length),weak=s.reduce((n,i)=>n+q[i].weak.reduce((x,y)=>x+y,0)/Math.max(1,foes.length),0)/4;
 const components={opening:cheap*.28,coverage:coverage*.28,leadMatch:leadCoverage*.24,defensive:-weak*.12,synergy:lead.some(i=>q[i].support)&&lead.some(i=>!q[i].support)?.14:0,mega:s.some(i=>q[i].mega)?.1:0};
 const score=Object.values(components).reduce((n,x)=>n+x,0),noise=(r()*2-1)*c.noise;return {actionId:a.id,label:a.label,score,noise,finalScore:score+noise,components};}).sort((a,b)=>b.finalScore-a.finalScore||a.actionId.localeCompare(b.actionId));
 return {actionId:rows[0].actionId,metrics:{calls:0,fallbacks:0,hits:0,expanded:actions.length,retained:rows.length,responses:0,evaluated:rows.length,scenarios:0},...(diagnostics?{profile,config:c,weights:{},candidates:rows.slice(0,12)}:{})};
}
export function selectBeam(rows,cap){
 const sorted=[...rows].sort((a,b)=>b.cheap-a.cheap||a.a.id.localeCompare(b.a.id)),out=[],seen=new Set(),families=new Set();
 const add=x=>{if(x&&!seen.has(x.a.id)&&out.length<cap){seen.add(x.a.id);out.push(x);}};
 for(const x of sorted.slice(0,Math.max(1,Math.floor(cap*.65))))add(x);
 for(const x of sorted){const family=x.events.map(e=>e.kind==='attack'?(e.spread?'spread':'attack')+':'+(e.part?.targetLoc??0):e.kind).join('|');if(!families.has(family)){families.add(family);add(x);}if(out.length>=cap)break;}
 for(const x of sorted)add(x);return out;
}
function potential(remaining,dex){
 const foes=remaining.slice(2).filter(x=>x.alive>.001),own=remaining.slice(0,2).filter(x=>x.alive>.001);
 if(!foes.length||!own.length)return 0;
 const matchup=(a,b)=>a.reduce((n,x)=>n+x.alive*Math.max(0,...b.map(y=>Math.max(0,...(x.p.types||[]).map(t=>typeMult(dex,t,y.p)))*y.alive)),0);
 return (matchup(own,foes)-matchup(foes,own))*.08+(own.reduce((n,x)=>n+x.hp,0)-foes.reduce((n,x)=>n+x.hp,0))*.15;
}
export function chooseAlpha5({view,actions,sets,r,profile,dex,est,individual,diagnostics=false,tuning='standard',history={}}){
 const c=alpha5Config(profile,tuning),weights=alpha5Weights(c);
 if(view.phase==='preview')return preview({view,actions,sets,dex,c,r,diagnostics,profile});
 const valid=actions.filter(a=>a.parts);if(!valid.length)return {actionId:actions[0].id,metrics:{...est.metrics(),expanded:actions.length,retained:1,responses:0,evaluated:0,scenarios:0}};
 const last=lastMoves(view),memo=new Map(),get=p=>{const k=p.slot+':'+p.id;if(!memo.has(k))memo.set(k,{x:individual(p,view,est),e:eventFor(view,dex,0,p.slot,p,p.kind==='move'?dex.moves.get(p.move):null,c,last[0][p.slot])});return memo.get(k);};
 const stalled=(history.stagnant||0)>=c.t.stagnationTurns||(history.repeats||0)>=2;
 const rows=valid.map(a=>{const z=a.parts.map(get),events=z.map(x=>x.e);let cheap=z.reduce((n,x)=>n+x.x.score,0);
 for(const i of [0,1]){const x=z[i].x,y=z[1-i].x;if(events[1-i].kind==='protect')cheap+=x.allyDamage*.7;if(events[i].kind==='helpinghand'&&y.targets.length)cheap+=.2*y.targets.reduce((n,t)=>n+t.damage,0);}
 for(const i of [0,1]){const d=z[0].x.targets.find(t=>t.i===i),e=z[1].x.targets.find(t=>t.i===i);if(d&&e){const h=monHP(view.activeOpp[i]);cheap-=Math.max(0,d.damage+e.damage-h);if(d.damage<h&&e.damage<h&&d.damage+e.damage>=h)cheap+=.3;}}
 return {a,events,cheap};});
 const beam=selectBeam(rows,Math.min(c.beam,rows.length)),pred=view.forced?[[],[]]:predict(view,dex,est,c,last),scenarios=view.forced?[{events:[],weight:1,offset:0,tieOrder:0}]:jointScenarios(pred,c);
 const board=[view.activeOwn,view.activeOpp],trickRoom=!!(view.field.conditions['Trick Room']||view.field.conditions.TrickRoom);
 const damage=(p,q,e,targetSide)=>est.damage(p,q,dex.moves.get(e.move),e.side===1,targetSide===e.side);
 const scored=beam.map(({a,events,cheap})=>{
  const avg={damage:0,ko:0,incoming:0,lost:0,friendlyFire:0,support:0,position:0,resource:0,progress:0},samples=[];let future=0,variance=0;
  for(const s of scenarios){const result=simulateSequence({board,events:[...events,...s.events],damage,speed:(p,side)=>rawSpeed(dex,p,side,view,c,side===1?s.offset:0),config:c,trickRoom,history,tieOrder:s.tieOrder});for(const k of Object.keys(avg))avg[k]+=s.weight*result.features[k];
   if(c.lookahead&&!view.forced)future+=s.weight*potential(result.remaining,dex);
   const local=result.features.damage+result.features.ko-result.features.incoming-result.features.lost;variance+=s.weight*local*local;
   if(diagnostics)samples.push({weight:s.weight,execution:result.execution,features:result.features});}
  const mean=avg.damage+avg.ko-avg.incoming-avg.lost,downside=Math.sqrt(Math.max(0,variance-mean*mean)),repeat=events.filter(e=>e.kind==='switch'||e.kind==='protect'||e.kind==='heal').length;
  const components={damage:avg.damage*weights.damage,knockouts:avg.ko*weights.ko,incoming:-avg.incoming*weights.incoming,lost:-avg.lost*weights.ko*.85,friendlyFire:-avg.friendlyFire*weights.friendlyFire,support:avg.support*weights.support,position:avg.position*weights.position,resource:-avg.resource*weights.resource,progress:avg.progress*weights.progress,uncertainty:-.06*(1-c.risk)*downside,stagnation:!view.forced&&stalled?-c.t.stagnationPenalty*repeat*Math.max(0,1-clamp01(avg.progress*2)):0,followup:future*c.t.lookaheadWeight};
  const score=Object.values(components).reduce((n,x)=>n+x,0),noise=(r()*2-1)*c.noise;
  return {actionId:a.id,label:a.label,score,noise,finalScore:score+noise,components,features:avg,cheap,...(diagnostics?{samples}:{})};
 }).sort((a,b)=>b.finalScore-a.finalScore||a.actionId.localeCompare(b.actionId));
 const best=scored[0],rawBest=[...scored].sort((a,b)=>b.score-a.score||a.actionId.localeCompare(b.actionId))[0];
 return {actionId:best.actionId,metrics:{...est.metrics(),expanded:actions.length,retained:beam.length,responses:pred.reduce((n,x)=>n+x.length,0),evaluated:beam.length,scenarios:beam.length*scenarios.length,noiseChanged:Number(best.actionId!==rawBest.actionId),stalled:Number(stalled)},...(diagnostics?{profile,config:c,weights,predictions:pred,history:{stagnant:history.stagnant,repeats:history.repeats},candidates:scored.slice(0,12)}:{})};
}
