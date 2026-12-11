// Shadow-only extraction: candidate observations are not likelihoods.
import {resolveDamageDependencies} from './doubles-damage-dependencies.mjs';
import {knowledgeID as id} from './doubles-knowledge.mjs';
export const DAMAGE_EVIDENCE_REVISION='damage-observation-3';
const ref=x=>{const m=/^(p[12])([ab]): /.exec(x||'');return m?{side:m[1],slot:Number(m[2]==='b')}:null;};
const key=x=>x?x.side+':'+x.slot:'';
const at=(ctx,x)=>x?ctx?.board?.[x.side]?.[x.slot]:null;
const same=(a,b)=>!!a?.id&&a.id===b?.id&&id(a.species)===id(b.species);
const boundary=new Set(['move','cant','turn','upkeep','switch','drag','replace','swap','win','tie']);
const inc=(o,k)=>o[k]=(o[k]||0)+1;
const marker=e=>[e.actor,...(e.args||[])].join('|').toLowerCase();
const ambiguous=/substitute|disguise|ice face|iceface|focus sash|focussash|focus band|focusband|sturdy|endure|illusion|destiny bond|destinybond|pain split|painsplit|after you|instruct|dancer|confusion/;
const flag=(p,k)=>Object.entries(p?.volatiles||{}).some(([n,v])=>id(n)===k&&v);
export function damageHealthBounds(h,side,perspective){
 if(!h||!['p1','p2'].includes(side)||!['p1','p2'].includes(perspective))return null;
 const n=h.current,d=h.max;
 if(h.fainted&&n===0)return {kind:'fainted',lo:0,hi:0};
 if(!Number.isInteger(n)||!Number.isInteger(d)||d<=0||n<0||n>d)return null;
 if(side!==perspective&&d!==100&&d!==48)return null;
 if(n===0)return {kind:'fainted',lo:0,hi:0};
 if(side===perspective&&d!==100&&d!==48)return {kind:'own-exact',current:n,max:d,lo:n/d,hi:n/d};
 // Conservative bounds, not an exact rounding likelihood.
 return {kind:'public-rounded',display:n,denominator:d,lo:Math.max(0,(n-1)/d),hi:Math.min(1,(n+1)/d)};
}
function healthToken(x){const m=/^(\d+)(?:\/(\d+)[gyr]?)?(?:\s+.*)?$/.exec(x||'');return m?{current:+m[1],max:m[2]?+m[2]:null,fainted:+m[1]===0}:null;}
function spreadRefs(e){
 const token=e.args.find(x=>x.startsWith('[spread]'));if(!token)return null;
 const xs=token.slice(8).trim().split(',').map(x=>/^(p[12])([ab])(?:\:.*)?$/.exec(x.trim()));
 if(!xs.length||xs.some(x=>!x))return null;
 const out=xs.map(x=>({side:x[1],slot:Number(x[2]==='b')}));return new Set(out.map(key)).size===out.length?out:null;
}
// The protocol [spread] suffix identifies successful targets, not the
// number of targets used by the engine to apply its spread damage modifier.
export function spreadExecutionTargets(move,ctx,actor){
 if(!actor||!ctx?.board)return null;
 if(!['allAdjacent','allAdjacentFoes'].includes(move.target))return null;
 const targets=[];for(const [side,ps] of Object.entries(ctx.board))for(let slot=0;slot<ps.length;slot++){
  const p=ps[slot];if(!p||p.fainted||p.damageContext?.health?.fainted||p.damageContext?.health?.current===0)continue;
  if(side===actor.side&&(move.target==='allAdjacentFoes'||slot===actor.slot))continue;
  targets.push({side,slot});
 }
 return targets;
}
function groupMove(e,dex){
 const move=dex.moves.get(e.args[0]||'');
 return {event:e,move,a:ref(e.actor),target:ref(e.args[1]),spread:spreadRefs(e),isSpread:['allAdjacent','allAdjacentFoes','all','foeSide','allySide'].includes(move.target),called:e.args.slice(1).some(x=>/^\[(from|still|notarget)\]/i.test(x)),damages:[],markers:[],otherHP:0};
}
function candidate(g,e,{perspective,ownIllusion}){
 const tr=ref(e.actor),ar=g?.a,move=g?.move,attacker=at(e.before,ar),defender=at(e.before,tr),after=at(e.after,tr);
 const row={sequence:e.sequence,turn:e.turn,moveSequence:g?.event.sequence??null,move:move?.id??null,attacker:ar?{...ar,id:attacker?.id??null,species:attacker?.species??null}:null,target:tr?{...tr,id:defender?.id??null,species:defender?.species??null}:null,status:'deferred',reason:null};
 const reject=(reason,status='deferred')=>({...row,reason,status});
 if(e.args.slice(1).some(x=>/^\[from\]/i.test(x)))return reject('indirect-damage','excluded');
 if(!g||!ar||!tr)return reject('unattributed-damage','excluded');
 if(!move?.exists||move.category==='Status'||g.called)return reject('called-or-unsupported-move');
 if(!same(attacker,at(g.event.before,ar))||!same(defender,at(g.event.before,tr))||!same(defender,after))return reject('identity-changed');
 if([attacker,defender].some(p=>p.transformed||p.identityUncertain||flag(p,'transform'))||ownIllusion&&(ar.side===perspective||tr.side===perspective))return reject('identity-uncertain');
 if(ar.side===perspective&&tr.side===perspective)return reject('own-only','excluded');
 if(ar.side===tr.side)return reject('both-hidden-friendly-fire');
 const executionTargets=g.isSpread?spreadExecutionTargets(move,g.event.before,ar):null;
 if(g.isSpread){if(!executionTargets?.length||!executionTargets.some(x=>key(x)===key(tr))||g.spread?.some(x=>!executionTargets.some(y=>key(x)===key(y)))||!(g.spread?.some(x=>key(x)===key(tr))||!g.spread&&executionTargets.length===1&&key(g.target)===key(tr)))return reject('ambiguous-spread-targets');}
 else if(!g.target||key(g.target)!==key(tr))return reject('target-mismatch');
 const relevant=g.markers.filter(m=>{const missed=m.tag==='-miss'?ref(m.args[0]):null;if(missed)return key(missed)===key(tr);return !m.side||m.side===tr.side&&m.slot===tr.slot||m.side===ar.side&&m.slot===ar.slot;});
 if(relevant.some(m=>m.tag==='-crit'))return reject('critical-hit');
 if(relevant.some(m=>['-miss','-immune','-fail','-notarget'].includes(m.tag)))return reject('failed-or-immune');
 if(move.multihit||move.multiaccuracy||g.damages.filter(x=>key(ref(x.actor))===key(tr)&&!x.args.slice(1).some(t=>/^\[from\]/i.test(t))).length!==1||relevant.some(m=>m.tag==='-hitcount'))return reject('multi-hit');
 if(relevant.some(m=>['-activate','-enditem','-ability','-start','-end','-message','-block','-hint'].includes(m.tag)&&ambiguous.test(marker(m)))||flag(defender,'substitute')||flag(defender,'endure'))return reject('survival-or-substitute');
 const dependency=resolveDamageDependencies(move,{...attacker,revealedAbility:attacker.ability},{...defender,revealedAbility:defender.ability});if(!dependency.axes)return {...reject('unsupported-dependency'),dependencyReason:dependency.reason};
 if([g.event.before,e.before,e.after].some(ctx=>Object.entries(ctx.board||{}).some(([side,ps])=>side!==perspective&&ps.some(p=>p?.damageContext?.health?.max!=null&&![48,100].includes(p.damageContext.health.max)))))return reject('private-health-scale');
 const before=damageHealthBounds(defender.damageContext?.health,tr.side,perspective),post=damageHealthBounds(healthToken(e.args[0]),tr.side,perspective),recorded=damageHealthBounds(after.damageContext?.health,tr.side,perspective);
 if(!before||!post||!recorded||post.lo!==recorded.lo||post.hi!==recorded.hi||before.hi<=0||post.lo>before.hi)return reject('missing-or-invalid-health');
 const ko=post.kind==='fainted',lo=Math.max(0,before.lo-post.hi),hi=Math.max(0,before.hi-post.lo);
 if(hi<=0)return reject('nonpositive-hp-loss');
 return {...row,status:'candidate',direction:ar.side===perspective?'outgoing':'incoming',category:move.category,spreadTargets:g.isSpread?executionTargets.length:1,successfulSpreadTargets:g.isSpread?(g.spread?.length??1):1,health:{before,after:post},loss:{lo,hi},rawDamage:{lo,hi:ko?null:hi,censored:ko},dependency,context:{moveStart:g.event.before,preHit:e.before,helpingHand:g.helpingHand,historyUnsafe:g.historyUnsafe,markers:g.markers.map(m=>({tag:m.tag,actor:m.actor,args:m.args,sequence:m.sequence}))},otherHPChanges:g.otherHP};
}
export function extractHistoricalDamage({view,dex,ownSets=[],finalizeTail=false}){
 const perspective=view.perspective,events=view.battleEvents||[],rows=[],counts={},moveCounts={},ownIllusion=ownSets.some(s=>id(s.ability)==='illusion');let group=null,tailDamage=0,previous=0,historyUnsafe=false;const helping=new Set();
 function flush(){if(!group)return;for(const e of group.damages)rows.push(candidate(group,e,{perspective,ownIllusion}));group=null;}
 for(const e of events){
  if(!Number.isInteger(e.sequence)||e.sequence<=previous)throw Error('Damage ledger is not strictly ordered');previous=e.sequence;
  if(boundary.has(e.tag)||e.tag==='-weather'&&e.args.some(x=>x==='[upkeep]'))flush();
  if(['turn','upkeep'].includes(e.tag))helping.clear();if(['switch','drag','replace'].includes(e.tag)){const prior=at(e.before,ref(e.actor));if(prior)helping.delete(prior.id);}
  if(['-swapboost','-copyboost','-endability','-cureteam'].includes(e.tag))historyUnsafe=true;
  if(e.tag==='-singleturn'&&id(e.args[0]?.replace(/^move: /i,''))==='helpinghand'&&e.actorId)helping.add(e.actorId);
  if(e.tag==='move'){group=groupMove(e,dex);group.helpingHand=helping.has(e.actorId);group.historyUnsafe=historyUnsafe;helping.delete(e.actorId);continue;}
  if(e.tag==='-damage'){if(group)group.damages.push(e);else rows.push(candidate(null,e,{perspective,ownIllusion}));}
  else if(group){if(['-heal','-sethp'].includes(e.tag))group.otherHP++;else group.markers.push(e);}
 }
 if(finalizeTail)flush();else tailDamage=group?.damages.length||0;
 for(const r of rows){inc(counts,r.reason||r.status);if(r.move)inc(moveCounts,r.move);}
 return {revision:DAMAGE_EVIDENCE_REVISION,perspective,events:events.length,damageLines:rows.length,tailDamage,candidates:rows.filter(x=>x.status==='candidate').length,counts,moveCounts,rows};
}
