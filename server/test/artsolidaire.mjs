// Espace Art Solidaire : mots de passe, équipe, prods réservées, tracklist, fichiers et droits du gérant : node test/artsolidaire.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-artsolidaire-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '',
  SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test' });

const { createApp } = await import('../src/app.js');
const { run, get, setSetting } = await import('../src/db.js');
setSetting('sounds_disk_max', 1);

const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const call = async (url, { method, json, body, h = {} } = {}) => {
  const r = await fetch(base + '/api/artsolidaire' + url, { method: method || (json || body ? 'POST' : 'GET'),
    body: json ? JSON.stringify(json) : body,
    headers: { ...(json ? { 'Content-Type': 'application/json' } : body ? { 'Content-Type': 'application/octet-stream' } : {}), ...h } });
  return { status: r.status, data: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text() };
};

try {
  assert.equal((await call('/etat')).data.ouvert, false, 'fermé tant qu\'aucun mot de passe n\'est posé');

  // Un compte ordinaire ne pose pas le mot de passe, un admin oui.
  const reg = await (await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'as@test.local', password: 'motdepasse1', name: 'Gérant' }) })).json();
  const bearer = { Authorization: `Bearer ${reg.token}` };
  assert.equal((await call('/mots-de-passe', { json: { mdp: 'vivreencore' }, h: bearer })).status, 403);
  run("UPDATE users SET role = 'admin' WHERE email = 'as@test.local'");
  assert.equal((await call('/mots-de-passe', { json: { mdp: 'court' }, h: bearer })).status, 400);
  assert.equal((await call('/mots-de-passe', { json: { mdp: 'vivreencore', gerant: 'gerant2027' }, h: bearer })).status, 200);
  assert.equal((await call('/etat')).data.ouvert, true);

  assert.equal((await call('/tout')).status, 401, 'rien sans la clé');
  assert.equal((await call('/entrer', { json: { password: 'faux' } })).status, 403);
  const { cle } = (await call('/entrer', { json: { password: 'vivreencore' } })).data;
  const { cle: cleG } = (await call('/entrer', { json: { password: 'gerant2027', gerant: true } })).data;
  assert.ok(cle && cleG && cle !== cleG);

  // L'équipe : deux artistes s'ajoutent eux-mêmes.
  const k = { 'X-AS-Cle': cle };
  const a = (await call('/membres', { json: { nom: 'wannacrash', role: 'artiste', insta: '@wanna' }, h: k })).data.id;
  const b = (await call('/membres', { json: { nom: 'nisuu', role: 'beatmaker' }, h: k })).data.id;
  assert.equal((await call('/membres', { json: { nom: 'WANNACRASH' }, h: k })).status, 409, 'un nom une seule fois');
  const ka = { ...k, 'X-AS-Membre': String(a) }, kb = { ...k, 'X-AS-Membre': String(b) }, kg = { ...ka, 'X-AS-Gerant': cleG };
  assert.equal((await call(`/membres/${a}`, { method: 'PUT', json: { charte: true }, h: ka })).status, 200);
  assert.equal((await call(`/membres/${a}`, { method: 'PUT', json: { nom: 'x' }, h: kb })).status, 404, 'on ne modifie pas un autre membre');

  // Le beatmaker dépose une prod, l'artiste la prend, le beatmaker ne peut pas la prendre à sa place.
  assert.equal((await call('/fichiers?genre=prod&nom=prod.mp3', { body: 'son', h: k })).status, 403, 'il faut un nom');
  const prod = (await call('/fichiers?genre=prod&nom=prod%20140.mp3&bpm=140&tonalite=Fm', { body: 'son', h: kb })).data.id;
  assert.equal((await call(`/fichiers/${prod}`, { method: 'PUT', json: { reserver: true }, h: ka })).status, 200);
  assert.equal((await call(`/fichiers/${prod}`, { method: 'PUT', json: { reserver: true }, h: kb })).status, 409);
  assert.equal((await call(`/fichiers/${prod}`, { method: 'PUT', json: { reserver: false }, h: kb })).status, 403);
  assert.equal((await call(`/fichiers/${prod}?k=${cle}`)).data, 'son', 'écoute avec la clé dans l\'adresse');

  // Le pack en .zip : toutes les prods, ou celles demandées ; deux noms pareils ne s'écrasent pas.
  const prod2 = (await call('/fichiers?genre=prod&nom=prod%20140.mp3', { body: 'autre', h: kb })).data.id;
  assert.equal((await call('/prods.zip')).status, 401, 'pas de zip sans la clé');
  const zip = Buffer.from(await (await fetch(`${base}/api/artsolidaire/prods.zip?k=${cle}`)).arrayBuffer()).toString('latin1');
  assert.ok(zip.startsWith('PK\x03\x04') && zip.includes('prod 140.mp3') && zip.includes('prod 140 (2).mp3') && zip.includes('autre'));
  const seule = Buffer.from(await (await fetch(`${base}/api/artsolidaire/prods.zip?k=${cle}&ids=${prod2}`)).arrayBuffer()).toString('latin1');
  assert.ok(seule.includes('autre') && !seule.includes('prod 140 (2)'), 'seulement les prods demandées');
  assert.equal((await call(`/fichiers/${prod2}`, { method: 'DELETE', h: kb })).status, 200);
  assert.ok((await call('/tout', { h: k })).data.maintenant > 0, 'l\'heure du serveur pour les pastilles');

  // Tracklist : seul le gérant (mot de passe gérant ou admin ONIRIQUE) la construit.
  assert.equal((await call('/titres', { json: { nom: '100MG' }, h: ka })).status, 403);
  const t1 = (await call('/titres', { json: { nom: '100MG', prod_id: prod, artistes: 'wannacrash' }, h: kg })).data.id;
  const t2 = (await call('/titres', { json: { nom: 'FREEZER2' }, h: { ...ka, ...bearer } })).data.id;
  assert.equal((await call('/titres/ordre', { method: 'PUT', json: { ids: [t2, t1] }, h: kg })).status, 200);
  assert.equal((await call(`/titres/${t1}`, { method: 'PUT', json: { etat: 'mixe' }, h: kg })).status, 200);
  const son = (await call(`/fichiers?genre=son&titre=${t1}&nom=v1.wav`, { body: 'voix', h: ka })).data.id;
  assert.equal((await call('/fichiers?genre=son&nom=v1.wav', { body: 'voix', h: ka })).status, 400, 'une version va dans un titre');

  // La pochette : le gérant seul, une vraie image, qui remplace la précédente et s'affiche dans la page.
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
  assert.equal((await call('/fichiers?genre=pochette&nom=cover.png', { body: png, h: ka })).status, 403, 'pas un artiste');
  assert.equal((await call('/fichiers?genre=pochette&nom=cover.html', { body: png, h: kg })).status, 400, 'pas une page');
  assert.equal((await call('/fichiers?genre=pochette&nom=cover.png', { body: '<script>', h: kg })).status, 400, 'le contenu compte, pas le nom');
  const p1 = (await call('/fichiers?genre=pochette&nom=cover.png', { body: png, h: kg })).data.id;
  const p2 = (await call('/fichiers?genre=pochette&nom=cover2.png', { body: png, h: kg })).data.id;
  assert.deepEqual((await call('/tout', { h: k })).data.fichiers.filter((f) => f.genre === 'pochette').map((f) => f.id), [p2], 'une seule pochette');
  assert.ok(p1 !== p2);
  const vue = await fetch(`${base}/api/artsolidaire/fichiers/${p2}?k=${cle}`);
  assert.ok(vue.headers.get('content-type').startsWith('image/png') && !vue.headers.get('content-disposition'), 'affichée, pas téléchargée');
  assert.equal((await call(`/fichiers/${p2}`, { method: 'DELETE', h: kg })).status, 200);

  // Calendrier, annonces.
  assert.equal((await call('/dates', { json: { jour: '2027-02-13', quoi: 'Sortie' }, h: kg })).status, 201);
  assert.equal((await call('/dates', { json: { jour: 'demain', quoi: 'x' }, h: kg })).status, 400);
  const msg = (await call('/messages', { json: { texte: 'Rendu des maquettes vendredi' }, h: kb })).data.id;
  assert.equal((await call(`/messages/${msg}`, { method: 'PUT', json: { epingle: true }, h: ka })).status, 403);
  assert.equal((await call(`/messages/${msg}`, { method: 'PUT', json: { epingle: true }, h: kg })).status, 200);

  const tout = (await call('/tout', { h: ka })).data;
  assert.equal(tout.gerant, false);
  assert.ok(tout.projet.asso.includes('Nightline') && tout.dates.some((d) => d.jour === '2027-01-23'), 'le projet 2027 est prérempli');
  assert.deepEqual(tout.titres.map((t) => t.nom), ['FREEZER2', '100MG']);
  assert.equal(tout.titres[1].etat, 'mixe');
  assert.equal(tout.fichiers.find((f) => f.id === prod).reserve_par, a);
  assert.ok(tout.membres.find((m) => m.id === a).charte > 0);
  assert.equal(tout.membres.find((m) => m.id === a).insta, 'wanna');
  assert.equal(tout.messages[0].epingle, 1);
  assert.equal((await call('/tout', { h: kg })).data.gerant, true);

  // Retirer un titre efface ses versions mais garde la prod.
  assert.equal((await call(`/titres/${t1}`, { method: 'DELETE', h: kg })).status, 200);
  assert.ok(!get('SELECT 1 FROM as_fichiers WHERE id = ?', son));
  assert.ok(get('SELECT 1 FROM as_fichiers WHERE id = ?', prod));
  assert.equal(fs.readdirSync(path.join(dataDir, 'artsolidaire')).length, 1, 'le fichier de la version est parti du disque');

  // Changer le mot de passe du projet ferme l'ancienne clé.
  await call('/mots-de-passe', { json: { mdp: 'nouveaumdp' }, h: bearer });
  assert.equal((await call('/tout', { h: ka })).status, 401);
  console.log('artsolidaire : ok');
} finally {
  server.close();
}
