// The archive is a partial observation of a species marginal, not invested
// teams or conditional samples. Do not manufacture nature/item associations.
const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const keys=['hp','atk','def','spa','spd','spe'];
const sum=a=>a.reduce((n,x)=>n+x,0);
const aliases={'Wash Rotom':'Rotom-Wash','Heat Rotom':'Rotom-Heat','Ninetales [Alolan Form]':'Ninetales-Alola','Typhlosion [Hisuian Form]':'Typhlosion-Hisui','Zoroark [Hisuian Form]':'Zoroark-Hisui','Arcanine [Hisuian Form]':'Arcanine-Hisui','Basculegion [Female]':'Basculegion-F','Goodra [Hisuian Form]':'Goodra-Hisui','Tauros [Paldean Form (Aqua Breed)]':'Tauros-Paldea-Aqua','Frost Rotom':'Rotom-Frost','Slowking [Galarian Form]':'Slowking-Galar','Samurott [Hisuian Form]':'Samurott-Hisui','Vivillon [Fancy Pattern]':'Vivillon-Fancy','Slowbro [Galarian Form]':'Slowbro-Galar','Decidueye [Hisuian Form]':'Decidueye-Hisui'};
// Source's Floette link explicitly points to /floette-eternal-flower/.
// Maushold's unqualified table is a family-level prior; the two legal
// family sizes have the same stats, types and abilities. Vivillon's
// Fancy-pattern table can be shared only with mechanically identical
// cosmetic forms. Sinistcha's Unremarkable and Masterpiece forms also
// share the same published marginal, subject to the same mechanical check.
// No independent sample counts are manufactured.
const familyTargets={'Maushold':['Maushold','Maushold-Four','Maushold-Three'],'Vivillon [Fancy Pattern]':['Vivillon-Fancy','Vivillon'],'Sinistcha':['Sinistcha','Sinistcha-Unremarkable','Sinistcha-Masterpiece']};
const extraAliases={'Floette':'Floette-Eternal','Mow Rotom':'Rotom-Mow','Fan Rotom':'Rotom-Fan','Tauros [Paldean Form (Blaze Breed)]':'Tauros-Paldea-Blaze','Tauros [Paldean Form (Combat Breed)]':'Tauros-Paldea-Combat','Lycanroc [Dusk Form]':'Lycanroc-Dusk','Lycanroc [Midnight Form]':'Lycanroc-Midnight','Raichu [Alolan Form]':'Raichu-Alola','Meowstic [Female]':'Meowstic-F','Avalugg [Hisuian Form]':'Avalugg-Hisui','Gourgeist [Jumbo Variety]':'Gourgeist-Super','Gourgeist [Small Variety]':'Gourgeist-Small','Gourgeist [Large Variety]':'Gourgeist-Large','Stunfisk [Galarian Form]':'Stunfisk-Galar'};
const mechanicalKey=s=>JSON.stringify([keys.map(k=>s.baseStats?.[k]),[...(s.types||[])].sort(),Object.values(s.abilities||{}).map(id).sort()]);
const usable=(s,legal)=>s?.exists&&!s.battleOnly&&!s.isMega&&(!legal||legal.has(id(s.name||s.id)));
export function auditLadderSpreads({dex,archive,legalSpecies}){
 if(!archive||archive.schema!=='ladder-spreads-v1'||archive.regulation!=='M-A'||!Array.isArray(archive.pokemon)||archive.extractedPokemon!==archive.pokemon.length)throw Error('Invalid ladder archive');
 const legal=legalSpecies?new Set(legalSpecies.map(s=>id(s.name||s.id))):null,profiles={},excluded=[],mappings=[],seen=new Set(),seenNames=new Set();
 if(archive.status==='complete'&&(archive.expectedPokemon!==213||archive.extractedPokemon!==213||archive.pokemon.some((r,i)=>r.rank!==i+1||r.spreads?.length!==10)||archive.indexedEntriesWithoutSpreadData?.length!==0||archive.pageCoverage?.length!==11||archive.pageCoverage.some((p,i)=>p.page!==i+1||p.expected!==Math.min(20,213-i*20)||p.extracted!==p.expected||p.explicitNoData!==0)))throw Error('Complete ladder archive coverage gate failed');
 for(const row of archive.pokemon){
  if(!Number.isInteger(row.rank)||row.rank<1||row.rank>archive.expectedPokemon||seen.has(row.rank))throw Error('Invalid ladder rank');seen.add(row.rank);if(!row.name||seenNames.has(row.name))throw Error('Invalid or duplicate ladder name');seenNames.add(row.name);
  if(!Array.isArray(row.spreads)||row.spreads.length<1||row.spreads.length>10)throw Error('Invalid ladder spread count '+row.name);
  const listed=Array(33).fill(0),spreads=new Set();
  for(const s of row.spreads){
   const v=keys.map(k=>s.sp?.[k]),key=JSON.stringify(v);
   if(v.some(x=>!Number.isInteger(x)||x<0||x>32)||sum(v)>66||!Number.isFinite(s.usagePct)||s.usagePct<0||s.usagePct>100||spreads.has(key))throw Error('Invalid ladder spread '+row.name);
   spreads.add(key);listed[v[5]]+=s.usagePct/100;
  }
  const mass=sum(listed),tol=.0005*row.spreads.length+1e-9;
  if(mass<=0||mass>1+tol||Math.abs(mass*100-row.listedMassPct)>1e-7||!Array.isArray(row.speedListedMassPct)||row.speedListedMassPct.length!==33||row.speedListedMassPct.some((p,i)=>!Number.isFinite(p)||Math.abs(p/100-listed[i])>1e-9))throw Error('Invalid ladder mass '+row.name);
  const alias=extraAliases[row.name]||aliases[row.name]||row.name;
  // Only complete archive enables verified newer mappings. Synthetic/partial
  // inputs retain the old conservative behavior for ambiguous labels.
  if(archive.status!=='complete'&&['Floette','Maushold'].includes(row.name)){excluded.push({name:row.name,rank:row.rank,reason:'ambiguous-form'});continue;}
  const candidates=familyTargets[row.name]&&archive.status==='complete'?familyTargets[row.name]:[alias];
  const forms=[...new Map(candidates.map(n=>dex.species.get(n)).filter(s=>usable(s,legal)).map(s=>[id(s.name||s.id),s])).values()];
  if(!forms.length){excluded.push({name:row.name,rank:row.rank,reason:'unmapped-or-illegal',candidates});continue;}
  if(forms.length>1&&forms.some(s=>mechanicalKey(s)!==mechanicalKey(forms[0]))){excluded.push({name:row.name,rank:row.rank,reason:'non-equivalent-family-forms',candidates});continue;}
  const m=Math.min(1,mass),targets=forms.map(s=>id(s.name||s.id));
  for(const species of targets){
   if(profiles[species])throw Error('Duplicate ladder species '+species);
   profiles[species]={name:row.name,rank:row.rank,listedMass:m,unlistedMass:1-m,listed:listed.map(v=>v/Math.max(1,mass))};
  }
  mappings.push({rank:row.rank,name:row.name,targets,kind:targets.length>1?'shared-equivalent-form-prior':'exact-form'});

 }
 return {profiles,metadata:{source:archive.source,sourceUpdated:archive.sourceUpdated,archiveRevision:archive.archiveRevision??'ladder-season1-1',pageCoverage:archive.pageCoverage??null,status:archive.status,expectedPokemon:archive.expectedPokemon,archivedPokemon:archive.pokemon.length,usablePokemon:Object.keys(profiles).length,mappedEntries:mappings.length,mappings,excluded}};
}
// Blend only the observed mass, allocating the omitted mass to the existing
// replica marginal. Weight is a fixed, conservative trust parameter (not a
// fabricated ladder sample size). The existing probability floor is applied
// by the caller. Context conditioning uses a bounded marginal likelihood
// ratio; a raw ladder marginal is never treated as a conditional histogram.
export function ladderAnchor(base,ladder,weight){
 if(!ladder||weight===0)return base;
 return base.map((p,i)=>p*(1-weight*ladder.listedMass)+weight*ladder.listed[i]);
}
export function ladderRatio(base,anchor){
 return base.map((p,i)=>Math.max(1/3,Math.min(3,anchor[i]/p)));
}
export function shiftLadderContext(base,ratio){
 if(!ratio)return base;
 const a=base.map((p,i)=>p*ratio[i]),mass=sum(a);
 return a.map(p=>p/mass);
}
