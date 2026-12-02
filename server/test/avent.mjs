// La roue du calendrier de l'Avent (avent.js) sur une base jetable : node test/avent.mjs
// Un tour par jour de Paris, du 1er au 24 décembre ; les remises sont des codes personnels que le prix accepte ;
// « 1 mois offert » donne une licence de 30 jours sur un plugin que le compte n'a pas.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

Object.assign(process.env, { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-avent-')), PAYMENTS_MODE: 'demo', PORT: '0',
  ADMIN_EMAIL: '', ADMIN_PASSWORD: '', FOUNDER_EMAILS: '', SMTP_HOST: 'test', MAIL_FROM: 'support@test.local' });

const { run, get, all } = await import('../src/db.js');
const { GAINS, tourner, aventView, aventOuvert, jourDeParis } = await import('../src/avent.js');
const { quote } = await import('../src/promos.js');
const { entitlement } = await import('../src/licensing.js');

assert.equal(GAINS.reduce((n, g) => n + g.poids, 0), 100);
const at = (iso) => Date.parse(iso);
// Minuit à Paris : le 2 décembre commence à 23 h UTC le 1er.
assert.equal(jourDeParis(at('2026-12-01T23:30:00Z')), '2026-12-02');
assert.equal(aventOuvert(at('2026-11-30T12:00:00+01:00')), false);
assert.equal(aventOuvert(at('2026-12-24T23:00:00+01:00')), true);
assert.equal(aventOuvert(at('2026-12-25T00:00:01+01:00')), false);

for (const [slug, creator] of [['vocalbox', 'onirique'], ['onirique-vocal-mini', 'onirique'], ['autre', 'relic']]) {
  run('INSERT INTO products (slug, name, tagline, description, price_cents, published, creator, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, 0)',
    slug, slug.toUpperCase(), 't', 'd', 4999, creator);
}
// Un plugin réservé aux fondateurs : jamais offert pour un mois (personne d'autre ne pourrait l'ouvrir).
run(`INSERT INTO products (slug, name, tagline, description, price_cents, published, founders_only, creator, created_at) VALUES ('reserve', 'RESERVE', 't', 'd', 4999, 1, 1, 'onirique', 0)`);
const vocalbox = get(`SELECT * FROM products WHERE slug = 'vocalbox'`);
const autre = get(`SELECT * FROM products WHERE slug = 'autre'`);
run('INSERT INTO users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)', 'a@test.local', 'A', 'x', 1);
const user = get(`SELECT * FROM users WHERE email = 'a@test.local'`);

// Hors période : refusé.
assert.throws(() => tourner(user.id, at('2026-11-30T12:00:00+01:00'), 0), /fermé/);

// Le 2 : -20 % (rand 70 tombe dans p20). Le code ne sert qu'à ce compte, sur un plugin ONIRIQUE.
const d2 = at('2026-12-02T10:00:00+01:00');
const r = tourner(user.id, d2, 70);
assert.equal(r.gain, 'p20');
assert.equal(GAINS[r.index].id, 'p20');
assert.match(r.code, /^AVENT-/);
assert.equal(quote(user, vocalbox, r.code).finalCents, 3999);
assert.throws(() => quote(user, autre, r.code), /ne s'applique pas/);
run('INSERT INTO users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)', 'b@test.local', 'B', 'x', 1);
assert.throws(() => quote(get(`SELECT * FROM users WHERE email = 'b@test.local'`), vocalbox, r.code), /n'existe pas/);

// Une fois par jour.
assert.throws(() => tourner(user.id, d2 + 3600_000, 0), /déjà tourné/);
assert.equal(aventView(user.id, d2).dejaTourne, true);

// Le 3 : un mois offert (rand 30), sur un plugin ONIRIQUE, jamais celui d'un partenaire.
const d3 = at('2026-12-03T10:00:00+01:00');
const m = tourner(user.id, d3, 30);
assert.equal(m.gain, 'mois');
assert.equal(m.code, null);
assert.ok(m.licence && m.licence.productId !== autre.id);
const right = entitlement(user.id, m.licence.productId);
assert.ok(right && right.expiresAt === d3 + 30 * 86400_000);
assert.equal(right.via, 'license');

// Le 4 et le 5 : encore un mois, puis plus rien à offrir → -20 % à la place.
tourner(user.id, at('2026-12-04T10:00:00+01:00'), 30);
const plein = tourner(user.id, at('2026-12-05T10:00:00+01:00'), 30);
assert.equal(plein.gain, 'p20');
assert.ok(plein.code);

const view = aventView(user.id, at('2026-12-06T10:00:00+01:00'));
assert.equal(view.dejaTourne, false);
assert.equal(view.tours.length, 4);
assert.match(view.tours.find((t) => t.jour === '2026-12-03').detail, /offert pendant 1 mois/);
assert.equal(aventView(null, d2).tours.length, 0);
assert.equal(all(`SELECT * FROM promo_codes WHERE kind = 'avent'`).length, 2);

// L'équipe : relances sans limite, seul le premier tour du jour compte ; le compteur ne sert qu'à elle.
const { aventStats } = await import('../src/avent.js');
run('INSERT INTO users (email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)', 'admin@test.local', 'Ad', 'x', 'admin', 1);
const admin = get(`SELECT * FROM users WHERE email = 'admin@test.local'`);
const d7 = at('2026-12-07T10:00:00+01:00');
for (let i = 0; i < 3; i++) tourner(admin.id, d7 + i, 0, true);
assert.equal(all('SELECT * FROM avent_tours WHERE user_id = ?', admin.id).length, 1);
assert.equal(aventView(admin.id, d7, true).dejaTourne, false);
assert.equal(aventView(user.id, d7).stats, undefined);
tourner(user.id, d7, 0);
const stats = aventView(admin.id, d7, true).stats;
assert.equal(stats.aujourdHui, 2);
assert.equal(stats.personnes, 2);
assert.equal(stats.tours, 6);
assert.deepEqual(aventStats('2026-12-07').parGain.p10, 2);
console.log('avent : ok');
