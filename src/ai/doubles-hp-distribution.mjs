// Alpha.6.5.4.4.2: HP distributions for the corrected turn simulator.
//
// The corrected simulator used to carry each Pokemon as two numbers: the
// chance it is still up and its expected HP. A second hit then landed on the
// average HP, so two hits that each leave the target up on average could never
// KO it together (80% to deal 42.5-50%, then a sure 49-58%: a real 39% double
// KO, 0% in the old model). Each Pokemon now carries a small HP histogram:
// HP_BINS equal bins of max HP plus an exact full-HP slot, each holding its
// probability and its mean HP. A KO is the probability that leaves the
// histogram. Expected HP and the chance to be up are read back from it, so
// every reader of those two numbers keeps working, and a single hit on an
// unhit Pokemon gives the same damage and KO chance as before.
//
// Exact HP points are kept while there are at most MAX_POINTS of them, so the
// second hit on a Pokemon is exact for ordinary 16-roll estimates; past that,
// and for the Damage Calculation widening, points fall into the bins.
//
// Points carry e=1 once a healing berry was eaten, so a berry heals each
// branch at most once.
export const HP_BINS=16,MAX_POINTS=2*(HP_BINS+1);
const SLOTS=HP_BINS+1,FULL=HP_BINS,EPS=1e-8,FULL_HP=.999,DUST=1e-15;
// Scratch space reused by every hit of one rollout.
export function createHPWorkspace(){return {m:new Float64Array(2*SLOTS),s:new Float64Array(2*SLOTS),exact:new Map()};}
const slot=v=>v>=FULL_HP?FULL:Math.min(HP_BINS-1,Math.max(0,Math.floor(v*HP_BINS)));
function put(ws,v,mass,e){if(!(mass>0))return;const k=e*SLOTS+slot(v);ws.m[k]+=mass;ws.s[k]+=mass*v;}
// Mass whose HP is uniform on [a,b] (a perceived roll), split over the bins it covers.
function spread(ws,a,b,mass,e){
 if(!(mass>0))return;
 if(!(b-a>1e-12))return put(ws,(a+b)/2,mass,e);
 const span=b-a,off=e*SLOTS,last=Math.min(HP_BINS-1,Math.floor(b*HP_BINS));
 for(let k=Math.max(0,Math.floor(a*HP_BINS));k<=last;k++){
  const lo=Math.max(a,k/HP_BINS),hi=k===HP_BINS-1?b:Math.min(b,(k+1)/HP_BINS);if(!(hi>lo))continue;
  const w=mass*(hi-lo)/span;ws.m[off+k]+=w;ws.s[off+k]+=w*(lo+hi)/2;
 }
}
// An exact point; keyed by its HP (to 1e-12) and berry flag.
function point(ws,v,mass,e){if(!(mass>0))return;const key=Math.round(v*1e12)*2+e,x=ws.exact.get(key);if(x)x.m+=mass;else ws.exact.set(key,{v,m:mass,e});}
function collect(ws){
 const out=[];let used=0;for(let k=0;k<2*SLOTS;k++)if(ws.m[k]>DUST)used++;
 const exact=[...ws.exact.values()].filter(p=>p.m>DUST);ws.exact.clear();
 if(exact.length+used<=MAX_POINTS)out.push(...exact);else for(const p of exact)put(ws,p.v,p.m,p.e);
 for(let k=0;k<2*SLOTS;k++){const m=ws.m[k];if(m>DUST)out.push({v:Math.min(1,ws.s[k]/m),m,e:k>=SLOTS?1:0});ws.m[k]=0;ws.s[k]=0;}
 return out;
}
export const fullHP=hp=>hp>0?[{v:Math.min(1,hp),m:1,e:0}]:[];
export function summarizeHP(points){let hp=0,alive=0;for(const p of points){hp+=p.m*p.v;alive+=p.m;}return {hp,alive};}
// One attack on one target. rows: hit-conditional damage as fractions of max
// HP (x) with probabilities (w) summing to 1. hit: the chance the attack is
// used on this target and connects. width: the Damage Calculation widening
// (each roll seen as uniform on x(1±width)). survive: Focus Sash or Sturdy;
// a would-be KO from full HP leaves the target at floor (1 HP).
export function hitHP(points,rows,{hit,width=0,survive=false,floor=0},ws=createHPWorkspace()){
 let before=0,alive=0,saved=0;const n=rows.x.length;
 // Too many outcomes to stay exact (posterior mixtures): go straight to the bins.
 const add=points.length*(n+1)>MAX_POINTS?put:point;
 for(const p of points){
  before+=p.m*p.v;alive+=p.m;
  add(ws,p.v,p.m*(1-hit),p.e);
  const mass=p.m*hit;if(!(mass>0))continue;
  const full=survive&&p.v>=FULL_HP,kv=p.v-EPS;
  for(let j=0;j<n;j++){
   const x=rows.x[j],w=mass*rows.w[j];if(!(w>0))continue;
   if(!(x>0)){add(ws,p.v,w,p.e);continue;}
   if(!(width>0)){
    if(x<kv)add(ws,p.v-x,w,p.e);
    else if(full){add(ws,floor,w,p.e);saved+=w;}
    continue;
   }
   const lo=x*(1-width),hi=x*(1+width),ko=kv<=lo?1:kv>=hi?0:(hi-kv)/(hi-lo);
   if(ko<1)spread(ws,p.v-Math.min(hi,kv),p.v-lo,w*(1-ko),p.e);
   if(ko>0&&full){add(ws,floor,w*ko,p.e);saved+=w*ko;}
  }
 }
 const next=collect(ws),{hp,alive:left}=summarizeHP(next);
 return {points:next,amount:Math.max(0,before-hp),ko:Math.max(0,alive-left),saved};
}
// Alpha.6.5.10: a move that takes a share of the target's current HP (Super
// Fang halves it). hit: the chance it is used on this target and connects;
// each hit branch keeps (1 - fraction) of its own HP, so it never KOs.
export function fractionHP(points,fraction,{hit},ws=createHPWorkspace()){
 let before=0;const add=points.length*2>MAX_POINTS?put:point;
 for(const p of points){before+=p.m*p.v;add(ws,p.v,p.m*(1-hit),p.e);add(ws,p.v*(1-fraction),p.m*hit,p.e);}
 const next=collect(ws);
 return {points:next,amount:Math.max(0,before-summarizeHP(next).hp),ko:0};
}
// Fixed HP loss in every branch (recoil, Life Orb, Rocky Helmet, residual damage).
export function damageHP(points,loss){
 let amount=0,ko=0;const out=[];
 for(const p of points){if(p.v<=loss+EPS){amount+=p.m*p.v;ko+=p.m;}else{out.push({v:p.v-loss,m:p.m,e:p.e});amount+=p.m*loss;}}
 return {points:out,amount,ko};
}
// Fixed HP gain in every branch, capped at full HP.
export function healHP(points,gain){
 let total=0;const out=points.map(p=>{const v=Math.min(1,p.v+gain);total+=p.m*(v-p.v);return {v,m:p.m,e:p.e};});
 return {points:out,gain:total};
}
// A healing berry: every branch at or below the threshold that still holds
// it eats it. uneaten is the probability that still holds it afterwards.
export function berryHP(points,threshold,gain){
 let total=0,eaten=0,uneaten=0;
 const out=points.map(p=>{if(p.e||p.v>threshold+1e-12){if(!p.e)uneaten+=p.m;return p;}const v=Math.min(1,p.v+gain);total+=p.m*(v-p.v);eaten+=p.m;return {v,m:p.m,e:1};});
 return {points:out,gain:total,eaten,uneaten};
}
