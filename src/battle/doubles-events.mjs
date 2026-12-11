// Observation-only event ledger. Preserve order and contemporaneous public state;
 // do not infer speed inequalities until event ordering rules are validated.
const tags=new Set(['','-block','-immune','-fail','-message','-hint','-singleturn','-singlemove','-fieldactivate','turn','switch','drag','replace','swap','move','cant','faint','detailschange','-formechange','-mega','-ability','-activate','-heal','-damage','-sethp','-weather','-fieldstart','-fieldend','-sidestart','-sideend','-boost','-unboost','-setboost','-clearboost','-clearallboost','-clearnegativeboost','-clearpositiveboost','-invertboost','-copyboost','-swapboost','-status','-curestatus','-cureteam','-item','-enditem','-start','-end','-endability','-transform','upkeep']);
const copy=x=>structuredClone(x);
const damageTags=new Set(['-crit','-miss','-hitcount','-supereffective','-resisted','-notarget']);
const mon=(p,immutable=false,captureDamage=false)=>p?{id:p.observationId||p.id,species:p.species,registeredSpecies:p.registeredSpecies||p.species,persistentSpecies:p.persistentSpecies||p.registeredSpecies||p.species,transformed:!!p.transformed,transformTargetId:p.transformTargetId??null,identityCorrected:!!p.identityCorrected,identityUncertain:!!p.identityUncertain,disguiseObservationId:p.disguiseObservationId??null,name:p.name,slot:p.slot,types:[...(p.types||[])],status:p.status??null,speedStage:p.boosts?.spe||0,item:p.revealedItem??null,itemRemoved:!!p.itemRemoved,ability:p.revealedAbility??null,volatiles:immutable?copy(p.volatiles||{}):{...p.volatiles},fainted:!!p.fainted,...(captureDamage?{damageContext:{health:{current:p.fainted?0:p.current??null,max:p.max??null,fainted:!!p.fainted},boosts:{...p.boosts},level:p.level??50,mega:!!p.mega,formTemporary:!!p.formTemporary}}:{})}:null;
export function eventContext(tracker){return {board:{p1:tracker.board.p1.map(p=>mon(p,tracker.optimizeObservation,tracker.captureDamageEvidence)),p2:tracker.board.p2.map(p=>mon(p,tracker.optimizeObservation,tracker.captureDamageEvidence))},field:copy(tracker.field),sideConditions:copy(tracker.sides)};}
export function eventBefore(tracker,line){
 const [,tag,actor,...args]=line.split('|');if(!tags.has(tag)&&!(tracker.captureDamageEvidence&&damageTags.has(tag)))return null;
 const match=/^(p[12])([ab]): /.exec(actor||''),side=match?.[1]??null,slot=match?Number(match[2]==='b'):null;
 return {sequence:tracker.log.length,turn:tracker.turn,tag,actor:actor||null,args,side,slot,before:eventContext(tracker),raw:line};
}
// Freeze only detached protocol records, never live tracker or Dex objects.
function freezeTree(x){if(x&&typeof x==='object'&&!Object.isFrozen(x)){for(const v of Object.values(x))freezeTree(v);Object.freeze(x);}return x;}
export function eventAfter(tracker,e){if(!e)return;const after=eventContext(tracker),entry=['switch','drag','replace'].includes(e.tag),actor=e.side?(entry?after:e.before).board[e.side][e.slot]:null;
 const record={...e,turn:e.tag==='turn'?tracker.turn:e.turn,actorId:actor?.id??null,after};tracker.battleEvents.push(tracker.optimizeObservation?freezeTree(record):record);
}
