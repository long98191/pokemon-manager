// Alpha 6.5.4.2.3. Offline reference only.
import {STAT_KEYS,LEGAL_VECTOR_COUNT,UNIFORM_STAT_MARGINAL,legalInvestment} from './doubles-build-priors.mjs';
import {weightedDamage} from './damage-distribution.mjs';
import {effectiveAbility,knowledgeID as id} from './doubles-knowledge.mjs';
export const BUILD_DAMAGE_REVISION='competitive-damage-1';
const sum=a=>a.reduce((n,x)=>n+x,0);
const dp=Array.from({length:7},()=>Array(67).fill(0));dp[0].fill(1);
for(let n=1;n<=6;n++)for(let b=0;b<=66;b++)for(let x=0;x<=Math.min(32,b);x++)dp[n][b]+=dp[n-1][b-x];
if(dp[6][66]!==LEGAL_VECTOR_COUNT)throw Error('Legal vector count mismatch');
const zero=()=>Object.fromEntries(STAT_KEYS.map(k=>[k,0]));
let cache=new WeakMap();
// Benchmark-only cold projection isolation.
export function resetDamageProjectionCache(){cache=new WeakMap();}
export function projectInvestment(d,keys,{optimized=true}={}){
 if(new Set(keys).size!==keys.length||keys.some(k=>!STAT_KEYS.includes(k))||keys.length>3)throw Error('Unsupported projection axes');
 keys=STAT_KEYS.filter(k=>keys.includes(k));let c=cache.get(d);if(!c){c=new Map();cache.set(d,c);}const ck=keys.join(',')+':'+Number(optimized);if(c.has(ck))return c.get(ck);
 const bg=d.backgroundBySpeed||UNIFORM_STAT_MARGINAL.map(p=>p*d.background),map=new Map();
 if(bg.length!==33||bg.some(x=>!Number.isFinite(x)||x<0)||Math.abs(sum(bg)-d.background)>1e-8)throw Error('Invalid background');
 function add(s,p,source){if(!p)return;const k=keys.map(x=>s[x]).join(','),r=map.get(k);if(r){r.probability+=p;r[source]+=p;}else{const sp=zero();for(const x of keys)sp[x]=s[x];map.set(k,{key:k,sp,probability:p,explicitMass:source==='explicitMass'?p:0,backgroundMass:source==='backgroundMass'?p:0});}}
 for(const r of d.explicit){if(!legalInvestment(r.sp)||!Number.isFinite(r.probability)||r.probability<0)throw Error('Illegal source build');add(r.sp,r.probability,'explicitMass');}
 const hasSpeed=keys.includes('spe'),other=keys.filter(k=>k!=='spe'),s=zero();
 const bgByFixed=optimized&&!hasSpeed&&d.background>0?Float64Array.from({length:67},(_,fixed)=>{let p=0;for(let speed=0;speed<=Math.min(32,66-fixed);speed++)p+=bg[speed]*dp[5-other.length][66-speed-fixed]/dp[5][66-speed];return p;}):null;
 function visit(i,used){
  if(i<keys.length){const k=keys[i];for(let x=0;x<=Math.min(32,66-used);x++){s[k]=x;visit(i+1,used+x);}s[k]=0;return;}
  if(bgByFixed){add(s,bgByFixed[used],'backgroundMass');return;}
  let p=0;const fixed=other.reduce((n,k)=>n+s[k],0);
  for(let speed=hasSpeed?s.spe:0;speed<=(hasSpeed?s.spe:Math.min(32,66-fixed));speed++){
   const remaining=66-speed-fixed;if(remaining>=0)p+=bg[speed]*dp[5-other.length][remaining]/dp[5][66-speed];
  }
  add(s,p,'backgroundMass');
 }
 if(d.background>0)visit(0,0);
 const rows=[...map.values()],mass=sum(rows.map(r=>r.probability));
 if(Math.abs(mass-1)>1e-8||rows.some(r=>!legalInvestment(r.sp)))throw Error('Projection mass/legality failure '+mass);
 const result={keys,rows,mass,sourceExplicit:d.explicit.length,backgroundMass:sum(rows.map(r=>r.backgroundMass))};c.set(ck,result);return result;
}
const physical=new Set('dragonclaw earthquake rockslide stoneedge closecombat drainpunch brickbreak machpunch bulletpunch ironhead iciclecrash icepunch firepunch thunderpunch flareblitz bravebird waterfall liquidation aquajet crunch suckerpunch shadowclaw shadowsneak xscissor poisonjab direclaw playrough highhorsepower woodhammer leafblade powerwhip seedbomb drillrun drillpeck aerialace fakeout firstimpression extremespeed quickattack uturn accelerock sacredsword doubleedge tackle populationbomb dualchop rockblast bulletseed iciclespear doublehit dualwingbeat tripleaxel'.split(' '));
const special=new Set('psychic psyshock psystrike flamethrower fireblast heatwave overheat hydropump surf muddywater scald waterpulse icebeam blizzard freezedry thunderbolt thunder discharge voltswitch electroweb energyball gigadrain leafstorm solarbeam shadowball hex darkpulse snarl dazzlinggleam moonblast hypervoice focusblast aurasphere earthpower sludgebomb sludgewave acidspray airslash hurricane dracometeor dragonpulse bugbuzz flashcannon icywind powergem expandingforce'.split(' '));
// Restricted fixed-board dependency whitelist; unverified dynamic mechanics
// are not silently assigned an exact projection.
export function damageDependencies(move,a,b){
 const m=id(move.id||move.name);
 if([effectiveAbility(a),effectiveAbility(b)].some(x=>['protosynthesis','quarkdrive','download','trace','imposter','illusion','receiver','powerofalchemy'].includes(x)))return null;
 if(m==='bodypress')return {attacker:['def'],defender:['hp','def']};
 if(m==='foulplay')return {attacker:[],defender:['hp','atk','def']};
 if(m==='gyroball'||m==='electroball')return {attacker:[move.category==='Physical'?'atk':'spa','spe'],defender:['hp',move.category==='Physical'?'def':'spd','spe']};
 if(m==='finalgambit')return {attacker:['hp'],defender:['hp']};
 if(['seismictoss','nightshade','superfang','naturesmadness','ruination','endeavor'].includes(m))return {attacker:[],defender:['hp']};
 if(move.category==='Physical'&&physical.has(m))return {attacker:['atk'],defender:['hp','def']};
 if(move.category==='Special'&&special.has(m))return {attacker:['spa'],defender:['hp',['psyshock','psystrike'].includes(m)?'def':'spd']};
 return null;
}
const unit=[{sp:null,probability:1,key:'known'}];
const merge=(map,x,p)=>{if(p)map.set(x,(map.get(x)||0)+p);};
function fromMap(map){const rows=[...map].sort((a,b)=>a[0]-b[0]),mass=sum(rows.map(r=>r[1]));if(Math.abs(mass-1)>1e-7)throw Error('Damage probability mass mismatch '+mass);return {rolls:rows.map(r=>r[0]),weights:rows.map(r=>r[1]/mass)};}
export function unconditionalDamage(estimate){
 if(!Array.isArray(estimate?.rolls)||!Number.isFinite(estimate.accuracy)||estimate.accuracy<0||estimate.accuracy>1)throw Error('No valid calculator distribution');
 const map=new Map();merge(map,0,1-estimate.accuracy);for(const r of weightedDamage(estimate.rolls,estimate.weights))merge(map,r.damage,r.weight*estimate.accuracy);return fromMap(map);
}
function withSpread(p,sp){return sp?{...p,sheet:{...p.sheet,sp:{...sp}}}:p;}
function publicOnly(p){if(p?.sheet?.sp||p?.stats||p?.max!==undefined||p?.maxHP!==undefined||p?.maxhp!==undefined||p?.evs||p?.sp)throw Error('Hidden investment in inferred participant');if(!p?.sheet?.nature)throw Error('Known nature required');}
export function createDamageReference({estimator,view,sets=[],maxPairs=120000,project=projectInvestment}){
 const est=estimator(view,sets,3,false),memo=new Map(),metrics={requests:0,unique:0,hits:0,fallbacks:0};
 function calc(a,b,m,foe,ally,context,sa,sb,ka,kb){
  const k=JSON.stringify([a,b,m.id,foe,ally,context,ka,kb]);metrics.requests++;
  if(memo.has(k)){metrics.hits++;return memo.get(k);}
  const x=est.damage(withSpread(a,sa),withSpread(b,sb),m,foe,ally,context);metrics.unique++;
  try{const d=unconditionalDamage(x);memo.set(k,d);return d;}catch(e){metrics.fallbacks++;throw Error('Calculator failed for '+m.id+': '+(est.failures.at(-1)?.message||e.message));}
 }
 function evaluate({a,b,move,attackerPrior=null,defenderPrior=null,foe=false,ally=false,context=view.field}){
  const dep=damageDependencies(move,a,b);if(!dep)throw Error('Unsupported projection: '+move.id);
  if((a.hp??100)!==100||(b.hp??100)!==100)throw Error('Reference requires full HP board');
  if(attackerPrior){if(!foe)throw Error('Inferred own attacker');publicOnly(a);}
  if(defenderPrior){if(!(foe?ally:!ally))throw Error('Inferred own defender');publicOnly(b);}
  const ap=attackerPrior?project(attackerPrior,dep.attacker):null,bp=defenderPrior?project(defenderPrior,dep.defender):null,ar=ap?.rows||unit,br=bp?.rows||unit,map=new Map();
  if(ar.length*br.length>maxPairs)throw Error('Exact pair budget exceeded: '+ar.length*br.length);
  for(const x of ar)for(const y of br){const d=calc(a,b,move,foe,ally,context,x.sp,y.sp,x.key,y.key),p=x.probability*y.probability;for(let i=0;i<d.rolls.length;i++)merge(map,d.rolls[i],p*d.weights[i]);}
  return {...fromMap(map),projection:{attacker:ar.length,defender:br.length,pairs:ar.length*br.length,attackerExplicit:ap?.sourceExplicit??1,defenderExplicit:bp?.sourceExplicit??1,attackerBackground:ap?.backgroundMass??0,defenderBackground:bp?.backgroundMass??0}};
 }
 function combined({a,second,b,move,secondMove,defenderPrior=null,context=view.field,secondContext=context}){
  const d1=damageDependencies(move,a,b),d2=damageDependencies(secondMove,second,b);
  if(!d1||!d2||(a.hp??100)!==100||(second.hp??100)!==100||(b.hp??100)!==100)throw Error('Unsupported combined projection');
  if(defenderPrior)publicOnly(b);
  const p=defenderPrior?project(defenderPrior,[...new Set([...d1.defender,...d2.defender])]):null,rows=p?.rows||unit,map=new Map();
  if(rows.length>maxPairs)throw Error('Combined pair budget exceeded');
  for(const y of rows){
   const k1=d1.defender.map(k=>y.sp?.[k]).join(','),k2=d2.defender.map(k=>y.sp?.[k]).join(',');
   const x=calc(a,b,move,false,false,context,null,y.sp,'known','combined:'+k1),z=calc(second,b,secondMove,false,false,secondContext,null,y.sp,'known','combined:'+k2);
   for(let i=0;i<x.rolls.length;i++)for(let j=0;j<z.rolls.length;j++)merge(map,x.rolls[i]+z.rolls[j],y.probability*x.weights[i]*z.weights[j]);
  }
  return {...fromMap(map),projection:{defender:rows.length,pairs:rows.length,defenderExplicit:p?.sourceExplicit??1,defenderBackground:p?.backgroundMass??0}};
 }
 return {evaluate,combined,metrics,calculator:()=>est.metrics(),failures:est.failures};
}
export function damageMean(d){return sum(d.rolls.map((x,i)=>x*d.weights[i]));}
export function koAt(d,hp){return sum(d.rolls.map((x,i)=>x>=hp-1e-10?d.weights[i]:0));}
export function compareDistributions(d,oracle,thresholds=[.25,.5,.75,1]){
 const points=[...new Set([...d.rolls,...oracle.rolls])].sort((a,b)=>a-b);let a=0,b=0,i=0,j=0,excess=0,base=0,w1=0;
 for(let n=0;n<points.length-1;n++){const x=points[n],width=points[n+1]-x;while(i<d.rolls.length&&d.rolls[i]<=x)a+=d.weights[i++];while(j<oracle.rolls.length&&oracle.rolls[j]<=x)b+=oracle.weights[j++];excess+=(a-b)**2*width;base+=b*(1-b)*width;w1+=Math.abs(a-b)*width;}
 const thresholdsOut=thresholds.map(hp=>{const predicted=koAt(d,hp),truth=koAt(oracle,hp);return {hp,predicted,truth,error:Math.abs(predicted-truth),brier:(predicted-truth)**2+truth*(1-truth),excessBrier:(predicted-truth)**2,uncertain:truth>1e-8&&truth<1-1e-8,falseCertain:predicted>=.95&&truth<.95-1e-8,falseSafe:predicted<=.05&&truth>.05+1e-8};});
 return {mean:damageMean(d),oracleMean:damageMean(oracle),meanError:Math.abs(damageMean(d)-damageMean(oracle)),wasserstein:w1,excessCRPS:excess,expectedCRPS:excess+base,thresholds:thresholdsOut};
}
