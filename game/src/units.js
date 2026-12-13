// Unit creation, upgrade persistence, effective range calculation, and initiative ordering.

import { ENEMY_TEMPLATES, PLAYER_TEMPLATES, SQUAD_ORDER } from './config.js';

export function createPlayerRoster() {
  return SQUAD_ORDER.map((classId, idx) => {
    const tpl = PLAYER_TEMPLATES[classId];
    return {
      id: `p_${classId}`,
      orderIdx: idx,
      faction: 'player',
      classId: tpl.classId,
      name: tpl.name,
      title: tpl.title,
      short: tpl.short,
      maxHp: tpl.maxHp,
      hp: tpl.maxHp,
      move: tpl.move,
      atk: tpl.atk,
      def: tpl.def,
      minRange: tpl.minRange,
      maxRange: tpl.maxRange,
      speed: tpl.speed,
      heal: tpl.heal,
      critBonus: 0,
      skill: { ...tpl.skill },
      skillCd: 0,
      maxAp: 2,
      ap: 2,
      acted: false,
      done: false,
      alive: true,
      x: 0,
      y: idx,
      kills: 0,
      color: tpl.color,
      accent: tpl.accent,
      isBoss: false,
    };
  });
}

export function createEnemyUnit(classId, x, y, index, isSummoned = false) {
  const tpl = ENEMY_TEMPLATES[classId];
  return {
    id: isSummoned ? `e_sum_${index}` : `e_${classId}_${index}`,
    orderIdx: 100 + index,
    faction: 'enemy',
    classId: tpl.classId,
    name: isSummoned ? `${tpl.name} (Summon)` : tpl.name,
    title: tpl.title,
    short: tpl.short,
    maxHp: tpl.maxHp,
    hp: tpl.maxHp,
    move: tpl.move,
    atk: tpl.atk,
    def: tpl.def,
    minRange: tpl.minRange,
    maxRange: tpl.maxRange,
    speed: tpl.speed,
    heal: 0,
    critBonus: 0,
    skill: tpl.skill ? { ...tpl.skill } : null,
    skillCd: 0,
    maxAp: 2,
    ap: 2,
    acted: false,
    done: isSummoned,
    alive: true,
    x,
    y,
    kills: 0,
    color: tpl.color,
    accent: tpl.accent,
    isBoss: Boolean(tpl.isBoss),
    intent: null,
  };
}

export function resetSquadForStage(roster, spawns) {
  return roster.map((unit, idx) => {
    const pos = spawns[idx] ?? { x: 0, y: idx };
    return {
      ...unit,
      hp: unit.maxHp,
      alive: true,
      x: pos.x,
      y: pos.y,
      ap: unit.maxAp,
      acted: false,
      done: false,
      skillCd: 0,
    };
  });
}

export function resetUnitTurn(unit) {
  unit.ap = unit.maxAp;
  unit.acted = false;
  unit.done = false;
  if (unit.skillCd > 0) {
    unit.skillCd = Math.max(0, unit.skillCd - 1);
  }
}

export function getEffectiveRange(unit, terrainId) {
  const highBonus = terrainId === 'highland' && unit.maxRange >= 2 ? 1 : 0;
  return {
    minRange: unit.minRange,
    maxRange: unit.maxRange + highBonus,
  };
}

export function sortTurnOrder(units) {
  return units
    .filter((u) => u.alive)
    .slice()
    .sort((a, b) => {
      if (b.speed !== a.speed) return b.speed - a.speed;
      if (a.faction !== b.faction) return a.faction === 'player' ? -1 : 1;
      return a.orderIdx - b.orderIdx;
    });
}
