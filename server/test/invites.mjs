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
  console.log('invites : ok');
} finally {
  server.close();
}
