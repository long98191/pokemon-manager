// Alpha.6.5.14: setup moves are priced by what they earn on later turns.
//
// Before this, a setup move was worth a flat 0.11 whatever it raised and
// whatever faced it, and only eight moves counted at all, so carriers used one
// on 2% of their moves (real players 20%) and protecting a setup turn was
// worth nothing.
//
// With the primary's option setupPrice, a boost is worth the gain it makes per
// turn times the turns its user is expected to have left:
// - the gain: the user's best attack into each foe with and without the
//   boost (damage plus half the KO chance), the foes' best attack into the
//   user with and without it, and the move order a Speed boost flips;
// - the turns left: from the user's HP at the end of the turn against the
//   damage the foes on the field do in a turn.
// The turn simulator adds the value at the end of the turn, times the chance
// the user set up and is still in, so whatever keeps the user healthy (Follow
// Me, Fake Out, a KO on the foe that threatens it) earns value with no rule of
// its own. A foe's setup costs a plan the same, so a KO or a Taunt that stops
// it earns that back. Tactical Coordination decides how much of the later
// turns a trainer counts (setupForesight).
import {speedEstimate} from './doubles-knowledge.mjs';
import {changeStages,reserveCandidates} from './doubles-effectiveness.mjs';
import {isLive,monHP} from './doubles-alpha62-sequence.mjs';
import {pairSwing} from './doubles-trick-room.mjs';

export const SETUP_REVISION='setup-1';
// weight turns the gain (damage fractions) into score; turns is how far ahead
// it looks and discount the worth of each turn against the one before; bench is
// a back Pokemon's weight against an active one; pressure the share of the
// foes' summed best attacks the user is expected to take a turn; flat is the
// worth of a stage to a trainer without damage numbers (Damage Calculation 1-2).
export const SETUP_WEIGHTS=Object.freeze({weight:3,turns:3,discount:.8,bench:.5,pressure:.5,flat:.05});
const STATS=['atk','def','spa','spd','spe'];
const id=x=>String(typeof x==='string'?x:x?.id||x?.move||'').toLowerCase().replace(/[^a-z0-9]/g,'');
// Moves whose boosts the move data keeps in code. cost: share of max HP paid.
const SPECIAL=Object.freeze({
 bellydrum:{boosts:{atk:12},cost:.5},clangoroussoul:{cost:1/3},filletaway:{cost:.5},
 stockpile:{boosts:{def:1,spd:1}},curse:{boosts:{atk:1,def:1,spe:-1}},tidyup:{boosts:{atk:1,spe:1}},
 howl:{boosts:{atk:1}},coaching:{ally:true},
});
// What a status move raises on its user (or, for Coaching, the partner):
// {boosts, cost, ally}, or null when it is not a setup move.
export function setupMove(m,p){
 if(!m?.exists||m.category!=='Status')return null;
 const s=SPECIAL[m.id]||{};if(m.id==='curse'&&p?.types?.includes('Ghost'))return null;
 if(!s.boosts&&!s.ally&&m.target!=='self')return null;
 const raw=s.boosts||m.boosts||m.self?.boosts,boosts=Object.fromEntries(Object.entries(raw||{}).filter(([k])=>STATS.includes(k)));
 if(!(Object.values(boosts).reduce((n,v)=>n+v,0)>0))return null;
 return {boosts,cost:s.cost||0,ally:!!s.ally};
}
// Half the value at TC 1, all of it at TC 20.
export function setupForesight(tc){const x=Number.isFinite(tc)?Math.max(1,Math.min(20,tc)):10;return .5+.5*(x-1)/19;}
// Turns of use left at `hp`, discounted: the user acts on turn t while it has
// HP left for it. An Encored user spends the first `locked` turns repeating
// the move instead (the turn simulator passes 2).
export function turnsLeft(hp,pressure,w=SETUP_WEIGHTS,locked=0){
 let n=0;const lasts=hp/Math.max(.05,pressure);
 for(let t=1+locked;t<=w.turns;t++)n+=w.discount**t*Math.max(0,Math.min(1,lasts-(t-1)));
 return n;
}
// The trainer's prices for one decision. threats(p) lists an opposing
// Pokemon's moves as prediction sees them. value(side,slot,from,to,hp): what
// going from boosts `from` to `to` is worth to that side, at HP share `hp`
// after the turn.
export function setupContext(profile,{view,dex,est,sets=[],threats,qualitative=false,weights=SETUP_WEIGHTS}){
 const w=weights,foresight=setupForesight(profile?.battling?.tacticalCoordination),mons=[view.activeOwn,view.activeOpp],memo=new Map(),hits=new Map();
 const movesOf=(p,side)=>(side===0?p.moves:threats(p))||[];
 const key=p=>(p.id||p.name||p.species)+JSON.stringify(STATS.map(k=>p.boosts?.[k]||0));
 const hit=(x,sx,y)=>{const k=sx+key(x)+'>'+key(y);if(hits.has(k))return hits.get(k);
  let best={dmg:0,ko:0,value:0};
  for(const name of movesOf(x,sx)){const m=dex.moves.get(id(name));if(!m?.exists||m.category==='Status'||['fakeout','firstimpression'].includes(m.id))continue;
   let d;try{d=est.damage(x,y,m,sx===1,false);}catch{continue;}
   const dmg=Math.min(monHP(y),d?.damage||0),value=dmg+.5*(d?.ko||0);if(value>best.value)best={dmg,ko:d?.ko||0,value};}
  hits.set(k,best);return best;};
 const seen=view.opponent.pokemon.filter(p=>p.seen).length;
 // The foes a side faces: those on the field, and the back at `bench` (an
 // unseen Pokemon by the chance it was brought).
 const facing=side=>{const act=mons[1-side].filter(isLive).map(p=>({p,share:1,active:true})),back=reserveCandidates(view,1-side),unseen=side===0?back.filter(p=>!p.seen).length:0;
  return [...act,...back.map(p=>({p,active:false,share:w.bench*(side===0&&!p.seen&&unseen?Math.max(0,Math.min(1,(4-seen)/unseen)):1)}))];};
 const room=!!(view.field?.conditions?.['Trick Room']||view.field?.conditions?.TrickRoom);
 const speed=(p,side)=>speedEstimate(dex,p,side,sets,0,view.field,side===0?view.ownSideConditions:view.opponent?.sideConditions);
 function gain(side,slot,from,to){
  const k=side+':'+slot+JSON.stringify([STATS.map(x=>from?.[x]||0),STATS.map(x=>to?.[x]||0)]);if(memo.has(k))return memo.get(k);
  const p=mons[side][slot],a={...p,boosts:{...from}},b={...p,boosts:{...to}},foes=facing(side),total=foes.reduce((n,f)=>n+f.share,0);
  let perTurn=0,order=0,pressure=0;
  for(const {p:y,share,active} of foes){
   const oa=hit(a,side,y),ob=hit(b,side,y),ia=hit(y,1-side,a),ib=hit(y,1-side,b);
   perTurn+=share*(ob.value-oa.value+ia.value-ib.value);
   if((from?.spe||0)!==(to?.spe||0)){const sy=speed(y,1-side),first=s=>s===sy?0:(s>sy)===!room?1:-1,d=(first(speed(b,side))-first(speed(a,side)))/2;
    if(d)order+=share*d*pairSwing({xy:ob,yx:ib,outX:ob.value,outY:ib.value,hpX:monHP(b),hpY:monHP(y)},w.turns,w.discount)/w.turns;}
   if(active)pressure+=w.pressure*ib.dmg;}
  const out=total?{perTurn:(perTurn+order)/total,pressure}:{perTurn:0,pressure:0};memo.set(k,out);return out;}
 const value=(side,slot,from,to,hp,locked=0)=>{
  if(!isLive(mons[side][slot])||!(hp>0))return 0;
  if(qualitative)return foresight*w.flat*STATS.reduce((n,k)=>n+(to?.[k]||0)-(from?.[k]||0),0);
  const g=gain(side,slot,from,to);return foresight*w.weight*g.perTurn*turnsLeft(hp,g.pressure,w,locked);};
 // The quick score's price: the boost at today's HP less an average turn's damage.
 const quick=(side,slot,s)=>{const i=s.ally?1-slot:slot,p=mons[side][i];if(!isLive(p))return 0;const hp=monHP(p)-s.cost;if(!(hp>0))return 0;
  const to=changeStages(p,s.boosts);if(!to.changed)return 0;const g=qualitative?null:gain(side,i,p.boosts,to.boosts);return value(side,i,p.boosts,to.boosts,g?Math.max(0,hp-g.pressure):hp)-s.cost;};
 return {revision:SETUP_REVISION,foresight,weights:w,gain,value,quick};
}
// An opposing setup move this turn is charged by the turn simulator, so
// cancelling one is worth nothing more there.
export const isSetupMove=(dex,name,p)=>!!setupMove(dex.moves.get(id(name)),p);
