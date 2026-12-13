// Les six systèmes de carrière du Cockpit : laboratoire IA, directeur de sortie, mon audience, recyclage des contenus, créateurs & UGC, réseau
// professionnel ; chacun seul, puis reliés, et isolés d'un artiste à l'autre. Base jetable : node test/carriere.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-carriere-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test' });
const { createApp } = await import('../src/app.js');
const { run, get, all, setSetting } = await import('../src/db.js');
const { outbox } = await import('../src/mail.js');
const E = await import('../src/experiences.js');
const P = await import('../src/pilote.js');
const S = await import('../src/sorties.js');
const A = await import('../src/audience.js');
const V = await import('../src/variantes.js');
const N = await import('../src/reseau.js');
const { releasePlanOf } = await import('../src/conseils.js');
const { localNow } = await import('../src/cut.js');

const DAY = 864e5, TZ = 'Europe/Paris', today = localNow(Date.now(), TZ).day;
const shift = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * DAY).toISOString().slice(0, 10);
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
const phrase = (u, title, text, at, extra = {}) => Number(run('INSERT INTO cockpit_phrases (user_id, title, text, created_at, at, score, note) VALUES (?, ?, ?, ?, ?, ?, ?)', u, title, text, Date.now(), at, extra.score ?? 60, extra.note ?? 5).lastInsertRowid);

try {
  const nova = await account('nova', 'founder'), kara = await account('kara', 'vip'), simple = await account('simple');
  for (const u of [nova.id, kara.id]) for (const [key, title] of [['lune', 'LUNE'], ['soleil', 'SOLEIL'], ['nuit', 'NUIT']])
    run('INSERT INTO cockpit_songs (user_id, key, title, released, last_day) VALUES (?, ?, ?, ?, ?)', u, key, title, '2026-01-10', '2026-01-10');
  await call(nova.token, 'PUT', '/cockpit/morceaux/lune', { status: 'active' });
  const p1 = phrase(nova.id, 'LUNE', 'la lune me parle encore', 10, { note: 8 }), p2 = phrase(nova.id, 'LUNE', 'personne voit ce que je vois', 95, { note: 7 }), p3 = phrase(nova.id, 'LUNE', 'je reviens toujours ici', 170, { note: 6 });

  // ——— PHASE 1 : laboratoire IA ———
  await step('1. labo : modes et plafond réglables, manuel n’applique rien, isolé par artiste', async () => {
    assert.equal((await call(simple.token, 'GET', '/cockpit/experiences')).status, 403);
    assert.equal((await call(nova.token, 'PUT', '/cockpit/labo', { mode: 'fou', cap: 3 })).status, 400);
    assert.equal((await call(nova.token, 'PUT', '/cockpit/labo', { mode: 'manuel', cap: 99 })).status, 400);
    assert.equal((await call(nova.token, 'PUT', '/cockpit/labo', { mode: 'manuel', cap: 4 })).status, 200);
    const created = await call(nova.token, 'POST', '/cockpit/experiences', { song: 'lune', gene: 'accroche', value: 'nouvelle', why: 'Mes vidéos reprennent toujours la même phrase.' });
    assert.equal(created.data.status, 'proposee', 'en manuel, l’hypothèse reste à tester');
    assert.equal(E.forGeneration(nova.id, 'lune'), null);
    assert.equal((await call(nova.token, 'POST', `/cockpit/experiences/${created.data.id}/accept`)).status, 409, 'manuel : l’atelier ne l’applique pas, donc pas « en cours »');
    assert.equal((await call(kara.token, 'GET', '/cockpit/experiences')).data.experiments.length, 0);
    assert.equal((await call(kara.token, 'POST', '/cockpit/experiences', { song: 'lune', gene: 'pace', value: '1' })).status, 400, 'pas en campagne chez Kara');
  });

  await step('2. labo : en assisté, l’hypothèse de l’artiste part à l’atelier ; plafond respecté ; catégories', async () => {
    await call(nova.token, 'PUT', '/cockpit/labo', { mode: 'assiste', cap: 4 });
    const e = get("SELECT id FROM cockpit_experiments WHERE user_id = ? AND status = 'proposee' AND gene = 'accroche'", nova.id);
    assert.equal((await call(nova.token, 'POST', `/cockpit/experiences/${e.id}/accept`)).status, 200);
    const g = E.forGeneration(nova.id, 'lune');
    assert.deepEqual([g.gene, g.value], ['accroche', 'nouvelle']);
    const list = (await call(nova.token, 'GET', '/cockpit/experiences?tz=' + TZ)).data;
    const x = list.experiments.find((y) => y.id === e.id);
    assert.equal(x.category, 'en-cours'); assert.equal(x.sourceText, 'Ton hypothèse'); assert.equal(x.planned, 6); assert.ok(list.params.passage && list.params.format && list.params.accroche);
    await call(nova.token, 'PUT', '/cockpit/labo', { mode: 'assiste', cap: 0 });
    assert.equal(E.forGeneration(nova.id, 'lune'), null, 'plafond à 0 : plus aucune vidéo d’essai');
    await call(nova.token, 'PUT', '/cockpit/labo', { mode: 'assiste', cap: 4 });
  });

  await step('3. labo : le réglage testé change vraiment ce que l’atelier monte, et n’est noté que s’il est appliqué', () => {
    // Accroche : une phrase jamais servie remplace la phrase prévue.
    run("INSERT INTO cut_videos (user_id, name, stored_as, size, duration, made, phrase_id, created_at) VALUES (?, 'v', 'a1', 1, 15, 1, ?, ?)", nova.id, p1, Date.now());
    const spot = (ph) => ph.at, ph1 = get('SELECT * FROM cockpit_phrases WHERE id = ?', p1);
    const fresh = P.phraseFor(nova.id, ph1, { gene: 'accroche', value: 'nouvelle' }, spot, 200);
    assert.ok(fresh && fresh.id !== p1, 'une autre phrase, jamais servie');
    // Passage : la phrase prise dans le bon tiers du morceau.
    assert.equal(P.phraseFor(nova.id, ph1, { gene: 'passage', value: 'fin' }, spot, 200).id, p3);
    assert.equal(P.phraseFor(nova.id, ph1, { gene: 'passage', value: 'debut' }, spot, 200).id, p1, 'déjà au début : la phrase prévue');
    // Ce qui est noté sur la vidéo : seulement ce qui a été appliqué.
    assert.ok(P.appliedTest({ gene: 'pace', value: '1' }, { genes: { pace: '1' } }));
    assert.equal(P.appliedTest({ gene: 'black', value: '2' }, { genes: {} }), null, 'réglage de réplique retiré faute de réplique : pas noté');
    assert.equal(P.appliedTest({ gene: 'format', value: 'Réplique → drop' }, { genes: {}, format: 'Clip + paroles' }), null, 'format remplacé : pas noté');
    assert.ok(P.appliedTest({ gene: 'accroche', value: 'nouvelle' }, { genes: {}, swapped: true }));
    assert.equal(P.appliedTest({ gene: 'accroche', value: 'nouvelle' }, { genes: {}, swapped: false }), null);
  });

  await step('4. labo : historique relu, un essai conclu ne revient pas ; mode automatique dans le plafond', async () => {
    const e = get("SELECT * FROM cockpit_experiments WHERE user_id = ? AND status = 'acceptee'", nova.id);
    run("UPDATE cockpit_experiments SET status = 'terminee', result = ?, ended_at = ? WHERE id = ?", JSON.stringify({ sure: true, verdict: 'mieux', text: '+20 % de qualité : un écart net' }), Date.now(), e.id);
    assert.ok(E.testedOf(nova.id).some((t) => t.choix === 'accroche=nouvelle'));
    assert.equal((await call(nova.token, 'GET', '/cockpit/experiences?tz=' + TZ)).data.experiments.find((x) => x.id === e.id).category, 'terminee');
    // Les 8 dernières vidéos sur 3 phrases : la règle proposerait une accroche nouvelle, mais c'est déjà conclu.
    for (let k = 0; k < 8; k++) run("INSERT INTO cockpit_generations (id, user_id, song, phrase_id, status, via, created_at, updated_at) VALUES (?, ?, 'lune', ?, 'prete', 'atelier', ?, ?)", 'gx' + k, nova.id, [p1, p2][k % 2], Date.now() - k, Date.now());
    E.propose(nova.id, TZ);
    assert.ok(!all("SELECT * FROM cockpit_experiments WHERE user_id = ? AND gene = 'accroche' AND status = 'proposee'", nova.id).length, 'pas de test déjà fait');
    run("UPDATE cockpit_experiments SET result = ? WHERE id = ?", JSON.stringify({ sure: false, verdict: 'egal' }), e.id);
    run('UPDATE cockpit_experiments SET ended_at = ? WHERE id = ?', Date.now() - 70 * DAY, e.id);
    await call(nova.token, 'PUT', '/cockpit/labo', { mode: 'auto', cap: 4 });
    E.propose(nova.id, TZ);
    const auto = get("SELECT * FROM cockpit_experiments WHERE user_id = ? AND status = 'acceptee'", nova.id);
    assert.ok(auto && auto.auto === 1 && auto.gene === 'accroche', 'à approfondir, 60 jours passés : relancée seule en automatique');
    await call(nova.token, 'POST', `/cockpit/experiences/${auto.id}/stop`);
    await call(nova.token, 'PUT', '/cockpit/labo', { mode: 'assiste', cap: 6 });
  });

  // ——— PHASE 2 : directeur de sortie ———
  let rel;
  await step('5. sortie : une seule table, fiche complète validée, isolée', async () => {
    rel = (await call(nova.token, 'POST', '/cockpit/releases', { title: 'LUNE', day: shift(today, 20) })).data;
    assert.equal((await call(nova.token, 'GET', '/cockpit/sorties?tz=' + TZ)).data.releases.length, 1);
    assert.equal((await call(kara.token, 'GET', `/cockpit/sorties/${rel.id}`)).status, 404);
    assert.equal((await call(nova.token, 'PATCH', `/cockpit/sorties/${rel.id}`, { tracks: ['lune', 'inconnu'] })).status, 400, 'morceaux de la discographie seulement');
    assert.equal((await call(nova.token, 'PATCH', `/cockpit/sorties/${rel.id}`, { kind: 'cassette' })).status, 400);
    const r = await call(nova.token, 'PATCH', `/cockpit/sorties/${rel.id}?tz=${TZ}`, { kind: 'ep', tracks: ['lune', 'soleil', 'nuit'], focus: 'lune', goal: 'fideliser', budget: 200, cover: 'https://img.test/c.jpg', distribution: 'envoyee', universe: 'Nuit bleue' });
    assert.equal(r.status, 200); assert.deepEqual(r.data.tracks, ['lune', 'soleil', 'nuit']);
    assert.equal((await call(nova.token, 'PATCH', `/cockpit/sorties/${rel.id}`, { cover: 'javascript:alert(1)' })).status, 400);
  });

  await step('6. sortie : chronologie adaptée (type, morceaux, objectif, budget), étapes déplacées et cochées, date changée', async () => {
    const d = (await call(nova.token, 'GET', `/cockpit/sorties/${rel.id}?tz=${TZ}`)).data, keys = d.timeline.map((s) => s.key);
    assert.equal(d.timeline.find((s) => s.key === 'prepa').when, shift(rel.day, -42), 'un EP se prépare 6 semaines avant');
    assert.ok(keys.includes('pub') && keys.includes('pub-prepa') && keys.includes('titre-soleil') && keys.includes('titre-nuit') && keys.includes('catalogue'));
    assert.equal(d.timeline.find((s) => s.key === 'pitch').when, shift(rel.day, -14));
    let t = (await call(nova.token, 'POST', `/cockpit/sorties/${rel.id}/etapes/textes?tz=${TZ}`, { day: shift(rel.day, -12), done: true })).data.timeline;
    assert.equal(t.find((s) => s.key === 'textes').when, shift(rel.day, -12)); assert.equal(t.find((s) => s.key === 'textes').state, 'faite');
    await call(nova.token, 'PATCH', `/cockpit/sorties/${rel.id}`, { day: shift(today, 27) });
    t = (await call(nova.token, 'GET', `/cockpit/sorties/${rel.id}?tz=${TZ}`)).data.timeline;
    assert.equal(t.find((s) => s.key === 'textes').when, shift(shift(today, 27), -12), 'le décalage suit la nouvelle date');
    assert.equal((await call(nova.token, 'POST', `/cockpit/sorties/${rel.id}/etapes/rien`, { done: true })).status, 404);
    // Le plan du guide lit le même calendrier (une seule chronologie).
    assert.equal(releasePlanOf({ id: rel.id }, today).find((s) => s.key === 'textes').done, true);
    assert.equal(releasePlanOf({ title: 'LUNE', day: '2026-12-30' }, '2026-12-04').find((s) => /Spotify/.test(s.title)).when, '2026-12-16');
  });

  await step('7. sortie : préparation honnête et Smartlink existant (pas de second lien)', async () => {
    let d = (await call(nova.token, 'GET', `/cockpit/sorties/${rel.id}?tz=${TZ}`)).data.readiness;
    const item = (k) => d.items.find((i) => i.key === k);
    assert.equal(item('distribution').ok, false, 'envoyée n’est pas confirmée'); assert.equal(item('cover').ok, true); assert.equal(item('smartlink').ok, false);
    assert.equal(item('pitch').declared, true);
    run('INSERT INTO link_pages (user_id, handle, data, updated_at) VALUES (?, ?, ?, ?)', nova.id, 'nova', JSON.stringify({ links: [{ id: 'l1', label: 'LUNE', url: 'https://open.spotify.com/album/x', kind: 'music', on: true }] }), Date.now());
    assert.equal((await call(nova.token, 'PATCH', `/cockpit/sorties/${rel.id}`, { linkId: 'zz' })).status, 400, 'un lien qui n’est pas sur sa page');
    assert.equal((await call(kara.token, 'GET', '/cockpit/sorties')).data.smartlink.page, null, 'Kara ne voit pas la page de Nova');
    await call(nova.token, 'PATCH', `/cockpit/sorties/${rel.id}`, { linkId: 'l1', distribution: 'confirmee', checks: { metadata: true } });
    d = (await call(nova.token, 'GET', `/cockpit/sorties/${rel.id}?tz=${TZ}`)).data.readiness;
    assert.equal(item('smartlink').ok, true); assert.equal(item('distribution').ok, true); assert.equal(item('metadata').ok, true); assert.equal(item('pitch').ok, false);
    assert.ok(d.score > 0 && d.score < 100 && d.missing.includes('Pitch Spotify fait'));
  });

  await step('8. sortie : bilan (vues avant/après, clics du lien ≠ écoutes) et rappels aux échéances, une fois', async () => {
    const day = shift(today, -10);
    await call(nova.token, 'PATCH', `/cockpit/sorties/${rel.id}`, { day });
    for (const [k, v] of [[-5, 1000], [-3, 1200], [2, 3000], [4, 2600], [6, 2800]]) run("INSERT INTO cockpit_posts (user_id, network, url, posted_at, views, format, song, created_at) VALUES (?, 'tiktok', ?, ?, ?, 'Clip + paroles', 'lune', ?)", nova.id, 'u' + k, Date.parse(shift(day, k) + 'T15:00:00Z'), v, Date.now());
    run("INSERT INTO link_stats (user_id, link_id, day, n) VALUES (?, 'l1', ?, 7), (?, '', ?, 40)", nova.id, shift(day, 1), nova.id, shift(day, 1));
    run('INSERT INTO cockpit_audience (user_id, day, spotify) VALUES (?, ?, 500), (?, ?, 700)', nova.id, shift(day, -3), nova.id, shift(day, 5));
    const b = (await call(nova.token, 'GET', `/cockpit/sorties/${rel.id}?tz=${TZ}`)).data.review;
    assert.equal(b.before.posts, 2); assert.equal(b.after.posts, 3); assert.equal(b.after.medianViews, 2800);
    assert.equal(b.smartlink.clicks, 7); assert.equal(b.smartlink.pageViews, 40); assert.match(b.smartlink.note, /pas des écoutes/);
    assert.equal(b.listeners.before.value, 500); assert.equal(b.listeners.after.value, 700);
    assert.ok(b.advice.some((a) => /font mieux/.test(a)));
    // Rappel : à 11 h heure de Paris, à J-7 d'une autre sortie, une seule fois par jour.
    const r2 = (await call(nova.token, 'POST', '/cockpit/releases', { title: 'NUIT', day: shift(today, 7) })).data;
    const at11 = Date.parse(today + 'T10:30:00Z') + (localNow(Date.parse(today + 'T10:30:00Z'), TZ).minutes >= 12 * 60 ? -3600_000 : 0);
    const sent = S.remindReleases(at11);
    assert.ok(sent.some((x) => x.release === r2.id), 'rappel envoyé');
    assert.ok(!S.remindReleases(at11).some((x) => x.release === r2.id), 'pas deux fois le même jour');
    await call(nova.token, 'DELETE', `/cockpit/releases/${r2.id}`);
  });

  // ——— PHASE 3 : mon audience ———
  await step('9. audience : import d’un export daté, saisie guidée, périodes seulement avec des données, rien d’inventé', async () => {
    const empty = (await call(kara.token, 'GET', '/cockpit/mon-audience?tz=' + TZ)).data;
    assert.equal(empty.series.length, 0); assert.equal(empty.insights.length, 0, 'sans données, aucun constat');
    assert.equal((await call(nova.token, 'POST', '/cockpit/mon-audience/import', { csv: 'foo;bar\n1;2' })).status, 400);
    const csv = ['date;new listeners;active listeners;light listeners;listeners', `${shift(today, -28)};100;400;150;900`, `${shift(today, -14)};120;405;170;950`, `${today};160;410;200;1000`].join('\n');
    const r = await call(nova.token, 'POST', '/cockpit/mon-audience/import', { csv, file: 'spotify.csv' });
    assert.equal(r.status, 200); assert.equal(r.data.saved, 12);
    assert.equal((await call(nova.token, 'PUT', '/cockpit/mon-audience/metric', { platform: 'spotify', metric: 'inventé', day: today, value: 1 })).status, 400);
    assert.equal((await call(nova.token, 'PUT', '/cockpit/mon-audience/metric', { platform: 'tiktok', metric: 'followers', day: today, value: 5000 })).status, 200);
    const a = (await call(nova.token, 'GET', '/cockpit/mon-audience?tz=' + TZ)).data, nw = a.series.find((s) => s.platform === 'spotify' && s.metric === 'new');
    assert.equal(nw.periods[28].pct, 60); assert.ok(!nw.periods[90], 'pas de 3 mois sans données à 3 mois');
    assert.ok(nw.sources[0].includes('spotify.csv'));
    assert.ok(a.insights.some((i) => i.id === 'nouveaux'), 'nouveaux en hausse, actifs stables');
    assert.ok(!a.series.some((s) => s.platform === 'total'), 'jamais de total entre plateformes');
    assert.equal((await call(kara.token, 'GET', '/cockpit/mon-audience')).data.series.length, 0, 'isolé');
    const pays = await call(nova.token, 'POST', '/cockpit/mon-audience/import', { csv: 'country,listeners\nFR,300\nBE,50', day: shift(today, -7) });
    assert.equal(pays.data.saved, 2);
    await call(nova.token, 'POST', '/cockpit/mon-audience/import', { csv: 'country,listeners\nFR,420\nBE,52', day: today });
    assert.ok((await call(nova.token, 'GET', '/cockpit/mon-audience')).data.insights.some((i) => i.id === 'lieu-pays:FR'));
  });

  // ——— PHASE 4 : recyclage ———
  let parent;
  await step('10. variantes : vraiment différentes, même morceau, contrôle de répétition, filiation, l’atelier les monte d’abord', async () => {
    parent = Number(run(`INSERT INTO cut_videos (user_id, name, stored_as, size, duration, made, origin, phrase_id, song, format, caption, detail, created_at) VALUES (?, 'LUNE - la lune', 'par1', 1, 18, 1, 'cockpit', ?, 'lune', 'Univers visuel en série', '#rap #lune #nuit #bleu #fr #vibes #x', ?, ?)`,
      nova.id, p1, JSON.stringify({ genes: { mode: 'word', font: 'Anton', frame: '43', place: 'bottom', size: '100', caps: 'non', rhyme: 'non', length: '20', pace: '2', black: '0', cold: 'non', transition: 'cut' } }), Date.now()).lastInsertRowid);
    assert.equal((await call(kara.token, 'POST', `/cockpit/variantes/${parent}`, { kinds: ['court'] })).status, 404, 'la vidéo d’un autre');
    assert.equal((await call(nova.token, 'POST', `/cockpit/variantes/${parent}`, { kinds: ['court', 'texte', 'accroche', 'fin'] })).status, 400, '3 au plus');
    const r = (await call(nova.token, 'POST', `/cockpit/variantes/${parent}`, { kinds: ['court', 'texte', 'accroche'], platform: 'reels' })).data;
    assert.equal(r.queued.length, 3);
    const court = r.queued.find((q) => q.kind === 'court').genes;
    assert.equal(court.length, '12'); assert.equal(court.pace, '1'); assert.equal(court.place, 'middle', 'jamais de texte en bas (zones de sécurité)'); assert.equal(court.font, 'Anton', 'le reste de la recette gagnante est gardé');
    const gens = all("SELECT * FROM cockpit_generations WHERE user_id = ? AND via = 'variante'", nova.id);
    assert.ok(gens.every((g) => g.song === 'lune' && g.status === 'demandee'));
    assert.notEqual(gens.find((g) => JSON.parse(g.recipe).variant.kind === 'accroche').phrase_id, p1, 'une autre accroche');
    const again = (await call(nova.token, 'POST', `/cockpit/variantes/${parent}`, { kinds: ['court'] })).data;
    assert.equal(again.queued.length, 0); assert.match(again.skipped[0].why, /Trop proche/);
    // L'atelier prend la variante avant l'avance du plan, sans jour de publication.
    run('INSERT INTO cockpit_settings (user_id, pilot, seen_at) VALUES (?, 1, ?) ON CONFLICT (user_id) DO UPDATE SET pilot = 1, seen_at = excluded.seen_at', nova.id, Date.now());
    let got = null;
    await P.workshop(Date.now(), async (_u, need) => { got = need; return 1; });
    assert.ok(got?.variant && got.day === null && got.variant.parent === parent);
  });

  await step('11. variantes : la variante garde son parent, se supprime sans lui, la légende suit la plateforme', async () => {
    const g = get("SELECT * FROM cockpit_generations WHERE user_id = ? AND via = 'variante' AND status = 'demandee' LIMIT 1", nova.id);
    const child = Number(run("INSERT INTO cut_videos (user_id, name, stored_as, size, duration, made, origin, song, parent_id, generation_id, created_at) VALUES (?, 'var', 'c1', 1, 12, 1, 'cockpit', 'lune', ?, ?, ?)", nova.id, parent, g.id, Date.now()).lastInsertRowid);
    run("UPDATE cockpit_generations SET status = 'prete', video_id = ? WHERE id = ?", child, g.id);
    const f = (await call(nova.token, 'GET', `/cockpit/variantes/${child}`)).data;
    assert.equal(f.ancestors[0].id, parent); assert.equal(f.video.parentId, parent);
    assert.equal((await call(nova.token, 'GET', `/cockpit/variantes/${parent}`)).data.variants.length, 3);
    assert.equal((await call(nova.token, 'GET', `/cockpit/variantes/${parent}`)).data.captions.shorts.split('#').length - 1, 3, 'Shorts : 3 hashtags au plus');
    assert.equal((await call(nova.token, 'GET', '/cut/library')).data.videos.find((v) => v.id === child).parentId, parent, 'la filiation se voit dans la bibliothèque CUT');
    assert.equal((await call(nova.token, 'DELETE', `/cut/library/${child}`)).status, 200);
    assert.ok(get('SELECT 1 FROM cut_videos WHERE id = ?', parent), 'le parent reste');
    const pending = get("SELECT id FROM cockpit_generations WHERE user_id = ? AND via = 'variante' AND status = 'demandee' LIMIT 1", nova.id);
    assert.equal((await call(kara.token, 'DELETE', `/cockpit/variantes/demande/${pending.id}`)).status, 404);
    assert.equal((await call(nova.token, 'DELETE', `/cockpit/variantes/demande/${pending.id}`)).status, 200);
    assert.equal(E.forGeneration(nova.id, 'lune'), null, 'les variantes ne déclenchent pas d’essai');
  });

  await step('11 bis. appli mobile : une vidéo commandée sans vidéo d’origine, sur un morceau en campagne, avec le dossier de fonds choisi', async () => {
    run("UPDATE cockpit_generations SET status = 'annulee' WHERE user_id = ? AND via = 'variante' AND status = 'demandee'", nova.id);
    const folder = Number(run("INSERT INTO cut_bg_folders (user_id, name, created_at) VALUES (?, 'Nuit', ?)", nova.id, Date.now()).lastInsertRowid);
    run("INSERT INTO cut_backgrounds (user_id, name, stored_as, mime, size, created_at, folder_id) VALUES (?, 'ville', 'bg1', 'video/mp4', 1, ?, ?)", nova.id, Date.now(), folder);
    const got0 = await call(nova.token, 'GET', '/cut/commande'), view = got0.data;
    assert.equal(got0.status, 200, JSON.stringify(got0.data));
    assert.deepEqual(view.songs.map((s) => s.key), ['lune'], 'seulement les morceaux en campagne');
    assert.equal(view.folders[0].name, 'Nuit'); assert.equal(view.folders[0].count, 1); assert.ok(view.atelier);
    assert.equal((await call(kara.token, 'POST', '/cut/commande', { phraseId: p1 })).status, 404, 'la phrase d’un autre');
    assert.equal((await call(nova.token, 'POST', '/cut/commande', { phraseId: p1, folder: 'Inconnu' })).status, 400);
    assert.equal((await call(simple.token, 'GET', '/cut/commande')).status, 403);
    assert.equal((await call(nova.token, 'POST', '/cut/commande', { phraseId: p1, folder: 'Nuit' })).status, 201);
    assert.equal((await call(nova.token, 'GET', '/cut/commande')).data.orders[0].status, 'demandee');
    let got = null;
    await P.workshop(Date.now() + 11 * 60_000, async (_u, need) => { got = need; return 1; });
    assert.ok(got?.variant && got.variant.parent === null && got.variant.folder === 'Nuit' && got.phraseId === p1 && got.format === 'Univers visuel en série');
    run("UPDATE cockpit_settings SET pilot = 0 WHERE user_id = ?", nova.id);
    assert.equal((await call(nova.token, 'POST', '/cut/commande', { phraseId: p1 })).status, 409, 'atelier éteint : on le dit');
    run("UPDATE cockpit_settings SET pilot = 1 WHERE user_id = ?", nova.id);
    run("UPDATE cockpit_generations SET status = 'annulee' WHERE user_id = ? AND via = 'variante' AND status = 'demandee'", nova.id);
  });

  // ——— PHASES 5 et 6 : créateurs & UGC, réseau professionnel ———
  await step('12. UGC : jamais rattachée sur un simple nom, son officiel reconnu, confirmation et correction par l’artiste', async () => {
    run("INSERT INTO cockpit_posts (user_id, network, url, posted_at, views, song, music_id, created_at) VALUES (?, 'tiktok', 'own1', ?, 900, 'lune', '7300000000000000001', ?)", nova.id, Date.now() - 5 * DAY, Date.now());
    const a = await call(nova.token, 'POST', '/cockpit/ugc', { url: 'https://www.tiktok.com/@lea.danse/video/7400000000000000001?lang=fr', title: 'trop fort LUNE de nova', views: 4000, likes: 600, comments: 20, shares: 10, day: shift(today, -3) });
    const id1 = a.data.results[0].id;
    let u = get('SELECT * FROM cockpit_ugc WHERE id = ?', id1);
    assert.equal(u.song, null); assert.equal(u.suggested, 'lune'); assert.equal(u.confidence, 'inconnu'); assert.equal(u.handle, 'lea.danse');
    const b = await call(nova.token, 'POST', '/cockpit/ugc', { url: 'https://www.tiktok.com/@lea.danse/video/7400000000000000002', sound: 'https://www.tiktok.com/music/LUNE-7300000000000000001', views: 2500, likes: 300, day: shift(today, -1) });
    u = get('SELECT * FROM cockpit_ugc WHERE id = ?', b.data.results[0].id);
    assert.equal(u.song, 'lune'); assert.equal(u.confidence, 'officiel');
    assert.equal((await call(nova.token, 'POST', '/cockpit/ugc', { url: 'https://www.tiktok.com/@lea.danse/video/7400000000000000002' })).data.results[0].existed, true, 'pas de doublon');
    assert.equal((await call(kara.token, 'PATCH', `/cockpit/ugc/${id1}`, { song: 'lune' })).status, 404);
    assert.equal((await call(nova.token, 'PATCH', `/cockpit/ugc/${id1}`, { song: 'lune' })).data.confidence, 'verifie');
    assert.equal((await call(nova.token, 'PATCH', `/cockpit/ugc/${id1}`, { song: 'soleil' })).data.songTitle, 'SOLEIL', 'correction');
    assert.equal((await call(nova.token, 'PATCH', `/cockpit/ugc/${id1}`, { song: 'lune', rights: 'reference' })).data.rightsText, 'Gardée comme référence');
    assert.equal((await call(nova.token, 'PATCH', `/cockpit/ugc/${id1}`, { rights: 'volee' })).status, 400);
    const v = (await call(nova.token, 'GET', '/cockpit/ugc')).data;
    assert.equal(v.bySong.find((s) => s.key === 'lune').videos, 2); assert.ok(v.searches.length && v.sources.tiktok.includes('Research API'));
    assert.equal(v.creators[0].analysed, 2); assert.equal(v.creators[0].songUses, 2); assert.equal(v.creators[0].confidence, 'faible');
    assert.ok(v.opportunities.some((o) => o.kind === 'createur') && v.opportunities.some((o) => o.kind === 'droits'));
    assert.equal((await call(kara.token, 'GET', '/cockpit/ugc')).data.ugc.length, 0);
    assert.equal((await call(nova.token, 'POST', '/cockpit/ugc/recherche-youtube', { song: 'lune' })).status, 400, 'sans chaîne reliée : dit honnêtement indisponible');
  });

  let lea;
  await step('13. réseau : le créateur rejoint les contacts sans doublon, pipeline, relance après 7 jours, jamais d’envoi', async () => {
    const id1 = get("SELECT id FROM cockpit_ugc WHERE user_id = ? AND url LIKE '%0001'", nova.id).id;
    const c = await call(nova.token, 'POST', `/cockpit/ugc/${id1}/contact`, {});
    assert.equal(c.status, 201); lea = c.data.contactId;
    assert.equal((await call(nova.token, 'POST', `/cockpit/ugc/${id1}/contact`, {})).data.existed, true);
    assert.equal(all('SELECT * FROM cockpit_ugc WHERE contact_id = ?', lea).length, 2, 'ses deux vidéos suivent');
    assert.equal((await call(nova.token, 'POST', '/cockpit/contacts', { name: 'Léa', platform: 'tiktok', handle: '@Lea.Danse' })).status, 409, 'même profil : la fiche existante');
    const media = (await call(nova.token, 'POST', '/cockpit/contacts', { name: 'Rap Mag', kind: 'media', company: 'Rap Mag', email: 'redac@rapmag.test', source: 'site du média', songs: ['lune'], releaseId: rel.id })).data;
    assert.equal(media.stage, 'a-contacter');
    assert.equal((await call(nova.token, 'POST', '/cockpit/contacts', { name: 'X', kind: 'espion' })).status, 400);
    assert.equal((await call(nova.token, 'POST', '/cockpit/contacts', { name: 'Y', email: 'pas-une-adresse' })).status, 400);
    const moved = (await call(nova.token, 'PATCH', `/cockpit/contacts/${media.id}?tz=${TZ}`, { stage: 'contacte' })).data;
    assert.equal(moved.lastContact, today, 'contacté aujourd’hui'); assert.equal(moved.status, 'en discussion', 'l’ancien statut suit');
    run('UPDATE cockpit_contacts SET last_contact = ? WHERE id = ?', shift(today, -8), media.id);
    const net = (await call(nova.token, 'GET', '/cockpit/reseau?tz=' + TZ)).data;
    assert.ok(net.followups.some((f) => /il y a 8 jours\. Aucune réponse enregistrée/.test(f.text)));
    assert.equal((await call(kara.token, 'GET', `/cockpit/contacts/${media.id}`)).status, 404);
    assert.equal((await call(kara.token, 'GET', '/cockpit/reseau')).data.contacts.length, 0);
    // La sortie voit le contact qui lui est associé.
    assert.equal((await call(nova.token, 'GET', `/cockpit/sorties/${rel.id}`)).data.contacts[0].name, 'Rap Mag');
    // Brouillon : sans relation inventée, rien n'est envoyé.
    const m = (await call(nova.token, 'POST', `/cockpit/contacts/${lea}/message`, { goal: 'autorisation', ugc: id1, song: 'lune' })).data;
    assert.match(m.draft, /Bonjour/); assert.match(m.draft, /sans ton accord/); assert.doesNotMatch(m.draft, /comme convenu|suite à notre/); assert.match(m.note, /Rien n’est envoyé/);
    assert.equal((await call(nova.token, 'POST', `/cockpit/contacts/${lea}/message`, { goal: 'spam' })).status, 400);
    assert.equal(N.draftOf({ goal: 'collab', contact: { name: 'Léa', stage: 'en-discussion' }, artist: 'nova' }).startsWith('Salut Léa'), true);
  });

  await step('14. réseau : fusion de deux fiches, suppression, ancien Cockpit compatible', async () => {
    const twin = (await call(nova.token, 'POST', '/cockpit/contacts', { name: 'Léa D.', notes: 'danseuse, Lyon', city: 'Lyon' })).data;
    assert.equal((await call(nova.token, 'POST', `/cockpit/contacts/${lea}/fusion`, { with: twin.id })).status, 200);
    const merged = (await call(nova.token, 'GET', `/cockpit/contacts/${lea}`)).data;
    assert.equal(merged.city, 'Lyon'); assert.match(merged.notes, /danseuse/); assert.ok(!get('SELECT 1 FROM cockpit_contacts WHERE id = ?', twin.id));
    assert.ok(merged.log.some((l) => /fusionnée/.test(l.text)));
    // L'ancienne saisie (statut à l'ancienne) marche toujours.
    const old = (await call(nova.token, 'POST', '/cockpit/contacts', { name: 'Graphiste', role: 'visuels', status: 'en cours' })).data;
    assert.equal(old.stage, 'confirmee');
    assert.equal((await call(nova.token, 'DELETE', `/cockpit/contacts/${old.id}`)).status, 200);
    assert.equal((await call(nova.token, 'DELETE', `/cockpit/contacts/${lea}`)).status, 200);
    assert.ok(get("SELECT 1 FROM cockpit_ugc WHERE user_id = ? AND url LIKE '%0001' AND contact_id IS NULL", nova.id), 'ses vidéos restent, sans créateur');
  });

  console.log('Systèmes de carrière du Cockpit : tout va bien.');
} finally {
  server.close();
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* Windows garde parfois la base ouverte */ }
}
process.exit(0);
