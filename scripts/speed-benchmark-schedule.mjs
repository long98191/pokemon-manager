// Deterministic, disjoint samples and balanced cross-group battle blocks.
import {hash,rng} from '../src/util.mjs';
export function sampleSpeedTeams(pool,x,seed){
 if(!Number.isInteger(x)||x<1||2*x>pool.length)throw Error('Need at least '+2*x+' eligible teams for disjoint groups');
 if(!Number.isInteger(seed)||seed<0||seed>0xffffffff)throw Error('Invalid sample seed');
 if(new Set(pool.map(t=>t.title)).size!==pool.length)throw Error('Duplicate team titles in eligible pool');
 // Sort before shuffling so a harmless file reorder does not change the sample.
 const shuffled=[...pool].sort((a,b)=>a.title<b.title?-1:a.title>b.title?1:0),r=rng(hash(seed,'speed-team-sample'));
 for(let i=shuffled.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];}
 return {groupA:shuffled.slice(0,x),groupB:shuffled.slice(x,2*x)};
}
export function crossSpeedBlocks(x,seeds,seed){
 if(!Number.isInteger(x)||x<1||!Number.isInteger(seeds)||seeds<1||!Number.isInteger(seed)||seed<0||seed>0xffffffff)throw Error('Invalid cross-group schedule');
 const blocks=[],used=new Set();
 for(let a=0;a<x;a++)for(let b=x;b<2*x;b++)for(let k=0;k<seeds;k++){
  const id=a+'-'+b+'-'+k;let s=hash(seed,'speed-cross-groups',id);while(used.has(s))s=(s+1)>>>0;used.add(s);
  blocks.push({id,a,b,index:k,seed:s});
 }
 return blocks;
}
