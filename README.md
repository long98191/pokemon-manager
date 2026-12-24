# Pokémon Manager: VGC Circuit Simulator

An unofficial, single-player career game about competitive Pokémon doubles (VGC). You are one trainer among about 17,000 AI players in four regions. You pick which events to enter, bring a team, play your matches yourself or let the game play them, earn Championship Points and try to qualify for Worlds, season after season.

Battles run on the real Pokémon Showdown engine (`@pkmn/sim`, Champions doubles, Regulations M-A to M-D), so every move, item and ability follows the actual game mechanics. The AI players are rated 1 to 20 on battling attributes that change how they calculate damage, read the opponent and coordinate their two Pokémon. No Pokémon artwork or other proprietary assets are bundled.

> This is a fan project in active development (alpha). It is not affiliated with Nintendo, Game Freak, The Pokémon Company or Pokémon Showdown.

## Contents

- [Quick start](#quick-start)
- [How to play](#how-to-play)
- [Current status](#current-status)
- [Other modes](#other-modes)
- [Settings](#settings)
- [Saves and replays](#saves-and-replays)
- [Development](#development)
- [Changelog](CHANGELOG.md)

## Quick start

You need [Node.js](https://nodejs.org) 22 or newer and about 4 GB of free memory.

```sh
git clone https://github.com/long98191/pokemon-manager.git
cd pokemon-manager
git checkout develop      # the latest playable build
npm install
npm start
```

Then open <http://127.0.0.1:4173> in your browser. The server runs only on your machine and needs no internet connection or Showdown account once installed. Stop it with Ctrl+C; your career is saved and loads again the next time you run `npm start`.

To use another port, set `PORT` (for example `PORT=8080 npm start`; in PowerShell `$env:PORT='8080'; npm start`).

## How to play

1. **Start a career.** Enter a trainer name, choose where you live (North America, Europe, Latin America or Japan) and your nationality. Where you live decides your home events and which Championship Points leaderboard you climb. Japan is region-locked: you qualify through its ladder qualifier and the Japan Championships, but may still travel to other regions' Regionals and Internationals.
2. **Pick your events in the Calendar.** It shows a month at a time; click a day to see its events, register or advance to it. A season starts in September and has Locals, Regionals and an International in each region, then Worlds. Register for the events you want. You can only play one event a weekend, and you have a cap on foreign premier events a season.
3. **Set up your team in Team.** You start with a ready-made Balance team. The team builder lets you search species, set moves, items, abilities, natures and Stat Points, import or export Showdown text, and validate against the real format rules. Teams lock when an event starts.
4. **Advance time.** The Advance button at the top of every page moves the date on, to the next message, by a day or by a week, while the rest of the circuit plays. It stops when something needs your attention, and the message is in your **Inbox**: registration reminders 12 days before home Regionals and every International, regulation changes, a monthly report when the meta has moved, and the day of each event you registered for. On that day, choose *Attend* to play it or *Skip this event* to move past it.
5. **Play the event.** On the Event page, keep **Play my matches** ticked to play your own battles: choose 4 of your 6 at team preview, then pick moves, targets and switches for both Pokémon each turn. Untick it to let a stand-in AI play for you. *Play round* plays one round, *Play to the end* the rest of the event, and *Drop* leaves a Swiss event early. Matches are best of 3 (best of 1 in Japan's qualifier and early Japan Championships rounds) with open team sheets, so you can inspect the opponent's moves, items and abilities.
6. **Climb the rankings.** Placements earn Championship Points (CP). The top CP finishers in each region, regional and International winners, and the top of the Japan Championships qualify for Worlds. When the season ends, players retire, newcomers join, skills move on and the next season starts.

Other pages: **Ladder** (rated best-of-1 games against random circuit players at any time, for your own Elo rating), **Tournaments** (every event's standings, bracket, CP payouts, Pokémon usage and replays, including past seasons), **Players** (search any player and see their profile and results), **Meta** (the builds winning lately in each region and worldwide, how they moved, and a week-by-week usage chart for every Pokémon), **Rankings** (CP leaderboards by region) and **History** (all your games, with a replay viewer).

### How long things take

Only the matches that matter are played as full battles: yours, the featured tables and the top cuts. Everything else is resolved instantly by a strength model fitted to thousands of AI games. Full battles use worker threads, by default half your logical cores. As a guide, on a 4-core machine an entered Local takes about 1.5 minutes and an entered Regional about 16 minutes, mostly on Day 2; skipping a whole season of events takes about 15 minutes. Each battle worker uses about 0.5 GB of memory; set `POKEMON_BATTLE_WORKERS` lower if your machine runs short.

## Current status

The game is a playable alpha. It is balanced around Champions doubles, mostly on Regulation M-A, and is not tuned or verified as a finished release.

**Working now**

- **Competitive circuit career:** four regions, about 17,000 generated players with skill tiers, Locals (Swiss, top 8 cut), Regionals and Internationals (Day 1, Day 2, top cut), the Japan qualifier ladder and Japan Championships, Worlds, real CP tables, season rollover with retirements and newcomers.
- **Battles:** the real Showdown engine with open team sheets, team preview (bring 6, pick 4), Mega Evolution, a battle scene with stat stages, field timers, HP, status and PP, each turn played out line by line after you lock in your moves (HP bars slide, status and stat changes pop in, commentary appears line by line; Skip and a fast speed are there), and a final-turn view when a game ends.
- **AI players:** five battling attributes (Damage Calculation, Battle Knowledge, Prediction, Team Selection, Tactical Coordination) and five personality traits (Aggression, Risk Tolerance, Prediction Tendency, Switching Tendency, Setup Preference). Circuit players also have a Team Building rating, which decides how good the teams they bring are and never changes how they battle. Higher ratings measurably win more on benchmark ladders. The AI knows status moves such as Encore, Taunt, Disable, Imprison and Torment, sets its own Trick Room when its side is slower and stops the opponent's when the room would hurt it, and plays from what it can see (its own team, the open sheet and the battle so far), never the opponent's hidden choices.
- **Regulations:** the career's first season starts in Regulation M-A and moves to M-B, M-C and M-D with the real regulation lengths (10, 12 and 12 weeks); later seasons stay in M-D. The game stops at each change so you can update your team.
- **AI teams:** pools of real teams taken from open-sheet Showdown games, with guessed Stat Point spreads: 4,723 for Regulation M-A, 3,357 for M-B, 3,775 for M-C and 2,882 for M-D. Players with a higher Team Building rating tend to bring stronger teams, and those who play fully simulated matches edit them for the field they expect.
- **Timeline:** a day-by-day calendar, an Inbox, and an Advance button that stops for messages worth seeing.
- **Ladder:** rated games against random circuit players, who pick teams as for a tournament that week.
- **Pages:** month calendar, live standings and bracket, CP payouts, event and Mega usage stats, player profiles, past tournaments and seasons, and replays of every fully simulated game.
- **Damage Calc tab:** damage ranges between any two Pokémon, like the Showdown calculator (same engine, Champions rules): Stat Points, natures, items, Mega Evolution, boosts, status, HP, weather, terrain and screens, in any of the four regulations. Load sets from your teams, the AI team pool's common builds, or a pasted Showdown set.

**Not done yet / known limits**

- Every event uses open team sheets; closed-sheet play and knowledge carried between games of a Bo3 are not built.
- AI players don't change their 4 between games of a match.
- The metagame does not evolve: AI teams don't copy or counter what wins (design discussed, not built).
- How much the personality traits change results is not measured yet.
- The circuit strength model and team ratings were fitted before the latest AI changes (Encore through Torment, Super Fang, sleep and status moves, and Trick Room) and are due to be re-fitted.
- The AI still sees a few rare moves as doing no damage: one-hit KO moves (Fissure, Sheer Cold, Guillotine, Horn Drill), Endeavor, Fling, Beat Up, Counter, Mirror Coat and Metal Burst.
- Memory use is high on many-core machines (about 0.5 GB per battle worker).
- There is no regulation after M-D.

See [CHANGELOG.md](CHANGELOG.md) for what changed in each release.

## Other modes

The original Kanto Circuit career (a smaller fictional circuit with 32 AI trainers) is still available:

| Command | What it opens | Save file |
| --- | --- | --- |
| `npm start` | Competitive circuit career, Champions doubles (Regulation M-A to M-D by date) | `saves/circuit-regma.json` |
| `node server.mjs --kanto` | Kanto career with Champions Reg M-A doubles | `saves/champions-regma.json` |
| `node server.mjs --regulation M-D` | Kanto career in a later regulation (`M-B`, `M-C` or `M-D`) | `saves/champions-regmd.json` (one per regulation) |
| `npm run singles` | Kanto career with Gen 9 OU singles | `saves/showdown.json` |
| `npm run demo` | Kanto career on a simplified built-in engine (no `npm install` needed) | `saves/demo.json` |

`preview.html` is a standalone page that runs the simplified demo in a browser with no installation; its results are not representative of real battles. Rebuild it with `node build-preview.mjs`.

## Settings

Environment variables for `npm start`:

| Variable | Default | Effect |
| --- | --- | --- |
| `PORT` | `4173` | Local port of the game server. |
| `POKEMON_BATTLE_WORKERS` | half the logical cores | Worker threads for full battles. `0` or `1` plays them on the main thread. Fewer workers use less memory. |
| `POKEMON_WORKER_HEAP_MB` | `768` | Memory cap per battle worker, in MiB (`0` for none). |
| `POKEMON_AI_TUNING` | `standard` | AI difficulty preset: `standard`, `gentle` or `challenging`. |
| `POKEMON_AI_TUNING_FILE` | none | A JSON file with tuning overrides; see `config/doubles-tuning.example.json`. |
| `POKEMON_AI_DEBUG` | off | `1` writes the AI's reasoning for each resolved turn. |
| `POKEMON_REPORT_TOKEN` | none | A GitHub token that may create issues on the repository (a fine-grained token with Issues: read and write). With it, each in-game report is also filed as an issue labelled `ai-report`. |
| `POKEMON_REPORT_REPO` | `long98191/pokemon-manager` | The repository those issues go to (`owner/name`). |

### Reporting bugs and odd AI moves

Press **Report** on the battle screen, on the end-of-game board or in a replay, say what looks wrong and send it. The report keeps the battle's seed, both teams and trainers' ratings, every choice you made, the log and the AI's scored plans for its last turns, so the turn can be played again exactly (`npm run report:replay -- <report>`). It is always saved in `saves/reports/`; with `POKEMON_REPORT_TOKEN` set it also becomes a GitHub issue.

## Saves and replays

The game saves automatically after every match, round and event, to the file listed under [Other modes](#other-modes). Back up a career by copying its save while the server is stopped. **New career** replaces the current save. A battle interrupted part-way restarts from its beginning.

Replays and the final standings of closed events are kept in `saves/circuit-replays/`, one folder per career and season.

## Development

```sh
npm test                 # unit tests
npm run test:showdown    # integration tests on the real engine
npm run test:circuit     # circuit, career and page tests
npm run circuit:career -- --plan first --events 2 --workers 4   # play a career headless
```

| Folder | Contents |
| --- | --- |
| `server.mjs` | Local HTTP server and save files |
| `public/` | Browser interface (`circuit-ui.js` holds the circuit pages) |
| `src/circuit/` | Circuit: player pool, seasons, tournaments (Swiss, brackets, ladder), CP, quick resolve, career controller, replays |
| `src/battle/` | Battle sessions on the Showdown engine, observation of what each side can see, battle scene, worker pool |
| `src/ai/` | Doubles AI: policies, attribute ladders, damage estimates, prediction model, team preview |
| `src/teams/` | Formats, validation, team builder catalog, AI team pool and spread guesser |
| `data/` | Circuit names, strength fit, team pool and ratings, AI models |
| `scripts/` | Benchmarks, fitting scripts and command-line tools (see `package.json`) |
| `test/` | Unit and integration tests |
| `docs/` | Design notes; [docs/battle-ai.md](docs/battle-ai.md) describes the AI policies and the Damage Calculation ladder |

`CLAUDE.md` holds the working rules for benchmarks and the circuit (how to re-fit the strength model, rate the team pool, and so on). Design documents: [competitive circuit](https://claude.ai/artifact/31ZzKvrahVxEUgaBUHNLJ9) and [Swiss tournament format](https://claude.ai/artifact/B3XUjNpWemA343eG5FGMQX).

## Credits and licence notes

- Battle engine: [`@pkmn/sim`](https://github.com/pkmn/ps/tree/main/sim) and [`@pkmn/mods`](https://github.com/pkmn/ps) (MIT), based on [Pokémon Showdown](https://github.com/smogon/pokemon-showdown).
- Damage calculator: [`@smogon/calc`](https://github.com/smogon/damage-calc) (MIT).
- The `champteams-static` reference AI adapts MIT-licensed code; see `src/ai/champteams/LICENSE`.

Pokémon names and related intellectual property belong to their respective owners. Review rights and third-party licences before any public distribution or monetisation.
