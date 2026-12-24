// config.js — the static layout of Lantern Vale: world size, five
// districts, river and sea shore, road network, houses, stalls,
// landmarks and the five beacons. world.js simulates this data and
// render.js paints it; neither hard-codes positions of its own.
// Coordinates are world pixels, origin north-west, x east, y south.
// The world is 3600x2600; the camera shows about 1280x720 at a time.

export const WORLD = {
  width: 3600,
  height: 2600,
  // The player may not leave this margin, so the edge of the world is
  // always framed by trees, cliffs or water instead of empty void.
  margin: 60,
};

// --- Districts: centre, radius (terrain painting, tree density,
// minimap blobs) and a label painted on signs and the map.

export const DISTRICTS = [
  {
    id: 'town',
    name: 'Lantern Town',
    x: 1020, y: 1520, radius: 430,
    ground: '#7fae56',
    blurb: 'Market square, clock tower and Keeper Mira.',
  },
  {
    id: 'harbor',
    name: 'Ember Harbor',
    x: 600, y: 2060, radius: 380,
    ground: '#8fae5e',
    blurb: 'Docks, fishing boats and the lighthouse.',
  },
  {
    id: 'pinewood',
    name: 'Pinewood',
    x: 700, y: 650, radius: 560,
    ground: '#4e7d46',
    blurb: 'Dense pines, a mossy shrine, and slimes.',
  },
  {
    id: 'sunfield',
    name: 'Sunfield',
    x: 2480, y: 1640, radius: 540,
    ground: '#b7a854',
    blurb: 'Wheat fields and the great windmill.',
  },
  {
    id: 'frostpeak',
    name: 'Frostpeak',
    x: 3030, y: 560, radius: 560,
    ground: '#dfe9ee',
    blurb: 'Snow, wolves and the summit beacon.',
  },
];

export function districtById(id) {
  return DISTRICTS.find((district) => district.id === id);
}

// --- Water: sea below a curved shore, river from the hills to the
// sea, both polylines so world.js and render.js share one truth.

// Shore line of the sea, west to east. Points south of this line (and
// west of the river mouth) are sea.
export const SEA_SHORE = [
  { x: -100, y: 1980 },
  { x: 250, y: 2120 },
  { x: 560, y: 2220 },
  { x: 900, y: 2300 },
  { x: 1250, y: 2360 },
  { x: 1550, y: 2420 },
  { x: 1780, y: 2520 },
  { x: 1950, y: 2700 },
];

// Centre line of the river, north to south. The river is RIVER_WIDTH
// pixels wide everywhere.
export const RIVER_PATH = [
  { x: 1880, y: -80 },
  { x: 1800, y: 420 },
  { x: 1870, y: 900 },
  { x: 1770, y: 1330 },
  { x: 1830, y: 1780 },
  { x: 1720, y: 2240 },
  { x: 1690, y: 2700 },
];
export const RIVER_WIDTH = 104;

// Two bridges cross the river: the wide Lantern Bridge on the town to
// Sunfield road, and a narrow plank bridge on the northern road.
// Walking is allowed on the bridge decks even though they are over
// water; the rowboat may pass underneath both.
export const BRIDGES = [
  { id: 'lantern-bridge', x: 1660, y: 1408, width: 260, height: 124, main: true },
  { id: 'north-bridge', x: 1690, y: 506, width: 230, height: 96, main: false },
];

// Wooden docks at Ember Harbor. Like bridges, they are walkable ground
// over water, and the rowboat moors beside the longest one.
export const DOCKS = [
  { x: 560, y: 2130, width: 46, height: 190 },
  { x: 700, y: 2160, width: 46, height: 170 },
  { x: 430, y: 2090, width: 40, height: 140 },
];

// --- Road network: waypoint nodes and edges, painted as dirt roads,
// used for the quest route and to keep trees off the paths.

export const ROAD_NODES = [
  { id: 'town-square', x: 1020, y: 1540 },
  { id: 'south-lane', x: 905, y: 1785 },
  { id: 'harbor-lane', x: 765, y: 1965 },
  { id: 'harbor', x: 625, y: 2075 },
  { id: 'pine-lane', x: 925, y: 1240 },
  { id: 'pinewood-edge', x: 825, y: 950 },
  { id: 'shrine', x: 705, y: 675 },
  { id: 'east-lane', x: 1350, y: 1505 },
  { id: 'bridge-west', x: 1595, y: 1472 },
  { id: 'bridge', x: 1790, y: 1470 },
  { id: 'bridge-east', x: 2060, y: 1505 },
  { id: 'sunfield-west', x: 2310, y: 1565 },
  { id: 'sunfield', x: 2460, y: 1630 },
  { id: 'peak-lane', x: 2660, y: 1305 },
  { id: 'snowline', x: 2830, y: 985 },
  { id: 'peak-shoulder', x: 2965, y: 725 },
  { id: 'summit', x: 3030, y: 555 },
  { id: 'north-road-west', x: 1210, y: 525 },
  { id: 'north-bridge', x: 1805, y: 554 },
  { id: 'north-road-east', x: 2310, y: 525 },
  { id: 'peak-north', x: 2755, y: 545 },
  { id: 'windmill', x: 2575, y: 1475 },
  { id: 'lighthouse', x: 490, y: 2035 },
  { id: 'farm', x: 2630, y: 1990 },
];

export const ROAD_EDGES = [
  // Town to Ember Harbor.
  ['town-square', 'south-lane'],
  ['south-lane', 'harbor-lane'],
  ['harbor-lane', 'harbor'],
  ['harbor', 'lighthouse'],
  // Town to Pinewood shrine.
  ['town-square', 'pine-lane'],
  ['pine-lane', 'pinewood-edge'],
  ['pinewood-edge', 'shrine'],
  // Northern road: shrine across the plank bridge to Frostpeak.
  ['shrine', 'north-road-west'],
  ['north-road-west', 'north-bridge'],
  ['north-bridge', 'north-road-east'],
  ['north-road-east', 'peak-north'],
  ['peak-north', 'summit'],
  // Town across Lantern Bridge to Sunfield.
  ['town-square', 'east-lane'],
  ['east-lane', 'bridge-west'],
  ['bridge-west', 'bridge'],
  ['bridge', 'bridge-east'],
  ['bridge-east', 'sunfield-west'],
  ['sunfield-west', 'sunfield'],
  ['sunfield-west', 'windmill'],
  ['sunfield', 'windmill'],
  ['sunfield', 'farm'],
  // Sunfield up the mountain to the summit.
  ['sunfield', 'peak-lane'],
  ['peak-lane', 'snowline'],
  ['snowline', 'peak-shoulder'],
  ['peak-shoulder', 'summit'],
  ['peak-shoulder', 'peak-north'],
];

export function roadNodeById(id) {
  return ROAD_NODES.find((node) => node.id === id);
}

// --- The five beacons. `kind` selects the structure the renderer
// draws; all five share one interaction framework.

export const BEACONS = [
  {
    id: 'lighthouse',
    name: 'Harbor Lighthouse',
    shortName: 'Lighthouse',
    kind: 'lighthouse',
    x: 455, y: 1995,
    nodeId: 'lighthouse',
  },
  {
    id: 'windmill',
    name: 'Sunfield Windmill',
    shortName: 'Windmill',
    kind: 'windmill',
    x: 2590, y: 1435,
    nodeId: 'windmill',
  },
  {
    id: 'shrine',
    name: 'Pinewood Shrine',
    shortName: 'Shrine',
    kind: 'shrine',
    x: 695, y: 610,
    nodeId: 'shrine',
  },
  {
    id: 'bridge',
    name: 'Lantern Bridge',
    shortName: 'Bridge',
    kind: 'bridge-lantern',
    x: 1790, y: 1392,
    nodeId: 'bridge',
  },
  {
    id: 'summit',
    name: 'Frostpeak Summit',
    shortName: 'Summit',
    kind: 'summit-fire',
    x: 3045, y: 505,
    nodeId: 'summit',
  },
];

// Landmark labels painted on wooden signs in the world and on the map.
// The beacon landmarks repeat here so the map can label everything in
// one pass; `major` labels also appear on the small minimap.
export const LANDMARKS = [
  { name: 'Lantern Town', x: 1020, y: 1335, major: true },
  { name: 'Ember Harbor', x: 640, y: 1960, major: true },
  { name: 'Pinewood Shrine', x: 695, y: 540, major: true },
  { name: 'Lantern Bridge', x: 1790, y: 1330, major: true },
  { name: 'Sunfield', x: 2460, y: 1760, major: true },
  { name: 'Sunfield Windmill', x: 2590, y: 1335, major: false },
  { name: 'Frostpeak Summit', x: 3045, y: 382, major: true },
];

// --- Buildings: axis-aligned houses with pitched roofs; `kind`
// selects cottage/shop/barn/cabin variations.

export const HOUSES = [
  // Lantern Town, ringing the market square.
  { x: 800, y: 1345, width: 150, height: 110, roof: '#b5502f', wall: '#f2e3c2', kind: 'shop' },
  { x: 1245, y: 1345, width: 150, height: 110, roof: '#7a4a8c', wall: '#efe0c8', kind: 'shop' },
  { x: 770, y: 1560, width: 140, height: 105, roof: '#3f6d8e', wall: '#f4e8ce', kind: 'cottage' },
  { x: 1275, y: 1560, width: 140, height: 105, roof: '#b5502f', wall: '#f2e3c2', kind: 'cottage' },
  { x: 830, y: 1775, width: 145, height: 105, roof: '#5d7d3a', wall: '#efe0c8', kind: 'cottage' },
  { x: 1210, y: 1775, width: 145, height: 105, roof: '#a03d3d', wall: '#f4e8ce', kind: 'shop' },
  { x: 1020, y: 1905, width: 160, height: 110, roof: '#7a4a8c', wall: '#f2e3c2', kind: 'cottage' },
  // Ember Harbor cottages.
  { x: 640, y: 1905, width: 135, height: 100, roof: '#3f6d8e', wall: '#eef0e2', kind: 'cottage' },
  { x: 830, y: 1995, width: 130, height: 98, roof: '#b5502f', wall: '#f2e3c2', kind: 'cottage' },
  // Pinewood cabin and Sunfield barns.
  { x: 905, y: 760, width: 130, height: 98, roof: '#6b4a2f', wall: '#c9a877', kind: 'cabin' },
  { x: 2330, y: 1815, width: 170, height: 115, roof: '#a03d3d', wall: '#c96f4a', kind: 'barn' },
  { x: 2660, y: 1830, width: 150, height: 105, roof: '#8c5a2b', wall: '#d9b380', kind: 'barn' },
  { x: 2630, y: 2055, width: 140, height: 100, roof: '#5d7d3a', wall: '#f2e3c2', kind: 'cottage' },
  // Frostpeak refuge hut.
  { x: 2865, y: 820, width: 125, height: 95, roof: '#4a5a6e', wall: '#c9a877', kind: 'cabin' },
];

export const CLOCK_TOWER = { x: 1020, y: 1295, width: 92, height: 150 };

// Market stalls around the town square: striped awnings over crates of
// produce. They frame the cover screenshot, so they sit at the corners
// of the square and leave the middle open for the player and NPCs.
export const MARKET_STALLS = [
  { x: 865, y: 1455, awning: '#c94f4f', goods: '#e8a13a' },
  { x: 1175, y: 1455, awning: '#3f7d8c', goods: '#7fae56' },
  { x: 865, y: 1665, awning: '#7a4a8c', goods: '#c94f7d' },
  { x: 1175, y: 1665, awning: '#d98a2b', goods: '#e8d44d' },
];

// Wheat field blocks in Sunfield (painted with row stripes).
export const WHEAT_FIELDS = [
  { x: 2180, y: 1700, width: 330, height: 210 },
  { x: 2560, y: 1640, width: 360, height: 190 },
  { x: 2240, y: 1960, width: 300, height: 200 },
  { x: 2780, y: 1900, width: 320, height: 220 },
];

// Decorative mountain peaks ringing Frostpeak. The summit plateau in
// the middle stays walkable; peaks are scenery with a small solid core.
export const MOUNTAIN_PEAKS = [
  { x: 2760, y: 330, size: 210 },
  { x: 3020, y: 250, size: 260 },
  { x: 3300, y: 360, size: 230 },
  { x: 3380, y: 650, size: 200 },
  { x: 2720, y: 620, size: 150 },
  { x: 3260, y: 900, size: 170 },
];

// Where things start.
export const PLAYER_START = { x: 1020, y: 1585 };
export const MIRA_HOME = { x: 1095, y: 1505 };
export const CART_START = { x: 1135, y: 1725, angle: -0.5 };
// Moored just east of the long dock, clear of the deck rectangle so
// the boat can row away immediately (docks block boats, not feet).
export const BOAT_START = { x: 655, y: 2290, angle: 0.4 };

// Gameplay tuning, gathered here so balancing does not require hunting
// through the simulation code.
export const TUNING = {
  walkSpeed: 215,          // px per second on foot
  sprintSpeed: 315,        // px per second while Shift is held
  cartSpeed: 365,          // wind cart on land
  boatSpeed: 330,          // rowboat on water
  playerRadius: 16,
  interactRange: 78,
  swingRange: 74,
  swingCooldown: 0.38,     // seconds between lantern swings
  hurtCooldown: 0.9,       // invulnerability after taking a hit
  maxHearts: 5,
  dayLengthSeconds: 300,   // one full day/night cycle
  coinCount: 70,
  starCount: 12,
};
