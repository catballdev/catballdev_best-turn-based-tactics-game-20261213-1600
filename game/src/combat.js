// Combat forecast calculation and deterministic resolution (guaranteed 1:1 parity).

import { COMBAT_RULES, SHRINE_CAPTURE_GOAL, SHRINE_HEAL_AMOUNT, TERRAIN } from './config.js';
import {
  computeAoE3x3,
  computeAround8,
  computeDiamondTiles,
  computeLineTiles,
  getUnitAt,
  manhattan,
} from './pathfind.js';
import { getEffectiveRange } from './units.js';

export function countAdjacentFaction(units, faction, tx, ty) {
  let count = 0;
  for (const u of units) {
    if (!u.alive || u.faction !== faction) continue;
    if (manhattan(u.x, u.y, tx, ty) === 1) count += 1;
  }
  return count;
}

export function computeSingleTargetForecast(state, attacker, defender, attackerPos = null, opts = {}) {
  const ax = attackerPos ? attackerPos.x : attacker.x;
  const ay = attackerPos ? attackerPos.y : attacker.y;
  const atkTerrainId = state.map.tiles[ay]?.[ax] ?? 'plains';
  const defTerrainId = state.map.tiles[defender.y]?.[defender.x] ?? 'plains';

  const atkTerrain = TERRAIN[atkTerrainId] ?? TERRAIN.plains;
  const defTerrain = TERRAIN[defTerrainId] ?? TERRAIN.plains;

  let hitChance = COMBAT_RULES.baseHit;
  const reasons = [`Base ${COMBAT_RULES.baseHit}%`];

  if (atkTerrain.hitBonus > 0) {
    hitChance += atkTerrain.hitBonus;
    reasons.push(`Highland +${atkTerrain.hitBonus}%`);
  }

  // Flank bonus: at least 2 allies of attacker adjacent to defender.
  // If simulating from a hypothetical move position, count allies adjacent to defender assuming attacker is at (ax, ay).
  let adjAllies = 0;
  for (const u of state.units) {
    if (!u.alive || u.faction !== attacker.faction) continue;
    const ux = u.id === attacker.id ? ax : u.x;
    const uy = u.id === attacker.id ? ay : u.y;
    if (manhattan(ux, uy, defender.x, defender.y) === 1) adjAllies += 1;
  }
  if (adjAllies >= COMBAT_RULES.flankMinAllies) {
    hitChance += COMBAT_RULES.flankHitBonus;
    reasons.push(`Flank +${COMBAT_RULES.flankHitBonus}%`);
  }

  if (defTerrain.dodgeBonus > 0) {
    hitChance -= defTerrain.dodgeBonus;
    reasons.push(`Forest -${defTerrain.dodgeBonus}%`);
  }

  if (opts.hitBonus) {
    hitChance += opts.hitBonus;
    reasons.push(`Skill +${opts.hitBonus}%`);
  }

  hitChance = Math.max(COMBAT_RULES.minHit, Math.min(COMBAT_RULES.maxHit, hitChance));

  const rawAtk = attacker.atk + (opts.atkBonus ?? 0) + (state.warCryRounds > 0 && attacker.faction === 'player' ? 2 : 0);
  const damage = Math.max(COMBAT_RULES.minDamage, rawAtk - defender.def);
  const critChance = Math.min(100, COMBAT_RULES.critChance + (attacker.critBonus ?? 0));
  const critDamage = Math.round(damage * COMBAT_RULES.critMultiplier);
  const isKill = defender.hp <= damage;
  const hitsToKill = Math.ceil(defender.hp / damage);

  // Counterattack check
  const dist = manhattan(ax, ay, defender.x, defender.y);
  const defRange = getEffectiveRange(defender, defTerrainId);
  const inCounterRange = dist >= defRange.minRange && dist <= defRange.maxRange;
  let canCounter = !opts.noCounter && !isKill && inCounterRange;
  let counterHitChance = 0;
  let counterDamage = 0;
  let counterReason = 'In range';

  if (opts.noCounter) {
    canCounter = false;
    counterReason = 'AoE / Skill';
  } else if (isKill) {
    canCounter = false;
    counterReason = 'Lethal';
  } else if (!inCounterRange) {
    canCounter = false;
    counterReason = dist < defRange.minRange ? `Blind spot (Rng ${defRange.minRange}–${defRange.maxRange})` : 'Out of range';
  } else {
    counterHitChance = COMBAT_RULES.baseHit;
    if (defTerrain.hitBonus > 0) counterHitChance += defTerrain.hitBonus;
    if (atkTerrain.dodgeBonus > 0) counterHitChance -= atkTerrain.dodgeBonus;
    counterHitChance = Math.max(COMBAT_RULES.minHit, Math.min(COMBAT_RULES.maxHit, counterHitChance));
    const defAtk = defender.atk + (state.warCryRounds > 0 && defender.faction === 'player' ? 2 : 0);
    counterDamage = Math.max(COMBAT_RULES.minDamage, defAtk - attacker.def);
  }

  const expectedDamage = (hitChance / 100) * damage * (1 + (critChance / 100) * (COMBAT_RULES.critMultiplier - 1));

  return {
    attackerId: attacker.id,
    defenderId: defender.id,
    attackerName: attacker.name,
    defenderName: defender.name,
    defenderHp: defender.hp,
    defenderMaxHp: defender.maxHp,
    hitChance,
    reasons,
    damage,
    critChance,
    critDamage,
    isKill,
    hitsToKill,
    canCounter,
    counterHitChance,
    counterDamage,
    counterReason,
    expectedDamage,
  };
}

export function getSkillAffectedTiles(state, attacker, targetX, targetY) {
  if (!attacker.skill) return [];
  const atkTerrainId = state.map.tiles[attacker.y]?.[attacker.x] ?? 'plains';
  const highBonus = atkTerrainId === 'highland' ? 1 : 0;

  switch (attacker.skill.pattern) {
    case 'around':
      return computeAround8(attacker.x, attacker.y);
    case 'line':
      return computeLineTiles(attacker.x, attacker.y, targetX, targetY, attacker.skill.maxRange + highBonus);
    case 'aoe3x3':
      return computeAoE3x3(targetX, targetY);
    case 'ally_aoe':
      return computeDiamondTiles(targetX, targetY, attacker.skill.maxRange);
    default:
      return [{ x: targetX, y: targetY }];
  }
}

export function computeActionForecast(state, attacker, targetX, targetY, mode, attackerPos = null) {
  if (mode === 'heal' || mode === 'item') {
    const ally = getUnitAt(state.units, targetX, targetY);
    if (!ally || ally.faction !== attacker.faction) return null;
    const amount = mode === 'item' ? state.itemHealAmount : attacker.heal;
    const afterHp = Math.min(ally.maxHp, ally.hp + amount);
    return {
      mode,
      label: mode === 'item' ? state.activeItemName : 'Heal',
      tiles: [{ x: targetX, y: targetY }],
      heals: [{ target: ally, amount, healed: afterHp - ally.hp, afterHp }],
      strikes: [],
      primary: null,
    };
  }

  if (mode === 'skill' && attacker.skill) {
    const tiles = getSkillAffectedTiles(state, attacker, targetX, targetY);
    if (attacker.skill.pattern === 'ally_aoe') {
      const heals = [];
      for (const t of tiles) {
        const ally = getUnitAt(state.units, t.x, t.y);
        if (ally && ally.faction === attacker.faction) {
          const amount = attacker.heal || 10;
          const afterHp = Math.min(ally.maxHp, ally.hp + amount);
          heals.push({ target: ally, amount, healed: afterHp - ally.hp, afterHp });
        }
      }
      if (heals.length === 0) return null;
      return {
        mode: 'skill',
        label: attacker.skill.name,
        tiles,
        heals,
        strikes: [],
        primary: null,
      };
    }

    const strikes = [];
    for (const t of tiles) {
      const enemy = getUnitAt(state.units, t.x, t.y);
      if (enemy && enemy.faction !== attacker.faction) {
        strikes.push(
          computeSingleTargetForecast(state, attacker, enemy, attackerPos, {
            noCounter: true,
            hitBonus: attacker.skill.pattern === 'around' ? 5 : 0,
          }),
        );
      }
    }
    return {
      mode: 'skill',
      label: attacker.skill.name,
      tiles,
      heals: [],
      strikes,
      primary: strikes[0] ?? null,
    };
  }

  const enemy = getUnitAt(state.units, targetX, targetY);
  if (!enemy || enemy.faction === attacker.faction) return null;
  const fc = computeSingleTargetForecast(state, attacker, enemy, attackerPos);
  return {
    mode: 'attack',
    label: 'Attack',
    tiles: [{ x: targetX, y: targetY }],
    heals: [],
    strikes: [fc],
    primary: fc,
  };
}

export function resolveCombatAction(state, attacker, targetX, targetY, mode, rng) {
  const forecast = computeActionForecast(state, attacker, targetX, targetY, mode);
  if (!forecast) return null;

  const events = [];

  if (forecast.heals.length > 0) {
    for (const h of forecast.heals) {
      h.target.hp = h.afterHp;
      events.push({
        type: 'heal',
        x: h.target.x,
        y: h.target.y,
        text: `+${h.healed} HP`,
        color: '#4ade80',
        log: `${attacker.name} healed ${h.target.name} for +${h.healed} HP (${h.target.hp}/${h.target.maxHp}).`,
      });
    }
    if (mode === 'skill') attacker.skillCd = COMBAT_RULES.skillCooldown;
    return { forecast, events, sound: 'heal' };
  }

  let anyHit = false;
  let anyCrit = false;

  for (const strike of forecast.strikes) {
    const defender = state.units.find((u) => u.id === strike.defenderId);
    if (!defender || !defender.alive) continue;

    const hitRoll = rng.next() * 100;
    const didHit = hitRoll < strike.hitChance;

    if (!didHit) {
      const defTerrain = TERRAIN[state.map.tiles[defender.y][defender.x]]?.name ?? 'Terrain';
      const missDetail = strike.reasons.filter((r) => r.includes('-')).join(', ') || defTerrain;
      events.push({
        type: 'miss',
        x: defender.x,
        y: defender.y,
        text: 'MISS',
        color: '#94a3b8',
        log: `${attacker.name} missed ${defender.name} (${strike.hitChance}% hit; ${missDetail}).`,
      });
      continue;
    }

    anyHit = true;
    const didCrit = rng.next() * 100 < strike.critChance;
    if (didCrit) anyCrit = true;
    const dealt = didCrit ? strike.critDamage : strike.damage;
    defender.hp = Math.max(0, defender.hp - dealt);

    if (defender.hp === 0) {
      defender.alive = false;
      attacker.kills += 1;
      if (defender.isBoss) state.bossWarningTiles = [];
    }

    events.push({
      type: didCrit ? 'crit' : 'hit',
      x: defender.x,
      y: defender.y,
      text: didCrit ? `CRIT -${dealt}` : `-${dealt}`,
      color: didCrit ? '#facc15' : '#f87171',
      log: `${attacker.name} ${didCrit ? 'CRIT ' : 'hit '}${defender.name} for ${dealt} dmg (${strike.hitChance}% hit)${defender.alive ? '' : ' — Defeated!'}.`,
    });

    // Counterattack only on basic attack when defender survives & canCounter
    if (defender.alive && strike.canCounter) {
      const counterHit = rng.next() * 100 < strike.counterHitChance;
      if (counterHit) {
        const counterCrit = rng.next() * 100 < COMBAT_RULES.critChance;
        const cDmg = counterCrit ? Math.round(strike.counterDamage * COMBAT_RULES.critMultiplier) : strike.counterDamage;
        attacker.hp = Math.max(0, attacker.hp - cDmg);
        if (attacker.hp === 0) {
          attacker.alive = false;
          defender.kills += 1;
        }
        events.push({
          type: 'counter',
          x: attacker.x,
          y: attacker.y,
          text: counterCrit ? `CRIT -${cDmg}` : `-${cDmg}`,
          color: '#fb923c',
          log: `${defender.name} countered ${attacker.name} for ${cDmg} dmg (${strike.counterHitChance}% hit)${attacker.alive ? '' : ' — Fallen!'}.`,
        });
      } else {
        events.push({
          type: 'miss',
          x: attacker.x,
          y: attacker.y,
          text: 'COUNTER MISS',
          color: '#94a3b8',
          log: `${defender.name}'s counterattack missed ${attacker.name} (${strike.counterHitChance}% hit).`,
        });
      }
    }
  }

  if (mode === 'skill') {
    attacker.skillCd = COMBAT_RULES.skillCooldown;
  }

  const sound = mode === 'skill' ? 'skill' : anyCrit ? 'crit' : anyHit ? 'hit' : 'miss';
  return { forecast, events, sound };
}

export function applyBossCataclysmDetonation(state, boss, rng) {
  if (!state.bossWarningTiles || state.bossWarningTiles.length === 0) return [];
  const events = [];
  for (const tile of state.bossWarningTiles) {
    const target = getUnitAt(state.units, tile.x, tile.y);
    if (target && target.faction === 'player') {
      const didHit = rng.next() * 100 < COMBAT_RULES.bossAoeHit;
      if (didHit) {
        const dmg = Math.max(1, COMBAT_RULES.bossAoeDamage - target.def);
        target.hp = Math.max(0, target.hp - dmg);
        if (target.hp === 0) {
          target.alive = false;
          boss.kills += 1;
        }
        events.push({
          type: 'hit',
          x: target.x,
          y: target.y,
          text: `-${dmg}`,
          color: '#f43f5e',
          log: `Ash Sovereign's Cataclysm blasted ${target.name} for ${dmg} dmg!`,
        });
      } else {
        events.push({
          type: 'miss',
          x: target.x,
          y: target.y,
          text: 'DODGED',
          color: '#94a3b8',
          log: `${target.name} dodged Ash Sovereign's Cataclysm!`,
        });
      }
    }
  }
  state.bossWarningTiles = [];
  boss.skillCd = COMBAT_RULES.skillCooldown;
  return events;
}

export function applyShrineEndOfRound(state) {
  const shrine = state.map.shrine;
  const occupant = getUnitAt(state.units, shrine.x, shrine.y);
  const events = [];
  if (occupant && occupant.faction === 'player') {
    const before = occupant.hp;
    occupant.hp = Math.min(occupant.maxHp, occupant.hp + SHRINE_HEAL_AMOUNT);
    const healed = occupant.hp - before;
    state.shrineProgress = Math.min(SHRINE_CAPTURE_GOAL, state.shrineProgress + 1);
    events.push({
      type: 'heal',
      x: shrine.x,
      y: shrine.y,
      text: healed > 0 ? `+${healed} SHRINE` : `SHRINE ${state.shrineProgress}/${SHRINE_CAPTURE_GOAL}`,
      color: '#fbbf24',
      log: `Shrine blessed ${occupant.name}${healed > 0 ? ` (+${healed} HP)` : ''} — Capture ${state.shrineProgress}/${SHRINE_CAPTURE_GOAL}.`,
    });
  }
  return events;
}
