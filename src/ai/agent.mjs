import {Dex} from '@pkmn/sim';
import {profileFor,limits} from './profiles.mjs';
import {ownKnowledge} from './knowledge.mjs';
import {inferSets} from './inference.mjs';
import {createEstimator,firstChance,speed} from './damage.mjs';
import {attackUtility,recoverUtility,hazardValue,pickScored,clamp01,expected} from './utility.mjs';
const moveOf=x=>Dex.moves.get(x);
const alive=p=>!p.fainted&&(p.hp??100)>0;
const zero={damage:0,ko:0,min:0,max:0,accuracy:1};
const health=p=>(p.hp??100)/100;
const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const isAttack=m=>m.exists&&m.category!=='Status';
const hasMove=(p,fn)=>(p.moves||[]).some(m=>fn(moveOf(m)));
const hazardNames={stealthrock:['Stealth Rock',1,.125],spikes:['Spikes',3,.10],toxicspikes:['Toxic Spikes',2,.08],stickyweb:['Sticky Web',1,.10]};
const healIds=new Set(['recover','roost','moonlight','morningsun','synthesis','softboiled','slackoff','shoreup','milkdrink','healorder']);
const pivotIds=new Set(['uturn','voltswitch','flipturn','chillyreception','partingshot','teleport']);
const removalIds=new Set(['rapidspin','defog','mortalspin','tidyup','courtchange']);
const sleepOrStatus=new Set(['willowisp','thunderwave','toxic','glare','stunspore','spore','yawn']);
const setupIds=new Set(['dragondance','swordsdance','nastyplot','calmmind','bulkup','quiverdance','agility','irondefense','curse','shellsmash','tailglow','workup','coil']);
function hazardDamage(p,conditions){
 if(p.item==='Heavy-Duty Boots'||p.ability==='Magic Guard')return 0;
 const types=p.types||Dex.species.get(p.species).types||[];
 const grounded=!types.includes('Flying')&&p.ability!=='Levitate'&&p.item!=='Air Balloon';
 const rock=conditions?.['Stealth Rock']?types.reduce((x,t)=>x*2**Dex.getEffectiveness('Rock',t),.125):0;
 return rock+(grounded?[0,.125,1/6,.25][Math.min(3,conditions?.Spikes||0)]:0);
}
function roleValue(p,own,foes,view){
 const last=own.filter(alive).length<=2;
 let v=1;
 if(hasMove(p,m=>removalIds.has(m.id))&&view.ownSideConditions&&Object.keys(view.ownSideConditions).some(k=>['Spikes','Stealth Rock','Toxic Spikes','Sticky Web'].includes(k)))v+=.20;
 if(['Drizzle','Drought','Sand Stream','Snow Warning'].includes(p.ability)&&own.filter(alive).some(q=>['Swift Swim','Chlorophyll','Sand Rush','Slush Rush','Protosynthesis'].includes(q.ability)))v+=.20;
 if(hasMove(p,m=>setupIds.has(m.id)||m.priority>0)&&foes.length<=3)v+=.25;
 if(last)v+=.12;
 return v;
}
function bestAttack(p,target,est,reverse=false){let best={...zero,move:null};for(const m of (p.moves||[]).map(moveOf).filter(isAttack)){const d=est.estimate(p,target,m.name,reverse);if(d.damage+.6*d.ko>best.damage+.6*best.ko)best={...d,move:m.name};}return best;}
function responses(targets,active,foes,est,cap){
 const rows=[];
 for(const h of targets){
  const candidates=(h.moves||[]).map(moveOf).filter(m=>m.exists).map(m=>{
   const d=isAttack(m)?est.estimate(h,active,m.name,true):zero;
   const score=isAttack(m)? .08+d.damage+.6*d.ko:healIds.has(m.id)&&health(h)<.55?.26:setupIds.has(m.id)?.14:.06;
   return {target:h,move:m.name,kind:'stay',weight:h.weight*score};
  });
  // Unknown coverage has a conservative STAB proxy from inference. Never assume a real hidden set.
  rows.push(...candidates);
 }
 const threat=expected(targets,h=>bestAttack(active,h,est).ko);
 if(foes.length>1){const candidates=foes.filter(p=>p.id!==targets[0]?.id).slice(0,3);for(const p of candidates){const h=inferSets(p,1)[0];if(!h)continue;const damage=bestAttack(active,h,est).damage;rows.push({kind:'switch',target:h,move:null,weight:(.06+threat*.24)*(1-clamp01(damage))/Math.max(1,candidates.length)});}}
 const chosen=rows.sort((a,b)=>b.weight-a.weight).slice(0,cap);const total=chosen.reduce((n,x)=>n+x.weight,0);
 return total>0?chosen.map(x=>({...x,weight:x.weight/total})):targets.map(h=>({kind:'stay',target:h,move:null,weight:h.weight}));
}
function incoming(row,own,est){return row.kind==='stay'&&row.move&&isAttack(moveOf(row.move))?est.estimate(row.target,own,row.move,true):zero;}
function position(p,targets,est,view){
 if(!targets.length)return 0;
 return expected(targets,h=>{const out=bestAttack(p,h,est),inc=bestAttack(h,p,est,true);const faster=speed(p,view)>speed(h,view,true);return .30*out.damage+.20*out.ko-.27*inc.damage-.22*inc.ko*(faster&&out.ko>.8?.3:1);});
}
function moveUtility(m,p,h,own,foes,view,style){
 const conditions=view.opponent.sideConditions||{},mine=view.ownSideConditions||{},remaining=foes.length;
 let v=0;
 if(hazardNames[m.id]){const [key,max,d]=hazardNames[m.id];v+=hazardValue({layers:conditions[key]||0,maxLayers:max,opponents:remaining,expectedSwitches:remaining*.6,damage:d});}
 if(removalIds.has(m.id)){const n=own.filter(alive).length;v+=Math.min(.40,n*.045*((mine['Stealth Rock']?1:0)+(mine.Spikes||0)*.7+(mine['Toxic Spikes']||0)*.4+(mine['Sticky Web']?1:0)));if(m.id==='defog'&&conditions['Stealth Rock'])v-=.05;}
 if(pivotIds.has(m.id)&&own.filter(alive).length>1)v+=.10;
 if(m.id==='knockoff'&&!h.itemRemoved)v+=(h.revealedItem||h.item)? .12:.06;
 if(sleepOrStatus.has(m.id)&&!h.status){const physical=(Dex.species.get(h.species).baseStats?.atk||0)>(Dex.species.get(h.species).baseStats?.spa||0);const immune=(m.id==='willowisp'&&h.types?.includes('Fire'))||(['thunderwave','glare'].includes(m.id)&&h.types?.includes('Electric'))||(m.id==='thunderwave'&&h.types?.includes('Ground'))||(m.id==='toxic'&&h.types?.some(x=>['Steel','Poison'].includes(x)));if(!immune)v+=m.id==='willowisp'?(physical?.27:.11):m.id==='toxic'?.24:.20;}
 if(['whirlwind','roar','dragontail','circlethrow'].includes(m.id)&&remaining>1)v+=Math.min(.45,Object.values(h.boosts||{}).reduce((n,x)=>n+Math.max(0,x),0)*.12)+.06;
 if(m.id==='taunt'&&!h.volatiles?.Taunt)v+=.08+(hasMove(h,m=>m.category==='Status')?.08:0);
 if(m.id==='protect'||m.id==='detect'){v+=h.status==='tox'||h.status==='psn'||h.status==='brn'?.09:.01;if(p.lastMove==='Protect'||p.lastMove==='Detect')v-=.20;if(p.item==='Leftovers'||p.ability==='Poison Heal')v+=.06;}
 if(['reflect','lightscreen','auroraveil'].includes(m.id)&&!mine[m.name]&&own.filter(alive).length>2)v+=.20;
 if(m.id==='trickroom'&&!view.field?.conditions?.TrickRoom&&!view.field?.conditions?.['Trick Room'])v+=style==='Trick room'?.34:.03;
 if(['raindance','sunnyday','sandstorm','snowscape'].includes(m.id))v+=((style==='Rain'&&m.id==='raindance'&&view.field?.weather!=='RainDance')||(style==='Sun'&&m.id==='sunnyday'&&view.field?.weather!=='SunnyDay')||(style==='Sand'&&m.id==='sandstorm'&&view.field?.weather!=='Sandstorm'))?.28:0;
 return v*(typeof m.accuracy==='number'?m.accuracy/100:1);
}
function setupValue(m,p,h,est,view){
 if(!setupIds.has(m.id)&&!(m.target==='self'&&m.boosts))return 0;
 const boosts={...(p.boosts||{})},changes=m.boosts||({dragondance:{atk:1,spe:1},swordsdance:{atk:2},nastyplot:{spa:2},calmmind:{spa:1,spd:1},bulkup:{atk:1,def:1},shellsmash:{atk:2,spa:2,spe:2,def:-1,spd:-1}}[m.id]||{});
 let gain=0;for(const [k,d] of Object.entries(changes)){const old=boosts[k]||0;boosts[k]=Math.max(-6,Math.min(6,old+d));gain+=Math.max(0,boosts[k]-old);}
 if(!gain)return -.18;
 const before=bestAttack(p,h,est),after=bestAttack({...p,boosts},h,est);
 const speedGain=speed({...p,boosts},view)>speed(h,view,true)&&speed(p,view)<=speed(h,view,true);
 return Math.min(.48,.05*gain+.45*(after.damage-before.damage)+.24*(after.ko-before.ko)+(speedGain?.13:0));
}
export function chooseAdvanced({player,ownSets,view,actions,r,seed=0,diagnostics=false}){
 const profile=profileFor(player,seed),cfg=limits(profile),own=ownKnowledge(view,ownSets),foes=view.opponent.pokemon.filter(alive);
 const active=own.find(p=>p.active),target=foes.find(p=>p.id===view.opponent.activeId);
 const est=createEstimator(view,cfg.budget),targets=target?inferSets(target,cfg.hypotheses):[];
 const value=p=>roleValue(p,own,foes,view)*(0.9+profile.attributes.resources/100);
 const risk=profile.riskAversion;
 let rows;
 if(view.phase==='preview'||view.forced||!active){
  const leadTargets=targets.length?targets:foes.slice(0,6).flatMap(p=>inferSets(p,1).map(h=>({...h,weight:1/Math.max(1,foes.length)})));
  rows=actions.map(a=>{const p=own[a.slot]||own.find(x=>id(x.species)===id(a.species));if(!p)return {actionId:a.id,score:-1};
   const role=a.kind==='lead'?(hasMove(p,m=>hazardNames[m.id])?.10:0)+(['Drizzle','Drought','Sand Stream','Snow Warning'].includes(p.ability)?.08:0):0;
   return {actionId:a.id,score:position(p,leadTargets,est,view)+role+(health(p)-hazardDamage(p,view.ownSideConditions))*.14,reason:a.kind==='lead'?'Opening matchup and team role':'Replacement matchup'};});
 }else{
  const predictions=responses(targets,active,foes,est,cfg.responses);
  const baseline=position(active,targets,est,view);
  rows=actions.map(a=>{
   if(a.kind==='default')return {actionId:a.id,score:-2,reason:'Simulator fallback'};
   if(a.kind==='switch'){
    const p=own[a.slot];if(!p)return {actionId:a.id,score:-3};
    const entry=hazardDamage(p,view.ownSideConditions),after={...p,hp:Math.max(0,(health(p)-entry)*100)};
    const cost=after.hp<=0?0:expected(predictions,row=>{const d=incoming(row,after,est);return d.damage+.65*(d.ko||0);});
    const future=position(after,targets,est,view),preserve=expected(predictions,row=>incoming(row,active,est).ko)*.10*value(active);
    const repeat=active.lastMove==null&&view.turn>1?.04:0;
    const score=after.hp<=0?-3:future*.85-value(p)*(entry+cost)+preserve-.06-repeat-(a.uncertain?.14:0)-baseline*.08;
    return {actionId:a.id,score,reason:'Entry damage, likely incoming attack and next matchup'};
   }
   const m=moveOf(a.move);if(!m.exists)return {actionId:a.id,score:-1};
   const p=a.kind==='tera'?{...active,revealedTeraType:a.teraType,types:a.teraType==='Stellar'?active.types:[a.teraType]}:active;
   const cost=a.kind==='tera'?.10+.13*profile.attributes.resources/20*Math.max(0,(own.filter(alive).length-1)/5):0;
   const score=expected(predictions,row=>{
    const h=row.target,inc=incoming(row,p,est),first=row.kind==='switch'?0:firstChance(p,h,m.name,row.move||'',view),util=moveUtility(m,p,h,own,foes,view,player.style),out=isAttack(m)?est.estimate(p,h,m.name):zero;
    if(healIds.has(m.id)){const weather=view.field?.weather,heal=['moonlight','morningsun','synthesis'].includes(m.id)?weather==='SunnyDay'?2/3:weather?1/4:1/2:m.id==='shoreup'&&weather==='Sandstorm'?2/3:1/2;return recoverUtility({hp:health(p),heal,incoming:inc,first,value:value(p)});}
    const setup=setupValue(m,p,h,est,view),recoil=m.recoil?out.damage*(m.recoil[0]/m.recoil[1]):0;
    const drain=m.drain?Math.min(1-health(p),out.damage*m.drain[0]/m.drain[1]):0;
    const status=m.category==='Status';
    return attackUtility({out,incoming:inc,first,ownHP:health(p),targetHP:health(h),ownValue:value(p),targetValue:1,utility:util+setup*(profile.attributes.endgame/15)+drain, recoil,risk})+(status&&util+setup===0?-.04:0);
   })-cost+(isAttack(m)?(profile.aggression-.5)*.12:0);
   return {actionId:a.id,score,reason:a.kind==='tera'?'Tera benefit minus resource cost':m.category==='Status'?'Strategic utility and survival':'Damage, KO chance and turn order'};
  });
 }
 const selected=pickScored(rows,cfg.noise,r);
 return {actionId:selected.actionId,...(diagnostics?{reason:selected.reason,candidates:rows.sort((a,b)=>b.score-a.score),metrics:est.metrics()}:{}),metrics:est.metrics()};
}
