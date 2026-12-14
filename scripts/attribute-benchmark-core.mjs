// Pure scheduling, diagnostics and inference for independent attribute benchmarks.
import {BATTLING_ATTRIBUTES,PERSONALITY_ATTRIBUTES,normalizeBattlerProfile} from '../src/ai/battler-profile.mjs';
import {makeBlocks,mean,stats,canonicalAction} from './preview-competition-core.mjs';
import {hash,rng} from '../src/util.mjs';
import {parseWorkers} from './parallel-games.mjs';
export const ATTRIBUTE_BENCHMARK_REVISION='independent-attributes-2';
export const BATTLE_ATTRIBUTES=Object.freeze(BATTLING_ATTRIBUTES.filter(k=>k!=='teamSelection'));
export const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
export function parseAttributeArgs(args){
 const o={group:'battling','seeds-per-pair':10,seed:2027,workers:'auto','frozen-per-pair':2},seen=new Set(),keys=new Set(['group','attribute','ratings','seeds-per-pair','seed','workers','frozen-per-pair','out','sheet','stop-ci']);
 for(let i=0;i<args.length;i++){const k=args[i].slice(2);if(!args[i].startsWith('--')||seen.has(k))throw Error('Unknown or duplicate option '+args[i]);seen.add(k);
  if(['resume','validate-only'].includes(k)){o[k]=true;continue;}if(!keys.has(k))throw Error('Unknown option --'+k);const v=args[++i];if(!v||v.startsWith('--'))throw Error('Missing --'+k);o[k]=v;}
 if(!['battling','personality'].includes(o.group))throw Error('Invalid group');
 const allowed=o.group==='battling'?BATTLE_ATTRIBUTES:PERSONALITY_ATTRIBUTES;
 o.attributes=o.attribute?[o.attribute]:[...allowed];if(o.attributes.some(k=>!allowed.includes(k)))throw Error('Invalid in-battle attribute (Team Selection is preview-only)');
 o.control=o.group==='battling'?12:10;
 o.ratings=o.ratings===undefined?(o.group==='battling'?[1,5,10,15,20]:[1,10,20]):String(o.ratings).split(',').map(x=>/^\d+$/.test(x)?Number(x):NaN);
 if(!o.ratings.length||new Set(o.ratings).size!==o.ratings.length||o.ratings.some(n=>!Number.isInteger(n)||n<1||n>20))throw Error('Invalid ratings');
 o.ratings.sort((a,b)=>a-b);for(const [k,min,max] of [['seeds-per-pair',1,5000],['seed',0,4294967295],['frozen-per-pair',0,100]]){if(!/^\d+$/.test(String(o[k]))||+o[k]<min||+o[k]>max)throw Error('Invalid --'+k);o[k]=+o[k];}o.workers=parseWorkers(o.workers,32);
 if(o['stop-ci']!==undefined){const x=/^(?:0?\.\d+|0|1)$/.test(String(o['stop-ci']))?Number(o['stop-ci']):NaN;if(!(x>0&&x<=.5))throw Error('Invalid --stop-ci (a 95% half-width in win-rate points, 0 < x <= 0.5)');o['stop-ci']=x;}
 o.sheet??='open';if(!['open','closed','full'].includes(o.sheet))throw Error('Invalid sheet');
 o.out??=o.group==='battling'?'reports/alpha652-attributes.json':'reports/alpha652-personality.json';
 return o;
}
export function attributeProfile(group,attribute,rating){
 const p={battling:Object.fromEntries(BATTLING_ATTRIBUTES.map(k=>[k,12])),personality:Object.fromEntries(PERSONALITY_ATTRIBUTES.map(k=>[k,10]))};
 if(attribute){const allowed=group==='battling'?BATTLE_ATTRIBUTES:group==='personality'?PERSONALITY_ATTRIBUTES:[];if(!allowed.includes(attribute)||!Number.isInteger(rating)||rating<1||rating>20)throw Error('Invalid isolated attribute');p[group][attribute]=rating;}
 return normalizeBattlerProfile(p);
}
export function experiments(o){
 // The common neutral integrity run is reused for any requested reference rating.
 return [{id:'neutral',attribute:null,rating:o.control},...o.attributes.flatMap(attribute=>o.ratings.filter(r=>r!==o.control).map(rating=>({id:attribute+'-'+rating,attribute,rating})))];
}
export function baseSchedule(o){return makeBlocks(6,2*o['seeds-per-pair'],o.seed,hash);}
export function experimentSchedule(o,bank){
 return experiments(o).flatMap(e=>bank.map(b=>({...b,experiment:e,id:e.id+'/'+b.id,baseId:b.id,games:b.games.map(g=>({...g,id:e.id+'/'+g.id}))})));
}
export function perishSelection(team,block){
 if(team.title!=='UB_Slow Perish')return null;
 const slots=names=>names.map(n=>team.sets.findIndex(s=>id(s.species)===n));
 // One quarter each explicit archetype, half neutral. The same selection
 // applies across both skill assignments, both sides and all rating cells.
 const mode=block.index%4;
 if(mode===0)return {source:'perish-trap',actionId:canonicalAction(slots(['gengar','sinistcha','incineroar','kommoo']))};
 if(mode===1)return {source:'perish-offense',actionId:canonicalAction(slots(['tyranitar','kommoo','gengar','kingambit']))};
 return null;
}
const support=new Set(['tailwind','trickroom','willowisp','thunderwave','taunt','partingshot','followme','ragepowder','helpinghand','wideguard','auroraveil','reflect','lightscreen','sunnyday','raindance','sandstorm','snowscape','perishsong','lifedew','encore']);
const setup=new Set(['dragondance','swordsdance','nastyplot','calmmind','bulkup','quiverdance','agility','shellsmash','clangoroussoul','bellydrum','irondefense']);
const protect=new Set(['protect','detect','kingsshield','spikyshield','banefulbunker','silktrap','burningbulwark']);
export const point=g=>g.winner===null?.5:g.winner==='test'?1:0;
export const eventKey=e=>e.kind==='switch'?'switch':e.kind==='pass'?'pass':id(e.move);
export function compactDecision(d){
 const c=d.candidates||[],best=c.find(x=>x.actionId===d.actionId),samples=best?.samples||[];
 const predictions=(d.predictions||[]).map(a=>a.map(e=>({action:eventKey(e),weight:e.weight,target:e.part?.targetLoc??null,replacement:e.replacement?.species??null,source:e.source})));
 const joint=new Map();for(const s of samples){const actions=[0,1].map(i=>{const e=s.events.find(e=>e.slot===i);return e?eventKey(e):'pass';}),key=actions.join('|');const a=joint.get(key)||{actions,weight:0};a.weight+=s.modelWeight??s.weight;joint.set(key,a);}
 return {actionSpeed:d.actionSpeed??null,actionId:d.actionId,deterministicBest:d.deterministicBest??d.actionId,metrics:d.metrics,predictions,joint:[...joint.values()],features:best?.features??null,score:best?.score??null,noise:best?.noise??null,components:best?.components??null,candidates:c.slice(0,6).map(({actionId,label,score,noise,finalScore,components,features})=>({actionId,label,score,noise,finalScore,components,features}))};
}
export function observeChoice({view,selected,decision,ms}){
 const parts=selected?.parts||[],eligible=view.phase==='move';
 const d=compactDecision(decision);
 return {turn:view.turn,phase:view.phase,ms,...d,parts:parts.map(p=>({kind:p.kind,slot:p.slot,move:id(p.move),category:p.category??null,spread:!!p.spread,targetLoc:p.targetLoc??null,mega:!!p.mega})),eligibleSwitchSlots:eligible?view.slots.filter(a=>a.some(p=>p.kind==='switch')).length:0};
}
// Log-derived executed moves and first observable action by slot. A fainted,
// flinched or otherwise non-executing slot is censored, not a prediction miss.
// A switch after the first move is excluded from first-action truth (pivot,
// forced replacement etc.). Move/target choice cannot be reconstructed exactly.
export function observedActions(log){
 let turn=0,started=false;const turns={},sides={p1:{moves:{},switches:0,switchEntries:[]},p2:{moves:{},switches:0,switchEntries:[]}},activeEntries=new Map();
 const hp=s=>{const m=String(s||'').match(/^(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?/);return !m?null:+m[1]===0?0:m[2]&&+m[2]>0?+m[1]/+m[2]:null;};
 const close=key=>{const e=activeEntries.get(key);if(e){activeEntries.delete(key);sides[e.side].switchEntries.push(e);}};
 for(const line of log){const [,tag,a,b,...rest]=line.split('|');if(tag==='turn'){for(const key of activeEntries.keys())close(key);turn=Number(a);started=false;continue;}if(!turn||!/^p[12][ab]: /.test(a||''))continue;const side=a.slice(0,2),slot=a[2]==='a'?0:1,key=turn+':'+side+':'+slot;
  if(tag==='move'){if(rest.some(x=>x.startsWith('[from] move:')))continue;const move=id(b);sides[side].moves[move]=(sides[side].moves[move]||0)+1;if(!turns[key])turns[key]=move;started=true;}
  if(['switch','drag','replace'].includes(tag)){close(side+':'+slot);if(tag==='switch'&&!started){sides[side].switches++;if(!turns[key])turns[key]='switch';const h=hp(rest[0]);if(h!==null)activeEntries.set(side+':'+slot,{side,slot,turn,entryHP:h,lastHP:h,damage:0,ko:false});}}
  const entry=activeEntries.get(side+':'+slot);if(entry&&(tag==='-damage'||tag==='-heal'||tag==='faint')){const h=tag==='faint'?0:hp(b);if(h!==null){if(tag==='-damage'||tag==='faint')entry.damage+=Math.max(0,entry.lastHP-h);entry.lastHP=h;if(h===0)entry.ko=true;}}
 }
 for(const key of activeEntries.keys())close(key);return {turns,sides};
}
export function decisionSummary(rows,truth,opponentSide,side){
 const byTurn=new Map();for(const r of rows)byTurn.set(r.turn+':'+r.phase,r);const accepted=[...byTurn.values()],moves=accepted.filter(r=>r.phase==='move');
 const m={decisions:accepted.length,moveDecisions:moves.length,moveSlots:0,eligibleSwitchSlots:0,voluntarySwitches:0,forcedSwitches:0,offensiveChoices:0,supportChoices:0,setupChoices:0,protectChoices:0,partingShotChoices:0,focusFireChoices:0,spreadProtectChoices:0,noiseChanged:0,predictionSlots:0,responseHits:0,actualActionProbabilitySum:0,predictionBrierSum:0,jointObserved:0,jointHits:0,jointProbabilitySum:0,retainedResponses:0,distinctJointScenarios:0,featureSums:{},featureDecisions:0};
 for(const r of accepted){m.noiseChanged+=Number(r.actionId!==r.deterministicBest);if(r.features){m.featureDecisions++;for(const [k,v] of Object.entries(r.features))m.featureSums[k]=(m.featureSums[k]||0)+v;}
  for(const p of r.parts){if(p.kind==='switch'){m[r.phase==='move'?'voluntarySwitches':'forcedSwitches']++;}if(p.kind==='move'){m.moveSlots++;m.offensiveChoices+=Number(p.category&&p.category!=='Status');m.supportChoices+=Number(support.has(p.move));m.setupChoices+=Number(setup.has(p.move));m.protectChoices+=Number(protect.has(p.move));m.partingShotChoices+=Number(p.move==='partingshot');}}
  if(r.phase!=='move')continue;m.eligibleSwitchSlots+=r.eligibleSwitchSlots;
  const [a,b]=r.parts;if(a?.kind==='move'&&b?.kind==='move'&&a.targetLoc>0&&a.targetLoc===b.targetLoc&&a.category&&b.category&&a.category!=='Status'&&b.category!=='Status')m.focusFireChoices++;
  if(a&&b&&((a.spread&&protect.has(b.move))||(b.spread&&protect.has(a.move))))m.spreadProtectChoices++;
  m.retainedResponses+=r.predictions.reduce((n,a)=>n+a.length,0);m.distinctJointScenarios+=r.joint.length;
  const actual=[0,1].map(i=>truth.turns[r.turn+':'+opponentSide+':'+i]);
  for(let i=0;i<2;i++)if(actual[i]&&r.predictions[i]?.length){const pr=r.predictions[i].filter(e=>e.action===actual[i]).reduce((n,e)=>n+e.weight,0);m.predictionSlots++;m.responseHits+=Number(pr>0);m.actualActionProbabilitySum+=pr;const mass={};for(const e of r.predictions[i])mass[e.action]=(mass[e.action]||0)+e.weight;if(!Object.hasOwn(mass,actual[i]))mass[actual[i]]=0;m.predictionBrierSum+=Object.entries(mass).reduce((n,[k,p])=>n+(p-Number(k===actual[i]))**2,0);}
  if(actual.every(Boolean)&&r.joint.length){const pr=r.joint.filter(x=>x.actions.every((v,i)=>v===actual[i])).reduce((n,x)=>n+x.weight,0);m.jointObserved++;m.jointHits+=Number(pr>0);m.jointProbabilitySum+=pr;}
 }
 // Executed move counts from the simulator, distinct from intended decisions.
 const executed=truth.sides[side].moves;m.executedMoves=executed;m.executedSupport=Object.entries(executed).reduce((n,[k,v])=>n+(support.has(k)?v:0),0);m.executedSetup=Object.entries(executed).reduce((n,[k,v])=>n+(setup.has(k)?v:0),0);const entries=truth.sides[side].switchEntries||[];m.observedSwitchEntries=entries.length;m.switchEntryDamage=entries.reduce((n,e)=>n+e.damage,0);m.switchEntryKOs=entries.filter(e=>e.ko).length;m.decisionMs=stats(accepted.map(r=>r.ms));return m;
}
function totals(records){const wins=records.filter(g=>g.winner==='test').length,draws=records.filter(g=>g.winner===null).length;return {games:records.length,wins,draws,losses:records.length-wins-draws,winRate:records.length?wins/records.length:null,pointRate:mean(records.map(point))};}
export function blockInference(values,seed,permutations=10000){
 if(!values.length)return null;const mu=mean(values.map(v=>v.value)),groups=new Map();for(const v of values){const a=groups.get(v.pair)||[];a.push(v.value);groups.set(v.pair,a);}
 let variance=0,valid=true;for(const a of groups.values()){if(a.length<2){valid=false;break;}const m=mean(a);variance+=(a.length/values.length)**2*a.reduce((s,x)=>s+(x-m)**2,0)/(a.length-1)/a.length;}
 const r=rng(seed),observed=Math.abs(mu*values.length);let exceed=0;for(let i=0;i<permutations;i++){let s=0;for(const v of values)s+=(r()<.5?-1:1)*v.value;if(Math.abs(s)>=observed-1e-12)exceed++;}
 const se=valid?Math.sqrt(variance):null;return {blocks:values.length,estimate:mu,standardError:se,confidence95:se===null?null:[mu-1.96*se,mu+1.96*se],pValue:(exceed+1)/(permutations+1),method:'Stratified seed-block normal CI; exploratory two-sided sign flip, not adjusted for multiple comparisons'};
}
function aggregateBehavior(sides){
 const sums={},features={},moves={};for(const s of sides){for(const [k,v] of Object.entries(s.behavior)){if(typeof v==='number')sums[k]=(sums[k]||0)+v;}for(const [k,v] of Object.entries(s.behavior.featureSums))features[k]=(features[k]||0)+v;for(const [k,v] of Object.entries(s.behavior.executedMoves))moves[k]=(moves[k]||0)+v;}
 const ratio=(a,b)=>sums[b]?sums[a]/sums[b]:null;
 return {games:sides.length,counts:sums,executedMoves:moves,meanFeatures:Object.fromEntries(Object.entries(features).map(([k,v])=>[k,v/sums.featureDecisions])),rates:{switchPerEligibleSlot:ratio('voluntarySwitches','eligibleSwitchSlots'),setupPerMoveSlot:ratio('setupChoices','moveSlots'),supportPerMoveSlot:ratio('supportChoices','moveSlots'),protectPerMoveSlot:ratio('protectChoices','moveSlots'),offensePerMoveSlot:ratio('offensiveChoices','moveSlots'),noiseChanged:ratio('noiseChanged','decisions'),responseRecall:ratio('responseHits','predictionSlots'),meanActualActionMass:ratio('actualActionProbabilitySum','predictionSlots'),predictionBrier:ratio('predictionBrierSum','predictionSlots'),switchEntryMeanDamage:ratio('switchEntryDamage','observedSwitchEntries'),switchEntryKORate:ratio('switchEntryKOs','observedSwitchEntries'),jointRecall:ratio('jointHits','jointObserved'),meanActualJointMass:ratio('jointProbabilitySum','jointObserved')},decisionMs:stats(sides.flatMap(s=>s.metrics.decisionTimes||[])),meanRetained:mean(sides.map(s=>s.metrics.retained/Math.max(1,s.metrics.decisions))),meanScenarios:mean(sides.map(s=>s.metrics.scenarios/Math.max(1,s.metrics.decisions)))};
}
// Early stopping (--stop-ci): the ladder is played one seed round at a time
// (every cell and roster pair at seed index 0, then 1, ...). After each
// complete round from the second on, it stops once every rated cell's 95%
// win-rate interval (the stratified seed-block CI the report uses) has a
// half-width of at most the target. The rule looks at interval width only,
// never at the estimate, and it is checked on whole rounds in schedule order,
// so the stopping point does not depend on the worker count.
export function seedRounds(blocks){return [...new Set(blocks.map(b=>b.index))].sort((a,b)=>a-b);}
export function roundOrder(blocks){return blocks.map((b,i)=>[b,i]).sort((x,y)=>x[0].index-y[0].index||x[1]-y[1]).map(x=>x[0]);}
export function stoppingCheck(blocks,o,target){
 const halfWidths={};
 for(const e of experiments(o)){if(e.id==='neutral')continue;
  const values=blocks.filter(b=>b.experiment.id===e.id).map(b=>({pair:b.a+'-'+b.b,value:mean(b.records.map(point))-.5}));
  const se=blockInference(values,0,0)?.standardError;halfWidths[e.id]=Number.isFinite(se)?1.96*se:null;}
 const widths=Object.values(halfWidths);
 return {halfWidths,stop:widths.length>0&&widths.every(w=>w!==null&&w<=target)};
}
export function summarizeAttributes(blocks,o,teams){
 const cells=experiments(o),groups=new Map(cells.map(e=>[e.id,[]]));for(const b of blocks)groups.get(b.experiment.id).push(b);
 const values=(a,baseline=.5)=>a.map(b=>({pair:b.a+'-'+b.b,value:mean(b.records.map(point))-baseline}));
 const results=cells.map(e=>{const b=groups.get(e.id),records=b.flatMap(x=>x.records),overall=totals(records),byRoster=teams.map((t,i)=>({title:t.title,team:i,test:totals(records.filter(g=>g.test.team===i)),control:totals(records.filter(g=>g.control.team===i).map(g=>({...g,winner:g.winner===null?null:g.winner==='test'?'control':'test'})))}));
  return {...e,overall,paired:blockInference(values(b),hash(o.seed,e.id)),byRoster,bySide:['p1','p2'].map(side=>({side,...totals(records.filter(g=>g.test.side===side))})),directional:teams.flatMap((_,i)=>teams.flatMap((_,j)=>i===j?[]:[{test:i,control:j,...totals(records.filter(g=>g.test.team===i&&g.control.team===j))}])),behavior:{test:aggregateBehavior(records.map(g=>g.test)),control:aggregateBehavior(records.map(g=>g.control))},performance:{wallMs:stats(records.map(g=>g.wallMs)),turns:stats(records.map(g=>g.turns)),errors:records.reduce((n,g)=>n+g.test.metrics.errors+g.control.metrics.errors,0)}};});
 const curves=o.attributes.map(attribute=>{const ratings=[...new Set([...o.ratings,o.control])].sort((a,b)=>a-b),cells=ratings.map(r=>results.find(e=>e.id===(r===o.control?'neutral':attribute+'-'+r)));const lo=cells[0],hi=cells.at(-1),lm=new Map(groups.get(lo.id).map(b=>[b.baseId,b])),hm=groups.get(hi.id),deltas=hm.filter(b=>lm.has(b.baseId)).map(b=>({pair:b.a+'-'+b.b,value:mean(b.records.map(point))-mean(lm.get(b.baseId).records.map(point))})),complete=hm.length===baseSchedule(o).length&&lm.size===hm.length;
  const curve=cells.map((c,i)=>({rating:ratings[i],cell:c.id,pointRate:c.overall.pointRate,winRate:c.overall.winRate,confidence95:c.paired?.confidence95?.map(v=>Math.max(0,Math.min(1,.5+v)))??null})),mx=mean(ratings),my=mean(curve.map(c=>c.pointRate));return {attribute,curve,endpointDifference:complete?blockInference(deltas,hash(o.seed,attribute,'endpoints')):null,slope:curve.every(c=>c.pointRate!==null)?curve.reduce((n,c)=>n+(c.rating-mx)*(c.pointRate-my),0)/ratings.reduce((n,r)=>n+(r-mx)**2,0):null,nonDecreasing:curve.every(c=>c.pointRate!==null)?curve.every((c,i)=>i===0||c.pointRate>=curve[i-1].pointRate):null};});
 const neutral=groups.get('neutral');return {cells:results,curves,frozenSummary:summarizeFrozen(neutral.flatMap(b=>b.eyes||[]),o),integrity:{blocks:neutral.length,imbalanced:neutral.filter(b=>Math.abs(mean(b.records.map(point))-.5)>1e-12).map(b=>b.baseId),mirrorMismatches:neutral.flatMap(b=>[[0,2],[1,3]].filter(([a,c])=>b.records[a].winnerId!==b.records[c].winnerId).map(([a,c])=>({block:b.baseId,games:[b.records[a].id,b.records[c].id]})))}};
}

export function summarizeFrozen(states,o){
 return o.attributes.map(attribute=>{const cases=states.flatMap(s=>s.cases.filter(c=>c.attribute===attribute)),ratings=[...new Set([...o.ratings,o.control])].sort((a,b)=>a-b);
 return {attribute,states:cases.length,ratings:ratings.map(rating=>{const rows=cases.map(c=>({row:c.ratings.find(r=>r.rating===rating),base:c.ratings.find(r=>r.rating===o.control)})).filter(x=>x.row&&x.base),avg=f=>mean(rows.map(f).filter(Number.isFinite));
 return {rating,n:rows.length,actionChangeRate:avg(x=>Number(x.row.actionId!==x.base.actionId)),deterministicChangeRate:avg(x=>Number(x.row.deterministicBest!==x.base.deterministicBest)),meanReferenceRegret:avg(x=>x.row.referenceRegret),meanDeterministicRegret:avg(x=>x.row.deterministicRegret),meanDamageError:avg(x=>x.row.damageError?.meanAbsoluteDamage),meanKOError:avg(x=>x.row.damageError?.meanAbsoluteKO),staticSpeedBrier:avg(x=>x.row.staticSpeed?.brier),meanRetained:avg(x=>x.row.metrics.retained)};})};});
}
