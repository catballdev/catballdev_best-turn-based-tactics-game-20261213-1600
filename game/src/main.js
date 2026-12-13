// Entry point for Cinder Banner: wires campaign engine, canvas renderer, DOM HUD, WebAudio, and input.

import { createAudio } from './audio.js';
import { createCampaignController } from './campaign.js';
import { createHud } from './hud.js';
import { bindInput } from './input.js';
import { renderBattlefield } from './render.js';

const canvas = document.getElementById('battlefield');
const audio = createAudio();

let hud = null;
let controller = null;

function renderAll() {
  if (!controller || !hud) return;
  const active = controller.getActiveUnit();
  renderBattlefield(canvas, controller.state, active);
  hud.render(controller.state, active);
}

controller = createCampaignController(renderAll, audio);
hud = createHud(controller, audio);
bindInput(canvas, controller, audio, renderAll);

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seed = Number(params.get('seed')) || 1;

if (shot) {
  controller.applyShotPreset(shot, seed);
} else {
  controller.startCampaign(seed);
}

// Expose controller read/test hook for automated verification without external tools
window.__CINDER__ = {
  controller,
  audio,
  renderAll,
};
