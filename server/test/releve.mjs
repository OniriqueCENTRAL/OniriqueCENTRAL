// La relève (releve.js) : RISER à la retraite, SLIDE FX public et gratuit, et le décor des fêtes, sur une base jetable :
//   node test/releve.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-releve-'));
Object.assign(process.env, { DATA_DIR: dir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', FOUNDER_EMAILS: '', SMTP_HOST: 'test', MAIL_FROM: 'support@test.local' });

// L'horloge du serveur, avancée à la main : avant, pendant, après.
const vraie = Date.now; let decale = 0;
Date.now = () => vraie() + decale;
const allerA = (t) => { decale = t - vraie(); };

const { createApp } = await import('../src/app.js');
const { run, get } = await import('../src/db.js');
const { createLicense } = await import('../src/licensing.js');
const { createSession } = await import('../src/auth.js');
const { RELEVE, faireReleve, releveView } = await import('../src/releve.js');
const { FETES, fetesDuSite } = await import('../src/noel.js');

const produit = (slug, name, founders) => {
  run('INSERT INTO products (slug, name, tagline, description, price_cents, published, creator, created_at, founders_only) VALUES (?, ?, ?, ?, 0, 1, ?, 0, ?)', slug, name, 't', 'd', 'onirique', founders);
  const p = get('SELECT * FROM products WHERE slug = ?', slug);
  run('INSERT INTO versions (product_id, version, notes, filename, stored_as, size, sha256, created_at, platform) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)', p.id, '1.0.0', '', `${name}.vst3`, slug, 4, 'x', 'win');
  return p;
};
run("DELETE FROM products WHERE slug IN (?, ?)", RELEVE.ancien, RELEVE.nouveau);
const riser = produit(RELEVE.ancien, 'ONIRIQUE RISER', 0), slide = produit(RELEVE.nouveau, 'ONIRIQUE SLIDE FX', 1);
const compte = (email) => { run('INSERT INTO users (email, name, password_hash, created_at, email_verified) VALUES (?, ?, ?, 1, 1)', email, email, 'x'); return get('SELECT id FROM users WHERE email = ?', email).id; };
const habitue = compte('habitue@test.local'), nouveau = compte('nouveau@test.local');
createLicense({ productId: riser.id, userId: habitue, source: 'free', note: '' });

const server = createApp().listen(0);
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
const voit = async (user) => {
  const token = user && createSession(user);
  const r = await fetch(`${base}/api/catalog`, { headers: { 'X-Onirique-Platform': 'win', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  return (await r.json()).products;
};
const slugs = (list) => list.map((p) => p.slug);
const page = async (slug) => fetch(`${base}/boutique/${slug}`, { redirect: 'manual' });

// Avant l'heure : rien ne change, et rien ne s'annonce.
allerA(RELEVE.debut - 60_000);
assert.equal(faireReleve(), false);
assert.equal(releveView(), null);
assert.ok(slugs(await voit(null)).includes(RELEVE.ancien)); assert.ok(!slugs(await voit(null)).includes(RELEVE.nouveau));
assert.equal((await page(RELEVE.nouveau)).status, 404);

// À l'heure dite, une seule fois.
allerA(RELEVE.debut + 1000);
assert.equal(faireReleve(), true); assert.equal(faireReleve(), false);
assert.equal(get('SELECT founders_only AS f FROM products WHERE id = ?', slide.id).f, 0);
for (const qui of [null, nouveau]) {
  const list = slugs(await voit(qui));
  assert.ok(list.includes(RELEVE.nouveau), 'SLIDE FX pour tous'); assert.ok(!list.includes(RELEVE.ancien), 'RISER plus proposé');
}
// Qui a RISER le garde : visible, réinstallable, licence active, avec son remplaçant indiqué.
const garde = (await voit(habitue)).find((p) => p.slug === RELEVE.ancien);
assert.equal(garde.retired.slug, RELEVE.nouveau); assert.ok(garde.latest);
assert.equal(get('SELECT status FROM licenses WHERE user_id = ? AND product_id = ?', habitue, riser.id).status, 'active');
const vieux = await page(RELEVE.ancien);
assert.equal(vieux.status, 302); assert.equal(vieux.headers.get('location'), `/boutique/${RELEVE.nouveau}`);
assert.equal((await page(RELEVE.nouveau)).status, 200);
const plan = await (await fetch(`${base}/sitemap.xml`)).text();
assert.ok(plan.includes(RELEVE.nouveau) && !plan.includes(RELEVE.ancien));
const news = releveView();
assert.equal(news.productId, slide.id); assert.equal(news.old, 'ONIRIQUE RISER');
// Un fondateur qui referme SLIDE FX garde la main : la relève ne le rouvre pas, et RISER revient.
run('UPDATE products SET founders_only = 1 WHERE id = ?', slide.id);
assert.equal(faireReleve(), false); assert.equal(releveView(), null);
assert.ok(slugs(await voit(nouveau)).includes(RELEVE.ancien));
run('UPDATE products SET founders_only = 0 WHERE id = ?', slide.id);
assert.equal(releveView(RELEVE.annonceJusquA + 1), null);

// Le décor du site : demandé du 24 décembre au 1er janvier inclus, absent le 2 janvier.
assert.ok(fetesDuSite(FETES.debut).includes('/assets/fetes.js')); assert.ok(fetesDuSite(Date.parse('2027-01-01T23:59:00+01:00')));
// Le compteur du cadeau vise l'heure de la relève, et n'est plus donné après le 25.
assert.ok(fetesDuSite(FETES.debut).includes(`ONIRIQUE_CADEAU=${Date.parse('2026-12-24T20:00:00+01:00')};`)); assert.ok(!fetesDuSite(Date.parse('2026-12-26T00:00:00+01:00')).includes('ONIRIQUE_CADEAU'));
assert.equal(fetesDuSite(FETES.fin), ''); assert.equal(fetesDuSite(FETES.debut - 1), '');
allerA(FETES.fin - 1000);
assert.ok((await (await fetch(`${base}/api/announce.js`)).text()).includes('fetes.js'));
allerA(FETES.fin + 1000);
assert.ok(!(await (await fetch(`${base}/api/announce.js`)).text()).includes('fetes.js'));

// VOCAL MINI n'est pas offert à Noël (choix de Nov, 24/12) : ouvrir l'application pendant les fêtes n'ajoute aucune licence.
const mini = produit('onirique-vocal-mini-essai', 'ONIRIQUE VOCAL MINI', 0);
run('DELETE FROM products WHERE slug = ?', 'onirique-vocal-mini'); run('UPDATE products SET slug = ?, price_cents = 4999 WHERE id = ?', 'onirique-vocal-mini', mini.id);
for (const jour of ['2026-12-25T00:00:01+01:00', '2026-12-31T12:00:00+01:00']) {
  allerA(Date.parse(jour));
  const moi = await (await fetch(`${base}/api/me`, { headers: { Authorization: `Bearer ${createSession(nouveau)}` } })).json();
  assert.equal(moi.user.id, nouveau); assert.equal(moi.noel, undefined);
  assert.equal(get('SELECT COUNT(*) AS n FROM licenses WHERE product_id = ?', mini.id).n, 0);
}

server.close();
console.log('relève : ok');
process.exit(0);
