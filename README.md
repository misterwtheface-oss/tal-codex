# Talisman Codex

A phone companion for **Talisman** (Nomad Games digital edition): for the expansions and character you pick, it shows
what every deck holds and the odds one draw gives at game start (enemy, a fight you would lose, life loss, gain).
Cards drawn during play change these odds; the app does not track them.

Built from game data; every number keeps its source. Fan project, not affiliated with Nomad Games or Games Workshop.

- `python tools/build_data.py` — rebuild `data/data.json` (needs the local datamine, not in this repo)
- `node tests/formulas.test.mjs` — maths checks
