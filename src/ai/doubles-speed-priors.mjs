// Shadow-only competitive SP inference. No opponent hidden stats, own sets or BK.
import {knowledgeID as id} from './doubles-knowledge.mjs';
import {aggregateSpeed,compareSpeedDistributions} from './doubles-speed.mjs';
import {ladderAnchor,ladderRatio,shiftLadderContext} from './doubles-speed-ladder.mjs';
export const PRIOR_REVISION='competitive-speed-5.1';
export const PRIOR_LAYERS=['uniform','rule','species','nature','build'];
export const DEFAULT_PRIOR_CONFIG=Object.freeze({floor:0.10,speciesStrength:8,natureStrength:6,buildStrength:5,cacheLimit:512,ladderWeight:.5});
const SP=Array.from({length:33},(_,i)=>i),keys=['hp','atk','def','spa','spd','spe'];
const uniform=()=>SP.map(()=>1/33),normalize=a=>{const sum=a.reduce((s,x)=>s+x,0);return sum>0?a.map(x=>x/sum):uniform();};
const mix=(a,b,w)=>a.map((x,i)=>x*(1-w)+b[i]*w);
const smooth=(counts,base,k)=>normalize(counts.map((x,i)=>x+k*base[i]));
const sum=a=>a.reduce((s,x)=>s+x,0),hist=rows=>{const a=SP.map(()=>0);for(const r of rows)a[r.sp]+=r.weight??1;return a;};
const natureClass=(dex,n)=>{const d=n&&dex.natures.get(n);return !d||d.exists===false?'unknown':d.plus==='spe'?'plus':d.minus==='spe'?'minus':'neutral';};
const mul=n=>n==='plus'?110:n==='minus'?90:100;
const unique=a=>[...new Set(a)].sort();
const textMoves=s=>unique((s?.moves||s?.moveNames||[]).map(id).filter(Boolean));
// Pasted teams sometimes name the Mega rather than the registered base form.
// Retain the archival set verbatim; canonicalize only the model's public features.
// If the pasted ability belongs exclusively to the Mega, its base ability is unknown.
export function publicBuild(s,dex){
 const b={species:id(s?.species),nature:id(s?.nature),item:id(s?.item??s?.itemName),ability:id(s?.ability??s?.abilityName),moves:textMoves(s)};
 if(!dex?.species?.get)return b;
 const form=dex.species.get(b.species);
 if(!form?.isMega&&!/-mega(?:-|$)/i.test(form?.name||''))return b;
 const stone=dex.items?.get?.(b.item);
 const fromStone=Object.entries(stone?.megaStone||{}).filter(([,v])=>id(v)===b.species).map(([k])=>k);
 const origins=[form.battleOnly,form.changesFrom].flat().filter(x=>typeof x==='string'&&x);
 const candidates=unique((fromStone.length?fromStone:origins.length?origins:[form.baseSpecies]).filter(Boolean).map(id));
 if(candidates.length!==1)return b;
 const parent=dex.species.get(candidates[0]);
 if(!parent?.exists||parent.isMega)return b;
 return {...b,species:id(parent.name||parent.id),ability:Object.values(parent.abilities||{}).some(a=>id(a)===b.ability)?b.ability:''};
}
export const publicBuildKey=(s,dex)=>JSON.stringify(publicBuild(s,dex));
export const fullBuildKey=(s,dex)=>JSON.stringify([publicBuild(s,dex),keys.map(k=>s.evs?.[k]??0)]);
const same=(a,b)=>a&&b&&a===b?1:0;
const intersects=(a,b)=>a.some(x=>b.includes(x));
const has=(a,x)=>a.includes(x);
const weatherAbilities={chlorophyll:'sun',swiftswim:'rain',sandrush:'sand',slushrush:'snow'};
const setters={drought:'sun',drizzle:'rain',sandstream:'sand',snowwarning:'snow'};
const weatherMoves={sunnyday:'sun',raindance:'rain',sandstorm:'sand',snowscape:'snow'};
const speedControl=['tailwind','trickroom','icywind','electroweb','thunderwave'];
const slowMoves=['trickroom','gyroball','partingshot','chillyreception'];
const disruption=['taunt','encore','spore','hypnosis','willowisp','fakeout','tailwind'];
const setup=['dragondance','quiverdance','agility','rockpolish','shiftgear'];
export function teamSpeedContext(roster){
 const weather=unique(roster.flatMap(s=>[setters[s.ability],...s.moves.map(m=>weatherMoves[m]),s.item==='charizarditey'?'sun':null].filter(Boolean)));
 const trick=roster.filter(s=>has(s.moves,'trickroom')).length,tailwind=roster.some(s=>has(s.moves,'tailwind'));
 return {weather,trick,tailwind,slowSpecies:roster.map(s=>s.species).sort()};
}
function targetSpecies(dex,b){const base=dex.species.get(b.species),mega=dex.items?.get?.(b.item)?.megaStone?.[base.name];return mega?dex.species.get(mega):base;}
function features(dex,b,ctx){
 const s=targetSpecies(dex,b),st=s?.baseStats||{},moves=b.moves.map(m=>dex.moves?.get?.(m)||{}),attack=moves.filter(m=>m.category&&m.category!=='Status'&&(m.priority??0)<=0&&(m.basePower>0||m.damage||m.basePowerCallback)).length;
 const slow=b.moves.filter(m=>has(slowMoves,m)).length,fast=b.moves.filter(m=>has(disruption,m)).length;
 const role=attack>=3?'attacker':attack===0&&b.moves.length?'support':attack>=1?'mixed':'unknown';
 return {base:st.spe??75,offense:Math.max(st.atk??80,st.spa??80),bulk:((st.hp??80)+(st.def??80)+(st.spd??80))/3,nature:natureClass(dex,b.nature),role,slow,fast,setup:b.moves.some(m=>has(setup,m)),boosted:!!weatherAbilities[b.ability]&&has(ctx.weather,weatherAbilities[b.ability])||b.ability==='unburden',scarf:b.item==='choicescarf',trick:ctx.trick,tailwind:ctx.tailwind,control:b.moves.filter(m=>has(speedControl,m)).length};
}
function kernel(center,width){return normalize(SP.map(s=>Math.exp(-(((s-center)/width)**2))));}
const templates={max:mix(kernel(32,1.5),SP.map(s=>Number(s===32)),.6),high:kernel(25,6),moderate:kernel(16,10),creep:kernel(4,5),min:mix(kernel(0,1.7),SP.map(s=>Number(s===0)),.6),flex:uniform()};
function thresholdPrior(dex,b,f,tiers){
 const base=f.base,n=mul(f.nature),multipliers=[1,...(f.scarf?[1.5]:[]),...(f.boosted||f.tailwind?[2]:[]),...(f.setup?[1.5]:[])],weights=SP.map(()=>0);
 for(const t of tiers)for(const m of new Set(multipliers)){
  const sp=SP.find(s=>Math.floor(Math.floor((base+20+s)*n/100)*m)>t.speed);
  if(sp!==undefined&&sp>0){weights[sp]+=t.weight*(m===1?1:.6);if(sp<32)weights[sp+1]+=t.weight*.15;}
 }
 return sum(weights)?normalize(weights):templates.high;
}
function rulePrior(dex,b,ctx,tiers){
 const f=features(dex,b,ctx),fast=Math.max(0,Math.min(1,(f.base-55)/70)),slow=1-fast;
 const offensive=f.role==='attacker'?1:f.role==='mixed'?.55:.15;
 let w={max:.3+3*fast+1.1*offensive+1.8*(f.nature==='plus')+.4*f.fast,
 high:1+fast+.7*offensive+Number(f.scarf||f.boosted||f.tailwind||f.setup),
 moderate:1+Math.max(0,(f.bulk-75)/50),creep:.5+2*slow+Number(f.role==='support'),
 min:.3+1.6*slow+4*(f.nature==='minus')+2*Number(f.trick>0&&f.base<75)+Number(f.slow>0),flex:.5};
 if(f.nature==='minus'){w.max*=.15;w.high*=.4;}if(f.nature==='plus'){w.min*=.15;w.creep*=.35;}
 if(b.item==='ironball'){w.min*=3;w.max*=.1;}
 const targeted=thresholdPrior(dex,b,f,tiers),a=SP.map(s=>Object.entries(w).reduce((v,[k,x])=>v+x*(k==='high'?.5*templates.high[s]+.5*targeted[s]:templates[k][s]),0));
 return normalize(a);
}
function similarity(a,b,af,bf,ac,bc){
 const union=new Set([...a.moves,...b.moves]),j=union.size?a.moves.filter(x=>b.moves.includes(x)).length/union.size:0;
 const score=1.8*same(a.nature,b.nature)+1.5*same(a.item,b.item)+1.1*same(a.ability,b.ability)+1.6*j+.45*Number(af.role===bf.role)+.35*Number(ac.tailwind===bc.tailwind)+.35*Number(!!ac.trick===!!bc.trick)+.4*Number(intersects(ac.weather,bc.weather));
 return Math.exp((score-7.55)/1.7);
}
export function auditReplicaTeams({dex,teams,validateTeam}){
 const accepted=[],rejected=[];
 for(const t of teams){const errors=[];if(!Array.isArray(t.sets)||t.sets.length!==6)errors.push('not six sets');
  for(const s of t.sets||[]){if(!dex.species.get(s.species)?.exists||!dex.abilities.get(s.ability)?.exists||s.item&&!dex.items.get(s.item)?.exists||!dex.natures.get(s.nature)?.exists||s.moves?.length!==4||s.moves.some(m=>!dex.moves.get(m)?.exists)||keys.some(k=>!Number.isInteger(s.evs?.[k])||s.evs[k]<0||s.evs[k]>32)||keys.reduce((a,k)=>a+(s.evs?.[k]||0),0)>66)errors.push('invalid set: '+s.species);}
  if(!errors.length&&validateTeam){try{errors.push(...(validateTeam(structuredClone(t.sets).map(s=>({...s,name:s.species,level:50})))||[]));}catch(e){errors.push(String(e));}}
  if(errors.length)rejected.push({title:t.title,errors});else accepted.push(t);
 }
 return {accepted,rejected,sets:accepted.reduce((a,t)=>a+t.sets.length,0)};
}
const compatible=(a,b)=>a.species===b.species&&a.nature===b.nature&&a.item===b.item&&(!a.ability||!b.ability||a.ability===b.ability);
const near=(a,b)=>compatible(a,b)&&a.moves.filter(m=>b.moves.includes(m)).length>=3;
const abilityFreeKey=b=>JSON.stringify([b.species,b.nature,b.item,b.moves]);
export function excludeEvaluationTeams(training,evaluation,dex){
 const targets=evaluation.map(t=>t.sets.map(s=>publicBuild(s,dex))),held=targets.flat(),publicKeys=new Set(held.map(b=>JSON.stringify(b))),allAbilityFree=new Set(held.map(abilityFreeKey)),unknownAbilityFree=new Set(held.filter(b=>!b.ability).map(abilityFreeKey));
 let excludedTeams=0,excludedSets=0;
 const retained=[];for(const t of training){const roster=t.sets.map(s=>publicBuild(s,dex));if(targets.some(x=>roster.filter(s=>x.some(b=>near(s,b))).length>=4)){excludedTeams++;excludedSets+=t.sets.length;continue;}
  const keep=t.sets.filter((s,i)=>{const b=roster[i],k=abilityFreeKey(b);return !publicKeys.has(JSON.stringify(b))&&!unknownAbilityFree.has(k)&&(!!b.ability||!allAbilityFree.has(k));});excludedSets+=t.sets.length-keep.length;
  if(keep.length)retained.push({...t,sets:keep,publicRoster:roster});
 }
 return {teams:retained,excludedTeams,excludedSets};
}
export function groupedFolds(teams,k=5,dex){
 const parent=teams.map((_,i)=>i),root=i=>parent[i]===i?i:parent[i]=root(parent[i]);
 const builds=teams.map(t=>t.sets.map(s=>publicBuild(s,dex)));
 for(let i=0;i<teams.length;i++)for(let j=0;j<i;j++)if(builds[i].filter(a=>builds[j].some(b=>near(a,b))).length>=4)parent[root(i)]=root(j);
 const groups=new Map();for(let i=0;i<teams.length;i++){const r=root(i);if(!groups.has(r))groups.set(r,[]);groups.get(r).push(i);}
 const folds=Array.from({length:k},()=>[]);for(const g of [...groups.values()].sort((a,b)=>b.length-a.length||a[0]-b[0]))folds.reduce((a,b)=>a.length<=b.length?a:b).push(...g);
 return folds;
}
function referenceRows(dex,teams){
 const counts=new Map();for(const t of teams)for(const s of t.sets){const key=fullBuildKey(s,dex);counts.set(key,(counts.get(key)||0)+1);}
 const rows=[];for(const t of teams){const ctx=teamSpeedContext(t.publicRoster||t.sets.map(s=>publicBuild(s,dex)));for(const s of t.sets){const b=publicBuild(s,dex);rows.push({build:b,context:ctx,features:features(dex,b,ctx),sp:s.evs.spe,weight:1/counts.get(fullBuildKey(s,dex))});}}
 return rows;
}
export function buildPriorDatabase({dex,teams,legalSpecies,config={},ladder={profiles:{},metadata:null}}){
 const cfg={...DEFAULT_PRIOR_CONFIG,...config};if(!(cfg.floor>0&&cfg.floor<1)||!['speciesStrength','natureStrength','buildStrength','cacheLimit'].every(k=>Number.isFinite(cfg[k])&&cfg[k]>0)||!Number.isInteger(cfg.cacheLimit)||!Number.isFinite(cfg.ladderWeight)||cfg.ladderWeight<0||cfg.ladderWeight>1)throw Error('Invalid prior config');
 const rows=referenceRows(dex,teams),index={},freq={};for(const r of rows){(index[r.build.species]??=[]).push(r);freq[r.build.species]=(freq[r.build.species]||0)+r.weight;}
 const tiers=[];for(const [species,n] of Object.entries(freq).sort((a,b)=>b[1]-a[1]).slice(0,24)){const s=dex.species.get(species);if(!s.baseStats)continue;for(const m of [100,110])tiers.push({species,speed:Math.floor((s.baseStats.spe+52)*m/100),weight:Math.sqrt(n)});}
 const profiles={},aliases={};const empty=teamSpeedContext([]);
 for(const s of legalSpecies||dex.species.all()){
  if(!s?.exists||!Number.isFinite(s.baseStats?.spe))continue;const species=id(s.name||s.id);
  if(s.battleOnly||s.isMega){const parents=Array.isArray(s.battleOnly)?s.battleOnly:[s.battleOnly||s.changesFrom||s.baseSpecies];aliases[species]=parents.filter(Boolean).map(id);continue;}
  const r=index[species]||[],counts=hist(r),base=rulePrior(dex,publicBuild({species}),empty,tiers),speciesPrior=smooth(counts,base,cfg.speciesStrength);
  const l=cfg.ladderWeight>0?ladder.profiles[species]:null,oldMarginal=mix(speciesPrior,uniform(),cfg.floor),anchored=l?mix(ladderAnchor(speciesPrior,l,cfg.ladderWeight),uniform(),cfg.floor):oldMarginal,ratio=l?ladderRatio(oldMarginal,anchored):null;
  const nature={};for(const n of ['plus','neutral','minus']){const nr=r.filter(x=>x.features.nature===n),c=hist(nr);nature[n]={count:nr.length,effectiveCount:sum(c),counts:c,prior:mix(shiftLadderContext(smooth(c,speciesPrior,cfg.natureStrength),ratio),uniform(),cfg.floor)};}
  profiles[species]={species:s.name,baseSpeed:s.baseStats.spe,count:r.length,effectiveCount:sum(counts),counts,source:l?'ladder-anchored':r.length?'empirical-smoothed':'rule-fallback',prior:anchored,nature,...(l?{ladder:{rank:l.rank,listedMass:l.listedMass,unlistedMass:l.unlistedMass,ratio}}:{})};
 }
 return {revision:PRIOR_REVISION,config:cfg,teamCount:teams.length,setCount:rows.length,effectiveCount:sum(rows.map(r=>r.weight)),tiers,profiles,aliases,index,ladder:ladder.metadata};
}
export function createSpeedPriorModel({dex,database}){
 const {config:cfg,profiles,index,tiers}=database,cache=new Map(),metrics={hits:0,misses:0,evictions:0};
 const floor=a=>mix(a,uniform(),cfg.floor);
 function infer(b,ctx){
  const p=profiles[b.species],rows=index[b.species]||[],f=features(dex,b,ctx),rule=rulePrior(dex,b,ctx,tiers);
  const species=p?.prior||floor(rule);
  const nr=rows.filter(r=>r.features.nature===f.nature),nature=p?.nature[f.nature]?.prior||species;
  const conditioned=smooth(p?.counts||SP.map(()=>0),rule,cfg.speciesStrength),contextBase=f.nature==='unknown'?conditioned:smooth(hist(nr),conditioned,cfg.natureStrength);
  const weighted=rows.map(r=>({...r,weight:r.weight*similarity(b,r.build,f,r.features,ctx,r.context)})),c=hist(weighted),build=smooth(c,contextBase,cfg.buildStrength);
  return Object.freeze({public:Object.freeze({...b,moves:Object.freeze([...b.moves])}),count:rows.length,effectiveCount:p?.effectiveCount||0,natureCount:nr.length,similarityMass:sum(c),...(p?.ladder?{ladder:{rank:p.ladder.rank,listedMass:p.ladder.listedMass,unlistedMass:p.ladder.unlistedMass}}:{}),features:Object.freeze(f),distributions:Object.freeze({uniform:Object.freeze(uniform()),rule:Object.freeze(floor(rule)),species:Object.freeze([...species]),nature:Object.freeze([...nature]),build:Object.freeze(floor(shiftLadderContext(build,p?.ladder?.ratio)))})});
 }
 function getTeam(view){
  const mode=view.sheetMode||'open';if(mode==='full')return Object.freeze({});
  const roster=(view.opponent?.pokemon||[]).filter(p=>!p.identityUncertain).map(p=>publicBuild(mode==='closed'?{species:p.registeredSpecies||p.species}:p.sheet||{species:p.registeredSpecies||p.species})).filter(b=>b.species).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const key=JSON.stringify([mode,roster]),cached=cache.get(key);if(cached){metrics.hits++;cache.delete(key);cache.set(key,cached);return cached;}
  metrics.misses++;const canonical=roster.map(b=>publicBuild(b,dex)),ctx=teamSpeedContext(canonical),out={},seen=new Set(),duplicates=new Set();
  for(const [i,b] of canonical.entries()){if(seen.has(b.species))duplicates.add(b.species);seen.add(b.species);out[roster[i].species]=infer(b,ctx);}
  for(const [i,b] of canonical.entries())if(duplicates.has(b.species))delete out[roster[i].species];
  const result=Object.freeze(out);if(cache.size>=cfg.cacheLimit){cache.delete(cache.keys().next().value);metrics.evictions++;}cache.set(key,result);return result;
 }
 return {getTeam,metrics,clear:()=>cache.clear(),database};
}
function weightedDistribution(d,prior){
 if(!d.candidates.length||d.candidates.some(c=>!Number.isInteger(c.sp)||c.sp<0||c.sp>32))return d;
 const mass=sum(d.candidates.map(c=>c.probability*prior[c.sp]));if(!(mass>0))throw Error('Invalid competitive prior mass');
 const candidates=d.candidates.map(c=>({...c,probability:c.probability*prior[c.sp]/mass}));
 return {...d,candidates,...(d.values?{values:aggregateSpeed(candidates)}:{})};
}
export function reweightSpeedBoard(board,team,layer='build'){
 if(!PRIOR_LAYERS.includes(layer))throw Error('Invalid layer '+layer);if(layer==='uniform')return board;
 const opponent=board.opponent.map(x=>{if(!x||x.base.unresolved.some(r=>/illusion|transform/.test(r)))return x;const p=team[id(x.registeredSpecies)]?.distributions[layer];return p?{...x,base:weightedDistribution(x.base,p),effective:weightedDistribution(x.effective,p)}:x;});
 const comparisons=board.own.flatMap(a=>a?opponent.flatMap(b=>b?[{ownSlot:a.slot,opponentSlot:b.slot,...compareSpeedDistributions(a.effective,b.effective,{trickRoom:board.trickRoom})}]:[]):[]);
 return {...board,opponent,comparisons,priorLayer:layer};
}
