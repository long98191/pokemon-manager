// Alpha 6.5.5.2: turn open-sheet replays into Pokémon decisions.
//
// For every turn of every game, and every active Pokémon, lists the options it
// had (its sheet moves that were legal, and switches to brought, healthy
// reserves), their name-free features (doubles-response-features.mjs), and the
// option it really chose. Features are computed from the other player's public
// view, the same view the AI's prediction reads in battle.
//
// Labels come from the first action of each Pokémon before end of turn: a move
// line without a [from] tag, a voluntary switch, or the move named on a `cant`
// line (Taunt, Disable...). A Pokémon that fainted or flinched before acting
// still tells us something: a move of priority P went first, so it chose a move
// of priority at most P, not a switch. Those decisions keep `partial`, the
// options consistent with that (y = -1). Sleep, paralysis, recharge and
// called/locked moves are left out.
//
// Usage: node scripts/replay-response-data.mjs <ots.jsonl> <out.jsonl> [maxGames] [--rules] [--from N --to M]
// Input lines: {id, rating, log}. Output: one line per decision. `species` is
// bookkeeping for analysis (seen or new in training); it is not a feature.
import {readFileSync,writeFileSync,createWriteStream} from 'node:fs';
import {championsDex as dex,ChampionsTeams} from '../src/teams/champions-engine.mjs';
import {DoublesObservation} from '../src/battle/doubles-observation.mjs';
import {publicSheet} from '../src/ai/doubles-knowledge.mjs';
import {estimator} from '../src/ai/doubles-agent.mjs';
import {responseOptions,RESPONSE_FEATURE_REVISION} from '../src/ai/doubles-response-features.mjs';
import {benchmarkPredictResponses} from '../src/ai/doubles-alpha62-agent.mjs';
import {alpha5Config,resolveAlpha6Tuning} from '../src/ai/doubles-tuning.mjs';
import {attributeProfile} from './attribute-benchmark-core.mjs';
// The hand-set rules' view of the same decision, at neutral Prediction 12.
const RULES_CONFIG=alpha5Config(attributeProfile(),resolveAlpha6Tuning());

const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const sideOf=ident=>String(ident||'').slice(0,2),posOf=ident=>String(ident||'')[2]==='b'?1:0;
const other=s=>s==='p1'?'p2':'p1';

export function gameDecisions(log,{maxTurns=60,rules=false}={}){
 const lines=log.split('\n'),sheets={},ratings={},brought={p1:new Set(),p2:new Set()};
 for(const l of lines){const p=l.split('|');
  if(p[1]==='showteam'){const sets=ChampionsTeams.unpack(p.slice(3).join('|'));if(sets)sheets[p[2]]=publicSheet(sets,'open');}
  if(p[1]==='player'&&p[2]&&p[5])ratings[p[2]]=Number(p[5])||0;
  if(['switch','drag','replace'].includes(p[1]))brought[sideOf(p[2])].add(id(String(p[3]).split(',')[0]));}
 if(!sheets.p1||!sheets.p2)return {decisions:[],skipped:'no sheets'};
 // Two public trackers: tracker[s] sees side other(s) as its enemy roster.
 const tracker={p1:new DoublesObservation('p1',dex),p2:new DoublesObservation('p2',dex)};
 const sheetFor=(side,p)=>{const s=sheets[side],keys=[p.registeredSpecies,p.persistentSpecies,p.species].map(id);return s.find(x=>keys.includes(id(x.species)))||s.find(x=>keys.some(k=>k.startsWith(id(x.species))||id(x.species).startsWith(k)))||null;};
 // Public representation of `side`: the other tracker's enemy board.
 const board=side=>tracker[other(side)].board[side],roster=side=>tracker[other(side)].roster;
 const withSheet=(side,p)=>p?{...p,sheet:p.sheet||sheetFor(side,p)}:p;
 const lastAction=new Map(),decisions=[],pending=new Map();let phase='pre',turn=0,acted=new Set(),stats={turns:0,censored:0,unmatched:0,decisions:0};
 // Priority bracket of an executed move, rounded up for abilities that can raise it.
 const executedPriority=(side,slot,name)=>{const m=dex.moves.get(name);if(!m?.exists)return null;let pr=m.priority||0;const q=board(side)[slot],ab=id(q?(q.ability||sheetFor(side,q)?.ability):'');
  if(ab==='prankster'&&m.category==='Status')pr++;if(ab==='galewings'&&m.type==='Flying')pr++;if(ab==='triage'&&m.flags?.heal)pr+=3;if(m.id==='grassyglide')pr++;return pr;};
 const consistent=(d,P)=>{if(P==null)return null;const S=d.options.map((o,j)=>o.kind!=='switch'&&(dex.moves.get(o.move?.id||o.key.slice(5)).priority||0)<=P?j:-1).filter(j=>j>=0);return S.length&&S.length<d.options.length?S:null;};
 let lastPriority=null;
 const finalize=()=>{for(const d of pending.values()){if(d.label==null&&!d.partial){stats.censored++;continue;}const y=d.label==null?-1:d.options.findIndex(o=>o.key===d.label);if(d.label!=null&&y<0){stats.unmatched++;continue;}if(y<0)stats.partial=(stats.partial||0)+1;decisions.push({turn:d.turn,side:d.side,species:d.species,rating:ratings[d.side]||0,y,...(y<0?{partial:d.partial,censor:d.censor}:{}),...(d.rules?{rules:d.rules.map(v=>Math.round(v*1e5)/1e5)}:{}),keys:d.options.map(o=>o.key),kinds:d.options.map(o=>o.kind),x:d.options.map(o=>Array.from(o.x,v=>Math.round(v*1e4)/1e4))});if(y>=0)stats.decisions++;}pending.clear();};
 for(const line of lines){
  if(!line.startsWith('|'))continue;
  const p=line.split('|'),tag=p[1];
  if(tag==='turn'){
   finalize();turn=Number(p[2]);if(turn>maxTurns)break;
   for(const s of Object.values(tracker))s.ingest(line);
   phase='turn';acted=new Set();lastPriority=null;stats.turns++;const rulesCache=new Map();
   for(const actor of ['p1','p2']){
    const predictor=other(actor),view={turn,field:tracker.p1.field,activeOwn:board(predictor).map(q=>withSheet(predictor,q)),activeOpp:board(actor).map(q=>withSheet(actor,q)),ownSideConditions:tracker.p1.sides[predictor],opponent:{sideConditions:tracker.p1.sides[actor],pokemon:roster(actor)}};
    const est=estimator(view,[],3);
    for(const slot of [0,1]){const q=view.activeOpp[slot];if(!q||q.fainted)continue;
     const reserves=roster(actor).filter(r=>!r.active&&!r.fainted&&r.hp!==0&&brought[actor].has(id(r.registeredSpecies||r.species))).map(r=>withSheet(actor,r));
     let options;try{options=responseOptions({view,dex,est,slot,reserves,lastAction:lastAction.get(q.id)});}catch(e){stats.errors=(stats.errors||0)+1;continue;}
     if(options.length<2)continue;
     // Rules probability for each option: summed over targets; options the rules leave out get 0.
     let rulesP=null;
     if(rules){try{if(!rulesCache.has(actor)){const v={...view,opponent:{...view.opponent,pokemon:roster(actor).map(r=>withSheet(actor,r))},own:[]};rulesCache.set(actor,benchmarkPredictResponses({view:v,dex,est,c:RULES_CONFIG,last:[view.activeOwn.map(x=>id(x?.lastMove)),view.activeOpp.map(x=>id(x?.lastMove))]}));}
      const rows=rulesCache.get(actor)[slot]||[],total=rows.reduce((n,r)=>n+(r.weight||0),0)||1;
      rulesP=options.map(o=>rows.filter(r=>o.key===(r.kind==='switch'?'switch:'+r.replacement?.id:'move:'+r.move)).reduce((n,r)=>n+(r.weight||0),0)/total);}catch(e){stats.rulesErrors=(stats.rulesErrors||0)+1;}}
     pending.set(actor+slot,{turn,side:actor,slot,mon:q.id,species:id(q.registeredSpecies||q.species),options,label:null,rules:rulesP});}
   }
   continue;
  }
  if(tag==='upkeep'||tag==='win'||tag==='tie')phase='post';
  // Labels, read before the trackers apply the line.
  if(phase==='turn'){
   const side=sideOf(p[2]),slot=posOf(p[2]),d=pending.get(side+slot);
   const called=tag==='move'&&(p.slice(5).some(x=>/^\[from\]/.test(x))||/^\[from\]/.test(p[4]||''));
   if(d&&d.label==null&&!acted.has(side+slot)){
    if(tag==='move'&&!called){d.label='move:'+id(p[3]);acted.add(side+slot);lastAction.set(d.mon,{turn,move:id(p[3])});}
    else if(tag==='move'){acted.add(side+slot);}
    else if(tag==='cant'&&p[4]&&dex.moves.get(p[4])?.exists){d.label='move:'+id(p[4]);acted.add(side+slot);}
    else if(tag==='faint'||(tag==='cant'&&p[3]==='flinch')){d.partial=consistent(d,lastPriority);d.censor=tag==='faint'?'faint':'flinch';acted.add(side+slot);}
    else if(tag==='cant'){acted.add(side+slot);}
   }
   if(tag==='move'&&!called){const pr=executedPriority(side,slot,p[3]);if(pr!=null)lastPriority=pr;}
   if(tag==='switch'&&d&&d.label==null&&!acted.has(side+slot)){
    for(const s of Object.values(tracker))s.ingest(line);
    const incoming=board(side)[slot];d.label=incoming?'switch:'+incoming.id:null;acted.add(side+slot);continue;
   }
  }
  for(const s of Object.values(tracker))s.ingest(line);
 }
 finalize();
 return {decisions,stats};
}

if(import.meta.url===`file://${process.argv[1]}`){
 // Positional: input, output, optional maxGames. Flags: --rules, --from N --to M
 // (line range of the input, for parallel chunks and appending new downloads).
 const argv=process.argv.slice(2),flag=k=>{const i=argv.indexOf('--'+k);return i<0?null:argv[i+1];};
 const positional=argv.filter((x,i)=>!x.startsWith('--')&&!['--from','--to'].includes(argv[i-1]));
 const [input,output,maxArg]=positional,rules=argv.includes('--rules');
 const from=Number(flag('from')??0),to=Math.min(Number(flag('to')??Infinity),from+(Number(maxArg)||Infinity));
 const games=readFileSync(input,'utf8').split('\n').filter(Boolean).slice(from,to).map(l=>JSON.parse(l));
 const out=createWriteStream(output),totals={games:0,decisions:0,partial:0,turns:0,censored:0,unmatched:0,errors:0,rulesErrors:0,failedGames:0},started=performance.now();
 for(const [gi,g] of games.entries()){
  let r;try{r=gameDecisions(g.log,{rules});}catch(e){totals.failedGames++;continue;}
  totals.games++;for(const k of ['decisions','partial','turns','censored','unmatched','errors','rulesErrors'])totals[k]+=r.stats?.[k]||0;
  for(const d of r.decisions)out.write(JSON.stringify({game:g.id,...d})+'\n');
  if((gi+1)%500===0)console.error(JSON.stringify({...totals,seconds:((performance.now()-started)/1000).toFixed(0)}));
 }
 out.end();console.log(JSON.stringify({revision:RESPONSE_FEATURE_REVISION,input:input.split('/').pop(),from,to:from+games.length,...totals,seconds:((performance.now()-started)/1000).toFixed(0)}));
}
