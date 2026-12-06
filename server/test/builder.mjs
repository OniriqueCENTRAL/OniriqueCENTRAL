// ONIRIQUE BUILDER réservé aux fondateurs, sur une base jetable : node test/builder.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-builder-'));
// CUT_AGENT_URL : une IA injoignable, pour ne jamais réveiller celle du VPS pendant les essais.
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', CUT_AGENT_URL: 'http://127.0.0.1:9',
  SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test', PUBLIC_URL: 'https://site.test' });

const { createApp } = await import('../src/app.js');
const { run, get } = await import('../src/db.js');
const { outbox } = await import('../src/mail.js');

const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;

async function call(method, route, { token, body, expect = 200 } = {}) {
  const response = await fetch(base + route, {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = response.headers.get('content-type')?.includes('json') ? await response.json() : {};
  assert.equal(response.status, expect, `${method} ${route} → ${response.status} ${JSON.stringify(data)}`);
  return data;
}
let passed = 0;
async function step(name, fn) { await fn(); passed++; console.log(`  ok  ${name}`); }
async function account(name) {
  const email = `${name}@test.local`;
  const { token } = await call('POST', '/api/auth/register', { body: { email, password: 'motdepasse1', name }, expect: 201 });
  const link = outbox.filter((m) => m.to === email).at(-1).text.match(/\?verify=([\w-]+)/)[1];
  await call('POST', '/api/auth/verify', { body: { token: link } });
  return { token, id: get('SELECT id FROM users WHERE email = ?', email).id };
}

const sample = (n = 1) => ({ name: 'MON SATURATEUR', data: { face: { w: 640, h: 360 }, controls: Array.from({ length: n }, (_, i) => ({ id: `c${i}`, kind: 'knob' })), modules: [{ id: 'm1', engine: 'vision' }] } });

try {
  const anne = await account('anne'), paul = await account('paul'), bob = await account('bob'), vera = await account('vera'), tess = await account('tess');
  run("UPDATE users SET role = 'founder' WHERE id IN (?, ?)", anne.id, paul.id);
  run("UPDATE users SET role = 'admin' WHERE id = ?", bob.id);
  run("UPDATE users SET role = 'vip' WHERE id = ?", vera.id);
  run("UPDATE users SET role = 'betaf' WHERE id = ?", tess.id);

  await step('sans compte 401, hors ONIRIQUE, beta-testeurs et fondateurs (même admin) 403 ; ONIRIQUE et beta-testeurs entrent', async () => {
    await call('GET', '/api/builder/designs', { expect: 401 });
    await call('GET', '/api/builder/designs', { token: bob.token, expect: 403 });
    await call('POST', '/api/builder/designs', { token: bob.token, body: sample(), expect: 403 });
    await call('GET', '/api/builder/designs', { token: vera.token, expect: 200 });
    await call('POST', '/api/builder/designs', { token: tess.token, body: sample(), expect: 201 });
  });

  let id;
  await step('un fondateur crée, relit et modifie sa création ; les bornes sont tenues', async () => {
    await call('POST', '/api/builder/designs', { token: anne.token, body: { ...sample(), name: '  ' }, expect: 400 });
    await call('POST', '/api/builder/designs', { token: anne.token, body: sample(65), expect: 400 });
    await call('POST', '/api/builder/designs', { token: anne.token, body: { name: 'X', data: { controls: [], modules: [], big: 'a'.repeat(200_001) } }, expect: 413 });
    id = (await call('POST', '/api/builder/designs', { token: anne.token, body: sample(), expect: 201 })).id;
    const d = await call('GET', `/api/builder/designs/${id}`, { token: anne.token });
    assert.equal(d.name, 'MON SATURATEUR');
    assert.equal(d.data.modules[0].engine, 'vision');
    await call('PUT', `/api/builder/designs/${id}`, { token: anne.token, body: sample(3) });
    assert.equal((await call('GET', '/api/builder/designs', { token: anne.token })).designs.length, 1);
  });

  await step('un autre fondateur ne voit ni ne touche la création d’anne', async () => {
    assert.equal((await call('GET', '/api/builder/designs', { token: paul.token })).designs.length, 0);
    await call('GET', `/api/builder/designs/${id}`, { token: paul.token, expect: 404 });
    await call('PUT', `/api/builder/designs/${id}`, { token: paul.token, body: sample(), expect: 404 });
    await call('POST', `/api/builder/designs/${id}/push`, { token: paul.token, expect: 404 });
    await call('DELETE', `/api/builder/designs/${id}`, { token: paul.token, expect: 404 });
  });

  await step('envoyer dans sa Centrale fige une version ; la Centrale ne liste que les siennes', async () => {
    assert.equal((await call('GET', '/api/builder/centrale', { token: anne.token })).plugins.length, 0);
    const p = await call('POST', `/api/builder/designs/${id}/push`, { token: anne.token });
    assert.equal(p.version, 1);
    await call('POST', `/api/builder/designs/${id}/push`, { token: anne.token, expect: 400 }); // rien de neuf
    await call('PUT', `/api/builder/designs/${id}`, { token: anne.token, body: sample(5) });
    const c = await call('GET', '/api/builder/centrale', { token: anne.token });
    assert.equal(c.plugins[0].data.controls.length, 3, 'la Centrale garde la version envoyée, pas le brouillon');
    assert.equal((await call('GET', '/api/builder/designs', { token: anne.token })).designs[0].changed, true);
    assert.equal((await call('POST', `/api/builder/designs/${id}/push`, { token: anne.token })).version, 2);
    assert.equal((await call('GET', '/api/builder/centrale', { token: paul.token })).plugins.length, 0);
  });

  await step('abonnement Builder à 15,99 €/mois : pas « gratuit », pris au mois il ouvre le Builder, échu il le ferme ; ni l’équipe admin ni un essai ne l’ouvrent', async () => {
    const product = get("SELECT * FROM products WHERE slug = 'onirique-builder'");
    assert.equal(product.onirique_only, 1);
    assert.equal(product.monthly_cents, 1599);
    // le catalogue public ne le montre pas (il passerait pour gratuit) mais annonce l'abonnement ; un fondateur le voit
    const pub = await call('GET', '/api/catalog');
    assert.ok(!pub.products.some((p) => p.slug === 'onirique-builder'));
    assert.deepEqual(pub.builder, { id: product.id, monthlyCents: 1599 });
    assert.ok((await call('GET', '/api/catalog', { token: anne.token })).products.some((p) => p.slug === 'onirique-builder'));
    await call('GET', '/api/builder/designs', { token: bob.token, expect: 403 });   // admin : ses licences d'équipe ne comptent pas
    await call('POST', '/api/checkout', { token: bob.token, body: { kind: 'product', id: product.id }, expect: 404 });   // réservé : pas de fiche à prendre
    const { createLicense } = await import('../src/licensing.js');
    const trial = createLicense({ productId: product.id, userId: bob.id, type: 'trial', expiresAt: Date.now() + 86400_000, source: 'test' });
    await call('GET', '/api/builder/designs', { token: bob.token, expect: 403 });
    run('DELETE FROM licenses WHERE id = ?', trial.id);
    const sub = await call('POST', '/api/checkout', { token: bob.token, body: { kind: 'monthly', id: product.id } });
    assert.equal(sub.granted, true);
    await call('GET', '/api/builder/designs', { token: bob.token });
    await call('GET', '/api/builder/centrale', { token: bob.token });
    assert.ok((await call('GET', '/api/catalog', { token: bob.token })).products.some((p) => p.slug === 'onirique-builder'), 'l’abonné le voit dans sa Centrale');
    // la Centrale lit son droit dans /api/me (Installer, Activer), puis active le plugin sur la machine
    assert.equal((await call('GET', '/api/me', { token: bob.token })).entitlements[product.id]?.via, 'license');
    await call('POST', '/api/licenses/activate', { token: bob.token, body: { productId: product.id, machineId: 'b'.repeat(32), machineName: 'PC de bob' } });
    run("UPDATE licenses SET expires_at = ? WHERE user_id = ? AND product_id = ?", Date.now() - 1000, bob.id, product.id);
    await call('GET', '/api/builder/centrale', { token: bob.token, expect: 403 });
    assert.ok(!(await call('GET', '/api/catalog', { token: bob.token })).products.some((p) => p.slug === 'onirique-builder'));
    assert.ok(!(await call('GET', '/api/me', { token: bob.token })).entitlements[product.id], 'échu : la Centrale retire sa licence');
  });

  await step('IA : demande vide refusée ; une demande devient un job à soi, qui finit par une erreur claire sans IA', async () => {
    await call('POST', '/api/builder/ai', { token: anne.token, body: { prompt: '  ' }, expect: 400 });
    const { id } = await call('POST', '/api/builder/ai', { token: anne.token, body: { prompt: 'une saturation verte façon pédale', current: { type: 'sat' } }, expect: 202 });
    await call('GET', `/api/builder/ai/${id}`, { token: paul.token, expect: 404 });
    await call('POST', '/api/builder/ai', { token: bob.token, body: { prompt: 'x' }, expect: 403 });
    let r;
    for (let i = 0; i < 100; i++) { r = await call('GET', `/api/builder/ai/${id}`, { token: anne.token }); if (r.status !== 'wait') break; await new Promise((ok) => setTimeout(ok, 100)); }
    assert.equal(r.status, 'error');
    assert.match(r.error, /IA/);
  });

  await step('plugin : « se connecter depuis le navigateur », validé sur le site, voit toutes ses créations ; refus, expiration, déconnexion', async () => {
    const plugin = async (method, token, expect) => {
      const r = await fetch(base + '/api/builder/plugin', { method, headers: token ? { 'X-Builder-Token': token } : {} });
      assert.equal(r.status, expect, `${method} plugin → ${r.status}`);
      return r.json();
    };
    const l = await call('POST', '/api/builder/link', { body: { machine: 'Studio de Anne' }, expect: 201 });
    assert.match(l.code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    assert.equal(l.url, `https://site.test/builder?connexion=${l.code}`);
    assert.equal((await call('POST', '/api/builder/link/poll', { body: { poll: l.poll } })).status, 'wait');
    await call('POST', '/api/builder/link/poll', { body: { poll: 'faux' }, expect: 404 });
    await call('GET', `/api/builder/link/${l.code}`, { expect: 401 });
    assert.equal((await call('GET', `/api/builder/link/${l.code.toLowerCase()}`, { token: anne.token })).machine, 'Studio de Anne');
    await call('POST', `/api/builder/link/${l.code}/approve`, { token: bob.token, expect: 403 });
    await call('POST', `/api/builder/link/${l.code}/approve`, { token: anne.token });
    await call('POST', `/api/builder/link/${l.code}/approve`, { token: anne.token, expect: 400 });
    const ok = await call('POST', '/api/builder/link/poll', { body: { poll: l.poll } });
    assert.equal(ok.status, 'ok'); assert.equal(ok.name, 'anne');
    await call('POST', '/api/builder/link/poll', { body: { poll: l.poll }, expect: 404 });   // une seule fois
    await plugin('GET', '', 401);
    await plugin('GET', 'faux', 401);
    const list = await plugin('GET', ok.token, 200);
    assert.equal(list.name, 'anne');
    assert.ok(list.plugins.some((p) => p.id === id && p.data.modules[0].engine === 'vision'));
    // refusé : le plugin l'apprend ; expiré : introuvable
    const r = await call('POST', '/api/builder/link', { body: {}, expect: 201 });
    await call('DELETE', `/api/builder/link/${r.code}`, { token: anne.token });
    await call('POST', '/api/builder/link/poll', { body: { poll: r.poll }, expect: 404 });
    const e = await call('POST', '/api/builder/link', { body: {}, expect: 201 });
    run('UPDATE builder_links SET expires_at = 1 WHERE code = ?', e.code);
    await call('GET', `/api/builder/link/${e.code}`, { token: anne.token, expect: 404 });
    // l'accès perdu ferme le plugin ; la déconnexion efface le jeton
    run("UPDATE users SET role = 'user' WHERE id = ?", anne.id);
    await plugin('GET', ok.token, 403);
    run("UPDATE users SET role = 'founder' WHERE id = ?", anne.id);
    await plugin('DELETE', ok.token, 200);
    await plugin('GET', ok.token, 401);
  });

  await step('supprimer', async () => {
    await call('DELETE', `/api/builder/designs/${id}`, { token: anne.token });
    assert.equal((await call('GET', '/api/builder/designs', { token: anne.token })).designs.length, 0);
  });

  console.log(`builder : ${passed} étapes ok`);
} finally {
  server.close();
}
