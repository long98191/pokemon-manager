// Observation-only adaptation of the upstream deterministic static policy.
import {getEvaluators,getJointEvaluators} from './evaluators/index.mjs';
import {toID} from './compat.mjs';
import {effectiveAbility,effectiveItem,inferredSpread,championsStats,speedEstimate,megaForm} from '../doubles-knowledge.mjs';
import {estimatedPP,fakeOutEligible,stage} from '../doubles-effectiveness.mjs';
export const CHAMPTEAMS_REVISION='17af6f0fa7d5947e0ceead90412fd6fc1889997a';
const INDIVIDUAL=['damage','immunity','fakeOut','protect','mega','support','pivot','contactPunish','weaknessPolicy'];
const JOINT=['focusFire','winCon'];
const live=p=>!!p&&!p.fainted&&(p.hp??100)>0;
const normalize=x=>Object.fromEntries(Object.entries(x||{}).map(([k,v])=>[toID(k),v]));
const protect=new Set(['protect','detect','kingsshield','spikyshield','banefulbunker','silktrap','burningbulwark','obstruct']);
const allStats=['atk','def','spa','spd','spe'];
// Only observations and OWN sets enter this facade. No live engine, opponent
// private request, actual hidden bring, locked choice or future PRNG is passed.
export function buildChampTeamsContext(view,sets,dex,metrics={calls:0,hits:0,fallbacks:0}){
 const conditions=normalize(view.field?.conditions),weather=toID(view.field?.weather);
 const field={weather,pseudoWeather:conditions,terrain:Object.keys(conditions).find(k=>k.endsWith('terrain'))||'',effectiveWeather:()=>weather};
 const battle={dex,field,metrics};
 const me={sideConditions:normalize(view.ownSideConditions),active:[],pokemon:[]};
 const foe={sideConditions:normalize(view.opponent?.sideConditions),active:[],pokemon:[]};
 function adapt(p,side,slot){
  if(!p)return null;
  const species=dex.species.get(p.species),own=side===0,owner=own?me:foe;
  const set=own?sets.find(s=>toID(s.name||s.species)===toID(p.name)||toID(s.species)===toID(p.species)||toID(s.species)===toID(species.baseSpecies)):null;
  const inf=set?{sp:set.evs,nature:set.nature}:inferredSpread(dex,p,sets);
  const stats=championsStats(dex,p.species,inf.sp,inf.nature);
  if(own)for(const k of allStats)if(Number.isFinite(p.stats?.[k]))stats[k]=p.stats[k];
  const maxhp=Number.isFinite(p.max)&&p.max>0&&own?p.max:stats.hp;
  const moves=own?(p.moves||set?.moves||[]):(p.sheet?.moves||p.revealedMoves||[]);
  const used=normalize(p.moveUses);
  const available=own&&view.phase==='move'&&slot!=null&&view.slots?.[slot]?.some(a=>a.kind==='move')?new Set((view.slots?.[slot]||[]).filter(a=>a.kind==='move').map(a=>toID(a.move))):null;
  const moveSlots=[...new Set(moves.map(toID))].filter(id=>{
   const move=dex.moves.get(id);
   return move.exists!==false&&(!available||available.has(id))&&(own||estimatedPP(dex,p,move,view)>0);
  }).map(id=>({id,used:!!used[id]}));
  const boosts=Object.fromEntries([...allStats,'accuracy','evasion'].map(k=>[k,stage(p.boosts?.[k])]));
  const volatiles=normalize(p.volatiles);
  if(protect.has(toID(p.lastMove)))volatiles.stall=true;
  const megaPart=own&&slot!=null?(view.slots?.[slot]||[]).find(a=>a.mega):null;
  const form=megaPart?megaForm(dex,p,megaPart,sets,0):null;
  const ability=effectiveAbility(p)||toID(species.abilities?.[0]);
  const item=effectiveItem(p);
  const mon={id:p.id,name:p.name||species.name,species,battle,side:owner,position:slot??p.teamSlot,
   level:p.level||50,maxhp,hp:live(p)?Math.max(1,Math.round(maxhp*(p.hp??100)/100)):0,
   fainted:!live(p),isActive:slot!=null||!!p.active,ability,item,status:p.status||'',boosts,volatiles,
   moveSlots,storedStats:stats,lastMove:p.lastMove?{id:toID(p.lastMove)}:null,
   activeMoveActions:fakeOutEligible(p,view.turn,p.lastMove)&&!p.lastMove?0:1,canMegaEvo:form?.species||null,
   getTypes:()=>p.types||species.types,
   getStat(k){
    if(k==='spe')return speedEstimate(dex,{...p,stats},side,sets,0,view.field||{},side===0?view.ownSideConditions:view.opponent?.sideConditions);
    const b=boosts[k]||0;let n=(stats[k]||1)*(b>=0?(2+b)/2:2/(2-b));
    // Burn is handled by the upstream damage formula, not here.
    if(k==='atk'&&['hugepower','purepower'].includes(ability))n*=2;
    if(k==='atk'&&ability==='guts'&&p.status)n*=1.5;
    if(k==='atk'&&item==='choiceband'||k==='spa'&&item==='choicespecs')n*=1.5;
    if(['def','spd'].includes(k)&&item==='assaultvest'&&k==='spd')n*=1.5;
    return Math.max(1,Math.floor(n));
   }};
  return mon;
 }
 // Preserve own request index exactly (switchTo is one-based).
 me.pokemon=(view.own||[]).map((p,i)=>adapt(p,0,(view.activeOwn||[]).findIndex(q=>q&&q.id===p.id)>=0?(view.activeOwn||[]).findIndex(q=>q&&q.id===p.id):null));
 me.active=[0,1].map(i=>{const p=view.activeOwn?.[i];if(!p)return null;return me.pokemon.find(q=>q&&q.id===p.id)||adapt(p,0,i);});
 foe.active=[0,1].map(i=>adapt(view.activeOpp?.[i],1,i));
 // Unseen registered opponents are NOT known selected reserves. Only include
 // public seen Pokémon; the static battle evaluator never reads actual bring.
 foe.pokemon=(view.opponent?.pokemon||[]).filter(p=>p.seen||p.active).map(p=>foe.active.find(q=>q&&q.id===p.id)||adapt(p,1,null));
 for(const p of foe.active)if(p&&!foe.pokemon.includes(p))foe.pokemon.push(p);
 me.foe=foe;foe.foe=me;
 return {battle,me,foe,difficulty:'masterball'};
}
export function champTeamsAction(a){
 return {choice:a.id,slots:(a.parts||[]).map(p=>({slot:p.slot,kind:p.kind,choice:p.id,moveId:p.move,moveName:p.name,mega:!!p.mega,
  targetFoe:p.targetLoc>0?p.targetLoc-1:null,targetAlly:p.targetLoc<0?-p.targetLoc-1:null,
  switchTo:p.kind==='switch'?p.teamSlot+1:undefined,pp:p.pp,maxpp:p.maxpp}))};
}
export function chooseChampTeamsStatic({view,actions,sets,dex,diagnostics=false}){
 if(!actions.length)throw Error('No legal actions for ChampTeams');
 const metrics={calls:0,hits:0,fallbacks:0,expanded:actions.length,evaluated:actions.length,retained:Math.min(12,actions.length),scenarios:0};
 const ctx=buildChampTeamsContext(view,sets,dex,metrics),individual=getEvaluators(INDIVIDUAL),joint=getJointEvaluators(JOINT),cache=new Map();
 const record=(ev,context,action,self)=>{const out=ev.evaluate(context,action,self);if(!Number.isFinite(out.score))throw Error('ChampTeams non-finite score: '+ev.name);return {name:ev.name,score:out.score,reason:out.reason||''};};
 const rows=actions.map(a=>{
  const action=champTeamsAction(a),components={},reasons=[];let score=0;
  if(!a.parts)return {actionId:a.id,score:0,finalScore:0,components,reasons};
  for(const p of action.slots){
   const self=ctx.me.active[p.slot]||ctx.me.pokemon[p.slot];
   if(!self||p.kind==='pass')continue;
   const key=p.slot+':'+p.choice;
   if(!cache.has(key))cache.set(key,individual.map(ev=>record(ev,ctx,p,self)));
   for(const x of cache.get(key)){score+=x.score;components['slot'+p.slot+'.'+x.name]=x.score;if(x.score&&x.reason)reasons.push((p.moveName||p.choice)+': '+x.reason);}
  }
  for(const ev of joint){const x=record(ev,ctx,action);score+=x.score;components[x.name]=x.score;if(x.score&&x.reason)reasons.push(x.reason);}
  return {actionId:a.id,label:a.label,score,finalScore:score,components,reasons};
 }).sort((a,b)=>b.score-a.score);
 return {actionId:rows[0].actionId,metrics,...(diagnostics?{candidates:rows.slice(0,12),upstream:CHAMPTEAMS_REVISION,lookahead:0,temperature:0}: {})};
}
