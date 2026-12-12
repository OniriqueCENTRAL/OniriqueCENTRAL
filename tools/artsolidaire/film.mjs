// Après scene.py en mode « film » : le même halo que post.mjs sur chaque image, puis la boucle en MP4 (H.264) dans
// site/assets/artsolidaire, en 1920 et en 1280 pour les téléphones. L'encodage passe par le FFmpeg de Blender
// (encode.py) ; ffmpeg ne sert qu'à mettre l'index en tête du fichier, sans réencoder.
//   node tools/artsolidaire/film.mjs <dossier des images 0001.png…> site/assets/artsolidaire <blender.exe> <ffmpeg>
import { createRequire } from 'node:module';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const sharp = createRequire(import.meta.url)('../../server/node_modules/sharp');
const [src, dst, blender, ffmpeg = 'ffmpeg'] = process.argv.slice(2);
const images = readdirSync(src).filter((f) => /^\d{4}\.png$/.test(f)).sort();
if (!images.length) throw new Error(`aucune image dans ${src}`);
const tmp = mkdtempSync(join(tmpdir(), 'film-'));
for (const [n, f] of images.entries()) {
  const base = await sharp(join(src, f)).removeAlpha().toBuffer();
  const { width } = await sharp(base).metadata(), k = width / 2560; // les flous de post.mjs, à l'échelle de l'image
  const clair = await sharp(base).linear(1.8, -190).toBuffer();
  const halo1 = await sharp(clair).blur(10 * k).linear(0.55, 0).toBuffer();
  const halo2 = await sharp(clair).blur(48 * k).linear(0.45, 0).toBuffer();
  await sharp(base).composite([{ input: halo1, blend: 'screen' }, { input: halo2, blend: 'screen' }]).png({ compressionLevel: 1 })
    .toFile(join(tmp, `${String(n + 1).padStart(4, '0')}.png`));
}
const encode = join(import.meta.dirname, 'encode.py'), brut = join(tmp, 'brut.mp4');
for (const [nom, largeur, hauteur, debit] of [['ciel.mp4', 1920, 1080, 4500], ['ciel-1280.mp4', 1280, 720, 2200]]) {
  execFileSync(blender, ['-b', '--factory-startup', '-P', encode, '--', tmp, brut, largeur, hauteur, debit].map(String), { stdio: 'ignore' });
  execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', brut, '-c', 'copy', '-movflags', '+faststart', join(dst, nom)], { stdio: 'inherit' });
}
rmSync(tmp, { recursive: true });
console.log('ok', images.length, 'images');
