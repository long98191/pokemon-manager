// Weighted binary order moments; representatives are actual feasible rows.
const total=rs=>rs.reduce((n,r)=>n+r.weight,0);
export function orderMoment(rows,n){const m=total(rows),v=Array(n).fill(0);if(m)for(const r of rows)for(let i=0;i<n;i++)v[i]+=r.weight*r.vector[i]/m;return v;}
export function compressOrderClasses(rows,cap,importance=[]){
 if(!Number.isInteger(cap)||cap<1)throw Error('Invalid order budget');
 const groups=new Map();for(const r of rows){if(!(r.weight>0)||!Number.isFinite(r.weight))continue;const k=r.vector.join('');const x=groups.get(k);if(x)x.weight+=r.weight;else groups.set(k,{...r});}
 const all=[...groups.values()],mass=total(all);if(!mass)return [];
 const n=all[0].vector.length,w=Array.from({length:n},(_,i)=>importance[i]??1),target=orderMoment(all,n);
 if(all.length<=cap)return all.map(r=>({...r,weight:r.weight/mass}));
 const buckets=[all];
 while(buckets.length<cap){let best=null;for(let b=0;b<buckets.length;b++){const rs=buckets[b];if(rs.length<2)continue;const m=total(rs),v=orderMoment(rs,n);for(let j=0;j<n;j++){const q=v[j],gain=m*w[j]*q*(1-q);if(q>1e-12&&q<1-1e-12&&(!best||gain>best.gain))best={b,j,gain};}}if(!best)break;const rs=buckets[best.b];buckets.splice(best.b,1,rs.filter(r=>!r.vector[best.j]),rs.filter(r=>r.vector[best.j]));}
 const dist=(v,t)=>v.reduce((s,x,i)=>s+w[i]*(x-t[i])**2,0);
 const chosen=buckets.map(rs=>{const m=orderMoment(rs,n),r=rs.reduce((a,b)=>dist(b.vector,m)<dist(a.vector,m)?b:a);return {...r,weight:total(rs)/mass};});
 const current=orderMoment(chosen,n);
 for(let sweep=0;sweep<8;sweep++){let change=0;for(let a=0;a<chosen.length;a++)for(let b=a+1;b<chosen.length;b++){let dot=0,norm=0;for(let j=0;j<n;j++){const d=chosen[a].vector[j]-chosen[b].vector[j];dot+=w[j]*d*(target[j]-current[j]);norm+=w[j]*d*d;}if(!norm)continue;const step=Math.max(-chosen[a].weight,Math.min(chosen[b].weight,dot/norm));if(Math.abs(step)<1e-10)continue;chosen[a].weight+=step;chosen[b].weight-=step;change+=Math.abs(step);for(let j=0;j<n;j++)current[j]+=step*(chosen[a].vector[j]-chosen[b].vector[j]);}if(change<1e-8)break;}
 const keep=chosen.filter(r=>r.weight>1e-10),m=total(keep);return keep.map(r=>({...r,weight:r.weight/m}));
}
