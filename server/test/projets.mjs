// Tableur des projets du CLOUD (menu ⋯ « Tableur ») : droits par grade, devis, case « Payé », invitation : node test/projets.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-projets-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '',
  SMTP_HOST: '', MAIL_FROM: '', SITE_URL: 'https://site.test' });

const { createApp } = await import('../src/app.js');
const { run, get, setSetting } = await import('../src/db.js');
setSetting('sounds_disk_max', 1);

const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const api = async (method, url, token, body) => {
  const r = await fetch(base + url, { method, body: body ? JSON.stringify(body) : undefined,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${token}` } });
  return { status: r.status, json: await r.json().catch(() => ({})) };
};
const account = async (email, name, role) => {
  const { token } = await (await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'motdepasse1', name }) })).json();
  run('UPDATE users SET role = ?, email_verified = 1 WHERE email = ?', role, email);
  return { token, id: get('SELECT id FROM users WHERE email = ?', email).id };
};

try {
  const euhz = await account('euhz@test.local', 'euhZ', 'vip');
  const inge = await account('inge@test.local', 'Ingé', 'vip');
  const simple = await account('simple@test.local', 'Simple', 'user');
  const pid = (await api('POST', '/api/me/sounds/projects', euhz.token, { title: 'Liminal' })).json.id;
  assert.ok(pid);
  const url = `/api/me/sounds/projects/${pid}/sheet`;

  assert.equal((await api('GET', '/api/me/sounds', euhz.token)).json.sheet, true);
  assert.equal((await api('GET', url, simple.token)).status, 403, 'un compte sans grade ONIRIQUE ne voit pas le tableur');
  assert.equal((await api('GET', url, inge.token)).status, 404, 'hors du projet, pas de tableur');
  assert.equal((await api('POST', url, euhz.token, { role: 'Ingé son', memberId: simple.id })).status, 400, 'seulement des membres ONIRIQUE');

  let s = (await api('POST', url, euhz.token, { role: 'Ingé son', task: 'Mix titre 3', memberId: inge.id })).json;
  const row = s.rows[0];
  assert.equal(row.name, 'Ingé');
  assert.equal(row.inProject, false);

  s = (await api('POST', `${url}/${row.id}/invite`, euhz.token)).json;
  assert.equal(s.rows[0].inProject, true, "l'invitation en fait un collaborateur");

  // L'ingé donne son prix : l'auteur est prévenu ; il ne peut pas cocher « Payé » lui-même.
  s = (await api('PATCH', `${url}/${row.id}`, inge.token, { price: '80', status: 'devis', paid: true })).json;
  assert.equal(s.rows[0].price, 8000);
  assert.equal(s.rows[0].paid, false);
  assert.ok(get(`SELECT 1 FROM sound_notices WHERE user_id = ? AND kind = 'sheet'`, euhz.id));
  assert.equal((await api('POST', url, inge.token, { role: 'x' })).status, 403);

  s = (await api('PATCH', `${url}/${row.id}`, euhz.token, { paid: true })).json;
  assert.equal(s.rows[0].paid, true);
  assert.deepEqual([s.total, s.paid, s.due], [8000, 8000, 0]);
  assert.equal((await api('PATCH', `${url}/${row.id}`, euhz.token, { price: '-3' })).status, 400);

  s = (await api('DELETE', `${url}/${row.id}`, euhz.token)).json;
  assert.equal(s.rows.length, 0);
  console.log('Tableur des projets : OK');
} finally {
  server.close();
}
