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

export function evaluateForecast({forecast,side,outcome}){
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
   fainted:real.fainted?1:0,realLost:real.startHP-real.endHP,hits:real.hits,action:real.action};
 }).filter(Boolean);
 const predictions=(forecast.predictions||[]).map((rows,slot)=>{
  const r=realized[slot];if(!r||!observed(r.action)||!rows?.length||rows.every(x=>x.kind==='pass'))return null;
  const total=rows.reduce((n,x)=>n+(x.weight||0),0)||1,probability=rows.filter(x=>matches(x,r.action)).reduce((n,x)=>n+(x.weight||0),0)/total;
  const byAction=new Map();for(const x of rows){const k=x.kind==='switch'?'switch':x.move;byAction.set(k,(byAction.get(k)||0)+(x.weight||0)/total);}
  const top=[...byAction].sort((a,b)=>b[1]-a[1])[0]?.[0];
  return {slot,action:r.action,probability,top,topHit:top===r.action};
 }).filter(Boolean);
 return {mons,predictions,matchedScenarios:matched.length,scenarios:scenarios.length,constrained:constrained.length};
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

export function predictionScore(rows){
 if(!rows.length)return {n:0};
 const n=rows.length;
 return {n,logLoss:rows.reduce((s,r)=>s-Math.log(Math.max(1e-3,r.probability)),0)/n,meanProbability:rows.reduce((s,r)=>s+r.probability,0)/n,
  topAccuracy:rows.filter(r=>r.topHit).length/n,missRate:rows.filter(r=>r.probability===0).length/n,
  switchRate:rows.filter(r=>r.action==='switch').length/n};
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
 return {decisions:evaluations.length,conditionalCoverage:evaluations.length?evaluations.filter(e=>e.matchedScenarios>0).length/evaluations.length:null,
  opponent:bySide('opponent'),own:bySide('own'),prediction:predictionScore(preds)};
}
