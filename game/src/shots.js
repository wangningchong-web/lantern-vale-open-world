// shots.js — deterministic screenshot scenes.
//
// Opening the game with ?shot=cover|map|harbor|summit&seed=1 places
// the player, NPCs, quest stage and time of day into a fixed scene
// and freezes the simulation clock, so the four submitted screenshots
// render identically on every run. The scenes are chosen to show, at
// a glance: the town and its people (cover), the whole valley map
// with the quest route (map), rowing to the lit lighthouse (harbor),
// and the summit fire with all five beacons lit (summit).

import { burstParticles, showBanner } from './world.js';

function placeNpc(state, id, x, y, angle) {
  const npc = state.npcs.find((candidate) => candidate.id === id);
  if (!npc) return;
  npc.x = x;
  npc.y = y;
  npc.targetX = x;
  npc.targetY = y;
  npc.angle = angle;
  npc.bubbleTimer = 0;
}

function lightBeacons(state, ids) {
  for (const beacon of state.beacons) {
    beacon.lit = ids.includes(beacon.id);
    beacon.litAt = beacon.lit ? state.time - 30 : null;
  }
}

function centreCamera(state) {
  state.camera.x = state.player.x;
  state.camera.y = state.player.y;
}

export function applyShot(state, shotName) {
  state.shotMode = shotName;
  state.started = true;
  state.paused = false;
  state.mapOpen = false;
  state.winDismissed = true;
  state.time = 140;
  state.timeOfDay = 0.715; // golden hour, just before sunset
  state.quest.stage = 1;
  state.quest.startedAt = 40;
  state.player.hearts = 5;
  state.player.vehicle = null;
  state.clickTarget = null;
  state.banner = null;
  state.dialog = null;
  state.particles = [];
  state.floaters = [];

  if (shotName === 'cover') {
    // Market square at golden hour: player with lantern in the middle,
    // stalls and clock tower around, Mira and townsfolk nearby, the
    // bridge beacon already lit and golden route dots leading away
    // toward the harbor lighthouse.
    lightBeacons(state, ['bridge']);
    state.player.x = 1020;
    state.player.y = 1575;
    state.player.angle = 2.25; // facing south-west, toward the harbor road
    state.coinsCollected = 14;
    state.starsCollected = 1;
    placeNpc(state, 'mira', 1108, 1492, 2.2);
    placeNpc(state, 'baker', 905, 1505, 0.4);
    placeNpc(state, 'child', 1138, 1648, -2.4);
    placeNpc(state, 'smith', 952, 1708, -0.5);
    // Park the wind cart on the open south-west edge of the plaza so
    // the vehicle reads clearly in the cover frame.
    state.vehicles.cart.x = 1052;
    state.vehicles.cart.y = 1762;
    state.vehicles.cart.angle = -0.45;
  } else if (shotName === 'map') {
    // Full map overlay over the town: whole valley, labelled
    // landmarks, dashed route from the player to the lighthouse.
    lightBeacons(state, ['bridge']);
    state.player.x = 1020;
    state.player.y = 1575;
    state.player.angle = -Math.PI / 2;
    state.coinsCollected = 14;
    state.starsCollected = 1;
    state.mapOpen = true;
    placeNpc(state, 'mira', 1108, 1492, 2.2);
  } else if (shotName === 'harbor') {
    // Rowing across the bay toward the lit lighthouse, docks and
    // harbor cottages behind, quest panel showing 2 of 5.
    lightBeacons(state, ['bridge', 'lighthouse']);
    state.player.x = 700;
    state.player.y = 2318;
    state.player.angle = -2.25; // facing north-west, toward the lighthouse
    state.player.vehicle = 'boat';
    state.vehicles.boat.x = state.player.x;
    state.vehicles.boat.y = state.player.y;
    state.vehicles.boat.angle = -2.25;
    state.coinsCollected = 23;
    state.starsCollected = 2;
    placeNpc(state, 'fisher', 590, 2195, 1.2);
    placeNpc(state, 'baker', 905, 1505, 0.4);
    // Camera nudged north so lighthouse, docks and boat share the frame.
    state.camera.x = 640;
    state.camera.y = 2140;
    return;
  } else if (shotName === 'summit') {
    // The summit fire just lit: all five beacons burning, sparks in
    // the air, banner telling the player to return to Mira.
    lightBeacons(state, ['lighthouse', 'windmill', 'shrine', 'bridge', 'summit']);
    state.quest.stage = 2;
    state.player.x = 2958;
    state.player.y = 600;
    state.player.angle = -0.55; // facing the summit beacon
    state.coinsCollected = 47;
    state.starsCollected = 5;
    placeNpc(state, 'guide', 2905, 690, -0.9);
    showBanner(state, 'All five beacons lit!', 'Return to Keeper Mira in Lantern Town', 60);
    // Frozen celebration sparks around the summit fire.
    burstParticles(state, 3045, 428, {
      count: 90, color: ['#ffd76a', '#ffb347', '#fff3c4', '#ff8c5a', '#8fd0ff'],
      speed: 300, life: 2.4, size: 5.5, gravity: 60,
    });
    burstParticles(state, 3045, 470, {
      count: 50, color: ['#ffb3d9', '#b8f0a0', '#ffffff'],
      speed: 210, life: 2.2, size: 4.5, gravity: 60,
    });
    // Age the bursts slightly so the sparks have spread out.
    for (const particle of state.particles) {
      particle.bornAt = state.time - 0.55;
      particle.x += particle.vx * 0.55;
      particle.y += particle.vy * 0.55;
    }
    state.camera.x = 2985;
    state.camera.y = 590;
    return;
  } else {
    return;
  }
  centreCamera(state);
}
