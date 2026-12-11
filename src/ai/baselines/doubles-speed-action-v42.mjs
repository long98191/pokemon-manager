// Alpha 6.5.3.4.2: public-only bounded action-order hypotheses.
import {observeBattleKnowledgeSpeed,knowledgeSpeedConfig} from '../doubles-speed-cognition.mjs';
import {buildSpeedDistribution,speedModifierContext,speedModifierSignature,effectiveSpeed} from '../doubles-speed.mjs';
import {solveSpeedConstraints} from '../doubles-speed-evidence.mjs';
import {findRegisteredForm} from '../../battle/form-identity.mjs';
import {createSpeedPriorModel,buildPriorDatabase,auditReplicaTeams} from '../doubles-speed-priors.mjs';
import {auditLadderSpreads} from '../doubles-speed-ladder.mjs';
import {readFileSync} from 'node:fs';
import {championsValidator,ChampionsTeams} from '../../teams/champions-engine.mjs';
export const ACTION_SPEED_REVISION='action-speed-1';
const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const identity=p=>p?.observationId||p?.id;
const key=c=>c?.nature+':'+c?.sp;
const live=p=>p&&!p.fainted&&p.hp!==0;
const sum=x=>x.reduce((n,r)=>n+r.weight,0);
const normalize=x=>{const total=sum(x);return total>0?x.map(r=>({...r,weight:r.weight/total})):[];};
const models=new WeakMap();
export function productionSpeedPrior(dex){
 if(models.has(dex))return models.get(dex);
 const read=name=>JSON.parse(readFileSync(new URL('../../../data/competitive/reg-ma/'+name,import.meta.url),'utf8'));
 const audit=auditReplicaTeams({dex,teams:read('replica-teams.json'),validateTeam:sets=>championsValidator.validateTeam(ChampionsTeams.import(ChampionsTeams.export(sets).replace(/^Stat Points:/gm,'EVs:')))});
 if(!audit.accepted.length)throw Error('No legal production Speed prior teams');
 const legalSpecies=dex.species.all().filter(s=>s.exists&&Number.isFinite(s.baseStats?.spe)&&!championsValidator.checkSpecies({species:s.name,ability:s.abilities?.[0],item:'',moves:[]},s,s,{}));
 const ladder=auditLadderSpreads({dex,archive:read('ladder-season1-spreads.json'),legalSpecies});
 const model=createSpeedPriorModel({dex,database:buildPriorDatabase({dex,teams:audit.accepted,legalSpecies,ladder})});
 models.set(dex,model);return model;
}
// Preserve mass of retained classes; representatives are actual legal candidates.
export function compressSpeedRows(rows,cap){
 if(!Number.isInteger(cap)||cap<1)throw Error('Invalid Speed scenario budget');
 const sorted=normalize(rows.filter(r=>r.weight>0&&Number.isFinite(r.weight)));
 if(sorted.length<=cap)return sorted;
 const groups=new Map();for(const r of sorted){const k=r.signature??'';if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
 const median=rs=>{let n=0,t=sum(rs)/2;return rs.find(r=>(n+=r.weight)>=t)||rs.at(-1);};
 if(groups.size<=cap){
  const buckets=[...groups.values()];while(buckets.length<cap){
   const index=buckets.map((r,i)=>({i,w:r.length>1?sum(r):0})).sort((a,b)=>b.w-a.w)[0];
   if(!index?.w)break;const rs=buckets[index.i];let n=0,cut=0;while(cut<rs.length-1&&(n+=rs[cut++].weight)<sum(rs)/2){}
   buckets.splice(index.i,1,rs.slice(0,cut),rs.slice(cut));
  }
  return normalize(buckets.map(rs=>({...median(rs),weight:sum(rs)})));
 }
 const ordered=[...groups.values()].flat(),out=[];let at=0,cumulative=ordered[0].weight;
 for(let j=0;j<cap;j++){const q=(j+.5)/cap;while(cumulative<q&&at<ordered.length-1)cumulative+=ordered[++at].weight;const r=ordered[at],prev=out.find(x=>x.index===at);if(prev)prev.weight+=1/cap;else out.push({...r,index:at,weight:1/cap});}
 return normalize(out);
}
export function relationOK(r,a,b){
 if(!a||!b)return true;const x=r.earlierSpeeds[key(a)],y=r.laterSpeeds[key(b)];
 return Number.isFinite(x)&&Number.isFinite(y)&&(r.trickRoom?x<=y:x>=y);
}
// Reject hypotheses without a consistent completion of the recognized graph.
// Search is bounded: an unproved completion is never accepted.
function extendable(relations,fixed){
 if(!relations.length)return new Map(fixed);
 const restricted=relations.map(r=>({...r,domains:r.domains.map((d,i)=>{const c=fixed.get(i?r.later:r.earlier);return c?{...d,candidates:d.candidates.filter(x=>key(x)===key(c))}:d;})}));
 if(restricted.some(r=>r.domains.some(d=>!d.candidates.length)))return false;
 const solved=solveSpeedConstraints(restricted);
 if(solved.contradictions.length||solved.accepted.length!==restricted.length)return false;
 const chosen=new Map(fixed),unknown=[...solved.domains].filter(([k])=>!chosen.has(k)).sort((a,b)=>a[1].length-b[1].length);
 let visits=0;function visit(i){if(++visits>4096)return false;if(i===unknown.length)return true;const [k,cs]=unknown[i];for(const c of cs){chosen.set(k,c);if(relations.every(r=>relationOK(r,chosen.get(r.earlier),chosen.get(r.later)))&&visit(i+1))return true;chosen.delete(k);}return false;}
 return relations.every(r=>relationOK(r,chosen.get(r.earlier),chosen.get(r.later)))&&visit(0)?chosen:null;
}
export function buildActionSpeedContext({dex,view,sets,profile,priorModel,optimizeModifiers=false,sequenceMetrics=null}){
 const start=performance.now(),config=knowledgeSpeedConfig(profile?.battling?.battleKnowledge??10),mode=view.sheetMode||'open',fallbacks=new Set();
 const priorTeam=config.rating>=5&&mode!=='full'?(priorModel||productionSpeedPrior(dex)).getTeam(view):{};
 const result=config.rating>=5?observeBattleKnowledgeSpeed({dex,view,sets,priorTeam,ratings:[config.rating]}).results[config.rating]:null;
 const enemy=view.perspective==='p1'?'p2':'p1',relations=result?.relations||[];
 const entries=result?.board?.opponent||[],own=result?.board?.own||[];
 const candidates=entries.map(e=>e?.base.candidates.length?e.base.candidates:[null]);
 while(candidates.length<2)candidates.push([null]);
 let rows=[];
 if(config.mode==='ignored'||config.mode==='base-stat'){
  rows=[{weight:config.mode==='ignored'?.5:.375,orientation:1,tieOrder:0,signature:'a'},{weight:config.mode==='ignored'?.5:.375,orientation:1,tieOrder:1,signature:'b'}];
  if(config.mode==='base-stat')rows.push({weight:.125,orientation:-1,tieOrder:0,signature:'c'},{weight:.125,orientation:-1,tieOrder:1,signature:'d'});
 }else{
  const speedMaps=entries.map(e=>new Map((e?.effective.candidates||[]).map(c=>[key(c),c.speed])));
  const ownSpeeds=own.map(e=>e?.effective.candidates[0]?.speed??0);
  for(const a of candidates[0])for(const b of candidates[1]){
   const pair=[a,b],fixed=new Map(entries.flatMap((e,i)=>e?.observationId&&pair[i]&&pair[i].sp!=null?[[enemy+':'+e.observationId,pair[i]]]:[]));
   if(relations.some(r=>!relationOK(r,fixed.get(r.earlier),fixed.get(r.later))))continue;
   const s=entries.map((e,i)=>speedMaps[i].get(key(pair[i]))??0);
   const signature=[...s.flatMap(x=>ownSpeeds.flatMap(y=>[Math.sign(x-y),Math.sign(x*2-y),Math.sign(x-y*2)])),Math.sign((s[0]||0)-(s[1]||0))].join(',');
   rows.push({pair,fixed,weight:(a?.probability??1)*(b?.probability??1),signature});
  }
 }
 const hypothesisCache=new Map();
 function hypotheses(cap){
  if(hypothesisCache.has(cap))return hypothesisCache.get(cap);
  let out;
  if(config.rating<5)out=compressSpeedRows(rows,cap);
  else{
   const reps=compressSpeedRows(rows,Math.max(1,Math.floor(cap/2))),valid=[];
   for(const r of reps){
    const completion=extendable(relations,r.fixed);
    if(completion){valid.push({...r,completion});continue;}
    let alternative=null;for(const x of rows.filter(x=>x.signature===r.signature).slice(0,64)){const completion=extendable(relations,x.fixed);if(completion){alternative={...x,completion};break;}}
    if(alternative)valid.push({...alternative,weight:r.weight});else fallbacks.add('unrepresented-constrained-stratum');
   }
   const v=normalize(valid);
   if(!v.length){fallbacks.add('neutral-order-fallback');out=cap>=2?[{weight:.5,tieOrder:0,neutral:true},{weight:.5,tieOrder:1,neutral:true}]:[{weight:1,tieOrder:0,neutral:true}];}
   else out=cap===1?v.map(r=>({...r,tieOrder:0})):v.flatMap(r=>[0,1].map(tieOrder=>({...r,tieOrder,weight:r.weight/2})));
  }
  hypothesisCache.set(cap,out);return out;
 }
 const activeById=new Map(entries.flatMap((e,i)=>e?.observationId?[[e.observationId,i]]:[])),reserveMemo=new Map(),actorEvents=new Map(),modifierMemo=new WeakMap(),sharedModifiers=optimizeModifiers?new Map():null;
 for(const e of view.battleEvents||[]){const list=actorEvents.get(e.actorId)||[];list.push(e);actorEvents.set(e.actorId,list);}
 function reserve(p,side){
  const k=side+':'+(identity(p)||id(p.species))+':'+p.species;if(reserveMemo.has(k))return reserveMemo.get(k);
  const d=buildSpeedDistribution({dex,pokemon:p,side:side===0?'own':'opponent',mode,ownSet:side===0?findRegisteredForm(dex,p,sets):undefined});
  const prior=side===1?priorTeam[id(p.registeredSpecies||p.sheet?.species||p.species)]?.distributions:null;
  const domain=result?.domains?.find(x=>x.id===enemy+':'+identity(p));
  let cs=d.candidates.filter(c=>side===0||!domain||domain.candidates.some(x=>key(x)===key(c)));
  if(!cs.length){fallbacks.add('reserve-domain-unavailable');cs=d.candidates;}
  const weighted=cs.map(c=>({...c,weight:c.probability*(prior&&Number.isInteger(c.sp)?Object.entries(config.weights||{}).reduce((n,[l,w])=>n+w*(prior[l]?.[c.sp]??1/33),0):1)}));
  const chosen=compressSpeedRows(weighted,1)[0]||null;reserveMemo.set(k,chosen);return chosen;
 }
 function speed(h,p,side,e,field,board){
  if(!live(p))return 0;
  if(h.neutral||config.mode==='ignored')return 1;
  const base=dex.species.get(p.species).baseStats?.spe;
  if(config.mode==='base-stat')return (h.orientation||1)*(base??80);
  const ident=identity(p),original=ident?(side===0?own:entries).find(x=>x&&x.observationId===ident):null;
  const idx=activeById.get(ident);
  const candidate=side===0?original?.base.candidates[0]||reserve(p,side):idx!=null?h.pair?.[idx]:h.completion?.get(enemy+':'+ident)||reserve(p,side);
  let raw=candidate&&Number.isInteger(candidate.sp)&&[90,100,110].includes(candidate.nature)&&Number.isFinite(base)?Math.floor((base+20+candidate.sp)*candidate.nature/100):candidate?.speed;
  if(!Number.isFinite(raw)){fallbacks.add('missing-speed-candidate');raw=base??80;}
  const args={dex,pokemon:p,side:side===0?'own':'opponent',mode,field,conditions:field.sideConditions[side],board,events:actorEvents.get(ident)||[]};
  let memo,signature;if(sequenceMetrics){sequenceMetrics.modifierLookups++;sequenceMetrics.modifierSignatureBuilds++;}
  if(optimizeModifiers){memo=sharedModifiers;signature=speedModifierSignature(args);}
  else{memo=modifierMemo.get(p);if(!memo){memo=new Map();modifierMemo.set(p,memo);}signature=JSON.stringify([side,field.weather,field.conditions,field.sideConditions[side],board?.map(({pokemon:q,side})=>[side,q.species,q.ability,q.revealedAbility,q.sheet?.ability,q.item,q.revealedItem,q.sheet?.item,q.itemRemoved,q.volatiles,q.abilitySuppressed])]);}
  let context=memo.get(signature);if(context){if(sequenceMetrics)sequenceMetrics.modifierCacheHits++;}
  else{context=speedModifierContext(args);if(optimizeModifiers&&memo.size>=4096)memo.delete(memo.keys().next().value);memo.set(signature,context);}
  for(const reason of [...(original?.base.unresolved||[]),...context.unresolved])fallbacks.add(reason);
  return effectiveSpeed(raw,context);
 }
 return {revision:ACTION_SPEED_REVISION,config,mode,comparisons:result?.comparisons||[],recognized:result?.recognized||[],contradictions:result?.contradictions||[],applicationErrors:result?.applicationErrors||[],hypotheses,speed,fallbacks,constructionMs:performance.now()-start};
}
export function actionSpeedScenarios(responses,c,ctx){
 const pairs=[];for(const a of responses[0])for(const b of responses[1]){
  if(a.kind==='switch'&&b.kind==='switch'&&a.replacement?.id===b.replacement?.id||a.megaMon&&b.megaMon)continue;
  pairs.push({events:[a,b],weight:a.weight*b.weight});
 }
 const cap=c.t.scenarioCap,desired=cap>=4&&ctx.mode!=='full'?4:cap>=2?2:1,n=Math.max(1,Math.floor(cap/desired));
 const ranked=pairs.sort((a,b)=>b.weight-a.weight),chosen=ranked.slice(0,n);
 if(n>1){const alt=ranked.find(x=>x.events.some(e=>e.kind==='switch'||e.kind==='tailwind'||e.move==='fakeout'));if(alt&&!chosen.includes(alt))chosen[chosen.length-1]=alt;}
 const rs=normalize(chosen.length?chosen:[{events:[],weight:1}]),out=[];
 for(const [i,r] of rs.entries()){
  const limit=Math.max(1,Math.min(desired,Math.floor(cap/rs.length)+(i<cap%rs.length?1:0)));
  const hs=ctx.hypotheses(limit),weight=r.weight*c.t.predictionConfidence+(i===0?1-c.t.predictionConfidence:0);
  for(const h of hs)out.push({events:r.events,weight:weight*h.weight,hypothesis:h,tieOrder:h.tieOrder,pair:i});
 }
 return normalize(out);
}
