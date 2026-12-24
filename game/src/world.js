// world.js — Lantern Vale simulation: state, terrain, quest, movement.
// This module owns everything that *happens* and nothing about how it
// looks; render.js reads the state, main.js feeds input and plays
// sounds for emitted events. Quest chain: stage 0 talk to Keeper
// Mira, stage 1 light the five beacons in any order (foot / wind
// cart / rowboat), stage 2 return to Mira, stage 3 won.

import {
  WORLD, DISTRICTS, SEA_SHORE, RIVER_PATH, RIVER_WIDTH, BRIDGES, DOCKS,
  ROAD_NODES, ROAD_EDGES, BEACONS, HOUSES, CLOCK_TOWER, MARKET_STALLS,
  WHEAT_FIELDS, MOUNTAIN_PEAKS, PLAYER_START, MIRA_HOME, CART_START,
  BOAT_START, TUNING, roadNodeById,
} from './config.js';
import {
  makeRng, clamp, distanceBetween, distanceSquared, distanceToPolyline,
  turnToward, wrapAngle,
} from './random.js';

// --- Terrain queries: pure functions shared by collision, world
// generation and the renderer; keep them cheap and side-effect free.

/** Y coordinate of the sea shore at a given x (linear interpolation). */
export function seaShoreYAt(x) {
  if (x <= SEA_SHORE[0].x) return SEA_SHORE[0].y;
  for (let i = 0; i + 1 < SEA_SHORE.length; i += 1) {
    const a = SEA_SHORE[i];
    const b = SEA_SHORE[i + 1];
    if (x <= b.x) {
      const t = (x - a.x) / (b.x - a.x);
      return a.y + (b.y - a.y) * t;
    }
  }
  return SEA_SHORE[SEA_SHORE.length - 1].y;
}

/** True if the point is open water (sea or river), ignoring decks. */
export function isOpenWater(x, y) {
  if (y > seaShoreYAt(x) && x < 1980) return true;
  return distanceToPolyline(x, y, RIVER_PATH) < RIVER_WIDTH / 2;
}

/** True if the point is on a bridge deck or a dock (walkable over water). */
export function isOnDeck(x, y) {
  for (const deck of [...BRIDGES, ...DOCKS]) {
    if (x >= deck.x && x <= deck.x + deck.width &&
        y >= deck.y && y <= deck.y + deck.height) {
      return true;
    }
  }
  return false;
}

/** Water for gameplay purposes: open water that is not covered by a deck. */
export function isWaterAt(x, y) {
  return isOpenWater(x, y) && !isOnDeck(x, y);
}

/** Distance from a point to the nearest road centre line. */
export function distanceToRoad(x, y) {
  let best = Infinity;
  for (const [fromId, toId] of ROAD_EDGES) {
    const a = roadNodeById(fromId);
    const b = roadNodeById(toId);
    const d = distanceToPolyline(x, y, [a, b]);
    if (d < best) best = d;
  }
  return best;
}

function insideRect(x, y, rect, padding) {
  return x >= rect.x - padding && x <= rect.x + rect.width + padding &&
         y >= rect.y - padding && y <= rect.y + rect.height + padding;
}

/**
 * Which district's ground a point belongs to, for terrain painting and
 * enemy placement. Returns a district id or 'meadow' for open grass.
 * Frostpeak and Pinewood win over nearer districts because their
 * snow / dark forest should read clearly from far away.
 */
export function terrainKindAt(x, y) {
  if (isWaterAt(x, y)) return 'water';
  let best = null;
  let bestScore = Infinity;
  for (const district of DISTRICTS) {
    const d = distanceBetween(x, y, district.x, district.y);
    const score = d / district.radius;
    if (score < 1 && score < bestScore) {
      best = district.id;
      bestScore = score;
    }
  }
  return best || 'meadow';
}

// --- World generation: seeded scatter that rejects spots blocking
// roads, doors, bridges or the quest route. Identical every load.

const NPC_DEFINITIONS = [
  {
    id: 'mira', name: 'Keeper Mira', home: MIRA_HOME, wanderRadius: 60,
    coat: '#7a4a8c', hat: '#4a2f5e', skin: '#f0c8a0',
    lines: ['The beacons keep the valley safe after dark.'],
  },
  {
    id: 'baker', name: 'Baker Bram', home: { x: 905, y: 1520 }, wanderRadius: 130,
    coat: '#c94f4f', hat: '#f2e3c2', skin: '#e8b088',
    lines: ['Fresh honey buns! Mind the cart, traveller.', 'Mira worries about the dark. Light those beacons!'],
  },
  {
    id: 'fisher', name: 'Fisher Wren', home: { x: 660, y: 2055 }, wanderRadius: 120,
    coat: '#3f7d8c', hat: '#d98a2b', skin: '#c98a5e',
    lines: ['The rowboat is yours if you need the water.', 'Lighthouse first, I say. Ships need it most.'],
  },
  {
    id: 'herbalist', name: 'Herbalist Sella', home: { x: 800, y: 830 }, wanderRadius: 150,
    coat: '#5d7d3a', hat: '#3f5a2a', skin: '#f0c8a0',
    lines: ['Slimes bounce around the shrine path. Swing your lantern!', 'Pine resin makes the brightest flame.'],
  },
  {
    id: 'farmer', name: 'Farmer Otis', home: { x: 2400, y: 1700 }, wanderRadius: 170,
    coat: '#d98a2b', hat: '#e8d44d', skin: '#e8b088',
    lines: ['Windmill lamp guides the harvest carts home.', 'Coins glint in the wheat if you look.'],
  },
  {
    id: 'child', name: 'Pip', home: { x: 1120, y: 1620 }, wanderRadius: 160,
    coat: '#3f6d8e', hat: '#c94f4f', skin: '#f4d0a8', small: true,
    lines: ['I counted five beacons! Can you light them all?', 'The wind cart goes WHOOSH down the lane.'],
  },
  {
    id: 'smith', name: 'Smith Alba', home: { x: 1240, y: 1660 }, wanderRadius: 110,
    coat: '#6b4a2f', hat: '#3a3a42', skin: '#c98a5e',
    lines: ['Bridge lantern first — the river mist is thick.', 'Shift to sprint, but watch your stamina.'],
  },
  {
    id: 'guide', name: 'Guide Fen', home: { x: 2900, y: 900 }, wanderRadius: 130,
    coat: '#4a5a6e', hat: '#dfe9ee', skin: '#f0c8a0',
    lines: ['Wolves prowl the snowline. Keep your lantern up.', 'The summit view is worth every step.'],
  },
];

function scatterTrees(rng) {
  const trees = [];
  // Each zone asks for a number of trees of a kind; placement rejects
  // water, roads, buildings, fields and the town square so paths and
  // sight-lines stay open.
  const zones = [
    { kind: 'pine', count: 210, cx: 700, cy: 650, radius: 620 },
    { kind: 'snow-pine', count: 85, cx: 3030, cy: 620, radius: 600 },
    { kind: 'oak', count: 120, cx: 1500, cy: 1250, radius: 1250 },
    { kind: 'oak', count: 26, cx: 600, cy: 1950, radius: 420 },
    { kind: 'oak', count: 22, cx: 2480, cy: 1640, radius: 560 },
    { kind: 'pine', count: 40, cx: 1500, cy: 480, radius: 700 },
  ];
  for (const zone of zones) {
    let placed = 0;
    let attempts = 0;
    while (placed < zone.count && attempts < zone.count * 14) {
      attempts += 1;
      const point = rng.pointInDisc(zone.cx, zone.cy, zone.radius);
      if (point.x < 70 || point.y < 70 ||
          point.x > WORLD.width - 70 || point.y > WORLD.height - 70) continue;
      if (isWaterAt(point.x, point.y) || isOnDeck(point.x, point.y)) continue;
      if (distanceToRoad(point.x, point.y) < 58) continue;
      if (distanceBetween(point.x, point.y, 1020, 1540) < 300) continue; // square
      if (HOUSES.some((house) => insideRect(point.x, point.y, house, 46))) continue;
      if (WHEAT_FIELDS.some((field) => insideRect(point.x, point.y, field, 24))) continue;
      if (BEACONS.some((b) => distanceBetween(point.x, point.y, b.x, b.y) < 95)) continue;
      if (trees.some((t) => distanceSquared(point.x, point.y, t.x, t.y) < 52 * 52)) continue;
      trees.push({
        x: point.x, y: point.y, kind: zone.kind,
        scale: rng.range(0.85, 1.35), seed: rng(),
      });
      placed += 1;
    }
  }
  return trees;
}

function scatterDecor(rng) {
  const decor = [];
  const kinds = [
    { kind: 'flower', count: 300, cx: 1600, cy: 1400, radius: 1450 },
    { kind: 'grass', count: 460, cx: 1600, cy: 1400, radius: 1500 },
    { kind: 'rock', count: 80, cx: 1900, cy: 1100, radius: 1400 },
    { kind: 'mushroom', count: 60, cx: 700, cy: 650, radius: 540 },
    { kind: 'snow-sparkle', count: 120, cx: 3030, cy: 600, radius: 540 },
  ];
  for (const zone of kinds) {
    for (let i = 0; i < zone.count; i += 1) {
      const point = rng.pointInDisc(zone.cx, zone.cy, zone.radius);
      if (point.x < 40 || point.y < 40 ||
          point.x > WORLD.width - 40 || point.y > WORLD.height - 40) continue;
      if (isWaterAt(point.x, point.y)) continue;
      decor.push({ x: point.x, y: point.y, kind: zone.kind, seed: rng() });
    }
  }
  // Wheat tufts inside the Sunfield blocks.
  for (const field of WHEAT_FIELDS) {
    for (let i = 0; i < 90; i += 1) {
      decor.push({
        x: rng.range(field.x + 14, field.x + field.width - 14),
        y: rng.range(field.y + 14, field.y + field.height - 14),
        kind: 'wheat', seed: rng(),
      });
    }
  }
  // Lily pads and reeds on the water and along the shore.
  for (let i = 0; i < 46; i += 1) {
    const point = rng.pointInDisc(900, 2380, 620);
    if (isOpenWater(point.x, point.y)) {
      decor.push({ x: point.x, y: point.y, kind: 'lily', seed: rng() });
    }
  }
  return decor;
}

function scatterCoins(rng) {
  const coins = [];
  // Half the coins line the roads (rewarding travel), half hide in
  // meadows, fields and forest clearings.
  for (let i = 0; i < TUNING.coinCount; i += 1) {
    let point;
    if (i % 2 === 0) {
      const edge = rng.pick(ROAD_EDGES);
      const a = roadNodeById(edge[0]);
      const b = roadNodeById(edge[1]);
      const t = rng.range(0.08, 0.92);
      point = {
        x: a.x + (b.x - a.x) * t + rng.range(-46, 46),
        y: a.y + (b.y - a.y) * t + rng.range(-46, 46),
      };
    } else {
      const district = rng.pick(DISTRICTS);
      point = rng.pointInDisc(district.x, district.y, district.radius * 0.9);
    }
    if (isWaterAt(point.x, point.y)) continue;
    coins.push({ x: point.x, y: point.y, taken: false, seed: rng() });
  }
  // Stars are rarer: one near each beacon and a few at pretty spots.
  const starSpots = [
    ...BEACONS.map((beacon) => ({ x: beacon.x + 70, y: beacon.y + 55 })),
    { x: 1020, y: 1210 }, { x: 1790, y: 1470 }, { x: 585, y: 2285 },
    { x: 1500, y: 900 }, { x: 2200, y: 2100 }, { x: 340, y: 1500 },
    { x: 3150, y: 1150 },
  ];
  const stars = starSpots.slice(0, TUNING.starCount).map((spot) => ({
    x: spot.x, y: spot.y, taken: false, seed: rng(),
  }));
  return { coins, stars };
}

function createEnemies(rng) {
  const enemies = [];
  const groups = [
    { kind: 'slime', count: 5, cx: 760, cy: 760, radius: 330, hp: 1 },
    { kind: 'slime', count: 2, cx: 2350, cy: 1900, radius: 260, hp: 1 },
    { kind: 'wolf', count: 4, cx: 2980, cy: 760, radius: 340, hp: 2 },
    { kind: 'slime', count: 2, cx: 1500, cy: 1050, radius: 240, hp: 1 },
  ];
  for (const group of groups) {
    for (let i = 0; i < group.count; i += 1) {
      let point = rng.pointInDisc(group.cx, group.cy, group.radius);
      let guard = 0;
      while ((isWaterAt(point.x, point.y) || distanceToRoad(point.x, point.y) < 70) && guard < 30) {
        point = rng.pointInDisc(group.cx, group.cy, group.radius);
        guard += 1;
      }
      enemies.push({
        kind: group.kind, x: point.x, y: point.y,
        homeX: point.x, homeY: point.y,
        hp: group.hp, maxHp: group.hp,
        angle: rng.range(0, Math.PI * 2),
        wanderAngle: rng.range(0, Math.PI * 2),
        wanderTimer: rng.range(1, 3),
        hitFlash: 0, knockX: 0, knockY: 0, seed: rng(),
      });
    }
  }
  return enemies;
}

// --- State creation.

export function createWorld(seed = 20261224) {
  const rng = makeRng(seed);
  const { coins, stars } = scatterCoins(rng);
  const state = {
    seed,
    // Separate RNG for runtime effects so world generation order can
    // never be disturbed by gameplay.
    fxRng: makeRng(seed ^ 0x9e3779b9),
    time: 0,               // seconds of play (paused on title/pause)
    timeOfDay: 0.42,       // 0 midnight, 0.25 dawn, 0.5 noon, 0.75 dusk
    started: false,
    paused: false,
    mapOpen: false,
    muted: false,
    shotMode: null,        // set by shots.js for screenshot scenes
    view: { width: 1280, height: 720 },
    camera: { x: PLAYER_START.x, y: PLAYER_START.y },
    player: {
      x: PLAYER_START.x, y: PLAYER_START.y,
      vx: 0, vy: 0,
      angle: -Math.PI / 2,       // facing north, toward Mira and the tower
      walkPhase: 0,
      moving: false,
      sprinting: false,
      stamina: 1,
      hearts: TUNING.maxHearts,
      hurtTimer: 0,
      swingTimer: 0,
      swingCooldown: 0,
      vehicle: null,             // null | 'cart' | 'boat'
      stepTimer: 0,
    },
    clickTarget: null,
    quest: {
      stage: 0,
      targetBeaconId: null,
      startedAt: 0,
      finishedAt: null,
    },
    beacons: BEACONS.map((beacon) => ({ ...beacon, lit: false, litAt: null })),
    vehicles: {
      cart: { kind: 'cart', x: CART_START.x, y: CART_START.y, angle: CART_START.angle, speed: 0 },
      boat: { kind: 'boat', x: BOAT_START.x, y: BOAT_START.y, angle: BOAT_START.angle, speed: 0 },
    },
    npcs: NPC_DEFINITIONS.map((definition) => ({
      ...definition,
      x: definition.home.x, y: definition.home.y,
      angle: Math.PI / 2,
      walkPhase: rng.range(0, 6),
      targetX: definition.home.x, targetY: definition.home.y,
      pauseTimer: rng.range(0.5, 2.5),
      lineIndex: 0,
      bubbleTimer: 0,
    })),
    enemies: createEnemies(rng),
    trees: scatterTrees(rng),
    decor: scatterDecor(rng),
    coins,
    stars,
    coinsCollected: 0,
    starsCollected: 0,
    particles: [],
    floaters: [],          // rising "+1" style text labels
    banner: null,          // { text, subtext, until }
    dialog: null,          // { speaker, text, until }
    routeCache: { key: '', points: [] },
  };
  return state;
}

// --- Quest helpers.

export function litBeaconCount(state) {
  return state.beacons.filter((beacon) => beacon.lit).length;
}

/**
 * The current quest destination: Mira, then the nearest unlit beacon,
 * then Mira again. The HUD panel, minimap marker, map route and the
 * dotted ground trail all read this one function.
 */
export function questTarget(state) {
  const { stage } = state.quest;
  if (stage === 0) {
    return { x: MIRA_HOME.x, y: MIRA_HOME.y, label: 'Keeper Mira', nodeId: 'town-square' };
  }
  if (stage === 1) {
    let nearest = null;
    let nearestDistance = Infinity;
    for (const beacon of state.beacons) {
      if (beacon.lit) continue;
      const d = distanceBetween(state.player.x, state.player.y, beacon.x, beacon.y);
      if (d < nearestDistance) {
        nearestDistance = d;
        nearest = beacon;
      }
    }
    if (nearest) {
      state.quest.targetBeaconId = nearest.id;
      return { x: nearest.x, y: nearest.y, label: nearest.name, nodeId: nearest.nodeId, beaconId: nearest.id };
    }
  }
  if (stage === 2) {
    return { x: MIRA_HOME.x, y: MIRA_HOME.y, label: 'Keeper Mira', nodeId: 'town-square' };
  }
  return null;
}

/** Human-readable objective line for the HUD quest panel. */
export function questObjectiveText(state) {
  const lit = litBeaconCount(state);
  switch (state.quest.stage) {
    case 0: return 'Talk to Keeper Mira in the square';
    case 1: return `Light the beacons  ${lit}/5`;
    case 2: return 'All five beacons lit — return to Mira';
    default: return 'The valley glows again. Thank you!';
  }
}

// Shortest path over the road graph (Dijkstra; the graph is tiny).
function roadPath(fromNodeId, toNodeId) {
  if (fromNodeId === toNodeId) return [fromNodeId];
  const distances = new Map(ROAD_NODES.map((node) => [node.id, Infinity]));
  const previous = new Map();
  const visited = new Set();
  distances.set(fromNodeId, 0);
  while (visited.size < ROAD_NODES.length) {
    let current = null;
    let best = Infinity;
    for (const node of ROAD_NODES) {
      if (!visited.has(node.id) && distances.get(node.id) < best) {
        best = distances.get(node.id);
        current = node.id;
      }
    }
    if (current === null) break;
    if (current === toNodeId) break;
    visited.add(current);
    const currentNode = roadNodeById(current);
    for (const [a, b] of ROAD_EDGES) {
      const neighbour = a === current ? b : (b === current ? a : null);
      if (!neighbour || visited.has(neighbour)) continue;
      const neighbourNode = roadNodeById(neighbour);
      const cost = distanceBetween(currentNode.x, currentNode.y, neighbourNode.x, neighbourNode.y);
      if (distances.get(current) + cost < distances.get(neighbour)) {
        distances.set(neighbour, distances.get(current) + cost);
        previous.set(neighbour, current);
      }
    }
  }
  const path = [toNodeId];
  let cursor = toNodeId;
  while (cursor !== fromNodeId && previous.has(cursor)) {
    cursor = previous.get(cursor);
    path.unshift(cursor);
  }
  return path;
}

function nearestRoadNode(x, y) {
  let best = ROAD_NODES[0];
  let bestDistance = Infinity;
  for (const node of ROAD_NODES) {
    const d = distanceSquared(x, y, node.x, node.y);
    if (d < bestDistance) {
      bestDistance = d;
      best = node;
    }
  }
  return best;
}

/**
 * Polyline from the player to the quest target, following roads.
 * Cached by (target, nearest node) so the map can redraw every frame
 * without re-running Dijkstra.
 */
export function routeToTarget(state) {
  const target = questTarget(state);
  if (!target) return [];
  const startNode = nearestRoadNode(state.player.x, state.player.y);
  const key = `${target.label}|${startNode.id}`;
  if (state.routeCache.key !== key) {
    const nodeIds = roadPath(startNode.id, target.nodeId);
    const points = nodeIds.map((id) => {
      const node = roadNodeById(id);
      return { x: node.x, y: node.y };
    });
    points.push({ x: target.x, y: target.y });
    state.routeCache = { key, points };
  }
  return [{ x: state.player.x, y: state.player.y }, ...state.routeCache.points];
}

// --- Interaction.

export function showBanner(state, text, subtext = '', seconds = 3.4) {
  state.banner = { text, subtext, until: state.time + seconds };
}

export function showDialog(state, speaker, text, seconds = 4.2) {
  state.dialog = { speaker, text, until: state.time + seconds };
}

export function addFloater(state, x, y, text, color = '#ffe9a8') {
  state.floaters.push({ x, y, text, color, bornAt: state.time });
}

export function burstParticles(state, x, y, options = {}) {
  const {
    count = 26, color = '#ffd76a', speed = 150, life = 0.9,
    gravity = -40, size = 4, spread = Math.PI * 2, baseAngle = -Math.PI / 2,
  } = options;
  for (let i = 0; i < count; i += 1) {
    const angle = baseAngle + (state.fxRng() - 0.5) * spread;
    const velocity = speed * state.fxRng.range(0.35, 1);
    state.particles.push({
      x, y,
      vx: Math.cos(angle) * velocity,
      vy: Math.sin(angle) * velocity,
      bornAt: state.time,
      life: life * state.fxRng.range(0.6, 1.15),
      color: Array.isArray(color) ? state.fxRng.pick(color) : color,
      size: size * state.fxRng.range(0.6, 1.3),
      gravity,
    });
  }
}

/**
 * What pressing E would do right now, or null. The HUD shows the
 * prompt text; tryInteract performs the action. Keeping the decision
 * in one place means the prompt can never promise something else.
 */
export function nearestInteractable(state) {
  const player = state.player;
  if (player.vehicle) {
    return {
      kind: 'dismount',
      label: player.vehicle === 'cart' ? 'Hop off the wind cart' : 'Step ashore from the rowboat',
    };
  }
  const candidates = [];
  for (const npc of state.npcs) {
    const d = distanceBetween(player.x, player.y, npc.x, npc.y);
    if (d < TUNING.interactRange) {
      candidates.push({
        kind: 'npc', npc, distance: d,
        label: npc.id === 'mira' && state.quest.stage !== 1
          ? 'Talk to Keeper Mira'
          : `Talk to ${npc.name}`,
      });
    }
  }
  for (const beacon of state.beacons) {
    if (beacon.lit) continue;
    const d = distanceBetween(player.x, player.y, beacon.x, beacon.y);
    if (d < TUNING.interactRange + 26) {
      candidates.push({
        kind: 'beacon', beacon, distance: d,
        label: state.quest.stage >= 1
          ? `Light the ${beacon.shortName} beacon`
          : `The ${beacon.shortName} beacon is dark`,
      });
    }
  }
  for (const vehicle of [state.vehicles.cart, state.vehicles.boat]) {
    const d = distanceBetween(player.x, player.y, vehicle.x, vehicle.y);
    if (d < TUNING.interactRange + 14) {
      candidates.push({
        kind: 'vehicle', vehicle, distance: d,
        label: vehicle.kind === 'cart' ? 'Ride the wind cart' : 'Row the boat',
      });
    }
  }
  candidates.sort((a, b) => a.distance - b.distance);
  return candidates[0] || null;
}

function lightBeacon(state, beacon, events) {
  beacon.lit = true;
  beacon.litAt = state.time;
  const lit = litBeaconCount(state);
  burstParticles(state, beacon.x, beacon.y - 46, {
    count: 64, color: ['#ffd76a', '#ffb347', '#fff3c4', '#ff8c5a'],
    speed: 230, life: 1.25, size: 5,
  });
  addFloater(state, beacon.x, beacon.y - 92, `${beacon.shortName} lit!`, '#ffd76a');
  events.push('beacon');
  if (lit >= 5) {
    state.quest.stage = 2;
    showBanner(state, 'All five beacons lit!', 'Return to Keeper Mira in Lantern Town', 4.5);
  } else {
    showBanner(state, `${beacon.name} lit`, `Beacons burning: ${lit} of 5`, 3.2);
  }
}

function talkToNpc(state, npc, events) {
  events.push('talk');
  npc.bubbleTimer = 3.2;
  if (npc.id === 'mira') {
    if (state.quest.stage === 0) {
      state.quest.stage = 1;
      state.quest.startedAt = state.time;
      showDialog(state, 'Keeper Mira',
        'Traveller, the five beacons have gone dark. Take this lamp oil, light them all — lighthouse, windmill, shrine, bridge and summit — then come back to me.', 6.5);
      showBanner(state, 'Quest: Light the Five Beacons', 'Follow the golden route dots, or press M for the map', 4);
      return;
    }
    if (state.quest.stage === 2) {
      state.quest.stage = 3;
      state.quest.finishedAt = state.time;
      events.push('win');
      // Fireworks over the square.
      for (let i = 0; i < 5; i += 1) {
        burstParticles(state, 1020 + (i - 2) * 150, 1320 - Math.abs(i - 2) * 40, {
          count: 46, color: ['#ffd76a', '#ff8c5a', '#8fd0ff', '#b8f0a0', '#ffb3d9'],
          speed: 260, life: 1.6, size: 5, gravity: 130,
        });
      }
      showDialog(state, 'Keeper Mira',
        'Look at the valley glow! Every road home is lit tonight, thanks to you.', 6);
      return;
    }
    const lit = litBeaconCount(state);
    showDialog(state, 'Keeper Mira',
      lit === 0
        ? 'The nearest beacon is the bridge lantern, east across the river. The cart by the square is faster than boots!'
        : `${lit} of five burning — I can see them from the tower. Keep going!`, 4.5);
    return;
  }
  const line = npc.lines[npc.lineIndex % npc.lines.length];
  npc.lineIndex += 1;
  showDialog(state, npc.name, line, 4.2);
}

/** Perform the current E-key interaction. Returns true if it did something. */
export function tryInteract(state, events) {
  const player = state.player;
  const target = nearestInteractable(state);
  if (!target) return false;

  if (target.kind === 'dismount') {
    const vehicle = state.vehicles[player.vehicle];
    // Step off to the side; for the boat, find the nearest dry spot
    // (dock or shore) within a short search ring.
    let placed = null;
    for (let ring = 44; ring <= 120 && !placed; ring += 19) {
      for (let step = 0; step < 12; step += 1) {
        const angle = (step / 12) * Math.PI * 2;
        const x = vehicle.x + Math.cos(angle) * ring;
        const y = vehicle.y + Math.sin(angle) * ring;
        if (canStandAt(state, x, y, 'foot')) {
          placed = { x, y };
          break;
        }
      }
    }
    if (!placed) {
      showBanner(state, 'No dry ground nearby', 'Row closer to a dock or the shore', 2.2);
      return false;
    }
    player.x = placed.x;
    player.y = placed.y;
    player.vehicle = null;
    player.vx = 0;
    player.vy = 0;
    events.push('dismount');
    return true;
  }

  if (target.kind === 'vehicle') {
    player.vehicle = target.vehicle.kind;
    player.x = target.vehicle.x;
    player.y = target.vehicle.y;
    player.angle = target.vehicle.angle;
    state.clickTarget = null;
    events.push('mount');
    showBanner(state,
      target.vehicle.kind === 'cart' ? 'Wind cart' : 'Rowboat',
      target.vehicle.kind === 'cart'
        ? 'Faster on land. Press E to hop off.'
        : 'Faster on water. Press E near shore to step off.',
      2.4);
    return true;
  }

  if (target.kind === 'npc') {
    talkToNpc(state, target.npc, events);
    return true;
  }

  if (target.kind === 'beacon') {
    if (state.quest.stage === 0) {
      showDialog(state, 'A cold beacon',
        'It needs lamp oil. Keeper Mira in Lantern Town keeps the stores.', 3.6);
      events.push('talk');
      return true;
    }
    lightBeacon(state, target.beacon, events);
    return true;
  }
  return false;
}

/** Lantern swing: a short arc in the facing direction that scares off
 *  slimes and wolves. Also triggered by clicking near an enemy. */
export function trySwing(state, events) {
  const player = state.player;
  if (player.vehicle || player.swingCooldown > 0) return false;
  player.swingTimer = 0.24;
  player.swingCooldown = TUNING.swingCooldown;
  events.push('swing');
  let hitAny = false;
  for (const enemy of state.enemies) {
    if (enemy.hp <= 0) continue;
    const d = distanceBetween(player.x, player.y, enemy.x, enemy.y);
    if (d > TUNING.swingRange + 18) continue;
    const angleTo = Math.atan2(enemy.y - player.y, enemy.x - player.x);
    if (Math.abs(wrapAngle(angleTo - player.angle)) > 1.25 && d > 34) continue;
    enemy.hp -= 1;
    enemy.hitFlash = 0.22;
    enemy.knockX = Math.cos(angleTo) * 330;
    enemy.knockY = Math.sin(angleTo) * 330;
    hitAny = true;
    burstParticles(state, enemy.x, enemy.y - 14, {
      count: 14, color: ['#ffd76a', '#fff3c4'], speed: 170, life: 0.55, size: 4,
    });
    if (enemy.hp <= 0) {
      events.push('defeat');
      addFloater(state, enemy.x, enemy.y - 44, '+3 coins', '#ffe9a8');
      state.coinsCollected += 3;
      burstParticles(state, enemy.x, enemy.y - 12, {
        count: 30, color: enemy.kind === 'slime' ? ['#8fe08a', '#c8f7b8'] : ['#cfd8e2', '#ffffff'],
        speed: 200, life: 0.8, size: 5,
      });
    }
  }
  if (hitAny) events.push('hit');
  return true;
}

// --- Collision.

/**
 * Can the player (radius ~16) stand at this point?
 * mode 'foot'/'cart' need dry land or a deck; mode 'boat' needs open
 * water (decks count as obstacles so the boat cannot sail over docks).
 */
export function canStandAt(state, x, y, mode) {
  if (x < WORLD.margin || y < WORLD.margin ||
      x > WORLD.width - WORLD.margin || y > WORLD.height - WORLD.margin) {
    return false;
  }
  const water = isWaterAt(x, y);
  if (mode === 'boat') {
    if (!isOpenWater(x, y) || isOnDeck(x, y)) return false;
  } else if (water) {
    return false;
  }
  // Buildings and stalls are solid for everyone on land.
  if (mode !== 'boat') {
    for (const house of HOUSES) {
      if (insideRect(x, y, house, 12)) return false;
    }
    if (insideRect(x, y, CLOCK_TOWER, 10)) return false;
    for (const stall of MARKET_STALLS) {
      if (distanceSquared(x, y, stall.x, stall.y) < 40 * 40) return false;
    }
    for (const peak of MOUNTAIN_PEAKS) {
      const r = peak.size * 0.34;
      if (distanceSquared(x, y, peak.x, peak.y) < r * r) return false;
    }
    // Beacon structures have a solid core; you light them from beside.
    for (const beacon of state.beacons) {
      const r = beacon.kind === 'lighthouse' ? 40 : 30;
      if (distanceSquared(x, y, beacon.x, beacon.y) < r * r) return false;
    }
    // Tree trunks. 500 trees, checked only when close — cheap enough.
    for (const tree of state.trees) {
      const dx = tree.x - x;
      if (dx > 30 || dx < -30) continue;
      const dy = tree.y - y;
      if (dy > 30 || dy < -30) continue;
      if (dx * dx + dy * dy < 17 * 17) return false;
    }
  }
  return true;
}

// Move with axis-separated sliding so the player glides along walls,
// tree lines and shorelines instead of sticking to them.
function moveWithCollision(state, entity, dx, dy, mode) {
  if (canStandAt(state, entity.x + dx, entity.y, mode)) entity.x += dx;
  if (canStandAt(state, entity.x, entity.y + dy, mode)) entity.y += dy;
}

// --- Per-frame simulation. input: { axisX, axisY, sprint };
// events: array the caller drains for sound effects.

function updatePlayer(state, input, dt, events) {
  const player = state.player;
  player.swingCooldown = Math.max(0, player.swingCooldown - dt);
  player.swingTimer = Math.max(0, player.swingTimer - dt);
  player.hurtTimer = Math.max(0, player.hurtTimer - dt);

  let axisX = input.axisX;
  let axisY = input.axisY;
  const keyboardMoving = axisX !== 0 || axisY !== 0;

  // Click-to-move: steer toward the marker until arrival or a key press.
  if (!keyboardMoving && state.clickTarget) {
    const dx = state.clickTarget.x - player.x;
    const dy = state.clickTarget.y - player.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 14) {
      state.clickTarget = null;
    } else {
      axisX = dx / d;
      axisY = dy / d;
    }
  } else if (keyboardMoving) {
    state.clickTarget = null;
  }

  const length = Math.sqrt(axisX * axisX + axisY * axisY);
  player.moving = length > 0.01;
  if (!player.moving) {
    player.vx = 0;
    player.vy = 0;
    player.stamina = clamp(player.stamina + dt * 0.32, 0, 1);
    return;
  }
  axisX /= length;
  axisY /= length;

  // Sprinting drains stamina; vehicles ignore stamina entirely.
  player.sprinting = false;
  let speed = TUNING.walkSpeed;
  if (player.vehicle === 'cart') speed = TUNING.cartSpeed;
  else if (player.vehicle === 'boat') speed = TUNING.boatSpeed;
  else if (input.sprint && player.stamina > 0.02) {
    speed = TUNING.sprintSpeed;
    player.sprinting = true;
    player.stamina = clamp(player.stamina - dt * 0.34, 0, 1);
  } else {
    player.stamina = clamp(player.stamina + dt * 0.2, 0, 1);
  }

  const wantedAngle = Math.atan2(axisY, axisX);
  player.angle = turnToward(player.angle, wantedAngle, dt * 14);
  player.vx = axisX * speed;
  player.vy = axisY * speed;

  const mode = player.vehicle === 'boat' ? 'boat' : 'foot';
  const beforeX = player.x;
  const beforeY = player.y;
  moveWithCollision(state, player, player.vx * dt, player.vy * dt, mode);

  // If click-to-move is fully blocked (e.g. clicked across the river),
  // give up on the marker instead of grinding against the shore.
  if (state.clickTarget &&
      Math.abs(player.x - beforeX) < 0.05 && Math.abs(player.y - beforeY) < 0.05) {
    state.clickTarget = null;
  }

  player.walkPhase += dt * (player.sprinting ? 13 : 9.5);

  if (player.vehicle) {
    const vehicle = state.vehicles[player.vehicle];
    vehicle.x = player.x;
    vehicle.y = player.y;
    vehicle.angle = turnToward(vehicle.angle, wantedAngle, dt * 5.5);
    vehicle.speed = speed;
    // Wake / dust trail particles.
    if (state.fxRng.chance(0.55)) {
      state.particles.push({
        x: player.x - Math.cos(vehicle.angle) * 30 + state.fxRng.range(-8, 8),
        y: player.y - Math.sin(vehicle.angle) * 30 + state.fxRng.range(-8, 8),
        vx: -Math.cos(vehicle.angle) * 26,
        vy: -Math.sin(vehicle.angle) * 26,
        bornAt: state.time, life: 0.7,
        color: player.vehicle === 'boat' ? 'rgba(220,245,255,0.85)' : 'rgba(214,192,150,0.8)',
        size: state.fxRng.range(3, 6), gravity: 0,
      });
    }
  } else {
    // Footstep sounds, timed to the walk cycle.
    player.stepTimer -= dt;
    if (player.stepTimer <= 0) {
      player.stepTimer = player.sprinting ? 0.27 : 0.36;
      events.push('step');
    }
  }
}

function updateNpcs(state, dt) {
  for (const npc of state.npcs) {
    npc.bubbleTimer = Math.max(0, npc.bubbleTimer - dt);
    const dx = npc.targetX - npc.x;
    const dy = npc.targetY - npc.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 8) {
      npc.pauseTimer -= dt;
      if (npc.pauseTimer <= 0) {
        npc.pauseTimer = state.fxRng.range(1.2, 3.6);
        const point = state.fxRng.pointInDisc(npc.home.x, npc.home.y, npc.wanderRadius);
        if (!isWaterAt(point.x, point.y) && distanceToRoad(point.x, point.y) > 6) {
          npc.targetX = point.x;
          npc.targetY = point.y;
        }
      }
    } else {
      const speed = npc.small ? 88 : 62;
      npc.x += (dx / d) * speed * dt;
      npc.y += (dy / d) * speed * dt;
      npc.angle = Math.atan2(dy, dx);
      npc.walkPhase += dt * 8;
    }
  }
}

function updateEnemies(state, dt, events) {
  const player = state.player;
  for (const enemy of state.enemies) {
    if (enemy.hp <= 0) continue;
    enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);

    // Knockback from lantern swings decays quickly.
    if (Math.abs(enemy.knockX) > 4 || Math.abs(enemy.knockY) > 4) {
      const nextX = enemy.x + enemy.knockX * dt;
      const nextY = enemy.y + enemy.knockY * dt;
      if (!isWaterAt(nextX, nextY)) {
        enemy.x = nextX;
        enemy.y = nextY;
      }
      enemy.knockX *= Math.pow(0.0018, dt);
      enemy.knockY *= Math.pow(0.0018, dt);
      continue;
    }

    const distanceToPlayer = distanceBetween(enemy.x, enemy.y, player.x, player.y);
    const aggroRange = enemy.kind === 'wolf' ? 300 : 240;
    let moveX = 0;
    let moveY = 0;
    let speed = 0;
    if (!player.vehicle && distanceToPlayer < aggroRange && state.quest.stage < 3) {
      // Chase, but give up if dragged too far from home.
      const homeDistance = distanceBetween(enemy.x, enemy.y, enemy.homeX, enemy.homeY);
      if (homeDistance < 520) {
        moveX = (player.x - enemy.x) / (distanceToPlayer || 1);
        moveY = (player.y - enemy.y) / (distanceToPlayer || 1);
        speed = enemy.kind === 'wolf' ? 148 : 96;
        enemy.angle = Math.atan2(moveY, moveX);
      }
    }
    if (speed === 0) {
      // Idle wander around home.
      enemy.wanderTimer -= dt;
      if (enemy.wanderTimer <= 0) {
        enemy.wanderTimer = state.fxRng.range(1.6, 3.8);
        enemy.wanderAngle = state.fxRng.range(0, Math.PI * 2);
      }
      const homeDistance = distanceBetween(enemy.x, enemy.y, enemy.homeX, enemy.homeY);
      if (homeDistance > 190) {
        enemy.wanderAngle = Math.atan2(enemy.homeY - enemy.y, enemy.homeX - enemy.x);
      }
      moveX = Math.cos(enemy.wanderAngle);
      moveY = Math.sin(enemy.wanderAngle);
      speed = 34;
      enemy.angle = enemy.wanderAngle;
    }

    const nextX = enemy.x + moveX * speed * dt;
    const nextY = enemy.y + moveY * speed * dt;
    if (!isWaterAt(nextX, nextY)) {
      enemy.x = nextX;
      enemy.y = nextY;
    } else {
      enemy.wanderAngle += Math.PI * 0.7;
    }

    // Touch damage with a generous invulnerability window.
    if (!player.vehicle && distanceToPlayer < 36 && player.hurtTimer <= 0 &&
        state.quest.stage < 3) {
      player.hearts -= 1;
      player.hurtTimer = TUNING.hurtCooldown;
      events.push('hurt');
      burstParticles(state, player.x, player.y - 20, {
        count: 16, color: ['#ff7a6a', '#ffc4b8'], speed: 160, life: 0.6, size: 4,
      });
      const pushAngle = Math.atan2(player.y - enemy.y, player.x - enemy.x);
      moveWithCollision(state, player, Math.cos(pushAngle) * 64, Math.sin(pushAngle) * 64, 'foot');
      if (player.hearts <= 0) {
        // Wake up back in town, hearts refilled, progress kept.
        player.hearts = TUNING.maxHearts;
        player.x = PLAYER_START.x;
        player.y = PLAYER_START.y;
        state.clickTarget = null;
        showBanner(state, 'You wake up in Lantern Town', 'Mira patched you up. The beacons still wait.', 3.6);
        events.push('respawn');
      } else {
        addFloater(state, player.x, player.y - 52, '-1 heart', '#ff9a8a');
      }
    }
  }
}

function updatePickups(state, events) {
  const player = state.player;
  for (const coin of state.coins) {
    if (coin.taken) continue;
    if (distanceSquared(player.x, player.y, coin.x, coin.y) < 30 * 30) {
      coin.taken = true;
      state.coinsCollected += 1;
      events.push('coin');
      addFloater(state, coin.x, coin.y - 26, '+1', '#ffe9a8');
      burstParticles(state, coin.x, coin.y - 8, {
        count: 8, color: ['#ffd76a', '#fff3c4'], speed: 90, life: 0.5, size: 3.5,
      });
    }
  }
  for (const star of state.stars) {
    if (star.taken) continue;
    if (distanceSquared(player.x, player.y, star.x, star.y) < 34 * 34) {
      star.taken = true;
      state.starsCollected += 1;
      events.push('star');
      if (player.hearts < TUNING.maxHearts) {
        player.hearts += 1;
        addFloater(state, star.x, star.y - 30, '+1 heart', '#ffb3d9');
      } else {
        state.coinsCollected += 5;
        addFloater(state, star.x, star.y - 30, '+5 coins', '#ffe9a8');
      }
      burstParticles(state, star.x, star.y - 10, {
        count: 22, color: ['#ffb3d9', '#ffd76a', '#ffffff'], speed: 150, life: 0.8, size: 4,
      });
    }
  }
}

/** Advance the simulation by dt seconds. */
export function updateWorld(state, input, dt, events) {
  if (!state.started || state.paused || state.mapOpen) return;
  state.time += dt;
  state.timeOfDay = (state.timeOfDay + dt / TUNING.dayLengthSeconds) % 1;

  updatePlayer(state, input, dt, events);
  updateNpcs(state, dt);
  updateEnemies(state, dt, events);
  updatePickups(state, events);

  // Camera follows the player, clamped so we never show outside the
  // world by more than a small margin.
  const halfW = state.view.width / 2;
  const halfH = state.view.height / 2;
  state.camera.x = clamp(state.player.x, halfW - 90, WORLD.width - halfW + 90);
  state.camera.y = clamp(state.player.y, halfH - 70, WORLD.height - halfH + 70);
  if (state.view.width >= WORLD.width) state.camera.x = WORLD.width / 2;
  if (state.view.height >= WORLD.height) state.camera.y = WORLD.height / 2;

  // Expire particles and floaters.
  state.particles = state.particles.filter(
    (particle) => state.time - particle.bornAt < particle.life,
  );
  state.floaters = state.floaters.filter(
    (floater) => state.time - floater.bornAt < 1.25,
  );
  if (state.banner && state.time > state.banner.until) state.banner = null;
  if (state.dialog && state.time > state.dialog.until) state.dialog = null;
}

/** Format seconds as m:ss for the win screen and HUD timer. */
export function formatTime(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
