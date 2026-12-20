// Les notifications de l'application iPhone, remises à un faux serveur d'Apple (HTTP/2 local), sur une base jetable :
// node test/apns.mjs
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http2 from 'node:http2';
import os from 'node:os';
import path from 'node:path';

// Le faux serveur d'Apple : il note chaque envoi et répond 410 pour un jeton « oublié ».
const received = [];
const apple = http2.createServer();
apple.on('stream', (stream, headers) => {
  let body = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => { body += chunk; });
  stream.on('end', () => {
    received.push({ headers, body: JSON.parse(body) });
    if (headers[':path'].endsWith('/' + 'f'.repeat(64))) {
      stream.respond({ ':status': 410, 'content-type': 'application/json' });
      stream.end(JSON.stringify({ reason: 'Unregistered' }));
    } else {
      stream.respond({ ':status': 200 });
      stream.end();
    }
  });
});
await new Promise((resolve) => apple.listen(0, '127.0.0.1', resolve));

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-apns-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', SMTP_HOST: 'test',
  MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test', PUBLIC_URL: 'https://site.test', FOUNDER_EMAILS: '',
  APPLE_TEAM_ID: 'ABCDE12345', APPLE_PUSH_KEY_ID: 'KEY1234567', APNS_ORIGIN: `http://127.0.0.1:${apple.address().port}` });
const { createApp } = await import('../src/app.js');
const { get } = await import('../src/db.js');
const { config } = await import('../src/config.js');
const { outbox } = await import('../src/mail.js');
const { apnsReady } = await import('../src/apns.js');
const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
async function call(method, route, { token, body, expect = 200 } = {}) {
  const r = await fetch(base + route, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  const data = await r.json();
  assert.equal(r.status, expect, `${method} ${route} → ${r.status} ${JSON.stringify(data)}`);
  return data;
}
let passed = 0;
async function step(name, fn) { await fn(); passed++; console.log(`  ok  ${name}`); }
const settle = async (n) => { for (let i = 0; i < 100 && received.length < n; i++) await new Promise((r) => setTimeout(r, 20)); };

try {
  const email = 'ios@test.local';
  const { token } = await call('POST', '/api/auth/register', { body: { email, password: 'motdepasse1', name: 'Ios' }, expect: 201 });
  await call('POST', '/api/auth/verify', { body: { token: outbox.filter((m) => m.to === email).at(-1).text.match(/\?verify=([\w-]+)/)[1] } });
  const userId = get('SELECT id FROM users WHERE email = ?', email).id;
  const good = 'a1'.repeat(32), gone = 'f'.repeat(64);

  await step('sans clé, rien ne part vers Apple', async () => {
    assert.equal(apnsReady(), false);
    await call('POST', '/api/me/push/ios', { token, body: { token: good.toUpperCase(), env: 'sandbox' }, expect: 201 });
    await call('POST', '/api/me/push/test', { token });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(received.length, 0);
  });

  await step('un jeton invalide est refusé, un jeton connu change de compte', async () => {
    await call('POST', '/api/me/push/ios', { token, body: { token: 'pas-un-jeton' }, expect: 400 });
    assert.deepEqual({ ...get('SELECT user_id, env FROM ios_devices WHERE token = ?', good) }, { user_id: userId, env: 'sandbox' });
  });

  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  fs.writeFileSync(path.join(config.keysDir, 'apple-push.p8'), privateKey.export({ type: 'pkcs8', format: 'pem' }));

  await step('avec la clé, la notification part signée vers Apple', async () => {
    assert.equal(apnsReady(), true);
    await call('POST', '/api/me/push/test', { token });
    await settle(1);
    assert.equal(received.length, 1);
    const { headers, body } = received[0];
    assert.equal(headers[':path'], `/3/device/${good}`);
    assert.equal(headers['apns-topic'], 'store.onirique.app');
    assert.equal(headers['apns-push-type'], 'alert');
    const [head, claims, sig] = headers.authorization.replace(/^bearer /, '').split('.');
    assert.deepEqual(JSON.parse(Buffer.from(head, 'base64url')), { alg: 'ES256', kid: 'KEY1234567' });
    assert.equal(JSON.parse(Buffer.from(claims, 'base64url')).iss, 'ABCDE12345');
    assert.ok(crypto.verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
    assert.deepEqual(body, { aps: { alert: { title: 'ONIRIQUE CLOUD', body: 'Les notifications sont activées sur cet appareil.' }, sound: 'default', 'thread-id': 'onirique' }, url: '/mes-sons' });
  });

  await step('un iPhone qu’Apple ne connaît plus est oublié', async () => {
    await call('POST', '/api/me/push/ios', { token, body: { token: gone, env: 'production' }, expect: 201 });
    await call('POST', '/api/me/push/test', { token });
    await settle(3);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(get('SELECT COUNT(*) AS n FROM ios_devices WHERE token = ?', gone).n, 0);
    assert.equal(get('SELECT COUNT(*) AS n FROM ios_devices WHERE token = ?', good).n, 1);
  });

  await step('se déconnecter retire le téléphone', async () => {
    await call('DELETE', '/api/me/push/ios', { token, body: { token: good } });
    assert.equal(get('SELECT COUNT(*) AS n FROM ios_devices WHERE user_id = ?', userId).n, 0);
  });

  console.log(`apns : ${passed} vérifications passées`);
} finally {
  server.close();
  apple.close();
}
process.exit(0);
