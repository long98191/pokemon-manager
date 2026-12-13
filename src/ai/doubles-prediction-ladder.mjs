// Prediction ladder (Alpha.6.5.5.3) for the primary policy.
//
// Prediction decides what a trainer reads about each opposing Pokémon, through
// which fitted response model predicts it (doubles-response-model.mjs). Each
// tier's model was fitted on open-sheet replays (Reg M-A to M-C) with only the
// evidence that tier knows (scripts/fit-response-model.mjs --tiers):
//   1-2   novice   expects an attack, chosen by what it would do; never
//                  expects Protect, support moves or a switch
//   3-4   habits   how often players use each kind of move, not when
//   5-8   threats  + what each move would do and who is in danger
//   9-12  turn     + turn and history: Protect streaks, Fake Out only on the
//                  first turn, Tailwind already up
//   13-15 full     + speed order, HP and boosts
//   16-20 expert   the neural model: how the factors combine
// Within the ladder, Prediction also sets how much of each Pokémon's response
// probability the trainer considers (share, .75 at P1 to .97 at P20, at most
// 8 responses), and, as before, how much of the joint response probability
// the turn simulator covers (coverageFloor to coverageCeiling).
// readChance: the chance per move turn of a read (PREDICTION_READS).
// The features read the trainer's own damage estimate, so Damage Calculation
// and Battle Knowledge also limit how well threats are read.
export const PREDICTION_LADDER_REVISION='prediction-ladder-1';
export const PREDICTION_TIERS=Object.freeze([
 {tier:'novice',from:1,to:2,model:'attacks'},
 {tier:'habits',from:3,to:4,model:'habits'},
 {tier:'threats',from:5,to:8,model:'threats'},
 {tier:'turn',from:9,to:12,model:'turn'},
 {tier:'full',from:13,to:15,model:'full'},
 {tier:'expert',from:16,to:20,model:'neural'},
].map(t=>Object.freeze(t)));
export const PREDICTION_SHARE=Object.freeze({from:.75,to:.97,maxResponses:8});
// Reads (Alpha.6.5.5.4): each move turn a trainer may sense the opposing
// trainer's first instinct, the choice it makes before any read of its own.
// The chance rises by the same step at every rating, from 0 at P1 to `max`
// at P20, so each point of Prediction counts.
export const PREDICTION_READS=Object.freeze({max:.25});
export const clampPrediction=rating=>Math.max(1,Math.min(20,Math.round(Number.isFinite(rating)?rating:10)));
export function predictionLadder(rating){
 const p=clampPrediction(rating),t=PREDICTION_TIERS.find(x=>p>=x.from&&p<=x.to);
 return {...t,rating:p,share:Math.round((PREDICTION_SHARE.from+(PREDICTION_SHARE.to-PREDICTION_SHARE.from)*(p-1)/19)*1e4)/1e4,maxResponses:PREDICTION_SHARE.maxResponses,readChance:Math.round(PREDICTION_READS.max*(p-1)/19*1e4)/1e4};
}
