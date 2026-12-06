// Pages des invités : cookie d'accès réservé aux rôles ONIRIQUE, vérifié par nginx : node test/invites.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-invites-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '',
  SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test' });

const { createApp } = await import('../src/app.js');
const { run } = await import('../src/db.js');
const { jetonValide } = await import('../src/invites.js');
const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;

try {
  const reg = await (await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'inv@test.local', password: 'motdepasse1', name: 'Inv' }) })).json();
  const acces = () => fetch(base + '/api/invites/acces', { method: 'POST', headers: { Authorization: `Bearer ${reg.token}` } });
  const verifier = (cookie) => fetch(base + '/api/invites/verifier', { headers: cookie ? { Cookie: cookie } : {} }).then((r) => r.status);

  assert.equal((await fetch(base + '/api/invites/acces', { method: 'POST' })).status, 401, 'sans session, rien');
  assert.equal((await acces()).status, 403, 'un compte ordinaire est refusé');
  run("UPDATE users SET role = 'beta' WHERE email = 'inv@test.local'");
  const r = await acces();
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  assert.match(r.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=None/);
  assert.equal(await verifier(cookie), 204);
  assert.equal(await verifier(), 403, 'sans cookie, refusé');
  assert.equal(await verifier(cookie.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))), 403, 'signature fausse');
  assert.equal(jetonValide(cookie.split('=')[1], Number.MAX_SAFE_INTEGER), false, 'expiré');

  // Scores et données de la page, appelés depuis le cadre isolé avec le cookie.
  const cookies = r.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  assert.match(cookies[1], /Path=\/api\/invites\//);
  const api = (chemin, opts = {}, avec = true) => fetch(base + '/api/invites/morgane' + chemin, { ...opts,
    headers: { 'Content-Type': 'application/json', Origin: 'null', ...(avec ? { Cookie: cookie } : {}) } });
  const pre = await fetch(base + '/api/invites/morgane/scores', { method: 'OPTIONS', headers: { Origin: 'null' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), 'null');
  assert.equal(pre.headers.get('access-control-allow-credentials'), 'true');
  assert.equal((await api('/scores', {}, false)).status, 200, 'lecture libre');
  const poste = (corps, avec) => api('/scores', { method: 'POST', body: JSON.stringify(corps) }, avec);
  assert.equal((await poste({ cle: 'serpent', n: 'MOR', s: 1 }, false)).status, 401, 'écriture : cookie exigé');
  for (const faux of [{ cle: 'tetris', n: 'MOR', s: 1 }, { cle: 'serpent', n: 'mo', s: 1 }, { cle: 'serpent', n: 'MOR', s: -1 },
    { cle: 'serpent', n: 'MOR', s: 1.5 }, { cle: 'serpent', n: 'MOR', s: 1, c: 'rouge' }]) assert.equal((await poste(faux)).status, 400, JSON.stringify(faux));
  let liste = await (await poste({ cle: 'serpent', n: 'MOR', s: 420, c: '#D83C1C' })).json();
  assert.deepEqual(liste.map((x) => [x.n, x.s, x.c]), [['MOR', 420, '#d83c1c']]);
  await poste({ cle: 'serpent', n: 'ABC', s: 900 });
  liste = await (await poste({ cle: 'mines.facile', n: 'AAA', s: 50 })).json();
  liste = await (await poste({ cle: 'mines.facile', n: 'BBB', s: 30 })).json();
  assert.deepEqual(liste.map((x) => x.n), ['BBB', 'AAA'], 'mines : le plus petit gagne');
  await poste({ cle: 'route', n: 'ZZZ', s: 1 });
  await poste({ cle: 'route', n: 'ZZZ', s: 2 });
  assert.equal((await poste({ cle: 'route', n: 'ZZZ', s: 3 })).status, 429, '6 envois par minute au plus');
  const tout = await (await api('/scores')).json();
  assert.deepEqual(tout.serpent.map((x) => x.n), ['ABC', 'MOR']);
  assert.deepEqual(tout.flipper, []);
  // Top 10 seulement.
  const { db } = await import('../src/db.js');
  for (let i = 0; i < 12; i++) run("INSERT INTO invite_scores (page, cle, n, s, c, d) VALUES ('morgane', 'briques', 'XXX', ?, '', ?)", i, i);
  run("DELETE FROM invite_scores WHERE page = 'morgane' AND cle = 'briques' AND s < 2");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM invite_scores WHERE cle = 'briques'").get().n, 10);

  assert.equal((await api('/donnees/iceberg', {}, false)).status, 401);
  assert.equal((await api('/donnees/iceberg')).status, 404);
  assert.equal((await api('/donnees/iceberg', { method: 'PUT', body: JSON.stringify({ notes: ['a', 'b'] }) })).status, 200);
  assert.deepEqual(await (await api('/donnees/iceberg')).json(), { notes: ['a', 'b'] });
  assert.equal((await api('/donnees/' + 'x'.repeat(65))).status, 400);
  assert.equal((await api('/donnees/gros', { method: 'PUT', body: JSON.stringify({ t: 'x'.repeat(70000) }) })).status, 413);
  assert.equal((await fetch(base + '/api/invites/inconnu/scores')).status, 404);
  console.log('invites : ok');
} finally {
  server.close();
}
