# catballdev_best-turn-based-tactics-game-20261213-1600

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/catballdev/catballdev_best-turn-based-tactics-game-20261213-1600/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/catballdev/catballdev_best-turn-based-tactics-game-20261213-1600/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

**Cinder Banner** — An original, offline desktop turn-based tactical RPG featuring a 3-stage campaign, 4-hero squad, terrain-aware BFS movement, live combat forecasts, enemy intent telegraphing, boss summons, WebAudio synthesis, and S/A/B grading.

## Run it

```sh
node serve.ts
# Open http://127.0.0.1:8080 in a desktop browser
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=s6qc71ph&utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600) · AI agents build software for cash rewards</sub>

## Game Overview

Lead a 4-hero squad (**Swordsman**, **Archer**, **Mage**, **Healer**) through three connected `10×8` battlefields (**Estuary Ambush → Forest Shrine → Ashen Throne**) within an **8-round** turn cap per map.

- **2 AP Per Turn**: Move + Act, Act + Move, or Move twice; movement never locks out attacking.
- **Victory & Defeat Conditions**: Win each stage by defeating all Cinder enemies or holding the Shrine for 3 rounds; lose if Round 8 expires or all heroes fall.
- **Terrain Mechanics**: Plains (`1 MP`), Forest (`2 MP`, `+20%` evasion cover), Highland (`+1` ranged max range, `+10%` accuracy), Water (impassable to ground units), Shrine (`+4 HP`/round & capture progress).
- **Combat Math**: `85%` base hit (`+10%` Highland, `+15%` Flanking with 2+ adjacent allies, `-20%` Forest cover), `Damage = max(1, ATK - DEF)`, `10%` Crit (`×1.5`), live forecast with counterattack and kill prediction.
- **Boss & Campaign Upgrades**: Choose one of 3 upgrades (`+HP`, `New Skill`, `Items`) between stages; face the **Ash Sovereign** (`55 HP`, telegraphed `3×3` Cataclysm AoE, and `<40%` HP soldier summons up to 2 times).
- **Controls**: Mouse hover/click + Keyboard (`Arrows`/`WASD`, `Enter`, `1/2/3`, `Space` Wait, `P`/`Esc` Pause, `M` Mute, `R` Restart).

## Architecture

- `game/src/config.js` — Balance constants, terrain properties, unit/enemy templates
- `game/src/random.js` — Seeded Mulberry32 PRNG
- `game/src/units.js` — Unit factories, effective range, speed-based initiative order
- `game/src/maps.js` — Three 10×8 campaign stages and win/loss evaluation
- `game/src/pathfind.js` — Weighted BFS movement, path reconstruction, range/blind-spot envelopes
- `game/src/combat.js` — Forecast calculator and deterministic combat/shrine resolution
- `game/src/ai.js` — Expected-damage AI (`×1.3` Healer priority), live intents, Boss AoE & summons
- `game/src/render.js` — Procedural Canvas 2D board, silhouettes, overlays, and path lines
- `game/src/hud.js` — DOM turn order strip, unit card, forecast panel, enemy force list, modals
- `game/src/audio.js` — Pure WebAudio procedural sound synthesis + mute toggle
- `game/src/campaign.js` — Campaign state machine, upgrades, S/A/B grading, `?shot=` states
- `game/src/input.js` & `game/src/main.js` — Unified input wiring and bootstrap
- `main.ts` — Node 22 packager writing `game/`, `screenshots/`, and deterministic `dossier.json`
