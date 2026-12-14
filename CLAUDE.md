# Notes for Claude

## Benchmarks in Damage Calculation cycles (Alpha 6.5.4.x)

- Speed and accuracy benchmarks use `attributes-build-point` as the default baseline (`DAMAGE_BENCHMARK_BASELINE` in `src/ai/doubles-policies.mjs`), for capture games and frozen-state replays alike. Don't compare against `attributes` as the baseline: it runs the build posterior, which needs a per-battle tracker.
- Include the oracle (`attributes-build-oracle`, `DAMAGE_BENCHMARK_ORACLE`) as the ceiling: the same agent with the opponents' true builds. Use `scripts/damage-benchmark-oracle.mjs` for the baseline option and oracle replay in new benchmarks.
- Policy names live only in `src/ai/doubles-policies.mjs`; `test/doubles-policies.test.mjs` pins them.

## Benchmarks in Prediction cycles (Alpha 6.5.5.x)

- Score opponent prediction against a fixed control opponent, not a mirror: `benchmark:evaluator-diagnostics --control-policy attributes --prediction 1,12,20` scores only the test player, so every rating is graded on the same opponent behaviour. Win-rate ladders use `benchmark:attributes --attribute prediction` (control at 12, other attributes at 12).
- Compare against the previous primary as the control opponent: `attributes-ladder-prediction` (6.5.5.3: Prediction ladder, no reads), `--control-policy attributes-ladder-prediction`. `attributes-fitted-prediction` (6.5.5.2.1), `attributes-rules-prediction` (6.5.5.1) and `attributes-fixed-scenarios` (6.5.5.0) are the ones before.
- Reads (6.5.5.4): with the ladder's `readChance`, a trainer decides again knowing the opponent's first instinct (`src/battle/doubles-session.mjs`). The win-rate ladder has both sides reading; diagnostics against `attributes-ladder-prediction` show the effect against a trainer that never reads. Report game time with any change to reads: tournaments run hundreds of games per round.
- The ceiling is the prediction oracle (`attributes-predict-oracle`, `PREDICTION_BENCHMARK_ORACLE`): the primary agent told the opponent's submitted action each turn. It needs a non-oracle opponent; two oracles are refused.

## Benchmarks in Tactical Coordination cycles (Alpha 6.5.6.x)

- Score Tactical Coordination against the previous primary as a fixed control: `benchmark:evaluator-diagnostics --policies attributes --control-policy attributes-counterplay --tc 1,12,20` (6.5.6.1: counterplay check, every pairing at every rating). `attributes-beam-coordination` (6.5.5.5: TC sets the beam, no counterplay check) is the one before. `--tc` sets only the test player's rating; the control stays at TC 12. Win-rate ladders use `benchmark:attributes --attribute tacticalCoordination`.
- The counterplay check (6.5.6.1, `counterplayWeights` in `src/ai/doubles-alpha62-agent.mjs`) tilts each plan's scenario weights towards the opponent responses that hurt the plan. Its strength is `counterplayWeight × (TC − 1)/19` (`src/ai/doubles-tuning.mjs`). The weight was picked by a sweep of fixed values: `attributes-counterplay-05`, `-1`, `-2` and `-4`, all at TC 12 against the control. Beam size has its own baseline, `attributes-beam-12`.
- The primary simulates the same 12 plans at every rating (`fixedBeam`), so at TC 1 `attributes-counterplay` plays exactly like `attributes-beam-coordination`.
- Plan-building tiers (6.5.6.2, `src/ai/doubles-plan-tiers.mjs`, policy option `planTiers`): TC decides which pairings get the quick score's pair terms (focus fire, Helping Hand, Protect against the partner's spread move) and reserved beam slots (Protect, switch, double-target, Fake Out and other support, speed control and setup). A pairing a trainer does not think of reaches the beam only on its quick score. The tiers alone left the win-rate ladder flat.
- First-instinct turns (6.5.6.2, `instinctTurns`): each move turn, with `instinctChance` (20% at TC 1, falling to 0 at TC 20), the trainer plays its best quick-score plan without the turn simulation. The roll comes from its own stream in `src/battle/doubles-session.mjs` and a read reuses it, so turns without one play exactly as before. `attributes-instinct-50` and `-100` measure the lever at a fixed chance. At TC 20 the primary plays exactly like `attributes-counterplay`; seeded-game tests pin this and the TC 1 identity above. Report game time with any change to the chance: instinct turns simulate one plan instead of 12.
- Forecast diagnostics (KO rates, damage, prediction) use the response model's weights, not the tilted ones, so they stay comparable across ratings. A forecast scenario's `weight` is the model weight and `counterplayWeight` the tilted one; in the selector's own diagnostics samples, `weight` is the weight the score used (tilted) and `modelWeight` the model's.
- The `dodges` block in a diagnostics summary counts the test player's single-target attacks whose target Protected or switched (`dodgedShare`) and the share of double-targets (`doubledShare`). A good counterplay check lowers `dodgedShare` and the KO forecast on Pokémon that Protected (`koByOpponentAction.protect`).

## Team Selection benchmarks

- `benchmark:attributes` cannot measure Team Selection: both sides get the same fixed preview. Use `benchmark:team-selection` (each rating against TS 12, both sides pick their own team, other attributes 12). It plays single games on random pairs of Regulation M-A replica teams (`data/competitive/reg-ma/replica-teams.json`, the 890 that import unchanged), as Long asked for this ladder. `--stop-ci` works as in `benchmark:attributes`, checked after each round of `--blocks-per-round` blocks.
- In the primary policy TS only sets the opponent-aware preview's blend with a basic power/bulk score and its softmax temperature; `previewCap` is used only by older agents' own preview.
- Lineup blunders (Alpha.6.5.7.1, `src/ai/preview-blunders.mjs`, policy option `previewBlunders`): below TS 12, with `blunderChance` (100% at TS 1 falling to 0 at TS 12), the trainer brings one of the 15 worst lineups by the TS 20 ranking. The roll comes from its own stream, so games without a blunder pick exactly as before, and from TS 12 up the primary plays exactly like `attributes-plan-tiers` (the 6.5.6.2 primary): ladder cells at TS 12+ need not be replayed after a change below TS 12.
- Game workers' heaps grow until garbage collection: on a 16 GB machine run game benchmarks with `NODE_OPTIONS=--max-old-space-size=1200`.

## Pokémon response model (Alpha 6.5.5.2)

- The response model predicts what an opposing Pokémon does from name-free features (`src/ai/doubles-response-features.mjs`: move function, damage and KO estimates, speed order, history, HP). No species, move or player names are features, so it carries over to new regulations.
- Pipeline: `npm run replays:download -- list|fetch <format> <dir>` (non-bot open-sheet games, account names stripped), then `npm run replays:decisions -- <ots.jsonl> <out.jsonl> --rules`, then `npm run fit:response-model -- --train … --test … --partial 1`.
- Train on earlier regulations and test on one the model has not seen (M-A to M-C, then M-D). Turns where a Pokémon fainted or flinched before acting are partial labels; score fully observed decisions and the all-observed loss.
- The primary `attributes` policy predicts opponents with the fitted models (`src/ai/doubles-response-model.mjs`); the hand-set rules only split a move's probability between its targets. Prediction picks the model through the Prediction ladder (`responseModel: 'ladder'`, `src/ai/doubles-prediction-ladder.mjs`), whose tier models come from `fit:response-model --tiers`. Refit the tiers whenever the main model is refit.
- Bump `RESPONSE_FEATURE_REVISION` whenever features change: decision files from another revision are not comparable. Don't commit replay logs or decision files.

## Benchmark speed

- Game-playing benchmarks run on worker threads (`scripts/parallel-games.mjs`, on the pool in `src/parallel/pool.mjs`), by default half the logical cores and at least 4; results do not depend on the worker count. The game's tournament rounds use the same pool (`src/battle/battle-pool.mjs`, `POKEMON_BATTLE_WORKERS`). `benchmark:attributes`, `benchmark:preview-competition` and `benchmark:evaluator-diagnostics` support it so far.
- A new benchmark that plays games should export `createJobRunner(setup)`, guard its main code with `isEntryModule(import.meta.url)` and hand its job list to `runJobs` (example: `scripts/benchmark-evaluator-diagnostics.mjs`). Keep jobs plain data and seed each game from its job, so any worker can play it.
- When reporting game time, give the worker count and the machine: games are memory-bound, so more workers than physical cores is slower. A 16-thread i5-13400F ran 120 games in 364 s with 1 worker, 179 s with 8 and 234 s with 16.
- Win-rate ladders can stop early: `benchmark:attributes --stop-ci <half-width>` stops after the first whole seed round where every rated cell's 95% interval is at most that wide (`--seeds-per-pair` is then the cap). Say in the changelog when a ladder stopped early, with the target and seeds played.

## Competitive circuit (`src/circuit/`)

- Design: the "In-game competitive circuit design" doc (https://claude.ai/artifact/31ZzKvrahVxEUgaBUHNLJ9) and "Fast Swiss tournament format" (https://claude.ai/artifact/B3XUjNpWemA343eG5FGMQX). Circuit numbers (regions, field sizes, CP tables, finish limits, travel cap, Worlds spots) live only in `DEFAULT_CIRCUIT` in `src/circuit/config.mjs`; `test/circuit-formats.test.mjs` pins the ones Long decided.
- Event state is plain data for saves, and every random choice is seeded from the event seed, round and table, so an event replays identically on any worker. Drive an event with `nextMatches` / `reportMatch` (`src/circuit/tournament.mjs`): report every match of a round or bracket wave before asking for more, because a bracket picks a match's best-of from how many players are left when it hands the match out.
- Rounds follow the Swiss doc's table, not its one-line rule: above 256 players Day 1 is ceil(log2 N) - 1 rounds (at most 10).
- The player pool (`src/circuit/world.mjs`) stores each player's talent and per-attribute draws (`aptitude`); `battling` must always be their rounding by `skillRating`, so change skill through those, as `advanceWorld` does. Residence sets the region and the Japan lock; nationality only the name. Name tables are in `data/circuit/names.json`: never take names from replay data (Showdown usernames). Long decided that a generated name matching a real player is kept, so no blocklist.
