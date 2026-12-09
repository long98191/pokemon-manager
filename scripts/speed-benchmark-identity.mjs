// Offline-only benchmark identity checks. Never pass oracle data to a chooser.
const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const same=(a,b)=>!!a&&!!b&&id(a.species)===id(b.species)&&(!a.name||!b.name||id(a.name)===id(b.name));
export function speedReferenceIdentity(observed,reference,side){
 if(same(observed,reference))return 'exact';
 if(side==='opponent'&&reference?.illusion&&same(observed,reference.illusion)&&
    observed.base?.unresolved?.includes('illusion')&&observed.effective?.unresolved?.includes('illusion'))return 'conditional-illusion';
 return 'mismatch';
}
