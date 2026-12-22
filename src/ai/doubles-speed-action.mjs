import {compressOrderClasses,orderMoment} from './doubles-speed-compression.mjs';
import {megaForm} from './doubles-knowledge.mjs';
// Alpha 6.5.3.4.2: public-only bounded action-order hypotheses.
import {observeBattleKnowledgeSpeed,knowledgeSpeedConfig} from './doubles-speed-cognition.mjs';
import {buildSpeedDistribution,speedModifierContext,speedModifierSignature,effectiveSpeed} from './doubles-speed.mjs';
import {solveSpeedConstraints} from './doubles-speed-evidence.mjs';
import {findRegisteredForm} from '../battle/form-identity.mjs';
import {createSpeedPriorModel,buildPriorDatabase,auditReplicaTeams} from './doubles-speed-priors.mjs';
import {auditLadderSpreads} from './doubles-speed-ladder.mjs';
import {readFileSync} from 'node:fs';
import {championsEngine} from '../teams/champions-engine.mjs';
import {dexFormat} from '../teams/dex-format.mjs';
export const ACTION_SPEED_REVISION='action-speed-2';
const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const identity=p=>p?.observationId||p?.id;
const key=c=>c?.nature+':'+c?.sp;
const live=p=>p&&!p.fainted&&p.hp!==0;
const sum=x=>x.reduce((n,r)=>n+r.weight,0);
const normalize=x=>{const total=sum(x);return total>0?x.map(r=>({...r,weight:r.weight/total})):[];};
const models=new WeakMap(),sources=new WeakMap();
// Audited replica teams and ladder spreads, shared by the production Speed
// and build priors so the archive is read and validated once per process.
export function productionCompetitiveSources(dex){
 if(sources.has(dex))return sources.get(dex);
 // Every regulation learns from the M-A archive: its Pokémon stay legal in the
 // later ones, and a Pokémon it lacks falls back to the role rules.
 const {validator,Teams}=championsEngine(dexFormat(dex));
 const read=name=>JSON.parse(readFileSync(new URL('../../data/competitive/reg-ma/'+name,import.meta.url),'utf8'));
 const audit=auditReplicaTeams({dex,teams:read('replica-teams.json'),validateTeam:sets=>validator.validateTeam(Teams.import(Teams.export(sets).replace(/^Stat Points:/gm,'EVs:')))});
 if(!audit.accepted.length)throw Error('No legal production Speed prior teams');
 const legalSpecies=dex.species.all().filter(s=>s.exists&&Number.isFinite(s.baseStats?.spe)&&!validator.checkSpecies({species:s.name,ability:s.abilities?.[0],item:'',moves:[]},s,s,{}));
 const archive=read('ladder-season1-spreads.json'),ladder=auditLadderSpreads({dex,archive,legalSpecies}),out={audit,legalSpecies,archive,ladder};
 sources.set(dex,out);return out;
}
export function productionSpeedPrior(dex){
 if(models.has(dex))return models.get(dex);
 const {audit,legalSpecies,ladder}=productionCompetitiveSources(dex);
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
function extendable(relations,fixed,runtime=null,optimize=false){
 if(!relations.length)return new Map(fixed);
 if(optimize&&relations.every(r=>fixed.has(r.earlier)&&fixed.has(r.later)&&r.domains.every((d,i)=>d.candidates.some(c=>key(c)===key(fixed.get(i?r.later:r.earlier))))&&relationOK(r,fixed.get(r.earlier),fixed.get(r.later)))){if(runtime)runtime.fixedFastPaths++;return new Map(fixed);}
 const restricted=relations.map(r=>({...r,domains:r.domains.map((d,i)=>{const c=fixed.get(i?r.later:r.earlier);return c?{...d,candidates:d.candidates.filter(x=>key(x)===key(c))}:d;})}));
 if(restricted.some(r=>r.domains.some(d=>!d.candidates.length)))return false;
 if(runtime)runtime.solverCalls++;const ts=performance.now(),solved=solveSpeedConstraints(restricted);if(runtime)runtime.completionSolverMs+=performance.now()-ts;
 if(solved.contradictions.length||solved.accepted.length!==restricted.length)return false;
 const chosen=new Map(fixed),unknown=[...solved.domains].filter(([k])=>!chosen.has(k)).sort((a,b)=>a[1].length-b[1].length);
 let visits=0;function visit(i){if(runtime)runtime.searchNodes++;if(++visits>4096)return false;if(i===unknown.length)return true;const [k,cs]=unknown[i];for(const c of cs){chosen.set(k,c);if(relations.every(r=>relationOK(r,chosen.get(r.earlier),chosen.get(r.later)))&&visit(i+1))return true;chosen.delete(k);}return false;}
 return relations.every(r=>relationOK(r,chosen.get(r.earlier),chosen.get(r.later)))&&visit(0)?chosen:null;
}
export function buildActionSpeedContext({dex,view,sets,profile,priorModel,evidenceCache,profileRuntime=false,optimizeCompletion=false,optimizeModifiers=false,sequenceMetrics=null}){
 const start=performance.now(),config=knowledgeSpeedConfig(profile?.battling?.battleKnowledge??10),mode=view.sheetMode||'open',fallbacks=new Set();
 const runtime=profileRuntime?{priorMs:0,cognition:{},pairEnumerationMs:0,constraintCompletionMs:0,completionSolverMs:0,solverCalls:0,searchNodes:0,completionCacheHits:0,completionRequests:0,fixedFastPaths:0,pairs:0,classes:0,relationCount:0}:null;let ts=performance.now();
 const model=config.rating>=5&&mode!=='full'?(priorModel||productionSpeedPrior(dex)):null,priorBefore=runtime&&model?.metrics?{...model.metrics}:null,priorTeam=model?model.getTeam(view):{};
 if(runtime){runtime.priorMs=performance.now()-ts;if(priorBefore)runtime.priorCache=Object.fromEntries(Object.entries(priorBefore).map(([k,v])=>[k,model.metrics[k]-v]));}ts=performance.now();
 const result=config.rating>=5?observeBattleKnowledgeSpeed({dex,view,sets,priorTeam,ratings:[config.rating],evidenceCache,runtime:runtime?.cognition}).results[config.rating]:null;
 if(runtime)runtime.cognitionMs=performance.now()-ts;
 const enemy=view.perspective==='p1'?'p2':'p1',relations=result?.relations||[];
 const entries=result?.board?.opponent||[],own=result?.board?.own||[];
 const candidates=entries.map(e=>e?.base.candidates.length?e.base.candidates:[null]);
 while(candidates.length<2)candidates.push([null]);
 let rows=[];if(runtime)runtime.relationCount=relations.length;ts=performance.now();
 if(config.mode==='ignored'||config.mode==='base-stat'){
  rows=[{weight:config.mode==='ignored'?.5:.375,orientation:1,tieOrder:0,signature:'a'},{weight:config.mode==='ignored'?.5:.375,orientation:1,tieOrder:1,signature:'b'}];
  if(config.mode==='base-stat')rows.push({weight:.125,orientation:-1,tieOrder:0,signature:'c'},{weight:.125,orientation:-1,tieOrder:1,signature:'d'});
 }else{
  const actors=[...view.activeOwn,...view.activeOpp],publicBoard=actors.flatMap((pokemon,i)=>live(pokemon)?[{pokemon,side:i<2?'own':'opponent'}]:[]);
  const variants=actors.map((mon,i)=>{if(!live(mon))return null;const side=i<2?'own':'opponent',conditions=i<2?view.ownSideConditions:view.opponent.sideConditions;
   return [mon,megaForm(dex,mon,{mega:true},sets,i<2?0:1)].filter(Boolean).map(q=>({base:dex.species.get(q.species).baseStats?.spe,context:speedModifierContext({dex,pokemon:q,side,mode,field:view.field,conditions,board:publicBoard.map(x=>x.pokemon===mon?{pokemon:q,side}:x),events:view.battleEvents})}));});
  const values=(i,c)=>variants[i]?.map(f=>{const raw=c&&Number.isInteger(c.sp)&&[90,100,110].includes(c.nature)?Math.floor((f.base+20+c.sp)*c.nature/100):c?.speed??f.base;return [effectiveSpeed(raw,f.context),effectiveSpeed(raw,{...f.context,stage:Math.max(-6,f.context.stage-1)}),effectiveSpeed(raw,{...f.context,stage:Math.min(6,f.context.stage+1)})];})||[];
  const ownV=[0,1].map(i=>values(i,own[i]?.base.candidates[0])),oppV=candidates.map((cs,i)=>cs.map(c=>values(i+2,c))),room=result.board.trickRoom,comparisons=result.comparisons||[],importance=[];
  // Reuse all cross-side and own-side feature strings across the Cartesian
  // product. Only the opponent/opponent comparisons depend on both candidates.
  function feature(x,y,i,j,tieOrder,w,weights){if(weights)weights.push(w);return x===y?(tieOrder?i>j:i<j)?'1':'0':(room?x<y:x>y)?'1':'0';}
  function pairVector(xs,ys,i,j,tieOrder,weights){
   let s='';const cmp=(x,y,w)=>{s+=feature(x,y,i,j,tieOrder,w,weights);};
   for(const x of xs)for(const y of ys){cmp(x[0],y[0],4);cmp(x[0]*2,y[0],1);cmp(x[0],y[0]*2,1);cmp(x[1],y[0],1);cmp(x[0],y[1],1);cmp(x[2],y[0],1);cmp(x[0],y[2],1);}return s;
  }
  for(const c of comparisons)importance.push(16);
  for(let i=0;i<4;i++)for(let j=i+1;j<4;j++)pairVector(i<2?ownV[i]:oppV[i-2][0],j<2?ownV[j]:oppV[j-2][0],i,j,0,importance);
  const ownPairs=[0,1].map(t=>pairVector(ownV[0],ownV[1],0,1,t));
  const cross=[0,1].map(t=>[0,1].map(i=>[0,1].map(j=>oppV[j].map(v=>({current:ownV[i].length&&v.length?feature(ownV[i][0][0],v[0][0],i,j+2,t,16):'',dynamic:pairVector(ownV[i],v,i,j+2,t)})))));
  function signatureFor(a,b,t){
   const indexes=[a,b],cs=cross[t];
   return comparisons.map(q=>cs[q.ownSlot][q.opponentSlot][indexes[q.opponentSlot]].current).join('')+ownPairs[t]+cs[0][0][a].dynamic+cs[0][1][b].dynamic+cs[1][0][a].dynamic+cs[1][1][b].dynamic+pairVector(oppV[0][a],oppV[1][b],2,3,t);
  }
  const grouped=new Map();if(runtime)runtime.pairs=candidates[0].length*candidates[1].length;
  for(let a=0;a<candidates[0].length;a++)for(let b=0;b<candidates[1].length;b++){
   const pair=[candidates[0][a],candidates[1][b]],weight=(pair[0]?.probability??1)*(pair[1]?.probability??1);
   const fixed=relations.length?new Map(entries.flatMap((e,i)=>e?.observationId&&pair[i]&&pair[i].sp!=null?[[enemy+':'+e.observationId,pair[i]]]:[])):null;
   if(relations.some(r=>!relationOK(r,fixed.get(r.earlier),fixed.get(r.later))))continue;
   for(const tieOrder of [0,1]){const signature=signatureFor(a,b,tieOrder),existing=grouped.get(signature);
    if(existing){existing.weight+=weight/2;if(relations.length&&existing.alternatives.length<64)existing.alternatives.push({pair,fixed,tieOrder});}
    else grouped.set(signature,{pair,fixed,tieOrder,vector:Array.from(signature,Number),signature,weight:weight/2,alternatives:[]});}
  }
  rows=[...grouped.values()];if(runtime){runtime.classes=rows.length;runtime.pairEnumerationMs=performance.now()-ts;}ts=performance.now();
  if(relations.length){const memo=new Map(),complete=fixed=>{if(runtime)runtime.completionRequests++;const k=[...fixed].map(([id,c])=>id+'='+key(c)).join('|');if(!memo.has(k))memo.set(k,extendable(relations,fixed,runtime,optimizeCompletion));else if(runtime)runtime.completionCacheHits++;return memo.get(k);};rows=rows.flatMap(r=>{let completion=complete(r.fixed),chosen=r;if(!completion){for(const a of r.alternatives){completion=complete(a.fixed);if(completion){chosen={...r,...a};break;}}}if(!completion){fallbacks.add('unrepresented-constrained-stratum');return [];}return [{...chosen,completion}];});}
  if(runtime)runtime.constraintCompletionMs=performance.now()-ts;
  rows=rows.map(({alternatives,...r})=>({...r,importance}));
 }
 const hypothesisCache=new Map();
 const rawMoment=rows[0]?.vector?orderMoment(rows,rows[0].vector.length):null;
 function hypotheses(cap){
  if(hypothesisCache.has(cap))return hypothesisCache.get(cap);
  let out;
  if(config.rating<5)out=compressSpeedRows(rows,cap);
  else{
   out=compressOrderClasses(rows,cap,rows[0]?.importance);
   if(!out.length){fallbacks.add('neutral-order-fallback');out=cap>=2?[{weight:.5,tieOrder:0,neutral:true},{weight:.5,tieOrder:1,neutral:true}]:[{weight:1,tieOrder:0,neutral:true}];}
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
 // Evidence-narrowed opponent Speed candidates, keyed by observation identity.
 // The build posterior restricts its Speed coordinate to these candidates.
 const speedDomains=(result?.domains||[]).filter(d=>d?.id?.startsWith(enemy+':')).map(d=>({identity:d.id.slice(enemy.length+1),registeredSpecies:d.registeredSpecies,candidates:d.candidates}));
 return {revision:ACTION_SPEED_REVISION,config,mode,speedDomains,comparisons:result?.comparisons||[],recognized:result?.recognized||[],contradictions:result?.contradictions||[],applicationErrors:result?.applicationErrors||[],hypotheses,speed,fallbacks,rawMoment,runtime,constructionMs:performance.now()-start};
}
// Coverage scenario budget (Alpha.6.5.5.1). Opponent response pairs are kept
// in order of probability until they cover `target` of the model's mass or the
// budget runs out, at their own weights (no top-pair bonus, no forced
// alternative). Every kept pair gets one Speed hypothesis; the rest of the
// budget buys more hypotheses for the likeliest pairs, up to what the Speed
// context offers.
export function coverageSpeedScenarios(pairs,ctx,{target,budget,desired=4}){
 const ranked=[...pairs].sort((a,b)=>b.weight-a.weight),total=ranked.reduce((n,r)=>n+r.weight,0),chosen=[];let mass=0;
 for(const p of ranked){if(chosen.length>=budget)break;chosen.push(p);mass+=p.weight;if(total>0&&mass>=target*total-1e-12)break;}
 const rs=normalize(chosen.length?chosen:[{events:[],weight:1}]),available=Math.max(1,ctx.hypotheses(desired).length),counts=rs.map(()=>1);
 let left=Math.max(0,budget-rs.length);for(let i=0;i<rs.length&&left>0;i++){const add=Math.min(available-1,left);counts[i]+=add;left-=add;}
 const out=[];for(const [i,r] of rs.entries())for(const h of ctx.hypotheses(counts[i]))out.push({events:r.events,weight:r.weight*h.weight,hypothesis:h,tieOrder:h.tieOrder,pair:i});
 ctx.coverage={target,mass:total>0?mass/total:1,pairs:rs.length,candidates:ranked.length,scenarios:out.length};
 return {rs,out};
}
export function actionSpeedScenarios(responses,c,ctx,{coverage=null}={}){
 const started=performance.now(),pairs=[];for(const a of responses[0])for(const b of responses[1]){
  if(a.kind==='switch'&&b.kind==='switch'&&a.replacement?.id===b.replacement?.id||a.megaMon&&b.megaMon)continue;
  pairs.push({events:[a,b],weight:a.weight*b.weight});
 }
 if(coverage){const {rs,out}=coverageSpeedScenarios(pairs,ctx,coverage);return finishScenarios(out,rs,ctx,started);}
 const cap=c.t.scenarioCap,desired=cap>=4?4:cap>=2?2:1,actual=Math.max(1,ctx.hypotheses(desired).length),n=Math.max(1,Math.floor(cap/actual));
 const ranked=pairs.sort((a,b)=>b.weight-a.weight),chosen=ranked.slice(0,n);
 if(n>1){const alt=ranked.find(x=>x.events.some(e=>e.kind==='switch'||e.kind==='tailwind'||e.move==='fakeout'));if(alt&&!chosen.includes(alt))chosen[chosen.length-1]=alt;}
 const rs=normalize(chosen.length?chosen:[{events:[],weight:1}]),out=[];
 for(const [i,r] of rs.entries()){
  const limit=Math.max(1,Math.min(desired,Math.floor(cap/rs.length)+(i<cap%rs.length?1:0)));
  const hs=ctx.hypotheses(limit),weight=r.weight*c.t.predictionConfidence+(i===0?1-c.t.predictionConfidence:0);
  for(const h of hs)out.push({events:r.events,weight:weight*h.weight,hypothesis:h,tieOrder:h.tieOrder,pair:i});
 }
 return finishScenarios(out,rs,ctx,started);
}
function finishScenarios(out,rs,ctx,started){
 const final=normalize(out);
 if(ctx.rawMoment&&final.length&&final.every(s=>s.hypothesis.vector)){
  const n=ctx.comparisons.length,m=orderMoment(final.map(s=>({...s.hypothesis,weight:s.weight})),ctx.rawMoment.length);
  ctx.compression={scenarioCount:final.length,responseCount:rs.length,comparisons:ctx.comparisons.map((c,i)=>({ownSlot:c.ownSlot,opponentSlot:c.opponentSlot,cognition:c.firstProbability,joint:ctx.rawMoment[i],compressed:m[i],unresolved:c.unresolved,deterministic:c.deterministic})),dynamicMAE:m.length>n?m.slice(n).reduce((s,x,i)=>s+Math.abs(x-ctx.rawMoment[n+i]),0)/(m.length-n):0};
 }
 ctx.hypothesisMs=performance.now()-started;return final;
}
