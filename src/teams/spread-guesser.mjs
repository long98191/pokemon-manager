// Spread guesser: natures and Stat Points for Champions sets whose team sheet
// shows neither. Open team sheets list species, item, ability and moves; from
// Regulation M-B on they also list the nature, never the Stat Points.
//
// Nature: the sheet's own; else the most common nature among known sets with
// the same species, item, ability and moves; else the same species and moves;
// else the same species and item; else the same species; else a role default
// (Attack or Sp. Atk from the set's attacks, fast or bulky from base Speed).
// Known sets are the replica teams plus any `natureExamples` (for example
// replay sheets that show natures). Natures are guessed, never drawn: on
// held-out Regulation M-A sheets the most common nature was right for 61% of
// sets (66% when the whole set matched), and drawing only adds misses.
//
// Stat Points: a real spread when a replica team registers the same set with
// the same nature (several: drawn by how often each appears, or the most
// common in 'likely' mode); else one from the build model the AI uses to read
// opponents, conditioned on the set and its teammates. 'sample' draws from the
// model's listed spreads that spend at least MIN_SPENT points (96% of replica
// sets spend all 66); 'likely' takes its most probable one.
//
// Measured Dec 2026 (Bo1, open sheets, primary AI at 12, 800 games each):
// replica teams with model spreads won 47.5% ('likely') and 49.6% ('sample'),
// 95% CI +-3.3, against the same opponents playing their real spreads; with
// the natures hidden too (39.5% guessed right), 'sample' won 49.6%.
import {productionBuildPrior} from '../ai/doubles-build-posterior.mjs';
import {productionCompetitiveSources} from '../ai/doubles-speed-action.mjs';
import {publicBuild} from '../ai/doubles-speed-priors.mjs';
import {publicSheet} from '../ai/doubles-knowledge.mjs';
import {STAT_KEYS} from './stats.mjs';
import {rng as makeRng,hash} from '../util.mjs';

export const SPREAD_GUESSER_REVISION='spread-guesser-1';
export const GUESS_MODES=Object.freeze(['sample','likely']);
export const MIN_SPENT=64;
const STAT_TOTAL=66,STAT_MAX=32;
const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const total=sp=>STAT_KEYS.reduce((n,k)=>n+(sp?.[k]||0),0);
const full=sp=>Object.fromEntries(STAT_KEYS.map(k=>[k,sp?.[k]||0]));
export const legalSpread=sp=>STAT_KEYS.every(k=>Number.isInteger(sp?.[k])&&sp[k]>=0&&sp[k]<=STAT_MAX)&&total(sp)<=STAT_TOTAL;

function count(map,key,value){let c=map.get(key);if(!c)map.set(key,c=new Map());c.set(value,(c.get(value)||0)+1);}
// Most common entry; ties go to the first seen, so results never depend on the RNG.
function top(c){let best=null,n=-1;for(const [v,k] of c)if(k>n){best=v;n=k;}return best;}
function draw(c,r){let u=r()*[...c.values()].reduce((a,b)=>a+b,0);for(const [v,k] of c){u-=k;if(u<0)return v;}return top(c);}

export function roleNature(dex,set){
 const p=dex.species.get(set.species),b=p.baseStats;let physical=0,special=0;
 for(const m of set.moves||[]){const x=dex.moves.get(m);if(!x?.exists||x.category==='Status')continue;if(x.category==='Physical')physical++;else special++;}
 if(!physical&&!special)return b.def>=b.spd?'Bold':'Calm';
 const usesAtk=physical>special||physical===special&&b.atk>=b.spa,fast=b.spe>=80;
 return usesAtk?(fast?'Jolly':'Adamant'):(fast?'Timid':'Modest');
}

/**
 * @param {object} o
 * @param {object} o.dex              Champions dex
 * @param {object} [o.model]          build conditioning model (default: the production one)
 * @param {Array}  [o.replicaTeams]   teams with real spreads, [{sets}] (default: audited replica teams)
 * @param {Array}  [o.natureExamples] extra sets whose nature is known
 * @param {'sample'|'likely'} [o.mode]
 */
export function createSpreadGuesser({dex,model,replicaTeams,natureExamples=[],mode='sample'}={}){
 if(!dex?.species?.get)throw Error('Spread guesser needs a dex');
 if(!GUESS_MODES.includes(mode))throw Error('Unknown spread guess mode '+mode);
 model??=productionBuildPrior(dex);
 replicaTeams??=productionCompetitiveSources(dex).audit.accepted;
 const build=s=>publicBuild(s,dex),withoutNature=s=>{const b=build(s);return JSON.stringify([b.species,b.item,b.ability,b.moves]);},withNature=s=>JSON.stringify(build(s));
 // Nature evidence from the most specific match to the least.
 const natureLevels=[['build',withoutNature],['species-moves',s=>{const b=build(s);return JSON.stringify([b.species,b.moves]);}],['species-item',s=>{const b=build(s);return b.species+':'+b.item;}],['species',s=>build(s).species]];
 const natures=new Map(natureLevels.map(([k])=>[k,new Map()])),spreads=new Map();
 const learnNature=s=>{const n=dex.natures.get(s?.nature||'');if(!n?.exists)return;for(const [k,key] of natureLevels)count(natures.get(k),key(s),n.name);};
 for(const t of replicaTeams)for(const s of t.sets){learnNature(s);if(legalSpread(s.evs)&&total(s.evs)>0)count(spreads,withNature(s),JSON.stringify(full(s.evs)));}
 for(const s of natureExamples)learnNature(s);

 function guessNature(s){
  const given=dex.natures.get(s.nature||'');if(given?.exists)return {nature:given.name,source:'sheet'};
  for(const [k,key] of natureLevels){const c=natures.get(k).get(key(s));if(c)return {nature:top(c),source:k};}
  return {nature:roleNature(dex,s),source:'role'};
 }
 function guessSpread(s,i,roster,r){
  const known=spreads.get(withNature(s));
  if(known)return {evs:JSON.parse(mode==='likely'?top(known):draw(known,r)),source:'replica'};
  const d=model.infer(roster[i],{roster}).models.context,rows=d.explicit.filter(x=>total(x.sp)>=MIN_SPENT&&legalSpread(x.sp));
  if(!rows.length)throw Error('Build model lists no full spread for '+s.species);
  if(mode==='likely')return {evs:full(rows.reduce((a,x)=>x.probability>a.probability?x:a).sp),source:'model'};
  let u=r()*rows.reduce((n,x)=>n+x.probability,0);for(const x of rows){u-=x.probability;if(u<0)return {evs:full(x.sp),source:'model'};}
  return {evs:full(rows.at(-1).sp),source:'model'};
 }
 /**
  * Guess what the sheet hides. Sets that already carry Stat Points keep them.
  * `seed` makes the draws repeatable; each set draws from its own stream.
  * @returns {{sets:Array, provenance:Array<{nature:string,spread:string}>}}
  */
 function guessTeam(sets,{seed=0}={}){
  if(!Array.isArray(sets)||!sets.length||sets.length>6)throw Error('A team needs one to six sets');
  const rngFor=(i,what)=>makeRng(hash(SPREAD_GUESSER_REVISION,seed,i,id(sets[i].species),what));
  const guessed=sets.map(s=>guessNature(s)),named=sets.map((s,i)=>({...s,nature:guessed[i].nature}));
  const roster=publicSheet(named,'open'),provenance=[];
  const out=named.map((s,i)=>{
   const given=legalSpread(s.evs)&&total(s.evs)>0,g=given?{evs:full(s.evs),source:'given'}:guessSpread(s,i,roster,rngFor(i,'spread'));
   provenance.push({nature:guessed[i].source,spread:g.source});return {...s,evs:g.evs};
  });
  return {sets:out,provenance};
 }
 return {guessTeam,guessNature,mode,revision:SPREAD_GUESSER_REVISION};
}
