// main.ts — entry program for the make.fun "best open world game" bounty.
//
// What it does, in order:
//   1. Copies the game/ and screenshots/ directories that sit beside
//      this file into the output directory (MAKEFUN_OUTPUT_DIR, or
//      /output when the variable is not set).
//   2. Builds dossier.json in the output directory with buildDossier
//      from ./vendor/makefun-game.ts, using the bounty's exact caps.
//
// The output is deterministic: stale copies are removed before
// copying, no timestamps or random values are written anywhere, and
// buildDossier itself produces canonical bytes. Running this program
// twice into two fresh directories yields byte-identical results
// (verified with diff -r during development).
//
// Run it with Node 22 or newer:  node main.ts

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

// Directory containing this file (the repository root), regardless of
// the working directory the program is launched from.
const entryDir = dirname(fileURLToPath(import.meta.url));

// Where the finished entry goes. The bounty scorer sets
// MAKEFUN_OUTPUT_DIR; /output is the documented fallback.
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

// The bounty's caps, exactly as published for
// best-open-world-game-20261224-0000. Passing them all means this
// program fails in the same places the scorer would, instead of
// producing a dossier the scorer then rejects.
const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyEntryDirectory(name: string): void {
  const source = join(entryDir, name);
  const destination = join(outputDir, name);
  if (!existsSync(source)) {
    throw new Error(`missing ${name}/ directory beside main.ts`);
  }
  // Remove any stale copy first so files deleted from the entry do
  // not linger in the output and break determinism.
  rmSync(destination, { recursive: true, force: true });
  cpSync(source, destination, { recursive: true });
}

mkdirSync(outputDir, { recursive: true });
copyEntryDirectory('game');
copyEntryDirectory('screenshots');

// buildDossier reads game/ and screenshots/ back from the output
// directory, so the dossier always describes exactly what was copied.
const dossier = buildDossier(outputDir, caps);
writeFileSync(join(outputDir, 'dossier.json'), dossier);

console.log(`Lantern Vale entry written to ${outputDir}`);
