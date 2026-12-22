// Les vidéos des fiches (site/assets/videos/videos.json) : relève la taille de chacune et fabrique son image d'attente
// (assets/videos/affiches/<nom>.webp, la première image). La fiche garde ainsi leur place et ne télécharge une vidéo que
// quand elle arrive à l'écran. À relancer après avoir ajouté ou refilmé une vidéo : node tools/videos-affiches.mjs
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../site/assets/videos');
const file = path.join(dir, 'videos.json');
const all = JSON.parse(fs.readFileSync(file, 'utf8'));
const items = Object.values(all).flatMap((entry) => (Array.isArray(entry) ? entry : entry.items));
fs.mkdirSync(path.join(dir, 'affiches'), { recursive: true });

const queue = [...items];
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let item; (item = queue.shift());) {
    const name = item.src.split('?')[0], video = path.join(dir, name), poster = `affiches/${name.replace(/\.\w+$/, '')}.webp`;
    const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', video]);
    [item.w, item.h] = stdout.trim().split(',').map(Number);
    await run('ffmpeg', ['-v', 'error', '-y', '-i', video, '-frames:v', '1', '-vf', "scale='min(1200,iw)':-2", '-c:v', 'libwebp', '-quality', '72', path.join(dir, poster)]);
    item.poster = `${poster}?v=${crypto.createHash('md5').update(fs.readFileSync(path.join(dir, poster))).digest('hex').slice(0, 8)}`;
  }
}));

// Seules les lignes « w, h, poster » changent : le reste du fichier garde sa mise en forme.
const by = new Map(items.map((item) => [item.src, item]));
const text = fs.readFileSync(file, 'utf8').replace(/^( *)"src": "([^"]+)",(\r?\n)(?: *"w": \d+, "h": \d+(?:, "poster": "[^"]*")?,\r?\n)?/gm, (line, pad, src, end) => {
  const item = by.get(src);
  return item ? `${pad}"src": "${src}",${end}${pad}"w": ${item.w}, "h": ${item.h}, "poster": "${item.poster}",${end}` : line;
});
JSON.parse(text);
fs.writeFileSync(file, text);
console.log(`${items.length} vidéos : tailles et images d'attente à jour.`);
