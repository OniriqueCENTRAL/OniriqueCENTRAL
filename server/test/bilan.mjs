// Le bilan de la semaine, ce qu'il transmet à l'atelier, et le pitch éditorial d'un morceau, sur une base jetable : node test/bilan.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-bilan-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test' });
const { createApp } = await import('../src/app.js');
const { run, get, all, setSetting } = await import('../src/db.js');
const { outbox } = await import('../src/mail.js');
const P = await import('../src/pilote.js');
const { activeSongs, startGeneration, finishGeneration } = await import('../src/selection.js');
const { songKey } = await import('../src/cockpitsongs.js');

setSetting('sounds_disk_max', 1);
const server = createApp().listen(0), base = `http://127.0.0.1:${server.address().port}`, TZ = '?tz=Europe/Paris';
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


const B = await import('../src/bilan.js');
const PI = await import('../src/pitch.js');
const { rulesFor, applyRules, noteRuleUses } = await import('../src/conseilsmorceau.js');
const DAY = 86_400_000;
const dayOf = (ms) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
/** Une publication TikTok prouvée (sa phrase et sa vidéo), avec ses gènes de montage et ses chiffres (views null : pas encore relevés). */
function post(u, { phrase, videoId = null, at, views, pace = '2', format = 'Clip + paroles', likes = null, saves = null }) {
  return Number(run(`INSERT INTO cockpit_posts (user_id, network, cut_video_id, phrase_id, format, url, posted_at, views, saves, likes, comments, shares, caption, stats_at, genes, created_at)
    VALUES (?, 'tiktok', ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, '#rap', ?, ?, ?)`, u, videoId, phrase, format, 'https://www.tiktok.com/@moi/video/' + Math.floor(Math.random() * 1e12), at, views, saves, likes, views == null ? null : at + 3 * DAY, JSON.stringify({ pace, length: '16' }), at).lastInsertRowid);
}
const waitJob = async (token, id) => { for (let k = 0; k < 50; k++) { const r = await call(token, 'GET', '/cockpit/pitch/' + id + TZ); if (!r.data.job) return r.data; await new Promise((x) => setTimeout(x, 40)); } throw new Error('tâche jamais finie'); };

try {
  const a = await account('aya', 'vip'), b = await account('bilal', 'vip'), simple = await account('simple');
  const SONGS = [['lune', 'LUNE'], ['soleil', 'SOLEIL']];
  artist(a.id, SONGS, ['lune', 'soleil']); artist(b.id, SONGS, ['lune']);
  await call(a.token, 'GET', '/cockpit/pilot' + TZ);
  const now = Date.now(), today = dayOf(now), ph = (u, title) => all('SELECT id FROM cockpit_phrases WHERE user_id = ? AND title = ? ORDER BY id', u, title).map((x) => x.id);
  const luneP = ph(a.id, 'LUNE'), soleilP = ph(a.id, 'SOLEIL');

  await step('accès : tout membre du Cockpit, jamais les autres', async () => {
    assert.equal((await call(simple.token, 'GET', '/cockpit/bilan' + TZ)).status, 403);
    assert.equal((await call(simple.token, 'GET', '/cockpit/pitch/cloud' + TZ)).status, 403);
  });

  // L'historique : 24 vidéos de LUNE sur 70 jours ; le rythme serré (pace 1) fait nettement mieux que le lent (pace 4).
  for (let i = 0; i < 24; i++) post(a.id, { phrase: luneP[i % luneP.length], at: now - (70 - i * 2.5) * DAY, views: i % 2 ? 4000 + i * 10 : 600 + i * 5, pace: i % 2 ? '1' : '4', likes: 50, saves: 10 });
  // La semaine passée (programme clos) : 1. monter, 2. publier plusieurs vidéos, une sans chiffres, 3. des générations jamais publiées.
  await call(a.token, 'PUT', '/cockpit/rotation' + TZ, { songs: [{ song: 'lune' }, { song: 'soleil' }], on: true });
  await call(a.token, 'POST', '/cockpit/semaine/monter' + TZ);
  const start = dayOf(now - 7 * DAY), end = dayOf(now - DAY);
  run('UPDATE cockpit_programs SET start = ?, end_day = ? WHERE user_id = ?', start, end, a.id);
  const vids = [];
  for (let i = 0; i < 6; i++) {
    const song = i < 4 ? 'lune' : 'soleil', phrase = (i < 4 ? luneP : soleilP)[i % 4], when = now - (6.5 - i) * DAY;
    const g = startGeneration(a.id, { song, phraseId: phrase, format: 'Clip + paroles' }, when);
    const v = Number(run("INSERT INTO cut_videos (user_id, name, stored_as, size, duration, phrase_id, format, made, detail, origin, song, generation_id, created_at) VALUES (?, ?, ?, 1, 15, ?, 'Clip + paroles', 1, ?, 'cockpit', ?, ?, ?)",
      a.id, 'v' + i, 'b' + i, phrase, JSON.stringify({ genes: { pace: '4' } }), song, g, when).lastInsertRowid);
    finishGeneration(g, { videoId: v });
    vids.push({ v, g, phrase, when, song });
  }
  for (const [i, x] of vids.entries()) if (i < 4) post(a.id, { phrase: x.phrase, videoId: x.v, at: x.when + 3600_000, views: i === 3 ? null : [5200, 700, 3900][i], pace: i === 1 ? '4' : '1', likes: i === 3 ? null : 80, saves: i === 3 ? null : 12 });

  let review;
  await step('bilan : créé à la clôture, publiées et générées jamais confondues, statistiques manquantes signalées', async () => {
    const r = await call(a.token, 'GET', '/cockpit/bilan' + TZ);
    assert.equal(r.status, 200); review = r.data.review;
    assert.ok(review && review.closed, 'bilan de la semaine close');
    assert.equal(review.start, start); assert.equal(review.end, end);
    assert.equal(review.counts.published, 4, 'quatre publiées');
    assert.ok(review.counts.generated >= 6, 'générées : toutes, publiées ou non');
    assert.equal(review.counts.unpublished, review.counts.generated - review.counts.generatedPublished);
    assert.ok(review.videos.every((v) => v.postedAt), 'une vidéo non publiée n’entre pas dans le détail');
    const noStats = review.videos.find((v) => v.views == null);
    assert.ok(noStats && noStats.score == null && /pas encore/.test(noStats.basis), 'sans chiffres : pas de note inventée');
    assert.ok(review.best && review.best.views === 5200, 'meilleure vidéo');
    assert.ok(review.worst && review.worst.views === 700, 'la moins bonne');
    assert.notEqual(review.best.id, noStats.id);
    assert.ok(review.answers.length >= 9 && review.answers.every((x) => typeof x.n === 'number'));
    assert.ok(review.unavailable.some((t) => /ne regarde pas l’image/.test(t)), 'ce qui n’est pas analysé est dit');
    assert.ok(review.written.good.length && review.written.next.length && review.written.learned.length);
  });

  let reco;
  await step('niveaux de confiance : les recommandations d’un morceau viennent de ses seules vidéos, avec leur nombre', async () => {
    const lune = review.songs.find((s) => s.key === 'lune'), soleil = review.songs.find((s) => s.key === 'soleil');
    reco = lune.recos.find((x) => x.param === 'pace' && x.paramValue === '1' && ['renforcer', 'conserver'].includes(x.action));
    assert.ok(reco, 'rythme serré à garder pour LUNE');
    assert.match(reco.basis, /\d+ vidéos/); assert.ok(['fiable', 'probable'].includes(reco.level));
    assert.ok(!soleil || soleil.recos.every((x) => x.song === 'soleil'), 'SOLEIL : rien de LUNE');
    assert.ok(!soleil || !soleil.recos.some((x) => x.param === 'pace'), 'SOLEIL n’a pas de vidéos mesurées : aucune recette');
  });

  await step('appliquer une recommandation (assisté) : une règle du morceau, ancienne valeur, motif, bilan d’origine', async () => {
    const r = await call(a.token, 'POST', `/cockpit/bilan/${review.id}/recos/${encodeURIComponent(reco.id)}` + TZ, { do: 'appliquer' });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const rule = get('SELECT * FROM cockpit_song_rules WHERE id = ?', r.data.ruleId);
    assert.equal(rule.song, 'lune'); assert.equal(rule.source, 'bilan'); assert.equal(rule.review_id, review.id);
    assert.equal(rule.old_value, '4', 'ancienne valeur : celle de la dernière génération'); assert.equal(rule.value, '1');
    assert.ok(rule.basis && rule.text);
    assert.equal(rulesFor(a.id, 'soleil').length, 0, 'jamais transmis à un autre morceau');
    const again = await call(a.token, 'POST', `/cockpit/bilan/${review.id}/recos/${encodeURIComponent(reco.id)}` + TZ, { do: 'appliquer' });
    assert.equal(again.data.ruleId, r.data.ruleId, 'pas de doublon');
  });

  await step('nouvelle génération : le réglage appris arrive vraiment dans les choix transmis au montage', async () => {
    const rules = rulesFor(a.id, 'lune'), genes = { pace: '4', length: '16' };
    applyRules(rules.filter((x) => ['pace'].includes(x.param)), { genes, format: 'Clip + paroles' });
    assert.equal(genes.pace, '1', 'l’atelier règle le rythme appris');
    const g = startGeneration(a.id, { song: 'lune', phraseId: luneP[0], format: 'Clip + paroles' });
    const kept = noteRuleUses(rules, { genes, format: 'Clip + paroles', phraseOk: {} }, g);
    assert.ok(kept.some((k) => k.param === 'pace'));
    const v = (await call(a.token, 'GET', '/cockpit/bilan' + TZ)).data.review;
    assert.ok(v.rules.some((x) => x.generations.includes(g)), 'générations concernées notées sur la règle du bilan');
    assert.equal(v.songs.find((s) => s.key === 'lune').recos.find((x) => x.id === reco.id).status, 'appliquee');
  });

  await step('modes : automatique n’applique que le fiable ; désactivé arrête les règles du bilan', async () => {
    assert.equal((await call(a.token, 'PUT', '/cockpit/bilan/mode' + TZ, { mode: 'auto' })).status, 200);
    const v = (await call(a.token, 'GET', '/cockpit/bilan' + TZ)).data.review;
    for (const x of v.songs.flatMap((s) => s.recos)) if (x.status === 'appliquee' && x.id !== reco.id) assert.ok(x.reliable && x.applicable, 'seulement le fiable part seul');
    await call(a.token, 'PUT', '/cockpit/bilan/mode' + TZ, { mode: 'off' });
    assert.equal(all("SELECT COUNT(*) AS n FROM cockpit_song_rules WHERE user_id = ? AND source = 'bilan' AND status = 'active'", a.id)[0].n, 0);
    assert.equal((await call(a.token, 'POST', `/cockpit/bilan/${review.id}/recos/${encodeURIComponent(reco.id)}` + TZ, { do: 'appliquer' })).status, 409);
    await call(a.token, 'PUT', '/cockpit/bilan/mode' + TZ, { mode: 'assiste' });
  });

  await step('progression semaine après semaine (4 et 8) et bilan ouvert à la main', async () => {
    const p8 = (await call(a.token, 'GET', '/cockpit/bilan/progression' + TZ)).data.weeks, p4 = (await call(a.token, 'GET', '/cockpit/bilan/progression' + TZ + '&semaines=4')).data.weeks;
    assert.equal(p8.length, 8); assert.equal(p4.length, 4);
    assert.ok(p8.some((w) => w.published > 0) && p8.every((w) => 'medianLift' in w && 'tests' in w));
    const o = await call(b.token, 'POST', '/cockpit/bilan/ouvrir' + TZ);
    assert.equal(o.status, 201);
    const v = (await call(b.token, 'GET', '/cockpit/bilan' + TZ + '&id=' + o.data.id)).data.review;
    assert.equal(v.counts.published, 0); assert.ok(v.written.provisional, 'rien de publié : provisoire, rien d’inventé');
    assert.equal((await call(b.token, 'GET', '/cockpit/bilan' + TZ + '&id=' + review.id)).data.review, null, 'isolé par artiste');
  });

  await step('« Monter ma semaine » relit les derniers bilans', async () => {
    const w = (await call(a.token, 'POST', '/cockpit/semaine/monter' + TZ)).data;
    assert.equal(w.steps[0].key, 'bilans'); assert.match(w.steps[0].detail, new RegExp(start));
  });

  // ——— Le pitch ———
  const track = get("SELECT t.id FROM sound_tracks t JOIN sound_projects p ON p.id = t.project_id WHERE p.user_id = ? AND t.title = 'LUNE'", a.id).id;
  run('UPDATE sound_tracks SET credits = ?, bpm = 92 WHERE id = ?', JSON.stringify({ beat: 'Kosei' }), track);
  const stored2 = `${a.id}-lune-master2.wav`; fs.writeFileSync(path.join(dataDir, 'sounds', stored2), 'x');
  const v2 = Number(run("INSERT INTO sound_versions (track_id, filename, stored_as, mime, size, note, created_at) VALUES (?, 'LUNE master 2.wav', ?, 'audio/wav', 1, 'master 2', ?)", track, stored2, Date.now() + 1).lastInsertRowid);
  const nolyrics = Number(run('INSERT INTO sound_tracks (project_id, title, lyrics, created_at) VALUES ((SELECT project_id FROM sound_tracks WHERE id = ?), ?, ?, ?)', track, 'SOLEIL instru', '', Date.now()).lastInsertRowid);
  let pid;
  await step('pitch depuis la fiche : choisir le son dans le CLOUD (plusieurs versions), paroles retrouvées puis confirmées', async () => {
    const list = (await call(a.token, 'GET', '/cockpit/pitch/cloud' + TZ + '&q=lune')).data.tracks;
    const t = list.find((x) => x.id === track);
    assert.ok(t && t.versions.length === 2 && t.versions.every((v) => v.url), 'les deux versions, écoutables');
    assert.equal(t.song, 'lune'); assert.ok(t.lyrics.has && t.lyrics.timed); assert.equal(t.credits.beat, 'Kosei');
    assert.equal((await call(b.token, 'PATCH', '/cockpit/pitch/1' + TZ, { text: 'x' })).status, 404);
    const p = (await call(a.token, 'POST', '/cockpit/morceaux/lune/pitch' + TZ, {})).data; pid = p.id;
    assert.equal(p.status, 'a-preparer');
    const other = get("SELECT t.id FROM sound_tracks t JOIN sound_projects p ON p.id = t.project_id WHERE p.user_id = ? LIMIT 1", b.id).id;
    assert.equal((await call(a.token, 'PATCH', `/cockpit/pitch/${pid}` + TZ, { trackId: other })).status, 404, 'jamais le son d’un autre');
    const s = (await call(a.token, 'PATCH', `/cockpit/pitch/${pid}` + TZ, { trackId: track, versionId: v2 })).data;
    assert.equal(s.track.id, track); assert.equal(s.version.id, v2, 'la version choisie, pas celle qui porte le même nom');
    assert.ok(/numéro 0/.test(s.lyrics) && !/\[\d/.test(s.lyrics) && !/<\d/.test(s.lyrics), 'paroles sans repères de temps');
    assert.equal(s.lyricsOk, false);
    assert.equal(get('SELECT COUNT(*) AS n FROM sound_versions WHERE track_id = ?', track).n, 2, 'aucun fichier copié');
    const ok = (await call(a.token, 'PATCH', `/cockpit/pitch/${pid}` + TZ, { lyricsOk: true, keywords: ['Mélancolique', 'Nocturne', 'Introspectif'], facts: { genre: 'rap', langue: 'français', promo: 'un clip et des TikTok chaque jour' } })).data;
    assert.ok(ok.lyricsOk); assert.equal(ok.keywords.length, 3);
    assert.equal((await call(a.token, 'PATCH', `/cockpit/pitch/${pid}` + TZ, { keywords: ['a', 'b', 'c', 'd'] })).status, 400);
  });

  await step('générer trois versions (sans IA : brouillon par règles, rien d’inventé), modifier, compteur, limite, sauvegarder, copier', async () => {
    assert.equal((await call(a.token, 'POST', `/cockpit/pitch/${pid}/generer` + TZ)).status, 202);
    const g = await waitJob(a.token, pid);
    assert.ok(!g.jobError, g.jobError);
    assert.equal(g.versions.source, 'regles');
    for (const k of ['editoriale', 'artistique', 'directe']) { assert.ok(g.versions[k], k); assert.ok(PI.supported(g.versions[k], g.known), 'rien hors des faits : ' + g.versions[k]); }
    assert.notEqual(g.versions.editoriale, g.versions.directe);
    assert.match(g.versions.editoriale, /Kosei/, 'le producteur du CLOUD, un fait'); assert.ok(!/piano|guitare/i.test(g.versions.editoriale));
    assert.equal(g.chosen, 'editoriale'); assert.equal(g.status, 'brouillon');
    const edited = g.text + ' Écrit et enregistré à Lyon.';
    const e = (await call(a.token, 'PATCH', `/cockpit/pitch/${pid}` + TZ, { text: edited, limit: 120, snapshot: true })).data;
    assert.equal(e.text, edited); assert.equal(e.length, [...edited].length); assert.equal(e.limit, 120); assert.equal(e.over, e.length > 120);
    const c = (await call(a.token, 'POST', `/cockpit/pitch/${pid}/relire` + TZ, {})).data;
    assert.ok(c.check.good.length && Array.isArray(c.check.missing)); assert.ok(!/%/.test(c.check.summary), 'aucune chance chiffrée');
    if (e.over) assert.ok(c.check.problems.some((x) => /Trop long/.test(x)));
    assert.equal((await call(a.token, 'PATCH', `/cockpit/pitch/${pid}` + TZ, { status: 'copie' })).data.status, 'copie');
  });

  await step('fermer puis rouvrir la fiche : le même pitch, son historique', async () => {
    const r = (await call(a.token, 'GET', '/cockpit/morceaux/lune/pitch' + TZ)).data;
    assert.equal(r.pitches.length, 1); assert.equal(r.pitches[0].id, pid);
    assert.match(r.pitches[0].text, /Lyon/); assert.ok(r.pitches[0].history.length >= 1);
    assert.equal(r.guide.checkedAt, '2026-12-04'); assert.ok(r.guide.official.some((t) => /7 jours/.test(t)));
  });

  await step('pitch depuis une nouvelle sortie : le même enregistrement, relié à la sortie ; échéance proche', async () => {
    const soon = dayOf(now + 4 * DAY);
    const rel = (await call(a.token, 'POST', '/cockpit/releases' + TZ, { title: 'LUNE', day: soon })).data;
    await call(a.token, 'PATCH', `/cockpit/sorties/${rel.id}` + TZ, { tracks: ['lune'] });
    const p = (await call(a.token, 'POST', '/cockpit/morceaux/lune/pitch' + TZ, { releaseId: rel.id })).data;
    assert.equal(p.id, pid, 'le pitch existant est repris'); assert.equal(p.releaseId, rel.id);
    assert.equal(p.context.inDays, 4); assert.equal(p.context.level, 'bad'); assert.match(p.context.alert, /7 jours/);
    const w = (await call(a.token, 'GET', '/cockpit/semaine' + TZ)).data;
    assert.ok(w.actions.some((x) => x.key === 'pitch:' + rel.id), 'la semaine sait qu’un pitch est à soumettre');
    const nouveau = (await call(a.token, 'POST', '/cockpit/morceaux/lune/pitch' + TZ, { nouveau: true, label: 'Dossier radio' })).data;
    assert.notEqual(nouveau.id, pid); assert.equal(nouveau.text, ''); assert.equal(nouveau.track.id, track, 'un autre dossier garde le son, pas le texte');
    assert.equal((await call(a.token, 'GET', '/cockpit/morceaux/lune/pitch' + TZ)).data.pitches.length, 2, 'l’ancien reste');
    assert.equal((await call(a.token, 'PATCH', `/cockpit/pitch/${pid}` + TZ, { status: 'soumis' })).data.status, 'soumis');
    assert.ok((await call(a.token, 'GET', '/cockpit/sorties/' + rel.id + TZ)).data.readiness.items.find((i) => i.key === 'pitch').ok, 'la sortie voit le pitch soumis');
    assert.equal((await call(a.token, 'PATCH', `/cockpit/pitch/${pid}` + TZ, { status: 'copie' })).data.status, 'soumis', 'copier n’efface pas « soumis »');
  });

  await step('cas particuliers : sans paroles, déjà sorti, pitch validé jamais écrasé, IA qui invente', async () => {
    const p = (await call(a.token, 'POST', '/cockpit/morceaux/soleil/pitch' + TZ, {})).data;
    const s = (await call(a.token, 'PATCH', `/cockpit/pitch/${p.id}` + TZ, { trackId: nolyrics })).data;
    assert.equal(s.lyrics, ''); assert.equal(s.lyricsFrom, 'aucune');
    assert.equal((await call(a.token, 'PATCH', `/cockpit/pitch/${p.id}` + TZ, { lyricsOk: true })).status, 400, 'rien à confirmer');
    assert.equal((await call(a.token, 'POST', `/cockpit/pitch/${p.id}/comprendre` + TZ)).status, 400, 'pas d’analyse de paroles absentes');
    await call(a.token, 'PATCH', `/cockpit/pitch/${p.id}` + TZ, { keywords: ['Énergique', 'Solaire'] });
    await call(a.token, 'POST', `/cockpit/pitch/${p.id}/generer` + TZ);
    const g = await waitJob(a.token, p.id);
    assert.ok(g.versions.editoriale && !/paroles|parle de/i.test(g.versions.editoriale), 'rien sur des paroles absentes');
    // Déjà sorti (le 10 janvier 2026) : on ne le déclare pas soumis.
    assert.ok(g.context.released); assert.equal((await call(a.token, 'PATCH', `/cockpit/pitch/${p.id}` + TZ, { status: 'soumis' })).status, 409);
    // Validé : une nouvelle génération arrive à côté, le texte reste.
    await call(a.token, 'PATCH', `/cockpit/pitch/${p.id}` + TZ, { text: 'Mon texte validé, écrit par moi.', status: 'valide' });
    PI.setPitchAsk(async (system) => (/fiche de compréhension/.test(system) ? { sujet: 'la lumière', ambiance: 'solaire', emotions: ['joie'], genre: 'rap', langue: 'français', coherence: { ok: true } }
      : { editoriale: 'Un rap solaire porté par un piano et produit par Metro Boomin.', artistique: 'Un morceau solaire, en français, énergique.', directe: 'Rap énergique et solaire.' }));
    await call(a.token, 'POST', `/cockpit/pitch/${p.id}/generer` + TZ);
    const h = await waitJob(a.token, p.id);
    assert.equal(h.text, 'Mon texte validé, écrit par moi.'); assert.equal(h.status, 'valide');
    assert.equal(h.versions.source, 'ia'); assert.equal(h.versions.editoriale, '', 'la version qui invente piano et producteur est écartée');
    assert.ok(h.versions.dropped.includes('editoriale')); assert.ok(h.versions.artistique);
    assert.equal((await call(a.token, 'PATCH', `/cockpit/pitch/${p.id}` + TZ, { chosen: 'artistique' })).status, 409, 'validé : confirmation demandée');
    assert.equal((await call(a.token, 'PATCH', `/cockpit/pitch/${p.id}` + TZ, { chosen: 'artistique', force: true })).data.text, h.versions.artistique);
    // La fiche de compréhension : des hypothèses, le morceau n'a pas été écouté.
    await call(a.token, 'PATCH', `/cockpit/pitch/${pid}` + TZ, { lyricsOk: true });
    await call(a.token, 'POST', `/cockpit/pitch/${pid}/comprendre` + TZ);
    const u = await waitJob(a.token, pid);
    assert.equal(u.analysis.heard, false); assert.match(u.analysis.note, /pas été écouté/);
    // Les paroles changent dans le CLOUD : prévenir.
    run('UPDATE sound_tracks SET lyrics = lyrics || ? WHERE id = ?', '\n[00:40.00] une ligne de plus', track);
    assert.ok((await call(a.token, 'GET', '/cockpit/pitch/' + pid + TZ)).data.stale.some((t) => /paroles ont changé/.test(t)));
    PI.setPitchAsk(null);
  });
  console.log('Bilan de la semaine et pitch : tout va bien.');
} finally {
  server.close();
}
process.exit(0);
