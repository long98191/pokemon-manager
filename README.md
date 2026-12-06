# Pokémon Manager — Kanto Circuit v0.1.1

An unofficial, single-player competitive career simulator. Build a team, play matches or delegate them, qualify for higher tournaments and continue season after season. No Pokémon artwork or proprietary assets are bundled.

## v0.1.1 legality hotfix

Torkoal now uses Body Press rather than Yawn in the Sun and Trick room presets. Gen 9 OU bans Yawn under Sleep Moves Clause. Career creation reports all invalid starter archetypes together, without changing the current career or disabling the validator. Existing saves are not rewritten; this fix targets new career creation.

## Quick start: no installation

Open `preview.html` in a regular desktop browser (download it first). It uses a clearly labeled **simplified preview engine**, not Showdown. This is for trying the management loop. It has approximate damage and switching, basic healing/setup, and intentionally omits most effects, items, abilities, PP and weather. Demo results are not representative of actual Pokémon battles. Browser autosave requires local storage; the latest 60 match replays are retained on disk to limit storage use. For durable saves and full replay history, use the Node version.

## Real Pokémon Showdown mode

Install Node.js 20+ (22 LTS recommended). Open a terminal in this folder and run:

```sh
npm install
npm run test:showdown
npm start
```

Open `http://127.0.0.1:4173` in a browser. The server runs locally and needs no public Showdown account or internet connection after installation. The pinned dependency is `@pkmn/sim` 0.11.0. Integration tests check legality of all eight presets independently, real career creation, explicit Yawn rejection, AI vs AI, and manual actions. The dependency could not be installed in the development environment (DNS/network restriction), so these real-engine tests were **not executed** there; treat this as an integration-ready prototype, not a verified release. If the legality test fails, update the affected set in `src/data.mjs` for the pinned format rather than bypassing the validator.

To use the local Node version without dependencies:

```sh
npm run demo
```

Open the same local URL. On Windows, macOS or Linux, stop the server with Ctrl+C. To choose another port, set the `PORT` environment variable.

## Play

1. Create a trainer. Start with Balance or load one of eight presets in Team. Edit/paste a six-Pokémon Showdown export, then Validate & save. Demo mode supports the provided species and moves only; Showdown mode calls the real team validator. Teams lock at registration.
2. Enter the next local event from Home. Every local tournament has 16 entrants, selected from a persistent population of 32 AI trainers plus you. Six locals feed into a 24-trainer Regional and a 16-trainer Championship.
3. In Competition, leave **Play my matches** enabled to make decisions manually. Click Simulate round or Finish tournament; AI-only matches are simulated automatically. Uncheck the option to delegate your own matches too.
4. Inspect Rankings and History. Points are awarded by placement; Elo is updated after every match. Top 24 in points qualify for the Regional; top 16 after the Regional qualify for the Championship (Elo breaks CP ties). Swiss uses four rounds at locals/Championship and five at the Regional, with top-eight single-elimination playoffs. Greedy score pairing avoids repeat opponents where possible. A higher original seed advances on a knockout draw; odd fields receive a bye. Best-of-one throughout.
5. At the end of the season, start the next year. Elo, trainer histories and titles persist, points reset, and AI trainers occasionally switch archetypes or improve skill. The circuit rules are fictional.

## Save files

The Node server autosaves to `saves/demo.json` or `saves/showdown.json`, atomically after each completed match, round/event transition, team edit and new season. Restarting loads that career automatically. Copy the file to back up a career while the server is stopped. New career replaces the current save. A battle interrupted before completion restarts from its seed; mid-battle manual decisions are not saved. Preview and Showdown careers are intentionally separate. The standalone HTML uses browser local storage; it is not a portable save file.

## Development

```sh
npm test                 # no third-party dependency required
npm run test:showdown    # requires npm install
node build-preview.mjs   # rebuild the standalone preview
```

- `src/career.mjs`: calendar, qualification, Swiss, top cut, Elo, history and season transitions.
- `src/controller.mjs`: battle orchestration, manual choices, save checkpoints.
- `src/showdown.mjs`: real Gen 9 OU adapter using player-side battle streams, legal choices, validation and a seeded heuristic AI. The AI reads only side-visible battle messages, not omniscient opponent sets.
- `src/demo-engine.mjs`: dependency-free simplified engine, never substituted silently for Showdown.
- `src/data.mjs`: 24 starter sets and eight archetypes.
- `server.mjs`: local-only HTTP API and JSON saves.
- `public/`: responsive browser interface.
- `test/`: unit and integration tests.

## Verification and limits

Seven automated tests passed in Node 22, including two legality-hotfix regressions and the original five tests: eight demo presets, season/tournament invariants, deterministic demo results, manual choices and save restoration, and ten complete simulated seasons (80 events, 3,400 matches). A Chromium smoke test using the embedded preview HTML passed career creation, preset editing, manual match decisions, tournament simulation and replay viewing. Direct file/localhost navigation was blocked by the environment's browser policy; the smoke test injected the HTML, so browser storage persistence was not verified there. Node save/reload is covered at the controller checkpoint level.

This MVP uses native JavaScript ES modules and a native Node HTTP server, rather than React/TypeScript/Electron, to keep setup minimal. It uses JSON saves rather than SQLite. Battles are processed sequentially; worker pools, advanced AI lookahead/damage calculations, sophisticated dynamic teambuilding, spectator animations, asset integration and online services are deferred. AI levels are heuristic/randomness differences, not calibrated competitive skill. Real Showdown battle execution, all preset legality, and real-engine performance require local verification via the included integration tests.

## Upstream references

- https://github.com/pkmn/ps/tree/main/sim
- https://github.com/smogon/pokemon-showdown/blob/master/sim/SIMULATOR.md
- https://github.com/smogon/pokemon-showdown/blob/master/sim/SIM-PROTOCOL.md

`@pkmn/sim` is MIT-licensed. Pokémon names and related intellectual property belong to their respective owners; this fan prototype is not affiliated with Nintendo, Game Freak, The Pokémon Company or Pokémon Showdown. Review rights and third-party licenses before public distribution or monetization.

## v0.2.0-alpha.1 (develop)

This infrastructure alpha retains the Gen 9 OU singles rules, original AI policy, existing tournament structure and save schema. Old saves default to Gen 9 OU. Run `npm test` for offline career and battle-state fixtures, then `npm run test:showdown` with dependencies installed for real simulator coverage. Opponent bench HP is last observed, not privileged live HP. The conservative protocol tracker does not implement every exceptional form/identity or field interaction yet. The standalone demo still uses simplified mechanics. Full graphical builder, polished commentary and advanced AI are future milestones.

## v0.2.0-alpha.2 — Team workshop

In authentic Showdown mode, open Team. Select or create a saved team, choose a slot, search species/forms and customize sets. Save draft persists incomplete or illegal teams without changing the registered roster. Validate reports Showdown errors. Register saved team validates and selects the saved roster for the next tournament. Registration is locked during tournaments; saved drafts can be edited between rounds. Catalog filtering is advisory; full team validation remains authoritative for bans, learnset combinations and special forms. Existing saves acquire a library from their registered roster. The standalone preview retains its old text editor and simplified mechanics. No new npm dependencies.

## v0.2.0-alpha.3 — Battle center

The Showdown Team workshop now offers searchable dropdowns (type to filter, arrow keys and Enter to select, Escape to close), explicit species eligibility, EV sliders with a shared 510-point cap, nature modifiers and a two-by-two move layout. Full set legality still requires validation. The manual battle center shows both rosters before selecting and confirming a lead; inspect opponents for observed HP, status, moves, abilities, items and Tera type. Moves and switches use Showdown's legal action list. The commentary panel groups events by turn and offers All events, Key events and Raw protocol; historical archives use the same formatter. Unknown protocol events remain in the raw log. The simplified standalone preview retains its original controls. No new dependencies or save schema changes.

## v0.2.0-beta.1 — Tactical AI

Run `npm install` (adds pinned `@smogon/calc` 0.10.0), `npm test`, `npm run test:showdown`, then `npm start`. Advanced AI is selected by default; `POKEMON_AI=legacy npm start` explicitly selects the old policy (PowerShell: `$env:POKEMON_AI='legacy'; npm start`). This does not change the authoritative Showdown rules. Advanced AI only receives its own sets and observed opponent information. The offline opponent-set priors and fallback STAB proxies are approximate hypotheses, not hidden teams or usage-statistic measurements. Special mechanics, speed, multi-hit distributions and predictions are approximated; damage-estimate fallback counts are tracked in benchmarks. Existing saves gain deterministic AI profiles without losing their history. The simplified preview remains separate.

Benchmark: `npm run benchmark:ai -- --games 32 --new 4 --legacy 4` (default mirrored archetypes; optional `--team-a Rain --team-b Balance`, `--opponent advanced`, `--seed 2027`). Compare win rate, draws, failures, turns, aggregate decision latency and fallback counts. Use even game counts for paired sides. A benchmark failure exits nonzero. Benchmark/diagnostic results have not yet been measured. Limited deeper lookahead, additional set data, detailed diagnostics UI and parallel scheduling remain follow-ups.

## v0.2.0-beta.2-alpha.3 — Champions doubles development build

`npm install` then `npm start` opens Regulation M-A doubles by default, using the historical @pkmn/sim 0.10.10 + @pkmn/mods 0.10.10 pair (separate from the Gen 9 OU simulator). `npm run singles` opens the original singles save, `npm run demo` the approximate preview. Champions saves are separate (`saves/champions-regma.json`). Rules and validation use the pinned mod, not a renamed M-C format. Presets are development fixtures and must pass validation before a career can start. Stat Points are encoded in Showdown EVs fields. IVs and level are fixed; Tera is disabled. Bring 6, choose 4 in lead/reserve order, select both moves/targets or switches, and confirm jointly. Forfeit records a loss through the simulator. Enable resolved-turn AI diagnostics with `POKEMON_AI_DEBUG=1` (PowerShell `$env:POKEMON_AI_DEBUG='1'`).

Baseline policies: random legal joint choice, greedy independent scoring and tactical joint scoring (default). Current tactical search scores cheap pairs using cached Champions damage estimates, then retains eight for diagnostics; no multi-turn rollout or probabilistic opponent response tree yet. Unknown opposing stats are estimated; fallback calculations and rejected choices are counted. Full trainer attribute integration belongs to alpha.4.

Run `npm run benchmark:doubles -- --games 1 --a random --b random` first; then `npm run benchmark:doubles -- --games 1 --a tactical --b tactical`. Optional `--games 100 --warmup 2 --out doubles-report.json`. Report includes per-battle times, turns, mean/median/P95, decisions, cache hits, calculator fallbacks, candidate counts and failures. Debug traces are off during benchmarks. Actual runtime and preset legality have not been verified in the authoring environment because npm DNS is unavailable. Run integration tests before relying on this development build.

## v0.2.0-beta.2-alpha.4 — Shared battler attributes

A persistent format-neutral profile stores nine battling and six personality attributes on a 1–20 scale. The initial names are provisional, reconstructed from the available design discussion; no CA/PA or positioning, foresight, adaptability, patience or deception fields. Legacy singles continues using its original aiProfile and policy. Existing saves gain the shared profile deterministically; profiles are frozen at tournament registration. Doubles defaults to the new attributes policy. The former tactical, greedy and random policies remain available via POKEMON_DOUBLES_AI or benchmark flags. Attributes affect response and preview breadth, estimated Speed, coordination, switch evaluation, utility and seeded mistakes. Opponent predictions use revealed attacks and generic type-based threat proxies, not hidden teams or guaranteed legal inferred sets. Search is one-turn analytical, not simulator rollouts; full pruning is alpha.5. Debug traces show the profile, weights, hypotheses, contributions, noise and final score after the turn resolves. Rankings includes expandable profiles.

Benchmark: npm run benchmark:doubles -- --games 1 --a attributes --b attributes --attributes-a 16 --attributes-b 8. Then use --games 100 --warmup 2. Attribute flags set all battling attributes, with identical neutral personality. Compare against --b tactical. No measured strength or speed improvement claimed yet.

## v0.2.0-beta.2-alpha.5 — Tactical quality and adjustable difficulty

The default Champions policy `attributes` now evaluates bounded joint response scenarios in an approximate expected-HP turn sequence. It distinguishes executing before a KO from surviving the turn, accounts for cumulative damage, switches, priority, Trick Room, Protect, spread attacks, Helping Hand, Fake Out, Wide Guard and selected redirection interactions. It uses learnset-derived threat candidates (not hidden opponent sets), a cheap joint ranking followed by a tactical-family-preserving beam, and a small post-turn board-potential term for high Endgame Planning. This last term is NOT a full second-turn search. Unmodeled abilities, simultaneous chance events, damage interactions and future turns remain approximations. The simulator always resolves real mechanics. The original `attributes-v4`, `tactical`, `greedy`, `random` policies remain for comparisons. Singles is unchanged.

### Tuning difficulty

`src/ai/doubles-tuning.mjs` contains the defaults and validated configuration ranges. Presets: standard (default), gentle (stronger novice floor, less noise, wider novice search), challenging (weaker novice floor, more noise and narrower search). Presets preserve maximum-attribute accuracy and beam limits; skill does not change the common personality weights. Use `POKEMON_AI_TUNING=gentle` in the server environment, or `POKEMON_AI_TUNING_FILE=path/to/custom.json` with a partial override of standard. Example: copy config/doubles-tuning.example.json. No profile or save edits are needed. Benchmark options --tuning, --tuning-a, --tuning-b and --tuning-file / --tuning-file-a / --tuning-file-b override the tuning per run; file takes precedence. Lower skillFloor and damagePrecisionFloor reduce analytical quality, noviceBeam/noviceResponseCap control search, noviceNoise controls bounded score variation, skillCurve changes intermediate progression. No change to legality or actual damage rolls.

### Benchmarks

```sh
npm run benchmark:doubles -- --games 400 --warmup 2 --a attributes --b tactical --attributes-a 20 --out alpha5-vs-tactical.json
npm run benchmark:doubles -- --games 400 --warmup 2 --a attributes --b attributes --attributes-a 20 --attributes-b 5 --out alpha5-skill.json
npm run benchmark:doubles -- --games 400 --warmup 2 --a attributes --b attributes --attributes-a 20 --attributes-b 5 --tuning-b gentle --out alpha5-gentle.json
npm run benchmark:doubles -- --games 400 --warmup 2 --a attributes --b attributes-v4 --attributes-a 20 --attributes-b 20
```

Strict CLI validation rejects unknown/misspelled flags and prints effective config to stderr. Report now includes per-trainer selected four, latency, attempted voluntary/forced switches, protection/recovery/attack/Mega choices, search counts, noise changes and stagnation flags. Counts describe selected actions, not necessarily successfully executed ones; actual battle logs are available in trace mode. Expensive candidate and scenario counts apply to alpha.5, not the frozen legacy policies.

Use --preview-a tactical --preview-b tactical to share the preview policy, or --pick-a 1234 --pick-b 1234 for identical ordered selections (1-based roster indices). This isolates the in-battle policy. Use --battle-seed with --games 2 for an exact mirrored pair, and --trace path.json to save full diagnostic observations, candidate utilities and the resulting battle logs. Trace runs are limited to 10 battles and should not be used as timing baselines.

```sh
npm run benchmark:doubles -- --games 2 --battle-seed 2881911228 --a attributes-v4 --b attributes-v4 --attributes-a 20 --attributes-b 5 --trace v4-long.json
npm run benchmark:doubles -- --games 2 --battle-seed 2881911228 --a attributes --b attributes --attributes-a 20 --attributes-b 5 --trace v5-long.json
```

The repetition detector tracks public/own HP and board signatures between decisions, penalizing low-progress repeated defensive choices without forcing illegal moves or ending a battle artificially. It does not guarantee short games. Initial tuning is provisional: validate authentic integration and compare win rates, P95 turns and per-policy latency before claiming a competitive improvement. No authentic alpha.5 runtime results are available from the authoring environment (npm DNS blocked).

## v0.2.0-beta.2-alpha.5.1 — Simplified shared profiles

The current shared schema (version 2) has seven battling attributes: Damage Calculation, Speed Awareness, Mechanics Knowledge, Prediction, Switching, Team Selection, Tactical Coordination; five personality attributes: Aggression, Risk Tolerance, Prediction Tendency, Switching Tendency, Setup Preference. Removed: Endgame Planning, Resource Management, Resource Conservatism. Existing trainer and active event snapshots are migrated by dropping only the retired keys. Remaining values and legacy singles aiProfile stay intact; seeded generation preserves the previous draw positions for retained attributes.

The sequential doubles policy retains basic resource awareness, setup and board potential as common configurable heuristics, rather than individual attributes. Standard setup value .11 (reduced by existing positive boosts), Mega cost .005, low-PP cost .007 (at PP <=2), resource weight 1.0, and shared post-turn potential weight .12 (set to 0 to disable). Deprecated lookaheadMin in older JSON files is accepted but ignored. Setup Preference still scales all support utility. Other weights, search budgets, difficulty curves, predictions and stagnation logic are unchanged. Legacy singles logic remains unchanged. The attributes-v4 compatibility policy uses neutral value 10 for removed attributes; for exact historical comparisons use commit 2b19db3c2773e35e4b2c6191eeff69917a813322 or the original alpha.4 commit. Tactical baseline is unchanged. Benchmark JSON identifies schema version and effective profiles. No new win-rate claims until local authentic benchmarks run.

## v0.2.0-beta.2-alpha.6.1 — Open sheets and battle evaluation correctness

The default `attributes` policy now uses a dynamic expected-state model. The previous alpha.5.1 policy remains accessible as `attributes-v5` and uses its historical closed-sheet observation. Tactical and singles policies retain their previous evaluators. The 12-attribute profile schema and competence curves are unchanged. Team preview scoring is not redesigned in this release.

Team sheet modes: `open` (default: registered moves, held item and ability), `closed` (revealed information), `full` (diagnostic SP and nature disclosure). None discloses the opponent's actual selected four or next action. Open sheets use role/matching-public-set stat hypotheses rather than claiming exact hidden investment. Set `POKEMON_TEAM_SHEET` to change the game setting. Human opponent inspector displays the open sheet. Closed-sheet usage-based set distributions remain future work.

Dynamic estimates now account for Tailwind, Trick Room, Choice Scarf, SP/nature, Mega Evolution from boolean requests, weather-setting abilities, selected entry/stat/status effects, conditional charge attacks, expected recoil/drain, selected healing/resistance berries, Sash/Sturdy, contact damage and residual HP changes. Risk Tolerance discounts uncertainty, with an additional penalty for differing outcomes across two opposing tie-order branches. The branches are bounded representative scenarios, not a full enumeration of independent ties, rolls or mechanics. Mega cost defaults to zero, low PP cost .003, switch cost .035 and resource weight .5. Custom tuning overrides remain supported.

Benchmarks accept `--sheet open|closed|full`, `--risk-a 1..20` and `--risk-b 1..20`. Reports record the requested mode and risk settings; legacy attributes-v5 always uses closed observations. Speed estimates and scenario execution are included in traces.

```sh
npm test
npm run test:showdown
npm run benchmark:doubles -- --games 400 --warmup 2 --a attributes --b tactical --attributes-a 20 --pick-a 1234 --pick-b 1234 --sheet open --out alpha61-mirror.json
npm run benchmark:doubles -- --games 400 --warmup 2 --a attributes --b tactical --attributes-a 20 --pick-a 1234 --pick-b 1234 --sheet full --out alpha61-full.json
npm run benchmark:doubles -- --games 400 --warmup 2 --a attributes --b attributes --attributes-a 20 --attributes-b 20 --risk-a 1 --risk-b 20 --pick-a 1234 --pick-b 1234 --sheet full --out alpha61-risk.json
```

Expected-state evaluation still approximates partial-probability berry consumption, multi-hit damage and multiple simultaneous ties; pivot replacements, many secondary effects, learned Speed ranges, team selection redesign and empirical calibration remain incomplete. Authentic Showdown/calculator integration and performance must be confirmed locally; the authoring environment ran isolated regression checks only.

## v0.2.0-beta.2-alpha.6.2 — Support effectiveness and observation fixes
Default attributes policy evaluates actual achievable support effects, including capped stages, correct ally/foe targeting, protection, status eligibility and approximate Parting Shot pivots. Ineffective support participates in stagnation penalties. Public HP color suffixes parse correctly; move-use counters estimate opposing PP, and entry-turn tracking improves Fake Out eligibility. Mega form abilities are updated in observations. Integer stage transitions and sanitized calculator inputs prevent fractional-stage errors; diagnostic traces retain up to eight calculator exceptions per decision with inputs. Tactical reference also stops awarding nominal Parting Shot utility against capped targets or allies. Historical attributes-v61 retains the prior evaluator but shares corrected observation parsing and preliminary scoring; use the original alpha.6.1 commit for exact historical comparisons. PP estimation assumes maximized PP and does not fully model Pressure/restoration/called moves; pivots choose a heuristic reserve rather than searching every subsequent choice. Authentic simulator validation pending.

Replay seeds 918194330 (stagnation) and 515678569 (fallbacks) with --sheet full --pick-a 1234 --pick-b 1234 --a attributes --b tactical --attributes-a 20 --games 2 --battle-seed SEED --trace FILE.

## v0.2.0-beta.2-alpha.6.3.1 — ChampTeams static reference
New fixed benchmark policy `champteams-static`: nine individual and two joint upstream evaluators, unchanged scoring coefficients, deterministic ranking, no lookahead or attribute scaling. Source revision 17af6f0fa7d5947e0ceead90412fd6fc1889997a; MIT notice in src/ai/champteams/LICENSE. Uses existing Reg M-A engine and legal choices. Opponent stats inferred from public sheets or disclosed in full mode; no actual hidden bring, locked moves or live engine access. Unseen opponents not assumed selected. Preview uses Tactical unless overridden or fixed. Adapter approximates stat modifiers and PP/volatiles; upstream damage is approximate. Static damageCalls count formula probes, not calculator calls. Prior policies unchanged. No new dependencies.

```sh
npm test
npm run test:showdown
npm run benchmark:doubles -- --games 400 --warmup 2 --a champteams-static --b tactical --pick-a 1234 --pick-b 1234 --sheet open --out alpha631-ct-tactical.json
npm run benchmark:doubles -- --games 400 --warmup 2 --a attributes --b champteams-static --attributes-a 20 --pick-a 1234 --pick-b 1234 --sheet open --out alpha631-elite.json
npm run benchmark:doubles -- --games 400 --warmup 2 --a attributes --b champteams-static --attributes-a 5 --pick-a 1234 --pick-b 1234 --sheet open --out alpha631-novice.json
```

## Alpha.6.4.1: own-team preview
Default attributes preview now ranks 90 unordered lead/reserve configurations using own sets only. Lead 50%, synergy 28.57%, reserves 21.43%; future opponent-aware weights 38.89/22.22/22.22/16.67. Cache is bounded process-local (2048 team/profile distributions), independent of opponent and battle seed. Preview has independent RNG. Legacy preview via --preview-a attributes-preview-legacy. No battle evaluator changes. Run npm run benchmark:preview for six supplied eye-test fixtures and cold/warm timings. First paste uses approximate EV-to-SP conversion; all other sets preserve supplied SP. Fixtures are scoring inputs, not validated legal battle teams. No new dependencies.

The preview benchmark writes `alpha641-preview.json` by default. Override with `npm run benchmark:preview -- --out custom-preview.json`. The report includes all 90 configurations per team, lead and bring probabilities, roles, scores and timings.

## Alpha.6.4.1.1 projected openings
Own-team preview uses 40% lead strength, 30% synergy, 30% reserves. Evaluates up to six retained opening plans per lead pair with abstract successful, pressured and disrupted states, including setup stages, weather, speed control and HP costs. Reserve value separates entry support from delayed moves and evaluates the expected projected state. No opposing roster is used. Reliability and pressure scenarios are heuristic, not calibrated probabilities; projections do not execute actual Showdown turns or enforce every timing interaction. Cache remains bounded at 2048 distributions per Dex. Run `npm run benchmark:preview` for `alpha6411-preview.json` (or specify --out). The report includes opening actions, outcome states, component weights, alternate plans and reserve detail. Thirteen isolated preview checks passed; authentic validation pending. Battle policies unchanged.

## Alpha.6.4.1.2 setup and post-damage projection
Own-only preview retains 40/30/30 weights and six shortlisted opening modes per lead pair. Setup reliability now depends on priority, bulk, speed, assistance, accuracy and HP cost; continuation value measures sustained offense, speed-band coverage and durability rather than only raw board delta. Opening projection applies allied spread damage, Protect/immunities, self stat drops, White Herb/Unburden, recoil/drain, Life Orb, Sitrus and Choice lock. All relevant damaging moves are considered. Opponent-dependent damage for recoil/drain uses a neutral reference defense (120), not actual opponent information. This is a heuristic projection, not a full battle simulator; pivot replacement, full enemy interactions and multiple possible action-order outcomes remain unmodeled. Run npm run benchmark:preview for alpha6412-preview.json, including setup payoff, reliability details, HP events, locks and alternative-plan components. Cache revision own-plan-3. No battle policy changes.

## Alpha.6.4.1.3 personality and limited continuation
The 40/30/30 top-level weights remain fixed. Aggression, Setup Preference, Risk Tolerance and Switching Tendency modify normalized internal lead/reserve weights; neutral ratings preserve the 6.4.1.2 internal weights. Risk changes utility, not mechanical reliability. Prediction Tendency remains inactive until opponent-aware preview. The two best T1 plans per bring-four configuration receive an own-side T2 evaluation across three T1 outcomes, comparing stay, one hard switch, one forced replacement or successful T1 pivot into a reserve. Each active slot considers at most two T2 actions. The continuation score contributes 25% of reserve utility (7.5% of total). HP, stages, locks, consumed items, weather, field duration and entry effects carry forward. A switch costs the incoming slot its T2 action; T1 pivot/forced replacement allows action. Enemy speed drops are conservatively cleared at T2. No actual opponent, two-switch branches, exact pivot timing, or full battle simulation; no T2 pivot moves. The cache now holds only compact probability distributions (diagnostics recompute on cache hits). Run npm run benchmark:preview for alpha6413-preview.json; npm run benchmark:preview-personality for alpha6413-personality.json. The latter compares neutral, single-axis extremes, three mixed styles, the frozen 6.4.1.2 control, and a T2-disabled control. It reports total variation distances, exact marginal probabilities, strategy frequencies and directional checks. No new attributes/dependencies.

## Alpha.6.4.1.4 (current)
Removed all active Turn 2 search, restoring the full 30% static/projected reserve score. Turn 1 board projection and sustained setup payoff remain; personality coefficients and 40/30/30 top-level weights are unchanged. Fixed lead score variable shadowing; outcome probabilities no longer replace lead component weights. Invalid weight keys, arrays and non-finite components are rejected. Cache revision own-plan-5.

Run `npm run benchmark:preview` for `alpha6414-preview.json` (six neutral rosters, 540 configurations, weighted-score validation, lead/reserve pair and individual probabilities, opening plans and alternatives). Run `npm run benchmark:preview-personality` for `alpha6414-personality.json` (21 profiles per roster: frozen 6.4.1.2, neutral, four axes at 1/5/15/20 plus neutral 10, three mixed profiles; 126 distributions, 11,340 configurations). Both accept `-- --out filename.json`. The personality report includes TV distances, rate deltas, five-point curves, per-configuration score components, setup and attack frequencies, actual reserve selection and first-turn pivot preference. Turn 1 continuation payoff is heuristic, not a second-turn search. Switching Tendency affects static reserve weights; Prediction Tendency remains inactive. The old 6.4.1.3 results are invalid for calibration due to the lead-score bug.

## Alpha.6.4.1.5
Own-only preview now uses a closed-form productive-capacity estimate over a four-opportunity reference horizon, not Turn 2 search. Raw offensive gain is measured before compression, combined with speed coverage, estimated survival, recurrent recoil/self-drops, priority access, Choice restrictions, boost retention and field duration. Aurora Veil contributes effective bulk rather than a fixed payoff; trapping receives a survival/protection/duration-dependent estimate. The board component is 35% stability and 65% capacity, scenario-weighted once. Carry-specific reserve support depends on living boosted beneficiaries and actual support capabilities. Personality coefficients and top-level 40/30/30 weights are unchanged; cache revision own-plan-6.

Benchmarks: `npm run benchmark:preview` -> alpha6415-preview.json; `npm run benchmark:preview-personality` -> alpha6415-personality.json (frozen 6.4.1.4 control); `npm run benchmark:preview-setup` -> alpha6415-setup.json (eight fixed-four comparisons, eleven profiles, raw payoff and utility gaps, negative control). Each supports `-- --out filename.json`. Controlled fixtures are not format-validated; one is deliberately synthetic. All opportunity, retention and scale constants are provisional; these reports measure heuristic utility, not win rates. The frozen v5 module remains only for benchmarking.

## Alpha.6.4.1.6 (current)
Own-only preview revision own-plan-7: asymmetric positive capacity calibration, bounded outcome-weighted offensive setup credit, and analytical duration-limited reserve preservation from Aurora Veil, Reflect and Light Screen. No Turn 2 search or new battler attributes; 40/30/30 and exact nested weights remain unchanged. Offense now includes useful offensive investment; immediateOffense retains its old definition. Reserve screen entry share is a heuristic, not a predicted switch.

Run `npm run benchmark:preview -- --out alpha6416-preview.json` (all enumerated opening diagnostics, cold timing measured before diagnostics), `npm run benchmark:preview-personality -- --out alpha6416-personality.json` (both frozen controls, shortlist diagnostics), and `npm run benchmark:preview-setup -- --out alpha6416-setup.json` (fixed-four comparisons, all enumerated plans, frozen 6.4.1.5 control). Conditional plan probabilities are diagnostic only, not runtime move-selection probabilities. Synthetic fixtures are evaluator inputs, not validated format teams. Constants are provisional pending benchmark review.
