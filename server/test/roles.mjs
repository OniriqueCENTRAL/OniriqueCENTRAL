// Rôles (fondateur, admin, VIP, partenaire) et créateurs des plugins, sur une base jetable : node test/roles.mjs
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TRIALS_PER_IP = '1000';
const machineFor = (seed) => crypto.createHash('sha256').update('test:' + String(seed)).digest('hex').slice(0, 40); // un ordinateur par compte
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-roles-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '',
  SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test', FOUNDER_EMAILS: 'Boss@Test.local' });

const { createApp } = await import('../src/app.js');
const { run, get, db } = await import('../src/db.js');
const { publicKeyPem } = await import('../src/licensing.js');
const { outbox } = await import('../src/mail.js');

const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;

async function call(method, route, { token, body, raw, expect = 200 } = {}) {
  const response = await fetch(base + route, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(raw ? { 'Content-Type': 'application/octet-stream' } : body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const isJson = response.headers.get('content-type')?.includes('json');
  const data = isJson ? await response.json() : Buffer.from(await response.arrayBuffer());
  assert.equal(response.status, expect, `${method} ${route} → ${response.status} ${isJson ? JSON.stringify(data) : ''}`);
  return data;
}

let passed = 0;
async function step(name, fn) {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
}

/** Crée un compte, valide son adresse par le lien reçu, et lui donne un rôle directement en base. */
async function account(name, role) {
  const email = `${name}@test.local`;
  const { token } = await call('POST', '/api/auth/register', { body: { email, password: 'motdepasse1', name }, expect: 201 });
  const link = outbox.filter((m) => m.to === email).at(-1).text.match(/\?verify=([\w-]+)/)[1];
  await call('POST', '/api/auth/verify', { body: { token: link } });
  if (role) run('UPDATE users SET role = ? WHERE email = ?', role, email);
  return { token, id: get('SELECT id FROM users WHERE email = ?', email).id };
}
const roleOf = (who) => get('SELECT role FROM users WHERE id = ?', who.id).role;

// Un plugin payant n'est accepté que s'il embarque la clé publique du serveur (module de licence).
const binary = Buffer.concat([crypto.randomBytes(2000), crypto.createPublicKey(publicKeyPem).export({ type: 'spki', format: 'der' }).subarray(-32)]);
const machine = 'a'.repeat(40);
const upload = (token, productId, version, expect = 201) => call('POST',
  `/api/admin/products/${productId}/versions?${new URLSearchParams({ version, filename: 'PLUGIN.vst3' })}`, { token, raw: binary, expect });

let founder, admin, admin2, user, vip, partner, tuner, raw, tunerVersion, rawVersion;

try {
  await step('comptes de départ', async () => {
    founder = await account('fondateur', 'founder');
    admin = await account('admin', 'admin');
    admin2 = await account('admin2', 'admin');
    user = await account('client');
    vip = await account('invite');
    partner = await account('partenaire');
  });

  await step('créateur d\'un plugin : ONIRIQUE par défaut, ABRASION au choix, visible dans le catalogue', async () => {
    tuner = await call('POST', '/api/admin/products', { token: admin.token, body: { name: 'ONIRIQUE TUNER', priceCents: 3900 }, expect: 201 });
    raw = await call('POST', '/api/admin/products', { token: admin.token, body: { name: 'ONIRIQUE RAW', priceCents: 2990, creator: 'abrasion' }, expect: 201 });
    assert.equal(tuner.creator, 'onirique');
    assert.equal(raw.creator, 'abrasion');
    await call('POST', '/api/admin/products', { token: admin.token, body: { name: 'ONIRIQUE X', creator: 'inconnu' }, expect: 400 });
    await call('PATCH', `/api/admin/products/${tuner.id}`, { token: admin.token, body: { creator: 'inconnu' }, expect: 400 });
    tunerVersion = await upload(admin.token, tuner.id, '1.0.0');
    rawVersion = await upload(admin.token, raw.id, '1.0.0');
    const catalog = (await call('GET', '/api/catalog')).products;
    assert.deepEqual(catalog.filter((p) => p.slug !== 'onirique-builder').map((p) => [p.name, p.creator]), [['ONIRIQUE TUNER', 'onirique'], ['ONIRIQUE RAW', 'abrasion']]);
  });

  await step('un admin donne les rôles VIP et partenaire, pas le rôle admin ni fondateur', async () => {
    await call('PATCH', `/api/admin/users/${vip.id}`, { token: admin.token, body: { role: 'vip' } });
    await call('PATCH', `/api/admin/users/${partner.id}`, { token: admin.token, body: { role: 'abrasion' } });
    assert.equal(roleOf(vip), 'vip');
    assert.equal(roleOf(partner), 'abrasion');
    await call('PATCH', `/api/admin/users/${user.id}`, { token: admin.token, body: { role: 'admin' }, expect: 403 });
    await call('PATCH', `/api/admin/users/${user.id}`, { token: admin.token, body: { role: 'founder' }, expect: 403 });
    await call('PATCH', `/api/admin/users/${user.id}`, { token: admin.token, body: { role: 'empereur' }, expect: 400 });
    assert.equal(roleOf(user), 'user');
  });

  await step('un admin ne retire pas le rôle d\'un autre admin ni d\'un fondateur, et ne change pas leur mot de passe', async () => {
    for (const target of [admin2, founder]) {
      for (const role of ['user', 'vip', 'abrasion']) await call('PATCH', `/api/admin/users/${target.id}`, { token: admin.token, body: { role }, expect: 403 });
      await call('PATCH', `/api/admin/users/${target.id}`, { token: admin.token, body: { password: 'pris-de-force-1' }, expect: 403 });
    }
    assert.equal(roleOf(admin2), 'admin');
    assert.equal(roleOf(founder), 'founder');
    await call('POST', '/api/auth/login', { body: { email: 'fondateur@test.local', password: 'motdepasse1' } });
    // Le mot de passe d'un compte ordinaire reste du ressort d'un admin.
    await call('PATCH', `/api/admin/users/${user.id}`, { token: admin.token, body: { password: 'nouveau-passe-1' } });
    user.token = (await call('POST', '/api/auth/login', { body: { email: 'client@test.local', password: 'nouveau-passe-1' } })).token;
  });

  await step('le fondateur gère le rôle admin ; personne ne change son propre rôle', async () => {
    await call('PATCH', `/api/admin/users/${admin2.id}`, { token: founder.token, body: { role: 'user' } });
    assert.equal(roleOf(admin2), 'user');
    await call('GET', '/api/admin/overview', { token: admin2.token, expect: 403 });
    await call('PATCH', `/api/admin/users/${admin2.id}`, { token: founder.token, body: { role: 'admin' } });
    await call('GET', '/api/admin/overview', { token: admin2.token });
    await call('PATCH', `/api/admin/users/${admin2.id}`, { token: founder.token, body: { password: 'choisi-par-le-fondateur' } });
    await call('PATCH', `/api/admin/users/${founder.id}`, { token: founder.token, body: { role: 'user' }, expect: 400 });
    await call('PATCH', `/api/admin/users/${admin.id}`, { token: admin.token, body: { role: 'user' }, expect: 400 });
    // Redonner le rôle déjà porté ne change rien et n'est pas une faute.
    await call('PATCH', `/api/admin/users/${admin.id}`, { token: admin.token, body: { role: 'admin' } });
    assert.equal((await call('GET', '/api/me', { token: founder.token })).user.role, 'founder');
  });

  await step('adresse de fondateur : le rôle vient avec la validation de l\'adresse, pas avant', async () => {
    const { token } = await call('POST', '/api/auth/register', { body: { email: 'boss@test.local', password: 'motdepasse1' }, expect: 201 });
    assert.equal((await call('GET', '/api/me', { token })).user.role, 'user');
    await call('GET', '/api/admin/overview', { token, expect: 403 });
    const link = outbox.filter((m) => m.to === 'boss@test.local').at(-1).text.match(/\?verify=([\w-]+)/)[1];
    await call('POST', '/api/auth/verify', { body: { token: link } });
    assert.equal((await call('GET', '/api/me', { token })).user.role, 'founder');
    await call('GET', '/api/admin/overview', { token });
  });

  await step('VIP : tous les plugins sans licence, activation et téléchargement compris ; plus rien une fois le rôle retiré', async () => {
    await call('GET', `/api/download/${tunerVersion.id}`, { token: user.token, expect: 403 });
    const me = await call('GET', '/api/me', { token: vip.token });
    const builderId = get("SELECT id FROM products WHERE slug = 'onirique-builder'").id; // le plugin du Builder, offert aux ONIRIQUE
    assert.deepEqual(Object.keys(me.entitlements).map(Number).filter((id) => id !== builderId).sort(), [tuner.id, raw.id].sort());
    assert.equal(me.entitlements[tuner.id].via, 'vip');
    assert.equal(me.licenses.length, 0);
    assert.deepEqual(await call('GET', `/api/download/${tunerVersion.id}`, { token: vip.token }), binary);
    const { license } = await call('POST', '/api/licenses/activate', { token: vip.token, body: { productId: raw.id, machineId: machine, machineName: 'PC' } });
    const body = Buffer.from(license.payload, 'base64');
    assert.ok(crypto.verify(null, body, publicKeyPem, Buffer.from(license.signature, 'base64')));
    const payload = JSON.parse(body);
    assert.equal(payload.type, 'vip');
    assert.ok(payload.expiresAt > Date.now() + 29 * 86400_000 && payload.expiresAt < Date.now() + 31 * 86400_000, 'licence de 30 jours, renouvelée par CENTRAL');

    await call('PATCH', `/api/admin/users/${vip.id}`, { token: admin.token, body: { role: 'user' } });
    assert.deepEqual((await call('GET', '/api/me', { token: vip.token })).entitlements, {});
    await call('GET', `/api/download/${tunerVersion.id}`, { token: vip.token, expect: 403 });
    await call('POST', '/api/licenses/activate', { token: vip.token, body: { productId: raw.id, machineId: machine, machineName: 'PC' }, expect: 403 });
  });

  await step('VIP avec un essai en cours : le plugin est offert, pas en mode démo ; un plugin acheté reste une licence', async () => {
    await call('POST', '/api/licenses/trial', { token: vip.token, body: { productId: tuner.id, machineId: machineFor(vip.token) }, expect: 201 });
    assert.equal((await call('GET', '/api/me', { token: vip.token })).entitlements[tuner.id].type, 'trial');
    await call('PATCH', `/api/admin/users/${vip.id}`, { token: admin.token, body: { role: 'vip' } });
    const [key] = await call('POST', '/api/admin/licenses', { token: admin.token, body: { productId: raw.id }, expect: 201 });
    await call('POST', '/api/licenses/redeem', { token: vip.token, body: { key: key.key } });
    const { entitlements } = await call('GET', '/api/me', { token: vip.token });
    assert.equal(entitlements[tuner.id].type, 'vip');
    assert.equal(entitlements[raw.id].via, 'license');
    assert.deepEqual((await call('GET', '/api/me', { token: founder.token })).entitlements, {}, 'un fondateur n\'a pas les plugins tant qu\'il ne se les accorde pas');
    assert.deepEqual((await call('GET', '/api/me', { token: admin.token })).entitlements, {}, 'un admin n\'a pas les plugins offerts');
  });

  await step('équipe et partenaires : chacun active ou coupe ses propres licences ; les autres comptes n\'y ont pas droit', async () => {
    for (const who of [founder, admin, partner]) {
      const before = await call('GET', '/api/me', { token: who.token });
      assert.equal(before.user.selfLicenses, false);
      assert.ok(!before.entitlements[tuner.id]);
      await call('POST', '/api/me/self-licenses', { token: who.token, body: { enabled: true } });
      const on = await call('GET', '/api/me', { token: who.token });
      assert.equal(on.user.selfLicenses, true);
      assert.equal(on.entitlements[tuner.id].via, 'vip');
      assert.equal(on.entitlements[raw.id].via, 'vip');
      await call('POST', '/api/licenses/activate', { token: who.token, body: { productId: tuner.id, machineId: machine, machineName: 'PC' } });
      assert.equal((await call('GET', '/api/me', { token: who.token })).activations.length, 1);

      await call('POST', '/api/me/self-licenses', { token: who.token, body: { enabled: false } });
      const off = await call('GET', '/api/me', { token: who.token });
      assert.equal(off.user.selfLicenses, false);
      assert.deepEqual(off.entitlements, {});
      assert.equal(off.activations.length, 0, 'la machine activée grâce au réglage est libérée');
      await call('POST', '/api/licenses/activate', { token: who.token, body: { productId: tuner.id, machineId: machine, machineName: 'PC' }, expect: 403 });
    }
    await call('POST', '/api/me/self-licenses', { token: user.token, body: { enabled: true }, expect: 403 });
    assert.equal((await call('GET', '/api/me', { token: user.token })).user.selfLicenses, null);
    assert.deepEqual((await call('GET', '/api/me', { token: user.token })).entitlements, {});

    // Un compte qui perd son rôle perd l'accès, même si le réglage était resté allumé.
    await call('POST', '/api/me/self-licenses', { token: admin2.token, body: { enabled: true }, expect: 401 }); // sa session a été fermée plus haut
    const again = (await call('POST', '/api/auth/login', { body: { email: 'admin2@test.local', password: 'choisi-par-le-fondateur' } })).token;
    await call('POST', '/api/me/self-licenses', { token: again, body: { enabled: true } });
    assert.equal((await call('GET', '/api/me', { token: again })).entitlements[tuner.id].via, 'vip');
    await call('PATCH', `/api/admin/users/${admin2.id}`, { token: founder.token, body: { role: 'user' } });
    assert.deepEqual((await call('GET', '/api/me', { token: again })).entitlements, {});
    await call('PATCH', `/api/admin/users/${admin2.id}`, { token: founder.token, body: { role: 'admin' } });
    await call('POST', '/api/me/self-licenses', { token: again, body: { enabled: false } });
  });

  await step('images : une version WebP à la largeur demandée, gardée un an par les navigateurs', async () => {
    const sharp = (await import('sharp')).default;
    const png = await sharp({ create: { width: 1600, height: 800, channels: 3, background: '#e23444' } }).png().toBuffer();
    const avatar = await fetch(`${base}/api/me/avatar`, { method: 'PUT', headers: { Authorization: `Bearer ${user.token}`, 'Content-Type': 'image/png' }, body: png })
      .then((r) => r.json());
    const small = await fetch(`${base}${avatar.avatar}?w=640`);
    assert.equal(small.headers.get('content-type'), 'image/webp');
    assert.match(small.headers.get('cache-control'), /max-age=31536000.*immutable/);
    const bytes = Buffer.from(await small.arrayBuffer());
    assert.equal((await sharp(bytes).metadata()).width, 640);
    assert.ok(bytes.length < png.length, 'la version reduite est plus legere');
    const again = await fetch(`${base}${avatar.avatar}?w=640`);
    assert.deepEqual(Buffer.from(await again.arrayBuffer()), bytes, 'deuxieme visite : la meme image, deja calculee');
    const odd = await fetch(`${base}${avatar.avatar}?w=777`);   // largeur non prevue : l'originale
    assert.equal(odd.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await odd.arrayBuffer()), png);
    await call('GET', `/api/media/${'0'.repeat(32)}.png?w=640`, { expect: 404 });
    await call('DELETE', '/api/me/avatar', { token: user.token });
    assert.equal(fs.readdirSync(path.join(dataDir, 'media', 'reduites')).length, 0, 'les versions reduites partent avec l image');
  });

  await step('photo de profil : une vraie image seulement, remplacée puis retirée', async () => {
    const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), crypto.randomBytes(500)]);
    const jpg = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), crypto.randomBytes(500)]);
    const send = (token, raw, type, expect = 200) => fetch(`${base}/api/me/avatar`, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': type }, body: raw })
      .then(async (r) => { assert.equal(r.status, expect, `avatar ${type} → ${r.status}`); return r.json(); });
    assert.equal((await call('GET', '/api/me', { token: user.token })).user.avatar, null);
    await send(user.token, png, 'image/gif', 400);                       // type refusé
    await send(user.token, Buffer.from('<svg onload=alert(1)>'), 'image/png', 400); // annoncé PNG, mais ce n'en est pas un
    await send(user.token, png, 'image/jpeg', 400);                      // le contenu ne correspond pas au type
    await send(user.token, Buffer.concat([png, Buffer.alloc(2 * 1024 * 1024)]), 'image/png', 413);
    await fetch(`${base}/api/me/avatar`, { method: 'PUT', headers: { 'Content-Type': 'image/png' }, body: png }).then((r) => assert.equal(r.status, 401));

    const first = (await send(user.token, png, 'image/png')).avatar;
    assert.match(first, /^\/api\/media\/[a-f0-9]{32}\.png$/);
    assert.deepEqual(await call('GET', first), png);
    assert.equal((await call('GET', '/api/me', { token: user.token })).user.avatar, first);
    const second = (await send(user.token, jpg, 'image/jpeg')).avatar;
    assert.match(second, /\.jpg$/);
    await call('GET', first, { expect: 404 });                            // l'ancienne photo est retirée du disque
    await call('DELETE', '/api/me/avatar', { token: user.token });
    assert.equal((await call('GET', '/api/me', { token: user.token })).user.avatar, null);
    await call('GET', second, { expect: 404 });
    const leftovers = fs.readdirSync(path.join(dataDir, 'media')).filter((n) => n !== 'reduites' && !/\.(png|jpg|webp|json)$/.test(n));
    assert.deepEqual(leftovers, [], 'aucun fichier refusé ne reste sur le disque');
  });

  await step('abonnement à la carte : ses prix se règlent depuis le panel admin, équipe seulement', async () => {
    assert.deepEqual((await call('GET', '/api/catalog')).pick, { baseCents: 999, extraCents: 500 });
    await call('PATCH', '/api/admin/pick', { token: partner.token, body: { baseCents: 1, extraCents: 1 }, expect: 403 });
    await call('PATCH', '/api/admin/pick', { token: user.token, body: { baseCents: 1, extraCents: 1 }, expect: 403 });
    await call('PATCH', '/api/admin/pick', { token: admin.token, body: { baseCents: -5, extraCents: 100 }, expect: 400 });
    await call('PATCH', '/api/admin/pick', { token: admin.token, body: { baseCents: 'cher', extraCents: 100 }, expect: 400 });
    assert.deepEqual(await call('PATCH', '/api/admin/pick', { token: admin.token, body: { baseCents: 1299, extraCents: 400 } }), { baseCents: 1299, extraCents: 400 });
    assert.deepEqual((await call('GET', '/api/catalog')).pick, { baseCents: 1299, extraCents: 400 });
    assert.deepEqual(await call('GET', '/api/admin/pick', { token: admin.token }), { baseCents: 1299, extraCents: 400 });
    // Le prix payé suit. Un plugin d'un créateur partenaire n'entre pas dans un abonnement : il s'achète à l'unité.
    await call('POST', '/api/checkout', { token: user.token, body: { kind: 'pick', productIds: [tuner.id, raw.id] }, expect: 400 });
    await call('POST', '/api/checkout', { token: user.token, body: { kind: 'pick', productIds: [tuner.id] } });
    assert.equal((await call('GET', '/api/me', { token: user.token })).subscription.priceCents, 1299);
    await call('PATCH', '/api/admin/pick', { token: admin.token, body: { baseCents: 999, extraCents: 500 } });
  });

  await step('partenaire : son panel ne montre que ses plugins', async () => {
    const mine = await call('GET', '/api/admin/products', { token: partner.token });
    assert.deepEqual(mine.map((p) => p.name), ['ONIRIQUE RAW']);
    for (const route of ['/overview', '/users', '/plans', '/credits', '/support']) await call('GET', `/api/admin${route}`, { token: partner.token, expect: 403 });
    await call('PATCH', `/api/admin/users/${user.id}`, { token: partner.token, body: { role: 'vip' }, expect: 403 });
    await call('GET', '/api/admin/products', { token: user.token, expect: 403 });
    assert.equal((await call('GET', '/api/me', { token: partner.token })).user.role, 'abrasion');
  });

  await step('partenaire : il modifie et publie ses plugins, pas ceux des autres, et ne change pas de créateur', async () => {
    await call('PATCH', `/api/admin/products/${tuner.id}`, { token: partner.token, body: { priceCents: 100 }, expect: 404 });
    const edited = await call('PATCH', `/api/admin/products/${raw.id}`, { token: partner.token, body: { priceCents: 1990, creator: 'onirique' } });
    assert.equal(edited.priceCents, 1990);
    assert.equal(edited.creator, 'abrasion');
    const created = await call('POST', '/api/admin/products', { token: partner.token, body: { name: 'ONIRIQUE TAMA', creator: 'onirique' }, expect: 201 });
    assert.equal(created.creator, 'abrasion');

    await upload(partner.token, tuner.id, '9.0.0', 404);
    const mine = await upload(partner.token, raw.id, '1.0.1');
    await call('PATCH', `/api/admin/versions/${mine.id}`, { token: partner.token, body: { notes: 'Corrections' } });
    await call('PATCH', `/api/admin/versions/${tunerVersion.id}`, { token: partner.token, body: { notes: 'pirate' }, expect: 404 });
    await call('DELETE', `/api/admin/versions/${tunerVersion.id}`, { token: partner.token, expect: 404 });
    await call('DELETE', `/api/admin/versions/${mine.id}`, { token: partner.token });
    await call('PUT', `/api/admin/products/${tuner.id}/image`, { token: partner.token, raw: binary, expect: 404 });
    assert.equal(get('SELECT price_cents AS price FROM products WHERE id = ?', tuner.id).price, 3900);
    assert.equal((await call('GET', '/api/catalog')).products.find((p) => p.id === tuner.id).versions[0].notes, '');

    // Sans licence, il télécharge ses propres plugins (pour les vérifier), pas ceux des autres.
    assert.deepEqual(await call('GET', `/api/download/${rawVersion.id}`, { token: partner.token }), binary);
    await call('GET', `/api/download/${tunerVersion.id}`, { token: partner.token, expect: 403 });
  });

  await step('partenaire : il ne gère que les licences de ses plugins', async () => {
    const [tunerKey] = await call('POST', '/api/admin/licenses', { token: admin.token, body: { productId: tuner.id, machineId: machineFor(vip.token) }, expect: 201 });
    await call('POST', '/api/admin/licenses', { token: partner.token, body: { productId: tuner.id }, expect: 404 });
    const [rawKey] = await call('POST', '/api/admin/licenses', { token: partner.token, body: { productId: raw.id, note: 'partenaire' }, expect: 201 });

    const listed = await call('GET', '/api/admin/licenses', { token: partner.token });
    assert.ok(listed.length >= 2 && listed.every((l) => l.productName === 'ONIRIQUE RAW'), 'seulement les licences de ses plugins');
    assert.ok((await call('GET', '/api/admin/licenses', { token: admin.token })).some((l) => l.key === tunerKey.key));
    assert.equal((await call('GET', `/api/admin/licenses?q=${tunerKey.key}`, { token: partner.token })).length, 0, 'la recherche ne sort pas du périmètre');

    await call('PATCH', `/api/admin/licenses/${tunerKey.id}`, { token: partner.token, body: { status: 'revoked' }, expect: 404 });
    await call('POST', `/api/admin/licenses/${tunerKey.id}/reset`, { token: partner.token, expect: 404 });
    await call('DELETE', `/api/admin/licenses/${tunerKey.id}`, { token: partner.token, expect: 404 });
    assert.equal(get('SELECT status FROM licenses WHERE id = ?', tunerKey.id).status, 'active');
    await call('PATCH', `/api/admin/licenses/${rawKey.id}`, { token: partner.token, body: { status: 'revoked' } });
    await call('POST', `/api/admin/licenses/${rawKey.id}/reset`, { token: partner.token });
    await call('DELETE', `/api/admin/licenses/${rawKey.id}`, { token: partner.token });

    // Sa clé de pack ne couvre que ses plugins (RAW et TAMA), jamais ceux d'ONIRIQUE.
    const [pack] = await call('POST', '/api/admin/licenses', { token: partner.token, body: { productId: 'all' }, expect: 201 });
    const inPack = db.prepare('SELECT p.name FROM licenses l JOIN products p ON p.id = l.product_id WHERE l.bundle = ? ORDER BY p.name').all(pack.key).map((r) => r.name);
    assert.deepEqual(inPack, ['ONIRIQUE RAW', 'ONIRIQUE TAMA']);
  });

  await step("image d'un plugin : choisie à la main, elle résiste à l'aperçu automatique ; une démo retirée ne revient pas seule", async () => {
    const picture = (bytes) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from(bytes)]);
    const put = async (route, body, type = 'image/png') => {
      const response = await fetch(`${base}/api/admin/products/${tuner.id}/${route}`, { method: 'PUT', headers: { Authorization: `Bearer ${admin.token}`, 'Content-Type': type }, body });
      assert.equal(response.status, 200, route);
      return response.json();
    };
    const shown = async () => Buffer.from(await (await fetch(base + (await call('GET', '/api/catalog')).products.find((x) => x.id === tuner.id).image)).arrayBuffer());

    // L'aperçu automatique pose une image, puis une autre : la dernière l'emporte.
    assert.equal((await put('image', picture('auto-1'))).imageManual, false);
    await put('image', picture('auto-2'));
    assert.deepEqual(await shown(), picture('auto-2'));

    // Une image choisie à la main reste, quoi que l'aperçu automatique envoie ensuite.
    assert.equal((await put('image?manual=1', picture('la-mienne'))).imageManual, true);
    assert.equal((await put('image', picture('auto-3'))).imageManual, true);
    assert.deepEqual(await shown(), picture('la-mienne'));

    // Retirée, l'aperçu automatique reprend la main.
    const cleared = await call('DELETE', `/api/admin/products/${tuner.id}/image`, { token: admin.token });
    assert.equal(cleared.image, null);
    assert.equal(cleared.imageManual, false);
    await put('image', picture('auto-4'));
    assert.deepEqual(await shown(), picture('auto-4'));

    // La démo : posée, retirée (elle ne doit pas être refabriquée toute seule), puis remise à la demande.
    const demo = JSON.stringify({ format: 'onirique-demo-v1', controls: [], base: 'x' });
    assert.ok((await put('demo', demo, 'application/octet-stream')).demo);
    const removed = await call('DELETE', `/api/admin/products/${tuner.id}/demo`, { token: admin.token });
    assert.equal(removed.demo, null);
    assert.equal(removed.demoOff, true);
    assert.equal((await call('GET', '/api/catalog')).products.find((x) => x.id === tuner.id).demoOff, true);
    assert.equal((await put('demo', demo, 'application/octet-stream')).demoOff, false);

    // Un partenaire ne touche ni à l'image ni à la démo d'un plugin qui n'est pas le sien.
    await call('DELETE', `/api/admin/products/${tuner.id}/image`, { token: partner.token, expect: 404 });
    await call('DELETE', `/api/admin/products/${tuner.id}/demo`, { token: partner.token, expect: 404 });
  });

  await step('second partenaire (RELIC) : son propre périmètre, étanche avec celui d\'ABRASION', async () => {
    const relic = await account('relic');
    await call('PATCH', `/api/admin/users/${relic.id}`, { token: admin.token, body: { role: 'relic' } });
    assert.deepEqual(await call('GET', '/api/admin/products', { token: relic.token }), [], 'aucun plugin RELIC pour le moment');
    await call('PATCH', `/api/admin/products/${raw.id}`, { token: relic.token, body: { priceCents: 1 }, expect: 404 });
    const made = await call('POST', '/api/admin/products', { token: relic.token, body: { name: 'ONIRIQUE FLEUR', priceCents: 900 }, expect: 201 });
    assert.equal(made.creator, 'relic');
    assert.deepEqual((await call('GET', '/api/admin/products', { token: relic.token })).map((p) => p.name), ['ONIRIQUE FLEUR']);
    assert.ok(!(await call('GET', '/api/admin/products', { token: partner.token })).some((p) => p.name === 'ONIRIQUE FLEUR'));
    await call('PATCH', `/api/admin/products/${made.id}`, { token: partner.token, body: { priceCents: 1 }, expect: 404 });
    await call('PATCH', `/api/admin/products/${made.id}`, { token: admin.token, body: { creator: 'relic' } });
    await call('GET', '/api/admin/users', { token: relic.token, expect: 403 });
  });

  await step('paiements : un compte Stripe par créateur, clés chiffrées, chaque compte limité à ses plugins', async () => {
    const { saveStripeAccount, stripeAccount } = await import('../src/payments.js');
    // Qui peut régler quoi : les refus tombent avant tout appel à Stripe, et une clé mal formée aussi.
    const key = { secretKey: 'pas-une-cle' };
    await call('PUT', '/api/admin/payments/onirique', { token: admin.token, body: key, expect: 403 });
    await call('PUT', '/api/admin/payments/onirique', { token: partner.token, body: key, expect: 404 });
    await call('PUT', '/api/admin/payments/relic', { token: partner.token, body: key, expect: 404 });
    await call('PUT', '/api/admin/payments/inconnu', { token: founder.token, body: key, expect: 404 });
    await call('PUT', '/api/admin/payments/abrasion', { token: partner.token, body: key, expect: 400 });
    await call('PUT', '/api/admin/payments/onirique', { token: founder.token, body: key, expect: 400 });
    await call('PUT', '/api/admin/payments/open', { token: admin.token, body: { open: true }, expect: 403 });
    await call('PUT', '/api/admin/payments/open', { token: partner.token, body: { open: true }, expect: 403 });
    await call('PUT', '/api/admin/payments/open', { token: founder.token, body: { open: true } });

    // Un compte branché (ici sans passer par Stripe) : chiffré en base, et jamais renvoyé par le panel.
    saveStripeAccount('abrasion', { secretKey: 'sk_test_abrasion1234567890', webhookSecret: 'whsec_abrasion', name: 'Abrasion', test: true });
    const stored = get(`SELECT secret_key, webhook_secret FROM stripe_accounts WHERE creator = 'abrasion'`);
    assert.ok(!stored.secret_key.includes('sk_test') && !stored.webhook_secret.includes('whsec'), 'les secrets ne sont pas lisibles dans la base');
    assert.equal(stripeAccount('abrasion').key, 'sk_test_abrasion1234567890');
    const mine = await call('GET', '/api/admin/payments', { token: partner.token });
    assert.deepEqual(mine.accounts.map((a) => [a.creator, a.connected, a.test, a.editable]), [['abrasion', true, true, true]]);
    assert.ok(!JSON.stringify(mine).includes('sk_test'));
    const everyone = await call('GET', '/api/admin/payments', { token: admin.token });
    assert.deepEqual(everyone.accounts.map((a) => [a.creator, a.connected, a.editable]), [['onirique', false, false], ['abrasion', true, false], ['relic', false, false]]);

    // Le webhook du partenaire, signé avec son secret, accorde son plugin, pas celui d'un autre créateur.
    const client = await account('acheteur-stripe');
    const send = async (creator, secret, id, productId, expect = 200) => {
      const body = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id, mode: 'payment', payment_status: 'paid', amount_total: 2990,
        metadata: { user_id: String(client.id), kind: 'product', ref_id: String(productId) } } } });
      const t = Math.floor(Date.now() / 1000);
      const response = await fetch(`${base}/api/stripe/webhook/${creator}`, { method: 'POST', body,
        headers: { 'Stripe-Signature': `t=${t},v1=${crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}` } });
      assert.equal(response.status, expect, `webhook ${creator} → ${response.status}`);
    };
    const owned = async () => Object.keys((await call('GET', '/api/me', { token: client.token })).entitlements).map(Number);
    await send('abrasion', 'whsec_autre', 'cs_a1', raw.id, 400);
    await send('relic', 'whsec_abrasion', 'cs_a1', raw.id, 404);
    await send('abrasion', 'whsec_abrasion', 'cs_a2', tuner.id);
    assert.deepEqual(await owned(), [], 'un compte partenaire ne peut pas accorder le plugin d\'un autre créateur');
    await send('abrasion', 'whsec_abrasion', 'cs_a3', raw.id);
    assert.deepEqual(await owned(), [raw.id]);

    // Un abonnement à tout le catalogue couvre les plugins ONIRIQUE, pas ceux d'un créateur partenaire.
    const subscriber = await account('abonne-stripe');
    const planId = Number(run(`INSERT INTO plans (name, interval, price_cents) VALUES ('ALL ACCESS', 'month', 990)`).lastInsertRowid);
    await call('POST', '/api/checkout', { token: subscriber.token, body: { kind: 'plan', id: planId } });
    assert.deepEqual(Object.keys((await call('GET', '/api/me', { token: subscriber.token })).entitlements).map(Number), [tuner.id]);
    await call('POST', '/api/checkout', { token: client.token, body: { kind: 'pick', productIds: [raw.id] }, expect: 400 });

    // La vente s'ouvre toute seule dès qu'un compte est branché, tant qu'un fondateur ne l'a pas refermée.
    const { paymentsMode, sellers } = await import('../src/payments.js');
    const { config } = await import('../src/config.js');
    config.paymentsMode = 'off'; // comme en production, où rien n'est réglé dans le fichier .env
    run(`DELETE FROM settings WHERE key = 'payments_open'`);
    assert.equal(paymentsMode(), 'stripe');
    assert.deepEqual(sellers(['onirique', 'abrasion', 'relic']), [], 'un compte en clé d\'essai ne vend pas au public');
    saveStripeAccount('abrasion', { secretKey: 'sk_live_abrasion1234567890', webhookSecret: 'whsec_abrasion', name: 'Abrasion' });
    assert.deepEqual((await call('GET', '/api/catalog')).sellers, ['abrasion']);
    await call('PUT', '/api/admin/payments/open', { token: founder.token, body: { open: false } });
    assert.equal((await call('GET', '/api/catalog')).paymentsMode, 'off');
    run('DELETE FROM stripe_accounts');
    run(`DELETE FROM settings WHERE key = 'payments_open'`);
    assert.equal(paymentsMode(), 'off', 'sans compte branché, la vente reste fermée');
    config.paymentsMode = 'demo';
  });

  await step('droits des rôles : réglés par les fondateurs seulement, appliqués tout de suite', async () => {
    const member = await account('membre-droits', 'vip');
    const relic = await account('relic-droits', 'relic');
    const lambda = await account('client-droits');
    // Au départ : Mes sons et la page de liens et les Shorts YouTube pour les membres et les admins, rien pour un client ni un partenaire.
    const start = await call('GET', '/api/admin/rights', { token: founder.token });
    assert.deepEqual(start.rights.find((r) => r.id === 'sounds').roles, ['vip', 'admin']);
    // Beta-Testeur et Beta-Testeuse suivent le rôle ONIRIQUE, sans réglage à part.
    const { rolesWith, can } = await import('../src/auth.js');
    assert.ok(['beta', 'betaf'].every((r) => rolesWith('sounds').includes(r) && rolesWith('plugins').includes(r)));
    assert.equal(can({ role: 'betaf', id: 0 }, 'links'), true);
    assert.deepEqual((await call('GET', '/api/me', { token: member.token })).rights.sort(), ['cockpit', 'links', 'plugins', 'sounds', 'youtube']);
    assert.ok((await call('GET', '/api/me/sounds', { token: relic.token })).free); // CLOUD gratuit
    // Un admin ne règle pas les droits.
    await call('GET', '/api/admin/rights', { token: admin.token, expect: 403 });
    await call('PUT', '/api/admin/rights', { token: admin.token, body: { sounds: ['user'] }, expect: 403 });
    // Le fondateur ouvre Mes sons à Relic et ferme la page de liens aux membres ; un rôle inconnu est ignoré.
    await call('PUT', '/api/admin/rights', { token: founder.token, body: { sounds: ['vip', 'admin', 'relic', 'founder', 'pirate'], links: ['admin'] } });
    assert.equal((await call('GET', '/api/me/sounds', { token: relic.token })).free, null);
    await call('GET', '/api/me/links', { token: member.token, expect: 403 });
    assert.ok((await call('GET', '/api/me/sounds', { token: lambda.token })).free);
    assert.deepEqual((await call('GET', '/api/admin/rights', { token: founder.token })).rights.find((r) => r.id === 'sounds').roles, ['vip', 'admin', 'relic']);
    // Les fondateurs gardent tout, quoi qu'on coche.
    assert.ok((await call('GET', '/api/me', { token: founder.token })).rights.includes('links'));
    run(`DELETE FROM settings WHERE key = 'role_rights'`);
    await call('GET', '/api/me/links', { token: member.token });
    // Downloader : ouvert à tous (limité à un par minute sans le rôle ONIRIQUE) ; un lien qui n'est pas YouTube n'atteint jamais yt-dlp.
    await call('POST', '/api/downloader/youtube', { body: { url: 'https://evil.test/x' }, expect: 400 });
    await call('POST', '/api/downloader/youtube', { token: founder.token, body: { url: 'https://evil.test/watch?v=dQw4w9WgXcQ' }, expect: 400 });
    await call('POST', '/api/downloader/youtube', { token: founder.token, body: { url: 'https://youtube.com/watch?v=--exec=rm' }, expect: 400 });
    const { youtubeId, tiktokUrl, leadIn } = await import('../src/downloader.js');
    // Le début coupé : le blanc, et le bruit de fond stable qui précède la musique ; jamais un fondu d'entrée.
    {
      const rate = 44100;
      let seed = 1;
      const hiss = (level) => { seed = (seed * 1103515245 + 12345) % 2147483648; return level * (seed / 1073741824 - 1); };
      const stereo = (seconds, sample) => {
        const out = new Float32Array(Math.round(seconds * rate) * 2);
        for (let i = 0; i < out.length / 2; i++) out[2 * i] = out[2 * i + 1] = sample(i / rate);
        return Buffer.from(out.buffer);
      };
      const kick = (t, at) => (t >= at ? 0.8 * Math.sin(2 * Math.PI * 55 * (t - at)) : 0);
      const near = (got, want) => assert.ok(Math.abs(got - want) <= 3, `${got} au lieu de ${want}`);
      near(leadIn(stereo(2, (t) => kick(t, 0.1)), 2, rate), 0.1 * rate + 1); // blanc numérique (le sinus part de 0)
      near(leadIn(stereo(3, (t) => (t < 0.5 ? hiss(0.002) : 0) + kick(t, 0.5)), 2, rate), 0.5 * rate + 1); // souffle puis kick
      near(leadIn(stereo(3, (t) => hiss(0.002) + kick(t, 0.5)), 2, rate), 0.5 * rate); // souffle sous toute la musique
      assert.ok(leadIn(stereo(3, (t) => Math.min(1, t) * 0.5 * Math.sin(2 * Math.PI * 220 * t)), 2, rate) < 0.01 * rate); // fondu gardé
      assert.ok(leadIn(stereo(3, (t) => (t < 1 ? hiss(0.02) : 0) + kick(t, 1)), 2, rate) < 5); // bruit trop fort : c'est du son
      assert.equal(leadIn(stereo(1, () => 0), 2, rate), 0);
    }
    // TikTok : l'adresse est rebâtie à partir des seules parties vérifiées.
    assert.equal(tiktokUrl('https://www.tiktok.com/@scout2015/video/6718335390845095173?lang=fr'), 'https://www.tiktok.com/@scout2015/video/6718335390845095173');
    assert.equal(tiktokUrl('https://vm.tiktok.com/ZMeNmpa9w/'), 'https://vm.tiktok.com/ZMeNmpa9w/');
    assert.equal(tiktokUrl('https://www.tiktok.com/@a/video/1;rm'), '');
    assert.equal(tiktokUrl('https://evil.test/@a/video/123456'), '');
    assert.equal(youtubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3'), 'dQw4w9WgXcQ');
    assert.equal(youtubeId('https://youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.equal(youtubeId('https://music.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.equal(youtubeId('ftp://youtu.be/dQw4w9WgXcQ'), '');
  });

  await step('plugin réservé aux fondateurs : invisible et intouchable pour tous les autres', async () => {
    await call('POST', '/api/admin/products', { token: admin.token, body: { name: 'ONIRIQUE SECRET', foundersOnly: true }, expect: 403 });
    const secret = await call('POST', '/api/admin/products', { token: founder.token, body: { name: 'ONIRIQUE SECRET', priceCents: 1000, foundersOnly: true }, expect: 201 });
    assert.equal(secret.foundersOnly, true);
    const version = await upload(founder.token, secret.id, '1.0.0');
    run(`UPDATE users SET role = 'vip' WHERE id = ?`, vip.id);
    run(`INSERT OR REPLACE INTO subscriptions (user_id, plan_id, status, current_period_end, updated_at) SELECT ?, id, 'active', ?, ? FROM plans LIMIT 1`,
      user.id, Date.now() + 86400_000, Date.now());

    const ids = async (token) => (await call('GET', '/api/catalog', { token })).products.map((p) => p.id);
    assert.ok(!(await ids()).includes(secret.id));
    for (const who of [admin, vip, user, partner]) {
      assert.ok(!(await ids(who.token)).includes(secret.id));
      await call('GET', `/api/download/${version.id}`, { token: who.token, expect: 404 });
      await call('POST', '/api/licenses/trial', { token: who.token, body: { productId: secret.id, machineId: machineFor(who.id) }, expect: 404 });
      await call('POST', '/api/licenses/activate', { token: who.token, body: { productId: secret.id, machineId: machine, machineName: 'PC' }, expect: 403 });
      assert.ok(!(await call('GET', '/api/me', { token: who.token })).entitlements?.[secret.id]);
    }
    assert.ok(!(await call('GET', '/api/admin/products', { token: admin.token })).some((p) => p.id === secret.id));
    await call('PATCH', `/api/admin/products/${secret.id}`, { token: admin.token, body: { name: 'VU' }, expect: 404 });
    await call('POST', '/api/admin/licenses', { token: admin.token, body: { productId: secret.id }, expect: 404 });
    const all = await call('POST', '/api/admin/licenses', { token: founder.token, body: { productId: 'all' }, expect: 201 });
    assert.ok(!get('SELECT 1 FROM licenses WHERE product_id = ? AND key IN (' + all.map(() => '?').join(',') + ')', secret.id, ...all.map((l) => l.key ?? l)));

    // Le fondateur, lui, le voit, le télécharge et l'active ; le décocher le rend à tout le monde.
    assert.ok((await ids(founder.token)).includes(secret.id));
    assert.deepEqual(await call('GET', `/api/download/${version.id}`, { token: founder.token }), binary);
    run('UPDATE users SET self_licenses = 1 WHERE id = ?', founder.id); // ses licences, comme pour tout plugin
    await call('POST', '/api/licenses/activate', { token: founder.token, body: { productId: secret.id, machineId: machine, machineName: 'PC' } });
    assert.ok((await call('GET', '/api/admin/products', { token: founder.token })).some((p) => p.id === secret.id && p.foundersOnly));
    await call('PATCH', `/api/admin/products/${secret.id}`, { token: founder.token, body: { foundersOnly: false } });
    assert.ok((await ids()).includes(secret.id));
    await call('GET', `/api/download/${version.id}`, { token: admin.token });
  });

  await step('plugin réservé aux beta-testeurs : seuls beta, betaf et les fondateurs le voient', async () => {
    await call('POST', '/api/admin/products', { token: admin.token, body: { name: 'ONIRIQUE BETA', betaOnly: true }, expect: 403 });
    const test = await call('POST', '/api/admin/products', { token: founder.token, body: { name: 'ONIRIQUE BETA', priceCents: 1000, betaOnly: true }, expect: 201 });
    assert.equal(test.betaOnly, true);
    const version = await upload(founder.token, test.id, '1.0.0');
    const ids = async (token) => (await call('GET', '/api/catalog', { token })).products.map((p) => p.id);
    assert.ok(!(await ids()).includes(test.id));
    for (const who of [admin, vip, user, partner]) {
      assert.ok(!(await ids(who.token)).includes(test.id));
      await call('GET', `/api/download/${version.id}`, { token: who.token, expect: 404 });
    }
    await call('PATCH', `/api/admin/products/${test.id}`, { token: admin.token, body: { name: 'VU' }, expect: 404 });
    for (const role of ['beta', 'betaf']) {
      run('UPDATE users SET role = ? WHERE id = ?', role, vip.id);
      assert.ok((await ids(vip.token)).includes(test.id));
      assert.deepEqual(await call('GET', `/api/download/${version.id}`, { token: vip.token }), binary);
      assert.ok((await call('GET', '/api/me', { token: vip.token })).entitlements?.[test.id]); // droits ONIRIQUE : le plugin offert
    }
    run(`UPDATE users SET role = 'vip' WHERE id = ?`, vip.id);
    assert.ok((await ids(founder.token)).includes(test.id));
    await call('PATCH', `/api/admin/products/${test.id}`, { token: founder.token, body: { betaOnly: false } });
    assert.ok((await ids()).includes(test.id));
  });

  await step('plugin réservé aux ONIRIQUE : vip, beta, betaf et les fondateurs le voient, pas les autres', async () => {
    await call('POST', '/api/admin/products', { token: admin.token, body: { name: 'ONIRIQUE RÉSERVÉ', oniriqueOnly: true }, expect: 403 });
    const test = await call('POST', '/api/admin/products', { token: founder.token, body: { name: 'ONIRIQUE RÉSERVÉ', priceCents: 1000, oniriqueOnly: true }, expect: 201 });
    assert.equal(test.oniriqueOnly, true);
    const version = await upload(founder.token, test.id, '1.0.0');
    const ids = async (token) => (await call('GET', '/api/catalog', { token })).products.map((p) => p.id);
    assert.ok(!(await ids()).includes(test.id));
    for (const who of [admin, user, partner]) {
      assert.ok(!(await ids(who.token)).includes(test.id));
      await call('GET', `/api/download/${version.id}`, { token: who.token, expect: 404 });
    }
    for (const role of ['vip', 'beta', 'betaf']) {
      run('UPDATE users SET role = ? WHERE id = ?', role, vip.id);
      assert.ok((await ids(vip.token)).includes(test.id));
      assert.deepEqual(await call('GET', `/api/download/${version.id}`, { token: vip.token }), binary);
      assert.ok((await call('GET', '/api/me', { token: vip.token })).entitlements?.[test.id]);
    }
    run(`UPDATE users SET role = 'vip' WHERE id = ?`, vip.id);
    assert.ok((await ids(founder.token)).includes(test.id));
    // catégorie « Privé » : sur le plugin réservé, et dans la liste seulement pour qui en voit un
    const seen = await call('GET', '/api/catalog', { token: vip.token });
    assert.ok(seen.products.find((p) => p.id === test.id).categories.includes('prive'));
    assert.ok(seen.categories.some((c) => c.id === 'prive' && c.label === 'Privé'));
    assert.ok(!(await call('GET', '/api/catalog', { token: user.token })).categories.some((c) => c.id === 'prive'));
    await call('PATCH', `/api/admin/products/${test.id}`, { token: admin.token, body: { oniriqueOnly: false }, expect: 404 });
    await call('PATCH', `/api/admin/products/${test.id}`, { token: founder.token, body: { oniriqueOnly: false } });
    assert.ok((await ids()).includes(test.id));
  });

  await step('en production, l\'équipe sans double authentification n\'ouvre pas le panel admin', async () => {
    process.env.NODE_ENV = 'production';
    try {
      const refus = await call('GET', '/api/admin/products', { token: founder.token, expect: 403 });
      assert.match(refus.error, /double authentification est obligatoire/);
      await call('GET', '/api/admin/sounds', { token: founder.token, expect: 403 }); // monté hors du routeur admin
      await call('GET', '/api/me/sounds/store/payouts', { token: founder.token, expect: 403 });
      await call('GET', '/api/me', { token: founder.token }); // le reste du compte reste ouvert, pour activer l'A2F
      run('UPDATE users SET totp_secret = ? WHERE id = ?', 'JBSWY3DPEHPK3PXP', founder.id);
      await call('GET', '/api/admin/products', { token: founder.token });
    } finally {
      delete process.env.NODE_ENV;
      run('UPDATE users SET totp_secret = NULL WHERE id = ?', founder.id);
    }
  });

  console.log(`\n${passed} étapes réussies.`);
} finally {
  server.close();
  db.close();
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* Windows garde parfois la base ouverte un instant */ }
}
