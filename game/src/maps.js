// Three handcrafted 10x8 tactical campaign maps and stage end-condition evaluation.

import { GRID, MAX_ROUNDS, SHRINE_CAPTURE_GOAL, TERRAIN } from './config.js';
import { createEnemyUnit } from './units.js';

const CHAR_TO_TERRAIN = {
  '.': 'plains',
  'F': 'forest',
  'H': 'highland',
  '~': 'water',
  'S': 'shrine',
};

const STAGE_DEFS = [
  {
    id: 'estuary_ambush',
    stageNumber: 1,
    name: 'Estuary Ambush',
    subtitle: 'Cross the river fords and rout the vanguard',
    objectiveText: 'Defeat all enemies',
    layout: [
      '..H..~....',
      '.F...~F.H.',
      '..H....F..',
      '.F..~..S..',
      '....~F..H.',
      '.H........',
      '....~F.F..',
      '..F..~..H.',
    ],
    playerSpawns: [
      { x: 2, y: 2 },
      { x: 1, y: 1 },
      { x: 1, y: 4 },
      { x: 1, y: 3 },
    ],
    enemies: [
      { classId: 'soldier', x: 5, y: 2 },
      { classId: 'soldier', x: 5, y: 5 },
      { classId: 'soldier', x: 6, y: 3 },
      { classId: 'soldier', x: 7, y: 4 },
      { classId: 'cinder_archer', x: 8, y: 1 },
      { classId: 'cinder_archer', x: 8, y: 6 },
    ],
  },
  {
    id: 'forest_shrine',
    stageNumber: 2,
    name: 'Forest Shrine',
    subtitle: 'Seize the ancient woodland altar or clear all foes',
    objectiveText: 'Capture Shrine or Defeat all enemies',
    layout: [
      '..F...H..~',
      '.F.H.F...~',
      '..F.F..F..',
      '.H...S..F.',
      '..F.F.H...',
      '.~..F...F.',
      '.~..H.F...',
      '....F....H',
    ],
    playerSpawns: [
      { x: 1, y: 3 },
      { x: 0, y: 2 },
      { x: 0, y: 4 },
      { x: 1, y: 2 },
    ],
    enemies: [
      { classId: 'soldier', x: 4, y: 2 },
      { classId: 'soldier', x: 5, y: 4 },
      { classId: 'soldier', x: 6, y: 2 },
      { classId: 'knight', x: 6, y: 3 },
      { classId: 'knight', x: 7, y: 5 },
      { classId: 'cinder_archer', x: 8, y: 1 },
      { classId: 'cinder_archer', x: 8, y: 6 },
    ],
  },
  {
    id: 'ashen_throne',
    stageNumber: 3,
    name: 'Ashen Throne',
    subtitle: 'Shatter the Ash Sovereign before the eighth bell',
    objectiveText: 'Defeat the Ash Sovereign & Cohort',
    layout: [
      '..H.~....~',
      '.F....H..~',
      '..F..F.H..',
      '.H..F...S.',
      '....F..H..',
      '.F....F...',
      '..H.~..F..',
      '....~....H',
    ],
    playerSpawns: [
      { x: 2, y: 3 },
      { x: 1, y: 1 },
      { x: 1, y: 5 },
      { x: 0, y: 3 },
    ],
    enemies: [
      { classId: 'boss', x: 7, y: 3 },
      { classId: 'knight', x: 6, y: 2 },
      { classId: 'knight', x: 6, y: 4 },
      { classId: 'soldier', x: 5, y: 3 },
      { classId: 'cinder_archer', x: 8, y: 1 },
    ],
  },
];

export function getStageCount() {
  return STAGE_DEFS.length;
}

export function loadStageMap(stageIndex) {
  const def = STAGE_DEFS[stageIndex] ?? STAGE_DEFS[0];
  const tiles = [];
  let shrine = { x: 7, y: 3 };

  for (let y = 0; y < GRID.rows; y++) {
    const rowStr = def.layout[y];
    const row = [];
    for (let x = 0; x < GRID.cols; x++) {
      const ch = rowStr[x] ?? '.';
      const terrainId = CHAR_TO_TERRAIN[ch] ?? 'plains';
      row.push(terrainId);
      if (terrainId === 'shrine') shrine = { x, y };
    }
    tiles.push(row);
  }

  return {
    id: def.id,
    stageNumber: def.stageNumber,
    name: def.name,
    subtitle: def.subtitle,
    objectiveText: def.objectiveText,
    cols: GRID.cols,
    rows: GRID.rows,
    tiles,
    shrine,
    playerSpawns: def.playerSpawns.map((p) => ({ ...p })),
  };
}

export function spawnStageEnemies(stageIndex) {
  const def = STAGE_DEFS[stageIndex] ?? STAGE_DEFS[0];
  return def.enemies.map((spec, idx) => createEnemyUnit(spec.classId, spec.x, spec.y, idx, false));
}

export function getTerrainAt(map, x, y) {
  if (x < 0 || y < 0 || x >= map.cols || y >= map.rows) return TERRAIN.water;
  const id = map.tiles[y][x];
  return TERRAIN[id] ?? TERRAIN.plains;
}

export function evaluateBattleOutcome(state) {
  const alivePlayers = state.units.filter((u) => u.faction === 'player' && u.alive);
  const aliveEnemies = state.units.filter((u) => u.faction === 'enemy' && u.alive);

  if (aliveEnemies.length === 0) {
    return {
      status: 'victory',
      reasonCode: 'rout',
      reasonLabel: 'All Cinder forces defeated',
    };
  }
  if (state.shrineProgress >= SHRINE_CAPTURE_GOAL) {
    return {
      status: 'victory',
      reasonCode: 'shrine',
      reasonLabel: `Shrine captured (${SHRINE_CAPTURE_GOAL}/${SHRINE_CAPTURE_GOAL} rounds held)`,
    };
  }
  if (alivePlayers.length === 0) {
    return {
      status: 'defeat',
      reasonCode: 'wiped',
      reasonLabel: 'Squad eliminated in battle',
    };
  }
  if (state.round > MAX_ROUNDS) {
    return {
      status: 'defeat',
      reasonCode: 'timeout',
      reasonLabel: `Round limit (${MAX_ROUNDS} rounds) expired`,
    };
  }
  return null;
}
