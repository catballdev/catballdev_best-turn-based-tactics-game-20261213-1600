// Procedural 2D Canvas renderer for Cinder Banner's 10x8 tactical battlefield.

import { GRID, SHRINE_CAPTURE_GOAL, TERRAIN } from './config.js';
import { getUnitAt, keyOf, reconstructPath } from './pathfind.js';

const PAD = 24;
const TILE = GRID.tileSize; // 64
export const CANVAS_WIDTH = GRID.cols * TILE + PAD * 2; // 688
export const CANVAS_HEIGHT = GRID.rows * TILE + PAD * 2; // 560

export function pixelToGrid(canvas, clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = CANVAS_WIDTH / rect.width;
  const scaleY = CANVAS_HEIGHT / rect.height;
  const x = (clientX - rect.left) * scaleX - PAD;
  const y = (clientY - rect.top) * scaleY - PAD;
  const gx = Math.floor(x / TILE);
  const gy = Math.floor(y / TILE);
  if (gx < 0 || gy < 0 || gx >= GRID.cols || gy >= GRID.rows) return null;
  return { x: gx, y: gy };
}

function tileCenter(gx, gy) {
  return {
    cx: PAD + gx * TILE + TILE / 2,
    cy: PAD + gy * TILE + TILE / 2,
  };
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawTerrainTile(ctx, map, gx, gy, shrineProgress, occupant) {
  const px = PAD + gx * TILE;
  const py = PAD + gy * TILE;
  const id = map.tiles[gy][gx];
  const hash = ((gx * 73856093) ^ (gy * 19349663)) >>> 0;
  const showTopTag = !occupant || (occupant.faction === 'player' && !occupant.done);

  if (id === 'plains') {
    ctx.fillStyle = (gx + gy) % 2 === 0 ? '#313f2b' : '#2c3927';
    ctx.fillRect(px, py, TILE, TILE);
    // Subtle procedural grass blades
    ctx.strokeStyle = 'rgba(134, 239, 172, 0.14)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 3; i++) {
      const bx = px + 14 + ((hash >> (i * 5)) % 36);
      const by = py + 18 + ((hash >> (i * 3 + 2)) % 30);
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - 2, by - 6);
      ctx.moveTo(bx + 3, by);
      ctx.lineTo(bx + 5, by - 5);
      ctx.stroke();
    }
  } else if (id === 'forest') {
    ctx.fillStyle = '#1b3526';
    ctx.fillRect(px, py, TILE, TILE);
    // Stylized tree silhouettes
    const trees = [
      { ox: 20, oy: 26, r: 10 },
      { ox: 42, oy: 24, r: 9 },
      { ox: 31, oy: 39, r: 11 },
    ];
    for (const tr of trees) {
      ctx.fillStyle = 'rgba(10, 22, 16, 0.45)';
      ctx.beginPath();
      ctx.arc(px + tr.ox, py + tr.oy + 4, tr.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#255337';
      ctx.beginPath();
      ctx.arc(px + tr.ox, py + tr.oy, tr.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#34744d';
      ctx.beginPath();
      ctx.arc(px + tr.ox - 2, py + tr.oy - 2, tr.r * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
    // Cover shield badge in corner (hidden when enemy intent occupies top edge)
    if (showTopTag) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      drawRoundedRect(ctx, px + TILE - 25, py + 3, 22, 13, 3);
      ctx.fill();
      ctx.fillStyle = '#86efac';
      ctx.font = 'bold 9px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('20%', px + TILE - 14, py + 9.5);
    }
  } else if (id === 'highland') {
    ctx.fillStyle = '#4c4338';
    ctx.fillRect(px, py, TILE, TILE);
    // Raised plateau bevel
    ctx.fillStyle = '#625647';
    drawRoundedRect(ctx, px + 4, py + 4, TILE - 8, TILE - 8, 5);
    ctx.fill();
    ctx.strokeStyle = '#8b7b66';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px + 6, py + TILE - 6);
    ctx.lineTo(px + 6, py + 6);
    ctx.lineTo(px + TILE - 6, py + 6);
    ctx.stroke();
    ctx.strokeStyle = '#2b241d';
    ctx.beginPath();
    ctx.moveTo(px + TILE - 6, py + 6);
    ctx.lineTo(px + TILE - 6, py + TILE - 6);
    ctx.lineTo(px + 6, py + TILE - 6);
    ctx.stroke();
    // Elevation chevron +1 RNG
    if (showTopTag) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      drawRoundedRect(ctx, px + TILE - 25, py + 3, 22, 13, 3);
      ctx.fill();
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 9px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('▲+1', px + TILE - 14, py + 9.5);
    }
  } else if (id === 'water') {
    ctx.fillStyle = '#14334f';
    ctx.fillRect(px, py, TILE, TILE);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1.6;
    for (let row = 0; row < 3; row++) {
      const wy = py + 16 + row * 16;
      ctx.beginPath();
      ctx.moveTo(px + 10, wy);
      ctx.quadraticCurveTo(px + 22, wy - 4, px + 32, wy);
      ctx.quadraticCurveTo(px + 42, wy + 4, px + 54, wy);
      ctx.stroke();
    }
  } else if (id === 'shrine') {
    ctx.fillStyle = '#363128';
    ctx.fillRect(px, py, TILE, TILE);
    const { cx, cy } = tileCenter(gx, gy);
    // Glowing golden shrine dais
    ctx.fillStyle = 'rgba(245, 158, 11, 0.18)';
    ctx.beginPath();
    ctx.arc(cx, cy, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.stroke();
    // Progress arc
    if (shrineProgress > 0) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(
        cx,
        cy,
        22,
        -Math.PI / 2,
        -Math.PI / 2 + (Math.PI * 2 * shrineProgress) / SHRINE_CAPTURE_GOAL,
      );
      ctx.stroke();
    }
    if (!occupant) {
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SHRINE', cx, py + 11);
    }
  }

  // Crisp grid border
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.68)';
  ctx.lineWidth = 1;
  ctx.strokeRect(px, py, TILE, TILE);
}

function drawUnitSilhouette(ctx, unit, cx, cy) {
  ctx.save();
  ctx.translate(cx, cy);

  // Base faction disc
  const isPlayer = unit.faction === 'player';
  ctx.fillStyle = isPlayer ? 'rgba(30, 58, 138, 0.86)' : 'rgba(127, 29, 29, 0.88)';
  ctx.beginPath();
  ctx.arc(0, 4, unit.isBoss ? 22 : 17, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = isPlayer ? '#93c5fd' : unit.isBoss ? '#fbbf24' : '#fca5a5';
  ctx.lineWidth = unit.isBoss ? 2.5 : 1.8;
  ctx.beginPath();
  ctx.arc(0, 4, unit.isBoss ? 22 : 17, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = unit.color;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.6;

  if (unit.classId === 'swordsman') {
    // Shield + Sword
    ctx.fillStyle = '#60a5fa';
    ctx.beginPath();
    ctx.moveTo(-11, -3);
    ctx.lineTo(-2, -3);
    ctx.lineTo(-2, 7);
    ctx.lineTo(-6.5, 12);
    ctx.lineTo(-11, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Helm
    ctx.fillStyle = '#dbeafe';
    ctx.beginPath();
    ctx.arc(1, -6, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Blade
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(5, 8);
    ctx.lineTo(13, -12);
    ctx.stroke();
  } else if (unit.classId === 'archer' || unit.classId === 'cinder_archer') {
    // Hooded head
    ctx.fillStyle = isPlayer ? '#34d399' : '#fb923c';
    ctx.beginPath();
    ctx.moveTo(-6, 0);
    ctx.lineTo(0, -13);
    ctx.lineTo(6, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Bow arc
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(4, 1, 11, -Math.PI * 0.48, Math.PI * 0.48);
    ctx.stroke();
    // Bowstring + arrow
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(5, -9);
    ctx.lineTo(5, 11);
    ctx.moveTo(1, 1);
    ctx.lineTo(15, 1);
    ctx.stroke();
  } else if (unit.classId === 'mage') {
    // Wizard hat & robe
    ctx.fillStyle = '#c084fc';
    ctx.beginPath();
    ctx.moveTo(-8, 10);
    ctx.lineTo(-2, -3);
    ctx.lineTo(6, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-8, -3);
    ctx.lineTo(0, -15);
    ctx.lineTo(6, -3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Arcane staff + orb
    ctx.strokeStyle = '#e9d5ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(10, 11);
    ctx.lineTo(10, -10);
    ctx.stroke();
    ctx.fillStyle = '#f472b6';
    ctx.beginPath();
    ctx.arc(10, -11, 4, 0, Math.PI * 2);
    ctx.fill();
  } else if (unit.classId === 'healer') {
    // Cloak & sun halo
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(0, -6, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.moveTo(-8, 10);
    ctx.lineTo(0, -2);
    ctx.lineTo(8, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Cross emblem on staff
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(10, 10);
    ctx.lineTo(10, -11);
    ctx.moveTo(6, -7);
    ctx.lineTo(14, -7);
    ctx.stroke();
  } else if (unit.classId === 'knight') {
    // Heavy plumed knight + halberd
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(-7, -3, 14, 13);
    ctx.strokeRect(-7, -3, 14, 13);
    ctx.fillStyle = '#fecaca';
    ctx.beginPath();
    ctx.arc(0, -7, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(10, 11);
    ctx.lineTo(10, -14);
    ctx.lineTo(15, -9);
    ctx.stroke();
  } else if (unit.classId === 'boss') {
    // Horned Ash Sovereign with glowing greatsword & crown
    ctx.fillStyle = '#9f1239';
    ctx.beginPath();
    ctx.moveTo(-14, 12);
    ctx.lineTo(-9, -6);
    ctx.lineTo(9, -6);
    ctx.lineTo(14, 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Crown horns
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(-8, -7);
    ctx.lineTo(-12, -18);
    ctx.lineTo(-3, -11);
    ctx.lineTo(0, -18);
    ctx.lineTo(3, -11);
    ctx.lineTo(12, -18);
    ctx.lineTo(8, -7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Blazing greatsword
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(13, 11);
    ctx.lineTo(18, -16);
    ctx.stroke();
  } else {
    // Cinder Soldier: helmet + spear
    ctx.fillStyle = '#f87171';
    ctx.beginPath();
    ctx.arc(0, -5, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#991b1b';
    ctx.fillRect(-6, 1, 12, 10);
    ctx.strokeRect(-6, 1, 12, 10);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(9, 11);
    ctx.lineTo(12, -13);
    ctx.stroke();
  }

  ctx.restore();
}

export function renderBattlefield(canvas, state, activeUnit) {
  if (!canvas || !state.map) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== CANVAS_WIDTH * dpr || canvas.height !== CANVAS_HEIGHT * dpr) {
    canvas.width = CANVAS_WIDTH * dpr;
    canvas.height = CANVAS_HEIGHT * dpr;
  }

  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.scale(dpr, dpr);

  // Board backdrop
  ctx.fillStyle = '#0b111b';
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  // Coordinate headers (centered in margin)
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let gx = 0; gx < GRID.cols; gx++) {
    ctx.fillText(String.fromCharCode(65 + gx), PAD + gx * TILE + TILE / 2, PAD / 2);
    ctx.fillText(String.fromCharCode(65 + gx), PAD + gx * TILE + TILE / 2, CANVAS_HEIGHT - PAD / 2);
  }
  for (let gy = 0; gy < GRID.rows; gy++) {
    ctx.fillText(String(gy + 1), PAD / 2, PAD + gy * TILE + TILE / 2);
    ctx.fillText(String(gy + 1), CANVAS_WIDTH - PAD / 2, PAD + gy * TILE + TILE / 2);
  }

  // 1. Draw all 10x8 terrain tiles
  for (let gy = 0; gy < GRID.rows; gy++) {
    for (let gx = 0; gx < GRID.cols; gx++) {
      const occ = getUnitAt(state.units, gx, gy);
      drawTerrainTile(ctx, state.map, gx, gy, state.shrineProgress, occ);
    }
  }

  // 2. Blue movement range overlay (BFS)
  if (state.reachable && state.reachable.size > 0 && activeUnit?.faction === 'player') {
    for (const node of state.reachable.values()) {
      if (node.x === activeUnit.x && node.y === activeUnit.y) continue;
      if (!node.endable) continue;
      const px = PAD + node.x * TILE;
      const py = PAD + node.y * TILE;
      ctx.fillStyle = 'rgba(37, 99, 235, 0.28)';
      ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
      ctx.strokeStyle = 'rgba(96, 165, 250, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(px + 2.5, py + 2.5, TILE - 5, TILE - 5);
    }
  }

  // 3. Archer blind spot overlay (distance 1 when minRange > 1)
  if (state.blindSpotTiles && state.blindSpotTiles.length > 0) {
    for (const t of state.blindSpotTiles) {
      const px = PAD + t.x * TILE;
      const py = PAD + t.y * TILE;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(px + 10, py + 10);
      ctx.lineTo(px + TILE - 10, py + TILE - 10);
      ctx.moveTo(px + TILE - 10, py + 10);
      ctx.lineTo(px + 10, py + TILE - 10);
      ctx.stroke();
    }
  }

  // 4. Red attack / heal range overlay (simultaneous with blue move range!)
  if (state.attackTiles && state.attackTiles.length > 0 && activeUnit?.faction === 'player') {
    const isHealMode =
      state.mode === 'heal' ||
      state.mode === 'item' ||
      (state.mode === 'skill' && activeUnit.skill?.pattern === 'ally_aoe');
    for (const t of state.attackTiles) {
      const px = PAD + t.x * TILE;
      const py = PAD + t.y * TILE;
      ctx.fillStyle = isHealMode ? 'rgba(34, 197, 94, 0.22)' : 'rgba(239, 68, 68, 0.2)';
      ctx.fillRect(px + 5, py + 5, TILE - 10, TILE - 10);
      ctx.save();
      ctx.strokeStyle = isHealMode ? '#4ade80' : '#f87171';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(px + 5, py + 5, TILE - 10, TILE - 10);
      ctx.restore();
    }
  }

  // 5. Boss AoE warning hazard tiles (telegraphed before detonation)
  if (state.bossWarningTiles && state.bossWarningTiles.length > 0) {
    for (const t of state.bossWarningTiles) {
      const px = PAD + t.x * TILE;
      const py = PAD + t.y * TILE;
      ctx.fillStyle = 'rgba(244, 63, 94, 0.34)';
      ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 2.4;
      ctx.strokeRect(px + 2, py + 2, TILE - 4, TILE - 4);

      ctx.fillStyle = '#fecdd3';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⚠ AOE', px + TILE / 2, py + TILE - 10);
    }
  }

  // 6. Skill AoE / Fireball 3x3 preview tiles
  if (state.previewTiles && state.previewTiles.length > 0) {
    for (const t of state.previewTiles) {
      const px = PAD + t.x * TILE;
      const py = PAD + t.y * TILE;
      ctx.fillStyle = 'rgba(249, 115, 22, 0.36)';
      ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2.6;
      ctx.strokeRect(px + 2, py + 2, TILE - 4, TILE - 4);
    }
  }

  // 7. BFS Path preview line + AP/MP pill when hovering a reachable move tile
  const hover = state.hoverTile;
  if (hover && activeUnit?.faction === 'player' && state.reachable?.has(keyOf(hover.x, hover.y))) {
    const hoverNode = state.reachable.get(keyOf(hover.x, hover.y));
    if (hoverNode.endable) {
      const path = reconstructPath(state.reachable, hover.x, hover.y);
      if (path.length >= 2) {
        ctx.save();
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        path.forEach((p, idx) => {
          const { cx, cy } = tileCenter(p.x, p.y);
          if (idx === 0) ctx.moveTo(cx, cy);
          else ctx.lineTo(cx, cy);
        });
        ctx.stroke();

        // Destination target ring & AP/MP pill
        const end = path[path.length - 1];
        const { cx, cy } = tileCenter(end.x, end.y);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(cx, cy, 18, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        drawRoundedRect(ctx, cx - 31, cy - 28, 62, 16, 4);
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#e0f2fe';
        ctx.font = 'bold 10px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`1AP · ${end.cost}MP`, cx, cy - 20);
        ctx.restore();
      }
    }
  }

  // 8. Forecast target reticle link (shows which enemy the active unit is forecasting)
  if (state.forecast?.primary && activeUnit?.faction === 'player') {
    const def = state.units.find((u) => u.id === state.forecast.primary.defenderId);
    if (def && def.alive) {
      const origin =
        hover && state.reachable?.get(keyOf(hover.x, hover.y))?.endable ? hover : { x: activeUnit.x, y: activeUnit.y };
      const oCenter = tileCenter(origin.x, origin.y);
      const dCenter = tileCenter(def.x, def.y);
      ctx.save();
      ctx.strokeStyle = '#f87171';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(oCenter.cx, oCenter.cy);
      ctx.lineTo(dCenter.cx, dCenter.cy);
      ctx.stroke();
      ctx.restore();

      const dPx = PAD + def.x * TILE;
      const dPy = PAD + def.y * TILE;
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.6;
      ctx.strokeRect(dPx + 3, dPy + 3, TILE - 6, TILE - 6);
    }
  }

  // 9. Cursor outline
  if (state.cursor) {
    const cx = PAD + state.cursor.x * TILE;
    const cy = PAD + state.cursor.y * TILE;
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.92)';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(cx + 1.5, cy + 1.5, TILE - 3, TILE - 3);
  }

  // 10. Draw all alive units, HP bars, AP pips, and Enemy Intent icons
  for (const unit of state.units) {
    if (!unit.alive) continue;
    const px = PAD + unit.x * TILE;
    const py = PAD + unit.y * TILE;
    const { cx, cy } = tileCenter(unit.x, unit.y);
    const isActive = activeUnit && activeUnit.id === unit.id;

    ctx.save();
    if (unit.done && !isActive) {
      ctx.globalAlpha = 0.72;
    }

    // Active unit golden highlight ring
    if (isActive) {
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy + 2, 23, 0, Math.PI * 2);
      ctx.stroke();
    }

    drawUnitSilhouette(ctx, unit, cx, cy - 3);

    // HP Bar at bottom of tile
    const barW = 46;
    const barH = 6;
    const barX = cx - barW / 2;
    const barY = py + TILE - 11;
    ctx.fillStyle = '#090d16';
    ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
    const ratio = Math.max(0, Math.min(1, unit.hp / unit.maxHp));
    ctx.fillStyle = unit.faction === 'player' ? '#22c55e' : unit.isBoss ? '#f43f5e' : '#ef4444';
    ctx.fillRect(barX, barY, Math.round(barW * ratio), barH);

    // AP pips (2 small dots above HP bar for player units)
    if (unit.faction === 'player') {
      for (let i = 0; i < unit.maxAp; i++) {
        ctx.fillStyle = i < unit.ap ? '#facc15' : '#334155';
        ctx.beginPath();
        ctx.arc(px + 9 + i * 7, py + TILE - 16, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Enemy intent pill at top-center of enemy tile
    if (unit.faction === 'enemy' && unit.intent) {
      const badgeW = 46;
      const badgeH = 14;
      const bx = cx - badgeW / 2;
      const by = py + 2;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      drawRoundedRect(ctx, bx, by, badgeW, badgeH, 4);
      ctx.fill();
      ctx.strokeStyle = unit.intent.color;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 9px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${unit.intent.symbol} ${unit.intent.short}`, cx, by + badgeH / 2 + 0.5);
    }

    // Done checkmark badge on player unit
    if (unit.faction === 'player' && unit.done && !isActive) {
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(px + TILE - 10, py + 11, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✓', px + TILE - 10, py + 11);
    }

    ctx.restore();
  }

  // 11. Floating combat popups
  for (const ft of state.floatingTexts) {
    const { cx, cy } = tileCenter(ft.x, ft.y);
    ctx.save();
    ctx.fillStyle = 'rgba(9, 13, 22, 0.85)';
    drawRoundedRect(ctx, cx - 28, cy - 28, 56, 16, 4);
    ctx.fill();
    ctx.fillStyle = ft.color;
    ctx.font = 'bold 10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ft.text, cx, cy - 20);
    ctx.restore();
  }

  ctx.restore();
}
