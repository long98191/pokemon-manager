// 6.5.4.2.2 shadow model. Frozen joint-v1 and production speed remain unchanged.
import {knowledgeID as id} from './doubles-knowledge.mjs';
import {publicBuild,teamSpeedContext} from './doubles-speed-priors.mjs';
import {STAT_KEYS,LEGAL_VECTOR_COUNT,UNIFORM_STAT_MARGINAL,legalInvestment,ruleDistribution,getJointPrior,explicitProbability} from './doubles-build-priors.mjs';
export const CONDITIONING_REVISION='competitive-build-2';
export const CONDITIONING_LAYERS=Object.freeze(['joint-v1','smoothed','nature','build','context','speed-reconciled']);
export const DEFAULT_CONDITIONING=Object.freeze({width:4,smoothMass:.35,globalFloor:.02,replicaStrength:8,transferStrength:3,transferLimit:24,cacheLimit:256});
const sum=a=>a.reduce((n,x)=>n+x,0),clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const vec=s=>STAT_KEYS.map(k=>s[k]),key=s=>vec(s).join(','),sp=a=>Object.fromEntries(STAT_KEYS.map((k,i)=>[k,a[i]]));
const same=(a,b)=>!!a&&a===b?1:0,intersection=(a,b)=>a.filter(x=>b.includes(x)).length,jaccard=(a,b)=>{const n=new Set([...a,...b]).size;return n?intersection(a,b)/n:0;};
const dp=Array.from({length:7},()=>Array(67).fill(0));dp[0].fill(1);
for(let n=1;n<=6;n++)for(let b=0;b<=66;b++)for(let x=0;x<=Math.min(32,b);x++)dp[n][b]+=dp[n-1][b-x];
if(dp[6][66]!==LEGAL_VECTOR_COUNT)throw Error('Legal support mismatch');
const uniformBg=mass=>UNIFORM_STAT_MARGINAL.map(p=>p*mass);
const bg=d=>d.backgroundBySpeed||uniformBg(d.background);
function make(rows,backgroundBySpeed){
 const m=new Map();for(const r of rows){if(!legalInvestment(r.sp)||!Number.isFinite(r.probability)||r.probability<0)throw Error('Invalid hypothesis');if(!r.probability)continue;const k=key(r.sp),old=m.get(k);if(old)old.probability+=r.probability;else m.set(k,{sp:r.sp,probability:r.probability});}
 if(backgroundBySpeed.length!==33||backgroundBySpeed.some(x=>!Number.isFinite(x)||x<0))throw Error('Invalid background');
 const total=sum([...m.values()].map(r=>r.probability))+sum(backgroundBySpeed);if(!(total>0))throw Error('Empty distribution');
 const explicit=[...m.values()].map(r=>Object.freeze({sp:Object.freeze({...r.sp}),probability:r.probability/total})),background=backgroundBySpeed.map(x=>x/total);
 return Object.freeze({explicit:Object.freeze(explicit),background:sum(background),backgroundBySpeed:Object.freeze(background)});
}
function mix(a,b,w){const ba=bg(a),bb=bg(b);return make([...a.explicit.map(r=>({...r,probability:r.probability*(1-w)})),...b.explicit.map(r=>({...r,probability:r.probability*w}))],ba.map((p,i)=>p*(1-w)+bb[i]*w));}
const uniform=make([],uniformBg(1));
const empirical=rows=>make(rows.map(r=>({sp:r.sp,probability:r.weight})),uniformBg(0));
// Exact background conditioned on speed: five other coordinates with sum <= 66-speed.
export function conditionedProbability(d,s){if(!legalInvestment(s))return 0;return bg(d)[s.spe]/dp[5][66-s.spe]+explicitProbability(d,s);}
const margCache=new WeakMap();
export function conditionedMarginals(d){
 let cached=margCache.get(d);if(cached)return cached;
 const b=bg(d),out=Object.fromEntries(STAT_KEYS.map(k=>[k,Array(33).fill(0)])),nonSpeed=STAT_KEYS.slice(0,5);
 for(let s=0;s<33;s++){out.spe[s]=b[s];for(let x=0;x<=Math.min(32,66-s);x++){const p=b[s]*dp[4][66-s-x]/dp[5][66-s];for(const k of nonSpeed)out[k][x]+=p;}}
 for(const r of d.explicit)for(const k of STAT_KEYS)out[k][r.sp[k]]+=r.probability;
 for(const k of STAT_KEYS)Object.freeze(out[k]);cached=Object.freeze(out);margCache.set(d,cached);return cached;
}
export function reconcileSpeed(d,target){
 if(!Array.isArray(target)||target.length!==33||target.some(p=>!Number.isFinite(p)||p<=0)||Math.abs(sum(target)-1)>1e-9)throw Error('Positive normalized speed marginal required');
 const current=conditionedMarginals(d).spe;if(current.some(p=>!(p>0)))throw Error('Missing speed support');
 const ratio=target.map((p,i)=>p/current[i]);
 return make(d.explicit.map(r=>({...r,probability:r.probability*ratio[r.sp.spe]})),bg(d).map((p,i)=>p*ratio[i]));
}
export function sampleConditioned(d,rng){
 const draw=()=>{const r=rng();if(!Number.isFinite(r)||r<0||r>=1)throw Error('Invalid RNG');return r;};
 let u=draw();for(const r of d.explicit){if(u<r.probability)return {...r.sp};u-=r.probability;}
 const b=bg(d);let pick=draw()*sum(b),speed=0;for(;speed<32;speed++){pick-=b[speed];if(pick<0)break;}
 let budget=66-speed;const a=[];for(let i=0;i<5;i++){let p=draw()*dp[5-i][budget],x=0;for(;x<Math.min(32,budget);x++){p-=dp[4-i][budget-x];if(p<0)break;}a.push(x);budget-=x;}return sp([...a,speed]);
}
// A finite, auditable kernel: a single transfer of 1..width points between
// coordinates, including unused SP as a seventh coordinate. Does not claim
// exhaustive coverage of the entire L1 ball. Same-budget moves are preferred.
export function neighbours(s,width=4){
 if(!legalInvestment(s)||!Number.isInteger(width)||width<1||width>8)throw Error('Invalid neighbourhood');
 const a=vec(s);a.push(66-sum(a));const rows=[];
 for(let i=0;i<7;i++)for(let j=0;j<7;j++)if(i!==j)for(let n=1;n<=Math.min(width,a[i],(j===6?66:32)-a[j]);n++){
  const b=[...a];b[i]-=n;b[j]+=n;rows.push({sp:sp(b.slice(0,6)),probability:Math.exp(-n/Math.max(1,width/2))*(i===6||j===6?.15:1)});
 }
 const total=sum(rows.map(r=>r.probability));return rows.map(r=>({...r,probability:r.probability/total}));
}
export function smoothInvestment(d,{width=4,smoothMass=.35,globalFloor=.02,kernelCache}={}){
 if(!Number.isInteger(width)||width<1||width>8||!Number.isFinite(smoothMass)||smoothMass<0||smoothMass>1||!Number.isFinite(globalFloor)||globalFloor<0||globalFloor>=1)throw Error('Invalid smoothing config');
 const rows=[];
 for(const r of d.explicit){
  const k=width+':'+key(r.sp);let ns=kernelCache?.get(k);if(!ns){ns=neighbours(r.sp,width);if(kernelCache){if(kernelCache.size>=4096)kernelCache.delete(kernelCache.keys().next().value);kernelCache.set(k,ns);}}
  rows.push({...r,probability:r.probability*(ns.length?1-smoothMass:1)});for(const n of ns)rows.push({...n,probability:r.probability*smoothMass*n.probability});
 }
 const result=make(rows,bg(d));return result.background>=globalFloor?result:mix(result,uniform,(globalFloor-result.background)/(1-result.background));
}
const recovery=new Set(['recover','roost','slackoff','synthesis','moonlight','morningsun','shoreup','rest','wish','strengthsap','healorder','milkdrink','softboiled','lifedew']);
const disrupt=new Set(['fakeout','partingshot','willowisp','thunderwave','taunt','encore','spore','hypnosis','followme','ragepowder','wideguard','helpinghand','haze','clearsmog','trickroom','tailwind','reflect','lightscreen','auroraveil','snarl','icywind','electroweb','strugglebug','pollenpuff']);
const physicalSetup=new Set(['swordsdance','dragondance','bulkup','bellydrum','coil','shiftgear','honeclaws']);
const specialSetup=new Set(['nastyplot','calmmind','quiverdance','tailglow']);
const defenseSetup=new Set(['irondefense','acidarmor','cottonguard','stockpile','cosmicpower','amnesia']);
const noOwnOffense=new Set(['foulplay','seismictoss','nightshade','superfang','naturesmadness','ruination','endeavor','finalgambit','psywave','counter','mirrorcoat','metalburst','comeuppance','bide']);
const protectedMoves=new Set(['protect','detect','endure','spikyshield','kingsshield','banefulbunker','silktrap','burningbulwark','obstruct']);
function formFor(dex,b){const base=dex.species.get(b.species),stone=dex.items?.get?.(b.item)?.megaStone;const mega=typeof stone==='string'?stone:stone?.[base.name]||stone?.[base.id];const target=mega&&dex.species.get(mega);return target?.exists&&target.baseStats?target:base;}
export function buildFeatures(dex,input,ctx=teamSpeedContext([])){
 const b=publicBuild(input,dex),n=dex.natures.get(b.nature)||{},base=formFor(dex,b).baseStats||{};
 let atk=0,spa=0,def=0,utility=0,heal=0,setupAtk=0,setupSpa=0,setupDef=0,independent=0;
 for(const m of b.moves){
  const move=dex.moves.get(m);if(recovery.has(m))heal++;if(disrupt.has(m))utility++;
  if(physicalSetup.has(m))setupAtk++;if(specialSetup.has(m))setupSpa++;if(defenseSetup.has(m))setupDef++;
  if(m==='bodypress'){def++;continue;}if(noOwnOffense.has(m)||typeof move?.damage==='number'||move?.damage==='level'){independent++;continue;}
  if(protectedMoves.has(m)||m==='fakeout'||m==='clearsmog')continue;
  if(move?.category==='Physical')atk+=m==='uturn'||m==='flipturn'?.5:1;
  if(move?.category==='Special')spa+=m==='voltswitch'||m==='snarl'||m==='icywind'||m==='electroweb'?.5:1;
 }
 const role=atk+spa+def===0?(b.moves.length?'support':'unknown'):utility+heal>=2?'utility':atk&&spa?'mixed':def&&!atk&&!spa?'defense-offense':atk>=spa?'physical':'special';
 return {build:b,plus:n.plus||'',minus:n.minus||'',base:Object.fromEntries(STAT_KEYS.map(k=>[k,base[k]??80])),atk,spa,def,utility,heal,setupAtk,setupSpa,setupDef,independent,role,ctx};
}
function natureLikelihood(f,s){
 let score=0;if(f.plus&&f.plus!=='hp')score+=.5*s[f.plus]/32;if(f.minus&&f.minus!=='hp')score-=.65*s[f.minus]/32;return Math.exp(score);
}
function likelihood(f,s,layer){
 let log=Math.log(natureLikelihood(f,s));if(layer==='nature')return Math.exp(log);
 const scale=1/32,bulk=(s.hp+.6*s.def+.6*s.spd)*scale;
 if(f.build.moves.length){
  if(f.atk&&!f.spa)log+=.9*(s.atk-.7*s.spa)*scale;
  if(f.spa&&!f.atk)log+=.9*(s.spa-.7*s.atk)*scale;
  if(f.def)log+=.7*s.def*scale;
  if(!f.atk&&!f.spa)log-=.65*(s.atk+s.spa)*scale;
  log+=.22*Math.min(3,f.utility+f.heal)*bulk;
  log+=.5*(Number(f.setupAtk>0)*s.atk+Number(f.setupSpa>0)*s.spa+Number(f.setupDef>0)*s.def)*scale;
 }
 if(['choiceband','lifeorb','muscleband'].includes(f.build.item)&&f.atk)log+=.35*s.atk*scale;
 if(['choicespecs','wiseglasses','lifeorb'].includes(f.build.item)&&f.spa)log+=.35*s.spa*scale;
 if(f.build.item==='choicescarf')log+=.35*s.spe*scale;
 if(['sitrusberry','leftovers','assaultvest','rockyhelmet'].includes(f.build.item))log+=.25*bulk;
 if(layer==='context'){
  if(f.ctx.trick&&f.base.spe<85)log-=.5*s.spe*scale;
  if(f.minus==='spe'&&f.ctx.trick)log-=.35*s.spe*scale;
  if(f.ctx.tailwind&&f.role!=='support')log+=.12*s.spe*scale;
  const weather={chlorophyll:'sun',swiftswim:'rain',sandrush:'sand',slushrush:'snow'}[f.build.ability];
  if(weather&&f.ctx.weather.includes(weather))log+=.18*s.spe*scale;
 }
 return Math.exp(clamp(log,-2,2));
}
function similarity(f,r,layer){
 const a=f.build,b=r.build;let score=1.8*same(a.nature,b.nature)+.55*same(f.plus,r.plus)+.4*same(f.minus,r.minus),max=2.75;
 if(layer!=='nature'){score+=1.25*same(a.item,b.item)+.9*same(a.ability,b.ability)+1.8*jaccard(a.moves,b.moves)+.7*same(f.role,r.role);max+=4.65;}
 if(layer==='context'){score+=.35*Number(!!f.ctx.trick===!!r.ctx.trick)+.35*Number(f.ctx.tailwind===r.ctx.tailwind)+.4*jaccard(f.ctx.weather,r.ctx.weather);max+=1.1;}
 return Math.exp((score-max)/1.6);
}
function condition(base,rows,f,layer,cfg){
 // Bounded heuristic tilts are soft. Replica evidence contributes via a
 // smoothed mixture, never as invented conditional ladder observations.
 const tilted=make(base.explicit.map(r=>({...r,probability:r.probability*likelihood(f,r.sp,layer)})),bg(base));
 const weighted=rows.map(r=>({...r,weight:r.weight*similarity(f,r.features,layer)})),mass=sum(weighted.map(r=>r.weight));
 return mass>0?mix(tilted,empirical(weighted),Math.min(.6,mass/(mass+cfg.replicaStrength))):tilted;
}
const family=(dex,s)=>id(dex.species.get(s)?.baseSpecies||s);
function transferDistance(f,r){
 const g=r.features;let distance=0;
 for(const k of STAT_KEYS)distance+=Math.abs(f.base[k]-g.base[k])/90;
 distance+=1.4*Number(f.role!==g.role)+.4*(Math.abs(f.atk-g.atk)+Math.abs(f.spa-g.spa)+Math.abs(f.def-g.def))+.35*Math.abs(f.utility-g.utility)+.3*Number(f.plus!==g.plus)+.3*Number(f.minus!==g.minus)+.3*Number(!!f.ctx.trick!==!!g.ctx.trick);
 return distance;
}
export function createBuildConditioningModel({dex,database,config={},optimized=true}){
 const cfg={...DEFAULT_CONDITIONING,...(!optimized?{cacheLimit:16}:{}),...config};if(!Number.isInteger(cfg.width)||cfg.width<1||cfg.width>8||!['smoothMass','globalFloor'].every(k=>Number.isFinite(cfg[k])&&cfg[k]>=0&&cfg[k]<1)||!['replicaStrength','transferStrength'].every(k=>Number.isFinite(cfg[k])&&cfg[k]>0)||!['transferLimit','cacheLimit'].every(k=>Number.isInteger(cfg[k])&&cfg[k]>0))throw Error('Invalid conditioning config');
 const cache=new Map(),contextCache=new Map(),kernelCache=new Map(),metrics={hits:0,misses:0,evictions:0,contextHits:0,contextMisses:0,contextEvictions:0,smoothingCalls:0,conditioningCalls:0,transferCandidates:0,layerComputations:{}},index={},all=[],byRole=new Map();
 for(const [species,rows] of Object.entries(database.index)){index[species]=rows.map(r=>({...r,features:buildFeatures(dex,r.build,r.context),family:family(dex,species),rank:database.profiles[species]?.ladder?.rank??null}));all.push(...index[species]);}
 for(const r of all){const role=r.features.role;if(!byRole.has(role))byRole.set(role,[]);byRole.get(role).push(r);}
 const smooth=d=>{metrics.smoothingCalls++;return smoothInvestment(d,{...cfg,kernelCache});};
 const conditioned=(base,rows,f,layer)=>{metrics.conditioningCalls++;return condition(base,rows,f,layer,cfg);};
 const touch=(m,k,v,eviction)=>{m.delete(k);if(m.size>=cfg.cacheLimit){m.delete(m.keys().next().value);metrics[eviction]++;}m.set(k,v);return v;};
 const lazy=(obj,k,fn)=>{let computed=false,value;Object.defineProperty(obj,k,{enumerable:true,get(){if(!computed){value=fn();computed=true;metrics.layerComputations[k]=(metrics.layerComputations[k]||0)+1;}return value;}});};
 function transfer(f,p,masked){
  const rank=p?.ladder?.rank??null,fam=family(dex,f.build.species);
  // Exclude same registered species family AND all forms sharing a ladder rank.
  // This applies even for ordinary sparse transfer, not just held-out masking.
  const pool=optimized?(byRole.get(f.role)||[]):all;metrics.transferCandidates+=pool.length;
  const candidates=pool.filter(r=>r.family!==fam&&(rank===null||r.rank!==rank)&&r.features.role===f.role).map(r=>({r,distance:transferDistance(f,r)})).sort((a,b)=>a.distance-b.distance).slice(0,cfg.transferLimit);
  const rows=candidates.map(({r,distance})=>({...r,weight:r.weight*Math.exp(-distance)}));return {rows,mass:sum(rows.map(r=>r.weight)),species:[...new Set(rows.map(r=>r.build.species))].sort(),masked};
 }
 function infer(input,{roster=[],speed=null,maskSpecies=false}={}){
  const b=publicBuild(input,dex),ctx=teamSpeedContext(roster.map(r=>publicBuild(r,dex)));
  const cacheKey=JSON.stringify([b,ctx,speed,maskSpecies]),previous=cache.get(cacheKey);if(previous){metrics.hits++;cache.delete(cacheKey);cache.set(cacheKey,previous);return previous;}metrics.misses++;
  const f=buildFeatures(dex,b,ctx),p=getJointPrior(database,b.species);
  // Validate/copy the target now, rather than letting later mutation change a lazy result.
  if(speed&&!maskSpecies&&(!Array.isArray(speed)||speed.length!==33||speed.some(p=>!Number.isFinite(p)||p<=0)||Math.abs(sum(speed)-1)>1e-9))throw Error('Positive normalized speed marginal required');
  const targetSpeed=speed&&!maskSpecies?speed.slice():null;
  let result;
  if(!optimized){
  const fallback=ruleDistribution(dex.species.get(b.species)),base=maskSpecies?fallback:p?.distributions.ladder||fallback,rows=maskSpecies?[]:index[id(p?.species||b.species)]||[];
  const natureBase=conditioned(base,rows,f,'nature'),buildBase=conditioned(base,rows,f,'build'),contextBase=conditioned(base,rows,f,'context');
  const t=maskSpecies||!p||p.effectiveCount<3?transfer(f,p,maskSpecies):{rows:[],mass:0,species:[],masked:false};
  const contextWithTransfer=t.mass>0?mix(contextBase,empirical(t.rows),Math.min(.35,t.mass/(t.mass+cfg.transferStrength))):contextBase;
  const context=smooth(contextWithTransfer),models={'joint-v1':base,smoothed:smooth(base),nature:smooth(natureBase),build:smooth(buildBase),context,'speed-reconciled':speed&&!maskSpecies?reconcileSpeed(context,speed):context};
  result=Object.freeze({public:b,features:f,models:Object.freeze(models),rawObserved:new Set(maskSpecies?[]:[...(p?.ladder?.entries||[]).map(r=>key(r.sp)),...rows.map(r=>key(r.sp))]),transferSpecies:t.species,transferMass:t.mass,maskSpecies});
  }else{
   const contextKey=JSON.stringify([b,ctx,maskSpecies]);let entry=contextCache.get(contextKey);
   if(entry){metrics.contextHits++;touch(contextCache,contextKey,entry,'contextEvictions');}
   else{
    metrics.contextMisses++;
    const fallback=ruleDistribution(dex.species.get(b.species)),base=maskSpecies?fallback:p?.distributions.ladder||fallback,rows=maskSpecies?[]:index[id(p?.species||b.species)]||[];
    const t=maskSpecies||!p||p.effectiveCount<3?transfer(f,p,maskSpecies):{rows:[],mass:0,species:[],masked:false};
    const layers={'joint-v1':base},features=structuredClone(f);
    lazy(layers,'smoothed',()=>smooth(base));
    lazy(layers,'nature',()=>smooth(conditioned(base,rows,features,'nature')));
    lazy(layers,'build',()=>smooth(conditioned(base,rows,features,'build')));
    lazy(layers,'context',()=>{const cb=conditioned(base,rows,features,'context');return smooth(t.mass>0?mix(cb,empirical(t.rows),Math.min(.35,t.mass/(t.mass+cfg.transferStrength))):cb);});
    entry={layers:Object.freeze(layers),rawObserved:new Set(maskSpecies?[]:[...(p?.ladder?.entries||[]).map(r=>key(r.sp)),...rows.map(r=>key(r.sp))]),transferSpecies:t.species,transferMass:t.mass};
    touch(contextCache,contextKey,entry,'contextEvictions');
   }
   const models={'joint-v1':entry.layers['joint-v1']};
   for(const layer of ['smoothed','nature','build','context'])Object.defineProperty(models,layer,{enumerable:true,get:()=>entry.layers[layer]});
   lazy(models,'speed-reconciled',()=>targetSpeed?reconcileSpeed(entry.layers.context,targetSpeed):entry.layers.context);
   result=Object.freeze({public:b,features:f,models:Object.freeze(models),rawObserved:new Set(entry.rawObserved),transferSpecies:[...entry.transferSpecies],transferMass:entry.transferMass,maskSpecies});
  }
  if(cache.size>=cfg.cacheLimit){cache.delete(cache.keys().next().value);metrics.evictions++;}cache.set(cacheKey,result);return result;
 }
 return {infer,metrics,config:cfg,cacheSizes:()=>({results:cache.size,contexts:contextCache.size,kernels:kernelCache.size})};
}
export const investmentKey=key;
