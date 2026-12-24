import {weightedDamage} from './damage-distribution.mjs';
import {moveExecution,chargeEffect,weatherActive} from './doubles-move-execution.mjs';
// Alpha.6 expected-state extensions; Showdown remains authoritative.
import {wakeChance,actsWhileAsleep} from './doubles-status-moves.mjs';
import {stage,targetOf,changeStages,statusAllowed,canTaunt,supportEffect} from './doubles-effectiveness.mjs';
import {priorityBlock,isDisabled,disableTurns,isImprisoning,CURSED_BODY_CHANCE,CURSED_BODY_TURNS} from './doubles-disruption.mjs';
import {effectiveItem,effectiveAbility,weatherForAbility,sequenceMaxHP,sameWeather} from './doubles-knowledge.mjs';
import {terrainOf,terrainForAbility,seedStat,withTerrain,terrainPriority,isGrounded,blocksStatus,isCommanding,COMMANDER_BOOSTS,TERRAIN_ENDERS} from './doubles-regulation-mechanics.mjs';
import {createHPWorkspace,fullHP,summarizeHP,hitHP,damageHP,healHP,berryHP,fractionHP} from './doubles-hp-distribution.mjs';
export const clamp01=x=>Math.max(0,Math.min(1,x));
export const isLive=p=>!!p&&!p.fainted&&(p.hp??100)>0;
export const monHP=p=>isLive(p)?clamp01((p.hp??100)/100):0;
export const moveID=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
export const protection=new Set(['protect','detect','spikyshield','kingsshield','banefulbunker','silktrap','burningbulwark']);
export const spreadMove=t=>['allAdjacentFoes','allAdjacent','all'].includes(t);
// Stat changes an attacking move makes when it connects, read from move data:
// guaranteed changes to the user (Close Combat, Draco Meteor, Scale Shot) and
// secondary effects with their chance, on the target (Snarl, Icy Wind) or the
// user (Flame Charge). Applied by the corrected simulator only.
export function attackStatChanges(m){
 const user=m?.self?.boosts||m?.selfBoost?.boosts||null;
 const secondary=(m?.secondaries||(m?.secondary?[m.secondary]:[])).flatMap(x=>{
  const chance=(x?.chance??100)/100,out=[];
  if(x?.boosts)out.push({chance,boosts:x.boosts,self:false});
  if(x?.self?.boosts)out.push({chance,boosts:x.self.boosts,self:true});
  return out;
 });
 return user||secondary.length?{user,secondary}:null;
}
export function boardSignature(view){
 const p=x=>[x.name||x.species,x.species,x.hp,x.status||'',x.boosts||{},x.item||x.revealedItem||'',!!x.fainted];
 return JSON.stringify([view.own.filter(x=>x.hp!=null).map(p).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))),view.opponent.pokemon.filter(x=>x.seen).map(p).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))),view.activeOwn.map(x=>x?.name||null),view.activeOpp.map(x=>x?.name||null),view.field,view.ownSideConditions,view.opponent.sideConditions]);
}
export function observeProgress(history,view){
 if(view.phase!=='move'||history.turn===view.turn)return history;
 const sig=boardSignature(view),hp=view.own.reduce((n,p)=>n+monHP(p),0)+view.opponent.pokemon.filter(p=>p.seen).reduce((n,p)=>n+monHP(p),0);
 // Include per-Pokémon HP and fainted status so offsetting healing/damage is not
 // mistaken for progress; ignore PP alone so exhaustion loops remain detectable.
 const hpKey=JSON.stringify([...view.own,...view.opponent.pokemon.filter(p=>p.seen)].map(p=>[p.name||p.species,p.hp,!!p.fainted]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
 const stagnant=history.hpKey===hpKey?(history.stagnant||0)+1:0,previous=history.boards||[],repeats=previous.filter(x=>x===sig).length;
 return {...history,turn:view.turn,hp,hpKey,stagnant, repeats,boards:[...previous,sig].slice(-8)};
}
export function damageDistribution(d,precision=1){
 // Keep immunities, certain fixed damage, and bounded probabilities intact.
 const raw=Array.isArray(d.rolls)&&d.rolls.length?d.rolls:[d.damage||0];
 const accuracy=Array.isArray(d.rolls)&&d.rolls.length?clamp01(d.accuracy??1):1;
 if(precision>=.999)return {rolls:raw,accuracy,weights:d.weights};
 const step=.04*(1-precision),quant=x=>x<=0?0:Math.max(step,Math.round(x/step)*step);
 // Less capable trainers approximate a distribution around a rounded mean;
 // no random damage modifiers enter the actual simulator.
 const mean=d.weights?weightedDamage(raw,d.weights).reduce((n,x)=>n+x.damage*x.weight,0):raw.reduce((n,x)=>n+x,0)/raw.length;
 return {rolls:[quant(mean*(.90+.10*precision)),quant(mean),quant(mean*(1.10-.10*precision))],accuracy};
}
// Damage Calculation perception for the corrected simulator: every real roll
// x is seen as uniform on x·(1±width), so a trainer below the top of the scale
// is less sure about KOs, never more (the old quantised path narrowed the
// rolls instead). The mean is unchanged; width 0 is the exact distribution.
// Returns [E[min(remaining, seen damage)], P(seen damage KOs)] for one roll.
export function perceivedRoll(x,remaining,width){
 if(!(x>0))return [0,0];
 const ko=remaining>0?remaining-1e-8:remaining;
 if(!(width>0))return [Math.min(remaining,x),remaining>0&&x>=ko?1:0];
 const lo=x*(1-width),hi=x*(1+width),span=hi-lo;
 const useful=remaining>=hi?x:remaining<=lo?remaining:((remaining*remaining-lo*lo)/2+remaining*(hi-remaining))/span;
 return [useful,remaining>0?(ko<=lo?1:ko>=hi?0:(hi-ko)/span):0];
}
export function hitOutcome(d,remaining,precision=1,width=0){
 if(width>0){
  const {rolls,accuracy,weights}=damageDistribution(d,1),rows=weights?weightedDamage(rolls,weights):rolls.map(damage=>({damage,weight:1/rolls.length}));
  let useful=0,ko=0;for(const r of rows){const [u,k]=perceivedRoll(r.damage,remaining,width);useful+=u*r.weight;ko+=k*r.weight;}
  return {damage:accuracy*useful,ko:remaining>0?accuracy*ko:0};
 }
 const {rolls,accuracy,weights}=damageDistribution(d,precision);
 if(weights){const rows=weightedDamage(rolls,weights);return {damage:accuracy*rows.reduce((n,x)=>n+Math.min(remaining,x.damage)*x.weight,0),ko:remaining>0?accuracy*rows.reduce((n,x)=>n+(x.damage>=remaining-1e-8?x.weight:0),0):0};}
 return {damage:accuracy*rolls.reduce((n,x)=>n+Math.min(remaining,x),0)/rolls.length,ko:remaining>0?accuracy*rolls.filter(x=>x>=remaining-1e-8).length/rolls.length:0};
}
// Decision-local cache for immutable estimator result objects. The original
// weightedDamage validation is performed once per result, not once per hit.
// Standalone callers without a cache still validate each supplied distribution.
export function hitOutcomeOptimized(d,remaining,precision=1,scale=1,cache=null,metrics=null,width=0){
 if(width>0)precision=1;
 const hasRolls=Array.isArray(d.rolls)&&d.rolls.length>0,raw=hasRolls?d.rolls:null,accuracy=hasRolls?clamp01(d.accuracy??1):1;
 // Match the reference apply() behavior for an empty rolls array.
 const scalar=(d.damage||0)*(Array.isArray(d.rolls)?1:scale),n=raw?raw.length:1;
 if(metrics)metrics.rollTerms+=n;
 if(!Number.isFinite(scale)||scale<0)return hitOutcome({...d,...(Array.isArray(d.rolls)?{rolls:d.rolls.map(x=>x*scale)}:{damage:d.damage*scale})},remaining,precision,width);
 let weights=null;
 if(d.weights){
  let stored=cache?.get(d);
  if(stored&&stored.raw===raw&&stored.weights===d.weights){weights=stored.normalized;if(metrics)metrics.distributionCacheHits++;}
  else{
   // Validation includes weight length, nonnegative finite values and mass.
   const rows=weightedDamage(raw||[scalar],d.weights);weights=rows.map(x=>x.weight);
   if(cache&&raw)cache.set(d,{raw,weights:d.weights,normalized:weights});
   if(metrics)metrics.distributionPreparations++;
  }
 }
 let useful=0,ko=0;
 if(width>0){
  for(let i=0;i<n;i++){const [u,k]=perceivedRoll(raw?raw[i]*scale:scalar,remaining,width),w=weights?weights[i]:1/n;useful+=u*w;ko+=k*w;}
  return {damage:accuracy*useful,ko:remaining>0?accuracy*ko:0};
 }
 if(precision>=.999){
  if(weights){for(let i=0;i<n;i++){const x=raw?raw[i]*scale:scalar,w=weights[i];useful+=Math.min(remaining,x)*w;if(remaining>0&&x>=remaining-1e-8)ko+=w;}return {damage:accuracy*useful,ko:remaining>0?accuracy*ko:0};}
  for(let i=0;i<n;i++){const x=raw?raw[i]*scale:scalar;useful+=Math.min(remaining,x);if(remaining>0&&x>=remaining-1e-8)ko++;}
  return {damage:accuracy*useful/n,ko:remaining>0?accuracy*ko/n:0};
 }
 // Scale before computing and quantizing the mean, exactly as apply() did.
 let mean=0;for(let i=0;i<n;i++){const x=raw?raw[i]*scale:scalar;mean+=weights?x*weights[i]:x;}if(!weights)mean/=n;
 const step=.04*(1-precision),quant=x=>x<=0?0:Math.max(step,Math.round(x/step)*step);
 const lo=quant(mean*(.90+.10*precision)),mid=quant(mean),hi=quant(mean*(1.10-.10*precision));
 useful=Math.min(remaining,lo)+Math.min(remaining,mid)+Math.min(remaining,hi);
 ko=Number(lo>=remaining-1e-8)+Number(mid>=remaining-1e-8)+Number(hi>=remaining-1e-8);
 return {damage:accuracy*useful/3,ko:remaining>0?accuracy*ko/3:0};
}
// Hit-conditional damage rows {x,w,accuracy} for the HP histogram: the
// estimate's rolls times the Helping Hand scale, with its crit branch
// (doubles-crit.mjs, DC 16+) mixed in. Cached per immutable estimate.
const HIT_ROWS=new WeakMap();
export function hitRows(d,scale=1,metrics=null){
 let entry=HIT_ROWS.get(d);
 if(!entry||entry.rolls!==d.rolls||entry.weights!==d.weights||entry.crit!==d.crit||entry.damage!==d.damage||entry.accuracy!==d.accuracy){entry={rolls:d.rolls,weights:d.weights,crit:d.crit,damage:d.damage,accuracy:d.accuracy,byScale:new Map()};HIT_ROWS.set(d,entry);}
 const cached=entry.byScale.get(scale);if(cached){if(metrics)metrics.distributionCacheHits++;return cached;}
 if(metrics)metrics.distributionPreparations++;
 // Same reading as hitOutcome: without rolls, a sure hit of d.damage.
 const hasRolls=Array.isArray(d.rolls)&&d.rolls.length>0,base=hasRolls?weightedDamage(d.rolls,d.weights):weightedDamage([(d.damage||0)*(Array.isArray(d.rolls)?1:scale)]);
 const k=hasRolls?scale:1,c=hasRolls&&d.crit?.ratio>0?clamp01(d.crit.chance||0):0,x=[],w=[];
 if(c<1)for(const r of base){x.push(r.damage*k);w.push(r.weight*(1-c));}
 if(c>0)for(const r of base){x.push(r.damage*k*d.crit.ratio);w.push(r.weight*c);}
 const rows={x,w,accuracy:hasRolls?clamp01(d.accuracy??1):1};entry.byScale.set(scale,rows);return rows;
}
export function createSequenceMetrics(){return {rollouts:0,queueSorts:0,comparatorCalls:0,speedCalls:0,speedContextBuilds:0,speedCacheHits:0,speedInvalidations:0,modifierLookups:0,modifierCacheHits:0,modifierSignatureBuilds:0,hitOutcomes:0,rollTerms:0,distributionCacheHits:0,distributionPreparations:0,moveLookups:0,moveCacheHits:0,logSummaryReads:0,logLinesRescanned:0,sequentialMs:0};}
// histogram: the corrected simulator's HP distribution (doubles-hp-distribution.mjs);
// hp and alive are then read from dist after every change.
const actor=(p,side,slot,histogram=false)=>({p,side,slot,hp:monHP(p),alive:isLive(p)?1:0,...(histogram?{dist:fullHP(monHP(p))}:{}),protect:0,flinch:0,help:0,guard:0,acted:false,speedFactor:1,tauntedNow:0,disabledNow:null,imprisonNow:0,last:'',setup:null});
const key=(s,i)=>s*2+i;
export function simulateSequence({board,events,damage,speed,config,trickRoom=false,history={},tieOrder=0,field={},sideConditions=[{},{}],forced=false,effectiveness=()=>1,reserves=[[],[]],actionSpeed=false,ignoreRoom=false,executionRefined=false,damageCorrections=false,optimizeSequence=false,sequenceMetrics=null,hitCache=null}){
 const metrics=sequenceMetrics;if(metrics)metrics.rollouts++;
 // What the trainer's Damage Calculation recognises in the turn (ladder policy only).
 const perceive={qualitative:false,survival:true,helpingHand:true,...(damageCorrections?config.perception:null)};
 const outcomes=optimizeSequence?(hitCache||new WeakMap()):null;
 // Alpha.6.5.4.4.2: the corrected simulator carries an HP histogram per Pokemon;
 // legacy baselines and DC 1-2 keep expected HP and the chance to be up.
 const histogram=damageCorrections&&!perceive.qualitative,ws=histogram?createHPWorkspace():null;
 const sync=a=>{const x=summarizeHP(a.dist);a.hp=x.hp;a.alive=x.alive;if(a.hp<1e-8||a.alive<1e-8){a.hp=0;a.alive=0;a.dist=[];}};
 const state=board.flatMap((side,s)=>side.map((p,i)=>actor(p,s,i,histogram))),initial=state.map(x=>x.hp),features={damage:0,ko:0,incoming:0,lost:0,friendlyFire:0,support:0,position:0,resource:0,progress:0,productiveSupport:0,ineffective:0},execution=[],queue=events.filter(Boolean).map(e=>({...e})),guards=[0,0];let room=trickRoom,roomSet=0,roomOdds=[trickRoom?1:0,0,0],redirect=[null,null],weather=field.weather||null,megaDone=false;const conditions=sideConditions.map(x=>({...x})),bench=reserves.map(x=>[...x]);
 // Alpha.6.5.13 (primary only): terrain, Grassy Glide, Good as Gold and
 // Commander (doubles-regulation-mechanics.mjs).
 const rules=!!config?.regulationRules,startTerrain=rules?terrainOf(field.conditions):null;let terrain=startTerrain;
 const boardContext=()=>({...field,weather,sideConditions:conditions,conditions:{...(terrain===startTerrain?field.conditions:withTerrain(field.conditions,terrain)),'Trick Room':room}});
 const priorityOf=e=>(e.priority||0)+(rules&&e.move==='grassyglide'?terrainPriority(e.move,get(e.side,e.slot).p,terrain):0);
 const hiddenInDondozo=a=>rules&&isCommanding(a.p,get(a.side,1-a.slot).alive?get(a.side,1-a.slot).p:null);
 // Alpha.6.5.8 (primary only): Encore, Taunt and priority blockers, as the
 // trainer's Battle Knowledge sees them (doubles-disruption.mjs).
 const dis=config?.disruption||null;
 // Alpha.6.5.10.1: a sleeping Pokémon acts only if it wakes up; one put to
 // sleep before it moves loses its action (doubles-status-moves.mjs).
 const statusMoves=!!config?.statusMoves;
 if(statusMoves)for(const x of state)x.asleep=x.alive&&x.p?.status==='slp'?1-wakeChance(x.p):0;
 if(dis)for(const x of state)x.last=dis.last?.[x.side]?.[x.slot]||'';
 const eatSeed=a=>{const k=a.alive?seedStat(a.p,terrain):null;if(k)a.p=removeItem({...a.p,boosts:changeStages(a.p,{[k]:1}).boosts});};
 const setTerrain=t=>{terrain=t;for(const x of state)eatSeed(x);};
 // Dondozo and Tatsugiri side by side: Tatsugiri goes into its mouth.
 const command=a=>{for(const x of [a,get(a.side,1-a.slot)])if(hiddenInDondozo(x)){const d=get(x.side,1-x.slot);d.p={...d.p,boosts:changeStages(d.p,COMMANDER_BOOSTS).boosts};}};
 const entry=a=>{const w=weatherForAbility(a.p);if(w)weather=w;if(rules){const t=terrainForAbility(a.p);if(t&&t!==terrain)setTerrain(t);else eatSeed(a);}if(effectiveAbility(a.p)==='intimidate')for(const q of state.filter(x=>x.side!==a.side&&x.alive)){const ability=effectiveAbility(q.p);if(['clearbody','whitesmoke','fullmetalbody','innerfocus','oblivious','owntempo','scrappy','hypercutter'].includes(ability)||effectiveItem(q.p)==='clearamulet')continue;q.p={...q.p,boosts:changeStages(q.p,{atk:-1},true).boosts};}};
 const updateHP=a=>({...a.p,hp:100*a.hp/Math.max(a.alive,1e-8),current:undefined});
 const account=(target,amount,ko,source)=>{if(source===target.side){if(target.side===0){features.incoming+=amount;features.lost+=ko;}else{features.damage+=amount;features.ko+=ko;}}};
 // amount is unconditional (already times the chance to be up); with a
 // histogram each surviving branch gains or loses amount/alive.
 const credit=(a,gain)=>{if(a.side===0)features.incoming-=gain;else features.damage-=gain;};
 const heal=(a,amount)=>{if(a.dist){if(!a.alive||!(amount>0))return;const r=healHP(a.dist,amount/a.alive);a.dist=r.points;sync(a);credit(a,r.gain);return;}const gain=Math.min(Math.max(0,a.alive-a.hp),amount);a.hp+=gain;credit(a,gain);};
 const selfDamage=(a,amount)=>{if(!a.alive||amount<=0)return;if(a.dist){const r=damageHP(a.dist,amount/a.alive);a.dist=r.points;sync(a);account(a,r.amount,r.ko,a.side);return;}const old=a.alive,loss=Math.min(a.hp,amount);a.hp-=loss;if(a.hp<=1e-8){a.hp=0;a.alive=0;}account(a,loss,old-a.alive,a.side);};
 const removeItem=p=>({...p,item:'',revealedItem:'',itemRemoved:true,...(actionSpeed&&effectiveAbility(p)==='unburden'?{unburdenActive:true}:{})});
 // White Herb restores lowered stats once, right after the change.
 const shiftStages=(a,delta,hostile)=>{a.p={...a.p,boosts:changeStages(a.p,delta,hostile).boosts};if(effectiveItem(a.p)==='whiteherb'&&Object.values(a.p.boosts).some(v=>v<0))a.p=removeItem({...a.p,boosts:Object.fromEntries(Object.entries(a.p.boosts).map(([k,v])=>[k,Math.max(0,v)]))});};
 // With a histogram, each branch at or below the threshold eats the berry; the
 // item leaves the Pokemon once most branches have eaten it.
 const berryGain=(a,item)=>item==='sitrusberry'?.25:item==='oranberry'?10/sequenceMaxHP(a.p):1/3;
 const berry=a=>{if(!perceive.survival||!a.alive||a.hp<=0)return;const item=effectiveItem(a.p),frac=a.hp/a.alive;
  if(a.dist){const threshold=item==='sitrusberry'||item==='oranberry'?.5:['figyberry','wikiberry','magoberry','aguavberry','iapapaberry'].includes(item)?.25:null;if(threshold==null)return;const r=berryHP(a.dist,threshold,berryGain(a,item));if(!(r.eaten>0))return;a.dist=r.points;sync(a);credit(a,r.gain);if(r.uneaten<.5*a.alive)a.p=removeItem(a.p);return;}
  if((item==='sitrusberry'&&frac<=.5)||(item==='oranberry'&&frac<=.5)||(['figyberry','wikiberry','magoberry','aguavberry','iapapaberry'].includes(item)&&frac<=.25)){heal(a,a.alive*(item==='sitrusberry'?.25:item==='oranberry'?10/sequenceMaxHP(a.p):1/3));a.p=removeItem(a.p);}};
 const same=(p,q)=>p&&q&&(p.id!=null&&q.id!=null?p.id===q.id:p.name===q.name&&p.species===q.species);
 const swapIn=(a,next)=>{const old=a.p;if(old&&a.alive&&!old.fainted)bench[a.side].push({...old,hp:100*a.hp/Math.max(a.alive,1e-8),boosts:{},volatiles:{},active:false});bench[a.side]=bench[a.side].filter(p=>!same(p,next));Object.assign(a,actor({...next,active:true,boosts:{},volatiles:{},...(actionSpeed?{unburdenActive:false}:{})},a.side,a.slot,histogram));a.acted=true;entry(a);if(rules)command(a);};
 const get=(s,i)=>state[key(s,i)];
 // The simulator replaces actor objects on every mechanical mutation.
 // Compare references and alive membership, plus dynamic field flags. A
 // change invalidates all slot/event speeds, including Gas/Air Lock effects.
 // Cache by event (rather than blindly by slot) to preserve callback semantics.
 const effectiveSpeeds=optimizeSequence?new Map():null,previous=optimizeSequence?state.map(()=>({})):null;let previousWeather,previousTerrain,previousRoom,previousTailwind0,previousTailwind1,sortContext,sortActive;
 function orderingContext(){if(metrics)metrics.speedContextBuilds++;return boardContext();}
 function activeBoard(){return actionSpeed?state.filter(x=>x.alive&&x.p).map(x=>({pokemon:x.p,side:x.side===0?'own':'opponent'})):undefined;}
 function prepareSort(){
  if(!optimizeSequence)return;
  const dirty=previousWeather!==weather||previousTerrain!==terrain||previousRoom!==room||previousTailwind0!==conditions[0].Tailwind||previousTailwind1!==conditions[1].Tailwind||state.some((x,i)=>previous[i].p!==x.p||previous[i].alive!==!!x.alive||previous[i].factor!==x.speedFactor);
  if(!dirty)return;
  previousWeather=weather;previousTerrain=terrain;previousRoom=room;previousTailwind0=conditions[0].Tailwind;previousTailwind1=conditions[1].Tailwind;
  for(let i=0;i<state.length;i++){const x=state[i],q=previous[i];q.p=x.p;q.alive=!!x.alive;q.factor=x.speedFactor;}
  effectiveSpeeds.clear();sortContext=undefined;sortActive=undefined;if(metrics)metrics.speedInvalidations++;
 }
 function effective(e){
  if(effectiveSpeeds.has(e)){if(metrics)metrics.speedCacheHits++;return effectiveSpeeds.get(e);}
  if(!sortContext){sortContext=orderingContext();sortActive=activeBoard();}
  const x=get(e.side,e.slot);if(metrics)metrics.speedCalls++;
  const v=speed(x.p,e.side,e,sortContext,sortActive)*x.speedFactor;effectiveSpeeds.set(e,v);return v;
 }
 const before=(a,b)=>{
  if(metrics)metrics.comparatorCalls++;
  if(a.kind==='switch'&&b.kind!=='switch')return -1;if(b.kind==='switch'&&a.kind!=='switch')return 1;
  const priority=priorityOf(b)-priorityOf(a);if(priority)return priority;
  let difference;
  if(optimizeSequence)difference=effective(b)-effective(a);
  else{const av=get(a.side,a.slot),bv=get(b.side,b.slot),ctx=orderingContext(),active=activeBoard();if(metrics)metrics.speedCalls+=2;difference=speed(bv.p,b.side,b,ctx,active)*bv.speedFactor-speed(av.p,a.side,a,ctx,active)*av.speedFactor;}
  const delta=difference*(room&&!ignoreRoom?-1:1);
  return delta||((key(a.side,a.slot)-key(b.side,b.slot))*(tieOrder?-1:1));
 };
 const sortEvents=events=>{if(metrics)metrics.queueSorts++;prepareSort();return events.sort(before);};
 const apply=(from,to,d,prob,scale=1)=>{
  if(!to.alive||!prob)return;
  // DC 1-2 (Damage Calculation ladder): no HP, damage or KO numbers. Our
  // attacks score by attack quality only, and incoming damage is not estimated.
  if(perceive.qualitative){const q=(d.rolls?.[0]??d.damage??0)*(d.accuracy??1)*clamp01(prob*(1-to.protect))*to.alive;if(from.side===0&&to.side===1)features.damage+=q;else if(from.side===0)features.friendlyFire+=q;return 0;}
  if(to.dist){
   // HP histogram: each branch takes the hit at its own HP; Focus Sash and
   // Sturdy save the full-HP branches, and the sash leaves once it most
   // likely triggered. Alpha.6.5.10: Super Fang and the like take a share of
   // each branch's own HP instead (doubles-fixed-damage.mjs), so they never KO.
   if(d.fraction>0){
    const r=fractionHP(to.dist,d.fraction,{hit:clamp01(prob*(1-to.protect))*(d.accuracy??1)},ws);to.dist=r.points;sync(to);
    if(from.side===0&&to.side===0)features.friendlyFire+=r.amount;else if(to.side===0)features.incoming+=r.amount;else features.damage+=r.amount;
    berry(to);return r.amount;
   }
   const rows=hitRows(d,scale,metrics),old=to.alive,item=effectiveItem(to.p),width=config.damageWidth||0;if(metrics){metrics.hitOutcomes++;metrics.rollTerms+=rows.x.length*to.dist.length;}
   const sash=perceive.survival&&item==='focussash',sturdy=perceive.survival&&effectiveAbility(to.p)==='sturdy'&&!['moldbreaker','teravolt','turboblaze'].includes(effectiveAbility(from.p));
   const r=hitHP(to.dist,rows,{hit:clamp01(prob*(1-to.protect))*rows.accuracy,width,survive:sash||sturdy,floor:1/sequenceMaxHP(to.p)},ws);
   to.dist=r.points;sync(to);if(sash&&r.saved>=.5*old)to.p=removeItem(to.p);
   const amount=r.amount,ko=r.ko;
   if(from.side===0&&to.side===1){features.damage+=amount;features.ko+=ko;}
   else if(from.side===0&&to.side===0){features.friendlyFire+=amount+ko*.5;}
   else if(from.side===1&&to.side===0){features.incoming+=amount;features.lost+=ko;}
   else if(from.side===1&&to.side===1){features.damage+=amount;features.ko+=ko;}
   berry(to);return amount;
  }
  const targetHP=to.hp/Math.max(to.alive,1e-8);if(metrics){metrics.hitOutcomes++;if(!optimizeSequence)metrics.rollTerms+=d.rolls?.length||1;}
  // The corrected simulator widens by Damage Calculation; legacy baselines keep the quantised path.
  const precision=damageCorrections?1:config.precision,width=damageCorrections?config.damageWidth||0:0;
  const h=optimizeSequence?hitOutcomeOptimized(d,targetHP,precision,scale,outcomes,metrics,width):hitOutcome({...d,...(Array.isArray(d.rolls)?{rolls:d.rolls.map(x=>x*scale)}:{damage:d.damage*scale})},targetHP,precision,width);
  const chance=clamp01(prob*(1-to.protect)),old=to.alive,item=effectiveItem(to.p),sash=perceive.survival&&item==='focussash'&&targetHP>=.999&&h.ko>0,sturdy=perceive.survival&&effectiveAbility(to.p)==='sturdy'&&targetHP>=.999&&h.ko>0&&!['moldbreaker','teravolt','turboblaze'].includes(effectiveAbility(from.p)),ko=Math.min(old,(sash||sturdy?0:h.ko)*chance*old),amount=Math.min(to.hp,Math.max(0,h.damage-(sash||sturdy?h.ko/sequenceMaxHP(to.p):0))*chance*old);if(sash&&chance>0)to.p=removeItem(to.p);
  to.hp=Math.max(0,to.hp-amount);to.alive=Math.max(0,old-ko);if(to.hp<1e-8||to.alive<1e-8){to.hp=0;to.alive=0;}
  if(from.side===0&&to.side===1){features.damage+=amount;features.ko+=ko;}
  else if(from.side===0&&to.side===0){features.friendlyFire+=amount+ko*.5;}
  else if(from.side===1&&to.side===0){features.incoming+=amount;features.lost+=ko;}
  else if(from.side===1&&to.side===1){features.damage+=amount;features.ko+=ko;}
  berry(to);return amount;
 };
 // Priority moves aimed at an opponent: Armor Tail, Queenly Majesty, Dazzling
 // and Psychic Terrain (Battle Knowledge 9+; Psychic Terrain at every rating
 // with terrainPriority).
 function guardedFrom(a,q,e){
  if(!dis.knowledge.blockers||!(priorityOf(e)>0)||!q.alive)return false;
  const ally=get(q.side,1-q.slot);
  return !!priorityBlock({source:a.p,target:q.p,targetAlly:ally?.alive?ally.p:null,priority:priorityOf(e),field:boardContext(),guards:dis.knowledge.blockers===true});
 }
 // Encore, Taunt and Disable: what lands, what it changes this turn and what
 // the turns after are worth (positive for us, negative when aimed at us).
 // Alpha.6.5.14: a setup move raises its user (Coaching: the partner) now and
 // is valued at the end of the turn, when what is left of the user is known.
 function setUp(e,a,ally,chance){
  const t=e.setup.ally?ally:a,fail=()=>{if(e.side===0)features.ineffective+=chance;};
  if(!t.alive||t.setup||e.setup.cost&&a.hp/a.alive<=e.setup.cost)return fail();
  const from=t.p.boosts||{},to=changeStages(t.p,e.setup.boosts);if(!to.changed)return fail();
  if(e.setup.cost)selfDamage(a,e.setup.cost*chance);
  if(!t.alive)return;
  if(chance>=.5)shiftStages(t,e.setup.boosts,false);
  t.setup={from,to:to.boosts,share:clamp01(chance/(e.setup.ally?1:t.alive))};
  if(e.side===0)features.productiveSupport+=chance;
 }
 // The Pokemon that a Follow Me or Rage Powder used earlier this turn draws a's
 // single-target move at `side` to, or null. Alpha.6.5.13.2 (config.redirection):
 // Stalwart, Propeller Tail and Snipe Shot keep their target, and status moves
 // are drawn too (drawnStatus).
 function drawnTo(a,e,side){
  const rd=redirect[side];if(!rd||rd.chance<.5)return null;
  const q=get(side,rd.slot);if(!q.alive)return null;
  if(rd.powder&&(a.p.types?.includes('Grass')||effectiveAbility(a.p)==='overcoat'||effectiveItem(a.p)==='safetygoggles'))return null;
  if(config?.redirection&&(['stalwart','propellertail'].includes(effectiveAbility(a.p))||e.move==='snipeshot'))return null;
  return q;
 }
 const drawnStatus=(a,e,t)=>config?.redirection&&t.side!==e.side?drawnTo(a,e,t.side):null;
 function disrupt(e,a,chance){
  const t=targetOf(e.side,e.part?.targetLoc,e.slot),q=drawnStatus(a,e,t)||get(t.side,t.slot),hostile=t.side!==e.side,k=dis.knowledge;
  const fail=()=>{if(e.side===0)features.ineffective+=chance;};
  if(!hostile||!q?.alive)return fail();
  const success=chance*q.alive*(1-(q.protect||0))*(e.accuracy??1),ally=get(q.side,1-q.slot);
  const vol=x=>Object.keys(q.p?.volatiles||{}).some(v=>v.toLowerCase().replace(/[^a-z]/g,'')===x);
  if(effectiveAbility(a.p)==='prankster'&&q.p?.types?.includes('Dark'))return fail();
  if(guardedFrom(a,q,e))return fail();
  if(rules&&(blocksStatus(q.p,a.p)||hiddenInDondozo(q)))return fail();
  if(k.reflect&&[q,ally].some(x=>x?.alive&&effectiveAbility(x.p)==='aromaveil'))return fail();
  if(k.reflect&&effectiveAbility(q.p)==='magicbounce'&&!['moldbreaker','teravolt','turboblaze'].includes(effectiveAbility(a.p))){
   // Reflected: a Taunt lands on the user, an Encore fails.
   if(e.move==='taunt'&&success>=.5&&canTaunt(a.p)){a.p={...a.p,volatiles:{...a.p.volatiles,Taunt:true}};const v=dis.denialValue(a.side,a.slot,3)*success;features.support+=a.side===0?-v:v;}
   return fail();
  }
  if(k.reflect&&effectiveItem(q.p)==='mentalherb'){if(success>=.5)q.p=removeItem(q.p);return fail();}
  if(e.move==='disable'){
   // Alpha.6.5.9.1: the target's last move fails for the next turns and, when
   // the Disable goes first (Battle Knowledge 5+), this turn too.
   const last=q.last;
   if(!last||isDisabled(q.p)||!dis.disableable(last))return fail();
   if(success>=.5){q.p={...q.p,volatiles:{...q.p.volatiles,Disable:last}};if(k.sameTurn&&!q.acted)q.disabledNow={move:last,chance:success};}
   const v=dis.disableValue(q.side,q.slot,last,disableTurns(q.acted))*success;
   if(e.side===0){features.support+=v;features.productiveSupport+=v>0?success:0;if(!(v>0)&&!(k.sameTurn&&!q.acted))features.ineffective+=chance;}else features.support-=v;
   return;
  }
  const turns=q.acted?3:2;
  if(e.move==='taunt'){
   if(!canTaunt(q.p))return fail();
   if(success>=.5){q.p={...q.p,volatiles:{...q.p.volatiles,Taunt:true}};if(k.sameTurn&&!q.acted)q.tauntedNow=success;}
   const v=dis.denialValue(q.side,q.slot,turns)*success;
   if(e.side===0){features.support+=v;features.productiveSupport+=v>0?success:0;if(!(v>0)&&!(k.sameTurn&&!q.acted))features.ineffective+=chance;}else features.support-=v;
   return;
  }
  const last=q.last;
  if(!last||vol('encore')||!dis.encoreable(last))return fail();
  if(success>=.5){
   q.p={...q.p,volatiles:{...q.p.volatiles,Encore:true}};
   if(k.sameTurn&&!q.acted){const i=queue.findIndex(x=>x.side===q.side&&x.slot===q.slot&&!['switch','pass'].includes(x.kind));
    if(i>=0&&queue[i].move!==last){const next=dis.encoredEvent(q.side,q.slot,last,queue[i]);if(next)queue[i]=next;}}
  }
  const v=dis.lockValue(q.side,q.slot,last,turns)*success;
  if(e.side===0){features.support+=v;features.productiveSupport+=success;}else features.support-=v;
 }
 // Alpha.6.5.9.1 Cursed Body (Battle Knowledge 13+): a hit Disables the
 // attacker's move 30% of the time, for its next turns. Aroma Veil and Mental
 // Herb stop it; counted as expected value, the battle state is unchanged.
 function cursedBody(a,target,e,hit){
  if(!dis.knowledge.reflect||!dis.moves.has('disable')||!a.alive||target.side===a.side||effectiveAbility(target.p)!=='cursedbody'||isDisabled(a.p)||!dis.disableable(e.move))return;
  if(effectiveItem(a.p)==='mentalherb'||[a,get(a.side,1-a.slot)].some(x=>x?.alive&&effectiveAbility(x.p)==='aromaveil'))return;
  const v=dis.disableValue(a.side,a.slot,e.move,CURSED_BODY_TURNS)*CURSED_BODY_CHANCE*clamp01(hit);
  features.support+=a.side===0?-v:v;
 }
 // Alpha.6.5.9.2 Imprison: lands on the user (Protect and the blockers do
 // not apply); from Battle Knowledge 5 it stops the foes' shared moves later
 // this turn.
 function imprison(e,a,chance){
  if(isImprisoning(a.p)){if(e.side===0)features.ineffective+=chance;return;}
  if(chance>=.5){a.p={...a.p,volatiles:{...a.p.volatiles,Imprison:true}};if(dis.knowledge.sameTurn)a.imprisonNow=chance;}
  const v=dis.imprisonValue(a.side,a.slot)*chance;
  if(e.side===0){features.support+=v;features.productiveSupport+=v>0?chance:0;if(!(v>0)&&!dis.knowledge.sameTurn)features.ineffective+=chance;}else features.support-=v;
 }
 while(queue.length){
  if(!megaDone&&!queue.some(e=>e.kind==='switch')){megaDone=true;for(const e of sortEvents(queue.filter(e=>e.megaMon))){const a=get(e.side,e.slot);if(a.alive){const oldAbility=effectiveAbility(a.p);a.p={...e.megaMon,boosts:a.p.boosts};if(effectiveAbility(a.p)!==oldAbility)entry(a);}}}
  sortEvents(queue);const e=queue.shift(),a=get(e.side,e.slot),ally=get(e.side,1-e.slot);
  if(e.kind==='pass'||hiddenInDondozo(a))continue;
  let chance=a.alive*(1-a.flinch)*(statusMoves&&e.kind!=='switch'&&a.asleep&&!actsWhileAsleep(e.move)?1-a.asleep:1);
  if(e.kind==='switch'){if(!isLive(e.replacement))continue;swapIn(a,e.replacement);if(e.side===0){features.position+=(e.position||0);features.resource+=e.resource||0;}execution.push({side:e.side,slot:e.slot,move:'switch',probability:1});continue;}
  if(!chance||e.invalid)continue;
  // A Taunt that landed earlier this turn stops a status move (Battle Knowledge 5+).
  if(dis&&a.tauntedNow&&e.kind!=='attack'){
   if(e.side===1)features.support+=dis.cancelValue(e.move,{tailwindUp:!!conditions[1].Tailwind,trickRoom:room})*chance*a.tauntedNow;else features.ineffective+=chance;
   execution.push({side:e.side,slot:e.slot,move:e.move,probability:chance,cancelled:'taunt'});a.acted=true;continue;}
  // A Disable that landed earlier this turn stops the Disabled move (Battle Knowledge 5+).
  if(dis&&a.disabledNow&&e.move===a.disabledNow.move){
   const d=a.disabledNow.chance;
   if(e.side===1&&e.kind!=='attack')features.support+=dis.cancelValue(e.move,{tailwindUp:!!conditions[1].Tailwind,trickRoom:room})*chance*d;else if(e.side===0)features.ineffective+=chance*d;
   chance*=1-d;
   if(chance<1e-9){execution.push({side:e.side,slot:e.slot,move:e.move,probability:0,cancelled:'disable'});a.acted=true;continue;}
  }
  // An Imprison that landed earlier this turn stops a foe's shared move (Battle Knowledge 5+).
  const jailer=dis?.moves.has('imprison')&&e.kind!=='switch'&&e.move?state.find(x=>x.side!==e.side&&x.alive&&x.imprisonNow&&dis.knownMoves(x.side,x.slot).includes(e.move)):null;
  if(jailer){
   const d=jailer.imprisonNow*jailer.alive;
   if(e.side===1&&e.kind!=='attack')features.support+=dis.cancelValue(e.move,{tailwindUp:!!conditions[1].Tailwind,trickRoom:room})*chance*d;else if(e.side===0)features.ineffective+=chance*d;
   chance*=1-d;
   if(chance<1e-9){execution.push({side:e.side,slot:e.slot,move:e.move,probability:0,cancelled:'imprison'});a.acted=true;continue;}
  }
  execution.push({side:e.side,slot:e.slot,move:e.move,probability:chance});a.acted=true;if(dis)a.last=e.move;
  
  if(e.kind==='protect'){a.protect=chance*(e.success??1);if(e.side===0)features.resource+=e.resource||0;continue;}
  if(e.kind==='redirect'){redirect[e.side]={slot:e.slot,chance,powder:e.powder};continue;}
  if(e.kind==='wideguard'){guards[e.side]=chance;continue;}
  if(e.kind==='helpinghand'){if(rules&&ally.p&&blocksStatus(ally.p,a.p)){if(e.side===0)features.ineffective+=chance;continue;}ally.help=chance;continue;}
  if(e.kind==='terrain'){const changes=terrain!==e.terrain;if(chance>=.5&&changes)setTerrain(e.terrain);if(e.side===0){features.support+=(changes?e.utility||0:0)*chance;features.productiveSupport+=changes?chance:0;features.ineffective+=changes?0:chance;}continue;}
  if(e.kind==='heal'){if(e.side===0)features.resource+=e.resource||0;heal(a,(e.heal||.5)*chance);continue;}
  if(e.kind==='weather'){const changes=config?.weatherIds?!sameWeather(weather,e.weather):weather!==e.weather;if(chance>=.5&&changes)weather=e.weather;if(e.side===0){features.support+=(changes?e.utility||0:0)*chance;features.productiveSupport+=changes?chance:0;features.ineffective+=changes?0:chance;}continue;}
  if(e.kind==='tailwind'){const changes=!conditions[e.side].Tailwind;if(chance>=.5&&changes)conditions[e.side].Tailwind=1;if(e.side===0){features.support+=(changes?e.utility||0:0)*chance;features.productiveSupport+=changes?chance:0;features.ineffective+=changes?0:chance;}continue;}
  // Alpha.6.5.11: with a priced room (config.room) our Trick Room earns its
  // price only when it sets a room; one that ends a room the opponent set
  // earlier this turn keeps the old flat value (the opponent's room is not
  // priced yet), and an opposing Trick Room after ours takes our room away.
  // Alpha.6.5.12 (config.room.opposing): every room is priced. roomOdds holds
  // the chances that the room that was up, a room we set this turn and one the
  // opponent set this turn are up; each Trick Room ends a room that is up or
  // sets one, and the plan gains the change in the rooms' expected value to us
  // (room.old, room.price, room.opp), so an opposing room that goes up costs
  // its swing and a plan that stops the setter keeps it.
  if(e.kind==='trickroom'){
   if(config?.room?.opposing){
    const v=[config.room.old||0,config.room.price||0,config.room.opp||0],worth=()=>roomOdds[0]*v[0]+roomOdds[1]*v[1]+roomOdds[2]*v[2],before=worth(),none=Math.max(0,1-roomOdds[0]-roomOdds[1]-roomOdds[2]);
    roomOdds=[roomOdds[0]*(1-chance),roomOdds[1]*(1-chance)+(e.side===0?none*chance:0),roomOdds[2]*(1-chance)+(e.side===1?none*chance:0)];
    const delta=worth()-before;features.support+=delta;
    if(e.side===0){if(delta>0)features.productiveSupport+=chance;else features.ineffective+=chance;}
    if(chance>=.5)room=!room;continue;}
   if(config?.room){
    if(e.side===0){const v=room?.06*config.speed:(e.utility||0);features.support+=v*chance;if(v>0)features.productiveSupport+=chance;else features.ineffective+=chance;if(!room)roomSet+=v*chance;}
    else if(room&&roomSet){features.support-=roomSet*chance;roomSet*=1-chance;}
    if(chance>=.5)room=!room;continue;}
   if(chance>=.5)room=!room;if(e.side===0){features.support+=(e.utility||0)*chance;features.productiveSupport+=chance;}continue;}
  if(e.side===0)features.resource+=(e.resource||0)*chance;
  if(e.kind==='support'){
   if(e.setup){setUp(e,a,ally,chance);continue;}
   if(dis?.moves.has(e.move)){if(e.move==='imprison')imprison(e,a,chance);else disrupt(e,a,chance);continue;}
   const t=targetOf(e.side,e.part?.targetLoc,e.slot),q=drawnStatus(a,e,t)||get(t.side,t.slot),hostile=t.side!==e.side;
   const guarded=!!dis&&hostile&&!!q&&guardedFrom(a,q,e)||rules&&!!q&&q!==a&&(blocksStatus(q.p,a.p)||hiddenInDondozo(q));
   const success=chance*(q?.alive??0)*(1-(q?.protect||0))*(e.accuracy??1),effect=guarded?0:supportEffect(e,a.p,q?.p,hostile,{...field,weather});
   const prob=e.boosts?chance:success;
   if(e.side===0){features.support+=(e.utility||0)*effect*prob;features.productiveSupport+=effect>0?prob:0;features.ineffective+=effect<=0?chance:0;}
   if(e.boosts&&chance>=.5)a.p={...a.p,boosts:changeStages(a.p,e.boosts).boosts};
   let changed=false;
   const pranksterBlocked=hostile&&effectiveAbility(a.p)==='prankster'&&q?.p?.types?.includes('Dark')||guarded;
   if(e.statusMove&&e.targetStatus==='slp'&&effect!==0&&!pranksterBlocked&&q?.alive&&!q.acted)q.asleep=1-(1-(q.asleep||0))*(1-success);
   if(q?.alive&&success>=.5&&!pranksterBlocked){
    if(e.targetBoosts){const result=changeStages(q.p,e.targetBoosts,hostile);q.p={...q.p,boosts:result.boosts};changed=result.changed;}
    if(e.statusMove){if(effect!==0&&!pranksterBlocked){if(e.targetStatus==='yawn')q.p={...q.p,volatiles:{...q.p.volatiles,Yawn:true}};else q.p={...q.p,status:e.targetStatus};}}
    else if(e.targetStatus&&statusAllowed(q.p,e.targetStatus,a.p,{id:e.move,category:'Status',hostile}))q.p={...q.p,status:e.targetStatus};
    if(e.taunt&&canTaunt(q.p))q.p={...q.p,volatiles:{...q.p.volatiles,Taunt:true}};
   }
   // Parting Shot only pivots after a successful stat change, and cannot
   // switch to a Pokémon already active or reserved by another switch.
   if(e.move==='partingshot'&&changed&&a.alive){
    const available=bench[e.side].filter(p=>isLive(p)&&!state.some(x=>x.side===e.side&&x.alive&&same(x.p,p)));
    const next=(e.pivotChoices||[]).map(x=>available.find(p=>same(p,x))).find(Boolean)||available[0];
    if(next){swapIn(a,next);execution.push({side:e.side,slot:e.slot,move:'pivot',probability:success,replacement:next.species});if(e.side===0)features.productiveSupport+=success;}
   }
   continue;
  }
  if(e.kind!=='attack')continue;
  if(e.move==='focuspunch'&&a.tookHit)continue;
  if(executionRefined&&e.charge){
   const timing=moveExecution({move:e.move,charge:true,pokemon:a.p,prepared:e.chargePrepared,weather:weatherActive(weather,state.filter(x=>x.alive).map(x=>x.p)),field:boardContext()});
   const effect=chargeEffect(a.p,timing,config.t?.setupValue||0);
   if(chance>=.5)a.p=effect.pokemon;
   if(e.side===0&&effect.changed){features.support+=effect.utility*chance;if(effect.utility>0)features.productiveSupport+=chance;}
   if(timing.consumeHerb)a.p=removeItem(a.p);
   if(!timing.immediate){a.p={...a.p,volatiles:{...a.p.volatiles,[e.move]:true}};execution.at(-1).charging=true;execution.at(-1).damageAvailable=false;continue;}
   if(timing.prepared){const volatiles={...a.p.volatiles};delete volatiles[e.move];a.p={...a.p,volatiles};}
   execution.at(-1).damageAvailable=true;execution.at(-1).powerHerbConsumed=timing.consumeHerb;
  }else{
  if(e.charge&&!(e.move==='solarbeam'||e.move==='solarblade')&&effectiveItem(a.p)!=='powerherb'&&!a.p.volatiles?.[e.move])continue;
  if(e.charge&&['solarbeam','solarblade'].includes(e.move)&&weather!=='SunnyDay'&&effectiveItem(a.p)!=='powerherb'&&!a.p.volatiles?.[e.move])continue;
  if(e.charge&&effectiveItem(a.p)==='powerherb'&&!(weather==='SunnyDay'&&['solarbeam','solarblade'].includes(e.move)))a.p=removeItem(a.p);
  }
  let dealt=0;
  const foeSide=1-e.side;
  let targets=(e.targets||[]).map(t=>get(t.side,t.slot)).filter(Boolean);
  // Single-target attacks may redirect to the remaining opposing slot after a KO.
  if(e.conditional&&targets.length===1){const target=targets[0];if(target.acted||!queue.some(x=>x.side===target.side&&x.slot===target.slot&&x.kind==='attack'))continue;}
  if(targets.length===1&&targets[0].side===foeSide)targets=[drawnTo(a,e,foeSide)||targets[0]];
  if(targets.length===1&&targets[0].side===foeSide&&!targets[0].alive&&!e.spread){const alt=get(foeSide,1-targets[0].slot);if(alt.alive)targets=[alt];}
  const damageContext=damageCorrections?{...boardContext(),spreadTargets:targets.filter(t=>t.alive).length,helpingHand:a.help}:null;
  // Stat changes follow the existing expected-state rule: apply when the
  // change is at least 50% likely. Sheer Force drops secondary effects;
  // Shield Dust and Covert Cloak block the ones aimed at the target.
  const statChanges=damageCorrections?e.statChanges:null,sheerForce=effectiveAbility(a.p)==='sheerforce';let landed=0;
  for(const target of targets){
   if(!target.alive||target!==a&&hiddenInDondozo(target))continue;
   if(dis&&target.side!==e.side&&guardedFrom(a,target,e))continue;
   const d=damage(updateHP(a),updateHP(target),e,target.side,damageCorrections?{...boardContext(),spreadTargets:damageContext.spreadTargets,helpingHand:damageContext.helpingHand}:boardContext()),scale=d.helpingHandApplied||!perceive.helpingHand?1:1+.5*a.help,guard=e.spread?1-guards[target.side]:1;
   const item=effectiveItem(target.p),amount=apply(a,target,d,chance*guard,scale)||0;dealt+=amount*sequenceMaxHP(target.p);if(amount>0)target.tookHit=true;
   const resist={occa:'Fire',passho:'Water',wacan:'Electric',rindo:'Grass',yache:'Ice',chople:'Fighting',kebia:'Poison',shuca:'Ground',coba:'Flying',payapa:'Psychic',tanga:'Bug',charti:'Rock',kasib:'Ghost',haban:'Dragon',colbur:'Dark',babiri:'Steel',roseli:'Fairy',chilan:'Normal'}[item.replace(/berry$/,'')];
   if(amount>0&&resist===e.type&&(resist==='Normal'||effectiveness(e.type,target.p)>1))target.p=removeItem(target.p);
   if(amount>0&&e.contact&&effectiveAbility(a.p)!=='magicguard'&&['roughskin','ironbarbs'].includes(effectiveAbility(target.p)))selfDamage(a,.125*chance);
   if(amount>0&&e.contact&&effectiveAbility(a.p)!=='magicguard'&&effectiveItem(target.p)==='rockyhelmet')selfDamage(a,chance/6);
   if(dis&&amount>0)cursedBody(a,target,e,chance*guard*(1-target.protect)*(d.accuracy??1));
   if(e.flinch&&amount>0&&target.side!==e.side&&!target.acted&&!target.p?.types?.includes('Ghost')&&effectiveAbility(target.p)!=='innerfocus')target.flinch=Math.max(target.flinch,chance*(d.accuracy??1)*(1-target.protect));
   if(!damageCorrections&&e.speedDrop&&amount>0&&target.alive&&chance*(1-target.protect)*(d.accuracy??1)>=.5)target.p={...target.p,boosts:changeStages(target.p,{spe:-1},target.side!==e.side).boosts};
   if(statChanges&&amount>0){
    const hit=chance*guard*(1-target.protect)*(d.accuracy??1);landed=Math.max(landed,hit);
    if(target.alive&&!sheerForce&&effectiveAbility(target.p)!=='shielddust'&&effectiveItem(target.p)!=='covertcloak')for(const x of statChanges.secondary)if(!x.self&&hit*x.chance>=.5)shiftStages(target,x.boosts,target.side!==e.side);
   }
  }
  if(statChanges&&a.alive&&landed>0){
   if(statChanges.user&&landed>=.5)shiftStages(a,statChanges.user,false);
   if(!sheerForce)for(const x of statChanges.secondary)if(x.self&&landed*x.chance>=.5)shiftStages(a,x.boosts,false);
  }
  if(rules&&dealt>0&&TERRAIN_ENDERS.has(e.move)&&chance>=.5)terrain=null;
  if(dealt>0&&a.alive){const max=sequenceMaxHP(a.p);if(e.recoil)selfDamage(a,dealt*e.recoil/max);if(e.drain)heal(a,dealt*e.drain/max);if(effectiveItem(a.p)==='lifeorb'&&effectiveAbility(a.p)!=='magicguard')selfDamage(a,.1*chance);berry(a);}
 }
 if(!forced)for(const a of state){if(!a.alive)continue;if(terrain==='Grassy Terrain'&&isGrounded(a.p)&&!hiddenInDondozo(a))heal(a,a.alive/16);const item=effectiveItem(a.p);if(item==='leftovers'||(item==='blacksludge'&&a.p.types?.includes('Poison')))heal(a,a.alive/16);if(a.p.status==='brn'&&effectiveAbility(a.p)!=='magicguard')selfDamage(a,a.alive/16);if(a.p.status==='psn'&&effectiveAbility(a.p)!=='magicguard')selfDamage(a,a.alive/8);if(weather==='Sandstorm'&&!a.p.types?.some(t=>['Rock','Ground','Steel'].includes(t))&&!['magicguard','overcoat','sandforce','sandrush','sandveil'].includes(effectiveAbility(a.p))&&effectiveItem(a.p)!=='safetygoggles')selfDamage(a,a.alive/16);berry(a);}
 if(config?.setupPrices)for(const a of state)if(a.setup&&a.alive)features.support+=(a.side===0?1:-1)*a.alive*a.setup.share*config.setupPrices.value(a.side,a.slot,a.setup.from,a.setup.to,a.hp/a.alive,Object.keys(a.p?.volatiles||{}).some(k=>k.toLowerCase()==='encore')?2:0);
 // Real progress, not a reward for blindly using any damaging move.
 features.progress=Math.max(0,features.damage+features.ko*.5);
 return {features,execution,field:boardContext(),remaining:state.map(x=>({hp:x.hp,alive:x.alive,p:x.p})),initial};
}
