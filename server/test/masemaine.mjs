// « Monter ma semaine », la page « Ma semaine » et « Trier mes vidéos », sur une base jetable : node test/masemaine.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-semaine-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test' });
// Une corbeille déjà là au démarrage (cut-library/corbeille) : le serveur démarre et la garde.
fs.mkdirSync(path.join(dataDir, 'cut-library', 'corbeille'), { recursive: true });
fs.writeFileSync(path.join(dataDir, 'cut-library', 'corbeille', 'deja'), 'x');
const { createApp } = await import('../src/app.js');
const { run, get, all, setSetting } = await import('../src/db.js');
const { outbox } = await import('../src/mail.js');
const P = await import('../src/pilote.js');
const { activeSongs, startGeneration, finishGeneration } = await import('../src/selection.js');
const { songKey } = await import('../src/cockpitsongs.js');

setSetting('sounds_disk_max', 1);
const server = createApp().listen(0);
assert.ok(fs.existsSync(path.join(dataDir, 'cut-library', 'corbeille', 'deja')), 'la corbeille survit au démarrage');
const base = `http://127.0.0.1:${server.address().port}`, TZ = '?tz=Europe/Paris';
const call = async (token, method, url, body) => {
  const r = await fetch(base + '/api' + url, { method, body: body && JSON.stringify(body), headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) } });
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
const step = async (name, fn) => { await fn(); console.log('  ok  ' + name); };
const stamp = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}`;
const sung = (at, text) => `[${stamp(at)}] ` + text.split(' ').map((w, i) => `<${stamp(at + i * .3)}>${w}`).join(' ');
for (const d of ['sounds', 'cut-library']) fs.mkdirSync(path.join(dataDir, d), { recursive: true });

/** Un artiste avec ses morceaux ; synced : ceux qui ont un son calé dans le CLOUD et des phrases. */
function artist(u, songs, synced) {
  const project = run("INSERT INTO sound_projects (user_id, title, kind, created_at) VALUES (?, 'EP', '', ?)", u, Date.now()).lastInsertRowid;
  for (const [key, title] of songs) {
    run('INSERT INTO cockpit_songs (user_id, key, title, released, last_day) VALUES (?, ?, ?, ?, ?)', u, key, title, '2026-01-10', '2026-01-10');
    if (!synced.includes(key)) continue;
    const lines = [0, 1, 2, 3, 4, 5].map((i) => `${['la', 'ma', 'ta', 'sa', 'une', 'cette'][i]} ${key} me parle encore ce soir numéro ${i}`);
    const track = Number(run('INSERT INTO sound_tracks (project_id, title, lyrics, created_at) VALUES (?, ?, ?, ?)', project, title, lines.map((t, i) => sung(1 + i * 5, t)).join('\n'), Date.now()).lastInsertRowid);
    const stored = `${u}-${key}.mp3`; fs.writeFileSync(path.join(dataDir, 'sounds', stored), 'x');
    const v = Number(run("INSERT INTO sound_versions (track_id, filename, stored_as, mime, size, created_at) VALUES (?, ?, ?, 'audio/mpeg', 1, ?)", track, stored, stored, Date.now()).lastInsertRowid);
    run('UPDATE sound_tracks SET current_id = ? WHERE id = ?', v, track);
    for (const [i, t] of lines.entries()) run('INSERT INTO cockpit_phrases (user_id, title, text, created_at, at, score, note) VALUES (?, ?, ?, ?, ?, ?, ?)', u, title, t, Date.now(), 1 + i * 5, 60 + i, 6);
  }
}
// L'atelier sans ffmpeg : chaque besoin devient une vidéo « générée par le Cockpit », comme le ferait make().
const made = [];
const build = async (userId, need, when) => {
  const ph = get('SELECT * FROM cockpit_phrases WHERE id = ?', need.phraseId), song = songKey(ph.title), stored = 'v' + (made.length + 1);
  fs.writeFileSync(path.join(dataDir, 'cut-library', stored), 'x');
  const g = startGeneration(userId, { song, phraseId: need.phraseId, format: need.format });
  const id = Number(run("INSERT INTO cut_videos (user_id, name, stored_as, size, duration, caption, phrase_id, format, scheduled_day, account, made, detail, origin, song, generation_id, tiktok_at, created_at) VALUES (?, ?, ?, 1000, 15, 'légende #rap', ?, ?, ?, ?, 1, '{}', 'cockpit', ?, ?, ?, ?)",
    userId, ph.title + ' - ' + stored, stored, need.phraseId, need.format, need.day, need.account, song, g, when + 3600_000, when).lastInsertRowid);
  finishGeneration(g, { videoId: id });
  made.push({ userId, song, day: need.day });
  return id;
};
const runAtelier = async () => { for (let k = 0; k < 60 && (await P.workshop(Date.now(), build)); k++); };

try {
  const a = await account('aya', 'vip'), b = await account('bilal', 'vip'), c = await account('cyra', 'vip'), simple = await account('simple');
  const SONGS = [['lune', 'LUNE'], ['soleil', 'SOLEIL'], ['nuit', 'NUIT'], ['pluie', 'PLUIE']];
  artist(a.id, SONGS, ['lune', 'soleil', 'nuit', 'pluie']); artist(b.id, SONGS, ['lune', 'soleil']); artist(c.id, SONGS, []);
  for (const x of [a, b, c]) await call(x.token, 'GET', '/cockpit/pilot' + TZ); // le Cockpit ouvert : l'atelier travaille pour eux

  await step('accès : tout membre du Cockpit, pas seulement les fondateurs', async () => {
    assert.equal((await call(simple.token, 'POST', '/cockpit/semaine/monter' + TZ)).status, 403);
    assert.equal((await call(a.token, 'GET', '/cockpit/semaine' + TZ)).status, 200);
  });

  await step('scénario 1 : trois morceaux synchronisés, sept jours, rien que ces morceaux', async () => {
    await call(a.token, 'PUT', '/cockpit/rotation' + TZ, { songs: [{ song: 'lune', priority: 'haute' }, { song: 'soleil' }, { song: 'nuit', priority: 'basse' }], mode: 'priorite', on: true });
    const before = (await call(a.token, 'GET', '/cockpit/semaine' + TZ)).data;
    assert.equal(before.program, null, 'pas encore montée');
    const m = (await call(a.token, 'POST', '/cockpit/semaine/monter' + TZ)).data;
    assert.equal(m.days.length, 7); assert.equal(m.program.version, 1); assert.ok(m.mounting);
    assert.ok(m.counts.toPublish >= 7, 'au moins une vidéo par jour');
    assert.ok(m.counts.progress < 100, 'pas 100 % tant que rien n’est monté');
    assert.ok(!m.steps.find((s) => s.key === 'generation').done);
    await runAtelier();
    const v = (await call(a.token, 'GET', '/cockpit/semaine' + TZ)).data, mine = made.filter((x) => x.userId === a.id);
    assert.ok(mine.length >= 7);
    assert.ok(mine.every((x) => ['lune', 'soleil', 'nuit'].includes(x.song)), 'jamais PLUIE, hors rotation');
    // Après 22 h 30, l'atelier ne monte plus rien pour le jour même (needsOf, pilote.js) : six jours dans ce cas.
    const late = (await import('../src/cut.js')).localNow(Date.now(), 'Europe/Paris').minutes > 22 * 60 + 30;
    assert.ok(new Set(mine.map((x) => x.day)).size === (late ? 6 : 7), 'les sept jours');
    assert.equal(v.counts.preparing, 0); assert.equal(v.counts.generated, v.counts.toPublish); assert.equal(v.counts.progress, 100);
    assert.ok(v.days.slice(late ? 1 : 0).every((d) => d.items.length >= 1 && d.items.every((i) => i.url && i.caption)), 'chaque jour a ses cartes vidéo');
    assert.ok(v.actions.some((x) => x.key.startsWith('publier:')) && v.actions.every((x) => x.status === 'a-faire' && x.why && x.priority));
    assert.ok(v.summary.includes('LUNE') && v.songs.every((s) => s.statusText === 'Synchronisé'));
    const lune = mine.filter((x) => x.song === 'lune').length, nuit = mine.filter((x) => x.song === 'nuit').length;
    assert.ok(lune >= nuit, `priorité haute avant basse (${lune} contre ${nuit})`);
  });

  await step('des vidéos montées puis jamais publiées ne bloquent pas la semaine suivante', async () => {
    const kept = all('SELECT id, scheduled_day FROM cut_videos WHERE user_id = ? AND scheduled_day IS NOT NULL', a.id);
    assert.ok(kept.length >= 7);
    run("UPDATE cut_videos SET scheduled_day = date(scheduled_day, '-14 days') WHERE user_id = ? AND scheduled_day IS NOT NULL", a.id);
    const v = (await call(a.token, 'GET', '/cockpit/semaine' + TZ)).data;
    assert.ok(v.counts.toPublish >= 7, `la semaine reste à monter (${v.counts.toPublish} prévues)`);
    assert.ok(v.counts.preparing >= 6 && v.counts.generated === 0, 'les vidéos en retard ne comptent pas comme montées');
    assert.ok(P.needsOf(a.id).length >= 1, 'l’atelier a du travail');
    for (const x of kept) run('UPDATE cut_videos SET scheduled_day = ? WHERE id = ?', x.scheduled_day, x.id);
  });

  await step('scénario 2 : deux synchronisés et un non synchronisé', async () => {
    const r = await call(b.token, 'PUT', '/cockpit/rotation' + TZ, { songs: [{ song: 'lune', priority: 'haute' }, { song: 'soleil' }, { song: 'nuit', priority: 'basse' }], mode: 'priorite', on: true });
    assert.equal(r.data.songs.length, 3, 'tous dans la rotation');
    assert.equal(r.data.songs.find((s) => s.key === 'nuit').status, 'non-synchronise');
    const m = (await call(b.token, 'POST', '/cockpit/semaine/monter' + TZ)).data;
    assert.equal(m.songs.find((s) => s.key === 'nuit').eligible, false);
    assert.ok(m.actions.some((x) => x.key === 'sync:nuit'), 'action de synchronisation');
    await runAtelier();
    const mine = made.filter((x) => x.userId === b.id);
    assert.ok(mine.length >= 7 && mine.every((x) => x.song !== 'nuit'), 'aucun TikTok pour NUIT');
    assert.ok(mine.some((x) => x.song === 'lune') && mine.some((x) => x.song === 'soleil'), 'les deux autres continuent');
    const v = (await call(b.token, 'GET', '/cockpit/semaine' + TZ)).data;
    assert.equal(v.songs.find((s) => s.key === 'nuit').generated, 0);
  });

  await step('scénario 3 : aucun morceau synchronisé, aucune génération', async () => {
    await call(c.token, 'PUT', '/cockpit/rotation' + TZ, { songs: [{ song: 'lune' }, { song: 'soleil' }], on: true });
    const m = (await call(c.token, 'POST', '/cockpit/semaine/monter' + TZ)).data;
    assert.equal(m.mounting, false);
    assert.equal(get('SELECT status FROM cockpit_programs WHERE user_id = ?', c.id).status, 'en-attente');
    assert.ok(m.actions.filter((x) => x.key.startsWith('sync:')).length === 2);
    assert.ok(/synchronisé/.test(m.summary));
    await runAtelier();
    assert.equal(made.filter((x) => x.userId === c.id).length, 0);
    assert.equal(m.counts.generated, 0);
  });

  await step('scénario 4 : deuxième clic, pas de doublon, vidéo validée gardée', async () => {
    const before = all('SELECT id FROM cut_videos WHERE user_id = ?', a.id).length;
    const target = get("SELECT id FROM cut_videos WHERE user_id = ? AND made = 1 ORDER BY scheduled_day DESC LIMIT 1", a.id).id;
    assert.ok((await call(a.token, 'POST', `/cockpit/semaine/videos/${target}/valider`, {})).data.validated);
    assert.equal((await call(a.token, 'POST', `/cockpit/pilot/${target}/replace`)).status, 409, 'validée : pas remplacée');
    const m = (await call(a.token, 'POST', '/cockpit/semaine/monter' + TZ)).data;
    await runAtelier();
    assert.equal(m.program.version, 2); assert.equal(all('SELECT id FROM cockpit_programs WHERE user_id = ?', a.id).length, 1, 'un seul programme');
    assert.equal(all('SELECT id FROM cut_videos WHERE user_id = ?', a.id).length, before, 'aucune vidéo en double');
    assert.ok(get('SELECT 1 FROM cut_videos WHERE id = ?', target));
    assert.ok(m.program.history.some((h) => h.reason === 'actualisation'));
    // Une action marquée faite le reste.
    const key = m.actions[0].key;
    await call(a.token, 'POST', '/cockpit/semaine/actions/' + encodeURIComponent(key) + TZ, { status: 'fait' });
    assert.equal((await call(a.token, 'GET', '/cockpit/semaine' + TZ)).data.actions.find((x) => x.key === key).status, 'fait');
    assert.equal((await call(a.token, 'POST', '/cockpit/semaine/actions/x' + TZ, { status: 'peut-etre' })).status, 400);
    // « Tout revoir » : les vidéos non publiées partent et sont remontées ; la validée reste.
    const old = all('SELECT id FROM cut_videos WHERE user_id = ? AND made = 1 AND id != ?', a.id, target).map((v) => v.id);
    const r = (await call(a.token, 'POST', '/cockpit/semaine/regenerer' + TZ)).data;
    assert.equal(r.removed, old.length);
    assert.ok(old.length && old.every((id) => !get('SELECT 1 FROM cut_videos WHERE id = ?', id)), 'les anciennes sont supprimées');
    assert.ok(get('SELECT 1 FROM cut_videos WHERE id = ?', target), 'la validée reste');
    await runAtelier();
    assert.equal(all('SELECT id FROM cut_videos WHERE user_id = ?', a.id).length, before, 'toutes remontées, sans doublon');
    assert.ok(r.program.history.some((h) => h.reason === 'tout revoir'));
  });

  await step('points : une vidéo générée ne compte pas comme un montage de l’artiste', async () => {
    const week = (await call(a.token, 'GET', '/cockpit' + TZ)).data.week;
    assert.equal(week.produced, 0, 'atelier seul : 0 produite');
    run("INSERT INTO cut_videos (user_id, name, stored_as, size, created_at) VALUES (?, 'mon montage', 'main1', 10, ?)", a.id, Date.now());
    assert.equal((await call(a.token, 'GET', '/cockpit' + TZ)).data.week.produced, 1);
  });

  await step('scénario 6 : la rotation change, le futur se recalcule, le passé ne bouge pas', async () => {
    const posted = get("SELECT * FROM cut_videos WHERE user_id = ? AND made = 1 AND song = 'nuit' LIMIT 1", a.id);
    assert.equal((await call(a.token, 'POST', `/cockpit/pilot/${posted.id}/posted`)).status, 201);
    const post = get('SELECT * FROM cockpit_posts WHERE cut_video_id = ?', posted.id);
    await call(a.token, 'PUT', '/cockpit/rotation' + TZ, { songs: [{ song: 'lune' }, { song: 'soleil' }] });
    const p = get('SELECT * FROM cockpit_programs WHERE user_id = ?', a.id);
    assert.equal(p.version, 4); // 1 création, 2 actualisation, 3 « Tout revoir », 4 la rotation
    assert.ok(get("SELECT 1 FROM cockpit_program_versions WHERE program_id = ? AND reason = 'rotation modifiée'", p.id));
    assert.ok(P.needsOf(a.id).every((n) => ['lune', 'soleil'].includes(songKey(get('SELECT title FROM cockpit_phrases WHERE id = ?', n.phraseId).title))), 'plus de besoin pour NUIT');
    assert.deepEqual(get('SELECT * FROM cockpit_posts WHERE id = ?', post.id), post, 'la publication ne change pas');
  });

  await step('scénario 5 : « Trier mes vidéos » supprime les générations, rien d’autre, et se restaure', async () => {
    const manual = Number(run("INSERT INTO cut_videos (user_id, name, stored_as, size, created_at) VALUES (?, 'importée', 'imp1', 10, ?)", a.id, Date.now()).lastInsertRowid);
    const src = get("SELECT id FROM cut_videos WHERE user_id = ? AND origin = 'cockpit' AND made = 1 LIMIT 1", a.id).id;
    const retouche = Number(run("INSERT INTO cut_videos (user_id, name, stored_as, size, origin, edited_from, created_at) VALUES (?, 'retouche', 'ret1', 10, 'cockpit', ?, ?)", a.id, src, Date.now()).lastInsertRowid);
    for (const f of ['imp1', 'ret1']) fs.writeFileSync(path.join(dataDir, 'cut-library', f), 'x');
    const gen = all("SELECT COUNT(*) AS n FROM cut_videos WHERE user_id = ? AND origin = 'cockpit' AND edited_from IS NULL", a.id)[0].n, posts = all('SELECT * FROM cockpit_posts WHERE user_id = ?', a.id);
    const sounds = fs.readdirSync(path.join(dataDir, 'sounds')).length, phrases = all('SELECT COUNT(*) AS n FROM cockpit_phrases WHERE user_id = ?', a.id)[0].n;
    const t = (await call(a.token, 'GET', '/cut/library/cockpit/tri')).data;
    assert.equal(t.count, gen); assert.equal(t.published, 1); assert.equal(t.unpublished, gen - 1); assert.equal(t.songs, 3); assert.equal(t.bytes, gen * 1000); assert.equal(t.kept, 1);
    assert.equal((await call(b.token, 'GET', '/cut/library/cockpit/tri')).data.count, made.filter((x) => x.userId === b.id).length, 'chacun les siennes');
    const del = (await call(a.token, 'POST', '/cut/library/cockpit/supprimer', { before: t.at })).data;
    assert.equal(del.count, gen);
    assert.equal(all("SELECT COUNT(*) AS n FROM cut_videos WHERE user_id = ? AND origin = 'cockpit' AND edited_from IS NULL", a.id)[0].n, 0);
    assert.ok(get('SELECT 1 FROM cut_videos WHERE id = ?', manual) && get('SELECT 1 FROM cut_videos WHERE id = ?', retouche), 'import et retouche gardés');
    assert.deepEqual(all('SELECT * FROM cockpit_posts WHERE user_id = ?', a.id), posts, 'publications et statistiques intactes');
    assert.equal(fs.readdirSync(path.join(dataDir, 'sounds')).length, sounds); assert.equal(all('SELECT COUNT(*) AS n FROM cockpit_phrases WHERE user_id = ?', a.id)[0].n, phrases);
    assert.ok(get("SELECT COUNT(*) AS n FROM cockpit_generations WHERE user_id = ? AND status = 'supprimee'", a.id).n >= gen - 1, 'les générations restent, marquées supprimées');
    assert.ok(made.filter((x) => x.userId === b.id).length === all("SELECT id FROM cut_videos WHERE user_id = ? AND origin = 'cockpit'", b.id).length, 'rien chez Bilal');
    assert.equal((await call(a.token, 'POST', '/cut/library/cockpit/supprimer', { before: Date.now() + 60_000 })).status, 400, 'jamais les générations à venir');
    const back = (await call(a.token, 'POST', '/cut/library/corbeille/restaurer')).data;
    assert.equal(back.restored, gen);
    assert.equal(all("SELECT COUNT(*) AS n FROM cut_videos WHERE user_id = ? AND origin = 'cockpit' AND edited_from IS NULL", a.id)[0].n, gen, 'restaurées');
    assert.ok(fs.existsSync(path.join(dataDir, 'cut-library', get("SELECT stored_as FROM cut_videos WHERE user_id = ? AND made = 1 LIMIT 1", a.id).stored_as)));
  });
  console.log('Ma semaine : tout va bien.');
} finally {
  server.close();
}
process.exit(0);
