// Static type-based matchup: no damage calculator, damage rolls or simulated turns.
export const FAST_MATCHUP_REVISION='type-matchup-1';
export const MATCHUP_WEIGHTS=Object.freeze({lead:.40,offense:.25,defense:.25,speed:.10});
const clamp=x=>Math.max(0,Math.min(1,x));
const mean=xs=>xs.reduce((a,b)=>a+b,0)/Math.max(1,xs.length);
const spread=new Set(['allAdjacent','allAdjacentFoes','all']);
const immune={Ground:['levitate'],Water:['waterabsorb','stormdrain','dryskin'],Electric:['voltabsorb','lightningrod','motordrive'],Fire:['flashfire','wellbakedbody'],Grass:['sapsipper']};
const bypass=new Set(['moldbreaker','teravolt','turboblaze']);
const weatherSpeed={chlorophyll:'sun',swiftswim:'rain',sandrush:'sand',slushrush:'snow'};
function typeEffect(a,b,m){
 let e=b.typeFactors?.[m.type]??1;
 if(m.id==='freezedry'&&b.types.includes('Water'))e*=4;
 if(m.type==='Ground'&&b.item==='airballoon')return 0;
 if(!bypass.has(a.ability)){
  if(immune[m.type]?.includes(b.ability)||b.ability==='soundproof'&&m.flags?.sound||b.ability==='bulletproof'&&m.flags?.bullet)return 0;
  if(b.ability==='wonderguard'&&e<=1)return 0;
  if(b.ability==='thickfat'&&['Fire','Ice'].includes(m.type))e*=.5;
 }
 return e;
}
const baseSafety=e=>e===0?1:e<=.25?.90:e<=.5?.75:e<=1?.50:e<=2?.25:.10;
function movePressure(a,b,m){
 const effect=typeEffect(a,b,m),physical=m.category==='Physical';
 let bp=m.basePower;
 if(m.id==='lastrespects')bp=50;
 if(m.id==='lowkick'||m.id==='grassknot')bp=60;
 if(m.id==='solarbeam'||m.id==='solarblade'||m.id==='meteorbeam')bp*=.5;
 if(m.id==='dualwingbeat'||m.id==='doublehit')bp*=2;
 if(['suckerpunch','thunderclap','upperhand','poltergeist','focuspunch'].includes(m.id))bp*=.75;
 const stat=(a.offensiveStats||a.stats)[physical?'atk':'spa'];
 let mod=Math.max(.45,Math.min(2,stat/120));
 if(physical&&['hugepower','purepower'].includes(a.ability))mod*=2;
 if(physical&&b.ability==='intimidate'&&a.item!=='clearamulet'&&!['clearbody','whitesmoke','fullmetalbody','hypercutter','innerfocus','oblivious','owntempo','scrappy','defiant','contrary'].includes(a.ability))mod*=2/3;
 if(physical&&a.item==='choiceband'||!physical&&a.item==='choicespecs')mod*=1.5;
 if(a.item==='lifeorb')mod*=1.3;
 if(a.ability==='toughclaws'&&m.flags?.contact)mod*=1.3;
 const stab=a.types.includes(m.type)?a.ability==='adaptability'?2:1.5:1,accuracy=typeof m.accuracy==='number'?clamp(m.accuracy/100):1;
 const power=Math.max(0,bp*stab*effect*accuracy*mod*(spread.has(m.target)?.75:1)),attack=power/(power+100);
 const safety=effect===0?1:clamp(.65*baseSafety(effect)+.35*(1-attack)+.18*((b.bulk??.5)-.5)+.04*Number(b.sash||b.ability==='sturdy'));
 return {move:m.id,effect,power,attack,safety};
}
export function fastPair(a,b){
 const moves=a.moves.filter(m=>m.category!=='Status'&&(m.basePower>0||['lowkick','grassknot'].includes(m.id))&&m.id!=='fakeout'&&!['self','adjacentAlly','adjacentAllyOrSelf'].includes(m.target)&&!['explosion','selfdestruct','mistyexplosion','finalgambit'].includes(m.id));
 if(!moves.length)return {attack:0,safety:1,move:null,defensiveThreat:null};
 const rows=moves.map(m=>movePressure(a,b,m)),best=rows.reduce((x,y)=>y.attack>x.attack?y:x),worst=rows.reduce((x,y)=>y.safety<x.safety?y:x);
 return {attack:best.attack,safety:worst.safety,move:best.move,effect:best.effect,power:best.power,defensiveThreat:worst.move,defensiveEffect:worst.effect};
}
export function buildFastMatchupMatrix(own,opp){
 return {forward:own.map(a=>opp.map(b=>fastPair(a,b))),reverse:opp.map(a=>own.map(b=>fastPair(a,b))),pairings:own.length*opp.length*2,damageCalls:0};
}
export function opponentMarginals(rows){
 const bring=Array(6).fill(0),lead=Array(6).fill(0),reserve=Array(6).fill(0),pairs=new Map();
 for(const r of rows){
  const [a,b,c,d]=r.slots,p=r.probability,key=a+','+b;
  for(const i of r.slots)bring[i]+=p;
  lead[a]+=p;lead[b]+=p;reserve[c]+=p;reserve[d]+=p;pairs.set(key,(pairs.get(key)||0)+p);
 }
 return {bring,lead,reserve,leadPairs:[...pairs].sort((a,b)=>a[0].localeCompare(b[0])).map(([k,probability])=>({slots:k.split(',').map(Number),probability}))};
}
const assignment=(mat,a,b,x,y)=>Math.max(mat[a][x].attack+mat[b][y].attack,mat[a][y].attack+mat[b][x].attack)/2;
const dangerAssignment=(mat,a,b,x,y)=>Math.max(2-mat[x][a].safety-mat[y][b].safety,2-mat[x][b].safety-mat[y][a].safety)/2;
const weightedBring=(xs,weights)=>xs.reduce((n,x,i)=>n+x*weights[i],0)/weights.reduce((n,x)=>n+x,0);
function reserveEntry(r,x,y,m){return .70*Math.min(m.reverse[x][r].safety,m.reverse[y][r].safety)+.30*mean([m.forward[r][x].attack,m.forward[r][y].attack]);}
function entryWeather(a,b,x,y){const w=[...new Set([a,b,x,y].map(m=>m.weatherEntry).filter(Boolean))];return w.length===1?w[0]:null;}
const effectiveSpeed=(m,w)=>m.speed*(w&&weatherSpeed[m.ability]===w?2:1);
function speedFor(a,b,x,y,room,tailwind){
 const weather=entryWeather(a,b,x,y);
 return mean([a,b].flatMap(p=>[x,y].map(q=>{
  const delta=(effectiveSpeed(p,weather)*(tailwind?2:1)-effectiveSpeed(q,weather))*(room?-1:1);
  return 1/(1+Math.exp(-delta/20));
 })));
}
const modeKey=(room,tailwind)=>Number(room)*2+Number(tailwind);
export function prepareLeadMatchups(own,opp,matrix,marginals){
 const pairs=new Map(),reserve=new Map(),speed=new Map();
 for(let a=0;a<6;a++)for(let b=a+1;b<6;b++){
  let lead=0,res=0;const modes=[0,0,0,0];
  for(const {slots:[x,y],probability:p} of marginals.leadPairs){
   const pressure=assignment(matrix.forward,a,b,x,y),danger=dangerAssignment(matrix.reverse,a,b,x,y);
   lead+=p*(.5*pressure+.5*(1-danger));
   const u=reserveEntry(a,x,y,matrix),v=reserveEntry(b,x,y,matrix);
   res+=p*(.65*Math.max(u,v)+.35*Math.min(u,v));
   for(let k=0;k<4;k++)modes[k]+=p*speedFor(own[a],own[b],opp[x],opp[y],!!(k&2),!!(k&1));
  }
  const key=a+','+b;pairs.set(key,lead);reserve.set(key,res);speed.set(key,modes);
 }
 return {pairs,reserve,speed};
}
export function fastConfigurationMatchup(row,own,opp,matrix,marginals,leadCache){
 const [a,b,c,d]=row.slots,four=row.slots,m=matrix;
 const offense=weightedBring(marginals.bring.map((_,j)=>Math.max(...four.map(i=>m.forward[i][j].attack))),marginals.bring);
 const teamDefense=weightedBring(marginals.bring.map((_,j)=>Math.max(...four.map(i=>m.reverse[j][i].safety))),marginals.bring);
 const key=a+','+b,reserve=leadCache.reserve.get(c+','+d),modes=leadCache.speed.get(key);
 const states=row.speedStates?.length?row.speedStates:[{probability:1,room:false,tailwind:false}];
 const speed=states.reduce((n,s)=>n+s.probability*modes[modeKey(s.room,s.tailwind)],0);
 const components={lead:clamp(leadCache.pairs.get(key)),offense:clamp(offense),defense:clamp(.5*teamDefense+.5*reserve),speed:clamp(speed)};
 const score=Object.entries(MATCHUP_WEIGHTS).reduce((n,[k,w])=>n+w*components[k],0);
 if(!Number.isFinite(score))throw Error('Invalid fast matchup utility');
 return {score,components,teamDefense,reserve};
}
