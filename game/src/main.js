// main.js — boot and main loop for Lantern Vale.
//
// Wiring only: create the world state, renderer, input and sound,
// then run a requestAnimationFrame loop that feeds input into the
// simulation (world.js), plays sounds for its events, and draws the
// result (render.js). URL parameters: ?seed=N changes the world
// generation seed; ?shot=cover|map|harbor|summit selects a frozen
// screenshot scene (see shots.js).

import { createWorld, updateWorld, tryInteract, trySwing, showBanner } from './world.js';
import { createRenderer } from './render.js';
import { createInput } from './input.js';
import { createSound } from './sound.js';
import { applyShot } from './shots.js';

const canvas = document.getElementById('game-canvas');
const params = new URLSearchParams(window.location.search);
const seed = Number.parseInt(params.get('seed') || '20261224', 10) || 20261224;
const shotName = params.get('shot');

const state = createWorld(seed);
const renderer = createRenderer(canvas);
const sound = createSound();
renderer.resize(state);
window.addEventListener('resize', () => renderer.resize(state));

if (shotName) applyShot(state, shotName);

function startGame() {
  if (state.started) return;
  state.started = true;
  showBanner(state, 'Welcome to Lantern Vale', 'Talk to Keeper Mira in the market square', 4);
}

function screenToWorld(screenX, screenY) {
  return {
    x: state.camera.x + (screenX - state.view.width / 2),
    y: state.camera.y + (screenY - state.view.height / 2),
  };
}

const input = createInput(canvas, {
  onAction(action) {
    sound.unlock();
    if (state.shotMode) return; // screenshot scenes stay frozen
    if (!state.started) {
      if (action === 'confirm' || action === 'interact' || action === 'swing') startGame();
      return;
    }
    if (state.quest.stage === 3 && !state.winDismissed) {
      if (action === 'confirm' || action === 'interact' || action === 'escape') {
        state.winDismissed = true;
      }
      return;
    }
    const events = [];
    switch (action) {
      case 'interact':
        if (!state.mapOpen && !state.paused) tryInteract(state, events);
        break;
      case 'swing':
        if (!state.mapOpen && !state.paused) {
          // Aim the lantern swing at the mouse when it has moved
          // recently; otherwise swing in the facing direction.
          if (performance.now() - input.mouse.movedAt < 4000) {
            const target = screenToWorld(input.mouse.x, input.mouse.y);
            const dx = target.x - state.player.x;
            const dy = target.y - state.player.y;
            if (Math.abs(dx) + Math.abs(dy) > 24) {
              state.player.angle = Math.atan2(dy, dx);
            }
          }
          trySwing(state, events);
        }
        break;
      case 'map':
        state.mapOpen = !state.mapOpen;
        break;
      case 'escape':
        if (state.mapOpen) state.mapOpen = false;
        else state.paused = !state.paused;
        break;
      case 'pause':
        state.paused = !state.paused;
        break;
      case 'mute': {
        const muted = sound.toggleMute();
        state.muted = muted;
        showBanner(state, muted ? 'Sound off' : 'Sound on', '', 1.4);
        break;
      }
      default:
        break;
    }
    for (const event of events) sound.play(event);
  },
  onPointer(screenX, screenY, button) {
    sound.unlock();
    if (state.shotMode) return;
    if (!state.started) {
      startGame();
      return;
    }
    if (state.quest.stage === 3 && !state.winDismissed) {
      state.winDismissed = true;
      return;
    }
    if (state.mapOpen || state.paused || button !== 0) return;
    const target = screenToWorld(screenX, screenY);
    // Clicking near an enemy swings the lantern at it; clicking
    // anywhere else sets a click-to-move marker.
    const nearEnemy = state.enemies.some((enemy) => enemy.hp > 0 &&
      Math.hypot(enemy.x - target.x, enemy.y - target.y) < 56 &&
      Math.hypot(enemy.x - state.player.x, enemy.y - state.player.y) < 120);
    const events = [];
    if (nearEnemy) {
      state.player.angle = Math.atan2(target.y - state.player.y, target.x - state.player.x);
      trySwing(state, events);
    } else {
      state.clickTarget = target;
    }
    for (const event of events) sound.play(event);
  },
});

// Debug handle for automated playtests; harmless in normal play.
window.__lanternVale = { state, version: '1.0.0' };

let lastTimestamp = performance.now();
function frame(now) {
  const dt = Math.min((now - lastTimestamp) / 1000, 0.05);
  lastTimestamp = now;
  if (state.shotMode) {
    // Frozen scene: draw the same frame every time.
    renderer.draw(state);
  } else if (!state.started) {
    // Title screen: advance only the clock so flames and the
    // start prompt animate behind the card.
    state.time += dt;
    renderer.draw(state);
  } else {
    const events = [];
    const { axisX, axisY } = input.axis();
    updateWorld(state, { axisX, axisY, sprint: input.sprint }, dt, events);
    for (const event of events) sound.play(event);
    renderer.draw(state);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
