// Alpha.6.5.11: the AI sets its own Trick Room.
//
// Before this, the AI's own room was worth a flat 0.06 x Battle Knowledge skill
// whether or not its side was slower (a twentieth of an ordinary attack), so it
// set the room on 5% of the sides that brought it (real players 31%) and never
// on turn 1 (real players 47% of lead setters). Using Trick Room while its own
// room was up (which ends the room) was scored as the same bonus.
//
// With the primary's option roomSwing:
// - every rating knows not to reverse its own room: Trick Room is left out of
//   the plans while the room it set is up;
// - a fresh room has a price, the speed-order swing: for the turns it stays up
//   every pair of opposing Pokemon whose order it flips changes who hits first.
//   The turn simulator adds the price, times the chance the setter acts, when
//   the room goes up, so covering the setter (Fake Out, redirection, a KO on the
//   foe that threatens it) earns value with no extra rule; the quick score gets
//   the same price so Trick Room plans reach the beam on their merits;
// - Battle Knowledge decides what the trainer prices (ROOM_TIERS), Tactical
//   Coordination how much of the future it counts (roomForesight).
//
// Alpha.6.5.12: the opponent's room. With roomSwing true (ROOM_SETS.current)
// the price is the value of the room to our side, whoever sets it: an
// opposing Trick Room that goes up costs the plan the same swing, times the
// chance the setter acts, so every way of stopping the setter (Fake Out, a KO
// before it moves, Taunt, Imprison, Disable, a forced switch) keeps that value
// with no rule of its own, and stopping a room that would help us is worth
// less than nothing. A room that is already up is worth its turns left
// (roomValues), so reversing the opponent's room earns that and losing our own
// costs it. Battle Knowledge 1-4 ignore the opposing room. roomSwing 'own' is
// the Alpha.6.5.11 set (baseline attributes-room-setting).
import {effectiveAbility,speedEstimate} from './doubles-knowledge.mjs';
import {reserveCandidates} from './doubles-effectiveness.mjs';
import {battleKnowledgeRating} from './battler-profile.mjs';
import {isLive,monHP} from './doubles-alpha62-sequence.mjs';

export const TRICK_ROOM_REVISION='trick-room-2';
// The room lasts five turns counting the one it is set in; it moves last, so it
// changes four turns of move order.
export const ROOM_TURNS=4;
// weight turns the swing (damage fractions) into score; flat is the BK 1-4
// value of a room when the brought team is slower; bench scales pairs with a
// Pokemon in the back; discount is per turn ahead.
export const TRICK_ROOM_WEIGHTS=Object.freeze({weight:.8,flat:.35,bench:.5,discount:.75});
// What a trainer prices, by Battle Knowledge.
export const ROOM_TIERS=Object.freeze([
 {from:1,leads:false,bench:false,modifiers:false},  // a flat value when the brought team is slower
 {from:5,leads:true,bench:false,modifiers:false},   // the swing on the lead pairs
 {from:9,leads:true,bench:true,modifiers:false},    // and the pairs with the back Pokemon
 {from:13,leads:true,bench:true,modifiers:true},    // with Tailwind, paralysis, Choice Scarf and priority moves
]);

const id=x=>String(typeof x==='string'?x:x?.id||x?.move||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const rating=x=>Math.max(1,Math.min(20,Number.isFinite(x)?x:10));
export function roomKnowledge(bk){const r=rating(bk);return [...ROOM_TIERS].reverse().find(t=>r>=t.from);}
// Half the price at TC 1, all of it at TC 20.
export function roomForesight(tc){return .5+.5*(rating(tc)-1)/19;}
export function roomContext(profile,extra={}){
 return {revision:TRICK_ROOM_REVISION,knowledge:roomKnowledge(battleKnowledgeRating(profile?.battling)),foresight:roomForesight(profile?.battling?.tacticalCoordination),weights:TRICK_ROOM_WEIGHTS,...extra};
}

// Which rooms the primary prices (policy option roomSwing): 'own' our fresh
// room only (Alpha.6.5.11, baseline attributes-room-setting), true also the
// opponent's room and a room that is up (Alpha.6.5.12).
export const ROOM_SETS=Object.freeze({own:Object.freeze({opposing:false}),current:Object.freeze({opposing:true})});
export function roomSet(option){if(!option)return null;return ROOM_SETS[option===true?'current':option]||ROOM_SETS.current;}

export const roomUp=view=>!!(view?.field?.conditions?.['Trick Room']||view?.field?.conditions?.TrickRoom);
// Who set the room that is up ('own', 'opponent' or null when the log did not
// say) and the turns of reversed order it has left, this one included. The
// observation records each field condition's start (view.fieldStarts).
export function roomState(view){
 if(!roomUp(view))return null;
 const start=view.fieldStarts?.['Trick Room']||view.fieldStarts?.TrickRoom;
 const owner=!start?.side||!view.perspective?null:start.side===view.perspective?'own':'opponent';
 const left=Number.isFinite(start?.turn)&&Number.isFinite(view.turn)?Math.max(0,start.turn+ROOM_TURNS+1-view.turn):null;
 return {owner,left};
}
export const ownRoomUp=view=>roomState(view)?.owner==='own';
export const knowsTrickRoom=p=>isLive(p)&&(p.moves||[]).some(m=>id(m)==='trickroom');

// Moving first in a pair is worth the action it denies: the chance the faster
// side KOs the other before it acts, over the room's turns. n is how many hits
// x needs on y; a KO on hit n denies y's action that turn.
export function raceWeight(n,turns=ROOM_TURNS,discount=TRICK_ROOM_WEIGHTS.discount){
 if(!Number.isFinite(n)||n>turns+1)return 0;
 return discount**Math.max(0,n-1)*Math.min(1,Math.max(0,turns+1-n));
}
// A pair's swing: what the side that moves first under the room gains, x and y
// on opposite sides. hit(x,y) is x's best attack on y ({dmg, value}), out(x) is
// x's best output in a turn.
export function pairSwing({xy,yx,outX,outY,hpX,hpY},turns=ROOM_TURNS,discount=TRICK_ROOM_WEIGHTS.discount){
 const n=(dmg,hp)=>dmg>1e-6?Math.max(1,hp/dmg):Infinity;
 return outY*raceWeight(n(xy.dmg,hpY),turns,discount)+outX*raceWeight(n(yx.dmg,hpX),turns,discount);
}

function priority(m,p){return (m.priority||0)+(m.type==='Flying'&&effectiveAbility(p)==='galewings'&&monHP(p)>=1?1:0);}
// Speeds as the trainer sees them: from BK 13 with Tailwind, paralysis and
// Choice Scarf (speedEstimate's modifiers), below that without them.
function speedOf(dex,p,side,sets,view,modifiers){
 if(modifiers)return speedEstimate(dex,p,side,sets,0,view.field,side===0?view.ownSideConditions:view.opponent?.sideConditions);
 return speedEstimate(dex,{...p,status:'',item:'',itemRemoved:true},side,sets,0,{},{});
}
const sign=(own,foe)=>own<foe?1:own>foe?-1:0;

// The price of setting a fresh room for our side (side 0), in score units, and
// what it was built from. Computed once a decision. threats(p) lists an
// opposing Pokemon's moves as prediction sees them (sheet, revealed, or
// learnset guesses when the sheet is withheld, as for a possible Illusion).
export function roomPrice(ctx,{view,dex,est,sets=[],threats=null},turns=ROOM_TURNS){
 const k=ctx.knowledge,w=ctx.weights,own=view.activeOwn.filter(isLive),foes=view.activeOpp.filter(isLive);
 if(!k.leads){
  // BK 1-4: base Speed of the brought team against the opponent's.
  const base=p=>dex.species.get(p.species).baseStats?.spe??80,mean=xs=>xs.length?xs.reduce((n,p)=>n+base(p),0)/xs.length:0;
  const ours=view.own.filter(p=>p&&!p.fainted&&(p.hp??1)>0),seen=view.opponent.pokemon.filter(p=>p.seen&&!p.fainted),theirs=seen.length>=2?seen:view.opponent.pokemon;
  const slower=ours.length&&theirs.length&&mean(ours)<mean(theirs);
  return {price:slower?w.flat*ctx.foresight:0,flat:true,slower:!!slower,pairs:[],bench:0};
 }
 const cache=new Map();
 const moves=(p,side)=>(side===0?p.moves:threats?threats(p):(p.sheet?.moves||p.revealedMoves))||[];
 const hit=(x,sx,y)=>{const key=sx+':'+(x.id||x.species)+'>'+(y.id||y.species);if(cache.has(key))return cache.get(key);
  let best={dmg:0,ko:0,value:0,prio:0};
  for(const name of moves(x,sx)){const m=dex.moves.get(id(name));if(!m?.exists||m.category==='Status')continue;
   let d;try{d=est.damage(x,y,m,sx===1,false);}catch{continue;}
   const dmg=Math.min(monHP(y),d?.damage||0),ko=d?.ko||0,value=dmg+.5*ko;
   if(value>best.value)best={dmg,ko,value,prio:priority(m,x)};}
  cache.set(key,best);return best;};
 const out=(x,sx)=>Math.max(0,...(sx===0?foes:own).map(y=>hit(x,sx,y).value));
 const speed=new Map(),spe=(p,side)=>{const key=side+':'+(p.id||p.species);if(!speed.has(key))speed.set(key,speedOf(dex,p,side,sets,view,k.modifiers));return speed.get(key);};
 const pairs=[];let lead=0;
 for(const x of own)for(const y of foes){
  const xy=hit(x,0,y),yx=hit(y,1,x),s=sign(spe(x,0),spe(y,1));
  // From BK 13: a pair where one side's best attack has more priority keeps its order.
  const fixed=k.modifiers&&xy.prio!==yx.prio;
  const swing=pairSwing({xy,yx,outX:out(x,0),outY:out(y,1),hpX:monHP(x),hpY:monHP(y)},turns,w.discount);
  const v=fixed?0:s*swing;lead+=v;
  pairs.push({own:x.species,foe:y.species,ownSpeed:spe(x,0),foeSpeed:spe(y,1),sign:s,swing,fixed,value:v});}
 let bench=0;
 if(k.bench){
  // The back: speed order only, at the lead pairs' mean size. Its pairs'
  // mean sign counts like the four lead pairs, scaled by weights.bench; an
  // unseen foe counts by the chance it was brought.
  const mag=pairs.length?pairs.reduce((n,p)=>n+p.swing,0)/pairs.length:.3;
  const ownBack=reserveCandidates(view,0),foeBack=reserveCandidates(view,1),seen=view.opponent.pokemon.filter(p=>p.seen).length,unseen=foeBack.filter(p=>!p.seen).length;
  const brought=p=>p.seen?1:unseen?Math.max(0,Math.min(1,(4-seen)/unseen)):0;
  const ownAll=[...own.map(p=>({p,back:false})),...ownBack.map(p=>({p,back:true}))],foeAll=[...foes.map(p=>({p,back:false,share:1})),...foeBack.map(p=>({p,back:true,share:brought(p)}))];
  let sum=0,n=0;for(const a of ownAll)for(const b of foeAll){if(!a.back&&!b.back)continue;sum+=b.share*sign(spe(a.p,0),spe(b.p,1));n+=b.share;}
  bench=n?w.bench*mag*4*sum/n:0;}
 return {price:w.weight*ctx.foresight*(lead+bench),flat:false,pairs,lead,bench};
}
// Alpha.6.5.12: what each room is worth to our side (side 0), in score units,
// for the turn simulator's Trick Room events. price: a fresh room we set;
// opp: a fresh room the opponent sets (0 below Battle Knowledge 5, which
// ignore it; otherwise the same swing, as the room is the same); old: the room
// that is up, over the turns it still changes (its turns left after this one).
// Below Battle Knowledge 5 ending the opponent's room keeps the old flat value
// (flat, 0.06 x Battle Knowledge skill). stop: what stopping one opposing
// Trick Room this turn is worth (negative when the room would help us).
export function roomValues(ctx,args,{flat=0}={}){
 const up=roomUp(args.view),k=ctx.knowledge,fresh=roomPrice(ctx,args);
 const out={...fresh,up,opp:k.leads?fresh.price:0,old:0,priced:!!k.leads};
 if(up){
  const st=roomState(args.view),turns=Number.isFinite(st?.left)?Math.max(0,st.left-1):2;
  out.owner=st?.owner??null;out.turnsLeft=turns;
  out.old=k.leads?(turns>0?roomPrice(ctx,args,turns).price:0):st?.owner==='own'?0:-flat;}
 out.stop=up?out.old:-out.opp;
 return out;
}
