// Les textes du site signalés par les pages anglaises (traductions.js) : retenus s'ils sont dans le site, sans figer le serveur.
// node test/textes-site.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const site = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-textes-'));
fs.mkdirSync(path.join(site, 'assets', 'media'), { recursive: true });
fs.writeFileSync(path.join(site, 'assets', 'i18n.js'), '// rien');
fs.writeFileSync(path.join(site, 'assets', 'i18n-en.js'), "window.ONIRIQUE_EN = { 'Texte déjà traduit': 'Done' };");
fs.writeFileSync(path.join(site, 'assets', 'outil.js'), "const a = 'Choisis\\u00a0ton fichier', b = 'L\\'atelier est ouvert';");
fs.writeFileSync(path.join(site, 'assets', 'media', 'x.js'), "'Texte du dossier media'");
fs.writeFileSync(path.join(site, 'page.html'), '<p>Un  titre\n   sur deux lignes &amp; plus</p><p>L\u2019écoute commence</p><p>Texte déjà traduit</p>');
Object.assign(process.env, { NODE_ENV: 'test', SITE_DIR: site, DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-textes-base-')) });
const { queueSite, _test } = await import('../src/traductions.js');
const { all } = await import('../src/db.js');

// Deux visites en même temps signalent les mêmes textes : chacun n'est retenu qu'une fois.
const said = ['Un titre sur deux lignes & plus', "L'écoute commence", 'Choisis ton fichier', "L'atelier est ouvert", 'Texte déjà traduit', 'Texte du dossier media', 'Un message privé'];
const [a, b] = await Promise.all([queueSite(said), queueSite(said)]);
assert.equal(a + b, 4);
assert.deepEqual(all('SELECT fr FROM site_en ORDER BY fr').map((r) => r.fr), ['Choisis ton fichier', "L'atelier est ouvert", "L'écoute commence", 'Un titre sur deux lignes & plus']);
assert.ok((await _test.pageTexts()).includes('Un titre sur deux lignes & plus'));

// L'index ne se refait que si le site a changé.
const first = await _test.siteIndex(), vrai = Date.now;
Date.now = () => vrai() + 11 * 60_000;
assert.equal(await _test.siteIndex(), first);
fs.writeFileSync(path.join(site, 'neuve.html'), '<p>Une page toute neuve</p><p>Un message privé</p>');
Date.now = () => vrai() + 22 * 60_000;
assert.notEqual(await _test.siteIndex(), first);
assert.equal(await queueSite(['Une page toute neuve', 'Un message privé']), 2);
Date.now = vrai;
console.log('textes du site : tout est bon');
process.exit(0);
