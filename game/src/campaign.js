// Campaign progression, turn state machine, upgrades, S/A/B grading, and deterministic ?shot= presets.

import { MAX_ROUNDS, SHRINE_CAPTURE_GOAL } from './config.js';
import { createRng } from './random.js';
import { createPlayerRoster, resetSquadForStage, resetUnitTurn, sortTurnOrder } from './units.js';
import { evaluateBattleOutcome, getStageCount, loadStageMap, spawnStageEnemies } from './maps.js';
import {
  computeAttackTiles,
  computeBlindSpotTiles,
  computeReachable,
  getUnitAt,
  inBounds,
  keyOf,
  manhattan,
} from './pathfind.js';
import {
  applyShrineEndOfRound,
  computeActionForecast,
  getSkillAffectedTiles,
  resolveCombatAction,
} from './combat.js';
import { refreshAllIntents, runEnemyTurn } from './ai.js';

export const UPGRADE_POOLS = [
  [
    {
      id: 'iron_rations',
      category: '+HP',
      title: 'Ironbound Rations',
      effect: '+6 Max HP & Full Recovery',
      desc: 'Fortifies all 4 heroes with +6 Max HP and restores full vitality.',
      apply(state) {
        for (const u of state.roster) {
          u.maxHp += 6;
          u.hp = u.maxHp;
        }
      },
    },
    {
      id: 'banner_resolve',
      category: 'NEW SKILL',
      title: 'Banner of Resolve',
      effect: 'Unlock War Cry (+2 ATK · 2 Rds)',
      desc: 'Unlocks Squad Skill War Cry (1/battle, free action) granting +2 ATK for 2 rounds.',
      apply(state) {
        state.hasWarCry = true;
        state.warCryUsesMax += 1;
      },
    },
    {
      id: 'ember_salve',
      category: 'ITEM',
      title: 'Ember Salve & Whetstone',
      effect: '2× Healing Salve (+12 HP) & +1 ATK',
      desc: 'Grants 2 Ember Salves (12 HP heal) and sharpens Swordsman & Archer (+1 ATK).',
      apply(state) {
        state.itemCharges += 2;
        state.activeItemName = 'Ember Salve';
        state.itemHealAmount = 12;
        for (const u of state.roster) {
          if (u.classId === 'swordsman' || u.classId === 'archer') u.atk += 1;
        }
      },
    },
  ],
  [
    {
      id: 'ashen_bulwark',
      category: '+HP',
      title: 'Ashen Bulwark',
      effect: '+8 Max HP & +1 DEF (Squad)',
      desc: 'Tempers squad armor with +8 Max HP and +1 DEF before the Throne.',
      apply(state) {
        for (const u of state.roster) {
          u.maxHp += 8;
          u.hp = u.maxHp;
          u.def += 1;
        }
      },
    },
    {
      id: 'sunfire_doctrine',
      category: 'NEW SKILL',
      title: 'Sunfire Doctrine',
      effect: 'Unlock Focus Surge (+1 AP) & +15% Crit',
      desc: 'Grants Focus Surge (1/battle: +1 AP to active hero) and +15% Crit chance.',
      apply(state) {
        state.hasFocusSurge = true;
        state.focusSurgeUsesMax += 1;
        for (const u of state.roster) u.critBonus += 15;
      },
    },
    {
      id: 'starlight_elixir',
      category: 'ITEM',
      title: 'Starlight Elixir',
      effect: '2× Elixir (+15 HP) & +2 Arcane ATK',
      desc: 'Adds 2 Starlight Elixirs (15 HP heal) and empowers Mage & Healer (+2 ATK).',
      apply(state) {
        state.itemCharges += 2;
        state.activeItemName = 'Starlight Elixir';
        state.itemHealAmount = 15;
        for (const u of state.roster) {
          if (u.classId === 'mage' || u.classId === 'healer') u.atk += 2;
        }
      },
    },
  ],
];

export function computeRating(rounds, fallenCount) {
  if (rounds <= 5 && fallenCount === 0) return 'S';
  if (rounds <= 7) return 'A';
  return 'B';
}

export function createCampaignController(onChange, audio) {
  const state = {
    seed: 1,
    rng: createRng(1),
    stageIndex: 0,
    round: 1,
    shrineProgress: 0,
    phase: 'battle', // 'battle' | 'upgrade' | 'campaign_victory' | 'defeat'
    paused: false,
    roster: createPlayerRoster(),
    map: null,
    units: [],
    turnOrder: [],
    activeUnitId: null,
    mode: 'move', // 'move' | 'attack' | 'skill' | 'heal' | 'item'
    reachable: new Map(),
    attackTiles: [],
    blindSpotTiles: [],
    previewTiles: [],
    cursor: { x: 2, y: 2 },
    hoverTile: null,
    forecast: null,
    outcome: null,
    logs: [],
    floatingTexts: [],
    bossWarningTiles: [],
    bossSummonsUsed: 0,
    summonCounter: 0,
    stageHistory: [],
    upgradesTaken: [],
    hasWarCry: false,
    warCryUsesMax: 0,
    warCryUsesLeft: 0,
    warCryRounds: 0,
    hasFocusSurge: false,
    focusSurgeUsesMax: 0,
    focusSurgeUsesLeft: 0,
    itemCharges: 0,
    activeItemName: 'Ember Salve',
    itemHealAmount: 12,
    selectedUpgradeIdx: 0,
    aiBusy: false,
  };

  let aiTimer = null;

  function clearTimers() {
    if (aiTimer !== null) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
    state.aiBusy = false;
  }

  function pushLog(msg) {
    if (!msg) return;
    state.logs.unshift(`R${state.round}: ${msg}`);
    if (state.logs.length > 24) state.logs.length = 24;
  }

  function pushFloat(ev) {
    if (!ev || !ev.text) return;
    state.floatingTexts.push({
      x: ev.x,
      y: ev.y,
      text: ev.text,
      color: ev.color || '#ffffff',
      ttl: 1200,
    });
    if (state.floatingTexts.length > 10) state.floatingTexts.shift();
  }

  function getActiveUnit() {
    return state.units.find((u) => u.id === state.activeUnitId && u.alive) ?? null;
  }

  function syncRosterFromStageUnits() {
    for (const r of state.roster) {
      const stageU = state.units.find((u) => u.id === r.id);
      if (stageU) {
        r.hp = stageU.hp;
        r.alive = stageU.alive;
        r.kills = stageU.kills;
      }
    }
  }

  function refreshSelectionOverlays() {
    const active = getActiveUnit();
    if (!active || active.faction !== 'player') {
      state.reachable = new Map();
      state.attackTiles = [];
      state.blindSpotTiles = [];
      state.previewTiles = [];
      state.forecast = null;
      return;
    }

    if (active.ap > 0) {
      state.reachable = computeReachable(state.map, state.units, active);
    } else {
      state.reachable = new Map();
    }

    const effectiveMode =
      state.mode === 'move' ? (active.classId === 'healer' ? 'attack' : 'attack') : state.mode;
    if (!active.acted || state.mode === 'item') {
      state.attackTiles = computeAttackTiles(state.map, active, active.x, active.y, effectiveMode);
      state.blindSpotTiles =
        effectiveMode === 'attack' ? computeBlindSpotTiles(state.map, active, active.x, active.y) : [];
    } else {
      state.attackTiles = [];
      state.blindSpotTiles = [];
    }

    updateHoverPreview(state.hoverTile ?? state.cursor);
  }

  function updateHoverPreview(tile) {
    state.hoverTile = tile ? { x: tile.x, y: tile.y } : null;
    state.previewTiles = [];
    state.forecast = null;

    const active = getActiveUnit();
    if (!active || active.faction !== 'player' || !tile) return;

    const { x, y } = tile;
    if (!inBounds(x, y)) return;

    if (state.mode === 'skill' && active.skill && active.skillCd === 0 && !active.acted) {
      const validCenters = computeAttackTiles(state.map, active, active.x, active.y, 'skill');
      const isValidCenter = validCenters.some((t) => t.x === x && t.y === y);
      if (isValidCenter) {
        state.previewTiles = getSkillAffectedTiles(state, active, x, y);
        state.forecast = computeActionForecast(state, active, x, y, 'skill');
      }
      return;
    }

    if (state.mode === 'heal' && active.classId === 'healer' && !active.acted) {
      const validHeal = computeAttackTiles(state.map, active, active.x, active.y, 'heal');
      if (validHeal.some((t) => t.x === x && t.y === y)) {
        state.forecast = computeActionForecast(state, active, x, y, 'heal');
        state.previewTiles = [{ x, y }];
      }
      return;
    }

    if (state.mode === 'item' && state.itemCharges > 0) {
      const validItem = computeAttackTiles(state.map, active, active.x, active.y, 'item');
      if (validItem.some((t) => t.x === x && t.y === y)) {
        state.forecast = computeActionForecast(state, active, x, y, 'item');
        state.previewTiles = [{ x, y }];
      }
      return;
    }

    // In default 'move' or 'attack' mode:
    // 1) If hovering an enemy directly in attack range, show forecast immediately.
    const hoveredUnit = getUnitAt(state.units, x, y);
    if (hoveredUnit && hoveredUnit.faction === 'enemy' && !active.acted) {
      const directAtk = computeAttackTiles(state.map, active, active.x, active.y, 'attack');
      if (directAtk.some((t) => t.x === x && t.y === y)) {
        state.forecast = computeActionForecast(state, active, x, y, 'attack');
        state.previewTiles = [{ x, y }];
        return;
      }
    }

    // 2) If hovering an ally while Healer in heal/default mode (when clicking/hovering wounded ally):
    if (hoveredUnit && hoveredUnit.faction === 'player' && active.classId === 'healer' && !active.acted) {
      const validHeal = computeAttackTiles(state.map, active, active.x, active.y, 'heal');
      if (validHeal.some((t) => t.x === x && t.y === y) && hoveredUnit.hp < hoveredUnit.maxHp) {
        state.forecast = computeActionForecast(state, active, x, y, 'heal');
        state.previewTiles = [{ x, y }];
        return;
      }
    }

    // 3) If hovering a reachable move tile, preview if any enemy is attackable from there!
    const moveNode = state.reachable.get(keyOf(x, y));
    if (moveNode && moveNode.endable && !active.acted) {
      const fromAtk = computeAttackTiles(state.map, active, x, y, 'attack');
      for (const t of fromAtk) {
        const enemy = getUnitAt(state.units, t.x, t.y);
        if (enemy && enemy.faction === 'enemy') {
          state.forecast = computeActionForecast(state, active, t.x, t.y, 'attack', { x, y });
          break;
        }
      }
    }
  }

  function finishOutcomeIfAny() {
    const res = evaluateBattleOutcome(state);
    if (!res) return false;

    clearTimers();
    syncRosterFromStageUnits();

    if (res.status === 'victory') {
      const fallen = state.units.filter((u) => u.faction === 'player' && !u.alive).length;
      const grade = computeRating(state.round, fallen);
      const survivors = state.units
        .filter((u) => u.faction === 'player' && u.alive)
        .map((u) => ({
          id: u.id,
          name: u.name,
          title: u.title,
          hp: u.hp,
          maxHp: u.maxHp,
          kills: u.kills,
        }));

      state.stageHistory.push({
        stageNumber: state.map.stageNumber,
        name: state.map.name,
        rounds: state.round,
        fallen,
        grade,
        reasonCode: res.reasonCode,
        reasonLabel: res.reasonLabel,
        survivors,
      });

      audio?.play('victory');
      if (state.stageIndex < getStageCount() - 1) {
        state.phase = 'upgrade';
        state.selectedUpgradeIdx = 0;
        state.outcome = {
          ...res,
          grade,
          rounds: state.round,
          fallen,
          survivors,
        };
      } else {
        const maxRounds = Math.max(...state.stageHistory.map((s) => s.rounds));
        const totalFallen = state.stageHistory.reduce((acc, s) => acc + s.fallen, 0);
        const totalRounds = state.stageHistory.reduce((acc, s) => acc + s.rounds, 0);
        const campaignGrade = computeRating(maxRounds, totalFallen);
        state.phase = 'campaign_victory';
        state.outcome = {
          ...res,
          grade: campaignGrade,
          rounds: state.round,
          totalRounds,
          fallen,
          totalFallen,
          survivors,
          stageHistory: state.stageHistory.slice(),
        };
      }
    } else {
      audio?.play('defeat');
      state.phase = 'defeat';
      state.outcome = {
        ...res,
        grade: 'B',
        rounds: Math.min(state.round, MAX_ROUNDS),
        fallen: state.units.filter((u) => u.faction === 'player' && !u.alive).length,
        survivors: state.units
          .filter((u) => u.faction === 'player' && u.alive)
          .map((u) => ({ id: u.id, name: u.name, title: u.title, hp: u.hp, maxHp: u.maxHp, kills: u.kills })),
      };
    }

    refreshAllIntents(state);
    onChange();
    return true;
  }

  function advanceTurn(instantAi = false) {
    if (state.phase !== 'battle' || state.paused) return;
    if (finishOutcomeIfAny()) return;

    state.turnOrder = sortTurnOrder(state.units);
    const nextUnit = state.turnOrder.find((u) => u.alive && !u.done && u.ap > 0);

    if (!nextUnit) {
      // End of round!
      const shrineEvents = applyShrineEndOfRound(state);
      for (const ev of shrineEvents) {
        pushLog(ev.log);
        pushFloat(ev);
      }
      if (finishOutcomeIfAny()) return;

      state.round += 1;
      if (state.warCryRounds > 0) state.warCryRounds -= 1;

      if (finishOutcomeIfAny()) return;

      for (const u of state.units) {
        if (u.alive) resetUnitTurn(u);
      }
      state.turnOrder = sortTurnOrder(state.units);
      refreshAllIntents(state);
      pushLog(`Round ${state.round}/${MAX_ROUNDS} begins.`);
      advanceTurn(instantAi);
      return;
    }

    state.activeUnitId = nextUnit.id;
    state.mode = nextUnit.faction === 'player' ? 'move' : 'move';
    state.cursor = { x: nextUnit.x, y: nextUnit.y };
    state.hoverTile = { x: nextUnit.x, y: nextUnit.y };
    refreshAllIntents(state);

    if (nextUnit.faction === 'player') {
      refreshSelectionOverlays();
      onChange();
      return;
    }

    // Enemy unit turn
    refreshSelectionOverlays();
    onChange();

    const executeEnemy = () => {
      if (state.phase !== 'battle' || state.paused) return;
      const events = runEnemyTurn(state, nextUnit, state.rng);
      for (const ev of events) {
        if (ev.log) pushLog(ev.log);
        pushFloat(ev);
      }
      if (events.some((e) => e.type === 'hit' || e.type === 'crit')) {
        audio?.play('hit');
      } else if (events.some((e) => e.type === 'move')) {
        audio?.play('move');
      }
      state.turnOrder = sortTurnOrder(state.units);
      refreshAllIntents(state);
      if (!finishOutcomeIfAny()) {
        advanceTurn(instantAi);
      }
    };

    if (instantAi) {
      executeEnemy();
    } else {
      state.aiBusy = true;
      aiTimer = setTimeout(() => {
        state.aiBusy = false;
        aiTimer = null;
        executeEnemy();
      }, 280);
    }
  }

  function startStage(stageIndex, opts = {}) {
    clearTimers();
    state.stageIndex = stageIndex;
    state.round = 1;
    state.shrineProgress = 0;
    state.phase = 'battle';
    state.paused = false;
    state.outcome = null;
    state.bossWarningTiles = [];
    state.bossSummonsUsed = 0;
    state.summonCounter = 0;
    state.warCryRounds = 0;
    state.warCryUsesLeft = state.warCryUsesMax;
    state.focusSurgeUsesLeft = state.focusSurgeUsesMax;
    state.floatingTexts = [];

    state.map = loadStageMap(stageIndex);
    const players = resetSquadForStage(state.roster, state.map.playerSpawns);
    const enemies = spawnStageEnemies(stageIndex);
    state.units = [...players, ...enemies];
    state.turnOrder = sortTurnOrder(state.units);
    state.logs = [`Stage ${state.map.stageNumber}: ${state.map.name} — ${state.map.objectiveText}.`];
    refreshAllIntents(state);
    advanceTurn(Boolean(opts.instantAi));
  }

  function startCampaign(seed = 1) {
    clearTimers();
    state.seed = Number(seed) || 1;
    state.rng = createRng(state.seed);
    state.roster = createPlayerRoster();
    state.stageHistory = [];
    state.upgradesTaken = [];
    state.hasWarCry = false;
    state.warCryUsesMax = 0;
    state.warCryUsesLeft = 0;
    state.hasFocusSurge = false;
    state.focusSurgeUsesMax = 0;
    state.focusSurgeUsesLeft = 0;
    state.itemCharges = 0;
    state.activeItemName = 'Ember Salve';
    state.itemHealAmount = 12;
    startStage(0);
  }

  function setMode(newMode) {
    const active = getActiveUnit();
    if (!active || active.faction !== 'player' || state.phase !== 'battle' || state.paused || state.aiBusy) return;
    if (newMode === 'skill' && (active.acted || !active.skill || active.skillCd > 0)) return;
    if (newMode === 'heal' && (active.acted || active.classId !== 'healer')) return;
    if (newMode === 'item' && state.itemCharges <= 0) return;
    if (newMode === 'attack' && active.acted) return;
    state.mode = newMode;
    audio?.play('click');
    refreshSelectionOverlays();
    onChange();
  }

  function moveActiveUnitTo(tx, ty) {
    const active = getActiveUnit();
    if (!active || active.faction !== 'player' || active.ap <= 0 || state.phase !== 'battle' || state.paused) {
      return false;
    }
    const node = state.reachable.get(keyOf(tx, ty));
    if (!node || !node.endable) return false;

    active.x = tx;
    active.y = ty;
    active.ap = Math.max(0, active.ap - 1);
    audio?.play('move');
    pushLog(`${active.name} moved to (${tx},${ty}) [${node.cost} MP].`);
    state.cursor = { x: tx, y: ty };
    state.hoverTile = { x: tx, y: ty };
    refreshAllIntents(state);

    // Check if unit still has AP and valid actions
    if (active.ap <= 0) {
      active.done = true;
      advanceTurn();
    } else {
      if (active.acted) {
        const nextReach = computeReachable(state.map, state.units, active);
        const anyEndable = [...nextReach.values()].some((n) => n.endable);
        if (!anyEndable) {
          active.done = true;
          advanceTurn();
          return true;
        }
      }
      state.mode = active.acted ? 'move' : 'move';
      refreshSelectionOverlays();
      onChange();
    }
    return true;
  }

  function executePlayerActionAt(tx, ty, overrideMode = null) {
    const active = getActiveUnit();
    if (!active || active.faction !== 'player' || active.ap <= 0 || state.phase !== 'battle' || state.paused) {
      return false;
    }
    const useMode = overrideMode ?? state.mode;

    if (useMode === 'item') {
      if (state.itemCharges <= 0) return false;
      const valid = computeAttackTiles(state.map, active, active.x, active.y, 'item');
      if (!valid.some((t) => t.x === tx && t.y === ty)) return false;
      const res = resolveCombatAction(state, active, tx, ty, 'item', state.rng);
      if (!res) return false;
      state.itemCharges -= 1;
      for (const ev of res.events) {
        pushLog(ev.log);
        pushFloat(ev);
      }
      audio?.play('heal');
      active.ap = Math.max(0, active.ap - 1);
      state.mode = 'move';
      refreshAllIntents(state);
      if (finishOutcomeIfAny()) return true;
      if (active.ap <= 0) {
        active.done = true;
        advanceTurn();
      } else {
        refreshSelectionOverlays();
        onChange();
      }
      return true;
    }

    if (active.acted) return false;

    // Auto-detect heal if Healer clicks an injured ally in move/attack mode
    const hoveredUnit = getUnitAt(state.units, tx, ty);
    let resolvedMode = useMode;
    if ((useMode === 'move' || useMode === 'attack') && active.classId === 'healer' && hoveredUnit?.faction === 'player') {
      resolvedMode = 'heal';
    } else if (useMode === 'move') {
      resolvedMode = 'attack';
    }

    if (resolvedMode === 'skill') {
      if (!active.skill || active.skillCd > 0) return false;
      const validCenters = computeAttackTiles(state.map, active, active.x, active.y, 'skill');
      if (!validCenters.some((t) => t.x === tx && t.y === ty)) return false;
    } else {
      const valid = computeAttackTiles(state.map, active, active.x, active.y, resolvedMode);
      if (!valid.some((t) => t.x === tx && t.y === ty)) return false;
    }

    const res = resolveCombatAction(state, active, tx, ty, resolvedMode, state.rng);
    if (!res) return false;

    for (const ev of res.events) {
      pushLog(ev.log);
      pushFloat(ev);
    }
    audio?.play(res.sound);

    active.acted = true;
    active.ap = Math.max(0, active.ap - 1);
    state.mode = 'move';
    state.turnOrder = sortTurnOrder(state.units);
    refreshAllIntents(state);

    if (finishOutcomeIfAny()) return true;

    if (!active.alive || active.ap <= 0) {
      active.done = true;
      advanceTurn();
    } else {
      const nextReach = computeReachable(state.map, state.units, active);
      const anyEndable = [...nextReach.values()].some((n) => n.endable);
      if (!anyEndable) {
        active.done = true;
        advanceTurn();
      } else {
        refreshSelectionOverlays();
        onChange();
      }
    }
    return true;
  }

  function triggerSquadBuff(kind) {
    const active = getActiveUnit();
    if (!active || active.faction !== 'player' || state.phase !== 'battle' || state.paused) return false;
    if (kind === 'warcry' && state.warCryUsesLeft > 0) {
      state.warCryUsesLeft -= 1;
      state.warCryRounds = 2;
      audio?.play('skill');
      pushLog('War Cry! All allies gain +2 ATK for 2 rounds.');
      pushFloat({ x: active.x, y: active.y, text: 'WAR CRY +2 ATK', color: '#fbbf24' });
      refreshSelectionOverlays();
      onChange();
      return true;
    }
    if (kind === 'surge' && state.focusSurgeUsesLeft > 0) {
      state.focusSurgeUsesLeft -= 1;
      active.ap += 1;
      audio?.play('heal');
      pushLog(`Focus Surge! ${active.name} gains +1 AP.`);
      pushFloat({ x: active.x, y: active.y, text: '+1 AP SURGE', color: '#38bdf8' });
      refreshSelectionOverlays();
      onChange();
      return true;
    }
    return false;
  }

  function waitActiveUnit() {
    const active = getActiveUnit();
    if (!active || active.faction !== 'player' || state.phase !== 'battle' || state.paused || state.aiBusy) return;
    active.ap = 0;
    active.done = true;
    audio?.play('click');
    pushLog(`${active.name} holds position.`);
    advanceTurn();
  }

  function chooseUpgrade(index) {
    if (state.phase !== 'upgrade') return;
    const pool = UPGRADE_POOLS[state.stageIndex] ?? UPGRADE_POOLS[0];
    const choice = pool[index];
    if (!choice) return;
    choice.apply(state);
    state.upgradesTaken.push({ stage: state.stageIndex + 1, ...choice });
    audio?.play('heal');
    startStage(state.stageIndex + 1);
  }

  function togglePause() {
    if (state.phase !== 'battle') return;
    state.paused = !state.paused;
    audio?.play('click');
    if (!state.paused) {
      const active = getActiveUnit();
      if (active && active.faction === 'enemy' && !state.aiBusy) {
        advanceTurn();
      }
    }
    onChange();
  }

  function getUpgradeOptions() {
    return UPGRADE_POOLS[state.stageIndex] ?? UPGRADE_POOLS[0];
  }

  /**
   * Deterministic real-engine ?shot= scenes:
   * - cover: Stage 1 mid-game, Swordsman selected, blue move + red attack + forecast + initiative + Round 3/8 + enemy roster
   * - shrine: Stage 2 shrine battle, Capture 2/3, enemy intents visible, Mage Fireball 3x3 preview
   * - upgrade: Stage 1 cleared -> Between-map 3-choice upgrade screen
   * - victory: Campaign complete -> Victory settlement with Grade S, rounds & survivors
   * - boss: Stage 3 Ashen Throne with Boss Cataclysm 3x3 warning tiles & summoned Soldiers
   */
  function applyShotPreset(shotName, seed = 1) {
    startCampaign(seed);
    clearTimers();

    if (shotName === 'cover') {
      // Simulate realistic Round 1-2 combat casualties and advance to Round 3 with Swordsman active!
      state.round = 3;
      const kael = state.units.find((u) => u.classId === 'swordsman');
      const lyra = state.units.find((u) => u.classId === 'archer');
      const veyra = state.units.find((u) => u.classId === 'mage');
      const soren = state.units.find((u) => u.classId === 'healer');

      // Advance squad across the river fords; defeat 2 enemies in rounds 1-2
      const e0 = state.units.find((u) => u.id === 'e_soldier_0');
      const e1 = state.units.find((u) => u.id === 'e_soldier_1');
      const e2 = state.units.find((u) => u.id === 'e_soldier_2');
      const e3 = state.units.find((u) => u.id === 'e_soldier_3');
      const e4 = state.units.find((u) => u.id === 'e_cinder_archer_4');
      const e5 = state.units.find((u) => u.id === 'e_cinder_archer_5');

      e0.alive = false;
      e0.hp = 0;
      e1.alive = false;
      e1.hp = 0;
      lyra.kills = 1;
      veyra.kills = 1;

      kael.x = 4;
      kael.y = 2;
      kael.hp = 24;
      lyra.x = 2;
      lyra.y = 2;
      lyra.done = true;
      lyra.ap = 0;
      soren.x = 6;
      soren.y = 2;
      soren.hp = 19;
      soren.done = true;
      soren.ap = 0;
      veyra.x = 3;
      veyra.y = 4;
      veyra.ap = 2;

      e2.x = 6;
      e2.y = 3;
      e2.hp = 12;
      e3.x = 4;
      e3.y = 1;
      e3.hp = 16;
      e4.x = 8;
      e4.y = 1;
      e4.hp = 14;
      e4.done = true;
      e4.ap = 0;
      e5.x = 7;
      e5.y = 5;
      e5.hp = 14;

      state.turnOrder = sortTurnOrder(state.units);
      state.activeUnitId = kael.id;
      kael.ap = 2;
      kael.acted = false;
      kael.done = false;
      state.mode = 'move';
      state.cursor = { x: 5, y: 3 };
      state.hoverTile = { x: 5, y: 3 };
      state.logs = [
        'R3: Lyra and Veyra cleared 2 vanguard soldiers across the ford.',
        'R2: Soren flanked North bank; Kael leads the river breakthrough.',
        'R1: Squad crossed Estuary Ambush fords.',
      ];
      refreshAllIntents(state);
      refreshSelectionOverlays();
      onChange();
      return;
    }

    if (shotName === 'shrine') {
      // Stage 2 Forest Shrine with Capture 2/3, enemy intents, and Mage Fireball 3x3 preview!
      state.upgradesTaken = [{ stage: 1, ...UPGRADE_POOLS[0][1] }];
      UPGRADE_POOLS[0][1].apply(state);
      startStage(1, { instantAi: true });
      clearTimers();

      state.round = 4;
      state.shrineProgress = 2;

      const kael = state.units.find((u) => u.classId === 'swordsman');
      const lyra = state.units.find((u) => u.classId === 'archer');
      const veyra = state.units.find((u) => u.classId === 'mage');
      const soren = state.units.find((u) => u.classId === 'healer');

      kael.x = 5;
      kael.y = 3; // Holding the Shrine!
      kael.hp = 24;
      kael.done = true;
      kael.ap = 0;
      lyra.x = 3;
      lyra.y = 1; // On Highland!
      lyra.done = true;
      lyra.ap = 0;
      soren.x = 4;
      soren.y = 4;
      soren.hp = 18;
      soren.done = true;
      soren.ap = 0;
      veyra.x = 5;
      veyra.y = 4;
      veyra.ap = 2;
      veyra.skillCd = 0;

      const enemies = state.units.filter((u) => u.faction === 'enemy');
      enemies[0].alive = false;
      enemies[0].hp = 0;
      enemies[1].x = 7;
      enemies[1].y = 4;
      enemies[1].hp = 14;
      enemies[2].x = 6;
      enemies[2].y = 2;
      enemies[2].hp = 16;
      enemies[3].x = 6;
      enemies[3].y = 3;
      enemies[3].hp = 21;
      enemies[4].x = 7;
      enemies[4].y = 3;
      enemies[4].hp = 24;
      enemies[5].x = 8;
      enemies[5].y = 2;
      enemies[5].hp = 14;
      enemies[6].x = 7;
      enemies[6].y = 5;
      enemies[6].hp = 14;

      state.turnOrder = sortTurnOrder(state.units);
      state.activeUnitId = veyra.id;
      state.mode = 'skill';
      state.cursor = { x: 6, y: 3 };
      state.hoverTile = { x: 6, y: 3 };
      state.logs = [
        'R4: Kael holds the Forest Shrine (2/3 captured, +4 HP).',
        'R3: Veyra prepares Fireball 3×3 against the Cinder Knight cluster.',
        'R2: Lyra claimed Highland ridge (+1 Range, +10% Hit).',
      ];
      refreshAllIntents(state);
      refreshSelectionOverlays();
      onChange();
      return;
    }

    if (shotName === 'upgrade') {
      // Stage 1 cleared in 4 rounds, 0 casualties -> Between-Map 3-choice Upgrade Modal
      state.round = 4;
      for (const u of state.units) {
        if (u.faction === 'enemy') {
          u.alive = false;
          u.hp = 0;
        }
      }
      const kael = state.units.find((u) => u.classId === 'swordsman');
      const lyra = state.units.find((u) => u.classId === 'archer');
      const veyra = state.units.find((u) => u.classId === 'mage');
      kael.kills = 2;
      lyra.kills = 2;
      veyra.kills = 2;
      finishOutcomeIfAny();
      state.selectedUpgradeIdx = 1;
      onChange();
      return;
    }

    if (shotName === 'boss') {
      UPGRADE_POOLS[0][0].apply(state);
      UPGRADE_POOLS[1][1].apply(state);
      startStage(2, { instantAi: true });
      clearTimers();
      state.round = 4;
      const boss = state.units.find((u) => u.isBoss);
      boss.hp = 20; // < 40% of 55
      state.bossSummonsUsed = 1;
      state.bossWarningTiles = [
        { x: 4, y: 2 },
        { x: 5, y: 2 },
        { x: 6, y: 2 },
        { x: 4, y: 3 },
        { x: 5, y: 3 },
        { x: 6, y: 3 },
        { x: 4, y: 4 },
        { x: 5, y: 4 },
        { x: 6, y: 4 },
      ];
      const kael = state.units.find((u) => u.classId === 'swordsman');
      kael.x = 5;
      kael.y = 3;
      state.turnOrder = sortTurnOrder(state.units);
      state.activeUnitId = kael.id;
      refreshAllIntents(state);
      refreshSelectionOverlays();
      onChange();
      return;
    }

    if (shotName === 'victory') {
      UPGRADE_POOLS[0][0].apply(state);
      UPGRADE_POOLS[1][1].apply(state);
      state.upgradesTaken = [
        { stage: 1, ...UPGRADE_POOLS[0][0] },
        { stage: 2, ...UPGRADE_POOLS[1][1] },
      ];
      state.stageHistory = [
        {
          stageNumber: 1,
          name: 'Estuary Ambush',
          rounds: 4,
          fallen: 0,
          grade: 'S',
          reasonCode: 'rout',
          reasonLabel: 'All Cinder forces defeated',
          survivors: [],
        },
        {
          stageNumber: 2,
          name: 'Forest Shrine',
          rounds: 4,
          fallen: 0,
          grade: 'S',
          reasonCode: 'shrine',
          reasonLabel: 'Shrine captured (3/3 rounds held)',
          survivors: [],
        },
      ];
      startStage(2, { instantAi: true });
      clearTimers();
      state.round = 5;
      const kael = state.units.find((u) => u.classId === 'swordsman');
      const lyra = state.units.find((u) => u.classId === 'archer');
      const veyra = state.units.find((u) => u.classId === 'mage');
      const soren = state.units.find((u) => u.classId === 'healer');
      kael.hp = 26;
      kael.kills = 3;
      lyra.hp = 20;
      lyra.kills = 2;
      veyra.hp = 18;
      veyra.kills = 2;
      soren.hp = 22;
      soren.kills = 0;
      for (const u of state.units) {
        if (u.faction === 'enemy') {
          u.alive = false;
          u.hp = 0;
        }
      }
      finishOutcomeIfAny();
      onChange();
      return;
    }

    // Fallback default: cover
    applyShotPreset('cover', seed);
  }

  return {
    state,
    getActiveUnit,
    getUpgradeOptions,
    startCampaign,
    startStage,
    setMode,
    updateHoverPreview,
    moveActiveUnitTo,
    executePlayerActionAt,
    triggerSquadBuff,
    waitActiveUnit,
    chooseUpgrade,
    togglePause,
    applyShotPreset,
    advanceTurn,
  };
}
