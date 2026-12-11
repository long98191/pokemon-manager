// Slot-based public log semantics deliberately match the historical chooser.
// In particular, replace clears both histories; swap does not move them.
const id=x=>String(x||'').replace(/^move:\s*/i,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const entryTags=new Set(['switch','drag','replace']),chargeReset=new Set(['move','cant','switch','drag','replace','faint']);
export function createLogSummary(perspective){return {perspective,logLength:0,lastMoves:[['',''],['','']],charges:{}};}
export function updateLogSummary(summary,line){
 summary.logLength++;
 const [,tag,who,move]=line.split('|');if(!/^p[12][ab]: /.test(who||''))return;
 const s=who.slice(0,2)===summary.perspective?0:1,i=who[2]==='b'?1:0,k=s+':'+i;
 if(entryTags.has(tag))summary.lastMoves[s][i]='';
 if(tag==='move')summary.lastMoves[s][i]=move;
 if(chargeReset.has(tag))delete summary.charges[k];
 if(tag==='-prepare')summary.charges[k]=id(move);
 if(tag==='-end'&&(id(move)==='twoturnmove'||summary.charges[k]===id(move)))delete summary.charges[k];
}
export function copyLogSummary(s){return {...s,lastMoves:s.lastMoves.map(x=>x.slice()),charges:{...s.charges}};}
function valid(view){const s=view.logSummary;return s&&s.perspective===view.perspective&&s.logLength===(view.log||[]).length&&Array.isArray(s.lastMoves)&&s.lastMoves.length===2&&s.charges;}
export function observedLastMoves(view,metrics){
 if(valid(view)){if(metrics)metrics.logSummaryReads++;return view.logSummary.lastMoves.map(x=>x.slice());}
 const out=[['',''],['','']];for(const line of view.log||[]){if(metrics)metrics.logLinesRescanned++;const [,tag,who,move]=line.split('|');if(!/^p[12][ab]: /.test(who||''))continue;const s=who.slice(0,2)===view.perspective?0:1,i=who[2]==='b'?1:0;if(entryTags.has(tag))out[s][i]='';if(tag==='move')out[s][i]=move;}
 return out;
}
export function observedCharges(view,metrics){
 if(valid(view)){if(metrics)metrics.logSummaryReads++;return new Map(Object.entries(view.logSummary.charges));}
 const pending=new Map();for(const line of view.log||[]){if(metrics)metrics.logLinesRescanned++;const [,tag,who,move]=line.split('|');if(!/^p[12][ab]: /.test(who||''))continue;
 const k=(who.slice(0,2)===view.perspective?0:1)+':'+(who[2]==='b'?1:0);
 if(chargeReset.has(tag))pending.delete(k);
 if(tag==='-prepare')pending.set(k,id(move));
 if(tag==='-end'&&(id(move)==='twoturnmove'||pending.get(k)===id(move)))pending.delete(k);}
 return pending;
}
