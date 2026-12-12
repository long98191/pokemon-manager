// Damage Calculation ladder (Alpha.6.5.4.4) for the primary policy, with
// mechanics recognition from Battle Knowledge (Alpha.6.5.4.4.1).
//
// DC decides how a trainer computes damage, what they assume about hidden
// investment, how unsure they are, and how much observed damage they learn
// from:
//   1-2   none        no damage numbers: attacks rank by power class, type
//                     effectiveness and (DC 2) STAB; no KOs, no incoming damage
//   3-4   primitive   base power x type x STAB, then (DC 4) base-stat ratio
//   5-8   basic       level-50 calc, own real stats, opponent role build;
//                     adds stat stages (5) and burn (6)
//   9-12  competent   species ladder prior; latest hit, tempered
//   13-15 advanced    prior conditioned on sheet and team; last 2, 4, 5 hits
//   16-20 expert      full posterior reconciled with Speed evidence, exact,
//                     and the chance of a critical hit (doubles-crit.mjs)
// Battle Knowledge decides which battle mechanics the estimate and the turn
// simulation know about: weather and terrain (7), screens (8), Helping Hand
// and spread reduction (9), items (10), abilities (11), and survival effects
// (Sash, Sturdy, berries) (13).
// Every DC below 16 sees each damage roll widened by a uniform ±width, fitted
// against the exact calculator per DC and Battle Knowledge band
// (scripts/fit-dc-ladder.mjs, data/dc-ladder). DC 16-20 are exact once
// Battle Knowledge knows every mechanic (11+), and otherwise take the DC 16
// width for their band.
import {readFileSync} from 'node:fs';
export const DC_LADDER_REVISION='dc-ladder-3';
export const DC_LADDER_FIT=Object.freeze(JSON.parse(readFileSync(new URL('../../data/dc-ladder/spreads.json',import.meta.url),'utf8')));
// First DC that computes with each formula input.
export const DC_RECOGNITION=Object.freeze({stab:2,baseStats:4,stages:5,burn:6});
// First Battle Knowledge that knows each mechanic.
export const BK_RECOGNITION=Object.freeze({weather:7,screens:8,helpingHand:9,spread:9,items:10,abilities:11,survival:13});
// First DC that counts critical hits (Alpha.6.5.4.4.2). The other corrected
// policies use the same threshold on their profile's Damage Calculation.
export const CRIT_DC=16;
// Width bands: the mechanics the damage estimate knows change the fitted width.
export const BK_WIDTH_BANDS=Object.freeze([0,7,8,9,10,11]);
export const bkWidthBand=bk=>BK_WIDTH_BANDS.findLast(x=>x<=bk);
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
// bk: the trainer's Battle Knowledge (battleKnowledgeRating); widthScale: the
// tuning preset's damagePrecisionFloor scale (damageWidthScale).
export function dcLadder(rating,{bk=20,fit=DC_LADDER_FIT,widthScale=1}={}){
 const dc=clampDC(rating),knowledge=clampDC(bk),t=DC_TIERS.find(x=>dc>=x.from&&dc<=x.to),band=bkWidthBand(knowledge);
 const modifiers=Object.freeze({...Object.fromEntries(Object.entries(DC_RECOGNITION).map(([k,from])=>[k,dc>=from])),...Object.fromEntries(Object.entries(BK_RECOGNITION).filter(([k])=>k!=='survival').map(([k,from])=>[k,knowledge>=from]))});
 // DC 16-20 compute exactly; they are widened only for mechanics their Battle
 // Knowledge misses (the DC 16 fit for that band).
 const width=t.estimate==='qualitative'||(dc>=16&&band===BK_WIDTH_BANDS.at(-1))?0:fit.widths[String(Math.min(dc,16))]?.[String(band)];
 if(!Number.isFinite(width)||width<0||width>=1)throw Error('Missing Damage Calculation width for DC '+dc+' at Battle Knowledge band '+band);
 return Object.freeze({dc,bk:knowledge,band,tier:t.tier,estimate:t.estimate,modifiers,prior:Object.freeze({layer:t.layer,speed:dc>=16}),evidence:Object.freeze(dcEvidence(dc)),
  survival:knowledge>=BK_RECOGNITION.survival,crit:dc>=CRIT_DC,qualitative:t.estimate==='qualitative',width:Math.max(0,Math.min(.9,width*widthScale)),primitiveScale:t.estimate==='primitive'?fit.primitiveScale[String(dc)]:null});
}
