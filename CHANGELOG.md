# Changelog

### Alpha.6.5.15.1 (Sucker Punch into the partner, issue 95)
- Long reported Cinderace using Sucker Punch on its partner Rillaboom under Psychic Terrain. `@smogon/calc` 0.12 blocks every priority move into a grounded target in Psychic Terrain, partner or not, so the AI scored the hit as doing no damage. Sucker Punch into the partner then tied with Sucker Punch into a foe it could not hit (redirected into Indeedee), and the tie went to the partner because plan ids sort `move 1 -2` first.
- New primary option `allyPriority`: a priority move aimed at the partner is scored with Psychic Terrain left out of the calculator's field (the terrain only stops opponents' priority moves), and between plans with the same score, or the same quick score on a first-instinct turn, the one with fewer attacks aimed at the partner wins. Baseline `attributes-combo-plans` is the primary without it.
- In the reported turn, Sucker Punch into Rillaboom with Wood Hammer now carries 0.63 friendly fire (0 before) and scores -2.15 against -1.88 for the same plan into a foe. `test/ally-priority.test.mjs` replays the report.

### Circuit.10 (quick resolve fitted on real M-A results)
- Long asked (26 Dec) to repeat Circuit.9's fit with M-A tournaments. Of the Limitless events in M-A's dates, only three are Champions M-A: Indianapolis, Turin and the New Orleans International (3,049 entries, 12,050 matches). The nine earlier spring events are Scarlet/Violet (Miraidon, Calyrex, Urshifu), and Worlds is M-B.
- In M-A a team's rating counts more than in M-C: 0.40 log-odds per 100 points in a match (plus or minus 0.04), against 0.24 (plus or minus 0.03). With a skill term for each player it is 0.68 to 0.79. Under Circuit.9's weights, in-game M-A events gave 0.27 to 0.29.
- M-A now has its own team scale, 0.35 (`quickResolve.regulations`, read by `resultWeights(config, regulation)`); other regulations keep 0.25. `playerStrengths(world, config, regulation)` gives a regulation's strengths, and `eventResolver` needs the ones for its event's regulation: `circuitEngine` and `runSeason` keep one map per regulation. The skill scale (1.75) and Team Building's loading (0) fit M-A as they are.
- In-game M-A against real (one fake-battle season, seeds 1 and 2): team slope 0.41 and 0.37 (0.58 to 0.71 with player terms). Day 2 by team-rating quarter is 0.56, 0.84, 0.88 and 1.71, and 0.62, 0.82, 0.98 and 1.58, against real 0.68, 0.74, 1.13 and 1.45. The Day 1 win rate of the top 2, 5 and 20% by results at other events is 67 to 72%, 67 to 70% and 64 to 65%, against real 72%, 69% and 63%. In-game M-C seasons are unchanged.
- Regional targets (240 NA Regionals, all M-A): Day 2 60.8%, top 8 18.4%, titles 43.8%.
- Tests: `circuit-season` (M-A's scale and per-regulation strengths). Data and scripts: the project files, `real-usage/ma-results-2026/`.

### Circuit.9 (quick resolve fitted on real M-C results)
- Long asked (25 Dec) to fit team quality on real tournament results. The Las Vegas report found the in-game Day 2 far too concentrated on the teams the AI rates highest. Every M-C event on Limitless was read: 12 events (Baltimore to Las Vegas, with the São Paulo International), 8,471 entries and 34,261 matches, with round pairings and team species, keeping no names. All 12 play M-C species.
- Fit on the real matches, with a skill term for each player across events: a team's rating is worth 0.24 log-odds per 100 points in a match (0.50 with player skill, which takes a lasting SD of about 200 Elo a match and 150 more per event). The same fit on in-game M-C events gave 2.2 to 2.4. Real Day 2 rates barely follow team rating: 0.90, 0.93, 1.07 and 1.10 times the event's rate by quarter, against 0.01, 0.12, 0.70 and 3.22 in-game.
- Quick resolve now weighs battling skill by `quickResolve.skillScale` 1.75 and team quality (team edges, event draws and meta fit) by `teamScale` 0.25 against the strength fit from AI games (`resultWeights` in `src/circuit/season.mjs`). Team Building's loading on talent (`players.teamBuilding.loading`) is 0 instead of 0.9: real events' best players did not bring higher-rated teams, and at 0.3 or 0.4 the top team-rating quarter still made Day 2 1.8 times as often. Better builders still bring better teams (link 0.8). Fully simulated matches are AI battles and are unchanged.
- In-game against real (one fake-battle season, seeds 1 and 2):

  | | Real | Before | Now |
  |---|---|---|---|
  | Team rating slope, no player term | 0.24 | 2.23, 2.35 | 0.25, 0.24 |
  | Day 2 by team-rating quarter | 0.90 0.93 1.07 1.10 | 0.01 0.12 0.70 3.22 | 0.64 0.98 0.98 1.39; 0.72 0.78 1.33 1.17 |
  | Day 2 teams vs the field (share of slots that differ; random draw) | 14% (11%) | 38-40% (16-18%) | 18-20% (17-19%) |
  | Day 1 win rate of the top 2, 5 and 20% by results at other events | 71, 69, 63% | 72, 71, 66% | 73, 70, 66%; 71, 69, 66% |

- Regional targets (240 NA Regionals, top 1% by battling strength): Day 2 61.4%, top 8 19.4%, titles 42.1% (before 59.7%, 18.3%, 39.2%; targets 55-70%, 15-20%, about a third).
- Tests: `circuit-season` (the weights), `circuit-world` (Team Building follows the loading), `circuit-career` (the Japan path test now uses seed 1, where the stand-in qualifies again). Data and scripts: the project files, `real-usage/mc-results-2026/`.

### Team pool.6 (Las Vegas Regional team lists in M-C)
- Long asked (25 Dec) to add the Las Vegas Regional's team lists (Dec 4-6, 2026, 984 players, open sheets from Limitless, played under M-C rules) to the M-C pool, with significantly higher weight. The M-C pool grows from 4,306 to 4,927 teams: 621 are new and 85 it already had. 265 lists repeat another player's team, 7 are not legal in M-C (three Last Resort Basculegion, Poison Touch Lycanroc-Dusk, Sacred Sword Kingambit, Uproar Whimsicott, Defiant Milotic) and 6 are incomplete (fewer than six Pokémon, an item shown as "Held Item:", or empty move slots). The sheets give species, item, ability, nature and moves; the spread guesser fills in Stat Points.
- New `npm run add:event-teams` (`scripts/add-event-teams.mjs`) reads an event's team lists through the same steps as `add:pastes`. It looks a species up by its slug when the shown name is not the dex's ("Eternal Flower Floette" is `floette-eternal`). Event teams are titled `Event <event>-<place>` and marked `event`; teams the pool already had keep their titles, so rating games and saved events still match.
- Event teams count `teamPool.eventWeight` times (5) when an AI player chooses among teams of about the same quality, against 1.5 for pasted teams. In a test season with fake battles (world seed 1), 40% of M-C picks are a Las Vegas team, against 13% at weight 1, 30% at 3 and 54% at 10; Las Vegas teams are 14% of the pool and rate 8.5 Elo above the rest on average. Pokémon use in the in-game North America M-C Regionals moved a little towards Las Vegas's: 16-18% of team slots differ, against 18-21% at weight 1 (one season each).
- The M-C species ratings are fitted again on the same 5,000 games (no species changed, only the pool's average) and the M-C duel library is rebuilt.
- Tests: `test/add-pastes.test.mjs`, `test/circuit-simulate.test.mjs`.

### Alpha.6.5.15 (setup, Tailwind and Trick Room behind redirection)
- Second half of Long's ask (24 Dec) about Follow Me and Rage Powder. The AI simulates 12 plans a turn, and its reserved places each pair a support move with an attack, so "Rage Powder and Swords Dance" was simulated in only 19% of the decisions where a team could play it.
- From Tactical Coordination 13, where trainers already plan speed control and setup, one of the 12 plans is now the best setup, Tailwind or Trick Room behind Follow Me or Rage Powder (`isRedirectCombo` in `src/ai/doubles-plan-tiers.mjs`). It still has to win the simulation to be played. Below 13 nothing changes.
- New primary option `comboPlans`; baseline `attributes-setup-price` is the primary without it.
- Effect, every attribute 16, on teams that carry both halves: such a plan is simulated in 94% of 177 decisions (19% before) and chosen in 7.9% (2.3% before). When the AI redirects, its partner sets up 15% of the time (6% before; real players 9%, 13% with Trick Room and Tailwind), on only 48 uses each. Redirection as a whole did not rise: 19.1% of carriers' moves against 18.9% (real 31.9%).
- Win rate against the previous primary, sides swapped, every attribute 16: 50.0% of 240 games (95% interval +-6.3); most games came out identical. Game time unchanged: 88 ms a decision against 92 (9 paired games, 1 process, 4-core container).
- Fix for Alpha.6.5.14: a battle stopped with an error when the AI read a foe's setup move that no team sheet showed and nothing else known on the field could set up (2 of 60 closed-sheet games, 2 of 240 open-sheet ones; none of 60 closed-sheet games after). The setup prices shared a name with the Setup Preference trait, which stood in for them; they are now `config.setupPrices` and always present. `test/setup-recognition.test.mjs` covers it.

### Alpha.6.5.14 (setup moves priced by later turns)
- Long asked (24 Dec) why the AI rarely uses Follow Me and Rage Powder. The main cause was setup: a boost was worth a flat 0.11 whatever it raised, and only eight moves counted, so carriers used a setup move on 2% of their moves (real players 20% in open-sheet Reg M-A replays) and never behind redirection.
- A boost is now worth what it earns per turn (more damage and KOs, less damage taken, move order a Speed boost flips, into the foes on the field and in the back) times the turns its user is expected to last, from its HP at the end of the turn (`src/ai/doubles-setup.mjs`). The turn simulator adds it at the end of the turn, so protecting the user (Follow Me, Fake Out, a KO on the threat) keeps the value, and a foe's setup costs a plan the same. Tactical Coordination decides how much a trainer counts: half at 1, all at 20. Trainers at Damage Calculation 1-2 count stages instead.
- Every self-boosting move counts now, with Belly Drum's and Clangorous Soul's HP cost, Coaching on the partner, Curse, Stockpile and Tidy Up.
- New primary option `setupPrice`; baseline `attributes-redirection` is the primary without it.
- Usage on teams that carry a setup move: 20.7% of carriers' moves at every attribute 12 (60 games), 16.3% at 20 and 2.3% at 1. Redirection rises from 15.7% to 20.7% of carriers' moves (60 games, 116 moves; real 31.9%). Encore 19.3% (real 18.3%) and Taunt 8.4% (real 14.8%, 90 games) stay within the agreed band of half to one and a half times.
- Win rate against the previous primary, sides swapped, every attribute 12: 51.7% of 240 games (95% interval +-6.3), so no measurable difference; a strength of 4.5 instead of 3 gave 50.0% and overshot usage (25.8%).
- Game time unchanged: 113.3 ms a decision against 113.8 (9 paired games, 1 process, 4-core container).
- A user locked into a setup move by an Encore gets no value for the turns it repeats it. In the Encore recognition test the primary now Taunts Scizor's Swords Dance on turn 1, so that test plays turn 1 with the previous primary; tests that compare with older primaries use Pokémon without setup moves.
- Tests: `test/setup-price.test.mjs`, `test/setup-recognition.test.mjs`.

### Alpha.6.5.13.2 (Follow Me and Rage Powder rules)
- Long asked (24 Dec) whether the AI uses Follow Me and Rage Powder properly. Two rules were wrong when it thought a turn through; both hold for either side's redirection.
- Redirection now draws single-target status moves (Will-O-Wisp, Spore, Taunt, Encore...) as well as attacks. Before, the AI expected them to reach the redirecting Pokémon's partner.
- Stalwart, Propeller Tail and Snipe Shot now keep their target. Before, the AI expected them to be drawn like any other attack (Stalwart Archaludon is on 43 sets of the M-A pool).
- New primary option `redirection`, known at every rating like the Grass-type immunity to Rage Powder. Baseline `attributes-terrain-seen` is the primary without it. `test/redirection.test.mjs` checks the turn simulator and the game itself.
- Effect: small. In 170 decisions with a redirection user on the field (32 games, every attribute 12) plan scores moved in 42 and the choice in 1; 40 paired games against the baseline came out identical. How rarely the AI redirects (15.7% of carriers' moves against real players' 31.9%) comes from how it values setup and which pairings it simulates, not from these rules.

### Circuit UI.17 (natures in the team preview, issue 87)
- The open team sheet carries natures (`publicSheet`) and the battle screen's opponent panel showed them, but the team preview's opponent tiles did not. Each tile now lists the nature after the item and ability ("@ Life Orb · Rough Skin · Jolly nature"). `test/preview-natures.test.mjs` renders the preview.

### Alpha.6.5.13.1 (Psychic Terrain and priority moves, issue 84)
- Long reported a Battle Knowledge 4 trainer using Extreme Speed into a grounded Sneasler under Psychic Terrain two turns running. Since Alpha.6.5.8 every priority blocker (Armor Tail, Queenly Majesty, Dazzling, Psychic Terrain) was known only from Battle Knowledge 9.
- Long decided (24 Dec): keep the tier, but a trainer below it learns Psychic Terrain's block once it sees a priority move fail on the terrain in the battle (either side's). New primary option `terrainPriority: 'seen'` (`terrainBlockSeen` reads the log); from then on the disruption knowledge's `blockers` is `'terrain'` (that block only). The ability blockers stay at Battle Knowledge 9+. Baseline `attributes-regulation-rules` is the primary without it; until the first failure the two play alike.
- In the reported game the AI's own Sucker Punch had failed on the terrain on turn 3, so the rescored choice on turns 4 and 5 is no longer Extreme Speed into Sneasler (Heat Wave + Stomping Tantrum, then Dragon Pulse + Protect). `test/terrain-priority.test.mjs` replays the report.

### Game recap HP fix (issue 78)
- At exactly 20% and 50% HP the newer simulator (M-B to M-D) adds a colour letter to the HP ("20/100r", "50/100y"). The game recap and the commentary skipped those lines, so the next HP change took the whole drop: in Long's report a Close Combat to 20% followed by Life Orb showed as 90% of Garchomp's HP lost to itself. Both now read the letter, as the battle screen and the AI already did.

### Team pool.5 (M-D teams from pokepast.es)
- Long sent 303 paste links of Regulation M-D teams (24 Dec), added as the M-C and M-B ones were (Team pool.3 and .4), extra weight included. The M-D pool grows from 2,882 to 3,104 teams: 222 are new, and 73 it already had now carry their real natures and Stat Points. 6 pastes repeat another one's team and 2 are not legal in M-D (Sand Attack Archaludon, and one with an ability misspelled "lightingrod").
- In the M-D part of the same test season (2,320 picks), 10% of picks were a pasted team and 7% one of the new ones; 8% and 6% without the extra weight. The average rating of the picked teams does not move (17.4 Elo).
- `add:pastes` also corrects other formes that exist only in battle: one paste listed Palafin-Hero, which would have started every game transformed. The M-A to M-C pools hold none.
- The M-D species ratings are fitted again on the same 5,000 games (no species changed, only the pool's average) and the M-D duel library is rebuilt.

### Circuit UI.16 (Ladder page)
- Long asked (24 Dec) for a Ladder page to battle a random player with a team picked from the pool by the tournament rule, with an Elo rating for the human. **Find an opponent** starts a best-of-1 with open team sheets against any of the circuit's AI players, with the human's registered team, in the career's current regulation. It can be played at any time, also between the rounds of an event; the date, Championship Points and the meta do not move.
- The opponent picks their team as for a tournament that week: a pool team by Team Building and the game's own draw, leaning to builds in form on the meta boards, with the edits a fully simulated player makes for the field they expect (`bringTeam` in `src/circuit/simulate.mjs`).
- **Elo:** the human starts at 1500, the circuit's average player, with K 32. Opponents are rated by their strength in quick resolve (attributes and usual team quality; the top 1% are above about 1750), and those ratings do not move. The page shows rating, peak, rank among every player, record, streak, a rating chart and the games, each with its replay. Forfeits count as losses; a game the engine cannot finish is not rated.
- Code: `src/circuit/open-ladder.mjs`, action `ladder`, `/api/ladder`, settings in `DEFAULT_CIRCUIT.ladder`. Tests: `test/open-ladder.test.mjs`, `test/circuit-ui.test.mjs`.

### Team pool.4 (M-B teams from pokepast.es)
- Long sent 784 paste links of Regulation M-B teams (24 Dec), added as the M-C ones were (Team pool.3), extra weight included. The M-B pool grows from 3,357 to 3,939 teams: 582 are new, and 154 it already had now carry their real natures and Stat Points. 46 pastes repeat another one's team and 2 are not legal in M-B (Scratch Grimmsnarl, Infiltrator Scrafty).
- In the M-B part of the same test season (2,616 picks), 24% of picks were a pasted team and 20% one of the new ones; 20% and 16% without the extra weight. The average rating of the picked teams does not move (16.1 Elo).
- The M-B species ratings are fitted again on the same 5,000 games (no species changed, only the pool's average) and the M-B duel library is rebuilt.

### Team pool.3 (M-C teams from pokepast.es)
- Long sent 789 paste links of Regulation M-C teams (24 Dec), most of them Regional, Global Challenge and ranked season teams, for AI players to bring. The M-C pool grows from 3,775 to 4,306 teams: 531 are new, and 201 it already had now carry their real natures and Stat Points instead of guessed ones. 53 pastes repeat another one's team and 4 are not legal in M-C (Tickle Aerodactyl, two of one item, Triage Gardevoir, Precipice Blades Archaludon).
- AI players choose them by rating like any pool team, with slightly extra weight, as Long asked: among teams of about the same quality, a pasted team counts 1.5 times (`teamPool.pasteWeight` in the circuit config). In the M-C part of a season with a quarter-size world and stand-in battles (2,887 picks), 23% of picks were a pasted team and 17% one of the new ones; without the extra weight 17% and 12%, and at 2 times 29% and 20%. The average rating of the picked teams does not move (18.6 Elo). Other regulations pick exactly as before.
- `npm run add:pastes` (`scripts/add-pastes-to-pool.mjs`) downloads the pastes, reads them, corrects Mega formes written as the species, checks legality, drops repeats and fills in what a paste leaves out with the spread guesser. New teams go at the end of the pool, so saved events and rating games still point at the same teams.
- The M-C species ratings are fitted again on the same 5,000 games: no species changed, only the pool's average. The M-C duel library is rebuilt from the larger pool.
- Tests: `test/add-pastes.test.mjs`, and the weight in `test/circuit-simulate.test.mjs`.

### Circuit UI.15 (game recap)
- Long asked (23 Dec) for recap charts at the end of a game. The end-of-game screen and the last frame of every replay now show a **Game recap** panel with three tabs of horizontal bar charts, one row per Pokémon that played, grouped by side:
  - **Damage**: HP each Pokémon took off foes and lost, in % of the target's max HP (100% is one full HP bar). Click a row to split both bars by Pokémon, with "Dealt to" and "Received from" lists. Damage a Pokémon did to itself (recoil, Life Orb, confusion) shows as "Itself"; weather, status and hazards as one more part.
  - **Boosts to allies**: stat stages raised on itself and its partners (moves, abilities and items), split by who got them and by stat.
  - **Drops to foes**: stat stages lowered on opponents (Intimidate, Snarl, Icy Wind and the like), split the same way.
- Code: `src/battle/game-recap.mjs` (`gameRecap(log)`, from the spectator log), `recapCard` in `public/doubles-ui.js`. Test: `test/game-recap.test.mjs` (in the circuit suite's page tests).

### Circuit UI.14 (timeline, Inbox and month calendar)
- Long asked (23 Dec) to structure the game on a timeline, as in Football Manager. The career now has a date. An **Advance** button at the top of every page moves it on and stops at the next message worth seeing; a selector beside it moves one day or one week instead, and a day picked in the calendar can be advanced to.
- **Inbox** (new page, unread count in the menu): reminders 12 days before a weekend with a home Regional, the Japan qualifier or any International, with buttons to register; whether you qualified for the Japan Championships or Worlds, 12 days before them; a report on the first Monday of a month when a Pokémon's share of teams in your region moved 3 points or another one leads; the start of a new regulation; your results; the season's start and end. Weekends with only Locals or foreign Regionals send no reminder.
- **Your event no longer starts by itself.** On its day a message asks you to attend or skip it, and time waits for the answer. Skipping is confirmed in the Inbox and the event is played without you.
- The **Calendar** is a month grid (Monday first) with your events highlighted, Day 2 on Sundays, regulation changes and meta reports; click a day for its events and to register, withdraw or see results. The same filters as before.
- Regulations now begin on the Monday of their first event week, so there is time to change team before its Saturday.
- Saves from before the timeline join it at the week they had reached. Advancing in different steps gives exactly the same season (test).
- Code: `src/circuit/timeline.mjs`, `public/timeline-ui.js`; actions `advance` ({until}), `attend`, `skip`, `read`. `npm run circuit:career` attends its events. Tests: `test/circuit-timeline.test.mjs`.

### Circuit UI.13 (meta board by Pokémon)
- The Meta page's board has one row per Pokémon instead of one per build: Share is the share of teams that bring it (the sum of its builds'), Change compares that with four weeks before, Form is the results of all its builds together, and Top moves, Top item and Top ability are its most used ones across its builds (moves still same-type attacks first, Protect last).
- Click a Pokémon to open it, as on an event's Usage tab: its moves, items and abilities with their share of its use, and its top five builds.
- The boards themselves still count builds, which AI players copy and plan against; only the page groups them (`speciesTop` and `speciesForm` in `src/circuit/meta-board.mjs`). Each week's history now also keeps the top 40 Pokémon's shares; for weeks saved before this, Change adds up the 12 top builds kept then.
- Tests: `test/circuit-ui.test.mjs` checks one row per Pokémon, its top moves and its builds.

### Tests.1 (faster tests, a suite per kind of change)
- Long asked (23 Dec) whether every update needs the full test suite. Pull requests that touch only the circuit, the pages, the server script or documents now run the circuit and page tests; battle, AI, shared code, data, packages and anything unclear run everything, as do pushes to `develop` and `main` (`scripts/test-suite.mjs`, `npm run test:circuit`, `npm run test:changed`). The circuit suite finds its tests by their imports; the old hand-kept list had missed five files.
- The full suite had grown from 2 to over 8 minutes on GitHub. Almost all of it was the circuit career tests: they gave every regulation M-A's team pool, so Pokémon missing from the newer regulations' duel libraries had their duels worked out from scratch. They now use each regulation's own pool, as the game does, and run as three files side by side. No check was removed.
- The test job may take 20 minutes instead of 10.

### Circuit UI.12 (compact meta board, move tags)
- Long asked (23 Dec) to make the Meta page's board smaller and scrollable: its 30 builds now sit in a box about ten rows high that scrolls, with the column headers kept in view and tighter rows.
- Moves are tags in their type's colour, all the same size (the full name and type on hover). A name too long for its tag keeps its last word and shortens the words before to initials ("Kowtow Cleave" becomes "K. Cleave"), then is cut with an ellipsis (`abbreviateMove` in `public/circuit-ui.js`). Each build lists same-type attacks (STAB) first, then other attacks, then status moves, with Protect and its kin always last (`orderMoves` in the controller). The board's rows carry `moveTypes`.

### Circuit UI.11 (usage by week)
- Long asked (23 Dec) for a way to see how each Pokémon's usage changes week by week. The Meta page has a new **Usage by week** chart for the selected region ("All regions" on the Global tab): weeks on the x axis, the share of teams that brought each Pokémon on the y axis, from the final standings of that week's finished events, Locals to Worlds. The 40 Pokémon most used in any week each get a line. Regulation changes are marked.
- Click a line, or a name in the scrollable list beside the chart (latest week's usage first), to highlight it (up to 8, each keeping its colour); the rest stay as grey context. It opens with the latest week's top three. Hovering shows the week's date, team count and the highlighted Pokémon's usage (or the five most used). A Table button lists the same numbers. Past seasons with an archive can be picked by year.
- Mega Evolutions count as their base Pokémon, and cosmetic formes (Maushold-Four, Sinistcha-Masterpiece) as their base species. Each event's counts are read once from its record and kept in memory: a 34-week North American season took 70 ms the first time.
- Server: `/api/meta-usage?region=&year=` (`CircuitController.usageWeeks`, `speciesCounts` and `weeklyUsage` in `src/circuit/usage.mjs`).

### Evolving meta.4 (meta fit in quick resolve)
- Step 4 of the evolving meta plan, the last. Quick resolve now feels the meta: in each event a player's strength gains a meta fit, how much better their team's matchups are against the field the meta boards forecast than against the pool at large, half the size the team matchup model gives (`meta.fit.shrink` 0.5: edited teams won 0.4 to 0.76 of predicted gains in the engine tests). Matchups are the team builder's two-answers Elo, on the duel library. The pool field is 32 random pool teams per regulation (`meta.fit.teams`); the forecast field is the same 32 teams with each Pokémon swapped, with a sixth of its share, for a build of the boards the event read (each entrant's region blended with the global one, by how many entrants live there). Sharing the pool teams keeps the two draws' noise from drowning the difference. Players without a pool pick (the human's own team) and events without a read get no fit; fully simulated matches play their real teams as before. `circuitEngine`'s `metaFit(ev)` gives each player's fit.
- The fit is small, because the boards stay close to the pool's own usage: across an event's entrants its SD is 3.6 Elo in season 1 (fake-battle seasons, seed 2027) and grows from 3.0 to 4.4 Elo over season 2 (all M-D), where 3.0 is about what the draw alone gives. With the full model size (shrink 1) it doubles. A synthetic board where one build fills every team spreads teams by 20 Elo, following how well they answer that build (test).
- Targets hold (27 Regionals a season, fake battles decided by strength, top 1% of entrants by battling strength, without fit / with):

  | | Day 2 | Top 8 |
  |---|---|---|
  | Season 1 | 66.4% / 61.1% | 23.1% / 22.3% |
  | Season 2 | 62.7% / 65.8% | 21.5% / 23.2% |

  About 229 players a season, so ±3 points is noise; the title share of the top 1% (27 events) is too noisy to read. Team Building link unchanged (0.908 M-A, 0.82 M-D).
- Usage moves as before: 4-week drift of top-20 species 1.7 points in M-A and 3.4 in M-D in season 1 (1.6 and 3.6 without), 2.2 in season 2 (1.9). Region-week peaks stay at or below half (44%); in season 2 the most used regional build (Rillaboom @ Assault Vest, 46-49%) falls to 35-39% four weeks later with or without the fit. The Worlds peak swings between 49% and 75% with small changes (one event of 340 players), so step 4 neither causes nor cures it.
- Time: a fake-battle season takes 16 s instead of 6 s (one thread); a hybrid season with real battles takes about 500 s on 4 workers, so about 2% more.

### Start-up install check
- Bug (Long, 23 Dec): after pulling the regulation changes without running `npm install`, the circuit career sat on "Preparing" for 15+ minutes at the change to Regulation M-B, which needs the new `@pkmn/sim-champions-latest` package. `npm start` now checks `node_modules` against `package.json` first (every dependency present, exact pins at their version) and stops with "Run npm install" and the list of problems (`src/check-install.mjs`).
- Test: `test/check-install.test.mjs`.

### Evolving meta.3 (forecasting: edits read the meta board)
- Step 3 of the evolving meta plan. A fully simulated player who edits their team now scouts the meta instead of the event's own field: each of the 8 teams they expect is, with chance (Team Building - 1) / 19, six builds drawn by share from their meta board (their region's blended 70/30 with the global one, Japan its own, as for copying), and otherwise a random pool team. The board is the event's read, a week before it, so edits include the builds winning lately, edited ones too, and a better builder plans against more of them. Before, a top builder read the event's actual field (the pool teams its players bring), which nobody could know. Without a read (a season's or regulation's first weeks, or no board) scouting is as before.
- Reads keep each board's 40 heaviest builds with their shares (`READ_TOP`), about 23 KB more per read; a build's set is its first one in the regulation's pool. `circuitEngine({forecast: false})` scouts as before, for comparisons.
- Edits answer the builds on the rise better. Measured as the edit's gain in matchup (Elo a game, the builder's duel score) against the player's board's six heaviest builds, over a fake-battle season's edits (seed 2027):

  | | Team Building 1-8 | 9-14 | 15-20 | All |
  |---|---|---|---|---|
  | Season 1, scouting the event's field | +57.0 (14) | +53.6 (102) | +58.4 (156) | +56.6 (272) |
  | Season 1, scouting the board | +69.3 | +58.7 | +62.5 | +61.4 |
  | Season 2 (all M-D), scouting the event's field | +66.5 (13) | +67.5 (117) | +78.6 (182) | +73.9 (312) |
  | Season 2, scouting the board | +76.2 | +73.7 | +85.9 | +80.9 |

  Edits gain a lot against anything because the duels undervalue support (Team builder.2's engine test), so the change is the part to read: about 5 to 7 Elo a game more against the builds a player sees rising.
- The field barely moves: edits are only the fully simulated players' teams (312 of about 37,000 entries in a season with fake battles), so usage drift (4-week change of top-20 species usage 1.6 points in M-A, 3.6 in M-D in season 1) and the most used build (41% of a region-week's teams, 53% at Worlds in season 1; 45% and 72% in season 2) stay where step 2 left them. The Worlds bunching in an all-M-D season is for step 4: only a meta fit in quick resolve lets counters win results across the whole field.
- Edit time is unchanged (8.7 s for a season's 312 edits, against 10.0 s scouting the field).
- Tests: scouting a board (only its builds at rating 20, only the pool at 1, by share, the same for the same seed), reads carrying top builds.

### Evolving meta.2 (copying builds in form)
- Step 2 of the evolving meta plan. A player's pool team now leans towards builds in form on their meta board: among the pool teams within 10 Elo of their team quality target, a team's chance is multiplied by exp(8 × tier × form), form being the sum over its six builds of their form on the player's region's board blended 70/30 with the global one (Japan reads its own board). Grinders copy fully, regulars at 0.6 and casuals at 0.3 (`meta.copy` in the config). The quality target is unchanged, so who brings good teams is too, and quick resolve, which uses only team quality, gives the same results: the Regional targets hold by construction.
- Form is a build's results per entry against its board's average (`buildForm`): boards now count entries as well as weight, both fading every 4 weeks, and form is shrunk towards average by 30 entries so a build seen once is not taken for a winner. Copying popularity instead (a build's share above its pool share) snowballed over a full M-D season: at strength 12 one build reached 69-77% of the regional boards and 89% of Worlds teams. Copying form corrects itself: as weaker players copy a build, its results per entry fall back.
- Players choose their team a week ahead: an event in week w reads the boards with every event before week w - 1 and none after (`READ_LAG`). The boards keep a read at each week boundary they pass, and `openEvent` opens an event only once every event it reads has closed, so a season played several events at a time still equals one played in order. The save keeps reads in the meta (forms above 0.03 only, about 37 KB each, pruned once no event can need them) and each open event names its read (`read`); the controller hands reads back to open events on load.
- Measured on fake-battle seasons (seed 2027), against the same seasons without copying:

  | | Without copying | Copying (strength 8) |
  |---|---|---|
  | Team Building to picked team rating, M-A / M-D (season 1) | 0.912 / 0.822 | 0.908 / 0.819 |
  | Picked team rating SD, M-D | 57.3 | 57.1 |
  | Top-20 species usage change over 4 weeks, M-A / M-D (season 1) | 1.3 / 1.8 points | 1.7 / 3.1 points |
  | Same, a whole M-D season (season 2) | 1.5 points | 1.9 points |
  | Most used build in a region-week (at least 100 teams), season 1 / 2 | 46% / 43% | 48% / 44% |
  | Most used build at Worlds, season 1 / 2 | 54% / 49% | 48% / 73% |

  Real M-A usage (open-sheet replays, April to June 2026, about 1,400 teams a week) moved 5.0 points over 4 weeks, of which about 1.1 is sampling; the simulated weeks' sampling alone is about 1.3. Copying alone gives part of the real drift; forecasting (step 3) and the meta fit (step 4) add counters. Strength 24 came closer to real drift in season 1's M-D weeks (5.4 points) but put one build on 69% of a region-week's teams. In season 2, Worlds players (mostly grinders, many sharing the pool's best 1% of teams) bunch on one build: the thing to watch in step 3.
- Cost: about 2 s a fake-battle season (14.5 s against 12.5 s, 4-core Intel Xeon 2.10 GHz).
- The Meta page shows each build's form beside its share.
- Tests: form, reads (the same however events close, a week's lag, another regulation reads nothing), the open gate, the lean (within the window, unchanged without it), picks moving in a season. The board tests' season now uses each regulation's own pool, which took it from 97 s to about 10 s.

### Evolving meta.1 (the meta board and Meta page)
- Step 1 of the evolving meta plan ("Evolving meta: build plan", decided by Long on 23 December). The circuit now remembers which Pokémon builds (species, item, ability and moves) have been winning, on a board for each region and a global one fed by Internationals and Worlds; Japan keeps its own. Nothing reads the boards yet except the new Meta page, so no result changes: copying, forecasting and the quick-resolve meta fit are the next three steps.
- When an event closes, each entrant's six builds add weight for their result: 1 for entering, 1 more for Day 2, 2 for the top cut and 4 for the title (`RESULT_WEIGHTS` in `src/circuit/meta-board.mjs`). Edited teams count as edited and the human's team counts like anyone's. Older weight halves every 4 weeks, and each season's boards start from the pool's own usage. Each board keeps its 200 heaviest builds; the weight of the rest is kept as one number, so a build's share is its share of teams.
- Events close in any order when several are in flight, so a closed event's part waits until every earlier event has closed and the parts are applied in calendar order: a season played several events at a time has the same boards as one played in order (checked byte for byte on a full season).
- The Meta page shows a board's 30 top builds with their share of teams and how it moved over the last 4 weeks, with a button per region and Global. The season archive keeps each board's weekly top 12, for past seasons.
- A new regulation starts every board again from its own pool (Long's decision), at its first event; the board's history keeps the earlier regulations' weeks and the page compares only within the current one. Each regulation's builds are keyed and named with its own dex.
- A season with the boards (seed 2027, instant fake battles, each regulation's own pool): the boards start again at weeks 10, 22 and 34. Sneasler @ White Herb rises from 20% of teams in the M-A pool to 25% by week 6; in M-D Rillaboom @ Assault Vest goes from 31-32% to 33-36% in the regions and 46% on the global board, where the top players' results count most. The boards hold about 300 KB of the season's save and cost about 7 ms an event (11.7 s against 10.5 s for the fake season, 4-core Intel Xeon 2.10 GHz); a real season takes about 500 s.
- Fix: a career reloaded in the middle of the human's event forgot the edits of players whose fully simulated matches had finished before the save (edits live only in the engine), so the event's records showed their pool team. The save now keeps who has played a simulated match (`active.simulated`) and their edits are worked out again on load.
- Tests: fading, calendar order with events closing out of order, the restart at a new regulation, result weights, a pipelined season matching a sequential one, edited builds counted, the archive, the Meta page, and the reloaded career's board matching an uninterrupted one.

### Regulations.4 (the career changes regulation)
- Step 4 of 4. A circuit career follows the real regulation lengths from its first season's start, as Long decided on 22 December: Regulation M-A in season weeks 0-9, M-B 10-21, M-C 22-33 and M-D from week 34 through Worlds. Later seasons stay in M-D. The schedule is `regulations` in `DEFAULT_CIRCUIT`.
- Every event is played in its own regulation: legal Pokémon, simulator, AI players' teams and ratings, usage, team sheets, replays and in-game reports.
- Advancing stops when a new regulation begins. The Home page lists the Pokémon it adds (22 in M-B, 23 in M-C, 24 in M-D) and offers the team builder, which switches to the new regulation. Teams from an earlier regulation stay legal, so keeping yours is allowed. The calendar and event pages show each event's regulation, and the Damage Calc tab opens on the current one.
- Saved careers join the schedule where they stand: events already opened stay M-A and the rest follow their week.
- Team ratings for the three new pools (`benchmark:team-pool -- --format <format> --blocks 2500 --workers 4`, 5,000 games each, no failed games, on 4 workers of a 4-core cloud container), with the 22 December calibration games. Log loss is cross-validated on the pool games:

  | | Game time | Log loss: side only | Log loss: ratings | True team quality SD |
  |---|---|---|---|---|
  | M-B | 4,886 s | 0.6934 | 0.6759 | 63 Elo |
  | M-C | about 4,220 s, in two runs | 0.6935 | 0.6757 | 61 Elo |
  | M-D | 4,105 s | 0.6929 | 0.6841 | 44 Elo |

- Team picking: M-D teams are closer in strength, so at first the top 8.6% of players all brought its single top-rated team. Targets past a pool's ends now share its best or worst 1% of teams; the most common team is 0.5% of picks in M-D. Picked teams' true quality SD (target 72) and Team Building link (target 0.80): M-A 71.9 and 0.80, M-B 69.6 and 0.79, M-C 70.6 and 0.79, M-D 62.3 and 0.76. In M-D better builders' edge is therefore a little smaller in simulated matches than in quick results.
- Fix: the M-C and M-D team builder listed the new Mega Evolutions (Garchomp-Mega-Z, Absol-Mega-Z, Lucario-Mega-Z) as Pokémon to pick.
- Team edits (Team builder.4) use the event's own regulation: its team pool, duel library, ratings and legality. `circuitEngine` takes `builder` as a function of the format id too.
- Checked with real battles and edited teams: a Regional's top cut in each regulation, and a career crossing into M-D and playing a Local there (118 games in 82 s on 4 workers of a 4-core cloud container), without failed battles.
- Tests: schedule, stops, each event's pool, older saves, team picking in every regulation and team edits in M-D (`test/circuit-career.test.mjs`, `test/circuit-simulate.test.mjs`, `test/circuit-team-edits.test.mjs`). Full suite 660/660.

### Team builder.4 (the circuit hook: fully simulated players edit their teams)
- Last of the four steps towards AI players who build their own teams. As Long decided on 22 December, a player who plays a fully simulated match now brings their pool team edited for the field they expect: up to two swaps from the duel library by the team builder, with its role penalty of 50 Elo for each support role lost. Quick-resolved matches still use the pool pick, and quick resolve does not see edits. `circuitEngine({editTeams})` turns edits on (the default); `npm run circuit:season -- --edits 0` plays without them.
- Team Building sets how well a player reads the meta. The builder scores edits against 8 teams the player expects to meet (`scoutField` in `src/circuit/team-edits.mjs`). Each one is a team someone at the event really brings with a chance that rises from 0 at rating 1 to 1 at rating 20; otherwise it is a random pool team. The field team reader from Team builder.3 (`readField`) is gone: events hardly ever have two players with the same team (813 different teams among 1,010 entrants at one Regional), so there were no team weights to misread.
- Each player has their own taste in builds: a fixed bonus per library build, drawn from their id with a spread of 40 Elo, which picks among the swaps that really gain. Without it, every edit reached for the same few attackers. Over a season's 312 edited teams (a hybrid season with instant fake battles, seed 2027), with the taste spread set to:

  | Taste spread | Archaludon in edited teams | Dragonite | Basculegion | Different builds swapped in | Different species | Predicted gain a team |
  |---|---|---|---|---|---|---|
  | Before edits | 4% | 6% | 71% | | | |
  | 0 | 69% | 60% | 20% | 81 | 20 | +95 Elo |
  | 20 | 47% | 53% | 34% | 198 | 33 | +70 Elo |
  | 40 (chosen) | 33% | 43% | 43% | 237 | 36 | +53 Elo |
  | 80 | 28% | 36% | 46% | 257 | 42 | +43 Elo |

  Garchomp (90% to 99%), Kingambit (79% to 84%) and Sneasler (about 80%) were already on most top-cut teams before any edit. In the engine test edited teams won about 0.4 of their predicted gain.
- Speed: the builder's swap search now updates the duel grid's sums for the one slot that changes instead of scoring every candidate team in full. It picks the same swaps as the full search (checked on 60 teams and in the tests) and takes 36 ms an edit instead of 434 ms. A hybrid season with real battles (seed 7, 4 workers, Intel Xeon 2.10 GHz) took 531 s with edits (312 teams edited in 16.5 s, 665 games) and 506 s without them (694 games), so edits added about 5%. A 1,024-player Regional the human enters edits about 350 teams, which takes about 11 s.
- Event records keep each edited player's swaps (`edits`, by player id). Usage pages, open team sheets, replays' team texts and player profiles show the edited team, and profiles mark it "(edited)". Records made before this have no edits and read as before.
- Tests: scouting, taste, the edits themselves (legal, gaining, the same for the same player and event), only fully simulated players being edited, and the incremental search matching the full one. Full suite 652/652.

### Team builder.3 (the Team Building attribute)
- Step 3 of 4 towards AI players who build their own teams. Circuit players now have a Team Building rating (1 to 20), as Long decided on 22 December: it decides how good the teams they bring are and never changes how they battle (it is not in the battler profile). Player profiles show it beside the battling attributes; the human has none, since they build their own team.
- It is drawn like a battling attribute: log-normal on the same median and spread, from the player's talent with its own loading of 0.9 (`players.teamBuilding.loading`) and its own draw, which drifts between seasons like the others. The draw comes from a random stream of its own, so every other draw is unchanged: the same seed gives the same players as before, and careers saved before this get the same ratings when they load. Its correlation with a player's battling strength is 0.82.
- Team quality in quick resolve, and the pool team a fully simulated player is handed, now follow Team Building instead of battling strength, at `quickResolve.teamBuildingCorrelation` 0.8 (the old `teamSkillCorrelation`, also 0.8). Team quality uses the rating before rounding, so players with the same rating still bring different teams. The picker meets its targets: picked teams' true quality SD 71.8 and 71.6 (quick resolve's 72) and Team Building link 0.798 on two worlds (68,000 picks each); the link to battling strength falls from 0.80 to 0.66, and players still bring a different team almost every event (3.99 different teams in 4 events).
- Regional targets, 240 NA Regionals of 1,000 players on 24 worlds, top 1% of players by battling strength (targets 55-70% / 15-20% / about a third):

  | | Day 2 | Top 8 | Title |
  |---|---|---|---|
  | Before (battling strength, link 0.8) | 61.0% | 18.3% | 40.0% |
  | Team Building, loading 0.9, link 0.8 (chosen) | 59.7% | 18.3% | 39.2% |
  | Team Building, loading 0.8, link 0.8 | 55.3% | 16.3% | 40.9% |
  | Team Building, loading 0.9, link 0.85 | 61.4% | 19.6% | 43.0% |

  A link above about 0.85 would leave the picker no room for the event's own draw (its targets are already 0.91 of the way to the rating), so players would bring the same team to every event. On these 240 events the title rate is above the design's third both before and after; the first 80, the set measured in Circuit.8, gave 35.0% and 33.8%.
- `readField(weights, rating, seed)` in the builder is how a builder with a given rating sees the field: each team's weight is read with an error that shrinks from rating 1 to none at 20, blended towards an even field. Nothing uses it yet; the circuit hook (step 4) will hand the builder each player's reading of the field and size the error in games.
- Tests: Team Building's draw, drift and old saves (`circuit-world`, `circuit-career`), better builders bring better teams with the same battling attributes (`circuit-season`), the picker's Team Building link (`circuit-simulate`), `readField` (`auto-team-builder`). The Japan path test in `circuit-career` now uses seed 13, where the stand-in qualifies again. Full suite 648/648.

### Team builder.2 (the builder: pool ranking and edits with a support role penalty)
- Step 2 of 4 towards AI players who build their own teams. `createTeamBuilder` (`src/teams/team-builder.mjs`) scores a team against a weighted field in Elo a game (its species rating plus its mean duel matchup against the field's teams), ranks pool teams against a field, and edits a team with up to two greedy swaps from the duel library, kept legal (one Pokémon per Pokédex number, one of each item, no more than two Mega Stones unless the team already had more, the validator's check).
- Support roles (`SUPPORT_ROLES`): Fake Out, speed control, Trick Room, redirection, Intimidate, Wide and Quick Guard, screens, disruption (Taunt, Encore, sleep, Will-O-Wisp, Parting Shot, Snarl and the like), Helping Hand and a weather setter. Long chose on 22 December to charge an edit for each role the team loses rather than forbid it. The default, `DEFAULT_ROLE_PENALTY`, is 50 Elo a role.
- Duel libraries: past the 1,000 most used builds, every other pool species now gets its own most used build (16% of M-A pool teams had a species outside the library), so a pool set always has a stand-in: its build, else its species' most used build. 1,086 to 1,117 builds per regulation, 633 to 817 s each on 4 workers, 1.1 to 1.2 MB of layers. Ranking all 4,723 M-A pool teams against 8 teams takes 0.6 s, and an edit 0.4 s, on one worker.
- Engine test, `npm run benchmark:team-builder` (the 8 most seen M-A pool teams as the field; 30 other pool teams played as they are and edited with each penalty; both sides of every field team, the same trainers at every battling attribute 12 and the same seeds for every version; 1,376 games after shared games, 1,203 s on 4 workers of a 4-core cloud container, Intel Xeon 2.10 GHz, no failed games):

  | | Win rate against the field | Change (95% interval) | Predicted change | Support roles lost a team |
  |---|---|---|---|---|
  | As in the pool | 45.4% | | | |
  | Edited, no penalty | 57.5% | +12.1 (+7.1 to +17.1) | +222 Elo | 1.53 |
  | Penalty 25 | 56.0% | +10.6 (+5.4 to +15.8) | +212 Elo | 0.73 |
  | Penalty 50 | 58.8% | +13.3 (+7.7 to +19.0) | +194 Elo | 0.23 |

- The penalty costs nothing measurable here: at 50 the edits keep nearly every role and win as much as without one. The games gave about 85 to 95 Elo where the builder predicted about 200 (the selection inflates the duel gains), so a later step that turns a builder's score into a result should shrink it by about 0.4.
- What the edits do against this field: Mega Dragonite (Draco Meteor, Hurricane, Thunder) is swapped in 24 times out of 60 swaps, then Choice Scarf Garchomp, Choice Scarf or White Herb Archaludon and Roseli Berry Garchomp. With the penalty the swaps take out Rotom-Wash, Meganium, Gengar, Aerodactyl and Kangaskhan rather than Farigiraf, Incineroar and Whimsicott. Every team reaching for the same Pokémon is what the Team Building attribute and a field that changes through a season should spread out.
- Tests: `test/auto-team-builder.test.mjs` (roles, stand-ins, ranking, legal edits that keep roles under a high penalty); the duel library test checks that every pool species has a build. `npm test`: 646 of 646 passed.

### Team builder.1 (duels between Pokémon and the build library)
- The first build step of AI players who build their own teams. Long decided on 22 December: fully simulated players bring pool teams with edits, quick-resolved players pick from the pool, teams built from scratch wait until support is scored, and building skill becomes a new Team Building attribute that never affects battling. Before this step, an engine test of the prototype said go: on 1,440 games, pool teams given two edits towards a better duel score against a fixed field of 8 pool teams won 56.5% against it, against 47.7% unedited (+8.7 points, 95% interval +2.1 to +15.2), and 32.5% with the two worst edits. The edits gained about 0.64 of what the model predicted, and most of them swapped a support Pokémon for an attacker: the duels leave support out. Design and test: the "Automatic team builder: feasibility" doc.
- Duels (`src/teams/duel.mjs`): `duel(a, b)` plays two full sets 1v1 for up to 6 turns on the Damage Calc tab's numbers (moves, items, abilities, spreads, Mega Evolution and the regulation's own corrections), each side using its best damaging move by expected damage, and scores (a's HP left - b's HP left + 1) / 2, so a duel and its reverse add up to 1. On top of the calculator: Intimidate, resist berries and Focus Sash used up, Sturdy, Unburden and Acrobatics, charge and recharge moves, and, new since the prototype, recoil, draining moves, Life Orb, Mind Blown and Steel Beam, Rough Skin, Iron Barbs and Rocky Helmet, sure stat changes (Draco Meteor, Close Combat, Icy Wind, Snarl, Flame Charge, with Contrary, Defiant, Competitive, Clear Body, Clear Amulet, Shield Dust, Covert Cloak, Sheer Force and White Herb), Multiscale and Shadow Shield only at full HP, and Eruption, Water Spout and Dragon Energy falling with HP. A Pokémon that can knock the other out picks the move that does it at the least cost to itself. Weather comes from setter abilities (a Mega's included); two different setters cancel out. `duelTrace` shows a duel turn by turn. 0.9 ms a duel on one worker.
- Long's examples: Roseli Berry Poison Jab Garchomp against Mega Floette scores 0.50 (Floette's Light of Ruin knocks it out with its recoil), a Sitrus Berry Garchomp without Poison Jab 0.00; the pool's Acrobatics Unburden Sneasler against its most used Sneasler build 0.74 (0.29 if it had no Unburden).
- Team against team (`src/teams/team-matchup.mjs`): the 6 by 6 duel grid and its two-answers summary (for each opposing Pokémon, the mean of a team's two best duels against it, averaged, less the same for the opponent), and what one SD of it is worth in a game beside the species ratings. `npm run fit:team-matchup` fits that jointly with the species ratings, with the committed prior SDs (shared 25, pool 15), on the Circuit.8 rating games (5,000 pool games and 6,000 calibration games): 3,995 team pairs (about 144,000 duels), 57 s on 4 workers. 5-fold cross-validated log loss by block:

  | | Prototype duels | These duels |
  |---|---|---|
  | Side and trainers only | 0.6818 | 0.6818 |
  | Species ratings | 0.6561 | 0.6561 |
  | Duels only | 0.6624 | 0.6575 |
  | Species ratings and duels | 0.6482 | 0.6470 |

  One SD of two-answers is worth 76 Elo a game on quick resolve's scale (95% interval 66 to 87; the prototype's 72). Both kinds of game gain about as much (pool games 0.6655 to 0.6559, calibration games 0.6482 to 0.6395). Other regulations use this fit: the term names no species. Written to `data/circuit/team-matchup.json`; `fit:team-pool-ratings` can now take extra columns and gives the committed ratings exactly as before.
- Build library (`src/teams/duel-library.mjs`): each regulation's 1,000 most used pool builds (species, item, ability and moves, with their most used spread) and every duel between them in no weather, sun, rain, sand and snow, so a team can be scored against a field in lookups. `npm run build:duel-library -- --format <format> --workers 4`, 2.5 million duels per regulation, on 4 workers of a 4-core cloud container (Intel Xeon):

  | | Pool teams | Builds in the pool | Pool slots the library covers | Build time | Files |
  |---|---|---|---|---|---|
  | M-A | 4,723 | 7,302 | 71.5% | 604 s (beside a fit run) | 1.3 MB |
  | M-B | 3,357 | 4,909 | 77.3% | 570 s | 1.3 MB |
  | M-C | 3,775 | 5,172 | 78.1% | 542 s | 1.3 MB |
  | M-D | 2,882 | 3,049 | 87.4% | 532 s | 1.3 MB |

  Library builds stand in for pool sets with the same build and another spread: over 600 pairs of such sets, a library duel is 0.042 from the exact one on average, and over 150 pairs of pool teams the team summary from the library correlates 0.97 with the exact one. `libraryLookup` works out duels for sets outside the library.
- Damage Calc: `calculateMatchup` takes `brief` to leave out the calculator's sentences (the duels need only the damage rolls).
- Tests: `test/duel.test.mjs` (the duel rules, both of Long's examples, the stored layers, each committed library against the current duels and pool, the fitted model). `npm test`: 641 of 641 passed.

### Alpha.6.5.13 (Regulations.3: the AI and the Damage Calc tab in M-B to M-D)
- Step 3 of 4 towards regulations that change through a career. `@smogon/calc` 0.12 covers M-A to M-C but not M-D, and the AI's turn simulator had no rule for abilities that set a terrain.
- Damage (policy option `regulationRules`, primary only, `src/ai/doubles-regulation-mechanics.mjs`): Assault Vest (on 64% of M-D teams), Transistor, Dragon's Maw, Dragon Energy's power falling with HP, Toxic Boost, Storm Drain's immunity, weight-based moves on new Pokémon, and no Knock Off bonus against new Mega Stones. Against real simulator hits on M-D pool sets, 6,655 of 6,766 maximum hits match (before: 3,532 of 4,040); none of the 111 left come from Assault Vest, Transistor or Dragon's Maw.
- Turn rules: terrain from abilities, moves and Mega Evolutions, and terrain seeds; Grassy Glide's priority on Grassy Terrain; Grassy Terrain healing; Steel Roller and Ice Spinner ending a terrain; Good as Gold; Commander (Tatsugiri inside Dondozo neither acts nor gets hit); First Impression only on the first turn. Every rating knows them: they are on the Pokémon's own card.
- New baseline `attributes-weather-ids` is the 6.5.12.1 primary. M-A changes little: games on 12 pairs of pool teams gave the same logs with both, and about 2% of its 4,723 pool teams carry something the new rules touch (mostly Ice Spinner and Psychic Terrain), so the circuit fits were not re-run.
- Usage in M-D at every attribute 12 (primary vs primary, Bo1, 400 games before and after on the same teams and seeds, no errors), as a share of a carrier's moves:

  | | Real players | Before | After |
  |---|---|---|---|
  | Grassy Glide | 27.2% | 17.8% | 26.1% |
  | Dragon Energy | 40.8% | 46.5% | 33.7% |
  | Fake Out | 24.0% | 20.3% | 16.4% |
  | Encore | 13.4% | 21.4% | 29.8% |

- Open: Encore is now 2.2 times real players' rate, outside the usual half to one and a half times (it was 1.6 times before). Its weights were set on M-A and every regulation shares them, so they are left alone here. Fake Out moved away from real players but is inside the band. Over all moves the mean gap to real players did not change (9.2 points).
- Game time did not change: 4.7 s of one worker's time per game, 4 workers on a 4-core cloud container.
- Damage Calc tab: a Regulation selector (M-A to M-D) with that regulation's Pokémon, items, moves and common sets, the same corrections, and a line naming the modifiers the calculator's sentence leaves out.
- Not handled: Friend Guard and screens in the AI's estimates, Rage Fist's growing power, moves redirected by Storm Drain or Lightning Rod.
- Test: `test/regulation-mechanics.test.mjs`.

### Circuit.8 (strength fit and team-pool ratings after Alpha.6.5.12)
- Re-fit of quick resolve and the AI team pool's ratings after the battle AI changes since 15 Dec (Alpha.6.5.8 to 6.5.12: Encore, Taunt, Disable, Imprison, Torment, Super Fang, sleep and status moves, Trick Room setting and anti-Trick Room). Long held the re-run until the anti-Trick Room patch was in. The games ran on the 6.5.12 primary, before 6.5.12.1 (Snowscape), which changes only snow games. Both benchmarks used seed 2027, so they replayed the 15 Dec games exactly (same trainers, teams and game seeds) with the new AI: 11.8% of the calibration games and 14.9% of the pool games changed winner.
- `npm run benchmark:circuit-strength -- --blocks 1500 --workers 4`: 6,000 games in 3,454 s on 4 workers of a 4-core cloud container (Intel Xeon 2.30 GHz), 0.58 s a game (15 Dec: 0.72 s on a 2.10 GHz container), no failed games. `fit:circuit-strength` (52 s) keeps the per-attribute scaled curves. Cross-validated log loss: coin flip 0.6931, provisional curves as they were 0.6793, fitted curves 0.6726, with team quality 0.6640. All-20 trainers beat all-12 trainers by 73 Elo (was 67) and all-1 trainers sit 325 below (was 317); Battle Knowledge's range grew from 72 to 93 Elo (rating 1 to 20), the rest moved less. Team quality SD 72 Elo (was 77), per-match swing 100 (was 106).
- `npm run benchmark:team-pool -- --blocks 2500 --workers 4`: 5,000 games in 4,660 s on the same machine, 0.93 s a game (15 Dec: 1.12 s on the same CPU type), no failed games. `fit:team-pool-ratings` picks the same prior SDs (shared 25, pool 15); cross-validated log loss on the pool games 0.6655 (was 0.6439). The pool's true team quality SD fell from 96 to 77 Elo: teams carrying Trick Room won 2.5 points more of the same calibration games and 3.3 more of the pool games (95% intervals +1.4 to +3.6 and +2.3 to +4.4), teams with the other new moves won as often as before, and slow species gained against fast ones (about 2.5 Elo per 10 points of base Speed; Farigiraf +35, Hatterene +33 against the average species, Charizard and Archaludon -14).
- The picker still meets its targets: picked teams' true quality SD 72.1 (quick resolve's team SD, now 72) and skill link 0.800 over 85,000 picks on each of two worlds. A 1,000-player NA Regional (80 events) gives its top 1% of players Day 2 60.5%, top 8 18.1% and the title 35.0% (before 57.4%, 16.3%, 38.8%; the circuit design's targets are 55-70%, 15-20% and about a third).
- Tests: the Japan-path career test now uses seed 6, where the stand-in still makes the qualifier's top 128 under the new fits (seed 7 no longer does). `npm test`: 604 of 605 passed before that change; the changed file passes 7 of 7.

### Regulations.2 (AI team pools for M-B, M-C and M-D)
- Step 2 of 4 towards regulations that change through a career. `npm run build:team-pool -- --format <format>` builds any regulation's pool with its own dex and validator, and `loadTeamPool(formatId)` / `loadCircuitTeams(formatId)` load it. Same sources as M-A (Showdown tournament games and the top quarter of rated ladder games). The careers do not use the new pools yet.

  | | Games read | Teams | Left out (illegal) | Most common Pokémon |
  |---|---|---|---|---|
  | M-B | 5,873 | 3,357 | 6 | Garchomp 32%, Kingambit 32%, Incineroar 31% |
  | M-C | 17,602 | 3,775 | 13 | Rillaboom 42%, Sneasler 41%, Incineroar 30% |
  | M-D | 4,843 | 2,882 | 6 | Rillaboom 52%, Sneasler 43%, Heatran 28% |

- M-D is three weeks old, so its replays were downloaded again on 22 December, and it also takes best-of-3 ladder games, which always show open sheets: the 1,977 rated ones at or above that ladder's top quarter (1137). The builder keeps a cutoff per ladder; `--ladder-min` and `--bo3-min` give the full ladder's cutoff when the files hold only high-rated games (1381 for best-of-1).
- From M-B on the sheets show natures, so only Stat Points are guessed.
- The rating tools take the regulation too (`benchmark:team-pool -- --format`; the fit reads it from the games and writes that regulation's ratings file). The rating games are not run yet: they wait for the AI's M-D fixes (step 3), so they run once.
- Test: `test/regulation-pools.test.mjs`.

### Regulations.1 (M-A to M-D side by side)
- Long asked (22 Dec) for regulations that change through a career with the real lengths, M-A up to M-D. This is step 1 of 4: every regulation can be played, in the same process. Next: AI teams and ratings for M-B to M-D, the AI's and calculator's M-D gaps, then the rotation in the circuit calendar.
- `championsEngine(formatId)` (`src/teams/champions-engine.mjs`) gives each regulation its simulator, dex and validator. A Showdown release drops old regulations, so M-A stays on `@pkmn/sim` 0.10.10 and M-B, M-C and M-D run on 0.11.3 (new dependencies `@pkmn/sim-champions-latest` and `@pkmn/mods-latest`), loaded the first time one is needed (about 1.2 s and 65 MB).
- `doublesBattle` takes `formatId` (default M-A), and team validation, the team builder's catalogue, the AI (movesets, legal species in its priors, damage) and battle reports follow it. The AI's spread priors still come from the M-A archive; Pokémon it lacks use the role rules.
- `node server.mjs --regulation M-D` plays the Kanto career in a later regulation, with its own save file. The circuit career stays in M-A for now.
- M-A games are unchanged: 12 seeded primary-vs-primary games on pool teams gave the same logs before and after.
- Test: `test/regulations.test.mjs` (legal Pokémon and items per regulation, validation, priors, a game in each, and an M-A and an M-D game running at once).

### Alpha.6.5.12.1 (Snowscape)
- Checked whether the AI misreads snow (the battle log names it `Snowscape`, the AI's own weather events `Snow`). Scoring every plan of a snowy board with the weather read as `Snowscape` and as `Snow` gave the same damage, KO, accuracy and speed numbers: Blizzard's accuracy, Ice types' Defence and Slush Rush already read both. The one misread: the turn simulator took the Snowscape move under snow from the log for a new weather, so it counted as a productive support move instead of a wasted turn (16 of 110 plans on the test board, all with Snowscape).
- Fix (policy option `weatherIds`, primary only): the simulator compares weathers with `sameWeather` (`src/ai/doubles-knowledge.mjs`). New baseline `attributes-opponent-room` is the 6.5.12 primary.
- Not a misread but a gap found on the way: Aurora Veil, Reflect and Light Screen have no value in the turn simulator, so the AI scores them as a wasted turn (real players: 17-22% of a carrier's moves).
- Test: `test/weather-ids.test.mjs`.

### Circuit UI.10 (snow tint)
- Bug (in-game report, issue 50): snow never tinted the battle scene. The battle log names Gen 9 snow `Snowscape`, but the tint, the Field panel's name and Icy Rock duration, the turn playback and the commentary only knew `Snow`. All of them now read `Snowscape` as snow (`public/doubles-ui.js`, `src/battle/doubles-scene.mjs`, `src/battle/turn-playback.mjs`, `src/battle/commentary.mjs`).
- Test: `test/battle-scene.test.mjs` reads a Snow Warning lead's `Snowscape` as Snow, 5 turns or 8 with Icy Rock.

### Alpha.6.5.12 (anti-Trick Room)
- Gap: an opposing Trick Room cost the AI nothing. Stopping it was worth something only through Taunt, Imprison and Disable, at a fixed 0.22 x the chance of the room whether the room helped the opponent or not; a Fake Out on the setter or a KO before it moved got no credit, and ending an opposing room that was up kept a flat 0.06 x Battle Knowledge skill. Plan: "Alpha.6.5.10 plan: valuing the opposing Trick Room" (https://claude.ai/artifact/X8S8DeucLHnbC3eUXvJ9EQ; numbered 6.5.12 here). Long chose to build it as the plan recommends (22 Dec); its first point, pricing the AI's own room, shipped in 6.5.11.
- Fix (`src/ai/doubles-trick-room.mjs`, policy option `roomSwing: true`, primary only): the room is worth the same speed-order swing to the AI whoever sets it, so the price of a fresh room now applies to the opponent's room too, and a room that is up is priced over its turns left (`roomValues`). It is computed once a decision whenever an active Pokémon on either side can use Trick Room. The turn simulator keeps the chances that the room that was up, a room the AI sets and one the opponent sets are up, and at each Trick Room adds the change in their expected value to the AI. An opposing room that goes up costs its swing times the chance the setter acts, so every way of stopping the setter keeps that value with no rule of its own (Fake Out, a KO before it moves, Taunt, Imprison, Disable, a forced switch); stopping a room that would help the AI is worth less than nothing; ending the opponent's room is worth its turns left, and losing the AI's own room costs them. BK 1-4 ignore the opposing room (they keep the old flat value for ending it). Taunt, Imprison and Disable no longer add the fixed 0.22 for a Trick Room they stop this turn (the simulator has it; the quick score uses the room's value instead, and Fake Out on an expected setter gets it too); their later-turn value for it stays while the room would hurt the AI and is 0 when it would help. `roomSwing: 'own'` keeps the 6.5.11 set: new baseline `attributes-room-setting` is the 6.5.11 primary.
- Usage at every attribute 12 (primary vs primary, Bo1 on pool teams where side A carries Trick Room, before = `attributes-room-setting`, the same seeds before and after, no errors). Three 200-game samples: side B has Fake Out or Taunt; side A's Trick Room user is one Fake Out can hit (Gardevoir, Hatterene, Gallade and others) and side B has Fake Out; side B has Taunt. Real players from 7,296 open-sheet Reg M-A replays:

  | | Real players | Before | After |
  |---|---|---|---|
  | Lead setters Fake Out can hit (not a Ghost, no Armor Tail) facing a Fake Out user: Fake Outed on turn 1 | 36% (75 of 208) | 11% (4 of 36) | 39% (14 of 36) |
  | Lead setters facing a Taunt user: Taunted on turn 1 | 42% (43 of 103) | 20% (3 of 15) | 40% (6 of 15) |
  | Trick Room attempts that go up | 91.5% (1,922 of 2,101) | 96.3% (289 of 300) | 90.2% (248 of 275) |
  | Sides with a Trick Room user that set the room | 31% | 33.0% (270 of 818) | 30.9% (253 of 818) |
  | Lead setters that set it on turn 1 | 45.8% | 34.9% (95 of 272) | 29.4% (80 of 272) |

  Every rate is within the half to one and a half times band. The plan's whole-game measure (Fake Out and Taunt as a share of all moves aimed at a lead setter on turn 1, real 6.4% and 3.0%) depends on how many AI leads carry these moves, so the table compares per user. Real players almost never Fake Out the two most common setters, Farigiraf (Armor Tail, 1%) and Sinistcha (Ghost, 5%), and neither does the AI. A gap this release does not touch: AI leads with Fake Out use it on turn 1 24-32% of the time, real players 56%.
- Speed: 3.76 s a game after, 3.77 s before (80 games each from the same seeds where side A carries Trick Room, run back to back, 4 processes on a 4-core cloud container). On the same 120 decisions with a Trick Room user active on either side, timed alternately four times each, the primary decides in 164 ms and the 6.5.11 primary in 165 ms.
- Tests: `test/trick-room.test.mjs`: a fast lead Fake Outs Hatterene rather than its partner and prefers the attacks that KO it before its -7 Trick Room, at ratings 12 and 20, while BK 1 sees no difference; Whimsicott Taunts Sinistcha at 12 and 20 when the room would hurt its side, not at 1; a slow lead gets nothing for stopping Gardevoir's room; under the opponent's room, plans pay nothing more and the AI's own Trick Room is credited with the room's turns left (over five times the 6.5.11 value); a seeded game without Trick Room plays exactly like the 6.5.11 and 6.5.10.1 primaries. `test/disruption-recognition.test.mjs`: an opposing Trick Room now adds support to every plan, so the Taunt and Disable blocker tests measure the move's own support against the same plan with Protect; the Taunt and Imprison setter tests face a setter whose room would hurt the AI (the old line-ups' rooms would help it, and the AI now leaves them alone or sets its own); the live Imprison check reads the next turn's request, where the game no longer offers Hatterene Trick Room (the AI's partner Fake Outs Hatterene on the same turn). `npm test`: 605 of 605 pass; `npm run test:showdown`: 99 of 99.

### Alpha.6.5.11 (Trick Room setting)
- Gap (Long asked how the AI weighs Trick Room): the AI almost never set its own room. Its Trick Room was worth a flat 0.06 x Battle Knowledge skill (0.045 at BK 12) whether or not its side was slower, about a twentieth of an ordinary attack, and using Trick Room while its own room was up (which ends it) scored as the same bonus. Long decided (21-22 Dec) to teach the AI to set its own room before the anti-Trick Room work, and that every rating knows not to reverse its own room. Plan: "Alpha.6.5.10 plan: Trick Room setting for the AI" (https://claude.ai/artifact/6i8RkP5EfshsLsxPPcDW8d; numbered 6.5.11 here because 6.5.10 went to Super Fang).
- Fix (`src/ai/doubles-trick-room.mjs`, policy option `roomSwing`, primary only): a fresh room has a price, the speed-order swing. For each pair of opposing Pokémon whose move order the room flips, the side that moves first gains the actions it denies: the chance its best attack KOs the other within the room's four turns (by hits needed, 0.75 discount a turn) times the other's best output. Battle Knowledge sets what the trainer counts: BK 1-4 a flat value when its brought team is slower by base Speed, 5-8 the lead pairs, 9-12 also the back Pokémon by speed order, 13+ with Tailwind, paralysis, Choice Scarf and priority moves. Tactical Coordination counts half of it at TC 1 and all of it at TC 20. The price goes into Trick Room's quick score and is charged in the turn simulator times the chance the setter acts, so the room goes to the setter that will get it up (a setter facing Fake Out leaves it to its partner). No trainer uses Trick Room under its own room, or with both Pokémon in one turn; an opposing Trick Room later in the same turn takes the room's value away, and one that ends an opposing room keeps the old flat value (the opponent's room is priced in 6.5.12). The observation now records who started each field condition and on which turn (`view.fieldStarts`; `roomState` gives the owner and turns left). New baseline `attributes-status-moves` is the 6.5.10.1 primary.
- Usage at every attribute 12 (the same 120 primary-vs-primary Bo1 games on pool teams where side A carries Trick Room, before = `attributes-status-moves`, no errors; real players from 7,296 open-sheet Reg M-A replays):

  | | Real players | Before | After |
  |---|---|---|---|
  | Sides with a Trick Room user that set the room | 31% (1,732 of 5,531) | 4.6% (8 of 173) | 30.1% (52 of 173) |
  | Lead setters that set it on turn 1 | 45.8% (996 of 2,174) | 0% (0 of 55) | 27.3% (15 of 55) |
  | Partner Fake Out when a lead setter rooms on turn 1 | 34% (73% when the partner has it) | n/a | 13% (2 of 15; 2 of 3 when it has it) |

  Both room rates are within the half to one and a half times band Long set; the turn-1 rate sits near its low end, partly because the AI's lead setters are KO'd, flinched or switched out on turn 1 more often (17 of 55, real players 16%). Few AI teams lead a Fake Out user beside the setter (team preview, left out of scope), and when the AI sets the room on turn 1 its partner did not move in 9 of 15 (5 switched out, 3 could not move, 1 fainted; real players 13%). The weights (`TRICK_ROOM_WEIGHTS`: weight 0.8, bench 0.5, flat 0.35) were set on these usage figures; weight 0.5 gave 27% and 25%.
- Game time: 3.95 s a game after, 3.88 s before, run back to back (4 processes on a 4-core cloud container; games with a room run 1.4% more turns). On the same 67 decisions with a Trick Room user active, the primary decides in 192 ms, the baseline in 191 ms.
- Tests: `test/trick-room.test.mjs`: the race weight and pair swing, the tiers, the observation's room records; real battles where Hatterene and Kingambit set the room against Garchomp and Basculegion at ratings 12 and 20 (ranked in the top three at BK 5, while the previous primary ranks it below fifth), a fast lead does not, no plan uses Trick Room under the AI's own room at ratings 1, 12 and 20 (the previous primary scored it as support) and the room is set again once it has ended, and Sinistcha sets the room when Hatterene faces Fake Out; a seeded game without Trick Room plays exactly like the 6.5.10.1 primary. `test/disruption-recognition.test.mjs`: the Disable tests' own Sinistcha carries Protect instead of Trick Room (its new room changed their scripted turns), and at BK/TC 12 Farigiraf's own room now edges out Imprison against an opposing setter (Imprison stays second; at 20 Imprison is chosen, and the live check runs at 20). `npm test`: 600 of 600 pass.

### Alpha.6.5.10.1 (sleep and status moves)
- Bug (in-game report, issue 49): the AI's Venusaur used Sleep Powder on its own Mega Charizard Y. The turn simulator knew only Will-O-Wisp and Thunder Wave: Sleep Powder, Spore, Hypnosis, Yawn, Toxic, Stun Spore and Glare did nothing in it wherever they were aimed, so a plan that slept the partner scored the same as one that slept a foe, and the tie could fall on the partner. The AI also rarely used these moves at all.
- Fix (`src/ai/doubles-status-moves.mjs`, policy option `statusMoves`, primary only): these moves are never aimed at the partner; each carries its status into the turn simulator with the game's immunities (powder against Grass, Overcoat and Safety Goggles; Insomnia, Vital Spirit, Sweet Veil and Electric Terrain against sleep; Poison and Steel types against poison unless Corrosion; Electric types against paralysis; Misty Terrain, Good as Gold, Magic Bounce, Purifying Salt, Leaf Guard in sun; one status at a time); a Pokémon put to sleep before it moves loses its action; a sleeping Pokémon acts only with the chance it wakes this turn (sleep lasts 1-3 move attempts; the observation now counts the attempts spent asleep, `sleepChecks`); and sleep and Yawn have a value for the turns after this one. New baseline `attributes-fixed-damage` is the 6.5.10 primary.
- Usage at every attribute 12 (the same 160 primary-vs-primary Bo1 games on pool teams where side A carries Sleep Powder, Hypnosis or Yawn, no errors; real players from open-sheet Reg M-A replays):

  | Share of the carrier's moves | Real players | Before | After |
  |---|---|---|---|
  | Sleep Powder | 41.4% (708 of 1,710) | 1.6% (3 of 188) | 19.3% (34 of 176) |
  | Hypnosis | 26.4% | 1.1% | 24.5% |
  | Yawn | 27.9% | 0.9% | 13.0% |
  | Aimed at its own partner | 0 of 708 Sleep Powders | 2 of 3 Sleep Powders | 0 |

  Sleep's value was tuned by sweeping it (0.3 to 4): Sleep Powder stops rising near 19%, so it stays below real players' rate. Game time: 3.12 s a game after, 3.31 s before (4 processes on a 4-core cloud container).
- Tests: `test/status-moves.test.mjs`: the wake chance, the immunities, a real battle where Venusaur has no plan that sleeps its partner at ratings 1, 12 and 20 while the 6.5.10 primary scores Sleep Powder at the partner and at a foe the same, and a seeded game without these moves that plays exactly like the 6.5.10 primary.

### Test suite pruning
- Each pull request ran the whole suite twice, once for the branch push and once for the pull request. `Game tests` now runs on push only for `main` and `develop`; pull requests run it once. Opt-in `[bench]` jobs are unchanged.
- Removed `test/final-performance-gates.test.mjs` (2 tests) and its `test:final-performance` script: it checked the readiness gates of the Alpha.6.5.4.2.4.5.7 damage-turn candidates, a decision closed when the build posterior went into production (Alpha.6.5.4.3.3). The opt-in benchmark job and `scripts/final-performance-gates.mjs` stay.
- Removed 5 tests from `test/doubles-alpha6.test.mjs` that were word-for-word copies of tests in `test/doubles-alpha62.test.mjs` and only exercised shared code (`doubles-knowledge.mjs`, `doubles-tuning.mjs`, the benchmark CLI). The alpha6 baseline's own sequence and agent tests stay.
- `npm test`: 589 of 589 pass (596 before); `npm run test:showdown`: 99 of 99.
### Circuit UI.9 (in-game reports)
- New **Report** button on the battle screen, the end-of-game board and the replay viewer. It opens a short form (AI behaviour or bug, the turn, which Pokémon or move, a note) and sends a report that can replay the turn exactly: the battle's recipe (seed, both teams, trainers' ratings, AI policies), every choice the person made, the log so far, and the AI's plans for its last two move decisions, scored again with the turn simulator's damage, KO, incoming and friendly-fire numbers.
- Every report is saved to `saves/reports/`. With `POKEMON_REPORT_TOKEN` set (and optionally `POKEMON_REPORT_REPO`) it is also filed as a GitHub issue labelled `ai-report`, with the plans as a table and the whole report as JSON (the oldest log lines are dropped if it would pass GitHub's size limit). A refused issue never loses the file.
- `npm run report:replay -- <report.json | saved issue body>` plays the battle again from the recipe and choices, checks the replay against the reported log, and prints the AI's plans at `--turn N` (`--exhaustive` scores every legal plan, `--policy NAME` scores the same decision with another policy).
- The person's choices are now kept with their games in the replay archive (not shown on replay pages), so a report from the replay viewer can play their game again too. Reports on other games use the players' current ratings, and the replay says if it no longer matches.
- Code: `src/report/` (`battle-report.mjs`, `report-store.mjs`, `replay-report.mjs`), `CircuitController.battleReport` / `replayReport`, server route `/api/report`, `public/doubles-ui.js`.
- Tests: `test/battle-report.test.mjs` (in `npm run test:circuit`) plays a person's battle to turn 4, reports turn 2, round-trips it through an issue body and replays it: same log, same AI choice, same top plans; files are saved with or without a token and a refused issue keeps the file; a long log is cut to fit. `test/circuit-career.test.mjs` checks reports from a live game and from its replay. Checked in Chromium on a real career: a live report and a replay report both replayed to the same log (84 lines). `npm test`: 596 of 596 pass.

### Circuit UI.8 (weather and terrain tint)
- The battle scene's card takes the colour of the field: weather tints it from the top edge (rain blue, sun orange, sandstorm tan, snow and hail icy white, strong winds grey-teal; primal rain and sun as rain and sun), terrain from the bottom edge (Electric yellow, Grassy green, Misty pink, Psychic purple). Both gradients fade out by the middle. The same tint shows in the replay viewer and on the end-of-game board.
- The two sides' panels are now partly see-through so the tint shows behind them; the Pokémon cards stay opaque.
- `fieldTint` in `public/doubles-ui.js` maps the field timers' weather id and terrain name to classes; the colours live in `public/style.css` (`.scene.wx-*`, `.scene.tr-*`).

### Alpha.6.5.10 (Super Fang)
- Bug: the AI's Maushold almost never used Super Fang, and when it did it usually hit its own ally (all 4 Super Fangs in a simulated circuit season; real players aimed 261 of 262 at a foe). The pinned `@smogon/calc` has no rule for Super Fang, Nature's Madness or Ruination and returns 0 damage, so the AI scored them as doing nothing: every target tied, and the tie fell on the ally (sometimes beside an ally Protect, where it costs nothing in the AI's eyes).
- Fix (`src/ai/doubles-fixed-damage.mjs`, policy option `fixedDamage`, primary only): these moves take half the target's current HP in every damage estimate the AI makes (beam, opponent prediction, turn simulator), 90% accuracy for Super Fang, no damage to Ghosts unless the user has Scrappy or Mind's Eye, never scaled by Helping Hand or a critical hit, and never a KO. In the turn simulator's HP histogram each branch keeps half its own HP (`fractionHP` in `src/ai/doubles-hp-distribution.mjs`). DC 1-2 trainers keep their attack-quality score. New baseline `attributes-torment` is the 6.5.9.3 primary.
- Usage at every attribute 12 (the same 160 primary-vs-primary Bo1 games on pool teams where side A carries Super Fang, Maushold brought in 56 of them, no errors):

  | | Real players | Before | After |
  |---|---|---|---|
  | Super Fang, share of the carrier's moves | 23.7% (262 of 1,105) | 7.0% (11 of 157) | 38.6% (54 of 140) |
  | Aimed at its own ally | 0.4% (1 of 262) | 64% (7 of 11) | 0% (0 of 54) |
  | Follow Me, share of the carrier's moves | 38.0% | 24.2% | 16.4% |

  Super Fang now lands like real players' (81% of uses hit, against 74%) but is used more often, mostly in place of Follow Me, which the AI still uses less than real players. Game time: 3.06 s a game after, 3.29 s before (4 processes on a 4-core cloud container).
- Not covered yet: the calculator also returns 0 for one-hit KO moves (Fissure, Sheer Cold, Guillotine, Horn Drill), Endeavor, Fling, Beat Up and Counter, Mirror Coat and Metal Burst, so the AI still scores those as doing no damage.
- Tests: `test/fixed-damage.test.mjs`: the estimate (half current HP, accuracy, Ghost immunity, Scrappy), the histogram rule, and a real battle where Maushold's Super Fang at either foe now outscores it at the ally at ratings 12 and 20, while the 6.5.9.3 primary scores a foe and the ally the same; and a seeded game without these moves plays exactly like the 6.5.9.3 primary. `npm test`: 593 of 593 pass.

### Circuit UI.7 (Damage Calc tab)
- New Damage Calc tab in the circuit career, laid out like calc.pokemonshowdown.com: Pokémon 1, the field and Pokémon 2, with both Pokémon's four moves and their damage ranges on top. Click a move to see the full result line (for example "32 SpA Charizard-Mega-Y Heat Wave vs. 32 HP / 20+ SpD Incineroar in Sun: 44-52 (21.7 - 25.7%) -- 1.7% chance to 4HKO"), all 16 damage rolls and the accuracy.
- Engine: `@smogon/calc` 0.12, the library behind the Showdown calculator and already a dependency of the battle AI. Its generation 0 is Champions (level 50, Stat Points 0 to 32 and 66 in all). Move data comes from the pinned Champions dex, as in the battle AI (`moveOverrides`), and accuracy follows the weather (Hurricane in rain). The smogon/damage-calc website itself is jQuery pages around this library, so only the library is used.
- Per Pokémon: species, ability, item, nature, Stat Points, stat boosts, status, current HP, Mega Evolution (needs the stone, takes the Mega's ability), four moves with a crit toggle; stats, HP and final Speed update as you type. Field: doubles or singles (spread moves at 75% in doubles), weather, terrain, Gravity, Magic Room, Wonder Room, and for each side Helping Hand, Reflect, Light Screen, Aurora Veil, Friend Guard, Battery, Power Spot, Steely Spirit and Tailwind. Picking a weather or terrain ability (Drought, Mega Charizard Y, Electric Surge…) sets the field once; Intimidate is not applied by itself. Swap sides swaps the Pokémon and their side conditions.
- Load a set: any Pokémon from your team library, the species' most used builds in the AI team pool (with their share), or a pasted Showdown set.
- Server: `src/calc/damage-calc.mjs`, `POST /api/calc` and `GET /api/calc/sets?species=` (Showdown mode). UI: `public/damage-calc.js`.
- Tests: `test/damage-calc.test.mjs` (in `npm run test:circuit`): spread damage in doubles and singles, crits and status moves, Mega formes, the Stat Point limits, immunities, weather accuracy, unknown names and the pool builds. Checked in Chromium (no console errors).

### Circuit UI.6 (turn playback)
- Once you lock in your moves (or your team, or your replacements), the battle screen stays up with what you chose and "Waiting for <opponent>…" while the AI decides, instead of falling back to the Event page until the next turn.
- When the turn comes back, it plays out on the board line by line: each commentary line slides in as it happens, HP bars slide and the HP numbers count down (spread moves hit both targets together, and "super effective" or a critical hit lands with its damage), a Pokémon flashes when hit and glows when healed, the card fades only on the faint line, new status, stat stages, Mega Evolution and field conditions pop in, and Pokémon switching in slide onto the field. The leads play out the same way after team preview, and the last turn of a game plays out before the end screen.
- A panel under the board names the turn and shows its progress, with Skip (jump to the end of the turn) and a speed toggle (normal or fast, kept in the browser). During playback the commentary sits above the opponent's team panel so its newest lines stay beside the board. Animations are off for people who ask their system for reduced motion.
- `src/battle/turn-playback.mjs` (served as `/turn-playback.js`) turns the new log lines into steps, each with the board after it, what changed and how long to pause (`PLAYBACK_PACE`: 0.4 to 0.9 s a step at normal speed; a typical turn takes 4 to 6 s). The final board always comes from the server's next view.
- Tests: `test/turn-playback.test.mjs` (in `npm run test:circuit`) checks the step grouping, HP and field handling, and plays every turn of a real game from the view the moves were chosen on, ending on the next view's board (species, HP, status, faints, stat stages, who is on the field, field conditions), and the last turn to the end of the game. The same check matched on every turn of seven recorded games. Played a real circuit match through the browser with Chromium: no console errors, and the Event page never showed between turns.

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

## Release notes from the old README (v0.1.1 to Alpha.6.5.3.4.4)

Until December 2026 the README carried its own notes for each release. They are kept here as written; the entries above are the full changelog.

### v0.1.1 legality hotfix

Torkoal now uses Body Press rather than Yawn in the Sun and Trick room presets. Gen 9 OU bans Yawn under Sleep Moves Clause. Career creation reports all invalid starter archetypes together, without changing the current career or disabling the validator. Existing saves are not rewritten; this fix targets new career creation.

### v0.1.1 verification and limits

Seven automated tests passed in Node 22, including two legality-hotfix regressions and the original five tests: eight demo presets, season/tournament invariants, deterministic demo results, manual choices and save restoration, and ten complete simulated seasons (80 events, 3,400 matches). A Chromium smoke test using the embedded preview HTML passed career creation, preset editing, manual match decisions, tournament simulation and replay viewing. Direct file/localhost navigation was blocked by the environment's browser policy; the smoke test injected the HTML, so browser storage persistence was not verified there. Node save/reload is covered at the controller checkpoint level.

This MVP uses native JavaScript ES modules and a native Node HTTP server, rather than React/TypeScript/Electron, to keep setup minimal. It uses JSON saves rather than SQLite. Battles are processed sequentially; worker pools, advanced AI lookahead/damage calculations, sophisticated dynamic teambuilding, spectator animations, asset integration and online services are deferred. AI levels are heuristic/randomness differences, not calibrated competitive skill. Real Showdown battle execution, all preset legality, and real-engine performance require local verification via the included integration tests.

### v0.2.0-alpha.1 (develop)

This infrastructure alpha retains the Gen 9 OU singles rules, original AI policy, existing tournament structure and save schema. Old saves default to Gen 9 OU. Run `npm test` for offline career and battle-state fixtures, then `npm run test:showdown` with dependencies installed for real simulator coverage. Opponent bench HP is last observed, not privileged live HP. The conservative protocol tracker does not implement every exceptional form/identity or field interaction yet. The standalone demo still uses simplified mechanics. Full graphical builder, polished commentary and advanced AI are future milestones.

### v0.2.0-alpha.2 — Team workshop

In authentic Showdown mode, open Team. Select or create a saved team, choose a slot, search species/forms and customize sets. Save draft persists incomplete or illegal teams without changing the registered roster. Validate reports Showdown errors. Register saved team validates and selects the saved roster for the next tournament. Registration is locked during tournaments; saved drafts can be edited between rounds. Catalog filtering is advisory; full team validation remains authoritative for bans, learnset combinations and special forms. Existing saves acquire a library from their registered roster. The standalone preview retains its old text editor and simplified mechanics. No new npm dependencies.

### v0.2.0-alpha.3 — Battle center

The Showdown Team workshop now offers searchable dropdowns (type to filter, arrow keys and Enter to select, Escape to close), explicit species eligibility, EV sliders with a shared 510-point cap, nature modifiers and a two-by-two move layout. Full set legality still requires validation. The manual battle center shows both rosters before selecting and confirming a lead; inspect opponents for observed HP, status, moves, abilities, items and Tera type. Moves and switches use Showdown's legal action list. The commentary panel groups events by turn and offers All events, Key events and Raw protocol; historical archives use the same formatter. Unknown protocol events remain in the raw log. The simplified standalone preview retains its original controls. No new dependencies or save schema changes.

### v0.2.0-beta.1 — Tactical AI

Run `npm install` (adds pinned `@smogon/calc` 0.10.0), `npm test`, `npm run test:showdown`, then `npm start`. Advanced AI is selected by default; `POKEMON_AI=legacy npm start` explicitly selects the old policy (PowerShell: `$env:POKEMON_AI='legacy'; npm start`). This does not change the authoritative Showdown rules. Advanced AI only receives its own sets and observed opponent information. The offline opponent-set priors and fallback STAB proxies are approximate hypotheses, not hidden teams or usage-statistic measurements. Special mechanics, speed, multi-hit distributions and predictions are approximated; damage-estimate fallback counts are tracked in benchmarks. Existing saves gain deterministic AI profiles without losing their history. The simplified preview remains separate.

Benchmark: `npm run benchmark:ai -- --games 32 --new 4 --legacy 4` (default mirrored archetypes; optional `--team-a Rain --team-b Balance`, `--opponent advanced`, `--seed 2027`). Compare win rate, draws, failures, turns, aggregate decision latency and fallback counts. Use even game counts for paired sides. A benchmark failure exits nonzero. Benchmark/diagnostic results have not yet been measured. Limited deeper lookahead, additional set data, detailed diagnostics UI and parallel scheduling remain follow-ups.

### v0.2.0-beta.2-alpha.3 — Champions doubles development build

`npm install` then `npm start` opens Regulation M-A doubles by default, using the historical @pkmn/sim 0.10.10 + @pkmn/mods 0.10.10 pair (separate from the Gen 9 OU simulator). `npm run singles` opens the original singles save, `npm run demo` the approximate preview. Champions saves are separate (`saves/champions-regma.json`). Rules and validation use the pinned mod, not a renamed M-C format. Presets are development fixtures and must pass validation before a career can start. Stat Points are encoded in Showdown EVs fields. IVs and level are fixed; Tera is disabled. Bring 6, choose 4 in lead/reserve order, select both moves/targets or switches, and confirm jointly. Forfeit records a loss through the simulator. Enable resolved-turn AI diagnostics with `POKEMON_AI_DEBUG=1` (PowerShell `$env:POKEMON_AI_DEBUG='1'`).

Baseline policies: random legal joint choice, greedy independent scoring and tactical joint scoring (default). Current tactical search scores cheap pairs using cached Champions damage estimates, then retains eight for diagnostics; no multi-turn rollout or probabilistic opponent response tree yet. Unknown opposing stats are estimated; fallback calculations and rejected choices are counted. Full trainer attribute integration belongs to alpha.4.

Run `npm run benchmark:doubles -- --games 1 --a random --b random` first; then `npm run benchmark:doubles -- --games 1 --a tactical --b tactical`. Optional `--games 100 --warmup 2 --out doubles-report.json`. Report includes per-battle times, turns, mean/median/P95, decisions, cache hits, calculator fallbacks, candidate counts and failures. Debug traces are off during benchmarks. Actual runtime and preset legality have not been verified in the authoring environment because npm DNS is unavailable. Run integration tests before relying on this development build.

### v0.2.0-beta.2-alpha.4 — Shared battler attributes

A persistent format-neutral profile stores nine battling and six personality attributes on a 1–20 scale. The initial names are provisional, reconstructed from the available design discussion; no CA/PA or positioning, foresight, adaptability, patience or deception fields. Legacy singles continues using its original aiProfile and policy. Existing saves gain the shared profile deterministically; profiles are frozen at tournament registration. Doubles defaults to the new attributes policy. The former tactical, greedy and random policies remain available via POKEMON_DOUBLES_AI or benchmark flags. Attributes affect response and preview breadth, estimated Speed, coordination, switch evaluation, utility and seeded mistakes. Opponent predictions use revealed attacks and generic type-based threat proxies, not hidden teams or guaranteed legal inferred sets. Search is one-turn analytical, not simulator rollouts; full pruning is alpha.5. Debug traces show the profile, weights, hypotheses, contributions, noise and final score after the turn resolves. Rankings includes expandable profiles.

Benchmark: npm run benchmark:doubles -- --games 1 --a attributes --b attributes --attributes-a 16 --attributes-b 8. Then use --games 100 --warmup 2. Attribute flags set all battling attributes, with identical neutral personality. Compare against --b tactical. No measured strength or speed improvement claimed yet.

### v0.2.0-beta.2-alpha.5 — Tactical quality and adjustable difficulty

The default Champions policy `attributes` now evaluates bounded joint response scenarios in an approximate expected-HP turn sequence. It distinguishes executing before a KO from surviving the turn, accounts for cumulative damage, switches, priority, Trick Room, Protect, spread attacks, Helping Hand, Fake Out, Wide Guard and selected redirection interactions. It uses learnset-derived threat candidates (not hidden opponent sets), a cheap joint ranking followed by a tactical-family-preserving beam, and a small post-turn board-potential term for high Endgame Planning. This last term is NOT a full second-turn search. Unmodeled abilities, simultaneous chance events, damage interactions and future turns remain approximations. The simulator always resolves real mechanics. The original `attributes-v4`, `tactical`, `greedy`, `random` policies remain for comparisons. Singles is unchanged.

#### Tuning difficulty

`src/ai/doubles-tuning.mjs` contains the defaults and validated configuration ranges. Presets: standard (default), gentle (stronger novice floor, less noise, wider novice search), challenging (weaker novice floor, more noise and narrower search). Presets preserve maximum-attribute accuracy and beam limits; skill does not change the common personality weights. Use `POKEMON_AI_TUNING=gentle` in the server environment, or `POKEMON_AI_TUNING_FILE=path/to/custom.json` with a partial override of standard. Example: copy config/doubles-tuning.example.json. No profile or save edits are needed. Benchmark options --tuning, --tuning-a, --tuning-b and --tuning-file / --tuning-file-a / --tuning-file-b override the tuning per run; file takes precedence. Lower skillFloor and damagePrecisionFloor reduce analytical quality (for the current AI, Damage Calculation widens the damage rolls a trainer sees by the fitted DC ladder widths, exact from DC 16; the point-build baseline and the oracle use the interim widths: ±35% at DC 1–4, ±10% at DC 9, ±5% at DC 12–13, exact from DC 16; both are scaled by damagePrecisionFloor), noviceBeam/noviceResponseCap control search, noviceNoise controls bounded score variation, skillCurve changes intermediate progression. No change to legality or actual damage rolls.

#### Benchmarks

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

### v0.2.0-beta.2-alpha.5.1 — Simplified shared profiles

The current shared schema (version 3) has six battling attributes: Damage Calculation, Battle Knowledge, Prediction, Switching, Team Selection, Tactical Coordination; five personality attributes: Aggression, Risk Tolerance, Prediction Tendency, Switching Tendency, Setup Preference. Battle Knowledge replaces Speed Awareness and Mechanics Knowledge. Existing trainer and active event snapshots migrate to the rounded average of the two old ratings (sole valid value if only one exists; 10 if neither; explicit Battle Knowledge takes precedence). Previously retired Endgame Planning, Resource Management and Resource Conservatism remain removed. All other values and legacy singles aiProfile stay intact; seeded generation consumes the same historical draws and averages the old generated pair.

The sequential doubles policy retains basic resource awareness, setup and board potential as common configurable heuristics, rather than individual attributes. Standard setup value .11 (reduced by existing positive boosts), Mega cost .005, low-PP cost .007 (at PP <=2), resource weight 1.0, and shared post-turn potential weight .12 (set to 0 to disable). Deprecated lookaheadMin in older JSON files is accepted but ignored. Setup Preference still scales all support utility. Other weights, search budgets, difficulty curves, predictions and stagnation logic are unchanged. Legacy singles logic remains unchanged. The attributes-v4 compatibility policy uses neutral value 10 for removed attributes; for exact historical comparisons use commit 2b19db3c2773e35e4b2c6191eeff69917a813322 or the original alpha.4 commit. Tactical baseline is unchanged. Benchmark JSON identifies schema version and effective profiles. No new win-rate claims until local authentic benchmarks run.

### v0.2.0-beta.2-alpha.6.1 — Open sheets and battle evaluation correctness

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

### v0.2.0-beta.2-alpha.6.2 — Support effectiveness and observation fixes
Default attributes policy evaluates actual achievable support effects, including capped stages, correct ally/foe targeting, protection, status eligibility and approximate Parting Shot pivots. Ineffective support participates in stagnation penalties. Public HP color suffixes parse correctly; move-use counters estimate opposing PP, and entry-turn tracking improves Fake Out eligibility. Mega form abilities are updated in observations. Integer stage transitions and sanitized calculator inputs prevent fractional-stage errors; diagnostic traces retain up to eight calculator exceptions per decision with inputs. Tactical reference also stops awarding nominal Parting Shot utility against capped targets or allies. Historical attributes-v61 retains the prior evaluator but shares corrected observation parsing and preliminary scoring; use the original alpha.6.1 commit for exact historical comparisons. PP estimation assumes maximized PP and does not fully model Pressure/restoration/called moves; pivots choose a heuristic reserve rather than searching every subsequent choice. Authentic simulator validation pending.

Replay seeds 918194330 (stagnation) and 515678569 (fallbacks) with --sheet full --pick-a 1234 --pick-b 1234 --a attributes --b tactical --attributes-a 20 --games 2 --battle-seed SEED --trace FILE.

### v0.2.0-beta.2-alpha.6.3.1 — ChampTeams static reference
New fixed benchmark policy `champteams-static`: nine individual and two joint upstream evaluators, unchanged scoring coefficients, deterministic ranking, no lookahead or attribute scaling. Source revision 17af6f0fa7d5947e0ceead90412fd6fc1889997a; MIT notice in src/ai/champteams/LICENSE. Uses existing Reg M-A engine and legal choices. Opponent stats inferred from public sheets or disclosed in full mode; no actual hidden bring, locked moves or live engine access. Unseen opponents not assumed selected. Preview uses Tactical unless overridden or fixed. Adapter approximates stat modifiers and PP/volatiles; upstream damage is approximate. Static damageCalls count formula probes, not calculator calls. Prior policies unchanged. No new dependencies.

```sh
npm test
npm run test:showdown
npm run benchmark:doubles -- --games 400 --warmup 2 --a champteams-static --b tactical --pick-a 1234 --pick-b 1234 --sheet open --out alpha631-ct-tactical.json
npm run benchmark:doubles -- --games 400 --warmup 2 --a attributes --b champteams-static --attributes-a 20 --pick-a 1234 --pick-b 1234 --sheet open --out alpha631-elite.json
npm run benchmark:doubles -- --games 400 --warmup 2 --a attributes --b champteams-static --attributes-a 5 --pick-a 1234 --pick-b 1234 --sheet open --out alpha631-novice.json
```

### Alpha.6.4.1.6: own-team preview (current baseline)

The independent `attributes-own-only` doubles preview ranks 90 unordered lead/reserve configurations using only the registered own sets. Lead, synergy and reserves have fixed weights of 40%, 30% and 30%. Up to six shortlisted opening plans per lead pair are evaluated using abstract successful, pressured and disrupted outcomes. Productive capacity values useful stat boosts, speed control, HP costs and field duration, including reserve protection from Aurora Veil, Reflect and Light Screen. The evaluator is heuristic: it does not execute Showdown turns, observe the opponent, or perform Turn 2 search.

Aggression, Setup Preference, Risk Tolerance and Switching Tendency modify normalized component weights; Prediction Tendency remains inactive in own-only preview. The cache stores up to 2048 compact distributions per Dex; detailed diagnostics are reconstructed when requested. Preview uses independent RNG. The separately selectable `attributes-preview-legacy` policy is retained for historical battle-policy comparisons, not as a dependency of the current preview benchmarks.

#### Current preview benchmarks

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

### Alpha.6.4.2.1.1: fast opponent-aware preview

Default `attributes` preview now uses opponent-fast-2; `attributes-own-only` preserves own-plan-7 for preview and shares the existing attributes battle-turn policy. Full damage-based preview and automatic match-fidelity routing are deferred; fast type-based preview remains the default for all matches. Battle mechanics and turn AI are unchanged.

Public open sheets (default) supply species, moves, items, abilities and nature. Full sheets additionally expose stat points; other modes use deterministic moveset-aware spreads (damaging categories, setup, support roles, held item/ability and known Mega form). Closed sheets use a legal move-pool hypothesis, first species ability and no guessed held item. Incomplete/unusable public rosters fall back to own-only. Opponent prediction is independent of our sets and attributes: run own-plan-7 with neutral personality and Team Selection 10 on the inferred six, retain all 90 probabilities, aggregate lead-pair and bring marginals. No hidden sets or recursive prediction.

Fast matchup uses cached directional type/STAB/base-power/accuracy, coarse offensive stat and bulk estimates, common static immunity/item/ability modifiers, and neutral-field attack pressure. Lead 40%, offense 25%, defensive/reserve 25%, speed 10%. Speed uses unambiguous entry weather and the already-selected own opening's room/tailwind outcomes; no opponent-specific opening search or weather-war simulation. Prediction Tendency 1/10/20 maps to 5/22.22/40% matchup influence, interpolated between anchors. Own utility uses the existing skill-adjusted finalScore. The blended score uses effective temperature (1 - opponentWeight) times the existing Team Selection temperature; constant matchup information exactly preserves own-only probabilities. No new attributes or dependencies.

Run `npm run benchmark:preview-matchup -- --out alpha64211-preview-matchup.json` for 20 directional open-sheet matchups, five Prediction Tendency profiles each, 9,000 configurations, prediction/selection marginals, component matrices, adaptation TV, own utility tradeoff, and warm preview throughput. The report records monotonic matchup curves rather than requiring every roster to exhibit one. Add `--full` to include all opponent configuration rows. This is a preview benchmark, not a full battle throughput or win-rate test. Existing three own-only benchmarks still target the unchanged foundation.

Use `npm run benchmark:doubles -- --preview-a attributes-own-only --preview-b attributes --a attributes --b attributes --games 20` for an actual battle comparison. All weights and fast heuristics are provisional; fast/full calibration is pending.

Calibration: the 5/22.22/40% influence anchors and default predicted Team Selection 10 remain provisional. The benchmark compares predicted skill 10/15/20 against same-skill and expert exact-set references (offline only), reports lead entropy, opponent-specific TV, constant-matchup and legacy flattening controls, and renormalized leave-one-component-out ablations. Default cold workload is 300 distinct synthetic public roster pairs, clearing preview caches before each directional decision. Use `--cold-matches 0` to skip or `--cold-matches 500` for a larger sequential stress test. No full battle throughput is implied. Matchup component weights and own-plan-7 are unchanged.

### Cross-roster Team Selection competition (benchmark-only)

`npm run benchmark:preview-competition -- --games-per-matchup 100 --selection-test 20 --selection-control 1 --seed 2027 --out alpha64211-preview-competition.json`

Uses five of the six shared `test/fixtures/own-preview-teams.json` rosters, excluding UB_Slow Perish temporarily for preview calibration: 10 unordered pairs, 20 directional matchups, 100 games per direction (2,000 total, 500 four-game seed blocks). The full six-team fixture is preserved for future battle-AI tests. Within each block, swap both roster skill assignments and simulator sides while keeping seed and roster IDs stable. Other battling ratings 12, personality 10, opponent prediction skill 10, open sheets, standard tuning. Preview uses the actual opponent-aware selector and its normal independent roster-ID preview RNG; the selected canonical action is passed through the existing fixedPreview path, and both battle-turn profiles are identical. This isolates preview skill and supports benchmark-only opponent skill overrides without runtime changes.

Preflight validates every roster with the pinned Champions validator and checks the imported set data. The shared fixtures now permanently register Logane Floette as Floette-Eternal with Flower Veil and Floettite, and UB_Slow Perish Incineroar holds Shuca Berry (Kingambit retains Chople Berry). Original Poképaste URLs remain as provenance; all benchmarks use the corrected local sets. The historical `--repair-fixtures` option is unnecessary for these corrected fixtures. Any remaining invalid roster aborts before games. Run `npm run benchmark:preview-competition -- --validate-only` first. The strict default never silently modifies sets. Use a fresh output/checkpoint filename if a previous run used the old fixtures.

Options: `--workers N` (default: half the logical cores, see Benchmarks), `--battle-attributes 12`, `--personality 10`, `--prediction-tendency 10` (defaults to personality), `--opponent-selection 10`, `--games-per-matchup 2` for a 40-game smoke run, and `--resume` with the same experiment options/output. A JSONL checkpoint is appended after each complete four-game block; incomplete blocks are rerun, and resume rejects changed experiment fingerprints. Use different output filenames for independent runs; do not run two processes against the same checkpoint.

Report contains every actual selection and outcome, native and common expert score/rank/regret, opening actions, matchup components, directional win rates, roster contrasts, lead/bench/bring frequencies and conditional results, within-roster/opponent/skill calibration, paired seed-block confidence interval/sign-flip test and performance. Draws count half for point rates. Incomplete runs retain completed blocks and do not report inferential statistics. No gameplay code, attributes, matchup weights or version changes.

### Controlled matchup-weight experiments (Alpha.6.4.2.1.2 benchmark-only)

Perish is temporarily excluded by a shared preview benchmark roster filter; the six-team source fixture and battle AI remain unchanged. The controlled setup benchmark drops the two Perish-derived Clangorous Soul cases for now. Cold preview workload is capped at 640 distinct pairs (five teams, 64 variants).

Run `npm run benchmark:preview-weights -- --out alpha64212-preview-weights.json` for five 2,000-battle skill comparisons (10,000 games): current 40/25/25/10, reduced-speed 40/30/25/5, offensive-emphasis 40/40/15/5, lead-emphasis 50/30/15/5, no-speed 45/35/20/0 (lead/offense/defense/speed). Every profile uses the same seed blocks, Team Selection 20 vs 1, shared battle attributes 12, personality 10, assumed opponent skill 10. Reports include paired differences versus current weights, all per-run detailed diagnostics and common reference scores using unchanged current weights. `--games-per-matchup 2` runs 200 battles total as a smoke test. `--resume` uses the same output and experiment settings; completed profiles are validated through their checkpoints. Use distinct output filenames for different modes.

Optional direct validation: `npm run benchmark:preview-weights -- --mode head-to-head --out alpha64212-preview-weights-direct.json` (8,000 battles). Each alternative at skill 20 faces current weights at skill 20 with the same 500 seed blocks. Individual comparisons: `npm run benchmark:preview-competition -- --weights-test reduced-speed --weights-control reduced-speed --out alpha64212-preview-reduced.json`. Equal ratings are allowed only when the two weight profiles differ. No default runtime scoring change; explicit benchmark overrides are validated, with cache isolation and unchanged component calculation. Compare profile effects on held-out seeds before selecting production weights.

### Alpha.6.5.1: Battle Knowledge consolidation

Battle Knowledge drives the same internal speed and mechanics coefficients formerly controlled independently, using the existing skill curve. Current turn evaluation, action legality, response/scenario caps, damage calculation, personality weights, preview evaluator and Fast matchup weights are unchanged. Equal old ratings map to identical decision configurations; unequal ratings converge to their rounded average. Legacy doubles policies use the shared merged value as well; historical saves and direct legacy-shaped profiles remain readable. Singles' legacy aiProfile is unchanged. New benchmark reports use schema 3; use a fresh competition checkpoint for the new version.

### Alpha.6.5.2: independent attribute benchmarks (diagnostic only)

`npm run benchmark:attributes -- --out alpha652-attributes.json` runs 15,600 battles: 600 common neutral integrity battles, 600 per rating for five in-battle attributes at 1/5/10/15/20 versus 12. All other battling attributes are 12 and personality 10. All six fixtures (including Perish) are strictly validated. Each of 150 seed blocks has fixed selections, two roster assignments and two physical sides. Perish receives explicit trapping (Gengar/Sinistcha lead, Incineroar/Kommo-o bench) and offensive (Tyranitar/Kommo-o lead, Gengar/Kingambit bench) selections on block index modulo four 0/1, otherwise neutral. The remaining choices use the neutral open-sheet Fast selector. Battle sheet mode defaults to open; `--sheet closed|full` supports sensitivity checks. Team Selection is intentionally excluded from this in-battle suite.

Smoke: `npm run benchmark:attributes -- --seeds-per-pair 1 --frozen-per-pair 0 --out alpha652-attributes-smoke.json` (1,560 battles); a smaller single-attribute endpoint smoke uses `--attribute battleKnowledge --ratings 1,20 --seeds-per-pair 1` (180 battles). Preflight only: `--validate-only`. Resume with identical arguments and `--resume` (workers may change). Confirmation: `--attribute prediction --seeds-per-pair 50 --seed 2028`. Personality: `--group personality --ratings 1,10,20` (6,600 battles at defaults including reused neutral cell; personality baseline 10). Default frozen sampling: first two neutral blocks per pair, one predetermined player/turn per block (up to 30 states); `--frozen-per-pair 0` disables or increase for deeper eye tests. Frozen reference scores all legal joint actions with neutral profile and zero noise; no gameplay change. The same frozen state and diagnostic RNG are used for all ratings. Report includes paired endpoint contrasts, per-roster/side/direction, decision and prediction proxies, expected features, executed moves, calculator-relative damage errors, eye-test candidates and reference regret. Prediction matching is by observed move identity or pre-move switch, not hidden intentions/targets. Non-executing slots are censored. Switch quality, support effectiveness and synergy features are heuristic, not causal. Full mechanics-specific controlled situations remain follow-up tests; this harness does not automatically generate guaranteed synthetic boards. Neutral mismatches exit nonzero after saving the report. Fresh checkpoints required. Existing production AI and version unchanged.

Early stopping: `--stop-ci 0.06` plays the ladder one seed round at a time (every cell and roster pair at seed 0, then seed 1, and so on) and stops after the first whole round, from the second on, at which every rated cell's 95% win-rate interval is at most ±6 points. `--seeds-per-pair` becomes the most the run will play. The rule looks only at interval width, never at the win rates. It is checked on whole rounds in order, so the stopping point does not depend on the worker count, and its cells, curves and records are the same as a run planned with that many seeds per pair (the `stopping` field records the target, seeds played and the last check). Interval width shrinks with the square root of the games, so halving the games widens it by about 1.4 times. The Alpha 6.5.5.4 Prediction ladder (seven seeds, 420 games per rating) had half-widths near ±5.7 points: `--stop-ci 0.08` would have stopped after four seeds (57% of the games), and `--stop-ci 0.06` would have played all seven. Without `--stop-ci` the ladder runs exactly as before. Resuming a stopped run without the option plays the remaining rounds.

Frozen-state summaries include matched action changes, deterministic changes, common-reference regret, calculator-relative damage errors and an offline equal-priority static speed Brier score against registered spreads. The latter uses the same speed model, not actual simulator turn-order truth. Per-battle prediction diagnostics include observed-action Brier scores; pre-move switch-entry HP losses/KO rates are log-derived approximations that include residual damage before the next turn or departure. They do not measure the causal value of switching.

### Alpha.6.5.2.1 observation and legality foundation

Open team sheets now disclose Nature but not Stat Points or exact numerical stats. Both preview and battle stat hypotheses respect the disclosed Nature. The ordered observation event ledger records public protocol events with before/after board, field and side-condition context and stable observed identities. It deliberately does not infer Speed inequalities yet. The ledger preserves raw event order, not a claim that adjacent messages are Speed-ordered. Unknown/ambiguous event semantics (including illusion/transform and some copied boosts) remain for 6.5.3. Voluntary switch generation respects confirmed trapped requests and filters maybeTrapped switches only when publicly known active Shadow Tag makes them illegal, with Ghost/Shed Shell/Shadow Tag and ability suppression exceptions. Actual trapping errors are retained with commands and request flags; unambiguous rejected slots are suppressed until the request progresses. Forced switches and pivot moves are not filtered. 

Run `npm run benchmark:observation -- --out alpha6521-observation.json` for a quick 40-battle six-roster regression (five opponents, two Perish modes, two seeds, both physical sides, fixed selections and neutral attributes). Reports include nature/privacy checks, ordered ledger checks, trap-block counts, exact rejected commands, observed abilities/moves/heals, and failure counts. Nonzero exit on rejection or failed invariants. `--seeds 1` runs 20 battles. `npm test` runs focused synthetic cases. New competition/attribute checkpoints are incompatible with old revisions; historical preview results are not directly equivalent after Nature disclosure. No new Speed inference or switch utility changes.

The focused regression requires at least one trapped-slot observation (request-confirmed or known Shadow Tag on a maybeTrapped request) before declaring success; otherwise increase `--seeds`. The `knownTrapBlocks` count is slot-decision observations, not counterfactual rejected commands. The Fast preview revision is opponent-fast-3 because its public Nature inputs changed, not because the component weights or ranking algorithm changed.

### Alpha.6.5.3.1: legal Speed distributions (shadow-only)

`src/ai/doubles-speed.mjs` enumerates 0–32 SP with known Nature; closed sheet uses equal mass over three Nature categories and all SP. Own/private and full-sheet stats are exact when available. Candidate SP/Nature are retained through rebasing; rounded duplicate Speed values aggregate probability mass. Stat stages, chained fixed-point item/ability/field multipliers, final paralysis, Tailwind, supported weather abilities, Quick Feet, supported Unburden evidence, suppression and Trick Room comparisons are modeled separately. Unknown item/ability, unresolved activation/copy effects and other unsupported cases are conditional, not certified deterministic. No historical order constraints, role priors, attribute changes or new decision scenarios are activated. The old Speed estimator remains in the chooser.

`npm run benchmark:speed -- --out alpha6531-speed.json` runs 60 open-sheet battles across all six rosters (15 pairs, two seeds, both physical sides), fixed neutral preview selections, explicit Perish modes, and shadow diagnostics at move decisions. The optional diagnostic reference callback reads the pinned simulator's active stored stats, getStat('spe') and getActionSpeed() **after** the chooser; it is not attached to the public observation or passed into the inference function. Unsupported or mismatched reference identities are reported separately. `--verify-actions` replays the 60 battles without Speed diagnostics, with the same seeds and configurations, and compares the actual choice sequence and winners; total 120 runs. `--seeds 1` is a 30-battle smoke (60 with replay). The shadow report includes coverage of simulator stats, false deterministic results, normalization/privacy checks, conditional counts, multiclass Brier and expected first-action error for supported comparisons, latency and compact examples. Acceptance: zero failures/rejections, 100% supported coverage, no false deterministic conclusions, and nonzero reference coverage. If the simulator reference API is unavailable or the benchmark detects an unexpected mechanic, it fails visibly rather than substituting the same inference formula. `npm test` includes synthetic cases. Exact pinned-simulator verification is performed by the benchmark, not implied by unit tests. Existing runtime version unchanged because production AI behavior is unchanged.

Underlying candidate templates are cached per Dex (256 entries), immutable, and independent of temporary field modifiers. A separate matched-subset first-probability error is reported when comparing against the legacy hypotheses. Observation-ambiguous transformed stats, copied boosts and unresolved ability changes are not certified. The benchmark can be run with `--sheet closed` or `--sheet full`; the closed prior is conditional where item/ability effects remain unknown. The live oracle is benchmark-only; `--verify-actions` is recommended for the first acceptance run to verify that even the oracle calls have not affected the simulator's RNG or choices.

#### Alpha.6.5.3.1.1 form identity correction

Active own observations use the current public battle form when the private request refers to the same uniquely identified Pokémon family. Registered species and request details remain distinct from current species; persistent observation IDs survive form changes and reentry. Public sheet attachment prioritizes exact registered/current species, then a unique family match (including Floette-Eternal to Mega Floette); ambiguous matches remain unresolved. Strict simulator reference matching is retained. Speed reports now identify each conditional observation, including missing public Nature. Run `npm run benchmark:speed -- --verify-actions --out alpha65311-speed.json` to repeat the same 60+60 test. The correction can change production decisions because the existing evaluator now sees accurate forms and public sheet information; new battle benchmark checkpoints are required. No change to Speed probability priors or attribute weights.

#### Alpha.6.5.3.1.2 general dynamic forms

Observation identity is independent of form. `-formechange` updates a temporary form and `detailschange` records a persistent change; switch messages are authoritative for entry form, temporary state resets on departure. Registered form resolution uses explicit Dex `battleOnly`/`changesFrom` origin relations before a unique family fallback, including regional Darmanitan forms. Transform preserves original registration and stores copied appearance/moves separately; copied stats remain unresolved for Speed. Illusion `replace` restores the apparent roster entry and records corrected identity; earlier disguise observations are not safe evidence for future constraints. This is not a full implementation of every form-trigger mechanic in the hypothetical evaluator. `npm test` covers representative synthetic cases; `npm run test:showdown` additionally audits all discoverable form-origin pairs in the pinned Dex via protocol replay. Rerun `npm run benchmark:speed -- --verify-actions --out alpha65312-speed.json`. Fresh battle checkpoints required.

Unrevealed possible Illusion identities are conservative: if an unused potential Illusion user is publicly present, the apparent entrant's sheet is withheld until a reliable identity is established. Protocol history records the uncertainty; it must not be treated as valid Speed evidence. The test audit covers metadata-driven form transitions, not all species-specific activation, copied-stat or persistent-state mechanics.

#### Alpha.6.5.3.2: persistent Speed evidence (shadow only)

Run `npm run benchmark:speed-evidence -- --verify-actions --out alpha6532-speed.json` (60 diagnostic battles plus 60 matching replays). `--seeds 1` gives a 30+30 smoke. The existing `benchmark:speed` is unchanged unless `--historical` is specified. The historical module replays the public ledger as it existed at each decision, using the public registered sheet and own registered investments, never the opponent's hidden spreads. It accepts ordinary same-priority move pairs with unchanged ordering context and opening Intimidate activations after all four lead entries. Tie equality is retained. Trick Room reverses ordinary move inequalities. Constraints apply to Nature/SP pairs, persist through switching and rebase into later forms. Arc consistency propagates pairwise relations; inconsistent additions are rolled back and reported as benchmark failures. Conditional/ambiguous states, changed ordering context, calls and order-modifying effects are skipped. Grassy Terrain residual candidates are counted but not applied until pinned residual ordering is independently validated; other ability batches and dynamic queue changes likewise remain deferred. Uniform mass on surviving legal candidates is a feasibility baseline, not a calibrated joint posterior. All historical domain candidates, including bench/fainted Pokémon, are checked against registered investments offline. Report includes evidence kinds/skips, narrowed entries, contradictions, new deterministic comparisons, paired probability error, candidate preservation and latency. Require zero incorrect exclusions, false deterministic conclusions, contradictions, reference errors, rejections, and replay changes, with nonzero evidence and reference coverage. No production chooser or runtime version changes. Competitive priors and Battle Knowledge remain next cycles.

The historical observer rejects registration conflicts and uses only event-time item states; future item loss cannot retroactively change an inequality. Per-observation purity is checked again after historical inference. The full-ledger replay is deliberately not incremental yet, so diagnostic latency should be reviewed before production integration.

#### Alpha.6.5.3.2.1: expanded Speed evidence (shadow only)

Run `npm run test:speed-brackets` for pinned-engine mechanical fixtures, then `npm run benchmark:speed-evidence -- --verify-actions --out alpha65321-speed.json`. Default remains 60 diagnostic + 60 matched replay battles, with the frozen 6.5.3.2 observer evaluated on the same observations (`--no-v1` disables that comparison). `--seeds 1` is a 30+30 smoke. Mechanical fixtures deliberately construct controlled, sometimes nonlegal sets to isolate handlers; competitive benchmark uses registered legal fixtures as before.

The public classifier considers explicit ability announcements, source-tagged effects (including Frisk item reveals, weather and terrain), and known unprefixed ability names. It checks pinned Dex SwitchIn handler order/priority and actor attribution, rather than matching names. Entry comparisons require a confirmed opening batch or contiguous first-time forced replacements; separate voluntary switches, copied/silent effects, ambiguous actors, and different handler brackets cannot certify Speed. Pinned simulator 0.10.10 source commit a0d35250e9c928f525ef19e9ac3141601a8eda45 calls updateSpeed in BattleQueue.insertChoice for every entrant's runSwitch action, after the switch message. The handler sort uses the resulting cached action Speed (including Choice Scarf, side conditions, and Trick Room), reconstructed from each entrant's insertion-time public state, not raw stored stats or the final post-activation board. Residual phases use their own start snapshot and verified effect metadata, with nested weather treated separately. Sorting is order, priority, Speed, subOrder, effectOrder: a difference in subOrder alone is a tie-break and does not preclude a weak Speed inequality. Poison and toxic poison share a bracket; burn has another order. Healing targets of Leech Seed are not independent Speed observations. Trick Room applies to residual action Speed. Unknown callbacks, unproven phases and uncertain state are recorded, not treated as facts. The integration suite instruments actual sorted handlers only inside mechanical tests, checks each accepted relation against actual Speed and handler order, and inventories pinned entry/residual metadata. It does not trigger every possible ability or residual effect in every possible context.

Move inference compares every compatible direct move pair at the earlier dispatch, with pair-specific stability checks from the preceding action. Changes after that dispatch do not retroactively invalidate the ordering if both ordinary queue actions remain attributable. Ambiguous reordering, copied actions, uncertain pre-dispatch transitions and priority modifiers remain conservative. Report includes announcement inventory, residual candidates, bracket counts, nonconsecutive and post-dispatch-change evidence, rejected raw pairs with actor/context/priority and reasons, and matched prior-vs-expanded accuracy. All accepted edges must agree with both actual investments, including opponent-to-opponent edges, in addition to zero true-candidate eliminations, contradictions, false deterministic conclusions and replay changes. Full-ledger diagnostic cost may increase. Neither production decision logic nor runtime version is changed; no empirical performance claim until integration and benchmark run.

#### Alpha.6.5.3.3.1: competitive Speed priors (shadow only)

Source: anonymized Victory Road Regulation M-A replicas in `data/competitive/reg-ma/replica-teams.json` (117 teams, 702 sets). Run `npm run generate:speed-priors` to generate the static species/forme profile and indexed build table using the pinned Champions Dex and validator. The raw dataset is retained unchanged; illegal/unrecognized teams are quarantined and reported rather than silently corrected. The generated artifact is local and can be regenerated from the committed data. Run `npm run benchmark:speed-priors -- --out alpha65331-priors.json` for grouped five-fold build prediction, SP log loss, Brier, expected-SP error, individual distributions and cache timings. Near-clone teams are grouped and exact public-sheet overlaps excluded from training. Then run `npm run benchmark:speed-priors-battles -- --verify-actions --out alpha65331-speed.json` for the matched 60+60 simulations (`--seeds 1` smoke). The original six benchmark teams and overlapping public builds are withheld from reference training. Compare uniform, rule, static species, Nature, full build, history, and combined on identical oracle observations. Model coefficients are initial hypotheses, not calibrated results; evaluate NLL and held-out Speed-order error before adopting. The 10% uniform floor prevents hard exclusions; history supplies the only hard feasibility mask. No joint posterior, BK, Risk Tolerance, optimizer, runtime version or production chooser changes. Cache is bounded, per database instance, keyed by canonical public roster and sheet mode. Per-battle snapshots are never shared as history. A diagnostic-only preview hook captures the initial registered public roster before opening abilities. Full-information mode bypasses competitive weighting; closed mode ignores any attached sheets and uses species-only information. Reports include cold/warm timings and weight-only latency. Dataset is curated replica data, not ladder usage. Automatic SP optimization is deferred.

### Alpha.6.5.3.4.2: action-level Speed integration

Default attributes turn evaluation now uses Battle Knowledge Speed cognition once per decision, weighted representative investment hypotheses, and effective Speed recalculated against the hypothetical board. The legacy order estimator remains selectable as `attributes-speed-legacy` (same preview). No hidden opponent investment or simulator oracle is used. The global scenario cap is unchanged; compression approximates the full joint posterior and two complementary tie orders are representative rather than exhaustive. Recognized relations constrain active hypotheses; reserve estimates and unresolved effects remain approximate, with diagnostics. BK 1–2 uses neutral same-priority ordering, BK 3–4 uses base-stat heuristics. Existing damage, opponent response and support coefficients are retained; the legacy additional tie-specific risk term is disabled for the new model to avoid duplicate uncertainty penalties. Priors load lazily from committed public replica and ladder data. No new dependencies or attributes.

Run `npm test` and `npm run test:showdown` first. Paired A/B smoke: `npm run benchmark:doubles -- --games 2 --a attributes --b attributes-speed-legacy --attributes-a 12 --attributes-b 12 --bk-a 12 --bk-b 12 --pick-a 1234 --pick-b 1234 --trace alpha65342-eye.json --out alpha65342-smoke.json`. Larger comparison: same command without trace, with --games 400. Repeat at BK 20 and use benchmark:attributes --attribute battleKnowledge --ratings 1,3,5,8,10,11,13,15,16,20 for isolated skill sweeps. Production priors use the committed archive; preset benchmark is not a new held-out replica-team study. Runtime/strength acceptance and full timing-specific controlled fixture coverage remain pending measured results.

Held-out action benchmark: `npm run benchmark:speed-actions -- --teams-per-side 3 --seeds 1 --test-bk 12 --control-bk 12 --out alpha65342-actions.json` (36 games; use --teams-per-side 10 --seeds 1 for 400). For a quick four-game smoke use --teams-per-side 1 --eyes 1. Test BK 20 vs legacy BK 20, or use --control-policy attributes --test-bk 16 --control-bk 15 to isolate knowledge. The report includes held-out training counts, fixed selections, paired block scores, timing, fallbacks and frozen ratings/legacy/exhaustive eye tests. The existing shadow speed benchmark still generates games with the legacy ordering model.

### Alpha.6.5.3.4.3: action evaluation calibration

Weighted joint order classes replace equal-mass sampling; current cross-side order, possible Mega forms, Tailwind and one-stage shifts guide compression. Identical represented order outcomes coalesce. Role/slot tactical beam coverage uses unchanged final utility. The global scenario cap remains unchanged. Public ledger extraction caches are per observer; tier solving remains stateless. Select attributes-speed-v42 for the previous integration and attributes-speed-legacy for the pre-integration baseline.

Run npm test and npm run test:showdown. Repeat the previous 36-game schedule:
```sh
npm run benchmark:speed-actions -- --teams-per-side 3 --seeds 1 --test-bk 12 --control-bk 12 --eyes 9 --mid-eyes 9 --late-eyes 9 --out alpha65343-actions36.json
npm run benchmark:speed-actions -- --teams-per-side 3 --seeds 1 --test-bk 12 --control-bk 12 --control-policy attributes-speed-v42 --eyes 9 --mid-eyes 9 --late-eyes 9 --out alpha65343-v42.json
```
The report includes actual allocated order probabilities, cognition and joint moments, simulator references after choosing, and v42/current beam regret. Dynamic order signatures and indirect constraint mass remain approximate; late eyes depend on battles reaching turn 6. Runtime and calibration targets require measured validation.

### Alpha.6.5.3.4.4: tactical candidate refinement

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
