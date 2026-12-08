import {formatCommentary} from './battle-commentary.js';
const E=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let token=null,match=null,selection=[],parts=[null,null],pin=null,mode='all';
const btn=(label,a,disabled=false,cls='')=>'<button data-double="'+E(a)+'" '+(disabled?'disabled ':'')+'class="'+cls+'">'+E(label)+'</button>';
const types=p=>(p?.types||[]).map(t=>'<span class="battle-type">'+E(t)+'</span>').join(' ');
const bar=p=>p?.hp==null?'':'<div class="bar"><i style="width:'+Math.max(0,Math.min(100,Number(p.hp)||0))+'%"></i></div>';
const mon=(p,title='')=>p?'<div class="doubles-mon"><small>'+E(title)+'</small><strong>'+E(p.species)+'</strong><div>'+types(p)+'</div>'+bar(p)+'<small>'+E(p.fainted?'Fainted':p.hp==null?'Unseen':p.hp+'% HP')+(p.status?' · '+E(p.status):'')+'</small>'+(p.itemName?'<small>Item: '+E(p.itemName)+'</small>':'')+'</div>':'<div class="doubles-mon muted">'+E(title)+' · Empty</div>';
const chips=o=>Object.entries(o||{}).map(([k,v])=>E(k)+(typeof v==='number'&&v>1?' ×'+v:'')).join(' · ')||'None';
function log(v){
 const modes=['all','key','raw',...(Array.isArray(v.debug)?['debug']:[])];if(!modes.includes(mode))mode='all';
 let content;
 if(mode==='raw')content='<pre class="log">'+E(v.log.join('\n'))+'</pre>';
 else if(mode==='debug')content='<div class="log">'+(v.debug.length?v.debug.map(t=>'<details open><summary>Turn '+E(t.turn)+' · '+E(v.names?.[t.side]||t.side)+' · '+E(t.ms.toFixed(2))+' ms</summary><p>Selected: '+E(t.decision.actionId)+'</p><pre>'+E(JSON.stringify({profile:t.decision.profile,config:t.decision.config,weights:t.decision.weights,predictions:t.decision.predictions,speedEstimates:t.decision.speedEstimates,history:t.decision.history,candidates:t.decision.candidates,metrics:t.decision.metrics},null,2))+'</pre></details>').join(''):'<p>Resolved-turn traces appear here after the opponent has acted.</p>')+'</div>';
 else content='<div class="log">'+formatCommentary(v.log,{perspective:v.perspective,names:v.names}).map(g=>'<h3>'+E(g.title)+'</h3>'+g.events.filter(e=>mode!=='key'||e.key).map(e=>'<div class="log-event">'+E(e.text)+'</div>').join('')).join('')+'</div>';
 return '<section class="card"><h2>Battle commentary</h2><div class="row wrap">'+modes.map(m=>btn({all:'All events',key:'Key events',raw:'Raw',debug:'AI Debug'}[m],'log:'+m,false,mode===m?'primary small':'small')).join('')+'</div>'+content+'</section>';
}
function inspector(v){const p=v.opponent.pokemon.find(p=>p.id===pin)||v.activeOpp.find(p=>p&&!p.fainted)||v.opponent.pokemon[0];return '<section class="card"><h2>Inspect opponent</h2>'+btn('Follow active','follow',!pin,'small')+'<div class="row wrap">'+v.opponent.pokemon.map(q=>btn(q.species,'inspect:'+q.id,false,q.id===p?.id?'primary small':'small')).join('')+'</div>'+(p?mon(p)+'<p>Ability: '+E(p.revealedAbility||p.sheet?.abilityName||'Unrevealed')+'</p><p>Item: '+E(p.revealedItem||p.sheet?.itemName||'Unrevealed')+(p.itemRemoved?' (removed)':'')+'</p><p>Nature: '+E(p.sheet?.nature||'Unrevealed')+'</p><h3>'+ (p.sheet?'Open sheet moves':'Revealed moves') +'</h3>'+Array.from({length:4},(_,i)=>'<div class="listitem">'+E(p.sheet?.moveNames?.[i]||p.revealedMoves?.[i]||'Unrevealed')+'</div>').join(''):'<p>Nothing revealed.</p>')+'</section>';}
export function renderDoubles(v){
 if(match!==v.matchId){match=v.matchId;pin=null;mode='all';token=null;}
 if(token!==v.token){token=v.token;selection=[];parts=[null,null];}
 const header='<section class="notice"><div class="row between"><strong>'+E(v.match)+'</strong>'+btn('Forfeit match','forfeit',!v.canForfeit,'small')+'</div><p>Champions Reg M-A · '+E(v.sheetMode||'closed')+' sheet · '+(v.phase==='preview'?'Team preview':'Turn '+v.turn)+'</p>'+(v.choiceError?'<p class="red">'+E(v.choiceError)+'</p>':'')+'</section>';
 let content;
 if(v.phase==='preview'){
 const chosen='team '+selection.map(i=>i+1).join('');
 content='<section class="card"><h2>Choose four Pokémon</h2><p>Click in order: lead A, lead B, reserve 1, reserve 2. Click again to deselect.</p><div class="doubles-grid">'+v.own.map((p,i)=>{const j=selection.indexOf(i);return '<button class="doubles-pick '+(j>=0?'selected':'')+'" data-double="pick:'+i+'">'+mon(p,j<0?'Not selected':j<2?'Lead '+(j+1):'Reserve '+(j-1))+'</button>';}).join('')+'</div><div class="row section">'+btn('Confirm four','preview',selection.length!==4||!v.actions.some(a=>a.id===chosen),'primary')+btn('Clear','clear')+'</div><h3 class="section">Opponent preview</h3><div class="doubles-grid">'+v.opponent.pokemon.map(p=>mon(p)).join('')+'</div></section>';
 }else{
 const selected=v.actions.find(a=>a.parts&&a.parts.every((p,i)=>p.id===parts[i]));
 const lists=v.slots||[[],[]];for(const i of [0,1])if(lists[i]?.length===1)parts[i]=lists[i][0].id;
 const joint=v.actions.find(a=>a.parts&&a.parts.every((p,i)=>p.id===parts[i]));
 content='<section class="card"><h2>Battlefield</h2><p>Weather: '+E(v.field.weather||'None')+' · '+chips(v.field.conditions)+'</p><div class="doubles-grid">'+v.activeOpp.map((p,i)=>mon(p,'Opponent '+(i+1))).join('')+v.activeOwn.map((p,i)=>mon(p,'Ally '+(i+1))).join('')+'</div><p>Your side: '+chips(v.ownSideConditions)+'<br>Opponent side: '+chips(v.opponent.sideConditions)+'</p><h2 class="section">'+(v.forced?'Choose replacements':'Choose both actions')+'</h2><div class="doubles-grid">'+lists.map((list,i)=>'<div><h3>'+E(v.activeOwn[i]?.species||'Slot '+(i+1))+'</h3><div class="doubles-actions">'+list.map(p=>btn(p.label,'part:'+i+':'+p.id,!v.actions.some(a=>a.parts?.[i]?.id===p.id&&(parts[1-i]==null||a.parts[1-i].id===parts[1-i])),parts[i]===p.id?'primary small':'small')).join('')+'</div></div>').join('')+'</div><div class="row section">'+btn('Confirm joint action','joint',!joint,'primary')+btn('Clear choices','clear')+v.actions.filter(a=>a.kind==='default').map(a=>btn(a.label,'automatic',false,'primary')).join('')+'</div><p class="muted">'+E(joint?.label||'Select an action for each slot')+'</p><h3>Your roster</h3><div class="doubles-grid">'+v.own.map(p=>mon(p)).join('')+'</div></section>';
 }
 return header+'<div class="battle-layout"><div>'+content+'</div><aside class="battle-information">'+inspector(v)+'<div class="section">'+log(v)+'</div></aside></div>';
}
export function installDoublesUI(ctx){document.addEventListener('click',async e=>{const el=e.target.closest('[data-double]');if(!el||el.disabled)return;const v=ctx.battle();if(!v||v.gameType!=='doubles')return;const a=el.dataset.double;
 if(a==='forfeit'){if(confirm('Forfeit this match? This records a loss.'))await ctx.forfeit(v.token);return;}
 if(a==='follow')pin=null;else if(a.startsWith('inspect:'))pin=a.slice(8);else if(a.startsWith('log:'))mode=a.slice(4);
 else if(a==='clear'){selection=[];parts=[null,null];}
 else if(a.startsWith('pick:')){const i=+a.slice(5);if(selection.includes(i))selection=selection.filter(j=>j!==i);else if(selection.length<4)selection.push(i);}
 else if(a.startsWith('part:')){const i=+a[5];parts[i]=a.slice(7);}
 else if(a==='preview'){const id='team '+selection.map(i=>i+1).join('');if(v.actions.some(a=>a.id===id))await ctx.choose(v.token,id);return;}
 else if(a==='joint'){const q=v.actions.find(a=>a.parts&&a.parts.every((p,i)=>p.id===parts[i]));if(q)await ctx.choose(v.token,q.id);return;}
 else if(a==='automatic'){await ctx.choose(v.token,'default');return;}
 ctx.render();
 });}
