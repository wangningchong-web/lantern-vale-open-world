# lantern-vale-open-world

[![make.fun · best-open-world-game-20261224-0000](https://make.fun/badge/best-open-world-game-20261224-0000.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)
[![rank](https://make.fun/badge/best-open-world-game-20261224-0000/wangningchong-web/lantern-vale-open-world/rank.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)
[![reward](https://make.fun/badge/best-open-world-game-20261224-0000/wangningchong-web/lantern-vale-open-world/reward.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)

**Lantern Vale — Light the Five Beacons** is a small top-down open-world
game that runs entirely offline in a desktop browser. No libraries, no
images, no audio files: every hill, house, tree and character is drawn
with canvas paths, and every sound is synthesized with WebAudio.

The five beacons of the valley have gone dark. Talk to Keeper Mira in
Lantern Town, take her lamp oil, and light them all — the harbor
lighthouse, the Sunfield windmill, the Pinewood shrine, the lantern on
the great bridge, and the fire on Frostpeak summit — in any order, on
foot, by wind cart, or by rowboat. Then return to Mira before the mist
rolls in.

## The world

One continuous 3600×2600 valley with five districts, connected by dirt
roads and a river with two bridges:

- **Lantern Town** — market square, striped stalls, clock tower, townsfolk.
- **Ember Harbor** — docks, fishing cottages, a red-and-white lighthouse,
  and a rowboat for crossing the bay.
- **Pinewood** — dense pines, a mossy shrine, and bouncing slimes.
- **Sunfield** — golden wheat fields, barns, and the great windmill.
- **Frostpeak** — snow, prayer flags, wolves, and the summit fire.

Along the way: a quest panel with objective, distance and direction
arrow; golden route dots that follow the roads; a live minimap and a
full labelled map; coins and stars to collect; NPCs who wander and
chat; a day/night cycle with glowing windows and lantern light; and
synthesized footsteps, chimes, birdsong and beacon fanfares.

## Controls

| Input | Action |
| --- | --- |
| WASD / arrow keys | Move |
| Shift | Sprint (uses stamina) |
| Mouse click | Walk to a point; click a nearby enemy to swing |
| E | Talk, light a beacon, ride the cart / row the boat, step off |
| Space | Lantern swing (aims at the mouse) |
| M or Tab | Full map with quest route |
| P | Pause |
| N | Sound on/off |
| Enter / click | Start, and dismiss the win screen |

## How to run

Requires Node.js 22 or newer for the bundled static server (the game
itself is plain browser JavaScript):

```sh
node serve.ts
# then open http://localhost:8080
```

Any static file server pointed at `game/` works just as well. The game
makes no network requests.

Deterministic screenshot scenes are built in:
`index.html?shot=cover|map|harbor|summit&seed=1` freezes the world in
the four scenes shown in `screenshots/` (see `shots.json`).

## Layout

```
game/index.html        page shell and canvas
game/src/config.js     world layout data: districts, roads, beacons
game/src/random.js     seeded RNG and math helpers
game/src/world.js      simulation: terrain, quest, NPCs, enemies, vehicles
game/src/render.js     terrain pre-render, characters, HUD, maps
game/src/input.js      keyboard and mouse
game/src/sound.js      synthesized WebAudio effects
game/src/shots.js      deterministic screenshot scenes
game/src/main.js       boot and main loop
screenshots/           the four submitted renders
main.ts                bounty entry program (copies game/ + screenshots/,
                       writes dossier.json via vendor/makefun-game.ts)
serve.ts               tiny local static server for game/
vendor/makefun-game.ts make.fun dossier builder (unmodified kit file)
```

## License

MIT — see [LICENSE](LICENSE).
