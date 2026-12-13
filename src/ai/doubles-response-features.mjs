// Pokémon response features (Alpha.6.5.5.2).
//
// Describes every option an opposing Pokémon has this turn without naming the
// Pokémon, its item or its ability: what each move does (from move data), what
// it would deal and risk (from the damage estimator), and the situation (HP,
// threats, speed, field, last move). The same function serves the replay
// training pipeline and, later, the chooser, so a model fitted on replays
// reads exactly what the AI can see.
//
// Perspective: the predicting trainer's view. The acting Pokémon is
// view.activeOpp[slot]; view.activeOwn are the predictor's Pokémon.
import {protection,isLive,monHP} from './doubles-alpha62-sequence.mjs';
import {effectiveItem,championsStats,inferredSpread} from './doubles-knowledge.mjs';
import {fakeOutEligible} from './doubles-effectiveness.mjs';

const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
export const RESPONSE_FEATURE_REVISION='response-features-2';

// Option kinds, read from move data rather than move names where possible.
export const RESPONSE_KINDS=Object.freeze(['attack','protect','redirect','fakeout','speed','setup','pivot','heal','helping','guard','field','disrupt','status','switch']);
const REDIRECT=new Set(['followme','ragepowder','spotlight']);
const SPEED_STATUS=new Set(['tailwind','trickroom','thunderwave','glare','stunspore','scaryface','stringshot','cottonspore']);
const PIVOT_STATUS=new Set(['partingshot','chillyreception','teleport','shedtail']);
const GUARD=new Set(['wideguard','quickguard','craftyshield','matblock']);
const SCREENS=new Set(['reflect','lightscreen','auroraveil','safeguard','mist']);
const CHOICE=new Set(['choicescarf','choiceband','choicespecs']);

export function moveKind(m){
 if(!m?.exists)return 'status';
 if(m.id==='fakeout')return 'fakeout';
 if(m.category!=='Status')return 'attack';
 if(m.stallingMove&&m.id!=='endure'||protection.has(m.id))return 'protect';
 if(REDIRECT.has(m.id))return 'redirect';
 if(SPEED_STATUS.has(m.id))return 'speed';
 if(PIVOT_STATUS.has(m.id))return 'pivot';
 if(m.id==='helpinghand')return 'helping';
 if(GUARD.has(m.id))return 'guard';
 if(m.weather||m.terrain||SCREENS.has(m.id))return 'field';
 const boosts=m.target==='self'||m.target==='adjacentAllyOrSelf'?m.boosts||m.self?.boosts:m.self?.boosts;
 if(boosts&&Object.values(boosts).some(v=>v>0))return 'setup';
 if(m.flags?.heal||m.heal)return 'heal';
 if(['normal','adjacentFoe','any','allAdjacentFoes'].includes(m.target))return 'disrupt';
 return 'status';
}

// Continuous features. Each is zero unless the option is of the kind named in
// its prefix, so every weight reads "for this kind of option, in this spot".
export const RESPONSE_CONTINUOUS=Object.freeze([
 'attack.damage','attack.ko','attack.allyHit','attack.priority','attack.speedDrop','attack.pivot','attack.threat','attack.repeat','attack.firstTurnOnly',
 'attack.best','attack.gap','attack.spread','attack.inaccuracy','attack.selfDrop','attack.selfKO','attack.lowHP','attack.slower',
 'protect.threat','protect.consecutive','protect.lowHP','protect.turn1','protect.partnerThreat','protect.canKO','protect.slower','protect.lateGame',
 'fakeout.eligible','fakeout.ineligible',
 'switch.threat','switch.lowHP','switch.matchup','switch.replacementHP','switch.boosts','switch.canKO','switch.lastTwo',
 'redirect.partnerThreat','redirect.threat',
 'helping.partnerDamage',
 'speed.slower','speed.active','speed.turn1','speed.opposingActive',
 'setup.boosts','setup.threat','setup.turn1',
 'heal.missing',
 'field.active',
 'pivot.threat','disrupt.turn1','status.turn1',
]);
export const RESPONSE_FEATURES=Object.freeze([...RESPONSE_KINDS.map(k=>'kind.'+k),...RESPONSE_CONTINUOUS]);
// What each situational feature is about, for ablations and the Prediction
// ladder: what a move would do, who is in danger, turn and history, speed
// order, and HP and boosts. kind.* features are the base rates of each kind.
export const RESPONSE_FEATURE_GROUPS=Object.freeze({
 damage:Object.freeze(['attack.damage','attack.ko','attack.best','attack.gap','attack.spread','attack.allyHit','attack.inaccuracy','attack.selfDrop','attack.selfKO','attack.pivot','helping.partnerDamage']),
 threat:Object.freeze(['attack.threat','protect.threat','protect.partnerThreat','protect.canKO','switch.threat','switch.canKO','switch.matchup','redirect.partnerThreat','redirect.threat','setup.threat','pivot.threat']),
 history:Object.freeze(['attack.repeat','attack.firstTurnOnly','protect.consecutive','protect.turn1','protect.lateGame','fakeout.eligible','fakeout.ineligible','switch.lastTwo','speed.active','speed.turn1','speed.opposingActive','setup.turn1','field.active','disrupt.turn1','status.turn1']),
 speed:Object.freeze(['attack.priority','attack.speedDrop','attack.slower','protect.slower','speed.slower']),
 condition:Object.freeze(['attack.lowHP','protect.lowHP','switch.lowHP','switch.replacementHP','switch.boosts','setup.boosts','heal.missing']),
});
const INDEX=new Map(RESPONSE_FEATURES.map((k,i)=>[k,i]));

const typeMult=(dex,t,q)=>(q?.types||dex.species.get(q?.species||'').types||[]).reduce((n,x)=>n*(dex.getImmunity(t,x)?2**dex.getEffectiveness(t,x):0),1);
const attacks=(dex,p)=>(p?.sheet?.moves||p?.moves||p?.revealedMoves||[]).map(x=>dex.moves.get(x)).filter(m=>m.exists&&m.category!=='Status');
const boostMult=s=>s>=0?(2+s)/2:2/(2-s);

// Probability that `target` is KO'd this turn by any of `attackers`, each
// using its most damaging option against it (independent attackers).
function threat(dex,est,attackers,target,attackerFoe){
 if(!isLive(target))return 0;let survive=1;
 for(const q of attackers){if(!isLive(q))continue;let best=0;for(const m of attacks(dex,q)){try{best=Math.max(best,est.damage(q,target,m,attackerFoe,false).ko||0);}catch{}}survive*=1-Math.min(1,best);}
 return 1-survive;
}
function speedOf(dex,p,conditions,trickRoom){
 const inf=inferredSpread(dex,p,[]),s=championsStats(dex,p.species,inf.sp,inf.nature).spe*boostMult(p.boosts?.spe||0)*(conditions?.Tailwind?2:1)*(p.status==='par'?.5:1)*(effectiveItem(p)==='choicescarf'?1.5:1);
 return trickRoom?-s:s;
}

// Options and features for view.activeOpp[slot]. `reserves` are the actor's
// Pokémon that may switch in (live, not active); `lastAction` describes its
// previous action ({turn, move}) when known. `moves` overrides the candidate
// moves (default: the open sheet, else the revealed moves).
export function responseOptions({view,dex,est,slot,reserves=[],lastAction=null,moves=null}){
 const p=view.activeOpp[slot];if(!isLive(p))return [];
 const candidates=moves||p.sheet?.moves||p.revealedMoves||[];
 const partner=view.activeOpp[1-slot],foes=view.activeOwn,turn=view.turn||1,hp=monHP(p);
 const trickRoom=!!(view.field?.conditions?.['Trick Room']||view.field?.conditions?.TrickRoom);
 const selfThreat=threat(dex,est,foes,p,false),partnerThreat=isLive(partner)?threat(dex,est,foes,partner,false):0;
 const boosts=Object.values(p.boosts||{}).reduce((n,v)=>n+Math.max(0,v),0);
 const mine=speedOf(dex,p,view.opponent?.sideConditions,trickRoom),liveFoes=foes.filter(isLive);
 const slower=liveFoes.length?liveFoes.filter(q=>speedOf(dex,q,view.ownSideConditions,trickRoom)>mine).length/liveFoes.length:0;
 const item=effectiveItem(p),vol=Object.keys(p.volatiles||{}).map(id),last=id(p.lastMove);
 const lockedTo=(CHOICE.has(item)&&last)||(vol.includes('encore')&&last)?last:null,noStatus=item==='assaultvest'||vol.includes('taunt');
 const consecutive=lastAction&&lastAction.turn===turn-1&&protection.has(id(lastAction.move))?1:0;
 const partnerBest=isLive(partner)?Math.max(0,...attacks(dex,partner).flatMap(m=>foes.filter(isLive).map(q=>{try{const d=est.damage(partner,q,m,true,false);return Math.min(monHP(q),d.damage||0);}catch{return 0;}}))):0;
 const threatTo=q=>Math.max(0,...liveFoes.flatMap(f=>attacks(dex,f).map(m=>typeMult(dex,m.type,q)*((f.types||[]).includes(m.type)?1.5:1))));
 const out=[],remaining=(view.opponent?.pokemon||[]).filter(q=>!q.fainted&&q.hp!==0).length;
 // Damage of each attack, so an attack can be compared with the actor's best one.
 const attackRows=new Map();
 for(const name of candidates){const m=dex.moves.get(name);if(!m.exists||m.category==='Status')continue;const spread=['allAdjacentFoes','allAdjacent'].includes(m.target),targets=liveFoes.map(q=>{try{const d=est.damage(p,q,m,true,false);return {damage:Math.min(monHP(q),d.damage||0),ko:d.ko||0};}catch{return {damage:0,ko:0};}});
  attackRows.set(m.id,{spread,damage:spread?targets.reduce((n,t)=>n+t.damage,0):Math.max(0,...targets.map(t=>t.damage)),ko:spread?targets.reduce((n,t)=>n+t.ko,0):Math.max(0,...targets.map(t=>t.ko))});}
 const value=r=>r.damage+.5*r.ko,bestValue=Math.max(0,...[...attackRows.values()].map(value)),canKO=Math.max(0,...[...attackRows.values()].map(r=>Math.min(1,r.ko)));
 const vector=(kind,values)=>{const x=new Float64Array(RESPONSE_FEATURES.length);x[INDEX.get('kind.'+kind)]=1;for(const [k,v] of Object.entries(values))if(v)x[INDEX.get(k)]=v;return x;};
 for(const name of candidates){
  const m=dex.moves.get(name);if(!m.exists)continue;
  if(lockedTo&&m.id!==lockedTo)continue;if(noStatus&&m.category==='Status')continue;
  const kind=moveKind(m),v={};
  if(kind==='attack'||kind==='fakeout'){
   const row=attackRows.get(m.id)||{spread:false,damage:0,ko:0};
   if(kind==='attack'){
    v['attack.damage']=row.damage;v['attack.ko']=row.ko;
    v['attack.best']=bestValue>0&&value(row)>=bestValue-1e-9?1:0;v['attack.gap']=bestValue-value(row);v['attack.spread']=row.spread?1:0;
    v['attack.inaccuracy']=typeof m.accuracy==='number'?1-m.accuracy/100:0;
    v['attack.selfDrop']=Object.values(m.self?.boosts||{}).some(x=>x<0)?1:0;v['attack.selfKO']=m.selfdestruct?1:0;
    v['attack.lowHP']=1-hp;v['attack.slower']=slower;
    if(m.target==='allAdjacent'&&isLive(partner)){try{v['attack.allyHit']=Math.min(monHP(partner),est.damage(p,partner,m,true,true).damage||0);}catch{}}
    v['attack.priority']=(m.priority||0)>0?1:0;
    v['attack.speedDrop']=m.secondary?.boosts?.spe<0||m.secondaries?.some(s=>s.boosts?.spe<0)?1:0;
    v['attack.pivot']=m.selfSwitch?1:0;v['attack.threat']=selfThreat;v['attack.repeat']=m.id===last?1:0;
    v['attack.firstTurnOnly']=m.id==='firstimpression'&&!fakeOutEligible(p,turn,last)?1:0;
   }else{const ok=fakeOutEligible(p,turn,last);v['fakeout.eligible']=ok?1:0;v['fakeout.ineligible']=ok?0:1;}
  }
  if(kind==='protect'){v['protect.threat']=selfThreat;v['protect.consecutive']=consecutive;v['protect.lowHP']=1-hp;v['protect.turn1']=turn===1?1:0;v['protect.partnerThreat']=partnerThreat;v['protect.canKO']=canKO;v['protect.slower']=slower;v['protect.lateGame']=remaining<=2?1:0;}
  if(kind==='redirect'){v['redirect.partnerThreat']=partnerThreat;v['redirect.threat']=selfThreat;}
  if(kind==='helping')v['helping.partnerDamage']=partnerBest;
  if(kind==='speed'){v['speed.slower']=slower;v['speed.active']=m.id==='tailwind'?(view.opponent?.sideConditions?.Tailwind?1:0):m.id==='trickroom'?(trickRoom?1:0):0;v['speed.turn1']=turn===1?1:0;v['speed.opposingActive']=m.id==='tailwind'&&view.ownSideConditions?.Tailwind?1:0;}
  if(kind==='setup'){v['setup.boosts']=boosts;v['setup.threat']=selfThreat;v['setup.turn1']=turn===1?1:0;}
  if(kind==='disrupt')v['disrupt.turn1']=turn===1?1:0;
  if(kind==='status')v['status.turn1']=turn===1?1:0;
  if(kind==='heal')v['heal.missing']=1-hp;
  if(kind==='field')v['field.active']=(m.weather&&id(view.field?.weather)===id(m.weather))||(m.terrain&&Object.keys(view.field?.conditions||{}).some(k=>id(k)===id(m.terrain)))||(SCREENS.has(m.id)&&Object.keys(view.opponent?.sideConditions||{}).some(k=>id(k)===m.id))?1:0;
  if(kind==='pivot')v['pivot.threat']=selfThreat;
  out.push({key:'move:'+m.id,kind,move:m.id,x:vector(kind,v)});
 }
 if(!vol.includes('trapped'))for(const q of reserves){
  if(!q||q.fainted||q.active)continue;
  out.push({key:'switch:'+q.id,kind:'switch',replacement:q,x:vector('switch',{'switch.threat':selfThreat,'switch.lowHP':1-hp,'switch.matchup':threatTo(p)-threatTo(q),'switch.replacementHP':q.hp==null?1:monHP(q),'switch.boosts':boosts,'switch.canKO':canKO,'switch.lastTwo':remaining<=2?1:0})});
 }
 return out;
}

// Conditional logit: probability of each option given weights.
export function responseProbabilities(options,weights){
 if(!options.length)return [];
 const s=options.map(o=>{let z=0;for(let k=0;k<o.x.length;k++)if(o.x[k])z+=weights[k]*o.x[k];return z;}),m=Math.max(...s),e=s.map(z=>Math.exp(z-m)),t=e.reduce((a,b)=>a+b,0);
 return e.map(v=>v/t);
}
