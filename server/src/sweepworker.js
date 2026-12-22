// La lecture de sweep.js, dans son propre fil : quels fichiers de media/ ne sont cités nulle part dans la base ?
// Il lit seulement ; c'est sweep.js qui revérifie et efface.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';

const { base, mediaDir, limit } = workerData;
const db = new DatabaseSync(base, { readOnly: true });
const cited = new Set();
db.exec('BEGIN'); // toutes les tables lues au même instant
for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) {
  for (const row of db.prepare(`SELECT * FROM "${name}"`).iterate()) {
    for (const value of Object.values(row)) if (typeof value === 'string') for (const m of value.matchAll(/[a-f0-9]{32}/g)) cited.add(m[0]);
  }
}
db.exec('COMMIT');
db.close();
const found = [];
for (const dir of [mediaDir, path.join(mediaDir, 'reduites')]) {
  if (!fs.existsSync(dir)) continue;
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name), hex = /^([a-f0-9]{32})/.exec(name)?.[1];
    if (!hex || cited.has(hex)) continue; // un nom qui n'est pas du serveur n'est jamais touché
    const st = fs.statSync(file, { throwIfNoEntry: false });
    if (st?.isFile() && st.mtimeMs <= limit) found.push({ file, hex });
  }
}
parentPort.postMessage(found);
