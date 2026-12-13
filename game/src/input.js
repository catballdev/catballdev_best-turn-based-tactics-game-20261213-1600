// Unified keyboard (Arrows/WASD/Enter/Esc/1-5/Space/M/R) and mouse input handler.

import { GRID } from './config.js';
import { getUnitAt, keyOf } from './pathfind.js';
import { pixelToGrid } from './render.js';

export function bindInput(canvas, controller, audio, onRender) {
  function handleTileClick(x, y) {
    const { state } = controller;
    if (state.phase !== 'battle' || state.paused || state.aiBusy) return;
    const active = controller.getActiveUnit();
    if (!active || active.faction !== 'player') return;

    audio.unlock();
    state.cursor = { x, y };
    state.hoverTile = { x, y };

    if (state.mode === 'skill' || state.mode === 'heal' || state.mode === 'item' || state.mode === 'attack') {
      if (controller.executePlayerActionAt(x, y)) return;
      // Clicking a reachable move tile while in attack mode falls back to moving when empty
      if (state.mode === 'attack' && !getUnitAt(state.units, x, y)) {
        if (controller.moveActiveUnitTo(x, y)) return;
      }
      controller.setMode('move');
      return;
    }

    // Default 'move' mode: clicking a valid enemy/ally target acts directly; clicking blue tile moves
    const clickedUnit = getUnitAt(state.units, x, y);
    if (clickedUnit && clickedUnit.faction === 'enemy' && !active.acted) {
      if (controller.executePlayerActionAt(x, y, 'attack')) return;
    }
    if (clickedUnit && clickedUnit.faction === 'player' && active.classId === 'healer' && !active.acted) {
      if (clickedUnit.hp < clickedUnit.maxHp && controller.executePlayerActionAt(x, y, 'heal')) return;
    }
    if (state.reachable.has(keyOf(x, y))) {
      controller.moveActiveUnitTo(x, y);
      return;
    }

    controller.updateHoverPreview({ x, y });
    onRender();
  }

  canvas.addEventListener('mousemove', (ev) => {
    const { state } = controller;
    if (state.phase !== 'battle' || state.paused) return;
    const pos = pixelToGrid(canvas, ev.clientX, ev.clientY);
    if (!pos) return;
    if (state.hoverTile && state.hoverTile.x === pos.x && state.hoverTile.y === pos.y) return;
    state.hoverTile = pos;
    state.cursor = pos;
    controller.updateHoverPreview(pos);
    onRender();
  });

  canvas.addEventListener('click', (ev) => {
    const pos = pixelToGrid(canvas, ev.clientX, ev.clientY);
    if (!pos) return;
    handleTileClick(pos.x, pos.y);
  });

  window.addEventListener('keydown', (ev) => {
    const { state } = controller;
    audio.unlock();

    if (ev.key === 'm' || ev.key === 'M') {
      ev.preventDefault();
      audio.toggleMute();
      onRender();
      return;
    }

    if (ev.key === 'r' || ev.key === 'R') {
      ev.preventDefault();
      controller.startCampaign(state.seed);
      return;
    }

    if (state.phase === 'upgrade') {
      if (ev.key === 'ArrowLeft' || ev.key === 'a' || ev.key === 'A') {
        ev.preventDefault();
        state.selectedUpgradeIdx = (state.selectedUpgradeIdx + 2) % 3;
        onRender();
      } else if (ev.key === 'ArrowRight' || ev.key === 'd' || ev.key === 'D') {
        ev.preventDefault();
        state.selectedUpgradeIdx = (state.selectedUpgradeIdx + 1) % 3;
        onRender();
      } else if (ev.key === '1' || ev.key === '2' || ev.key === '3') {
        ev.preventDefault();
        controller.chooseUpgrade(Number(ev.key) - 1);
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        controller.chooseUpgrade(state.selectedUpgradeIdx);
      }
      return;
    }

    if (state.phase === 'campaign_victory' || state.phase === 'defeat') {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        controller.startCampaign(state.seed + 1);
      }
      return;
    }

    if (ev.key === 'Escape' || ev.key === 'p' || ev.key === 'P') {
      ev.preventDefault();
      if (ev.key === 'Escape' && state.mode !== 'move' && !state.paused) {
        controller.setMode('move');
      } else {
        controller.togglePause();
      }
      return;
    }

    if (state.paused || state.aiBusy || state.phase !== 'battle') return;

    let dx = 0;
    let dy = 0;
    if (ev.key === 'ArrowUp' || ev.key === 'w' || ev.key === 'W') dy = -1;
    else if (ev.key === 'ArrowDown' || ev.key === 's' || ev.key === 'S') dy = 1;
    else if (ev.key === 'ArrowLeft' || ev.key === 'a' || ev.key === 'A') dx = -1;
    else if (ev.key === 'ArrowRight' || ev.key === 'd' || ev.key === 'D') dx = 1;

    if (dx !== 0 || dy !== 0) {
      ev.preventDefault();
      const nx = Math.max(0, Math.min(GRID.cols - 1, (state.cursor?.x ?? 0) + dx));
      const ny = Math.max(0, Math.min(GRID.rows - 1, (state.cursor?.y ?? 0) + dy));
      state.cursor = { x: nx, y: ny };
      state.hoverTile = { x: nx, y: ny };
      controller.updateHoverPreview({ x: nx, y: ny });
      onRender();
      return;
    }

    if (ev.key === 'Enter') {
      ev.preventDefault();
      if (state.cursor) handleTileClick(state.cursor.x, state.cursor.y);
      return;
    }

    if (ev.key === ' ') {
      ev.preventDefault();
      controller.waitActiveUnit();
      return;
    }

    if (ev.key === '1') {
      ev.preventDefault();
      const active = controller.getActiveUnit();
      controller.setMode(active?.classId === 'healer' ? 'heal' : 'attack');
    } else if (ev.key === '2') {
      ev.preventDefault();
      controller.setMode('skill');
    } else if (ev.key === '3') {
      ev.preventDefault();
      controller.setMode('item');
    } else if (ev.key === '4') {
      ev.preventDefault();
      controller.triggerSquadBuff('warcry');
    } else if (ev.key === '5') {
      ev.preventDefault();
      controller.triggerSquadBuff('surge');
    }
  });
}
