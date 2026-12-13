// Weighted BFS movement, path reconstruction, range envelopes, and AoE shapes.

import { GRID, TERRAIN } from './config.js';
import { getEffectiveRange } from './units.js';

export function keyOf(x, y) {
  return `${x},${y}`;
}

export function inBounds(x, y) {
  return x >= 0 && y >= 0 && x < GRID.cols && y < GRID.rows;
}

export function manhattan(ax, ay, bx, by) {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

export function chebyshev(ax, ay, bx, by) {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

const DIRS = [
  { dx: 1, dy: 0 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: 0, dy: -1 },
];

export function getUnitAt(units, x, y, ignoreUnitId = null) {
  return units.find((u) => u.alive && u.id !== ignoreUnitId && u.x === x && u.y === y) ?? null;
}

/**
 * Weighted BFS (Dijkstra) for terrain movement costs:
 * Plains=1, Forest=2, Highland=1, Shrine=1, Water=impassable.
 * Allies can be traversed; enemies block traversal; ending on any occupied tile is disallowed.
 */
export function computeReachable(map, units, unit, maxMoveOverride = null) {
  const budget = maxMoveOverride ?? unit.move;
  const startKey = keyOf(unit.x, unit.y);
  const bestCost = new Map();
  const nodes = new Map();
  const queue = [{ x: unit.x, y: unit.y, cost: 0, parentKey: null }];
  bestCost.set(startKey, 0);
  nodes.set(startKey, { x: unit.x, y: unit.y, cost: 0, parentKey: null, endable: false });

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    const curKey = keyOf(cur.x, cur.y);
    if (cur.cost > (bestCost.get(curKey) ?? Infinity)) continue;

    for (const dir of DIRS) {
      const nx = cur.x + dir.dx;
      const ny = cur.y + dir.dy;
      if (!inBounds(nx, ny)) continue;

      const terrainId = map.tiles[ny][nx];
      const terrain = TERRAIN[terrainId] ?? TERRAIN.plains;
      if (!terrain.passable) continue;

      const occupant = getUnitAt(units, nx, ny, unit.id);
      if (occupant && occupant.faction !== unit.faction) continue;

      const nextCost = cur.cost + terrain.moveCost;
      if (nextCost > budget) continue;

      const nKey = keyOf(nx, ny);
      if (nextCost < (bestCost.get(nKey) ?? Infinity)) {
        bestCost.set(nKey, nextCost);
        const endable = occupant === null;
        nodes.set(nKey, { x: nx, y: ny, cost: nextCost, parentKey: curKey, endable });
        queue.push({ x: nx, y: ny, cost: nextCost, parentKey: curKey });
      }
    }
  }

  return nodes;
}

export function reconstructPath(reachable, targetX, targetY) {
  const targetKey = keyOf(targetX, targetY);
  const node = reachable.get(targetKey);
  if (!node) return [];
  const path = [];
  let cur = node;
  while (cur) {
    path.push({ x: cur.x, y: cur.y, cost: cur.cost });
    cur = cur.parentKey ? reachable.get(cur.parentKey) : null;
  }
  path.reverse();
  return path;
}

/**
 * Full-map weighted BFS toward any goal tile (used by AI when no target is in immediate attack range).
 */
export function findBestAdvanceTile(map, units, unit, goalTiles) {
  const reachable = computeReachable(map, units, unit);
  const startKey = keyOf(unit.x, unit.y);
  const distToGoals = new Map();
  const pq = [{ x: unit.x, y: unit.y, cost: 0, parentKey: null }];
  const parentMap = new Map();
  distToGoals.set(startKey, 0);

  let foundGoalKey = null;
  const goalSet = new Set(goalTiles.map((g) => keyOf(g.x, g.y)));

  while (pq.length > 0) {
    pq.sort((a, b) => a.cost - b.cost);
    const cur = pq.shift();
    const cKey = keyOf(cur.x, cur.y);
    if (cur.cost > (distToGoals.get(cKey) ?? Infinity)) continue;

    if (goalSet.has(cKey) && cKey !== startKey) {
      foundGoalKey = cKey;
      break;
    }

    for (const dir of DIRS) {
      const nx = cur.x + dir.dx;
      const ny = cur.y + dir.dy;
      if (!inBounds(nx, ny)) continue;
      const terrain = TERRAIN[map.tiles[ny][nx]] ?? TERRAIN.plains;
      if (!terrain.passable) continue;
      const occupant = getUnitAt(units, nx, ny, unit.id);
      const nKey = keyOf(nx, ny);
      if (occupant && occupant.faction !== unit.faction && !goalSet.has(nKey)) continue;

      const nextCost = cur.cost + terrain.moveCost;
      if (nextCost < (distToGoals.get(nKey) ?? Infinity)) {
        distToGoals.set(nKey, nextCost);
        parentMap.set(nKey, { x: nx, y: ny, parentKey: cKey });
        pq.push({ x: nx, y: ny, cost: nextCost, parentKey: cKey });
      }
    }
  }

  if (foundGoalKey) {
    const fullPath = [];
    let traceKey = foundGoalKey;
    while (traceKey && traceKey !== startKey) {
      const entry = parentMap.get(traceKey);
      if (!entry) break;
      fullPath.push({ x: entry.x, y: entry.y });
      traceKey = entry.parentKey;
    }
    fullPath.reverse();
    for (let i = fullPath.length - 1; i >= 0; i--) {
      const step = fullPath[i];
      const node = reachable.get(keyOf(step.x, step.y));
      if (node && node.endable) {
        return { x: step.x, y: step.y, cost: node.cost };
      }
    }
  }

  // Fallback: pick reachable endable tile minimizing Manhattan distance to nearest goal.
  let best = null;
  let bestScore = Infinity;
  for (const node of reachable.values()) {
    if (!node.endable) continue;
    let minD = Infinity;
    for (const g of goalTiles) {
      minD = Math.min(minD, manhattan(node.x, node.y, g.x, g.y));
    }
    if (minD < bestScore) {
      bestScore = minD;
      best = { x: node.x, y: node.y, cost: node.cost };
    }
  }
  return best;
}

export function computeAttackTiles(map, unit, fromX = unit.x, fromY = unit.y, mode = 'attack') {
  const terrainId = map.tiles[fromY]?.[fromX] ?? 'plains';
  let minR;
  let maxR;

  if (mode === 'skill' && unit.skill) {
    if (unit.skill.pattern === 'around') {
      return computeAround8(fromX, fromY);
    }
    if (unit.skill.pattern === 'line') {
      const highBonus = terrainId === 'highland' ? 1 : 0;
      const len = unit.skill.maxRange + highBonus;
      const tiles = [];
      for (const dir of DIRS) {
        for (let step = 1; step <= len; step++) {
          const tx = fromX + dir.dx * step;
          const ty = fromY + dir.dy * step;
          if (inBounds(tx, ty)) tiles.push({ x: tx, y: ty });
        }
      }
      return tiles;
    }
    if (unit.skill.pattern === 'aoe3x3') {
      const highBonus = terrainId === 'highland' ? 1 : 0;
      minR = unit.skill.minRange;
      maxR = unit.skill.maxRange + highBonus;
    } else if (unit.skill.pattern === 'ally_aoe') {
      minR = unit.skill.minRange;
      maxR = unit.skill.maxRange;
    } else {
      minR = 1;
      maxR = 1;
    }
  } else if (mode === 'heal' || mode === 'item') {
    minR = 0;
    maxR = mode === 'item' ? 1 : 2;
  } else {
    const rng = getEffectiveRange(unit, terrainId);
    minR = rng.minRange;
    maxR = rng.maxRange;
  }

  const out = [];
  for (let y = 0; y < GRID.rows; y++) {
    for (let x = 0; x < GRID.cols; x++) {
      const d = manhattan(fromX, fromY, x, y);
      if (d >= minR && d <= maxR) out.push({ x, y });
    }
  }
  return out;
}

export function computeBlindSpotTiles(map, unit, fromX = unit.x, fromY = unit.y) {
  const terrainId = map.tiles[fromY]?.[fromX] ?? 'plains';
  const rng = getEffectiveRange(unit, terrainId);
  if (rng.minRange <= 1) return [];
  const out = [];
  for (let y = 0; y < GRID.rows; y++) {
    for (let x = 0; x < GRID.cols; x++) {
      const d = manhattan(fromX, fromY, x, y);
      if (d >= 1 && d < rng.minRange) out.push({ x, y });
    }
  }
  return out;
}

export function computeAround8(cx, cy) {
  const out = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = cx + dx;
      const ny = cy + dy;
      if (inBounds(nx, ny)) out.push({ x: nx, y: ny });
    }
  }
  return out;
}

export function computeAoE3x3(cx, cy) {
  const out = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (inBounds(nx, ny)) out.push({ x: nx, y: ny });
    }
  }
  return out;
}

export function computeDiamondTiles(cx, cy, radius) {
  const out = [];
  for (let y = 0; y < GRID.rows; y++) {
    for (let x = 0; x < GRID.cols; x++) {
      if (manhattan(cx, cy, x, y) <= radius) out.push({ x, y });
    }
  }
  return out;
}

export function computeLineTiles(ox, oy, tx, ty, maxLen) {
  const dx = Math.sign(tx - ox);
  const dy = Math.sign(ty - oy);
  if ((dx !== 0 && dy !== 0) || (dx === 0 && dy === 0)) return [];
  const out = [];
  for (let step = 1; step <= maxLen; step++) {
    const nx = ox + dx * step;
    const ny = oy + dy * step;
    if (!inBounds(nx, ny)) break;
    out.push({ x: nx, y: ny });
  }
  return out;
}
