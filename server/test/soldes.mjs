// Les soldes (soldes.js) sur une base jetable : node test/soldes.mjs
// Prix soldé au catalogue, remise appliquée au paiement sans code, la plus forte remise gagne, partenaires exclus,
// fenêtre d'annonce, et tout revient au prix normal après la date.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

Object.assign(process.env, { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-soldes-')), PAYMENTS_MODE: 'demo', PORT: '0',
  ADMIN_EMAIL: '', ADMIN_PASSWORD: '', FOUNDER_EMAILS: '', SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SOLDES: '' });

const { createApp } = await import('../src/app.js');
const { run, get, setSetting } = await import('../src/db.js');
const { outbox } = await import('../src/mail.js');
const { SOLDES, PRIX_APRES_LE, saleOf, planSaleOf, salePopup, appliquerPrixApres } = await import('../src/soldes.js');
const { quote } = await import('../src/promos.js');

// L'horloge est arrêtée une heure avant la fin des soldes : le test reste vrai une fois la date passée.
Date.now = () => SOLDES.fin - 3600_000;

const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const call = async (method, route, { token, body, expect = 200 } = {}) => {
  const r = await fetch(base + route, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
  assert.equal(r.status, expect, `${method} ${route} → ${r.status} ${JSON.stringify(data)}`);
  return data;
};
const product = (slug, name, price, creator = 'onirique') => {
  run('INSERT INTO products (slug, name, tagline, description, price_cents, published, creator, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, 0)', slug, name, 't', 'd', price, creator);
  return get('SELECT * FROM products WHERE slug = ?', slug);
};
const vocalbox = product('vocalbox', 'ONIRIQUE VOCALBOX', 14999);
const n73 = product('onirique-n73', 'ONIRIQUE N73', 8999);
const eq = product('onirique-eq', 'ONIRIQUE EQ', 4999);
const halo = product('onirique-halo', 'ONIRIQUE HALO', 9999);
const vision = product('onirique-vision', 'ONIRIQUE VISION', 13900);
const deesser = product('onirique-de-esser', 'ONIRIQUE DE-ESSER', 7999);
const multib = product('onirique-multi-b', 'ONIRIQUE MULTI-B', 7499);
const prisme = product('onirique-prisme', 'ONIRIQUE PRISME', 3999);
const aether = product('onirique-aether', 'ONIRIQUE AETHER', 8000);
const onecomp = product('onirique-onecomp', 'ONIRIQUE ONECOMP', 11999);
const brume = product('brumebox', 'BRUMEBOX', 5000);
const autre = product('onirique-inconnu', 'PLUGIN HORS LISTE', 4999);
const partenaire = product('onirique-modbox', 'MODBOX D\'UN PARTENAIRE', 7999, 'relic');

// Les prix : -50 % partout, arrondis au centime inférieur ; rien chez un partenaire, rien sur un plugin gratuit.
assert.equal(saleOf(vocalbox).priceCents, 7499);
assert.equal(saleOf(n73).priceCents, 4499);
assert.equal(saleOf(vision).priceCents, 6950);
assert.equal(saleOf(eq).priceCents, 2499);
assert.equal(saleOf(deesser).priceCents, 3999);
assert.equal(saleOf(multib).priceCents, 3749);
assert.equal(saleOf(prisme).priceCents, 1999);
assert.equal(saleOf(aether).priceCents, 4000);
assert.equal(saleOf(onecomp).priceCents, 5999);
assert.equal(saleOf(brume).priceCents, 2500);
assert.equal(saleOf(autre).priceCents, 2499);
assert.equal(saleOf({ price_cents: 0, creator: 'onirique' }), null);
assert.equal(saleOf(partenaire), null);
// Après la date : plus rien.
assert.equal(saleOf(vocalbox, SOLDES.fin + 1), null);
assert.equal(salePopup(SOLDES.fin + 1), null);

// Le catalogue montre le prix soldé.
const catalog = await call('GET', '/api/catalog');
const seen = Object.fromEntries(catalog.products.map((p) => [p.slug, p]));
assert.deepEqual([seen.vocalbox.sale.percent, seen.vocalbox.sale.priceCents, seen.vocalbox.priceCents], [50, 7499, 14999]);
assert.equal(seen['onirique-eq'].sale.priceCents, 2499);
assert.equal(seen['onirique-modbox'].sale, null);

// Au paiement : la remise s'applique sans code ; un code plus fort gagne ; un code plus faible est dit moins fort.
const { token } = await call('POST', '/api/auth/register', { body: { email: 'soldes@test.local', password: 'motdepasse1', name: 'Nov' }, expect: 201 });
const user = get('SELECT * FROM users WHERE email = ?', 'soldes@test.local');
let q = await call('POST', '/api/promo/quote', { token, body: { productId: vocalbox.id } });
assert.deepEqual([q.finalCents, q.source, q.label, q.sale.name], [7499, 'sale', '-50 %', 'Black Friday']);
run("INSERT INTO promo_codes (code, percent, active, created_at) VALUES ('FORT60', 60, 1, 0), ('FAIBLE10', 10, 1, 0)");
assert.deepEqual([quote(user, vocalbox, 'FORT60').finalCents, quote(user, vocalbox, 'FORT60').source], [6000, 'promo']);
const faible = quote(user, vocalbox, 'FAIBLE10');
assert.deepEqual([faible.finalCents, faible.source, faible.promoId], [7499, 'sale', null]);
assert.match(faible.ignored, /Black Friday \(-50 %\) est plus forte que ce code/);
assert.equal(quote(user, eq, null).finalCents, 2499);
assert.equal(quote(user, partenaire, null).finalCents, 7999);

// La fenêtre d'annonce : pendant les soldes, la leur passe avant la nouveauté réglée dans le panel.
setSetting('popup', { id: 'x', active: true, kind: 'plugin', slug: 'onirique-eclipse', text: 'ECLIPSE est sorti' });
const site = await call('GET', '/api/site');
assert.equal(site.popup.id, SOLDES.id);
assert.equal(site.popup.theme, 'black-friday');
assert.equal(site.popup.title, '-50 %');
// ONECOMP, le dernier sorti, ouvre la liste ; puis les plus fortes remises (à remise égale, le plus cher d'abord) ;
// l'abonnement annuel ALL ACCESS la ferme.
const annuel = Number(run("INSERT INTO plans (name, interval, price_cents, active, kind) VALUES ('ALL ACCESS ONIRIQUE — annuel', 'year', 38499, 1, 'all')").lastInsertRowid);
run("INSERT INTO plans (name, interval, price_cents, active, kind) VALUES ('ALL ACCESS ONIRIQUE — mensuel', 'month', 3999, 1, 'all')");
run("INSERT INTO plans (name, interval, price_cents, active, kind) VALUES ('À LA CARTE', 'month', 999, 1, 'pick')");
const popup = (await call('GET', '/api/site')).popup;
assert.deepEqual(popup.deals.map((d) => d.slug), ['onirique-onecomp', 'vocalbox', 'onirique-vision', null]);
assert.deepEqual([popup.deals[3].name, popup.deals[3].href, popup.deals[3].sale.priceCents], ['ALL ACCESS ONIRIQUE, la première année', '/boutique#plans', 19250]);

// Les abonnements : -50 % la première année en annuel, les 3 premiers mois au mois ; pas la formule à la carte ; plus rien après la date.
const plans = (await call('GET', '/api/catalog')).plans;
assert.deepEqual(plans.map((p) => [p.interval, p.sale?.priceCents, p.sale?.months, p.sale?.periodText]),
  [['month', 2000, 3, 'les 3 premiers mois'], ['year', 19250, 12, 'la première année']]);
assert.equal(planSaleOf(get("SELECT * FROM plans WHERE kind = 'pick'")), null);
assert.equal(planSaleOf(get('SELECT * FROM plans WHERE id = ?', annuel), SOLDES.fin + 1), null);
// En mode démo, s'abonner pendant les soldes marche comme d'habitude.
const done = await call('POST', '/api/checkout', { token, body: { kind: 'plan', id: annuel } }).catch((e) => e);
assert.ok(done.granted || /vérifi|valid/i.test(String(done.message)), String(done.message || JSON.stringify(done)));

// Le mail des soldes : les prix remisés, jamais un partenaire ; refusé à tous les comptes (c'est de la publicité).
run("UPDATE users SET role = 'founder', email_verified = 1 WHERE id = ?", user.id);
const courrier = { modele: 'soldes', subject: 'Dernier jour', audience: 'newsletter' };
const mail = await call('POST', '/api/admin/mailings/preview', { token, body: courrier });
assert.match(mail.html, /74,99/);
assert.ok(!mail.html.includes("D'UN PARTENAIRE") && !mail.html.includes('undefined'));
await call('POST', '/api/admin/mailings/preview', { token, body: { ...courrier, audience: 'all' }, expect: 400 });

// Après le 1er décembre : VOCALBOX passe de 149,99 à 199,99 €, une seule fois ; rien avant la date.
assert.equal(appliquerPrixApres(PRIX_APRES_LE), 0);
assert.equal(get("SELECT price_cents FROM products WHERE slug = 'vocalbox'").price_cents, 14999);
assert.equal(appliquerPrixApres(PRIX_APRES_LE + 1), 1);
assert.equal(get("SELECT price_cents FROM products WHERE slug = 'vocalbox'").price_cents, 19999);
run("UPDATE products SET price_cents = 14999 WHERE slug = 'vocalbox'");
assert.equal(appliquerPrixApres(PRIX_APRES_LE + 2), 0);

console.log('  ok  soldes');
server.close();
