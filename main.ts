// Entry program for Cinder Banner (Node 22, standard library only).
// Copies game/ and screenshots/ into MAKEFUN_OUTPUT_DIR (or /output) and builds deterministic dossier.json.

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const rootDir = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const gameSrc = join(rootDir, 'game');
const shotsSrc = join(rootDir, 'screenshots');
const gameDest = join(outDir, 'game');
const shotsDest = join(outDir, 'screenshots');

mkdirSync(outDir, { recursive: true });
rmSync(gameDest, { recursive: true, force: true });
rmSync(shotsDest, { recursive: true, force: true });

cpSync(gameSrc, gameDest, { recursive: true });
mkdirSync(shotsDest, { recursive: true });
if (existsSync(shotsSrc)) {
  cpSync(shotsSrc, shotsDest, { recursive: true });
}

const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  const dossierBytes = buildDossier(outDir, caps);
  writeFileSync(join(outDir, 'dossier.json'), dossierBytes);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts dossier refusal [${err.limit ?? 'rule'}]: ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
