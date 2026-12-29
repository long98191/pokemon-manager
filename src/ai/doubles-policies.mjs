// Single source of truth for doubles AI policy names.
//
// Every policy the battle session, chooser and benchmark CLI accept is listed
// here once, with the settings that used to be repeated as inline name lists.
// Adding a policy means adding one entry; nothing else needs a new name.
//
// Roles:
// - primary:   the current production AI. The game uses it by default and
//              benchmark-only hooks (estimator factories) attach only to it.
// - baseline:  earlier versions and ablations of the attributes AI, kept so
//              benchmarks can compare the primary policy against them.
//              Their modules live in src/ai/baselines/ unless they are
//              options of the primary agent.
// - reference: simple or external opponents (random, greedy, tactical,
//              champteams-static) used as fixed yardsticks.
// - oracle:    benchmark ceilings that see hidden information (true opponent
//              builds). Never a game opponent; only benchmarks should name one.
//
// Fields:
// - agent:     which chooser handles move and switch decisions.
// - preview:   who picks the team at preview.
//              'opponent-aware' | 'own-team' use their own preview RNG stream;
//              'agent' lets the agent choose; 'heuristic' is the simple
//              speed/support preview; 'random' picks at random.
// - tuning:    null, or which resolver reads tuning presets ('alpha5' | 'alpha6').
//              Tuned policies also keep cross-turn history.
// - teamSheet: whether the opponent's open team sheet is attached to the view.
//              'full' attaches the full sheet, true SP spreads included, and
//              marks the view as a full-sheet view (oracle policies only).
// - options:   flags passed to the agent (only for agent 'alpha62'). buildPosterior
//              also makes the session capture damage evidence and keep a
//              per-battle build posterior tracker. damageLadder makes Damage
//              Calculation follow the ladder in doubles-dc-ladder.mjs.
//              predictionOracle makes the session hand the agent the
//              opponent's submitted action for the turn (benchmarks only).
//              oracleBlend (0 to 1) mixes that action into the agent's own
//              prediction at that weight: a partly correct read.
//              predictionReads: each move turn, with the Prediction
//              ladder's readChance, the agent decides again knowing the
//              opponent's first instinct (doubles-session.mjs, Alpha.6.5.5.4).
//              predictionCoverage simulates opponent response pairs until
//              they cover a Prediction-dependent share of the response
//              model, and discounts the beam's quick score on targets likely
//              to Protect or switch (Alpha.6.5.5.1). responseModel names the
//              fitted Pokémon response model ('linear' | 'neural', in
//              doubles-response-model.mjs) that predicts opponent responses
//              instead of the hand-set rules (Alpha.6.5.5.2.1); 'ladder'
//              picks the model by Prediction (doubles-prediction-ladder.mjs,
//              Alpha.6.5.5.3).
//              counterplay (Alpha.6.5.6.1): true lets Tactical Coordination
//              set the counterplay weight (alpha5Config.counterplay); a number
//              fixes it for every rating (benchmark sweeps). Each plan's
//              simulated opponent response pairs are re-weighted toward the
//              ones that hurt that plan most. fixedBeam: every rating
//              simulates this many of its own plans, instead of the beam
//              that Tactical Coordination used to set.
//              planTiers (Alpha.6.5.6.2): Tactical Coordination decides which
//              pairings get the quick score's pair terms and reserved beam
//              slots (doubles-plan-tiers.mjs); without it every rating gets
//              them all. instinctTurns (Alpha.6.5.6.2): true lets Tactical
//              Coordination set the chance of a first-instinct turn
//              (instinctChance in doubles-plan-tiers.mjs), when the trainer
//              plays its best quick-score plan without the turn simulation;
//              a number fixes the chance for every rating (experiments).
//              previewBlunders (Alpha.6.5.7.1): true lets Team Selection
//              set the chance that a trainer brings one of its worst
//              lineups at team preview (blunderChance in preview-blunders.mjs,
//              100% at TS 1 falling to 0 at TS 12); a number fixes the chance
//              for every rating (experiments). The roll comes from the
//              session's own blunder stream.
//              disruption (Alpha.6.5.8): the turn simulator plays Encore and
//              Taunt (a status move after a Taunt fails, an Encore that goes
//              first rewrites the target's move) and priority blockers, as
//              the trainer's Battle Knowledge knows them, and values the
//              turns an Encore locks or a Taunt denies, as far as Tactical
//              Coordination looks ahead (doubles-disruption.mjs).
//              Alpha.6.5.9.1 adds Disable and Cursed Body, 6.5.9.2
//              Imprison, 6.5.9.3 the Torment prediction rule; 'encore-taunt',
//              'disable' and 'imprison' keep the 6.5.8, 6.5.9.1 and 6.5.9.2
//              moves only.
//              fixedDamage (Alpha.6.5.10): Super Fang, Nature's Madness and
//              Ruination take half the target's current HP in every damage
//              estimate and in the turn simulator (doubles-fixed-damage.mjs);
//              without it the calculator scores them as 0 damage.
//              weatherIds (Alpha.6.5.12.1): the turn simulator reads the
//              battle log's 'Snowscape' and its own 'Snow' as the same weather.
//              statusMoves (Alpha.6.5.10.1): sleep, poison and paralysis
//              moves carry their status in the turn simulator, with the game's
//              immunities; a Pokémon put to sleep before it moves loses its
//              action and a sleeping one acts only if it wakes; these moves
//              are never aimed at the partner (doubles-status-moves.mjs).
//              roomSwing (Alpha.6.5.11): our own fresh Trick Room is worth its
//              speed-order swing, as far as Battle Knowledge and Tactical
//              Coordination see it, and no trainer reverses its own room
//              (doubles-trick-room.mjs); without it the room is a flat
//              0.06 x Battle Knowledge skill. roomSwing true (Alpha.6.5.12)
//              also prices the opponent's room, so stopping the setter keeps
//              its value, and a room that is up by its turns left; 'own' is
//              the 6.5.11 set (our fresh room only).
//              regulationRules (Alpha.6.5.13): items, abilities and moves
//              from Regulations M-B to M-D that the calculator lacks (Assault
//              Vest, Transistor, Dragon's Maw, Dragon Energy...), and terrain
//              setters, Grassy Glide's priority, Good as Gold, Commander and
//              First Impression in the turn simulator
//              (doubles-regulation-mechanics.mjs).
//              terrainPriority (Alpha.6.5.13.1): a trainer below Battle
//              Knowledge 9 learns that priority moves fail against a
//              grounded target in Psychic Terrain once it has seen one fail
//              in the battle ('seen'; true would be every rating); the other
//              priority blockers stay at Battle Knowledge 9+
//              (doubles-disruption.mjs).
//              redirection (Alpha.6.5.13.2): in the turn simulator Follow Me
//              and Rage Powder also draw single-target status moves, and
//              Stalwart, Propeller Tail and Snipe Shot ignore them.
//              setupPrice (Alpha.6.5.14): a boost is worth the damage, bulk
//              and move order it gains over the turns its user is expected
//              to last (doubles-setup.mjs), for either side.
//              comboPlans (Alpha.6.5.15): from Tactical Coordination 13 one
//              simulated plan is kept for setup, Tailwind or Trick Room
//              behind Follow Me or Rage Powder (doubles-plan-tiers.mjs).
//              allyPriority (Alpha.6.5.15.1): a priority move aimed at the
//              partner is scored with Psychic Terrain left out, since the
//              terrain stops priority moves from opponents only; @smogon/calc
//              0.12 blocks them whatever the target (doubles-agent.mjs).

export const PRIMARY_DOUBLES_POLICY = 'attributes';

// Damage Calculation cycles: speed and accuracy benchmarks replay states with
// this baseline by default, so their timings and agreement figures compare
// against the point-build estimator rather than the production posterior.
// The oracle is the same agent fed the opponents' true builds: the ceiling for
// what better build inference can change.
// Prediction cycles (Alpha 6.5.5.x) compare against the primary policy and use
// the prediction oracle as the ceiling: the primary agent told the opponent's
// actual action each turn.
export const PREDICTION_BENCHMARK_ORACLE = 'attributes-predict-oracle';
export const DAMAGE_BENCHMARK_BASELINE = 'attributes-build-point';
export const DAMAGE_BENCHMARK_ORACLE = 'attributes-build-oracle';

const alpha62 = (name, role, summary, options = {}, preview = 'opponent-aware') =>
  ({name, role, summary, agent: 'alpha62', preview, tuning: 'alpha6', teamSheet: true, options});

// The 6.5.5.5 primary's options: every Alpha.6.5.6.1 policy builds on them.
const READS = {buildPosterior: true, damageLadder: true, predictionCoverage: true, responseModel: 'ladder', predictionReads: true};

const DEFINITIONS = [
  alpha62('attributes', 'primary',
    'Current attributes AI: alpha 6.2 agent, damage from a posterior over hidden opponent builds, Damage Calculation ladder, opponent-aware preview, coverage-based opponent scenarios, Prediction ladder over response models fitted on replays, reads of the opponent\'s first instinct, Tactical Coordination counterplay check, plan-building tiers and first-instinct turns, one beam size for every rating.',
    {...READS, counterplay: true, fixedBeam: 12, planTiers: true, instinctTurns: true, previewBlunders: true, disruption: true, fixedDamage: true, statusMoves: true, roomSwing: true, weatherIds: true, regulationRules: true, terrainPriority: 'seen', redirection: true, setupPrice: true, comboPlans: true, allyPriority: true}),
  alpha62('attributes-combo-plans', 'baseline',
    'Previous primary (Alpha 6.5.15): under Psychic Terrain a priority move aimed at the partner is scored as doing no damage, so Sucker Punch into the partner ties with Sucker Punch into a foe it cannot hit.',
    {...READS, counterplay: true, fixedBeam: 12, planTiers: true, instinctTurns: true, previewBlunders: true, disruption: true, fixedDamage: true, statusMoves: true, roomSwing: true, weatherIds: true, regulationRules: true, terrainPriority: 'seen', redirection: true, setupPrice: true, comboPlans: true}),
  alpha62('attributes-setup-price', 'baseline',
    'Previous primary (Alpha 6.5.14): no simulated plan is kept for setup, Tailwind or Trick Room behind Follow Me or Rage Powder.',
    {...READS, counterplay: true, fixedBeam: 12, planTiers: true, instinctTurns: true, previewBlunders: true, disruption: true, fixedDamage: true, statusMoves: true, roomSwing: true, weatherIds: true, regulationRules: true, terrainPriority: 'seen', redirection: true, setupPrice: true}),
  alpha62('attributes-redirection', 'baseline',
    'The Alpha 6.5.13.2 primary: a setup move is worth a flat 0.11, whatever it raises and whatever faces it.',
    {...READS, counterplay: true, fixedBeam: 12, planTiers: true, instinctTurns: true, previewBlunders: true, disruption: true, fixedDamage: true, statusMoves: true, roomSwing: true, weatherIds: true, regulationRules: true, terrainPriority: 'seen', redirection: true}),
  alpha62('attributes-terrain-seen', 'baseline',
    'Previous primary (Alpha 6.5.13.1): in the turn simulator Follow Me and Rage Powder draw attacks only, not status moves, and draw Stalwart, Propeller Tail and Snipe Shot attacks too.',
    {...READS, counterplay: true, fixedBeam: 12, planTiers: true, instinctTurns: true, previewBlunders: true, disruption: true, fixedDamage: true, statusMoves: true, roomSwing: true, weatherIds: true, regulationRules: true, terrainPriority: 'seen'}),
  alpha62('attributes-regulation-rules', 'baseline',
    'Previous primary (Alpha 6.5.13): Psychic Terrain\'s block on priority moves known only from Battle Knowledge 9, with Armor Tail, Queenly Majesty and Dazzling.',
    {...READS, counterplay: true, fixedBeam: 12, planTiers: true, instinctTurns: true, previewBlunders: true, disruption: true, fixedDamage: true, statusMoves: true, roomSwing: true, weatherIds: true, regulationRules: true}),
  alpha62('attributes-weather-ids', 'baseline',
    'Previous primary (Alpha 6.5.12.1): no rules for what arrived after Regulation M-A: Assault Vest, Transistor, Dragon\'s Maw and Storm Drain ignored in damage, Dragon Energy always at full power, new species weightless; no terrain setters, Grassy Glide priority, Good as Gold or Commander in the turn simulator.',
    {...READS, counterplay: true, fixedBeam: 12, planTiers: true, instinctTurns: true, previewBlunders: true, disruption: true, fixedDamage: true, statusMoves: true, roomSwing: true, weatherIds: true}),
  alpha62('attributes-opponent-room', 'baseline',
    'Previous primary (Alpha 6.5.12): both sides\' Trick Rooms priced by the speed-order swing; Snowscape under snow from the battle log (\'Snowscape\') counted as starting snow, so it scored as a productive support move.',
    {...READS, counterplay: true, fixedBeam: 12, planTiers: true, instinctTurns: true, previewBlunders: true, disruption: true, fixedDamage: true, statusMoves: true, roomSwing: true}),
  alpha62('attributes-room-setting', 'baseline',
    'Previous primary (Alpha 6.5.11): our own fresh Trick Room priced by the speed-order swing; the opponent\'s room costs nothing, so stopping it is worth only Taunt, Imprison and Disable\'s fixed status value, and ending a room that is up keeps a flat 0.06 x Battle Knowledge skill.',
    {...READS, counterplay: true, fixedBeam: 12, planTiers: true, instinctTurns: true, previewBlunders: true, disruption: true, fixedDamage: true, statusMoves: true, roomSwing: 'own'}),
  alpha62('attributes-status-moves', 'baseline',
    'Previous primary (Alpha 6.5.10.1): sleep, poison and paralysis moves in the turn simulator; our own Trick Room worth a flat 0.06 x Battle Knowledge skill whether or not our side is slower, and using it while our room is up (which ends it) scored as the same bonus.',
    {...READS, counterplay: true, fixedBeam: 12, planTiers: true, instinctTurns: true, previewBlunders: true, disruption: true, fixedDamage: true, statusMoves: true}),
  alpha62('attributes-fixed-damage', 'baseline',
    'Previous primary (Alpha 6.5.10): Super Fang, Nature\'s Madness and Ruination take half the target\'s HP; sleep, poison and paralysis moves other than Will-O-Wisp and Thunder Wave do nothing in the turn simulator, so a plan can aim them at its own partner.',
    {...READS, counterplay: true, fixedBeam: 12, planTiers: true, instinctTurns: true, previewBlunders: true, disruption: true, fixedDamage: true}),
  alpha62('attributes-torment', 'baseline',
    'Previous primary (Alpha 6.5.9.3): the Torment prediction rule; Super Fang, Nature\'s Madness and Ruination scored as 0 damage, so every target of them ties.',
    {...READS, counterplay: true, fixedBeam: 12, planTiers: true, instinctTurns: true, previewBlunders: true, disruption: true}),
  alpha62('attributes-imprison', 'baseline',
    'Previous primary (Alpha 6.5.9.2): Encore, Taunt, Disable, Cursed Body, Imprison and priority blockers in the turn simulator; prediction still expects a Tormented foe to repeat its last move.',
    {...READS, counterplay: true, fixedBeam: 12, planTiers: true, instinctTurns: true, previewBlunders: true, disruption: 'imprison'}),
  alpha62('attributes-disable', 'baseline',
    'Previous primary (Alpha 6.5.9.1): Encore, Taunt, Disable, Cursed Body and priority blockers in the turn simulator; Imprison scored as a generic status move.',
    {...READS, counterplay: true, fixedBeam: 12, planTiers: true, instinctTurns: true, previewBlunders: true, disruption: 'disable'}),
  alpha62('attributes-encore-taunt', 'baseline',
    'Previous primary (Alpha 6.5.8): Encore, Taunt and priority blockers in the turn simulator; Disable scored as a generic status move and Cursed Body ignored.',
    {...READS, counterplay: true, fixedBeam: 12, planTiers: true, instinctTurns: true, previewBlunders: true, disruption: 'encore-taunt'}),
  alpha62('attributes-lineup-blunders', 'baseline',
    'Previous primary (Alpha 6.5.7.1): lineup blunders at team preview; Encore scored as doing nothing and Taunt as a flat bonus, no priority blockers.',
    {...READS, counterplay: true, fixedBeam: 12, planTiers: true, instinctTurns: true, previewBlunders: true}),
  alpha62('attributes-plan-tiers', 'baseline',
    'Previous primary (Alpha 6.5.6.2): Tactical Coordination plan-building tiers and first-instinct turns, no lineup blunders at team preview.',
    {...READS, counterplay: true, fixedBeam: 12, planTiers: true, instinctTurns: true}),
  alpha62('attributes-instinct-50', 'baseline',
    'Experiment: the 6.5.6.1 primary playing its best quick-score plan without the turn simulation on half of its move turns. Benchmarks only.',
    {...READS, counterplay: true, fixedBeam: 12, instinctTurns: 0.5}),
  alpha62('attributes-instinct-100', 'baseline',
    'Experiment: the 6.5.6.1 primary always playing its best quick-score plan without the turn simulation. Benchmarks only.',
    {...READS, counterplay: true, fixedBeam: 12, instinctTurns: 1}),
  alpha62('attributes-counterplay', 'baseline',
    'Previous primary (Alpha 6.5.6.1): Tactical Coordination counterplay check, one beam size, every pairing at every rating.',
    {...READS, counterplay: true, fixedBeam: 12}),
  alpha62('attributes-beam-coordination', 'baseline',
    'Previous primary (Alpha 6.5.5.5): Tactical Coordination sets how many plans are simulated (the beam), no counterplay check.',
    READS),
  alpha62('attributes-beam-12', 'baseline',
    'Experiment: the 6.5.5.5 primary simulating 12 plans at every rating. Benchmarks only.',
    {...READS, fixedBeam: 12}),
  alpha62('attributes-counterplay-05', 'baseline',
    'Experiment: the 6.5.5.5 primary with a fixed counterplay weight of 0.5 at every rating. Benchmarks only.',
    {...READS, counterplay: 0.5}),
  alpha62('attributes-counterplay-1', 'baseline',
    'Experiment: the 6.5.5.5 primary with a fixed counterplay weight of 1 at every rating. Benchmarks only.',
    {...READS, counterplay: 1}),
  alpha62('attributes-counterplay-2', 'baseline',
    'Experiment: the 6.5.5.5 primary with a fixed counterplay weight of 2 at every rating. Benchmarks only.',
    {...READS, counterplay: 2}),
  alpha62('attributes-counterplay-4', 'baseline',
    'Experiment: the 6.5.5.5 primary with a fixed counterplay weight of 4 at every rating. Benchmarks only.',
    {...READS, counterplay: 4}),
  alpha62('attributes-ladder-prediction', 'baseline',
    'Previous primary (Alpha 6.5.5.3): the Prediction ladder without reads.',
    {buildPosterior: true, damageLadder: true, predictionCoverage: true, responseModel: 'ladder'}),
  alpha62('attributes-fitted-prediction', 'baseline',
    'Previous primary (Alpha 6.5.5.2.1): the full fitted response model at every Prediction, a count cap on responses.',
    {buildPosterior: true, damageLadder: true, predictionCoverage: true, responseModel: 'linear'}),
  alpha62('attributes-rules-prediction', 'baseline',
    'Previous primary (Alpha 6.5.5.1): coverage-based opponent scenarios with hand-set opponent response rules.',
    {buildPosterior: true, damageLadder: true, predictionCoverage: true}),
  alpha62('attributes-fixed-scenarios', 'baseline',
    'Previous primary (Alpha 6.5.5.0): fixed split of the scenario budget between opponent responses and Speed hypotheses, top-pair bonus, prediction-blind beam.',
    {buildPosterior: true, damageLadder: true}),
  alpha62('attributes-build-point', 'baseline',
    'Previous primary: corrected damage estimator with a single point build per opponent.'),
  {...alpha62('attributes-build-oracle', 'oracle',
    'Ceiling for build inference: the point-build AI given every opponent\'s full team sheet, true SP spreads included. Benchmarks only.'),
    teamSheet: 'full'},
  alpha62(PREDICTION_BENCHMARK_ORACLE, 'oracle',
    'Ceiling for opponent prediction: the primary AI told the opponent\'s submitted action every turn. Needs a non-oracle opponent. Benchmarks only.',
    {buildPosterior: true, damageLadder: true, predictionCoverage: true, predictionOracle: true}),
  alpha62('attributes-predict-blend-10', 'oracle',
    'Experiment: the primary AI with a partly correct read, the submitted action at 0.1 weight and the Prediction ladder at the rest. Benchmarks only.',
    {buildPosterior: true, damageLadder: true, predictionCoverage: true, responseModel: 'ladder', predictionOracle: true, oracleBlend: 0.1}),
  alpha62('attributes-predict-blend-25', 'oracle',
    'Experiment: the primary AI with a partly correct read, the submitted action at 0.25 weight and the Prediction ladder at the rest. Benchmarks only.',
    {buildPosterior: true, damageLadder: true, predictionCoverage: true, responseModel: 'ladder', predictionOracle: true, oracleBlend: 0.25}),
  alpha62('attributes-predict-blend-50', 'oracle',
    'Experiment: the primary AI with a partly correct read, the submitted action at 0.5 weight and the Prediction ladder at the rest. Benchmarks only.',
    {buildPosterior: true, damageLadder: true, predictionCoverage: true, responseModel: 'ladder', predictionOracle: true, oracleBlend: 0.5}),
  alpha62('attributes-damage-legacy', 'baseline',
    'Primary AI with the legacy (uncorrected) damage estimator.',
    {legacyDamage: true}),
  alpha62('attributes-speed-legacy', 'baseline',
    'Legacy damage estimator and the legacy speed-order estimator.',
    {legacyDamage: true, legacySpeed: true}),
  alpha62('attributes-speed-v42', 'baseline',
    'Legacy damage estimator with the v4.2 speed-action model.',
    {legacyDamage: true, speedV42: true}),
  alpha62('attributes-speed-v43', 'baseline',
    'Legacy damage estimator with the v4.3 speed-action model.',
    {legacyDamage: true, speedV43: true}),
  alpha62('attributes-v44-execution', 'baseline',
    'Legacy damage estimator with v4.4 execution-only calibration.',
    {legacyDamage: true, calibration: 'execution'}),
  alpha62('attributes-v44-beam', 'baseline',
    'Legacy damage estimator with v4.4 beam-only calibration.',
    {legacyDamage: true, calibration: 'beam'}),
  alpha62('attributes-own-only', 'baseline',
    'Own-team-only preview; battle turns use the legacy damage estimator.',
    {legacyDamage: true}, 'own-team'),
  alpha62('attributes-preview-legacy', 'baseline',
    'The agent\'s original preview; battle turns use the legacy damage estimator.',
    {legacyDamage: true}, 'agent'),
  {name: 'attributes-v61', role: 'baseline', summary: 'Alpha 6.1 attributes agent.',
    agent: 'alpha6', preview: 'agent', tuning: 'alpha6', teamSheet: true, options: {}},
  {name: 'attributes-v5', role: 'baseline', summary: 'Alpha 5 attributes agent, without team sheets.',
    agent: 'alpha5', preview: 'agent', tuning: 'alpha5', teamSheet: false, options: {}},
  {name: 'attributes-v4', role: 'baseline', summary: 'Alpha 4 attributes agent, untuned.',
    agent: 'alpha4', preview: 'agent', tuning: null, teamSheet: true, options: {}},
  {name: 'champteams-static', role: 'reference', summary: 'Port of the ChampTeams static evaluator.',
    agent: 'champteams', preview: 'heuristic', tuning: null, teamSheet: true, options: {}},
  {name: 'tactical', role: 'reference', summary: 'One-ply damage scoring with ally coordination.',
    agent: 'tactical', preview: 'heuristic', tuning: null, teamSheet: true, options: {}},
  {name: 'greedy', role: 'reference', summary: 'One-ply damage scoring without coordination.',
    agent: 'greedy', preview: 'heuristic', tuning: null, teamSheet: true, options: {}},
  {name: 'random', role: 'reference', summary: 'Uniformly random legal choices.',
    agent: 'random', preview: 'random', tuning: null, teamSheet: true, options: {}},
];

const freezeDeep = p => Object.freeze({...p, options: Object.freeze({...p.options})});
const REGISTRY = new Map(DEFINITIONS.map(p => [p.name, freezeDeep(p)]));

export const DOUBLES_POLICIES = Object.freeze([...REGISTRY.keys()]);
export const DOUBLES_BASELINE_POLICIES = Object.freeze(DEFINITIONS.filter(p => p.role === 'baseline').map(p => p.name));
export const DOUBLES_ORACLE_POLICIES = Object.freeze(DEFINITIONS.filter(p => p.role === 'oracle').map(p => p.name));

export function isDoublesPolicy(name) {
  return REGISTRY.has(name);
}

export function doublesPolicy(name) {
  const policy = REGISTRY.get(name);
  if (!policy) throw Error('Unknown doubles AI policy: ' + name);
  return policy;
}

// Tuned policies also track cross-turn history (observeProgress).
export const tracksHistory = policy => policy.tuning !== null;

// Opponent-aware and own-team previews draw from a separate preview RNG
// stream so preview experiments do not shift later battle randomness.
export const usesPreviewRng = policy => policy.preview === 'opponent-aware' || policy.preview === 'own-team';

// Benchmark estimator factories replace the damage estimator of the primary
// policy and of the Damage Calculation benchmark baseline, nothing else.
export const acceptsBenchmarkEstimator = policy => policy.role === 'primary' || policy.name === DAMAGE_BENCHMARK_BASELINE;
