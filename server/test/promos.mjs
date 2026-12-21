// Codes promo, parrainage, catégories et e-mails aux inscrits, sur une base jetable : node test/promos.mjs
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-promos-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', MAILING_INTERVAL_MS: '20',
  SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test', PUBLIC_URL: 'https://api.test', FOUNDER_EMAILS: '',
  SOLDES: 'off' }); // les prix normaux : les soldes ont leur propre test (soldes.mjs)

const { createApp } = await import('../src/app.js');
const { run, get, db } = await import('../src/db.js');
const { publicKeyPem } = await import('../src/licensing.js');
const { outbox } = await import('../src/mail.js');
const { rewardSponsor, holdPromo, afterPurchase } = await import('../src/promos.js');

const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;

async function call(method, route, { token, body, raw, expect = 200 } = {}) {
  const response = await fetch(base + route, {
    method, redirect: 'manual',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(raw ? { 'Content-Type': 'application/octet-stream' } : body ? { 'Content-Type': 'application/json' } : {}) },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const isJson = response.headers.get('content-type')?.includes('json');
  const data = isJson ? await response.json() : await response.text();
  assert.equal(response.status, expect, `${method} ${route} → ${response.status} ${isJson ? JSON.stringify(data) : ''}`);
  return data;
}

let passed = 0;
async function step(name, fn) { await fn(); passed++; console.log(`  ok  ${name}`); }

async function account(name, role, extra = {}) {
  const email = `${name}@test.local`;
  const { token } = await call('POST', '/api/auth/register', { body: { email, password: 'motdepasse1', name, ...extra }, expect: 201 });
  const link = outbox.filter((m) => m.to === email).at(-1).text.match(/\?verify=([\w-]+)/)[1];
  await call('POST', '/api/auth/verify', { body: { token: link } });
  if (role) run('UPDATE users SET role = ? WHERE email = ?', role, email);
  return { token, email, id: get('SELECT id FROM users WHERE email = ?', email).id };
}
const binary = Buffer.concat([crypto.randomBytes(2000), crypto.createPublicKey(publicKeyPem).export({ type: 'spki', format: 'der' }).subarray(-32)]);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

let admin, partner, alice, bob, carol, tuner, raw, meter;
try {
  await step('plugins et comptes de départ', async () => {
    admin = await account('admin', 'admin');
    partner = await account('abrasion', 'abrasion');
    alice = await account('alice');
    tuner = await call('POST', '/api/admin/products', { token: admin.token, body: { name: 'ONIRIQUE TUNER', tagline: 'Correction de la voix', priceCents: 4000 }, expect: 201 });
    raw = await call('POST', '/api/admin/products', { token: admin.token, body: { name: 'RAW', tagline: 'Synthé wavetable', priceCents: 3000, creator: 'abrasion' }, expect: 201 });
    meter = await call('POST', '/api/admin/products', { token: admin.token, body: { name: 'METER', priceCents: 2000, category: 'meter' }, expect: 201 });
    for (const p of [tuner, raw, meter]) await call('POST', `/api/admin/products/${p.id}/versions?${new URLSearchParams({ version: '1.0.0', filename: 'P.vst3' })}`, { token: admin.token, raw: binary, expect: 201 });
  });

  await step('catégories : une seule par plugin, choisie dans le panel, sinon devinée', async () => {
    const catalog = await call('GET', '/api/catalog');
    assert.deepEqual(catalog.categories.map((c) => c.id), ['beat', 'mix', 'master', 'meter', 'app']);
    const of = (id) => catalog.products.find((p) => p.id === id).categories;
    assert.deepEqual(of(meter.id), ['meter']);
    assert.deepEqual(of(tuner.id), ['mix']);
    assert.deepEqual(of(raw.id), ['beat']);
    await call('PATCH', `/api/admin/products/${raw.id}`, { token: admin.token, body: { category: 'voice' }, expect: 400 });
    await call('PATCH', `/api/admin/products/${tuner.id}`, { token: admin.token, body: { category: 'master' } });
    assert.deepEqual((await call('GET', '/api/catalog')).products.find((p) => p.id === tuner.id).categories, ['master']);
    await call('PATCH', `/api/admin/products/${tuner.id}`, { token: admin.token, body: { category: '' } });
  });

  await step('un plugin au mois : prix mensuel réglé dans le panel, licence d\'un mois, résiliation, puis achat à vie', async () => {
    const dan = await account('dan');
    await call('POST', '/api/checkout', { token: dan.token, body: { kind: 'monthly', id: meter.id }, expect: 404 });
    await call('PATCH', `/api/admin/products/${meter.id}`, { token: admin.token, body: { monthlyCents: 10 }, expect: 400 });
    await call('PATCH', `/api/admin/products/${meter.id}`, { token: admin.token, body: { monthlyCents: 999 } });
    assert.equal((await call('GET', '/api/catalog')).products.find((p) => p.id === meter.id).monthlyCents, 999);
    assert.equal((await call('POST', '/api/checkout', { token: dan.token, body: { kind: 'monthly', id: meter.id } })).granted, true);
    let me = await call('GET', '/api/me', { token: dan.token });
    const license = me.licenses.find((l) => l.productId === meter.id);
    assert.deepEqual([license.type, license.note, license.bundle.startsWith('sub:demo_')], ['timed', 'Abonnement mensuel', true]);
    assert.ok(license.expiresAt > Date.now() + 30 * 86400_000 && license.expiresAt < Date.now() + 35 * 86400_000);
    assert.equal(me.entitlements[meter.id].via, 'license');
    await call('POST', '/api/checkout', { token: dan.token, body: { kind: 'monthly', id: meter.id }, expect: 409 });
    await call('POST', `/api/licenses/${license.id}/cancel`, { token: alice.token, expect: 404 });
    await call('POST', `/api/licenses/${license.id}/cancel`, { token: dan.token });
    me = await call('GET', '/api/me', { token: dan.token });
    assert.equal(me.licenses.find((l) => l.id === license.id).note, 'Abonnement mensuel · résilié');
    // Pendant le mois payé, l'achat à vie reste possible, et c'est lui qui compte ensuite.
    assert.equal((await call('POST', '/api/checkout', { token: dan.token, body: { kind: 'product', id: meter.id } })).granted, true);
    assert.equal((await call('GET', '/api/me', { token: dan.token })).entitlements[meter.id].type, 'perpetual');
    await call('POST', '/api/checkout', { token: dan.token, body: { kind: 'product', id: meter.id }, expect: 409 });
    await call('PATCH', `/api/admin/products/${meter.id}`, { token: admin.token, body: { monthlyCents: 0 } });
  });

  await step('en 10 fois : licence au mois tant que ce n\'est pas payé, définitive à la dixième mensualité', async () => {
    const { applyLease } = await import('../src/payments.js');
    const eve = await account('eve');
    const catalog = await call('GET', '/api/catalog');
    assert.deepEqual(catalog.products.find((p) => p.id === tuner.id).lease, { minMonths: 2, months: 10, cents: 400, totalCents: 4000 });
    // Le nombre de mensualités se choisit de 2 à 10.
    for (const months of [1, 11, 'dix']) await call('POST', '/api/checkout', { token: eve.token, body: { kind: 'lease', id: tuner.id, months }, expect: 400 });
    const hugo = await account('hugo');
    assert.equal((await call('POST', '/api/checkout', { token: hugo.token, body: { kind: 'lease', id: tuner.id, months: 3 } })).granted, true);
    const three = get(`SELECT * FROM licenses WHERE user_id = ? AND bundle LIKE 'lease:%'`, hugo.id);
    assert.equal(three.note, 'Paiement en 3 fois · 1/3');
    assert.equal(applyLease(hugo.id, tuner, { ref: three.bundle.slice(6), live: true, periodEnd: Date.now() + 31 * 86400_000, paid: 3, months: 3 }), true);
    assert.equal(get('SELECT note FROM licenses WHERE id = ?', three.id).note, 'Payé en 3 fois');
    assert.equal(catalog.products.find((p) => p.id === meter.id).lease, null, 'trop petit prix : pas de paiement en plusieurs fois');
    await call('POST', '/api/checkout', { token: eve.token, body: { kind: 'lease', id: meter.id }, expect: 404 });
    assert.equal((await call('POST', '/api/checkout', { token: eve.token, body: { kind: 'lease', id: tuner.id } })).granted, true);
    const license = get(`SELECT * FROM licenses WHERE user_id = ? AND bundle LIKE 'lease:%'`, eve.id);
    assert.deepEqual([license.type, license.note], ['timed', 'Paiement en 10 fois · 1/10']);
    await call('POST', '/api/checkout', { token: eve.token, body: { kind: 'lease', id: tuner.id }, expect: 409 });
    const ref = license.bundle.slice(6), periodEnd = Date.now() + 31 * 86400_000;
    // Le même événement reçu deux fois ne compte pas deux mensualités : c'est Stripe qui donne le compte.
    assert.equal(applyLease(eve.id, tuner, { ref, live: true, periodEnd, paid: 9 }), false);
    assert.equal(applyLease(eve.id, tuner, { ref, live: true, periodEnd, paid: 9 }), false);
    assert.equal(get('SELECT note FROM licenses WHERE id = ?', license.id).note, 'Paiement en 10 fois · 9/10');
    assert.equal(applyLease(eve.id, tuner, { ref, live: true, periodEnd, paid: 10 }), true);
    let done = get('SELECT * FROM licenses WHERE id = ?', license.id);
    assert.deepEqual([done.type, done.expires_at, done.note], ['perpetual', null, 'Payé en 10 fois']);
    // L'abonnement qui s'arrête ensuite ne reprend rien.
    assert.equal(applyLease(eve.id, tuner, { ref, live: false, periodEnd, paid: 10 }), false);
    assert.equal(get('SELECT type FROM licenses WHERE id = ?', license.id).type, 'perpetual');
    // Arrêté en route : la licence s'arrête avec le mois payé.
    const frank = await account('frank');
    await call('POST', '/api/checkout', { token: frank.token, body: { kind: 'lease', id: tuner.id } });
    const stopped = get(`SELECT * FROM licenses WHERE user_id = ? AND bundle LIKE 'lease:%'`, frank.id);
    await call('POST', `/api/licenses/${stopped.id}/cancel`, { token: frank.token });
    assert.equal(get('SELECT note FROM licenses WHERE id = ?', stopped.id).note, 'Paiement en 10 fois · 1/10 · résilié');
    applyLease(frank.id, tuner, { ref: stopped.bundle.slice(6), live: false, periodEnd: Date.now() - 86400_000, paid: 1 });
    done = get('SELECT * FROM licenses WHERE id = ?', stopped.id);
    assert.ok(done.type === 'timed' && done.expires_at <= Date.now() + 3 * 86400_000);
  });

  await step('ESSENTIAL et ALL ACCESS comprennent ONIRIQUE CLOUD, pas la formule à la carte', async () => {
    const { can } = await import('../src/auth.js');
    const { setSubscription } = await import('../src/payments.js');
    const gina = await account('gina');
    const user = get('SELECT * FROM users WHERE id = ?', gina.id);
    assert.equal(can(user, 'sounds'), false);
    const pick = run(`INSERT INTO plans (name, interval, price_cents, kind) VALUES ('À LA CARTE', 'month', 999, 'pick')`).lastInsertRowid;
    setSubscription(gina.id, pick, { status: 'active', periodEnd: Date.now() + 86400_000 });
    assert.equal(can(user, 'sounds'), false);
    const all = run(`INSERT INTO plans (name, interval, price_cents, kind) VALUES ('ALL ACCESS', 'month', 2999, 'all')`).lastInsertRowid;
    setSubscription(gina.id, all, { status: 'active', periodEnd: Date.now() + 86400_000 });
    assert.equal(can(user, 'sounds') && can(user, 'links'), true);
    setSubscription(gina.id, all, { status: 'ended', periodEnd: Date.now() - 1 });
    assert.equal(can(user, 'sounds'), false);
  });

  await step('code promo : créé par un admin, vérifié, appliqué au paiement, une fois par compte', async () => {
    await call('POST', '/api/admin/promos', { token: admin.token, body: { code: 'noel20', percent: 20 }, expect: 201 });
    await call('POST', '/api/admin/promos', { token: admin.token, body: { code: 'NOEL20', percent: 10 }, expect: 409 });
    await call('POST', '/api/admin/promos', { token: admin.token, body: { code: 'X', percent: 10 }, expect: 400 });
    await call('POST', '/api/admin/promos', { token: admin.token, body: { code: 'DOUBLE', percent: 10, amountCents: 500 }, expect: 400 });
    const q = await call('POST', '/api/promo/quote', { token: alice.token, body: { productId: tuner.id, code: ' noel20 ' } });
    assert.equal(q.finalCents, 3200);
    assert.equal(q.label, '-20 %');
    await call('POST', '/api/promo/quote', { token: alice.token, body: { productId: tuner.id, code: 'FAUX' }, expect: 404 });
    await call('POST', '/api/checkout', { token: alice.token, body: { kind: 'product', id: tuner.id, promo: 'NOEL20' } });
    assert.equal(get('SELECT amount_cents FROM orders WHERE user_id = ?', alice.id).amount_cents, 3200);
    await call('POST', '/api/promo/quote', { token: alice.token, body: { productId: meter.id, code: 'NOEL20' }, expect: 409 });
    const list = await call('GET', '/api/admin/promos', { token: admin.token });
    assert.equal(list[0].uses, 1);
  });

  await step('code limité : plugins choisis, nombre d\'utilisations, date de fin, désactivé', async () => {
    const promo = await call('POST', '/api/admin/promos', { token: admin.token, body: { code: 'METER5', amountCents: 500, productIds: [meter.id], maxUses: 1 }, expect: 201 });
    await call('POST', '/api/promo/quote', { token: alice.token, body: { productId: raw.id, code: 'METER5' }, expect: 400 });
    assert.equal((await call('POST', '/api/promo/quote', { token: alice.token, body: { productId: meter.id, code: 'METER5' } })).finalCents, 1500);
    await call('PATCH', `/api/admin/promos/${promo.id}`, { token: admin.token, body: { expiresAt: Date.now() - 1000 } });
    await call('POST', '/api/promo/quote', { token: alice.token, body: { productId: meter.id, code: 'METER5' }, expect: 410 });
    await call('PATCH', `/api/admin/promos/${promo.id}`, { token: admin.token, body: { expiresAt: null, active: false } });
    await call('POST', '/api/promo/quote', { token: alice.token, body: { productId: meter.id, code: 'METER5' }, expect: 404 });
  });

  await step('code retenu tant qu\'une page de paiement est ouverte : pas plusieurs pages avec le même code', async () => {
    const promo = await call('POST', '/api/admin/promos', { token: admin.token, body: { code: 'UNEFOIS', percent: 10, maxUses: 2 }, expect: 201 });
    const [paul, zoe, max] = [await account('paul'), await account('zoe'), await account('max')];
    const quote = (who, expect = 200) => call('POST', '/api/promo/quote', { token: who.token, body: { productId: meter.id, code: 'UNEFOIS' }, expect });
    const release = holdPromo(paul.id, tuner.id, { promoId: promo.id, discountCents: 400 });
    await quote(paul, 409); // une deuxième page, pour un autre plugin, avec le même code
    assert.throws(() => holdPromo(paul.id, meter.id, { promoId: promo.id }), { status: 409 });
    await quote(zoe);
    release(); // la page n'a pas pu s'ouvrir
    await quote(paul);
    holdPromo(paul.id, tuner.id, { promoId: promo.id });
    run(`UPDATE promo_redemptions SET created_at = ? WHERE user_id = ?`, Date.now() - 40 * 60_000, paul.id);
    await quote(paul); // page abandonnée : le code revient
    holdPromo(paul.id, tuner.id, { promoId: promo.id });
    holdPromo(zoe.id, tuner.id, { promoId: promo.id });
    await quote(max, 410); // deux pages ouvertes = les deux utilisations prévues
    afterPurchase(paul.id, tuner.id, { promoId: promo.id, discountCents: 400, orderRef: 'cs_paul' });
    run(`UPDATE promo_redemptions SET created_at = ? WHERE user_id = ?`, Date.now() - 40 * 60_000, paul.id);
    assert.equal(get('SELECT order_ref FROM promo_redemptions WHERE user_id = ?', paul.id).order_ref, 'cs_paul');
    await quote(paul, 409); // payé : compté pour de bon
  });

  await step('un partenaire ne crée que des codes pour ses propres plugins', async () => {
    const own = await call('POST', '/api/admin/promos', { token: partner.token, body: { code: 'RAW10', percent: 10 }, expect: 201 });
    assert.equal(own.creator, 'abrasion');
    await call('POST', '/api/admin/promos', { token: partner.token, body: { code: 'VOLE', percent: 10, productIds: [tuner.id] }, expect: 400 });
    await call('POST', '/api/promo/quote', { token: alice.token, body: { productId: tuner.id, code: 'RAW10' }, expect: 400 });
    assert.ok((await call('GET', '/api/admin/promos', { token: partner.token })).every((p) => p.creator === 'abrasion'));
    await call('GET', '/api/admin/referral', { token: partner.token, expect: 403 });
    await call('GET', '/api/admin/mailings', { token: partner.token, expect: 403 });
  });

  await step('code à -100 % : le plugin est accordé sans paiement', async () => {
    await call('POST', '/api/admin/promos', { token: admin.token, body: { code: 'CADEAU', percent: 100, productIds: [meter.id] }, expect: 201 });
    const result = await call('POST', '/api/checkout', { token: alice.token, body: { kind: 'product', id: meter.id, promo: 'CADEAU' } });
    assert.equal(result.mode, 'free');
    assert.ok(get(`SELECT id FROM licenses WHERE user_id = ? AND product_id = ? AND source = 'promo'`, alice.id, meter.id));
  });

  await step('parrainage : l\'ami invité a sa remise sur un plugin ONIRIQUE, pas sur celui d\'un partenaire', async () => {
    const me = await call('GET', '/api/me', { token: alice.token });
    assert.match(me.referral.code, /^[A-Z2-9]{7}$/);
    assert.equal(me.referral.link, `https://site.test/compte?ref=${me.referral.code}`);
    bob = await account('bob', null, { ref: me.referral.code.toLowerCase(), newsletter: true });
    const bobMe = await call('GET', '/api/me', { token: bob.token });
    assert.equal(bobMe.referral.sponsor, 'alice');
    assert.equal(bobMe.referral.welcomePercent, 15);
    assert.equal((await call('POST', '/api/promo/quote', { token: bob.token, body: { productId: tuner.id } })).finalCents, 3400);
    assert.equal((await call('POST', '/api/promo/quote', { token: bob.token, body: { productId: raw.id } })).finalCents, 3000);
    // Un code plus faible que la remise de bienvenue : c'est elle qui compte, et on le dit.
    await call('POST', '/api/admin/promos', { token: admin.token, body: { code: 'PETIT', percent: 5 }, expect: 201 });
    const q = await call('POST', '/api/promo/quote', { token: bob.token, body: { productId: tuner.id, code: 'PETIT' } });
    assert.equal(q.finalCents, 3400);
    assert.ok(q.note);
    await call('POST', '/api/me/referrer', { token: bob.token, body: { code: me.referral.code }, expect: 409 });
    await call('POST', '/api/me/referrer', { token: alice.token, body: { code: bobMe.referral.code }, expect: 400 });
  });

  await step('parrainage : le premier achat payé de l\'ami donne un code au parrain, une seule fois', async () => {
    await call('POST', '/api/checkout', { token: bob.token, body: { kind: 'product', id: tuner.id } });
    assert.equal(get('SELECT referral_welcome_used FROM users WHERE id = ?', bob.id).referral_welcome_used, 1);
    // Un vrai paiement (Stripe) : simulé ici par la commande et l'appel du webhook.
    run(`INSERT INTO orders (user_id, kind, ref_id, amount_cents, provider, provider_ref, created_at) VALUES (?, 'product', ?, 3400, 'stripe', 'cs_test', ?)`, bob.id, tuner.id, Date.now());
    const gifts = rewardSponsor(bob.id);
    assert.equal(gifts.length, 1);
    assert.equal(gifts[0].percent, 30);
    assert.deepEqual(rewardSponsor(bob.id), []);
    const mail = outbox.filter((m) => m.to === alice.email).at(-1);
    assert.match(mail.subject, /parrainage/i);
    assert.ok(mail.html.includes(gifts[0].code));
    const aliceMe = await call('GET', '/api/me', { token: alice.token });
    assert.equal(aliceMe.referral.converted, 1);
    assert.equal(aliceMe.referral.rewards[0].code, gifts[0].code);
    // Ce code n'est qu'à elle.
    await call('POST', '/api/promo/quote', { token: bob.token, body: { productId: tuner.id, code: gifts[0].code }, expect: 404 });
    assert.equal((await call('POST', '/api/promo/quote', { token: alice.token, body: { productId: raw.id, code: gifts[0].code }, expect: 400 })).error.includes('RAW'), true);
  });

  await step('parrainage : au palier, un plugin offert ; réglages dans le panel', async () => {
    await call('PUT', '/api/admin/referral', { token: admin.token, body: { milestone: 2, rewardPercent: 25 } });
    carol = await account('carol', null, { ref: (await call('GET', '/api/me', { token: alice.token })).referral.code });
    run(`INSERT INTO orders (user_id, kind, ref_id, amount_cents, provider, provider_ref, created_at) VALUES (?, 'product', ?, 2000, 'stripe', 'cs_test2', ?)`, carol.id, meter.id, Date.now());
    assert.deepEqual(rewardSponsor(carol.id).map((g) => g.percent), [25, 100]);
    const stats = await call('GET', '/api/admin/referral', { token: admin.token });
    assert.equal(stats.converted, 2);
    assert.equal(stats.top[0].email, alice.email);
    await call('PUT', '/api/admin/referral', { token: admin.token, body: { friendPercent: 150 }, expect: 400 });
  });

  await step('e-mails : tous mis en page, la case nouveautés, l\'envoi groupé et la désinscription', async () => {
    const welcome = outbox.find((m) => m.to === bob.email);
    assert.ok(welcome.html.includes('Valider mon adresse'));
    assert.equal((await call('GET', '/api/me', { token: bob.token })).user.newsletter, true);
    assert.equal((await call('GET', '/api/me', { token: carol.token })).user.newsletter, false);
    const info = await call('GET', '/api/admin/mailings', { token: admin.token });
    assert.equal(info.audiences.find((a) => a.id === 'newsletter').count, 1);
    const content = { subject: 'Nouveau : {prenom}, découvre METER', title: 'Salut {prenom}', text: 'Il est **sorti**.', productIds: [meter.id], promoCode: 'NOEL20', buttonLabel: 'Voir', buttonUrl: 'https://site.test/boutique' };
    const preview = await call('POST', '/api/admin/mailings/preview', { token: admin.token, body: content });
    assert.ok(preview.html.includes('METER') && preview.html.includes('NOEL20'));
    // Une image et les plugins placés au milieu du texte ; le texte brut ne garde ni l'une ni les autres.
    const placed = await call('POST', '/api/admin/mailings/preview', { token: admin.token,
      body: { ...content, text: 'Avant.\n\n[plugins]\n\n![Le visuel](/assets/mail/carte-onirique.jpg)\n\nAprès.' } });
    assert.ok(placed.html.indexOf('METER') < placed.html.indexOf('carte-onirique.jpg') && placed.html.indexOf('carte-onirique.jpg') < placed.html.indexOf('Après.'));
    assert.ok(placed.html.includes('alt="Le visuel"') && !placed.text.includes('[plugins]') && !placed.text.includes('!['));
    await call('POST', '/api/admin/mailings/preview', { token: admin.token, body: { ...content, text: '![x](http://pas-sur.test/a.jpg)' }, expect: 400 });
    await call('POST', '/api/admin/mailings', { token: admin.token, body: { ...content, audience: 'all' }, expect: 400 });
    await call('POST', '/api/admin/mailings', { token: admin.token, body: { ...content, audience: 'newsletter' }, expect: 201 });
    for (let i = 0; i < 50 && !outbox.some((m) => m.subject === 'Nouveau : bob, découvre METER'); i++) await sleep(20);
    const sent = outbox.find((m) => m.subject === 'Nouveau : bob, découvre METER');
    assert.ok(sent, 'le message groupé est parti');
    assert.ok(sent.headers['List-Unsubscribe']);
    // Le suivi : liens réécrits et signés, image d'ouverture, robots et ouvertures immédiates écartés.
    for (let i = 0; i < 50 && !get('SELECT sent_at FROM mailing_recipients').sent_at; i++) await sleep(20);
    const open = sent.html.match(/src="https:\/\/api\.test(\/api\/newsletter\/o\/[^"]+)"/)[1];
    const click = sent.html.match(/href="https:\/\/api\.test(\/api\/newsletter\/c\/[^"]+)"/)[1].replace(/&amp;/g, '&');
    assert.equal(decodeURIComponent(click.split('?u=')[1]), 'https://site.test');
    await call('GET', open);
    let stats = (await call('GET', '/api/admin/mailings', { token: admin.token })).mailings[0];
    assert.equal(stats.opened, 0, 'une ouverture dans les 30 s après l\'envoi est un antivirus');
    run('UPDATE mailing_recipients SET sent_at = sent_at - 60000');
    await call('GET', open);
    await call('GET', open.replace(/\/[\w-]+\.gif$/, '/faux.gif'));
    await call('GET', click, { expect: 302 });
    await call('GET', click, { expect: 302 });
    assert.equal((await fetch(base + click.replace(/u=[^&]+/, 'u=' + encodeURIComponent('https://pirate.test')), { redirect: 'manual' })).headers.get('location'), 'https://site.test');
    stats = (await call('GET', '/api/admin/mailings', { token: admin.token })).mailings[0];
    assert.deepEqual([stats.sent, stats.opened, stats.clicked, stats.clicks], [1, 1, 1, 2]);
    const link = sent.html.match(/href="(https:\/\/api\.test\/api\/newsletter\/unsubscribe[^"]+)"/)[1].replace(/&amp;/g, '&');
    await call('GET', link.replace('https://api.test', '').replace(/t=[^&]+/, 't=faux'), { expect: 400 });
    await call('GET', link.replace('https://api.test', ''));
    assert.equal((await call('GET', '/api/me', { token: bob.token })).user.newsletter, false);
    assert.equal(get('SELECT marketing FROM users WHERE id = ?', bob.id).marketing, -1);
    await call('POST', '/api/me/newsletter', { token: bob.token, body: { enabled: true } });
    assert.equal((await call('GET', '/api/me', { token: bob.token })).user.newsletter, true);
  });

  await step("boîte d'ONIRIQUE et charte graphique : réservées aux fondateurs ; boîte de chacun ; une réponse part mise en page", async () => {
    const founder = await account('fondatrice', 'founder');
    await call('GET', '/api/admin/mailbox', { token: admin.token, expect: 403 });
    // Sa boîte à soi : réservée à l'équipe ; mot de passe vérifié, jamais renvoyé ; chacun ne voit que la sienne.
    const vip = await account('membre-onirique', 'vip');
    await call('GET', '/api/mailbox', { token: bob.token, expect: 403 });
    await call('GET', '/api/mailbox', { expect: 401 });
    assert.equal((await call('GET', '/api/mailbox', { token: vip.token })).connected, false);
    await call('GET', '/api/mailbox/messages', { token: vip.token, expect: 409 });
    await call('PUT', '/api/mailbox/account', { token: vip.token, body: { address: 'vip@onirique.online', password: 'faux' }, expect: 400 });
    await call('PUT', '/api/mailbox/account', { token: vip.token, body: { address: 'vip@onirique.online', password: 'bon-mot-de-passe' } });
    const row = get('SELECT * FROM user_mailboxes WHERE user_id = ?', vip.id);
    assert.equal(row.address, 'vip@onirique.online');
    assert.ok(!row.password.includes('bon-mot-de-passe'));
    assert.equal((await call('GET', '/api/mailbox', { token: admin.token })).connected, false);
    await call('DELETE', '/api/mailbox/account', { token: vip.token });
    assert.equal(get('SELECT * FROM user_mailboxes WHERE user_id = ?', vip.id), undefined);
    await call('GET', '/api/admin/brand-kit/info', { token: admin.token, expect: 403 });
    assert.equal((await call('GET', '/api/admin/mailbox', { token: founder.token })).enabled, false); // pas d'IMAP en test
    await call('GET', '/api/admin/brand-kit', { token: founder.token, expect: 404 });
    await call('GET', '/api/admin/knobs', { token: admin.token, expect: 403 });
    await call('GET', '/api/admin/knobs', { expect: 401 });
    assert.ok((await call('GET', '/api/admin/knobs', { token: founder.token })).includes('Les potards ONIRIQUE'));
    await call('POST', '/api/admin/mailbox/send', { token: founder.token, body: { to: 'pas une adresse', subject: 'x', text: 'y' }, expect: 400 });
    await call('POST', '/api/admin/mailbox/send', { token: founder.token, body: { to: 'client@exemple.com', subject: 'Re: votre commande', text: 'Bonjour,\n\nC\'est réglé.' } });
    const sent = outbox.find((m) => m.subject === 'Re: votre commande');
    assert.ok(sent && sent.html.includes('réglé'));
  });

  await step('acheteurs de VOCAL MINI : VOCALBOX moitié prix (pas avec un simple essai)', async () => {
    const { createLicense } = await import('../src/licensing.js');
    const mini = await call('POST', '/api/admin/products', { token: admin.token, body: { name: 'ONIRIQUE VOCAL MINI', priceCents: 4999 }, expect: 201 });
    const box = await call('POST', '/api/admin/products', { token: admin.token, body: { name: 'VOCALBOX', priceCents: 14999 }, expect: 201 });
    for (const p of [mini, box]) await call('POST', `/api/admin/products/${p.id}/versions?${new URLSearchParams({ version: '1.0.0', filename: 'P.vst3' })}`, { token: admin.token, raw: binary, expect: 201 });
    const buyer = await account('acheteur-mini');
    let q = await call('POST', '/api/promo/quote', { token: buyer.token, body: { productId: box.id } });
    assert.equal(q.finalCents, 14999, 'sans VOCAL MINI : plein tarif');
    createLicense({ productId: mini.id, userId: buyer.id, type: 'trial', expiresAt: Date.now() + 7 * 86400_000, source: 'trial' });
    q = await call('POST', '/api/promo/quote', { token: buyer.token, body: { productId: box.id } });
    assert.equal(q.finalCents, 14999, 'un essai de VOCAL MINI ne compte pas');
    createLicense({ productId: mini.id, userId: buyer.id, source: 'stripe' });
    q = await call('POST', '/api/promo/quote', { token: buyer.token, body: { productId: box.id } });
    assert.equal(q.finalCents, 7499);   // 149,99 € -> 74,99 €
    assert.equal(q.source, 'owner');
    assert.match(q.note, /VOCAL MINI/);
    q = await call('POST', '/api/promo/quote', { token: buyer.token, body: { productId: mini.id } });
    assert.equal(q.discountCents, 0, 'la remise ne vaut que pour VOCALBOX');

    // acheter VOCALBOX offre VOCAL MINI (licence définitive), sauf à qui l'a déjà
    const catalog = await call('GET', '/api/catalog');
    assert.deepEqual(catalog.products.find((p) => p.id === box.id).gift, { slug: 'onirique-vocal-mini', name: 'ONIRIQUE VOCAL MINI' });
    assert.deepEqual(catalog.products.find((p) => p.id === mini.id).giftedWith, [{ slug: 'vocalbox', name: 'VOCALBOX' }]);
    const fresh = await account('acheteur-box');
    assert.equal((await call('POST', '/api/checkout', { token: fresh.token, body: { kind: 'product', id: box.id } })).granted, true);
    const gift = get('SELECT * FROM licenses WHERE user_id = ? AND product_id = ?', fresh.id, mini.id);
    assert.deepEqual([gift.type, gift.status, gift.bundle, gift.note], ['perpetual', 'active', `gift:${box.id}`, 'Offert avec VOCALBOX']);
    assert.equal((await call('POST', '/api/checkout', { token: buyer.token, body: { kind: 'product', id: box.id } })).granted, true);
    assert.equal(get('SELECT COUNT(*) AS n FROM licenses WHERE user_id = ? AND product_id = ? AND type = \'perpetual\'', buyer.id, mini.id).n, 1,
      'qui a déjà VOCAL MINI ne le reçoit pas une deuxième fois');
  });

  console.log(`\n${passed} étapes réussies.`);
} finally {
  server.close();
  db.close();
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* Windows garde parfois la base ouverte un instant */ }
}
process.exit(0);
