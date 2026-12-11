// Alpha 6.5.4.2.4.5.4: conditional HP projection, experimental only.
// Compress a single damage-relevant investment axis; retain all conditional
// HP mass. The same hierarchy serves every budget without rebuilding splits.
import {projectInvestment} from './doubles-build-damage.mjs';
import {legalInvestment} from './doubles-build-priors.mjs';
const sum=a=>a.reduce((n,x)=>n+x,0);
const zero=()=>({hp:0,atk:0,def:0,spa:0,spd:0,spe:0});
export function createConditionalHierarchy(prior,axis,{hp=false}={}){
 if(!['atk','def','spa','spd'].includes(axis))throw Error('Unsupported conditional axis');
 const source=projectInvestment(prior,hp?['hp',axis]:[axis]),groups=new Map();
 for(const r of source.rows){
  const x=r.sp[axis];let g=groups.get(x);if(!g){g={value:x,mass:0,hpMass:new Float64Array(33)};groups.set(x,g);}
  g.mass+=r.probability;g.hpMass[r.sp.hp]+=r.probability;
 }
 const sorted=[...groups.values()].sort((a,b)=>a.value-b.value);
 function describe(gs){
  const mass=sum(gs.map(g=>g.mass)),center=sum(gs.map(g=>g.mass*g.value))/mass;
  let rep=gs[0];for(const g of gs){const a=Math.abs(g.value-center),b=Math.abs(rep.value-center);if(a<b-1e-12||Math.abs(a-b)<=1e-12&&g.mass>rep.mass)rep=g;}
  const h=new Float64Array(33);for(const g of gs)for(let n=0;n<33;n++)h[n]+=g.hpMass[n];
  const sp={...zero(),[axis]:rep.value},hpRows=Array.from(h,(mass,hp)=>({hp,mass})).filter(r=>r.mass>0);
  if(!legalInvestment(sp)||hpRows.some(r=>!legalInvestment({...sp,hp:r.hp}))||Math.abs(sum(hpRows.map(r=>r.mass))-mass)>1e-8)throw Error('Conditional projection mass/legality failure');
  return {groups:gs,score:sum(gs.map(g=>g.mass*(g.value-center)**2)),row:{sp,probability:mass,hpRows,represented:gs.length}};
 }
 let frontier=[describe(sorted)];const levels=new Map([[1,frontier.map(n=>n.row)]]);let splits=0;
 function get(budget){
  if(budget!==Infinity&&(!Number.isInteger(budget)||budget<1))throw Error('Invalid conditional budget');
  const target=Math.min(sorted.length,budget);
  while(frontier.length<target){
   let j=-1;for(let n=0;n<frontier.length;n++)if(frontier[n].groups.length>1&&(j<0||frontier[n].score>frontier[j].score))j=n;
   if(j<0)throw Error('Invalid conditional hierarchy');
   const node=frontier[j],gs=node.groups;let mass=0,cut=1;
   for(let n=0;n<gs.length-1;n++){mass+=gs[n].mass;cut=n+1;if(mass>=node.row.probability/2)break;}
   frontier.splice(j,1,describe(gs.slice(0,cut)),describe(gs.slice(cut)));splits++;
   levels.set(frontier.length,frontier.map(n=>n.row));
  }
  const rows=levels.get(target);if(!rows||Math.abs(sum(rows.map(r=>r.probability))-1)>1e-8)throw Error('Conditional mass mismatch');
  return rows;
 }
 return {get,metrics:()=>({splits,levels:levels.size,sourceRows:source.rows.length,axisValues:sorted.length})};
}
export function createConditionalStore(){
 const cache=new WeakMap(),metrics={hits:0,misses:0,splits:0,buildMs:0};
 function get(prior,axis,budget,hp=false){
  const start=performance.now(),key=axis+':'+Number(hp);let c=cache.get(prior);if(!c){c=new Map();cache.set(prior,c);}
  let h=c.get(key);if(h)metrics.hits++;else{h=createConditionalHierarchy(prior,axis,{hp});c.set(key,h);metrics.misses++;}
  const before=h.metrics().splits,rows=h.get(budget);metrics.splits+=h.metrics().splits-before;metrics.buildMs+=performance.now()-start;return rows;
 }
 return {get,metrics};
}
