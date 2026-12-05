// Les morceaux en campagne du Cockpit (sélection, générations rangées dans « Générées par Cockpit », chiffres et recettes par morceau),
// avec plusieurs artistes et plusieurs morceaux, sur une base jetable : node test/morceaux.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-morceaux-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test' });
const { createApp } = await import('../src/app.js');
const { run, get, all, setSetting } = await import('../src/db.js');
const { outbox } = await import('../src/mail.js');
const S = await import('../src/selection.js');
const M = await import('../src/morceaux.js');
const P = await import('../src/pilote.js');
const X = await import('../src/extraits.js');
const { cockpitOf } = await import('../src/cockpit.js');
const { songKey } = await import('../src/cockpitsongs.js');

const DAY = 864e5, HOUR = 36e5;
setSetting('sounds_disk_max', 1); // le disque de la machine de test ne compte pas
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
// Un MP4 minimal (l'en-tête « ftyp » suffit au cloud CUT).
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(64)]);
const upload = async (token, query) => {
  const r = await fetch(`${base}/api/cut/library?${new URLSearchParams(query)}`, { method: 'POST', body: MP4, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'video/mp4' } });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const step = async (name, fn) => { await fn(); console.log('  ok  ' + name); };

try {
  const at = Date.now();
  const nova = await account('nova', 'founder'), kara = await account('kara', 'vip'), simple = await account('simple');
  // Deux artistes, un titre de même nom (LUNE) chez les deux, un autre (FEU) chez Nova seulement.
  for (const [u, key, title] of [[nova.id, 'lune', 'LUNE'], [nova.id, 'feu', 'FEU'], [kara.id, 'lune', 'LUNE']]) {
    run('INSERT INTO cockpit_songs (user_id, key, title, released, last_day) VALUES (?, ?, ?, ?, ?)', u, key, title, '2026-01-10', '2026-01-10');
  }
  const phrase = async (who, title, text) => (await call(who.token, 'POST', '/cockpit/phrases', { title, text })).data;
  const luneN = await phrase(nova, 'LUNE', 'La lune me parle encore ce soir'), feuN = await phrase(nova, 'FEU', 'Le feu reste dans mes yeux');
  const luneK = await phrase(kara, 'LUNE', 'Une lune à moi tout seul');

  await step('1. un nouvel artiste part sans morceau en campagne ; un non-membre n’y a pas accès', async () => {
    assert.equal((await call(simple.token, 'GET', '/cockpit/morceaux')).status, 403);
    const o = (await call(nova.token, 'GET', '/cockpit/morceaux')).data;
    assert.equal(o.active, 0); assert.equal(o.reprise, false);
    assert.deepEqual(o.songs.map((s) => [s.key, s.status]).sort(), [['feu', 'off'], ['lune', 'off']]);
  });

  await step('2. activer, mettre en pause, reprendre, désactiver ; refus des statuts et morceaux inconnus', async () => {
    assert.equal((await call(nova.token, 'PUT', '/cockpit/morceaux/lune', { status: 'peut-etre' })).status, 400);
    assert.equal((await call(nova.token, 'PUT', '/cockpit/morceaux/inconnu', { status: 'active' })).status, 404);
    for (const status of ['active', 'pause', 'active']) assert.equal((await call(nova.token, 'PUT', '/cockpit/morceaux/lune', { status })).status, 200);
    await call(nova.token, 'PUT', '/cockpit/morceaux/feu', { status: 'active' });
    const o = (await call(nova.token, 'PUT', '/cockpit/morceaux/feu', { status: 'off' })).data;
    assert.equal(o.songs.find((s) => s.key === 'lune').status, 'active'); assert.equal(o.songs.find((s) => s.key === 'feu').status, 'off');
    assert.equal(o.active, 1);
    assert.deepEqual(all('SELECT status FROM cockpit_campaign_log WHERE user_id = ? AND song = ? ORDER BY id', nova.id, 'lune').map((r) => r.status), ['active', 'pause', 'active'], 'l’historique est gardé');
  });

  await step('3. deux artistes isolés : un même titre a deux campagnes, un morceau d’un autre est introuvable', async () => {
    assert.equal((await call(kara.token, 'GET', '/cockpit/morceaux')).data.songs.find((s) => s.key === 'lune').status, 'off', 'la campagne de Nova ne touche pas Kara');
    assert.equal((await call(kara.token, 'PUT', '/cockpit/morceaux/feu', { status: 'active' })).status, 404);
    assert.equal((await call(kara.token, 'GET', '/cockpit/morceaux/feu')).status, 404);
  });

  await step('4. le plan, l’atelier et la journée ne proposent que les morceaux en campagne', async () => {
    const plan = (await call(nova.token, 'GET', '/cockpit?tz=Europe/Paris')).data;
    const withPhrase = [...plan.plan.items, ...plan.toMount].filter((i) => i.phraseId);
    assert.ok(withPhrase.length, 'LUNE est proposée');
    assert.ok(withPhrase.every((i) => songKey(i.title) === 'lune'), 'FEU, hors campagne, n’est jamais proposé');
    assert.ok(P.needsOf(nova.id).every((n) => get('SELECT title FROM cockpit_phrases WHERE id = ?', n.phraseId).title === 'LUNE'));
    // Kara n'a rien en campagne : rien à monter, et la journée le dit.
    assert.ok(cockpitOf(kara.id, 'Europe/Paris').toMount.every((i) => !i.phraseId));
    const day = P.dayOf(kara.id, 'Europe/Paris');
    assert.equal(day.campaigns.count, 0); assert.ok(day.items.filter((i) => i.state === 'making').every((i) => i.blocked));
  });

  await step('5. le moteur refuse de générer pour un morceau hors campagne ou en pause', async () => {
    await assert.rejects(P.make(nova.id, { phraseId: feuN.id, format: 'Clip + paroles', day: '2026-12-03', account: '' }), /pas en campagne/);
    await assert.rejects(P.make(kara.id, { phraseId: luneK.id, format: 'Clip + paroles', day: '2026-12-03', account: '' }), /pas en campagne/, 'LUNE de Nova n’ouvre pas LUNE de Kara');
    // En campagne, la porte s'ouvre (ici le son manque dans le CLOUD : l'échec vient après la règle).
    await assert.rejects(P.make(nova.id, { phraseId: luneN.id, format: 'Clip + paroles', day: '2026-12-03', account: '' }), /pas de son/);
    assert.equal(all('SELECT 1 FROM cockpit_generations WHERE user_id = ? AND song = ?', nova.id, 'feu').length, 0, 'aucune génération pour FEU');
  });

  let manual, generated, edited, bgId, gen;
  await step('6. « Générées par Cockpit » : un import et un montage à la main restent dans « Mes vidéos »', async () => {
    const up = await upload(nova.token, { name: 'Mon montage' }); assert.equal(up.status, 201, JSON.stringify(up.data)); manual = up.data;
    assert.equal(manual.origin, ''); assert.equal(manual.generationId, null);
    generated = (await upload(nova.token, { name: 'LUNE - ONIRIQUE CUT', phrase: luneN.id, format: 'Réplique → drop', day: '2026-12-04' })).data;
    assert.equal(generated.origin, 'cockpit'); assert.equal(generated.song, 'lune'); assert.ok(generated.generationId);
    gen = get('SELECT * FROM cockpit_generations WHERE id = ?', generated.generationId);
    assert.deepEqual([gen.user_id, gen.song, gen.video_id, gen.status, gen.via, gen.phrase_id], [nova.id, 'lune', generated.id, 'prete', 'cut', luneN.id]);
    // Une vidéo à la main « rééditée » ne devient pas du Cockpit.
    assert.equal((await upload(nova.token, { name: 'Retouche', from_video: manual.id })).data.origin, '');
  });

  await step('7. une vidéo générée retouchée dans CUT garde son morceau, sa génération et sa provenance', async () => {
    edited = (await upload(nova.token, { name: 'LUNE retouchée', from_video: generated.id })).data;
    assert.deepEqual([edited.origin, edited.song, edited.generationId, edited.editedFrom], ['cockpit', 'lune', generated.generationId, generated.id]);
    assert.equal(JSON.parse(get('SELECT edits FROM cockpit_generations WHERE id = ?', gen.id).edits)[0].videoId, edited.id);
    // Kara ne peut pas se servir d'une vidéo de Nova pour fabriquer du « Cockpit ».
    const stolen = (await upload(kara.token, { name: 'X', from_video: generated.id })).data;
    assert.equal(stolen.origin, ''); assert.equal(stolen.generationId, null);
  });

  await step('8. le cloud CUT range par catégorie et par morceau, chacun chez soi', async () => {
    const lib = (await call(nova.token, 'GET', '/cut/library')).data;
    const cockpit = lib.videos.filter((v) => v.origin === 'cockpit'), mine = lib.videos.filter((v) => v.origin !== 'cockpit');
    assert.deepEqual(cockpit.map((v) => v.id).sort(), [generated.id, edited.id].sort());
    assert.equal(mine.length, 2); assert.ok(cockpit.every((v) => v.songTitle === 'LUNE'));
    assert.deepEqual(lib.cockpit.map((s) => [s.key, s.count, s.status]), [['lune', 2, 'active']], 'les filtres par morceau viennent de la discographie');
    const libK = (await call(kara.token, 'GET', '/cut/library')).data;
    assert.ok(!libK.videos.some((v) => [generated.id, edited.id, manual.id].includes(v.id)), 'Kara ne voit pas les vidéos de Nova');
    assert.equal((await call(kara.token, 'DELETE', '/cut/library/' + generated.id)).status, 404);
  });

  await step('9. supprimer une vidéo générée garde ses sources et l’historique de sa génération', async () => {
    bgId = Number(run("INSERT INTO cut_backgrounds (user_id, name, stored_as, mime, size, created_at) VALUES (?, 'Film source', 'src-film', 'video/mp4', 1, ?)", nova.id, at).lastInsertRowid);
    const made = Number(run("INSERT INTO cut_videos (user_id, name, stored_as, size, phrase_id, format, made, origin, song, created_at) VALUES (?, 'LUNE - atelier', 'atelier-1', 1, ?, 'Clip + paroles', 1, 'cockpit', 'lune', ?)", nova.id, luneN.id, at).lastInsertRowid);
    const g = S.startGeneration(nova.id, { song: 'lune', phraseId: luneN.id, format: 'Clip + paroles' });
    run('UPDATE cut_videos SET generation_id = ? WHERE id = ?', g, made);
    S.finishGeneration(g, { videoId: made, sources: [bgId], recipe: { base: 'le départ de CUT', format: 'Clip + paroles' } });
    assert.equal((await call(nova.token, 'DELETE', '/cut/library/' + made)).status, 200);
    assert.ok(get('SELECT 1 FROM cut_backgrounds WHERE id = ?', bgId), 'la source reste dans la banque');
    const after = get('SELECT * FROM cockpit_generations WHERE id = ?', g);
    assert.equal(after.status, 'supprimee'); assert.deepEqual(JSON.parse(after.sources), [bgId]);
    // Une retouche supprimée ne change pas le statut de la vidéo d'origine.
    assert.equal((await call(nova.token, 'DELETE', '/cut/library/' + edited.id)).status, 200);
    const g2 = get('SELECT * FROM cockpit_generations WHERE id = ?', gen.id);
    assert.equal(g2.status, 'prete'); assert.ok(JSON.parse(g2.edits)[0].gone);
    const a = M.songAnalysis(nova.id, 'lune', 'Europe/Paris');
    assert.ok(a.generated.some((x) => x.id === g && x.status === 'supprimee' && x.sources === 1));
  });

  // Les publications de Nova : 12 vidéos LUNE prouvées (par leur phrase), deux formats, une vidéo à beaucoup de vues et sans engagement ;
  // 2 vidéos FEU prouvées ; une vidéo « #feu » que seule la légende rattache. Kara : une vidéo LUNE.
  const post = (who, f) => Number(run(`INSERT INTO cockpit_posts (user_id, network, url, caption, phrase_id, format, posted_at, views, likes, comments, shares, saves, ext_id, created_at)
    VALUES (?, 'tiktok', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, who, f.url, f.caption || '', f.phrase ?? null, f.format || '', f.at, f.views, f.likes ?? null, f.comments ?? null, f.shares ?? null, f.saves ?? null, f.ext ?? null, f.at).lastInsertRowid);
  const lunePosts = [];
  for (let i = 0; i < 12; i++) {
    const good = i % 2 === 0, views = good ? 3000 + i * 10 : 1000 + i * 10;
    lunePosts.push(post(nova.id, { url: `https://www.tiktok.com/@nova/video/${i}`, phrase: luneN.id, format: good ? 'Réplique → drop' : 'Clip + paroles', at: at - (3 + i) * DAY, views, likes: views / 10, comments: views / 100, shares: views / 100, saves: views / 50 }));
  }
  const weak = post(nova.id, { url: 'https://www.tiktok.com/@nova/video/weak', phrase: luneN.id, format: 'Univers visuel en série', at: at - 15.5 * DAY, views: 40000, likes: 0, comments: 0, shares: 0, saves: 0 });
  for (let i = 0; i < 2; i++) post(nova.id, { url: `https://www.tiktok.com/@nova/video/f${i}`, phrase: feuN.id, format: 'Clip + paroles', at: at - (20 + i) * DAY, views: 900, saves: 9 });
  const guess = post(nova.id, { url: 'https://www.tiktok.com/@nova/video/g', caption: 'ce soir #feu', ext: 'tiktok:g', at: at - 22 * DAY, views: 700 });
  post(kara.id, { url: 'https://www.tiktok.com/@kara/video/1', phrase: luneK.id, at: at - 5 * DAY, views: 123456 });

  await step('10. les chiffres de chaque morceau restent à lui, et chaque artiste n’a que les siens', async () => {
    const lune = (await call(nova.token, 'GET', '/cockpit/morceaux/lune?tz=Europe/Paris')).data, feu = M.songAnalysis(nova.id, 'feu', 'Europe/Paris');
    assert.equal(lune.stats.published, 13); assert.equal(feu.stats.published, 2);
    assert.equal(lune.stats.views, [...lunePosts.map((id) => get('SELECT views FROM cockpit_posts WHERE id = ?', id).views), 40000].reduce((a, b) => a + b, 0));
    assert.equal(feu.stats.views, 1800);
    assert.equal(lune.stats.watchTime, null); assert.match(lune.stats.unavailable, /TikTok/, 'ce que TikTok ne donne pas n’est pas inventé');
    const k = (await call(kara.token, 'GET', '/cockpit/morceaux/lune')).data;
    assert.equal(k.stats.published, 1); assert.equal(k.stats.views, 123456, 'LUNE de Kara ne mélange rien avec LUNE de Nova');
    const o = M.campaignsOverview(nova.id, 'Europe/Paris');
    assert.equal(o.songs.find((s) => s.key === 'lune').published, 13); assert.equal(o.songs.find((s) => s.key === 'feu').toConfirm, 1);
  });

  await step('11. une vidéo rattachée par sa seule légende est « à confirmer », jamais comptée ; l’artiste la confirme', async () => {
    let feu = M.songAnalysis(nova.id, 'feu', 'Europe/Paris');
    assert.deepEqual(feu.toConfirm.map((p) => [p.id, p.how]), [[guess, 'hashtag']]);
    assert.equal((await call(nova.token, 'PATCH', '/cockpit/posts/' + guess, { song: 'feu' })).status, 200);
    feu = M.songAnalysis(nova.id, 'feu', 'Europe/Paris');
    assert.equal(feu.toConfirm.length, 0); assert.equal(feu.stats.published, 3);
  });

  await step('12. les recettes d’un morceau : médianes, nombre de vidéos et fiabilité ; jamais sur moins de 3 vidéos', async () => {
    const lune = M.songAnalysis(nova.id, 'lune', 'Europe/Paris'), feu = M.songAnalysis(nova.id, 'feu', 'Europe/Paris');
    assert.equal(lune.best.format?.value, 'Réplique → drop');
    assert.ok(lune.best.format.n >= 3 && lune.best.format.confidence);
    for (const r of [...lune.recipes.reproduce, ...lune.recipes.drop, ...lune.recipes.leads]) assert.ok(r.n >= M.MIN_RECIPE && r.confidence, JSON.stringify(r));
    assert.ok(!Object.values(lune.best).some((b) => b && b.value === 'Univers visuel en série'), 'une seule vidéo ne fait pas une recette');
    assert.deepEqual([feu.recipes.reproduce, feu.recipes.drop, feu.best.format], [[], [], null]);
    assert.match(feu.summary, /Pas encore assez/);
    assert.equal(M.confidence({ effect: 1, n: 2 }, .3).level, 'trop peu');
  });

  await step('13. beaucoup de vues sans engagement : pas une bonne vidéo', async () => {
    const lune = M.songAnalysis(nova.id, 'lune', 'Europe/Paris');
    assert.ok(lune.weak.some((w) => w.url.endsWith('/weak')));
    assert.ok(!lune.best.video.url.endsWith('/weak'), 'la meilleure vidéo n’est pas celle qui a seulement des vues');
  });

  await step('14. l’apprentissage d’un morceau ne nourrit pas un autre morceau ni un autre artiste', async () => {
    assert.equal(M.songLearned(nova.id, 'lune', 'Europe/Paris').n, 13);
    assert.equal(M.songLearned(nova.id, 'feu', 'Europe/Paris').n, 3, 'FEU n’apprend que de ses 3 vidéos, rien des vidéos LUNE');
    assert.equal(M.songLearned(kara.id, 'lune', 'Europe/Paris').n, 0, 'Kara n’apprend rien des vidéos de Nova');
    assert.ok(M.songFormats(nova.id, 'feu', 'Europe/Paris').every((f) => f.n <= 3));
    const learned = M.songLearned(nova.id, 'lune', 'Europe/Paris'), r = M.recipeFor(learned, { format: 'Réplique → drop' });
    assert.match(r.base, /recette du morceau/); assert.ok(r.kept.some((t) => /Réplique/.test(t)));
    assert.match(M.recipeFor(M.songLearned(kara.id, 'lune', 'Europe/Paris'), {}).base, /pas encore assez/);
  });

  await step('15. les bilans à 24 h, 72 h et 7 jours viennent des relevés', async () => {
    const recent = lunePosts[1], postedAt = get('SELECT posted_at FROM cockpit_posts WHERE id = ?', recent).posted_at;
    S.snapPost(recent, { views: 500, saves: 5 }, postedAt + 24 * HOUR);
    S.snapPost(recent, { views: 900, saves: 9 }, postedAt + 72 * HOUR);
    S.snapPost(lunePosts[11], { views: 1 }, at); // plus de 10 jours : pas de relevé
    assert.equal(all('SELECT 1 FROM cockpit_post_snaps WHERE post_id = ?', lunePosts[11]).length, 0);
    const c = M.songAnalysis(nova.id, 'lune', 'Europe/Paris').checkpoints.all;
    assert.deepEqual(c.slice(0, 2).map((x) => [x.label, x.n, x.views]), [['24 h', 1, 500], ['72 h', 1, 900]]);
  });

  await step('16. chaque vidéo proposée dit son morceau, sa recette, les vidéos semblables et où la retrouver', async () => {
    const v = get('SELECT * FROM cut_videos WHERE id = ?', generated.id), why = M.explainVideos(nova.id, [v], 'Europe/Paris').get(v.id);
    assert.equal(why.song, 'LUNE'); assert.equal(why.cloud, `mes-videos?cockpit=1&v=${v.id}`); assert.equal(why.cut, `cut#reediter/${v.id}`);
    assert.ok(why.recipe.length); assert.equal(why.similar.format, 'Réplique → drop'); assert.ok(why.similar.n >= 5);
    assert.equal(M.explainVideos(nova.id, [get('SELECT * FROM cut_videos WHERE id = ?', manual.id)], 'Europe/Paris').size, 0, 'une vidéo à la main n’a pas de recette du Cockpit');
    // Le montage de l'atelier se relit dans CUT : son du CLOUD, réglages, fonds de la banque.
    const edit = P.cutEditOf({ track: { id: 7 }, passage: { start: 12, end: 27.5 }, genes: { length: '15', caps: 'oui' }, clips: [{ id: bgId, name: 'Film source' }], replica: null, title: 'LUNE' });
    assert.equal(edit.cloudTrack, 7); assert.equal(edit.prefs.duration, 15.5); assert.equal(edit.prefs.introOn, false);
    assert.deepEqual(edit.clips, [{ key: null, bg: bgId, name: 'Film source', zone: null }]);
    // Les coupes de l'atelier sont gardées : CUT rouvre les mêmes extraits, au même moment de chaque fond.
    const cuts = P.cutEditOf({ track: { id: 7 }, passage: { start: 12, end: 17 }, genes: {}, clips: [{ id: 999999, name: 'Pas dans la vidéo', zone: 12 }, { id: bgId, name: 'Film source', zone: 40 }], replica: null, title: 'LUNE',
      shots: [{ clip: { id: bgId }, in: 40, len: 2 }, { clip: { id: bgId }, in: 8.5, len: 3 }] });
    assert.deepEqual(cuts.manual, [{ t0: 0, t1: 2, clip: 0, from: 40 }, { t0: 2, t1: 5, clip: 0, from: 8.5 }]);
    assert.equal(cuts.prefs.filmContinue, false); assert.equal(cuts.prefs.batch, 'one');
    // Le style de l'atelier part avec : CUT ne garde rien du dernier montage fait à la main.
    const red = P.cutEditOf({ track: { id: 7 }, passage: { start: 12, end: 17 }, genes: { mode: 'word', font: 'Jersey 10' }, clips: [{ id: bgId, name: 'Film source' }], title: 'LUNE', hook: 'kara - LUNE',
      style: { color: '#ffffff', rhymeColor: '#ff2525', stack: true }, tree: { iFont: 'Anton', iSize: 80 }, replica: { film: { id: bgId, name: 'Film source' }, in: 3, len: 4, lines: [{ at: .5, text: 'Tu crois quoi ?' }], color: '#ff2525', volume: 1.2 },
      shots: [{ clip: { id: bgId }, in: 40, len: 5 }] });
    assert.deepEqual([red.prefs.hookOn, red.prefs.hook, red.prefs.lyricFont, red.prefs.stroke, red.prefs.wordStack, red.prefs.iFont, red.prefs.iSize, red.prefs.filmVol, red.prefs.introClip],
      [true, 'kara - LUNE', 'Jersey 10', 4, false, 'Anton', 80, 120, 0]);
    assert.deepEqual(cuts.clips, [{ key: null, bg: bgId, name: 'Film source', zone: null }], 'seulement les fonds des coupes, CUT n’en retélécharge pas d’autres');
    // Une vidéo d'avant (sans coupes gardées) : elles sont retrouvées dans les moments notés, la réplique (notée en dernier) écartée.
    const before = Number(run("INSERT INTO cut_videos (user_id, name, stored_as, size, made, origin, edit, created_at) VALUES (?, 'avant', 'avant-1', 1, 1, 'cockpit', ?, ?)", nova.id,
      JSON.stringify({ ...cuts, look: undefined, clips: [{ key: null, bg: 999999, name: 'Pas dans la vidéo', zone: 12 }, ...cuts.clips], manual: null, prefs: { introOn: true, introClip: 1 } }), at).lastInsertRowid);
    X.noteUses(nova.id, before, [{ id: bgId, from: 40, to: 42 }, { id: bgId, from: 8.5, to: 11.5 }, { id: bgId, from: 100, to: 103 }], at);
    const back = (await call(nova.token, 'GET', `/cut/library/${before}/edit`)).data;
    assert.deepEqual(back.manual, [{ t0: 0, t1: 2, clip: 0, from: 40 }, { t0: 2, t1: 5, clip: 0, from: 8.5 }]); assert.equal(back.prefs.filmContinue, false);
    assert.deepEqual(back.clips.map((c) => c.bg), [bgId]); assert.equal(back.prefs.introClip, 0);
  });

  await step('17. pause : plus rien de généré ni proposé, rien d’effacé ; reprise : tout revient', async () => {
    await call(nova.token, 'PUT', '/cockpit/morceaux/lune', { status: 'pause' });
    await assert.rejects(P.make(nova.id, { phraseId: luneN.id, format: 'Clip + paroles', day: '2026-12-03', account: '' }), /pas en campagne/);
    const plan = (await call(nova.token, 'GET', '/cockpit?tz=Europe/Paris')).data;
    assert.ok([...plan.plan.items, ...plan.toMount].every((i) => !i.phraseId && !i.videoId), 'rien n’est proposé');
    const lune = M.songAnalysis(nova.id, 'lune', 'Europe/Paris');
    assert.equal(lune.campaign.status, 'pause'); assert.equal(lune.stats.published, 13); assert.ok(lune.generated.length >= 2);
    assert.ok((await call(nova.token, 'GET', '/cut/library')).data.videos.some((v) => v.id === generated.id), 'les vidéos générées restent dans le cloud');
    assert.equal(lune.campaign.log[0].status, 'pause');
    await call(nova.token, 'PUT', '/cockpit/morceaux/lune', { status: 'active' });
    assert.ok([...(await call(nova.token, 'GET', '/cockpit?tz=Europe/Paris')).data.plan.items].some((i) => i.phraseId || i.videoId));
  });

  await step('18. migration : les vidéos de l’atelier d’avant passent dans « Générées par Cockpit », le pilote garde ses morceaux', async () => {
    const old = await account('ancien', 'founder');
    run("INSERT INTO cockpit_songs (user_id, key, title, released, last_day) VALUES (?, 'nuit', 'NUIT', '2026-01-02', '2026-01-02')", old.id);
    const project = run("INSERT INTO sound_projects (user_id, title, kind, created_at) VALUES (?, 'EP', '', ?)", old.id, at).lastInsertRowid;
    run("INSERT INTO sound_tracks (project_id, title, lyrics, created_at) VALUES (?, 'NUIT', '[00:01.00] <00:01.00>La <00:01.30>nuit <00:01.60>me <00:01.90>garde', ?)", project, at);
    run("INSERT INTO cockpit_phrases (user_id, title, text, created_at) VALUES (?, 'NUIT', 'La nuit me garde', ?)", old.id, at);
    const ph = get('SELECT id FROM cockpit_phrases WHERE user_id = ?', old.id).id;
    const v = Number(run("INSERT INTO cut_videos (user_id, name, stored_as, size, phrase_id, format, made, created_at) VALUES (?, 'NUIT - ONIRIQUE CUT', 'old-1', 1, ?, 'Clip + paroles', 1, ?)", old.id, ph, at).lastInsertRowid);
    const hand = Number(run("INSERT INTO cut_videos (user_id, name, stored_as, size, created_at) VALUES (?, 'À la main', 'old-2', 1, ?)", old.id, at).lastInsertRowid);
    S.backfill(); S.backfill();
    const row = get('SELECT * FROM cut_videos WHERE id = ?', v);
    assert.deepEqual([row.origin, row.song], ['cockpit', 'nuit']); assert.ok(row.generation_id);
    assert.equal(all('SELECT 1 FROM cockpit_generations WHERE video_id = ? AND user_id = ?', v, old.id).length, 1, 'une seule génération, même relancée');
    assert.equal(get('SELECT origin FROM cut_videos WHERE id = ?', hand).origin, '', 'une vidéo à la main reste à la main');
    const o = M.campaignsOverview(old.id, 'Europe/Paris');
    assert.equal(o.songs.find((s) => s.key === 'nuit').status, 'active'); assert.equal(o.reprise, true);
  });
  console.log('Morceaux en campagne : tout va bien.');
} finally {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
