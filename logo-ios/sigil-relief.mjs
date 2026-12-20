// Logo choisi (sigil à l'aiguille) : écrit logo.svg (à plat), puis les deux reliefs lus par sigil-3d.py.
// node logo-ios/sigil-relief.mjs <dossier de travail>
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const ici = path.dirname(fileURLToPath(import.meta.url)), travail = process.argv[2];
const sharp = createRequire(path.join(ici, '../server/package.json'))('sharp');
const rad = d => d * Math.PI / 180, n = v => +v.toFixed(2);
const pol = (r, a) => `${n(r * Math.cos(rad(a)))} ${n(r * Math.sin(rad(a)))}`;
const aiguille = (L, m, t) => {
  const x = n(m * Math.sin(rad(36))), y = n(m * Math.cos(rad(36))), c = n(x * .42), k = n(m * 1.75), l = n(L * .55);
  return `M0 ${-L}C5 ${-l} ${c} ${-k} ${x} ${-y}A${m} ${m} 0 0 1 ${x} ${y}C${c} ${k} 5 ${l} 0 ${L}C-5 ${l} ${-c} ${k} ${-x} ${y}A${m} ${m} 0 0 1 ${-x} ${-y}C${-c} ${-k} -5 ${-l} 0 ${-L}Z` + (t ? `M${-t} 0a${t} ${t} 0 1 0 ${2 * t} 0a${t} ${t} 0 1 0 ${-2 * t} 0Z` : '');
};
const epine = (r, a, l, b) => `M${pol(r - 14, a - b)}L${pol(r, a - b)}Q${pol(r / Math.cos(rad(b)), a)} ${pol(r + l, a)}Q${pol(r / Math.cos(rad(b)), a)} ${pol(r, a + b)}L${pol(r - 14, a + b)}Z`;
const demi = s => { const y = n(Math.sqrt(198 ** 2 - 34 ** 2)); return `M0 -268A268 268 0 0 ${s > 0 ? 1 : 0} 0 268L0 ${y}A198 198 0 0 ${s > 0 ? 0 : 1} 0 ${-y}Z`; };
const G = 150, D = -30;
const arc = (a, b) => `<path d="M${pol(352, a)}A352 352 0 0 1 ${pol(352, b)}" fill="none" stroke="#FFF6F4" stroke-width="13" stroke-linecap="round"/>`;
const p = d => `<path fill="#FFF6F4" fill-rule="evenodd" d="${d}"/>`;
const anneau = `<g mask="url(#j)">${p(demi(-1))}${p(demi(1))}${[[G, 190, 18], [G + 46, 120, 15], [G - 44, 196, 16], [D, 190, 18], [D - 34, 112, 13], [D + 42, 150, 16]].map(e => p(epine(268, ...e))).join('')}${arc(G + 12, G + 36)}${arc(D + 12, D + 32)}${arc(D - 25, D - 10)}</g>`;
const fleche = p(aiguille(500, 78, 42));
const svg = (corps, fond) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024"><defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8E0F20"/><stop offset="1" stop-color="#14080B"/></linearGradient><mask id="j" maskUnits="userSpaceOnUse" x="-900" y="-900" width="1800" height="1800"><rect x="-900" y="-900" width="1800" height="1800" fill="#fff"/><path d="${aiguille(440, 84, 0)}" stroke="#000" stroke-width="34" stroke-linejoin="round"/></mask></defs><rect width="1024" height="1024" fill="${fond}"/><g transform="translate(512 512) rotate(30) scale(.94)">${corps}</g></svg>`;
writeFileSync(path.join(ici, 'sigil-3d/logo.svg'), svg(anneau + fleche, 'url(#f)'));
await sharp(Buffer.from(svg(anneau + fleche, 'url(#f)'))).removeAlpha().png().toFile(path.join(ici, 'sigil-3d/a-plat.png'));

// Distance au bord (Felzenszwalb), calculée en 3072 puis moyennée en 1536 pour des contours sans escalier.
const N = 3072, M = N / 2;
function edt(dedans) {
  const f = new Float64Array(N * N), v = new Int32Array(N), z = new Float64Array(N + 1), t = new Float64Array(N);
  for (let i = 0; i < N * N; i++) f[i] = dedans(i) ? 1e12 : 0;
  for (const [pas, saut] of [[N, 1], [1, N]]) for (let l = 0; l < N; l++) {
    const o = l * saut; for (let q = 0; q < N; q++) t[q] = f[o + q * pas];
    let k = 0; v[0] = 0; z[0] = -1e20; z[1] = 1e20;
    for (let q = 1; q < N; q++) { let s; while ((s = (t[q] + q * q - t[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k])) <= z[k]) k--; v[++k] = q; z[k] = s; z[k + 1] = 1e20; }
    for (let q = 0, j = 0; q < N; q++) { while (z[j + 1] < q) j++; f[o + q * pas] = (q - v[j]) ** 2 + t[v[j]]; }
  }
  return f;
}
for (const [nom, corps] of [['anneau', anneau], ['aiguille', fleche]]) {
  const m = await sharp(Buffer.from(svg(corps, '#000')), { density: 72 * N / 1024 }).resize(N, N).extractChannel(1).raw().toBuffer();
  const i = edt(k => m[k] > 127), e = edt(k => m[k] <= 127), d = new Float32Array(M * M);
  for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) { let s = 0; for (const k of [0, 1, N, N + 1]) { const q = (y * N + x) * 2 + k; s += Math.sqrt(i[q]) - Math.sqrt(e[q]); } d[y * M + x] = s / 4 / 3; } // en unités de l'icône 1024
  writeFileSync(path.join(travail, nom + '.f32'), d);
}
