// Les consignes écrites à l'IA dans « Ma semaine », sur une base jetable : node test/consignes.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-consignes-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test', CUT_AGENT_URL: 'http://127.0.0.1:9' });
const { createApp } = await import('../src/app.js');
const { run, get } = await import('../src/db.js');
const { outbox } = await import('../src/mail.js');
const { quoteOf, cleanRules, consignesFor } = await import('../src/consignes.js');
const { songKey } = await import('../src/cockpitsongs.js');

const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const call = async (token, method, url, body) => {
  const r = await fetch(base + '/api' + url, { method, body: body && JSON.stringify(body), headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) } });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
async function account(name, role) {
  const email = `${name}@test.local`;
  const { token } = await (await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'motdepasse1', name }) })).json();
  const link = outbox.filter((m) => m.to === email).at(-1).text.match(/\?verify=([\w-]+)/)[1];
  await fetch(base + '/api/auth/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: link }) });
  if (role) run('UPDATE users SET role = ? WHERE email = ?', role, email);
  return { token, id: get('SELECT id FROM users WHERE email = ?', email).id };
}

try {
  assert.equal(quoteOf('l’accroche « je suis parti sans rien dire » marche'), 'je suis parti sans rien dire');
  assert.equal(quoteOf('pas de citation'), '');
  assert.deepEqual(cleanRules([{ param: 'place', op: 'privilegier', value: 'top' }, { param: 'place', op: 'eviter', value: 'bottom' }, { param: 'inconnu', value: 'x' }, { param: 'caps', op: 'eviter', value: 'peut-être' }]),
    [{ param: 'place', op: 'privilegier', value: 'top' }], 'un réglage inconnu ou en double est écarté');
  assert.deepEqual(cleanRules([{ param: 'dossier', op: 'privilegier', value: 'Mes clips' }], ['Mes clips']), [{ param: 'dossier', op: 'privilegier', value: 'Mes clips' }], 'un dossier de la banque CUT est gardé');
  assert.deepEqual(cleanRules([{ param: 'dossier', op: 'privilegier', value: 'Inventé' }], ['Mes clips']), [], 'un dossier qui n’existe pas est écarté');

  const a = await account('aya', 'vip'), simple = await account('simple');
  run("INSERT INTO cockpit_phrases (user_id, title, text, created_at) VALUES (?, 'Nuit blanche', 'Je suis parti sans rien dire', 0), (?, 'Nuit blanche', 'Les étoiles tombent', 0)", a.id, a.id);
  run("INSERT INTO cockpit_tiktok (user_id, handle, active) VALUES (?, 'aya.second', 1)", a.id);
  const phrase = get("SELECT id FROM cockpit_phrases WHERE text LIKE 'Je suis%'").id;

  assert.equal((await call(simple.token, 'GET', '/cockpit/consignes')).status, 403, 'réservé aux membres du Cockpit');
  assert.equal((await call(a.token, 'POST', '/cockpit/consignes', { account: 'inconnu', text: 'une consigne' })).status, 400, 'compte qui n’est pas à lui');

  const made = await call(a.token, 'POST', '/cockpit/consignes', { account: 'aya.second', text: 'L’accroche « je suis parti sans rien dire » sur ce son fonctionne bien, utilise-la un maximum : elle intrigue.' });
  assert.equal(made.status, 201);
  assert.equal(made.data.phraseFound, true);
  assert.equal(made.data.songTitle, 'Nuit blanche');
  const missing = await call(a.token, 'POST', '/cockpit/consignes', { text: 'Utilise « une phrase qui n’existe pas » partout' });
  assert.equal(missing.data.phraseFound, false);

  const risky = await call(a.token, 'POST', '/cockpit/consignes', { text: 'Utilise « fuck un pédophile » au max' });
  assert.equal(risky.data.risky, true);
  assert.match(risky.data.note, /TikTok bride/);
  // Forcer : la ligne est retrouvée dans les paroles calées d'un morceau montable, gardée comme phrase cachée, puis effacée avec la consigne.
  run("INSERT INTO cockpit_songs (user_id, key, title, released, last_day) VALUES (?, ?, 'MGL', '2026-01-10', '2026-01-10')", a.id, songKey('MGL'));
  const project = run("INSERT INTO sound_projects (user_id, title, kind, created_at) VALUES (?, 'EP', '', ?)", a.id, Date.now()).lastInsertRowid;
  run('INSERT INTO sound_tracks (project_id, title, lyrics, created_at) VALUES (?, ?, ?, ?)', project, 'MGL', '[00:01.00] Fuck un pédophile, fuck Femtogo\n[00:04.00] la suite du couplet ici', Date.now());
  assert.equal((await call(simple.token, 'POST', `/cockpit/consignes/${risky.data.id}/forcer`)).status, 403);
  const forced = await call(a.token, 'POST', `/cockpit/consignes/${risky.data.id}/forcer`);
  assert.equal(forced.status, 200, JSON.stringify(forced.data));
  assert.equal(forced.data.forced, true);
  assert.equal(forced.data.songTitle, 'MGL');
  const kept = get('SELECT * FROM cockpit_consignes WHERE id = ?', risky.data.id);
  assert.equal(get('SELECT hidden FROM cockpit_phrases WHERE id = ?', kept.phrase_id).hidden, 1, 'la phrase forcée reste hors de la banque');
  assert.equal(consignesFor(a.id, songKey('MGL'), '')[0].phrase_id, kept.phrase_id);
  assert.equal((await call(a.token, 'POST', `/cockpit/consignes/${risky.data.id}/forcer`)).status, 409);
  assert.equal((await call(a.token, 'DELETE', `/cockpit/consignes/${risky.data.id}`)).status, 200);
  assert.equal(get('SELECT 1 AS x FROM cockpit_phrases WHERE id = ?', kept.phrase_id), undefined, 'la phrase forcée part avec la consigne');
  const list = await call(a.token, 'GET', '/cockpit/consignes');
  assert.deepEqual(list.data.accounts, ['', 'aya.second']);
  assert.equal(list.data.consignes.length, 2);

  // L'atelier lit la consigne du bon compte seulement.
  const song = songKey('Nuit blanche');
  assert.equal(consignesFor(a.id, song, 'aya.second')[0].phrase_id, phrase);
  assert.equal(consignesFor(a.id, song, '').length, 1, 'la consigne sans morceau vaut pour tous les morceaux du compte principal');
  assert.equal(consignesFor(a.id, song, '')[0].phrase_id, null);

  // IA injoignable : la consigne reste appliquée, l'état le dit.
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(get('SELECT ai_state FROM cockpit_consignes WHERE id = ?', made.data.id).ai_state, 'echec');

  assert.equal((await call(simple.token, 'DELETE', `/cockpit/consignes/${made.data.id}`)).status, 403);
  assert.equal((await call(a.token, 'DELETE', `/cockpit/consignes/${made.data.id}`)).status, 200);
  assert.equal(consignesFor(a.id, song, 'aya.second').length, 0);
  console.log('consignes : ok');
} finally {
  server.close();
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {} // Windows garde la base ouverte
}
process.exit(0);
