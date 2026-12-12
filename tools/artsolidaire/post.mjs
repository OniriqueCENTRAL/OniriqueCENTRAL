// Après scene.py : halo autour des lumières du fond, puis WebP 2560 et 1280 dans site/assets/artsolidaire.
//   node tools/artsolidaire/post.mjs <dossier contenant final-fond.png et final-devant.png> site/assets/artsolidaire
import { createRequire } from 'node:module';
const sharp = createRequire(import.meta.url)('../../server/node_modules/sharp');
const [src, dst] = process.argv.slice(2);
const fond = `${src}/final-fond.png`, devant = `${src}/final-devant.png`;
const base = await sharp(fond).removeAlpha().toBuffer();
// les zones claires seulement, floutées à deux rayons, ajoutées en « écran »
const clair = await sharp(base).linear(1.8, -190).toBuffer();
const halo1 = await sharp(clair).blur(10).linear(0.55, 0).toBuffer();
const halo2 = await sharp(clair).blur(48).linear(0.45, 0).toBuffer();
const lumineux = await sharp(base).composite([{ input: halo1, blend: 'screen' }, { input: halo2, blend: 'screen' }]).png().toBuffer();
await sharp(lumineux).webp({ quality: 82 }).toFile(`${dst}/fond.webp`);
await sharp(lumineux).resize(1280).webp({ quality: 82 }).toFile(`${dst}/fond-1280.webp`);
// les poussières qui tombent sur le personnage ou le muret (très sombres) font des trous d'étoiles : on les efface là
const ombre = await sharp(base).greyscale().blur(2).raw().toBuffer();
const { data: pix, info } = await sharp(devant).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
for (let i = 0; i < ombre.length; i++) pix[i * 4 + 3] = Math.round(pix[i * 4 + 3] * Math.min(1, Math.max(0, (ombre[i] - 9) / 5)));
const devantNet = await sharp(pix, { raw: info }).png().toBuffer();
await sharp(devantNet).webp({ quality: 85, alphaQuality: 90 }).toFile(`${dst}/devant.webp`);
await sharp(devantNet).resize(1280).webp({ quality: 85, alphaQuality: 90 }).toFile(`${dst}/devant-1280.webp`);
const tout = await sharp(lumineux).composite([{ input: devantNet }]).png().toBuffer();  // sharp redimensionne avant de composer : composer d'abord
await sharp(tout).resize(1600).jpeg({ quality: 88 }).toFile(`${src}/apercu-final.jpg`);
console.log('ok');
