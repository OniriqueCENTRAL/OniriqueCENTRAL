// Rotation des sons, conseils par morceau, recherche UGC guidée et Visual Finder du Cockpit, sur une base jetable : node test/rotation.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-rotation-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test' });
const { createApp } = await import('../src/app.js');
const { run, get, all, setSetting } = await import('../src/db.js');
const { outbox } = await import('../src/mail.js');
const C = await import('../src/conseilsmorceau.js');
const R = await import('../src/rotation.js');
const { orderPhrases } = await import('../src/pilotregles.js');
const { activeSongs } = await import('../src/selection.js');
const U = await import('../src/ugcguide.js');
const V = await import('../src/visuels.js');

setSetting('sounds_disk_max', 1);
const server = createApp().listen(0), base = `http://127.0.0.1:${server.address().port}`;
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
fs.mkdirSync(path.join(dataDir, 'sounds'), { recursive: true });

try {
  const nova = await account('nova', 'founder'), kara = await account('kara', 'vip'), simple = await account('simple'), at = Date.now();
  const SONGS = [['lune', 'LUNE'], ['soleil', 'SOLEIL'], ['nuit', 'NUIT'], ['pluie', 'PLUIE'], ['brume', 'BRUME']];
  for (const u of [nova.id, kara.id]) for (const [key, title] of SONGS) run('INSERT INTO cockpit_songs (user_id, key, title, released, last_day) VALUES (?, ?, ?, ?, ?)', u, key, title, '2026-01-10', '2026-01-10');
  // Quatre sons prêts dans le CLOUD (fichier, paroles calées, phrases) ; BRUME n'a pas de paroles calées.
  const project = run("INSERT INTO sound_projects (user_id, title, kind, created_at) VALUES (?, 'EP', '', ?)", nova.id, at).lastInsertRowid;
  for (const [key, title] of SONGS) {
    const lyrics = key === 'brume' ? 'des paroles sans calage du tout' : [sung(1, `la ${key} me parle encore ce soir`), sung(6, `je reviens toujours vers la ${key}`)].join('\n');
    const track = Number(run('INSERT INTO sound_tracks (project_id, title, lyrics, created_at) VALUES (?, ?, ?, ?)', project, title, lyrics, at).lastInsertRowid);
    const stored = `son-${key}.mp3`; fs.writeFileSync(path.join(dataDir, 'sounds', stored), 'x');
    const v = Number(run("INSERT INTO sound_versions (track_id, filename, stored_as, mime, size, created_at) VALUES (?, ?, ?, 'audio/mpeg', 1, ?)", track, stored, stored, at).lastInsertRowid);
    run('UPDATE sound_tracks SET current_id = ? WHERE id = ?', v, track);
    for (const [i, t] of [`la ${key} me parle encore ce soir`, `je reviens toujours vers la ${key}`].entries()) run('INSERT INTO cockpit_phrases (user_id, title, text, created_at, at, score) VALUES (?, ?, ?, ?, ?, ?)', nova.id, title, t, at, 1 + i * 5, 60);
  }

  await step('rotation : toute la discographie est sélectionnable ; un son non synchronisé entre mais n’est jamais monté', async () => {
    assert.equal((await call(simple.token, 'GET', '/cockpit/rotation')).status, 403);
    const v = (await call(nova.token, 'GET', '/cockpit/rotation')).data;
    assert.equal(v.on, false);
    assert.deepEqual(v.choices.map((s) => s.key).sort(), ['brume', 'lune', 'nuit', 'pluie', 'soleil']);
    assert.equal(v.choices.find((s) => s.key === 'brume').status, 'non-synchronise');
    const r = await call(nova.token, 'PUT', '/cockpit/rotation', { songs: [{ song: 'brume' }], on: true });
    assert.equal(r.status, 200, 'non synchronisé : accepté');
    assert.ok(r.data.songs[0].problems.some((p) => /calées/.test(p)), 'la raison est dite');
    assert.equal(activeSongs(nova.id).size, 0, 'mais rien n’est monté');
    assert.equal((await call(nova.token, 'PUT', '/cockpit/rotation', { songs: [] })).data.on, false);
    assert.equal((await call(nova.token, 'PUT', '/cockpit/rotation', { on: true })).status, 400, 'pas de rotation vide');
  });
  await step('rotation : un titre du CLOUD pas encore sorti se choisit, il est relié à son morceau', async () => {
    const t = Number(run('INSERT INTO sound_tracks (project_id, title, lyrics, created_at) VALUES (?, ?, ?, ?)', project, 'MAQUETTE', [sung(1, 'la maquette me parle encore ce soir'), sung(6, 'je reviens toujours vers la maquette')].join('\n'), at).lastInsertRowid);
    const stored = 'son-maquette.mp3'; fs.writeFileSync(path.join(dataDir, 'sounds', stored), 'x');
    run('UPDATE sound_tracks SET current_id = ? WHERE id = ?', run("INSERT INTO sound_versions (track_id, filename, stored_as, mime, size, created_at) VALUES (?, ?, ?, 'audio/mpeg', 1, ?)", t, stored, stored, at).lastInsertRowid, t);
    // Une version plus récente du même titre, sans paroles : c'est la version aux paroles calées qui est proposée.
    run('INSERT INTO sound_tracks (project_id, title, lyrics, created_at) VALUES (?, ?, ?, ?)', project, 'MAQUETTE', '', at);
    const choices = (await call(nova.token, 'GET', '/cockpit/rotation')).data.choices, c = choices.find((s) => s.key === 'maquette');
    assert.ok(c, 'le titre du CLOUD est proposé');
    assert.equal(choices.filter((s) => s.key === 'maquette').length, 1, 'un seul choix par morceau');
    assert.equal(c.track, t, 'la version aux paroles calées');
    assert.equal(c.ready, true, 'annoncé prêt avant même d’être relié');
    assert.equal((await call(kara.token, 'PUT', '/cockpit/rotation', { songs: [{ song: c.key, track: c.track }] })).status, 400, 'pas le CLOUD d’un autre');
    const r = await call(nova.token, 'PUT', '/cockpit/rotation', { songs: [{ song: c.key, track: c.track }], on: true });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.songs[0].ok, true, 'synchronisé dès l’ajout, sans clic de plus : ' + JSON.stringify(r.data.songs[0].problems));
    assert.ok(activeSongs(nova.id).has(c.key), 'il entre dans les générations');
    await call(nova.token, 'PUT', '/cockpit/rotation', { songs: [] });
    // Retiré du Cockpit puis choisi à nouveau dans la rotation : il revient.
    run("INSERT OR REPLACE INTO cockpit_hidden_songs (user_id, key, title, at) VALUES (?, 'maquette', 'MAQUETTE', ?)", nova.id, at);
    const again = (await call(nova.token, 'GET', '/cockpit/rotation')).data.choices.find((s) => s.key === 'maquette');
    assert.ok(again, 'toujours proposé');
    const back = await call(nova.token, 'PUT', '/cockpit/rotation', { songs: [{ song: again.key, track: again.track }] });
    assert.equal(back.status, 200, JSON.stringify(back.data));
    await call(nova.token, 'PUT', '/cockpit/rotation', { songs: [] });
  });
  await step('rotation : 1, 2 puis 3 sons ; un 4e est refusé ; seuls ces sons sont utilisés', async () => {
    for (const n of [1, 2, 3]) {
      const r = await call(nova.token, 'PUT', '/cockpit/rotation', { songs: SONGS.slice(0, n).map(([song]) => ({ song })), on: true });
      assert.equal(r.status, 200); assert.equal(r.data.songs.length, n); assert.equal(r.data.on, true);
    }
    assert.equal((await call(nova.token, 'PUT', '/cockpit/rotation', { songs: SONGS.slice(0, 4).map(([song]) => ({ song })) })).status, 400, '3 au plus');
    assert.deepEqual([...activeSongs(nova.id)].sort(), ['lune', 'nuit', 'soleil'], 'jamais un 4e son, même hors campagne');
    assert.equal(activeSongs(kara.id).size, 0, 'rien chez Kara');
    const plan = (await call(nova.token, 'GET', '/cockpit?tz=Europe/Paris')).data;
    assert.ok(plan.toMount.filter((i) => i.phraseId).every((i) => ['LUNE', 'SOLEIL', 'NUIT'].includes(i.title)), 'le plan ne monte que la rotation');
    const after = (await call(nova.token, 'PUT', '/cockpit/rotation', { songs: [{ song: 'soleil' }, { song: 'lune' }, { song: 'nuit' }] })).data;
    assert.deepEqual(after.songs.map((s) => [s.key, s.position]), [['soleil', 1], ['lune', 2], ['nuit', 3]], 'réordonnée');
  });
  await step('rotation : priorité respectée, pause, son qui perd sa synchronisation', async () => {
    const r = await call(nova.token, 'PUT', '/cockpit/rotation', { songs: [{ song: 'lune', priority: 'haute' }, { song: 'soleil', priority: 'basse' }], mode: 'priorite' });
    assert.equal(r.status, 200);
    const w = R.rotationWeights(nova.id);
    assert.equal(w.get('lune'), 3); assert.equal(w.get('soleil'), 1);
    const ph = (k, i) => ({ id: k + i, key: k, score: 60 }), order = orderPhrases([...[0, 1, 2, 3, 4, 5].map((i) => ph('lune', i)), ...[0, 1, 2, 3, 4, 5].map((i) => ph('soleil', i))], { keyOf: (p) => p.key, weights: w, at });
    assert.equal(order.slice(0, 8).filter((p) => p.key === 'lune').length, 6, 'haute 3 pour basse 1');
    const eq = orderPhrases([...[0, 1, 2, 3].map((i) => ph('lune', i)), ...[0, 1, 2, 3].map((i) => ph('soleil', i))], { keyOf: (p) => p.key, weights: new Map([['lune', 1], ['soleil', 1]]), at });
    assert.equal(eq.slice(0, 4).filter((p) => p.key === 'lune').length, 2, 'équilibrée');
    // La synchronisation se perd : le son reste affiché, signalé, et n'est plus monté.
    fs.renameSync(path.join(dataDir, 'sounds', 'son-soleil.mp3'), path.join(dataDir, 'sounds', 'parti.mp3'));
    const v = (await call(nova.token, 'GET', '/cockpit/rotation')).data;
    assert.ok(v.songs.find((s) => s.key === 'soleil').problems.some((p) => /audio/.test(p)));
    assert.equal(v.songs.find((s) => s.key === 'soleil').status, 'erreur', 'fichier perdu : erreur de synchronisation');
    assert.ok(!R.rotationWeights(nova.id).has('soleil'), 'ses créneaux vont aux autres sons de la rotation');
    assert.deepEqual([...activeSongs(nova.id)], ['lune'], 'mis de côté');
    assert.equal((await call(nova.token, 'PUT', '/cockpit/rotation', { songs: [{ song: 'soleil' }, { song: 'lune' }] })).status, 200, 'un son déjà en rotation peut rester signalé');
    fs.renameSync(path.join(dataDir, 'sounds', 'parti.mp3'), path.join(dataDir, 'sounds', 'son-soleil.mp3'));
    assert.equal((await call(nova.token, 'PUT', '/cockpit/rotation', { on: false })).data.on, false, 'pause');
    assert.equal(R.rotationSongs(nova.id), null, 'en pause, les campagnes reprennent');
    assert.equal(R.rotationOf(nova.id).songs.length, 2, 'rien n’est effacé');
    await call(nova.token, 'PUT', '/cockpit/rotation', { on: true });
  });

  await step('conseils : fiche du morceau, validations, isolée par artiste', async () => {
    const d = await call(nova.token, 'GET', '/cockpit/morceaux/lune/conseils');
    assert.equal(d.status, 200);
    assert.equal(d.data.enough, false, 'sans vidéos mesurées : aucune conclusion inventée');
    assert.equal(d.data.advice.length, 0);
    assert.equal((await call(nova.token, 'POST', '/cockpit/morceaux/lune/conseils/appliquer', { ids: ['privilegier:font:Anton'], scope: '7' })).status, 400);
    assert.equal((await call(nova.token, 'POST', '/cockpit/morceaux/lune/conseils/appliquer', { ids: ['privilegier:font:Anton'], scope: '3' })).status, 409, 'un conseil qui n’existe pas');
    assert.equal((await call(kara.token, 'POST', '/cockpit/morceaux/inconnu/conseils/appliquer', { ids: ['x'], scope: '3' })).status, 404);
  });
  await step('conseils : appliqué aux 3 prochaines générations, respecté, compté, puis terminé ; les autres sons ne bougent pas', async () => {
    const rule = (song, param, op, value, scope) => Number(run('INSERT INTO cockpit_song_rules (user_id, song, param, op, value, advice, text, basis, scope, remaining, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      nova.id, song, param, op, value, `${op}:${param}:${value}`, 'conseil', 'stats', String(scope), scope === 'toujours' ? null : scope, at).lastInsertRowid);
    const font = rule('lune', 'font', 'privilegier', 'Anton', 3), cut = rule('lune', 'transition', 'eviter', 'flash', 'toujours');
    for (let g = 1; g <= 4; g++) {
      const rules = C.rulesFor(nova.id, 'lune'), genes = { font: 'Bebas Neue', transition: 'flash' }, out = C.applyRules(rules, { genes, format: 'Clip + paroles' });
      if (g <= 3) assert.equal(genes.font, 'Anton', 'ce que CUT reçoit'); else assert.equal(genes.font, 'Bebas Neue', 'après 3 générations, la règle est finie');
      assert.notEqual(genes.transition, 'flash', 'éviter : la transition change');
      const used = C.noteRuleUses(rules, { genes, format: out.format, phraseOk: {} }, 'gen' + g, at + g);
      assert.ok(used.every((u) => u.label.includes(':')));
    }
    const h = C.rulesHistory(nova.id, 'lune');
    assert.equal(h.find((r) => r.id === font).status, 'terminee');
    assert.equal(get('SELECT used FROM cockpit_song_rules WHERE id = ?', font).used, 3);
    assert.equal(get('SELECT used FROM cockpit_song_rules WHERE id = ?', cut).used, 4, 'jusqu’à désactivation');
    assert.equal(C.rulesFor(nova.id, 'soleil').length, 0, 'jamais un autre son');
    assert.equal((await call(kara.token, 'POST', `/cockpit/morceaux/lune/regles/${cut}/desactiver`)).status, 404, 'pas chez Kara');
    assert.equal((await call(nova.token, 'POST', `/cockpit/morceaux/lune/regles/${cut}/desactiver`)).status, 200);
    assert.equal(C.rulesFor(nova.id, 'lune').length, 0, 'retour aux réglages d’avant');
    const genes = { font: 'Bebas Neue' }, rules = [{ id: 0, param: 'font', op: 'privilegier', value: 'Anton', remaining: null }];
    C.applyRules(rules, { genes, format: '' }); genes.font = 'Jersey 10';
    assert.equal(C.noteRuleUses([], { genes, format: '', phraseOk: {} }, 'g', at).length, 0, 'une règle non respectée ne compte pas');
  });

  await step('UGC guidée : son, recherches prêtes, ouvertes, vidéo collée, classements, contacts', async () => {
    assert.equal((await call(nova.token, 'PUT', '/cockpit/ugc/son/lune', { soundUrl: 'https://exemple.com/son' })).status, 400);
    assert.equal((await call(nova.token, 'PUT', '/cockpit/ugc/son/lune', { soundUrl: 'https://www.tiktok.com/music/LUNE-7300000000000000001', soundName: 'son original - nova', isrc: 'FR-XXX-24-00001' })).status, 200);
    const s = await call(nova.token, 'POST', '/cockpit/ugc/recherches', { song: 'lune' });
    assert.equal(s.status, 201);
    const kinds = new Set(s.data.queries.map((x) => x.kind));
    for (const k of ['son', 'tiktok', 'hashtag', 'web']) assert.ok(kinds.has(k), k);
    assert.ok(s.data.queries.some((x) => x.query === '"LUNE"') && s.data.queries.some((x) => x.query === 'FRXXX2400001'));
    assert.ok(s.data.queries.every((x) => /^https:\/\//.test(x.url)), 'des pages publiques, rien de lancé par le serveur');
    assert.deepEqual(s.data.opened, {}, 'recherche non ouverte');
    assert.equal((await call(nova.token, 'POST', `/cockpit/ugc/recherches/${s.data.id}/ouverte`, { query: s.data.queries[0].id })).status, 200);
    assert.equal((await call(kara.token, 'POST', `/cockpit/ugc/recherches/${s.data.id}/ouverte`, { query: '1' })).status, 404);
    const today = new Date().toISOString().slice(0, 10), old = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
    for (const [n, views, likes, day] of [[1, 9000, 900, today], [2, 3000, 600, today], [3, 50000, 1000, old], [4, null, null, today]])
      await call(nova.token, 'POST', '/cockpit/ugc', { url: `https://www.tiktok.com/@lea.danse/video/740000000000000000${n}`, song: 'lune', views, likes, saves: n === 1 ? 40 : undefined, day, searchId: s.data.id });
    const hist = (await call(nova.token, 'GET', '/cockpit/ugc/recherches')).data.searches[0];
    assert.equal(hist.added, 4); assert.ok(hist.opened[s.data.queries[0].id]);
    const r = (await call(nova.token, 'GET', '/cockpit/ugc/classements?song=lune')).data;
    assert.equal(r.missing, 1, 'statistiques inconnues');
    assert.equal(r.vues.recentes.length, 2); assert.equal(r.vues.anciennes.length, 1, 'une vieille vidéo n’est pas rangée avec les récentes');
    assert.equal(r.engagement.recentes[0].engagement, 20, '600 j’aime pour 3000 vues');
    assert.equal(r.vues.reliability, 'moyenne');
    assert.equal(get("SELECT saves FROM cockpit_ugc WHERE url LIKE '%0001'").saves, 40);
    const id = get("SELECT id FROM cockpit_ugc WHERE url LIKE '%0001'").id;
    assert.equal((await call(nova.token, 'POST', `/cockpit/ugc/${id}/contact`, {})).status, 201, 'ajouté aux contacts existants');
    const fake = async (url) => ({ ok: true, json: async () => ({ title: 'ma danse sur LUNE', author_name: 'Léa', author_url: 'https://www.tiktok.com/@lea.danse', thumbnail_url: 'https://p16.tiktokcdn.com/x.jpg', url }) });
    assert.equal((await U.oembedOf('tiktok', 'https://www.tiktok.com/@lea.danse/video/1', fake)).handle, 'lea.danse');
    assert.equal((await U.oembedOf('tiktok', 'x', async () => ({ ok: false, status: 404 }))).why.includes('inaccessible'), true);
    assert.equal((await call(kara.token, 'GET', '/cockpit/ugc/classements')).data.vues.n, 0);
  });

  await step('Visual Finder : recherches FR et EN, interprétations, aucun faux résultat', async () => {
    const p = V.planOf('Inception, scène dans la ville la nuit');
    assert.ok(p.fr.some((x) => /extrait VF/.test(x.q)) && p.fr.some((x) => /VOSTFR/.test(x.q)) && p.en.some((x) => /movie scene/.test(x.q)));
    assert.ok(V.planOf('ambiance lofi sombre').interpretations.length >= 2, 'un style ambigu donne plusieurs pistes');
    assert.ok(V.planOf('personnage seul qui marche dans la ville la nuit').en.some((x) => /walking alone/.test(x.q)), 'recherche par description');
    assert.ok(!V.planOf('Akira', { langs: ['en'] }).fr.length, 'filtre de langue');
    assert.throws(() => V.planOf(' '));
    const r = await call(nova.token, 'POST', '/cockpit/visuels/recherche', { query: 'animation low poly ville la nuit', filters: ['lowpoly'] });
    assert.equal(r.status, 200);
    assert.ok(r.data.fr[0].links.some((l) => l.source === 'sketchfab'), 'sources adaptées au filtre');
    assert.ok(!('results' in r.data) && /pas encore ouvertes/.test(r.data.state));
    assert.equal((await call(nova.token, 'GET', '/cockpit/visuels')).data.searches.length, 1, 'historique');
    assert.equal((await call(simple.token, 'GET', '/cockpit/visuels')).status, 403);
  });
  await step('Visual Finder : un film protégé n’est jamais autorisé ; une licence prouvée l’est ; isolé par artiste', async () => {
    const lib = (await call(nova.token, 'GET', '/cockpit/visuels')).data;
    assert.ok(lib.collections.some((c) => c.name === 'Low-poly') && lib.collections.some((c) => c.name === 'Nostalgie'));
    const film = (await call(nova.token, 'POST', '/cockpit/visuels/refs', { url: 'https://www.youtube.com/watch?v=abc', title: 'Scène de film', kind: 'scene', lang: 'vf', songs: ['lune'], collectionId: lib.collections[0].id })).data;
    assert.equal(film.rights, 'inconnus'); assert.equal(film.usable, false); assert.equal(film.langChecked, false, 'VF non vérifiée');
    assert.equal((await call(nova.token, 'POST', `/cockpit/visuels/refs/${film.id}/cut`)).status, 400);
    assert.equal((await call(nova.token, 'POST', `/cockpit/visuels/refs/${film.id}/banque`)).status, 400, 'banque directe : TikTok seulement');
    assert.equal((await call(simple.token, 'POST', `/cockpit/visuels/refs/${film.id}/banque`)).status, 403);
    assert.equal((await call(nova.token, 'PATCH', `/cockpit/visuels/refs/${film.id}`, { rights: 'soumis', commercial: true, modify: true, rightsUrl: 'https://exemple.com' })).data.usable, false, 'soumis à autorisation : jamais utilisable');
    assert.equal((await call(nova.token, 'PATCH', `/cockpit/visuels/refs/${film.id}`, { rights: 'libre' })).status, 400, 'pas de « libre de droits »');
    assert.equal((await call(nova.token, 'PATCH', `/cockpit/visuels/refs/${film.id}`, { songs: ['inconnu'] })).status, 400);
    const bg = Number(run("INSERT INTO cut_backgrounds (user_id, name, stored_as, mime, size, created_at) VALUES (?, 'fond', 'f.mp4', 'video/mp4', 1, ?)", nova.id, at).lastInsertRowid);
    assert.equal((await call(nova.token, 'PATCH', `/cockpit/visuels/refs/${film.id}`, { bgId: bg })).status, 400, 'pas de fichier relié sans droits');
    const cc = (await call(nova.token, 'POST', '/cockpit/visuels/refs', { url: 'https://commons.wikimedia.org/wiki/File:Ville.webm', rights: 'cc', rightsUrl: 'https://creativecommons.org/licenses/by/4.0/', commercial: true, modify: true, attribution: 'Auteur, CC BY 4.0' })).data;
    assert.equal(cc.usable, true);
    const go = await call(nova.token, 'POST', `/cockpit/visuels/refs/${cc.id}/cut`);
    assert.equal(go.status, 200); assert.ok(go.data.folderId && /propre fichier/.test(go.data.note));
    assert.equal((await call(nova.token, 'PATCH', `/cockpit/visuels/refs/${cc.id}`, { bgId: bg })).data.bgId, bg);
    assert.equal(V.visualPolicy(nova.id).blocked.size, 0);
    await call(nova.token, 'PATCH', `/cockpit/visuels/refs/${cc.id}`, { rights: 'inconnus' });
    assert.equal(V.visualPolicy(nova.id).blocked.size, 0, 'droits retirés : l’atelier monte quand même le fond (au membre de vérifier avant de publier)');
    assert.equal((await call(kara.token, 'PATCH', `/cockpit/visuels/refs/${cc.id}`, { title: 'x' })).status, 404);
    assert.equal((await call(kara.token, 'GET', '/cockpit/visuels')).data.refs.length, 0);
    const col = await call(nova.token, 'POST', '/cockpit/visuels/collections', { name: 'Mes plans' });
    assert.equal(col.status, 201);
    await call(nova.token, 'PATCH', `/cockpit/visuels/refs/${film.id}`, { collectionId: col.data.id });
    await call(nova.token, 'DELETE', `/cockpit/visuels/collections/${col.data.id}`);
    assert.ok(get('SELECT 1 FROM cockpit_visual_refs WHERE id = ?', film.id), 'la référence reste');
  });
  await step('sortie à venir : un son du CLOUD relié (titre différent) se monte tout de suite, avant la date ; isolé par artiste', async () => {
    const proj = run("INSERT INTO sound_projects (user_id, title, kind, created_at) VALUES (?, 'Maquettes', '', ?)", kara.id, at).lastInsertRowid;
    const track = Number(run('INSERT INTO sound_tracks (project_id, title, lyrics, created_at) VALUES (?, ?, ?, ?)', proj, 'maquette 3 v2', [sung(1, 'l eclipse arrive avant la nuit'), sung(6, 'personne ne la voit venir')].join('\n'), at).lastInsertRowid);
    fs.writeFileSync(path.join(dataDir, 'sounds', 'maquette.mp3'), 'x');
    const v = Number(run("INSERT INTO sound_versions (track_id, filename, stored_as, mime, size, created_at) VALUES (?, 'maquette.mp3', 'maquette.mp3', 'audio/mpeg', 1, ?)", track, at).lastInsertRowid);
    run('UPDATE sound_tracks SET current_id = ? WHERE id = ?', v, track);
    const day = new Date(at + 60 * 86_400_000).toISOString().slice(0, 10);
    const { id } = (await call(kara.token, 'POST', '/cockpit/releases', { title: 'ÉCLIPSE', day })).data;
    assert.ok(!R.syncOf(kara.id).get('eclipse').ok, 'pas encore relié : sortie dans 60 jours, titre différent');
    const other = get('SELECT t.id FROM sound_tracks t JOIN sound_projects p ON p.id = t.project_id WHERE p.user_id = ? LIMIT 1', nova.id).id;
    assert.equal((await call(kara.token, 'PUT', '/cockpit/morceaux/eclipse/son', { trackId: other })).status, 400, 'le son d’un autre artiste est refusé');
    const r = await call(kara.token, 'PUT', '/cockpit/morceaux/eclipse/son', { trackId: track });
    assert.equal(r.status, 200); assert.equal(r.data.trackId, track);
    assert.equal((await call(kara.token, 'GET', `/cockpit/sorties/${id}`)).data.sound.trackId, track, 'la fiche de la sortie montre le même son');
    assert.ok(R.syncOf(kara.id).get('eclipse').ok, 'relié : prêt pour l’atelier malgré la date à venir');
    assert.ok(all('SELECT 1 FROM cockpit_phrases WHERE user_id = ? AND title = ?', kara.id, 'ÉCLIPSE').length, 'la banque a ses phrases');
    assert.equal((await call(kara.token, 'PUT', '/cockpit/rotation', { songs: [{ song: 'eclipse' }], on: true })).status, 200);
    assert.ok(activeSongs(kara.id).has('eclipse'), 'Monter ma semaine peut le prendre');
    const d = (await call(kara.token, 'GET', `/cockpit/sorties/${id}`)).data;
    assert.ok(d.sound.ok && d.sound.inRotation && d.sound.rotationOn);
    assert.ok(!R.syncOf(nova.id).get('eclipse'), 'rien chez un autre artiste');
    await call(kara.token, 'PUT', '/cockpit/morceaux/eclipse/son', { trackId: null });
    assert.ok(!R.syncOf(kara.id).get('eclipse').ok, 'détaché : il attend de nouveau sa date');
  });
  await step('retirer une fiche du Cockpit : morceau, rotation et sortie partent ; son du CLOUD et phrases restent ; une nouvelle sortie le fait revenir', async () => {
    const { id } = (await call(kara.token, 'POST', '/cockpit/releases', { title: 'BROUILLON', day: '2027-03-01' })).data;
    assert.ok(R.syncOf(kara.id).has('brouillon'));
    assert.equal((await call(nova.token, 'DELETE', '/cockpit/morceaux/brouillon')).status, 404, 'pas chez un autre artiste');
    const tracks = get('SELECT COUNT(*) AS n FROM sound_tracks').n;
    const d = await call(kara.token, 'DELETE', '/cockpit/morceaux/brouillon');
    assert.equal(d.status, 200); assert.equal(d.data.releases, 1);
    assert.ok(!R.syncOf(kara.id).has('brouillon'), 'plus dans les morceaux');
    assert.equal((await call(kara.token, 'GET', `/cockpit/sorties/${id}`)).status, 404, 'sa sortie est supprimée');
    assert.equal(get('SELECT COUNT(*) AS n FROM sound_tracks').n, tracks, 'rien n’est effacé dans le CLOUD');
    await call(kara.token, 'POST', '/cockpit/releases', { title: 'Brouillon', day: '2027-03-02' });
    assert.ok(R.syncOf(kara.id).has('brouillon'), 'une nouvelle sortie le fait revenir');
  });
  console.log('rotation, conseils, UGC guidée, Visual Finder, son relié à une sortie : tout passe');
} finally {
  server.close();
}
process.exit(0);
