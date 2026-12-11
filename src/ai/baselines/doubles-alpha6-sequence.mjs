// Alpha.6 expected-state extensions; Showdown remains authoritative.
import {effectiveItem,effectiveAbility,weatherForAbility} from '../doubles-knowledge.mjs';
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
 if(precision>=.999)return {rolls:raw,accuracy};
 const step=.04*(1-precision),quant=x=>x<=0?0:Math.max(step,Math.round(x/step)*step);
 // Less capable trainers approximate a distribution around a rounded mean;
 // no random damage modifiers enter the actual simulator.
 const mean=raw.reduce((n,x)=>n+x,0)/raw.length;
 return {rolls:[quant(mean*(.90+.10*precision)),quant(mean),quant(mean*(1.10-.10*precision))],accuracy};
}
export function hitOutcome(d,remaining,precision=1){
 const {rolls,accuracy}=damageDistribution(d,precision);
 return {damage:accuracy*rolls.reduce((n,x)=>n+Math.min(remaining,x),0)/rolls.length,ko:remaining>0?accuracy*rolls.filter(x=>x>=remaining-1e-8).length/rolls.length:0};
}
const actor=(p,side,slot)=>({p,side,slot,hp:monHP(p),alive:isLive(p)?1:0,protect:0,flinch:0,help:0,guard:0,acted:false,speedFactor:1});
const key=(s,i)=>s*2+i;
export function simulateSequence({board,events,damage,speed,config,trickRoom=false,history={},tieOrder=0,field={},sideConditions=[{},{}],forced=false,effectiveness=()=>1}){
 const state=board.flatMap((side,s)=>side.map((p,i)=>actor(p,s,i))),initial=state.map(x=>x.hp),features={damage:0,ko:0,incoming:0,lost:0,friendlyFire:0,support:0,position:0,resource:0,progress:0},execution=[],queue=events.filter(Boolean).map(e=>({...e})),guards=[0,0];let room=trickRoom,redirect=[null,null],weather=field.weather||null,megaDone=false;const conditions=sideConditions.map(x=>({...x}));
 const boardContext=()=>({...field,weather,sideConditions:conditions,conditions:{...field.conditions,'Trick Room':room}});
 const entry=a=>{const w=weatherForAbility(a.p);if(w)weather=w;if(effectiveAbility(a.p)==='intimidate')for(const q of state.filter(x=>x.side!==a.side&&x.alive)){const ability=effectiveAbility(q.p);if(['clearbody','whitesmoke','fullmetalbody','innerfocus','oblivious','owntempo','scrappy','hypercutter'].includes(ability)||effectiveItem(q.p)==='clearamulet')continue;const boosts={...q.p.boosts,atk:Math.max(-6,(q.p.boosts?.atk||0)-1)};if(ability==='defiant')boosts.atk=Math.min(6,boosts.atk+2);if(ability==='competitive')boosts.spa=Math.min(6,(boosts.spa||0)+2);q.p={...q.p,boosts};}};
 const updateHP=a=>({...a.p,hp:100*a.hp/Math.max(a.alive,1e-8),current:undefined});
 const account=(target,amount,ko,source)=>{if(source===target.side){if(target.side===0){features.incoming+=amount;features.lost+=ko;}else{features.damage+=amount;features.ko+=ko;}}};
 const heal=(a,amount)=>{const gain=Math.min(Math.max(0,a.alive-a.hp),amount);a.hp+=gain;if(a.side===0)features.incoming-=gain;else features.damage-=gain;};
 const selfDamage=(a,amount)=>{if(!a.alive||amount<=0)return;const old=a.alive,loss=Math.min(a.hp,amount);a.hp-=loss;if(a.hp<=1e-8){a.hp=0;a.alive=0;}account(a,loss,old-a.alive,a.side);};
 const berry=a=>{if(!a.alive||a.hp<=0)return;const item=effectiveItem(a.p),frac=a.hp/a.alive;if((item==='sitrusberry'&&frac<=.5)||(item==='oranberry'&&frac<=.5)||(['figyberry','wikiberry','magoberry','aguavberry','iapapaberry'].includes(item)&&frac<=.25)){heal(a,a.alive*(item==='sitrusberry'?.25:item==='oranberry'?10/(a.p.stats?.hp||a.p.max||150):1/3));a.p={...a.p,item:'',revealedItem:'',itemRemoved:true};}};
 const get=(s,i)=>state[key(s,i)], before=(a,b)=>{
  if(a.kind==='switch'&&b.kind!=='switch')return -1;if(b.kind==='switch'&&a.kind!=='switch')return 1;
  const priority=(b.priority||0)-(a.priority||0);if(priority)return priority;
  const av=get(a.side,a.slot),bv=get(b.side,b.slot),delta=(speed(bv.p,b.side,b,boardContext())*bv.speedFactor-speed(av.p,a.side,a,boardContext())*av.speedFactor)*(room?-1:1);
  return delta||((key(a.side,a.slot)-key(b.side,b.slot))*(tieOrder?-1:1));
 };
 const apply=(from,to,d,prob,scale=1)=>{
  if(!to.alive||!prob)return;
  const targetHP=to.hp/Math.max(to.alive,1e-8),h=hitOutcome({...d,...(Array.isArray(d.rolls)?{rolls:d.rolls.map(x=>x*scale)}:{damage:d.damage*scale})},targetHP,config.precision);
  const chance=clamp01(prob*(1-to.protect)),old=to.alive,item=effectiveItem(to.p),sash=item==='focussash'&&targetHP>=.999&&h.ko>0,sturdy=effectiveAbility(to.p)==='sturdy'&&targetHP>=.999&&h.ko>0&&!['moldbreaker','teravolt','turboblaze'].includes(effectiveAbility(from.p)),ko=Math.min(old,(sash||sturdy?0:h.ko)*chance*old),amount=Math.min(to.hp,Math.max(0,h.damage-(sash||sturdy?h.ko/(to.p.stats?.hp||to.p.max||150):0))*chance*old);if(sash&&chance>0)to.p={...to.p,item:'',revealedItem:'',itemRemoved:true};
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
  if(e.kind==='switch'){if(!isLive(e.replacement))continue;Object.assign(a,actor(e.replacement,e.side,e.slot));a.acted=true;entry(a);if(e.side===0){features.position+=(e.position||0);features.resource+=e.resource||0;}execution.push({side:e.side,slot:e.slot,move:'switch',probability:1});continue;}
  if(!chance||e.invalid)continue;
  execution.push({side:e.side,slot:e.slot,move:e.move,probability:chance});a.acted=true;
  
  if(e.kind==='protect'){a.protect=chance*(e.success??1);if(e.side===0)features.resource+=e.resource||0;continue;}
  if(e.kind==='redirect'){redirect[e.side]={slot:e.slot,chance,powder:e.powder};continue;}
  if(e.kind==='wideguard'){guards[e.side]=chance;continue;}
  if(e.kind==='helpinghand'){ally.help=chance;continue;}
  if(e.kind==='heal'){if(e.side===0)features.resource+=e.resource||0;heal(a,(e.heal||.5)*chance);continue;}
  if(e.kind==='weather'){if(chance>=.5)weather=e.weather;if(e.side===0)features.support+=(e.utility||0)*chance;continue;}
  if(e.kind==='tailwind'){if(chance>=.5)conditions[e.side].Tailwind=1;if(e.side===0)features.support+=(e.utility||0)*chance;continue;}
  if(e.kind==='trickroom'){if(chance>=.5)room=!room;if(e.side===0)features.support+=(e.utility||0)*chance;continue;}
  if(e.side===0){features.support+=(e.utility||0)*chance;features.resource+=(e.resource||0)*chance;}
  if(e.kind==='support'&&e.boosts){const boosts={...a.p.boosts};for(const [k,v] of Object.entries(e.boosts))boosts[k]=Math.max(-6,Math.min(6,(boosts[k]||0)+v*chance));a.p={...a.p,boosts};}
  if(e.kind==='support'&&e.targetStatus){const q=get(1-e.side,(e.part?.targetLoc||1)-1);if(q?.alive&&!q.protect&&!q.p.status&&!(e.targetStatus==='brn'&&q.p.types?.includes('Fire'))&&!(e.targetStatus==='par'&&q.p.types?.some(t=>['Electric','Ground'].includes(t)))&&chance>=.5)q.p={...q.p,status:e.targetStatus};}
  if(e.kind==='support'&&e.targetBoosts){const q=get(1-e.side,(e.part?.targetLoc||1)-1);if(q?.alive&&!q.protect){const boosts={...q.p.boosts};for(const [k,v] of Object.entries(e.targetBoosts))boosts[k]=Math.max(-6,Math.min(6,(boosts[k]||0)+v*chance));q.p={...q.p,boosts};}}
  if(e.kind!=='attack')continue;
  if(e.move==='focuspunch'&&a.tookHit)continue;
  if(e.charge&&!(e.move==='solarbeam'||e.move==='solarblade')&&effectiveItem(a.p)!=='powerherb'&&!a.p.volatiles?.[e.move])continue;
  if(e.charge&&['solarbeam','solarblade'].includes(e.move)&&weather!=='SunnyDay'&&effectiveItem(a.p)!=='powerherb'&&!a.p.volatiles?.[e.move])continue;
  if(e.charge&&effectiveItem(a.p)==='powerherb'&&!(weather==='SunnyDay'&&['solarbeam','solarblade'].includes(e.move)))a.p={...a.p,item:'',revealedItem:'',itemRemoved:true};
  let dealt=0;
  const foeSide=1-e.side;
  let targets=(e.targets||[]).map(t=>get(t.side,t.slot)).filter(Boolean);
  // Single-target attacks may redirect to the remaining opposing slot after a KO.
  if(e.conditional&&targets.length===1){const target=targets[0];if(target.acted||!queue.some(x=>x.side===target.side&&x.slot===target.slot&&x.kind==='attack'))continue;}
  const rd=redirect[foeSide];if(rd&&rd.chance>=.5&&targets.length===1&&targets[0].side===foeSide&&get(foeSide,rd.slot).alive&&!(rd.powder&&(a.p.types?.includes('Grass')||effectiveAbility(a.p)==='overcoat'||effectiveItem(a.p)==='safetygoggles')))targets=[get(foeSide,rd.slot)];
  if(targets.length===1&&targets[0].side===foeSide&&!targets[0].alive&&!e.spread){const alt=get(foeSide,1-targets[0].slot);if(alt.alive)targets=[alt];}
  for(const target of targets){
   if(!target.alive)continue;
   const d=damage(updateHP(a),updateHP(target),e,target.side,boardContext()),scale=1+.5*a.help,guard=e.spread?1-guards[target.side]:1;
   const item=effectiveItem(target.p),amount=apply(a,target,d,chance*guard,scale)||0;dealt+=amount*(target.p.stats?.hp||target.p.max||150);if(amount>0)target.tookHit=true;
   const resist={occa:'Fire',passho:'Water',wacan:'Electric',rindo:'Grass',yache:'Ice',chople:'Fighting',kebia:'Poison',shuca:'Ground',coba:'Flying',payapa:'Psychic',tanga:'Bug',charti:'Rock',kasib:'Ghost',haban:'Dragon',colbur:'Dark',babiri:'Steel',roseli:'Fairy',chilan:'Normal'}[item.replace(/berry$/,'')];
   if(amount>0&&resist===e.type&&(resist==='Normal'||effectiveness(e.type,target.p)>1))target.p={...target.p,item:'',revealedItem:'',itemRemoved:true};
   if(amount>0&&e.contact&&effectiveAbility(a.p)!=='magicguard'&&['roughskin','ironbarbs'].includes(effectiveAbility(target.p)))selfDamage(a,.125*chance);
   if(amount>0&&e.contact&&effectiveAbility(a.p)!=='magicguard'&&effectiveItem(target.p)==='rockyhelmet')selfDamage(a,chance/6);
   if(e.flinch&&amount>0&&target.side!==e.side&&!target.acted&&!target.p?.types?.includes('Ghost')&&effectiveAbility(target.p)!=='innerfocus')target.flinch=Math.max(target.flinch,chance*(d.accuracy??1)*(1-target.protect));
   if(e.speedDrop&&amount>0&&target.alive){const boosts={...target.p.boosts,spe:Math.max(-6,(target.p.boosts?.spe||0)-chance*(1-target.protect))};target.p={...target.p,boosts};}
  }
  if(dealt>0&&a.alive){const max=a.p.stats?.hp||a.p.max||150;if(e.recoil)selfDamage(a,dealt*e.recoil/max);if(e.drain)heal(a,dealt*e.drain/max);if(effectiveItem(a.p)==='lifeorb'&&effectiveAbility(a.p)!=='magicguard')selfDamage(a,.1*chance);berry(a);}
 }
 if(!forced)for(const a of state){if(!a.alive)continue;const item=effectiveItem(a.p);if(item==='leftovers'||(item==='blacksludge'&&a.p.types?.includes('Poison')))heal(a,a.alive/16);if(a.p.status==='brn'&&effectiveAbility(a.p)!=='magicguard')selfDamage(a,a.alive/16);if(a.p.status==='psn'&&effectiveAbility(a.p)!=='magicguard')selfDamage(a,a.alive/8);if(weather==='Sandstorm'&&!a.p.types?.some(t=>['Rock','Ground','Steel'].includes(t))&&!['magicguard','overcoat','sandforce','sandrush','sandveil'].includes(effectiveAbility(a.p))&&effectiveItem(a.p)!=='safetygoggles')selfDamage(a,a.alive/16);berry(a);}
 // Real progress, not a reward for blindly using any damaging move.
 features.progress=Math.max(0,features.damage+features.ko*.5);
 return {features,execution,field:boardContext(),remaining:state.map(x=>({hp:x.hp,alive:x.alive,p:x.p})),initial};
}
