// Evaluator diagnostics: compare what the chooser predicted for its chosen
// action with what happened that turn.
//
// - turnOutcomes(log) reads the spectator battle log once per game: for every
//   Pokemon active at the start of each turn, its HP at the start and end of
//   the turn, whether it fainted, how many move hits it took, and its own
//   action (move id, 'switch', 'cant', or null when it never acted).
// - evaluateForecast() joins one decision's forecast (benchmarkOutcomeForecast)
//   with that turn's outcome. "Unconditional" averages over every scenario the
//   chooser considered. "Conditional" keeps only the scenarios whose opponent
//   actions match what the opponents really did, which separates damage and
//   turn-simulation error from opponent-prediction error.
// - koCalibration(), damageError() and predictionScore() summarise the rows.

export const ID=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const parseIdent=s=>{const m=/^(p[12])([ab])?: ?(.*)$/.exec(s||'');return m?{side:m[1],pos:m[2]||null,name:m[3]}:null;};
export function parseHP(s){
 if(s==null)return null;const text=String(s).trim();if(/\bfnt\b/.test(text))return 0;
 const m=/^(\d+(?:\.\d+)?)(?:\/(\d+))?/.exec(text);return m?Number(m[1])/Number(m[2]||100):null;
}
const other=side=>side==='p1'?'p2':'p1';
const posOf=slot=>slot===0?'a':'b';

export function turnOutcomes(log){
 const hp=new Map(),active=new Map(),turns=new Map();let seg=null;
 const close=()=>{if(!seg)return;for(const m of seg.mons.values())m.endHP=hp.get(m.key)??m.startHP;turns.set(seg.turn,seg);seg=null;};
 for(const line of log){
  const p=String(line).split('|'),tag=p[1];
  if(tag==='turn'){
   close();seg={turn:Number(p[2]),mons:new Map(),upkeep:false};
   for(const [slot,key] of active)seg.mons.set(key,{key,side:slot.slice(0,2),pos:slot[2],name:key.slice(3),startHP:hp.get(key)??1,endHP:null,fainted:false,action:null,hits:0});
   continue;
  }
  if(tag==='win'||tag==='tie'){close();continue;}
  if(tag==='switch'||tag==='drag'||tag==='replace'){
   const id=parseIdent(p[2]);if(!id||!id.pos)continue;const key=id.side+':'+id.name,slot=id.side+id.pos;
   // A switch before upkeep by a Pokemon that has not acted is its chosen action.
   // U-turn style pivots already recorded the move; replacements come after upkeep.
   if(seg&&!seg.upkeep&&tag==='switch'){const prev=active.get(slot),m=prev&&seg.mons.get(prev);if(m&&prev!==key&&!m.action&&!m.fainted)m.action='switch';}
   active.set(slot,key);const h=parseHP(p[4]);if(h!=null)hp.set(key,h);continue;
  }
  if(tag==='-damage'||tag==='-heal'||tag==='-sethp'){
   const id=parseIdent(p[2]);if(!id)continue;const key=id.side+':'+id.name,h=parseHP(p[3]);if(h!=null)hp.set(key,h);
   const m=seg?.mons.get(key);if(m&&tag==='-damage'&&!p.slice(4).some(x=>x.startsWith('[from]')))m.hits++;continue;
  }
  if(tag==='faint'){const id=parseIdent(p[2]);if(!id)continue;const key=id.side+':'+id.name;hp.set(key,0);const m=seg?.mons.get(key);if(m)m.fainted=true;continue;}
  if(!seg)continue;
  if(tag==='upkeep'){seg.upkeep=true;continue;}
  if(tag==='move'){const id=parseIdent(p[2]);const m=id&&seg.mons.get(id.side+':'+id.name);if(m&&!m.action&&!seg.upkeep){m.action=ID(p[3]);const t=parseIdent(p[4]);m.target=t?.pos?{side:t.side,pos:t.pos}:null;m.spread=p.slice(5).some(x=>x.startsWith('[spread]'));}continue;}
  if(tag==='cant'){const id=parseIdent(p[2]);const m=id&&seg.mons.get(id.side+':'+id.name);if(m&&!m.action&&!m.fainted)m.action='cant';continue;}
 }
 close();return turns;
}

// An opponent slot constrains the conditional forecast only when its action was
// observed (a move or a voluntary switch). A single-target move aimed at our
// side must also match the slot it targeted (targetLoc 1 = our slot a, 2 = b).
const observed=a=>!!a&&a!=='cant';
const matches=(e,action)=>action==='switch'?e?.kind==='switch':!!e&&e.kind!=='switch'&&e.move===action;
const matchesTarget=(e,r,side)=>!r.target||r.spread||r.target.side!==side||e?.targetLoc==null||e.targetLoc===(r.target.pos==='a'?1:2);

// Prediction kinds (Alpha.6.5.5.0): every forecast row and every realised
// action falls in one class, so reliability can be read per class.
export const PREDICTION_KINDS=Object.freeze(['attack','protect','switch','status']);
const PROTECT_MOVES=new Set(['protect','detect','kingsshield','spikyshield','banefulbunker','silktrap','burningbulwark','obstruct','maxguard']);
export const forecastKind=e=>e?.kind==='switch'?'switch':e?.kind==='protect'?'protect':e?.kind==='attack'?'attack':'status';
// Default realised-move classifier without a dex: Protect moves, else attack.
// The benchmark passes a dex-backed one so status moves are told apart.
export const defaultMoveKind=move=>PROTECT_MOVES.has(move)?'protect':'attack';
export const realizedKind=(action,moveKind=defaultMoveKind)=>action==='switch'?'switch':moveKind(action);

export function evaluateForecast({forecast,side,outcome,moveKind=defaultMoveKind}){
 if(!forecast?.scenarios?.length||!outcome)return null;
 const opp=other(side),scenarios=forecast.scenarios.filter(s=>s.weight>0);
 const realized=[0,1].map(slot=>{const m=[...outcome.mons.values()].find(x=>x.side===opp&&x.pos===posOf(slot));return m?{name:m.name,action:m.action,target:m.target||null,spread:!!m.spread}:null;});
 const constrained=realized.map((r,slot)=>r&&observed(r.action)?slot:null).filter(x=>x!==null);
 const matched=scenarios.filter(s=>constrained.every(slot=>{const e=s.events.find(e=>e.side===1&&e.slot===slot);return matches(e,realized[slot].action)&&matchesTarget(e,realized[slot],side);}));
 const mean=(rows,f)=>{const w=rows.reduce((n,s)=>n+s.weight,0);return w>0?rows.reduce((n,s)=>n+s.weight*f(s),0)/w:null;};
 const mons=scenarios[0].mons.map(m=>{
  const key=(m.side===0?side:opp)+':'+m.name,real=outcome.mons.get(key);if(!real)return null;
  const pick=s=>s.mons.find(x=>x.side===m.side&&x.slot===m.slot)||{ko:0,hpLost:0,switched:true};
  return {side:m.side===0?'own':'opponent',species:m.species,name:m.name,
   ko:mean(scenarios,s=>pick(s).ko),koConditional:matched.length?mean(matched,s=>pick(s).ko):null,
   lost:mean(scenarios,s=>pick(s).hpLost),lostConditional:matched.length?mean(matched,s=>pick(s).hpLost):null,
   fainted:real.fainted?1:0,realLost:real.startHP-real.endHP,hits:real.hits,action:real.action,actionKind:observed(real.action)?realizedKind(real.action,moveKind):null};
 }).filter(Boolean);
 const predictions=(forecast.predictions||[]).map((rows,slot)=>{
  const r=realized[slot];if(!r||!observed(r.action)||!rows?.length||rows.every(x=>x.kind==='pass'))return null;
  const total=rows.reduce((n,x)=>n+(x.weight||0),0)||1,probability=rows.filter(x=>matches(x,r.action)).reduce((n,x)=>n+(x.weight||0),0)/total;
  const byAction=new Map();for(const x of rows){const k=x.kind==='switch'?'switch':x.move;byAction.set(k,(byAction.get(k)||0)+(x.weight||0)/total);}
  const ranked=[...byAction].sort((a,b)=>b[1]-a[1]),top=ranked[0]?.[0];
  const kinds=Object.fromEntries(PREDICTION_KINDS.map(k=>[k,0]));for(const x of rows)kinds[forecastKind(x)]+=(x.weight||0)/total;
  // Target: among rows with the right move, the share aimed at the slot it hit.
  // Only for single-target moves into our side (switches and spreads have none).
  const aimed=r.action!=='switch'&&r.target&&!r.spread&&r.target.side===side?rows.filter(x=>matches(x,r.action)&&x.targetLoc!=null):[];
  const targetProbability=aimed.length&&probability>0?aimed.filter(x=>x.targetLoc===(r.target.pos==='a'?1:2)).reduce((n,x)=>n+(x.weight||0),0)/aimed.reduce((n,x)=>n+(x.weight||0),0):null;
  return {slot,action:r.action,kind:realizedKind(r.action,moveKind),probability,top,topHit:top===r.action,topProbability:ranked[0]?.[1]??0,kinds,targetProbability,options:rows.length};
 }).filter(Boolean);
 // Scenario budget: the response model's probability of the opponent pairs the
 // chooser actually simulated, and whether the realised pair was in the model
 // at all (every observed slot given a positive probability).
 const rows=forecast.predictions||[],rowTotal=rows.map(r=>(r||[]).reduce((n,x)=>n+(x.weight||0),0)||1);
 const key=e=>e?[e.kind,e.move||'',e.targetLoc??'',e.replacement||''].join(':'):'none';
 const pairs=new Map();for(const s of scenarios){const k=[0,1].map(slot=>key(s.events.find(e=>e.side===1&&e.slot===slot))).join('|');if(!pairs.has(k))pairs.set(k,[0,1].map(slot=>s.events.find(e=>e.side===1&&e.slot===slot)));}
 const rowMass=(slot,e)=>{const rs=rows[slot]||[];if(!rs.length||!e)return 1;return rs.filter(x=>key(x)===key(e)).reduce((n,x)=>n+(x.weight||0),0)/rowTotal[slot];};
 const scenarioMass=rows.length?[...pairs.values()].reduce((n,[a,b])=>n+rowMass(0,a)*rowMass(1,b),0):null;
 const byPredictionSlot=new Map(predictions.map(p=>[p.slot,p]));
 const realizedInModel=constrained.every(slot=>(byPredictionSlot.get(slot)?.probability??1)>0);
 return {mons,predictions,matchedScenarios:matched.length,scenarios:scenarios.length,constrained:constrained.length,responsePairs:pairs.size,scenarioMass,realizedInModel};
}

// Alpha.6.5.6.1: our single-target attacks this turn and whether their
// target Protected or switched out, i.e. the plan was dodged. parts: the
// chosen action's parts; singleTarget(move) is true for a damaging
// single-target move. targetLoc 1 and 2 are the opposing slots.
export function planDodges({parts,outcome,side,singleTarget}){
 if(!outcome||!Array.isArray(parts))return null;
 const opp=other(side),aimed=parts.filter(p=>p?.kind==='move'&&p.targetLoc>0&&singleTarget(p.move)).map(p=>p.targetLoc-1);
 const kind=slot=>{const m=[...outcome.mons.values()].find(x=>x.side===opp&&x.pos===posOf(slot));return m?.action==='switch'?'switch':PROTECT_MOVES.has(m?.action)?'protect':'other';};
 const dodged=aimed.filter(slot=>kind(slot)!=='other').length,doubled=aimed.length===2&&aimed[0]===aimed[1]?1:0;
 return {attacks:aimed.length,dodged,doubled,doubledDodged:doubled&&dodged===2?1:0};
}
function dodgeSummary(evaluations){
 const xs=evaluations.map(e=>e.dodge).filter(Boolean),sum=k=>xs.reduce((n,x)=>n+x[k],0),attacks=sum('attacks'),doubled=sum('doubled');
 return {decisions:xs.length,attacks,dodged:sum('dodged'),dodgedShare:attacks?sum('dodged')/attacks:null,doubled,doubledShare:xs.length?doubled/xs.length:null,doubledDodged:sum('doubledDodged'),doubledDodgedShare:doubled?sum('doubledDodged')/doubled:null};
}

export const KO_BINS=Object.freeze([0,.02,.1,.25,.5,.75,.9,.98,1]);
export function koCalibration(rows,key='ko'){
 const xs=rows.filter(r=>Number.isFinite(r[key])).map(r=>({p:Math.min(1,Math.max(0,r[key])),y:r.fainted}));
 if(!xs.length)return {n:0};
 const clamp=p=>Math.min(1-1e-4,Math.max(1e-4,p)),bins=KO_BINS.slice(0,-1).map((lo,i)=>({lo,hi:KO_BINS[i+1],n:0,predicted:0,realized:0}));
 for(const {p,y} of xs){const b=bins.find((b,i)=>p>=b.lo&&(p<b.hi||i===bins.length-1));b.n++;b.predicted+=p;b.realized+=y;}
 for(const b of bins)if(b.n){b.predicted/=b.n;b.realized/=b.n;}
 const n=xs.length,mean=f=>xs.reduce((s,x)=>s+f(x),0)/n;
 return {n,predictedRate:mean(x=>x.p),realizedRate:mean(x=>x.y),brier:mean(x=>(x.p-x.y)**2),logLoss:mean(x=>-(x.y?Math.log(clamp(x.p)):Math.log(1-clamp(x.p)))),
  ece:bins.reduce((s,b)=>s+(b.n?b.n/n*Math.abs(b.predicted-b.realized):0),0),
  // Near-certain calls that went the other way.
  ruledOutButFainted:xs.filter(x=>x.p<=.02&&x.y).length,certainButSurvived:xs.filter(x=>x.p>=.98&&!x.y).length,
  bins:bins.filter(b=>b.n)};
}

export function damageError(rows,key='lost'){
 const xs=rows.filter(r=>Number.isFinite(r[key])&&Number.isFinite(r.realLost)).map(r=>r[key]-r.realLost);
 if(!xs.length)return {n:0};
 const n=xs.length,mean=xs.reduce((s,x)=>s+x,0)/n;
 return {n,bias:mean,mae:xs.reduce((s,x)=>s+Math.abs(x),0)/n,rmse:Math.sqrt(xs.reduce((s,x)=>s+x*x,0)/n)};
}

// Reliability of probability forecasts p for binary outcomes y, in the KO bins.
export function reliability(xs){
 if(!xs.length)return {n:0};
 const bins=KO_BINS.slice(0,-1).map((lo,i)=>({lo,hi:KO_BINS[i+1],n:0,predicted:0,realized:0}));
 for(const {p,y} of xs){const b=bins.find((b,i)=>p>=b.lo&&(p<b.hi||i===bins.length-1));b.n++;b.predicted+=p;b.realized+=y;}
 for(const b of bins)if(b.n){b.predicted/=b.n;b.realized/=b.n;}
 const n=xs.length,mean=f=>xs.reduce((s,x)=>s+f(x),0)/n;
 return {n,predictedRate:mean(x=>x.p),realizedRate:mean(x=>x.y),brier:mean(x=>(x.p-x.y)**2),ece:bins.reduce((s,b)=>s+(b.n?b.n/n*Math.abs(b.predicted-b.realized):0),0),bins:bins.filter(b=>b.n)};
}

export function predictionScore(rows){
 if(!rows.length)return {n:0};
 const n=rows.length,mean=(xs,f)=>xs.length?xs.reduce((s,r)=>s+f(r),0)/xs.length:null;
 const score=xs=>({n:xs.length,logLoss:mean(xs,r=>-Math.log(Math.max(1e-3,r.probability))),meanProbability:mean(xs,r=>r.probability),topAccuracy:mean(xs,r=>Number(r.topHit)),missRate:mean(xs,r=>Number(r.probability===0))});
 const withKinds=rows.filter(r=>r.kinds),targeted=rows.filter(r=>r.targetProbability!=null);
 return {...score(rows),
  switchRate:rows.filter(r=>r.action==='switch').length/n,
  // Per class: how often the class was forecast against how often it happened
  // (reliability over every observed slot), and the action-level score when it happened.
  byKind:Object.fromEntries(PREDICTION_KINDS.map(k=>[k,{reliability:reliability(withKinds.map(r=>({p:Math.min(1,Math.max(0,r.kinds[k])),y:Number(r.kind===k)}))),whenRealized:score(rows.filter(r=>r.kind===k))}])),
  // Confidence calibration: probability of the top-ranked action against whether it happened.
  confidence:reliability(rows.filter(r=>Number.isFinite(r.topProbability)).map(r=>({p:r.topProbability,y:Number(r.topHit)}))),
  target:targeted.length?{n:targeted.length,meanProbability:mean(targeted,r=>r.targetProbability),accuracy:mean(targeted,r=>Number(r.targetProbability>.5))}:{n:0},
  meanOptions:mean(rows,r=>r.options||0)};
}

// Summaries for one group of decisions: KO calibration and damage error per
// side, unconditional and conditional on the realised opponent actions, split by
// the number of move hits taken, plus opponent-prediction quality.
export function summarizeDiagnostics(evaluations){
 const mons=evaluations.flatMap(e=>e.mons),preds=evaluations.flatMap(e=>e.predictions);
 const bySide=side=>{const rs=mons.filter(m=>m.side===side),cond=rs.filter(m=>m.koConditional!=null);
  const hits=h=>rs.filter(m=>h===2?m.hits>=2:m.hits===h);
  return {ko:koCalibration(rs),koConditional:koCalibration(cond,'koConditional'),damage:damageError(rs),damageConditional:damageError(cond,'lostConditional'),
   byHits:Object.fromEntries([0,1,2].map(h=>[h===2?'2+':String(h),{ko:koCalibration(hits(h).filter(m=>m.koConditional!=null),'koConditional'),damage:damageError(hits(h).filter(m=>m.lostConditional!=null),'lostConditional')}]))};};
 const avg=f=>{const xs=evaluations.map(f).filter(Number.isFinite);return xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;};
 return {decisions:evaluations.length,conditionalCoverage:evaluations.length?evaluations.filter(e=>e.matchedScenarios>0).length/evaluations.length:null,
  // Realised pair given positive probability by the model, against the share
  // where it also survived into the simulated scenarios (conditionalCoverage).
  modelCoverage:avg(e=>e.realizedInModel==null?null:Number(e.realizedInModel)),scenarioMass:avg(e=>e.scenarioMass),responsePairs:avg(e=>e.responsePairs),
  opponent:bySide('opponent'),own:bySide('own'),prediction:predictionScore(preds),dodges:dodgeSummary(evaluations),
  // Our KO forecasts on opposing Pokemon, split by what that Pokemon really did:
  // forecast KOs into a Protect or a switch are opponent-prediction error.
  koByOpponentAction:Object.fromEntries(PREDICTION_KINDS.map(k=>{const rs=mons.filter(m=>m.side==='opponent'&&m.actionKind===k);return [k,{n:rs.length,predicted:rs.length?rs.reduce((s,m)=>s+m.ko,0)/rs.length:null,realized:rs.length?rs.reduce((s,m)=>s+m.fainted,0)/rs.length:null,forecastKOs:rs.reduce((s,m)=>s+m.ko,0),fainted:rs.reduce((s,m)=>s+m.fainted,0)}];}))};
}
