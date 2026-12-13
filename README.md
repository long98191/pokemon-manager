# Pokémon Manager — Kanto Circuit v0.1.1

An unofficial, single-player competitive career simulator. Build a team, play matches or delegate them, qualify for higher tournaments and continue season after season. No Pokémon artwork or proprietary assets are bundled.

## v0.1.1 legality hotfix

Torkoal now uses Body Press rather than Yawn in the Sun and Trick room presets. Gen 9 OU bans Yawn under Sleep Moves Clause. Career creation reports all invalid starter archetypes together, without changing the current career or disabling the validator. Existing saves are not rewritten; this fix targets new career creation.

## Quick start: no installation

Open `preview.html` in a regular desktop browser (download it first). It uses a clearly labeled **simplified preview engine**, not Showdown. This is for trying the management loop. It has approximate damage and switching, basic healing/setup, and intentionally omits most effects, items, abilities, PP and weather. Demo results are not representative of actual Pokémon battles. Browser autosave requires local storage; the latest 60 match replays are retained on disk to limit storage use. For durable saves and full replay history, use the Node version.

## Real Pokémon Showdown mode

Install Node.js 22 or newer (Node 20 reached end of life in April 2026). Open a terminal in this folder and run:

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

Tournament rounds play their AI-vs-AI matches on worker threads, several at once, so a round finishes about twice as fast on four or more cores. Your own match in manual mode is still played on the main thread, and results are recorded in pairing order, so they are the same as playing one match at a time. The number of workers defaults to half the logical cores (at least 4 where there are 4, capped by memory). Each worker uses about 0.5 GB once it has played a match. Set `POKEMON_BATTLE_WORKERS` to change the count; `0` or `1` plays every match on the main thread.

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
- `reports/`: default output folder for benchmark reports (ignored by git).

### Doubles AI policies

`src/ai/doubles-policies.mjs` is the only list of doubles AI policy names. Each entry says which agent and preview it uses, whether it reads tuning presets and keeps history, whether it sees the open team sheet, and any agent options. The battle session, `chooseDoubles` and the benchmark CLI all read it, so adding a policy means adding one entry.

- **Primary:** `attributes` is the production AI and the default for `POKEMON_DOUBLES_AI` and benchmarks.
- **Baselines:** older versions and ablations kept for paired comparisons: `attributes-build-point` (the previous primary), `attributes-damage-legacy`, `-speed-legacy`, `-speed-v42`, `-speed-v43`, `-v44-execution`, `-v44-beam`, `-own-only`, `-preview-legacy`, `-v61`, `-v5` and `-v4`. Modules used only by baselines live in `src/ai/baselines/`.
- **Reference opponents:** `random`, `greedy`, `tactical` and `champteams-static`.
- **Oracle:** `attributes-build-oracle` is the point-build AI given every opponent's full team sheet, true SP spreads included. It is a ceiling for build inference, used only by benchmarks.

**Damage Calculation benchmarks.** Speed and accuracy benchmarks for Damage Calculation cycles (`benchmark:build-damage-turns`, `-observation-performance`, `-sequence-performance`, `-final-performance`, `-damage-evidence`, `-damage-likelihood`) use `attributes-build-point` as their baseline by default (`DAMAGE_BENCHMARK_BASELINE`), both for the capture games and for the frozen-state replays; `--baseline <policy>` overrides it. The four replay benchmarks also replay each state with the oracle and report `oracle.agreement`: the share of states where each mode picks the oracle's action. The oracle is untimed and never gates a report. New Damage Calculation benchmarks should follow the same rule.

**Damage Calculation ladder.** The primary policy follows the DC ladder in `src/ai/doubles-dc-ladder.mjs`. DC decides how a trainer computes damage, what they assume about hidden investment, how unsure they are, and how much observed damage they learn from:

| DC | Tier | Damage estimate | Learns from observed hits |
| --- | --- | --- | --- |
| 1–2 | none | No damage numbers: attacks rank by power class and type (STAB from DC 2). No KO or incoming-damage estimates. | No |
| 3–4 | primitive | Base power × type × STAB, then (DC 4) the base-stat ratio. | No |
| 5–8 | basic | Level-50 calculator, own real stats, opponent role build. Adds stat stages (5) and burn (6). | No |
| 9–12 | competent | Species ladder prior. | Latest hit per opponent, weight 0.4 to 1 |
| 13–15 | advanced | Prior conditioned on the sheet and team. | Last 2, 4, 5 hits |
| 16–20 | expert, elite | Full build posterior reconciled with Speed evidence, plus the chance of a critical hit. | All hits |

Battle Knowledge decides which battle mechanics the damage estimate and the turn simulation know: weather and terrain (BK 7), screens (8), Helping Hand and spread reduction (9), items (10), abilities (11), and Focus Sash, Sturdy and berries (13). Below DC 16 each damage roll is widened by a uniform ±width; DC 16–20 are exact once BK is 11 or more, and otherwise take the DC 16 width for their BK band. The widths, per DC and BK band, and the primitive formula's scale are fitted against the exact calculator (the opponent's true build and every modifier) by `npm run fit:dc-ladder`, which writes `data/dc-ladder/spreads.json` (`--dcs` and `--merge` split it across processes). Baselines and the oracle keep the interim widths from 6.5.4.6.3.

**HP distributions and critical hits.** The corrected turn simulator (`attributes`, `attributes-build-point`, `attributes-build-oracle`) carries each Pokémon's HP as a small histogram (`src/ai/doubles-hp-distribution.mjs`): exact HP points while there are at most 34, otherwise 16 bins of max HP plus an exact full-HP slot, each with its probability and mean. A KO is the probability that leaves the histogram, so two hits that each leave a target up on average can still KO it together. Focus Sash and Sturdy save only the full-HP branches, a berry heals each branch once when that branch reaches its threshold, and recoil, Life Orb and residual damage KO only the branches they reach. From DC 16 (`CRIT_DC`; the other corrected policies use the same threshold on their profile's DC) each estimate also carries the chance of a critical hit (`src/ai/doubles-crit.mjs`): 1/24, 1/8, 1/2 or certain by crit stage, from high-crit moves, Super Luck, Scope Lens, Razor Claw, Focus Energy, Leek and Lucky Punch, none against Battle Armor, Shell Armor or Lucky Chant. A crit scales the rolls by 1.5 (2.25 with Sniper), or by the calculator's crit-to-normal ratio at the point build when lowered attacking stats, raised defending stats or screens are in play. Legacy baselines and DC 1–2 keep the expected-HP simulator.

`test/doubles-policies.test.mjs` pins each policy's settings, so a behaviour change has to be a deliberate edit to that table.

CI benchmark jobs are opt-in: run the Game tests workflow manually, or push a commit whose subject starts with `[bench]`, for example `[bench] Tune speed priors`.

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

`src/ai/doubles-tuning.mjs` contains the defaults and validated configuration ranges. Presets: standard (default), gentle (stronger novice floor, less noise, wider novice search), challenging (weaker novice floor, more noise and narrower search). Presets preserve maximum-attribute accuracy and beam limits; skill does not change the common personality weights. Use `POKEMON_AI_TUNING=gentle` in the server environment, or `POKEMON_AI_TUNING_FILE=path/to/custom.json` with a partial override of standard. Example: copy config/doubles-tuning.example.json. No profile or save edits are needed. Benchmark options --tuning, --tuning-a, --tuning-b and --tuning-file / --tuning-file-a / --tuning-file-b override the tuning per run; file takes precedence. Lower skillFloor and damagePrecisionFloor reduce analytical quality (for the current AI, Damage Calculation widens the damage rolls a trainer sees by the fitted DC ladder widths, exact from DC 16; the point-build baseline and the oracle use the interim widths: ±35% at DC 1–4, ±10% at DC 9, ±5% at DC 12–13, exact from DC 16; both are scaled by damagePrecisionFloor), noviceBeam/noviceResponseCap control search, noviceNoise controls bounded score variation, skillCurve changes intermediate progression. No change to legality or actual damage rolls.

### Benchmarks

```sh
npm run benchmark:doubles -- --games 400 --warmup 2 --a attributes --b tactical --attributes-a 20 --out alpha5-vs-tactical.json
npm run benchmark:doubles -- --games 400 --warmup 2 --a attributes --b attributes --attributes-a 20 --attributes-b 5 --out alpha5-skill.json
npm run benchmark:doubles -- --games 400 --warmup 2 --a attributes --b attributes --attributes-a 20 --attributes-b 5 --tuning-b gentle --out alpha5-gentle.json
npm run benchmark:doubles -- --games 400 --warmup 2 --a attributes --b attributes-v4 --attributes-a 20 --attributes-b 20
```

Parallel games: `benchmark:attributes`, `benchmark:preview-competition` (and `benchmark:preview-weights`) and `benchmark:evaluator-diagnostics` play games on worker threads. The default is half the logical cores, at least 4 where there are 4, and at most one per GiB of three quarters of memory (a worker peaks near 0.8 GiB). `--workers 1` runs on the main thread; `--workers N` sets the count. Results do not depend on the count: each game is seeded on its own and results are merged in schedule order. New game-playing benchmarks should use `scripts/parallel-games.mjs` (built on the worker pool in `src/parallel/pool.mjs`, which the game's tournament rounds also use): export `createJobRunner(setup)`, guard the main code with `isEntryModule(import.meta.url)` and pass the job list to `runJobs` (see `scripts/benchmark-evaluator-diagnostics.mjs`). Games are memory-bound, so each slows when others run beside it, and hyperthreads add little: a 4-vCPU cloud machine ran 2.2 times faster with 4 workers than 1, and a 16-thread i5-13400F ran 2.0 times faster with 8 workers but only 1.6 times with 16.

Strict CLI validation rejects unknown/misspelled flags and prints effective config to stderr. Report now includes per-trainer selected four, latency, attempted voluntary/forced switches, protection/recovery/attack/Mega choices, search counts, noise changes and stagnation flags. Counts describe selected actions, not necessarily successfully executed ones; actual battle logs are available in trace mode. Expensive candidate and scenario counts apply to alpha.5, not the frozen legacy policies.

Use --preview-a tactical --preview-b tactical to share the preview policy, or --pick-a 1234 --pick-b 1234 for identical ordered selections (1-based roster indices). This isolates the in-battle policy. Use --battle-seed with --games 2 for an exact mirrored pair, and --trace path.json to save full diagnostic observations, candidate utilities and the resulting battle logs. Trace runs are limited to 10 battles and should not be used as timing baselines.

```sh
npm run benchmark:doubles -- --games 2 --battle-seed 2881911228 --a attributes-v4 --b attributes-v4 --attributes-a 20 --attributes-b 5 --trace v4-long.json
npm run benchmark:doubles -- --games 2 --battle-seed 2881911228 --a attributes --b attributes --attributes-a 20 --attributes-b 5 --trace v5-long.json
```

The repetition detector tracks public/own HP and board signatures between decisions, penalizing low-progress repeated defensive choices without forcing illegal moves or ending a battle artificially. It does not guarantee short games. Initial tuning is provisional: validate authentic integration and compare win rates, P95 turns and per-policy latency before claiming a competitive improvement. No authentic alpha.5 runtime results are available from the authoring environment (npm DNS blocked).

## v0.2.0-beta.2-alpha.5.1 — Simplified shared profiles

The current shared schema (version 3) has six battling attributes: Damage Calculation, Battle Knowledge, Prediction, Switching, Team Selection, Tactical Coordination; five personality attributes: Aggression, Risk Tolerance, Prediction Tendency, Switching Tendency, Setup Preference. Battle Knowledge replaces Speed Awareness and Mechanics Knowledge. Existing trainer and active event snapshots migrate to the rounded average of the two old ratings (sole valid value if only one exists; 10 if neither; explicit Battle Knowledge takes precedence). Previously retired Endgame Planning, Resource Management and Resource Conservatism remain removed. All other values and legacy singles aiProfile stay intact; seeded generation consumes the same historical draws and averages the old generated pair.

The sequential doubles policy retains basic resource awareness, setup and board potential as common configurable heuristics, rather than individual attributes. Standard setup value .11 (reduced by existing positive boosts), Mega cost .005, low-PP cost .007 (at PP <=2), resource weight 1.0, and shared post-turn potential weight .12 (set to 0 to disable). Deprecated lookaheadMin in older JSON files is accepted but ignored. Setup Preference still scales all support utility. Other weights, search budgets, difficulty curves, predictions and stagnation logic are unchanged. Legacy singles logic remains unchanged. The attributes-v4 compatibility policy uses neutral value 10 for removed attributes; for exact historical comparisons use commit 2b19db3c2773e35e4b2c6191eeff69917a813322 or the original alpha.4 commit. Tactical baseline is unchanged. Benchmark JSON identifies schema version and effective profiles. No new win-rate claims until local authentic benchmarks run.

## v0.2.0-beta.2-alpha.6.1 — Open sheets and battle evaluation correctness

The default `attributes` policy now uses a dynamic expected-state model. The previous alpha.5.1 policy remains accessible as `attributes-v5` and uses its historical closed-sheet observation. Tactical and singles policies retain their previous evaluators. The 12-attribute profile schema and competence curves are unchanged. Team preview scoring is not redesigned in this release.

Team sheet modes: `open` (default: registered moves, held item, ability and nature), `closed` (revealed information), `full` (diagnostic SP disclosure). None discloses the opponent's actual selected four or next action. Open sheets use role/matching-public-set stat hypotheses rather than claiming exact hidden investment. Set `POKEMON_TEAM_SHEET` to change the game setting. Human opponent inspector displays the open sheet. Closed-sheet usage-based set distributions remain future work.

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

## Alpha.6.4.1.6: own-team preview (current baseline)

The independent `attributes-own-only` doubles preview ranks 90 unordered lead/reserve configurations using only the registered own sets. Lead, synergy and reserves have fixed weights of 40%, 30% and 30%. Up to six shortlisted opening plans per lead pair are evaluated using abstract successful, pressured and disrupted outcomes. Productive capacity values useful stat boosts, speed control, HP costs and field duration, including reserve protection from Aurora Veil, Reflect and Light Screen. The evaluator is heuristic: it does not execute Showdown turns, observe the opponent, or perform Turn 2 search.

Aggression, Setup Preference, Risk Tolerance and Switching Tendency modify normalized component weights; Prediction Tendency remains inactive in own-only preview. The cache stores up to 2048 compact distributions per Dex; detailed diagnostics are reconstructed when requested. Preview uses independent RNG. The separately selectable `attributes-preview-legacy` policy is retained for historical battle-policy comparisons, not as a dependency of the current preview benchmarks.

### Current preview benchmarks

All three commands evaluate the current `own-plan-7` model only. Historical evaluator snapshots are available through Git history rather than duplicated in the live source tree. The six roster fixtures are scoring inputs, not validated tournament teams; controlled setup cases may be synthetic. Conditional opening probabilities are diagnostic only, not actual battle move probabilities.

| Command | Default output | Coverage |
| --- | --- | --- |
| `npm run benchmark:preview` | `alpha6416-preview.json` | Six neutral rosters, all 540 configurations, all enumerated opening diagnostics, cold/warm timings and scoring checks |
| `npm run benchmark:preview-personality` | `alpha6416-personality.json` | 20 profiles per roster: neutral, four attribute axes at 1/5/15/20, and three mixed profiles; 120 distributions / 10,800 configurations |
| `npm run benchmark:preview-setup` | `alpha6416-setup.json` | 14 controlled fixed-four scenarios across 11 profiles, including protected setup, individual screens and an unsuitable boost negative control |

Each accepts `-- --out filename.json`. The personality report defaults to compact per-configuration details (scores, probabilities, components, payoff totals and best-category gaps); append `-- --full` to include the complete payoff, outcome and alternative-plan diagnostics. For example:

```sh
npm run benchmark:preview-personality -- --full --out alpha6416-personality-full.json
```

These benchmarks measure heuristic utility and exact configuration distributions, not win rates. See `CHANGELOG.md` for earlier iterations and Git history for historical code and comparisons.

## Alpha.6.4.2.1.1: fast opponent-aware preview

Default `attributes` preview now uses opponent-fast-2; `attributes-own-only` preserves own-plan-7 for preview and shares the existing attributes battle-turn policy. Full damage-based preview and automatic match-fidelity routing are deferred; fast type-based preview remains the default for all matches. Battle mechanics and turn AI are unchanged.

Public open sheets (default) supply species, moves, items, abilities and nature. Full sheets additionally expose stat points; other modes use deterministic moveset-aware spreads (damaging categories, setup, support roles, held item/ability and known Mega form). Closed sheets use a legal move-pool hypothesis, first species ability and no guessed held item. Incomplete/unusable public rosters fall back to own-only. Opponent prediction is independent of our sets and attributes: run own-plan-7 with neutral personality and Team Selection 10 on the inferred six, retain all 90 probabilities, aggregate lead-pair and bring marginals. No hidden sets or recursive prediction.

Fast matchup uses cached directional type/STAB/base-power/accuracy, coarse offensive stat and bulk estimates, common static immunity/item/ability modifiers, and neutral-field attack pressure. Lead 40%, offense 25%, defensive/reserve 25%, speed 10%. Speed uses unambiguous entry weather and the already-selected own opening's room/tailwind outcomes; no opponent-specific opening search or weather-war simulation. Prediction Tendency 1/10/20 maps to 5/22.22/40% matchup influence, interpolated between anchors. Own utility uses the existing skill-adjusted finalScore. The blended score uses effective temperature (1 - opponentWeight) times the existing Team Selection temperature; constant matchup information exactly preserves own-only probabilities. No new attributes or dependencies.

Run `npm run benchmark:preview-matchup -- --out alpha64211-preview-matchup.json` for 20 directional open-sheet matchups, five Prediction Tendency profiles each, 9,000 configurations, prediction/selection marginals, component matrices, adaptation TV, own utility tradeoff, and warm preview throughput. The report records monotonic matchup curves rather than requiring every roster to exhibit one. Add `--full` to include all opponent configuration rows. This is a preview benchmark, not a full battle throughput or win-rate test. Existing three own-only benchmarks still target the unchanged foundation.

Use `npm run benchmark:doubles -- --preview-a attributes-own-only --preview-b attributes --a attributes --b attributes --games 20` for an actual battle comparison. All weights and fast heuristics are provisional; fast/full calibration is pending.

Calibration: the 5/22.22/40% influence anchors and default predicted Team Selection 10 remain provisional. The benchmark compares predicted skill 10/15/20 against same-skill and expert exact-set references (offline only), reports lead entropy, opponent-specific TV, constant-matchup and legacy flattening controls, and renormalized leave-one-component-out ablations. Default cold workload is 300 distinct synthetic public roster pairs, clearing preview caches before each directional decision. Use `--cold-matches 0` to skip or `--cold-matches 500` for a larger sequential stress test. No full battle throughput is implied. Matchup component weights and own-plan-7 are unchanged.

## Cross-roster Team Selection competition (benchmark-only)

`npm run benchmark:preview-competition -- --games-per-matchup 100 --selection-test 20 --selection-control 1 --seed 2027 --out alpha64211-preview-competition.json`

Uses five of the six shared `test/fixtures/own-preview-teams.json` rosters, excluding UB_Slow Perish temporarily for preview calibration: 10 unordered pairs, 20 directional matchups, 100 games per direction (2,000 total, 500 four-game seed blocks). The full six-team fixture is preserved for future battle-AI tests. Within each block, swap both roster skill assignments and simulator sides while keeping seed and roster IDs stable. Other battling ratings 12, personality 10, opponent prediction skill 10, open sheets, standard tuning. Preview uses the actual opponent-aware selector and its normal independent roster-ID preview RNG; the selected canonical action is passed through the existing fixedPreview path, and both battle-turn profiles are identical. This isolates preview skill and supports benchmark-only opponent skill overrides without runtime changes.

Preflight validates every roster with the pinned Champions validator and checks the imported set data. The shared fixtures now permanently register Logane Floette as Floette-Eternal with Flower Veil and Floettite, and UB_Slow Perish Incineroar holds Shuca Berry (Kingambit retains Chople Berry). Original Poképaste URLs remain as provenance; all benchmarks use the corrected local sets. The historical `--repair-fixtures` option is unnecessary for these corrected fixtures. Any remaining invalid roster aborts before games. Run `npm run benchmark:preview-competition -- --validate-only` first. The strict default never silently modifies sets. Use a fresh output/checkpoint filename if a previous run used the old fixtures.

Options: `--workers N` (default: half the logical cores, see Benchmarks), `--battle-attributes 12`, `--personality 10`, `--prediction-tendency 10` (defaults to personality), `--opponent-selection 10`, `--games-per-matchup 2` for a 40-game smoke run, and `--resume` with the same experiment options/output. A JSONL checkpoint is appended after each complete four-game block; incomplete blocks are rerun, and resume rejects changed experiment fingerprints. Use different output filenames for independent runs; do not run two processes against the same checkpoint.

Report contains every actual selection and outcome, native and common expert score/rank/regret, opening actions, matchup components, directional win rates, roster contrasts, lead/bench/bring frequencies and conditional results, within-roster/opponent/skill calibration, paired seed-block confidence interval/sign-flip test and performance. Draws count half for point rates. Incomplete runs retain completed blocks and do not report inferential statistics. No gameplay code, attributes, matchup weights or version changes.

## Controlled matchup-weight experiments (Alpha.6.4.2.1.2 benchmark-only)

Perish is temporarily excluded by a shared preview benchmark roster filter; the six-team source fixture and battle AI remain unchanged. The controlled setup benchmark drops the two Perish-derived Clangorous Soul cases for now. Cold preview workload is capped at 640 distinct pairs (five teams, 64 variants).

Run `npm run benchmark:preview-weights -- --out alpha64212-preview-weights.json` for five 2,000-battle skill comparisons (10,000 games): current 40/25/25/10, reduced-speed 40/30/25/5, offensive-emphasis 40/40/15/5, lead-emphasis 50/30/15/5, no-speed 45/35/20/0 (lead/offense/defense/speed). Every profile uses the same seed blocks, Team Selection 20 vs 1, shared battle attributes 12, personality 10, assumed opponent skill 10. Reports include paired differences versus current weights, all per-run detailed diagnostics and common reference scores using unchanged current weights. `--games-per-matchup 2` runs 200 battles total as a smoke test. `--resume` uses the same output and experiment settings; completed profiles are validated through their checkpoints. Use distinct output filenames for different modes.

Optional direct validation: `npm run benchmark:preview-weights -- --mode head-to-head --out alpha64212-preview-weights-direct.json` (8,000 battles). Each alternative at skill 20 faces current weights at skill 20 with the same 500 seed blocks. Individual comparisons: `npm run benchmark:preview-competition -- --weights-test reduced-speed --weights-control reduced-speed --out alpha64212-preview-reduced.json`. Equal ratings are allowed only when the two weight profiles differ. No default runtime scoring change; explicit benchmark overrides are validated, with cache isolation and unchanged component calculation. Compare profile effects on held-out seeds before selecting production weights.

## Alpha.6.5.1: Battle Knowledge consolidation

Battle Knowledge drives the same internal speed and mechanics coefficients formerly controlled independently, using the existing skill curve. Current turn evaluation, action legality, response/scenario caps, damage calculation, personality weights, preview evaluator and Fast matchup weights are unchanged. Equal old ratings map to identical decision configurations; unequal ratings converge to their rounded average. Legacy doubles policies use the shared merged value as well; historical saves and direct legacy-shaped profiles remain readable. Singles' legacy aiProfile is unchanged. New benchmark reports use schema 3; use a fresh competition checkpoint for the new version.

## Alpha.6.5.2: independent attribute benchmarks (diagnostic only)

`npm run benchmark:attributes -- --out alpha652-attributes.json` runs 15,600 battles: 600 common neutral integrity battles, 600 per rating for five in-battle attributes at 1/5/10/15/20 versus 12. All other battling attributes are 12 and personality 10. All six fixtures (including Perish) are strictly validated. Each of 150 seed blocks has fixed selections, two roster assignments and two physical sides. Perish receives explicit trapping (Gengar/Sinistcha lead, Incineroar/Kommo-o bench) and offensive (Tyranitar/Kommo-o lead, Gengar/Kingambit bench) selections on block index modulo four 0/1, otherwise neutral. The remaining choices use the neutral open-sheet Fast selector. Battle sheet mode defaults to open; `--sheet closed|full` supports sensitivity checks. Team Selection is intentionally excluded from this in-battle suite.

Smoke: `npm run benchmark:attributes -- --seeds-per-pair 1 --frozen-per-pair 0 --out alpha652-attributes-smoke.json` (1,560 battles); a smaller single-attribute endpoint smoke uses `--attribute battleKnowledge --ratings 1,20 --seeds-per-pair 1` (180 battles). Preflight only: `--validate-only`. Resume with identical arguments and `--resume` (workers may change). Confirmation: `--attribute prediction --seeds-per-pair 50 --seed 2028`. Personality: `--group personality --ratings 1,10,20` (6,600 battles at defaults including reused neutral cell; personality baseline 10). Default frozen sampling: first two neutral blocks per pair, one predetermined player/turn per block (up to 30 states); `--frozen-per-pair 0` disables or increase for deeper eye tests. Frozen reference scores all legal joint actions with neutral profile and zero noise; no gameplay change. The same frozen state and diagnostic RNG are used for all ratings. Report includes paired endpoint contrasts, per-roster/side/direction, decision and prediction proxies, expected features, executed moves, calculator-relative damage errors, eye-test candidates and reference regret. Prediction matching is by observed move identity or pre-move switch, not hidden intentions/targets. Non-executing slots are censored. Switch quality, support effectiveness and synergy features are heuristic, not causal. Full mechanics-specific controlled situations remain follow-up tests; this harness does not automatically generate guaranteed synthetic boards. Neutral mismatches exit nonzero after saving the report. Fresh checkpoints required. Existing production AI and version unchanged.

Early stopping: `--stop-ci 0.06` plays the ladder one seed round at a time (every cell and roster pair at seed 0, then seed 1, and so on) and stops after the first whole round, from the second on, at which every rated cell's 95% win-rate interval is at most ±6 points. `--seeds-per-pair` becomes the most the run will play. The rule looks only at interval width, never at the win rates. It is checked on whole rounds in order, so the stopping point does not depend on the worker count, and its cells, curves and records are the same as a run planned with that many seeds per pair (the `stopping` field records the target, seeds played and the last check). Interval width shrinks with the square root of the games, so halving the games widens it by about 1.4 times. The Alpha 6.5.5.4 Prediction ladder (seven seeds, 420 games per rating) had half-widths near ±5.7 points: `--stop-ci 0.08` would have stopped after four seeds (57% of the games), and `--stop-ci 0.06` would have played all seven. Without `--stop-ci` the ladder runs exactly as before. Resuming a stopped run without the option plays the remaining rounds.

Frozen-state summaries include matched action changes, deterministic changes, common-reference regret, calculator-relative damage errors and an offline equal-priority static speed Brier score against registered spreads. The latter uses the same speed model, not actual simulator turn-order truth. Per-battle prediction diagnostics include observed-action Brier scores; pre-move switch-entry HP losses/KO rates are log-derived approximations that include residual damage before the next turn or departure. They do not measure the causal value of switching.

## Alpha.6.5.2.1 observation and legality foundation

Open team sheets now disclose Nature but not Stat Points or exact numerical stats. Both preview and battle stat hypotheses respect the disclosed Nature. The ordered observation event ledger records public protocol events with before/after board, field and side-condition context and stable observed identities. It deliberately does not infer Speed inequalities yet. The ledger preserves raw event order, not a claim that adjacent messages are Speed-ordered. Unknown/ambiguous event semantics (including illusion/transform and some copied boosts) remain for 6.5.3. Voluntary switch generation respects confirmed trapped requests and filters maybeTrapped switches only when publicly known active Shadow Tag makes them illegal, with Ghost/Shed Shell/Shadow Tag and ability suppression exceptions. Actual trapping errors are retained with commands and request flags; unambiguous rejected slots are suppressed until the request progresses. Forced switches and pivot moves are not filtered. 

Run `npm run benchmark:observation -- --out alpha6521-observation.json` for a quick 40-battle six-roster regression (five opponents, two Perish modes, two seeds, both physical sides, fixed selections and neutral attributes). Reports include nature/privacy checks, ordered ledger checks, trap-block counts, exact rejected commands, observed abilities/moves/heals, and failure counts. Nonzero exit on rejection or failed invariants. `--seeds 1` runs 20 battles. `npm test` runs focused synthetic cases. New competition/attribute checkpoints are incompatible with old revisions; historical preview results are not directly equivalent after Nature disclosure. No new Speed inference or switch utility changes.

The focused regression requires at least one trapped-slot observation (request-confirmed or known Shadow Tag on a maybeTrapped request) before declaring success; otherwise increase `--seeds`. The `knownTrapBlocks` count is slot-decision observations, not counterfactual rejected commands. The Fast preview revision is opponent-fast-3 because its public Nature inputs changed, not because the component weights or ranking algorithm changed.

## Alpha.6.5.3.1: legal Speed distributions (shadow-only)

`src/ai/doubles-speed.mjs` enumerates 0–32 SP with known Nature; closed sheet uses equal mass over three Nature categories and all SP. Own/private and full-sheet stats are exact when available. Candidate SP/Nature are retained through rebasing; rounded duplicate Speed values aggregate probability mass. Stat stages, chained fixed-point item/ability/field multipliers, final paralysis, Tailwind, supported weather abilities, Quick Feet, supported Unburden evidence, suppression and Trick Room comparisons are modeled separately. Unknown item/ability, unresolved activation/copy effects and other unsupported cases are conditional, not certified deterministic. No historical order constraints, role priors, attribute changes or new decision scenarios are activated. The old Speed estimator remains in the chooser.

`npm run benchmark:speed -- --out alpha6531-speed.json` runs 60 open-sheet battles across all six rosters (15 pairs, two seeds, both physical sides), fixed neutral preview selections, explicit Perish modes, and shadow diagnostics at move decisions. The optional diagnostic reference callback reads the pinned simulator's active stored stats, getStat('spe') and getActionSpeed() **after** the chooser; it is not attached to the public observation or passed into the inference function. Unsupported or mismatched reference identities are reported separately. `--verify-actions` replays the 60 battles without Speed diagnostics, with the same seeds and configurations, and compares the actual choice sequence and winners; total 120 runs. `--seeds 1` is a 30-battle smoke (60 with replay). The shadow report includes coverage of simulator stats, false deterministic results, normalization/privacy checks, conditional counts, multiclass Brier and expected first-action error for supported comparisons, latency and compact examples. Acceptance: zero failures/rejections, 100% supported coverage, no false deterministic conclusions, and nonzero reference coverage. If the simulator reference API is unavailable or the benchmark detects an unexpected mechanic, it fails visibly rather than substituting the same inference formula. `npm test` includes synthetic cases. Exact pinned-simulator verification is performed by the benchmark, not implied by unit tests. Existing runtime version unchanged because production AI behavior is unchanged.

Underlying candidate templates are cached per Dex (256 entries), immutable, and independent of temporary field modifiers. A separate matched-subset first-probability error is reported when comparing against the legacy hypotheses. Observation-ambiguous transformed stats, copied boosts and unresolved ability changes are not certified. The benchmark can be run with `--sheet closed` or `--sheet full`; the closed prior is conditional where item/ability effects remain unknown. The live oracle is benchmark-only; `--verify-actions` is recommended for the first acceptance run to verify that even the oracle calls have not affected the simulator's RNG or choices.

### Alpha.6.5.3.1.1 form identity correction

Active own observations use the current public battle form when the private request refers to the same uniquely identified Pokémon family. Registered species and request details remain distinct from current species; persistent observation IDs survive form changes and reentry. Public sheet attachment prioritizes exact registered/current species, then a unique family match (including Floette-Eternal to Mega Floette); ambiguous matches remain unresolved. Strict simulator reference matching is retained. Speed reports now identify each conditional observation, including missing public Nature. Run `npm run benchmark:speed -- --verify-actions --out alpha65311-speed.json` to repeat the same 60+60 test. The correction can change production decisions because the existing evaluator now sees accurate forms and public sheet information; new battle benchmark checkpoints are required. No change to Speed probability priors or attribute weights.

### Alpha.6.5.3.1.2 general dynamic forms

Observation identity is independent of form. `-formechange` updates a temporary form and `detailschange` records a persistent change; switch messages are authoritative for entry form, temporary state resets on departure. Registered form resolution uses explicit Dex `battleOnly`/`changesFrom` origin relations before a unique family fallback, including regional Darmanitan forms. Transform preserves original registration and stores copied appearance/moves separately; copied stats remain unresolved for Speed. Illusion `replace` restores the apparent roster entry and records corrected identity; earlier disguise observations are not safe evidence for future constraints. This is not a full implementation of every form-trigger mechanic in the hypothetical evaluator. `npm test` covers representative synthetic cases; `npm run test:showdown` additionally audits all discoverable form-origin pairs in the pinned Dex via protocol replay. Rerun `npm run benchmark:speed -- --verify-actions --out alpha65312-speed.json`. Fresh battle checkpoints required.

Unrevealed possible Illusion identities are conservative: if an unused potential Illusion user is publicly present, the apparent entrant's sheet is withheld until a reliable identity is established. Protocol history records the uncertainty; it must not be treated as valid Speed evidence. The test audit covers metadata-driven form transitions, not all species-specific activation, copied-stat or persistent-state mechanics.

### Alpha.6.5.3.2: persistent Speed evidence (shadow only)

Run `npm run benchmark:speed-evidence -- --verify-actions --out alpha6532-speed.json` (60 diagnostic battles plus 60 matching replays). `--seeds 1` gives a 30+30 smoke. The existing `benchmark:speed` is unchanged unless `--historical` is specified. The historical module replays the public ledger as it existed at each decision, using the public registered sheet and own registered investments, never the opponent's hidden spreads. It accepts ordinary same-priority move pairs with unchanged ordering context and opening Intimidate activations after all four lead entries. Tie equality is retained. Trick Room reverses ordinary move inequalities. Constraints apply to Nature/SP pairs, persist through switching and rebase into later forms. Arc consistency propagates pairwise relations; inconsistent additions are rolled back and reported as benchmark failures. Conditional/ambiguous states, changed ordering context, calls and order-modifying effects are skipped. Grassy Terrain residual candidates are counted but not applied until pinned residual ordering is independently validated; other ability batches and dynamic queue changes likewise remain deferred. Uniform mass on surviving legal candidates is a feasibility baseline, not a calibrated joint posterior. All historical domain candidates, including bench/fainted Pokémon, are checked against registered investments offline. Report includes evidence kinds/skips, narrowed entries, contradictions, new deterministic comparisons, paired probability error, candidate preservation and latency. Require zero incorrect exclusions, false deterministic conclusions, contradictions, reference errors, rejections, and replay changes, with nonzero evidence and reference coverage. No production chooser or runtime version changes. Competitive priors and Battle Knowledge remain next cycles.

The historical observer rejects registration conflicts and uses only event-time item states; future item loss cannot retroactively change an inequality. Per-observation purity is checked again after historical inference. The full-ledger replay is deliberately not incremental yet, so diagnostic latency should be reviewed before production integration.

### Alpha.6.5.3.2.1: expanded Speed evidence (shadow only)

Run `npm run test:speed-brackets` for pinned-engine mechanical fixtures, then `npm run benchmark:speed-evidence -- --verify-actions --out alpha65321-speed.json`. Default remains 60 diagnostic + 60 matched replay battles, with the frozen 6.5.3.2 observer evaluated on the same observations (`--no-v1` disables that comparison). `--seeds 1` is a 30+30 smoke. Mechanical fixtures deliberately construct controlled, sometimes nonlegal sets to isolate handlers; competitive benchmark uses registered legal fixtures as before.

The public classifier considers explicit ability announcements, source-tagged effects (including Frisk item reveals, weather and terrain), and known unprefixed ability names. It checks pinned Dex SwitchIn handler order/priority and actor attribution, rather than matching names. Entry comparisons require a confirmed opening batch or contiguous first-time forced replacements; separate voluntary switches, copied/silent effects, ambiguous actors, and different handler brackets cannot certify Speed. Pinned simulator 0.10.10 source commit a0d35250e9c928f525ef19e9ac3141601a8eda45 calls updateSpeed in BattleQueue.insertChoice for every entrant's runSwitch action, after the switch message. The handler sort uses the resulting cached action Speed (including Choice Scarf, side conditions, and Trick Room), reconstructed from each entrant's insertion-time public state, not raw stored stats or the final post-activation board. Residual phases use their own start snapshot and verified effect metadata, with nested weather treated separately. Sorting is order, priority, Speed, subOrder, effectOrder: a difference in subOrder alone is a tie-break and does not preclude a weak Speed inequality. Poison and toxic poison share a bracket; burn has another order. Healing targets of Leech Seed are not independent Speed observations. Trick Room applies to residual action Speed. Unknown callbacks, unproven phases and uncertain state are recorded, not treated as facts. The integration suite instruments actual sorted handlers only inside mechanical tests, checks each accepted relation against actual Speed and handler order, and inventories pinned entry/residual metadata. It does not trigger every possible ability or residual effect in every possible context.

Move inference compares every compatible direct move pair at the earlier dispatch, with pair-specific stability checks from the preceding action. Changes after that dispatch do not retroactively invalidate the ordering if both ordinary queue actions remain attributable. Ambiguous reordering, copied actions, uncertain pre-dispatch transitions and priority modifiers remain conservative. Report includes announcement inventory, residual candidates, bracket counts, nonconsecutive and post-dispatch-change evidence, rejected raw pairs with actor/context/priority and reasons, and matched prior-vs-expanded accuracy. All accepted edges must agree with both actual investments, including opponent-to-opponent edges, in addition to zero true-candidate eliminations, contradictions, false deterministic conclusions and replay changes. Full-ledger diagnostic cost may increase. Neither production decision logic nor runtime version is changed; no empirical performance claim until integration and benchmark run.

### Alpha.6.5.3.3.1: competitive Speed priors (shadow only)

Source: anonymized Victory Road Regulation M-A replicas in `data/competitive/reg-ma/replica-teams.json` (117 teams, 702 sets). Run `npm run generate:speed-priors` to generate the static species/forme profile and indexed build table using the pinned Champions Dex and validator. The raw dataset is retained unchanged; illegal/unrecognized teams are quarantined and reported rather than silently corrected. The generated artifact is local and can be regenerated from the committed data. Run `npm run benchmark:speed-priors -- --out alpha65331-priors.json` for grouped five-fold build prediction, SP log loss, Brier, expected-SP error, individual distributions and cache timings. Near-clone teams are grouped and exact public-sheet overlaps excluded from training. Then run `npm run benchmark:speed-priors-battles -- --verify-actions --out alpha65331-speed.json` for the matched 60+60 simulations (`--seeds 1` smoke). The original six benchmark teams and overlapping public builds are withheld from reference training. Compare uniform, rule, static species, Nature, full build, history, and combined on identical oracle observations. Model coefficients are initial hypotheses, not calibrated results; evaluate NLL and held-out Speed-order error before adopting. The 10% uniform floor prevents hard exclusions; history supplies the only hard feasibility mask. No joint posterior, BK, Risk Tolerance, optimizer, runtime version or production chooser changes. Cache is bounded, per database instance, keyed by canonical public roster and sheet mode. Per-battle snapshots are never shared as history. A diagnostic-only preview hook captures the initial registered public roster before opening abilities. Full-information mode bypasses competitive weighting; closed mode ignores any attached sheets and uses species-only information. Reports include cold/warm timings and weight-only latency. Dataset is curated replica data, not ladder usage. Automatic SP optimization is deferred.

## Alpha.6.5.3.4.2: action-level Speed integration

Default attributes turn evaluation now uses Battle Knowledge Speed cognition once per decision, weighted representative investment hypotheses, and effective Speed recalculated against the hypothetical board. The legacy order estimator remains selectable as `attributes-speed-legacy` (same preview). No hidden opponent investment or simulator oracle is used. The global scenario cap is unchanged; compression approximates the full joint posterior and two complementary tie orders are representative rather than exhaustive. Recognized relations constrain active hypotheses; reserve estimates and unresolved effects remain approximate, with diagnostics. BK 1–2 uses neutral same-priority ordering, BK 3–4 uses base-stat heuristics. Existing damage, opponent response and support coefficients are retained; the legacy additional tie-specific risk term is disabled for the new model to avoid duplicate uncertainty penalties. Priors load lazily from committed public replica and ladder data. No new dependencies or attributes.

Run `npm test` and `npm run test:showdown` first. Paired A/B smoke: `npm run benchmark:doubles -- --games 2 --a attributes --b attributes-speed-legacy --attributes-a 12 --attributes-b 12 --bk-a 12 --bk-b 12 --pick-a 1234 --pick-b 1234 --trace alpha65342-eye.json --out alpha65342-smoke.json`. Larger comparison: same command without trace, with --games 400. Repeat at BK 20 and use benchmark:attributes --attribute battleKnowledge --ratings 1,3,5,8,10,11,13,15,16,20 for isolated skill sweeps. Production priors use the committed archive; preset benchmark is not a new held-out replica-team study. Runtime/strength acceptance and full timing-specific controlled fixture coverage remain pending measured results.

Held-out action benchmark: `npm run benchmark:speed-actions -- --teams-per-side 3 --seeds 1 --test-bk 12 --control-bk 12 --out alpha65342-actions.json` (36 games; use --teams-per-side 10 --seeds 1 for 400). For a quick four-game smoke use --teams-per-side 1 --eyes 1. Test BK 20 vs legacy BK 20, or use --control-policy attributes --test-bk 16 --control-bk 15 to isolate knowledge. The report includes held-out training counts, fixed selections, paired block scores, timing, fallbacks and frozen ratings/legacy/exhaustive eye tests. The existing shadow speed benchmark still generates games with the legacy ordering model.

## Alpha.6.5.3.4.3: action evaluation calibration

Weighted joint order classes replace equal-mass sampling; current cross-side order, possible Mega forms, Tailwind and one-stage shifts guide compression. Identical represented order outcomes coalesce. Role/slot tactical beam coverage uses unchanged final utility. The global scenario cap remains unchanged. Public ledger extraction caches are per observer; tier solving remains stateless. Select attributes-speed-v42 for the previous integration and attributes-speed-legacy for the pre-integration baseline.

Run npm test and npm run test:showdown. Repeat the previous 36-game schedule:
```sh
npm run benchmark:speed-actions -- --teams-per-side 3 --seeds 1 --test-bk 12 --control-bk 12 --eyes 9 --mid-eyes 9 --late-eyes 9 --out alpha65343-actions36.json
npm run benchmark:speed-actions -- --teams-per-side 3 --seeds 1 --test-bk 12 --control-bk 12 --control-policy attributes-speed-v42 --eyes 9 --mid-eyes 9 --late-eyes 9 --out alpha65343-v42.json
```
The report includes actual allocated order probabilities, cognition and joint moments, simulator references after choosing, and v42/current beam regret. Dynamic order signatures and indirect constraint mass remain approximate; late eyes depend on battles reaching turn 6. Runtime and calibration targets require measured validation.

## Alpha.6.5.3.4.4: tactical candidate refinement

Charging damaging moves use a common public-state execution classifier in preliminary ranking, prediction and sequential simulation. Electro Shot rain and Solar Beam sun bypass charging; Power Herb is consumed only when it bypasses a first charge. The first charge applies supported stat boosts once. Partner weather is a provisional ranking possibility, with actual dispatch determined by the existing scenario order. Semi-invulnerability and other charging/status mechanics are not a comprehensive mechanics rewrite. Tactical coverage prioritizes distinct moves, targets and destinations before Mega variants. Existing utility weights, Speed thresholds, scenario budget and beam size remain unchanged. Policies attributes-speed-v43, attributes-speed-v42 and attributes-speed-legacy keep their previous execution and beam behavior. Benchmark-only attributes-v44-execution and attributes-v44-beam isolate the two refinements. Per-decision timing and historical completion counters are logged; a fully fixed validated constraint graph can bypass redundant solving. Broader solver optimization is deferred until measured profiling identifies it as a bottleneck.

Run npm test and npm run test:showdown. The previous eye report did not store complete chooser inputs. Regenerate the v43 schedule to capture exact replay inputs, then evaluate them without running battles:
```sh
npm run benchmark:speed-actions -- --teams-per-side 3 --seeds 1 --test-policy attributes-speed-v43 --eyes 9 --mid-eyes 9 --late-eyes 9 --replay-out alpha65344-frozen.json --out alpha65344-v43-capture.json
npm run benchmark:speed-actions -- --teams-per-side 3 --seeds 1 --replay-in alpha65344-frozen.json --ablate 1 --out alpha65344-replay.json
npm run benchmark:speed-actions -- --teams-per-side 3 --seeds 1 --control-policy attributes-speed-v43 --eyes 9 --mid-eyes 9 --late-eyes 9 --out alpha65344-v43.json
npm run benchmark:speed-actions -- --teams-per-side 3 --seeds 1 --eyes 9 --mid-eyes 9 --late-eyes 9 --out alpha65344-actions36.json
```
Replay input is public opponent observation plus the acting battler's own sets and legal actions, never simulator truth. Verify the regenerated states match the old report. All accuracy and latency acceptance targets remain empirical.

`npm run test:speed-action-regressions` runs simulator-backed Turn 1 fixtures from the prior smoke and 36-battle samples (same archived teams, seeds, fixed previews and held-out priors). It requires both previously missed defensive combinations to enter the unchanged 23-action beam, and internal regret <= 0.25. The action benchmark now also summarizes profiling by policy and retains the slowest decisions for inspection.

For exact visible-state verification and diagnostic-free warmed profiling, optionally add `--reference-report alpha65343-actions36.json --profile-repeats 5` to the frozen replay command. It reports matched/missing/different visible boards from the historical report, independent policy caches, first-call cache-cold time, and repeated diagnostics-free decision latency. The fresh-cache measurement is not a cold Node process or database build. Live diagnostics report per-decision prior and historical context cache counters; damage-call time overlaps the preliminary/prediction/sequential stages and must not be summed with them. Hardware/GC effects remain empirical.
