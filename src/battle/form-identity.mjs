// Public identity helpers. A species family is a fallback, never a unique identity.
const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
export function speciesFamily(dex,species){if(!species)return '';const d=dex.species.get(species);return id(d?.baseSpecies||species);}
export function sameSpeciesFamily(dex,a,b){return !!a&&!!b&&(id(a)===id(b)||speciesFamily(dex,a)===speciesFamily(dex,b));}
const unique=xs=>xs.length===1?xs[0]:null;
// Exact registered identity takes priority over the current battle form.
// Family fallback must be unique; never guess between multiple registered forms.
export function findRegisteredForm(dex,p,entries){
 if(!p)return null;
 const registered=p.registeredSpecies,exact=x=>entries.filter(s=>id(s.species)===id(x));
 if(registered){const hits=exact(registered);if(hits.length)return unique(hits);}
 const current=exact(p.species);if(current.length)return unique(current);
 const family=entries.filter(s=>sameSpeciesFamily(dex,s.species,registered||p.species)||sameSpeciesFamily(dex,s.species,p.species));
 return unique(family);
}
