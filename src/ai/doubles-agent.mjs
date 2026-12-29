import {moveExecution,chargeEffect,weatherActive} from './doubles-move-execution.mjs';
import {chooseOpponentAwarePreview} from './opponent-aware-preview.mjs';
import {blunderChance} from './preview-blunders.mjs';
import {chooseOwnPreview} from './own-team-preview.mjs';
import {chooseChampTeamsStatic} from './champteams/adapter.mjs';
import {chooseAlpha62} from './doubles-alpha62-agent.mjs';
import {createPosteriorEstimator} from './doubles-build-posterior.mjs';
import {dcLadder,clampDC,CRIT_DC} from './doubles-dc-ladder.mjs';
import {critEstimator} from './doubles-crit.mjs';
import {battleKnowledgeRating} from './battler-profile.mjs';
import {resolveAlpha6Tuning,damageWidthScale} from './doubles-tuning.mjs';
import {qualitativeEstimator,primitiveEstimator,perceiveEstimator} from './doubles-dc-estimators.mjs';
import {stage} from './doubles-effectiveness.mjs';
import {correctedDamage} from './damage-distribution.mjs';
import {calculate,Generations,Pokemon,Move,Field} from '@smogon/calc';
import {chooseAlpha6} from './baselines/doubles-alpha6-agent.mjs';
import {effectiveItem,effectiveAbility,inferredSpread,championsStats,megaForm,weatherForAbility} from './doubles-knowledge.mjs';
import {chooseAlpha5} from './baselines/doubles-alpha5-agent.mjs';
import {chooseAttributeDoubles} from './baselines/doubles-attributes-agent.mjs';
import {doublesPolicy,acceptsBenchmarkEstimator} from './doubles-policies.mjs';
import {championsDex} from '../teams/champions-engine.mjs';
import {fixedDamageEstimator} from './doubles-fixed-damage.mjs';
const gen=Generations.get(0);
// The regulation of the decision being made. chooseDoubles sets it for its own
// (synchronous) call, so battles of different regulations can share a thread.
let dex=championsDex;
const ID=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const alive=p=>p&&!p.fainted&&(p.hp??100)>0;
const hp=p=>(p?.hp??100)/100;
const weather={RainDance:'Rain',SunnyDay:'Sun',Sandstorm:'Sand',Snow:'Snow'};
// Battle logs name snow 'Snowscape'; the corrected calculator reads it as snow.
const modernWeather={...weather,Snowscape:'Snow'};
const terrain={'Electric Terrain':'Electric','Grassy Terrain':'Grassy','Misty Terrain':'Misty','Psychic Terrain':'Psychic'};
const support={tailwind:.28,trickroom:.22,followme:.14,ragepowder:.14,helpinghand:.12,fakeout:.13,protect:.08,detect:.08,wideguard:.12,quickguard:.08,willowisp:.17,thunderwave:.17,taunt:.12,swordsdance:.20,dragondance:.22,nastyplot:.20,calmmind:.18,partingshot:.17};
const flat=d=>typeof d==='number'?[d]:Array.isArray(d)?typeof d[0]==='number'?d:d.flatMap(flat):[0];
function mon(p,sets,foe=false){
 const species=dex.species.get(p.species),set=foe?{}:sets.find(s=>ID(s.name||s.species)===ID(p.name)||ID(s.species)===ID(p.species))||{};
 const physical=species.baseStats.atk>=species.baseStats.spa;
 const evs=foe?{hp:2,[physical?'atk':'spa']:32,spe:32}:set.evs||{};
 return new Pokemon(gen,p.species,{level:50,evs,nature:set.nature||(physical?'Jolly':'Timid'),ability:dex.abilities.get(p.ability||p.revealedAbility||set.ability||species.abilities[0]).name,item:p.itemRemoved?'':dex.items.get(foe?p.revealedItem||'':p.item||'').name||'',boosts:p.boosts||{},status:p.status==='fnt'?'':p.status||'',curHP:Math.max(1,Math.round((species.baseStats.hp+75+(evs.hp||0))*hp(p))),overrides:{baseStats:species.baseStats,types:p.types||species.types}});
}
// The pinned Gen 0 calculator predates some item mechanics. Historical
// likelihood may opt into a narrowly scoped Assault Vest compatibility path.
// Determine native support independently of any observed HP or hidden build.
let avMode;
function vestDefenseClone(p){
 const clone=p.clone.bind(p);
 p.clone=()=>{const q=clone(),value=Math.floor(q.rawStats.spd*3/2);
  q.item=undefined;q.rawStats.spd=value;q.stats.spd=value;q.boosts.spd=0;return q;};
}
export function historicalAssaultVestMode(){
 if(avMode)return avMode;
 const pokemon=(species,extra={})=>{const s=dex.species.get(species);return new Pokemon(gen,species,{level:50,nature:'Serious',ability:'Pressure',overrides:{baseStats:s.baseStats,types:s.types},...extra});};
 const a=pokemon('Gardevoir',{evs:{spa:32},nature:'Modest'}),matches=[];
 for(const n of [0,17,32]){
  const opts={evs:{hp:2,spd:n},nature:'Calm'},plain=pokemon('Gastrodon',opts),native=pokemon('Gastrodon',{...opts,item:'Assault Vest'}),patched=pokemon('Gastrodon',opts);
  vestDefenseClone(patched);
  const rolls=b=>JSON.stringify(calculate(gen,a,b,new Move(gen,'Psychic'),new Field({gameType:'Doubles'})).damage);
  const p=rolls(plain),v=rolls(native),c=rolls(patched);
  if(p===c)continue;
  matches.push(v===c?'native':v===p?'compatibility':'unsupported');
 }
 avMode=matches.length>=2&&matches.every(x=>x===matches[0])?matches[0]:'unsupported';
 return avMode;
}
// Historical Fairy Aura capability probe. Compare complete roll arrays
// to the simulator's fixed-point base-power modifier, not final damage.
export function fairyAuraPower(bp,helpingHand=false){
 const modifier=helpingHand?8172:5448;
 return Math.max(1,Math.floor((bp*modifier+2047)/4096));
}
let auraMode;
export function historicalFairyAuraMode(){
 if(auraMode)return auraMode;
 const pokemon=(species,ability,evs)=>{const s=dex.species.get(species);return new Pokemon(gen,species,{level:50,nature:'Serious',ability,evs,overrides:{baseStats:s.baseStats,types:s.types}});};
 const results=[];
 for(const name of ['Moonblast','Dazzling Gleam','Play Rough']){
  const m=dex.moves.get(name),make=(aa,bb,bp,fieldAura)=>calculate(gen,pokemon('Gardevoir',aa,{spa:32,atk:32}),pokemon('Gastrodon',bb,{hp:32,spd:12,def:12}),new Move(gen,name,{overrides:{basePower:bp}}),new Field({gameType:'Doubles',isFairyAura:fieldAura})).damage;
  const raw=JSON.stringify(make('Pressure','Pressure',m.basePower,false)),expected=JSON.stringify(make('Pressure','Pressure',fairyAuraPower(m.basePower),false));
  if(raw===expected)continue;
  const field=JSON.stringify(make('Pressure','Pressure',m.basePower,true)),attacker=JSON.stringify(make('Fairy Aura','Pressure',m.basePower,false)),defender=JSON.stringify(make('Pressure','Fairy Aura',m.basePower,false)),both=JSON.stringify(make('Fairy Aura','Fairy Aura',m.basePower,true));
  results.push(field===expected&&attacker===expected&&defender===expected&&both===expected?'native':field===raw&&attacker===expected&&defender===expected&&both===expected?'participant':field===raw&&attacker===raw&&defender===raw&&both===raw?'compatibility':'unsupported');
 }
 auraMode=results.length>=2&&results.every(x=>x===results[0])?results[0]:'unsupported';
 return auraMode;
}
const activeDex=()=>dex;
// Offline audit uses the exact production estimator, not a duplicate formula.
export function estimator(view,sets,enhanced=false,captureDamage=false,legacyDamage=false,{pipeline=false,historicalAssaultVest=false,historicalFairyAura=false,perception=null,regulation=false,allyPriority=false}={}){
 const dex=activeDex(); // kept: callers may use the estimator after the decision
 const dynamic=enhanced>=2,corrected=enhanced===3,modern=corrected&&!legacyDamage,failures=[];
 // Damage Calculation ladder (doubles-dc-ladder.mjs): a lower-DC trainer
 // leaves out modifiers they do not recognise. null recognises everything.
 const sees=k=>!perception||perception[k]!==false,perceiveContext=c=>perception?{...c,...(sees('spread')?{}:{spreadTargets:1}),...(sees('helpingHand')?{}:{helpingHand:0})}:c;
 // Resolve exactly the inputs consumed by the calculator. The compact key
 // omits observation history, inferred-stat metadata and cosmetic identity.
 const monInput=(p,foe)=>perceived(rawMonInput(p,foe));
 const perceived=x=>perception?{...x,...(sees('items')?{}:{item:''}),...(sees('abilities')?{}:{ability:'No Ability'}),...(sees('stages')?{}:{boosts:{}}),...(sees('burn')||x.status!=='brn'?{}:{status:''})}:x;
 const rawMonInput=(p,foe)=>{const species=dex.species.get(p.species),own=!foe&&sets.find(s=>ID(s.name||s.species)===ID(p.name)||ID(s.species)===ID(p.species)||ID(s.species)===ID(species.baseSpecies)),inf=own?{sp:own.evs,nature:own.nature}:inferredSpread(dex,p,sets),stats=championsStats(dex,p.species,inf.sp,inf.nature);return {level:50,evs:inf.sp,nature:inf.nature||'Serious',ability:dex.abilities.get(effectiveAbility(p)||species.abilities[0]).name,item:dex.items.get(effectiveItem(p)).name||'',boosts:corrected?Object.fromEntries(Object.entries(p.boosts||{}).map(([k,v])=>[k,stage(v)])):p.boosts||{},status:p.status==='fnt'?'':p.status||'',curHP:Math.max(1,Math.min(stats.hp,Math.round(stats.hp*hp(p)))),overrides:{baseStats:species.baseStats,types:p.types||species.types,...(regulation?{weightkg:species.weightkg}:{})}};};
 const makeMon=(p,foe,input)=>dynamic?new Pokemon(gen,p.species,input||monInput(p,foe)):mon(p,sets,foe);
 const fieldInput=(foe,ally,context,noPsychic=false)=>{const defSide=dynamic?(context.sideConditions?.[(foe?1:0)^(ally?0:1)]||(foe!==ally?view.ownSideConditions:view.opponent.sideConditions)):(foe?view.ownSideConditions:view.opponent.sideConditions),field=dynamic?context:view.field;return {gameType:'Doubles',...(historicalFairyAura&&context.fairyAura?{isFairyAura:historicalFairyAuraMode()==='native'}:{}),weather:sees('weather')?(modern?modernWeather:weather)[field.weather]:undefined,terrain:sees('weather')?terrain[Object.keys(field.conditions||{}).find(k=>terrain[k]&&!(noPsychic&&k==='Psychic Terrain'))]:undefined,attackerSide:modern?{isHelpingHand:sees('helpingHand')&&context.helpingHand===1}:{},defenderSide:sees('screens')?{isReflect:!!defSide?.Reflect,isLightScreen:!!defSide?.['Light Screen'],...(modern?{isAuroraVeil:!!defSide?.['Aurora Veil']}: {})}:{isReflect:false,isLightScreen:false}}};
 const withSpreadContext=(m,foe,context)=>{if(modern&&['allAdjacent','allAdjacentFoes'].includes(m.target)&&context.spreadTargets==null&&view.activeOwn&&view.activeOpp){const enemies=foe?view.activeOwn:view.activeOpp,friends=foe?view.activeOpp:view.activeOwn;return {...context,spreadTargets:enemies.filter(alive).length+(m.target==='allAdjacent'?Math.max(0,friends.filter(alive).length-1):0)};}return context;};
 const ordered=x=>Object.entries(x||{}).sort(([a],[b])=>a<b?-1:a>b?1:0);
 const suppression=(p,context)=>({embargo:Object.entries(p.volatiles||{}).some(([k,v])=>ID(k)==='embargo'&&!!v),magicRoom:Object.entries(context.conditions||{}).some(([k,v])=>ID(k)==='magicroom'&&!!v)});
 const signature=(p,x)=>[p.species,x.level,ordered(x.evs),x.nature,x.ability,x.item,ordered(x.boosts),x.status,x.curHP,x.overrides.types];
 const compact=(p,q,m,foe,ally,context,ai,bi,fi)=>JSON.stringify([signature(p,ai),signature(q,bi),m.id,m.basePower,m.type,m.category,m.target,m.priority,m.accuracy,m.multihit,m.multiaccuracy,ordered(m.flags),m.drain,m.recoil,fi,context.spreadTargets,context.helpingHand===1,...(context.crit?['crit']:[]),...(historicalFairyAura?[!!context.fairyAura]:[]),suppression(p,context),hp(q)]);
 // Mixture callers also retain exact public attacker HP, since a rounded HP
 // for the baseline spread need not equal a projected spread's rounded HP.
 const mechanicalKey=(p,q,m,foe=false,ally=false,context=view.field)=>{try{context=perceiveContext(withSpreadContext(m,foe,context));return compact(p,q,m,foe,ally,context,monInput(p,foe),monInput(q,enhanced?(foe?ally:!ally):!foe&&!ally),fieldInput(foe,ally,context));}catch{return null;}};

 const cache=new Map(),damageSamples=[];let calls=0,fallbacks=0,hits=0,calcInvocations=0,keyBytes=0,keyRequests=0;
 function damage(p,q,m,foe=false,ally=false,context=view.field){
 context=withSpreadContext(m,foe,context);
context=perceiveContext(context);
 if(!alive(p)||!alive(q)||m.category==='Status')return {damage:0,ko:0};
 // Alpha.6.5.15.1 (allyPriority): Psychic Terrain does not stop a priority
 // move aimed at the partner; @smogon/calc 0.12 blocks it whatever the target.
 const noPsychic=allyPriority&&ally&&m.priority>0;
 let ai,bi,fi;const compactEnabled=pipeline&&modern;
 let key;try{if(compactEnabled)key=compact(p,q,m,foe,ally,context,ai=monInput(p,foe),bi=monInput(q,foe?ally:!ally),fi=fieldInput(foe,ally,context,noPsychic));}catch{ai=bi=fi=undefined;}key??=JSON.stringify([p,q,m.id,foe,ally,...(dynamic?[context]:[])]);keyBytes+=key.length;keyRequests++;if(cache.has(key)){hits++;return cache.get(key);}
 calls++;
 let d;try{
 const a=makeMon(p,foe,ai),b=makeMon(q,enhanced?(foe?ally:!ally):!foe&&!ally,bi),f=new Field(fi||fieldInput(foe,ally,context,noPsychic));
 if(modern){
 if(historicalAssaultVest&&ID(effectiveItem(q))==='assaultvest'){
  const mode=historicalAssaultVestMode();if(mode==='unsupported')throw Error('Unverified pinned Assault Vest modifier');
  if(mode==='compatibility')vestDefenseClone(b);
 }
 let calcMove=m,calcContext=context;
 if(historicalFairyAura&&context.fairyAura&&m.type==='Fairy'){
  const mode=historicalFairyAuraMode();
  if(mode==='unsupported')throw Error('Unverified pinned Fairy Aura modifier');
  if(mode==='compatibility'||mode==='participant'&&![a.ability,b.ability].includes('Fairy Aura')){
   // Caller certifies that no other base-power modifiers need chaining
   // except Helping Hand (5448 * 6144 / 4096 = 8172 exactly).
   calcMove={...m,basePower:fairyAuraPower(m.basePower,context.helpingHand===1)};
   calcContext={...context,helpingHand:0};f.attackerSide.isHelpingHand=false;
  }
 }
 const {rows,accuracy}=correctedDamage({gen,calculate:(...args)=>{calcInvocations++;return calculate(...args);},Move,a,b,m:calcMove,field:f,context:calcContext,pipeline:compactEnabled,itemSuppression:suppression(p,context),...(regulation?{regulation:{dex,vest:!historicalAssaultVest}}:{})});
 const maxHP=b.maxHP(),rolls=rows.map(x=>x.damage/maxHP),weights=rows.map(x=>x.weight),total=weights.reduce((n,x)=>n+x,0);
 d={damage:rows.reduce((s,x)=>s+x.damage/maxHP*x.weight,0)/total*accuracy,ko:rows.reduce((s,x)=>s+(x.damage/maxHP>=hp(q)?x.weight:0),0)/total*accuracy,rolls,weights,accuracy,maxHP,helpingHandApplied:context.helpingHand===1};
 }else{
 calcInvocations++;const result=calculate(gen,a,b,new Move(gen,m.name,{overrides:{basePower:m.basePower,type:m.type,category:m.category}}),f),rolls=flat(result.damage),acc=typeof m.accuracy==='number'?m.accuracy/100:1;
 if(!rolls.length||rolls.some(x=>!Number.isFinite(x)))throw Error('Invalid damage rolls');
 d={damage:rolls.reduce((s,x)=>s+x/b.maxHP(),0)/rolls.length*acc,ko:rolls.filter(x=>x/b.maxHP()>=hp(q)).length/rolls.length*acc,...(enhanced?{rolls:rolls.map(x=>x/b.maxHP()),accuracy:acc}:{})};
 }
 }catch(error){fallbacks++;if(corrected&&failures.length<8)failures.push({message:String(error?.message||error),move:m.id,attacker:p,defender:q,field:context});const mult=(q.types||dex.species.get(q.species).types).reduce((s,t)=>s*(dex.getImmunity(m.type,t)?2**dex.getEffectiveness(m.type,t):0),1);d={damage:(m.basePower||0)/250*mult,ko:0};}
 if(captureDamage&&damageSamples.length<32&&Array.isArray(d.rolls))damageSamples.push({attacker:p.species,defender:q.species,move:m.id,remaining:hp(q),damage:d});
 cache.set(key,d);return d;
 }return {damage,metrics:()=>({calls,fallbacks,hits,calcInvocations,keyBytes,keyRequests,...(historicalAssaultVest?{assaultVestMode:historicalAssaultVestMode()}: {}),...(historicalFairyAura?{fairyAuraMode:historicalFairyAuraMode()}: {})}),failures,damageSamples,...(pipeline&&modern?{mechanicalKey}:{})};
}
const isProtect=p=>['protect','detect','spikyshield','kingsshield','banefulbunker'].includes(ID(p?.move));
function individual(a,view,est,sets=null,execution=null){
 if(a.kind==='pass')return {score:0,targets:[],allyDamage:0};
 const p=view.activeOwn[a.slot],foes=view.activeOpp;
 if(a.kind==='switch'){const next=view.own[a.teamSlot];if(!next)return {score:-2,targets:[],allyDamage:0};const threats=foes.filter(alive).flatMap(q=>(q.revealedMoves||[]).map(n=>est.damage(q,next,dex.moves.get(n),true).damage));return {score:.05+.18*hp(next)-Math.max(0,...threats)*.65,targets:[],allyDamage:0};}
 if(!p)return {score:-2,targets:[],allyDamage:0};
 const m=dex.moves.get(a.move);let attacker=sets&&a.mega?(megaForm(dex,p,a,sets)||p):a.mega&&typeof a.megaSpecies==='string'?{...p,species:a.megaSpecies,types:dex.species.get(a.megaSpecies).types,ability:dex.species.get(a.megaSpecies).abilities?.[0]}:p;
 const context=sets&&a.mega?{...view.field,weather:weatherForAbility(attacker)||view.field.weather}:view.field;
 if(execution?.charge){const timing=moveExecution({move:m.id,charge:true,pokemon:attacker,prepared:execution.chargePrepared,weather:weatherActive(context.weather,[...view.activeOwn.map((p,i)=>i===a.slot?attacker:p),...view.activeOpp]),field:context});attacker=chargeEffect(attacker,timing).pokemon;}
 let targets=[],allyDamage=0;
 if(m.category!=='Status'){
 const indices=['allAdjacentFoes','allAdjacent','all'].includes(a.target)?[0,1]:a.targetLoc>0?[a.targetLoc-1]:[];
 targets=indices.filter(i=>alive(foes[i])).map(i=>({i,...est.damage(attacker,foes[i],m,false,false,context)}));
 if(a.targetLoc<0||['allAdjacent','all'].includes(a.target)){const ally=view.activeOwn[1-a.slot];if(alive(ally))allyDamage=est.damage(attacker,ally,m,false,true,context).damage;}
 }
 let util=support[m.id]||0;
 if(m.id==='partingshot'){const q=a.targetLoc>0?foes[a.targetLoc-1]:view.activeOwn[-a.targetLoc-1];if(!alive(q)||a.targetLoc<0||((q.boosts?.atk||0)<=-6&&(q.boosts?.spa||0)<=-6))util=0;}
 if(m.id==='tailwind'&&view.ownSideConditions.Tailwind)util=0;
 if(m.id==='trickroom'&&view.field.conditions['Trick Room'])util=-.15;
 if(m.id==='fakeout'&&p.lastMove)util=-.3;
 if(m.heal)util=Math.min(1-hp(p),m.heal[0]/m.heal[1])*.5;
 if(a.mega)util+=.04;
 return {score:targets.reduce((s,t)=>s+Math.min(hp(foes[t.i]),t.damage)+.4*t.ko,0)+util-allyDamage*.7,targets,allyDamage,utility:util};
}
// Build-posterior estimator for the current attributes AI. Any failure while
// preparing evidence falls back to the corrected point-build estimator, so a
// decision is never lost to inference.
function posteriorEstimator({view,sets,priorModel,buildPosterior,ladder=null,estimator}){
 try{return createPosteriorEstimator({estimator,dex,view,sets,priorModel,tracker:buildPosterior,ladder});}
 catch(error){const est=estimator(view,sets,3,false,false,{perception:ladder?.modifiers||null});return {...est,metrics:()=>({...est.metrics(),posterior:{error:String(error?.message||error)}})};}
}
// Damage Calculation ladder (doubles-dc-ladder.mjs): the estimator a trainer
// at this DC uses. Every tier below 16 also sees its fitted widening.
// From DC 16 the estimate also carries the chance of a critical hit.
function ladderEstimator({ladder,view,sets,priorModel,buildPosterior,estimator}){
 if(ladder.estimate==='qualitative')return qualitativeEstimator({dex,ladder});
 if(ladder.estimate==='primitive')return primitiveEstimator({dex,ladder});
 if(ladder.estimate==='role')return perceiveEstimator(estimator(view,sets,3,false,false,{perception:ladder.modifiers}),ladder.width);
 const est=posteriorEstimator({view,sets,priorModel,buildPosterior,ladder,estimator});
 return perceiveEstimator(ladder.crit?critEstimator(est,{modifiers:ladder.modifiers,view}):est,ladder.width);
}
export function chooseDoubles({dex:regulationDex=championsDex,...options}){
 const previous=dex;dex=regulationDex;
 try{return decide(options);}finally{dex=previous;}
}
function decide({view,actions,sets,r,policy='tactical',profile,diagnostics=false,tuning,history,benchmarkExhaustive=false,benchmarkCaptureDamage=false,benchmarkLegacyDamage=false,priorModel,evidenceCache,buildPosterior,benchmarkEstimatorFactory,benchmarkSequenceOptimization=false,benchmarkSequenceMetrics=false,benchmarkSequenceAudit=false,benchmarkOutcomeForecast=false,benchmarkOpponentAction=null,readAction=null,instinctRoll=null,previewBlunderR=null}){
 if(!actions.length)throw Error('No joint actions');
 // Policy behaviour comes from the registry in doubles-policies.mjs, never from inline name lists.
 const spec=doublesPolicy(policy);
 if(spec.agent==='champteams'&&view.phase!=='preview')return chooseChampTeamsStatic({view,actions,sets,dex,diagnostics});
 if(view.phase==='preview'&&spec.preview==='opponent-aware'){
  // Lineup blunders (Alpha.6.5.7.1) need the session's blunder stream; without it a trainer never blunders.
  const b=spec.options.previewBlunders,chance=b===true?blunderChance(profile?.battling?.teamSelection):Number.isFinite(b)?b:0;
  return chooseOpponentAwarePreview({view,actions,sets,dex,r,profile,diagnostics,...(chance>0&&previewBlunderR?{blunder:{chance,r:previewBlunderR}}:{})});
 }
 if(view.phase==='preview'&&spec.preview==='own-team')return chooseOwnPreview({actions,sets,dex,r,profile,diagnostics});
 if(spec.agent==='alpha62'){
  // The primary policy estimates hidden builds from a posterior (options.buildPosterior);
  // the point-build baseline shares its corrected calculator. Older baselines keep the
  // legacy damage estimator (options.legacyDamage).
  // The primary policy follows the Damage Calculation ladder (options.damageLadder);
  // Battle Knowledge sets which battle mechanics it knows.
  const o=spec.options,corrected=!o.legacyDamage&&!benchmarkLegacyDamage,ladder=o.damageLadder&&corrected&&view.phase!=='preview'?dcLadder(profile?.battling?.damageCalculation,{bk:battleKnowledgeRating(profile?.battling),widthScale:damageWidthScale(resolveAlpha6Tuning(tuning))}):null;
  // Critical hits (Alpha.6.5.4.4.2): the ladder adds them from DC 16; the other
  // corrected policies use the same threshold on their profile's DC.
  // Alpha.6.5.13: what the calculator lacks for the newer regulations (doubles-regulation-mechanics.mjs).
  const damageEstimator=o.regulationRules||o.allyPriority?(v,s,e,c,l,x={})=>estimator(v,s,e,c,l,{...x,...(o.regulationRules?{regulation:true}:{}),...(o.allyPriority?{allyPriority:true}:{})}):estimator;
  const factory=benchmarkEstimatorFactory&&acceptsBenchmarkEstimator(spec),crit=corrected&&view.phase!=='preview'&&clampDC(profile?.battling?.damageCalculation)>=CRIT_DC;
  let est=factory?benchmarkEstimatorFactory({view,sets,estimator:damageEstimator,dex}):ladder?ladderEstimator({ladder,view,sets,priorModel,buildPosterior,estimator:damageEstimator}):o.buildPosterior&&corrected&&view.phase!=='preview'?posteriorEstimator({view,sets,priorModel,buildPosterior,estimator:damageEstimator}):damageEstimator(view,sets,3,benchmarkCaptureDamage,!corrected);
  if(crit&&(factory||!ladder))est=critEstimator(est,{view});
  // Alpha.6.5.10: Super Fang and the like halve the target's current HP (the
  // calculator returns 0 for them). DC 1-2 trainers keep their attack-quality score.
  if(o.fixedDamage&&corrected&&view.phase!=='preview'&&ladder?.estimate!=='qualitative')est=fixedDamageEstimator(est,dex);
  return chooseAlpha62({view,actions,sets,r,profile,dex,est,individual:(a,v,e,x)=>individual(a,v,e,sets,x),diagnostics,tuning,history,benchmarkExhaustive,benchmarkCaptureDamage,damageCorrections:corrected,legacySpeed:!!o.legacySpeed,speedV42:!!o.speedV42,speedV43:!!o.speedV43,calibration:o.calibration||'full',priorModel,evidenceCache,benchmarkSequenceOptimization,benchmarkSequenceMetrics,benchmarkSequenceAudit,benchmarkOutcomeForecast,ladder,opponentAction:o.predictionOracle?benchmarkOpponentAction:o.predictionReads?readAction:null,oracleBlend:o.oracleBlend??1,predictionCoverage:!!o.predictionCoverage,responseModel:o.responseModel||null,counterplay:o.counterplay??null,fixedBeam:o.fixedBeam??null,planTiers:!!o.planTiers,instinctTurns:o.instinctTurns??null,instinctRoll,disruption:o.disruption||false,statusMoves:!!o.statusMoves,weatherIds:!!o.weatherIds,roomSwing:o.roomSwing||false,regulationRules:!!o.regulationRules,redirection:!!o.redirection,setupPrice:!!o.setupPrice,comboPlans:!!o.comboPlans,allyPriority:!!o.allyPriority,terrainPriority:o.terrainPriority||false});
 }
 if(spec.agent==='alpha6')return chooseAlpha6({view,actions,sets,r,profile,dex,est:estimator(view,sets,2),individual:(a,v,e)=>individual(a,v,e,sets),diagnostics,tuning,history});
 if(spec.agent==='alpha5')return chooseAlpha5({view,actions,sets,r,profile,dex,est:estimator(view,sets,true),individual,diagnostics,tuning,history});
 if(spec.agent==='alpha4')return chooseAttributeDoubles({view,actions,sets,r,profile,dex,est:estimator(view,sets),individual,diagnostics});
 if(spec.agent==='random')return {actionId:actions[Math.floor(r()*actions.length)].id,metrics:{calls:0,fallbacks:0,hits:0,expanded:0,retained:actions.length}};
 if(view.phase==='preview'){const rows=actions.map(a=>{let score=0;for(const [i,slot] of (a.slots||[]).entries()){const p=view.own[slot];if(!p)continue;const set=sets.find(s=>ID(s.species)===ID(p.species));score+=(i<2?1:.4)*(dex.species.get(p.species).baseStats.spe/200+(set?.moves||[]).some(m=>['tailwind','fakeout','trickroom'].includes(ID(m)))*.25);}return {actionId:a.id,score};}).sort((a,b)=>b.score-a.score);return {actionId:rows[0].actionId,metrics:{calls:0,fallbacks:0,hits:0,expanded:actions.length,retained:actions.length},...(diagnostics?{candidates:rows.slice(0,12)}:{})};}
 const est=estimator(view,sets),scored=new Map();for(const a of actions)for(const p of a.parts||[])if(!scored.has(p.slot+':'+p.id))scored.set(p.slot+':'+p.id,individual(p,view,est));
 // Rank cheap joint outcomes, but keep support synergy before the final beam.
 const rows=actions.map(a=>{
 if(!a.parts)return {actionId:a.id,score:-10,components:{fallback:-10}};
 const [p,q]=a.parts,[x,y]=[p,q].map(z=>scored.get(z.slot+':'+z.id));
 let score=x.score+y.score,coordination=0;
 if(spec.agent==='tactical'){
 for(const i of [0,1]){const d=x.targets.find(t=>t.i===i),e=y.targets.find(t=>t.i===i);if(d&&e){const remaining=hp(view.activeOpp[i]);coordination-=Math.max(0,d.damage+e.damage-remaining);if(d.damage<remaining&&e.damage<remaining&&d.damage+e.damage>=remaining)coordination+=.3;if(d.ko>.95&&e.ko>.95)coordination-=.4;}}
 if(isProtect(q))coordination+=x.allyDamage*.7;if(isProtect(p))coordination+=y.allyDamage*.7;
 if(ID(p.move)==='helpinghand'&&y.targets.length)coordination+=.2*y.targets.reduce((n,t)=>n+t.damage,0);
 if(ID(q.move)==='helpinghand'&&x.targets.length)coordination+=.2*x.targets.reduce((n,t)=>n+t.damage,0);
 if(p.kind==='switch'&&q.kind==='switch')coordination-=.10;
 if(p.mega&&q.mega)coordination-=10;
 }
 return {actionId:a.id,label:a.label,score:score+coordination,components:{slotA:x.score,slotB:y.score,coordination},parts:[x,y]};
 }).sort((a,b)=>b.score-a.score);
 const beam=rows.slice(0,8),selected=beam[0];
 return {actionId:selected.actionId,metrics:{...est.metrics(),expanded:actions.length,retained:beam.length},...(diagnostics?{candidates:beam,weights:{damage:1,ko:.4,friendlyFire:-.7,coordination:spec.agent==='tactical'?1:0}}:{})};
}
