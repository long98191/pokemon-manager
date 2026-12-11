// Pure tactical utility functions. HP fractions and material use the same scale.
export const clamp01=x=>Math.max(0,Math.min(1,x));
export const expected=(rows,fn)=>rows.reduce((n,row)=>n+row.weight*fn(row),0);
export function attackUtility({out,incoming,first,ownHP,targetHP,ownValue=1,targetValue=1,recoil=0,utility=0,risk=.5}){
 const survives=1-incoming.ko,acts=first+(1-first)*survives;
 const prevents=first*out.ko,receives=1-prevents;
 const damage=out.damage*acts,loss=incoming.damage*receives;
 const ko=out.ko*acts,faint=incoming.ko*receives;
 return targetValue*(damage+.60*ko)-ownValue*(loss+.65*faint+recoil*acts)+utility*acts-risk*.08*(1-out.accuracy)*acts;
}
export function recoverUtility({hp,heal,incoming,first,value=1}){
 const before=1-incoming.ko, gain=Math.min(1-hp,heal);
 // Healing before the hit can avert a KO, while slower healing requires survival.
 const rescued=first&&gain>0?Math.min(incoming.ko,Math.max(0,(hp+gain-incoming.max)/Math.max(.001,gain))):0;
 return value*(gain*(first+(1-first)*before)-incoming.damage-.65*(incoming.ko-rescued));
}
export function hazardValue({layers,maxLayers,opponents,expectedSwitches=1,damage=.125}){
 if(layers>=maxLayers||opponents<=1)return 0;
 return Math.min(.45,damage*Math.min(3,expectedSwitches)*Math.min(1,(opponents-1)/3));
}
export function pickScored(rows,noise,r){if(!rows.length)throw Error('No evaluated legal actions');let best=null;for(const row of rows){if(!Number.isFinite(row.score))continue;const score=row.score+(r()*2-1)*noise;if(!best||score>best.noisyScore)best={...row,noisyScore:score};}return best||rows[0];}
