// Pure feature aggregation and deterministic bounded mistakes. No simulator data access.
export const fraction=x=>Math.max(0,Math.min(1,x));
export function attributeWeights(c){
 return {damage:.85+.30*c.aggression,ko:.35+.25*c.endgame, incoming:.50+.45*(1-c.risk),friendlyFire:.65+.35*c.mechanics,coordination:.25+.75*c.coordination,setup:.65+.70*c.setup,switching:.60+.65*c.switchPreference,resource:.45+.60*c.conservation};
}
export function scoreAttributeFeatures(f,c){
 const w=attributeWeights(c);
 const components={damage:w.damage*f.damage,knockouts:w.ko*f.ko,incoming:-w.incoming*f.incoming,friendlyFire:-w.friendlyFire*f.friendlyFire,coordination:w.coordination*f.coordination,support:f.support,setup:w.setup*f.setup,switching:w.switching*f.switching,resources:-w.resource*f.resources};
 return {score:Object.values(components).reduce((a,b)=>a+b,0),components,weights:w};
}
export function rankAttributeRows(rows,c,r){
 return rows.map(row=>{const amplitude=row.noiseAmplitude??(.025+.12*(1-c.calculation)+.07*(1-c.coordination));const noise=(r()*2-1)*amplitude;return {...row,noise,finalScore:row.score+noise};}).sort((a,b)=>b.finalScore-a.finalScore||a.actionId.localeCompare(b.actionId));
}
export function weightedResponses(rows,cap){
 const selected=rows.filter(x=>Number.isFinite(x.weight)&&x.weight>0).sort((a,b)=>b.weight-a.weight).slice(0,cap),sum=selected.reduce((n,x)=>n+x.weight,0);
 return sum?selected.map(x=>({...x,weight:x.weight/sum})):[];
}
export function speedEstimate(p,base,side,field,knowledge,own=false){
 let raw=own&&p.stats?.spe?p.stats.spe:base+20+Math.round(16*knowledge);
 const stage=p.boosts?.spe||0;raw*=stage>=0?(2+stage)/2:2/(2-stage);
 if(p.status==='par')raw*=.5;if(side?.Tailwind)raw*=2;
 const ability=String(p.ability||p.revealedAbility||'').toLowerCase().replace(/[^a-z]/g,'');
 if((ability==='swiftswim'&&field?.weather==='RainDance')||(ability==='chlorophyll'&&field?.weather==='SunnyDay')||(ability==='sandrush'&&field?.weather==='Sandstorm')||(ability==='slushrush'&&field?.weather==='Snow'))raw*=2;
 return raw;
}
export function actsBefore(aSpeed,bSpeed,aPriority,bPriority,trickRoom,knowledge){
 if(aPriority!==bPriority)return aPriority>bPriority?1:0;
 const diff=(aSpeed-bSpeed)*(trickRoom?-1:1);if(!diff)return .5;
 const uncertainty=8+40*(1-knowledge);
 return fraction(.5+diff/(2*uncertainty));
}
