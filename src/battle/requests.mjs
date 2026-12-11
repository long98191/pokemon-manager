export function condition(value) {
  if (typeof value !== 'string') return {hp:null,status:null,fainted:false,current:null,max:null};
  const [fraction,status] = value.split(' ');
  // Public Showdown health strings can end in g/y/r (HP color).
  const match=/^(\d+)(?:\/(\d+)[gyr]?)?$/.exec(fraction);
  const a=match?Number(match[1]):NaN,b=match?.[2]?Number(match[2]):NaN;
  const fainted = status === 'fnt' || a === 0;
  return {hp:fainted?0:b>0?Math.max(1,Math.min(100,Math.round(a/b*100))):null,status:fainted?'fnt':status||null,fainted,current:Number.isFinite(a)?a:null,max:b>0?b:null};
}
export const speciesOf = details => String(details||'').split(',')[0];
export const hp = value => condition(value).hp ?? 0;
export function legalActions(req, rejected = new Set()) {
  if (!req || req.wait) return [];
  const team=req.side?.pokemon||[];
  if (req.teamPreview) return team.map((p,i)=>({id:'team '+(i+1)+team.map((_,j)=>j+1).filter(j=>j!==i+1).join(''),label:'Lead with '+speciesOf(p.details),kind:'lead',species:speciesOf(p.details),slot:i})).filter(a=>!rejected.has(a.id));
  const forced=Boolean(req.forceSwitch?.[0]), active=req.active?.[0], actions=[];
  if (!forced && active) {
    for (const [i,m] of (active.moves||[]).entries()) {
      if (m.disabled || (m.pp===0 && !['struggle','recharge'].includes(m.id))) continue;
      const action={id:'move '+(i+1),label:m.move+' ('+(m.pp??'–')+' PP)',kind:'move',name:m.move,move:m.id,pp:m.pp??null,maxpp:m.maxpp??null};
      actions.push(action);
      if(active.canTerastallize && !['struggle','recharge'].includes(m.id)) actions.push({...action,id:action.id+' terastallize',label:'Tera + '+m.move,kind:'tera',teraType:active.canTerastallize});
    }
  }
  if (forced || (active && !active.trapped)) {
    for (const [i,p] of team.entries()) if (!p.active && !condition(p.condition).fainted && hp(p.condition)>0) {
      actions.push({id:'switch '+(i+1),label:'Switch to '+speciesOf(p.details)+' ('+hp(p.condition)+'%)',kind:'switch',species:speciesOf(p.details),slot:i,uncertain:!forced&&Boolean(active.maybeTrapped)});
    }
  }
  const available=actions.filter(a=>!rejected.has(a.id));
  // Showdown's default choice handles unusual forced actions, e.g. Struggle or revival.
  if (!available.length && !rejected.has('default')) available.push({id:'default',label:'Continue (automatic legal action)',kind:'default'});
  return available;
}
