// Bounded one-turn expected-state model. Showdown remains the only battle authority.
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
export function simulateSequence({board,events,damage,speed,config,trickRoom=false,history={},tieOrder=0}){
 const state=board.flatMap((side,s)=>side.map((p,i)=>actor(p,s,i))),initial=state.map(x=>x.hp),features={damage:0,ko:0,incoming:0,lost:0,friendlyFire:0,support:0,position:0,resource:0,progress:0},execution=[],queue=events.filter(Boolean).map(e=>({...e})),guards=[0,0],wind=[1,1];let room=trickRoom,redirect=[null,null];
 // Mega Evolution is resolved before ordinary attacks, including its new typing.
 for(const e of queue)if(e.megaMon)state[key(e.side,e.slot)].p=e.megaMon;
 const get=(s,i)=>state[key(s,i)], before=(a,b)=>{
  if(a.kind==='switch'&&b.kind!=='switch')return -1;if(b.kind==='switch'&&a.kind!=='switch')return 1;
  const priority=(b.priority||0)-(a.priority||0);if(priority)return priority;
  const av=get(a.side,a.slot),bv=get(b.side,b.slot),delta=(speed(bv.p,b.side,b)*bv.speedFactor*wind[b.side]-speed(av.p,a.side,a)*av.speedFactor*wind[a.side])*(room?-1:1);
  return delta||((key(a.side,a.slot)-key(b.side,b.slot))*(tieOrder?-1:1));
 };
 const apply=(from,to,d,prob,scale=1)=>{
  if(!to.alive||!prob)return;
  const targetHP=to.hp/Math.max(to.alive,1e-8),h=hitOutcome({...d,...(Array.isArray(d.rolls)?{rolls:d.rolls.map(x=>x*scale)}:{damage:d.damage*scale})},targetHP,config.precision);
  const chance=clamp01(prob*(1-to.protect)),old=to.alive,amount=Math.min(to.hp,h.damage*chance*old),ko=Math.min(old,h.ko*chance*old);
  to.hp=Math.max(0,to.hp-amount);to.alive=Math.max(0,old-ko);if(to.hp<1e-8||to.alive<1e-8){to.hp=0;to.alive=0;}
  if(from.side===0&&to.side===1){features.damage+=amount;features.ko+=ko;}
  else if(from.side===0&&to.side===0){features.friendlyFire+=amount+ko*.5;}
  else if(from.side===1&&to.side===0){features.incoming+=amount;features.lost+=ko;}
 };
 while(queue.length){
  queue.sort(before);const e=queue.shift(),a=get(e.side,e.slot),ally=get(e.side,1-e.slot);
  if(e.kind==='pass')continue;
  const chance=a.alive*(1-a.flinch);
  if(e.kind==='switch'){if(!isLive(e.replacement))continue;const old=a.p;Object.assign(a,actor(e.replacement,e.side,e.slot));a.acted=true;if(e.side===0){features.position+=(e.position||0);features.resource+=e.resource||0;}execution.push({side:e.side,slot:e.slot,move:'switch',probability:1});continue;}
  if(!chance||e.invalid)continue;
  execution.push({side:e.side,slot:e.slot,move:e.move,probability:chance});a.acted=true;
  if(e.megaMon)a.p=e.megaMon;
  if(e.kind==='protect'){a.protect=chance*(e.success??1);if(e.side===0)features.resource+=e.resource||0;continue;}
  if(e.kind==='redirect'){redirect[e.side]={slot:e.slot,chance,powder:e.powder};continue;}
  if(e.kind==='wideguard'){guards[e.side]=chance;continue;}
  if(e.kind==='helpinghand'){ally.help=chance;continue;}
  if(e.kind==='heal'){if(e.side===0)features.resource+=e.resource||0;const gain=Math.min(Math.max(0,a.alive-a.hp),(e.heal||.5)*chance);a.hp+=gain;if(e.side===0)features.support+=gain*.65;else features.damage-=gain*.65;continue;}
  if(e.kind==='tailwind'){wind[e.side]=1+chance;if(e.side===0)features.support+=(e.utility||0)*chance;continue;}
  if(e.kind==='trickroom'){if(chance>=.5)room=!room;if(e.side===0)features.support+=(e.utility||0)*chance;continue;}
  if(e.side===0){features.support+=(e.utility||0)*chance;features.resource+=(e.resource||0)*chance;}
  if(e.kind!=='attack')continue;
  const foeSide=1-e.side;
  let targets=(e.targets||[]).map(t=>get(t.side,t.slot)).filter(Boolean);
  // Single-target attacks may redirect to the remaining opposing slot after a KO.
  if(e.conditional&&targets.length===1){const target=targets[0];if(target.acted||!queue.some(x=>x.side===target.side&&x.slot===target.slot&&x.kind==='attack'))continue;}
  const rd=redirect[foeSide];if(rd&&rd.chance>=.5&&targets.length===1&&targets[0].side===foeSide&&get(foeSide,rd.slot).alive&&!(rd.powder&&(a.p.types?.includes('Grass')||moveID(a.p.ability||a.p.revealedAbility)==='overcoat'||moveID(a.p.item||a.p.revealedItem)==='safetygoggles')))targets=[get(foeSide,rd.slot)];
  if(targets.length===1&&targets[0].side===foeSide&&!targets[0].alive&&!e.spread){const alt=get(foeSide,1-targets[0].slot);if(alt.alive)targets=[alt];}
  for(const target of targets){
   if(!target.alive)continue;
   const d=damage(a.p,target.p,e,target.side),scale=1+.5*a.help,guard=e.spread?1-guards[target.side]:1;
   apply(a,target,d,chance*guard,scale);
   if(e.flinch&&d.damage>0&&target.side!==e.side&&!target.acted&&!target.p?.types?.includes('Ghost')&&moveID(target.p?.ability||target.p?.revealedAbility)!=='innerfocus')target.flinch=Math.max(target.flinch,chance*(d.accuracy??1)*(1-target.protect));
   if(e.speedDrop&&d.damage>0&&target.alive)target.speedFactor*=1-.25*chance*(1-target.protect);
  }
 }
 // Real progress, not a reward for blindly using any damaging move.
 features.progress=Math.max(0,features.damage+features.ko*.5);
 return {features,execution,remaining:state.map(x=>({hp:x.hp,alive:x.alive,p:x.p})),initial};
}
