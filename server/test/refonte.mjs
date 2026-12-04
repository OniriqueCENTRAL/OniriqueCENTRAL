// La refonte du Cockpit : expériences acceptées par l'artiste et appliquées par l'atelier, publication officielle TikTok (réseau simulé),
// guide du jour, points, moments de la journée, hashtags appris, vidéos gardées. Base jetable : node test/refonte.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-refonte-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test' });
const { createApp } = await import('../src/app.js');
const { run, get, all, setSetting } = await import('../src/db.js');
const { outbox } = await import('../src/mail.js');
const { config } = await import('../src/config.js');
const E = await import('../src/experiences.js');
const T = await import('../src/tiktok.js');
const P = await import('../src/pilote.js');
const R = await import('../src/pilotregles.js');
const { momentOf, momentLabel } = await import('../src/periodes.js');
const { saveLessons } = await import('../src/apprentissage.js');
const { cockpitOf } = await import('../src/cockpit.js');
const { releasePlanOf, syncOf } = await import('../src/conseils.js');

const DAY = 864e5;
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
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(64)]);
const upload = async (token) => (await (await fetch(`${base}/api/cut/library?name=essai`, { method: 'POST', body: MP4, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'video/mp4' } })).json());
const step = async (name, fn) => { await fn(); console.log('  ok  ' + name); };

try {
  const nova = await account('nova', 'founder'), kara = await account('kara', 'vip'), simple = await account('simple');
  for (const [u, key, title] of [[nova.id, 'lune', 'LUNE'], [kara.id, 'lune', 'LUNE']]) run('INSERT INTO cockpit_songs (user_id, key, title, released, last_day) VALUES (?, ?, ?, ?, ?)', u, key, title, '2026-01-10', '2026-01-10');

  await step('1. moments de la journée : une seule définition', () => {
    assert.deepEqual([23, 2, 6, 12, 14, 15, 19, 22].map(momentOf), ['nuit', 'nuit', 'matin', 'midi', 'midi', 'après-midi', 'soir', 'soir']);
    assert.equal(momentLabel(23), 'Nuit (23 h–6 h)');
  });

  await step('2. hashtags : mots génériques, puis les films appris de l’artiste, plus de titres écrits en dur', () => {
    assert.equal(R.detectFormat({ caption: 'ok #spiderman' }), '', 'un titre de film n’est plus reconnu d’office');
    assert.equal(R.detectFormat({ caption: 'ok #movieedit' }), 'Réplique → drop');
    const learned = R.learnedFilmTags([{ caption: '#spiderman #rapfr', format: 'Réplique → drop', format_auto: 0 }, { caption: '#spiderman', format: 'Réplique → drop', format_auto: 0 }, { caption: '#lowpoly', format: 'Réplique → drop', format_auto: 1 }]);
    assert.deepEqual([...learned], ['spiderman']);
    assert.equal(R.detectFormat({ caption: 'ok #spiderman', learned }), 'Réplique → drop');
  });

  await step('3. points : seules les vidéos montées par l’artiste comptent, pas celles de l’atelier', async () => {
    const before = cockpitOf(nova.id, 'Europe/Paris').week.produced;
    run("INSERT INTO cut_videos (user_id, name, stored_as, size, duration, made, created_at) VALUES (?, 'atelier', 'x1', 1, 15, 1, ?)", nova.id, Date.now());
    assert.equal(cockpitOf(nova.id, 'Europe/Paris').week.produced, before, 'une vidéo de l’atelier ne rapporte rien');
    await upload(nova.token);
    assert.equal(cockpitOf(nova.id, 'Europe/Paris').week.produced, before + 1, 'une vidéo gardée dans le cloud compte');
  });

  await step('4. une vidéo de l’atelier gardée ne quitte pas le cloud ; les autres partent après 30 jours, leur histoire reste', async () => {
    const old = Date.now() - 40 * DAY, ins = (stored) => Number(run("INSERT INTO cut_videos (user_id, name, stored_as, size, duration, made, detail, created_at) VALUES (?, 'v', ?, 1, 15, 1, '{}', ?)", nova.id, stored, old).lastInsertRowid);
    const kept = ins('k1'), gone = ins('g1'), recent = Number(run("INSERT INTO cut_videos (user_id, name, stored_as, size, duration, made, detail, created_at) VALUES (?, 'v', 'r1', 1, 15, 1, '{}', ?)", nova.id, Date.now() - 20 * DAY).lastInsertRowid);
    assert.equal((await call(nova.token, 'POST', `/cockpit/pilot/${kept}/keep`, { keep: true })).status, 200);
    assert.equal((await call(kara.token, 'POST', `/cockpit/pilot/${gone}/keep`, {})).status, 404, 'pas la vidéo d’un autre');
    P.purge(nova.id);
    assert.ok(get('SELECT 1 FROM cut_videos WHERE id = ?', kept)); assert.ok(!get('SELECT 1 FROM cut_videos WHERE id = ?', gone)); assert.ok(get('SELECT 1 FROM cut_videos WHERE id = ?', recent), '20 jours : encore là');
  });

  await step('5. expériences : proposées pour un morceau en campagne, rien sans accord, une seule à la fois, isolées par artiste', async () => {
    saveLessons(nova.id, { understood: [], tests: [{ gene: 'pace', value: '1', why: 'coupes serrées' }, { gene: 'caps', value: 'oui', why: 'majuscules' }] });
    assert.equal(E.propose(nova.id, 'Europe/Paris'), 0, 'aucun morceau en campagne : rien');
    await call(nova.token, 'PUT', '/cockpit/morceaux/lune', { status: 'active' });
    assert.equal((await call(simple.token, 'GET', '/cockpit/experiences')).status, 403);
    const list = (await call(nova.token, 'GET', '/cockpit/experiences?tz=Europe/Paris')).data.experiments;
    assert.equal(list.length, 2); assert.ok(list.every((e) => e.status === 'proposee' && e.source === 'ia' && e.song === 'lune'));
    assert.equal((await call(nova.token, 'GET', '/cockpit/experiences')).data.experiments.length, 2, 'pas de doublon');
    assert.equal((await call(kara.token, 'GET', '/cockpit/experiences')).data.experiments.length, 0, 'rien chez Kara');
    assert.equal(E.forGeneration(nova.id, 'lune'), null, 'proposée n’est pas appliquée');
    const [a, b] = list;
    assert.equal((await call(kara.token, 'POST', `/cockpit/experiences/${a.id}/accept`)).status, 404);
    assert.equal((await call(nova.token, 'POST', `/cockpit/experiences/${a.id}/accept`)).status, 200);
    assert.equal((await call(nova.token, 'POST', `/cockpit/experiences/${b.id}/accept`)).status, 409, 'un seul réglage testé à la fois');
    assert.equal((await call(nova.token, 'POST', `/cockpit/experiences/${b.id}/refuse`)).status, 200);
    // Une vidéo sur trois : la première porte l'essai, les deux suivantes la recette.
    let k = 0;
    const gen = (exp) => run("INSERT INTO cockpit_generations (id, user_id, song, status, recipe, created_at, updated_at) VALUES (?, ?, 'lune', 'prete', ?, ?, ?)", 'g' + ++k, nova.id, JSON.stringify(exp ? { experiment: exp } : {}), Date.now() + 1000, Date.now());
    const first = E.forGeneration(nova.id, 'lune');
    assert.deepEqual([first.gene, first.value], [a.gene, a.value]);
    gen(first);
    assert.equal(E.forGeneration(nova.id, 'lune'), null); gen(null);
    assert.equal(E.forGeneration(nova.id, 'lune'), null); gen(null);
    assert.ok(E.forGeneration(nova.id, 'lune'), 'la quatrième porte à nouveau l’essai');
  });

  await step('6. bilan d’une expérience : en attente sous 3 vidéos, jamais « certain » sur peu de vidéos', () => {
    const e = get("SELECT * FROM cockpit_experiments WHERE user_id = ? AND status = 'acceptee'", nova.id);
    const gens = all('SELECT id, recipe FROM cockpit_generations WHERE user_id = ?', nova.id), testGen = gens.find((g) => JSON.parse(g.recipe).experiment).id, otherGen = gens.find((g) => !JSON.parse(g.recipe).experiment).id;
    const post = (id, gen, q) => ({ id, key: 'lune', proven: true, generation_id: gen, q });
    const xOf = (posts) => ({ tiktok: posts, quality: new Map(posts.map((p) => [p.id, { q: p.q }])) });
    assert.equal(E.resultOf(xOf([post(1, testGen, 1.5)]), e).verdict, 'attente');
    const few = E.resultOf(xOf([post(1, testGen, 1.5), post(2, testGen, 1.4), post(3, testGen, 1.6), post(4, otherGen, 1), post(5, otherGen, 1), post(6, otherGen, 1.1)]), e);
    assert.equal(few.verdict, 'mieux'); assert.equal(few.sure, false); assert.match(few.text, /à confirmer/);
  });

  await step('7. arrêter une expérience : retour à la recette, le bilan est gardé', async () => {
    const e = get("SELECT * FROM cockpit_experiments WHERE user_id = ? AND status = 'acceptee'", nova.id);
    assert.equal((await call(nova.token, 'POST', `/cockpit/experiences/${e.id}/stop`)).status, 200);
    assert.equal(E.forGeneration(nova.id, 'lune'), null);
    assert.ok(get('SELECT result FROM cockpit_experiments WHERE id = ?', e.id).result);
  });

  await step('8. TikTok non configuré : dit honnêtement indisponible, aucune connexion possible', async () => {
    const s = (await call(nova.token, 'GET', '/cockpit/tiktok')).data;
    assert.equal(s.configured, false); assert.equal(s.accounts.length, 0);
    assert.equal((await call(nova.token, 'POST', '/cockpit/tiktok/connect')).status, 503);
  });

  await step('9. TikTok officiel (réseau simulé) : connexion, règles, consentement, une seule publication, journal à la confirmation', async () => {
    Object.assign(config, { tiktokClientKey: 'cle-test', tiktokClientSecret: 'secret-test' });
    const calls = [];
    let status = 'PROCESSING_UPLOAD', privacy = ['FOLLOWER_OF_CREATOR', 'SELF_ONLY'];
    T.setHttp(async (url, opt) => {
      calls.push([url, opt.method, opt.headers?.['Content-Range'] || '']);
      const ok = (data) => new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (url.endsWith('/oauth/token/')) return ok({ open_id: 'open-nova', access_token: 'acc', refresh_token: 'ref', expires_in: 7200, refresh_expires_in: 15552000, scope: 'user.info.basic,video.publish' });
      if (url.endsWith('/creator_info/query/')) return ok({ data: { creator_username: 'nova', creator_nickname: 'Nova', privacy_level_options: privacy, comment_disabled: false, duet_disabled: true, stitch_disabled: false, max_video_post_duration_sec: 600 }, error: { code: 'ok' } });
      if (url.endsWith('/video/init/')) return ok({ data: { publish_id: 'pub-1', upload_url: 'https://upload.test/u' }, error: { code: 'ok' } });
      if (url === 'https://upload.test/u') return new Response('', { status: 201 });
      if (url.endsWith('/status/fetch/')) return ok({ data: { status, publicaly_available_post_id: [] }, error: { code: 'ok' } });
      if (url.endsWith('/oauth/revoke/')) return ok({});
      return new Response('{}', { status: 404 });
    });
    const url = new URL((await call(nova.token, 'POST', '/cockpit/tiktok/connect')).data.url);
    assert.equal(url.origin + url.pathname, 'https://www.tiktok.com/v2/auth/authorize/');
    assert.equal(url.searchParams.get('scope'), 'user.info.basic,video.publish');
    const back = await fetch(`${base}/api/cockpit/tiktok/callback?code=abc&state=${url.searchParams.get('state')}`, { redirect: 'manual' });
    assert.match(back.headers.get('location'), /tiktok=ok/);
    const stored = get('SELECT * FROM tiktok_accounts WHERE user_id = ?', nova.id);
    assert.equal(stored.username, 'nova'); assert.notEqual(stored.access_token, 'acc', 'jeton chiffré dans la base');
    assert.equal((await call(kara.token, 'GET', '/cockpit/tiktok')).data.accounts.length, 0, 'le compte reste à Nova');
    assert.match((await fetch(`${base}/api/cockpit/tiktok/callback?code=abc&state=faux`, { redirect: 'manual' })).headers.get('location'), /tiktok=erreur/);

    const creator = (await call(nova.token, 'GET', '/cockpit/tiktok/open-nova/creator')).data;
    assert.deepEqual(creator.privacy.map((p) => p.value), ['FOLLOWER_OF_CREATOR', 'SELF_ONLY']); assert.equal(creator.duetDisabled, true);
    const video = await upload(nova.token), body = { videoId: video.id, openId: 'open-nova', title: 'LUNE #rap', privacy: 'SELF_ONLY', allowComment: true, allowDuet: true, consent: true };
    assert.equal((await call(nova.token, 'POST', '/cockpit/tiktok/publish', { ...body, consent: false })).status, 400, 'jamais sans consentement');
    assert.equal((await call(nova.token, 'POST', '/cockpit/tiktok/publish', { ...body, privacy: '' })).status, 400, 'pas de confidentialité par défaut');
    assert.equal((await call(nova.token, 'POST', '/cockpit/tiktok/publish', { ...body, privacy: 'PUBLIC_TO_EVERYONE' })).status, 400, 'pas une confidentialité que TikTok ne permet pas');
    assert.equal((await call(nova.token, 'POST', '/cockpit/tiktok/publish', { ...body, commercial: { on: true } })).status, 400, 'contenu commercial à préciser');
    assert.equal((await call(nova.token, 'POST', '/cockpit/tiktok/publish', { ...body, commercial: { on: true, branded: true } })).status, 400, 'contenu de marque jamais privé');
    assert.equal((await call(kara.token, 'POST', '/cockpit/tiktok/publish', body)).status, 404, 'pas la vidéo d’un autre');
    const sent = await call(nova.token, 'POST', '/cockpit/tiktok/publish', body);
    assert.equal(sent.status, 202); assert.equal(sent.data.status, 'traitement');
    const init = JSON.parse(get('SELECT options FROM tiktok_publishes WHERE id = ?', sent.data.id).options);
    assert.equal(init.disable_comment, false); assert.equal(init.disable_duet, true, 'duos coupés quand TikTok les interdit'); assert.equal(init.disable_stitch, true, 'collage non coché : coupé');
    assert.ok(calls.some(([u, m, range]) => u === 'https://upload.test/u' && m === 'PUT' && range === `bytes 0-${MP4.length - 1}/${MP4.length}`));
    assert.equal((await call(nova.token, 'POST', '/cockpit/tiktok/publish', body)).status, 409, 'jamais deux fois');
    assert.ok(!get("SELECT 1 FROM cockpit_posts WHERE user_id = ? AND cut_video_id = ?", nova.id, video.id), 'pas au journal tant que TikTok n’a pas confirmé');
    status = 'PUBLISH_COMPLETE';
    await T.followUp(get('SELECT * FROM tiktok_publishes WHERE id = ?', sent.data.id));
    await T.followUp(get('SELECT * FROM tiktok_publishes WHERE id = ?', sent.data.id));
    assert.equal(all("SELECT 1 FROM cockpit_posts WHERE user_id = ? AND cut_video_id = ? AND network = 'tiktok'", nova.id, video.id).length, 1, 'une seule entrée au journal');
    assert.equal((await call(nova.token, 'GET', `/cockpit/tiktok/publish/${sent.data.id}`)).data.status, 'publiee');
    // Un échec de TikTok garde la raison en clair, et la vidéo peut repartir.
    const other = await upload(nova.token);
    status = 'PROCESSING_UPLOAD';
    const again = (await call(nova.token, 'POST', '/cockpit/tiktok/publish', { ...body, videoId: other.id })).data;
    status = 'FAILED';
    T.setHttp(((inner) => async (u, o) => (u.endsWith('/status/fetch/') ? new Response(JSON.stringify({ data: { status: 'FAILED', fail_reason: 'spam_risk_too_many_posts' }, error: { code: 'ok' } }), { status: 200 }) : inner(u, o)))(async (u, o) => new Response(JSON.stringify({ data: { publish_id: 'p2', upload_url: 'https://upload.test/u' }, error: { code: 'ok' } }), { status: u === 'https://upload.test/u' ? 201 : 200 })));
    await T.followUp(get('SELECT * FROM tiktok_publishes WHERE id = ?', again.id));
    const failed = (await call(nova.token, 'GET', `/cockpit/tiktok/publish/${again.id}`)).data;
    assert.equal(failed.status, 'echec'); assert.match(failed.error, /Limite de publications/);
    // Délier : le compte part, l'historique des publications reste.
    assert.equal((await call(nova.token, 'DELETE', '/cockpit/tiktok/open-nova')).status, 200);
    assert.equal(all('SELECT 1 FROM tiktok_publishes WHERE user_id = ?', nova.id).length, 2);
  });

  await step('10. guide du jour : actions avec leurs raisons, isolées par artiste ; sync et plan de sortie', async () => {
    const g = (await call(nova.token, 'GET', '/cockpit/guide?tz=Europe/Paris')).data;
    assert.ok(g.actions.length <= 3);
    for (const a of g.actions) assert.ok(a.title && a.why && a.basis && a.goal && a.how && a.button?.go && ['regle', 'ia'].includes(a.source));
    assert.equal(g.overview.listeners, null, 'pas d’auditeurs inventés');
    const k = (await call(kara.token, 'GET', '/cockpit/guide?tz=Europe/Paris')).data;
    assert.equal(k.actions[0].id, 'choisir', 'Kara n’a rien en campagne');
    assert.ok(!k.experiments.length);
    assert.equal((await call(simple.token, 'GET', '/cockpit/guide')).status, 403);
    const plan = releasePlanOf({ title: 'LUNE', day: '2026-12-30' }, '2026-12-04');
    assert.equal(plan.find((s) => /Spotify/.test(s.title)).when, '2026-12-16'); assert.ok(plan.every((s) => !/garanti/.test(s.how) || /n’est garantie|Aucune playlist/.test(s.how)));
    const sync = syncOf({ settings: { tiktokHandle: 'nova', tiktokOthers: [], spotifyArtist: 'x' }, linked: {}, report: { tiktok: { ok: false, error: 'page introuvable' }, spotify: { ok: true } }, lastRun: 1 }, { configured: false, accounts: [] });
    assert.equal(sync.partial, true); assert.equal(sync.sources.find((s) => s.key === 'tiktok').state, 'erreur'); assert.equal(sync.sources.find((s) => s.key === 'instagram').state, 'non branché');
  });

  console.log('Refonte du Cockpit : tout va bien.');
} finally {
  server.close();
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* Windows garde parfois la base ouverte */ }
}
process.exit(0);
