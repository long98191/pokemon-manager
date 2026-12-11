// Alpha 6.5.4.2.1: shadow-only species-level joint investment priors.
// No opponent observations, hidden stats, chooser or attribute dependencies.
import {knowledgeID as id,championsStats} from './doubles-knowledge.mjs';
import {publicBuild,fullBuildKey,teamSpeedContext} from './doubles-speed-priors.mjs';
export const BUILD_PRIOR_REVISION='competitive-build-1';
export const STAT_KEYS=Object.freeze(['hp','atk','def','spa','spd','spe']);
export const DEFAULT_BUILD_CONFIG=Object.freeze({ladderWeight:.5,speciesStrength:8,floor:.1});
const sum=xs=>xs.reduce((n,x)=>n+x,0);
const vector=sp=>STAT_KEYS.map(k=>sp?.[k]);
const key=sp=>vector(sp).join(',');
const object=xs=>Object.fromEntries(STAT_KEYS.map((k,i)=>[k,xs[i]]));
export function legalInvestment(sp){
 const a=vector(sp);return a.every(x=>Number.isInteger(x)&&x>=0&&x<=32)&&sum(a)<=66;
}
function checked(sp){if(!legalInvestment(sp))throw Error('Invalid joint investment: '+JSON.stringify(sp));return object(vector(sp));}
// Count all legal vectors (including unspent points) without enumerating them.
// dp[n][b] counts n coordinates in [0,32] with sum <= b.
const dp=Array.from({length:7},()=>Array(67).fill(0));dp[0].fill(1);
for(let n=1;n<=6;n++)for(let b=0;b<=66;b++)for(let x=0;x<=Math.min(32,b);x++)dp[n][b]+=dp[n-1][b-x];
export const LEGAL_VECTOR_COUNT=dp[6][66];
export const UNIFORM_STAT_MARGINAL=Object.freeze(Array.from({length:33},(_,x)=>dp[5][66-x]/LEGAL_VECTOR_COUNT));
const frozenSP=sp=>Object.freeze(checked(sp));
// Finite component + implicit uniform legal-vector mass. Duplicate vectors
// are merged; ladder/replica/rule provenance remains in the source database.
function distribution(rows,background=0){
 if(!Number.isFinite(background)||background<0)throw Error('Invalid background mass');
 const map=new Map();for(const r of rows){const sp=checked(r.sp),p=r.probability;if(!Number.isFinite(p)||p<0)throw Error('Invalid build probability');if(!p)continue;const k=key(sp),old=map.get(k);map.set(k,{sp,probability:p+(old?.probability||0)});}
 const mass=background+sum([...map.values()].map(r=>r.probability));if(!(mass>0))throw Error('Empty joint distribution');
 return Object.freeze({explicit:Object.freeze([...map.values()].sort((a,b)=>key(a.sp).localeCompare(key(b.sp))).map(r=>Object.freeze({sp:frozenSP(r.sp),probability:r.probability/mass}))),background:background/mass});
}
// Immutable distributions can share a lazy probability index. Mutable
// external fixtures retain the original lookup semantics.
const probabilityIndices=new WeakMap();
export function explicitProbability(d,s){
 const k=key(s);
 if(!Object.isFrozen(d)||!Object.isFrozen(d.explicit))return d.explicit.find(r=>key(r.sp)===k)?.probability||0;
 let m=probabilityIndices.get(d);if(!m){if(d.explicit.some(r=>!Object.isFrozen(r)||!Object.isFrozen(r.sp)))return d.explicit.find(r=>key(r.sp)===k)?.probability||0;m=new Map();for(const r of d.explicit){const rk=key(r.sp);if(!m.has(rk))m.set(rk,r.probability);}probabilityIndices.set(d,m);}
 return m.get(k)||0;
}
export function jointProbability(d,sp){if(!legalInvestment(sp))return 0;return d.background/LEGAL_VECTOR_COUNT+explicitProbability(d,sp);}
export function marginal(d,stat){if(!STAT_KEYS.includes(stat))throw Error('Invalid stat '+stat);const a=UNIFORM_STAT_MARGINAL.map(p=>p*d.background);for(const r of d.explicit)a[r.sp[stat]]+=r.probability;return a;}
export function projectStats(d,dex,species,nature){
 // Marginal projection is exact for each individual stat. Do not treat
 // the returned marginals as independent or reconstruct a joint build from them.
 const n=dex.natures.get(nature);if(!n?.exists)throw Error('Known nature required for stat projection');
 return Object.fromEntries(STAT_KEYS.map(k=>{const m=new Map();for(const [v,p] of marginal(d,k).entries()){const x=championsStats(dex,species,{[k]:v},nature)[k];m.set(x,(m.get(x)||0)+p);}return [k,[...m].map(([value,probability])=>({value,probability}))];}));
}
export function sampleInvestment(d,rng){
 const draw=()=>{const x=rng();if(!Number.isFinite(x)||x<0||x>=1)throw Error('Invalid RNG');return x;};
 let u=draw();for(const r of d.explicit){if(u<r.probability)return {...r.sp};u-=r.probability;}
 // Conditional DP counts give exact uniform samples over legal vectors.
 let budget=66;const a=[];for(let i=0;i<6;i++){let pick=draw()*dp[6-i][budget];let x=0;for(;x<Math.min(32,budget);x++){pick-=dp[5-i][budget-x];if(pick<0)break;}a.push(x);budget-=x;}return object(a);
}
function mix(a,b,w){return distribution([...a.explicit.map(r=>({...r,probability:r.probability*(1-w)})),...b.explicit.map(r=>({...r,probability:r.probability*w}))],a.background*(1-w)+b.background*w);}
const uniform=distribution([],1);
function template(p){return checked({...object([0,0,0,0,0,0]),...p});}
export function ruleDistribution(species,floor=.1){
 const b=species.baseStats,physical=b.atk>=b.spa,fast=b.spe>=90,off=physical?'atk':'spa',other=physical?'spa':'atk';
 // Deliberately simple species-only hypotheses. Context-specific weighting
 // is deferred to 6.5.4.2.2; these are not archived ladder observations.
 const rows=[
  [{hp:2,[off]:32,spe:32},fast?4:1],
  [{hp:32,[off]:32,spe:2},fast?1:3],
  [{hp:32,[off]:32,spd:2},fast?1:3],
  [{hp:32,[off]:32,def:2},2],
  [{hp:32,def:32,spd:2},2],
  [{hp:32,def:2,spd:32},2],
  [{hp:32,def:16,spd:18},2],
  [{hp:16,[off]:24,spe:24,spd:2},2],
  [{hp:16,def:16,spd:16,spe:18},1],
  [{hp:2,[other]:32,spe:32},.5],
  [{hp:2,atk:16,spa:16,spe:32},.5],
  [{hp:32,atk:16,spa:16,spe:2},.5]
 ].map(([sp,probability])=>({sp:template(sp),probability}));
 return mix(distribution(rows),uniform,floor);
}
export function buildJointPriorDatabase({dex,teams,legalSpecies,archive,ladder,config={}}){
 const cfg={...DEFAULT_BUILD_CONFIG,...config};
 if(!Number.isFinite(cfg.ladderWeight)||cfg.ladderWeight<0||cfg.ladderWeight>1||!Number.isFinite(cfg.speciesStrength)||cfg.speciesStrength<=0||!Number.isFinite(cfg.floor)||cfg.floor<=0||cfg.floor>=1)throw Error('Invalid joint prior config');
 if(!Array.isArray(legalSpecies)||!Array.isArray(archive?.pokemon)||!Array.isArray(ladder?.metadata?.mappings))throw Error('Audited archive and legal species required');
 const source=new Map(archive.pokemon.map(r=>[r.rank,r])),ladderRows={},mappedRanks=new Set(),index={},aliases={},profiles={};
 for(const m of ladder.metadata.mappings){
  const r=source.get(m.rank);if(!r||r.name!==m.name||mappedRanks.has(m.rank))throw Error('Ladder mapping mismatch '+m.rank);mappedRanks.add(m.rank);
  const entries=r.spreads.map(s=>({sp:frozenSP(s.sp),usagePct:s.usagePct,usagePctText:s.usagePctText,probability:s.usagePct/100}));
  const rawMass=sum(entries.map(s=>s.probability));if(!(rawMass>0)||Math.abs(rawMass*100-r.listedMassPct)>1e-7)throw Error('Invalid listed mass '+r.name);
  const row=Object.freeze({rank:r.rank,name:r.name,listedMass:Math.min(1,rawMass),unlistedMass:1-Math.min(1,rawMass),entries:Object.freeze(entries.map(s=>Object.freeze({...s,probability:s.probability/Math.max(1,rawMass)})))});
  for(const target of m.targets){if(ladderRows[target])throw Error('Duplicate mapped form '+target);ladderRows[target]=row;}
 }
 const legal=new Set(legalSpecies.filter(s=>s.exists&&!s.battleOnly&&!s.isMega).map(s=>id(s.name||s.id)));
 const counts=new Map();for(const t of teams)for(const s of t.sets){const k=fullBuildKey(s,dex);counts.set(k,(counts.get(k)||0)+1);}
 let replicaRows=0,excludedReplicaRows=0;
 for(const t of teams){const context=teamSpeedContext(t.publicRoster||t.sets.map(s=>publicBuild(s,dex)));for(const s of t.sets){const build=publicBuild(s,dex);if(!legal.has(build.species)){excludedReplicaRows++;continue;}
  (index[build.species]??=[]).push({build,context,sp:frozenSP(s.evs),weight:1/counts.get(fullBuildKey(s,dex))});replicaRows++;
 }}
 for(const s of legalSpecies){if(!s.exists)continue;const species=id(s.name||s.id);if(s.battleOnly||s.isMega){aliases[species]=[s.battleOnly||s.changesFrom||s.baseSpecies].flat().filter(x=>typeof x==='string').map(id);continue;}
  const rows=index[species]||[],rule=ruleDistribution(s,cfg.floor),effectiveCount=sum(rows.map(r=>r.weight));
  const empirical=rows.length?distribution(rows.map(r=>({sp:r.sp,probability:r.weight}))):rule;
  const replica=mix(rule,empirical,effectiveCount/(effectiveCount+cfg.speciesStrength));
  const l=ladderRows[species];const anchored=l?distribution([...replica.explicit.map(r=>({...r,probability:r.probability*(1-cfg.ladderWeight*l.listedMass)})),...l.entries.map(r=>({sp:r.sp,probability:cfg.ladderWeight*r.probability}))],replica.background*(1-cfg.ladderWeight*l.listedMass)):replica;
  profiles[species]={species:s.name,count:rows.length,effectiveCount,source:l?'ladder-anchored':rows.length?'replica-smoothed':'rule-fallback',ladder:l??null,distributions:{rule,replica,ladder:anchored}};
 }
 return {revision:BUILD_PRIOR_REVISION,config:cfg,profiles,index,aliases,source:{archivedEntries:archive.pokemon.length,archivedSpreads:sum(archive.pokemon.map(r=>r.spreads.length)),mappedEntries:mappedRanks.size,mappedSpreads:sum([...mappedRanks].map(r=>source.get(r).spreads.length)),mappedForms:Object.keys(ladderRows).length,excluded:ladder.metadata.excluded,replicaRows,excludedReplicaRows,uniqueReplicaBuilds:counts.size},legalVectorCount:LEGAL_VECTOR_COUNT};
}
export function getJointPrior(db,species){
 const k=id(species),p=db.profiles[k];if(p)return p;
 const parents=(db.aliases[k]||[]).filter(x=>db.profiles[x]);return parents.length===1?db.profiles[parents[0]]:null;
}
export function disclosedInvestment(sp){return distribution([{sp:checked(sp),probability:1}]);}
