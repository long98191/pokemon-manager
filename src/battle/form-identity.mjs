// Form metadata is used for identity resolution, not for inventing battle events.
const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
export function speciesFamily(dex,species){if(!species)return '';const d=dex.species.get(species);return id(d?.baseSpecies||species);}
export function sameSpeciesFamily(dex,a,b){return !!a&&!!b&&(id(a)===id(b)||speciesFamily(dex,a)===speciesFamily(dex,b));}
export function formParents(dex,species){
 const d=dex.species.get(species),raw=[d?.battleOnly,d?.changesFrom].flat().filter(x=>typeof x==='string'&&x);
 return [...new Set(raw.map(id))];
}
// Follow explicit origin relationships (including regional and alternate registered
// forms) before the broad species-family fallback. Never choose an ambiguous form.
export function originForms(dex,species){
 const seen=new Set(),todo=[species];while(todo.length){const s=todo.pop(),k=id(s);if(!k||seen.has(k))continue;seen.add(k);todo.push(...formParents(dex,s));}seen.delete(id(species));return seen;
}
const unique=xs=>xs.length===1?xs[0]:null;
export function findRegisteredForm(dex,p,entries){
 if(!p||p.identityUncertain)return null;
 const registered=p.registeredSpecies,exact=x=>entries.filter(s=>id(s.species)===id(x));
 if(registered){const hits=exact(registered);if(hits.length)return unique(hits);}
 // Transform's target is not the transforming Pokémon's registered identity.
 if(p.transformed&&!registered)return null;
 const lookup=p.transformed?registered:p.species;
 if(!lookup)return null;
 const current=exact(lookup);if(current.length)return unique(current);
 const origins=originForms(dex,lookup),parents=entries.filter(s=>origins.has(id(s.species)));
 if(parents.length)return unique(parents);
 const family=entries.filter(s=>sameSpeciesFamily(dex,s.species,registered||lookup));
 return unique(family);
}
