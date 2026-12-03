// Les campagnes du Cockpit (moteur et agent), sur une base jetable et une fausse IA : node test/campaigns.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const asked = [];
let answer = { status: 200, content: JSON.stringify({ diagnostic: '**Tu montes**', semaine: ['Poste', 2], campagnes: { meta: 'Attends le pixel', faux: 'x' }, accroches: ['Écoute ça'], risques: [] }) };
const fake = http.createServer((req, res) => {
  let d = '';
  req.on('data', (x) => { d += x; });
  req.on('end', () => { asked.push(JSON.parse(d)); res.writeHead(answer.status, { 'content-type': 'application/json' }); res.end(JSON.stringify({ message: { content: answer.content } })); });
});
await new Promise((resolve) => fake.listen(0, resolve));
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-campaigns-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test',
  CUT_AGENT_URL: `http://127.0.0.1:${fake.address().port}` });

const { createApp } = await import('../src/app.js');
const { run, get } = await import('../src/db.js');
const { outbox } = await import('../src/mail.js');
const { campaignsOf, songOf, splitBudget, stageOf, proofOf, cleanAdvice, runCampaignAgent } = await import('../src/campaigns.js');
const DAY = 86_400_000, at = Date.now();
const today = new Date(at).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
const day = (k) => new Date(Date.parse(today + 'T12:00:00Z') + k * DAY).toISOString().slice(0, 10);

// ——— Les pièces ———
assert.equal(stageOf(null, null).index, -1);
assert.equal(stageOf(999, 90).key, 'fondations', 'les auditeurs mensuels passent avant la popularité');
assert.equal(stageOf(1000, null).key, 'traction');
assert.equal(stageOf(null, 30).key, 'acceleration');
assert.equal(stageOf(300_000, null).next, null);
assert.deepEqual(splitBudget(0, ['meta']), {});
assert.deepEqual(splitBudget(120, ['tiktok', 'meta']), { tiktok: 120 }, 'petit budget : un seul canal');
const big = splitBudget(1000, ['marquee', 'meta', 'tiktok', 'showcase', 'instagram']);
assert.equal(Object.keys(big).length, 5);
assert.ok(Object.values(big).reduce((s, x) => s + x, 0) <= 1000 && big.marquee > big.instagram);
const post = (views, format = '', extra = {}) => ({ network: 'tiktok', views, rate: null, format, caption: 'c' + views, postedAt: at - 5 * DAY, ...extra });
assert.equal(proofOf([post(9000), post(100)], 'tiktok', at).best, null, 'trop peu de vidéos mesurées');
const list = [post(9000, 'Réplique → drop'), post(3000, 'Phrase plein écran'), post(1000), post(900), post(800), post(700)];
assert.equal(proofOf(list, 'tiktok', at).best.score, 3000, 'une vidéo avec un film n’est jamais payée');
assert.equal(proofOf(list, 'tiktok', at).borrowed, 1);
// Un compte spam a sa propre médiane : il ne fait ni monter ni baisser celle du principal.
const spam = [...Array(6).fill(100), 400].map((v) => ({ ...post(v), account: 'spam' }));
assert.equal(proofOf([...list, ...spam], 'tiktok', at).base, proofOf(list, 'tiktok', at).base);
assert.equal(proofOf(spam, 'tiktok', at).best.times, 4);
assert.equal(proofOf(list.map((p) => ({ ...p, postedAt: at - DAY })), 'tiktok', at).measured, 0, 'moins de 48 h : pas finie');
assert.deepEqual(cleanAdvice(null).semaine, []);
const two = list.map((p, i) => ({ ...p, song: i < 2 ? 'dead' : 'mgl' }));
assert.equal(proofOf(two, 'tiktok', at, 'dead').best.score, 3000); assert.equal(proofOf(two, 'tiktok', at, 'mgl').best, null, 'la médiane est celle de tous les sons');

const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const call = async (token, method, url, body) => {
  const r = await fetch(base + '/api' + url, { method, body: body && JSON.stringify(body), headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) } });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
async function account(name, role) {
  const email = `${name}@test.local`;
  const { token } = await (await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'motdepasse1', name }) })).json();
  const link = outbox.filter((m) => m.to === email).at(-1).text.match(/\?verify=([\w-]+)/)[1];
  await fetch(base + '/api/auth/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: link }) });
  if (role) run('UPDATE users SET role = ? WHERE email = ?', role, email);
  return { token, id: get('SELECT id FROM users WHERE email = ?', email).id };
}
const reco = (c, id) => c.recos.find((r) => r.id === id);

try {
  const simple = await account('simple'), me = await account('euhz', 'founder'), other = await account('autre', 'vip');
  const idle = async () => { while (campaignsOf(me.id).running) await new Promise((r) => setTimeout(r, 20)); };
  const song = async (key = 'dead') => (await call(me.token, 'GET', '/cockpit/campaigns/' + encodeURIComponent(key) + '?tz=Europe/Paris')).data;
  assert.equal((await call(simple.token, 'GET', '/cockpit/campaigns')).status, 403);
  assert.equal((await call(simple.token, 'POST', '/cockpit/campaigns/dead/agent')).status, 403);

  // Rien de connu : aucun son, aucun stade.
  let l = (await call(me.token, 'GET', '/cockpit/campaigns?tz=Europe/Paris')).data;
  assert.equal(l.stage.index, -1); assert.deepEqual(l.songs, []);
  assert.equal((await call(me.token, 'GET', '/cockpit/campaigns/dead')).status, 404);
  assert.equal((await call(me.token, 'PUT', '/cockpit/campaigns', { budget: -5 })).status, 400);
  assert.equal((await call(me.token, 'PUT', '/cockpit/campaigns', { streams28: 'beaucoup' })).status, 400);

  // Deux sons : MGL (catalogue, ancien) et DEAD (sorti il y a 4 jours, une vidéo forte).
  run('INSERT INTO cockpit_audience (user_id, day, spotify, instagram) VALUES (?, ?, 20000, 900), (?, ?, 24000, 1000)', me.id, day(-20), me.id, day(0));
  run('INSERT INTO cockpit_songs (user_id, key, title, released, album, last_day) VALUES (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?)', me.id, 'dead', 'DEAD', day(-4), 'ENMA', day(-4), me.id, 'mgl', 'MGL', day(-200), 'ATARI', day(-200));
  for (const [k, v] of [9000, 1000, 900, 800, 700, 600].entries()) {
    run("INSERT INTO cockpit_posts (user_id, network, format, caption, posted_at, views, created_at) VALUES (?, 'tiktok', 'Phrase plein écran', ?, ?, ?, ?)", me.id, k < 4 ? 'v' + k + ' #dead' : 'v' + k, at - (5 + k) * DAY, v, at);
  }
  l = (await call(me.token, 'GET', '/cockpit/campaigns?tz=Europe/Paris')).data;
  assert.deepEqual(l.songs.map((x) => x.key), ['dead', 'mgl'], 'le plus prometteur d’abord');
  assert.equal(l.songs[0].videos, 4); assert.equal(l.songs[0].score, 65); assert.equal(l.songs[1].videos, 0);
  assert.equal(l.untied.length, 2, 'deux vidéos sans son');
  // Rattacher à la main ; un son inconnu est refusé ; les autres champs ne bougent pas.
  assert.equal((await call(me.token, 'PATCH', '/cockpit/posts/' + l.untied[0].id, { song: 'inconnu' })).status, 404);
  assert.equal((await call(me.token, 'PATCH', '/cockpit/posts/' + l.untied[0].id, { song: 'mgl' })).data.views, 700);
  assert.equal((await call(me.token, 'PATCH', '/cockpit/posts/' + l.untied[1].id, { song: '-' })).status, 200);
  assert.equal(campaignsOf(me.id, 'Europe/Paris').songs[1].videos, 1);

  // Hors campagne, rien ne se lance et l'agent refuse ; l'artiste les met en campagne.
  await call(me.token, 'PUT', '/cockpit/campaigns?tz=Europe/Paris', { budget: 600, market: 'France', streams28: 12000, active28: 6200, smartlink: true });
  let c = await song();
  assert.equal(c.campaign, 'off'); assert.ok(c.recos.every((r) => r.verdict !== 'lancer'));
  assert.equal((await call(me.token, 'POST', '/cockpit/campaigns/dead/agent')).status, 400, 'pas d’agent hors campagne');
  await call(me.token, 'PUT', '/cockpit/campaigns', { budget: null, market: null, streams28: null, active28: null, smartlink: false });
  for (const k of ['dead', 'mgl']) assert.equal((await call(me.token, 'PUT', '/cockpit/morceaux/' + k, { status: 'active' })).status, 200);
  c = await song();
  assert.ok(c.recos.length === 5 && c.recos.every((r) => r.steps.length && r.stop));
  assert.equal(reco(c, 'marquee').verdict, 'preparer', 'chiffres Spotify pas notés');
  await call(me.token, 'PUT', '/cockpit/campaigns?tz=Europe/Paris', { budget: 600, market: 'France', streams28: 12000, active28: 6200, smartlink: true });
  c = await song();
  assert.equal(c.stage.key, 'acceleration'); assert.equal(c.audience.instagram.delta, 100);
  assert.equal(c.recos[0].id, 'marquee'); assert.equal(c.recos[0].verdict, 'lancer'); assert.equal(c.recos[0].deadline, day(17)); assert.equal(c.recos[0].title, 'ENMA');
  assert.ok(c.recos[0].budget >= 100); assert.equal(reco(c, 'meta').verdict, 'lancer'); assert.equal(reco(c, 'tiktok').video.score, 9000);
  assert.equal(c.recos.filter((r) => r.budget != null).length, 3, '600 € : trois campagnes à la fois');
  assert.equal(reco(c, 'showcase').verdict, 'preparer'); assert.ok(reco(c, 'showcase').missing.some((m) => /nourrie/.test(m)));
  assert.equal(reco(c, 'instagram').verdict, 'attendre', 'Instagram pas relié');
  assert.ok(c.spend.used <= 600); assert.equal(c.top[0].views, 9000);
  // L'autre son : ancien, sans vidéo forte ; rien à lancer.
  c = await song('mgl');
  assert.ok(c.recos.every((r) => r.verdict !== 'lancer' && r.missing.length)); assert.equal(reco(c, 'marquee').verdict, 'attendre');
  // Il monte sur Deezer : Showcase se lance.
  run('INSERT INTO cockpit_song_days (user_id, day, key, rank) VALUES (?, ?, ?, ?), (?, ?, ?, ?)', me.id, day(-25), 'mgl', 200000, me.id, day(0), 'mgl', 260000);
  c = await song('mgl');
  assert.equal(c.rankPct, 30); assert.equal(reco(c, 'showcase').verdict, 'lancer');

  // Auditeurs actifs sous 5 000 : pas de Marquee, Showcase reste possible. Sans pixel : Meta se prépare.
  await call(me.token, 'PUT', '/cockpit/campaigns', { budget: 600, streams28: 12000, active28: 4000, smartlink: false });
  c = await song();
  assert.equal(reco(c, 'marquee').verdict, 'attendre'); assert.ok(reco(c, 'marquee').missing.some((m) => /1.000 auditeurs actifs/.test(m)));
  assert.equal(reco(c, 'showcase').verdict, 'lancer'); assert.equal(reco(c, 'meta').verdict, 'preparer');
  // 21 jours passés : la fenêtre est fermée ; chiffres de plus d'un mois : on le dit.
  c = songOf(me.id, 'dead', 'Europe/Paris', at + 40 * DAY);
  assert.equal(reco(c, 'marquee').verdict, 'attendre'); assert.equal(c.signals.at(-1).ok, false);
  // Au stade Fondations, le budget est plafonné.
  run('UPDATE cockpit_audience SET spotify = 300 WHERE user_id = ?', me.id);
  c = songOf(me.id, 'dead', 'Europe/Paris');
  assert.equal(c.spend.cap, 50); assert.ok(c.spend.used <= 50);

  // L'agent, pour un son : le résultat du moteur lui est donné, sa réponse est nettoyée ; une panne garde le dernier conseil.
  assert.equal((await call(me.token, 'POST', '/cockpit/campaigns/inconnu/agent')).status, 404);
  assert.equal((await call(me.token, 'POST', '/cockpit/campaigns/dead/agent')).status, 202);
  if (campaignsOf(me.id).running) assert.equal((await call(me.token, 'POST', '/cockpit/campaigns/mgl/agent')).status, 409, 'un son à la fois');
  await idle();
  c = await song();
  assert.equal(c.agent.status, 'ok'); assert.equal(c.agent.diagnostic, 'Tu montes'); assert.deepEqual(c.agent.semaine, ['Poste']); assert.deepEqual(c.agent.campagnes, { meta: 'Attends le pixel' });
  assert.equal((await song('mgl')).agent.status, 'jamais', 'chaque son a son conseil');
  assert.match(asked[0].messages[1].content, /"titre":"DEAD"/); assert.match(asked[0].messages[1].content, /"autres_sons":\[\{"titre":"MGL"/);
  answer = { status: 404, content: '' };
  await runCampaignAgent(me.id, 'dead');
  c = await song();
  assert.equal(c.agent.status, 'sans-ia'); assert.equal(c.agent.diagnostic, 'Tu montes'); assert.equal(c.agent.running, false);
  for (const status of [202, 202, 202, 202, 202, 429]) { assert.equal((await call(me.token, 'POST', '/cockpit/campaigns/mgl/agent')).status, status, 'six demandes par jour'); await idle(); }
  assert.deepEqual((await call(other.token, 'GET', '/cockpit/campaigns')).data.songs, [], 'les sons restent à chacun');
  console.log('Campagnes du Cockpit : tout va bien.');
} finally {
  server.close(); fake.close();
}
