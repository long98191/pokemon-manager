// Fitted Pokémon response model (Alpha.6.5.5.2.1): turns the name-free
// response features of an opposing Pokémon's options into probabilities.
//
// Models live in data/response-model and are produced by
// scripts/fit-response-model.mjs from open-sheet replays (Reg M-A to M-C):
//   linear  conditional logit, one weight per feature
//   neural  the same plus one hidden layer of 32 tanh units
// Both were fitted with partial labels (fainted or flinched turns), so their
// Protect and switch rates are the real ones, not the rates on fully observed
// turns. prediction-tiers.json adds the Prediction ladder's linear tiers
// (attacks, habits, threats, turn, full), each fitted on fewer feature groups.
import {readFileSync} from 'node:fs';
import {RESPONSE_FEATURES,RESPONSE_FEATURE_REVISION} from './doubles-response-features.mjs';

const read=name=>JSON.parse(readFileSync(new URL('../../data/response-model/'+name,import.meta.url),'utf8'));
function check(name,model){
 if(model.revision!==RESPONSE_FEATURE_REVISION)throw new Error(`${name} response model has feature revision ${model.revision}, expected ${RESPONSE_FEATURE_REVISION}`);
 if(model.features.join()!==RESPONSE_FEATURES.join())throw new Error(`${name} response model lists different features`);
 return Object.freeze(model);
}
const tiers=read('prediction-tiers.json');
export const RESPONSE_MODELS=Object.freeze({
 linear:check('linear',read('response-model.json')),
 neural:check('neural',read('response-model-mlp.json')),
 ...Object.fromEntries(tiers.tiers.filter(t=>t.weights).map(t=>[t.tier,check(t.tier,{revision:tiers.revision,features:tiers.features,weights:t.weights,trainedOn:tiers.trainedOn,test:t.test})])),
});
export const RESPONSE_MODEL_NAMES=Object.freeze(Object.keys(RESPONSE_MODELS));

// Utility of one option's feature vector x under a model.
export function optionUtility(x,model){
 if(model.W){const H=model.hidden,F=x.length;let u=0;
  for(let k=0;k<F;k++)if(x[k])u+=model.linear[k]*x[k];
  for(let h=0;h<H;h++){let z=model.b[h];for(let k=0;k<F;k++)if(x[k])z+=model.W[h*F+k]*x[k];u+=model.a[h]*Math.tanh(z);}
  return u;}
 let u=0;for(let k=0;k<x.length;k++)if(x[k])u+=model.weights[k]*x[k];return u;
}
// Softmax over options. `offsets` adds log-availability per option (an unseen
// reserve that may not have been brought, a guessed move).
export function fittedResponseProbabilities(options,{model='linear',offsets=null}={}){
 if(!options.length)return [];
 const m=typeof model==='string'?RESPONSE_MODELS[model]:model;
 if(!m)throw new Error('unknown response model: '+model);
 const u=options.map((o,j)=>optionUtility(o.x,m)+(offsets?.[j]||0)),top=Math.max(...u),e=u.map(v=>Math.exp(v-top)),t=e.reduce((a,b)=>a+b,0);
 return e.map(v=>v/t);
}
