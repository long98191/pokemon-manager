// Alpha.6.4.1: strictly opponent-independent preview. No observation of foes.
import {championsStats,knowledgeID as id} from './doubles-knowledge.mjs';
export const PREVIEW_REVISION='own-plan-1';
export const FUTURE_PREVIEW_WEIGHTS=Object.freeze({lead:35/90,matchup:20/90,synergy:20/90,reserve:15/90});
export const OWN_PREVIEW_WEIGHTS=Object.freeze({lead:35/70,synergy:20/70,reserve:15/70});
const clamp=x=>Math.max(0,Math.min(1,x));
const mean=xs=>xs.reduce((a,b)=>a+b,0)/Math.max(1,xs.length);
const weatherAbility={drought:'sun',drizzle:'rain',sandstream:'sand',snowwarning:'snow'};
const weatherMove={sunnyday:'sun',raindance:'rain',sandstorm:'sand',snowscape:'snow'};
const weatherSpeed={chlorophyll:'sun',swiftswim:'rain',sandrush:'sand',slushrush:'snow'};
const spreadTargets=new Set(['allAdjacent','allAdjacentFoes','all']);
const pivotMoves=['partingshot','uturn','voltswitch','flipturn','chillyreception','batonpass'];
const setupMoves=['dragondance','swordsdance','nastyplot','calmmind','bulkup','quiverdance','clangoroussoul','shellsmash','irondefense','bellydrum'];
const protection=['protect','detect','kingsshield','spikyshield','banefulbunker'];
const cache=new Map(),limit=2048;
export function describeTeam(sets,dex){
 return sets.map(s=>{
  const base=dex.species.get(s.species),item=dex.items.get(s.item||''),stone=item.megaStone;
  const form=typeof stone==='string'?stone:stone?.[base.name]||stone?.[base.id]||(base.otherFormes||[]).find(x=>id(dex.species.get(x).requiredItem)===id(s.item));
  const mega=!!(base.isMega||form),sp=form&&!base.isMega?dex.species.get(form):base;
  if(!sp.baseStats||!base.baseStats)throw Error('Unknown preview species '+s.species);
  const stats=championsStats(dex,sp.name,s.evs,s.nature),ability=id(form||base.isMega?sp.abilities?.[0]:s.ability||base.abilities?.[0]),originalAbility=id(s.ability||base.abilities?.[0]);
  const moves=(s.moves||[]).map(x=>dex.moves.get(x)),ids=moves.map(m=>m.id),has=x=>ids.includes(x),attacks=moves.filter(m=>m.category!=='Status'&&m.basePower>0);
  const raw=m=>{let bp=m.id==='lastrespects'?75:m.id==='weatherball'?65:m.basePower;return bp*(m.category==='Physical'?stats.atk:stats.spa)*(sp.types.includes(m.type)?1.5:1)*(typeof m.accuracy==='number'?m.accuracy/100:1)*(spreadTargets.has(m.target)?1.25:1)*(ability==='adaptability'&&sp.types.includes(m.type)?4/3:1);};
  const power=clamp(Math.max(0,...attacks.map(raw))/28000),bulk=clamp((stats.hp*(stats.def+stats.spd)/2)/38000),speed=stats.spe*(id(s.item)==='choicescarf'?1.5:1);
  const fake=has('fakeout'),redirect=has('ragepowder')||has('followme'),pivot=ids.some(x=>pivotMoves.includes(x)),guard=ids.some(x=>protection.includes(x)),heal=ids.some(x=>['lifedew','heal pulse','healpulse','recover','roost','strengthsap','pollenpuff'].includes(x))||ability==='hospitality';
  const setup=ids.some(x=>setupMoves.includes(x)),tailwind=has('tailwind'),room=has('trickroom'),slow=clamp((140-speed)/65),fast=clamp((speed-95)/95);
  const weather=weatherAbility[ability]||ids.map(x=>weatherMove[x]).find(Boolean)||null;
  const weatherBenefits={sun:clamp((weatherSpeed[ability]==='sun'?.85:0)+(has('solar beam')||has('solarbeam')?.25:0)+(attacks.some(m=>m.type==='Fire')?.25:0)+(has('weatherball')?.25:0)),rain:clamp((weatherSpeed[ability]==='rain'?.85:0)+(attacks.some(m=>m.type==='Water')?.3:0)+(has('hurricane')||has('thunder')?.25:0)),sand:clamp((weatherSpeed[ability]==='sand'?.85:0)+(sp.types.includes('Rock')?.2:0)),snow:clamp((weatherSpeed[ability]==='snow'?.85:0)+(has('blizzard')?.55:0)+(has('auroraveil')?.55:0)+(sp.types.includes('Ice')?.2:0))};
  const support=clamp(.32*fake+.32*redirect+.25*pivot+.25*tailwind+.25*room+.18*heal+.25*(ability==='intimidate')+.2*(ability==='armortail')+.12*has('willowisp')+.15*has('auroraveil')+.15*has('encore')+.15*has('helpinghand'));
  return {name:s.species,types:sp.types,ability,originalAbility,mega,stats,speed,power,bulk,support,fake,redirect,pivot,guard,heal,setup,tailwind,room,slow,fast,weather,weatherBenefits,perish:has('perishsong'),trap:ability==='shadowtag',soundproof:ability==='soundproof',veil:has('auroraveil'),sash:id(s.item)==='focussash',priority:attacks.some(m=>m.priority>0&&m.id!=='fakeout'),attackTypes:[...new Set(attacks.map(m=>m.type))],physical:Math.max(0,...attacks.filter(m=>m.category==='Physical').map(raw)),special:Math.max(0,...attacks.filter(m=>m.category==='Special').map(raw)),earthquake:has('earthquake')||has('bulldoze'),groundSafe:sp.types.includes('Flying')||ability==='levitate'};
 });
}
export function pairValue(a,b){
 const dir=(x,y)=>({
 speedControl:.24*Number(x.tailwind)*y.power*(.35+.65*clamp(1-Math.abs(y.speed-140)/115))+.24*Number(x.room)*y.power*y.slow,
 weather:.32*(x.weather?y.weatherBenefits[x.weather]:0),
 enabling:.18*Number(x.fake||x.redirect)*(.45*y.power+.55*Number(y.setup||y.room||y.perish||y.veil))+.12*Number(x.ability==='armortail')*y.power,
 pivot:.10*Number(x.pivot)*(.5*y.bulk+.5*y.power),
 perish:.32*Number(x.perish&&x.trap)*(.45*Number(y.guard)+.35*Number(y.fake||y.redirect||y.pivot)+.20*Number(y.soundproof)),
 spread:.12*Number(x.earthquake&&y.groundSafe)-.14*Number(x.earthquake&&!y.groundSafe),
 conflict:-.16*Number(x.room)*y.fast*y.power-.12*Number(x.weather==='sun')*Number(y.attackTypes.includes('Water'))-.12*Number(x.weather==='rain')*Number(y.attackTypes.includes('Fire'))
 });
 const x=dir(a,b),y=dir(b,a),details=Object.fromEntries(Object.keys(x).map(k=>[k,x[k]+y[k]]));
 details.weatherConflict=a.weather&&b.weather&&a.weather!==b.weather?-.18:0;
 return {score:clamp(.35+Object.values(details).reduce((n,v)=>n+v,0)),details};
}
export function rankOwnTeam(sets,dex,{selection=20,risk=10,setup=10}={}){
 if(sets.length!==6)throw Error('Own preview requires six registered sets');
 const mons=describeTeam(sets,dex),pairs=new Map(),pair=(i,j)=>{const key=[i,j].sort().join(',');if(!pairs.has(key))pairs.set(key,pairValue(mons[i],mons[j]));return pairs.get(key);};
 const rows=[];
 for(let i=0;i<6;i++)for(let j=i+1;j<6;j++)for(let k=0;k<6;k++)for(let l=k+1;l<6;l++){
  if(new Set([i,j,k,l]).size!==4)continue;
  const [a,b,c,d]=[i,j,k,l].map(x=>mons[x]),four=[a,b,c,d],leadPair=pair(i,j);
  const pressure=clamp((Math.max(a.power,b.power)+.45*Math.min(a.power,b.power))/1.25);
  const tempo=clamp(.38*Math.max(a.fast,b.fast)+.26*Math.max(a.support,b.support)+.18*Number(a.fake||b.fake)+.18*Number(!!(a.tailwind||b.tailwind||a.room||b.room||a.weather||b.weather)));
  const safety=clamp(.55*mean([a.bulk,b.bulk])+.25*Number(a.guard||b.guard)+.2*Number(a.sash||b.sash||a.redirect||b.redirect));
  const lead=.40*pressure+.28*tempo+.20*leadPair.score+.12*safety;
  const link=mean([pair(i,k).score,pair(i,l).score,pair(j,k).score,pair(j,l).score]);
  const diversity=clamp(new Set(four.flatMap(x=>x.attackTypes)).size/8),mixed=Number(four.some(x=>x.physical>x.special)&&four.some(x=>x.special>x.physical));
  const megaCount=four.filter(x=>x.mega).length,megaValue=megaCount===1?1:megaCount===0?.25:.35;
  const synergy=clamp(.35*leadPair.score+.30*link+.15*pair(k,l).score+.10*diversity+.05*mixed+.05*megaValue-.12*Math.max(0,megaCount-1));
  const reserve=clamp(.30*Math.max(c.power,d.power)+.20*mean([c.bulk,d.bulk])+.30*link+.10*pair(k,l).score+.10*Number(a.pivot||b.pivot||c.pivot||d.pivot));
  const plan=clamp(.10*Number(a.perish&&a.trap||b.perish&&b.trap)*Number(four.some(x=>x.pivot||x.soundproof))+.04*Number((a.setup&&b.redirect)||(b.setup&&a.redirect)));
  // Plan-specific interactions are part of synergy, not a fifth component.
  const components={lead,synergy:clamp(synergy+plan),reserve};
  const score=Object.keys(components).reduce((n,key)=>n+components[key]*OWN_PREVIEW_WEIGHTS[key],0);
  const confidence=clamp((selection-1)/19),adjusted=confidence*score+(1-confidence)*(.50*pressure+.30*mean(four.map(x=>x.power))+.20*mean(four.map(x=>x.bulk)))+.025*(setup-10)/10*Number(a.setup||b.setup||a.room||b.room)+.025*(10-risk)/10*safety;
  rows.push({slots:[i,j,k,l],actionId:'team '+[i,j,k,l].map(x=>x+1).join(''),lead:[a.name,b.name],reserve:[c.name,d.name],components,score,finalScore:adjusted,details:{pressure,tempo,safety,leadPair:leadPair.details,link,diversity,megaCount}});
 }
 rows.sort((a,b)=>b.finalScore-a.finalScore||a.actionId.localeCompare(b.actionId));
 if(rows.some(x=>!Number.isFinite(x.finalScore)))throw Error('Non-finite own preview score');
 const temperature=.018+.035*(1-clamp((selection-1)/19)),max=rows[0].finalScore;
 const weights=rows.map(x=>Math.exp((x.finalScore-max)/temperature)),total=weights.reduce((a,b)=>a+b,0);
 rows.forEach((x,i)=>x.probability=weights[i]/total);
 return {rows,mons,temperature,weights:OWN_PREVIEW_WEIGHTS,revision:PREVIEW_REVISION};
}
export function chooseOwnPreview({actions,sets,dex,r,profile,diagnostics=false}){
 const opts={selection:profile?.battling?.teamSelection??10,risk:profile?.personality?.riskTolerance??10,setup:profile?.personality?.setupPreference??10};
 const key=JSON.stringify([PREVIEW_REVISION,sets,opts]),hit=cache.has(key);
 let ranked=cache.get(key);if(!ranked){ranked=rankOwnTeam(sets,dex,opts);if(cache.size>=limit)cache.delete(cache.keys().next().value);cache.set(key,ranked);}
 const legal=new Map(actions.map(a=>[a.id,a])),rows=ranked.rows.filter(x=>legal.has(x.actionId));if(!rows.length)throw Error('No legal own preview configuration');
 let u=r()*rows.reduce((n,x)=>n+x.probability,0),chosen=rows.at(-1);for(const x of rows){u-=x.probability;if(u<=0){chosen=x;break;}}
 return {actionId:chosen.actionId,metrics:{calls:0,fallbacks:0,hits:0,expanded:actions.length,retained:rows.length,responses:0,evaluated:hit?0:ranked.rows.length,scenarios:0},...(diagnostics?{previewRevision:PREVIEW_REVISION,cacheHit:hit,cacheSize:cache.size,temperature:ranked.temperature,weights:ranked.weights,selected:chosen,candidates:rows.slice(0,12),roles:ranked.mons}: {})};
}
