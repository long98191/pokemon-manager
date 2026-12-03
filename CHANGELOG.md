# Changelog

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
