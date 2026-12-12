// Damage Calculation ladder (Alpha.6.5.4.4) for the primary policy.
//
// DC decides what goes into a trainer's damage estimate, how uncertain they
// are about it, and how much observed damage they learn from:
//   1-2   none        no damage numbers: attacks rank by power class, type
//                     effectiveness and (DC 2) STAB; no KOs, no incoming damage
//   3-4   primitive   base power x type x STAB, then (DC 4) base-stat ratio
//   5-8   basic       level-50 calc, own real stats, opponent role build;
//                     adds stat stages (5), burn (6), weather (7), screens (8)
//   9-12  competent   species ladder prior; adds Helping Hand and spread (9),
//                     items (10), abilities (11); latest hit, tempered
//   13-15 advanced    prior conditioned on sheet and team; survival effects
//                     (Sash, Sturdy, berries); last 2, 4, 5 hits
//   16-20 expert      full posterior reconciled with Speed evidence, exact
// Every DC below 16 sees each damage roll widened by a uniform ±width fitted
// against the exact calculator (scripts/fit-dc-ladder.mjs, data/dc-ladder).
import {readFileSync} from 'node:fs';
export const DC_LADDER_REVISION='dc-ladder-1';
export const DC_LADDER_FIT=Object.freeze(JSON.parse(readFileSync(new URL('../../data/dc-ladder/spreads.json',import.meta.url),'utf8')));
// First DC that recognises each modifier family.
export const DC_RECOGNITION=Object.freeze({stab:2,baseStats:4,stages:5,burn:6,weather:7,screens:8,helpingHand:9,spread:9,items:10,abilities:11});
export const DC_TIERS=Object.freeze([
 {tier:'none',from:1,to:2,estimate:'qualitative',layer:null},
 {tier:'primitive',from:3,to:4,estimate:'primitive',layer:null},
 {tier:'basic',from:5,to:8,estimate:'role',layer:null},
 {tier:'competent',from:9,to:12,estimate:'posterior',layer:'smoothed'},
 {tier:'advanced',from:13,to:15,estimate:'posterior',layer:'context'},
 {tier:'expert',from:16,to:19,estimate:'posterior',layer:'speed-reconciled'},
 {tier:'elite',from:20,to:20,estimate:'posterior',layer:'speed-reconciled'}
].map(t=>Object.freeze(t)));
export const clampDC=rating=>Math.max(1,Math.min(20,Math.round(Number.isFinite(rating)?rating:10)));
// Observed-damage evidence by DC: none below 9; the latest hit per opponent
// at 9-12 with weight rising .4 to 1; the last 2, 4, 5 hits at 13-15; all
// hits from 16 (the production posterior).
export function dcEvidence(dc){
 if(dc<9)return {window:0,temper:0};
 if(dc<=12)return {window:1,temper:Math.round((.4+.2*(dc-9))*100)/100};
 if(dc<=15)return {window:[2,4,5][dc-13],temper:1};
 return {window:Infinity,temper:1};
}
// widthScale: the tuning preset's damagePrecisionFloor scale (damageWidthScale).
export function dcLadder(rating,{fit=DC_LADDER_FIT,widthScale=1}={}){
 const dc=clampDC(rating),t=DC_TIERS.find(x=>dc>=x.from&&dc<=x.to);
 const modifiers=Object.freeze(Object.fromEntries(Object.entries(DC_RECOGNITION).map(([k,from])=>[k,dc>=from])));
 const width=t.estimate==='qualitative'||dc>=16?0:fit.widths[String(dc)];
 if(!Number.isFinite(width)||width<0||width>=1)throw Error('Missing Damage Calculation width for DC '+dc);
 return Object.freeze({dc,tier:t.tier,estimate:t.estimate,modifiers,prior:Object.freeze({layer:t.layer,speed:dc>=16}),evidence:Object.freeze(dcEvidence(dc)),
  survival:dc>=13,qualitative:t.estimate==='qualitative',width:Math.max(0,Math.min(.9,width*widthScale)),primitiveScale:t.estimate==='primitive'?fit.primitiveScale[String(dc)]:null});
}
