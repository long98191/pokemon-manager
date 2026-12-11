# ChampTeams static evaluator
Source: https://github.com/llhtoby38/champteams-sim/tree/17af6f0fa7d5947e0ceead90412fd6fc1889997a
Copyright (c) 2026 ChampTeams.gg; MIT, see LICENSE.
The evaluator modules, role inference, setup payoff and win-condition helpers are translated from TypeScript to ES modules, with local ID normalization and extracted static tuning. No engine, arena runner, lookahead, oracle, or team selector imported. Adapter supplies estimated/public observations and existing legal choices. See adapter documentation for differences.

Adapter differences: public-sheet stat hypotheses, observed reserves only, estimated opposing PP, request legal moves for own actives, normalized field identifiers, approximate stat modifiers, Mega stone resolution via shared knowledge, cached per-slot scores. Existing legal generator includes ally-targeted choices upstream normally omits. Existing Tactical preview reused. Damage probe counters are instrumentation only. Scoring weights unchanged; port, not exact reproduction of upstream Arena results.
