// Shadow-only, public historical Speed evidence. Constraints are on investment
// and Nature, not on the effective stat of a temporary battle form.
import {isDeepStrictEqual} from 'node:util';
import {solveSpeedConstraints as solveReference} from './doubles-speed-evidence-v2.2.mjs';
import {knowledgeID as id} from './doubles-knowledge.mjs';
import {findRegisteredForm} from '../battle/form-identity.mjs';
import {buildSpeedDistribution,rebaseSpeedDistribution,speedModifierContext,effectiveSpeed,aggregateSpeed,observeSpeedBoard,compareSpeedDistributions} from './doubles-speed.mjs';
import {abilityAnnouncement,entryAnnouncementEligible,entryAbilityBracket,residualAnnouncement} from './doubles-speed-brackets.mjs';
export const SPEED_EVIDENCE_REVISION='speed-evidence-2.3';
const sides=['p1','p2'],key=(side,p)=>side+':'+p.id,investment=c=>c.nature+':'+c.sp;
const flag=(o,k)=>Object.entries(o||{}).some(([n,v])=>id(n)===k&&!!v);
const orderAbilities=new Set(['prankster','galewings','triage','stall','myceliummight','quickdraw','dancer']);
const orderItems=new Set(['quickclaw','custapberry','laggingtail','fullincense']);
const orderVolatiles=new Set(['quash','afteryou','round','pledge','custapberry','quickclaw','quickdraw','dancer','instruct','lockedmove','twoturnmove','mustrecharge','recharge','truant','encore','disable','torment','taunt','imprison']);
const direct=e=>e.tag==='move'&&!e.args.slice(1).some(x=>/^\[from\]|^\[still\]/i.test(x));
const moveData=(dex,e)=>dex.moves.get(e.args[0]||'');
const alive=p=>p&&!p.fainted;
const inc=(o,k)=>{o[k]=(o[k]||0)+1;};
const normalize=xs=>{const mass=xs.reduce((n,c)=>n+c.probability,0);return xs.map(c=>({...c,probability:c.probability/mass}));};
function sheetEntries(view){
 // Only the initially public registered sheet is used retrospectively.
 // Current revealed items/abilities are NEVER projected backwards.
 const m=new Map();for(const p of view.opponent.pokemon||[])if(p.sheet&&!p.identityUncertain)m.set(id(p.sheet.species),p.sheet);
 return [...m.values()];
}
function historicalPokemon(dex,mon,side,ownSide,sets,sheets,mode){
 if(!mon||!mon.id)return null;
 const own=side===ownSide,registration=own?findRegisteredForm(dex,mon,sets):mode==='closed'?null:findRegisteredForm(dex,mon,sheets);
 const species=mon.species,form=dex.species.get(species),registeredSpecies=registration?.species||mon.registeredSpecies||species;
 const registeredAbility=registration?.ability,abilities=[...new Set(Object.values(form.abilities||{}))];
 const changed=id(species)!==id(registeredSpecies);
 const natural=changed&&abilities.length===1?abilities[0]:registeredAbility;
 const ability=mon.ability||natural;
 const p={...mon,observationId:mon.id,registeredSpecies,boosts:{spe:mon.speedStage||0},revealedItem:mon.item,revealedAbility:ability};
 if(own){if(!registration)return null;p.item=mon.itemRemoved?'':mon.item??registration.item??'';p.ability=ability||'';}
 else if(registration)p.sheet=registration;
 return {p,ownSet:own?registration:undefined,side:own?'own':'opponent',registration};
}
// The ledger is built from protocol identities even on the observer's own side.
// A private current request is not a historical identity oracle. In a team
// with Illusion, an apparent own non-Illusion actor may actually be Zoroark.
// Until the entry is explicitly revealed, do not use it for hard constraints.
// This intentionally sacrifices some valid own-side evidence on Illusion teams.
function ownIdentityAmbiguous(x,ownSide,sets,events){
 if(x.physicalSide!==ownSide||!sets.some(s=>id(s.ability)==='illusion'))return false;
 const entry=events.findLast(e=>e.side===ownSide&&e.actorId===x.p.id&&['switch','drag','replace'].includes(e.tag));
 return entry?.tag!=='replace';
}
function eventBoard(dex,ctx,view,sets,sheets,actorEvents){
 const out=new Map(),mode=view.sheetMode||'open';
 for(const side of sides)for(const mon of ctx.board[side]||[])if(alive(mon)){
  const x=historicalPokemon(dex,mon,side,view.perspective,sets,sheets,mode);if(x)out.set(key(side,mon),{...x,physicalSide:side});
 }
 const board=[...out.values()].map(x=>({pokemon:x.p,side:x.side}));
 for(const x of out.values()){
  const events=actorEvents(x.p.id);
  x.context=speedModifierContext({dex,pokemon:x.p,side:x.side,mode,field:ctx.field,conditions:ctx.sideConditions[x.physicalSide],board,events});
  // Do not certify historical context if it relies on untracked changes.
  const prior=events,entry=prior.findLastIndex(e=>['switch','drag','replace'].includes(e.tag));
  if(prior.slice(entry+1).some(e=>['-endability','-transform','-copyboost','-swapboost'].includes(e.tag)))x.context.unresolved.push('ambiguous-historical-state');
  if(x.p.identityUncertain||ownIdentityAmbiguous(x,view.perspective,sets,events))x.context.unresolved.push('ambiguous-identity');
  const p={...x.p,species:x.p.registeredSpecies};delete p.stats;
  x.domain=buildSpeedDistribution({dex,pokemon:p,side:x.side,mode,ownSet:x.ownSet});
  if(x.domain.candidates.some(c=>c.sp===null||c.nature===null))x.context.unresolved.push('missing-investment');
  x.current=rebaseSpeedDistribution(dex,x.domain,x.p.species);
 }
 return out;
}
function signature(board,field,actors=null){
 return JSON.stringify([flag(field?.conditions,'trickroom'),[...board].filter(([k])=>!actors||actors.includes(k)).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,x.p.species,x.p.identityUncertain,x.p.transformed,x.context.stage,x.context.multiplier,x.context.par,x.context.ability,x.context.item,x.context.unresolved, Object.keys(x.p.volatiles||{}).filter(v=>orderVolatiles.has(id(v))).sort()])]);
}
function unsafeOrdering(dex,board,actors){
 return [...board].some(([k,x])=>{const ability=dex.abilities?.get?.(x.context.ability),item=dex.items?.get?.(x.context.item),global=['onAnyModifyPriority','onAllyModifyPriority','onFoeModifyPriority','onSourceModifyPriority','onAnyFractionalPriority'];return x.context.ability==='dancer'||global.some(h=>ability?.[h]||item?.[h])||actors.includes(k)&&(x.context.unresolved.length||orderAbilities.has(x.context.ability)||orderItems.has(x.context.item)||dex.abilities?.get?.(x.context.ability)?.onModifyPriority||dex.abilities?.get?.(x.context.ability)?.onFractionalPriority||dex.items?.get?.(x.context.item)?.onFractionalPriority||Object.keys(x.p.volatiles||{}).some(v=>orderVolatiles.has(id(v))));});
}
function eventKey(e){return e.side&&e.actorId?e.side+':'+e.actorId:null;}
function relation(e1,e2,board,room,kind,metadata={}){
 const a=eventKey(e1),b=eventKey(e2),x=board.get(a),y=board.get(b);
 if(!a||!b||a===b||!x||!y||x.side==='own'&&y.side==='own'||x.domain.unresolved.length||y.domain.unresolved.length||x.current.unresolved.length||y.current.unresolved.length||x.context.unresolved.length||y.context.unresolved.length||!x.current.candidates.length||!y.current.candidates.length)return null;
 const map=z=>Object.fromEntries(z.current.candidates.map(c=>[investment(c),effectiveSpeed(c.speed,z.context)]));
 return {id:kind+':'+e1.sequence+':'+e2.sequence,kind,turn:e2.turn,earlier:a,later:b,earlierSpecies:x.p.species,laterSpecies:y.p.species,earlierRegistered:x.p.registeredSpecies,laterRegistered:y.p.registeredSpecies,events:[e1.sequence,e2.sequence],raw:[e1.raw,e2.raw],trickRoom:room,earlierSpeeds:map(x),laterSpeeds:map(y),domains:[x.domain,y.domain],relation:room?'<=':'>=',...metadata};
}
// For a weak inequality, a candidate has support iff it is compatible
// with the extremum of the other domain. Missing/nonfinite mappings never
// provide support. Preserve candidate order and exact ties.
function extremum(xs,speeds,min){
 let best=min?Infinity:-Infinity;
 for(const c of xs){const v=speeds[investment(c)];if(Number.isFinite(v))best=min?Math.min(best,v):Math.max(best,v);}
 return best;
}
function revise(r,a,b){
 const v=extremum(b,r.laterSpeeds,!r.trickRoom);
 const na=a.filter(c=>{const s=r.earlierSpeeds[investment(c)];return Number.isFinite(s)&&Number.isFinite(v)&&(r.trickRoom?s<=v:s>=v);});
 const w=extremum(na,r.earlierSpeeds,r.trickRoom);
 const nb=b.filter(c=>{const s=r.laterSpeeds[investment(c)];return Number.isFinite(s)&&Number.isFinite(w)&&(r.trickRoom?w<=s:w>=s);});
 return [na,nb];
}
function freshSolver(){
 return {domains:new Map(),accepted:[],contradictions:[],narrowing:0,registrations:new Map(),adjacency:new Map(),relations:[]};
}
// Previous domains are already arc-consistent. Only a newly inserted edge
// and edges incident to a changed domain need revisiting. A failed trial
// never changes accepted domains, registrations or the dependency graph.
function propagate(trial,r,adjacency,metrics){
 const queue=[r],queued=new Set(queue);
 const enqueue=edge=>{if(!queued.has(edge)){queued.add(edge);queue.push(edge);}};
 const changed=k=>{for(const edge of adjacency.get(k)||[])enqueue(edge);if(k===r.earlier||k===r.later)enqueue(r);};
 for(let i=0;i<queue.length;i++){
  const edge=queue[i];queued.delete(edge);
  if(metrics)metrics.constraintVisits++;
  const a=trial.get(edge.earlier),b=trial.get(edge.later),[na,nb]=revise(edge,a,b);
  if(!na.length||!nb.length)return false;
  if(na.length!==a.length){trial.set(edge.earlier,na);changed(edge.earlier);}
  if(nb.length!==b.length){trial.set(edge.later,nb);changed(edge.later);}
 }
 return true;
}
function advanceSolver(state,relations,metrics){
 // Self edges cannot arise from the extractor; retain the legacy public
 // solver semantics for synthetic callers that nevertheless supply one.
 if(relations.some(r=>r.earlier===r.later))return solveReference(relations);
 for(const r of relations.slice(state.relations.length)){
  const reg=[[r.earlier,r.earlierRegistered],[r.later,r.laterRegistered]];
  state.relations.push(r);if(metrics)metrics.relationsProcessed++;
  if(reg.some(([k,s])=>s&&state.registrations.has(k)&&id(s)!==id(state.registrations.get(k)))){
   state.contradictions.push({id:r.id,kind:r.kind,turn:r.turn,raw:r.raw,reason:'identity-changed'});continue;
  }
  const trial=new Map(state.domains);
  for(const [i,k] of [r.earlier,r.later].entries())if(!trial.has(k))trial.set(k,r.domains[i].candidates);
  const before=[...trial.values()].reduce((n,x)=>n+x.length,0);
  if(!propagate(trial,r,state.adjacency,metrics)){state.contradictions.push({id:r.id,kind:r.kind,turn:r.turn,raw:r.raw});continue;}
  const removed=before-[...trial.values()].reduce((n,x)=>n+x.length,0);
  if(removed)state.narrowing++;
  state.domains=trial;
  for(const [k,s] of reg){if(s)state.registrations.set(k,s);const edges=state.adjacency.get(k)||[];edges.push(r);state.adjacency.set(k,edges);}
  state.accepted.push({...r,removed});
 }
 return state;
}
export function solveSpeedConstraints(relations){
 const {domains,accepted,contradictions,narrowing}=advanceSolver(freshSolver(),relations);
 return {domains,accepted,contradictions,narrowing};
}
// Index the exact actorId filter used by 2.2. Prefix cutoff remains the
// original sequence comparison, not a turn approximation.
function indexEvents(events,index=new Map(),start=0){
 for(let i=start;i<events.length;i++){const e=events[i],a=index.get(e.actorId)||[];a.push(e);index.set(e.actorId,a);}
 return index;
}
function actorPrefix(index,actorId,sequence,after,ordered){
 const a=index.get(actorId)||[];
 if(!ordered)return a.filter(e=>after?e.sequence<=sequence:e.sequence<sequence);
 let lo=0,hi=a.length;while(lo<hi){const mid=(lo+hi)>>>1;if(after?a[mid].sequence<=sequence:a[mid].sequence<sequence)lo=mid+1;else hi=mid;}
 return a.slice(0,lo);
}
const orderedEvents=events=>events.every((e,i)=>Number.isFinite(e.sequence)&&(!i||events[i-1].sequence<e.sequence));
export function extractSpeedEvidence(args){return extract(args);}
function extract({dex,view,sets=[]},persistent=null){
 const events=persistent?.events??view.battleEvents??[],sheets=persistent?.inputs.sheets??sheetEntries(view),relations=[],skipped={},rejected=[],announcements={},residualCandidates={},cache=persistent?.boards??new Map(),usedAnnouncements=new Set();
 const index=persistent?.index??indexEvents(events),ordered=persistent?true:orderedEvents(events),metrics=persistent?.metrics;
 const boardAt=(e,after=false)=>{const k=e.sequence+':'+Number(after);if(!cache.has(k)){if(metrics)metrics.contextMisses++;const ctx=after?e.after:e.before;cache.set(k,eventBoard(dex,ctx,view,sets,sheets,actor=>actorPrefix(index,actor,e.sequence,after,ordered)));}else if(metrics)metrics.contextHits++;return cache.get(k);};
 const kindFor=(a,b)=>a.effect==='intimidate'&&b.effect==='intimidate'?'opening-intimidate':'entry-ability';
 const globalMoves=new Set(['afteryou','quash','instruct','round','firepledge','waterpledge','grasspledge','pursuit','allyswitch','shelltrap','focuspunch','beakblast','metronome','assist','copycat','naturepower','mefirst','mirrormove','snatch','magiccoat']);
 const hazardousTags=new Set(['drag','replace','swap','-transform','-endability','-copyboost','-swapboost']);
 const unsupportedBoosts=new Set(['-copyboost','-swapboost']);
 const contextSummary=(b,k)=>{const x=b?.get(k);return x?{species:x.p.species,registeredSpecies:x.p.registeredSpecies,stage:x.context.stage,multiplier:x.context.multiplier,par:x.context.par,item:x.context.item,ability:x.context.ability,unresolved:x.context.unresolved,identityUncertain:!!x.p.identityUncertain}:null;};
 const changeEvents=(interval,actors)=>interval.filter(e=>e.tag!=='move'&&e.tag!==''&&signature(boardAt(e),e.before.field,actors)!==signature(boardAt(e,true),e.after.field,actors)).map(e=>({sequence:e.sequence,raw:e.raw}));
 function reject(reason,a,b,kind,board,meta={}){
  inc(skipped,reason);
  rejected.push({reason,kind,turn:b?.turn??a?.turn,events:[a?.sequence,b?.sequence].filter(Number.isFinite),raw:[a?.raw,b?.raw].filter(Boolean),actors:[a,b].filter(Boolean).map(e=>({id:eventKey(e),actor:e.actor,context:contextSummary(board,eventKey(e))})),...meta});
 }
 function emit(a,b,board,room,kind,meta={}){
  const r=relation(a,b,board,room,kind,meta);
  if(r)relations.push(r);else reject('unresolved-or-own-only',a,b,kind,board,meta);
 }
 // All announcement forms are classified, even non-entry announcements.
 // An announcement is not by itself evidence of a speed-sorted callback.
 const abilityEvents=events.map(e=>({e,a:abilityAnnouncement(e,dex)})).filter(x=>x.a);
 for(const {a} of abilityEvents)inc(announcements,a.effect);
 function entryBatch(entries,tail,opening){
  if(entries.length<2)return;
  const last=entries.at(-1),keys=new Set(entries.map(eventKey)),actors=[];
  if(keys.size!==entries.length||keys.has(null))return;
  // runSwitch drains consecutive runSwitch actions. Ordinary voluntary switches
  // run separately; only opening and contiguous forced replacements of fainted
  // slots are eligible. For later replacements still restrict to first-ever entrants.
  // switchIn queues runSwitch via BattleQueue.insertChoice, which calls
  // choice.pokemon.updateSpeed() immediately, after the public switch line.
  // The later fieldEvent uses that cached ACTION Speed, not storedStats.spe.
  // Reconstruct each entrant's own insertion-time board, not the completed
  // board or the board after weather/terrain abilities have fired.
  if(!opening&&entries.some(e=>!e.before.board[e.side]?.[e.slot]?.fainted||events.some(x=>x.sequence<e.sequence&&['switch','drag','replace'].includes(x.tag)&&eventKey(x)===eventKey(e))))return;
  if(opening&&entries.length!==4)return;
  const board=boardAt(last,true),seen=new Set(),entryBoard=new Map(),entryEvents=new Map();
  for(const e of entries){const k=eventKey(e),x=boardAt(e,true).get(k);if(x){entryBoard.set(k,x);entryEvents.set(k,e);}}
  for(const e of tail){
   const a=abilityAnnouncement(e,dex);if(!a)continue;
   const k=eventKey(a.event);
   if(!keys.has(k)||seen.has(k))continue;
   const x=board.get(k),br=entryAbilityBracket(dex,a.effect);
   // Source must be the entrant's actual public natural/registered ability
   // at the batch start, not a later acquired ability or nested reaction.
   if(!x||x.context.ability!==a.effect||!entryAnnouncementEligible(a)||!br){
    reject('entry-handler-unresolved',a.event,null,'entry-ability',board,{ability:a.effect});continue;
   }
   seen.add(k);usedAnnouncements.add(e.sequence);actors.push({...a,bracket:br});
  }
  for(let i=0;i<actors.length;i++)for(let j=i+1;j<actors.length;j++){
   const a=actors[i],b=actors[j],pair=[eventKey(a.event),eventKey(b.event)],meta={bracket:a.bracket,otherBracket:b.bracket,abilities:[a.effect,b.effect],batch:entries.map(e=>e.sequence),speedBasis:'cached-entry-effective',entrySnapshots:pair.map(k=>{const e=entryEvents.get(k);return {sequence:e?.sequence??null,context:contextSummary(entryBoard,k),trickRoom:e?flag(e.after.field.conditions,'trickroom'):null};})};
   if(a.bracket.key!==b.bracket.key){reject('different-entry-bracket',a.event,b.event,'entry-ability',board,meta);continue;}
   // A new form/ability/identity before either entry announcement can invalidate
   // the cached stat or handler association. Weather/terrain changes *inside*
   // this batch don't reorder the already-sorted SwitchIn handlers.
   const interval=tail.filter(e=>e.sequence<=b.event.sequence);
   if(interval.some(e=>pair.includes(eventKey(e))&&(['detailschange','-formechange','-mega','-transform','replace','faint','-endability','-enditem'].includes(e.tag)||e.tag==='-item'&&!abilityAnnouncement(e,dex)))||interval.some(e=>e.tag==='-ability'&&pair.includes(eventKey(e))&&id(e.args[0])!==board.get(eventKey(e))?.context.ability)){
    reject('entry-context-change',a.event,b.event,'entry-ability',board,meta);continue;
   }
   // Both cached action Speeds must use the same sign convention. If Trick
   // Room changed between insertions, this weak inequality cannot represent
   // the comparison. A change inside the sorted handler batch is irrelevant.
   const [first,second]=meta.entrySnapshots;
   if(!first.context||!second.context||first.trickRoom!==second.trickRoom){reject('entry-snapshot-unresolved',a.event,b.event,'entry-ability',entryBoard,meta);continue;}
   emit(a.event,b.event,entryBoard,first.trickRoom,opening?kindFor(a,b):'replacement-ability',meta);
  }
 }
 function residualBatch(segment,marker,end){
  if(!marker){for(const e of segment)if(e.tag==='-heal'||e.tag==='-damage')reject('residual-boundary-unresolved',e,null,'residual-order',null);return;}
  const board=boardAt(marker,true),field=marker.after.field,room=flag(field.conditions,'trickroom'),acts=[],seen=new Set();
  let weatherTick=false;
  for(const e of segment){
   if(e.tag==='-weather'&&e.args.includes('[upkeep]'))weatherTick=true;
   if(e.tag==='-weather'&&!e.args.includes('[upkeep]'))weatherTick=false;
   if(!['-heal','-damage','-boost','-unboost','-status','-curestatus','-activate','-start','-end'].includes(e.tag))continue;
   const a=residualAnnouncement(dex,e,board.get(eventKey(e)),field,weatherTick);
   if(!a){if(e.tag==='-heal'||e.tag==='-damage'||abilityAnnouncement(e,dex))reject('residual-handler-unresolved',e,null,'residual-order',board);continue;}
   if(a.bracket.category==='residual')weatherTick=false;
   inc(residualCandidates,a.type+':'+a.effect);
   const k=eventKey(e)+':'+a.bracket.key+':'+a.effect;if(seen.has(k))continue;seen.add(k);acts.push(a);
   if(a.type==='ability')usedAnnouncements.add(e.sequence);
  }
  for(let i=0;i<acts.length;i++)for(let j=i+1;j<acts.length;j++){
   const a=acts[i],b=acts[j],meta={bracket:a.bracket,otherBracket:b.bracket,effects:[a.type+':'+a.effect,b.type+':'+b.effect],batch:[marker.sequence,end.sequence],speedBasis:'residual-start'};
   if(eventKey(a.event)===eventKey(b.event))continue;
   if(a.bracket.key!==b.bracket.key){reject('different-residual-bracket',a.event,b.event,'residual-order',board,meta);continue;}
   const pair=[eventKey(a.event),eventKey(b.event)];
   if(segment.some(e=>e.sequence<=b.event.sequence&&pair.includes(eventKey(e))&&(hazardousTags.has(e.tag)||['-ability','-item','-enditem','detailschange','-formechange','-mega'].includes(e.tag)))){
    reject('residual-identity-change',a.event,b.event,'residual-order',board,meta);continue;
   }
   emit(a.event,b.event,board,room,'residual-order',meta);
  }
 }
 let initial=[],turnEvents=[],turnStart=null,openingDone=false;
 for(const e of events){
  if(e.tag==='turn'){
   if(!openingDone){
    const entries=initial.filter(x=>x.tag==='switch'),last=entries.at(-1);
    entryBatch(entries,initial.filter(x=>x.sequence>(last?.sequence??Infinity)),true);openingDone=true;
   }
   turnStart=e;turnEvents=[];continue;
  }
  if(!turnStart){initial.push(e);continue;}
  turnEvents.push(e);
  if(e.tag==='upkeep'){
   // Pinned runAction('residual') writes a blank public protocol line,
   // updates Speed, executes fieldEvent('Residual'), then writes upkeep.
   // Last blank before upkeep is the residual anchor (not a turnLoop blank).
   const marker=turnEvents.slice(0,-1).findLast(x=>x.tag==='');
   const segment=turnEvents.filter(x=>x.sequence>(marker?.sequence??turnStart.sequence)&&x.sequence<e.sequence);
   if(!segment.some(x=>['move','cant','switch','drag','replace'].includes(x.tag)))residualBatch(segment,marker,e);
   else reject('residual-boundary-unresolved',marker,e,'residual-order',null);
   continue;
  }
  if(e.tag!=='move'||!direct(e)){
   if(e.tag==='move')reject('called-move',e,null,'move-order',null);
   continue;
  }
  // Every earlier direct action, not only the previous move. The earlier
  // action's pre-context is the ordering snapshot; the later actor was still
  // pending then. Require pair-stable context through both actions, and a
  // stable snapshot from the last preceding dispatch/turn marker. This also
  // permits unrelated fainting, boosts and switch-outs. A changed compared
  // actor remains deferred until a fresh stable epoch.
  const moves=turnEvents.filter(x=>x.tag==='move'&&x.sequence<e.sequence);
  for(const earlier of moves){
   const pair=[eventKey(earlier),eventKey(e)],b=boardAt(earlier),ma=moveData(dex,earlier),mb=moveData(dex,e);
   const meta={priority:[ma.priority??null,mb.priority??null],nonconsecutive:moves.at(-1)!==earlier,bracket:{category:'move',priority:ma.priority??null},speedBasis:'earlier-dispatch'};
   if(!direct(earlier)||!ma.exists||!mb.exists||!Number.isInteger(ma.priority)||ma.priority!==mb.priority||ma.onModifyPriority||mb.onModifyPriority){reject('priority-or-called-move',earlier,e,'move-order',b,meta);continue;}
   if(pair.includes(null)||pair[0]===pair[1]||unsafeOrdering(dex,b,pair)){reject('ambiguous-turn-order',earlier,e,'move-order',b,meta);continue;}
   // Queue-changing mechanics have a turn-wide impact; other called moves
   // are not themselves evidence but don't automatically poison all pairs.
   if(turnEvents.some(x=>x.sequence<=e.sequence&&(x.tag==='move'&&globalMoves.has(id(x.args[0]))||x.tag==='-activate'&&/quash|after you|dancer|instruct|round|pledge/i.test(x.raw)||x.tag==='-activate'&&pair.includes(eventKey(x))&&/quick claw|quick draw|custap/i.test(x.raw)))){
    reject('nonstandard-order',earlier,e,'move-order',b,meta);continue;
   }
   // Conservative turn-start anchor unless an earlier direct dispatch has
   // already established a new epoch with stable actors. Use both pre/after
   // snapshots; this guards against beforeMove effects and hidden queue shifts.
   const previous=moves.filter(x=>x.sequence<earlier.sequence&&direct(x)).at(-1),anchor=previous||turnStart,anchorAfter=!previous;
   const interval=turnEvents.filter(x=>x.sequence>anchor.sequence&&x.sequence<=e.sequence),prefix=interval.filter(x=>x.sequence<=earlier.sequence),afterDispatch=interval.filter(x=>x.sequence>earlier.sequence),sig=signature(b,earlier.before.field,pair);
   const startSig=signature(boardAt(anchor,anchorAfter),anchorAfter?anchor.after.field:anchor.before.field,pair);
   const changes=changeEvents(interval,pair);
   const hazard=interval.some(x=>hazardousTags.has(x.tag)&&(pair.includes(eventKey(x))||x.tag==='swap'||unsupportedBoosts.has(x.tag)));
   const repeat=turnEvents.some(x=>x.tag==='move'&&x.sequence!==earlier.sequence&&x.sequence!==e.sequence&&pair.includes(eventKey(x)));
   const laterActor=pair[1],laterStart=b.get(laterActor),laterEnd=boardAt(e).get(laterActor);
   // The earlier dispatch proves order against all still-pending ordinary
   // actions at THAT instant. Changes caused by the earlier/intervening
   // moves need not invalidate the inequality. But the later action must
   // remain the same ordinary queue action, not be replaced/reinserted.
   const unsafeAfter=afterDispatch.some(x=>pair.includes(eventKey(x))&&(
     ['switch','drag','replace','detailschange','-formechange','-mega','-transform','-endability','-ability','-item','-enditem','faint','cant'].includes(x.tag)||
     ['-start','-end','-activate','-singleturn','-singlemove'].includes(x.tag)&&/encore|disable|taunt|torment|choice|lockedmove|recharge|instruct|quash|after you|quick claw|quick draw|custap|dancer|sky drop|uproar|imprison|rage powder|follow me/i.test(x.raw)
   ));
   const stillPending=laterStart&&laterEnd&&laterStart.p.species===laterEnd.p.species&&laterStart.context.ability===laterEnd.context.ability&&laterStart.context.item===laterEnd.context.item&&!unsafeOrdering(dex,boardAt(e),[laterActor]);
   if(hazard||repeat||unsafeAfter||!stillPending||startSig!==sig||!prefix.every(x=>signature(boardAt(x),x.before.field,pair)===sig)){
    reject('turn-context-change',earlier,e,'move-order',b,{...meta,anchor:anchor.sequence,changes});continue;
   }
   const changedAfter=changes.filter(x=>x.sequence>earlier.sequence);
   emit(earlier,e,b,flag(earlier.before.field.conditions,'trickroom'),'move-order',{...meta,changedAfterDispatch:changedAfter});
  }
 }
 // Forced replacement batches can happen after upkeep, before the next turn.
 // Never group ordinary voluntary switches or drag events. A contiguous run
 // of switch messages (allow blank markers) followed by announcements is a
 // candidate batch; verify each outgoing slot was fainted.
 for(let i=0;i<events.length;i++){
  const e=events[i];if(e.tag!=='switch'||e.turn===0||!e.before.board[e.side]?.[e.slot]?.fainted)continue;
  const entries=[e];let j=i+1;
  while(j<events.length&&['switch',''].includes(events[j].tag)){if(events[j].tag==='switch')entries.push(events[j]);j++;}
  const tail=[];for(let k=j;k<events.length&&!['turn','move','cant','switch','drag','replace','upkeep',''].includes(events[k].tag);k++)tail.push(events[k]);
  entryBatch(entries,tail,false);i=j-1;
 }
 for(const {e,a} of abilityEvents)if(!usedAnnouncements.has(e.sequence))reject('ability-not-in-verified-bracket',a.event,null,'ability-announcement',null,{ability:a.effect,tag:a.tag});
 relations.sort((a,b)=>a.events[1]-b.events[1]||a.events[0]-b.events[0]);
 return {relations,skipped,rejected,announcements,residualCandidates};
}
function filterDistribution(d,allowed){
 const keep=d.candidates.filter(c=>allowed.has(investment(c)));
 if(!keep.length)return null;
 const candidates=normalize(keep);
 return {...d,candidates,...(d.values?{values:aggregateSpeed(candidates)}:{})};
}
function applyHistorical({dex,view,sets=[],baseline},extracted,solved){
 const original=baseline||observeSpeedBoard({dex,view,sets}),applicationErrors=[],firstByIdentity=new Map();
 for(const r of solved.accepted)for(const k of [r.earlier,r.later])if(!firstByIdentity.has(k))firstByIdentity.set(k,r);
 const enemy=view.perspective==='p1'?'p2':'p1';
 const opponent=original.opponent.map(x=>{
  const k=x&&enemy+':'+x.observationId,candidates=k&&solved.domains.get(k);if(!candidates||x.base.unresolved.length||x.effective.unresolved.includes('illusion'))return x;
 const first=firstByIdentity.get(k),registered=first?.[first.earlier===k?'earlierRegistered':'laterRegistered'];if(registered&&id(registered)!==id(x.registeredSpecies)){applicationErrors.push({id:x.observationId,species:x.species,reason:'identity-changed'});return x;}
  const allowed=new Set(candidates.map(investment)),base=filterDistribution(x.base,allowed),effective=filterDistribution(x.effective,allowed);
  if(!base||!effective){applicationErrors.push({id:x.observationId,species:x.species});return x;}
  return {...x,base,effective};
 });
 const comparisons=original.own.flatMap(a=>a?opponent.flatMap(b=>b?[{ownSlot:a.slot,opponentSlot:b.slot,...compareSpeedDistributions(a.effective,b.effective,{trickRoom:original.trickRoom})}]:[]):[]);
 const domains=[...solved.domains].map(([id,candidates])=>{const r=firstByIdentity.get(id);return {id,candidates:normalize(candidates),registeredSpecies:r?.[r.earlier===id?'earlierRegistered':'laterRegistered']};});
 return {board:{...original,opponent,comparisons},revision:SPEED_EVIDENCE_REVISION,domains,evidence:solved.accepted.map(({domains,...r})=>r),contradictions:[...solved.contradictions],narrowing:solved.narrowing,skipped:extracted.skipped,rejected:extracted.rejected,announcements:extracted.announcements,residualCandidates:extracted.residualCandidates,applicationErrors};
}

// Reuse one validated extraction for multiple cognition levels. Filter BEFORE
// propagation, so an unrecognized edge cannot narrow any retained domain.
export function conditionSpeedEvidence(args,extracted,recognize=()=>true,runtime){
 const relations=extracted.relations.filter(recognize),ts=performance.now(),solved=solveSpeedConstraints(relations);if(runtime){runtime.constraintSolveMs=(runtime.constraintSolveMs||0)+performance.now()-ts;runtime.recognizedRelations=relations.length;}const t=performance.now(),out=applyHistorical(args,extracted,solved);if(runtime)runtime.applyHistoricalMs=(runtime.applyHistoricalMs||0)+performance.now()-t;return out;
}
// Stateless API is still available for independent observations.
export function observeHistoricalSpeed(args){
 const extracted=extractSpeedEvidence(args),solved=solveSpeedConstraints(extracted.relations);
 return applyHistorical(args,extracted,solved);
}
// Cache only public ledger snapshots and the observer's own sets. No oracle
// input, no global mutable cache, no cross-battle or cross-perspective reuse.
// The tracker clones snapshots; equality therefore cannot depend on identity.
// The complete prior prefix is checked, including before/after contexts and
// undefined fields. Changed sheets, truncation, rewrites and identity changes
// reflected in those inputs force a clean rebuild.
const samePrefix=(old,next)=>old.length<=next.length&&old.every((v,i)=>isDeepStrictEqual(v,next[i]));
function freezeDeep(x){
 if(x&&typeof x==='object'&&!Object.isFrozen(x)){for(const v of Object.values(x))freezeDeep(v);Object.freeze(x);}
 return x;
}
export function createHistoricalSpeedEngine({dex,maxEvents=2048}={}){
 if(!dex||!Number.isInteger(maxEvents)||maxEvents<1)throw Error('Invalid historical Speed engine configuration');
 const metrics={calls:0,resets:0,oversizeFallbacks:0,contextHits:0,contextMisses:0,unchangedExtractions:0,solverRebuilds:0,relationsProcessed:0,constraintVisits:0,peakEvents:0,peakBoards:0};
 let state=null,solver=freshSolver(),last=null;
 const reset=()=>{state=null;solver=freshSolver();metrics.resets++;};
 function observe({view,sets=[],baseline}){
  const args={dex,view,sets,baseline},events=view.battleEvents||[],inputs={perspective:view.perspective,mode:view.sheetMode||'open',sets,sheets:sheetEntries(view)};
  const begin=performance.now();metrics.calls++;
  const cacheable=events.length<=maxEvents&&orderedEvents(events);
  if(!cacheable){
   if(state)reset();metrics.oversizeFallbacks++;
   const t=performance.now(),extracted=extractSpeedEvidence(args),u=performance.now(),solved=solveSpeedConstraints(extracted.relations),v=performance.now(),out=applyHistorical(args,extracted,solved);
   last={validation:t-begin,extraction:u-t,solving:v-u,application:performance.now()-v,events:events.length,unchanged:false,fallback:true};return out;
  }
  if(state&&(!isDeepStrictEqual(state.inputs,inputs)||!samePrefix(state.events,events)))reset();
  if(!state)state={inputs:structuredClone(inputs),events:[],index:new Map(),boards:new Map(),extracted:null,metrics};
  const previous=state.events.length,unchanged=!!state.extracted&&previous===events.length;
  if(previous<events.length){state.events.push(...structuredClone(events.slice(previous)));indexEvents(state.events,state.index,previous);}
  metrics.peakEvents=Math.max(metrics.peakEvents,state.events.length);
  const t=performance.now();
  if(unchanged)metrics.unchangedExtractions++;
  else state.extracted=freezeDeep(extract({...args,sets:state.inputs.sets},state));
  const extracted=state.extracted,u=performance.now();
  if(!unchanged){
   if(!samePrefix(solver.relations,extracted.relations)){solver=freshSolver();metrics.solverRebuilds++;}
   solver=advanceSolver(solver,extracted.relations,metrics);
  }
  metrics.peakBoards=Math.max(metrics.peakBoards,state.boards.size);
  const v=performance.now(),out=applyHistorical(args,extracted,solver);
  last={validation:t-begin,extraction:u-t,solving:v-u,application:performance.now()-v,events:events.length,unchanged,fallback:false};
  return out;
 }
 // Returned cached diagnostics are read-only; current-board objects are
 // rebuilt per request. Drop the instance at battle end, or clear explicitly.
 return {observe,clear:reset,metrics,get last(){return last;}};
}

export function createSpeedEvidenceCache({dex,maxEvents=2048}={}){
 let state=null;const metrics={calls:0,contextHits:0,contextMisses:0,resets:0,unchangedExtractions:0,oversizeFallbacks:0};
 return {extract({view,sets=[]}){
  metrics.calls++;
  const events=view.battleEvents||[],inputs={perspective:view.perspective,mode:view.sheetMode||'open',sets,sheets:sheetEntries(view)};
  if(events.length>maxEvents||!orderedEvents(events)){state=null;metrics.oversizeFallbacks++;return extractSpeedEvidence({dex,view,sets});}
  if(state&&(!isDeepStrictEqual(state.inputs,inputs)||!samePrefix(state.events,events))){state=null;metrics.resets++;}
  if(!state)state={inputs:structuredClone(inputs),events:[],index:new Map(),boards:new Map(),extracted:null,metrics};
  const previous=state.events.length;if(state.extracted&&previous===events.length){metrics.unchangedExtractions++;return state.extracted;}
  state.events.push(...structuredClone(events.slice(previous)));indexEvents(state.events,state.index,previous);
  state.extracted=freezeDeep(extract({dex,view,sets:state.inputs.sets},state));return state.extracted;
 },metrics,clear(){state=null;}};
}
