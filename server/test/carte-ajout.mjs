// Ajout de plugins à un abonnement à la carte en cours, côté Stripe (simulé) : node test/carte-ajout.mjs
// Le prix passe à celui de la nouvelle liste, facturé au prorata tout de suite ; la liste ne suit que si le paiement passe.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

Object.assign(process.env, { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-carte-')), PAYMENTS_MODE: 'stripe', PORT: '0',
  STRIPE_SECRET_KEY: 'sk_test_essai', STRIPE_WEBHOOK_SECRET: 'whsec_essai',
  ADMIN_EMAIL: '', ADMIN_PASSWORD: '', FOUNDER_EMAILS: '', SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SOLDES: 'off' });

const { run, get } = await import('../src/db.js');
const { addToPick } = await import('../src/payments.js');
const { activeSubscription, pickPlan, pickPriceCents } = await import('../src/licensing.js');

const product = (slug) => get('SELECT * FROM products WHERE id = ?', Number(run(`INSERT INTO products (slug, name, price_cents, creator, published, created_at)
  VALUES (?, ?, 4999, 'onirique', 1, 0)`, slug, `ONIRIQUE ${slug.toUpperCase()}`).lastInsertRowid));
const tuner = product('tuner'), eq = product('eq'), verb = product('verb');
const user = Number(run(`INSERT INTO users (email, password_hash, created_at) VALUES ('carte@test.local', 'x', 0)`).lastInsertRowid);
const plan = pickPlan();
const end = Math.floor(Date.now() / 1000) + 20 * 86400;
run(`INSERT INTO subscriptions (user_id, plan_id, status, current_period_end, stripe_subscription, product_ids, updated_at) VALUES (?, ?, 'active', ?, 'sub_carte', ?, 0)`,
  user, plan.id, end * 1000, JSON.stringify([tuner.id]));

// Stripe simulé : il note chaque appel et renvoie l'abonnement tel qu'il serait.
const calls = [];
let paymentFails = false;
const metadata = { user_id: String(user), plan_id: String(plan.id), product_ids: JSON.stringify([tuner.id]) };
globalThis.fetch = async (url, options = {}) => {
  const route = String(url).replace('https://api.stripe.com/v1', ''), body = new URLSearchParams(options.body || '');
  calls.push({ method: options.method, route, body });
  const json = (data) => new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (route === '/products') return json({ id: 'prod_nouveau' });
  if (route === '/subscriptions/sub_carte' && options.method === 'POST' && body.has('metadata[product_ids]')) {
    for (const [key, value] of body) if (key.startsWith('metadata[')) metadata[key.slice(9, -1)] = value;
  }
  if (route === '/subscriptions/sub_carte') {
    return json({ id: 'sub_carte', status: 'active', current_period_end: end, cancel_at_period_end: false, metadata,
      items: { data: [{ id: 'si_carte', price: { product: 'prod_ancien' } }] },
      pending_update: options.method === 'POST' && body.has('items[0][id]') && paymentFails ? { expires_at: end } : null });
  }
  throw new Error(`appel inattendu : ${route}`);
};

// Paiement refusé : rien ne change.
paymentFails = true;
await assert.rejects(addToPick(user, [eq]), /n'est pas passé/);
assert.deepEqual(activeSubscription(user).productIds, [tuner.id]);
assert.equal(metadata.product_ids, JSON.stringify([tuner.id]), 'la liste chez Stripe ne change pas non plus');

// Paiement passé : nouveau prix au prorata, puis la nouvelle liste, chez Stripe et dans la base.
paymentFails = false;
calls.length = 0;
assert.deepEqual(await addToPick(user, [eq, verb]), [tuner.id, eq.id, verb.id]);
const update = calls.find((c) => c.method === 'POST' && c.body.has('items[0][id]'));
assert.equal(update.body.get('items[0][id]'), 'si_carte');
assert.equal(Number(update.body.get('items[0][price_data][unit_amount]')), pickPriceCents(3));
assert.equal(update.body.get('items[0][price_data][recurring][interval]'), 'month');
assert.equal(update.body.get('items[0][price_data][product]'), 'prod_nouveau');
assert.equal(update.body.get('proration_behavior'), 'always_invoice');
assert.equal(update.body.get('payment_behavior'), 'pending_if_incomplete');
assert.equal(update.body.get('metadata[product_ids]'), null, 'la liste ne part qu\'après le paiement');
assert.match(calls.find((c) => c.route === '/products').body.get('name'), /TUNER, EQ, VERB/);
assert.deepEqual(JSON.parse(metadata.product_ids), [tuner.id, eq.id, verb.id]);
const sub = activeSubscription(user);
assert.deepEqual(sub.productIds, [tuner.id, eq.id, verb.id]);
assert.equal(sub.valid, true);
assert.equal(sub.stripe_subscription, 'sub_carte');

// Rien de nouveau : refusé, sans appel à Stripe.
calls.length = 0;
await assert.rejects(addToPick(user, [eq]), /déjà dans votre abonnement/);
assert.equal(calls.length, 0);

// Un abonnement offert (sans abonnement Stripe) ne change pas d'ici.
const offert = Number(run(`INSERT INTO users (email, password_hash, created_at) VALUES ('offert@test.local', 'x', 0)`).lastInsertRowid);
run(`INSERT INTO subscriptions (user_id, plan_id, status, current_period_end, product_ids, updated_at) VALUES (?, ?, 'active', ?, ?, 0)`,
  offert, plan.id, end * 1000, JSON.stringify([tuner.id]));
await assert.rejects(addToPick(offert, [eq]), /support/);

console.log('ajout à la carte : ok');
