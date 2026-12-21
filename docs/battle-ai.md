# Doubles battle AI reference

How the doubles AI policies are organised and how the Damage Calculation and Battle Knowledge attributes work. Moved from the README in December 2026; `CLAUDE.md` has the benchmark rules for each attribute.

## Policies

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

**Moves that halve HP.** `@smogon/calc` returns 0 damage for Super Fang, Nature's Madness and Ruination. The primary (option `fixedDamage`, Alpha.6.5.10) answers them in `src/ai/doubles-fixed-damage.mjs` instead: half the target's current HP at the move's accuracy, nothing against a Ghost (Normal moves) unless the user has Scrappy or Mind's Eye, no Helping Hand or critical-hit scaling, never a KO; the HP histogram halves each branch's own HP. Its baseline without the rule is `attributes-torment`. One-hit KO moves, Endeavor, Fling, Beat Up, Counter, Mirror Coat and Metal Burst still come out as 0 damage.

**Sleep, poison and paralysis moves.** The primary (option `statusMoves`, Alpha.6.5.10.1, `src/ai/doubles-status-moves.mjs`) never aims Sleep Powder, Spore, Hypnosis, Yawn, Toxic, Stun Spore, Glare, Thunder Wave or Will-O-Wisp at its partner, and the turn simulator applies their status with the game's immunities. A Pokémon put to sleep before it moves loses its action, and a sleeping one acts only with the chance it wakes (`wakeChance`, from the move attempts it has spent asleep, `sleepChecks` in the observation). `STATUS_UTILITY` holds each status's value for later turns, scaled by Battle Knowledge's mechanics. Its baseline without the rule is `attributes-fixed-damage`.

`test/doubles-policies.test.mjs` pins each policy's settings, so a behaviour change has to be a deliberate edit to that table.

CI benchmark jobs are opt-in: run the Game tests workflow manually, or push a commit whose subject starts with `[bench]`, for example `[bench] Tune speed priors`.
