// Le ménage de media/ : une image, une démo ou une version réduite qu'aucune ligne de la base ne cite plus (une ancienne
// pochette, la démo d'un plugin retiré, un reste d'une version précédente du serveur) est effacée. Une image citée
// ailleurs que dans la base n'existe pas : tout ce que le serveur range dans media/ porte un nom tiré au hasard
// (32 caractères hexadécimaux) et ce nom est écrit dans la base. Les fichiers récents sont laissés : une image peut
// encore figurer dans un mail déjà envoyé (mail d'un pack) ou être en cours d'envoi.
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { config } from './config.js';
import { all, get } from './db.js';

export const SWEEP_GRACE_DAYS = 30;

/** Les noms de fichiers (32 caractères hexadécimaux) cités par n'importe quelle valeur texte de la base. */
function citedNames() {
  const cited = new Set();
  for (const { name } of all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")) {
    for (const row of all(`SELECT * FROM "${name}"`)) {
      for (const value of Object.values(row)) if (typeof value === 'string') for (const m of value.matchAll(/[a-f0-9]{32}/g)) cited.add(m[0]);
    }
  }
  return cited;
}

/** Efface les fichiers de media/ (et media/reduites/) que plus rien ne cite depuis graceDays jours. → { files, bytes } */
export function sweepMedia({ graceDays = SWEEP_GRACE_DAYS, at = Date.now() } = {}) {
  const cited = citedNames(), limit = at - graceDays * 86400_000;
  let files = 0, bytes = 0;
  for (const dir of [config.mediaDir, path.join(config.mediaDir, 'reduites')]) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name), hex = /^([a-f0-9]{32})/.exec(name)?.[1];
      if (!hex || cited.has(hex)) continue; // un nom qui n'est pas du serveur n'est jamais touché
      const st = fs.statSync(file);
      if (!st.isFile() || st.mtimeMs > limit) continue;
      fs.rmSync(file, { force: true });
      files++; bytes += st.size;
    }
  }
  return { files, bytes };
}

/** Les fichiers que rien ne citait au moment de la lecture, cherchés par sweepworker.js : le site répond pendant ce temps. */
const uncited = (limit) => new Promise((resolve, reject) => {
  const worker = new Worker(new URL('./sweepworker.js', import.meta.url), { workerData: { base: path.join(config.dataDir, 'central.db'), mediaDir: config.mediaDir, limit } });
  worker.once('message', resolve);
  worker.once('error', reject);
  worker.once('exit', () => reject(new Error('la recherche s’est arrêtée avant la fin')));
});

/** Ce nom figure-t-il dans la base, à cet instant ? */
function citedNow(hex) {
  for (const { name } of all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")) {
    const columns = all(`PRAGMA table_info("${name}")`).map((k) => `instr("${k.name}", ?1) > 0`);
    if (columns.length && get(`SELECT 1 AS yes FROM "${name}" WHERE ${columns.join(' OR ')} LIMIT 1`, hex)) return true;
  }
  return false;
}

/**
 * Le même ménage sans figer le site : la base entière est relue à part (deux secondes), puis chaque fichier à effacer est
 * revérifié dans la base juste avant, d'un seul tenant : une image reprise entre-temps reste.
 */
export async function sweepMediaGently({ graceDays = SWEEP_GRACE_DAYS, at = Date.now() } = {}) {
  const limit = at - graceDays * 86400_000;
  let files = 0, bytes = 0;
  for (const { file, hex } of await uncited(limit)) {
    await new Promise((next) => setTimeout(next, 400)); // la vérification prend 0,2 s : le site répond entre deux fichiers
    if (citedNow(hex)) continue;
    const st = fs.statSync(file, { throwIfNoEntry: false });
    if (!st?.isFile() || st.mtimeMs > limit) continue;
    fs.rmSync(file, { force: true });
    files++; bytes += st.size;
  }
  return { files, bytes };
}
