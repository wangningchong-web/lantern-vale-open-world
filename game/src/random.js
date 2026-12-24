// random.js — seeded pseudo-random numbers and small math helpers.
// The whole world is generated from one seed, so every player sees
// the same valley and the ?shot= screenshot scenes are reproducible.
// The generator is mulberry32: tiny and fast, for placing trees.

/**
 * Create a seeded random number generator.
 * Returns a function that yields floats in [0, 1), plus convenience
 * methods attached to that function (range, int, pick, chance).
 */
export function makeRng(seed) {
  // mulberry32 keeps a single 32-bit state word.
  let state = (seed >>> 0) || 1;

  function nextFloat() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // Float in [min, max).
  nextFloat.range = (min, max) => min + nextFloat() * (max - min);

  // Integer in [min, max], both ends inclusive.
  nextFloat.int = (min, max) => Math.floor(nextFloat.range(min, max + 1));

  // One element of an array, chosen uniformly.
  nextFloat.pick = (items) => items[Math.floor(nextFloat() * items.length)];

  // True with the given probability (0..1).
  nextFloat.chance = (probability) => nextFloat() < probability;

  // A point inside a disc of the given radius around (cx, cy).
  // sqrt() on the radius keeps points evenly spread instead of
  // clustering in the middle.
  nextFloat.pointInDisc = (cx, cy, radius) => {
    const angle = nextFloat() * Math.PI * 2;
    const distance = Math.sqrt(nextFloat()) * radius;
    return {
      x: cx + Math.cos(angle) * distance,
      y: cy + Math.sin(angle) * distance,
    };
  };

  return nextFloat;
}

// --- Small math helpers shared by simulation and renderer.

/** Clamp value into the closed interval [min, max]. */
export function clamp(value, min, max) {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/** Linear interpolation between a and b by t (0..1). */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Euclidean distance between two points. */
export function distanceBetween(ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  return Math.sqrt(dx * dx + dy * dy);
}

/** Squared distance — cheaper when only comparing distances. */
export function distanceSquared(ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  return dx * dx + dy * dy;
}

/**
 * Distance from point (px, py) to the line segment (ax, ay)-(bx, by).
 * Used to decide whether a point is in the river, on a road, or close
 * enough to a path that no tree should grow there.
 */
export function distanceToSegment(px, py, ax, ay, bx, by) {
  const segmentX = bx - ax;
  const segmentY = by - ay;
  const lengthSquared = segmentX * segmentX + segmentY * segmentY;
  if (lengthSquared === 0) return distanceBetween(px, py, ax, ay);
  // Project the point onto the segment's line, clamped to the segment.
  let t = ((px - ax) * segmentX + (py - ay) * segmentY) / lengthSquared;
  t = clamp(t, 0, 1);
  const closestX = ax + t * segmentX;
  const closestY = ay + t * segmentY;
  return distanceBetween(px, py, closestX, closestY);
}

/** Shortest distance from a point to any segment of a polyline. */
export function distanceToPolyline(px, py, points) {
  let best = Infinity;
  for (let i = 0; i + 1 < points.length; i += 1) {
    const d = distanceToSegment(
      px, py,
      points[i].x, points[i].y,
      points[i + 1].x, points[i + 1].y,
    );
    if (d < best) best = d;
  }
  return best;
}

/**
 * Total length of a polyline, plus the point at a given distance along
 * it. The quest route dots are placed with pointAlongPolyline so they
 * follow the roads instead of cutting across fields and rivers.
 */
export function polylineLength(points) {
  let total = 0;
  for (let i = 0; i + 1 < points.length; i += 1) {
    total += distanceBetween(points[i].x, points[i].y, points[i + 1].x, points[i + 1].y);
  }
  return total;
}

export function pointAlongPolyline(points, wantedDistance) {
  let remaining = wantedDistance;
  for (let i = 0; i + 1 < points.length; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const segmentLength = distanceBetween(a.x, a.y, b.x, b.y);
    if (remaining <= segmentLength) {
      const t = segmentLength === 0 ? 0 : remaining / segmentLength;
      return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
    }
    remaining -= segmentLength;
  }
  const last = points[points.length - 1];
  return { x: last.x, y: last.y };
}

/** Normalize an angle to the range (-PI, PI]. */
export function wrapAngle(angle) {
  let wrapped = angle;
  while (wrapped > Math.PI) wrapped -= Math.PI * 2;
  while (wrapped <= -Math.PI) wrapped += Math.PI * 2;
  return wrapped;
}

/** Turn angle `from` toward angle `to` by at most maxStep radians. */
export function turnToward(from, to, maxStep) {
  const difference = wrapAngle(to - from);
  if (Math.abs(difference) <= maxStep) return to;
  return from + Math.sign(difference) * maxStep;
}
