// DOM HUD synchronization: turn order bar, objective banner, unit card, forecast panel, enemy list, and modals.

import { MAX_ROUNDS, SHRINE_CAPTURE_GOAL, TERRAIN } from './config.js';
import { getEffectiveRange } from './units.js';

function el(id) {
  return document.getElementById(id);
}

function escapeHtml(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function createHud(controller, audio) {
  const dom = {
    stageBadge: el('stage-badge'),
    objectiveBanner: el('objective-banner'),
    turnOrderBar: el('turn-order-bar'),
    unitCard: el('unit-card'),
    forecastPanel: el('forecast-panel'),
    enemyRoster: el('enemy-roster'),
    shrineBar: el('shrine-bar'),
    combatLog: el('combat-log'),
    tileInfo: el('tile-info'),
    modalOverlay: el('modal-overlay'),
    btnMute: el('btn-mute'),
    btnPause: el('btn-pause'),
    btnRestart: el('btn-restart'),
    statusLive: el('status'),
  };

  function bindGlobalButtons() {
    dom.btnMute?.addEventListener('click', () => {
      audio.toggleMute();
      syncTopButtons();
    });
    dom.btnPause?.addEventListener('click', () => {
      controller.togglePause();
    });
    dom.btnRestart?.addEventListener('click', () => {
      controller.startCampaign(controller.state.seed);
    });
  }

  function syncTopButtons() {
    if (!dom.btnMute) return;
    const muted = audio.isMuted();
    dom.btnMute.textContent = muted ? 'Sound: OFF [M]' : 'Sound: ON [M]';
    dom.btnMute.classList.toggle('active-warn', muted);
  }

  function renderTurnOrder(state, active) {
    const chips = state.turnOrder
      .map((u) => {
        const isCurrent = active && active.id === u.id;
        const classes = ['turn-chip', u.faction];
        if (isCurrent) classes.push('current');
        if (u.done && !isCurrent) classes.push('done');
        const hpPct = Math.max(0, Math.round((u.hp / u.maxHp) * 100));
        return `
          <div class="${classes.join(' ')}" title="${escapeHtml(u.name)} · SPD ${u.speed} · HP ${u.hp}/${u.maxHp}">
            <div class="chip-top">
              <span class="chip-role">${escapeHtml(u.short)}</span>
              <span class="chip-spd">SPD ${u.speed}</span>
            </div>
            <div class="chip-name">${escapeHtml(u.name.split(' ')[0])}</div>
            <div class="chip-hp-track"><div class="chip-hp-fill" style="width:${hpPct}%"></div></div>
          </div>`;
      })
      .join('');
    dom.turnOrderBar.innerHTML = chips;
  }

  function renderUnitCard(state, active) {
    const unit = active ?? state.units.find((u) => u.faction === 'player' && u.alive);
    if (!unit) {
      dom.unitCard.innerHTML = '<div class="empty-note">No active unit</div>';
      return;
    }

    const terrainId = state.map.tiles[unit.y]?.[unit.x] ?? 'plains';
    const terrain = TERRAIN[terrainId] ?? TERRAIN.plains;
    const rng = getEffectiveRange(unit, terrainId);
    const rngText = rng.minRange === rng.maxRange ? `${rng.minRange}` : `${rng.minRange}–${rng.maxRange}`;
    const hpPct = Math.round((unit.hp / unit.maxHp) * 100);
    const apPips = Array.from({ length: unit.maxAp }, (_, i) =>
      `<span class="ap-pip ${i < unit.ap ? 'filled' : ''}"></span>`,
    ).join('');

    const canControl = unit.faction === 'player' && state.phase === 'battle' && !state.paused && !state.aiBusy;
    const skillReady = unit.skill && unit.skillCd === 0 && !unit.acted && canControl;
    const skillLabel = unit.skill
      ? `${unit.skill.short} (${unit.skillCd === 0 ? 'READY' : `CD:${unit.skillCd}`})`
      : 'None';

    const primaryActionLabel = unit.classId === 'healer' ? '[1] Heal / Staff' : '[1] Attack';

    const buffBtns = [];
    if (state.warCryUsesLeft > 0 && canControl) {
      buffBtns.push(`<button class="act-btn buff" data-buff="warcry">[4] War Cry (+2 ATK)</button>`);
    }
    if (state.focusSurgeUsesLeft > 0 && canControl) {
      buffBtns.push(`<button class="act-btn buff" data-buff="surge">[5] Focus Surge (+1 AP)</button>`);
    }
    if (state.itemCharges > 0 && canControl) {
      buffBtns.push(
        `<button class="act-btn ${state.mode === 'item' ? 'selected' : ''}" data-mode="item">[3] ${escapeHtml(state.activeItemName)} (${state.itemCharges})</button>`,
      );
    }

    dom.unitCard.innerHTML = `
      <div class="card-header">
        <div class="unit-title-group">
          <span class="faction-dot ${unit.faction}"></span>
          <span class="unit-name">${escapeHtml(unit.name)}</span>
        </div>
        <span class="unit-class-pill">${escapeHtml(unit.title)}</span>
      </div>
      <div class="hp-row">
        <div class="hp-bar-outer">
          <div class="hp-bar-inner ${unit.faction}" style="width:${hpPct}%"></div>
          <span class="hp-bar-text">HP ${unit.hp}/${unit.maxHp}</span>
        </div>
        <div class="ap-box">AP ${apPips}</div>
      </div>
      <div class="stats-grid">
        <div class="stat-cell"><span class="stat-k">${unit.classId === 'healer' ? 'HEAL' : 'ATK'}</span><span class="stat-v">${unit.classId === 'healer' ? unit.heal : unit.atk}</span></div>
        <div class="stat-cell"><span class="stat-k">DEF</span><span class="stat-v">${unit.def}</span></div>
        <div class="stat-cell"><span class="stat-k">MOV</span><span class="stat-v">${unit.move}</span></div>
        <div class="stat-cell"><span class="stat-k">RNG</span><span class="stat-v">${rngText}</span></div>
        <div class="stat-cell"><span class="stat-k">SPD</span><span class="stat-v">${unit.speed}</span></div>
      </div>
      <div class="terrain-pill">${escapeHtml(terrain.name)} · ${escapeHtml(terrain.tag)}</div>
      <div class="action-grid">
        <button class="act-btn ${state.mode === 'attack' || state.mode === 'heal' ? 'selected' : ''}" data-mode="${unit.classId === 'healer' ? 'heal' : 'attack'}" ${!canControl || unit.acted ? 'disabled' : ''}>${primaryActionLabel}</button>
        <button class="act-btn ${state.mode === 'skill' ? 'selected' : ''}" data-mode="skill" ${!skillReady ? 'disabled' : ''}>[2] ${escapeHtml(skillLabel)}</button>
        ${buffBtns.join('')}
        <button class="act-btn wait" data-action="wait" ${!canControl ? 'disabled' : ''}>[Space] Wait / End</button>
      </div>
    `;

    dom.unitCard.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => controller.setMode(btn.getAttribute('data-mode')));
    });
    dom.unitCard.querySelectorAll('[data-buff]').forEach((btn) => {
      btn.addEventListener('click', () => controller.triggerSquadBuff(btn.getAttribute('data-buff')));
    });
    dom.unitCard.querySelector('[data-action="wait"]')?.addEventListener('click', () => {
      controller.waitActiveUnit();
    });
  }

  function renderForecast(state) {
    const fc = state.forecast;
    if (!fc) {
      dom.forecastPanel.innerHTML = `
        <div class="panel-title">COMBAT FORECAST</div>
        <div class="forecast-idle">Hover a reachable tile or target enemy to preview Hit, Damage, Crit & Counter.</div>
      `;
      return;
    }

    if (fc.heals.length > 0) {
      const lines = fc.heals
        .map((h) => `<div class="fc-row"><span>${escapeHtml(h.target.name)}</span><span class="fc-good">+${h.healed} HP (${h.afterHp}/${h.target.maxHp})</span></div>`)
        .join('');
      dom.forecastPanel.innerHTML = `
        <div class="panel-title">${escapeHtml(fc.label.toUpperCase())} PREVIEW</div>
        ${lines}
        <div class="fc-hint">Click target or press Enter to cast</div>
      `;
      return;
    }

    if (fc.strikes.length > 1) {
      const rows = fc.strikes
        .map(
          (s) => `
          <div class="fc-row">
            <span>${escapeHtml(s.defenderName)}</span>
            <span class="${s.isKill ? 'fc-kill' : 'fc-dmg'}">${s.damage} DMG · ${s.hitChance}%${s.isKill ? ' KILL' : ''}</span>
          </div>`,
        )
        .join('');
      dom.forecastPanel.innerHTML = `
        <div class="panel-title">${escapeHtml(fc.label.toUpperCase())} (${fc.strikes.length} TARGETS)</div>
        ${rows}
        <div class="fc-hint">Click tile or press Enter to unleash</div>
      `;
      return;
    }

    const s = fc.primary;
    if (!s) {
      dom.forecastPanel.innerHTML = `
        <div class="panel-title">${escapeHtml(fc.label.toUpperCase())}</div>
        <div class="forecast-idle">No enemies in target area.</div>
      `;
      return;
    }

    dom.forecastPanel.innerHTML = `
      <div class="panel-title">COMBAT FORECAST</div>
      <div class="fc-matchup">${escapeHtml(s.attackerName)} → ${escapeHtml(s.defenderName)} (${s.defenderHp}/${s.defenderMaxHp})</div>
      <div class="fc-metrics">
        <div class="fc-metric"><span class="fc-k">HIT</span><span class="fc-v">${s.hitChance}%</span></div>
        <div class="fc-metric"><span class="fc-k">DMG</span><span class="fc-v">${s.damage}</span></div>
        <div class="fc-metric"><span class="fc-k">CRIT</span><span class="fc-v">${s.critChance}% (${s.critDamage})</span></div>
        <div class="fc-metric"><span class="fc-k">COUNTER</span><span class="fc-v">${s.canCounter ? `${s.counterDamage} (${s.counterHitChance}%)` : 'None'}</span></div>
      </div>
      <div class="fc-reasons">${escapeHtml(s.reasons.join(' · '))}</div>
      <div class="fc-badge ${s.isKill ? 'kill' : 'ko'}">${s.isKill ? 'LETHAL KILL!' : `${s.hitsToKill}-HIT KO · Counter: ${escapeHtml(s.counterReason)}`}</div>
    `;
  }

  function renderRightPanel(state) {
    const aliveCount = state.units.filter((u) => u.faction === 'enemy' && u.alive).length;
    const totalCount = state.units.filter((u) => u.faction === 'enemy').length;
    const shrinePct = Math.round((state.shrineProgress / SHRINE_CAPTURE_GOAL) * 100);

    dom.shrineBar.innerHTML = `
      <div class="shrine-head">
        <span>SHRINE CAPTURE</span>
        <span>${state.shrineProgress}/${SHRINE_CAPTURE_GOAL} RDS</span>
      </div>
      <div class="shrine-track"><div class="shrine-fill" style="width:${shrinePct}%"></div></div>
    `;

    const enemies = state.units
      .filter((u) => u.faction === 'enemy')
      .map((e) => {
        const hpPct = Math.max(0, Math.round((e.hp / e.maxHp) * 100));
        const intentTxt = e.alive && e.intent ? `${e.intent.symbol} ${e.intent.short}` : 'Defeated';
        return `
          <div class="enemy-row ${e.alive ? '' : 'dead'} ${e.isBoss ? 'boss' : ''}">
            <div class="enemy-top">
              <span class="enemy-name">${escapeHtml(e.name)}</span>
              <span class="enemy-intent">${escapeHtml(intentTxt)}</span>
            </div>
            <div class="enemy-hp-wrap">
              <div class="enemy-hp-track"><div class="enemy-hp-fill" style="width:${hpPct}%"></div></div>
              <span class="enemy-hp-num">${e.hp}/${e.maxHp}</span>
            </div>
          </div>`;
      })
      .join('');

    dom.enemyRoster.innerHTML = `
      <div class="panel-title">ENEMY FORCE (${aliveCount}/${totalCount})</div>
      <div class="enemy-list">${enemies}</div>
    `;

    dom.combatLog.innerHTML = `
      <div class="panel-title">BATTLE LOG</div>
      <div class="log-lines">${state.logs.slice(0, 2).map((l) => `<div class="log-line">${escapeHtml(l)}</div>`).join('')}</div>
    `;
  }

  function renderModals(state) {
    if (state.paused) {
      dom.modalOverlay.classList.remove('hidden');
      dom.modalOverlay.innerHTML = `
        <div class="modal-card">
          <div class="modal-kicker">GAME PAUSED</div>
          <h2 class="modal-title">Cinder Banner — Stage ${state.map.stageNumber}/3</h2>
          <p class="modal-desc">${escapeHtml(state.map.name)} · Round ${state.round}/${MAX_ROUNDS}</p>
          <div class="modal-actions">
            <button class="primary-btn" id="mdl-resume">Resume Battle [Esc]</button>
            <button class="secondary-btn" id="mdl-restart">Restart Campaign</button>
          </div>
        </div>
      `;
      el('mdl-resume')?.addEventListener('click', () => controller.togglePause());
      el('mdl-restart')?.addEventListener('click', () => controller.startCampaign(state.seed));
      return;
    }

    if (state.phase === 'upgrade') {
      const opts = controller.getUpgradeOptions();
      const cardsHtml = opts
        .map(
          (opt, idx) => `
          <button class="upgrade-card ${state.selectedUpgradeIdx === idx ? 'focused' : ''}" data-upgrade="${idx}">
            <div class="upg-cat">[${idx + 1}] ${escapeHtml(opt.category)}</div>
            <div class="upg-title">${escapeHtml(opt.title)}</div>
            <div class="upg-effect">${escapeHtml(opt.effect)}</div>
            <div class="upg-desc">${escapeHtml(opt.desc)}</div>
            <div class="upg-cta">Select Upgrade</div>
          </button>`,
        )
        .join('');

      const rosterSummary = state.roster
        .map((u) => `<span class="squad-pill">${escapeHtml(u.name)} (${u.title}) · HP ${u.maxHp} · ATK ${u.atk}</span>`)
        .join('');

      dom.modalOverlay.classList.remove('hidden');
      dom.modalOverlay.innerHTML = `
        <div class="modal-card wide">
          <div class="modal-kicker">STAGE ${state.map.stageNumber} CLEARED · GRADE ${state.outcome.grade} (${state.outcome.rounds}/${MAX_ROUNDS} ROUNDS)</div>
          <h2 class="modal-title">Choose One Campaign Boon Before Stage ${state.stageIndex + 2}/3</h2>
          <p class="modal-desc">${escapeHtml(state.outcome.reasonLabel)} · Squad ready for deployment.</p>
          <div class="upgrade-grid">${cardsHtml}</div>
          <div class="squad-summary">${rosterSummary}</div>
        </div>
      `;

      dom.modalOverlay.querySelectorAll('[data-upgrade]').forEach((btn) => {
        btn.addEventListener('click', () => {
          controller.chooseUpgrade(Number(btn.getAttribute('data-upgrade')));
        });
      });
      return;
    }

    if (state.phase === 'campaign_victory') {
      const out = state.outcome;
      const survHtml = out.survivors
        .map(
          (u) => `
          <div class="surv-card">
            <div class="surv-name">${escapeHtml(u.name)}</div>
            <div class="surv-role">${escapeHtml(u.title)}</div>
            <div class="surv-stat">HP ${u.hp}/${u.maxHp} · ${u.kills} Kills</div>
          </div>`,
        )
        .join('');
      const stageRows = out.stageHistory
        .map(
          (s) => `<span class="stage-pill">Stage ${s.stageNumber} (${escapeHtml(s.name)}): ${s.rounds}/${MAX_ROUNDS} Rds · Grade ${s.grade}</span>`,
        )
        .join('');

      dom.modalOverlay.classList.remove('hidden');
      dom.modalOverlay.innerHTML = `
        <div class="modal-card wide victory">
          <div class="modal-kicker">CAMPAIGN COMPLETE · ALL 3 STAGES CONQUERED</div>
          <div class="grade-seal">GRADE ${out.grade}</div>
          <h2 class="modal-title">Victory at the Ashen Throne!</h2>
          <p class="modal-desc">${escapeHtml(out.reasonLabel)} · Total ${out.totalRounds} Rounds · ${out.survivors.length}/4 Heroes Survived</p>
          <div class="stage-pills">${stageRows}</div>
          <div class="surv-grid">${survHtml}</div>
          <div class="modal-actions">
            <button class="primary-btn" id="mdl-play-again">Play New Campaign [Enter]</button>
          </div>
        </div>
      `;
      el('mdl-play-again')?.addEventListener('click', () => controller.startCampaign(state.seed + 1));
      return;
    }

    if (state.phase === 'defeat') {
      const out = state.outcome;
      dom.modalOverlay.classList.remove('hidden');
      dom.modalOverlay.innerHTML = `
        <div class="modal-card defeat">
          <div class="modal-kicker">CAMPAIGN DEFEAT · STAGE ${state.map.stageNumber}/3</div>
          <h2 class="modal-title">The Cinder Banner Falls</h2>
          <p class="modal-desc">${escapeHtml(out.reasonLabel)} (Round ${out.rounds}/${MAX_ROUNDS})</p>
          <div class="modal-actions">
            <button class="primary-btn" id="mdl-retry">Restart Campaign [R]</button>
          </div>
        </div>
      `;
      el('mdl-retry')?.addEventListener('click', () => controller.startCampaign(state.seed));
      return;
    }

    dom.modalOverlay.classList.add('hidden');
    dom.modalOverlay.innerHTML = '';
  }

  function render(state, active) {
    if (!state.map) return;
    dom.stageBadge.textContent = `CINDER BANNER · Stage ${state.map.stageNumber}/3: ${state.map.name}`;
    dom.objectiveBanner.textContent = `${state.map.objectiveText} — Round ${Math.min(state.round, MAX_ROUNDS)}/${MAX_ROUNDS}`;

    const cursorTile = state.hoverTile ?? state.cursor;
    if (cursorTile) {
      const tid = state.map.tiles[cursorTile.y]?.[cursorTile.x] ?? 'plains';
      const t = TERRAIN[tid] ?? TERRAIN.plains;
      dom.tileInfo.textContent = `Tile (${String.fromCharCode(65 + cursorTile.x)}${cursorTile.y + 1}): ${t.name} — ${t.desc}`;
    }

    syncTopButtons();
    renderTurnOrder(state, active);
    renderUnitCard(state, active);
    renderForecast(state);
    renderRightPanel(state);
    renderModals(state);

    if (dom.statusLive) {
      dom.statusLive.textContent = `${state.map.name}, Round ${state.round} of ${MAX_ROUNDS}. ${active ? `${active.name} active.` : ''}`;
    }
  }

  bindGlobalButtons();
  return { render };
}
