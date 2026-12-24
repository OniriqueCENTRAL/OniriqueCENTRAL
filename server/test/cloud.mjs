// La nouvelle interface du CLOUD (site/assets/cloud) : le tri de sa recherche, et un seul numéro de version pour tous ses fichiers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { plat, note, trouver, endroit } from '../../site/assets/cloud/recherche.js';
import { enCouche } from '../../site/assets/cloud/habillage.js';

assert.equal(plat('  L’Œil   du GOSSE '), 'l oeil du gosse');
const son = (label, plus = '', at = 0, genre = 'son') => ({ genre, label, titre: plat(label), tout: plat(label + ' ' + plus), at });
const tous = [son('Négation', 'Sheyky', 1), son('Vu à 03:12', 'NÉGATION', 9), son('Negatif', '', 5), son('La négation', '', 7), son('NÉGATION', '', 3, 'projet')];

// Le titre exact, puis ce qui commence pareil, puis un mot du titre, puis le nom du projet.
assert.deepEqual(trouver(tous, 'négation').get('son').map((x) => x.label), ['Négation', 'La négation', 'Vu à 03:12']);
assert.deepEqual(trouver(tous, 'nega').get('son').map((x) => x.label), ['Negatif', 'Négation', 'La négation', 'Vu à 03:12']); // à égalité, le plus récent
assert.equal(trouver(tous, 'négation').get('projet').length, 1);
assert.equal(note(tous[0], plat('sheyky négation')), 30, 'les mots peuvent venir du titre et du feat');
assert.equal(note(tous[0], plat('négation enma')), 0, 'chaque mot doit être trouvé');
assert.equal(trouver(tous, '').size, 0);
assert.equal(trouver([...Array(20)].map((_, i) => son('Boucle ' + i)), 'boucle').get('son').length, 6);

// Le gras tombe au bon endroit dans le texte d'origine, accents, ligatures et emoji compris.
const gras = (texte, q) => { const r = endroit(texte, q); return r && texte.slice(...r); };
assert.equal(gras('Minuit passé la ville', 'passe'), 'passé');
assert.equal(gras('Devant l’œil du gosse', 'oeil du'), 'œil du');
assert.equal(gras('🔥 Été 2026', 'ete'), 'Été');
assert.equal(endroit('Rature', 'zzz'), null);
assert.equal(endroit('Rature', ''), null);

// Dans l'application, l'aspect passe devant son habillage ; les variables et l'affichage restent hors de la couche.
assert.equal(enCouche('a { --x: 1; color: red; display: flex } b{padding:0 4px!important;border-radius:8px}'),
  '@layer nouvelle {a {  color: red !important; display: flex } b{padding:0 4px!important;border-radius:8px !important}}');
const feuille = fs.readFileSync(new URL('../../site/assets/cloud/cloud.css', import.meta.url), 'utf8'), couche = enCouche(feuille.replace(/\/\*[^]*?\*\//g, ''));
assert.deepEqual([...couche.matchAll(/[{;]\s*((?:background|border|color|font|padding)[\w-]*\s*:[^;{}]+)/g)].map((m) => m[1]).filter((d) => !d.includes('!important')), []);
assert.ok(!/[{;]\s*--/.test(couche), 'une variable est restée dans la couche');

// Les fichiers gardés un an par le navigateur : tous se demandent avec le même numéro, sinon d'anciens et de nouveaux se mélangent.
const site = new URL('../../site/', import.meta.url), page = fs.readFileSync(new URL('mes-sons.html', site), 'utf8');
const versions = new Set([...page.matchAll(/assets\/cloud\/[\w-]+\.(?:js|css)(\?v=\d+)?/g)].map((m) => m[1]));
for (const f of fs.readdirSync(new URL('assets/cloud/', site))) if (f.endsWith('.js')) for (const m of fs.readFileSync(new URL('assets/cloud/' + f, site), 'utf8').matchAll(/from "\.\/[\w-]+\.js(\?v=\d+)?"/g)) versions.add(m[1]);
assert.equal(versions.size, 1, 'plusieurs numéros de version : ' + [...versions].join(', '));
assert.ok(![...versions].includes(undefined), 'un fichier est demandé sans numéro de version');
console.log('cloud : ok');
