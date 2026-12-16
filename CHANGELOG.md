# Changelog

### Circuit UI.5 (open sheets against Illusion)
- Bug: against a team with Zoroark or Hisuian Zoroark, the battle screen showed no item, ability or moves for the opposing Pokémon on the field, and none for them in the opponent's team panel either. While the Illusion user is in the back (or was left at home), the observation cannot rule out that a Pokémon on view is Zoroark in disguise, so no sheet entry is attached to it (`identityUncertain`), and the screen used that same view.
- Fix: the person's view now gets the open sheet of each Pokémon as it appears (`apparentSheets` in `src/ai/doubles-knowledge.mjs`, added in `src/battle/doubles-session.mjs` after the legal actions are built), as the game shows it: a disguised Zoroark posing as Lucario shows Lucario's sheet until the disguise breaks. The AI's views are unchanged: it still takes no sheet for a possibly false identity.
- Tests: a unit test in `test/observation-foundation.test.mjs`, and a real battle in `test/battle-scene.test.mjs` against a Hisuian Zoroark team that leaves Zoroark at home (every foe on the field shows its sheet item and moves; fails before the fix). `npm test`: 578 of 578 pass; `test/battle-scene.test.mjs`, `test/circuit-ui.test.mjs` and `test/disruption-recognition.test.mjs` pass. Checked in Chromium.

### Alpha.6.5.9.3 (Torment rule)
- Torment stops its target from choosing its last move next turn (the pinned simulator disables it at the choice, so the turn it lands changes nothing). No pool team carries Torment and real players used it once in the 7,296 Reg M-A games, so, as Long decided, it gets the rule only: the primary leaves a Tormented foe's last move out of its predicted responses. No value, no usage target; our own Tormented Pokémon already cannot pick the move (the request disables it).
- Policies: `disruption: true` adds the rule (`DISRUPTION_RULES` in `src/ai/doubles-disruption.mjs`, revision `disruption-4`); new baseline `attributes-imprison` is the 6.5.9.2 primary.
- Tests: prediction drops the last move of a Tormented foe and the 6.5.9.2 baseline still expects it; the seeded identity game now also matches `attributes-imprison`. `npm test`: 576 of 576 pass.

### Alpha.6.5.9.2 (Imprison)
- Before: the AI never used Imprison (0 of 174 carrier moves in 120 games on the 6.5.9.1 primary) against 9.0% for real players (49 of 543), who mostly used it to block an opposing Trick Room. Imprison had no effect in the turn simulator, and an Imprisoned move was hidden from the request, so the AI facing an Imprison chose it and the game rejected the choice.
- Turn simulator (primary only): Imprison lands on the user (Protect, the priority blockers and Magic Bounce do not apply; a Taunt that goes first stops it) and, from Battle Knowledge 5, stops the foes' moves the user also knows later this turn, such as a Trick Room at -7. It fails when the user is already Imprisoning.
- Value (`src/ai/doubles-disruption.mjs`, revision `disruption-3`, weight `imprison` 5): per turn, each foe's chance of using a shared move (the response model) times what it loses: a status move's value, or for an attack the gap to its best unshared option; over 3 turns with the usual discount, stay-in chance and Tactical Coordination foresight. The quick score adds this turn's shared status moves that go after the Imprison. Imprison is worth nothing when the foes share no move with the user.
- Prediction and actions: the primary drops a foe's moves shared with our Imprisoning Pokémon from its predicted responses, and leaves out its own moves an Imprisoning foe is known to have (the game hides them in the request).
- Usage at every attribute 12 (primary-vs-primary Bo1 games on pool teams where one side carries Imprison, no errors), within Long's band of half to one and a half times:

  | | Real players | Before (120 games) | After (240 games) |
  |---|---|---|---|
  | Imprison, share of the carrier's moves | 9.0% | 0.0% | 7.5% (25 of 332) |

  14 of the 23 Imprisons in the 200-game calibration run faced a team with Trick Room that the user also knew. Weight 3 gave 7.1% and 6 gave 11.0% (120 games each).
- Recognition tests: Farigiraf Imprisons against a Trick Room Sinistcha at BK/TC 12 and 20, and Sinistcha's Trick Room then fails in the battle; no Imprison against foes that share no move with it at BK/TC 1, 4, 8, 12 and 20; prediction drops the shared moves. Unit tests cover the same-turn stop, Taunt stopping Imprison and the value.
- Policies: new baseline `attributes-disable` is the 6.5.9.1 primary (`disruption: 'disable'`). A seeded game with none of these moves plays the same on the primary, `attributes-disable` and `attributes-encore-taunt`.
- Speed (40 games each, same seeds, 4 processes on the 4-core cloud container): 3.88 s a game against 3.96.

### Alpha.6.5.9.1 (Disable and Cursed Body)
- Before: the AI used Disable on 1.8% of a carrier's moves (6.5.8 primary, 109 carrier moves), against 18.0% for real players (354 of 1,970 in the 7,296 open-sheet Reg M-A games). Disable had no effect in the turn simulator, prediction kept expecting a Disabled move, and Cursed Body was ignored. Plan: the "Alpha.6.5.9 plan: Disable, Torment and Imprison" doc (https://claude.ai/artifact/D8TXDDUnyS1Vv1bahph5Nj). Long decided: Cursed Body ships with Disable, one PR per move, Torment gets the simulator rule only.
- Turn simulator (primary only): a Disable that lands before the target moves stops its last move this turn; it fails without a last move, on Struggle, on a target already Disabled, from Prankster on a Dark type, and behind the priority blockers, Aroma Veil, Magic Bounce and Mental Herb like Encore. It lasts 4 turns counting this one (5 if the target already moved), as the pinned simulator does. Cursed Body (Battle Knowledge 13+): a hit on it costs the attacker 30% of a Disable of that move for 3 turns, unless Aroma Veil, Mental Herb or an existing Disable stops it.
- Value (`src/ai/doubles-disruption.mjs`, revision `disruption-2`): the Disabled move's value minus the target's next best option over the remaining turns, with Encore's discount, stay-in chance and Tactical Coordination foresight (new weights `disable` 1, `disableNow` 1). A choice-locked Pokémon Disabled out of its locked move has no next option. The quick score adds the response model's chance the target repeats the move when the Disable has priority. Disable joins the beam's interrupt slot; Disable on the partner is never a plan.
- Prediction: the observation keeps which move is Disabled (`volatiles.Disable` holds its id) and the primary drops it from a Disabled foe's response options.
- Usage at every attribute 12 (primary-vs-primary Bo1 games on pool teams where one side carries Disable, no errors), within Long's band of half to one and a half times:

  | | Real players | Before (80 games) | After (240 games) |
  |---|---|---|---|
  | Disable, share of the carrier's moves | 18.0% | 1.8% | 17.1% (84 of 491) |

  Most Disabled moves: Earthquake 6, Matcha Gotcha 4, Sucker Punch, Weather Ball, Heat Wave and Dire Claw 3 each; 31 of the 58 Disables that landed stopped a move the same turn.
- Recognition tests (`test/disruption-recognition.test.mjs`): Prankster Sableye Disables a Choice Scarf Basculegion locked into Wave Crash (BK/TC 12/12, 12/1 and 8/12), never Garchomp's Protect, and Wave Crash then fails in the battle; no Disable into Pokémon that have not moved at BK/TC 1, 4, 8, 12 and 20; Armor Tail stops it at BK 12 but not BK 8; prediction drops the Disabled move. At TC 20 the counterplay check expects the locked Basculegion to switch out and plays Protect instead, though Disable on it still ranks above every other Disable. Unit tests in `test/disruption.test.mjs`.
- Policies: new baseline `attributes-encore-taunt` is the 6.5.8 primary (`disruption: 'encore-taunt'`). A seeded game with no Disable or Cursed Body plays the same on both.
- Speed (40 games each, same seeds, 4 processes on the 4-core cloud container): 4.56 s a game against 4.52 (+1%); 207 ms a decision against 190 (games differ after the first Disable).

### Alpha.6.5.8 (Encore, Taunt and priority blockers)
- Before: the AI used Encore on 1.4% of a carrier's moves and Taunt on 1.0%, against 18.3% and 14.8% for real players (7,296 open-sheet Reg M-A games). Encore had no effect in the turn simulator and Taunt was a flat bonus whatever the target's moves. Proposal: the "Alpha.6.5.8 proposal: Prankster Encore and Taunt" doc (https://claude.ai/artifact/XQo82vCGuMyeddNVZoRLEu); Long chose the gated version and asked for recognition tests instead of win rates.
- Turn simulator (`src/ai/doubles-alpha62-sequence.mjs`, primary only): a Taunt that lands before the target moves cancels its status move this turn; an Encore that lands first turns the target's move into the Encored one at the priority it chose (a repeated Protect succeeds 1 time in 3). Encore fails without a last move, on `failencore` moves and on a target already Encored. Priority moves into Armor Tail, Queenly Majesty or Dazzling sides and grounded targets in Psychic Terrain fail (Fake Out and Sucker Punch included); Magic Bounce reflects Taunt and stops Encore; Mental Herb and Aroma Veil cancel them. Prankster's Dark-type immunity was already known.
- Value of the next turns (`src/ai/doubles-disruption.mjs`, revision `disruption-1`): an Encore lock is worth the target's best option minus the locked move, a Taunt the response model's chance of each status move times its value, over the remaining turns (discount 0.8, stay-in 70% from real players). Both count against us when the opponent uses them. They replace the flat Taunt bonus in the quick score; Encore joins Taunt in the beam's interrupt slot; Encore and Taunt on the partner are never plans.
- Gating: Battle Knowledge decides what the trainer knows (1-4 effects from next turn only, 5-8 same-turn effects, 9-12 priority blockers, 13-20 Magic Bounce, Mental Herb, Aroma Veil). Tactical Coordination decides how much of the next turns' value the trainer sees (0 at TC 1, all at TC 20). A Taunt is worth nothing against a target with no status moves at any rating (Long: no Taunt into nothing).
- Weights set so carriers match real players at every attribute 12 (Long: within half to one and a half times). 197 primary-vs-primary Bo1 games on pool teams where one side carries Encore or Taunt, no errors:

  | | Real players | Before | After |
  |---|---|---|---|
  | Encore, share of the carrier's moves | 18.3% | 1.4% | 18.7% |
  | Encore right after a foe's Protect | 25.3% | 0.8% | 30.3% |
  | Taunt, share of the carrier's moves | 14.8% | 1.0% | 13.1% |

- Recognition tests (`test/disruption-recognition.test.mjs`, scripted opponents in real battles, every plan scored): Encore on a Scizor that just used Swords Dance at ratings 12 and 20, never on a Dark Kingambit; Prankster Taunt on a Trick Room Sinistcha, whose Trick Room then fails in the battle; no Taunt into Pokémon with no status move but Protect at BK/TC 1, 4, 8, 12 and 20; no Prankster Taunt into a Farigiraf side at BK 12 (BK 8 still expects it to work); a Taunt into Hatterene expected back at BK 13. Simulator rules: `test/disruption.test.mjs`.
- Policies: the primary has `disruption: true`; new baseline `attributes-lineup-blunders` is the 6.5.7.1 primary. The TC 20 and TS 12+ identity tests now run on it.
- Speed (40 games each, same seeds, 4 workers on the 4-core cloud container): 239 ms a decision against 226 (+6%), 4.51 s a game against 4.33 (+4%).
- Found, not fixed: one pool-team game (probe seed 7047) never finishes on the old and the new primary alike (the battle promise never settles).

### Circuit UI.4 (team preview layout)
- The choose-four screen puts your team and the opponent's team side by side, one Pokémon per row, each tile showing types, item and ability (and your stats) on the left and the four moves on the right. Each of your rows shares a grid row with one of the opponent's, so paired tiles are the same height. On narrow screens the teams stack.
- Team preview hides the battle commentary and the opponent panel. Selected tiles keep white text (green border and background only).
- Checked in Chromium, no console errors.

### Circuit UI.3 (match end)
- When one of your games ends, the battle view no longer closes at once: it shows the final board and the last turn's commentary with the result ("X won game 1 in 4 turns · match 0–1"), using the replay view started at its last frame, so you can also step back through the game. A button continues to the next game or finishes the match (`CircuitController.manualBattle` waits for a `continue` choice on an `ended` view). Forfeits still close the match at once.
- Tests: `test/circuit-career.test.mjs` checks the end views of a manual Bo3. Checked in Chromium, no console errors.

### Circuit UI.2 (usage and replay follow-ups)
- Usage has a Day 2 view (players who made Day 2) next to the whole field and the top cut, and a "Megas only" filter that counts Mega Evolutions by their Mega forme (share of teams running each Mega). Event records now mark who made Day 2 (`day2` column); records written before this have no Day 2 view.
- Usage is available while your event runs (Event tab, Usage): the whole field from the start, Day 2 and the top cut as soon as each starts (`liveEventRecord` in `src/circuit/archive.mjs`, `usageStages` in `src/circuit/usage.mjs`).
- Replays: each board shows the commentary of the turn that led to it (the leads before turn 1, the last turn and the result at the end).
- Replays of open-sheet events show both players' open team sheets (species, item, ability, nature, moves), and the scene fills each Pokémon's item, ability and moves from them.
- Tests: `test/circuit-pages.test.mjs` covers Day 2 and Mega usage and live usage before and after each stage; `test/circuit-ui.test.mjs` renders live usage and the usage filters. Checked in Chromium (usage Megas, live usage, replay turns and sheets), no console errors.

### Memory.1 (battle worker memory)
- Long reported the game using more than 6 GB. The main thread holds about 0.2 GB; the rest is the battle workers.
- Two causes:
  - The opponent-build model (`productionBuildPrior` in `src/ai/doubles-build-posterior.mjs`) kept up to 256 results per worker at about 1.5 MB each, so each worker's live heap grew by about 6 MB a game towards 0.7 GB (measured after forced GC: 200 MB after 1 game, 370 MB after 30, 540 MB after 60).
  - With no heap limit, V8 let each worker's heap reach 1 to 1.4 GB before collecting garbage.
- Fixes:
  - The cache now keeps 32 results. On 40 games from a real career it played identical games at the same speed (79 s with 256, 78 s with 32, one thread), with 263 MB live heap instead of 433 MB, and it no longer grows.
  - Pool workers get a 768 MiB old-generation limit (`WORKER_HEAP_MB`, `POKEMON_WORKER_HEAP_MB` overrides, 0 for none). 512 MiB ran out of memory with the old cache.
- Measured on `circuit:career --plan first --events 1 --seed 1` (North America Local 1, 109 games) on a 4-core cloud container (Intel Xeon 2.30 GHz), sampling the process's memory every 2 s, with no `NODE_OPTIONS`:
  - 4 workers: peak 5.8 GB and average 4.1 GB before, peak 2.8 GB and average 2.5 GB after (117 s before, 110 s after).
  - 8 workers (the default on a 16-thread machine): peak 7.0 GB and average 4.8 GB before, peak 4.0 GB and average 3.4 GB after.
  - The results were the same each time (8th of 100 at 5-3). Before the fix, longer sessions grew further as the caches filled.
- `POKEMON_BATTLE_WORKERS` still sets the worker count; each worker now costs about 0.4 to 0.6 GB.

### Circuit UI.1 (battle and tournament screens)
- Long's list of improvements to the circuit career screens (P1 and P2 items, and the P3 usage stats).
- Battle scene (`public/doubles-ui.js`, rewritten readably): a field bar with weather, terrain, Trick Room and other field effects and the turns they have left, each side's Tailwind, screens and hazards with their turns, and a card per active Pokémon with its types, HP (your own as current/max), status, stat stages, volatile effects, item and ability. Your own Pokémon also show their Attack, Defense, Sp. Atk, Sp. Def and Speed with the stat stages applied, and each move's type, power and PP left.
  - Turn counts come from `src/battle/doubles-scene.mjs` (`createFieldTimers`), which reads the battle log: a condition started during turn T's moves counts T as its first turn, one started before turn 1 or after `|upkeep|` (a replacement's weather, say) starts with the next turn. Weather, terrain and screens last 8 turns when their setter holds the right rock, Terrain Extender or Light Clay. Checked against the pinned simulator: Tailwind set on turn 1 ends at the end of turn 4, Trick Room set on turn 1 at the end of turn 5.
  - `manualDetails` adds the request's PP, move types and targets, Mega Evolution and the opponents' known move types to the manual battle view.
- Action buttons: pick a move (coloured by type, with PP), then its target when it has more than one; Mega Evolve is a tick box; Switch is its own button that opens the bench to pick from. Forced replacements list the bench, with "Leave empty" when the other slot already took the only Pokémon left. Pokémon type tags are coloured by type everywhere.
- Event tab: "Next stage" says how many wins you need for Day 2, the top cut (the record that is safe and the bubble, at even odds per match) or the title, or the qualifier ladder's line; a CP payouts card lists the event's payouts by place with your current band highlighted. Standings keep players who dropped, with their final record and "dropped after R#" (only players who left before their day's last round). After your last match, and once the event is over, the Event tab keeps the final results, standings and bracket.
- Tournaments tab: every event of each kept season (yours, premier or all), with results, final standings (paged, with "Find me"), usage, and replays (yours and the top cut, or every game), plus "My games" for every game of yours. The replay viewer steps through the game turn by turn with the same scene as a live battle (`replayFrames`), a slider, play/pause and each turn's commentary.
- Usage (`src/circuit/usage.mjs`): for the whole field or the top cut, each Pokémon's share of teams, top cut count and average place, and its items, abilities, natures and moves. 24 ms for a 1,022-player Regional.
- Players tab: search by name, recently viewed, and a profile for any player (names are links on every page): region, nationality, tier, battling attributes and personality, CP and rank, Worlds status ("In a spot" while the season runs, "Qualified" once the field is drawn), CP by season, favourite Pokémon and teams, and tournament history with links to each event.
- Archive (`src/circuit/archive.mjs`): when an event closes, its final standings (place, record, team, the round a player dropped after) and bracket go to `<event>.field.json.gz` beside its replays (about 10 KB for a 1,022-player Regional), and a season's calendar, results, finishes, leaderboards and Worlds field go to `season.json.gz` when the next season starts. Past seasons' pages read them; the save is unchanged.
- The server adds `/api/events`, `/api/my-games`, `/api/final-standings`, `/api/usage`, `/api/player` and `/api/players`.
- Tests: `test/battle-scene.test.mjs` (field timers, manual details, replay frames, in `npm test`) and `test/circuit-pages.test.mjs` (payouts, the next-stage line, event records, usage, in `npm run test:circuit`); `test/circuit-ui.test.mjs` renders the new pages. `npm test`: 538 tests pass.
- Checked in Chromium on a real career (North America, 3 battle workers on a 4-core cloud container, Intel Xeon 2.30 GHz): a manual match through the new buttons (targets, switch menu, Mega tick, sun with its turns left, PP), then North America Local 1 played automatically in 51.9 s (7th of 104 at 6-1, +8 CP, before Circuit.7's top 8 cut for Locals), and the Event, Tournaments, usage, replay, profile and search pages, with no console errors.

### Circuit.7 (Locals cut to top 8)
- Locals now cut to top 8 instead of top 4 (Long's choice, 15 December), still after ceil(log2 N) Swiss rounds (7 for 65 to 128 players), as in Play! Pokémon events of that size. Simulated players now drop at 3 losses instead of 2, so 5-2 players are still in for the cut. Other events keep the general table in `src/circuit/formats.mjs`; `test/circuit-formats.test.mjs` pins the local format.
- Quick-resolve study on 104 North America and Europe Local fields from a generated season (97 players on average, 20 runs each; script in the project files under `circuit-design/locals-cut-study.mjs`), top 4 against top 8: 6-1 players missing the cut 45% against 0%; 5-2 players making it none against 11% (about 2 per event, on tiebreaks); the strongest player in the field makes the cut 32% against 52% and wins 15% against 16%; 189 against 268 matches per event (3 against 7 in the cut).
- CP is unchanged: the Local table already pays 5th to 8th, which now go to the quarterfinal losers instead of Swiss 5th to 8th.
- Time: an entered North America Local 1 (`circuit:career --plan first --events 1 --workers 4 --seed 1`, 4-core cloud container, Xeon 2.30 GHz) took 90 s with top 8 (45 real matches, 109 games) against 80 s with top 4 on the same machine (41 matches, 104 games), 0 failed battles. Skipped Locals stay fully quick-resolved.

### Team pool.2 (circuit players bring AI team pool teams)
- Circuit players now bring teams from the AI team pool (4,723 Regulation M-A teams from open-sheet Showdown tournament and top ladder games, Team pool.1) instead of the 890 replica teams, one team per player and event. The circuit career (Champions mode, `circuit:career`) and `circuit:season` use it; the human still brings their own team.
- Ratings: a team's rating is the sum of a rating per species (`data/circuit/team-pool-ratings.json`; cosmetic formes such as Vivillon patterns or Sinistcha-Masterpiece count as their base species, `battleSpecies` in `src/teams/team-pool.mjs`). Each pool team plays too few games to be rated alone. On the step 4 calibration games, species ratings already predicted results better than a rating per replica team (5-fold log loss 0.640 against 0.661), and items, moves or a per-team rating on top improved it by 0.0001 or less, while rating Mega Stone holders apart made it worse.
- Rating games: `npm run benchmark:team-pool` played 2,500 blocks of two Bo1 games between random pool teams (each side once as p1), every battling attribute 12, primary AI, open sheets: 5,000 games in 5,582 s on 4 workers of a 4-core cloud container (Intel Xeon 2.30 GHz), 1.12 s a game, 0 failures.
- `npm run fit:team-pool-ratings` fits species ratings to the pool games and the 6,000 calibration games: a rating per species shared by both, plus the pool teams' own part (their natures and spreads are guessed), with prior SDs picked by 5-fold cross-validation on the pool games. Log loss on held-out pool games: coin flip 0.6931, ratings from the calibration games alone 0.6528, pool games alone 0.6452, one rating for both 0.6450, shared plus the pool's own part 0.6439 (shared SD 25 Elo, own SD 15, the one kept). 200 species rated; Garchomp is best (+79 Elo), Hawlucha and Hatterene worst (-53, -52). Pool teams' ratings have SD 89 Elo (1st to 99th percentile -224 to +178), and a rating is off by 36 Elo on average (posterior SD), so the pool's true quality SD is about 96, wider than the replica teams' 77.
- Picking (`src/circuit/teams.mjs`, `pickTeamQuality` in `season.mjs`): a player brings the pool team whose rating is nearest a target built from their skill and the event's team draw, the same ones quick resolve uses. Because ratings are estimates, targets aim at a rating SD of 68 and a skill link of 0.90, so the picked teams' true quality has quick resolve's SD (77) and skill link (`teamSkillCorrelation` 0.8, Long's choice). Measured over two generated worlds and five events (85,000 picks each): true quality SD 77.2 and 77.1, skill link 0.801 and 0.800, and a link of 0.87 between a player's quick-resolve team quality and their real team. 4,587 and 4,575 of the 4,723 teams were used; the most used took 0.19% of picks. Teams with the same six species share picks (`teamTieBreak`). The replica picker picked by percentile of ratings shrunk to SD 42 from about 8-24 games each, so real teams followed skill much less than quick resolve assumed.
- Hybrid seasons with pool teams (`circuit:season --simulate hybrid --workers 4 --concurrency 8`, same container): seed 1 took 732 s (part of it alongside a test run) and seed 2 583 s, each about 343 real top-cut matches and 663 games, 0 failed battles, about 335 KB of replays, and about 225 different teams across the season's top cuts. Over both seasons' 1,326 real games, the favourite by attribute strength plus the picked teams' ratings was predicted to win 59.2% (no matchup swing; about 58.6% with it) and won 53.5%. The replica-team season of Circuit.5 had 56.8% predicted and 57.5% won by the same measure, with smaller rating gaps between top-cut teams (SD 32 Elo against 50 now). On the rating games the ratings are calibrated overall (out-of-fold slope 1.00 ± 0.05), and a rating that saturates for strong teams did not fit better; among games where both teams rate above average the slope is 0.75 ± 0.16. So real top cuts between strong players with strong teams look more even than quick resolve and the ratings say: an open question for a follow-up with strong trainers and strong teams.
- `data/circuit/team-ratings.json` (replica team ratings) is gone, and `fit:circuit-strength` no longer writes it: nothing uses it.
- Tests: `test/team-pool-ratings.test.mjs` (species ids, the rating game schedule, and the fit recovering species strengths from synthetic games, in `npm run test:circuit`); `test/circuit-simulate.test.mjs` checks the picker, that pool ratings cover the pool, and the picked teams' spread and skill link; the real-match test plays pool teams.

### Circuit.6b (circuit career screens)
- Second half of the sixth step of the competitive circuit: Champions mode (`npm start`) now plays the circuit career. Its save is `saves/circuit-regma.json` (save version 2) and replays go to `saves/circuit-replays/`. The Kanto Champions save is left untouched; `node server.mjs --kanto` still plays it, and demo and singles modes keep the Kanto career.
- `public/circuit-ui.js` adds the circuit pages to the app shell:
  - New career: name, where you live (any region, Japan with a note on its region lock) and nationality for your flag.
  - Home: CP and rank, Worlds status, your next event with "Advance to …", the road to Worlds (leaderboard rank, the CP of the last spot as things stand, direct invites, or the Japan path), news, your region's top 10 and your season.
  - Calendar: every event of the season with Register, Withdraw and Decline buttons, the reason when an event is closed to you (residents only, weekend taken, travel cap), winners and your finishes. Filters for home and premier events, all regions or your own, and event type.
  - Event: your event in progress with the format, your standing, your pairing and matches, paged standings ("Find me"), the bracket, "Play round", "Play to the end", manual or auto, and Drop between Swiss rounds.
  - Team: the existing team builder and library.
  - Rankings: paged CP leaderboards per region with Worlds places.
  - History: past seasons, your events with their top 8 and replays (yours and the top cut, or every game), and a replay viewer.
- The server adds `/api/leaderboard`, `/api/standings`, `/api/event` and `/api/replay?event&match&game` for the circuit pages.
- Manual matches: the battle header shows the round, game and score, and Forfeit concedes the whole match (its remaining games go to the opponent unplayed), as the button says.
- `npm run test:circuit` adds `test/circuit-ui.test.mjs`, which renders every page from a real career view and plays an event through the page buttons. Checked in Chromium: new career (North America and Japan), registration, advancing, a manual round with a forfeit, an automatic event, history, a replay, rankings and the team builder, with no console errors.

### Circuit.6a (circuit career core)
- First half of the sixth step of the competitive circuit: the human now has a career in the generated circuit, playable headless and saved as save version 2. The game's server and screens still run the Kanto career; the UI half (6b) switches the Champions mode over.
- The human joins the world as player `p` (`addHuman` in `src/circuit/world.mjs`), with a name, a residence (any region, Japan included) and a nationality for their flag. They never retire, drift or change tier. World generation, turnover and event entries never draw a random number for them, so the 17,000 generated players and everyone's entries are exactly the same with or without a human (tested). Until the human has battling attributes of their own, their unattended matches are played by a stand-in AI with every battling attribute at 12, and their quick-resolve team edge is 0 because they bring their own team.
- Registration (`src/circuit/season.mjs`): the human registers for events that have not opened yet, under the same rules as everyone else. Locals and the Japan qualifier are home only, a region-locked region's events take only its residents, one event a weekend (online events take none), and at most 3 Regionals or Internationals outside the home region. Registering counts events already registered for, so it never promises more than the rules allow later, and the rules are checked again when the event opens. The Japan Championships and Worlds are entered by qualifying, and the human may decline them. `entryStatus` says which events are open to them and why not; `SEASON_VERSION` is now 3.
- `src/circuit/career.mjs` holds the career state: the world, the season, the human's event in progress, their matches and finishes, past seasons, news and the team library (which now also finds the circuit human's registered team). Views for the game: the calendar with registrations and results, the event in progress (standings, the human's pairing, bracket), Worlds qualification (CP rank and the CP of the last spot as things stand, or the Japan path), paged leaderboards and standings, past events and the regions for the new-career screen.
- `src/circuit/controller.mjs` (`CircuitController`) plays the career with the same polling, progress and manual-battle protocol as the Kanto controller:
  - `advance` plays the season up to the human's next event with up to 8 events in flight on the battle pool, as `playSeason` does, then opens the human's event once every earlier one has closed. A team that is not legal stops the advance before the event opens.
  - `round` and `event` play the human's event a wave at a time (a Swiss round, a bracket wave or a ladder session). Their own match is manual (every choice from the battle view, forfeit concedes the game) or played by the stand-in, while the other simulated matches of the wave run on the workers. `drop` leaves the Swiss between rounds; until then the human is never dropped automatically.
  - `season` records the season and turns the world over into the next one.
  - The career is saved after every wave and every match of the human's, and during an advance every 15 s. A save made mid-advance holds events still in flight, which the next advance plays again from the start; a save made mid-round keeps the simulated matches that had finished. Tests resume from saves made mid-advance, between rounds and mid-round, and get the same season, results and matches as an uninterrupted career.
  - Replays go to `<replays>/<career id>/<season year>/<event id>.jsonl.gz`. The human's event writes one part per wave, merged when it closes, so a long event keeps its replays across restarts. `replay(event, match, game)` returns one game with its log.
- `npm run circuit:career` plays a career headless with real battles and prints how long each step took. Seed 1, a North America career registered for the first Local and the first Regional, on 4 workers of a 4-core cloud container (Intel Xeon 2.10 GHz):
  - A new career (17,000 generated players plus the human, and the first season) takes 0.2 s.
  - North America Local 1 (100 players, 7 Swiss rounds and a top 4) took 69 s: 36 real matches and 87 games (the human's matches, featured players' matches and the top cut). The stand-in finished 13th at 5-2.
  - Portland Regional (975 players, 9 rounds, a 4-round Day 2 and a top 8) took 964 s in 17 waves: 467 real matches and 1,139 games, 0.85 s a game, no failed battles. Day 1 rounds took 61 to 120 s each. The stand-in went 4-5 and finished 250th (60 CP). Its replays are 627 KB.
  - The rest of the season, skipped, took 1,169 s (668 games). The save is 7.4 MB of JSON and took 96 ms to write on average (124 saves).
  - The same season with the human skipping everything took 917 s through the career, against 982 s for `circuit:season --simulate hybrid` on the same machine, and crowned the same world champion: the controller's pipeline costs nothing extra, and a human who enters nothing changes nothing, real battles included. (Circuit.5's 822 s for this season was on a different container.)
- `npm run test:circuit` adds `test/circuit-career.test.mjs`: the human in the world and between seasons, every registration rule, entries with and without the human, a whole career with a stand-in battle engine (manual round with a forfeit, automatic events, replays, next season), resuming from saves, dropping, quick fidelity and the Japan path, and save checks.

### Team pool.1 (spread guesser and replay team pool)
- First step of the AI team pool: real Regulation M-A team sheets from open-sheet Showdown replays, with the natures and Stat Points the sheets hide filled in by a spread guesser. Nothing uses the pool yet; the circuit still brings replica teams (`src/circuit/teams.mjs`). Long decided not to add a Team Building attribute for now (backlog).
- `src/teams/spread-guesser.mjs`: `createSpreadGuesser({dex, mode})` and `guessTeam(sets, {seed})`.
  - Natures: the sheet's own, else the most common nature among known sets with the same species, item, ability and moves, then the same species and moves, the same species and item, the same species, else a role default. Natures are guessed, never drawn.
  - Stat Points: a real spread when a replica team registers the same set with the same nature, else the build model the AI uses to read opponents (`productionBuildPrior`), conditioned on the set and its teammates. `sample` (default) draws one of the model's listed spreads that spend at least 64 points (96% of replica sets spend all 66); `likely` takes the most probable. Each set draws from its own seeded stream, and sets that already carry Stat Points keep them.
- Accuracy (`npm run benchmark:spread-guesser`): 5,688 sets of the 948 replica teams in 5 held-out folds, with any team sharing four or more sets with a test team removed from training.

  | Mode | Nature on sheet | Nature right | Exact spread | Mean SP error per stat | Speed stat within 1 |
  |---|---|---|---|---|---|
  | sample | shown | 100% | 4.9% | 6.0 | 40.9% |
  | likely | shown | 100% | 17.7% | 5.0 | 55.6% |
  | sample | hidden | 39.5% | 5.5% | 6.2 | 21.3% |
  | likely | hidden | 39.5% | 14.4% | 5.5 | 27.2% |

  With replay sheets as nature evidence, as the pool builder uses them, natures are right more often: 61% on held-out M-A replay sheets that show natures (grouped by team, 5 folds), 66% when the whole set matched a known one.
- Battle test: each of 400 random pairs of importable replica teams played twice, each team once with guessed sets against the other's real sets; Bo1, open sheets, primary AI at 12 in every attribute. A team against its own real sets would score 50% by symmetry.

  | Guess | Games | Win rate vs real sets (95% CI) |
  |---|---|---|
  | Role spread (old fallback: 32 attack, 32 Speed or HP by base stats), real nature | 800 | 46.8% (43.5 to 50.1) |
  | Model, likely spread, real nature | 800 | 47.5% (44.2 to 50.8) |
  | Model, sampled spread, real nature | 800 | 49.6% (46.3 to 52.9) |
  | Model, sampled spread, nature hidden and guessed | 800 | 49.6% (46.3 to 52.9) |

  Natures and Stat Points are a small factor in this engine: missing ones do not stop real team sheets from being used.
- `npm run build:team-pool -- --replays <ots-format.jsonl.gz>` builds the pool. Sources: Showdown tournament games and the top quarter of rated ladder games by rating (`--ladder-top`); unrated challenges are left out. Each distinct team (same species, items, abilities and moves) is kept once with how often it was seen and won. Natures shown on any sheet teach the guesser. Teams the pinned validator rejects are left out and counted.
- Why tournament games too: Long asked for top-Elo open-sheet ladder teams, worried that ladder teams differ from tournament teams. 4,837 of the 7,295 M-A games in the replay files are Showdown tournament games, against 1,382 rated ladder games. Ladder species usage overlaps tournament usage by 84 to 86% at every M-A rating band, and top-Elo ladder play adds few teams: games rated 1500+ hold 238 distinct M-A teams. In M-C, 7,822 sheets rated 1500+ come from only 616 distinct teams, and their overlap with tournament usage falls to 68%.
- The first pool, `data/competitive/reg-ma/team-pool.json` (one team a line): 4,723 teams from 10,345 sheets (ladder cutoff rating 1361). 4,191 were seen in tournament games, 588 in ladder games, and 1,923 more than once. 25 were rejected for moves the pinned Champions format does not allow, such as Delphox with Eruption. Natures: 26% from the sheet, 74% guessed. Stat Points: 62% borrowed from a replica set, 38% from the model. It took 184 s on a 4-core cloud container.
- `src/teams/team-pool.mjs`: `loadTeamPool()` returns teams in the replica team shape (`{title, text, sets}`) plus games, wins, sources and each set's provenance.
- `test/spread-guesser.test.mjs` covers borrowed spreads, legal and fully spent guesses, kept sheet data and seeds, the nature fallbacks, the pool script's parsing, and the committed pool.

### Circuit.5 (engine integration)
- Fifth step of the competitive circuit: the matches people watch are now real battles. Every event mixes quick resolves with fully simulated best-of-1 and best-of-3 matches on the battle worker pool, and every simulated game keeps a replay. Nothing in the current career uses the circuit yet; the save and UI step connects the human player.
- `src/circuit/simulate.mjs`:
  - `simulateMatch` plays a match game by game with the primary AI. Each game is seeded from the match seed, and players swap sides each game (`a` is p1 in games 1 and 3). The sheet mode comes from the event's format, so circuit games no longer depend on the `POKEMON_TEAM_SHEET` environment variable. Every event is open sheet for now, so nothing is carried between the games of a closed-sheet Bo3 yet.
  - `simulationRule` decides which matches are real. In an event the human skips, the top cut is real, the Japan Championships' double elimination included. Locals and the Japan qualifier ladder are quick-resolved throughout. In an event the human enters, their own matches, Day 1 matches with a featured player (the top 5% of the field by strength, `simulation.featuredShare`), every Day 2 match and the top cut are real; a Japan resident's own ladder games too. The `quick` and `full` fidelities simulate nothing and everything.
  - `circuitEngine` plays events from the season with those rules, and `playSeason` keeps several events in flight on one pool, so top cuts from different weekends share the workers. A battle that fails falls back to quick resolve and is reported in `stats.errors`.
- Seasons can have several events open: `openEvent(..., {ahead: true})` opens the next event while earlier ones are still being played, and `closeEvent` takes events in any order. Entries never depend on results except at the Japan Championships and Worlds, which wait for every earlier event to close. Finishes stay in calendar order and a player keeps the invite of their earliest event, so a season played this way equals one played event by event (tested with events finishing out of order). `SEASON_VERSION` is now 2.
- Teams: until the AI team pool exists, each player brings one Regulation M-A replica team to an event and keeps it all event. `src/circuit/teams.mjs` picks the team at the same percentile among the fitted team ratings as the player's quick-resolve team quality in that event, so stronger players bring better teams (rank correlation above 0.6 between attribute strength and team rating in a test Regional) and real matches agree with quick resolve on who has the better team. `fit:circuit-strength` now also writes `data/circuit/team-ratings.json`: each replica team's rating from the calibration games (859 teams, SD 42 Elo after shrinkage; the 31 teams the games never used are left out). The replica team loader moved to `src/teams/replica-teams.mjs`.
- Replays: `src/circuit/replays.mjs` writes one gzipped JSON-lines file per event (`<dir>/<event id>.jsonl.gz`) with every simulated game's protocol log, players, teams, seed and winner, in play order. Replays stay out of the season state.
- `npm run circuit:season -- --simulate hybrid --workers 4 --replays <dir>` plays a season with real top cuts, as if the human skipped everything. World seed 1, season 2027, on 4 workers of a 4-core cloud container (Intel Xeon 2.10 GHz) with 8 events in flight:
  - It took 822 s. The season played 344 real matches (685 games, 1.20 s a game of wall time) and 108,147 quick resolves, with no failed battles.
  - The replays came to 32 event files and 391 KB gzipped, about 0.6 KB a game.
  - The design doc estimated about 690 games and 40 core-minutes; the games match, and the time is 55 core-minutes because top-cut players are strong and the AI thinks longer at high ratings.
  - The quick model agrees with the real games. Leaving out the per-match swing, it made the favourite (by strength and the event's team quality) a 60.1% pick per game, and the favourite won 57.2% of the 685 games.
- `npm run test:circuit` adds `test/circuit-simulate.test.mjs`. It covers team picking, the simulation rules on a 300-player Regional with Day 2, side swapping in a Bo3, a pipelined season against a sequential one, a hybrid season with a stand-in battle engine and its replay archive, and one real circuit game.

### Circuit.4 (quick-resolve calibration)
- Fourth step of the competitive circuit: quick resolve now plays like the battle engine. Its strength curves and swings are fitted to 6,000 games of the primary AI instead of being read off the single-attribute ladders. Nothing in the current career uses the circuit yet.
- `npm run benchmark:circuit-strength` plays blocks of four Bo1 games, open sheets, with the primary policy. Each block draws two random trainers (every battling attribute 1-20, personality 5-16) and two different Regulation M-A replica teams, then plays both team orders with each trainer on each side. A checkpoint after every block lets `--resume` continue a run. 1,500 blocks (seed 2027) took 4,296 s on 4 workers of a 4-core cloud container (Intel Xeon 2.10 GHz), 0.72 s a game, with no failed games.
- `npm run fit:circuit-strength` fits P(A wins) = logistic(S(A) − S(B) + side + team swing + pair swing). Curve shapes are compared by 5-fold cross-validation by block, and the best one is fitted with the swings by marginal likelihood (Gauss-Hermite quadrature). The team swing is then split into each team's own quality and the rest of the matchup, using a ridge on one coefficient per team picked by cross-validation. The fit takes 45 s and writes `data/circuit/strength-fit.json` (committed). `src/circuit/strength.mjs` loads it, and the provisional curves are the fallback.
- Cross-validated log loss per game:

  | Model | Log loss |
  |---|---|
  | Coin flip | 0.6931 |
  | Provisional curves as they were | 0.6810 |
  | Provisional curves, one fitted scale | 0.6738 |
  | Each attribute's provisional curve with its own scale (chosen) | 0.6736 |
  | Log-linear per attribute | 0.6750 |
  | Free knots at 1, 4, 8, 12, 16, 20 | 0.6752 |
  | Chosen curves plus each team's quality | 0.6639 |

  Out-of-fold predictions are well calibrated: games predicted at 46.1% were won 46.1% of the time, at 35.9% 34.3%, at 27.2% 30.1%.
- Fitted curves (Elo against rating 12, at ratings 1 / 4 / 8 / 20): Damage Calculation −167 / −37 / −6 / +27, Battle Knowledge −53 / −31 / −10 / +19, Prediction −27 / −25 / −3 / +15, Team Selection −46 / −26 / −1 / +4, Tactical Coordination −24 / −17 / −12 / +2. That is 0.35 (Tactical Coordination) to 0.92 (Team Selection) of each provisional curve. A trainer with 20 in everything is 67 Elo above one with 12 in everything (provisional: 99). The side advantage is 3 Elo, and personality moves results by less than 2 Elo a point (diagnostic only, not used).
- Swings: the team swing is 147 Elo and the trainer-pair swing 39. Of the team swing, each team's own quality has SD 77 Elo, and the rest of the matchup 98. Quick resolve now draws a player's team quality once per event (a player keeps their team all event, `teamQuality(event, id)`), and draws the rest (106 Elo with the pair swing) once per match, for every game of the match. A synthetic check with a known team quality of 75 Elo recovered it. The provisional model had one per-match swing of 70.
- `runSeason` resolves each event with `eventResolver(strength, ev, config)`, which keys the team draws on the event's seed. `strengthResolver` without an event draws both teams afresh each match, so a one-off match has the full 152 Elo swing.
- Stronger players bring better teams (Long's choice, 15 December): a player's team quality follows their skill with correlation 0.8 (`quickResolve.teamSkillCorrelation` in the config). `playerStrengths(world, config)` adds the part that follows skill, 0.8 × 77 Elo for each pool SD of attribute strength, and each event draws the rest (SD 46 Elo). The AI team pool should pick teams the same way; measure the correlation again once it does.
- The fitted engine alone is much more random than the design doc's tuning targets, and tying teams to skill closes the gap. With the provisional model the pool's strength SD was 91 Elo; it is 62 now. A pool top-1% player is about 116 Elo above the median player, while two teams differ by 109 Elo (SD) on top of a 106 Elo matchup swing. Over 80 NA Regionals (8 worlds) and 6 seasons:

  | Model | Top 1% of a Regional field: Day 2 / top 8 / wins the event | Pool top 1% at Worlds | Worlds top 8, median pool percentile |
  |---|---|---|---|
  | Design doc targets | 55-70% / 15-20% / about a third | | |
  | Provisional | 56% / 16% / 35% | 31% | 99.2 |
  | Calibrated, all swing per match | 34% / 8% / 14% | 20% | 98.0 |
  | Calibrated, team held for the event | 26% / 6% / 8% | 18% | 96.4 |
  | Calibrated, team quality follows skill (r = 0.5) | 43% / 12% / 28% | 27% | 99.3 |
  | Calibrated, team quality follows skill (r = 0.8, now) | 57% / 16% / 39% | 33% | 99.5 |

  The random replica teams are a large part of the swing. With r = 0.8 the last Worlds spot needs 402-420 CP in NA, 400-420 in EU and 420-432 in LA (provisional: 390-420, 384-436, 414-446), and grinders take 61% of NA's spots.
- A season still takes about 1.6 s with quick resolve. `test/circuit-strength.test.mjs` joins `npm run test:circuit`: the committed fit loads and its curves rise, the fitting tools recover known values, and a player's team quality holds for one event. A season test checks the team edge that follows skill. Report and fit: project files `circuit-calibration/`.

### Circuit.3 (season engine and headless CLI)
- Third step of the competitive circuit: a whole season, from the first Regional to Worlds, played headless with quick-resolved matches. Nothing in the current career uses it yet.
- `src/circuit/season.mjs`: `seasonCalendar` dates every event. Week 0 is the first Saturday of September before the season's year. NA, EU and LA each hold 9 Regionals from September to May, in the host cities listed in the config. The Internationals fall in November (LA), February (EU) and June (NA). Locals run from September to June and avoid their region's own Regional and International weekends. Japan's ladder qualifier closes at the end of May and its Championships are in June, with Worlds in August.
  - `openEvent` draws an event's entrants when it opens, and `closeEvent` records the finished tournament. `runSeason` loops the two, and `seasonSummary` reports on the result.
- Entry rules: attendance comes from the player's tier, and registration order (the last Swiss tiebreak) is drawn at random. Each player enters at most one event a weekend, and within a weekend the Internationals and Japan Championships take their players first, then Regionals, then Locals. The online qualifier never takes a weekend. Locals are for home residents only. Players may enter at most 3 Regionals or Internationals outside their region a season, Japan residents included. Japan's events take only Japan residents. An event with fewer than 4 entrants is cancelled.
- CP comes from the 2026 tables with kickers and counts on the home leaderboard with the best finish limits (3 premier, 6 Locals). Leaderboard ties go to the better single finish, then to a seeded draw. Regional winners and International top 4 get direct invites. The qualifier's top 128 play the Japan Championships, whose top 64 go to Worlds. The Worlds field is Japan's 64, then direct invites, then each region's CP list, skipping anyone already in.
- `src/circuit/strength.mjs` holds provisional strength for quick resolve. Each battling rating is worth what its win-rate ladder measured against rating 12, smoothed so it never falls as the rating rises. Each match adds a team matchup swing (SD 70 Elo). Step 4 (quick-resolve calibration) will replace these numbers with a fit to played games.
- Config: Regionals, Internationals and Japan events list their weeks (and host cities), Locals a span of weeks, and Worlds its week. Each tier gains a Japan qualifier entry chance (grinder 100%, regular 95%, casual 73%).
- Results over 6 world and season seeds, one season each:

  | Measure | NA | EU | LA | Japan |
  |---|---|---|---|---|
  | Regional field (target) | 1,011-1,038 (1,000) | 1,001-1,045 (1,000) | 367-393 (375) | |
  | International field (target) | 1,062-1,146 (1,100) | 1,086-1,167 (1,100) | 656-712 (650) | |
  | Local field (target) | 95-99 (100) | | 64-71 (70) | |
  | Qualifier field (target) | | | | 616-642 (640) |
  | CP of the last Worlds spot | 390-420 | 384-436 | 414-446 | |

  Worlds had 336-341 players: Japan's 64, 32-37 direct invites and 240 CP spots. Grinders took 58-68% of NA's CP spots. These match the design doc's Monte Carlo (about 400 / 410 / 435 CP and about 340 at Worlds).
- A season is 163 events and takes about 1.7 s on one thread of a 4-core cloud container. The season state is about 0.5 MB of JSON.
- Locals first spread over every weekend. That way the one-event-a-weekend rule cut NA Locals to 88 players on average, because Locals on Regional weekends lost the players at the Regional.
- Worlds follows the Swiss doc's table, like every event: about 340 players play 8 rounds, and 6-2 makes Day 2. The design doc's Worlds section quoted 9 rounds, from the one-line rule.
- Not in this step:
  - The human player's entries (save and UI step).
  - Fully simulated matches and top-cut replays (engine integration step).
  - Calibrated quick resolve (next step).
  - Keeping seasons in the save.
- `npm run circuit:season -- --seed 1 --seasons 2` plays seasons with world turnover between them. It prints fields against their targets, Worlds qualification by region and path, the big events' winners and the Worlds top 8. `test/circuit-season.test.mjs` joins `npm run test:circuit`.

### Circuit.2 (player pool generator)
- Second step of the competitive circuit: the generated world of players (design doc sections "Skill distribution", "Player pool" and "Names and nationalities"). Nothing in the current career uses it yet.
- `src/circuit/world.mjs`: `generateWorld(config, {seed, year})` makes the pool from `DEFAULT_CIRCUIT`: North America 6,900, Europe 6,900, Latin America 2,400 and Japan 800 residents, 17,000 in all, in about 140 ms. Each player has an id, given and family name, nationality, residence (their region), the five battling attributes, the five personality attributes and a commitment tier. The same seed and config give the same world.
- Skill: log-normal on 1-20 with median 6 and sigma 0.5. Talent z is shared by the five battling attributes and each adds its own draw (loading 0.8), so any two correlate at about 0.64 and players have profiles. Japan's median is shifted by +0.15 on the log scale (median 7). Seed 1: 13.8% of battling values are 3 or lower, 56.1% 6 or lower, 90.2% 11 or lower and 99.1% 19 or lower, as the design doc expects. Personality is drawn evenly from 5-16 (the Kanto trainers' range), independent of talent.
- Tiers: grinder 5.0%, regular 25.1%, casual 69.9% (seed 1). The grinder chance rises from 2% at the bottom of a region's talent to 14% at the top, the regular chance from 10% to 40%. Each tier's attendance rates are in the config for the season engine.
- Names (`data/circuit/names.json`, 29 KB): 12 tables by language (English, Spanish, Portuguese, German, French, Italian, Dutch, Polish, Swedish, Danish-Norwegian, Finnish, Japanese), each sized to the players who use it (English 187 given names and 204 family names, Finnish 50 and 60). 29 nationalities, some mixing tables: United States 88% English and 12% Spanish, Canada 80% English and 20% French, Switzerland German, French and Italian, Belgium Dutch and French, Argentina 20% Italian. Latin America's "other 4%" is Ecuador, Uruguay, Venezuela and Costa Rica, 1% each. 15% of players get a female given name, and Polish family names then take the feminine form (Kowalska). Commoner names come up a little more often; full names are unique among active players. A drawn name that matches a real player is kept (decided 14 December); nothing comes from replay data.
- Residence and nationality: 3% of each region's residents have another region's nationality (3.0% with seed 1). Residence sets the region and the Japan lock; nationality sets only the name and flag. `displayName` puts Japanese family names first when asked (the display setting), `flag` gives the flag emoji.
- Between seasons, `advanceWorld` retires 12% of players, refills each region with newcomers, lets talent drift (year-to-year correlation 0.97, each attribute's own draw 0.95) and draws 15% of tiers again. The pool keeps its shape: after 10 seasons talent still has mean 0 and SD 1.00, and grinders are 4.8% of the pool. One retirement rate for every tier: with 5% / 8% / 15% for grinders / regulars / casuals, grinders grew to 6.5% of the pool in 10 seasons. Retired players keep a short record for history.
- `battlerProfile(player)` gives the battle engine's profile. Players store talent and the per-attribute draws so skill can drift; the stored ratings are always their rounding (tested).
- Not in this step: teams (the season engine will assign them), visible ratings (they will come from results) and a compact save format. The world is about 6.9 MB as plain JSON; the save step will store it in columns.
- `npm run circuit:world -- --seed 1 --seasons 2` prints the pool by region, nationalities and the most talented players. `test/circuit-world.test.mjs` joins `npm run test:circuit`.

### Circuit.1 (tournament formats and circuit config)
- First step of the competitive circuit (design: "In-game competitive circuit design" and "Fast Swiss tournament format"). New modules in `src/circuit/`, pure functions over plain-data state, every random choice seeded from the event seed. Nothing in the current career uses them yet.
- `config.mjs`: the default circuit. North America and Europe (52 Locals of 100, 9 Regionals of 1,000, an International of 1,100, 90 Worlds spots each), Latin America (26 Locals of 70, 9 Regionals of 375, an International of 650, 60 spots) and region-locked Japan (a 640-player ladder qualifier, the 128-player Japan Championships, 64 spots). Real 2026 CP tables with kickers, best finish limits of 3 (Regionals and Internationals together) and 6 (Locals), a travel cap of 3 events outside the home region a season, and direct invites on top of the CP spots. `championshipPoints`, `countedPoints` and `validateCircuit`.
- `formats.mjs`: rounds and cut for any field size. Up to 256 players, ceil(log2 N) rounds and top 4 (top 8 above 160). Above 256, one round fewer (at most 10), X-2 to a 4-round Day 2 and top 8, as in the Swiss doc's table (its one-line general rule says ceil(log2 N); the table's simulated cut lines need one round fewer). `eventFormat` gives each event kind its format; the Japan Championships are 7 Bo1 Swiss rounds into a 64-player double elimination, Bo3 once 8 players remain.
- `match.mjs`: Bo1, Bo3 and Bo5 scored game by game, each game seeded from the match seed. A tied game can leave a match drawn (Swiss: 1 point; brackets: the higher seed advances). `quickMatch` resolves a match from a per-game win chance.
- `swiss.mjs`: Swiss with Day 2, drops (3 Day 1 losses with a Day 2, 3 total in Day 2, 2 without a Day 2; the human player can be kept in), byes and Opponents' Win % (25% floor) then OOWP tiebreaks. Pairing stays within score groups, avoids rematches and swaps a forced rematch with an earlier pair: a 1,000-player event had none.
- `bracket.mjs`: single elimination (1v8, 4v5, 2v7, 3v6) and double elimination with a grand final reset, losers dropping in reversed or half-swapped so the first drop-in round has no rematches. Placement bands (1, 2, 3-4, 5-8 or the losers-bracket rounds).
- `ladder.mjs`: an Elo ladder in sessions, matched by nearby rating, for the Japan qualifier.
- `tournament.mjs`: one event end to end (Swiss then cut, or ladder) with `nextMatches`, `reportMatch` and `tournamentPlacements`, plus `runTournament` and `quickResolver` for quick-resolved events. Quick-resolved with Elo strengths, a 1,000-player Regional takes about 3,000 matches and 45 ms; the Japan Championships take 448 Swiss and 126 or 127 bracket matches.
- `npm run test:circuit` (also part of `npm test`).

### Alpha.6.5.7.1 (Team Selection: lineup blunders)
- Team Selection measured for the first time with the current AI (`benchmark:team-selection`, new): it was flat. TS 20 minus TS 1 was +1.6 points (95% CI −3.7 to +6.9). TS only sets how sharply the preview scorer commits, picks at TS 1–12 are close to random over the 90 lineups, and within a matchup the scorer's score is worth only about +1.4 points of win rate per standard deviation.
- Lineup blunders (`src/ai/preview-blunders.mjs`): below TS 12 a trainer may bring one of the 15 worst lineups by the TS 20 ranking against this opponent. The chance falls by the same step from 100% at TS 1 to 0 at TS 12 (`blunderChance`). The roll comes from its own random stream (`src/battle/doubles-session.mjs`), so a game without a blunder picks exactly as before. Games count blunders in `aiStats.byPlayer[id].previewBlunders`.
- The primary `attributes` policy blunders (`previewBlunders: true`). New baseline `attributes-plan-tiers`: the 6.5.6.2 primary, without blunders. From TS 12 up the primary plays exactly like it (seeded-game test), so the TS 16 and TS 20 cells below are the unchanged games of the first ladder.
- Floor before building (benchmark only, 800 games each against TS 12): a TS 12 trainer forced into one of the scorer's 15 worst lineups won 41.1% (±4.5); one that left its Mega at home won 43.0% (±4.5).
- Win-rate ladder (`benchmark:team-selection`, Bo1 on random pairs of the 890 Regulation M-A replica teams that import unchanged, both sides on the primary, each side picking its own lineup, other attributes 12, 1,120 games per rating on the same 280 blocks, no errors):

  | Team Selection | 1 | 4 | 8 | 12 | 16 | 20 |
  |---|---|---|---|---|---|---|
  | Win rate against TS 12 | **42.9%** | 46.0% | 50.2% | 50% | 51.2% | 49.9% |
  | 95% CI | 39.2–46.6 | 42.0–49.9 | 46.3–54.1 | | 47.3–55.0 | 46.2–53.6 |
  | Chance of a blunder | 100% | 73% | 36% | 0% | 0% | 0% |
  | Before (no blunders) | 48.3% | 49.6% | 51.8% | 50% | 51.2% | 49.9% |

  TS 20 minus TS 1: +7.0 points (95% CI +1.9 to +12.0), against +1.6 before. The spread sits below TS 12, as with Tactical Coordination; TS 12–20 stay within noise.
- Game length is unchanged (6.8–6.9 turns on average in every cell); a blunder costs one extra preview ranking.
- Benchmark memory: game workers' heaps grow until garbage collection, so on a 16 GB machine run game benchmarks with `NODE_OPTIONS=--max-old-space-size=1200` (4 workers stayed near 5 GB; without it a run was killed for lack of memory).

### Alpha.6.5.6.2 (Tactical Coordination: plan-building tiers and first-instinct turns)
- Tactical Coordination now decides which two-Pokémon pairings a trainer thinks of (`src/ai/doubles-plan-tiers.mjs`, revision `plan-tiers-1`), the way Battle Knowledge unlocks mechanics. It acts on the quick score that ranks every legal plan and on the beam slots reserved for role pairings (`selectRefinedBeam` in `src/ai/doubles-alpha62-agent.mjs`):

  | TC | Tier | Pairings the trainer thinks of |
  |---|---|---|
  | 1–4 | Basics | Each Pokémon's best moves, combined. Reserved slots: Protect + attack, switch + attack. |
  | 5–8 | Focus | + focus fire: combined-KO bonus and overkill penalty in the quick score, both into one target, Protect to dodge the partner's spread move |
  | 9–12 | Support | + Fake Out, redirection, Helping Hand, Wide Guard or Taunt with an attack |
  | 13–20 | Speed | + Tailwind, Trick Room, weather, speed drops or setup with an attack (every pairing, as in 6.5.6.1) |

  A pairing a trainer does not think of gets no reserved slot and no place among the kinds of plan the beam keeps for variety: it reaches the beam only on its quick score. Every trainer still simulates 12 plans.
- First-instinct turns: each move turn, with a chance that falls by the same step from 20% at TC 1 to 0 at TC 20 (`instinctChance`), the trainer plays the plan with the best quick score, its tier's pair terms included, without simulating the turn. The roll comes from its own random stream (`src/battle/doubles-session.mjs`), and a read decides again with the same roll, so a turn without one plays exactly as before. Battle stats count them (`instinctTurns`).
- The primary `attributes` policy uses both (`planTiers: true, instinctTurns: true`). New baselines: `attributes-counterplay` (the 6.5.6.1 primary; Tactical Coordination cycles now use it as the control, see CLAUDE.md), and `attributes-instinct-50` and `-100`, the 6.5.6.1 primary on first instinct half the time or always (benchmarks only).
  - At TC 20 the primary plays exactly like `attributes-counterplay`, and at TC 1 `attributes-counterplay` still plays exactly like `attributes-beam-coordination` (seeded-game tests).
- The tiers alone did not widen TC (ladder below, "tiers only" row): TC 1 picked a different plan in half the frozen states but won as often. The turn simulator picks a plan about as good from whichever 12 plans reach it, as with the beam size in 6.5.6.1. Thinking the turn through is what matters (`benchmark:evaluator-diagnostics`, TC 12 against `attributes-counterplay` at TC 12, 288 games per column, seed 2027, no errors):

  | | Every turn simulated (control mirror) | First instinct on half the turns | First instinct every turn |
  |---|---|---|---|
  | Win rate | 50% | 30.2% (24.9–35.5) | 22.9% (18.1–27.8) |
  | Decision time, mean (control) | | 99 ms (131 ms) | 68 ms (126 ms) |

  Up to half the turns, each 10% on first instinct costs about 4 points, so the chance sets the spread. 20% at TC 1 aims at the proposal's 10 points.
- Win-rate ladder (`benchmark:attributes --attribute tacticalCoordination`, both sides on the new primary, ratings against TC 12, other attributes at 12, 420 games per rating, 2,520 games, no errors, no early stop):

  | Tactical Coordination | 1 | 4 | 8 | 12 | 16 | 20 |
  |---|---|---|---|---|---|---|
  | Win rate against TC 12 | **40.2%** | **43.1%** | 45.2% | 50% | 46.9% | 50.7% |
  | 95% CI | 34.1–46.3 | 36.9–49.3 | 40.2–50.3 | | 42.4–51.4 | 45.6–55.8 |
  | Chance of a first-instinct turn | 20% | 17% | 13% | 8% | 4% | 0% |
  | Tiers only (no first-instinct turns) | 49.3% | 51.7% | 48.8% | 50% | 46.7% | 50.5% |
  | 6.5.6.1 | 45.0% | 49.5% | 50.2% | 50% | 47.1% | 50.5% |

  TC 20 minus TC 1: +10.5 points (95% CI +2.1 to +18.9), against +1.2 with the tiers only and +5.5 in 6.5.6.1. That is the proposal's 10-point target and the spread of Prediction (+9.8). The rise is steady up to TC 12; above it the instinct chance is small and the cells are within noise.
- Diagnostics against the 6.5.6.1 primary (`benchmark:evaluator-diagnostics --policies attributes --control-policy attributes-counterplay --tc 1,12,20`, DC 12, BK 12, P12, control at TC 12, open sheets, no choice noise, 576 games per column over seeds 2027 and 9091, no errors):

  | | TC 1 | TC 12 | TC 20 |
  |---|---|---|---|
  | Win rate | **38.9%** (34.9–42.9) | 48.8% (44.7–52.9) | 49.0% (44.9–53.0) |
  | Tiers only | 44.4% (40.4–48.5) | 49.5% (45.4–53.6) | 49.0% (44.9–53.0) |
  | KO forecast / fainted | 36.1% / 21.0% | 34.5% / 21.0% | 32.3% / 20.9% |
  | KO forecast on Pokémon that Protected | 56% | 53% | 50% |
  | Single-target attacks into a Protect or switch | 30.4% | 30.2% | 28.3% |
  | Double-targets | 15.6% | 11.2% | 10.3% |
  | Decision time, mean (control) | 112 ms (127) | 121 ms (125) | 126 ms (125) |

  TC 20 plays the same games as with the tiers only, as it should. A TC 1 trainer loses 11 points to the 6.5.6.1 AI: on first-instinct turns it skips the counterplay check (more KO forecasts on Pokémon that Protect), and without the overkill penalty it puts both attacks into one target more often.
- Simulation time: 4 workers on a 4-core 2.3 GHz Xeon (not the machine of 6.5.6.1, so compare only within this entry). A first-instinct turn simulates one plan instead of 12, so low ratings decide faster: in the diagnostics a TC 1 trainer decided in 112 ms on average against 127 ms for the control in the same games, and a trainer on first instinct every turn in 68 ms against 126. At TC 20 nothing changes. A diagnostics seed (864 games) took 8.8 and 9.6 minutes, against 10.0 and 9.9 with the tiers only. The ladder took 29.9 minutes (2,520 games), with other benchmarks sharing the machine for its first cells.
- What this shows:
  - Tactical Coordination now separates trainers by about 10 points, through how often a trainer thinks the turn through rather than through which plans it considers. The tiers alone changed half of TC 1's choices but cost it nothing, because the turn simulator picks a good plan from whatever reaches it.
  - The spread sits below TC 12. From TC 12 to 20 the ladder and the diagnostics are within noise, as the counterplay check saturated in 6.5.6.1. If the top of the scale needs more room, the threat-aware tilt (raise a threatened Pokémon's Protect or switch chance by the threat it faces) is the next lever.

### Alpha.6.5.6.1 (Tactical Coordination: counterplay check)
- Tactical Coordination now sets how hard a trainer checks each plan against the opponent's best answers (`counterplayWeights` in `src/ai/doubles-alpha62-agent.mjs`). Each plan is still simulated against the opponent response pairs that Prediction expects, but the pairs that leave the plan below its own average get more weight: w′ = w·exp(−β(v − v̄)), renormalised to the same total, where v is the linear part of the plan's score against that pair. Speed hypotheses and tie orders of one pair are averaged first, so only the opponent's choices are re-weighted. A plan that only works if its target stays in and does not Protect now scores what it is worth.
  - β = `counterplayWeight` × (TC − 1)/19 (`src/ai/doubles-tuning.mjs`): 0 at TC 1, 2 at TC 20, the same step at every point. The weight 2 comes from the sweep below.
- Every rating simulates the same 12 plans (`fixedBeam`, the old TC 1 beam). Before, Tactical Coordination only set the beam (12 plans at TC 1, 23 at TC 12, 32 at TC 20) and half the choice noise, and a wider beam lowered score regret but won nothing (probe below). TC still sets half the choice noise. The tuning's `noviceBeam` and `eliteBeam`, including the `gentle` and `challenging` presets' beams, now apply only to baselines.
- The primary `attributes` policy uses both (`counterplay: true, fixedBeam: 12`). New baselines: `attributes-beam-coordination` (the 6.5.5.5 primary; Tactical Coordination cycles use it as the control, see CLAUDE.md), `attributes-beam-12`, and the sweep policies `attributes-counterplay-05`, `-1`, `-2` and `-4` (a fixed β at every rating, benchmarks only).
  - At TC 1 the primary plays exactly like the 6.5.5.5 primary: a seeded game has identical logs (`test/tactical-coordination.test.mjs`). `attributes-beam-coordination` also gives the same logs as `attributes` on develop for seeds 3 and 8.
- `benchmark:evaluator-diagnostics` takes `--tc` (the test player only; the control stays at TC 12) and reports `dodges`: the test player's single-target attacks whose target Protected or switched, and its double-targets. Forecasts keep the response model's weights, so they stay comparable across ratings; so does the attribute ladder's joint prediction metric.
- Before (develop, 6.5.5.5; `benchmark:attributes --attribute tacticalCoordination`, 300 games per rating): TC 1 54.0% (95% CI 47.6–60.4) and TC 20 50.7% (46.0–55.4) against TC 12. TC 20 minus TC 1: −3.3 points (−10.9 to +4.2).
- Counterplay weight sweep (`benchmark:evaluator-diagnostics`, DC 12, BK 12, P12, TC 12, open sheets, no choice noise, against `attributes-beam-coordination` at TC 12, 288 games per column, seed 2027, no errors; only the test player is scored):

  | | No check (control mirror) | β 0.5 | β 1 | β 2 | β 4 | 12-plan beam, no check |
  |---|---|---|---|---|---|---|
  | Win rate (95% CI ±5.8) | 50.0% | 53.5% | 52.8% | 53.5% | 51.4% | 49.0% |
  | KO forecast / fainted | 36.6% / 23.0% | 35.8 / 22.6 | 33.6 / 21.7 | 30.8 / 21.9 | 28.7 / 21.1 | 36.2 / 22.4 |
  | KO forecast on Pokémon that Protected | 58% | 59% | 51% | 46% | 41% | 57% |
  | Single-target attacks into a Protect or switch | 25.9% | 26.6% | 24.0% | 24.7% | 20.1% | 24.3% |
  | Decision time (mean) | 151 ms | 146 ms | 147 ms | 146 ms | 152 ms | 113 ms |

  β = 2 ties for the best win rate and cuts the KO over-forecast by a third. No value wins significantly more than no check: β 0.5 to 2 all gain about 3 points, inside the interval. The 12-plan beam loses nothing and decides a quarter faster.
- Win-rate ladder (`benchmark:attributes --attribute tacticalCoordination`, both sides on the new primary, ratings against TC 12, other attributes at 12, 420 games per rating, 2,520 games, no errors, no early stop):

  | Tactical Coordination | 1 | 4 | 8 | 12 | 16 | 20 |
  |---|---|---|---|---|---|---|
  | Win rate against TC 12 | 45.0% | 49.5% | 50.2% | 50% | 47.1% | 50.5% |
  | 95% CI | 39.4–50.6 | 44.3–54.7 | 45.7–54.8 | | 43.2–51.1 | 45.9–55.1 |
  | Before (6.5.5.5) | 54.0% | | | 50% | | 50.7% |

  TC 20 minus TC 1: +5.5 points (95% CI −2.1 to +13.0), against −3.3 before. The gain saturates early: from TC 4 (β 0.3) a trainer wins about as often as at TC 20, which matches the sweep (β 0.5 to 2 alike). In the frozen states, TC 1 changes the deterministic choice of the TC 12 mirror in 37% of cases, TC 4 in 27%, TC 20 in 13%.
- Diagnostics against the previous primary (`benchmark:evaluator-diagnostics --policies attributes --control-policy attributes-beam-coordination --tc 1,12,20`, DC 12, BK 12, P12, control at TC 12, open sheets, 576 games per column over seeds 2027 and 9091, no errors):

  | | TC 1 | TC 12 | TC 20 |
  |---|---|---|---|
  | Win rate | 49.8% (45.7–53.9) | 50.9% (46.8–55.0) | 52.8% (48.7–56.9) |
  | KO forecast / fainted (6.5.5.5 at TC 12: 36.6% / 23.0%) | 36.2% / 22.7% | 32.6% / 21.7% | 31.9% / 22.3% |
  | KO forecast on Pokémon that Protected | 56% | 49% | 48% |
  | Single-target attacks into a Protect or switch | 26.1% | 23.1% | 22.9% |
  | Decision time, mean (control) | 111 ms (150) | 111 ms (146) | 117 ms (153) |

  The new primary wins at least as often as the 6.5.5.5 primary and decides about a quarter faster. Its TC 1 column is the same games as `attributes-beam-12` in the sweep for seed 2027 (49.0% there), as it should be.
- Simulation time (4 workers on a 4-core 2.1 GHz Xeon): games are about a quarter faster. TC 12 mirror games took 2.75 s on average against 3.68 s before (0.38 s per turn against 0.54). The 2,520-game ladder took 25.9 minutes (0.62 s per game); before, the 900-game probe took 12.6 (0.84 s per game). The saving comes from the fixed beam; the counterplay check adds no measurable decision time.
- What this shows:
  - The counterplay check makes the plans more honest: the KO over-forecast falls by a fifth at TC 12 and almost a third at TC 20, and fewer attacks go into a Protect or a switch. It wins a few points, but the gain saturates by about TC 4, so TC 4 to 20 play about equally well.
  - The rest of a useful TC spread has to come from plan building (6.5.6.2) or multi-turn speed control (6.5.6.3).

### Alpha.6.5.5.5 (Switching attribute removed)
- Switching is no longer a battle attribute. Trainer profiles have five battle ratings: Damage Calculation, Battle Knowledge, Prediction, Team Selection and Tactical Coordination. The personality attribute Switching Tendency is unchanged.
- Saved profiles move to version 4 and drop the rating on load. The legacy singles profile drops it too. Other ratings are unchanged, and new trainers get the same seeded ratings as before (one random draw is skipped where the rating used to be).
- The AI values a switch's matchup gain and Parting Shot as a rating-10 trainer did before (`neutralSkill` in `src/ai/doubles-tuning.mjs`; fixed at 9/19 in the `attributes-v4` baseline). Trainers rated 10 play exactly as before: three fixed-seed games of `attributes` against `attributes-v5` have identical logs. Trainers rated higher or lower now switch like a rating-10 trainer.
- The battling-group attribute benchmark (`benchmark:attributes`) now has 21 cells, 12,600 games by default.
- `preview.html` is rebuilt from the current sources.

### Alpha.6.5.5.4 (Prediction reads)
- Each move turn, a trainer may read the opposing trainer: it learns the opponent's first instinct, the choice the opponent makes before any read of its own, and decides again knowing it. The chance rises by the same step at every Prediction point, from 0% at P1 to 25% at P20 (`readChance` in `src/ai/doubles-prediction-ladder.mjs`), so every point counts.
  - Every AI side publishes its first instinct before anyone reads (`src/battle/doubles-session.mjs`), so two readers never wait on each other. A read can be wrong when the opponent reads too and changes its mind.
  - No reads of a person's choice or of a prediction oracle. The roll comes from its own random stream, so a turn without a read plays exactly as before.
- The primary `attributes` policy reads (`predictionReads`). New baseline `attributes-ladder-prediction`: the 6.5.5.3 primary, without reads. Prediction cycles now use it as the control (CLAUDE.md).
- Win-rate ladder (`benchmark:attributes --attribute prediction`, both sides reading, ratings against Prediction 12, other attributes at 12, 420 games per rating, 2,520 games, no errors; report `reports/alpha6554-prediction-reads.json`):

  | Prediction | 1 | 4 | 8 | 12 | 16 | 20 |
  |---|---|---|---|---|---|---|
  | Win rate against P12, with reads | **44.0%** | **42.1%** | 51.4% | 50% | 52.4% | **53.8%** |
  | 95% CI | 38.4–49.7 | 36.4–47.9 | 45.5–57.4 | | 46.3–58.4 | 47.9–59.7 |
  | Without reads (6.5.5.3) | 48.3% | 47.1% | 56.9% | 50% | 47.9% | 49.3% |

  P20 minus P1: +9.8 points (95% CI +1.8 to +17.7), against +1.0 without reads. That is about the spread of Battle Knowledge (BK 1 39%, BK 20 54% against BK 12).
- Diagnostics (DC 12, BK 12, open sheets, against `attributes-ladder-prediction` at P12, which never reads; 576 games per column over seeds 2027 and 9091):

  | | P12 | P20 |
  |---|---|---|
  | Win rate | 55.4% (51.3–59.4) | 61.1% (57.1–65.1) |
  | Opponent prediction log loss (6.5.5.3: 1.18 / 1.15) | 1.08 | 0.84 |
  | Top-1 | 55.5% | 63.5% |
  | Decision time mean, with the second decision on read turns | 110 ms (control 104 ms) | 118 ms (control 105 ms) |

- Simulation time: reads add about 6% to decision time at P12 and 12% at P20. The 2,520-game ladder took 38.5 minutes on four workers, against 38.8 without reads, so game time is unchanged within run-to-run noise.

### Alpha.6.5.5.3.1 (partly correct read test, benchmarks only)
- New benchmark-only policies `attributes-predict-blend-10`, `-25` and `-50`: the primary AI with the opponent's submitted action mixed into its own prediction at 10%, 25% or 50% (`oracleBlend`). They measure how much a more accurate prediction would be worth.
- Results (DC 12, BK 12, Prediction 12, against `attributes-fitted-prediction` at P12, 576 games per column, seed 2027, no errors):

  | Real action mixed in | 0% (primary) | 10% | 25% | 50% | 100% (oracle) |
  |---|---|---|---|---|---|
  | Opponent prediction log loss | 1.239 | 0.926 | 0.678 | 0.386 | 0 |
  | Top-1 | 48.9% | 60.5% | 85.4% | 100% | 100% |
  | Win rate | 51.0% | 56.8% | 62.2% | 71.5% | 78.5% |
  | 95% CI | 46.9–55.1 | 52.8–60.8 | 58.2–66.2 | 67.8–75.2 | 75.1–81.9 |

- What this shows:
  - The action selector uses better predictions well: win rate rises smoothly with accuracy.
  - The accuracy needed is out of reach from public information. All the replay work gained 0.27 in log loss over a uniform guess (M-D), and the last step (neural) 0.016; the 10% column is another 0.31 better than the primary.
  - So the Prediction ladder (6.5.5.3) changes how well a trainer reads the board, but hardly what it wins.

### Alpha.6.5.5.3 (Prediction ladder)
- Prediction now decides which fitted response model a trainer reads opponents with (`src/ai/doubles-prediction-ladder.mjs`, revision `prediction-ladder-1`). Each tier's model was fitted on the same replays (Reg M-A to M-C) with only the evidence that tier knows (`fit:response-model --tiers`, `data/response-model/prediction-tiers.json`):

  | Prediction | Tier | What the trainer reads | M-D top-1 / log loss |
  |---|---|---|---|
  | 1–2 | Novice | Expects an attack, chosen by what it would do. Never expects Protect, support moves or a switch. | 37.6% / 3.28 |
  | 3–4 | Habits | How often players use each kind of move, not when. | 28.5% / 1.58 |
  | 5–8 | Threats | + what each move would do, and who is in danger. | 38.0% / 1.47 |
  | 9–12 | Turn | + turn and history: Protect streaks, Fake Out only on the first turn, Tailwind already up. | 41.7% / 1.38 |
  | 13–15 | Full | + speed order, HP and boosts (the 6.5.5.2 model). | 43.4% / 1.356 |
  | 16–20 | Expert | The neural model: how the factors combine. | 44.5% / 1.339 |

- Responses are kept by probability share instead of a count: the likeliest responses until they cover 75% (P1) to 97% (P20) of each Pokémon's response probability, at most 8. This fixes the switch under-forecast of 6.5.5.2.1. predictionTendency and the coverage target are unchanged.
- The primary `attributes` policy uses the ladder (`responseModel: 'ladder'`). New baseline `attributes-fitted-prediction`: the 6.5.5.2.1 primary (full model at every rating, count cap). Prediction cycles now use it as the control (CLAUDE.md).
- Diagnostics (DC 12, BK 12, open sheets, against the 6.5.5.2.1 AI at Prediction 12, 144 games per column, seed 2027):

  | | P1 | P4 | P8 | P12 | P15 | P20 |
  |---|---|---|---|---|---|---|
  | Opponent prediction log loss | 2.326 | 1.629 | 1.330 | 1.181 | 1.149 | **1.148** |
  | Real choice given 0% | 28.3% | 6.8% | 5.0% | 1.8% | 0.9% | **0.3%** |
  | Protect forecast / realised | 0% / 15.5% | 16.4% / 19.2% | 14.1% / 13.8% | 13.1% / 17.1% | 12.8% / 16.1% | 13.1% / 17.5% |
  | Switch forecast / realised | 0% / 6.5% | 0.8% / 6.4% | 3.7% / 6.7% | 3.8% / 5.6% | 5.4% / 6.0% | **6.3% / 6.1%** |
  | Real response pair reached the simulation | 46.4% | 71.5% | 80.6% | 86.1% | 88.2% | **91.3%** |
  | Opposing KO forecast / realised | 46.8% / 22.0% | 43.1% / 24.7% | 35.2% / 22.1% | 36.4% / 22.0% | 37.1% / 23.3% | 36.8% / 23.3% |
  | Win rate | 48.6% | 54.9% | 45.1% | 45.8% | 48.6% | 53.5% |
  | Decision time mean | 103 ms | 109 ms | 133 ms | 128 ms | 113 ms | 111 ms |

- Win-rate ladder (`benchmark:attributes --attribute prediction`, ratings against Prediction 12, other attributes at 12, 420 games per rating, 2,520 games, no errors; report `reports/alpha6553-prediction-ladder.json`):

  | Prediction | 1 | 4 | 8 | 12 | 16 | 20 |
  |---|---|---|---|---|---|---|
  | Win rate against P12 | 48.3% | 47.1% | 56.9% | 50% | 47.9% | 49.3% |
  | 95% CI | 42.9–53.7 | 41.1–53.1 | 52.4–61.4 | | 42.7–53.0 | 43.9–54.7 |
  | Frozen states where the choice differs from P12 | 33% | 27% | 20% | | 10% | 7% |

  P20 minus P1: +1.0 points (95% CI −6.6 to +8.5). The 6.5.5.1 ladder was flat too (51.4%, 51.9%, 51.7%, 48.3%, 50.7%).
- What this shows:
  - The ladder means what it says: every step up reads opponents better, and at P20 the forecast switch and Protect rates match what the opponent does. A novice really never sees Protect coming.
  - The tiers change choices (a third of frozen states at P1), but not results: no rating wins measurably more. P8 is the one cell above 50%, with no trend around it and 45.1% in the diagnostics, so it reads as chance.
  - Better probabilities over responses do not yet turn into better choices. Knowing the exact response is worth a lot (the oracle wins 87.5%), but the model is right about half the time, and the action selector averages over responses rather than going for a read.

### Alpha.6.5.5.2.1 (fitted response model in the AI)
- The primary `attributes` policy now predicts opposing responses with the fitted Pokémon response model (`responseModel: 'linear'`, `src/ai/doubles-response-model.mjs`):
  - For each opposing Pokémon it builds the same name-free features as the replay pipeline, from the trainer's own view and damage estimator, and gives every option (a move or a switch) its probability. The hand-set rules now only split a move's probability between its targets.
  - Every brought reserve can switch in. One not seen yet counts with the chance it was brought, (4 − seen) / (6 − seen). Guessed moves (closed sheets) keep the rules' .3. Protect streaks read the turn of each slot's last move from the log.
  - predictionTendency still tilts non-attacking responses (×.7 to ×1.3). Prediction still sets how many responses per Pokémon are kept (2 to 6) and the coverage target (80% to 95%).
  - The neural model is available as `responseModel: 'neural'`.
- New baseline `attributes-rules-prediction`: the 6.5.5.1 primary, with the hand-set rules. Prediction cycles now use it as the control (CLAUDE.md).
- `fit:response-model --tiers` fits candidate Prediction ladder tiers, each on only the feature groups that tier knows (`RESPONSE_FEATURE_GROUPS`: damage, threat, history, speed, condition).
- Diagnostics (DC 12, BK 12, open sheets, no choice noise, against the 6.5.5.1 AI at Prediction 12, 144 games per column, seed 2027):

  | | 6.5.5.1 AI, P12 | New P1 | New P12 | New P20 | Prediction oracle |
  |---|---|---|---|---|---|
  | Opponent prediction log loss | 1.461 | 2.220 | **1.294** | 1.150 | 0 |
  | Top-1 | 50.9% | 51.8% | 51.2% | 53.2% | 100% |
  | Real choice given 0% | 6.2% | 26.5% | 4.8% | 1.1% | 0% |
  | Protect forecast / realised (ECE) | 7.4% / 16.6% (.103) | 13.0% / 16.0% (.090) | **14.2% / 16.4% (.029)** | 13.4% / 17.1% (.037) | |
  | Switch forecast / realised | 6.4% / 6.2% | 0.5% / 6.0% | 1.9% / 6.0% | 4.5% / 5.4% | |
  | Real response pair reached the simulation | 70.7% | 49.9% | **84.4%** | 90.8% | 99.6% |
  | Opposing KO forecast / realised (ECE) | 41.0% / 22.5% (.198) | 36.8% / 20.1% (.178) | 37.1% / 22.7% (.154) | 36.8% / 22.5% (.154) | 34.6% / 32.1% (.039) |
  | Win rate against the 6.5.5.1 AI | 50.0% | 45.8% | 54.2% | 54.2% | 87.5% |
  | Decision time mean / p95 | 102 / 242 ms | 88 / 215 ms | 106 / 259 ms | 117 / 279 ms | 67 / 166 ms |

  432 more P12 games on three new seeds: 50.0%, 46.5%, 52.1%. Pooled over 576 games, P12 wins 50.7% (95% CI 46.6–54.8%).
- What this shows:
  - The model predicts the opponent better in battle: Protect is now forecast at about its real rate, the real response pair reaches the simulation 84% of the time instead of 71%, and the KO over-forecast shrinks (41% to 37% against 23% realised).
  - It does not win more yet. The benchmark opponent is the AI, not a human, so the model's human habits only partly apply (the AI switches 6% of the time; humans 15%). Knowing the exact response is worth a lot (the oracle wins 87.5%), but a better probability over responses does not yet change choices.
  - Switches are under-forecast (1.9% against 6%) because the count cap on kept responses cuts low-probability options. The Prediction ladder (6.5.5.3) should cap by probability share instead.

### Alpha.6.5.5.2 (Pokémon response model, trained on replays)
- New name-free response features (`src/ai/doubles-response-features.mjs`, revision `response-features-2`). For each option an opposing Pokémon has (its legal sheet moves, and switches), they describe:
  - What the move does, in 14 kinds: attack, Protect, redirection, Fake Out, speed control, setup, pivot, heal, Helping Hand, Wide/Quick Guard, field, disruption, status, switch.
  - The situation, in 49 features: damage and KO estimates from the project's estimator, the threat to the Pokémon and its partner, speed order and priority, history (Protect streak, Fake Out eligibility, repeats), turn and HP.
  - No species, move or player names, so the model carries over to new regulations.
- New scripts:
  - `replays:download` lists and downloads public Showdown replays, keeps non-bot open-sheet games, strips account names and chat, and resumes where it stopped.
  - `replays:decisions` turns each game into one decision per active Pokémon per turn, seen from the opponent's public view. With `--rules` it also records the current AI's probabilities for each option.
  - A Pokémon that fainted or flinched before acting is now a partial label: it chose a move no faster than the move that hit it, so not Protect, Fake Out or a switch. Dropping those turns, as before, over-counts Protect.
  - `fit:response-model` fits a conditional logit (one weight per feature) by Newton's method. Options: a small neural variant, a learning curve, feature ablation, and a split by Pokémon seen or new in training.
- Data: every non-bot Bo1 replay of Reg M-A to M-D on replay.pokemonshowdown.com (611,609 checked). Open-sheet games: 7,296 M-A, 5,883 M-B, 17,616 M-C, 2,094 M-D.
  - Training, M-A to M-C: 30,657 games, 759,773 decisions plus 90,541 partial.
  - Test, M-D only, a regulation the model never saw: 2,090 games, 53,948 decisions plus 5,639 partial.
- The model is saved in `data/response-model/response-model.json` (linear) and `response-model-mlp.json` (32 hidden units). Report: `reports/alpha6552-response-model.json`. The AI does not use it yet.
- Results on M-D:

  | | Uniform | Move kind only | Current rules (P12) | Fitted model | Small neural |
  |---|---|---|---|---|---|
  | Log loss per decision | 1.621 | 1.582 | 2.444 (1.504 mixed 60% with uniform) | **1.356** | 1.339 |
  | Log loss with fainted-first turns | 1.518 | 1.463 | 2.225 (1.393 mixed) | **1.260** | 1.247 |
  | Top-1 accuracy | 26.9% | 28.5% | 38.7% | **43.4%** | 44.5% |
  | Chosen option given 0% | | | 21.1% | none | none |
  | Protect forecast (19.4% realised on fully observed turns) | | | 10.2% | **17.2%** | 17.3% |

- What this shows:
  - It holds on a new regulation: M-D loss is 1.356, against 1.353 on the training regulations. The 24 species new in M-D, restricted legendaries among them, score 1.387 and 41.9% top-1, against 1.353 and 43.5% for species seen in training.
  - More replays no longer help this model: 300 games give 1.362, 1,000 give 1.359, all 30,657 give 1.356. The neural variant gains 0.016. Further gains need better features, not more data.
  - What it leans on (log loss lost when removed): damage and KO estimates +0.114, history and turn +0.083, Fake Out eligibility +0.036, speed order +0.017, Protect situation +0.016.
  - Protect: 19.4% on fully observed turns overstates the real rate, because a Pokémon that Protects is never KO'd before acting. With fainted-first turns counted, about 17% is right. The current rules forecast 10%.
  - Weakest kinds: Wide/Quick Guard (12% forecast, 26% used), Helping Hand (13%, 21%), setup (19%, 25%). Disruption is over-forecast (18%, 13%).
  - Accuracy is flat across ratings: top-1 43.7% below 1200, 43.4% at 1200 to 1399, 42.0% at 1400 to 1599. Turn 1 is hardest (40.2%), turn 7 onward easiest (46.2%).
- Caveats: the brought set is read with hindsight (switch options are the Pokémon that appeared at some point in the game). Moves are predicted, not targets. Bots are filtered by account name only.

### Alpha.6.5.5.1 (coverage scenario budget)
- The production `attributes` AI now chooses which opponent responses to simulate by coverage (`predictionCoverage` policy option):
  - It keeps opponent response pairs in order of probability until they cover a share of the response model's probability. The share rises with Prediction: 80% at P1, about 88% at P12, 95% at P20 (`coverageFloor`, `coverageCeiling`).
  - The budget is 12 scenarios (`coverageScenarioCap`). Every kept pair gets one Speed hypothesis, and the spare budget buys more hypotheses for the likeliest pairs.
  - The constant 28% bonus to the top pair (`predictionConfidence`) and the forced switch/Tailwind/Fake Out alternative no longer apply here. Pairs keep their own weights.
  - Before, a fixed split gave about 2.3 pairs and up to 4 Speed hypotheses each.
- Prediction now runs before the beam. The beam's quick score discounts damage on each target by its chance to Protect (times Protect's success chance) plus half its chance to switch out.
- New baseline `attributes-fixed-scenarios`: the 6.5.5.0 primary, kept for comparison. Older baselines are unchanged. The prediction oracle uses the coverage budget too.
- `benchmark:evaluator-diagnostics` reports decision times for the test and control players, and takes `--scenario-budget` to override `coverageScenarioCap`.
- Diagnostics (DC 12, BK 12, open sheets, no choice noise, new AI against the 6.5.5.0 AI at Prediction 12, 144 games per row, rosters in both roles and on both sides):

  | | P1 | P12 | P20 | P12 (6.5.5.0) |
  |---|---|---|---|---|
  | Response pairs simulated | 1.8 | 6.1 | 9.4 | 2.3 |
  | Model probability simulated | 0.91 | 0.91 | 0.88 | 0.49 |
  | Real pair reached the simulation | 37% | 67% | 82% | 37% |
  | Opposing KO forecast / realised (ECE) | 43% / 22% (.22) | 42% / 24% (.20) | 42% / 24% (.20) | 44% / 21% (.26) |
  | Win rate vs 6.5.5.0 at P12 | 54% | **62.5%** | 58% | 50% |
  | Decision time mean / p95 (control in the same games) | 83 / 201 ms (87 / 208) | 101 / 237 ms (76 / 180) | 116 / 269 ms (85 / 195) | |

  With a budget of 8 instead of 12, P12 also wins 62.5% (144 games) at 97 / 226 ms (control 86 / 210).
- Win-rate ladder (`benchmark:attributes --attribute prediction`, new AI on both sides, 420 paired games per rating): P1 51.4%, P4 51.9%, P8 51.7%, P16 48.3%, P20 50.7% against P12. P20 minus P1 is −0.7 points (95% CI −7.6 to +6.2). Prediction now changes play: 154 of 420 P20 games differ from the P12 mirror, against 16 before. But it does not change results yet.
- What this shows:
  - Simulating the opponent's likely responses is worth about 12 points of win rate at every rating.
  - Prediction still has no slope, because the response model itself barely improves with rating. Top-1 accuracy is about 50% from P1 to P20, and Protect is still forecast at 8% against 18% realised. Most of the remaining KO over-forecast is KOs forecast on targets that Protected (about 210 per 290 Protects, about 40 fainted) or switched (about 80, none fainted).
  - That is the job of 6.5.5.2 (fitted response model) and 6.5.5.3 (Prediction ladder).

### Alpha.6.5.5.0 (Prediction measurement)
- No change to the production `attributes` AI. Decisions with these changes match develop: the new code only runs for the new oracle policy or in benchmarks.
- New oracle policy `attributes-predict-oracle` (`PREDICTION_BENCHMARK_ORACLE`): the primary AI told the opponent's submitted action each turn, as a certain response per slot. It is the ceiling for opponent prediction. The session waits for the opponent's move-phase choice before the oracle decides (outside its decision time). It refuses two oracles in one battle and counts a wait that times out as `oracleMisses`.
- `benchmark:evaluator-diagnostics`:
  - `--prediction 1,12,20` runs each Prediction rating.
  - `--control-policy` / `--control-prediction` play the test player against a fixed opponent and score only the test player, each roster taking the test role on both sides.
  - Reports now include the test player's win rate.
  - Prediction scores add per-kind reliability (attack, Protect, switch, status: forecast against realised frequency, ECE, miss rate and log-loss when that kind happened), top-action confidence calibration, and target accuracy.
  - They also add our KO forecasts split by what the opposing Pokémon really did, and scenario-budget coverage: the model's probability of the response pairs actually simulated, and how often the real pair was in the model against how often it reached the simulation.
- Findings (DC 12, BK 12, open sheets, no choice noise, test player against an `attributes` Prediction 12 control, 72 games per rating, 216 for the oracle):

  | | P1 | P12 | P20 | Oracle |
  |---|---|---|---|---|
  | Log-loss of real action | 2.68 | 1.50 | 1.29 | 0 |
  | Top-1 | 49% | 51% | 52% | 100% |
  | Real action missing from model | 33% | 7.3% | 1.4% | 0 |
  | Options per slot | 2.0 | 3.9 | 5.3 | 1 |
  | Real pair in model / in simulated scenarios | 52% / 35% | 88% / 37% | 98% / 38% | 100% / 98% |
  | Model probability of simulated pairs | 0.90 | 0.49 | 0.41 | 1 |
  | Opposing KO forecast / realised (ECE) | 45% / 22% (.25) | 44% / 21% (.26) | 44% / 21% (.26) | 33% / 30% (.05) |
  | Win rate vs control | 53% | 50% | 50% | 84% |

  - Higher Prediction keeps more options, so the real action is rarely missing at P20. But the simulator still sees about 2.3 response pairs per decision, so the real pair reaches it only 35–38% of the time at every rating. Unconditional KO forecasts do not improve at all with rating.
  - Protect is under-forecast at every rating: forecast 8.5%, realised 18%. When an opponent Protects, the model gave it 16% and ranked it first 11% of the time. Forecast KOs on Pokémon that Protected (about 100, 12 fainted) or switched (about 47, none fainted) are close to half of all forecast KOs, which is most of the 44% vs 21% gap. Status moves are over-forecast (9% vs 5%), attacks slightly (76% vs 70%).
  - Low ratings are overconfident: the top action gets 80% at P1 and happens 49% of the time (61% vs 51% at P12, 56% vs 52% at P20). This is the renormalisation over a 2-option cut.
  - Top-1 accuracy is about 50% at every rating: the rating adds options, not better ranking.
  - When the model has the right move, it has the right target about 80% of the time.
  - Knowing the opponent's action is worth a lot: the oracle wins 84% against the same control, and its KO forecasts become calibrated without conditioning (ECE .05).
- Win-rate ladder (`benchmark:attributes --attribute prediction`, 6 fixture teams, other attributes 12, 420 seed-paired, side-swapped games per rating): P1 48.3%, P4 48.3%, P8 49.5%, P16 49.5%, P20 50.0% against P12. P20 minus P1 is +1.7 points (95% CI −2.2 to +5.6). P1 and P4 are identical (both keep 2 options). Above 12 the rating barely changes play: 404 of 420 P20 games are move-for-move the same as the P12 mirror, against 295 of 420 at P1. In the frozen states, P16–20 change the chosen action in 7% of cases.
- Conclusions for 6.5.5.1: the scenario budget, not the response model, is what stops Prediction from mattering, so it comes first. Protect and switch probability is the largest model error and comes next (6.5.5.2).

### Alpha.6.5.4.4.2 (HP distributions and critical hits)
- The corrected turn simulator (`attributes`, `attributes-build-point`, `attributes-build-oracle`) now carries each Pokémon's HP as a histogram instead of two numbers (chance to be up, expected HP). Before, a second hit landed on the average HP, so two hits that each leave a target up on average could never KO it together: the audit case (80% to deal 42.5–50%, then a sure 49–58%) forecast 0% against a real 38.1%. The histogram (`src/ai/doubles-hp-distribution.mjs`) keeps exact HP points while there are at most 34 of them, otherwise 16 bins of max HP plus an exact full-HP slot, each with its probability and mean. A KO is the probability that leaves the histogram. Expected HP and the chance to be up are read back from it, so a single hit on an unhit Pokémon gives the same damage and KO chance as before.
- Focus Sash and Sturdy save only the full-HP branches; the sash leaves the Pokémon once it has most likely triggered. A berry heals each branch once, when that branch reaches its threshold, and leaves once most branches have eaten it. Recoil, Life Orb, Rough Skin, Rocky Helmet and residual damage KO only the branches they reach.
- Accuracy against exact enumeration: two hits of 16-roll estimates are exact (the audit case gives 38.1%); with posterior-sized estimates (64–160 rolls) the two-hit KO error is 0.2–0.3% on average (at most 4%); three hits, 0.5% on average (at most 15%, when a narrow third roll lands inside one bin).
- From DC 16 every damage estimate also carries the chance of a critical hit (`src/ai/doubles-crit.mjs`, `CRIT_DC` in the ladder; the point-build baseline and the oracle use the same threshold on their profile's DC). The chance follows the crit stage: 1/24, 1/8, 1/2, certain. High-crit moves, Super Luck, Scope Lens, Razor Claw, Focus Energy, Leek and Lucky Punch raise it; Battle Armor, Shell Armor and Lucky Chant prevent it; items and abilities count only once Battle Knowledge recognises them. A crit scales the rolls by 1.5 (2.25 with Sniper), or, when lowered attacking stats, raised defending stats or screens are in play, by the calculator's crit-to-normal ratio at the point build. Always-crit moves are already crits in the calculator's rolls. The estimate's expected damage and KO chance include the branch, so the beam and opponent prediction see it too. All hits of a multi-hit move share the branch, which keeps the mean and slightly overstates the spread.
- Legacy baselines and DC 1–2 keep the expected-HP simulator.
- Paired forecasts on the same states (`benchmark:evaluator-diagnostics` games re-decided with each variant, 128 games per policy, DC 20, BK 20, open sheets, no choice noise; KO forecasts conditional on the real opponent moves; Brier, opposing / own). Only states where every variant chose the same action count.

  | | Before | Histogram | Histogram and crits |
  | --- | --- | --- | --- |
  | Oracle, all | .0462 / .0460 | .0435 / .0435 | .0432 / .0429 |
  | Oracle, hit by two attackers | .0945 / .1256 | .0819 / .1068 | .0828 / .1042 |
  | Point build, all | .0494 / .0478 | .0478 / .0452 | .0471 / .0447 |
  | Point build, hit by two attackers | .1182 / .1278 | .1053 / .0739 | .1040 / .0748 |

  Several hits from one multi-hit move are unchanged, as expected. Grouping by realised hits (as in 6.5.4.6.1's "2+ hits" row) counts only damage that landed, so it leaves out misses, Protect and attackers that fainted first, while the forecasts in that group include them. Realised KO rates there sit above the forecasts whatever the simulator does (two attackers, oracle: 77% / 68% realised against 68% / 58% forecast after this change, 70% / 57% before). The histogram improves which of those Pokémon are forecast to fall, not that gap.
- Unpaired runs before and after (new games each, 256 per policy and DC, DC 14 and 20, the three corrected policies) agree: Brier within ±.005 (game-to-game noise), KO ECE lower in 10 of 12 cells (for example the oracle at DC 20: 2.8% / 2.7% → 2.4% / 1.9%; `attributes` at DC 20: 2.7% / 2.9% → 2.5% / 2.5%).
- Direct games against the develop behaviour (both sides `attributes` at DC 20 and BK 20, held-out teams, sides swapped, 512 games each): histogram 52.1% (95% CI 48.0–56.3%), histogram and crits 51.0% (46.9–55.0%).
- Decision time on 60 frozen states from point-build games (DC 20, interleaved replays): `attributes-build-point` 41.7 → 51.0 ms (+22%), `attributes-build-oracle` 35.3 → 44.8 ms (+27%), `attributes` 75.8 → 87.8 ms (+16%). The chosen action changed in 5%, 7% and 10% of states.

### Alpha.6.5.4.4.1 (battle mechanics move to Battle Knowledge)
- Knowing a battle mechanic is now Battle Knowledge, not Damage Calculation. For the primary `attributes` policy, BK decides whether the damage estimate and the turn simulation know weather and terrain (BK 7), screens (8), Helping Hand and spread reduction (9), items (10), abilities (11), and Focus Sash, Sturdy and berries (13). The thresholds are unchanged. DC keeps the formula itself: the level of calculation, STAB (2), base stats (4), stat stages (5), burn (6), the opponent-investment prior, observed-hit evidence and the width.
- Widths are fitted per DC and BK band (1–6, 7, 8, 9, 10, 11+): 400 states, 4,000 pairs per cell, non-increasing in DC and in BK. With every mechanic known (BK 11+): DC 3 ±77%, DC 4 ±66%, DC 5 ±15%, DC 6–8 ±15%, DC 9–12 ±9%, DC 13–15 ±8%, DC 16–20 exact. With none known (BK 1–6): DC 5–8 ±41%, DC 9–12 ±39%, DC 13–20 ±38%. DC 16–20 keep exact rolls only once BK knows every mechanic; otherwise they take the DC 16 width for their band. Screens (BK 8) did not change any fitted width in these states. `fit:dc-ladder` takes `--dcs`, `--partial` and `--merge` to split the fit across processes.
- With every mechanic known, the estimate's mean absolute log error is 6.6% at DC 5–8 (role build), 5.1% at DC 9–12 and 4.4% at DC 13–15.
- Direct games (held-out teams, both sides `attributes`, sides swapped, other attributes 12). Win rate against a DC 12 control at BK 12: DC 1 22% (95% CI 17–28%), DC 4 43% (37–49%), DC 8 52% (48–56%, 512 games), DC 20 55% (49–60%). Against a BK 12 control at DC 12: BK 1 39% (33–45%), BK 8 46% (40–52%), BK 20 54% (48–60%). 256 games per row unless stated. Before this change, DC 8 vs DC 12 was 47.5% and DC 8 vs DC 20 45.7% in the same setup, because DC 8 also lacked Helping Hand, spread reduction, items and abilities. DC now separates the levels of calculation (DC 1–8). The better investment estimates above DC 8 do not yet show up in win rate.

### Alpha.6.5.4.4 (Damage Calculation ladder)
- The primary `attributes` policy follows the Damage Calculation ladder (`src/ai/doubles-dc-ladder.mjs`, policy option `damageLadder`). DC now decides what goes into the damage estimate, how unsure the trainer is, and how much observed damage they learn from:
  - DC 1–2: no damage numbers. Attacks rank by power class (weak, medium, strong) × type effectiveness × STAB (from DC 2). The turn simulator predicts no HP loss, KOs or incoming damage.
  - DC 3–4: base power × type × STAB, then (DC 4) attack over defence base stat, divided by the target's base HP.
  - DC 5–8: the level-50 calculator with own real stats and the opponent role build. Stat stages (5), burn (6), weather and terrain (7) and screens (8) are recognised in turn.
  - DC 9–12: the build posterior on the smoothed species prior. Helping Hand and spread reduction (9), items (10) and abilities (11) are recognised. Learns from the latest hit per opponent, tempered 0.4, 0.6, 0.8, 1.
  - DC 13–15: the prior conditioned on the sheet and team. Focus Sash, Sturdy and berries count in the turn simulation. Learns from the last 2, 4 and 5 hits.
  - DC 16–20: unchanged: the full posterior reconciled with Speed evidence, every hit, exact rolls.
- Every DC from 3 to 15 widens each roll by a uniform ±width fitted against the exact calculator (true builds, every modifier) by `npm run fit:dc-ladder` (`scripts/fit-dc-ladder.mjs`, output `data/dc-ladder/spreads.json`). The fit uses 400 states from 64 point-build mirror games (held-out build and Speed priors) and 4,000 move pairs per DC in both directions. Each width minimises the squared gap between perceived and exact P(damage ≥ h) over h = 2–100%, then widths are made non-increasing in DC. Fitted widths: DC 3 ±77%, 4 ±66%, 5 ±41%, 6 ±41%, 7–8 ±34%, 9 ±28%, 10 ±22%, 11 ±9.1%, 12 ±9.0%, 13–15 ±8.2%. The primitive scale is fitted the same way (median ratio). Tuning presets scale the widths as before (`damageWidthScale`).
- The fit also reports DC 16 for reference: the full posterior would take ±8.2% too, for a 2.5% smaller gap. The ladder keeps DC 16–20 exact, as designed; the widening above DC 11 is mostly the posterior's own residual, not a DC effect.
- The baseline `attributes-build-point` and the oracle keep the 6.5.4.6.3 interim widths. Observed damage is always read with the exact calculator; only the trainer's estimate is limited. The session can take a held-out build prior per player (`buildConditioning`), which the evaluator diagnostics now use for posterior policies.
- KO calibration by tier (`benchmark:evaluator-diagnostics`, 64 mirror games per row, open sheets, BK 20, no choice noise, held-out priors; forecasts conditional on the real opponent moves; Brier and ECE, opposing / own). The ladder's accuracy now rises with DC and stays within about 6% ECE at every tier. The point-build baseline, which only has the interim widening, is about as accurate at DC 4 as at DC 20.

  | DC | `attributes` (ladder) | `attributes-build-point` | `attributes-build-oracle` |
  | --- | --- | --- | --- |
  | 4 | .083 / .091, 4.4% / 4.5% | .041 / .059, 3.2% / 3.5% | .061 / .057, 4.6% / 3.7% |
  | 6 | .073 / .076, 5.0% / 6.0% | .044 / .043, 3.3% / 2.9% | .049 / .049, 3.1% / 3.1% |
  | 10 | .065 / .068, 4.6% / 4.6% | .033 / .039, 2.2% / 2.2% | .046 / .047, 2.5% / 2.1% |
  | 14 | .044 / .039, 3.2% / 2.5% | .049 / .047, 3.3% / 2.6% | .045 / .051, 3.1% / 3.0% |
  | 20 | .038 / .031, 4.5% / 2.0% | .045 / .051, 2.9% / 2.6% | .043 / .050, 2.8% / 2.7% |

  DC 1–2 forecast no KOs by design, so they have no row.
- Win rate against a DC 12 control (`benchmark:attributes`, 6 fixture teams, other attributes neutral, 120 games per DC). Before (develop): DC 1 44%, DC 4 44%, DC 8 51%, DC 16 50%, DC 20 50%. With the ladder: DC 1 23%, DC 4 39%, DC 8 53%, DC 16 42%, DC 20 42% (95% CIs about ±12 points; DC 16 and 20 play identically). 480 more DC 20 games on new seeds won 52.3% (95% CI 48–56%), so the 42% was noise; pooled over 600 games DC 20 wins 50%. Widening DC 20 by the DC 16 reference ±8.2% also won 52.3% (460 of 480 games had the same winner), so DC 16–20 stay exact. The ladder makes the low tiers clearly weaker; above DC 8, better damage estimates do not yet turn into wins, in line with 6.5.4.6.1, where opponent prediction rather than damage drove most forecast error.
- Not in this step: the critical-hit branch and DC 20 refinement (DC 16–20 are identical for now), Speed-scenario nature coupling, capped exact replica recognition, a role-to-ladder blend inside DC 9–12 (the conditioning model's thin-data fallback is used instead), reading a role from the team at DC 5–8, and the per-matchup misjudgment bias.

### Alpha.6.5.4.6.3 (Damage Calculation precision fix)
- Fixes the precision collapse from the damage audit. Below DC 20, the turn simulator replaced the 16 real rolls with 3 points around the mean, narrower than the real roll band, so DC 1–19 saw a near-fixed damage number and were more certain about KOs than DC 20 (for a 44–52% move at 50% HP: 0% KO at DC 1–19, 25% at DC 20).
- The corrected simulator (`attributes`, `attributes-build-point`, `attributes-build-oracle`) now keeps every real roll at every DC and widens each one by a uniform ±width, so a lower DC is less sure, never more. The mean is unchanged. Interim widths follow the DC ladder anchors: ±35% at DC 1–4, ±10% at DC 9, ±5% at DC 12–13, exact from DC 16, linear in between (`damagePerceptionWidth`, `DAMAGE_WIDTH_ANCHORS` in `doubles-tuning.mjs`). `damagePrecisionFloor` scales the widths, so the gentle and challenging presets keep their direction. The 6.5.4.4 tiers will replace these anchors with widths fitted against the exact calc.
- DC 16–20 now see exact rolls; DC 20 is unchanged (width 0 takes the same exact path as before). Legacy baselines and the alpha 5 and 6.1 simulators keep the quantised path. `benchmark:attributes` reports damage error against the new width.
- Evaluator diagnostics, conditional on the real opponent moves (64 games per row, new games before and after). `attributes-build-point` KO ECE own / opposing: DC 1 5.1% / 3.8% → 3.5% / 3.2%; DC 6 4.0% / 3.8% → 2.9% / 3.3%; DC 12 5.0% / 5.6% → 2.0% / 2.9% (DC 20: 2.6% / 2.9%). Forecasts of 2% or less that fainted plus 98% or more that survived, over DC 1, 6 and 12: 80 → 26 for the point build, 236 → 99 for the oracle. The oracle's DC 1 ECE is unchanged (3.6% / 4.8% → 3.7% / 4.6%) and its Brier score is higher, as expected from a wide blur: accuracy still does not separate DC levels cleanly, which is the ladder's job.

### Alpha.6.5.4.6.2 (turn simulation: stat changes and weather accuracy)
- The corrected turn simulator (`attributes`, `attributes-build-point`, `attributes-build-oracle`) applies stat changes from attacking moves, read from move data. The user's guaranteed changes (Close Combat, Draco Meteor, Make It Rain, Scale Shot) apply once the move lands; secondary changes on the target (Snarl, Icy Wind, Spirit Break) or the user (Flame Charge) apply with their chance. Both follow the existing rule of applying a change when it is at least 50% likely. Sheer Force, Shield Dust, Covert Cloak and White Herb are respected. Before, only Icy Wind, Electroweb and Bulldoze lowered anything (target Speed). Legacy baselines keep that old behaviour.
- Corrected damage uses weather-dependent accuracy, as Showdown does: Blizzard never misses in snow; Thunder, Hurricane and the Storm moves never miss in rain; Thunder and Hurricane fall to 50% in sun. Air Lock, Cloud Nine and the target's Utility Umbrella are respected. Snow logged as `Snowscape` now reaches the corrected calculator as snow; before, it saw no weather.
- The point-build role template is unchanged on purpose. It does not read the sheet's moves (it does use the sheet's nature): it is the frozen previous primary that `attributes-build-point` and the build-prior benchmarks' legacy row keep. A test pins it.
- Eye-test turn (block 1-7-1, turn 3): Sneasler's KO forecast after Close Combat into a Blizzard went from 14% to 20% (point build) and 42% to 62% (true builds). It fainted. Most of the true-build gain is Blizzard accuracy in snow (42% to 59% on its own).
- Evaluator diagnostics at DC 20 (64 games per row, same settings as 6.5.4.6.1, new games): conditional KO ECE fell from 3.4% to 2.6% own and 3.1% to 2.9% opposing for the point build, and from 3.1% to 2.7% and 3.4% to 2.8% for the oracle. Own Pokémon are still under-forecast after a hit (point build 47.5% vs 54.3%). Opponent-prediction log-loss rose (point 1.49 to 1.54, oracle 1.36 to 1.48): the chooser now plays differently while the response model is unchanged. Decision time did not change measurably (final-performance smoke, later turns: 31 ms mean before, 27 ms after, different states).

### Alpha.6.5.4.6.1 (evaluator diagnostics)
- New `benchmark:evaluator-diagnostics`: mirror games per policy and DC, comparing the chooser's forecast for its chosen action with the turn that followed. It reports KO reliability for opposing and own Pokémon, HP-lost error, and opponent-prediction log-loss and top-1 accuracy. Conditional figures keep only the scenarios whose opponent moves and targets match what happened, which separates simulator error from prediction error. Defaults: `attributes-build-point` and the oracle, DC 20, BK 20.
- The chooser can return a benchmark-only outcome forecast (`benchmarkOutcomeForecast`, session option `outcomeForecast`): per scenario of the chosen action, each active Pokémon's faint probability and expected HP lost. It reads rollout results only, and decisions were checked identical with it on and off.
- First run (64 games per row, 4 teams per side, open sheets, no choice noise). For `attributes-build-point` at DC 20:
  - Opposing faints were forecast at 42.3% against 20.9% realised; 164 forecasts of 98% or more survived. Most of the gap is opponent prediction: forecast KOs on targets that protected or switched were 237, of which 20 fainted. Opponents protect on 14% of actions and switch on 6%.
  - The opponent model gives the real action 42% probability on average, ranks it first 49% of the time, and misses it entirely 7% of the time (log-loss 1.49).
  - Conditional on the real opponent moves and targets (42% of decisions), KO forecasts are calibrated (ECE 3.1% opposing, 3.4% own) and HP-lost bias is about 0 (MAE 4.5 points).
  - Own Pokémon are slightly under-forecast when hit: 43.0% vs 49.8% after one hit, and 40.4% vs 52.4% after two or more (n = 42).
  - The oracle and the posterior show the same pattern. DC 6 is only slightly worse than DC 20 (conditional ECE 4.6% vs 3.1%).

### Alpha.6.5.4.3.3 (damage benchmark baseline and oracle)
- Damage Calculation speed and accuracy benchmarks default to `attributes-build-point` as their baseline (`DAMAGE_BENCHMARK_BASELINE`, override with `--baseline`), for capture games and frozen-state replays. Since the posterior became production, these benchmarks' baseline row had been timing the posterior without a per-battle tracker (final-performance baseline p50 190 ms) instead of the point build. Benchmark estimator factories now attach to the primary policy and this baseline.
- New oracle policy `attributes-build-oracle`: the point-build AI with every opponent's full team sheet (true SP spreads). The session gives only this policy full sheets and a full-sheet view. The four replay benchmarks replay each state with it and report agreement per mode (untimed, not a gate). Smoke run of final-performance (8 states): baseline agrees with the oracle on 7 of 8 states, fixed8 and conditional4 on 6 of 8.
- No change to the production `attributes` AI.

### Alpha.6.5.4.3.3 (build posterior in production)
- The current `attributes` AI estimates hidden opponent investment from a posterior instead of the role-hypothesis point build. Prior: the 6.5.4.2 joint build prior (ladder, replica and rule floor), conditioned on the open sheet and team, reconciled with the species Speed prior. Evidence: exact 6.5.4.3.2 likelihoods of observed direct hits in both directions, plus the evidence-narrowed Speed candidates. Every update keeps a 2% outlier share of the previous distribution; contradictions leave it unchanged.
- One joint SP vector per opponent: Speed evidence restricts the same vector the damage mixtures project, before any damage request of the decision (action-speed context now built first and exposes `speedDomains`). Damage uses Conditional 4 mixtures through the existing calibrated estimator; unsupported forms, dynamic or multi-hit moves keep the corrected point-build estimator. Any posterior failure falls back to it for that decision.
- The session captures damage evidence for the `attributes` policy and keeps one posterior tracker per player per battle. Capturing does not change other policies' decisions (identical replays checked).
- New baseline `attributes-build-point`: the previous primary (corrected calculator, v4.4 speed, point builds). Production archive loading is shared by the Speed and build priors.
- Live checks (open sheets, BK/DC 20, no choice noise): no errors or contradictions. Held-out truth check over 20 observed opponents: posterior raises the true value's probability on every stat axis on average (mean log-ratio +0.12 to +0.45). Paired win rate against `attributes-build-point`: 47.2% over 180 games (95% CI 38–57%); prior-only mixtures 47.5% over 120 games. No measurable win-rate change yet; decision latency p50 127 ms vs 44 ms. Calibration of the action evaluator (6.5.4.6) is expected to decide whether better builds turn into better choices.

### Alpha.6.5.4.3.2.4 (Fairy Aura)
- Resolve Fairy Aura from living historical board sources on both sides; no blanket rejection for non-Fairy damage. Never stack duplicate aura sources. Detect changes in aura presence during spread-hit reconstruction; defer uncertain context.
- Probe pinned calculator native field/participant support; guarded exact fixed-point base-power compatibility for simple cases including Helping Hand. Shadow-only, unsupported compound modifiers remain deferred.
- Independent simulator fixtures for four holder positions, duplicate, spread, physical, irrelevant, Helping Hand and Mega Floette; both observers and exhaustive projection parity. Report aura coverage and normalize offline truth identity using the existing form resolver.

### Alpha.6.5.4.3.2.3 (Assault Vest compatibility)
- The corrected fixture exposes an actual calculator likelihood discrepancy. Probe pinned native Assault Vest support against independent 1.5x unboosted SpD stat modification, apply compatibility only when the modifier is absent, and defer uncertified compound defensive contexts. Shadow-only, no default estimator behavior change. Require two-perspective true-SP retention and exact reference parity; record probe mode and failure diagnostics.

### Alpha.6.5.4.3.2.3 (fixture targeting correction)
- Derive move choice target locations for every fixture slot, including opposing damaging moves. Water Gun requires an explicit opposing target in doubles. Fail immediately on rejected commands or empty turn logs; preserve two-observer Assault Vest validation.

### Alpha.6.5.4.3.2.3 (fixture and context correction)
- Assault Vest fixture uses a damaging move; compare per-hit HP to the defender's private protocol oracle rather than end-of-turn HP. Audit both observers and test subsequent recoil/healing separation.
- Eviolite defender evidence explicitly deferred until its engine/calculator mismatch is resolved. Retain the failing fixture as an explicit two-perspective rejection regression; no relaxation of nonzero true likelihood for evaluated observations.

### Alpha.6.5.4.3.2.1–3 (historical likelihood corrective cycle)
- Separate successful spread targets from execution target count; protected/missed spread regression and original 2-3-1 block replay. Resolve public initial registrations including explicitly observed, stone-verified Mega forms; normalize weather, use historical explicit sheets in calculator.
- Broaden context guards for supported damage modifiers, nontriggered survival effects and HP-sensitive defender abilities, with exact per-HP marginalization and mechanical fixtures. Continue deferring ambiguous context.
- Exact integer display interval enumeration, guarded absolute-roll reuse over defender HP, observer-scoped evidence table cache. Compare optimized and uncompressed reference for every hypothesis; no production or posterior integration. Full candidate audit by default; truth matching, failure context and readiness targets reported.

### Alpha.6.5.4.3.2 (benchmark entrypoint correction)
- Rename the local likelihood audit helper to avoid colliding with the imported team archive audit; preserve fixture and live audit behavior.

### Alpha.6.5.4.3.2 (fixture correction)
- Derive spread-move choice syntax and calculator spread context from Dex target metadata. The Eruption fixture previously submitted a single-target location for a spread move. Require Eruption execution and true-SP likelihood coverage from both observers; report extraction and reconstruction rejection reasons on failure.

### Alpha.6.5.4.3.2 (shadow damage likelihood)
- Mechanics-based fixed-power dependency resolver; explicit dynamic/alternate stat rules and conservative unknown damage-hook deferral. No benchmark-name whitelist.
- Exact integer HP/roll likelihood for projected SP hypotheses, observer-specific registration and historical state, Helping Hand, KO censoring, conditional-on-hit likelihood. Unsupported context remains deferred; no posterior update.
- Pinned fixtures, full Dex structural audit and held-out live likelihood tables with offline truth validation.

### Alpha.6.5.4.3.1 (shadow historical damage observations)
- Opt-in event ledger HP fractions, stat stages and hit markers; ordered direct damage extraction with observer health bounds, move/hit context, explicit spread counts and censored KO records. Defer ambiguous mechanics and separate indirect damage.
- Pinned engine fixture HP containment and held-out live extraction benchmark. No likelihood, investment update, attribute or production changes.

### Alpha.6.5.4.2.4.5.7 (live competitive benchmark)
- Opt-in live battle harness submits current Conditional4 or Fixed8 choices against retained pre-Speed and pre-damage controls; four-way balanced held-out schedule, fixed preview, equal ratings and public information, per-match win/latency/coverage report. No production defaults changed.

### Alpha.6.5.4.2.4.5.7 (final performance and regression benchmark)
- Cumulative fixed8 reference/optimized replay plus production damage and conditional4 paired controls. Observation-inclusive timing, history scaling, first/later and long-battle summaries, CPU and sampled process memory/cache telemetry.
- Separate correctness and integration-review gates, distributed multi-rating replay audits, distinct public-request exact marginal accuracy checks, retained divergence diagnostics. Production defaults unchanged.

### Alpha.6.5.4.2.4.5.6 (shadow observation pipeline)
- Detached deeply frozen public event records, shallow historical arrays and isolated current board snapshots; incremental slot-based last-move and charge summaries with legacy replay fallback.
- Dual side-visible observation replay compares snapshots and summary semantics at every request; report ingestion/snapshot/attachment/legal-action timing, historical record clone counts, log scans and observation-inclusive turn latency with paired chooser audits. Production observation and competitive policy defaults unchanged.

### Alpha.6.5.4.2.4.5.5 (shadow sequential hot paths)
- Cache effective event speeds across unchanged ordering passes; invalidate on actor replacement, active membership and dynamic field changes. Compact public modifier signatures share contexts across scenarios.
- Avoid per-hit scaled arrays and repeated weighted distribution allocation; reuse normalized weights within a decision, preserve low-precision scaling before quantization. Cache resolved move metadata per decision.
- Paired reference/optimized benchmark with operation counters, exact action agreement and untimed execution/score/Speed evidence regression at BK/DC 4/12/20. Production defaults unchanged.

### Alpha.6.5.4.2.4.5.4 (conditional hypothesis compression)
- Preserve conditional HP mass while compressing one relevant defense axis to 4/6/8 legal representatives. Reuse deterministic split hierarchy and existing canonical roll cache across refinement; retain joint fallback for unsafe or multi-axis cases.
- Fix prior mirror-index regression for incomplete public sheets without move lists.
- Compare fixed and adaptive conditional modes against previous Fixed8/16/Calibrated and exact uncompressed marginal reference. Report conditional pairs, HP rows, roll terms, coverage, KO error, calls, CPU and latency. Production remains unchanged.

### Alpha.6.5.4.2.4.5.3 (build prior optimization)
- Lazy conditioning and separate context/reconciliation LRU caches; role and explicit probability indexing, shared benchmark models, mirror lookup indexing and precomputed background projections.
- Paired eager/optimized full-turn comparison with prior CPU workload counters and cache sizes. Probability-equivalence tests; production competitive policy remains disabled.

### Alpha.6.5.4.2.4.5.2 (shadow calculator pipeline)
- Compact corrected-calculator keys derived from resolved inputs; benchmark-only mixture keys omit observation metadata. Reuse eligible defender absolute rolls across partial HP and reproject KO at current remaining HP. Retain attacker HP and exclude threshold-sensitive mechanics.
- Incremental identical-hit convolution for Bullet Seed, Rock Blast and Icicle Spear; retain legacy fallback and guard choice compatibility under Embargo/Magic Room. Add actual Smogon invocation and key-length metrics plus paired fixed8-reference replay. Production default unchanged.

### Alpha.6.5.4.2.4.5.1 (shadow compatibility)
- Separate inferred opponent stats/maximum HP from disclosed stats for active boards, switches, pivots and prospective Mega forms. Preserve sequential HP denominator behavior; reject unexpected undisclosed stats.
- Track eligible and covered competitive requests by phase with distinct fallback reasons and calculator counts. Gate full-turn replay on real sequential coverage. No live competitive policy or attribute changes.

### Alpha.6.5.4.2.4.4 (shadow only)
- Calibrate fixed 8/16 and one-step public-HP-sensitive 8→16/32 damage budgets; lazy match-side projection caching and benchmark-only partial-HP adapter preserving nominal accuracy.
- Add paired full-turn real-chooser benchmark on baseline-driven frozen move requests, independent match-side caches and CPU/latency reporting. Production runtime and default chooser behavior unchanged; shared sequential build/Speed evidence integration deferred.

### Alpha.6.5.4.2.4.1–3 (shadow only)
- Factor target HP out of eligible full-health absolute damage calculations, then normalize per joint hypothesis; retain exact fallback and paired lossless regression checks.
- Add deterministic mass-preserving weighted representative compression and public KO-sensitive adaptive budgets. Compare exact, lossless, fixed 4/8/16/32 and adaptive on independent cold/warm caches; report CPU time, calls and error against exact and full-sheet oracle.
- Production Speed, damage, chooser, attributes and version remain unchanged.

### Alpha.6.5.4.2.3 (shadow only)
- Add exact legal SP-subset projections including speed-conditioned implicit background, weighted damage/KO mixtures, correlated combined attacks and both-hidden opponent friendly fire for supported frozen-board moves.
- Add paired held-out oracle benchmark and regression tests; production estimator, Speed, attributes, action selection and runtime version unchanged.

### Alpha.6.5.4.2.2 (shadow only)
- Add bounded legal investment neighbourhood smoothing with explicit synthetic support and a global legal probability floor, plus nature, item, ability, move and team context conditioning and conservative sparse-species transfer.
- Add exact conditional Speed marginal reconciliation and paired held-out/leave-species-out benchmarks; freeze joint-v1 and retain production Speed, damage, attributes and version unchanged.

### Alpha.6.5.4.2.1 (shadow only)
- Add joint six-stat competitive build priors from the existing audited 213-entry ladder archive and deduplicated replica sets; preserve published and unlisted mass, legal fallback support, and verified form mappings.
- Add exact joint/marginal probability queries, legal sampling, nature stat projection, and grouped held-out benchmark. Production Speed and damage estimation, attributes and runtime version unchanged.

### Alpha.6.5.4.1.1
- Correct Gen 0 move metadata and convolve multi-hit rolls into weighted total damage; retain accuracy and weighted KO evaluation. Add ordinary Choice Band/Specs stat compatibility for mechanical fixtures.
- Supply target-count spread context and certain Helping Hand to calculator; retain legacy estimator for historical policies and frozen comparison.
- Extend damage audit with paired baseline, uncertain KO thresholds, item/multi-hit cases and sampled sequential expectations. Build inference and attribute tuning unchanged.

### Alpha.6.5.4.1 (audit only)
- Add a shadow damage-calculation audit of the production doubles estimator against pinned Champions engine HP changes, with full/open-sheet comparison and per-fixture roll, KO, fallback and cache diagnostics.
- Add deterministic fixtures and report tooling, including spread, multi-hit, damage modifiers, survival and explicit skipped/unsupported observations. Existing chooser, attributes, runtime version and scoring remain unchanged pending audit results.

### Alpha.6.5.3.4.4
- Current-turn charging execution classification shared across candidate ranking, prediction and simulation; weather bypass, charge boosts, Power Herb, public preparation and continuation.
- Hierarchical tactical beam, v43 baseline and execution/beam ablations; replay input capture and per-decision profiling.
- Exact fully-fixed historical constraint fast path; larger optimization pending profiling and acceptance benchmarks.

### Alpha.6.5.3.4.3
- Weighted tactical order classes, probability-moment fitting, duplicate tie compression and role-diverse beam.
- Observer-local public evidence extraction cache, order fidelity metrics and multi-phase frozen benchmarks; retain v42 baseline.
- Acceptance targets pending simulator measurement.

### Alpha.6.5.3.4.2
- Integrate attribute-dependent Speed cognition into the live sequential chooser with bounded weighted hypotheses, dynamic effective Speed, and a selectable legacy Speed baseline.
- Preserve existing response and utility coefficients, global scenario cap, and preview behavior. Add action-level diagnostics, independent BK CLI overrides, and focused scenario tests. Authentic validation and calibration pending.

### Alpha.6.5.3.3.1 (shadow only)
- Add 117 anonymized replica teams, reproducible static profile generator, smoothed species/Nature priors and build similarity with strategic Speed thresholds and bounded public-roster caching.
- Add grouped held-out SP benchmark and matched uniform/history/competitive/combined battle comparisons with eye tests. No production or attribute changes.

### Alpha.6.5.3.2.1 (shadow only)
- Hotfix: reconstruct effective action Speed at each runSwitch insertion, including Choice Scarf and Trick Room; validate signed cached handler Speed independently. Retain the failing Frisk/Pressure scenario as a regression.
- Expand historical evidence to all compatible move pairs, pair-specific dispatch snapshots, public ability announcements with pinned handler metadata, and complete residual phases. Log skipped pairs, context and bracket details.
- Audit true joint relations as well as candidate preservation; compare expanded inference to frozen 6.5.3.2 on matched observations. Add synthetic regressions and pinned-engine mechanical fixtures for entry/residual ordering, including Trick Room and forced replacements. Production chooser and attribute weights unchanged.

### Alpha.6.5.3.2 (shadow only)
- Derive persistent Speed investment constraints from conservative public move order and opening Intimidate order; propagate relational constraints, retain ties and roll back contradictions.
- Add historical inference benchmark with offline investment checks, matched calibration and replay; residual order remains unvalidated and deferred. No production AI change.

### Alpha.6.5.3.1.2
- Generalize dynamic forms using protocol transitions and Dex form origins; preserve registration through temporary/persistent forms and switching, isolate Transform and repair Illusion reveal identity. Add representative regressions and pinned Dex protocol audit.

### Alpha.6.5.3.1.1
- Preserve current observed battle form separately from registered/request species; match registered public sheets through form changes without ambiguous guesses.
- Add Aegislash and Floette form regressions, keep strict oracle checks and identify conditional Speed observations. Bump battle runtime and checkpoint revisions.

### Alpha.6.5.3.1 (shadow-only)
- Add legal Speed investment distributions, form rebasing, effective Speed modifiers and exact equal-priority comparison probabilities, with unresolved-effect diagnostics.
- Add isolated simulator-reference Speed benchmark and optional matched action replay. Production chooser, version and attribute weights unchanged.

## v0.2.0-beta.2-alpha.6.5.2.1
- Disclose Nature in open doubles sheets; honor it in existing stat hypotheses without revealing SP.
- Record ordered public battle events with contemporaneous context for future Speed inference.
- Filter publicly known Shadow Tag trapping on uncertain requests, retain exact rejection diagnostics and suppress unambiguous rejected switch slots. Add focused observation benchmark.

### Alpha.6.5.2 (benchmark-only)
- Add fixed-selection independent attribute sweeps, shared neutral integrity cell, all six fixtures, resumable worker execution, frozen decision comparisons and paired skill curves.
- Optional benchmark observer and exhaustive diagnostic reference leave production decision logic unchanged.

## v0.2.0-beta.2-alpha.6.5.1
- Merge Speed Awareness and Mechanics Knowledge into Battle Knowledge (profile schema 3); migrate existing trainers and active team snapshots, preserve all other seeded ratings and legacy singles data.
- Route both original competence coefficients through the merged rating without changing battle evaluation, preview logic or weights; update benchmark metadata and browser demo.

### Alpha.6.4.2.1.2 (benchmark-only calibration)
- Temporarily exclude UB_Slow Perish from preview benchmarks; preserve all six fixtures for battle-AI testing.
- Add five controlled component-weight profiles, paired skill comparisons and optional equal-skill head-to-head comparison; retain production weights and battle-turn evaluator.

### Benchmark maintenance (Alpha.6.4.2.1.1)
- Permanently correct the shared preview fixtures: Logane Floette registers Floette-Eternal with Flower Veil and Floettite; UB_Slow Perish Incineroar holds Shuca Berry, retaining Kingambit's Chople Berry. Original Poképaste references and all other set data are preserved.
- Add six-roster cross-battle Team Selection skill competition, balanced four-game seed blocks, compact selected native/expert diagnostics, checkpoint/resume and optional worker threads. Validate fixtures before execution; known fixture repairs require explicit opt-in. Runtime AI unchanged.

## v0.2.0-beta.2-alpha.6.4.2.1.1
- Correct opponent-aware softmax temperature to preserve own-team distribution with constant matchup utility.
- Infer preview-only spreads from public damaging categories, setup, support roles and effective Mega forms; preserve disclosed full sheets.
- Benchmark predicted skill 10/15/20, entropy and exact-set reference similarity, genuine opponent-specific TV, constant-matchup control, component ablations and 300 unique cold-cache roster pairs.
- Retain provisional influence anchors, default prediction skill, matchup weights, own-plan-7 and battle-turn AI; no new dependencies.

## v0.2.0-beta.2-alpha.6.4.2.1
- Add public-only opponent profiling and independent own-plan-7 prediction with neutral attributes.
- Add fast type-based directional matchup, lead/bring marginal aggregation, and Prediction Tendency-dependent opponent weighting.
- Preserve own-plan-7 and existing opening choices; add attributes-own-only comparison policy, compact bounded caches and matchup benchmark.
- Default attributes preview uses fast evaluation for now; detailed damage mode and automatic fidelity routing are deferred. No battle-turn changes or new dependencies.

### Alpha.6.4.1.6 maintenance
- Remove frozen own-preview v3, v5 and v6 evaluator copies and historical comparison runs from current preview benchmarks; preserve the live own-plan-7 evaluator and regression tests.
- Default personality reports to compact per-configuration diagnostics; retain full detail via --full.
- Consolidate preview documentation and ignore generated preview benchmark JSON files.

## v0.2.0-beta.2-alpha.6.4.1.6
- Calibrate positive capacity gains and credit useful offensive setup without changing personality weights.
- Model duration-limited reserve capacity preserved by Aurora Veil, Reflect and Light Screen.
- Add conditional plan diagnostics, strategy gaps and outcome contributions; actual configuration policy remains max-shortlisted-plan.
- Freeze 6.4.1.5 control and extend controlled setup fixtures and regression tests.

## v0.2.0-beta.2-alpha.6.4.1.5
- Evaluate uncompressed setup gains through beneficiary-specific productive capacity and persistence.
- Replace fixed field setup bonuses with duration, speed, bulk and trapping estimates.
- Add carry preservation reserve support and diverse protected setup shortlist.
- Freeze 6.4.1.4 control and add controlled setup benchmark; nine new regression checks.

## v0.2.0-beta.2-alpha.6.4.1.4
- Remove Turn 2 continuation search, restoring full static reserve weight.
- Fix personality lead-score shadowing and fail on invalid component weights.
- Add exact weighted-score and mechanical invariance regressions.
- Expand personality benchmarks to five-point rating curves and full opening/reserve diagnostics.

## v0.2.0-beta.2-alpha.6.4.1.3
- Personality-dependent normalized preview weights and compact distribution cache.
- Bounded own-side T2 continuation scoring with stay, reserve switch, forced replacement and T1 pivot branches.
- Frozen 6.4.1.2 preview reference, personality benchmark and seven additional regression checks.

## v0.2.0-beta.2-alpha.6.4.1.2
- Move-specific setup reliability and sustained offensive/speed/durability payoff.
- Project allied damage, defensive protection, stat drops, recoil, recovery, item consumption and Choice lock.
- Expanded opening action enumeration and JSON diagnostics; eight additional preview regressions.

## v0.2.0-beta.2-alpha.6.4.1.1
- Project opening outcomes and setup payoff; score reserves against projected boards.
- Smooth offensive pressure, evaluate weather-enabled speed, reduce overlapping disruption bonuses, and use 40/30/30 weights.
- Extend JSON preview diagnostics and add nine targeted regression checks.

## v0.2.0-beta.2-alpha.6.4.1
- Own-team-only preview with role-aware pair synergy, reserve compatibility and softmax selection.
- Bounded cache and separate preview RNG; retain legacy preview for comparisons.
- Six external eye-test fixtures and preview benchmark script.

## v0.2.0-beta.2-alpha.6.3.1
- Add deterministic ChampTeams static baseline with pinned upstream revision and MIT attribution.
- Adapt static scoring to public observations, native Champions stats and shared legal choices; retain preview, engine and attribute policy.
- Add benchmark metadata, score explanations and regression coverage. Authentic simulator validation pending.

## v0.2.0-beta.2-alpha.6.2
- Correct public HP parsing, move-use tracking and Mega observations.
- Score achievable support effects, handle capped boosts and ally targets, approximate Parting Shot pivots, and penalize ineffective stagnation.
- Keep stat stages integral and record bounded calculator failure diagnostics.
- Preserve previous evaluator as attributes-v61; shared observation and preliminary scoring fixes also apply to historical policies. Add regression coverage; authentic validation pending.

## v0.2.0-beta.2-alpha.6.1 — Open sheets and dynamic battle evaluation
- Add ordinary open sheets, closed and full diagnostic modes, and opponent sheet presentation.
- Correct Champions Speed estimates, include Choice Scarf and model tie outcomes with personality-sensitive risk.
- Resolve Mega forms from stones, update weather and selected dynamic effects, recoil, berries and residual HP; lower resource penalties.
- Retain alpha.5.1 as attributes-v5, unchanged Tactical reference and 12-attribute profile schema.
- Add CLI sheet/risk settings, regression tests and integration fixtures. Authentic runtime validation pending.

## v0.2.0-beta.2-alpha.5.1 — Simplified shared attributes
- Remove Endgame Planning, Resource Management and Resource Conservatism from the shared profile. Migrate saved trainers and tournament snapshots to schema 2 while preserving other ratings.
- Convert setup, resource costs and board potential into shared tuning constants; retain existing difficulty controls and legacy singles behavior.
- Use neutral values for retired dimensions in the alpha.4 compatibility evaluator. Benchmark reports include effective schema and profiles.

## v0.2.0-beta.2-alpha.5 — Sequenced tactics and adjustable difficulty
- Add expected-state joint response scenarios, execution-before-KO, cumulative damage, dynamic ordering, legal-learnset hypotheses and tactical-family beam pruning.
- Separate personality weights from skill, expose standard/gentle/challenging and custom tuning without save changes; preserve alpha.4 as attributes-v4.
- Detect stagnant/repeated boards and penalize low-progress defensive choices; add post-turn position potential (not full two-turn search).
- Add strict benchmark arguments, per-player metrics, fixed preview, exact seed replay and full diagnostic trace files.
- Authentic runtime and competitive calibration pending.

## v0.2.0-beta.2-alpha.4 — Attribute-driven doubles AI
- Persist shared format-neutral battler and personality profiles; preserve legacy singles behavior.
- Add attribute-dependent preview selection, opponent response hypotheses, turn order, joint scoring, defensive switching, setup and seeded mistakes.
- Expand debug traces and rankings profile display; benchmark attribute levels against existing policies.
- Analytical one-turn estimates only; full search pruning and calibration deferred.

### Doubles choice hotfix
- Use private request slot positions and fainted/commanding flags rather than the presence of move data to determine mandatory passes. Preserve explicit foe target locations when only one opponent remains or observations are incomplete.
- Track slot swaps, preserve fainted positions in snapshots and include the last submitted choice in terminal choice errors. Add focused regression tests for both fainted slots and require zero rejected choices in the existing seeded integration battles.

### Regulation M-A starter legality hotfix
- Audit all 13 development sets against the historical M-A species, item, ability and learnset data. Replace Gholdengo with Kingambit, Rotom-Wash with Primarina for a directly auditable learnset, remove unavailable items and replace Incineroar's Knock Off with Throat Chop.
- Keep the same six-Pokémon Balance preset for mirrored testing. All eight archetypes still pass through the real TeamValidator before use; runtime verification remains required.

## v0.2.0-beta.2-alpha.3 — Champions doubles infrastructure and baseline AI
- Pin historical Reg M-A simulator/mod separately, default new development careers to doubles, preserve singles save separately.
- Add bring-six-pick-four, slot-aware observations, target and joint-action selection, Mega Evolution, forfeit, resolved-turn debug traces and Stat Point editor.
- Add random, greedy and coordinated tactical policies with cached damage estimates and bounded final candidate list; add per-battle benchmark runner and regression fixtures.
- Full attributes, probabilistic response modeling and deeper search remain alpha.4–5; authentic runtime verification pending.

## v0.2.0-beta.1 — Tactical AI
- Display current held items, active-follow/pinned opponent inspection, observed type chips and a sidebar commentary panel.
- Add Smogon damage estimates, speed/priority, probabilistic opponent responses, matchup-based leads, switching, recovery, setup, hazards, status, pivoting and Tera resource evaluation.
- Add deterministic trainer attributes, offline set priors with generic custom-species fallbacks, bounded computation, debug traces and legacy policy selection.
- Add matched-team AI benchmark CLI and tactical regression/integration tests. Live simulator validation and tuning are required before stable release.

## v0.2.0-alpha.3 — Battle center and workshop refinements
- Replace native datalists with searchable, keyboard-operable dropdowns for species, items and moves, including visible format bans.
- Add species eligibility labels, budget-aware EV sliders, nature descriptions and a two-column move editor.
- Dedicated closed-sheet team preview with lead confirmation, tactical battle center, opponent inspector, field conditions, contextual moves, switching and Tera controls.
- Translate battle protocol into turn-grouped readable commentary, with key-event and raw views for live battles and archives.
- Preserve the simulator, career structure and AI policy; advanced AI remains beta.1.
- Add EV budget and commentary regression tests.

## v0.2.0-alpha.2 — Team workshop
- Add Showdown-backed species, items, abilities and move discovery with format ban hints and authoritative validation.
- Add six-slot graphical set customization, EV/IV inputs, calculated stats, nature, level, Tera, nickname, gender, shiny and happiness.
- Persist draft library with create, copy, rename, delete, import/export, validation and separate registration.
- Migrate old saves and retain the simplified preview text editor.
- Add stat/library regression tests and Showdown catalog round-trip tests.

## v0.2.0-alpha.1 — Battle infrastructure
- Split Showdown validation, request handling, session lifecycle, perspective tracking and legacy AI into separate modules.
- Add a Gen 9 OU format registry, format-keyed validation, registration and season checks, and legacy-save defaults.
- Expose both rosters from player-visible protocol events, last-seen HP, observed moves, status and field conditions. Basic battle panel surfaces this state.
- Recover rejected choices with fresh request tokens and bounded retries; preserve terminal spectator replay events.
- Redact AI team exports, registration snapshots and seeds from public career responses.
- Add dependency-free infrastructure tests and real Showdown observation integration coverage. Advanced AI and full graphical team builder remain later milestones.

## v0.1.1
- Replace Torkoal's Yawn with Body Press in Sun and Trick Room team presets.
- Validate every starter archetype independently and report all violations.
- Add career-initialization regression tests and preserve existing careers when validation fails.
- Real Showdown integration tests still require verification with the installed dependency.

## v0.1.0
- Initial single-player Kanto Circuit career prototype.
- 32 AI trainers, eight annual competitions, team editing, rankings, save/load and battle replays.
- Manual and automatic battles, simplified standalone demo, and Showdown adapter.
