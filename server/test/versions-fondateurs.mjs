// Versions réservées aux fondateurs, sur une base jetable : node test/versions-fondateurs.mjs
// Un fondateur publie une mise à jour que lui et les autres fondateurs voient et installent ; les clients n'en voient rien
// (catalogue, téléchargement, mail des nouvelles versions) tant qu'elle n'est pas rendue publique.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-versions-fondateurs-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', MAILING_INTERVAL_MS: '20',
  SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test', PUBLIC_URL: 'https://api.test', FOUNDER_EMAILS: '' });

const { createApp } = await import('../src/app.js');
const { run, get, db } = await import('../src/db.js');
const { publicKeyPem, createLicense } = await import('../src/licensing.js');
const { outbox } = await import('../src/mail.js');
const { announceVersions } = await import('../src/newsletter.js');

const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
async function call(method, route, { token, body, raw, expect = 200 } = {}) {
  const response = await fetch(base + route, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(raw ? { 'Content-Type': 'application/octet-stream' } : body ? { 'Content-Type': 'application/json' } : {}) },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const data = response.headers.get('content-type')?.includes('json') ? await response.json() : await response.text();
  assert.equal(response.status, expect, `${method} ${route} → ${response.status} ${JSON.stringify(data).slice(0, 300)}`);
  return data;
}
async function account(name, role) {
  const email = `${name}@test.local`;
  const { token } = await call('POST', '/api/auth/register', { body: { email, password: 'motdepasse1', name }, expect: 201 });
  await call('POST', '/api/auth/verify', { body: { token: outbox.filter((m) => m.to === email).at(-1).text.match(/\?verify=([\w-]+)/)[1] } });
  if (role) run('UPDATE users SET role = ? WHERE email = ?', role, email);
  return { token, email, id: get('SELECT id FROM users WHERE email = ?', email).id };
}
const binary = Buffer.concat([crypto.randomBytes(2000), crypto.createPublicKey(publicKeyPem).export({ type: 'spki', format: 'der' }).subarray(-32)]);
const publish = (token, id, version, { platform = 'win', foundersOnly = false, expect = 201 } = {}) => call('POST',
  `/api/admin/products/${id}/versions?${new URLSearchParams({ version, platform, notes: `Nouveautés ${version}`, filename: platform === 'mac' ? 'P.zip' : 'P.vst3', ...(foundersOnly ? { foundersOnly: '1' } : {}) })}`,
  { token, raw: binary, expect });
const later = () => Date.now() + 31 * 60_000;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const mailsTo = (who, version) => outbox.filter((m) => m.to === who.email && m.subject.includes(`${version} est disponible`));
const catalogTuner = async (token) => (await call('GET', '/api/catalog', { token })).products.find((p) => p.slug === 'onirique-tuner');

try {
  const admin = await account('admin', 'admin');
  const founder = await account('nov', 'founder');
  const buyer = await account('alice');

  const tuner = await call('POST', '/api/admin/products', { token: admin.token, body: { name: 'ONIRIQUE TUNER', priceCents: 4000 }, expect: 201 });
  run('UPDATE products SET published = 1 WHERE id = ?', tuner.id);
  createLicense({ productId: tuner.id, userId: buyer.id, source: 'stripe' });
  await publish(admin.token, tuner.id, '1.3.0');
  announceVersions(later());

  // Seul un fondateur publie une version réservée.
  await publish(admin.token, tuner.id, '1.4.0', { foundersOnly: true, expect: 403 });
  const reserved = await publish(founder.token, tuner.id, '1.4.0', { foundersOnly: true });
  assert.equal(reserved.foundersOnly, true);
  console.log('  ok  une version réservée aux fondateurs ne se publie que par un fondateur');

  // Catalogue : le client et le visiteur restent sur 1.3.0, le fondateur reçoit 1.4.0.
  for (const [who, token] of [['client', buyer.token], ['visiteur', undefined]]) {
    const view = await catalogTuner(token);
    assert.equal(view.latest.version, '1.3.0', `${who} : dernière version`);
    assert.ok(!view.versions.some((v) => v.version === '1.4.0'), `${who} : 1.4.0 invisible`);
  }
  const seen = await catalogTuner(founder.token);
  assert.equal(seen.latest.version, '1.4.0');
  assert.equal(seen.latest.foundersOnly, true);
  console.log('  ok  catalogue : le fondateur voit 1.4.0, le client et le visiteur restent sur 1.3.0');

  // Téléchargement : refusé au client (comme si elle n'existait pas), permis au fondateur.
  await call('GET', `/api/download/${reserved.id}`, { token: buyer.token, expect: 404 });
  const file = await call('GET', `/api/download/${reserved.id}`, { token: founder.token });
  assert.ok(file.length > 0);
  console.log('  ok  téléchargement : 404 pour le client, permis au fondateur');

  // Le panel voit toutes les versions, avec leur marque.
  const panel = (await call('GET', '/api/admin/products', { token: admin.token })).find((p) => p.id === tuner.id);
  assert.deepEqual(panel.versions.map((v) => [v.version, v.foundersOnly]), [['1.4.0', true], ['1.3.0', false]]);

  // Pas de mail pour une version réservée, ni de remontée en tête de boutique.
  announceVersions(later());
  await sleep(200);
  assert.equal(mailsTo(buyer, '1.4.0').length, 0, 'aucun mail pour une version réservée');
  assert.equal(get('SELECT COUNT(*) AS n FROM version_mailings WHERE version = ?', '1.4.0').n, 0);
  console.log('  ok  aucun mail de nouvelle version tant qu\'elle est réservée');

  // Rendue publique (par un fondateur seulement) : tout le monde la voit, et le mail part.
  await call('PATCH', `/api/admin/versions/${reserved.id}`, { token: admin.token, body: { foundersOnly: false }, expect: 403 });
  await call('PATCH', `/api/admin/versions/${reserved.id}`, { token: founder.token, body: { foundersOnly: false } });
  assert.equal((await catalogTuner(buyer.token)).latest.version, '1.4.0');
  await call('GET', `/api/download/${reserved.id}`, { token: buyer.token });
  announceVersions(later());
  for (let i = 0; i < 100 && mailsTo(buyer, '1.4.0').length === 0; i++) await sleep(20);
  assert.equal(mailsTo(buyer, '1.4.0').length, 1, 'le client est prévenu quand elle devient publique');
  assert.match(mailsTo(buyer, '1.4.0')[0].text, /Nouveautés 1\.4\.0/);
  console.log('  ok  rendue publique par un fondateur : visible, téléchargeable, et le mail part');

  // La page d'un plugin réservé : les fondateurs la voient ; pour tous les autres, elle répond comme une adresse au hasard.
  run(`UPDATE products SET founders_only = 1, published = 1, tagline = 'Phrase secrète du plugin.' WHERE id = ?`, tuner.id);
  run(`INSERT INTO fiches_en (fr, en, created_at) VALUES ('Phrase secrète du plugin.', 'Secret line.', 1)`);
  const page = async (route, token) => { const r = await fetch(base + route, { headers: token ? { Authorization: `Bearer ${token}` } : {} }); return { status: r.status, text: await r.text(), headers: r.headers }; };
  const slug = get('SELECT slug FROM products WHERE id = ?', tuner.id).slug;
  fs.writeFileSync(path.join(dataDir, 'videos-reservees.json'), JSON.stringify({ [slug]: { items: [{ src: '/api/media/secret.mp4', w: 2, h: 1, fr: { kicker: 'K', title: 'Vidéo secrète', text: ['T'] } }] } }));
  const cachee = await page(`/boutique/${slug}`), hasard = await page('/boutique/nimporte-quoi');
  assert.equal(cachee.status, 404); assert.equal(cachee.text, hasard.text, 'rien ne dit que le plugin existe');
  for (const token of [undefined, buyer.token, admin.token]) assert.equal((await page(`/api/boutique-reservee/${slug}`, token)).status, 404);
  assert.equal((await page('/api/boutique-reservee/nimporte-quoi', founder.token)).status, 404);
  for (const token of [undefined, buyer.token]) assert.ok(!(await page('/api/catalog', token)).text.includes('secret.mp4'));
  assert.ok((await page('/api/catalog', founder.token)).text.includes('secret.mp4')); assert.match((await page(`/api/boutique-reservee/${slug}`, founder.token)).text, /Vidéo secrète/);
  const vue = await page(`/api/boutique-reservee/${slug}`, founder.token);
  assert.equal(vue.status, 200); assert.match(vue.text, /Phrase secrète du plugin\./); assert.match(vue.text, /<html lang="fr" data-reserve>/); assert.match(vue.text, /noindex/);
  assert.match(vue.headers.get('cache-control'), /no-store/);
  for (const token of [undefined, buyer.token]) assert.ok(!JSON.stringify(await call('GET', '/api/catalog', { token })).includes('Secret line.'));
  assert.ok(!(await page('/api/i18n-fiches.js')).text.includes('Secret line.'), 'sa traduction ne sort pas non plus');
  assert.ok(!(await page('/sitemap.xml')).text.includes(`/boutique/${slug}<`));
  assert.equal((await call('GET', '/api/catalog', { token: founder.token })).en['Phrase secrète du plugin.'], 'Secret line.');
  run('UPDATE products SET founders_only = 0 WHERE id = ?', tuner.id);
  assert.equal((await page(`/boutique/${slug}`)).status, 200);
  assert.ok((await page('/api/i18n-fiches.js')).text.includes('Secret line.'), 'rendu public, tout ressort');
  console.log('  ok  page, vidéos et traductions d\'un plugin réservé : pour les fondateurs seulement');
} finally {
  server.close();
  db.close();
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* Windows garde parfois la base ouverte un instant */ }
}
process.exit(0);
