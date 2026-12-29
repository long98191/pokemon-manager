import {observedLastMoves} from '../battle/doubles-log-summary.mjs';
import {observedChargePreparations,moveExecution,chargeEffect,weatherActive,immediateFraction,preliminaryAttack,isChargingMove} from './doubles-move-execution.mjs';
import {buildActionSpeedContext as buildV42,actionSpeedScenarios as scenariosV42} from './baselines/doubles-speed-action-v42.mjs';
import {buildActionSpeedContext,actionSpeedScenarios} from './doubles-speed-action.mjs';
import {targetOf,reserveCandidates,fakeOutEligible,estimatedPP,supportEffect,canTaunt} from './doubles-effectiveness.mjs';
import {effectiveItem,effectiveAbility,megaForm,speedEstimate,opponentSequenceStats,weatherForAbility} from './doubles-knowledge.mjs';
import {alpha5Config,neutralSkill,alpha5Weights,resolveAlpha6Tuning} from './doubles-tuning.mjs';
import {clamp01,isLive,monHP,moveID,protection,spreadMove,attackStatChanges,simulateSequence,createSequenceMetrics} from './doubles-alpha62-sequence.mjs';
import {responseOptions} from './doubles-response-features.mjs';
import {dexFormat} from '../teams/dex-format.mjs';
import {fittedResponseProbabilities} from './doubles-response-model.mjs';
import {predictionLadder} from './doubles-prediction-ladder.mjs';
import {planTier,instinctChance,isRedirectCombo,ALL_PLANS} from './doubles-plan-tiers.mjs';
import {STATUS_MOVES,STATUS_UTILITY,isStatusMove} from './doubles-status-moves.mjs';
import {terrainForMove,blocksStatus,isCommanding,isCommanded,commanderEstimator} from './doubles-regulation-mechanics.mjs';
import {setupMove,setupContext} from './doubles-setup.mjs';
import {roomContext,roomPrice,roomValues,roomSet,roomUp,ownRoomUp,knowsTrickRoom} from './doubles-trick-room.mjs';
import {terrainBlockSeen,disruptionContext,statusValue,lockedMoveValue,futureFactor,priorityBlock,encoreable,disableable,disabledMove,isDisabled,disableTurns,disruptionMoves,disruptionRules,isImprisoning,isTormented,IMPRISON_TURNS} from './doubles-disruption.mjs';
const pools=new WeakMap(),id=moveID;
const support=new Set(['tailwind','trickroom','fakeout','followme','ragepowder','helpinghand','wideguard','willowisp','thunderwave','taunt','partingshot']);
const boosting=new Set(['swordsdance','dragondance','nastyplot','calmmind','bulkup','quiverdance','agility','shellsmash']);
const typeMult=(dex,t,q)=>(q?.types||dex.species.get(q?.species||'').types||[]).reduce((n,x)=>n*(dex.getImmunity(t,x)?2**dex.getEffectiveness(t,x):0),1);
const species=(dex,p)=>dex.species.get(p.species);
function learnset(dex,p){
 let cache=pools.get(dex);if(!cache)pools.set(dex,cache=new Map());
 const sp=species(dex,p),key=sp.id||id(p.species);if(cache.has(key))return cache.get(key);
 let moves=[];try{const pool=dex.species.getMovePool?.(key),fmt=dex.formats?.get?.(dexFormat(dex)),rules=fmt?dex.formats.getRuleTable?.(fmt):null;if(pool&&typeof pool[Symbol.iterator]==='function')moves=[...pool].map(x=>dex.moves.get(x)).filter(m=>m.exists&&!m.isNonstandard&&!rules?.isBanned?.('move:'+m.id)&&m.category!=='Status'&&m.basePower>0&&!['self','adjacentAlly','adjacentAllyOrSelf','randomNormal'].includes(m.target));}catch{}
 cache.set(key,moves);return moves;
}
export function legalThreatMoves(dex,p,targets,c){
 if(p.transformed){const known=(p.transformedMoves||[]).map(x=>dex.moves.get(x)).filter(m=>m.exists);if(known.length)return known.map(move=>({move,source:'observed transformed move'}));}
 if(p.sheet?.moves&&!p.transformed)return p.sheet.moves.map(x=>dex.moves.get(x)).filter(m=>m.exists).map(move=>({move,source:'open sheet'}));
 const known=(p.revealedMoves||[]).map(x=>dex.moves.get(x)).filter(m=>m.exists&&m.category!=='Status');
 if(new Set((p.revealedMoves||[]).map(id)).size>=4)return known.map(move=>({move,source:'revealed'}));
 const sp=species(dex,p),types=p.types||sp.types||[],physical=(sp.baseStats?.atk||0)>=(sp.baseStats?.spa||0);
 const rank=m=>(m.basePower||0)*(types.includes(m.type)?1.5:1)*(m.category===(physical?'Physical':'Special')?1:.65)*(typeof m.accuracy==='number'?m.accuracy/100:1)*Math.max(.1,...targets.filter(isLive).map(q=>typeMult(dex,m.type,q)))*(m.id==='fakeout'?.5:1);
 const guesses=learnset(dex,p).filter(m=>!known.some(k=>k.id===m.id)).sort((a,b)=>rank(b)-rank(a)||a.id.localeCompare(b.id)).slice(0,Math.max(2,c.responseCap));
 return [...known.map(move=>({move,source:'revealed'})),...guesses.map(move=>({move,source:'learnset hypothesis'}))];
}
function normalize(rows,cap){const x=rows.filter(r=>Number.isFinite(r.weight)&&r.weight>0).sort((a,b)=>b.weight-a.weight).slice(0,cap),s=x.reduce((n,r)=>n+r.weight,0);return s?x.map(r=>({...r,weight:r.weight/s})):[];}
const moveIds=names=>(names||[]).map(x=>id(typeof x==='string'?x:x?.id||x?.move)).filter(Boolean);
function priority(m,p){const a=effectiveAbility(p);return (m.priority||0)+(m.category==='Status'&&a==='prankster'?1:0)+(m.type==='Flying'&&a==='galewings'&&monHP(p)>=1?1:0);}
// megaForm also serves historical policies; keep provenance conversion local
// to the Alpha62 chooser, including prediction's prospective Mega attackers.
function sequenceMega(dex,p,part,sets,side){
 const m=megaForm(dex,p,part,sets,side);
 if(!m||side===0||p.sheet?.sp)return m;
 const {stats,...rest}=m;
 return {...rest,...(p.stats!=null?{stats:p.stats}:{}),inferredStats:stats,inferredMaxHP:stats.hp};
}
function eventFor(view,dex,side,slot,part,m,c,last,sets=[]){
 const own=side===0?view.activeOwn:view.activeOpp,foes=side===0?view.activeOpp:view.activeOwn,p=own[slot],e={side,slot,move:m?.id||part.move||'',priority:m?priority(m,p):0,kind:part.kind,part};
 if(part.kind==='pass')return e;
 if(part.kind==='switch'){e.replacement=part.replacement||view.own[part.teamSlot];if(side===1&&e.replacement){e.replacement={...opponentSequenceStats(dex,e.replacement,sets),boosts:{},volatiles:{}};}if(side===0&&isLive(e.replacement)){
  const vs=x=>foes.filter(isLive).reduce((n,f)=>n+Math.max(0,...(x.types||[]).map(t=>typeMult(dex,t,f)))-.75*Math.max(0,...(f.types||[]).map(t=>typeMult(dex,t,x))),0)/Math.max(1,foes.filter(isLive).length);
  e.position=.12*(vs(e.replacement)-(isLive(p)?vs(p):0))*(.5+.5*neutralSkill(c.t));e.resource=view.forced?0:c.t.switchPenalty;}
 return e;}
 if(!m||!isLive(p))return {...e,kind:'pass'};
 if(part.mega){e.megaMon=sequenceMega(dex,p,part,sets,side);if(e.megaMon)e.priority=priority(m,e.megaMon);}
 e.resource=part.mega?c.t.megaCost:0;
 if(part.pp!=null&&part.pp<=2)e.resource+=c.t.lowPPCost;
 if(protection.has(m.id)){e.kind='protect';e.success=protection.has(id(last))?1/3:1;e.resource+=protection.has(id(last))?.09:.015;return e;}
 if(['sunnyday','raindance','sandstorm','snowscape'].includes(m.id))return {...e,kind:'weather',weather:({sunnyday:'SunnyDay',raindance:'RainDance',sandstorm:'Sandstorm',snowscape:'Snow'})[m.id],utility:.10};
 if(c.regulationRules&&terrainForMove(m.id))return {...e,kind:'terrain',terrain:terrainForMove(m.id),utility:.10};
 if(m.id==='wideguard')return {...e,kind:'wideguard'};
 if(m.id==='helpinghand')return {...e,kind:'helpinghand'};
 if(m.id==='tailwind'&&(side===0?view.ownSideConditions:view.opponent.sideConditions)?.Tailwind)return {...e,kind:'support',utility:0,effect:0};
 if(m.id==='tailwind')return {...e,kind:'tailwind',utility:(side===0?view.ownSideConditions:view.opponent.sideConditions)?.Tailwind?0:.12*c.speed};
 // Alpha.6.5.11: our fresh room is worth its speed-order swing (c.room).
 // Alpha.6.5.12: under a room that is up, ending it is worth minus its turns left.
 if(m.id==='trickroom')return {...e,kind:'trickroom',utility:side===0&&c.room?(c.room.up?-c.room.old:c.room.price):.06*c.speed};
 if(m.heal&&m.category==='Status')return {...e,kind:'heal',heal:m.heal[0]/m.heal[1]};
 if(m.category==='Status'){
  // Alpha.6.5.14: a boost is valued by the turn simulator (doubles-setup.mjs).
  const boost=c.setupPrice?setupMove(m,p):null;
  if(boost)return {...e,kind:'support',setup:boost,boosts:boost.ally?null:boost.boosts,utility:0,effect:isLive(boost.ally?own[1-slot]:p)?1:0};
  let utility=0;if(boosting.has(m.id)){const boost=Object.values(p.boosts||{}).reduce((n,v)=>n+Math.max(0,v),0);utility=c.t.setupValue*Math.max(0,1-boost/6);}
  else if(['willowisp','thunderwave','taunt'].includes(m.id)){const q=foes[(part.targetLoc||1)-1];if(isLive(q)&&!(m.id==='taunt'?q.volatiles?.Taunt:q.status)&&!(m.id==='willowisp'&&q.types?.includes('Fire'))&&!(m.id==='thunderwave'&&(q.types?.includes('Electric')||q.types?.includes('Ground'))))utility=.12*c.mechanics;}
  else if(m.id==='partingshot')utility=.07*neutralSkill(c.t);
  if(['followme','ragepowder'].includes(m.id))return {...e,kind:'redirect',powder:m.id==='ragepowder'};
  const t=targetOf(side,part.targetLoc,slot),q=(t.side===side?own:foes)[t.slot],hostile=t.side!==side;
  const choices=m.id==='partingshot'?reserveCandidates(view,side).sort((a,b)=>foes.filter(isLive).reduce((n,f)=>n+Math.max(0,...(f.types||[]).map(t=>typeMult(dex,t,a)))-Math.max(0,...(f.types||[]).map(t=>typeMult(dex,t,b))),0)):[];
  const event={...e,kind:'support',utility,accuracy:typeof m.accuracy==='number'?m.accuracy/100:1,boosts:m.self?.boosts|| (m.target==='self'?m.boosts:null),targetStatus:({willowisp:'brn',thunderwave:'par'})[m.id],taunt:m.id==='taunt',targetBoosts:m.id==='partingshot'?{atk:-1,spa:-1}:null,pivotChoices:choices};
  // Alpha.6.5.10.1: sleep, poison and paralysis moves carry their status (doubles-status-moves.mjs).
  if(c.statusMoves&&isStatusMove(m.id)){event.statusMove=true;event.targetStatus=STATUS_MOVES[m.id];event.utility=STATUS_UTILITY[event.targetStatus]*c.mechanics;}
  event.effect=supportEffect(event,p,q,hostile,view.field);
  if(c.regulationRules&&t.slot!=null&&q!==p&&isLive(q)&&(blocksStatus(q,p)||isCommanding(q,(t.side===side?own:foes)[1-t.slot])))event.effect=0;
  // Alpha.6.5.8: Encore and Taunt (6.5.9.1: and Disable) are valued by the turn simulator (doubles-disruption.mjs), not a flat bonus.
  if(c.disruption?.moves.has(m.id)){event.utility=0;event.disrupt=true;event.encore=m.id==='encore';event.disable=m.id==='disable';event.imprison=m.id==='imprison';event.effect=hostile||m.id==='imprison'?1:0;if(c.regulationRules&&m.id!=='imprison'&&isLive(q)&&blocksStatus(q,p))event.effect=0;}
  return event;
 }
 e.kind='attack';e.type=m.type;e.charge=!!m.flags?.charge||['solarbeam','solarblade','dig','fly','bounce','dive','phantomforce','shadowforce','skullbash','meteorbeam','electroshot'].includes(m.id);e.recoil=m.recoil?m.recoil[0]/m.recoil[1]:0;e.drain=m.drain?m.drain[0]/m.drain[1]:0;e.contact=!!m.flags?.contact;e.spread=spreadMove(m.target||part.target);e.targets=e.spread?[0,1].map(slot=>({side:1-side,slot})):part.targetLoc>0?[{side:1-side,slot:part.targetLoc-1}]:part.targetLoc<0?[{side,slot:-part.targetLoc-1}]:[];
 if(['allAdjacent','all'].includes(m.target||part.target))e.targets.push({side,slot:1-slot});
 e.flinch=m.id==='fakeout'&&fakeOutEligible(p,view.turn,last);e.invalid=(m.id==='fakeout'||!!c.regulationRules&&m.id==='firstimpression')&&!fakeOutEligible(p,view.turn,last);e.conditional=m.id==='suckerpunch';e.speedDrop=['icywind','electroweb','bulldoze'].includes(m.id);e.statChanges=attackStatChanges(m);return e;
}
function predict(view,dex,est,c,last,sets,executionRefined=false,prepared=new Map(),fitted=null){
 return view.activeOpp.map((p,i)=>{
  if(!isLive(p)||c.regulationRules&&isCommanding(p,view.activeOpp[1-i]))return [{kind:'pass',side:1,slot:i,weight:1}];
  const stuck=!!c.regulationRules&&isCommanded(p,view.activeOpp[1-i]);
  const rows=[],known=!!p.sheet?.moves,prev=id(last[1][i]),locked=['choicescarf','choiceband','choicespecs'].includes(effectiveItem(p))&&prev;
  const continuing=executionRefined?prepared.get('1:'+i):null;
  const canMega=!continuing&&!view.opponent.pokemon.some(q=>q.mega||dex.species.get(q.species).isMega)&&!!megaForm(dex,p,{mega:true},sets,1);
  for(const {move:m,source} of legalThreatMoves(dex,p,view.activeOwn,c)){
   if(continuing&&m.id!==continuing)continue;if(!continuing&&estimatedPP(dex,p,m,view)<=0)continue;if(locked&&prev!==m.id)continue;if((m.id==='fakeout'||c.regulationRules&&m.id==='firstimpression')&&!fakeOutEligible(p,view.turn,prev))continue;if(m.category==='Status'&&Object.keys(p.volatiles||{}).some(k=>id(k)==='taunt'))continue;if(c.disruption?.moves.has('disable')&&m.id===disabledMove(p))continue;if(c.disruption?.rules?.has('torment')&&prev&&m.id===prev&&isTormented(p))continue;if(c.disruption?.moves.has('imprison')&&view.activeOwn.some(q=>isLive(q)&&isImprisoning(q)&&moveIds(q.moves).includes(m.id)))continue;
   const part={kind:'move',move:m.id,target:m.target,mega:canMega};
   if(m.category==='Status'){
    const targeted=['normal','adjacentFoe','any'].includes(m.target),locs=targeted?view.activeOwn.flatMap((q,j)=>isLive(q)?[j+1]:[]):[null];
    for(const targetLoc of locs){
     const e=eventFor(view,dex,1,i,{...part,targetLoc},m,c,last[1][i],sets);
     const value=m.id==='tailwind'?(view.opponent.sideConditions.Tailwind?0:.36):m.id==='trickroom'?.22:protection.has(m.id)?(protection.has(prev)?.03:.10+.25*(1-monHP(p))):(['partingshot','willowisp','thunderwave','taunt','followme','ragepowder','helpinghand','wideguard'].includes(m.id)||c.statusMoves&&isStatusMove(m.id))?.18:boosting.has(m.id)?.16:0;
     const partner=view.activeOpp[1-i],partnerMoves=(partner?.sheet?.moves||partner?.revealedMoves||[]).map(id),chargeWeather=executionRefined&&e.kind==='weather'&&e.weather!==view.field.weather&&(e.weather==='RainDance'?partnerMoves.includes('electroshot'):e.weather==='SunnyDay'&&partnerMoves.some(x=>['solarbeam','solarblade'].includes(x))),v=chargeWeather?Math.max(value,.10):value;
     const factor=e.kind==='support'?Math.max(0,e.effect||0):1;if(v*factor>0||fitted)rows.push({...e,source,weight:Math.max(0,v*factor)*(.7+.6*c.anticipation)});
    }continue;
   }
   const initialAttacker=canMega?sequenceMega(dex,p,part,sets,1)||p:p,weather=executionRefined&&isChargingMove(m)?weatherActive((canMega&&effectiveAbility(initialAttacker)!==effectiveAbility(p)&&weatherForAbility(initialAttacker))||view.field.weather,[...view.activeOwn,...view.activeOpp.map((q,j)=>j===i?initialAttacker:q)]):canMega&&effectiveAbility(initialAttacker)==='drought'?'SunnyDay':view.field.weather;
   const timing=executionRefined&&isChargingMove(m)?moveExecution({move:m.id,charge:true,pokemon:initialAttacker,prepared:prepared.get('1:'+i)===m.id,weather,field:view.field}):null,chargeSetup=timing?chargeEffect(initialAttacker,timing,c.t.setupValue):null,attacker=chargeSetup?.pokemon||initialAttacker;
   const targets=view.activeOwn.flatMap((q,j)=>isLive(q)?[{j,...est.damage(attacker,q,m,true,false,{...view.field,weather})}]:[]);
   for(const ts of (spreadMove(m.target)?[targets]:targets.map(t=>[t]))){if(!ts.length)continue;
    const e=eventFor(view,dex,1,i,{...part,targetLoc:ts[0].j+1},m,c,last[1][i],sets);
    let value=ts.reduce((n,t)=>n+Math.min(monHP(view.activeOwn[t.j]),t.damage)+.55*t.ko,0);
    if(m.id==='fakeout')value+=.35;if(timing){e.charge=true;e.chargePrepared=timing.prepared;const partner=view.activeOpp[1-i],moves=(partner?.sheet?.moves||partner?.revealedMoves||[]).map(id),possibleWeather=[...(moves.includes('raindance')?['RainDance']:[]),...(moves.includes('sunnyday')?['SunnyDay']:[])];const fraction=immediateFraction({move:m.id,charge:true,pokemon:initialAttacker,prepared:timing.prepared,weather,field:view.field,possibleWeather});value=value*fraction+(chargeSetup?.utility||0);}else if(e.charge&&!(weather==='SunnyDay'&&['solarbeam','solarblade'].includes(m.id))&&effectiveItem(p)!=='powerherb')value*=.12;
    if(e.move==='focuspunch')value*=.25;
    if(['allAdjacent','all'].includes(m.target)&&isLive(view.activeOpp[1-i]))value-=.7*est.damage(attacker,view.activeOpp[1-i],m,true,true).damage*(timing&&!timing.immediate?0:1);
    rows.push({...e,source,weight:(source==='learnset hypothesis'?.3:1)*(.02+Math.max(0,value))**2});
   }
  }
  if(fitted)return fittedResponses({view,dex,est,c,last,sets,slot:i,rows,known,continuing:continuing||stuck,fitted});
  const attackMax=Math.max(.03,...rows.map(x=>x.weight)),seen=view.opponent.pokemon.filter(q=>q.seen).length;
  const reserves=continuing||stuck?[]:view.opponent.pokemon.filter(q=>isLive(q)&&!q.active&&!view.activeOpp.some(x=>x?.id===q.id)&&(q.seen||(known&&seen<4)));
  const threat=q=>Math.max(0,...view.activeOwn.filter(isLive).flatMap(a=>(a.moves||[]).map(n=>dex.moves.get(n)).filter(m=>m.category!=='Status').map(m=>typeMult(dex,m.type,q))));
  for(const q of reserves.sort((a,b)=>threat(a)-threat(b)).slice(0,2)){const gain=threat(p)-threat(q),w=attackMax*(.05+.12*Math.max(0,gain)+.15*(1-monHP(p)))*(.6+.8*c.anticipation);rows.push({...eventFor(view,dex,1,i,{kind:'switch',replacement:q},null,c,last[1][i],sets),source:q.seen?'seen reserve':'possible sheet reserve',weight:w});}
  // Keep at least a plausible disruptive/support response and a switch when available.
  const extras=[rows.filter(x=>!['attack','switch'].includes(x.kind)||x.move==='fakeout').sort((a,b)=>b.weight-a.weight)[0],rows.filter(x=>x.kind==='switch').sort((a,b)=>b.weight-a.weight)[0]].filter(Boolean);
  const chosen=rows.sort((a,b)=>b.weight-a.weight).slice(0,c.responseCap);
  for(let j=0;j<extras.length;j++)if(!chosen.includes(extras[j])&&chosen.length>j+1)chosen[chosen.length-1-j]=extras[j];
  const selected=normalize([...new Set(chosen)],c.responseCap);return selected.length?selected:[{kind:'pass',side:1,slot:i,source:'unknown',weight:1}];
 });
}
// Alpha.6.5.5.2.1: the fitted Pokémon response model gives each option (a move
// or a switch) its probability from name-free features; the hand-set values
// above only split a move's probability between its targets. Every brought
// reserve can switch in; one not seen yet counts with the chance it was
// brought, a guessed move (closed sheets) with the rules' .3. The trainer's
// predictionTendency still tilts non-attacking responses, as before.
function fittedResponses({view,dex,est,c,last,sets,slot,rows,known,continuing,fitted}){
 const seen=view.opponent.pokemon.filter(q=>q.seen).length,brought=Math.max(0,4-seen)/Math.max(1,6-seen);
 const reserves=continuing?[]:view.opponent.pokemon.filter(q=>isLive(q)&&!q.active&&!view.activeOpp.some(x=>x?.id===q.id)&&(q.seen||(known&&seen<4)));
 const options=responseOptions({view,dex,est,slot,reserves,lastAction:fitted.lastActions?.[slot]||null,moves:[...new Set(rows.map(r=>r.move))]});
 const guessed=new Set(rows.filter(r=>r.source==='learnset hypothesis').map(r=>r.move));
 const offsets=options.map(o=>o.kind==='switch'?(o.replacement.seen?0:Math.log(Math.max(1e-3,brought))):guessed.has(o.move)?Math.log(.3):0);
 const probability=fittedResponseProbabilities(options,{model:fitted.model,offsets}),tilt=.7+.6*c.anticipation,out=[];
 options.forEach((o,j)=>{const p=probability[j]*(['attack','fakeout'].includes(o.kind)?1:tilt);
  if(o.kind==='switch'){out.push({...eventFor(view,dex,1,slot,{kind:'switch',replacement:o.replacement},null,c,last[1][slot],sets),source:o.replacement.seen?'seen reserve':'possible sheet reserve',option:o.key,weight:p});return;}
  const mine=rows.filter(r=>r.move===o.move),total=mine.reduce((n,r)=>n+r.weight,0);
  for(const r of mine)out.push({...r,option:o.key,weight:p*(total>0?r.weight/total:1/mine.length)});
 });
 const selected=fitted.share?keepShare(out,fitted.share,fitted.maxResponses):normalize(out,c.responseCap);return selected.length?selected:[{kind:'pass',side:1,slot,source:'unknown',weight:1}];
}
// Prediction ladder: the likeliest responses until they cover `share` of the
// Pokémon's response probability (at most `max`), renormalised.
function keepShare(rows,share,max){
 const x=rows.filter(r=>Number.isFinite(r.weight)&&r.weight>0).sort((a,b)=>b.weight-a.weight),total=x.reduce((n,r)=>n+r.weight,0),kept=[];let mass=0;
 for(const r of x){if(kept.length>=max||(kept.length&&mass>=share*total))break;kept.push(r);mass+=r.weight;}
 return mass?kept.map(r=>({...r,weight:r.weight/mass})):[];
}
// Each opposing slot's last own move and the turn it was used, for the
// response features (Protect streaks). Falls back to the last move per slot.
function lastOpponentActions(view,last){
 if(!Array.isArray(view.log))return last[1].map(m=>m?{turn:(view.turn||1)-1,move:id(m)}:null);
 const out=[null,null];let turn=0;
 for(const line of view.log){const [,tag,who,move]=String(line).split('|');if(tag==='turn'){turn=Number(who)||turn;continue;}
  if(!/^p[12][ab]: /.test(who||'')||who.slice(0,2)===view.perspective)continue;const i=who[2]==='b'?1:0;
  if(['switch','drag','replace'].includes(tag))out[i]=null;else if(tag==='move'&&!String(line).includes('[from]'))out[i]={turn,move:id(move)};}
 return out;
}
// Prediction oracle (benchmarks only): the opponent's submitted action as a
// certain response per slot. Parts come from the opponent's own legal actions:
// targetLoc 1/2 are our slots, a switch names its replacement by species.
// Benchmark only: a partly correct read. The submitted action gets weight q and
// the model's prediction 1 - q (rows for the same response merge).
function blendOracle(oracle,model,q){
 if(!model||q>=1)return oracle;
 const key=r=>[r.kind,r.move,r.part?.targetLoc??'',r.replacement?.species??''].join('|');
 return oracle.map((rows,i)=>{const out=new Map();for(const [w,list] of [[q,rows],[1-q,model[i]||[]]])for(const r of list){const k=key(r),prev=out.get(k);if(prev)prev.weight+=w*r.weight;else out.set(k,{...r,weight:w*r.weight});}return [...out.values()].filter(r=>r.weight>0);});
}
function oracleResponses(view,dex,c,last,sets,action){
 return view.activeOpp.map((p,i)=>{
  const part=action.parts.find(x=>x.slot===i),pass=[{kind:'pass',side:1,slot:i,source:'oracle',weight:1}];
  if(!isLive(p)||!part||part.kind==='pass')return pass;
  if(part.kind==='switch'){const q=view.opponent.pokemon.find(x=>isLive(x)&&!x.active&&!view.activeOpp.some(y=>y?.id===x.id)&&id(x.species)===id(part.species));return q?[{...eventFor(view,dex,1,i,{kind:'switch',replacement:q},null,c,last[1][i],sets),source:'oracle',weight:1}]:pass;}
  const m=dex.moves.get(part.move);if(!m.exists)return pass;
  return [{...eventFor(view,dex,1,i,{kind:'move',move:m.id,target:m.target,targetLoc:part.targetLoc,mega:!!part.mega},m,c,last[1][i],sets),source:'oracle',weight:1}];
 });
}
// Benchmark access to the hand-set response model (Alpha.6.5.5.2 compares it
// with the fitted Pokémon response model on replay decisions).
export function benchmarkPredictResponses({view,dex,est,c,last,sets=[],responseModel=null}){return predict(view,dex,est,c,last,sets,false,new Map(),responseModel?{model:responseModel,lastActions:lastOpponentActions(view,last)}:null);}
export function jointScenarios(responses,c,full=false){
 const pairs=[];for(const a of responses[0])for(const b of responses[1]){if(a.kind==='switch'&&b.kind==='switch'&&a.replacement?.id===b.replacement?.id)continue;if(a.megaMon&&b.megaMon)continue;pairs.push({events:[a,b],weight:a.weight*b.weight});}
 const center=.4+.2*c.speed,count=c.t.scenarioCap,variants=count>=4&&!full?[{variant:0,tieOrder:0,w:center/2},{variant:0,tieOrder:1,w:center/2},{variant:-1,tieOrder:0,w:(1-center)/2},{variant:1,tieOrder:1,w:(1-center)/2}]:count>=2?[{variant:0,tieOrder:0,w:.5},{variant:0,tieOrder:1,w:.5}]:[{variant:0,tieOrder:0,w:1}];
 const ranked=pairs.sort((a,b)=>b.weight-a.weight),cap=Math.max(1,Math.floor(count/variants.length)),chosen=ranked.slice(0,cap);
 if(cap>1){const alt=ranked.find(x=>x.events.some(e=>e.kind==='switch'||e.kind==='tailwind'||e.move==='fakeout'));if(alt&&!chosen.includes(alt))chosen[cap-1]=alt;}
 const normalized=normalize(chosen,cap);if(!normalized.length)return [{events:[],weight:1,variant:0,tieOrder:0,pair:0}];
 return normalized.flatMap((s,i)=>variants.map(v=>({events:s.events,weight:(s.weight*c.t.predictionConfidence+(i===0?1-c.t.predictionConfidence:0))*v.w,variant:v.variant,tieOrder:v.tieOrder,pair:i})));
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
// Tactical coverage without final-score bonuses.
export function selectCalibratedBeam(rows,cap){
 const sorted=[...rows].sort((a,b)=>b.cheap-a.cheap||a.a.id.localeCompare(b.a.id)),out=[],seen=new Set(),add=x=>{if(x&&!seen.has(x.a.id)&&out.length<cap){out.push(x);seen.add(x.a.id);}};
 const attack=e=>e?.kind==='attack'&&!e.invalid&&e.move!=='fakeout';
 const category=(e,k)=>k==='protect'?e.kind==='protect':k==='switch'?e.kind==='switch':k==='control'?['tailwind','trickroom','weather','terrain'].includes(e.kind)||!!e.speedDrop||boosting.has(e.move)||e.move==='thunderwave':k==='interrupt'?['redirect','wideguard','helpinghand'].includes(e.kind)||e.flinch||!!e.encore||!!e.disable||!!e.imprison||['taunt','fakeout'].includes(e.move)&&!e.invalid:false;
 for(const x of sorted.slice(0,Math.max(1,Math.floor(cap*.48))))add(x);
 const queues=[];for(const kind of ['protect','switch','control','interrupt'])for(const slot of [0,1]){
  const keys=new Set(),q=[];for(const x of sorted){const a=x.events[slot]||{},b=x.events[1-slot];if(!category(a,kind)||!attack(b))continue;const k=[b.part?.targetLoc??0,b.spread,!!a.megaMon,!!b.megaMon,a.kind==='switch'?a.replacement?.id:''].join(':');if(!keys.has(k)){keys.add(k);q.push(x);}}queues.push(q);
 }
 queues.push(sorted.filter(x=>x.events.length===2&&x.events.every(attack)&&x.events[0].part?.targetLoc>0&&x.events[0].part.targetLoc===x.events[1].part?.targetLoc));
 for(let round=0;round<2;round++)for(const q of queues)add(q.find(x=>!seen.has(x.a.id)));
 for(const x of selectBeam(sorted,cap))add(x);for(const x of sorted)add(x);return out;
}
// Role coverage first, distinct move/target intentions next, variants last.
// Mega assignment is retained as a variant, not merged away.
// roles: the role pairings the trainer thinks of (doubles-plan-tiers.mjs,
// Alpha.6.5.6.2); the default is every one. The others get no reserved slot
// and no place among the kinds of plan the beam keeps for variety: they reach
// the beam only on their quick score.
// combos: keep a slot for the best redirection combo (Alpha.6.5.15).
export function selectRefinedBeam(rows,cap,roles=ALL_PLANS.roles,combos=false){
 const sorted=[...rows].sort((a,b)=>b.cheap-a.cheap||a.a.id.localeCompare(b.a.id)),out=[],ids=new Set(),intentions=new Set();
 const part=e=>[e?.kind,e?.move,e?.part?.targetLoc??null,!!e?.spread,e?.kind==='switch'?e.replacement?.id??e.part?.teamSlot:null];
 const intent=x=>JSON.stringify(x.events.map(part));
 const add=x=>{if(!x||ids.has(x.a.id)||out.length>=cap)return;out.push(x);ids.add(x.a.id);intentions.add(intent(x));};
 if(cap>=sorted.length)return sorted;
 const attack=e=>e?.kind==='attack'&&!e.invalid&&e.move!=='fakeout';
 const category=(e,k)=>k==='protect'?e.kind==='protect':k==='switch'?e.kind==='switch':k==='control'?['tailwind','trickroom','weather','terrain'].includes(e.kind)||!!e.speedDrop||boosting.has(e.move)||e.move==='thunderwave':k==='interrupt'?['redirect','wideguard','helpinghand'].includes(e.kind)||e.flinch||!!e.encore||!!e.disable||!!e.imprison||e.move==='taunt'||e.move==='fakeout'&&!e.invalid:false;
 const paired=(x,k,slot)=>category(x.events[slot]||{},k)&&attack(x.events[1-slot]);
 const double=x=>x.events.length===2&&x.events.every(attack)&&x.events[0].part?.targetLoc>0&&x.events[0].part.targetLoc===x.events[1].part?.targetLoc;
 const unthought=roles.length<ALL_PLANS.roles.length?x=>ALL_PLANS.roles.some(k=>!roles.includes(k)&&(k==='double'?double(x):paired(x,k,0)||paired(x,k,1))):()=>false;
 for(const x of sorted.slice(0,Math.max(1,Math.floor(cap*.48))))add(x);
 if(combos&&!out.some(x=>isRedirectCombo(x.events)))add(sorted.find(x=>isRedirectCombo(x.events)));
 const queues=[];
 for(const k of ['protect','switch','control','interrupt'])if(roles.includes(k))for(const slot of [0,1])queues.push(sorted.filter(x=>paired(x,k,slot)));
 if(roles.includes('double'))queues.push(sorted.filter(double));
 // Protect and switch get their second coverage opportunity before other
 // roles when the beam is tight. Count general slots toward role coverage.
 for(const q of queues)if(!q.some(x=>ids.has(x.a.id)))add(q.find(x=>!intentions.has(intent(x)))||q.find(x=>!ids.has(x.a.id)));
 for(let round=0;round<2;round++)for(const q of queues)add(q.find(x=>!intentions.has(intent(x))));
 // Form variants may change speed, damage, weather, or survivability.
 // They are eligible after distinct intentions rather than discarded.
 for(const q of queues)add(q.find(x=>!ids.has(x.a.id)));
 for(const x of selectBeam(sorted.filter(x=>!unthought(x)),cap))add(x);for(const x of sorted)add(x);return out;
}
function potential(remaining,dex){
 const foes=remaining.slice(2).filter(x=>x.alive>.001),own=remaining.slice(0,2).filter(x=>x.alive>.001);
 if(!foes.length||!own.length)return 0;
 const matchup=(a,b)=>a.reduce((n,x)=>n+x.alive*Math.max(0,...b.map(y=>Math.max(0,...(x.p.types||[]).map(t=>typeMult(dex,t,y.p)))*y.alive)),0);
 return (matchup(own,foes)-matchup(foes,own))*.08+(own.reduce((n,x)=>n+x.hp,0)-foes.reduce((n,x)=>n+x.hp,0))*.15;
}
// Benchmark-only outcome forecast for one scenario of the chosen action: for
// every Pokemon active at the start of the turn, the predicted probability it
// faints this turn and its expected HP lost (fraction of max HP). A Pokemon that
// switches out counts as surviving with no loss. Reads the rollout result only,
// so it never changes the decision.
const sameMon=(p,q)=>!!p&&!!q&&(p.id!=null&&q.id!=null?p.id===q.id:p.name===q.name);
// Alpha.6.5.6.1 (Tactical Coordination, counterplay check). A plan's value in
// one scenario: the linear part of its score (everything but tie risk,
// uncertainty and stagnation, which need the whole scenario set).
export function linearValue(f,pot,weights,c){
 return f.damage*weights.damage+f.ko*weights.ko-f.incoming*weights.incoming-f.lost*weights.ko*.85-f.friendlyFire*weights.friendlyFire+f.support*weights.support+f.position*weights.position-f.resource*weights.resource+f.progress*weights.progress+pot*c.t.lookaheadWeight;
}
const responseKey=events=>events.filter(e=>e.side===1).map(e=>[e.slot,e.kind,e.move||'',e.part?.targetLoc??'',e.replacement?.id??e.replacement?.name??'',e.megaMon?1:0].join(':')).sort().join('|');
// Within one plan, opponent response pairs that leave it below its own
// average get more weight: w' = w·exp(−β(v − v̄)), renormalised to the same
// total. Speed hypotheses and tie orders of one pair are averaged first, so
// only the opponent's choices are re-weighted. β = 0 returns the model weights.
export function counterplayWeights(runs,value,beta){
 const groups=new Map();
 runs.forEach((x,j)=>{const k=responseKey(x.s.events);let g=groups.get(k);if(!g)groups.set(k,g={w:0,v:0,idx:[]});g.w+=x.s.weight;g.v+=x.s.weight*value(x);g.idx.push(j);});
 const gs=[...groups.values()].filter(g=>g.w>0),total=gs.reduce((n,g)=>n+g.w,0),out=runs.map(x=>x.s.weight);
 if(!(beta>0)||gs.length<2||!(total>0))return out;
 for(const g of gs)g.v/=g.w;
 const mean=gs.reduce((n,g)=>n+g.w*g.v,0)/total;
 for(const g of gs)g.t=g.w*Math.exp(-beta*(g.v-mean));
 const tilted=gs.reduce((n,g)=>n+g.t,0);
 for(const g of gs){const f=g.t/tilted*total/g.w;for(const j of g.idx)out[j]=runs[j].s.weight*f;}
 return out;
}
function forecastScenario(s,result,board,used=s.weight){
 const mons=[];board.forEach((side,si)=>side.forEach((p,i)=>{
  if(!isLive(p))return;const k=si*2+i,rem=result.remaining[k],same=sameMon(rem?.p,p),start=result.initial[k];
  mons.push({side:si,slot:i,name:p.name,species:p.species,startHP:start,ko:same?clamp01(1-rem.alive):0,hpLost:same?Math.max(0,start-rem.hp):0,switched:!same});
 }));
 return {weight:s.weight,counterplayWeight:used,events:s.events.map(e=>({side:e.side,slot:e.slot,kind:e.kind,move:e.move,targetLoc:e.part?.targetLoc,replacement:e.replacement?.name})),mons};
}
// Alpha.6.5.8: per-decision numbers behind Encore and Taunt. For every active
// Pokemon: its attacks' value against the opposing actives (damage plus half a
// KO, as the quick score counts it), its status moves and its best option. A
// lock is worth best minus the locked move; a Taunt the status moves it would
// have used (the response model's probabilities for opponents, half its best
// status move for our own side).
export function disruptionSetup(ctx,{view,dex,est,c,last,sets}){
 ctx.last=last.map(side=>side.map(x=>id(x)));
 const mons=[view.activeOwn,view.activeOpp],cache=new Map();
 // Alpha.6.5.12: with the opposing room priced (ctx.roomStop, what stopping
 // one opposing Trick Room this turn is worth) the turn simulator charges an
 // opposing Trick Room, so one stopped this turn keeps that value there:
 // cancelling it is worth nothing more, and the quick score counts the stop
 // value instead of the fixed one. Later turns keep the fixed value while the
 // room would hurt us, and none when it would help us.
 const roomPriced=Number.isFinite(ctx.roomStop),freeRoom=side=>side===1&&roomPriced&&!(ctx.roomStop>0);
 const scene=side=>({tailwindUp:!!(side===0?view.ownSideConditions:view.opponent.sideConditions)?.Tailwind,trickRoom:!!(view.field.conditions['Trick Room']||view.field.conditions.TrickRoom)});
 const info=(side,slot)=>{const k=side*2+slot;if(cache.has(k))return cache.get(k);
  const p=mons[side][slot];let x=null;
  if(isLive(p)){const foes=mons[1-side].filter(isLive),names=side===0?(p.moves||[]):(p.sheet?.moves||p.revealedMoves||[]),attack=new Map(),status=[],sc={...scene(side),...(freeRoom(side)?{trickRoom:true}:{})},moves=moveIds(names);
   for(const name of names){const m=dex.moves.get(typeof name==='string'?name:name?.id||name?.move);if(!m?.exists)continue;
    if(m.category==='Status'){status.push(m.id);continue;}
    const vals=foes.map(q=>{try{const d=est.damage(p,q,m,side===1,false);return Math.min(monHP(q),d.damage||0)+.5*(d.ko||0);}catch{return 0;}});
    attack.set(m.id,spreadMove(m.target)?vals.reduce((n,v)=>n+v,0):Math.max(0,...vals));}
   const best=Math.max(0,...attack.values(),...status.map(m=>statusValue(m,sc)));
   x={attack,status,best,sc,moves};}
  cache.set(k,x);return x;};
 const denialPerTurn=(side,slot)=>{const x=info(side,slot);if(!x||!x.status.length)return 0;
  if(side===1&&ctx.pred?.[slot]?.length)return ctx.pred[slot].reduce((n,r)=>n+(x.status.includes(id(r.move))&&r.kind!=='attack'&&r.kind!=='switch'?(r.weight||0)*statusValue(r.move,x.sc):0),0);
  return .5*Math.max(0,...x.status.map(m=>statusValue(m,x.sc)));};
 ctx.lockGap=(side,slot,move)=>{const x=info(side,slot);if(!x)return 0;return Math.max(0,x.best-lockedMoveValue(move,x.attack.get(id(move))));};
 ctx.lockValue=(side,slot,move,turns)=>ctx.foresight*ctx.weights.lock*ctx.lockGap(side,slot,move)*futureFactor(turns,ctx.weights);
 ctx.denialPerTurn=denialPerTurn;
 ctx.denialValue=(side,slot,turns)=>ctx.foresight*ctx.weights.denial*denialPerTurn(side,slot)*futureFactor(turns,ctx.weights);
 ctx.cancelValue=(move,sc)=>roomPriced&&id(move)==='trickroom'||c.setupPrices&&setupMove(dex.moves.get(id(move)))?0:ctx.weights.cancel*statusValue(move,sc);
 const roomChance=slot=>(ctx.pred?.[slot]||[]).reduce((n,r)=>n+(id(r.move)==='trickroom'&&r.kind!=='switch'?r.weight||0:0),0);
 ctx.denialNow=(side,slot)=>{const all=ctx.weights.cancel*denialPerTurn(side,slot);if(!roomPriced||side!==1||!ctx.pred?.[slot]?.length)return all;
  const x=info(side,slot);if(!x?.status.includes('trickroom'))return all;const p=roomChance(slot);return all-ctx.weights.cancel*p*statusValue('trickroom',x.sc)+p*ctx.roomStop;};
 ctx.encoreable=m=>encoreable(dex,m);
 // Alpha.6.5.9.1 Disable: the Disabled move's value against the target's next
 // best option. A choice-locked Pokemon Disabled out of its locked move has
 // none (it must switch or Struggle).
 const moveValue=(x,move)=>{const m=id(move);return x.attack.has(m)?x.attack.get(m):x.status.includes(m)?statusValue(m,x.sc):0;};
 ctx.moveValue=(side,slot,move)=>{const x=info(side,slot);return x?moveValue(x,move):0;};
 ctx.disableGap=(side,slot,move)=>{const x=info(side,slot),m=id(move);if(!x)return 0;
  const p=mons[side][slot],locked=['choiceband','choicespecs','choicescarf'].includes(effectiveItem(p))&&ctx.last[side][slot]===m;
  const other=locked?0:Math.max(0,...[...x.attack].filter(([k])=>k!==m).map(([,v])=>v),...x.status.filter(k=>k!==m).map(k=>statusValue(k,x.sc)));
  return Math.max(0,moveValue(x,m)-other);};
 ctx.disableValue=(side,slot,move,turns)=>ctx.foresight*ctx.weights.disable*ctx.disableGap(side,slot,move)*futureFactor(turns,ctx.weights);
 // Chance the Pokemon uses the move this turn: the response model's for
 // opponents, one half for our own side.
 ctx.repeatChance=(side,slot,move)=>{const m=id(move);if(side===1&&ctx.pred?.[slot]?.length)return Math.min(1,ctx.pred[slot].reduce((n,r)=>n+(id(r.move)===m&&r.kind!=='switch'?r.weight||0:0),0));return .5;};
 ctx.disableable=m=>disableable(dex,m);
 // Alpha.6.5.9.2 Imprison: per turn, what each foe loses from the moves it
 // shares with the user. A shared status move costs its value, a shared
 // attack the gap to the foe's best unshared option. Opponents weigh each
 // move by the response model, our own side by one half of the largest loss.
 ctx.knownMoves=(side,slot)=>info(side,slot)?.moves||[];
 ctx.sharedLoss=(side,slot,j,move)=>{const x=info(side,slot),f=info(1-side,j);if(!x||!f)return 0;const m=id(move);if(!x.moves.includes(m)||!f.moves.includes(m))return 0;
  const shared=new Set(x.moves.filter(k=>f.moves.includes(k)));
  if(f.status.includes(m))return statusValue(m,f.sc);
  const other=Math.max(0,...[...f.attack].filter(([k])=>!shared.has(k)).map(([,v])=>v),...f.status.filter(k=>!shared.has(k)).map(k=>statusValue(k,f.sc)));
  return Math.max(0,moveValue(f,m)-other);};
 ctx.imprisonPerTurn=(side,slot)=>{let n=0;for(const j of [0,1]){const f=info(1-side,j);if(!f)continue;
  if(side===0&&ctx.pred?.[j]?.length)n+=ctx.pred[j].reduce((s,r)=>s+(r.kind!=='switch'?(r.weight||0)*ctx.sharedLoss(side,slot,j,r.move):0),0);
  else n+=.5*Math.max(0,...f.moves.map(m=>ctx.sharedLoss(side,slot,j,m)));}
  return n;};
 ctx.imprisonValue=(side,slot)=>ctx.foresight*ctx.weights.imprison*ctx.imprisonPerTurn(side,slot)*futureFactor(IMPRISON_TURNS,ctx.weights);
 // This turn: the foes' shared status moves that go after the Imprison (by
 // priority), as the response model expects them, each worth `cancel`.
 ctx.imprisonNowValue=(slot,priority)=>{let n=0;for(const j of [0,1]){if(!ctx.pred?.[j]?.length)continue;
  for(const r of ctx.pred[j]){const m=id(r.move);if(r.kind==='switch'||r.kind==='attack'||!ctx.sharedLoss(0,slot,j,m))continue;const mp=dex.moves.get(m)?.priority||0;if(mp<priority)n+=(r.weight||0)*(roomPriced&&m==='trickroom'?ctx.roomStop:ctx.weights.cancel*statusValue(m,info(1,j)?.sc));}}
  return n;};
 const memo=new Map();
 ctx.encoredEvent=(side,slot,move,original)=>{const k=side+':'+slot+':'+move+':'+(original?.part?.targetLoc??'');
  if(!memo.has(k)){const m=dex.moves.get(move);let ev=null;
   if(m?.exists){const foes=mons[1-side],targeted=['normal','adjacentFoe','any'].includes(m.target),orig=original?.part?.targetLoc;
    const targetLoc=targeted?(orig>0&&isLive(foes[orig-1])?orig:foes.findIndex(isLive)+1||1):null;
    try{ev=eventFor(view,dex,side,slot,{kind:'move',move:m.id,target:m.target,targetLoc},m,c,ctx.last[side][slot],sets);}catch{ev=null;}}
   memo.set(k,ev);}
  const ev=memo.get(k);return ev?{...ev,priority:original?.priority??ev.priority,encored:true}:null;};
 return ctx;
}
// Alpha.6.5.12: per opposing slot, what stopping its Trick Room this turn is
// worth: the response model's chance of the room times the room's stop value.
export function roomStops(pred,stop){return [0,1].map(j=>(pred?.[j]||[]).reduce((n,r)=>n+(id(r.move)==='trickroom'&&r.kind!=='switch'?r.weight||0:0),0)*stop);}
// A plan's Fake Outs that flinch an expected setter, each foe once, as the
// trainer sees them (the priority blockers from Battle Knowledge 9).
export function fakeOutStop(events,view,stops,blockers){
 let add=0;const done=new Set();
 for(const e of events){if(e?.move!=='fakeout'||!e.flinch||e.invalid)continue;const j=(e.part?.targetLoc||0)-1,q=view.activeOpp[j];
  if(j<0||done.has(j)||!stops[j]||!isLive(q)||q.types?.includes('Ghost')||effectiveAbility(q)==='innerfocus'||effectiveItem(q)==='covertcloak')continue;
  if(blockers&&priorityBlock({source:view.activeOwn[e.slot],target:q,targetAlly:isLive(view.activeOpp[1-j])?view.activeOpp[1-j]:null,priority:e.priority,field:view.field,guards:blockers===true}))continue;
  done.add(j);add+=stops[j];}
 return add;
}
// Quick value of a plan's Encore and Taunt, replacing the flat Taunt bonus of
// the individual score: the next turns' value plus, for a move that goes
// first (priority) and a trainer who knows it acts this turn, what it stops
// now. Nothing for a target it cannot affect, as the trainer sees it.
export function disruptionQuick(ctx,events,get,parts,view){
 let add=0;const k=ctx.knowledge;
 events.forEach((e,i)=>{if(!e?.disrupt)return;const x=get(parts[i]).x;add-=x.utility||0;
  if(e.move==='imprison'){if(isImprisoning(view.activeOwn[e.slot]))return;add+=ctx.imprisonValue(0,e.slot)+(k.sameTurn?ctx.imprisonNowValue(e.slot,e.priority||0):0);return;}
  const j=(e.part?.targetLoc||0)-1,q=view.activeOpp[j],p=view.activeOwn[e.slot];if(j<0||!isLive(q))return;
  if(effectiveAbility(p)==='prankster'&&q.types?.includes('Dark')||ctx.regulationRules&&blocksStatus(q,p))return;
  if(k.blockers&&priorityBlock({source:p,target:q,targetAlly:isLive(view.activeOpp[1-j])?view.activeOpp[1-j]:null,priority:e.priority,field:view.field,guards:k.blockers===true}))return;
  if(k.reflect&&(effectiveAbility(q)==='magicbounce'||effectiveItem(q)==='mentalherb'||[q,view.activeOpp[1-j]].some(r=>isLive(r)&&effectiveAbility(r)==='aromaveil')))return;
  const first=k.sameTurn&&e.priority>0;
  if(e.move==='taunt'){if(!canTaunt(q))return;add+=ctx.denialValue(1,j,2)+(first?ctx.denialNow(1,j):0);return;}
  if(e.move==='disable'){const last=ctx.last[1][j];if(!last||!ctx.disableable(last)||isDisabled(q))return;
   add+=ctx.disableValue(1,j,last,disableTurns(false))+(first?ctx.weights.disableNow*ctx.repeatChance(1,j,last)*ctx.moveValue(1,j,last):0);return;}
  const last=ctx.last[1][j];if(!last||!ctx.encoreable(last)||Object.keys(q.volatiles||{}).some(v=>id(v)==='encore'))return;
  add+=ctx.lockValue(1,j,last,2)+(first?ctx.weights.lock*ctx.lockGap(1,j,last):0);});
 return add;
}
export function chooseAlpha62({view,actions,sets,r,profile,dex,est,individual,diagnostics=false,tuning='standard',history={},benchmarkExhaustive=false,benchmarkCaptureDamage=false,damageCorrections=false,legacySpeed=true,priorModel,speedV42=false,speedV43=false,calibration='full',evidenceCache,benchmarkSequenceOptimization=false,benchmarkSequenceMetrics=false,benchmarkSequenceAudit=false,benchmarkOutcomeForecast=false,ladder=null,opponentAction=null,oracleBlend=1,predictionCoverage=false,responseModel=null,counterplay=null,fixedBeam=null,planTiers=false,instinctTurns=null,instinctRoll=null,disruption=false,statusMoves=false,weatherIds=false,roomSwing=false,regulationRules=false,redirection=false,setupPrice=false,comboPlans=false,allyPriority=false,terrainPriority=false}){
 // The Damage Calculation ladder replaces the interim perception width and
 // tells the turn simulator what the trainer recognises.
 const c={...alpha5Config(profile,resolveAlpha6Tuning(tuning)),...(ladder?{damageWidth:ladder.width,perception:{qualitative:ladder.qualitative,survival:ladder.survival,helpingHand:ladder.modifiers.helpingHand}}:{}),...(statusMoves?{statusMoves:true}:{}),...(weatherIds?{weatherIds:true}:{}),...(redirection?{redirection:true}:{}),...(setupPrice?{setupPrice:true}:{}),...(regulationRules?{regulationRules:true}:{})},weights=alpha5Weights(c);
 // Alpha.6.5.6.2: Tactical Coordination decides which pairings the trainer thinks of.
 const plan=planTiers?planTier(profile?.battling?.tacticalCoordination):ALL_PLANS;
 const v44=!legacySpeed&&!speedV42&&!speedV43,executionRefined=v44&&calibration!=='beam',beamRefined=v44&&calibration!=='execution',timings={},started=performance.now(),mark=()=>performance.now();let damageMs=0,damageInvocations=0;
 const sequenceMetrics=benchmarkSequenceMetrics?createSequenceMetrics():null,hitCache=benchmarkSequenceOptimization?new WeakMap():null,sequenceTrace=benchmarkSequenceAudit?[]:null;
 if(diagnostics){const raw=est.damage;est={...est,damage:(...args)=>{const t=mark();try{return raw(...args);}finally{damageMs+=mark()-t;damageInvocations++;}}};}
 if(view.phase==='preview')return preview({view,actions,sets,dex,c,r,diagnostics,profile});
 // Alpha.6.5.13: nothing hits a Tatsugiri in Dondozo's mouth; the turn simulator checks that on its own board.
 const boardDamage=est.damage;if(regulationRules)est=commanderEstimator(est,view);
 // Alpha.6.5.8: never Encore, Taunt or Disable the partner.
 const disrupting=disruptionMoves(disruption),jailed=new Set(disrupting?.has('imprison')?view.activeOpp.filter(q=>isLive(q)&&isImprisoning(q)).flatMap(q=>moveIds(q.sheet?.moves||q.revealedMoves)):[]);
 // Alpha.6.5.9.2: the game hides an Imprisoned move from the request, so leave out moves an Imprisoning foe is known to have.
 // Alpha.6.5.10.1: never put the partner to sleep, poison it or paralyse it.
 let valid=actions.filter(a=>a.parts&&!(disrupting&&a.parts.some(p=>p.kind==='move'&&disrupting.has(id(p.move))&&p.targetLoc<0))&&!(statusMoves&&a.parts.some(p=>p.kind==='move'&&isStatusMove(p.move)&&p.targetLoc<0)));
 // Alpha.6.5.11: every rating knows not to reverse its own room, nor to set a room and end it in the same turn.
 if(roomSwing){const rooms=a=>a.parts.filter(p=>p.kind==='move'&&id(p.move)==='trickroom').length,own=ownRoomUp(view),free=valid.filter(a=>own?!rooms(a):rooms(a)<2);if(free.length)valid=free;}
 if(jailed.size){const free=valid.filter(a=>!a.parts.some(p=>p.kind==='move'&&jailed.has(id(p.move))&&id(p.move)!=='struggle'));if(free.length)valid=free;}if(!valid.length)return {actionId:actions[0].id,metrics:{...est.metrics(),expanded:actions.length,retained:1,responses:0,evaluated:0,scenarios:0}};
 // Speed hypotheses depend on the public view only. Build them first so an
 // estimator that shares one investment vector between Speed and damage can
 // restrict it before any damage request of this decision.
 let t=mark();
 const speedContext=!legacySpeed&&!view.forced?(speedV42?buildV42:buildActionSpeedContext)({dex,view,sets,profile,priorModel,evidenceCache,profileRuntime:diagnostics,optimizeCompletion:v44,optimizeModifiers:benchmarkSequenceOptimization,sequenceMetrics}):null;timings.speedContextMs=mark()-t;
 if(speedContext)est.observeSpeed?.(speedContext);
 est.setPhase?.('preliminary');
 const tier=responseModel==='ladder'?predictionLadder(profile?.battling?.prediction):null,last=observedLastMoves(view,sequenceMetrics),fitted=responseModel?{model:tier?tier.model:responseModel,...(tier?{share:tier.share,maxResponses:tier.maxResponses}:{}),lastActions:lastOpponentActions(view,observedLastMoves(view))}:null,prepared=executionRefined?observedChargePreparations(view,sequenceMetrics):new Map(),memo=new Map(),get=p=>{const k=p.slot+':'+p.id;if(!memo.has(k)){const m=p.kind==='move'?dex.moves.get(p.move):null,e=eventFor(view,dex,0,p.slot,p,m,c,last[0][p.slot],sets);if(executionRefined&&e.kind==='attack'&&isChargingMove(m)){e.charge=true;e.chargePrepared=prepared.get('0:'+p.slot)===e.move;}let x=individual(p,view,est,executionRefined?e:null);if(regulationRules&&e.invalid&&e.move==='firstimpression')x={...x,score:0,targets:[],allyDamage:0};if(regulationRules&&e.kind==='helpinghand'&&isLive(view.activeOwn[1-p.slot])&&blocksStatus(view.activeOwn[1-p.slot],view.activeOwn[p.slot]))x={...x,score:x.score-(x.utility||0),utility:0,blocked:true};memo.set(k,{x,e});}return memo.get(k);};
 // Alpha.6.5.11: price a fresh room once a decision, before any plan is scored.
 // Alpha.6.5.12: also when only the opponent can use Trick Room, and under a room that is up.
 const rooms=roomSet(roomSwing);
 if(rooms&&!view.forced){const threats=p=>legalThreatMoves(dex,p,view.activeOwn,c).map(x=>x.move),ownRoom=view.activeOwn.some(knowsTrickRoom);
  if(!rooms.opposing){if(!roomUp(view)&&ownRoom){const ctx=roomContext(profile);c.room={...ctx,...roomPrice(ctx,{view,dex,est,sets,threats})};}}
  else if(ownRoom||view.activeOpp.some(q=>isLive(q)&&threats(q).some(m=>m.id==='trickroom'))){const ctx=roomContext(profile);c.room={...ctx,opposing:true,...roomValues(ctx,{view,dex,est,sets,threats},{flat:.06*c.speed})};}}
 // Always built: a read can show a setup move that no sheet or threat list names.
 // Its prices are worked out only when a plan or response sets up. (config.setup
 // is the Setup Preference trait.)
 if(setupPrice&&!view.forced)c.setupPrices=setupContext(profile,{view,dex,est,sets,threats:p=>legalThreatMoves(dex,p,view.activeOwn,c).map(x=>x.move),qualitative:ladder?.estimate==='qualitative'});
 if(disrupting&&!view.forced)c.disruption=disruptionSetup(disruptionContext(profile,{terrainPriority:terrainPriority===true||terrainPriority==='seen'&&terrainBlockSeen(view),moves:disrupting,rules:disruptionRules(disruption),regulationRules,roomStop:c.room?.priced?c.room.stop:null}),{view,dex,est,c,last,sets});
 const stalled=(history.stagnant||0)>=c.t.stagnationTurns||(history.repeats||0)>=2;
 const rows=valid.map(a=>{let z=a.parts.map(get);const events=z.map(x=>x.e);
 if(executionRefined)z=z.map(({x,e},i)=>{if(!e.charge)return {x,e};const p=e.megaMon||view.activeOwn[e.slot],partner=events[1-i],weather=weatherActive((e.megaMon&&effectiveAbility(p)!==effectiveAbility(view.activeOwn[e.slot])&&weatherForAbility(p))||view.field.weather,[...view.activeOwn.map((q,j)=>j===e.slot?p:q),...view.activeOpp]),field=view.field,possibleWeather=[partner?.weather,partner?.replacement&&weatherForAbility(partner.replacement),partner?.megaMon&&effectiveAbility(partner.megaMon)!==effectiveAbility(view.activeOwn[partner.slot])&&weatherForAbility(partner.megaMon)].filter(Boolean),timing=moveExecution({move:e.move,charge:true,pokemon:p,prepared:e.chargePrepared,weather,field}),fraction=immediateFraction({move:e.move,charge:true,pokemon:p,prepared:e.chargePrepared,weather,field,possibleWeather}),setup=chargeEffect(p,timing,c.t.setupValue).utility;return {x:preliminaryAttack({individual:x,foes:view.activeOpp,fraction,setup}),e};});
 let cheap=z.reduce((n,x)=>n+x.x.score+(x.e.kind==='support'&&x.e.effect!=null?(x.e.effect-1)*(x.x.utility||0):0)+(c.room&&x.e.kind==='trickroom'?(c.room.up?-c.room.old:c.room.price)-(x.x.utility||0):0),0);
 for(const i of [0,1]){const x=z[i].x,y=z[1-i].x;if(plan.focusFire&&events[1-i].kind==='protect')cheap+=x.allyDamage*.7;if(plan.support&&events[i].kind==='helpinghand'&&!x.blocked&&y.targets.length)cheap+=.2*y.targets.reduce((n,t)=>n+t.damage,0);}
 if(plan.focusFire)for(const i of [0,1]){const d=z[0].x.targets.find(t=>t.i===i),e=z[1].x.targets.find(t=>t.i===i);if(d&&e){const h=monHP(view.activeOpp[i]);cheap-=Math.max(0,d.damage+e.damage-h);if(d.damage<h&&e.damage<h&&d.damage+e.damage>=h)cheap+=.3;}}
 return {a,events,cheap};});
 // Alpha.6.5.14: the quick score's price of a boost replaces the fixed bonus.
 if(c.setupPrices)for(const row of rows)row.events.forEach((e,i)=>{if(e.setup)row.cheap+=c.setupPrices.quick(0,e.slot,e.setup)-(get(row.a.parts[i]).x.utility||0);});
 timings.preliminaryMs=mark()-started-timings.speedContextMs;t=mark();
 // Alpha.6.5.5.1: predict before the beam so the beam's quick score can
 // discount damage on targets likely to Protect or switch out.
 let pred=null;
 if(predictionCoverage){est.setPhase?.('prediction');pred=view.forced?[[],[]]:opponentAction?blendOracle(oracleResponses(view,dex,c,last,sets,opponentAction),oracleBlend<1?predict(view,dex,est,c,last,sets,executionRefined,prepared,fitted):null,oracleBlend):predict(view,dex,est,c,last,sets,executionRefined,prepared,fitted);timings.predictionMs=mark()-t;t=mark();
  const avoided=pred.map(rows=>Math.min(1,rows.reduce((n,r)=>n+(r.kind==='protect'?r.weight*(r.success??1):r.kind==='switch'?.5*r.weight:0),0)));
  if(avoided.some(x=>x>0))for(const row of rows)for(const {x} of row.a.parts.map(get))for(const target of x.targets||[])row.cheap-=avoided[target.i]*(Math.min(monHP(view.activeOpp[target.i]),target.damage)+.4*(target.ko||0));
  timings.predictionMs+=mark()-t;t=mark();}
 // Alpha.6.5.8: Encore and Taunt get their quick value from the predicted responses.
 if(c.disruption&&pred){c.disruption.pred=pred;for(const row of rows)row.cheap+=disruptionQuick(c.disruption,row.events,get,row.a.parts,view);}
 // Alpha.6.5.12: a Fake Out on a foe expected to use Trick Room is worth stopping the room.
 if(c.room?.priced&&pred){const stops=roomStops(pred,c.room.stop);if(stops.some(Boolean)){const blockers=c.disruption?.knowledge?.blockers||false;for(const row of rows)row.cheap+=fakeOutStop(row.events,view,stops,blockers);}}
 // Alpha.6.5.6.2: on a first-instinct turn the trainer plays the plan with the best quick score without thinking the turn through.
 // Alpha.6.5.15.1 (allyPriority): between plans that score the same, the one
 // with fewer attacks aimed at the partner wins (ids sort 'move 1 -2' first).
 const partnerAttacks=a=>(a.parts||[]).filter(p=>p.kind==='move'&&p.targetLoc<0&&dex.moves.get(p.move)?.category!=='Status').length;
 const chance=instinctTurns===true?instinctChance(profile?.battling?.tacticalCoordination):Number.isFinite(instinctTurns)?instinctTurns:0;
 const instinct=chance>0&&!view.forced&&!benchmarkExhaustive&&Number.isFinite(instinctRoll)&&instinctRoll<chance;
 const beam=instinct?[rows.reduce((b,x)=>x.cheap>b.cheap||x.cheap===b.cheap&&(allyPriority&&partnerAttacks(x.a)!==partnerAttacks(b.a)?partnerAttacks(x.a)<partnerAttacks(b.a):x.a.id<b.a.id)?x:b)]:(legacySpeed||speedV42?selectBeam:beamRefined?selectRefinedBeam:selectCalibratedBeam)(rows,benchmarkExhaustive?rows.length:Math.min(fixedBeam??c.beam,rows.length),plan.roles,comboPlans&&plan.combos);timings.beamMs=mark()-t;t=mark();
 if(!pred){est.setPhase?.('prediction');pred=view.forced?[[],[]]:opponentAction?blendOracle(oracleResponses(view,dex,c,last,sets,opponentAction),oracleBlend<1?predict(view,dex,est,c,last,sets,executionRefined,prepared,fitted):null,oracleBlend):predict(view,dex,est,c,last,sets,executionRefined,prepared,fitted);timings.predictionMs=mark()-t;t=mark();}
 if(c.disruption)c.disruption.pred=pred;
 est.setPhase?.('setup');t=mark();
 // Coverage target rises with Prediction: the share of the response model's
 // probability the turn simulator must see (Alpha.6.5.5.1).
 const coverage=predictionCoverage&&speedContext&&!speedV42?{target:c.t.coverageFloor+(c.t.coverageCeiling-c.t.coverageFloor)*clamp01((c.prediction-c.t.skillFloor)/Math.max(1e-9,1-c.t.skillFloor)),budget:c.t.coverageScenarioCap}:null;
 const scenarios=view.forced?[{events:[],weight:1,variant:0,tieOrder:0,pair:0}]:speedContext?(speedV42?scenariosV42:actionSpeedScenarios)(pred,c,speedContext,{coverage}):jointScenarios(pred,c,view.sheetMode==='full');timings.scenarioMs=mark()-t;t=mark();
 const enrich=p=>opponentSequenceStats(dex,p,sets);
 const reserves=[reserveCandidates(view,0),reserveCandidates(view,1).map(enrich)],board=[view.activeOwn,view.activeOpp.map(enrich)],trickRoom=!!(view.field.conditions['Trick Room']||view.field.conditions.TrickRoom);
 const moveCache=benchmarkSequenceOptimization?new Map():null;
 const damage=(p,q,e,targetSide,context)=>{
  let m=moveCache?.get(e.move);if(m){if(sequenceMetrics)sequenceMetrics.moveCacheHits++;}
  else{m=dex.moves.get(e.move);moveCache?.set(e.move,m);if(sequenceMetrics)sequenceMetrics.moveLookups++;}
  return boardDamage(p,q,m,e.side===1,targetSide===e.side,context);
 };
 timings.boardMs=mark()-t;t=mark();
 est.setPhase?.('sequential');
 // Counterplay weight: from Tactical Coordination (counterplay: true) or fixed (benchmark sweeps).
 const beta=view.forced?0:counterplay===true?c.counterplay:Number.isFinite(counterplay)?counterplay:0;
 const scored=beam.map(({a,events,cheap})=>{
  const avg={damage:0,ko:0,incoming:0,lost:0,friendlyFire:0,support:0,position:0,resource:0,progress:0,productiveSupport:0,ineffective:0},samples=[];let future=0,variance=0;const tiePairs=new Map();
  const forecast=benchmarkOutcomeForecast?[]:null;
  const runs=scenarios.map(s=>{const result=simulateSequence({board,events:[...events,...s.events],damage,speed:(p,side,e,context,active)=>speedContext?speedContext.speed(s.hypothesis,p,side,e,context,active):speedEstimate(dex,p,side,sets,s.variant,context,context.sideConditions[side]),actionSpeed:!!speedContext,damageCorrections,executionRefined,optimizeSequence:benchmarkSequenceOptimization,sequenceMetrics,hitCache,ignoreRoom:!!speedContext&&speedContext.config.rating<5,config:c,trickRoom,history,tieOrder:s.tieOrder,field:view.field,sideConditions:[view.ownSideConditions,view.opponent.sideConditions],forced:view.forced,reserves,effectiveness:(t,p)=>typeMult(dex,t,p)});return {s,result,pot:c.lookahead&&!view.forced?potential(result.remaining,dex):0};});
  // Alpha.6.5.6.1: Tactical Coordination re-weights the opponent responses this plan was simulated against.
  const used=beta>0?counterplayWeights(runs,x=>linearValue(x.result.features,x.pot,weights,c),beta):runs.map(x=>x.s.weight);
  runs.forEach(({s,result,pot},j)=>{const w=used.at(j);for(const k of Object.keys(avg))avg[k]+=w*result.features[k];
   if(sequenceTrace)sequenceTrace.push({actionId:a.id,weight:w,execution:result.execution,features:result.features});
   if(forecast)forecast.push(forecastScenario(s,result,board,w));
   if(c.lookahead&&!view.forced)future+=w*pot;
   const local=result.features.damage+result.features.ko-result.features.incoming-result.features.lost;variance+=w*local*local;if(s.variant===0){const pair=tiePairs.get(s.pair)||[];pair.push({local,weight:w});tiePairs.set(s.pair,pair);}
   if(diagnostics)samples.push({weight:w,modelWeight:s.weight,variant:s.variant,tieOrder:s.tieOrder,...(s.hypothesis?{speedHypothesis:{opponents:s.hypothesis.pair,orientation:s.hypothesis.orientation,neutral:s.hypothesis.neutral,completion:s.hypothesis.completion?[...s.hypothesis.completion].map(([id,c])=>({id,sp:c.sp,nature:c.nature})):undefined}}:{}),events:s.events.map(e=>({slot:e.slot,move:e.move,kind:e.kind,targetLoc:e.part?.targetLoc})),execution:result.execution,features:result.features,field:result.field})});
  const mean=avg.damage+avg.ko-avg.incoming-avg.lost,downside=Math.sqrt(Math.max(0,variance-mean*mean)),repeat=events.filter(e=>e.kind==='switch'||e.kind==='protect'||e.kind==='heal').length+avg.ineffective;
  const tieRisk=speedContext?0:[...tiePairs.values()].reduce((n,x)=>n+(x.length===2?Math.abs(x[0].local-x[1].local)*(x[0].weight+x[1].weight)/2:0),0);
  const components={tieRisk:-.18*(1-c.risk)*tieRisk,damage:avg.damage*weights.damage,knockouts:avg.ko*weights.ko,incoming:-avg.incoming*weights.incoming,lost:-avg.lost*weights.ko*.85,friendlyFire:-avg.friendlyFire*weights.friendlyFire,support:avg.support*weights.support,position:avg.position*weights.position,resource:-avg.resource*weights.resource,progress:avg.progress*weights.progress,uncertainty:-.06*(1-c.risk)*downside,stagnation:!view.forced&&stalled?-c.t.stagnationPenalty*repeat*Math.max(0,1-clamp01(avg.progress*2+avg.productiveSupport*.5)):0,followup:future*c.t.lookaheadWeight};
  const score=Object.values(components).reduce((n,x)=>n+x,0),noise=(r()*2-1)*c.noise;
  return {actionId:a.id,label:a.label,score,noise,finalScore:score+noise,components,features:avg,cheap,...(allyPriority?{aimed:partnerAttacks(a)}:{}),...(diagnostics?{samples}:{}),...(forecast?{forecast}:{})};
 }).sort((a,b)=>b.finalScore-a.finalScore||(a.aimed||0)-(b.aimed||0)||a.actionId.localeCompare(b.actionId));
 timings.sequentialMs=mark()-t;if(sequenceMetrics)sequenceMetrics.sequentialMs=timings.sequentialMs;est.setPhase?.('complete');
 const best=scored[0],rawBest=[...scored].sort((a,b)=>b.score-a.score||a.actionId.localeCompare(b.actionId))[0];
 return {actionId:best.actionId,...(benchmarkOutcomeForecast?{forecast:{actionId:best.actionId,scenarios:best.forecast,predictions:pred.map(rows=>rows.map(e=>({kind:e.kind,move:e.move,targetLoc:e.part?.targetLoc,replacement:e.replacement?.name,source:e.source,weight:e.weight})))}}:{}),...(sequenceTrace?{sequenceAudit:{beam:beam.map(x=>x.a.id),scores:scored.map(x=>({actionId:x.actionId,score:x.score,finalScore:x.finalScore,features:x.features,components:x.components})),trace:sequenceTrace,speed:{recognized:speedContext?.recognized||[],contradictions:speedContext?.contradictions||[],fallbacks:[...(speedContext?.fallbacks||[])].sort()}}}:{}),metrics:{...est.metrics(),...(sequenceMetrics?{sequence:sequenceMetrics}:{}),expanded:actions.length,retained:beam.length,responses:pred.reduce((n,x)=>n+x.length,0),evaluated:beam.length,scenarios:beam.length*scenarios.length,noiseChanged:Number(best.actionId!==rawBest.actionId),stalled:Number(stalled),instinct:Number(instinct)},...(diagnostics?{profile,config:c,weights,runtime:{...timings,damageMs,damageInvocations,subtotalMs:mark()-started,speed:speedContext?.runtime},predictions:pred,actionSpeed:speedContext?{revision:speedContext.revision,config:speedContext.config,comparisons:speedContext.comparisons,recognized:speedContext.recognized,contradictions:speedContext.contradictions,applicationErrors:speedContext.applicationErrors,fallbacks:[...speedContext.fallbacks],constructionMs:speedContext.constructionMs,hypothesisMs:speedContext.hypothesisMs,compression:speedContext.compression,scenarioCount:scenarios.length}:null,speedEstimates:board.map((mons,side)=>mons.map(p=>p?[-1,0,1].map(v=>speedEstimate(dex,p,side,sets,v,view.field,side===0?view.ownSideConditions:view.opponent.sideConditions)):null)),history:{stagnant:history.stagnant,repeats:history.repeats},calculatorFailures:est.failures||[],deterministicBest:rawBest.actionId,beamActionIds:beam.map(x=>x.a.id),candidates:benchmarkExhaustive?scored:scored.slice(0,12),...(benchmarkCaptureDamage?{damageSamples:est.damageSamples||[]}: {})}:{})};
}
