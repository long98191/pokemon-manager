// Shadow-only, public historical Speed evidence. Constraints are on investment
// and Nature, not on the effective stat of a temporary battle form.
import {knowledgeID as id} from '../doubles-knowledge.mjs';
import {findRegisteredForm} from '../../battle/form-identity.mjs';
import {buildSpeedDistribution,rebaseSpeedDistribution,speedModifierContext,effectiveSpeed,aggregateSpeed,observeSpeedBoard,compareSpeedDistributions} from '../doubles-speed.mjs';
export const SPEED_EVIDENCE_REVISION='speed-evidence-1';
const sides=['p1','p2'],key=(side,p)=>side+':'+p.id,investment=c=>c.nature+':'+c.sp;
const flag=(o,k)=>Object.entries(o||{}).some(([n,v])=>id(n)===k&&!!v);
const orderAbilities=new Set(['prankster','galewings','triage','stall','myceliummight','quickdraw','dancer']);
const orderItems=new Set(['quickclaw','custapberry','laggingtail','fullincense']);
const orderMoves=new Set(['afteryou','quash','instruct','round','firepledge','waterpledge','grasspledge','pursuit','grassyglide','metronome','assist','copycat','sleeptalk','naturepower','mefirst','mirrormove','snatch','magiccoat','spotlight','allyswitch','shelltrap','focuspunch','beakblast','helpinghand','quickguard','wideguard']);
const orderVolatiles=new Set(['quash','afteryou','round','pledge','custapberry','quickclaw','quickdraw','dancer','instruct','lockedmove','twoturnmove','mustrecharge','recharge','truant']);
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
function eventBoard(dex,ctx,view,sets,sheets,events){
 const out=new Map(),mode=view.sheetMode||'open';
 for(const side of sides)for(const mon of ctx.board[side]||[])if(alive(mon)){
  const x=historicalPokemon(dex,mon,side,view.perspective,sets,sheets,mode);if(x)out.set(key(side,mon),{...x,physicalSide:side});
 }
 const board=[...out.values()].map(x=>({pokemon:x.p,side:x.side}));
 for(const x of out.values()){
  x.context=speedModifierContext({dex,pokemon:x.p,side:x.side,mode,field:ctx.field,conditions:ctx.sideConditions[x.physicalSide],board,events});
  // Do not certify historical context if it relies on untracked changes.
  const prior=events.filter(e=>e.actorId===x.p.id),entry=prior.findLastIndex(e=>['switch','drag','replace'].includes(e.tag));
  if(prior.slice(entry+1).some(e=>['-endability','-transform','-copyboost','-swapboost'].includes(e.tag)))x.context.unresolved.push('ambiguous-historical-state');
  if(x.p.identityUncertain)x.context.unresolved.push('ambiguous-identity');
  const p={...x.p,species:x.p.registeredSpecies};delete p.stats;
  x.domain=buildSpeedDistribution({dex,pokemon:p,side:x.side,mode,ownSet:x.ownSet});
  if(x.domain.candidates.some(c=>c.sp===null||c.nature===null))x.context.unresolved.push('missing-investment');
  x.current=rebaseSpeedDistribution(dex,x.domain,x.p.species);
 }
 return out;
}
function signature(board,field){
 return JSON.stringify([flag(field?.conditions,'trickroom'),[...board].sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,x.p.species,x.p.identityUncertain,x.p.transformed,x.context.stage,x.context.multiplier,x.context.par,x.context.ability,x.context.item,x.context.unresolved, Object.keys(x.p.volatiles||{}).filter(v=>orderVolatiles.has(id(v))).sort()])]);
}
function unsafeOrdering(dex,board,actors){
 return [...board].some(([k,x])=>x.context.ability==='dancer'||actors.includes(k)&&(x.context.unresolved.length||orderAbilities.has(x.context.ability)||orderItems.has(x.context.item)||dex.abilities?.get?.(x.context.ability)?.onModifyPriority||dex.abilities?.get?.(x.context.ability)?.onFractionalPriority||dex.items?.get?.(x.context.item)?.onFractionalPriority||Object.keys(x.p.volatiles||{}).some(v=>orderVolatiles.has(id(v)))));
}
function eventKey(e){return e.side&&e.actorId?e.side+':'+e.actorId:null;}
function relation(e1,e2,board,room,kind){
 const a=eventKey(e1),b=eventKey(e2),x=board.get(a),y=board.get(b);
 if(!a||!b||a===b||!x||!y||x.side==='own'&&y.side==='own'||x.domain.unresolved.length||y.domain.unresolved.length||x.current.unresolved.length||y.current.unresolved.length||x.context.unresolved.length||y.context.unresolved.length)return null;
 const map=z=>Object.fromEntries(z.current.candidates.map(c=>[investment(c),effectiveSpeed(c.speed,z.context)]));
 return {id:kind+':'+e1.sequence+':'+e2.sequence,kind,turn:e2.turn,earlier:a,later:b,earlierSpecies:x.p.species,laterSpecies:y.p.species,earlierRegistered:x.p.registeredSpecies,laterRegistered:y.p.registeredSpecies,events:[e1.sequence,e2.sequence],raw:[e1.raw,e2.raw],trickRoom:room,earlierSpeeds:map(x),laterSpeeds:map(y),domains:[x.domain,y.domain],relation:room?'<=':'>='};
}
const supports=(r,a,b)=>{const x=r.earlierSpeeds[investment(a)],y=r.laterSpeeds[investment(b)];return Number.isFinite(x)&&Number.isFinite(y)&&(r.trickRoom?x<=y:x>=y);};
// Arc consistency retains all globally feasible assignments, though it is
// not complete joint posterior enumeration. No probabilistic independence
// claim is made about two constrained opponents.
function propagate(domains,relations){
 let changed=true;while(changed){changed=false;for(const r of relations){
  const a=domains.get(r.earlier),b=domains.get(r.later);
  const na=a.filter(x=>b.some(y=>supports(r,x,y))),nb=b.filter(y=>na.some(x=>supports(r,x,y)));
  if(!na.length||!nb.length)return false;
  if(na.length!==a.length){domains.set(r.earlier,na);changed=true;}
  if(nb.length!==b.length){domains.set(r.later,nb);changed=true;}
 }}return true;
}
export function solveSpeedConstraints(relations){
 let domains=new Map(),accepted=[],contradictions=[],narrowing=0;const registrations=new Map();
 for(const r of relations){
  const reg=[[r.earlier,r.earlierRegistered],[r.later,r.laterRegistered]];
 if(reg.some(([k,s])=>s&&registrations.has(k)&&id(s)!==id(registrations.get(k)))){contradictions.push({id:r.id,kind:r.kind,turn:r.turn,raw:r.raw,reason:'identity-changed'});continue;}
 const trial=new Map(domains);
  for(const [i,k] of [r.earlier,r.later].entries())if(!trial.has(k))trial.set(k,r.domains[i].candidates);
  const before=[...trial.values()].reduce((n,x)=>n+x.length,0);
  if(!propagate(trial,[...accepted,r])){contradictions.push({id:r.id,kind:r.kind,turn:r.turn,raw:r.raw});continue;}
  const removed=before-[...trial.values()].reduce((n,x)=>n+x.length,0);if(removed)narrowing++;
  domains=trial;for(const [k,s] of reg)if(s)registrations.set(k,s);accepted.push({...r,removed});
 }
 return {domains,accepted,contradictions,narrowing};
}
export function extractSpeedEvidence({dex,view,sets=[]}){
 const events=view.battleEvents||[],sheets=sheetEntries(view),relations=[],skipped={},cache=new Map();
 const boardAt=(e,after=false)=>{const k=e.sequence+':'+Number(after);if(!cache.has(k)){const ctx=after?e.after:e.before;cache.set(k,eventBoard(dex,ctx,view,sets,sheets,events.filter(x=>after?x.sequence<=e.sequence:x.sequence<e.sequence)));}return cache.get(k);};
 // Reconstruct chronologically from immutable public events. A complete
 // replay is intentional in this diagnostic cycle; retries cannot double-count.
 let turnEvents=[],turnStart=null,initial=[],initialDone=false;
 function emit(a,b,board,room,kind){
  const r=relation(a,b,board,room,kind);if(r)relations.push(r);else inc(skipped,'unresolved-or-own-only');
 }
 for(let i=0;i<events.length;i++){
  const e=events[i];
  if(e.tag==='turn'){
   if(!initialDone){
    // Only same-ability activations after ALL four opening entries. The
    // ordinary Intimidate entry bracket is the first supported ability rule.
    const entries=initial.filter(x=>x.tag==='switch'),lastEntry=entries.at(-1);
    const acts=initial.filter(x=>x.tag==='-ability'&&id(x.args[0])==='intimidate'&&!x.args.slice(1).some(a=>/^\[from\]|^\[of\]/i.test(a))&&x.sequence>(lastEntry?.sequence??Infinity));
    if(entries.length===4&&new Set(entries.map(x=>eventKey(x))).size===4&&acts.length>1){
     const first=acts[0],last=acts.at(-1),b=boardAt(first),sig=signature(b,first.before.field);
     const interval=initial.filter(x=>x.sequence>=first.sequence&&x.sequence<=last.sequence);
     const stable=!flag(first.before.field.conditions,'trickroom')&&interval.every(x=>signature(boardAt(x),x.before.field)===sig);
     if(stable&&acts.every(a=>b.get(eventKey(a))?.context.ability==='intimidate'))for(let j=1;j<acts.length;j++)emit(acts[j-1],acts[j],b,false,'opening-intimidate');else inc(skipped,'entry-context-change');
    }
    initialDone=true;
   }
   turnEvents=[];turnStart=e;continue;
  }
  if(!turnStart){initial.push(e);continue;}
  turnEvents.push(e);
  if(e.tag==='move'){
   if(!direct(e)){inc(skipped,'called-move');continue;}
   const earlier=turnEvents.filter(x=>x.tag==='move').slice(0,-1).at(-1);
   if(!earlier)continue;
   const ma=moveData(dex,earlier),mb=moveData(dex,e);
   if(!direct(earlier)||!ma.exists||!mb.exists||!Number.isInteger(ma.priority)||ma.priority!==mb.priority||ma.onModifyPriority||mb.onModifyPriority){inc(skipped,'priority-or-called-move');continue;}
   if(turnEvents.some(x=>x.tag==='move'&&(!direct(x)||orderMoves.has(id(x.args[0])))||x.tag==='cant'||x.tag==='-activate'&&/quick claw|quick draw|custap|dancer|quash|after you/i.test(x.raw))){inc(skipped,'nonstandard-order');continue;}
   const b=boardAt(turnStart,true),sig=signature(b,turnStart.after.field);
   // Deliberately skip any turn prefix with changes in effective ordering
   // context. Dynamic queue rescheduling needs a separately validated rule.
   if(unsafeOrdering(dex,b,[eventKey(earlier),eventKey(e)])||turnEvents.some(x=>['switch','drag','replace','swap','-transform','-endability','-copyboost','-swapboost'].includes(x.tag))){inc(skipped,'ambiguous-turn-order');continue;}
   if(!turnEvents.every(x=>signature(boardAt(x),x.before.field)===sig)){inc(skipped,'turn-context-change');continue;}
   emit(earlier,e,b,flag(turnStart.after.field.conditions,'trickroom'),'move-order');
  }
  // Residual ordering is not automatically inferred from the protocol.
  // Count potential same-source observations for future pinned-rule validation.
  if(e.tag==='-heal'&&/\[from\] (?:move: )?Grassy Terrain/i.test(e.raw)&&turnEvents.slice(0,-1).at(-1)?.tag==='-heal'&&/\[from\] (?:move: )?Grassy Terrain/i.test(turnEvents.at(-2).raw))inc(skipped,'residual-order-unvalidated');
 }
 return {relations,skipped};
}
function filterDistribution(d,allowed){
 const keep=d.candidates.filter(c=>allowed.has(investment(c)));
 if(!keep.length)return null;
 const candidates=normalize(keep);
 return {...d,candidates,...(d.values?{values:aggregateSpeed(candidates)}:{})};
}
export function observeHistoricalSpeed({dex,view,sets=[],baseline}){
 const original=baseline||observeSpeedBoard({dex,view,sets}),extracted=extractSpeedEvidence({dex,view,sets}),solved=solveSpeedConstraints(extracted.relations),applicationErrors=[];
 const enemy=view.perspective==='p1'?'p2':'p1';
 const opponent=original.opponent.map(x=>{
  const k=x&&enemy+':'+x.observationId,candidates=k&&solved.domains.get(k);if(!candidates||x.base.unresolved.length)return x;
 const first=solved.accepted.find(r=>r.earlier===k||r.later===k),registered=first?.[first.earlier===k?'earlierRegistered':'laterRegistered'];if(registered&&id(registered)!==id(x.registeredSpecies)){applicationErrors.push({id:x.observationId,species:x.species,reason:'identity-changed'});return x;}
  const allowed=new Set(candidates.map(investment)),base=filterDistribution(x.base,allowed),effective=filterDistribution(x.effective,allowed);
  if(!base||!effective){applicationErrors.push({id:x.observationId,species:x.species});return x;}
  return {...x,base,effective};
 });
 const comparisons=original.own.flatMap(a=>a?opponent.flatMap(b=>b?[{ownSlot:a.slot,opponentSlot:b.slot,...compareSpeedDistributions(a.effective,b.effective,{trickRoom:original.trickRoom})}]:[]):[]);
 const domains=[...solved.domains].map(([id,candidates])=>{const r=solved.accepted.find(r=>r.earlier===id||r.later===id);return {id,candidates:normalize(candidates),registeredSpecies:r?.[r.earlier===id?'earlierRegistered':'laterRegistered']};});
 return {board:{...original,opponent,comparisons},revision:SPEED_EVIDENCE_REVISION,domains,evidence:solved.accepted.map(({domains,...r})=>r),contradictions:solved.contradictions,narrowing:solved.narrowing,skipped:extracted.skipped,applicationErrors};
}
