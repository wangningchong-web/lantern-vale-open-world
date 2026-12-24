// render.js — all drawing for Lantern Vale. Static terrain is painted
// once onto an off-screen world-sized canvas; standing objects are
// y-sorted each frame (painter's algorithm); a day-cycle tint, lantern
// glows and a vignette finish the scene; the HUD is drawn last in
// screen space. No images are loaded — every shape is a canvas path.

import {
  WORLD, DISTRICTS, SEA_SHORE, RIVER_PATH, RIVER_WIDTH, BRIDGES, DOCKS,
  ROAD_EDGES, LANDMARKS, HOUSES, CLOCK_TOWER, MARKET_STALLS, WHEAT_FIELDS,
  MOUNTAIN_PEAKS, roadNodeById,
} from './config.js';
import {
  isOpenWater, litBeaconCount, questTarget, questObjectiveText,
  routeToTarget, nearestInteractable, formatTime,
} from './world.js';
import {
  makeRng, clamp, lerp, distanceBetween, polylineLength, pointAlongPolyline,
} from './random.js';

const HUD_FONT = '"Trebuchet MS", Verdana, Geneva, sans-serif';
const TITLE_FONT = 'Georgia, "Times New Roman", serif';

// --- Small canvas helpers.

function roundedRectPath(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.arcTo(x + width, y, x + width, y + r, r);
  ctx.lineTo(x + width, y + height - r);
  ctx.arcTo(x + width, y + height, x + width - r, y + height, r);
  ctx.lineTo(x + r, y + height);
  ctx.arcTo(x, y + height, x, y + height - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function panel(ctx, x, y, width, height, radius = 14) {
  ctx.save();
  ctx.shadowColor = 'rgba(20, 26, 18, 0.45)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  roundedRectPath(ctx, x, y, width, height, radius);
  ctx.fillStyle = 'rgba(28, 36, 30, 0.88)';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(255, 214, 130, 0.55)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();
}

function ellipse(ctx, x, y, radiusX, radiusY, fill) {
  ctx.beginPath();
  ctx.ellipse(x, y, radiusX, radiusY, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

function shadowEllipse(ctx, x, y, radiusX, radiusY) {
  ellipse(ctx, x, y, radiusX, radiusY, 'rgba(24, 38, 24, 0.28)');
}

function drawFlame(ctx, x, y, size, time, seed = 0) {
  // A teardrop flame with a brighter core, wobbling with time.
  const wobble = Math.sin(time * 9 + seed * 17) * size * 0.08;
  ctx.save();
  ctx.translate(x, y);
  const outer = ctx.createRadialGradient(0, 0, 1, 0, 0, size * 1.5);
  outer.addColorStop(0, 'rgba(255, 190, 80, 0.55)');
  outer.addColorStop(1, 'rgba(255, 140, 40, 0)');
  ctx.fillStyle = outer;
  ctx.beginPath();
  ctx.arc(0, 0, size * 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-size * 0.55, size * 0.5);
  ctx.quadraticCurveTo(-size * 0.6, -size * 0.35, wobble, -size * 1.15);
  ctx.quadraticCurveTo(size * 0.6, -size * 0.35, size * 0.55, size * 0.5);
  ctx.quadraticCurveTo(0, size * 0.78, -size * 0.55, size * 0.5);
  ctx.fillStyle = '#ff9a3c';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-size * 0.3, size * 0.45);
  ctx.quadraticCurveTo(-size * 0.3, -size * 0.1, wobble * 0.6, -size * 0.62);
  ctx.quadraticCurveTo(size * 0.3, -size * 0.1, size * 0.3, size * 0.45);
  ctx.quadraticCurveTo(0, size * 0.62, -size * 0.3, size * 0.45);
  ctx.fillStyle = '#ffe9a8';
  ctx.fill();
  ctx.restore();
}

function drawStarShape(ctx, x, y, radius, rotation, fill) {
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const r = i % 2 === 0 ? radius : radius * 0.46;
    const angle = rotation + (i / 10) * Math.PI * 2 - Math.PI / 2;
    const px = x + Math.cos(angle) * r;
    const py = y + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

// --- Static terrain pre-render.

function paintTerrain() {
  const canvas = document.createElement('canvas');
  canvas.width = WORLD.width;
  canvas.height = WORLD.height;
  const ctx = canvas.getContext('2d');
  const rng = makeRng(777001);

  // Base meadow with a gentle north-south gradient.
  const base = ctx.createLinearGradient(0, 0, 0, WORLD.height);
  base.addColorStop(0, '#86b45e');
  base.addColorStop(0.55, '#7cab54');
  base.addColorStop(1, '#8fb45e');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, WORLD.width, WORLD.height);

  // Large soft meadow patches so the grass never looks flat.
  const patchColors = ['rgba(255,255,220,0.07)', 'rgba(46,90,40,0.10)', 'rgba(190,220,120,0.10)'];
  for (let i = 0; i < 340; i += 1) {
    ellipse(ctx, rng.range(0, WORLD.width), rng.range(0, WORLD.height),
      rng.range(70, 260), rng.range(45, 150), rng.pick(patchColors));
  }

  // District ground tints (snow, dark forest floor, golden fields...).
  for (const district of DISTRICTS) {
    const gradient = ctx.createRadialGradient(
      district.x, district.y, district.radius * 0.15,
      district.x, district.y, district.radius * 1.25,
    );
    gradient.addColorStop(0, district.ground);
    gradient.addColorStop(0.75, district.ground);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.globalAlpha = district.id === 'frostpeak' ? 0.96 : 0.8;
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(district.x, district.y, district.radius * 1.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Extra snow drifts and icy patches on Frostpeak.
  for (let i = 0; i < 130; i += 1) {
    const point = rng.pointInDisc(3030, 600, 620);
    ellipse(ctx, point.x, point.y, rng.range(30, 110), rng.range(16, 50),
      rng.chance(0.5) ? 'rgba(255,255,255,0.5)' : 'rgba(180,205,225,0.35)');
  }
  // Forest floor mottling in Pinewood.
  for (let i = 0; i < 150; i += 1) {
    const point = rng.pointInDisc(700, 650, 580);
    ellipse(ctx, point.x, point.y, rng.range(26, 90), rng.range(16, 48),
      rng.chance(0.5) ? 'rgba(30,64,34,0.22)' : 'rgba(140,190,110,0.14)');
  }

  // Wheat fields with ploughed row stripes.
  for (const field of WHEAT_FIELDS) {
    ctx.fillStyle = '#d9b84f';
    roundedRectPath(ctx, field.x, field.y, field.width, field.height, 18);
    ctx.fill();
    ctx.save();
    roundedRectPath(ctx, field.x, field.y, field.width, field.height, 18);
    ctx.clip();
    for (let x = field.x + 8; x < field.x + field.width; x += 22) {
      ctx.strokeStyle = 'rgba(160,118,32,0.35)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(x, field.y);
      ctx.lineTo(x + 26, field.y + field.height);
      ctx.stroke();
    }
    for (let i = 0; i < 60; i += 1) {
      ellipse(ctx, rng.range(field.x, field.x + field.width),
        rng.range(field.y, field.y + field.height),
        rng.range(18, 52), rng.range(10, 26), 'rgba(255,236,160,0.20)');
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(122,90,32,0.55)';
    ctx.lineWidth = 3;
    roundedRectPath(ctx, field.x, field.y, field.width, field.height, 18);
    ctx.stroke();
  }

  // --- Water: sandy shore first, then sea, then river over its banks.
  const traceShore = () => {
    ctx.beginPath();
    ctx.moveTo(SEA_SHORE[0].x, SEA_SHORE[0].y);
    for (const point of SEA_SHORE.slice(1)) ctx.lineTo(point.x, point.y);
  };
  // Beach band along the shore.
  traceShore();
  ctx.strokeStyle = '#e6d29b';
  ctx.lineWidth = 74;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
  traceShore();
  ctx.strokeStyle = '#f0e0ae';
  ctx.lineWidth = 40;
  ctx.stroke();

  // Sea body.
  const seaGradient = ctx.createLinearGradient(0, 1950, 0, WORLD.height);
  seaGradient.addColorStop(0, '#3d93b8');
  seaGradient.addColorStop(0.5, '#2f7fa8');
  seaGradient.addColorStop(1, '#256b96');
  ctx.beginPath();
  ctx.moveTo(SEA_SHORE[0].x, SEA_SHORE[0].y);
  for (const point of SEA_SHORE.slice(1)) ctx.lineTo(point.x, point.y);
  ctx.lineTo(1980, WORLD.height + 40);
  ctx.lineTo(-40, WORLD.height + 40);
  ctx.closePath();
  ctx.fillStyle = seaGradient;
  ctx.fill();
  // Foam line where sea meets sand.
  traceShore();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 5;
  ctx.stroke();

  // River: sandy banks, then water, then a lighter centre current.
  const traceRiver = () => {
    ctx.beginPath();
    ctx.moveTo(RIVER_PATH[0].x, RIVER_PATH[0].y);
    for (let i = 1; i + 1 < RIVER_PATH.length; i += 1) {
      const midX = (RIVER_PATH[i].x + RIVER_PATH[i + 1].x) / 2;
      const midY = (RIVER_PATH[i].y + RIVER_PATH[i + 1].y) / 2;
      ctx.quadraticCurveTo(RIVER_PATH[i].x, RIVER_PATH[i].y, midX, midY);
    }
    const last = RIVER_PATH[RIVER_PATH.length - 1];
    ctx.lineTo(last.x, last.y);
  };
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  traceRiver();
  ctx.strokeStyle = '#e0cd96';
  ctx.lineWidth = RIVER_WIDTH + 34;
  ctx.stroke();
  traceRiver();
  const riverGradient = ctx.createLinearGradient(0, 0, 0, WORLD.height);
  riverGradient.addColorStop(0, '#4aa3c4');
  riverGradient.addColorStop(1, '#2f7fa8');
  ctx.strokeStyle = riverGradient;
  ctx.lineWidth = RIVER_WIDTH;
  ctx.stroke();
  traceRiver();
  ctx.strokeStyle = 'rgba(190,230,250,0.35)';
  ctx.lineWidth = RIVER_WIDTH * 0.42;
  ctx.stroke();

  // --- Roads: wide dirt bed, lighter centre, scattered stones.
  for (const pass of [
    { width: 48, color: '#bd9a68' },
    { width: 38, color: '#d3b07c' },
    { width: 26, color: '#dec08d' },
  ]) {
    ctx.strokeStyle = pass.color;
    ctx.lineWidth = pass.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [fromId, toId] of ROAD_EDGES) {
      const a = roadNodeById(fromId);
      const b = roadNodeById(toId);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }
  for (let i = 0; i < 700; i += 1) {
    const edge = rng.pick(ROAD_EDGES);
    const a = roadNodeById(edge[0]);
    const b = roadNodeById(edge[1]);
    const t = rng();
    ellipse(ctx,
      a.x + (b.x - a.x) * t + rng.range(-15, 15),
      a.y + (b.y - a.y) * t + rng.range(-15, 15),
      rng.range(2.5, 6), rng.range(2, 4), 'rgba(140,110,70,0.35)');
  }

  // Town market plaza: cobbled ellipse with rings and a compass rose.
  ellipse(ctx, 1020, 1545, 285, 225, '#cbb086');
  ellipse(ctx, 1020, 1545, 268, 209, '#dbc49c');
  for (const ring of [0.82, 0.62, 0.42]) {
    ctx.beginPath();
    ctx.ellipse(1020, 1545, 268 * ring, 209 * ring, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(150,118,74,0.45)';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  for (let i = 0; i < 90; i += 1) {
    const point = rng.pointInDisc(1020, 1545, 240);
    ellipse(ctx, point.x, point.y, rng.range(7, 15), rng.range(5, 9),
      'rgba(160,128,84,0.28)');
  }
  drawStarShape(ctx, 1020, 1545, 62, 0, 'rgba(176,80,47,0.5)');
  drawStarShape(ctx, 1020, 1545, 40, Math.PI / 4, 'rgba(63,109,142,0.45)');
  ellipse(ctx, 1020, 1545, 15, 15, '#8c6a3f');

  // Harbor apron of packed sand and gravel.
  ellipse(ctx, 625, 2045, 250, 130, 'rgba(230,210,155,0.75)');

  // Docks: planks with posts.
  for (const dock of DOCKS) {
    ctx.fillStyle = '#8a6544';
    ctx.fillRect(dock.x, dock.y, dock.width, dock.height);
    ctx.fillStyle = '#a67c52';
    for (let y = dock.y + 4; y < dock.y + dock.height; y += 18) {
      ctx.fillRect(dock.x + 3, y, dock.width - 6, 12);
    }
    ctx.fillStyle = '#6e4f33';
    for (let y = dock.y + 10; y < dock.y + dock.height; y += 52) {
      ctx.beginPath();
      ctx.arc(dock.x + 5, y, 5, 0, Math.PI * 2);
      ctx.arc(dock.x + dock.width - 5, y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Bridges: stone-and-timber decks with rails and lantern posts.
  for (const bridge of BRIDGES) {
    ctx.fillStyle = 'rgba(24,38,24,0.25)';
    ctx.fillRect(bridge.x + 6, bridge.y + 12, bridge.width, bridge.height);
    ctx.fillStyle = bridge.main ? '#9a7a52' : '#8a6544';
    roundedRectPath(ctx, bridge.x, bridge.y, bridge.width, bridge.height, 10);
    ctx.fill();
    ctx.fillStyle = bridge.main ? '#b08c5e' : '#a67c52';
    for (let x = bridge.x + 6; x < bridge.x + bridge.width - 8; x += 24) {
      ctx.fillRect(x, bridge.y + 6, 17, bridge.height - 12);
    }
    ctx.fillStyle = '#6e4f33';
    ctx.fillRect(bridge.x, bridge.y, bridge.width, 9);
    ctx.fillRect(bridge.x, bridge.y + bridge.height - 9, bridge.width, 9);
    for (let x = bridge.x + 14; x < bridge.x + bridge.width; x += 44) {
      ctx.fillRect(x, bridge.y - 3, 7, 15);
      ctx.fillRect(x, bridge.y + bridge.height - 12, 7, 15);
    }
  }

  // World edge: a dark tree-line vignette so the border feels natural.
  const edge = ctx.createLinearGradient(0, 0, 0, 130);
  edge.addColorStop(0, 'rgba(28,52,34,0.85)');
  edge.addColorStop(1, 'rgba(28,52,34,0)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, WORLD.width, 130);
  ctx.save();
  ctx.translate(0, WORLD.height);
  ctx.scale(1, -1);
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, WORLD.width, 130);
  ctx.restore();
  const edgeSide = ctx.createLinearGradient(0, 0, 130, 0);
  edgeSide.addColorStop(0, 'rgba(28,52,34,0.85)');
  edgeSide.addColorStop(1, 'rgba(28,52,34,0)');
  ctx.fillStyle = edgeSide;
  ctx.fillRect(0, 0, 130, WORLD.height);
  ctx.save();
  ctx.translate(WORLD.width, 0);
  ctx.scale(-1, 1);
  ctx.fillStyle = edgeSide;
  ctx.fillRect(0, 0, 130, WORLD.height);
  ctx.restore();

  return canvas;
}

// --- Standing objects (drawn y-sorted).

function drawTree(ctx, tree, time) {
  const s = tree.scale;
  shadowEllipse(ctx, tree.x + 10 * s, tree.y + 6 * s, 30 * s, 12 * s);
  // Trunk.
  ctx.fillStyle = '#6b4a2f';
  ctx.fillRect(tree.x - 4 * s, tree.y - 16 * s, 8 * s, 20 * s);
  if (tree.kind === 'oak') {
    // Round leafy crown made of overlapping circles.
    const greens = ['#4e7d3a', '#5d8f44', '#6fa653'];
    const blobs = [
      [0, -52, 40], [-30, -36, 30], [30, -36, 30], [-14, -68, 30], [16, -66, 28],
    ];
    blobs.forEach(([dx, dy, r], index) => {
      ellipse(ctx, tree.x + dx * s, tree.y + dy * s, r * s, r * 0.88 * s,
        greens[index % greens.length]);
    });
    // Sunlit highlights and a few apples on some oaks.
    ellipse(ctx, tree.x - 12 * s, tree.y - 66 * s, 20 * s, 13 * s, 'rgba(190,230,140,0.5)');
    if (tree.seed > 0.55) {
      ctx.fillStyle = '#d94f4f';
      for (let i = 0; i < 5; i += 1) {
        const angle = tree.seed * 20 + i * 1.7;
        ctx.beginPath();
        ctx.arc(tree.x + Math.cos(angle) * 28 * s, tree.y - 48 * s + Math.sin(angle) * 18 * s,
          3.4 * s, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    // Pine: stacked triangles, snowy tips on Frostpeak.
    const layers = [
      { width: 74, top: -58, bottom: -8 },
      { width: 60, top: -88, bottom: -36 },
      { width: 44, top: -116, bottom: -64 },
    ];
    const greens = tree.kind === 'snow-pine'
      ? ['#33523f', '#3d6149', '#477052']
      : ['#2f5d3a', '#386e44', '#428050'];
    layers.forEach((layer, index) => {
      ctx.beginPath();
      ctx.moveTo(tree.x - layer.width / 2 * s, tree.y + layer.bottom * s);
      ctx.lineTo(tree.x, tree.y + layer.top * s);
      ctx.lineTo(tree.x + layer.width / 2 * s, tree.y + layer.bottom * s);
      ctx.quadraticCurveTo(tree.x, tree.y + (layer.bottom + 10) * s,
        tree.x - layer.width / 2 * s, tree.y + layer.bottom * s);
      ctx.fillStyle = greens[index];
      ctx.fill();
      if (tree.kind === 'snow-pine') {
        ctx.beginPath();
        ctx.moveTo(tree.x - layer.width * 0.28 * s, tree.y + (layer.top + 20) * s);
        ctx.lineTo(tree.x, tree.y + layer.top * s);
        ctx.lineTo(tree.x + layer.width * 0.28 * s, tree.y + (layer.top + 20) * s);
        ctx.quadraticCurveTo(tree.x, tree.y + (layer.top + 30) * s,
          tree.x - layer.width * 0.28 * s, tree.y + (layer.top + 20) * s);
        ctx.fillStyle = 'rgba(245,250,255,0.92)';
        ctx.fill();
      }
    });
  }
  // Gentle sway marker: a drifting leaf now and then (visual only).
  if (Math.sin(time * 0.7 + tree.seed * 40) > 0.985) {
    ellipse(ctx, tree.x + 18 * s, tree.y - 30 * s, 3, 2, 'rgba(170,220,120,0.8)');
  }
}

function drawHouse(ctx, house, time, duskFactor) {
  const left = house.x - house.width / 2;
  const top = house.y - house.height / 2;
  shadowEllipse(ctx, house.x + 12, house.y + house.height / 2 + 8,
    house.width * 0.58, 18);
  // Walls.
  ctx.fillStyle = house.wall;
  roundedRectPath(ctx, left, top + 26, house.width, house.height - 26, 6);
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,64,40,0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Timber framing lines.
  ctx.strokeStyle = 'rgba(120,86,52,0.4)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(left + 4, top + 26);
  ctx.lineTo(left + house.width - 4, top + 26);
  ctx.moveTo(left + house.width / 2, top + 26);
  ctx.lineTo(left + house.width / 2, top + house.height - 4);
  ctx.stroke();
  // Pitched roof: two slopes meeting at a ridge.
  const roofTop = top - 34;
  const ridgeY = top + 2;
  ctx.beginPath();
  ctx.moveTo(left - 12, top + 34);
  ctx.lineTo(house.x, roofTop);
  ctx.lineTo(left + house.width + 12, top + 34);
  ctx.lineTo(left + house.width + 4, ridgeY + 30);
  ctx.lineTo(left - 4, ridgeY + 30);
  ctx.closePath();
  ctx.fillStyle = house.roof;
  ctx.fill();
  // Roof shading: darker south slope, shingle lines.
  ctx.beginPath();
  ctx.moveTo(left - 4, ridgeY + 30);
  ctx.lineTo(left + house.width + 4, ridgeY + 30);
  ctx.lineTo(left + house.width + 12, top + 34);
  ctx.lineTo(left - 12, top + 34);
  ctx.closePath();
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.lineWidth = 2;
  for (let i = 1; i <= 3; i += 1) {
    const t = i / 4;
    ctx.beginPath();
    ctx.moveTo(lerp(left - 12, house.x, t), lerp(top + 34, roofTop, t));
    ctx.lineTo(lerp(left + house.width + 12, house.x, t), lerp(top + 34, roofTop, t));
    ctx.stroke();
  }
  // Chimney with a wisp of smoke.
  const chimneyX = house.x + house.width * 0.28;
  ctx.fillStyle = '#8a7a6e';
  ctx.fillRect(chimneyX, roofTop + 16, 16, 30);
  ctx.fillStyle = '#6e6055';
  ctx.fillRect(chimneyX - 2, roofTop + 12, 20, 8);
  for (let i = 0; i < 3; i += 1) {
    const phase = (time * 0.24 + i / 3 + house.x * 0.001) % 1;
    ellipse(ctx, chimneyX + 8 + Math.sin(phase * 6) * 7,
      roofTop + 8 - phase * 44, 6 + phase * 13, 5 + phase * 9,
      `rgba(245,245,245,${0.34 * (1 - phase)})`);
  }
  // Door and windows (windows glow as dusk falls).
  ctx.fillStyle = '#6b4a2f';
  roundedRectPath(ctx, house.x - 13, top + house.height - 46, 26, 46, 10);
  ctx.fill();
  ctx.fillStyle = '#ffd76a';
  ctx.beginPath();
  ctx.arc(house.x + 7, top + house.height - 24, 2.6, 0, Math.PI * 2);
  ctx.fill();
  const windowGlow = 0.55 + duskFactor * 0.45;
  for (const offsetX of [-house.width * 0.32, house.width * 0.32]) {
    const wx = house.x + offsetX - 13;
    const wy = top + 52;
    ctx.fillStyle = `rgba(255, 205, 105, ${windowGlow})`;
    roundedRectPath(ctx, wx, wy, 26, 30, 4);
    ctx.fill();
    ctx.strokeStyle = '#6b4a2f';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(wx + 13, wy);
    ctx.lineTo(wx + 13, wy + 30);
    ctx.moveTo(wx, wy + 15);
    ctx.lineTo(wx + 26, wy + 15);
    ctx.stroke();
    // Flower box.
    ctx.fillStyle = '#7a4a8c';
    ctx.fillRect(wx - 2, wy + 30, 30, 7);
    ctx.fillStyle = '#e87aa0';
    for (let i = 0; i < 4; i += 1) {
      ctx.beginPath();
      ctx.arc(wx + 4 + i * 7, wy + 29, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (house.kind === 'shop') {
    // Striped shop awning over the door.
    for (let i = 0; i < 6; i += 1) {
      ctx.fillStyle = i % 2 ? '#f2e3c2' : house.roof;
      ctx.fillRect(house.x - 42 + i * 14, top + house.height - 58, 14, 13);
    }
  }
}

function drawClockTower(ctx, time, duskFactor) {
  const { x, y, width, height } = CLOCK_TOWER;
  const left = x - width / 2;
  const top = y - height / 2;
  shadowEllipse(ctx, x + 14, y + height / 2 + 10, width * 0.66, 20);
  // Stone shaft.
  ctx.fillStyle = '#cfc4ae';
  roundedRectPath(ctx, left, top + 44, width, height - 44, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(96,82,62,0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(120,104,80,0.4)';
  for (let rowY = top + 74; rowY < top + height - 12; rowY += 26) {
    ctx.beginPath();
    ctx.moveTo(left + 5, rowY);
    ctx.lineTo(left + width - 5, rowY);
    ctx.stroke();
  }
  // Arched door and a small lit window.
  ctx.fillStyle = '#5a4030';
  roundedRectPath(ctx, x - 15, top + height - 54, 30, 54, 14);
  ctx.fill();
  ctx.fillStyle = `rgba(255,205,105,${0.6 + duskFactor * 0.4})`;
  roundedRectPath(ctx, x - 9, top + 96, 18, 26, 8);
  ctx.fill();
  // Clock face with hands showing the in-game time of day.
  const clockY = top + 66;
  ctx.beginPath();
  ctx.arc(x, clockY, 30, 0, Math.PI * 2);
  ctx.fillStyle = '#fdf6dd';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#7a5a34';
  ctx.stroke();
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(x + Math.cos(angle) * 24, clockY + Math.sin(angle) * 24, 2, 0, Math.PI * 2);
    ctx.fillStyle = '#7a5a34';
    ctx.fill();
  }
  const hourAngle = ((time % 240) / 240) * Math.PI * 2 - Math.PI / 2;
  ctx.strokeStyle = '#3a2f22';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(x, clockY);
  ctx.lineTo(x + Math.cos(hourAngle) * 16, clockY + Math.sin(hourAngle) * 16);
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x, clockY);
  ctx.lineTo(x + Math.cos(hourAngle * 12) * 22, clockY + Math.sin(hourAngle * 12) * 22);
  ctx.stroke();
  // Conical roof and pennant flag.
  ctx.beginPath();
  ctx.moveTo(left - 12, top + 48);
  ctx.lineTo(x, top - 52);
  ctx.lineTo(left + width + 12, top + 48);
  ctx.closePath();
  ctx.fillStyle = '#3f6d8e';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x, top - 52);
  ctx.lineTo(left + width + 12, top + 48);
  ctx.lineTo(x, top + 48);
  ctx.closePath();
  ctx.fillStyle = 'rgba(0,0,0,0.15)';
  ctx.fill();
  ctx.strokeStyle = '#5a4030';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x, top - 52);
  ctx.lineTo(x, top - 82);
  ctx.stroke();
  const flutter = Math.sin(time * 6) * 4;
  ctx.beginPath();
  ctx.moveTo(x, top - 82);
  ctx.quadraticCurveTo(x + 20, top - 78 + flutter, x + 38, top - 70 + flutter);
  ctx.quadraticCurveTo(x + 20, top - 66, x, top - 62);
  ctx.closePath();
  ctx.fillStyle = '#c94f4f';
  ctx.fill();
}

function drawStall(ctx, stall) {
  shadowEllipse(ctx, stall.x + 8, stall.y + 34, 52, 14);
  // Counter and crates.
  ctx.fillStyle = '#8a6544';
  roundedRectPath(ctx, stall.x - 46, stall.y + 2, 92, 34, 5);
  ctx.fill();
  ctx.fillStyle = '#a67c52';
  ctx.fillRect(stall.x - 46, stall.y + 2, 92, 9);
  for (let i = 0; i < 3; i += 1) {
    const crateX = stall.x - 36 + i * 30;
    ctx.fillStyle = '#c9a877';
    ctx.fillRect(crateX, stall.y - 14, 26, 18);
    ctx.fillStyle = stall.goods;
    for (let j = 0; j < 4; j += 1) {
      ctx.beginPath();
      ctx.arc(crateX + 6 + (j % 2) * 13, stall.y - 14 + Math.floor(j / 2) * 8, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Posts and striped awning.
  ctx.fillStyle = '#6e4f33';
  ctx.fillRect(stall.x - 50, stall.y - 52, 6, 58);
  ctx.fillRect(stall.x + 44, stall.y - 52, 6, 58);
  for (let i = 0; i < 7; i += 1) {
    ctx.fillStyle = i % 2 ? '#f6ecd4' : stall.awning;
    ctx.beginPath();
    const x0 = stall.x - 56 + i * 16;
    ctx.moveTo(x0, stall.y - 34);
    ctx.lineTo(x0 + 8, stall.y - 62);
    ctx.lineTo(x0 + 24, stall.y - 62);
    ctx.lineTo(x0 + 16, stall.y - 34);
    ctx.closePath();
    ctx.fill();
  }
  // Scalloped awning edge.
  for (let i = 0; i < 7; i += 1) {
    ctx.fillStyle = i % 2 ? '#f6ecd4' : stall.awning;
    ctx.beginPath();
    ctx.arc(stall.x - 48 + i * 16, stall.y - 34, 8, 0, Math.PI);
    ctx.fill();
  }
}

function drawPeak(ctx, peak) {
  const { x, y, size } = peak;
  shadowEllipse(ctx, x + size * 0.12, y + size * 0.42, size * 0.62, size * 0.18);
  // Rocky cone with a shaded east face.
  ctx.beginPath();
  ctx.moveTo(x - size * 0.72, y + size * 0.45);
  ctx.lineTo(x, y - size * 0.72);
  ctx.lineTo(x + size * 0.72, y + size * 0.45);
  ctx.closePath();
  ctx.fillStyle = '#8fa3b5';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x, y - size * 0.72);
  ctx.lineTo(x + size * 0.72, y + size * 0.45);
  ctx.lineTo(x + size * 0.08, y + size * 0.45);
  ctx.closePath();
  ctx.fillStyle = '#74879c';
  ctx.fill();
  // Snow cap with a wavy lower edge.
  ctx.beginPath();
  ctx.moveTo(x - size * 0.3, y - size * 0.26);
  ctx.lineTo(x, y - size * 0.72);
  ctx.lineTo(x + size * 0.3, y - size * 0.26);
  ctx.quadraticCurveTo(x + size * 0.14, y - size * 0.14, x, y - size * 0.24);
  ctx.quadraticCurveTo(x - size * 0.14, y - size * 0.14, x - size * 0.3, y - size * 0.26);
  ctx.closePath();
  ctx.fillStyle = '#f7fbff';
  ctx.fill();
  // Rock striations.
  ctx.strokeStyle = 'rgba(70,88,106,0.4)';
  ctx.lineWidth = 3;
  for (const t of [0.32, 0.52]) {
    ctx.beginPath();
    ctx.moveTo(x - size * 0.72 * t - size * 0.18, y + size * (0.45 - t * 0.9));
    ctx.lineTo(x - size * 0.05, y + size * (0.32 - t * 0.9));
    ctx.stroke();
  }
}

function drawSign(ctx, landmark) {
  // Wooden signpost with the landmark name — readable in-world labels
  // help players (and screenshot viewers) orient themselves.
  ctx.save();
  ctx.font = `bold 15px ${HUD_FONT}`;
  const textWidth = ctx.measureText(landmark.name).width;
  const width = textWidth + 26;
  const x = landmark.x - width / 2;
  const y = landmark.y - 17;
  ctx.fillStyle = '#6e4f33';
  ctx.fillRect(landmark.x - 3, landmark.y + 12, 6, 20);
  shadowEllipse(ctx, landmark.x + 4, landmark.y + 33, width * 0.42, 6);
  roundedRectPath(ctx, x, y, width, 34, 8);
  ctx.fillStyle = 'rgba(74, 52, 32, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 214, 130, 0.8)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = '#ffeec4';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(landmark.name, landmark.x, landmark.y + 1);
  ctx.restore();
}

// Beacon structures. Each kind has its own silhouette; when lit, a
// flame and a warm glow are added, and the lighthouse throws a beam.
function drawBeacon(ctx, beacon, time) {
  const { x, y } = beacon;
  shadowEllipse(ctx, x + 10, y + 14, 46, 15);
  // Stone base ring shared by all beacons.
  ellipse(ctx, x, y + 8, 42, 16, 'rgba(120,112,100,0.55)');
  ellipse(ctx, x, y + 6, 34, 12, 'rgba(150,142,128,0.7)');

  if (beacon.kind === 'lighthouse') {
    // Tapered red-and-white tower.
    ctx.beginPath();
    ctx.moveTo(x - 30, y + 10);
    ctx.lineTo(x - 19, y - 128);
    ctx.lineTo(x + 19, y - 128);
    ctx.lineTo(x + 30, y + 10);
    ctx.closePath();
    ctx.fillStyle = '#f4efe2';
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#c94f4f';
    for (const bandY of [-108, -64, -20]) {
      ctx.fillRect(x - 32, y + bandY, 64, 24);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(x + 6, y - 130, 26, 142);
    ctx.restore();
    ctx.strokeStyle = 'rgba(90,64,40,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 30, y + 10);
    ctx.lineTo(x - 19, y - 128);
    ctx.lineTo(x + 19, y - 128);
    ctx.lineTo(x + 30, y + 10);
    ctx.stroke();
    // Door and window.
    ctx.fillStyle = '#5a4030';
    roundedRectPath(ctx, x - 10, y - 34, 20, 44, 9);
    ctx.fill();
    ctx.fillStyle = beacon.lit ? '#ffd76a' : '#9db8c4';
    roundedRectPath(ctx, x - 7, y - 88, 14, 18, 5);
    ctx.fill();
    // Gallery and lamp room.
    ctx.fillStyle = '#4a4038';
    ctx.fillRect(x - 27, y - 140, 54, 12);
    ctx.fillStyle = beacon.lit ? '#ffe9a8' : '#b8ccd4';
    ctx.fillRect(x - 17, y - 168, 34, 28);
    ctx.strokeStyle = '#4a4038';
    ctx.lineWidth = 3;
    ctx.strokeRect(x - 17, y - 168, 34, 28);
    ctx.beginPath();
    ctx.moveTo(x - 23, y - 168);
    ctx.lineTo(x, y - 192);
    ctx.lineTo(x + 23, y - 168);
    ctx.closePath();
    ctx.fillStyle = '#c94f4f';
    ctx.fill();
    if (beacon.lit) {
      drawFlame(ctx, x, y - 152, 15, time, 1);
      // Rotating light beam over the water.
      // Phase offset so the beam sweeps the bay in the harbor scene.
      const beamAngle = time * 0.45 + 2.2;
      for (const flip of [0, Math.PI]) {
        const angle = beamAngle + flip;
        const gradient = ctx.createLinearGradient(x, y - 154,
          x + Math.cos(angle) * 430, y - 154 + Math.sin(angle) * 150);
        gradient.addColorStop(0, 'rgba(255, 233, 168, 0.62)');
        gradient.addColorStop(1, 'rgba(255, 233, 168, 0)');
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.moveTo(x, y - 154);
        ctx.lineTo(x + Math.cos(angle - 0.14) * 460, y - 154 + Math.sin(angle - 0.14) * 210);
        ctx.lineTo(x + Math.cos(angle + 0.14) * 460, y - 154 + Math.sin(angle + 0.14) * 210);
        ctx.closePath();
        ctx.fill();
      }
    }
  } else if (beacon.kind === 'windmill') {
    // Stone tower with a thatched cap and four lattice sails.
    ctx.beginPath();
    ctx.moveTo(x - 36, y + 12);
    ctx.lineTo(x - 24, y - 118);
    ctx.lineTo(x + 24, y - 118);
    ctx.lineTo(x + 36, y + 12);
    ctx.closePath();
    ctx.fillStyle = '#e8dcc0';
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.1)';
    ctx.beginPath();
    ctx.moveTo(x + 4, y - 118);
    ctx.lineTo(x + 24, y - 118);
    ctx.lineTo(x + 36, y + 12);
    ctx.lineTo(x + 10, y + 12);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#6b4a2f';
    roundedRectPath(ctx, x - 12, y - 40, 24, 52, 10);
    ctx.fill();
    ctx.fillStyle = beacon.lit ? '#ffd76a' : '#9db8c4';
    roundedRectPath(ctx, x - 8, y - 92, 16, 20, 5);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - 32, y - 116);
    ctx.lineTo(x, y - 158);
    ctx.lineTo(x + 32, y - 116);
    ctx.closePath();
    ctx.fillStyle = '#8c5a2b';
    ctx.fill();
    // Sails rotate slowly; faster once the beacon lamp is lit.
    const hubX = x;
    const hubY = y - 122;
    const rotation = time * (beacon.lit ? 0.55 : 0.22) + 0.6;
    for (let i = 0; i < 4; i += 1) {
      const angle = rotation + (i * Math.PI) / 2;
      const tipX = hubX + Math.cos(angle) * 96;
      const tipY = hubY + Math.sin(angle) * 96;
      const sideX = Math.cos(angle + Math.PI / 2) * 17;
      const sideY = Math.sin(angle + Math.PI / 2) * 17;
      ctx.beginPath();
      ctx.moveTo(hubX, hubY);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(tipX + sideX, tipY + sideY);
      ctx.lineTo(hubX + sideX * 0.4, hubY + sideY * 0.4);
      ctx.closePath();
      ctx.fillStyle = 'rgba(246, 236, 212, 0.95)';
      ctx.fill();
      ctx.strokeStyle = '#8a6544';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    ellipse(ctx, hubX, hubY, 9, 9, '#6b4a2f');
    if (beacon.lit) drawFlame(ctx, x, y - 150, 14, time, 2);
  } else if (beacon.kind === 'shrine') {
    // Mossy stone arch with a hanging lantern.
    ctx.fillStyle = '#7d8a7a';
    ctx.fillRect(x - 44, y - 92, 15, 104);
    ctx.fillRect(x + 29, y - 92, 15, 104);
    ctx.fillStyle = '#93a58e';
    roundedRectPath(ctx, x - 58, y - 116, 116, 22, 8);
    ctx.fill();
    roundedRectPath(ctx, x - 48, y - 82, 96, 14, 6);
    ctx.fill();
    // Moss patches.
    ellipse(ctx, x - 38, y - 104, 16, 7, 'rgba(90,140,80,0.8)');
    ellipse(ctx, x + 30, y - 70, 12, 18, 'rgba(90,140,80,0.6)');
    // Hanging lantern.
    ctx.strokeStyle = '#4a4038';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y - 94);
    ctx.lineTo(x, y - 74);
    ctx.stroke();
    ctx.fillStyle = beacon.lit ? '#ffe9a8' : '#c8b898';
    roundedRectPath(ctx, x - 15, y - 74, 30, 38, 8);
    ctx.fill();
    ctx.strokeStyle = '#6b4a2f';
    ctx.lineWidth = 3;
    ctx.stroke();
    if (beacon.lit) drawFlame(ctx, x, y - 52, 12, time, 3);
    // Offering stones.
    ellipse(ctx, x - 30, y + 10, 13, 8, '#9aa294');
    ellipse(ctx, x + 32, y + 12, 11, 7, '#8a9284');
  } else if (beacon.kind === 'bridge-lantern') {
    // Tall iron post with a big glass lantern over the bridge.
    ctx.fillStyle = '#3a3f46';
    ctx.fillRect(x - 4, y - 104, 8, 116);
    ctx.beginPath();
    ctx.moveTo(x - 20, y + 12);
    ctx.lineTo(x, y - 6);
    ctx.lineTo(x + 20, y + 12);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#3a3f46';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(x, y - 104);
    ctx.quadraticCurveTo(x + 34, y - 112, x + 40, y - 88);
    ctx.stroke();
    // Two lanterns: one on the post top, one hanging from the arm.
    for (const [lx, ly, size] of [[x, y - 122, 17], [x + 40, y - 72, 13]]) {
      ctx.fillStyle = beacon.lit ? '#ffe9a8' : '#c8d4da';
      roundedRectPath(ctx, lx - size, ly - size, size * 2, size * 2.2, 7);
      ctx.fill();
      ctx.strokeStyle = '#3a3f46';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(lx - size - 4, ly - size);
      ctx.lineTo(lx, ly - size - 13);
      ctx.lineTo(lx + size + 4, ly - size);
      ctx.closePath();
      ctx.fillStyle = '#c94f4f';
      ctx.fill();
      if (beacon.lit) drawFlame(ctx, lx, ly + 4, size * 0.72, time, lx * 0.01);
    }
  } else {
    // Summit fire: stone cairn with a bronze bowl.
    for (let row = 0; row < 4; row += 1) {
      const rowWidth = 76 - row * 15;
      const rowY = y + 8 - row * 17;
      for (let i = 0; i < 4 - Math.floor(row / 2); i += 1) {
        const stoneX = x - rowWidth / 2 + (i + 0.5) * (rowWidth / (4 - Math.floor(row / 2)));
        ellipse(ctx, stoneX, rowY, 15, 10, row % 2 ? '#93a3b0' : '#7e90a0');
      }
    }
    // Bronze bowl on top.
    ctx.beginPath();
    ctx.moveTo(x - 30, y - 62);
    ctx.quadraticCurveTo(x, y - 34, x + 30, y - 62);
    ctx.quadraticCurveTo(x, y - 52, x - 30, y - 62);
    ctx.closePath();
    ctx.fillStyle = '#8c6a3f';
    ctx.fill();
    ctx.fillStyle = '#5a4030';
    ctx.fillRect(x - 4, y - 52, 8, 14);
    if (beacon.lit) {
      drawFlame(ctx, x, y - 74, 24, time, 5);
      drawFlame(ctx, x - 14, y - 66, 14, time, 6);
      drawFlame(ctx, x + 14, y - 66, 14, time, 7);
    } else {
      // Cold logs waiting for oil.
      ctx.strokeStyle = '#5a4030';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(x - 18, y - 58);
      ctx.lineTo(x + 16, y - 68);
      ctx.moveTo(x + 18, y - 58);
      ctx.lineTo(x - 16, y - 68);
      ctx.stroke();
    }
    // Prayer flags strung from the cairn.
    const flagColors = ['#c94f4f', '#e8a13a', '#7fae56', '#3f7d8c', '#7a4a8c'];
    for (const side of [-1, 1]) {
      ctx.strokeStyle = 'rgba(90,70,50,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y - 58);
      ctx.quadraticCurveTo(x + side * 60, y - 34, x + side * 104, y + 6);
      ctx.stroke();
      for (let i = 0; i < 5; i += 1) {
        const t = 0.18 + i * 0.18;
        const fx = x + side * 104 * t;
        const fy = y - 58 + 64 * t * t + Math.sin(time * 5 + i) * 2;
        ctx.fillStyle = flagColors[i];
        ctx.fillRect(fx - 6, fy, 12, 15);
      }
      ctx.fillStyle = '#6e4f33';
      ctx.fillRect(x + side * 104 - 3, y - 16, 6, 30);
    }
  }

  // Quest marker: a bobbing golden arrow over unlit beacons once the
  // quest is running, so the goal reads at a glance.
  if (!beacon.lit) {
    const bob = Math.sin(time * 3.2 + beacon.x * 0.01) * 6;
    const markerY = y - (beacon.kind === 'lighthouse' ? 226 : 178) + bob;
    ctx.save();
    ctx.shadowColor = 'rgba(255,180,60,0.8)';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(x - 15, markerY - 20);
    ctx.lineTo(x + 15, markerY - 20);
    ctx.lineTo(x, markerY + 4);
    ctx.closePath();
    ctx.fillStyle = '#ffd76a';
    ctx.fill();
    ctx.restore();
    drawFlame(ctx, x, markerY - 34, 11, time, beacon.x * 0.01);
  }
}

// --- Characters and vehicles.

function drawPerson(ctx, person, time, options = {}) {
  const {
    coat = '#3f7d8c', hat = '#c94f4f', skin = '#f0c8a0',
    scale = 1, walking = false, walkPhase = 0, angle = Math.PI / 2,
    lantern = false, swingTimer = 0, name = null, marker = null,
    bubble = null, seated = false,
  } = options;
  const x = person.x;
  const y = person.y;
  const bob = walking ? Math.abs(Math.sin(walkPhase)) * 3.4 : Math.sin(time * 2.2 + x * 0.01) * 1.1;
  const facingX = Math.cos(angle);
  const sideX = -Math.sin(angle);

  shadowEllipse(ctx, x + 4, y + 4, 19 * scale, 8 * scale);

  ctx.save();
  ctx.translate(x, y - bob * scale);
  ctx.scale(scale, scale);

  // Legs (hidden when seated in a vehicle).
  if (!seated) {
    const legSwing = walking ? Math.sin(walkPhase) * 9 : 0;
    ctx.strokeStyle = '#4a3a30';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-6, -16);
    ctx.lineTo(-6 + legSwing * 0.7, 0);
    ctx.moveTo(6, -16);
    ctx.lineTo(6 - legSwing * 0.7, 0);
    ctx.stroke();
    // Boots.
    ctx.fillStyle = '#3a2c22';
    ellipse(ctx, -6 + legSwing * 0.7, 1, 6, 3.6, '#3a2c22');
    ellipse(ctx, 6 - legSwing * 0.7, 1, 6, 3.6, '#3a2c22');
  }

  // Coat: a rounded trapezoid with a belt and a lighter front panel.
  const coatTop = seated ? -34 : -46;
  ctx.beginPath();
  ctx.moveTo(-15, -12);
  ctx.quadraticCurveTo(-17, coatTop + 6, -10, coatTop);
  ctx.lineTo(10, coatTop);
  ctx.quadraticCurveTo(17, coatTop + 6, 15, -12);
  ctx.quadraticCurveTo(0, -7, -15, -12);
  ctx.closePath();
  ctx.fillStyle = coat;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-5, coatTop + 2);
  ctx.lineTo(5, coatTop + 2);
  ctx.lineTo(7, -12);
  ctx.lineTo(-7, -12);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fill();
  ctx.fillStyle = '#5a4030';
  ctx.fillRect(-14, -24, 28, 6);
  ctx.fillStyle = '#ffd76a';
  ctx.fillRect(-4, -24, 8, 6);
  // Scarf.
  ctx.fillStyle = '#e8a13a';
  roundedRectPath(ctx, -10, coatTop - 2, 20, 8, 4);
  ctx.fill();

  // Arms swing opposite the legs; the lantern arm reaches forward.
  const armSwing = walking ? Math.sin(walkPhase) * 7 : Math.sin(time * 2) * 1.6;
  ctx.strokeStyle = coat;
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-13, coatTop + 8);
  ctx.lineTo(-19, coatTop + 26 + armSwing);
  ctx.stroke();
  ellipse(ctx, -19, coatTop + 28 + armSwing, 4.6, 4.6, skin);
  ctx.beginPath();
  ctx.moveTo(13, coatTop + 8);
  if (lantern) {
    // Lantern hand held out toward the facing direction.
    const handX = 16 + facingX * 13 + sideX * 4;
    const handY = coatTop + 22 + Math.sin(angle) * 7;
    ctx.lineTo(handX, handY);
    ctx.stroke();
    ellipse(ctx, handX, handY, 4.6, 4.6, skin);
    // The lantern itself, swinging gently (or whirling during a swing).
    const swingArc = swingTimer > 0 ? (0.24 - swingTimer) / 0.24 : 0;
    const lanternAngle = angle + (swingTimer > 0 ? (swingArc - 0.5) * 2.4 : Math.sin(time * 3.4) * 0.14);
    const lanternX = handX + Math.cos(lanternAngle) * 13;
    const lanternY = handY + 8 + Math.sin(lanternAngle) * 7;
    if (swingTimer > 0) {
      // Golden arc trail.
      ctx.beginPath();
      ctx.arc(0, coatTop + 20, 44, angle - 1.15, angle + 1.15);
      ctx.strokeStyle = `rgba(255, 215, 106, ${swingTimer / 0.24 * 0.75})`;
      ctx.lineWidth = 9;
      ctx.stroke();
    }
    ctx.strokeStyle = '#4a4038';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(handX, handY);
    ctx.lineTo(lanternX, lanternY - 8);
    ctx.stroke();
    ctx.fillStyle = '#ffe9a8';
    roundedRectPath(ctx, lanternX - 7, lanternY - 8, 14, 17, 4);
    ctx.fill();
    ctx.strokeStyle = '#4a4038';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    drawFlame(ctx, lanternX, lanternY + 1, 6.5, time, 9);
  } else {
    ctx.lineTo(19, coatTop + 26 - armSwing);
    ctx.stroke();
    ellipse(ctx, 19, coatTop + 28 - armSwing, 4.6, 4.6, skin);
  }

  // Head with a hood/hat and a simple friendly face that looks toward
  // the facing direction.
  const headY = coatTop - 13;
  ellipse(ctx, 0, headY, 13.5, 14.5, skin);
  // Hood: an arc over the top of the head with a point at the back.
  ctx.beginPath();
  ctx.arc(0, headY - 1, 15.5, Math.PI * 0.95, Math.PI * 2.05);
  ctx.quadraticCurveTo(-facingX * 20, headY - 16, -facingX * 12, headY - 4);
  ctx.closePath();
  ctx.fillStyle = hat;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, headY - 3, 15.5, Math.PI * 1.02, Math.PI * 1.98);
  ctx.lineWidth = 5;
  ctx.strokeStyle = hat;
  ctx.stroke();
  // Eyes and smile, offset toward facing.
  const eyeOffsetX = clamp(facingX, -1, 1) * 4.5;
  const eyeOffsetY = clamp(Math.sin(angle), -1, 1) * 2.2;
  ctx.fillStyle = '#2e2620';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(eyeOffsetX + side * 5, headY + 1 + eyeOffsetY, 1.9, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = '#8a5a44';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(eyeOffsetX, headY + 5 + eyeOffsetY, 4.6, Math.PI * 0.15, Math.PI * 0.85);
  ctx.stroke();
  // Rosy cheeks.
  ellipse(ctx, eyeOffsetX - 8.5, headY + 6, 3.4, 2.4, 'rgba(240,140,130,0.55)');
  ellipse(ctx, eyeOffsetX + 8.5, headY + 6, 3.4, 2.4, 'rgba(240,140,130,0.55)');

  ctx.restore();

  // Name label, quest marker and speech bubble float above the head.
  const labelY = y - (seated ? 92 : 104) * scale;
  if (name) {
    ctx.save();
    ctx.font = `bold 14px ${HUD_FONT}`;
    const width = ctx.measureText(name).width + 18;
    roundedRectPath(ctx, x - width / 2, labelY - 13, width, 26, 13);
    ctx.fillStyle = 'rgba(28,36,30,0.78)';
    ctx.fill();
    ctx.fillStyle = '#ffeec4';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, x, labelY + 1);
    ctx.restore();
  }
  if (marker) {
    const bobMarker = Math.sin(time * 4) * 4;
    ctx.save();
    ctx.font = `bold 30px ${HUD_FONT}`;
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(255,180,60,0.9)';
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#ffd76a';
    ctx.fillText(marker, x, labelY - 26 + bobMarker);
    ctx.restore();
  }
  if (bubble) {
    ctx.save();
    ctx.font = `14px ${HUD_FONT}`;
    const width = Math.min(250, ctx.measureText(bubble).width + 26);
    const bubbleY = labelY - 74;
    roundedRectPath(ctx, x - width / 2, bubbleY - 16, width, 34, 12);
    ctx.fillStyle = 'rgba(253,246,221,0.95)';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - 7, bubbleY + 17);
    ctx.lineTo(x + 7, bubbleY + 17);
    ctx.lineTo(x, bubbleY + 28);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#3a2f22';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(bubble, x, bubbleY + 1, width - 16);
    ctx.restore();
  }
}

function drawCart(ctx, vehicle, time, occupied) {
  ctx.save();
  ctx.translate(vehicle.x, vehicle.y);
  shadowEllipse(ctx, 6, 16, 52, 16);
  ctx.rotate(vehicle.angle);
  // Wheels with spokes.
  for (const [wx, wy] of [[-26, -26], [-26, 26], [28, -26], [28, 26]]) {
    ctx.beginPath();
    ctx.arc(wx, wy, 13, 0, Math.PI * 2);
    ctx.fillStyle = '#6e4f33';
    ctx.fill();
    ctx.strokeStyle = '#4a3423';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = '#c9a877';
    ctx.lineWidth = 2.4;
    for (let i = 0; i < 3; i += 1) {
      const a = time * (occupied ? 2.4 : 0) + (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(wx - Math.cos(a) * 10, wy - Math.sin(a) * 10);
      ctx.lineTo(wx + Math.cos(a) * 10, wy + Math.sin(a) * 10);
      ctx.stroke();
    }
  }
  // Wooden bed with side rails and cargo sacks.
  ctx.fillStyle = '#a67c52';
  roundedRectPath(ctx, -44, -27, 88, 54, 9);
  ctx.fill();
  ctx.strokeStyle = '#6e4f33';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(110,79,51,0.55)';
  ctx.lineWidth = 2;
  for (let x = -32; x <= 32; x += 16) {
    ctx.beginPath();
    ctx.moveTo(x, -25);
    ctx.lineTo(x, 25);
    ctx.stroke();
  }
  ellipse(ctx, -28, 12, 15, 11, '#c9b458');
  ellipse(ctx, -30, -13, 13, 10, '#b7a854');
  // Mast and triangular sail — the "wind" in wind cart.
  ctx.strokeStyle = '#5a4030';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(6, 0);
  ctx.lineTo(6, -74);
  ctx.stroke();
  const billow = Math.sin(time * 3.2) * 5;
  ctx.beginPath();
  ctx.moveTo(6, -74);
  ctx.quadraticCurveTo(-34 + billow, -46, -38, -8);
  ctx.lineTo(6, -8);
  ctx.closePath();
  ctx.fillStyle = '#f6ecd4';
  ctx.fill();
  ctx.strokeStyle = '#c9a877';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  // Red stripe and lantern emblem on the sail.
  ctx.beginPath();
  ctx.moveTo(4, -58);
  ctx.quadraticCurveTo(-22 + billow, -42, -28, -24);
  ctx.lineTo(4, -24);
  ctx.closePath();
  ctx.fillStyle = 'rgba(201,79,79,0.85)';
  ctx.fill();
  drawFlame(ctx, -8, -40, 8, time, 4);
  // Front lantern.
  ctx.fillStyle = '#ffe9a8';
  roundedRectPath(ctx, 40, -8, 13, 16, 4);
  ctx.fill();
  ctx.strokeStyle = '#4a4038';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.restore();
}

function drawBoat(ctx, vehicle, time, occupied) {
  ctx.save();
  ctx.translate(vehicle.x, vehicle.y);
  // Soft wake ring on the water.
  ctx.beginPath();
  ctx.ellipse(0, 8, 62 + Math.sin(time * 2.4) * 4, 26, vehicle.angle, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(220,245,255,0.5)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.rotate(vehicle.angle);
  // Hull: pointed bow, rounded stern.
  ctx.beginPath();
  ctx.moveTo(58, 0);
  ctx.quadraticCurveTo(30, -27, -34, -24);
  ctx.quadraticCurveTo(-52, 0, -34, 24);
  ctx.quadraticCurveTo(30, 27, 58, 0);
  ctx.closePath();
  ctx.fillStyle = '#8a5a34';
  ctx.fill();
  ctx.strokeStyle = '#5f3d22';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(48, 0);
  ctx.quadraticCurveTo(24, -19, -28, -17);
  ctx.quadraticCurveTo(-42, 0, -28, 17);
  ctx.quadraticCurveTo(24, 19, 48, 0);
  ctx.closePath();
  ctx.fillStyle = '#c9a877';
  ctx.fill();
  // Benches, cargo crate and a coiled rope.
  ctx.fillStyle = '#a67c52';
  ctx.fillRect(-6, -19, 11, 38);
  ctx.fillRect(24, -16, 10, 32);
  ctx.fillStyle = '#b5502f';
  ctx.fillRect(-38, -11, 20, 22);
  ctx.strokeStyle = '#7a3a22';
  ctx.lineWidth = 2;
  ctx.strokeRect(-38, -11, 20, 22);
  ctx.beginPath();
  ctx.arc(14, 10, 8, 0, Math.PI * 2);
  ctx.strokeStyle = '#e0cd96';
  ctx.lineWidth = 3.4;
  ctx.stroke();
  // Oar dipping on the far side, rowing when occupied.
  const rowPhase = occupied ? Math.sin(time * 5.2) * 0.5 : 0.15;
  ctx.save();
  ctx.translate(0, 16);
  ctx.rotate(rowPhase);
  ctx.strokeStyle = '#6e4f33';
  ctx.lineWidth = 4.4;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-16, 42);
  ctx.stroke();
  ellipse(ctx, -18, 48, 6, 11, '#8a6544');
  ctx.restore();
  // Bow lantern.
  ctx.strokeStyle = '#4a4038';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(44, 0);
  ctx.lineTo(44, -26);
  ctx.stroke();
  ctx.fillStyle = '#ffe9a8';
  roundedRectPath(ctx, 37, -42, 14, 17, 4);
  ctx.fill();
  ctx.strokeStyle = '#4a4038';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  drawFlame(ctx, 44, -33, 6.5, time, 8);
  ctx.restore();
}

function drawEnemy(ctx, enemy, time) {
  const { x, y } = enemy;
  shadowEllipse(ctx, x + 4, y + 6, 24, 9);
  ctx.save();
  if (enemy.hitFlash > 0) ctx.globalAlpha = 0.65;
  if (enemy.kind === 'slime') {
    // Bouncy green blob with a squash-and-stretch hop.
    const hop = Math.abs(Math.sin(time * 6 + enemy.seed * 20));
    const squashX = 1.12 - hop * 0.18;
    const squashY = 0.86 + hop * 0.22;
    ctx.translate(x, y - hop * 12);
    ctx.scale(squashX, squashY);
    const gradient = ctx.createRadialGradient(-8, -22, 4, 0, -12, 34);
    gradient.addColorStop(0, '#b8f0a0');
    gradient.addColorStop(1, '#5da653');
    ctx.beginPath();
    ctx.ellipse(0, -14, 27, 24, 0, Math.PI, 0);
    ctx.quadraticCurveTo(27, 4, 12, 4);
    ctx.quadraticCurveTo(0, 8, -12, 4);
    ctx.quadraticCurveTo(-27, 4, -27, -14);
    ctx.fillStyle = enemy.hitFlash > 0 ? '#ffffff' : gradient;
    ctx.fill();
    // Eyes look toward movement; rosy cheeks; little sprout.
    const lookX = Math.cos(enemy.angle) * 4;
    ctx.fillStyle = '#23402a';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(lookX + side * 9, -18, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(lookX + side * 9 + 1.2, -19.4, 1.3, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.fillStyle = '#23402a';
    }
    ellipse(ctx, -16, -10, 5, 3.4, 'rgba(240,140,130,0.6)');
    ellipse(ctx, 16, -10, 5, 3.4, 'rgba(240,140,130,0.6)');
    ctx.strokeStyle = '#3f7d3a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -36);
    ctx.quadraticCurveTo(2, -46, 9, -48);
    ctx.stroke();
    ellipse(ctx, 12, -48, 7, 4, '#7fc46a');
  } else {
    // Wolf: grey body, head with ears and snout, bushy tail, trotting legs.
    ctx.translate(x, y);
    const facing = Math.cos(enemy.angle) >= 0 ? 1 : -1;
    ctx.scale(facing, 1);
    const trot = Math.sin(time * 11 + enemy.seed * 20) * 6;
    ctx.strokeStyle = '#5e6a78';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    for (const [legX, phase] of [[-16, 0], [-8, Math.PI], [14, Math.PI], [22, 0]]) {
      ctx.beginPath();
      ctx.moveTo(legX, -12);
      ctx.lineTo(legX + Math.sin(time * 11 + phase) * 5, 2);
      ctx.stroke();
    }
    // Tail.
    ctx.strokeStyle = '#7e8c9c';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(-28, -26);
    ctx.quadraticCurveTo(-46, -34 + trot * 0.4, -50, -18);
    ctx.stroke();
    // Body.
    const bodyGradient = ctx.createLinearGradient(0, -44, 0, -8);
    bodyGradient.addColorStop(0, '#93a3b5');
    bodyGradient.addColorStop(1, '#6e7e90');
    ellipse(ctx, 0, -26, 34, 19, enemy.hitFlash > 0 ? '#ffffff' : bodyGradient);
    ellipse(ctx, -2, -18, 26, 11, 'rgba(240,246,250,0.75)');
    // Head.
    ellipse(ctx, 34, -36, 17, 15, enemy.hitFlash > 0 ? '#ffffff' : '#8496a9');
    ctx.beginPath();
    ctx.moveTo(44, -32);
    ctx.lineTo(62, -27);
    ctx.lineTo(44, -21);
    ctx.closePath();
    ctx.fillStyle = '#aebccb';
    ctx.fill();
    ellipse(ctx, 61, -27, 4.4, 3.6, '#2e2620');
    // Ears.
    for (const earX of [24, 38]) {
      ctx.beginPath();
      ctx.moveTo(earX - 6, -46);
      ctx.lineTo(earX, -62);
      ctx.lineTo(earX + 7, -46);
      ctx.closePath();
      ctx.fillStyle = '#5e6a78';
      ctx.fill();
    }
    // Amber eye.
    ctx.beginPath();
    ctx.arc(40, -39, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = '#e8a13a';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(41, -39, 1.5, 0, Math.PI * 2);
    ctx.fillStyle = '#2e2620';
    ctx.fill();
  }
  ctx.restore();
  // Name tag for readability.
  ctx.save();
  ctx.font = `bold 12px ${HUD_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(28,36,30,0.65)';
  const label = enemy.kind === 'slime' ? 'Slime' : 'Wolf';
  const width = ctx.measureText(label).width + 14;
  roundedRectPath(ctx, x - width / 2, y - 84, width, 20, 10);
  ctx.fill();
  ctx.fillStyle = '#ffe9d9';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y - 73);
  ctx.restore();
}

// --- Ground decor and pickups.

function drawDecor(ctx, item, time) {
  const { x, y, seed } = item;
  switch (item.kind) {
    case 'flower': {
      const colors = ['#e87aa0', '#f6d44d', '#ffffff', '#b48ce0', '#f0946a'];
      ctx.strokeStyle = '#4e7d3a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y - 8);
      ctx.stroke();
      ctx.fillStyle = colors[Math.floor(seed * colors.length) % colors.length];
      for (let i = 0; i < 5; i += 1) {
        const angle = (i / 5) * Math.PI * 2 + seed * 4;
        ctx.beginPath();
        ctx.arc(x + Math.cos(angle) * 4.4, y - 10 + Math.sin(angle) * 4.4, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ellipse(ctx, x, y - 10, 3, 3, '#f6b83c');
      break;
    }
    case 'grass': {
      ctx.strokeStyle = seed > 0.5 ? '#5d8f44' : '#6fa653';
      ctx.lineWidth = 2.2;
      for (let i = -1; i <= 1; i += 1) {
        ctx.beginPath();
        ctx.moveTo(x + i * 4, y);
        ctx.quadraticCurveTo(x + i * 6, y - 8, x + i * 8 + Math.sin(time * 2 + seed * 9) * 1.6, y - 13);
        ctx.stroke();
      }
      break;
    }
    case 'wheat': {
      ctx.strokeStyle = '#c49a34';
      ctx.lineWidth = 2.2;
      const sway = Math.sin(time * 2.2 + seed * 12) * 2.4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + sway * 0.4, y - 14, x + sway, y - 26);
      ctx.stroke();
      ctx.fillStyle = '#e8c95a';
      for (let i = 0; i < 4; i += 1) {
        ellipse(ctx, x + sway - 3 + (i % 2) * 6, y - 26 + i * 5, 3.4, 5, '#e8c95a');
      }
      break;
    }
    case 'mushroom': {
      ctx.fillStyle = '#f2e3c2';
      ctx.fillRect(x - 3, y - 8, 6, 9);
      ctx.beginPath();
      ctx.arc(x, y - 8, 9, Math.PI, 0);
      ctx.fillStyle = '#c94f4f';
      ctx.fill();
      ellipse(ctx, x - 3.4, y - 13, 2, 1.6, '#ffffff');
      ellipse(ctx, x + 3.6, y - 11, 1.7, 1.4, '#ffffff');
      break;
    }
    case 'rock': {
      ellipse(ctx, x + 3, y + 4, 15, 7, 'rgba(24,38,24,0.22)');
      ctx.beginPath();
      ctx.moveTo(x - 14, y + 4);
      ctx.lineTo(x - 8, y - 10);
      ctx.lineTo(x + 4, y - 14);
      ctx.lineTo(x + 15, y - 4);
      ctx.lineTo(x + 13, y + 5);
      ctx.closePath();
      ctx.fillStyle = '#98a2a8';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x - 8, y - 10);
      ctx.lineTo(x + 4, y - 14);
      ctx.lineTo(x + 6, y - 2);
      ctx.lineTo(x - 4, y - 1);
      ctx.closePath();
      ctx.fillStyle = '#b4bec4';
      ctx.fill();
      break;
    }
    case 'lily': {
      ctx.beginPath();
      ctx.arc(x, y, 13, 0.5 + seed, Math.PI * 2 + seed);
      ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fillStyle = '#4e8f5a';
      ctx.fill();
      if (seed > 0.6) {
        ellipse(ctx, x + 4, y - 3, 4.6, 3.6, '#f2a8c4');
        ellipse(ctx, x + 4, y - 4, 2.2, 1.8, '#fff0f6');
      }
      break;
    }
    case 'snow-sparkle': {
      const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(time * 2.6 + seed * 30));
      ctx.save();
      ctx.globalAlpha = twinkle;
      drawStarShape(ctx, x, y, 5.5, seed * 3, '#ffffff');
      ctx.restore();
      break;
    }
    default:
      break;
  }
}

function drawCoin(ctx, coin, time) {
  const bob = Math.sin(time * 3.4 + coin.seed * 20) * 3;
  const spin = Math.abs(Math.cos(time * 4.2 + coin.seed * 14));
  shadowEllipse(ctx, coin.x, coin.y + 8, 10, 4);
  ctx.save();
  ctx.translate(coin.x, coin.y - 12 + bob);
  ctx.scale(0.3 + spin * 0.7, 1);
  ctx.beginPath();
  ctx.arc(0, 0, 11, 0, Math.PI * 2);
  ctx.fillStyle = '#f6c83c';
  ctx.fill();
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = '#c4901e';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 6.6, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(196,144,30,0.7)';
  ctx.lineWidth = 2;
  ctx.stroke();
  drawStarShape(ctx, 0, 0, 4.6, 0, '#ffe9a8');
  ctx.restore();
}

function drawStarPickup(ctx, star, time) {
  const bob = Math.sin(time * 2.8 + star.seed * 20) * 4;
  const glow = ctx.createRadialGradient(star.x, star.y - 16 + bob, 2, star.x, star.y - 16 + bob, 34);
  glow.addColorStop(0, 'rgba(255, 190, 220, 0.65)');
  glow.addColorStop(1, 'rgba(255, 190, 220, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(star.x, star.y - 16 + bob, 34, 0, Math.PI * 2);
  ctx.fill();
  shadowEllipse(ctx, star.x, star.y + 8, 11, 4.4);
  drawStarShape(ctx, star.x, star.y - 16 + bob, 15, Math.sin(time * 2 + star.seed * 9) * 0.3, '#ffb3d9');
  drawStarShape(ctx, star.x, star.y - 16 + bob, 9, Math.sin(time * 2 + star.seed * 9) * 0.3, '#ffe3f0');
}

// --- Maps (minimap and full map share the drawing code).

function drawMapContents(ctx, state, rect, options) {
  const { labels = false, route = false, legend = false } = options;
  const scaleX = rect.width / WORLD.width;
  const scaleY = rect.height / WORLD.height;
  const toX = (x) => rect.x + x * scaleX;
  const toY = (y) => rect.y + y * scaleY;

  ctx.save();
  roundedRectPath(ctx, rect.x, rect.y, rect.width, rect.height, 12);
  ctx.clip();
  // Parchment-meadow base.
  ctx.fillStyle = '#7cab54';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  // District blobs.
  for (const district of DISTRICTS) {
    ellipse(ctx, toX(district.x), toY(district.y),
      district.radius * scaleX, district.radius * scaleY, district.ground);
  }
  // Sea.
  ctx.beginPath();
  ctx.moveTo(toX(SEA_SHORE[0].x), toY(SEA_SHORE[0].y));
  for (const point of SEA_SHORE.slice(1)) ctx.lineTo(toX(point.x), toY(point.y));
  ctx.lineTo(toX(1980), rect.y + rect.height);
  ctx.lineTo(rect.x, rect.y + rect.height);
  ctx.closePath();
  ctx.fillStyle = '#2f7fa8';
  ctx.fill();
  // River.
  ctx.beginPath();
  ctx.moveTo(toX(RIVER_PATH[0].x), toY(RIVER_PATH[0].y));
  for (const point of RIVER_PATH.slice(1)) ctx.lineTo(toX(point.x), toY(point.y));
  ctx.strokeStyle = '#3d93b8';
  ctx.lineWidth = Math.max(2.4, RIVER_WIDTH * scaleX);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  // Roads.
  ctx.strokeStyle = '#e3c491';
  ctx.lineWidth = Math.max(1.6, 34 * scaleX);
  ctx.lineCap = 'round';
  for (const [fromId, toId] of ROAD_EDGES) {
    const a = roadNodeById(fromId);
    const b = roadNodeById(toId);
    ctx.beginPath();
    ctx.moveTo(toX(a.x), toY(a.y));
    ctx.lineTo(toX(b.x), toY(b.y));
    ctx.stroke();
  }
  // Quest route as a bold dashed golden line.
  if (route && state.quest.stage < 3) {
    const points = routeToTarget(state);
    if (points.length > 1) {
      ctx.beginPath();
      ctx.moveTo(toX(points[0].x), toY(points[0].y));
      for (const point of points.slice(1)) ctx.lineTo(toX(point.x), toY(point.y));
      ctx.strokeStyle = '#8a5a14';
      ctx.lineWidth = labels ? 6.5 : 4;
      ctx.setLineDash([10, 8]);
      ctx.stroke();
      ctx.strokeStyle = '#ffd76a';
      ctx.lineWidth = labels ? 4 : 2.4;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  // Beacons: flame pins, bright when lit, hollow when dark.
  for (const beacon of state.beacons) {
    const bx = toX(beacon.x);
    const by = toY(beacon.y);
    const r = labels ? 13 : 7.5;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fillStyle = beacon.lit ? '#ffb347' : 'rgba(40,48,44,0.85)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fff3c4';
    ctx.stroke();
    drawFlame(ctx, bx, by + 2, labels ? 8.5 : 5, state.time, beacon.x * 0.01);
  }
  // Mira's house marker.
  const miraX = toX(1095);
  const miraY = toY(1505);
  ctx.beginPath();
  ctx.arc(miraX, miraY, labels ? 10 : 6, 0, Math.PI * 2);
  ctx.fillStyle = '#7a4a8c';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${labels ? 13 : 8}px ${HUD_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('M', miraX, miraY + 0.5);
  // Vehicles.
  for (const vehicle of [state.vehicles.cart, state.vehicles.boat]) {
    const vx = toX(vehicle.x);
    const vy = toY(vehicle.y);
    ctx.beginPath();
    ctx.arc(vx, vy, labels ? 8 : 4.6, 0, Math.PI * 2);
    ctx.fillStyle = vehicle.kind === 'cart' ? '#c94f4f' : '#3f7d8c';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }
  // Quest target pulsing ring.
  const target = questTarget(state);
  if (target) {
    const pulse = 1 + Math.sin(state.time * 4.4) * 0.22;
    ctx.beginPath();
    ctx.arc(toX(target.x), toY(target.y), (labels ? 24 : 14) * pulse, 0, Math.PI * 2);
    ctx.strokeStyle = '#ffd76a';
    ctx.lineWidth = labels ? 4 : 2.6;
    ctx.stroke();
  }
  // Player arrow.
  const px = toX(state.player.x);
  const py = toY(state.player.y);
  const arrowSize = labels ? 17 : 10.5;
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(state.player.angle);
  ctx.beginPath();
  ctx.moveTo(arrowSize, 0);
  ctx.lineTo(-arrowSize * 0.72, -arrowSize * 0.62);
  ctx.lineTo(-arrowSize * 0.38, 0);
  ctx.lineTo(-arrowSize * 0.72, arrowSize * 0.62);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = '#2e4a3a';
  ctx.stroke();
  ctx.restore();
  // Landmark labels on the full map.
  if (labels) {
    ctx.font = `bold 16.5px ${HUD_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const landmark of LANDMARKS) {
      const lx = toX(landmark.x);
      const ly = toY(landmark.y);
      const width = ctx.measureText(landmark.name).width + 16;
      roundedRectPath(ctx, lx - width / 2, ly - 13, width, 26, 13);
      ctx.fillStyle = 'rgba(28,36,30,0.82)';
      ctx.fill();
      ctx.fillStyle = '#ffeec4';
      ctx.fillText(landmark.name, lx, ly + 1);
    }
  }
  ctx.restore();

  // Frame.
  roundedRectPath(ctx, rect.x, rect.y, rect.width, rect.height, 12);
  ctx.strokeStyle = 'rgba(255, 214, 130, 0.75)';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  if (legend) {
    const items = [
      ['#ffb347', 'Lit beacon'],
      ['#3a4440', 'Dark beacon'],
      ['#7a4a8c', 'Keeper Mira'],
      ['#c94f4f', 'Wind cart'],
      ['#3f7d8c', 'Rowboat'],
      ['#ffd76a', 'Quest route'],
    ];
    ctx.save();
    ctx.font = `bold 14.5px ${HUD_FONT}`;
    ctx.textBaseline = 'middle';
    let legendX = rect.x + 14;
    const legendY = rect.y + rect.height + 24;
    for (const [color, label] of items) {
      ctx.beginPath();
      ctx.arc(legendX + 8, legendY, 8, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#fff3c4';
      ctx.stroke();
      ctx.fillStyle = '#ffeec4';
      ctx.textAlign = 'left';
      ctx.fillText(label, legendX + 21, legendY + 1);
      legendX += ctx.measureText(label).width + 42;
    }
    ctx.restore();
  }
}

// --- HUD.

function drawHeart(ctx, x, y, size, filled) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 20, size / 20);
  ctx.beginPath();
  ctx.moveTo(0, 7);
  ctx.bezierCurveTo(-13, -3, -9, -13, -4, -13);
  ctx.bezierCurveTo(-1, -13, 0, -10, 0, -8);
  ctx.bezierCurveTo(0, -10, 1, -13, 4, -13);
  ctx.bezierCurveTo(9, -13, 13, -3, 0, 7);
  ctx.closePath();
  ctx.fillStyle = filled ? '#e84f6a' : 'rgba(120,120,130,0.45)';
  ctx.fill();
  if (filled) {
    ellipse(ctx, -4.4, -8, 3, 2.2, 'rgba(255,255,255,0.65)');
  }
  ctx.restore();
}

function drawHud(ctx, state) {
  const { width, height } = state.view;
  const player = state.player;
  const target = questTarget(state);

  // --- Quest panel, top-left.
  const panelX = 16;
  const panelY = 16;
  const panelW = 356;
  const panelH = 128;
  panel(ctx, panelX, panelY, panelW, panelH);
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffd76a';
  ctx.font = `bold 14px ${HUD_FONT}`;
  ctx.fillText('QUEST · LIGHT THE FIVE BEACONS', panelX + 18, panelY + 30);
  ctx.fillStyle = '#fdf6dd';
  ctx.font = `bold 21px ${HUD_FONT}`;
  ctx.fillText(questObjectiveText(state), panelX + 18, panelY + 60, panelW - 36);
  if (target) {
    const distance = Math.round(distanceBetween(player.x, player.y, target.x, target.y) / 10);
    ctx.font = `16px ${HUD_FONT}`;
    ctx.fillStyle = '#d8e6c8';
    ctx.fillText(`Next: ${target.label} · ${distance} m`, panelX + 18, panelY + 88);
    // Direction arrow pointing toward the target.
    const angle = Math.atan2(target.y - player.y, target.x - player.x);
    ctx.save();
    ctx.translate(panelX + panelW - 38, panelY + 80);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(15, 0);
    ctx.lineTo(-9, -9);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-9, 9);
    ctx.closePath();
    ctx.fillStyle = '#ffd76a';
    ctx.fill();
    ctx.restore();
  }
  // Beacon pips.
  state.beacons.forEach((beacon, index) => {
    const pipX = panelX + 30 + index * 34;
    const pipY = panelY + panelH - 20;
    ctx.beginPath();
    ctx.arc(pipX, pipY, 12.5, 0, Math.PI * 2);
    ctx.fillStyle = beacon.lit ? 'rgba(255,179,71,0.9)' : 'rgba(255,255,255,0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,214,130,0.7)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    if (beacon.lit) drawFlame(ctx, pipX, pipY + 2, 7.5, state.time, index * 2);
    else {
      ctx.fillStyle = 'rgba(255,238,196,0.75)';
      ctx.font = `bold 11px ${HUD_FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(String(index + 1), pipX, pipY + 4);
      ctx.textAlign = 'left';
    }
  });
  ctx.fillStyle = '#d8e6c8';
  ctx.font = `14px ${HUD_FONT}`;
  ctx.fillText(`${litBeaconCount(state)} / 5 lit`, panelX + 208, panelY + panelH - 15);
  ctx.restore();

  // --- Hearts, coins, stars, stamina below the quest panel.
  const statusY = panelY + panelH + 12;
  panel(ctx, panelX, statusY, 356, 52, 12);
  ctx.save();
  for (let i = 0; i < 5; i += 1) {
    drawHeart(ctx, panelX + 28 + i * 30, statusY + 27, 24, i < player.hearts);
  }
  // Coin count.
  ctx.beginPath();
  ctx.arc(panelX + 196, statusY + 26, 11, 0, Math.PI * 2);
  ctx.fillStyle = '#f6c83c';
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = '#c4901e';
  ctx.stroke();
  drawStarShape(ctx, panelX + 196, statusY + 26, 5, 0, '#ffe9a8');
  ctx.fillStyle = '#fdf6dd';
  ctx.font = `bold 19px ${HUD_FONT}`;
  ctx.textBaseline = 'middle';
  ctx.fillText(String(state.coinsCollected), panelX + 213, statusY + 27);
  drawStarShape(ctx, panelX + 272, statusY + 26, 12, 0.2, '#ffb3d9');
  ctx.fillText(String(state.starsCollected), panelX + 289, statusY + 27);
  // Stamina bar (only when not full, to keep the HUD calm).
  if (player.stamina < 0.995 && !player.vehicle) {
    roundedRectPath(ctx, panelX + 18, statusY + 58, 180, 10, 5);
    ctx.fillStyle = 'rgba(28,36,30,0.75)';
    ctx.fill();
    roundedRectPath(ctx, panelX + 20, statusY + 60, 176 * player.stamina, 6, 3);
    ctx.fillStyle = player.stamina > 0.3 ? '#8fd06a' : '#e8a13a';
    ctx.fill();
  }
  // Elapsed quest timer.
  if (state.quest.stage >= 1) {
    const elapsed = (state.quest.finishedAt ?? state.time) - state.quest.startedAt;
    ctx.font = `bold 15px ${HUD_FONT}`;
    ctx.fillStyle = 'rgba(253,246,221,0.9)';
    ctx.textAlign = 'right';
    ctx.fillText(formatTime(Math.max(0, elapsed)), panelX + 340, statusY + 27);
    ctx.textAlign = 'left';
  }
  ctx.restore();

  // --- Minimap, top-right.
  const mapW = 252;
  const mapH = 182;
  const mapX = width - mapW - 16;
  const mapY = 16;
  panel(ctx, mapX - 8, mapY - 8, mapW + 16, mapH + 40, 14);
  drawMapContents(ctx, state, { x: mapX, y: mapY, width: mapW, height: mapH },
    { labels: false, route: true });
  ctx.save();
  ctx.fillStyle = '#ffeec4';
  ctx.font = `bold 13.5px ${HUD_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('LANTERN VALE · press M for map', mapX + mapW / 2, mapY + mapH + 24);
  ctx.restore();

  // --- Controls hint, bottom-left.
  ctx.save();
  ctx.font = `bold 13.5px ${HUD_FONT}`;
  const hint = 'WASD move · Shift sprint · E interact · Space swing · M map · P pause · N sound';
  const hintW = ctx.measureText(hint).width + 28;
  roundedRectPath(ctx, 16, height - 46, hintW, 32, 16);
  ctx.fillStyle = 'rgba(28,36,30,0.72)';
  ctx.fill();
  ctx.fillStyle = 'rgba(253,246,221,0.92)';
  ctx.textBaseline = 'middle';
  ctx.fillText(hint, 30, height - 29);
  ctx.restore();

  // --- Interact prompt, bottom centre.
  const interactable = nearestInteractable(state);
  if (interactable && state.started && !state.mapOpen) {
    ctx.save();
    ctx.font = `bold 18px ${HUD_FONT}`;
    const label = `[ E ]  ${interactable.label}`;
    const promptW = ctx.measureText(label).width + 40;
    const promptX = width / 2 - promptW / 2;
    const promptY = height - 92;
    panel(ctx, promptX, promptY, promptW, 44, 22);
    ctx.fillStyle = '#fdf6dd';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, width / 2, promptY + 23);
    ctx.restore();
  }

  // --- Dialog box above the prompt.
  if (state.dialog) {
    const boxW = Math.min(680, width - 80);
    const boxX = width / 2 - boxW / 2;
    const boxY = height - 196;
    panel(ctx, boxX, boxY, boxW, 88, 16);
    ctx.save();
    ctx.fillStyle = '#ffd76a';
    ctx.font = `bold 16px ${HUD_FONT}`;
    ctx.fillText(state.dialog.speaker, boxX + 22, boxY + 30);
    ctx.fillStyle = '#fdf6dd';
    ctx.font = `17.5px ${HUD_FONT}`;
    // Simple word wrap.
    const words = state.dialog.text.split(' ');
    const lines = [];
    let line = '';
    for (const word of words) {
      const trial = line ? `${line} ${word}` : word;
      if (ctx.measureText(trial).width > boxW - 44 && line) {
        lines.push(line);
        line = word;
      } else {
        line = trial;
      }
    }
    if (line) lines.push(line);
    lines.slice(0, 2).forEach((textLine, index) => {
      ctx.fillText(textLine, boxX + 22, boxY + 56 + index * 22);
    });
    ctx.restore();
  }

  // --- Banner, top centre.
  if (state.banner) {
    const remaining = state.banner.until - state.time;
    const alpha = clamp(Math.min(remaining / 0.5, 1), 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `bold 34px ${TITLE_FONT}`;
    const titleW = ctx.measureText(state.banner.text).width;
    ctx.font = `17px ${HUD_FONT}`;
    const subW = state.banner.subtext ? ctx.measureText(state.banner.subtext).width : 0;
    const bannerW = Math.max(titleW, subW) + 64;
    const bannerX = width / 2 - bannerW / 2;
    panel(ctx, bannerX, 22, bannerW, state.banner.subtext ? 92 : 66, 16);
    ctx.fillStyle = '#ffe9a8';
    ctx.font = `bold 34px ${TITLE_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(state.banner.text, width / 2, 64);
    if (state.banner.subtext) {
      ctx.fillStyle = '#d8e6c8';
      ctx.font = `17px ${HUD_FONT}`;
      ctx.fillText(state.banner.subtext, width / 2, 94);
    }
    ctx.restore();
  }
}

function drawFullMap(ctx, state) {
  const { width, height } = state.view;
  ctx.save();
  ctx.fillStyle = 'rgba(16, 24, 20, 0.78)';
  ctx.fillRect(0, 0, width, height);
  // Fit by both width and height so the legend and close hint below
  // the map stay on screen at 1280x720 and smaller windows.
  const mapW = Math.min(width - 90, 1010, (height - 205) * (WORLD.width / WORLD.height));
  const mapH = mapW * (WORLD.height / WORLD.width);
  const mapX = width / 2 - mapW / 2;
  const mapY = Math.max(64, height / 2 - mapH / 2 - 26);
  panel(ctx, mapX - 16, mapY - 58, mapW + 32, mapH + 132, 18);
  ctx.fillStyle = '#ffe9a8';
  ctx.font = `bold 32px ${TITLE_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('Map of Lantern Vale', width / 2, mapY - 18);
  // Compass.
  ctx.save();
  ctx.translate(mapX + mapW - 6, mapY - 30);
  ctx.beginPath();
  ctx.moveTo(0, -16);
  ctx.lineTo(8, 8);
  ctx.lineTo(0, 3);
  ctx.lineTo(-8, 8);
  ctx.closePath();
  ctx.fillStyle = '#ffd76a';
  ctx.fill();
  ctx.font = `bold 15px ${HUD_FONT}`;
  ctx.fillText('N', 0, 24);
  ctx.restore();
  drawMapContents(ctx, state, { x: mapX, y: mapY, width: mapW, height: mapH },
    { labels: true, route: true, legend: true });
  ctx.fillStyle = 'rgba(253,246,221,0.9)';
  ctx.font = `bold 15px ${HUD_FONT}`;
  ctx.fillText('Press M or Esc to close', width / 2, mapY + mapH + 62);
  ctx.restore();
}

function drawTitleScreen(ctx, state) {
  const { width, height } = state.view;
  ctx.save();
  // Warm dusk wash over the town scene behind.
  const wash = ctx.createLinearGradient(0, 0, 0, height);
  wash.addColorStop(0, 'rgba(30, 34, 64, 0.42)');
  wash.addColorStop(0.55, 'rgba(80, 44, 40, 0.28)');
  wash.addColorStop(1, 'rgba(20, 28, 22, 0.55)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, width, height);

  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#ffe9a8';
  ctx.font = `bold 84px ${TITLE_FONT}`;
  ctx.fillText('Lantern Vale', width / 2, height * 0.26);
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#fdf6dd';
  ctx.font = `italic 30px ${TITLE_FONT}`;
  ctx.fillText('Light the Five Beacons', width / 2, height * 0.26 + 52);
  ctx.shadowColor = 'transparent';

  // Five beacon flames in a row.
  for (let i = 0; i < 5; i += 1) {
    drawFlame(ctx, width / 2 + (i - 2) * 64, height * 0.26 + 104, 17, state.time, i * 3);
  }

  // Story + controls card.
  const cardW = Math.min(640, width - 70);
  const cardX = width / 2 - cardW / 2;
  const cardY = height * 0.47;
  panel(ctx, cardX, cardY, cardW, 218, 18);
  ctx.fillStyle = '#fdf6dd';
  ctx.font = `18.5px ${HUD_FONT}`;
  const story = [
    'The five beacons of the valley have gone dark.',
    'Talk to Keeper Mira, then light them all — by foot,',
    'wind cart and rowboat — before the mist rolls in.',
  ];
  story.forEach((line, index) => {
    ctx.fillText(line, width / 2, cardY + 42 + index * 27);
  });
  ctx.fillStyle = '#d8e6c8';
  ctx.font = `bold 16.5px ${HUD_FONT}`;
  const controls = [
    'WASD / arrows — move        Shift — sprint',
    'E — talk · light · ride        Space — lantern swing',
    'M — map        P — pause        N — sound on/off',
  ];
  controls.forEach((line, index) => {
    ctx.fillText(line, width / 2, cardY + 140 + index * 27);
  });

  // Pulsing start prompt.
  const pulse = 0.72 + Math.sin(state.time * 3.4) * 0.28;
  ctx.save();
  ctx.globalAlpha = pulse;
  ctx.fillStyle = '#ffd76a';
  ctx.font = `bold 27px ${HUD_FONT}`;
  ctx.fillText('Click or press Enter to begin', width / 2, cardY + 268);
  ctx.restore();
  ctx.restore();
}

function drawWinScreen(ctx, state) {
  const { width, height } = state.view;
  ctx.save();
  ctx.fillStyle = 'rgba(18, 26, 30, 0.5)';
  ctx.fillRect(0, 0, width, height);
  const cardW = Math.min(600, width - 70);
  const cardX = width / 2 - cardW / 2;
  const cardY = height / 2 - 190;
  panel(ctx, cardX, cardY, cardW, 380, 20);
  ctx.textAlign = 'center';
  for (let i = 0; i < 5; i += 1) {
    drawFlame(ctx, width / 2 + (i - 2) * 58, cardY + 62, 16, state.time, i * 2);
  }
  ctx.fillStyle = '#ffe9a8';
  ctx.font = `bold 46px ${TITLE_FONT}`;
  ctx.fillText('The Valley Glows Again!', width / 2, cardY + 128);
  ctx.fillStyle = '#fdf6dd';
  ctx.font = `19px ${HUD_FONT}`;
  ctx.fillText('All five beacons burn bright over Lantern Vale.', width / 2, cardY + 166);
  const elapsed = (state.quest.finishedAt ?? state.time) - state.quest.startedAt;
  ctx.font = `bold 22px ${HUD_FONT}`;
  ctx.fillStyle = '#d8e6c8';
  ctx.fillText(`Time  ${formatTime(Math.max(0, elapsed))}`, width / 2, cardY + 222);
  ctx.fillText(`Coins  ${state.coinsCollected}      Stars  ${state.starsCollected}`, width / 2, cardY + 260);
  ctx.fillStyle = '#ffd76a';
  ctx.font = `bold 19px ${HUD_FONT}`;
  ctx.fillText('Press Enter to keep exploring', width / 2, cardY + 326);
  ctx.restore();
}

// Day-cycle tint: returns [r, g, b, alpha] overlay plus a dusk factor
// (0 at noon, 1 at night) used for window and lantern glow strength.
function daylightTint(timeOfDay) {
  // Keyframes around the clock.
  const stops = [
    { t: 0.0, color: [16, 24, 58], alpha: 0.42 },   // midnight
    { t: 0.22, color: [40, 44, 84], alpha: 0.34 },  // pre-dawn
    { t: 0.3, color: [255, 160, 90], alpha: 0.16 }, // sunrise
    { t: 0.42, color: [255, 240, 200], alpha: 0.04 }, // morning
    { t: 0.55, color: [255, 255, 240], alpha: 0.0 }, // noon
    { t: 0.68, color: [255, 205, 130], alpha: 0.1 }, // afternoon gold
    { t: 0.74, color: [255, 140, 70], alpha: 0.2 }, // sunset
    { t: 0.82, color: [50, 44, 90], alpha: 0.34 },  // dusk
    { t: 1.0, color: [16, 24, 58], alpha: 0.42 },
  ];
  for (let i = 0; i + 1 < stops.length; i += 1) {
    const a = stops[i];
    const b = stops[i + 1];
    if (timeOfDay >= a.t && timeOfDay <= b.t) {
      const t = (timeOfDay - a.t) / (b.t - a.t);
      const color = a.color.map((channel, index) => Math.round(lerp(channel, b.color[index], t)));
      const alpha = lerp(a.alpha, b.alpha, t);
      const duskFactor = clamp(alpha / 0.42, 0, 1);
      return { color, alpha, duskFactor };
    }
  }
  return { color: [255, 255, 255], alpha: 0, duskFactor: 0 };
}

// --- Renderer object.

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const terrain = paintTerrain();
  // Pre-scattered water sparkle points (sea + river).
  const sparkleRng = makeRng(424242);
  const sparkles = [];
  let guard = 0;
  while (sparkles.length < 340 && guard < 6000) {
    guard += 1;
    const x = sparkleRng.range(30, WORLD.width - 30);
    const y = sparkleRng.range(30, WORLD.height - 30);
    if (isOpenWater(x, y)) sparkles.push({ x, y, seed: sparkleRng() });
  }

  function resize(state) {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    state.view = { width, height };
    return dpr;
  }

  function draw(state) {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    const { width, height } = state.view;
    const time = state.time;
    const cameraX = state.camera.x - width / 2;
    const cameraY = state.camera.y - height / 2;
    const tint = daylightTint(state.timeOfDay);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#2c4a34';
    ctx.fillRect(0, 0, width, height);

    // --- World space.
    ctx.save();
    ctx.translate(-cameraX, -cameraY);

    // Terrain slice.
    ctx.drawImage(terrain, cameraX, cameraY, width, height, cameraX, cameraY, width, height);

    // Animated water sparkles in view.
    ctx.save();
    for (const sparkle of sparkles) {
      if (sparkle.x < cameraX - 30 || sparkle.x > cameraX + width + 30 ||
          sparkle.y < cameraY - 30 || sparkle.y > cameraY + height + 30) continue;
      const twinkle = 0.25 + 0.75 * Math.abs(Math.sin(time * 2.2 + sparkle.seed * 40));
      ctx.globalAlpha = twinkle * 0.8;
      ctx.strokeStyle = '#dff4ff';
      ctx.lineWidth = 2.2;
      const w = 7 + sparkle.seed * 9;
      ctx.beginPath();
      ctx.moveTo(sparkle.x - w, sparkle.y);
      ctx.quadraticCurveTo(sparkle.x, sparkle.y - 3.4, sparkle.x + w, sparkle.y);
      ctx.stroke();
    }
    ctx.restore();

    // Click-to-move marker.
    if (state.clickTarget) {
      const marker = state.clickTarget;
      ctx.beginPath();
      ctx.arc(marker.x, marker.y, 15 + Math.sin(time * 6) * 3, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(marker.x, marker.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd76a';
      ctx.fill();
    }

    // Ground decor in view.
    for (const item of state.decor) {
      if (item.x < cameraX - 40 || item.x > cameraX + width + 40 ||
          item.y < cameraY - 50 || item.y > cameraY + height + 40) continue;
      drawDecor(ctx, item, time);
    }
    // Pickups.
    for (const coin of state.coins) {
      if (coin.taken) continue;
      if (coin.x < cameraX - 40 || coin.x > cameraX + width + 40 ||
          coin.y < cameraY - 50 || coin.y > cameraY + height + 40) continue;
      drawCoin(ctx, coin, time);
    }
    for (const star of state.stars) {
      if (star.taken) continue;
      if (star.x < cameraX - 50 || star.x > cameraX + width + 50 ||
          star.y < cameraY - 60 || star.y > cameraY + height + 50) continue;
      drawStarPickup(ctx, star, time);
    }

    // --- Y-sorted standing objects.
    const drawables = [];
    const inView = (x, y, pad = 190) =>
      x > cameraX - pad && x < cameraX + width + pad &&
      y > cameraY - pad - 120 && y < cameraY + height + pad;
    for (const tree of state.trees) {
      if (inView(tree.x, tree.y)) drawables.push({ y: tree.y, draw: () => drawTree(ctx, tree, time) });
    }
    for (const house of HOUSES) {
      if (inView(house.x, house.y, 260)) {
        drawables.push({ y: house.y + house.height / 2, draw: () => drawHouse(ctx, house, time, tint.duskFactor) });
      }
    }
    if (inView(CLOCK_TOWER.x, CLOCK_TOWER.y, 300)) {
      drawables.push({ y: CLOCK_TOWER.y + CLOCK_TOWER.height / 2, draw: () => drawClockTower(ctx, time, tint.duskFactor) });
    }
    for (const stall of MARKET_STALLS) {
      if (inView(stall.x, stall.y)) drawables.push({ y: stall.y + 36, draw: () => drawStall(ctx, stall) });
    }
    for (const peak of MOUNTAIN_PEAKS) {
      if (inView(peak.x, peak.y, 420)) {
        drawables.push({ y: peak.y + peak.size * 0.45, draw: () => drawPeak(ctx, peak) });
      }
    }
    for (const beacon of state.beacons) {
      if (inView(beacon.x, beacon.y, 520)) {
        drawables.push({ y: beacon.y + 12, draw: () => drawBeacon(ctx, beacon, time) });
      }
    }
    for (const landmark of LANDMARKS) {
      if (inView(landmark.x, landmark.y, 260)) {
        drawables.push({ y: landmark.y + 34, draw: () => drawSign(ctx, landmark) });
      }
    }
    // Vehicles (the occupied one is drawn with the player on top).
    for (const vehicle of [state.vehicles.cart, state.vehicles.boat]) {
      const occupied = state.player.vehicle === vehicle.kind;
      if (inView(vehicle.x, vehicle.y, 220)) {
        drawables.push({
          y: vehicle.y + 18,
          draw: () => (vehicle.kind === 'cart'
            ? drawCart(ctx, vehicle, time, occupied)
            : drawBoat(ctx, vehicle, time, occupied)),
        });
      }
    }
    // NPCs with name labels; Mira gets a quest marker when relevant.
    for (const npc of state.npcs) {
      if (!inView(npc.x, npc.y)) continue;
      const walking = distanceBetween(npc.x, npc.y, npc.targetX, npc.targetY) > 8;
      const isMira = npc.id === 'mira';
      const marker = isMira && (state.quest.stage === 0 || state.quest.stage === 2) ? '!' : null;
      const bubble = npc.bubbleTimer > 0 && !isMira
        ? npc.lines[(npc.lineIndex + npc.lines.length - 1) % npc.lines.length]
        : null;
      drawables.push({
        y: npc.y,
        draw: () => drawPerson(ctx, npc, time, {
          coat: npc.coat, hat: npc.hat, skin: npc.skin,
          scale: npc.small ? 0.72 : 0.96,
          walking, walkPhase: npc.walkPhase, angle: npc.angle,
          name: npc.name, marker, bubble,
        }),
      });
    }
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0 || !inView(enemy.x, enemy.y)) continue;
      drawables.push({ y: enemy.y, draw: () => drawEnemy(ctx, enemy, time) });
    }
    // The player (seated pose when riding).
    const player = state.player;
    drawables.push({
      y: player.y + (player.vehicle ? 20 : 0),
      draw: () => {
        if (player.hurtTimer > 0 && Math.floor(time * 14) % 2 === 0) {
          ctx.save();
          ctx.globalAlpha = 0.55;
        }
        drawPerson(ctx, player, time, {
          coat: '#2e7d74', hat: '#1f5a52', skin: '#f4cfa4',
          scale: 1.04,
          walking: player.moving && !player.vehicle,
          walkPhase: player.walkPhase,
          angle: player.angle,
          lantern: true,
          swingTimer: player.swingTimer,
          seated: Boolean(player.vehicle),
          name: null,
        });
        if (player.hurtTimer > 0 && Math.floor(time * 14) % 2 === 0) ctx.restore();
      },
    });

    drawables.sort((a, b) => a.y - b.y);
    for (const drawable of drawables) drawable.draw();

    // Golden route dots along the roads toward the quest target.
    // Drawn after the standing objects so the guidance trail is never
    // hidden behind a stall or rooftop; the white halo keeps the
    // dots readable on pale plaza stones and distinct from coins.
    if (state.started && state.quest.stage >= 1 && state.quest.stage < 3) {
      const route = routeToTarget(state);
      if (route.length > 1) {
        const total = polylineLength(route);
        const spacing = 62;
        const offset = (time * 46) % spacing;
        for (let d = 40 + offset; d < total - 26; d += spacing) {
          const point = pointAlongPolyline(route, d);
          if (point.x < cameraX - 40 || point.x > cameraX + width + 40 ||
              point.y < cameraY - 40 || point.y > cameraY + height + 40) continue;
          const pulse = 1 + Math.sin(time * 4 - d * 0.02) * 0.16;
          ctx.beginPath();
          ctx.arc(point.x, point.y, 12 * pulse, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255, 250, 235, 0.92)';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(point.x, point.y, 8.6 * pulse, 0, Math.PI * 2);
          ctx.fillStyle = '#ffb347';
          ctx.fill();
          ctx.lineWidth = 2.6;
          ctx.strokeStyle = '#8a5a14';
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(point.x - 2.6, point.y - 2.6, 2.8, 0, Math.PI * 2);
          ctx.fillStyle = '#fff6d8';
          ctx.fill();
        }
        // Pulsing ring around the quest target itself.
        const target = questTarget(state);
        if (target) {
          ctx.beginPath();
          ctx.arc(target.x, target.y, 46 + Math.sin(time * 4) * 6, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255, 215, 106, 0.85)';
          ctx.lineWidth = 4;
          ctx.setLineDash([12, 9]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }

    // Particles.
    for (const particle of state.particles) {
      const age = time - particle.bornAt;
      const alpha = clamp(1 - age / particle.life, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // Floating text labels.
    ctx.save();
    ctx.font = `bold 19px ${HUD_FONT}`;
    ctx.textAlign = 'center';
    for (const floater of state.floaters) {
      const age = time - floater.bornAt;
      ctx.globalAlpha = clamp(1 - age / 1.25, 0, 1);
      ctx.fillStyle = floater.color;
      ctx.strokeStyle = 'rgba(40,32,18,0.7)';
      ctx.lineWidth = 3.4;
      const y = floater.y - age * 44;
      ctx.strokeText(floater.text, floater.x, y);
      ctx.fillText(floater.text, floater.x, y);
    }
    ctx.restore();

    // Lantern and beacon glows (additive-feeling radial gradients).
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glowAt = (x, y, radius, strength) => {
      const gradient = ctx.createRadialGradient(x, y, 4, x, y, radius);
      gradient.addColorStop(0, `rgba(255, 196, 96, ${strength})`);
      gradient.addColorStop(1, 'rgba(255, 196, 96, 0)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    };
    glowAt(player.x, player.y - 26, 150 + tint.duskFactor * 90, 0.16 + tint.duskFactor * 0.2);
    for (const beacon of state.beacons) {
      if (!beacon.lit) continue;
      if (!inView(beacon.x, beacon.y, 420)) continue;
      const flameY = beacon.kind === 'lighthouse' ? beacon.y - 154
        : beacon.kind === 'windmill' ? beacon.y - 150
        : beacon.kind === 'summit-fire' ? beacon.y - 76
        : beacon.y - 80;
      glowAt(beacon.x, flameY, 240, 0.2 + tint.duskFactor * 0.22);
    }
    ctx.restore();

    ctx.restore(); // world space

    // --- Daylight tint and vignette over the world (not the HUD).
    if (tint.alpha > 0.003) {
      ctx.fillStyle = `rgba(${tint.color[0]}, ${tint.color[1]}, ${tint.color[2]}, ${tint.alpha})`;
      ctx.fillRect(0, 0, width, height);
    }
    const vignette = ctx.createRadialGradient(
      width / 2, height / 2, Math.min(width, height) * 0.52,
      width / 2, height / 2, Math.max(width, height) * 0.78,
    );
    vignette.addColorStop(0, 'rgba(10,18,14,0)');
    vignette.addColorStop(1, 'rgba(10,18,14,0.34)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);

    // --- Screen-space overlays.
    if (!state.started) {
      drawTitleScreen(ctx, state);
      return;
    }
    drawHud(ctx, state);
    if (state.mapOpen) drawFullMap(ctx, state);
    if (state.paused && !state.mapOpen) {
      ctx.save();
      ctx.fillStyle = 'rgba(16,24,20,0.55)';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#ffe9a8';
      ctx.font = `bold 52px ${TITLE_FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('Paused', width / 2, height / 2 - 8);
      ctx.fillStyle = '#fdf6dd';
      ctx.font = `19px ${HUD_FONT}`;
      ctx.fillText('Press P to keep exploring', width / 2, height / 2 + 34);
      ctx.restore();
    }
    if (state.quest.stage === 3 && !state.winDismissed) {
      drawWinScreen(ctx, state);
    }
  }

  return { draw, resize };
}
