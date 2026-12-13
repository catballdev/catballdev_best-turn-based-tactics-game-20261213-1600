// Enemy AI decision engine, Healer focus weighting (x1.3), Boss summon/AoE, and live intent tags.

import { COMBAT_RULES, GRID } from './config.js';
import {
  applyBossCataclysmDetonation,
  computeSingleTargetForecast,
  resolveCombatAction,
} from './combat.js';
import {
  computeAoE3x3,
  computeAttackTiles,
  computeReachable,
  findBestAdvanceTile,
  getUnitAt,
  inBounds,
  manhattan,
} from './pathfind.js';
import { createEnemyUnit } from './units.js';

export function evaluateBestAttackPlan(state, enemy) {
  const players = state.units.filter((u) => u.faction === 'player' && u.alive);
  if (players.length === 0) return null;

  const reachable = computeReachable(state.map, state.units, enemy);
  const candidates = [{ x: enemy.x, y: enemy.y, cost: 0 }];
  for (const node of reachable.values()) {
    if (node.endable) candidates.push({ x: node.x, y: node.y, cost: node.cost });
  }

  let bestPlan = null;
  let bestScore = -1;

  for (const pos of candidates) {
    const atkTiles = computeAttackTiles(state.map, enemy, pos.x, pos.y, 'attack');
    const atkSet = new Set(atkTiles.map((t) => `${t.x},${t.y}`));

    for (const p of players) {
      if (!atkSet.has(`${p.x},${p.y}`)) continue;
      const fc = computeSingleTargetForecast(state, enemy, p, pos);
      const healerWeight = p.classId === 'healer' ? COMBAT_RULES.healerFocusWeight : 1.0;
      const killBonus = fc.isKill ? 2.5 : 0;
      const stayBonus = pos.x === enemy.x && pos.y === enemy.y ? 0.05 : 0;
      const score = fc.expectedDamage * healerWeight + killBonus + stayBonus;

      if (score > bestScore) {
        bestScore = score;
        bestPlan = {
          moveX: pos.x,
          moveY: pos.y,
          target: p,
          forecast: fc,
          score,
        };
      }
    }
  }

  return bestPlan;
}

export function chooseBossCataclysmCenter(state, boss) {
  const players = state.units.filter((u) => u.faction === 'player' && u.alive);
  if (players.length === 0) return null;

  let bestCenter = null;
  let bestHits = 0;

  for (let y = 0; y < GRID.rows; y++) {
    for (let x = 0; x < GRID.cols; x++) {
      if (manhattan(boss.x, boss.y, x, y) > 4) continue;
      const zone = computeAoE3x3(x, y);
      let hits = 0;
      for (const z of zone) {
        const u = getUnitAt(state.units, z.x, z.y);
        if (u && u.faction === 'player') {
          hits += u.classId === 'healer' ? 1.3 : 1;
        }
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestCenter = { x, y, zone };
      }
    }
  }

  return bestHits > 0 ? bestCenter : null;
}

export function computeEnemyIntent(state, enemy) {
  if (!enemy.alive) return null;

  if (enemy.isBoss && state.bossWarningTiles.length > 0) {
    return {
      type: 'aoe',
      symbol: '⚠',
      short: 'Erupt',
      label: 'Detonating Cinder Cataclysm!',
      color: '#f43f5e',
    };
  }

  if (enemy.isBoss && enemy.skillCd === 0) {
    const center = chooseBossCataclysmCenter(state, enemy);
    if (center) {
      return {
        type: 'aoe',
        symbol: '🔥',
        short: 'Cast AoE',
        label: 'Preparing 3×3 Cinder Cataclysm',
        color: '#fb923c',
      };
    }
  }

  const plan = evaluateBestAttackPlan(state, enemy);
  if (plan) {
    return {
      type: 'attack',
      symbol: '⚔',
      short: plan.target.short,
      targetId: plan.target.id,
      targetName: plan.target.name,
      tx: plan.target.x,
      ty: plan.target.y,
      label: `Will strike ${plan.target.name} (${plan.forecast.damage} dmg · ${plan.forecast.hitChance}%)`,
      color: '#ef4444',
    };
  }

  const shrine = state.map.shrine;
  const playerOnShrine = state.units.some((u) => u.faction === 'player' && u.alive && u.x === shrine.x && u.y === shrine.y);
  if (enemy.x === shrine.x && enemy.y === shrine.y && !playerOnShrine) {
    return {
      type: 'guard',
      symbol: '🛡',
      short: 'Guard',
      label: 'Guarding the Shrine',
      color: '#fbbf24',
    };
  }

  const players = state.units.filter((u) => u.faction === 'player' && u.alive);
  const goalTargets = playerOnShrine ? [shrine, ...players] : players;
  const step = findBestAdvanceTile(state.map, state.units, enemy, goalTargets);
  return {
    type: 'move',
    symbol: '→',
    short: playerOnShrine ? 'Shrine' : 'Advance',
    tx: step?.x ?? enemy.x,
    ty: step?.y ?? enemy.y,
    label: playerOnShrine ? 'Advancing toward Shrine' : 'Advancing toward squad',
    color: '#f59e0b',
  };
}

export function refreshAllIntents(state) {
  for (const unit of state.units) {
    if (unit.faction === 'enemy' && unit.alive) {
      unit.intent = computeEnemyIntent(state, unit);
    } else {
      unit.intent = null;
    }
  }
}

function findSummonTilesNear(map, units, ox, oy, count) {
  const candidates = [];
  for (let y = 0; y < GRID.rows; y++) {
    for (let x = 0; x < GRID.cols; x++) {
      const tile = map.tiles[y][x];
      if (tile === 'water') continue;
      if (getUnitAt(units, x, y)) continue;
      candidates.push({ x, y, d: manhattan(ox, oy, x, y) });
    }
  }
  candidates.sort((a, b) => a.d - b.d);
  return candidates.slice(0, count);
}

export function runEnemyTurn(state, enemy, rng) {
  const events = [];
  if (!enemy.alive) return events;

  // 1. Boss detonates telegraphed AoE warning tiles FIRST before acting.
  if (enemy.isBoss && state.bossWarningTiles.length > 0) {
    const detEvents = applyBossCataclysmDetonation(state, enemy, rng);
    events.push(...detEvents);
  }

  // 2. Boss <40% HP summon check (max 2 times across the battle).
  if (
    enemy.isBoss &&
    enemy.alive &&
    enemy.hp < enemy.maxHp * COMBAT_RULES.bossSummonHpRatio &&
    state.bossSummonsUsed < COMBAT_RULES.bossSummonMaxUses
  ) {
    const spots = findSummonTilesNear(state.map, state.units, enemy.x, enemy.y, COMBAT_RULES.bossSummonCount);
    if (spots.length > 0) {
      state.bossSummonsUsed += 1;
      for (const spot of spots) {
        state.summonCounter += 1;
        const summon = createEnemyUnit('soldier', spot.x, spot.y, state.summonCounter, true);
        state.units.push(summon);
      }
      events.push({
        type: 'summon',
        x: enemy.x,
        y: enemy.y,
        text: `SUMMON ×${spots.length}`,
        color: '#f43f5e',
        log: `Ash Sovereign summoned ${spots.length} Cinder Soldiers (${state.bossSummonsUsed}/${COMBAT_RULES.bossSummonMaxUses})!`,
      });
    }
  }

  // 3. Boss telegraphs 3x3 AoE when off cooldown and players are nearby.
  if (enemy.isBoss && enemy.alive && enemy.skillCd === 0 && state.bossWarningTiles.length === 0) {
    const center = chooseBossCataclysmCenter(state, enemy);
    if (center) {
      state.bossWarningTiles = center.zone.filter((t) => inBounds(t.x, t.y));
      enemy.ap = 0;
      enemy.acted = true;
      enemy.done = true;
      events.push({
        type: 'warn',
        x: center.x,
        y: center.y,
        text: 'CATACLYSM!',
        color: '#fb923c',
        log: 'Ash Sovereign telegraphed a 3×3 Cinder Cataclysm! Move out before its next turn.',
      });
      return events;
    }
  }

  // 4. Standard AI: pick highest expected damage (x1.3 on Healer), else move toward player/shrine (up to 2 AP).
  const plan = evaluateBestAttackPlan(state, enemy);
  if (plan) {
    if (plan.moveX !== enemy.x || plan.moveY !== enemy.y) {
      enemy.x = plan.moveX;
      enemy.y = plan.moveY;
      enemy.ap = Math.max(0, enemy.ap - 1);
      events.push({ type: 'move', x: enemy.x, y: enemy.y, text: '', color: '#fca5a5', log: null });
    }
    if (enemy.ap > 0 && plan.target.alive) {
      const res = resolveCombatAction(state, enemy, plan.target.x, plan.target.y, 'attack', rng);
      if (res) events.push(...res.events);
      enemy.ap = 0;
      enemy.acted = true;
    }
    enemy.done = true;
    return events;
  }

  // No attack target in 1 move -> advance toward nearest player or contested Shrine (can spend both AP moving).
  const players = state.units.filter((u) => u.faction === 'player' && u.alive);
  if (players.length > 0) {
    const shrine = state.map.shrine;
    const playerOnShrine = players.some((p) => p.x === shrine.x && p.y === shrine.y);
    const goalTargets = playerOnShrine ? [shrine, ...players] : players;

    for (let stepNum = 0; stepNum < 2 && enemy.ap > 0; stepNum++) {
      const nextTile = findBestAdvanceTile(state.map, state.units, enemy, goalTargets);
      if (!nextTile || (nextTile.x === enemy.x && nextTile.y === enemy.y)) break;
      enemy.x = nextTile.x;
      enemy.y = nextTile.y;
      enemy.ap -= 1;
      events.push({ type: 'move', x: enemy.x, y: enemy.y, text: '', color: '#fca5a5', log: null });

      // If after first move an attack became available, execute it!
      const immediatePlan = evaluateBestAttackPlan(state, enemy);
      if (immediatePlan && immediatePlan.moveX === enemy.x && immediatePlan.moveY === enemy.y && enemy.ap > 0) {
        const res = resolveCombatAction(state, enemy, immediatePlan.target.x, immediatePlan.target.y, 'attack', rng);
        if (res) events.push(...res.events);
        enemy.ap = 0;
        enemy.acted = true;
        break;
      }
    }
  }

  enemy.ap = 0;
  enemy.done = true;
  return events;
}
