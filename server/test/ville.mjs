// SIMCICOUILLE, la ville partagée, sur une base jetable : node test/ville.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-ville-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '',
  SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test', PUBLIC_URL: 'https://site.test' });

const { createApp } = await import('../src/app.js');
const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;

async function call(method, route, { jeton, body, expect = 200, headers = {} } = {}) {
  const response = await fetch(base + route, {
    method, headers: { ...(jeton ? { 'X-Ville-Jeton': jeton } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  assert.equal(response.status, expect, `${method} ${route} → ${response.status} ${JSON.stringify(data)}`);
  return data;
}
let passed = 0;
async function step(name, fn) { await fn(); passed++; console.log(`  ok  ${name}`); }
const join = async (id, extra = {}) => (await call('POST', '/api/ville/code', { body: { id, name: `m${id}`, rank: 3, ...extra } }));
const login = async (id) => (await call('POST', '/api/ville/connexion', { body: { code: (await join(id)).code } })).jeton;

try {
  await step('API redémarrée : elle redemande tout l’état au bot', async () => {
    assert.equal((await call('POST', '/api/ville/direct', { body: { type: 'ping' } })).snapshot, true);
  });

  await step('le code n’est donné qu’au bot, pas à ce qui passe par nginx', async () => {
    await call('POST', '/api/ville/code', { body: { id: '123456789' }, headers: { 'X-Forwarded-For': '1.2.3.4' }, expect: 403 });
    await call('POST', '/api/ville/code', { body: { id: 'abc' }, expect: 400 });
  });

  let a, b;
  await step('/ville inscrit le membre près du centre, le code s’échange une seule fois', async () => {
    const { code, slot } = await join('111111', { color: '#ff5470', role: 'Admin' });
    assert.match(code, /^[A-Z2-9]{6}$/);
    assert.equal(Math.max(Math.abs(slot[0]), Math.abs(slot[1])), 1);
    a = (await call('POST', '/api/ville/connexion', { body: { code: code.toLowerCase() } })).jeton;
    await call('POST', '/api/ville/connexion', { body: { code }, expect: 400 });
    b = await login('222222');
    const ville = await call('GET', '/api/ville');
    assert.equal(ville.members.length, 2);
    assert.notDeepEqual(ville.slots['111111'], ville.slots['222222']);
    assert.equal(ville.members.find((m) => m.id === '111111').color, '#ff5470');
  });

  await step('chacun ne modifie que son quartier', async () => {
    await call('PUT', '/api/ville/quartier', { body: { layout: [] }, expect: 401 });
    await call('PUT', '/api/ville/quartier', { jeton: 'faux', body: { layout: [] }, expect: 401 });
    await call('PUT', '/api/ville/quartier', { jeton: a, body: { layout: 'x' }, expect: 400 });
    const { updated } = await call('PUT', '/api/ville/quartier', { jeton: a, body: { layout: [{ id: 'donut-shop', x: 3, z: 4, r: 1 }] } });
    const ville = await call('GET', '/api/ville');
    assert.deepEqual(ville.layouts['111111'], [{ id: 'donut-shop', x: 3, z: 4, r: 1 }]);
    assert.deepEqual(ville.layouts['222222'], []);
    assert.deepEqual(await call('GET', `/api/ville?depuis=${updated}`), { updated });
  });

  await step('déménager : case libre seulement, jamais le centre', async () => {
    const ville = await call('GET', '/api/ville');
    await call('PUT', '/api/ville/emplacement', { jeton: a, body: { slot: ville.slots['222222'] }, expect: 409 });
    await call('PUT', '/api/ville/emplacement', { jeton: a, body: { slot: [0, 0] }, expect: 400 });
    await call('PUT', '/api/ville/emplacement', { jeton: a, body: { slot: [3, 3] } });
    assert.deepEqual((await call('GET', '/api/ville')).slots['111111'], [3, 3]);
  });

  await step('parcelles : libres, voisines de son terrain, trois au plus, et chacun ne modifie que les siennes', async () => {
    const slot = (x, z, jeton = a, expect = 200) => call('POST', '/api/ville/parcelle', { jeton, body: { slot: [x, z] }, expect });
    await slot(3, 2, null, 401);
    await slot(1, 3, a, 409);                  // ne touche pas [3, 3]
    await slot(2, 2, a, 409);                  // en diagonale
    await slot(3, 4, a, 400);                  // hors de la ville
    assert.equal((await slot(3, 2)).n, 1);
    await slot(3, 2, a, 409);                  // déjà prise
    assert.equal((await slot(3, 1)).n, 2);     // touche la première parcelle
    const { updated } = await call('PUT', '/api/ville/quartier', { jeton: a, body: { parcelle: 2, layout: [{ t: 'achat' }, { t: 'tree', x: 1, z: 1 }] } });
    await call('PUT', '/api/ville/quartier', { jeton: b, body: { parcelle: 2, layout: [] }, expect: 404 });
    await call('PUT', '/api/ville/quartier', { jeton: a, body: { parcelle: '2 OR 1', layout: [] }, expect: 404 });
    const ville = await call('GET', '/api/ville');
    assert.equal(ville.updated, updated);
    assert.deepEqual(ville.parcelles.map((p) => [p.id, p.n, p.slot, p.layout.length]), [['111111', 1, [3, 2], 1], ['111111', 2, [3, 1], 2]]);
    assert.deepEqual(ville.layouts['111111'], [{ id: 'donut-shop', x: 3, z: 4, r: 1 }]); // le quartier, lui, n'a pas bougé
    await slot(3, 0);
    await slot(3, -1, a, 409);                 // trois au plus
    await call('PUT', '/api/ville/emplacement', { jeton: b, body: { slot: [3, 1] }, expect: 409 });
    await call('PUT', '/api/ville/emplacement', { jeton: a, body: { slot: [-3, -3] }, expect: 409 });
  });

  await step('se reconnecter rend l’ancien jeton inutile', async () => {
    await login('111111');
    await call('PUT', '/api/ville/quartier', { jeton: a, body: { layout: [] }, expect: 401 });
    await call('PUT', '/api/ville/quartier', { jeton: b, body: { layout: [] } });
  });

  await step('le propriétaire d’un salon à soi reçoit un quartier, même sans /ville', async () => {
    const before = (await call('GET', '/api/ville')).members.length;
    await call('POST', '/api/ville/direct', { body: { type: 'move', member: { id: '333333', name: 'Omyll' },
      channel: { id: '710000', name: '🎧 ・ Omyll', owner: '333333', position: 5 } } });
    const ville = await call('GET', '/api/ville');
    assert.equal(ville.members.length, before + 1);
    assert.equal(ville.members.find((m) => m.id === '333333').name, 'Omyll');
    assert.ok(ville.slots['333333']);
    await call('POST', '/api/ville/direct', { body: { type: 'move', member: { id: '333333' }, channel: null } });
  });

  await step('48 quartiers au plus', async () => {
    for (let i = 0; i < 34; i++) await join(String(300000 + i)); // 2 inscrits + 1 propriétaire de salon + 3 parcelles : 40 prises
    const jeton = await login('300000'), [x, z] = (await call('GET', '/api/ville')).slots['300000'];
    const codes = await Promise.all([[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => fetch(base + '/api/ville/parcelle', { method: 'POST',
      headers: { 'X-Ville-Jeton': jeton, 'Content-Type': 'application/json' }, body: JSON.stringify({ slot: [x + dx, z + dz] }) }).then((r) => r.status)));
    assert.ok(codes.every((c) => c !== 200), 'les huit dernières cases restent aux nouveaux membres');
    for (let i = 34; i < 42; i++) await join(String(300000 + i));
    await call('POST', '/api/ville/code', { body: { id: '999999' }, expect: 409 });
    await join('111111'); // un membre déjà là reçoit toujours son code
  });

  await step('avatar : seules les valeurs connues sont gardées, les autres joueurs le voient', async () => {
    const jeton = await login('222222');
    const { look } = await call('PUT', '/api/ville/look', { jeton, body: { look: { sex: 'f', hair: 'hair_buns', top: 'veste', skin: '#E0AC8A', style: 'punk', top_col: 'rouge', pirate: 1, beard: false } } });
    assert.deepEqual(look, { sex: 'f', hair: 'hair_buns', top: 'veste', style: 'punk', skin: '#e0ac8a', beard: false });
    assert.deepEqual((await call('GET', '/api/ville')).members.find((m) => m.id === '222222').look, look);
    const p = await call('PUT', '/api/ville/look', { jeton, body: { look: { perso: 'femme_pull', hair_col: '#B5895A' } } });
    assert.deepEqual(p.look, { perso: 'femme_pull', hair_col: '#b5895a' });
    assert.deepEqual((await call('PUT', '/api/ville/look', { jeton, body: { look: { perso: '../x' } } })).look, {});
    await call('PUT', '/api/ville/look', { body: { look: {} }, expect: 401 });
    await call('PUT', '/api/ville/look', { jeton, body: { look: [] }, expect: 400 });
  });

  await step('en direct : le bot envoie les salons vocaux, le jeu reçoit chaque déplacement', async () => {
    await call('POST', '/api/ville/direct', { body: { type: 'move' }, headers: { 'X-Forwarded-For': '1.2.3.4' }, expect: 403 });
    const room = { id: '700000', name: '🎧 ・ m111111', owner: '111111', position: 4 };
    await call('POST', '/api/ville/direct', { body: { type: 'snapshot', channels: [{ id: '600000', name: 'Général', position: 1 }],
      presence: [{ id: '111111', name: 'm111111', channel: room }] } });
    const stream = await fetch(`${base}/api/ville/direct`);
    assert.ok(stream.headers.get('content-type').startsWith('text/event-stream'));
    const reader = stream.body.getReader();
    let text = '';
    const until = async (needle) => { while (!text.includes(needle)) text += new TextDecoder().decode((await reader.read()).value); };
    await until('\n\n');
    const first = JSON.parse(text.match(/^event: snapshot\ndata: (.*)$/m)[1]);
    assert.deepEqual(first.presence, [{ id: '111111', name: 'm111111', avatar: null, channel: '700000' }]);
    assert.equal(first.channels.find((c) => c.id === '700000').owner, '111111');
    await call('POST', '/api/ville/direct', { body: { type: 'move', member: { id: '111111', name: 'm111111' }, channel: { id: '600000', name: 'Général' } } });
    await until('event: move');
    await until('}\n\n');
    const move = JSON.parse(text.match(/^event: move\ndata: (.*)$/m)[1]);
    assert.equal(move.from, '700000');
    assert.equal(move.to.id, '600000');
    await call('POST', '/api/ville/direct', { body: { type: 'move', member: { id: '111111' }, channel: null } });
    await call('POST', '/api/ville/direct', { body: { type: 'saut' }, expect: 400 });
    assert.equal((await call('POST', '/api/ville/direct', { body: { type: 'ping' } })).snapshot, false); // le bot a déjà tout envoyé
    await reader.cancel();
  });

  await step('salon à soi : seul le propriétaire laisse sortir de son quartier, et garde son salon', async () => {
    const owner = await login('111111'), guest = await login('222222');
    const room = { id: '700000', name: '🎧 ・ m111111', owner: '111111', position: 4 };
    await call('POST', '/api/ville/direct', { body: { type: 'move', member: { id: '111111' }, channel: room } });
    await call('POST', '/api/ville/direct', { body: { type: 'move', member: { id: '222222' }, channel: room } });
    await call('POST', '/api/ville/sortie', { body: { membre: '222222' }, expect: 401 });
    await call('POST', '/api/ville/sortie', { jeton: guest, body: { membre: '222222' }, expect: 403 });
    await call('POST', '/api/ville/sortie', { jeton: owner, body: { membre: '999999' }, expect: 404 });
    await call('POST', '/api/ville/sortie', { jeton: owner, body: { membre: '222222' } });
    const stream = await fetch(`${base}/api/ville/direct`);
    const reader = stream.body.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    assert.match(first, /"libres":\{"700000":\["222222"\]\}/);
    await reader.cancel();
    // quitter le salon remet à zéro
    await call('POST', '/api/ville/direct', { body: { type: 'move', member: { id: '222222' }, channel: null } });
    await call('POST', '/api/ville/direct', { body: { type: 'move', member: { id: '222222' }, channel: room } });
    const again = await fetch(`${base}/api/ville/direct`);
    const r2 = again.body.getReader();
    assert.match(new TextDecoder().decode((await r2.read()).value), /"libres":\{\}/);
    await r2.cancel();
    // garder son salon : le sien seulement, et le bot seul le demande
    assert.equal((await call('GET', '/api/ville/salon-garde/700000')).garde, false);
    await call('PUT', '/api/ville/salon-garde', { jeton: guest, body: { salon: '700000' }, expect: 403 });
    await call('PUT', '/api/ville/salon-garde', { jeton: owner, body: { salon: '700000' } });
    assert.equal((await call('GET', '/api/ville/salon-garde/700000')).garde, true);
    await call('GET', '/api/ville/salon-garde/700000', { headers: { 'X-Forwarded-For': '1.2.3.4' }, expect: 403 });
  });

  await step('position : chaque joueur connecté voit les autres se promener', async () => {
    const owner = await login('111111');
    await call('PUT', '/api/ville/position', { body: { p: [1, 2, 3] }, expect: 401 });
    await call('PUT', '/api/ville/position', { jeton: owner, body: { p: [1, 2] }, expect: 400 });
    await call('PUT', '/api/ville/position', { jeton: owner, body: { p: [1, 2, 1e9] }, expect: 400 });
    await call('PUT', '/api/ville/position', { jeton: owner, body: { p: [10.123, 20, -30], r: 1.5 } });
    const stream = await fetch(`${base}/api/ville/direct`);
    const reader = stream.body.getReader();
    assert.match(new TextDecoder().decode((await reader.read()).value), /"positions":\[\{"id":"111111","p":\[10.12,20,-30\],"r":1.5\}\]/);
    await reader.cancel();
    await call('PUT', '/api/ville/position', { jeton: owner, body: { p: null } });
    const again = await fetch(`${base}/api/ville/direct`);
    const r2 = again.body.getReader();
    assert.match(new TextDecoder().decode((await r2.read()).value), /"positions":\[\]/);
    await r2.cancel();
  });

  await step('le salon à soi ne retient que si son propriétaire a le jeu ouvert', async () => {
    const owner = await login('111111');
    const watch = await fetch(`${base}/api/ville/direct`);
    const rw = watch.body.getReader();
    let text = new TextDecoder().decode((await rw.read()).value);
    assert.match(text, /"enjeu":\[\]/);
    const play = await fetch(`${base}/api/ville/direct`, { headers: { 'X-Ville-Jeton': owner } });
    const rp = play.body.getReader();
    assert.match(new TextDecoder().decode((await rp.read()).value), /"enjeu":\["111111"\]/);
    while (!text.includes('event: enjeu')) text += new TextDecoder().decode((await rw.read()).value);
    assert.match(text, /event: enjeu\ndata: \{"id":"111111","on":true\}/);
    await rp.cancel();
    while (!text.includes('"on":false')) text += new TextDecoder().decode((await rw.read()).value);
    await rw.cancel();
  });

  await step('journal du jeu : erreurs regroupées, plantage gardé, lecture depuis le VPS seulement', async () => {
    const e = { kind: 'erreur', message: 'Invalid access to property "x"', detail: 'res://scripts/world/world.gd:12' };
    await call('POST', '/api/ville/journal', { body: { version: '0.1.12', system: 'Windows', entries: [e, { ...e, count: 3 }, { kind: 'bidon', message: 'x' }] } });
    await call('POST', '/api/ville/journal', { body: { version: '0.1.12', entries: [{ kind: 'plantage', message: 'partie précédente interrompue', detail: 'x'.repeat(40_000) }] } });
    await call('GET', '/api/ville/journal', { headers: { 'X-Forwarded-For': '1.2.3.4' }, expect: 403 });
    const { entries } = await call('GET', '/api/ville/journal');
    assert.equal(entries.length, 2);
    assert.equal(entries.find((x) => x.kind === 'erreur').count, 4);
    assert.equal(entries.find((x) => x.kind === 'plantage').detail.length, 16_000);
  });

  console.log(`ville : ${passed} vérifications réussies`);
} finally {
  server.close();
}
