// Demandes de devis mix et master, sur une base jetable : node test/devis.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-devis-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', SMTP_HOST: 'test',
  MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test', PUBLIC_URL: 'https://site.test', FOUNDER_EMAILS: 'f1@test.local,f2@test.local' });
const { createApp } = await import('../src/app.js');
const { db, run, get, now } = await import('../src/db.js');
const { outbox } = await import('../src/mail.js');
const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;

async function call(method, route, { token, body, expect = 200 } = {}) {
  const r = await fetch(base + route, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : {};
  assert.equal(r.status, expect, `${method} ${route} → ${r.status} ${JSON.stringify(data)}`);
  return data;
}
let passed = 0;
async function step(name, fn) { await fn(); passed++; console.log(`  ok  ${name}`); }
async function account(name, role = 'vip') {
  const email = `${name}@test.local`;
  const { token } = await call('POST', '/api/auth/register', { body: { email, password: 'motdepasse1', name }, expect: 201 });
  await call('POST', '/api/auth/verify', { body: { token: outbox.filter((m) => m.to === email).at(-1).text.match(/\?verify=([\w-]+)/)[1] } });
  run('UPDATE users SET role = ? WHERE email = ?', role, email);
  return { token, id: get('SELECT id FROM users WHERE email = ?', email).id };
}

try {
  await step('refuse sans e-mail ni prestation', async () => {
    await call('POST', '/api/devis', { body: { service: 'Mix', message: 'Un projet de dix titres' }, expect: 400 });
    await call('POST', '/api/devis', { body: { email: 'a@b.fr', service: 'Autre', message: 'Un projet de dix titres' }, expect: 400 });
  });
  await step('une demande arrive aux deux fondateurs et en base', async () => {
    await call('POST', '/api/devis', { body: { email: 'Artiste@B.fr', name: 'Artiste', service: 'Mix + master', tracks: 3, budget: '300 €', message: 'Un EP de trois titres' } });
    const row = get('SELECT * FROM devis_requests');
    assert.equal(row.email, 'artiste@b.fr'); assert.equal(row.tracks, 3); assert.equal(row.status, 'nouveau');
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(outbox.filter((m) => m.subject.startsWith('[Devis]')).map((m) => m.to).sort(), ['f1@test.local', 'f2@test.local']);
  });
  await step('le champ piège ne crée rien', async () => {
    await call('POST', '/api/devis', { body: { website: 'x', email: 'a@b.fr', service: 'Mix', message: 'Un projet de dix titres' } });
    assert.equal(get('SELECT COUNT(*) AS n FROM devis_requests').n, 1);
  });
  await step('réservé aux admins', async () => {
    const u = await account('client', 'user');
    await call('GET', '/api/admin/devis', { token: u.token, expect: 403 });
  });
  console.log(`devis : ${passed} essais réussis`);
} finally { server.close(); db.close(); fs.rmSync(dataDir, { recursive: true, force: true }); }
