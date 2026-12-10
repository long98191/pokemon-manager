import {weightedDamage} from './damage-distribution.mjs';
import {moveExecution,chargeEffect,weatherActive} from './doubles-move-execution.mjs';
// Alpha.6 expected-state extensions; Showdown remains authoritative.
import {stage,targetOf,changeStages,statusAllowed,canTaunt,supportEffect} from './doubles-effectiveness.mjs';
import {effectiveItem,effectiveAbility,weatherForAbility} from './doubles-knowledge.mjs';
export const clamp01=x=>Math.max(0,Math.min(1,x));
export const isLive=p=>!!p&&!p.fainted&&(p.hp??100)>0;
export const monHP=p=>isLive(p)?clamp01((p.hp??100)/100):0;
export const moveID=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
export const protection=new Set(['protect','detect','spikyshield','kingsshield','banefulbunker','silktrap','burningbulwark']);
export const spreadMove=t=>['allAdjacentFoes','allAdjacent','all'].includes(t);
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
export function hitOutcome(d,remaining,precision=1){
 const {rolls,accuracy,weights}=damageDistribution(d,precision);
 if(weights){const rows=weightedDamage(rolls,weights);return {damage:accuracy*rows.reduce((n,x)=>n+Math.min(remaining,x.damage)*x.weight,0),ko:remaining>0?accuracy*rows.reduce((n,x)=>n+(x.damage>=remaining-1e-8?x.weight:0),0):0};}
 return {damage:accuracy*rolls.reduce((n,x)=>n+Math.min(remaining,x),0)/rolls.length,ko:remaining>0?accuracy*rolls.filter(x=>x>=remaining-1e-8).length/rolls.length:0};
}
const actor=(p,side,slot)=>({p,side,slot,hp:monHP(p),alive:isLive(p)?1:0,protect:0,flinch:0,help:0,guard:0,acted:false,speedFactor:1});
const key=(s,i)=>s*2+i;
export function simulateSequence({board,events,damage,speed,config,trickRoom=false,history={},tieOrder=0,field={},sideConditions=[{},{}],forced=false,effectiveness=()=>1,reserves=[[],[]],actionSpeed=false,ignoreRoom=false,executionRefined=false,damageCorrections=false}){
 const state=board.flatMap((side,s)=>side.map((p,i)=>actor(p,s,i))),initial=state.map(x=>x.hp),features={damage:0,ko:0,incoming:0,lost:0,friendlyFire:0,support:0,position:0,resource:0,progress:0,productiveSupport:0,ineffective:0},execution=[],queue=events.filter(Boolean).map(e=>({...e})),guards=[0,0];let room=trickRoom,redirect=[null,null],weather=field.weather||null,megaDone=false;const conditions=sideConditions.map(x=>({...x})),bench=reserves.map(x=>[...x]);
 const boardContext=()=>({...field,weather,sideConditions:conditions,conditions:{...field.conditions,'Trick Room':room}});
 const entry=a=>{const w=weatherForAbility(a.p);if(w)weather=w;if(effectiveAbility(a.p)==='intimidate')for(const q of state.filter(x=>x.side!==a.side&&x.alive)){const ability=effectiveAbility(q.p);if(['clearbody','whitesmoke','fullmetalbody','innerfocus','oblivious','owntempo','scrappy','hypercutter'].includes(ability)||effectiveItem(q.p)==='clearamulet')continue;q.p={...q.p,boosts:changeStages(q.p,{atk:-1},true).boosts};}};
 const updateHP=a=>({...a.p,hp:100*a.hp/Math.max(a.alive,1e-8),current:undefined});
 const account=(target,amount,ko,source)=>{if(source===target.side){if(target.side===0){features.incoming+=amount;features.lost+=ko;}else{features.damage+=amount;features.ko+=ko;}}};
 const heal=(a,amount)=>{const gain=Math.min(Math.max(0,a.alive-a.hp),amount);a.hp+=gain;if(a.side===0)features.incoming-=gain;else features.damage-=gain;};
 const selfDamage=(a,amount)=>{if(!a.alive||amount<=0)return;const old=a.alive,loss=Math.min(a.hp,amount);a.hp-=loss;if(a.hp<=1e-8){a.hp=0;a.alive=0;}account(a,loss,old-a.alive,a.side);};
 const removeItem=p=>({...p,item:'',revealedItem:'',itemRemoved:true,...(actionSpeed&&effectiveAbility(p)==='unburden'?{unburdenActive:true}:{})});
 const berry=a=>{if(!a.alive||a.hp<=0)return;const item=effectiveItem(a.p),frac=a.hp/a.alive;if((item==='sitrusberry'&&frac<=.5)||(item==='oranberry'&&frac<=.5)||(['figyberry','wikiberry','magoberry','aguavberry','iapapaberry'].includes(item)&&frac<=.25)){heal(a,a.alive*(item==='sitrusberry'?.25:item==='oranberry'?10/(a.p.stats?.hp||a.p.max||150):1/3));a.p=removeItem(a.p);}};
 const same=(p,q)=>p&&q&&(p.id!=null&&q.id!=null?p.id===q.id:p.name===q.name&&p.species===q.species);
 const swapIn=(a,next)=>{const old=a.p;if(old&&a.alive&&!old.fainted)bench[a.side].push({...old,hp:100*a.hp/Math.max(a.alive,1e-8),boosts:{},volatiles:{},active:false});bench[a.side]=bench[a.side].filter(p=>!same(p,next));Object.assign(a,actor({...next,active:true,boosts:{},volatiles:{},...(actionSpeed?{unburdenActive:false}:{})},a.side,a.slot));a.acted=true;entry(a);};
 const get=(s,i)=>state[key(s,i)], before=(a,b)=>{
  if(a.kind==='switch'&&b.kind!=='switch')return -1;if(b.kind==='switch'&&a.kind!=='switch')return 1;
  const priority=(b.priority||0)-(a.priority||0);if(priority)return priority;
  const av=get(a.side,a.slot),bv=get(b.side,b.slot),ctx=boardContext(),active=actionSpeed?state.filter(x=>x.alive&&x.p).map(x=>({pokemon:x.p,side:x.side===0?'own':'opponent'})):undefined,delta=(speed(bv.p,b.side,b,ctx,active)*bv.speedFactor-speed(av.p,a.side,a,ctx,active)*av.speedFactor)*(room&&!ignoreRoom?-1:1);
  return delta||((key(a.side,a.slot)-key(b.side,b.slot))*(tieOrder?-1:1));
 };
 const apply=(from,to,d,prob,scale=1)=>{
  if(!to.alive||!prob)return;
  const targetHP=to.hp/Math.max(to.alive,1e-8),h=hitOutcome({...d,...(Array.isArray(d.rolls)?{rolls:d.rolls.map(x=>x*scale)}:{damage:d.damage*scale})},targetHP,config.precision);
  const chance=clamp01(prob*(1-to.protect)),old=to.alive,item=effectiveItem(to.p),sash=item==='focussash'&&targetHP>=.999&&h.ko>0,sturdy=effectiveAbility(to.p)==='sturdy'&&targetHP>=.999&&h.ko>0&&!['moldbreaker','teravolt','turboblaze'].includes(effectiveAbility(from.p)),ko=Math.min(old,(sash||sturdy?0:h.ko)*chance*old),amount=Math.min(to.hp,Math.max(0,h.damage-(sash||sturdy?h.ko/(to.p.stats?.hp||to.p.max||150):0))*chance*old);if(sash&&chance>0)to.p=removeItem(to.p);
  to.hp=Math.max(0,to.hp-amount);to.alive=Math.max(0,old-ko);if(to.hp<1e-8||to.alive<1e-8){to.hp=0;to.alive=0;}
  if(from.side===0&&to.side===1){features.damage+=amount;features.ko+=ko;}
  else if(from.side===0&&to.side===0){features.friendlyFire+=amount+ko*.5;}
  else if(from.side===1&&to.side===0){features.incoming+=amount;features.lost+=ko;}
  else if(from.side===1&&to.side===1){features.damage+=amount;features.ko+=ko;}
  berry(to);return amount;
 };
 while(queue.length){
  if(!megaDone&&!queue.some(e=>e.kind==='switch')){megaDone=true;for(const e of queue.filter(e=>e.megaMon).sort(before)){const a=get(e.side,e.slot);if(a.alive){const oldAbility=effectiveAbility(a.p);a.p={...e.megaMon,boosts:a.p.boosts};if(effectiveAbility(a.p)!==oldAbility)entry(a);}}}
  queue.sort(before);const e=queue.shift(),a=get(e.side,e.slot),ally=get(e.side,1-e.slot);
  if(e.kind==='pass')continue;
  const chance=a.alive*(1-a.flinch);
  if(e.kind==='switch'){if(!isLive(e.replacement))continue;swapIn(a,e.replacement);if(e.side===0){features.position+=(e.position||0);features.resource+=e.resource||0;}execution.push({side:e.side,slot:e.slot,move:'switch',probability:1});continue;}
  if(!chance||e.invalid)continue;
  execution.push({side:e.side,slot:e.slot,move:e.move,probability:chance});a.acted=true;
  
  if(e.kind==='protect'){a.protect=chance*(e.success??1);if(e.side===0)features.resource+=e.resource||0;continue;}
  if(e.kind==='redirect'){redirect[e.side]={slot:e.slot,chance,powder:e.powder};continue;}
  if(e.kind==='wideguard'){guards[e.side]=chance;continue;}
  if(e.kind==='helpinghand'){ally.help=chance;continue;}
  if(e.kind==='heal'){if(e.side===0)features.resource+=e.resource||0;heal(a,(e.heal||.5)*chance);continue;}
  if(e.kind==='weather'){const changes=weather!==e.weather;if(chance>=.5&&changes)weather=e.weather;if(e.side===0){features.support+=(changes?e.utility||0:0)*chance;features.productiveSupport+=changes?chance:0;features.ineffective+=changes?0:chance;}continue;}
  if(e.kind==='tailwind'){const changes=!conditions[e.side].Tailwind;if(chance>=.5&&changes)conditions[e.side].Tailwind=1;if(e.side===0){features.support+=(changes?e.utility||0:0)*chance;features.productiveSupport+=changes?chance:0;features.ineffective+=changes?0:chance;}continue;}
  if(e.kind==='trickroom'){if(chance>=.5)room=!room;if(e.side===0){features.support+=(e.utility||0)*chance;features.productiveSupport+=chance;}continue;}
  if(e.side===0)features.resource+=(e.resource||0)*chance;
  if(e.kind==='support'){
   const t=targetOf(e.side,e.part?.targetLoc,e.slot),q=get(t.side,t.slot),hostile=t.side!==e.side;
   const success=chance*(q?.alive??0)*(1-(q?.protect||0))*(e.accuracy??1),effect=supportEffect(e,a.p,q?.p,hostile);
   const prob=e.boosts?chance:success;
   if(e.side===0){features.support+=(e.utility||0)*effect*prob;features.productiveSupport+=effect>0?prob:0;features.ineffective+=effect<=0?chance:0;}
   if(e.boosts&&chance>=.5)a.p={...a.p,boosts:changeStages(a.p,e.boosts).boosts};
   let changed=false;
   const pranksterBlocked=hostile&&effectiveAbility(a.p)==='prankster'&&q?.p?.types?.includes('Dark');
   if(q?.alive&&success>=.5&&!pranksterBlocked){
    if(e.targetBoosts){const result=changeStages(q.p,e.targetBoosts,hostile);q.p={...q.p,boosts:result.boosts};changed=result.changed;}
    if(e.targetStatus&&statusAllowed(q.p,e.targetStatus,a.p,{id:e.move,category:'Status',hostile}))q.p={...q.p,status:e.targetStatus};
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
  const rd=redirect[foeSide];if(rd&&rd.chance>=.5&&targets.length===1&&targets[0].side===foeSide&&get(foeSide,rd.slot).alive&&!(rd.powder&&(a.p.types?.includes('Grass')||effectiveAbility(a.p)==='overcoat'||effectiveItem(a.p)==='safetygoggles')))targets=[get(foeSide,rd.slot)];
  if(targets.length===1&&targets[0].side===foeSide&&!targets[0].alive&&!e.spread){const alt=get(foeSide,1-targets[0].slot);if(alt.alive)targets=[alt];}
  const damageContext=damageCorrections?{...boardContext(),spreadTargets:targets.filter(t=>t.alive).length,helpingHand:a.help}:null;
  for(const target of targets){
   if(!target.alive)continue;
   const d=damage(updateHP(a),updateHP(target),e,target.side,damageCorrections?{...boardContext(),spreadTargets:damageContext.spreadTargets,helpingHand:damageContext.helpingHand}:boardContext()),scale=d.helpingHandApplied?1:1+.5*a.help,guard=e.spread?1-guards[target.side]:1;
   const item=effectiveItem(target.p),amount=apply(a,target,d,chance*guard,scale)||0;dealt+=amount*(target.p.stats?.hp||target.p.max||150);if(amount>0)target.tookHit=true;
   const resist={occa:'Fire',passho:'Water',wacan:'Electric',rindo:'Grass',yache:'Ice',chople:'Fighting',kebia:'Poison',shuca:'Ground',coba:'Flying',payapa:'Psychic',tanga:'Bug',charti:'Rock',kasib:'Ghost',haban:'Dragon',colbur:'Dark',babiri:'Steel',roseli:'Fairy',chilan:'Normal'}[item.replace(/berry$/,'')];
   if(amount>0&&resist===e.type&&(resist==='Normal'||effectiveness(e.type,target.p)>1))target.p=removeItem(target.p);
   if(amount>0&&e.contact&&effectiveAbility(a.p)!=='magicguard'&&['roughskin','ironbarbs'].includes(effectiveAbility(target.p)))selfDamage(a,.125*chance);
   if(amount>0&&e.contact&&effectiveAbility(a.p)!=='magicguard'&&effectiveItem(target.p)==='rockyhelmet')selfDamage(a,chance/6);
   if(e.flinch&&amount>0&&target.side!==e.side&&!target.acted&&!target.p?.types?.includes('Ghost')&&effectiveAbility(target.p)!=='innerfocus')target.flinch=Math.max(target.flinch,chance*(d.accuracy??1)*(1-target.protect));
   if(e.speedDrop&&amount>0&&target.alive&&chance*(1-target.protect)*(d.accuracy??1)>=.5)target.p={...target.p,boosts:changeStages(target.p,{spe:-1},target.side!==e.side).boosts};
  }
  if(dealt>0&&a.alive){const max=a.p.stats?.hp||a.p.max||150;if(e.recoil)selfDamage(a,dealt*e.recoil/max);if(e.drain)heal(a,dealt*e.drain/max);if(effectiveItem(a.p)==='lifeorb'&&effectiveAbility(a.p)!=='magicguard')selfDamage(a,.1*chance);berry(a);}
 }
 if(!forced)for(const a of state){if(!a.alive)continue;const item=effectiveItem(a.p);if(item==='leftovers'||(item==='blacksludge'&&a.p.types?.includes('Poison')))heal(a,a.alive/16);if(a.p.status==='brn'&&effectiveAbility(a.p)!=='magicguard')selfDamage(a,a.alive/16);if(a.p.status==='psn'&&effectiveAbility(a.p)!=='magicguard')selfDamage(a,a.alive/8);if(weather==='Sandstorm'&&!a.p.types?.some(t=>['Rock','Ground','Steel'].includes(t))&&!['magicguard','overcoat','sandforce','sandrush','sandveil'].includes(effectiveAbility(a.p))&&effectiveItem(a.p)!=='safetygoggles')selfDamage(a,a.alive/16);berry(a);}
 // Real progress, not a reward for blindly using any damaging move.
 features.progress=Math.max(0,features.damage+features.ko*.5);
 return {features,execution,field:boardContext(),remaining:state.map(x=>({hp:x.hp,alive:x.alive,p:x.p})),initial};
}
