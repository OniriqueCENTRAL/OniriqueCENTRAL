// Le pilote du Cockpit (accroches tirées des paroles, formats et vidéos reconnus, atelier, journée), sur une base jetable : node test/pilote.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-pilote-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test' });
const { createApp } = await import('../src/app.js');
const { run, get, all, setSetting } = await import('../src/db.js');
const { outbox } = await import('../src/mail.js');
const { parseLyrics, scorePhrase, hooksOf, promotable, syncPhrases } = await import('../src/accroches.js');
const R = await import('../src/pilotregles.js');
const A = await import('../src/atelier.js');
const P = await import('../src/pilote.js');
const L = await import('../src/repliques.js');

// ——— Les accroches ———
const stamp = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}`;
const sung = (at, text, step = .3) => `[${stamp(at)}] ` + text.split(' ').map((w, i) => `<${stamp(at + i * step)}>${w}`).join(' ');
const LYRICS = [sung(1, "J'efface ma peine encore, baby m'appelle"), '[Refrain]', sung(5, 'La haine, la peine me collent, mais c’était pareil avant'), sung(9, 'Yeah yeah yeah oh hey'), sung(12, 'On marche dans la'),
  sung(15, "J'ai même pas 20 berges, j'ai frôlé l'burn-out"), sung(19, 'Elle a fini par se suicider un soir'), sung(23, 'Pourquoi tu reviens jamais me voir ?'), sung(27, 'La haine, la peine me collent, mais c’était pareil avant'), sung(31, 'Le soir je rentre seul à la maison')].join('\n');
const lines = parseLyrics(LYRICS);
assert.equal(lines.length, 9, 'l’en-tête [Refrain] n’est pas une ligne');
assert.equal(lines[0].words.length, 6);
assert.equal(lines[0].end, 5 > lines[0].words.at(-1).at + 2.5 ? lines[0].words.at(-1).at + 2.5 : 5);
assert.equal(parseLyrics('Sans calage du tout')[0].at, null);
assert.equal(scorePhrase('Yeah yeah yeah oh hey'), null, 'ad-libs');
assert.equal(scorePhrase('Elle a fini par se suicider un soir'), null, 'sujet bridé');
assert.ok(scorePhrase("J'ai jamais oublié ma mère").score > scorePhrase('Le camion passe devant le garage').score, 'l’émotion compte');
const hooks = hooksOf(LYRICS), texts = hooks.map((h) => h.text);
assert.ok(texts.some((t) => /20 berges/.test(t)) && texts.some((t) => /pareil avant/.test(t)) && texts.some((t) => /me voir \?/.test(t)));
assert.ok(!texts.some((t) => /suicid|Yeah|dans la$/.test(t)), texts.join(' | '));
assert.equal(texts.filter((t) => /pareil avant/.test(t)).length, 1, 'un refrain ne compte qu’une fois');
assert.ok(hooks.find((h) => /pareil avant/.test(h.text)).why.includes('refrain'));

// ——— Les règles ———
assert.equal(R.detectFormat({ caption: 'j’vois des faux rappeurs #lowpoly #ps2' }), 'Univers visuel en série');
assert.equal(R.detectFormat({ caption: 'un grand pouvoir.. #spidermanbrandnewday #edit' }), 'Réplique → drop');
assert.equal(R.detectFormat({ caption: 'et vous ? #twitch #musique' }), 'Face caméra');
assert.equal(R.detectFormat({ caption: 'rien du tout' }), '');
assert.equal(R.detectFormat({ edit: { prefs: { introOn: true } } }), 'Réplique → drop');
const t0 = Date.parse('2026-11-30T12:00:00Z'), D = 864e5;
const posts = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, network: 'tiktok', account: '', views: i === 3 ? 5000 : 1000, posted_at: t0 - (i + 3) * D, format: i % 2 ? 'Réplique → drop' : 'Univers visuel en série', hour: 18, caption: 'x #rapfr' }));
const lift = R.lifts(posts, t0);
assert.equal(lift.get(4), 5, 'cinq fois ses voisines'); assert.equal(lift.get(1), 1);
assert.equal(R.lifts(posts.slice(0, 4), t0).size, 0, 'pas assez de voisines');
assert.equal(R.rankFormats(posts, lift, t0).length, 2);
const ranked = [{ key: 'Réplique → drop', lift: 1.7 }, { key: 'Univers visuel en série', lift: .9 }], row = [];
for (let k = 0; k < 10; k++) row.unshift(R.nextFormat(ranked, row));
assert.notEqual(R.nextFormat(ranked, [], ['Réplique → drop']), 'Réplique → drop', 'pas deux fois le même jour');
assert.deepEqual([row.at(-1), row.filter((f) => f === 'Réplique → drop').length >= 4, new Set(row).size], ['Réplique → drop', true, 3], 'le meilleur format d’abord, les autres gardent leur part');
const two = R.bestTimes(posts, lift, 2);
assert.ok(two.length === 2 && two[1] - two[0] >= 150, 'deux créneaux espacés');
assert.equal(R.bestTimes([], new Map(), 8).length, 8);
assert.ok(Math.abs(R.jitter('2026-11-30')) <= 9 && R.jitter('a') === R.jitter('a'));
const ph = [{ id: 1, title: 'A', score: 80 }, { id: 2, title: 'A', score: 79 }, { id: 3, title: 'A', score: 78 }, { id: 4, title: 'B', score: 75 }, { id: 5, title: 'C', score: 99, rest: t0 + D }];
const order = R.orderPhrases(ph, { at: t0, keyOf: (p) => p.title }).map((p) => p.id);
assert.deepEqual(order, [1, 4, 2, 3].sort((a, b) => order.indexOf(a) - order.indexOf(b)), 'la phrase au repos ne sort pas');
assert.equal(order[1], 4, 'un autre son passe avant de redonner le même');
assert.equal(R.orderPhrases([{ id: 1, title: 'A', score: 90, lastUsed: t0 - 5 * D }, { id: 2, title: 'B', score: 60 }], { at: t0, keyOf: (p) => p.title })[0].id, 2, 'une phrase qui vient de servir attend');
assert.equal(P.styleOf([{ prefs: { introOn: false, lyricsMode: 'word', textColor: '#ff0000' } }], false, 0).color, '#ffffff');
const opinion = R.frankOpinion({ posts: Array.from({ length: 45 }, (_, i) => ({ id: i, network: 'tiktok', account: '', views: i < 10 ? 100 : 1000, posted_at: t0 - (i + 3) * D, title: 'DEAD', format: '' })), lift: new Map(), at: t0, perWeek: 14 });
assert.ok(opinion.some((o) => /100 vues de médiane, contre 1/.test(o.text)) && opinion.some((o) => /10 de tes 10/.test(o.text)) && opinion.some((o) => /5 vidéos en 7 jours pour 14/.test(o.text)));
assert.deepEqual(P.cleanNotes({ notes: [{ id: 1, note: 14, raison: '**bien**', emoji: '💩' }, { id: 9, note: 3 }] }, new Set([1])), [{ id: 1, note: 10, why: 'bien', emoji: '' }]);

// ——— Le montage ———
const passage = A.passageOf(LYRICS, 1, 16);
assert.ok(passage && Math.abs(passage.start - .9) < .01);
assert.ok(passage.end <= 19.5 && !passage.lines.some((l) => /suicid/.test(l.text)), 'le passage s’arrête avant la ligne bridée');
assert.equal(A.passageOf(LYRICS, null, 16), null); assert.equal(A.passageOf('sans calage', 1, 16), null);
const style = { mode: 'justify', font: 'Archivo Narrow', frame: '43', place: 'middle', size: 1, color: '#ff0000', stack: true };
const ass = A.buildAss({ passage, style, hook: 'euhZ {\\b1} - DEAD' });
assert.ok(ass.includes('\\c&H0000ff&') && ass.includes('euhZ b1 - DEAD') && !/\{\\b1\}/.test(ass), 'les accolades d’un texte ne sont pas des commandes');
// L'accroche « artiste - titre » : le nom une seule fois, que le titre le contienne déjà ou non, et une accroche déjà doublée se répare.
const { hookOf } = await import('../src/extraits.js');
assert.equal(hookOf('Novi', 'Novi - Sentinelle'), 'Novi - Sentinelle');
assert.equal(hookOf('Novi', 'Sentinelle'), 'Novi - Sentinelle');
assert.equal(hookOf('', 'Novi - Novi - Sentinelle'), 'Novi - Sentinelle');
assert.equal(hookOf('euhZ', 'DEAD - EUHZ'), 'euhZ - DEAD');
assert.equal(hookOf('Élodie', 'elodie – Été'), 'Élodie - Été');
assert.equal(hookOf('Novi', 'Sentinelle - Remix'), 'Novi - Sentinelle - Remix');
assert.equal(hookOf('', 'écoute ça'), 'écoute ça');
assert.ok((ass.match(/^Dialogue: 1,/gm) || []).length >= 15, 'un mot, un sous-titre');
assert.ok(A.buildAss({ passage, style: { ...style, mode: 'word', font: 'Press Start 2P' }, offset: 5, replica: { len: 5, lines: parseLyrics(sung(.5, 'On se connaît')) } }).includes('ON'));
const cuts = A.cutsOf(passage);
assert.ok(cuts.every((c) => c.len >= .74) && Math.abs(cuts.reduce((s, c) => s + c.len, 0) - (passage.end - passage.start)) < .001, 'les plans couvrent tout le passage');
assert.deepEqual(A.goodStarts({ duration: 4, scan: [{ at: 0, y: 240, e: .1 }, { at: 1, y: 240, e: .1 }, { at: 2, y: 100, e: .8 }, { at: 2.5, y: 100, e: .8 }, { at: 3, y: 100, e: .8 }, { at: 3.5, y: 100, e: .8 }] }, 1)[0] >= 1.3, true, 'le carton blanc est évité');
const args = A.renderArgs({ shots: A.shotsOf(cuts, [{ file: 'a.mp4', duration: 20 }, { file: 'b.mp4', duration: 30 }], 1), audio: 's.wav', passage, ass: "C:\\x'y\\p.ass", output: 'o.mp4', style });
assert.ok(args.includes('o.mp4') && args[args.indexOf('-filter_complex') + 1].includes(`concat=n=${cuts.length}:v=1`));
const fine = { expected: 16, info: { duration: 16, width: 1080, height: 1920, audio: true }, meanVolume: -10, black: 0, texts: 20, firstText: .1 };
assert.deepEqual(A.verdict(fine), []);
assert.equal(A.verdict({ ...fine, black: 9, texts: 1, meanVolume: -60 }).length, 3);
assert.equal(new Date(P.localTime('2026-07-01', 18 * 60, 'Europe/Paris')).toISOString(), '2026-07-01T16:00:00.000Z');
assert.equal(new Date(P.localTime('2026-12-01', 18 * 60 + 5, 'Europe/Paris')).toISOString(), '2026-12-01T17:05:00.000Z');
assert.equal(P.styleOf([{ prefs: { introOn: false, lyricsMode: 'justify', frame: '169' } }], false, 3).frame, '169');

// ——— Les répliques des films ———
const spoken = (at, text, step = .35) => ({ words: text.split(' ').map((w, i) => [at + i * step, at + i * step + step - .05, ' ' + w, .95]) });
const FILM = [spoken(2, 'Je croyais que tu allais revenir.'), spoken(5, 'Tous les soirs je regardais la porte.'), spoken(8.2, 'Pourquoi tu m’as jamais dit la vérité ?'), spoken(20, 'Vous prendrez un café avec du sucre ?'), spoken(24, 'Oui un café merci.'), spoken(40, 'Il a fini par se suicider un soir de mai.')];
assert.deepEqual(L.sentencesOf([{ words: [[0, .2, ' t', .9], [.2, .5, "'avais", .9], [.5, .8, ' mal', .9], [.8, .9, ' ?', .9], [3, 3.4, ' Oui', .9]] }]).map((x) => x.text), ["t'avais mal ?", 'Oui']);
assert.equal(L.sentencesOf([spoken(1, 'Sous-titres réalisés par la communauté d’Amara.org')]).length, 0, 'ce que l’IA invente sur un silence');
const heardFilm = L.sentencesOf(FILM), light = Array.from({ length: 60 }, (_, k) => ({ at: k, y: 90, e: .8 }));
const picks = L.findReplicas(heardFilm, { duration: 60, scan: light });
assert.ok(picks.length && /jamais dit la vérité/.test(picks[0].quote) && picks[0].len >= 7.5 && picks[0].start < 2 && picks[0].lines[0].words.length === 6);
assert.ok(picks[0].lines.every((l) => l.at >= 0 && l.at < picks[0].len), 'les mots sont comptés depuis le début de la réplique');
assert.ok(!picks.some((x) => x.lines.some((l) => /suicid|café/.test(l.text))), 'ni sujet bridé ni échange plat : ' + picks.map((x) => x.quote).join(' | '));
assert.equal(L.findReplicas(heardFilm, { duration: 60, scan: light.map((f) => ({ ...f, y: 10 })) }).length, 0, 'une scène noire');
assert.equal(L.findReplicas(L.sentencesOf(FILM.map((x) => ({ words: x.words.map(([a, b, t]) => [a, b, t, .3]) }))), { duration: 60, scan: light }).length, 0, 'une transcription peu sûre');
assert.ok(L.isSong(L.sentencesOf([spoken(1, "J'ai même pas 20 berges, j'ai frôlé l'burn-out")]), ["J'ai même pas 20 berges, j'ai frôlé l'burn-out"]) && !L.isSong(heardFilm, [LYRICS.replace(/<[^>]*>/g, '')]));
assert.ok(L.affinity('tu m’as caché la vérité', 'la vérité me fait mal') === 1);

// ——— De bout en bout ———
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
try {
  setSetting('sounds_disk_max', 2); // le disque du poste qui teste ne compte pas
  const simple = await account('simple'), me = await account('euhz', 'founder'), other = await account('autre', 'vip'), at = Date.now();
  assert.equal((await call(simple.token, 'GET', '/cockpit/pilot')).status, 403);
  const project = run("INSERT INTO sound_projects (user_id, title, kind, created_at) VALUES (?, 'EP', '', ?)", me.id, at).lastInsertRowid;
  const track = (title, lyrics = LYRICS) => Number(run('INSERT INTO sound_tracks (project_id, title, lyrics, created_at) VALUES (?, ?, ?, ?)', project, title, lyrics, at).lastInsertRowid);
  const dead = track('DEAD (feat. KANNI)');
  track('INÉDIT', LYRICS.replaceAll('peine', 'colère')); track('DEAD', 'Sans calage, la peine me suit encore un peu');
  run("INSERT INTO cockpit_songs (user_id, key, title, released, last_day) VALUES (?, 'dead', 'DEAD', '2026-01-02', '2026-01-02')", me.id);
  assert.deepEqual([...promotable(me.id).values()].map((t) => [t.key, t.id]), [['dead', dead]], 'un inédit ne se propose pas ; la version calée passe d’abord');
  // La banque se remplit seule, une fois, et une phrase écartée ne revient pas.
  // Aucun morceau en campagne : le plan n'a rien à monter. L'artiste met DEAD en campagne.
  assert.ok((await call(me.token, 'GET', '/cockpit?tz=Europe/Paris')).data.toMount.every((i) => !i.phraseId), 'sans campagne, rien à monter');
  assert.equal((await call(me.token, 'PUT', '/cockpit/morceaux/dead', { status: 'active' })).status, 200);
  const first = await call(me.token, 'GET', '/cockpit/pilot?tz=Europe/Paris');
  assert.equal(first.status, 200);
  assert.ok(first.data.phrases >= 3 && first.data.on && first.data.items.every((i) => i.state === 'making'));
  assert.equal(syncPhrases(me.id), false, 'rien n’a changé');
  const bank = (await call(me.token, 'GET', '/cockpit?tz=Europe/Paris')).data;
  assert.ok(bank.phrases.every((p) => p.auto && p.title === 'DEAD') && bank.toMount.every((i) => i.phraseId && R.MOUNTED.includes(i.format)), 'le plan ne contient que des formats montés seuls');
  const gone = bank.phrases[0];
  await call(me.token, 'DELETE', '/cockpit/phrases/' + gone.id);
  run('UPDATE cockpit_settings SET lyrics_hash = NULL WHERE user_id = ?', me.id);
  assert.equal(syncPhrases(me.id), true);
  assert.ok(!(await call(me.token, 'GET', '/cockpit')).data.phrases.some((p) => p.text === gone.text), 'écartée pour de bon');

  // Les formats et la phrase d'une publication arrivée seule ; un format choisi à la main reste.
  const post = (url, caption, when, format = '') => Number(run("INSERT INTO cockpit_posts (user_id, network, url, posted_at, caption, ext_id, format, created_at) VALUES (?, 'tiktok', ?, ?, ?, ?, ?, ?)", me.id, url, when, caption, 'tiktok:' + when, format, when).lastInsertRowid);
  const a = post('https://www.tiktok.com/@euhz/video/1', 'baby #lowpoly', at - 30 * D), b = post('https://www.tiktok.com/@euhz/video/2', '#lowpoly', at - 31 * D, 'À moi');
  const phrase = all('SELECT * FROM cockpit_phrases WHERE user_id = ? AND hidden = 0', me.id).find((p) => /20 berges/.test(p.text));
  const c = post('https://www.tiktok.com/@euhz/video/3', 'J’ai même pas 20 berges 🕷️ #spiderman', at - 32 * D);
  run('UPDATE cockpit_settings SET lyrics_hash = NULL WHERE user_id = ?', me.id);
  P.tidy(me.id);
  assert.equal(get('SELECT format FROM cockpit_posts WHERE id = ?', a).format, 'Univers visuel en série');
  assert.equal(get('SELECT format FROM cockpit_posts WHERE id = ?', b).format, 'À moi');
  assert.equal(get('SELECT phrase_id FROM cockpit_posts WHERE id = ?', c).phrase_id, phrase.id, 'un morceau de la phrase suffit');

  // L'atelier : un besoin à la fois, pour le compte principal et les autres.
  await call(me.token, 'PUT', '/cockpit/settings', { tiktokHandle: 'euhz', tiktokOthers: ['euhzspam'] });
  // La règle du juge : aucune vidéo pour une phrase notée sous 6 sur 10.
  run('UPDATE cockpit_phrases SET note = 5 WHERE user_id = ?', me.id);
  assert.equal(P.needsOf(me.id).length, 0, 'sous 6 : aucune vidéo');
  run('UPDATE cockpit_phrases SET note = NULL WHERE user_id = ?', me.id);
  const needs = P.needsOf(me.id);
  assert.ok(needs.length && needs.some((n) => n.account === 'euhzspam') && needs.some((n) => n.account === ''));
  const made = [];
  const build = async (userId, need, when) => {
    made.push(need);
    const stored = 'v' + made.length; fs.writeFileSync(path.join(dataDir, 'cut-library', stored), 'x');
    return Number(run("INSERT INTO cut_videos (user_id, name, stored_as, size, duration, caption, phrase_id, format, scheduled_day, account, made, detail, tiktok_at, created_at) VALUES (?, ?, ?, 1, 15, 'la peine me colle encore', ?, ?, ?, ?, 1, '{}', ?, ?)",
      userId, 'DEAD - ' + stored, stored, need.phraseId, need.format, need.day, need.account, when + 3600_000, when).lastInsertRowid);
  };
  for (let k = 0; k < 30 && (await P.workshop(Date.now(), build)); k++);
  assert.equal(P.needsOf(me.id).length, 0, 'tout est monté d’avance');
  assert.ok(new Set(made.filter((n) => n.account === '').map((n) => n.phraseId)).size >= 2);
  assert.equal(all('SELECT 1 FROM cut_videos WHERE user_id = ?', other.id).length, 0, 'rien pour qui n’a pas ouvert le Cockpit');
  const day = (await call(me.token, 'GET', '/cockpit/pilot?tz=Europe/Paris')).data, ready = day.items.filter((i) => i.state === 'ready');
  if (Number(new Intl.DateTimeFormat('fr', { timeZone: 'Europe/Paris', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date())[0].value) < 22) { // plus tard, l'atelier ne monte plus rien pour le jour même
    assert.ok(ready.length >= 2 && ready.some((i) => i.video.account === 'euhzspam' && i.video.handle === 'euhzspam') && ready.every((i) => i.video.url && 'caption' in i.video));
    const handmade = ready[0].video.id, kept = get('SELECT detail FROM cut_videos WHERE id = ?', handmade).detail;
    run('UPDATE cut_videos SET detail = NULL WHERE id = ?', handmade);
    assert.equal((await call(me.token, 'GET', '/cockpit/pilot?tz=Europe/Paris')).status, 200, 'une vidéo faite à la main dans CUT (sans detail) ne fait pas tomber la journée');
    run('UPDATE cut_videos SET detail = ? WHERE id = ?', kept, handmade);
    // Publier : un seul geste ; la publication porte la phrase, le format et le compte.
    const spam = ready.find((i) => i.video.account === 'euhzspam').video, main = ready.find((i) => i.video.account === '').video;
    assert.equal((await call(other.token, 'POST', `/cockpit/pilot/${main.id}/posted`)).status, 404, 'la vidéo d’un autre');
    assert.equal((await call(me.token, 'POST', `/cockpit/pilot/${spam.id}/posted`)).status, 201);
    assert.equal((await call(me.token, 'POST', `/cockpit/pilot/${spam.id}/posted`)).status, 409);
    const noted = get('SELECT * FROM cockpit_posts WHERE cut_video_id = ?', spam.id);
    assert.ok(noted.url === 'https://www.tiktok.com/@euhzspam' && noted.phrase_id === spam.phraseId && noted.format === spam.format);
    assert.equal((await call(me.token, 'GET', '/cockpit')).data.today.tiktoks, 0, 'un compte spam ne compte pas dans l’objectif');
    // « Pas celle-là ».
    assert.equal((await call(me.token, 'POST', `/cockpit/pilot/${main.id}/replace`)).status, 200);
    assert.ok(!get('SELECT 1 FROM cut_videos WHERE id = ?', main.id) && get('SELECT rest FROM cockpit_phrases WHERE id = ?', main.phraseId).rest > Date.now());
    assert.ok(P.needsOf(me.id).length >= 1 && !P.needsOf(me.id).some((n) => n.phraseId === main.phraseId), 'une autre phrase prend la place');
  }
  const { nextVideoId } = await import('../src/cut.js'), one = nextVideoId();
  assert.equal(nextVideoId(), one + 1, 'un numéro de vidéo ne sert qu’une fois');
  // Un TikTok publié sans toucher le bouton se relie à sa vidéo.
  const lone = Number(run("INSERT INTO cut_videos (user_id, name, stored_as, size, caption, created_at) VALUES (?, 'DEAD - ONIRIQUE CUT', 'z', 1, '« ça fait si mal encore »', ?)", me.id, Date.now() - 3600_000).lastInsertRowid);
  const seenPost = post('https://www.tiktok.com/@euhz/video/9', 'ça fait si mal..', Date.now() - 1800_000);
  P.linkPosts(me.id);
  assert.equal(get('SELECT cut_video_id FROM cockpit_posts WHERE id = ?', seenPost).cut_video_id, lone);
  // Une vidéo déjà montée dont le juge note la phrase sous 6 est remplacée.
  const weak = get('SELECT id, phrase_id FROM cut_videos WHERE user_id = ? AND made = 1 AND id NOT IN (SELECT cut_video_id FROM cockpit_posts WHERE cut_video_id IS NOT NULL) LIMIT 1', me.id);
  run('UPDATE cockpit_phrases SET note = 5 WHERE id = ?', weak.phrase_id);
  assert.ok(P.reject(me.id) >= 1 && !get('SELECT 1 FROM cut_videos WHERE id = ?', weak.id));
  run('UPDATE cockpit_phrases SET note = NULL WHERE id = ?', weak.phrase_id);
  // Un montage impossible repose sa phrase et le dit.
  run('DELETE FROM cut_videos WHERE user_id = ?', me.id); P.wake(me.id);
  const bad = await P.workshop(Date.now(), async () => { throw Object.assign(new Error('banque vide'), { plain: true }); });
  assert.equal(bad.error, 'banque vide');
  assert.equal((await call(me.token, 'GET', '/cockpit/pilot')).data.note, 'banque vide');
  // Un film de la banque : écouté par morceaux, une fois ; ses répliques servent à l'atelier, une fois jugées mauvaises elles n'y servent plus.
  const bg = Number(run("INSERT INTO cut_backgrounds (user_id, name, stored_as, mime, size, created_at) VALUES (?, 'film.mp4', 'film', 'video/mp4', 1, ?)", me.id, at).lastInsertRowid);
  const film = { id: bg, name: 'film.mp4', file: '', duration: 400, scan: light }, asked = [];
  const ear = async (_f, from, len) => { asked.push([from, len]); return { language: 'fr', segments: from > 1 ? [] : [...FILM, spoken(298, 'Une phrase coupée net par')] }; };
  run("INSERT INTO cut_bg_words (bg_id, done) VALUES (?, .001)", bg);
  assert.equal(await L.listenNext(me.id, [film], Date.now(), async () => { throw new Error('essai'); }), bg);
  assert.equal(await L.listenNext(me.id, [film], Date.now(), ear), null, 'une écoute ratée attend le lendemain');
  assert.equal(await L.listenNext(me.id, [film], Date.now() + 2 * D, ear), bg);
  assert.equal(L.foundReplicas([film]).length, 0, 'pas avant la fin du film');
  assert.equal(await L.listenNext(me.id, [film], Date.now() + 2 * D, ear), bg);
  assert.deepEqual([asked[0][1], asked[1][0] < 298, asked.length], [300, true, 2], 'la phrase coupée est réécoutée');
  assert.equal(await L.listenNext(me.id, [film], Date.now() + 2 * D, ear), null);
  const found = L.foundReplicas([film]);
  assert.ok(found.length && /vérité/.test(found[0].quote) && A.buildAss({ passage, style, offset: found[0].len, replica: found[0] }).includes('VÉRITÉ'));
  assert.equal(L.foundReplicas([film], [{ film, in: found[0].in, len: 5 }]).some((r) => r.id === found[0].id), false, 'un passage déjà choisi dans CUT');
  await L.judgeReplicas(me.id, async () => ({ notes: [{ id: found[0].id, note: 2 }, { id: 9999, note: 9 }] }));
  assert.ok(!L.foundReplicas([film]).some((r) => r.id === found[0].id) && get('SELECT COUNT(*) AS n FROM cut_replicas WHERE note IS NULL').n === 0);
  run('DELETE FROM cut_backgrounds WHERE id = ?', bg);
  assert.equal(get('SELECT (SELECT COUNT(*) FROM cut_replicas) + (SELECT COUNT(*) FROM cut_bg_words) AS n').n, 0, 'le film parti, ses répliques aussi');
  // Le juge note, sans pouvoir inventer ; l'atelier coupé ne monte plus rien.
  const n = await P.judge(me.id, async (_s, _t, _i, format) => ({ notes: format.properties.notes.items.properties.id.enum.slice(0, 1).map((id) => ({ id, note: 9, raison: 'net', emoji: '💔' })).concat({ id: 99999, note: 9, raison: 'faux', emoji: '💔' }) }));
  assert.equal(n, 1);
  assert.equal(get('SELECT COUNT(*) AS n FROM cockpit_phrases WHERE user_id = ? AND note IS NULL AND auto = 1 AND hidden = 0', me.id).n, 0, 'les oubliées ont la note neutre');
  assert.equal((await call(me.token, 'PUT', '/cockpit/pilot', { on: false })).data.on, false);
  assert.equal(await P.workshop(Date.now() + D / 24, build), null);
  console.log('Pilote du Cockpit : tout va bien.');
} finally {
  server.close();
}
process.exit(0);
