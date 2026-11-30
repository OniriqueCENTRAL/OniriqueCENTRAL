// Ce que le pilote apprend : extraits déjà montrés, films ou univers, descriptions, effets des réglages, relecture : node test/apprentissage.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-apprend-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test' });
const { createApp } = await import('../src/app.js');
const { run, get, all } = await import('../src/db.js');
const { outbox } = await import('../src/mail.js');
const A = await import('../src/atelier.js');
const X = await import('../src/extraits.js');
const D = await import('../src/descriptions.js');
const L = await import('../src/apprentissage.js');
const P = await import('../src/pilote.js');
const at = Date.now(), DAY = 864e5;

// ——— Film ou univers ———
assert.equal(X.guessKind('7.mp4', 'LOWPOLY'), 'univers');
assert.equal(X.guessKind('x.mp4', "L'AMOUR OUF"), 'film');
assert.equal(X.guessKind('fisheye.guy 2 #fyp #animation #blender3d.mp4'), 'univers');
assert.equal(X.guessKind('Whiplash 2014 HUMILIATION TOTALE.mp4'), 'film');
assert.equal(X.guessKind('ssstik.io_@quelquun_178.mp4'), '', 'on ne devine pas');

// ——— Les moments déjà montrés ———
const uses = new Map([[1, [{ from: 10, to: 20, at: 5 }]], [2, [{ from: 0, to: 60, at: 9 }]]]);
assert.equal(X.seenIn(uses.get(1), 15, 30), 5);
assert.deepEqual(X.freshOf([0, 5, 9, 21, 22], 5, uses.get(1)), [0, 22]);
assert.deepEqual(X.filmOrder([{ id: 2, duration: 120 }, { id: 1, duration: 120 }, { id: 3, duration: 90 }], uses).map((f) => f.id), [3, 1, 2], 'le moins montré d’abord');
const clips = [{ id: 1, duration: 30, scan: null }, { id: 2, duration: 30, scan: null }], cuts = Array.from({ length: 6 }, (_, i) => ({ from: i * 2, len: 2 }));
const seen = new Map([[1, [{ from: 0, to: 6, at: 1 }]]]), shots = A.shotsOf(cuts, clips, 3, seen);
assert.ok(shots.filter((s) => s.clip.id === 1).every((s) => s.in >= 6), 'jamais le début déjà montré');
assert.ok(shots.every((s, i) => !i || s.clip !== shots[i - 1].clip), 'jamais deux plans de suite du même clip');
for (const id of [1, 2]) { const mine = shots.filter((s) => s.clip.id === id).sort((a, b) => a.in - b.in); assert.ok(mine.every((s, i) => !i || s.in >= mine[i - 1].in + 2 - 1e-9), 'pas deux fois le même moment dans une vidéo'); }
const passage = { start: 0, end: 12, lines: [{ at: 0, end: 5, text: 'a b c d', words: [] }, { at: 6, end: 11, text: 'e f g h', words: [] }] };
assert.ok(A.cutsOf(passage, '1').length >= A.cutsOf(passage, '2').length && A.cutsOf(passage, '4').length <= A.cutsOf(passage, '2').length);
const style = { mode: 'word', font: 'Anton', frame: '43', place: 'middle', size: 1, color: '#ffffff', rhyme: true, rhymeColor: '#ff2525' };
assert.equal((A.buildAss({ passage, style }).match(/&H2525ff&/g) || []).length, 2, 'le dernier mot de chaque phrase en couleur');
const args = A.renderArgs({ shots, audio: 's.wav', passage, ass: 'p.ass', output: 'o.mp4', style, replica: { file: 'f.mp4', in: 1, len: 5, volume: 1 }, transition: 'shake' }), graph = args[args.indexOf('-filter_complex') + 1];
assert.ok(args[args.indexOf('-crf') + 1] === '11' && args[args.indexOf('-r') + 1] === '60' && args[args.indexOf('-maxrate') + 1] === '50M', 'haute qualité');
assert.equal((graph.match(/exp\(-5\*t\)'[:[]/g) || []).length >= 1 && (graph.match(/sin\(t\*60\)/g) || []).length, 1, 'la secousse, sur le premier plan seulement');

// ——— Les descriptions ———
const r = D.readCaption('« T’as une copine toi ? » 😳 Le son : DEAD - euhZ  J’adore ce film vraiment #filmedit #rapfr #lamourouf');
assert.deepEqual([r.hook, r.quote, r.question, r.son, r.remark, r.kind, r.emojis], ['T’as une copine toi ?', true, true, true, true, 'film', ['😳']]);
assert.equal(D.readCaption('ma phrase #lowpoly').kind, 'univers');
// Deux comptes : « Le son : » double les vues dans chacun.
const account = (handle, extra) => ({ handle, videos: Array.from({ length: 30 }, (_, i) => ({ views: i % 2 ? 2000 : 1000, date: at - (i + 3) * DAY, text: `« Phrase ${i} » 😪 ${i % 2 ? 'Le son : TITRE - X ' : ''}#filmedit #rapfr ${extra}` })) });
const recipes = D.learnCaptions([account('a', '#lamourouf #francoiscivil'), account('b', '#titanic')], at);
assert.ok(recipes.film.son && recipes.film.facts.some((f) => /Le son/.test(f)), recipes.film.facts.join());
assert.ok(recipes.film.tags.includes('#rapfr') && recipes.film.tags.includes('#filmedit') && !recipes.film.tags.includes('#titanic'), 'un hashtag de film n’est pas général');
const caption = D.writeCaption({ text: 'x', quote: 'On se connaît ?', title: 'DEAD', artist: 'euhZ', kind: 'film', folder: "L'AMOUR OUF", recipes });
assert.ok(/On se connaît \?/.test(caption) && /\nLe son : DEAD - euhZ\n/.test(caption) && /#lamourouf #francoiscivil/.test(caption) && /#rapfr/.test(caption) && caption.match(/#/g).length <= 5, caption);
assert.ok(!/#lamourouf/.test(D.writeCaption({ text: 'x', title: 'DEAD', kind: 'univers', folder: "L'AMOUR OUF", recipes })), 'un univers ne prend pas les hashtags d’un film');
assert.ok(D.publicRecipes(recipes).works['#lamourouf'].includes('#francoiscivil'));
assert.ok(D.writeCaption({ text: 'Seul', title: 'DEAD', artist: 'euhZ', recipes: D.learnCaptions([], at) }).startsWith('Seul'), 'sans compte analysé, une description sort quand même');

// ——— Les effets des réglages ———
const posts = Array.from({ length: 60 }, (_, i) => { const rep = i % 2, cap = i % 4 < 2 ? 'oui' : 'non'; return { lift: (rep ? 2 : 1) * (cap === 'oui' ? 1.5 : 1), genes: { format: rep ? 'R' : 'U', font: rep ? 'Anton' : 'Jersey 10', caps: cap } }; });
const learned = L.effectsOf(posts), e = (k) => learned.effects.get(k)?.effect ?? 0;
assert.ok(e('caps=oui') > .1 && e('caps=non') < -.1 && e('format=R') > .15);
assert.ok(Math.abs(e('font=Anton')) < e('format=R'), 'la police qui va toujours avec le format ne prend pas tout son mérite');
assert.equal(L.effectsOf([]).n, 0);
const found = L.findings(learned);
assert.ok(found.good.some((f) => /Majuscules : oui/.test(f.text) && /^\+/.test(f.change) && f.n === 30) && found.bad.some((f) => /Majuscules : non/.test(f.text)));
const tree = { values: { lyricsMode: 'word', lyricFont: 'Jersey 10', frame: '43', lyricsPlace: 'middle', textSize: 100, caps: true, rhyme: true, duration: 15, cadence: '2', blackStart: '0', coldDrop: false, transition: 'shake' }, shares: { frame: [['169', .4]] } };
const none = L.effectsOf([]), draw = (seed, more = {}) => L.drawGenes({ tree, learned: none, seed, ...more });
assert.deepEqual(draw('1'), draw('1'), 'le même tirage pour le même numéro');
const many = Array.from({ length: 300 }, (_, i) => draw('s' + i));
assert.ok(many.every((g) => ['43', '169'].includes(g.frame) && g.font === 'Jersey 10' && g.length === '16' && g.transition === 'shake'), 'rien que l’arbre, les TikToks, les essais et les résultats ne connaissent');
assert.ok(many.some((g) => g.frame === '169') && many.filter((g) => g.frame === '43').length > 120, 'la valeur de l’arbre domine, l’autre s’essaie');
const taught = L.effectsOf(Array.from({ length: 80 }, (_, i) => ({ lift: i % 2 ? 2.4 : .6, genes: { frame: i % 2 ? '169' : '43' } })));
assert.ok(Array.from({ length: 100 }, (_, i) => draw('t' + i, { learned: taught })).filter((g) => g.frame === '169').length > 85, 'les résultats finissent par l’emporter');
assert.ok(Array.from({ length: 100 }, (_, i) => draw('u' + i, { tests: [{ gene: 'font', value: 'Anton' }] })).some((g) => g.font === 'Anton'), 'un essai de l’IA se monte');
assert.deepEqual(L.genesOfEdit({ prefs: { lyricsMode: 'card', caps: false, textSize: 110, duration: 22, frame: '11' } }), { frame: '11', size: '100', caps: 'non', length: '20' });

// ——— La relecture : les chiffres inventés et les affirmations refusées tombent ———
assert.ok(L.grounded('Les majuscules font +50 % sur 30 vidéos', '{"change":"+50 %","n":30}') && !L.grounded('fois 12', '{"n":30}'));
assert.deepEqual(L.cleanTests([{ choix: 'font=Anton', pourquoi: 'x' }, { choix: 'font=Comic Sans' }, { choix: 'rm=1' }]).map((t) => t.value), ['Anton']);
const change = found.good.find((f) => /Majuscules/.test(f.text)), asked = [];
const s = await L.study({ learned, best: [], worst: [], captions: {}, lessons: [], ask: async (_sys, text, _i, format) => { asked.push(text); return format.properties.verdicts ? { verdicts: [{ numero: 1, prouve: true }, { numero: 2, prouve: false }] }
  : { reflexion: '…', compris: [`Les majuscules : ${change.change} sur ${change.n} vidéos`, 'Le public aime ça', 'Multiplié par 987'], essais: [{ choix: 'frame=169', pourquoi: 'à voir' }, { choix: 'x=y', pourquoi: '' }] }; } });
assert.equal(asked.length, 2); assert.equal(s.understood.length, 1); assert.deepEqual(s.tests.map((t) => [t.gene, t.value]), [['frame', '169']]);

// ——— De bout en bout ———
const server = createApp().listen(0), base = `http://127.0.0.1:${server.address().port}`;
const call = async (token, method, url, body) => { const res = await fetch(base + '/api' + url, { method, body: body && JSON.stringify(body), headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) } }); return { status: res.status, data: await res.json().catch(() => ({})) }; };
async function user(name, role) {
  const email = `${name}@test.local`, { token } = await (await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'motdepasse1', name }) })).json();
  const link = outbox.filter((m) => m.to === email).at(-1).text.match(/\?verify=([\w-]+)/)[1];
  await fetch(base + '/api/auth/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: link }) });
  run('UPDATE users SET role = ? WHERE email = ?', role, email);
  return { token, id: get('SELECT id FROM users WHERE email = ?', email).id };
}
try {
  const me = await user('euhz', 'founder'), other = await user('autre', 'founder');
  await call(me.token, 'GET', '/cockpit/pilot?tz=Europe/Paris');
  const bg = (u, name) => Number(run("INSERT INTO cut_backgrounds (user_id, name, stored_as, mime, size, created_at) VALUES (?, ?, ?, 'video/mp4', 1, ?)", u, name, 'b' + Math.random(), at).lastInsertRowid);
  const film = bg(me.id, 'Titanic extrait.mp4'), low = bg(me.id, 'clip #lowpoly.mp4'), who = bg(me.id, 'ssstik.io_1.mp4');
  let day = (await call(me.token, 'GET', '/cockpit/pilot')).data;
  assert.deepEqual([day.films, ...['film', 'univers', ''].map((k) => day.bank.filter((b) => b.kind === k).length)], [true, 1, 1, 1]);
  assert.equal((await call(me.token, 'PUT', `/cockpit/pilot/fonds/${who}`, { kind: 'univers' })).status, 200);
  assert.equal((await call(me.token, 'PUT', `/cockpit/pilot/fonds/${film}`, { kind: 'nimporte' })).status, 400);
  assert.equal((await call(other.token, 'PUT', `/cockpit/pilot/fonds/${low}`, { kind: 'film' })).status, 404, 'le fond d’un autre');
  const phrase = Number(run("INSERT INTO cockpit_phrases (user_id, title, text, auto, created_at) VALUES (?, 'DEAD', 'J’me sens seul', 1, ?)", me.id, at).lastInsertRowid);
  const video = (u, format, detail, caption = '') => Number(run("INSERT INTO cut_videos (user_id, name, stored_as, size, duration, caption, phrase_id, format, scheduled_day, account, made, detail, created_at) VALUES (?, 'DEAD', ?, 1, 15, ?, ?, ?, '2099-01-01', '', 1, ?, ?)", u, 's' + Math.random(), caption, phrase, format, JSON.stringify(detail), at).lastInsertRowid);
  const a = video(me.id, 'Clip + paroles', { film: 1 }), b = video(me.id, 'Univers visuel en série', { film: 0, folder: '' }), c = video(me.id, 'Réplique → drop', { film: 1, replica: 'k|1' }), d = video(me.id, 'Réplique → drop', { film: 1, replica: 'k|1' }), posted = video(me.id, 'Réplique → drop', { film: 1, replica: 'k|2' }), his = video(other.id, 'Clip + paroles', { film: 1 });
  run("INSERT INTO cockpit_posts (user_id, network, cut_video_id, format, url, posted_at, created_at) VALUES (?, 'tiktok', ?, '', '', ?, ?)", me.id, posted, at, at);
  const there = (id) => !!get('SELECT 1 FROM cut_videos WHERE id = ?', id);
  // Une même réplique ne sert pas à deux vidéos.
  X.noteUses(me.id, d, [{ id: film, from: 0, to: 5 }]);
  assert.equal(P.reject(me.id), 1);
  assert.ok(there(c) && !there(d) && !get('SELECT 1 FROM cut_bg_uses WHERE video_id = ?', d), 'la seconde part et libère son extrait');
  // Les gènes d'une vidéo restent avec sa publication.
  run("UPDATE cut_videos SET detail = ? WHERE id = ?", JSON.stringify({ film: 1, genes: { caps: 'oui' }, folder: 'SPIDERMAN' }), posted);
  L.keepGenes(me.id);
  assert.deepEqual(JSON.parse(get('SELECT genes FROM cockpit_posts WHERE cut_video_id = ?', posted).genes), { caps: 'oui', fond: 'SPIDERMAN' });
  // Une description pas retouchée suit ce qui s'apprend ; une description retouchée reste.
  const words = { quote: '', artist: 'euhZ', folder: '', names: [] }, auto = video(me.id, 'Univers visuel en série', { film: 0, folder: 'X', words, caption: 'ancienne' }, 'ancienne'), mine = video(me.id, 'Univers visuel en série', { film: 0, folder: 'X', words, caption: 'ancienne' }, 'la mienne');
  P.rewrite(me.id);
  assert.ok(/J’me sens seul/.test(get('SELECT caption FROM cut_videos WHERE id = ?', auto).caption) && get('SELECT caption FROM cut_videos WHERE id = ?', mine).caption === 'la mienne');
  // Sans films : les vidéos de films pas encore publiées partent, le reste ne bouge pas, et plus rien ne se prévoit avec un film.
  assert.equal((await call(me.token, 'GET', '/cockpit/pilot')).data.filmVideos, 2);
  const off = (await call(me.token, 'PUT', '/cockpit/pilot', { films: false })).data;
  assert.deepEqual([off.films, off.dropped, off.on], [false, 2, true]);
  assert.ok(!there(a) && !there(c) && there(b) && there(posted) && there(his), 'ni les univers, ni ce qui est publié, ni les vidéos d’un autre');
  assert.ok(P.needsOf(me.id).every((n) => n.format === 'Univers visuel en série'));
  assert.equal((await call(me.token, 'GET', '/cockpit/pilot')).data.films, false);
  assert.equal((await call(me.token, 'PUT', '/cockpit/pilot', { films: true })).data.dropped, 0);
  // La relecture à la demande a besoin de résultats ; les descriptions apprises sont lues par CUT.
  assert.equal((await call(me.token, 'POST', '/cockpit/pilot/study')).status, 400);
  const words_ = (await call(me.token, 'GET', '/cut/captions')).data;
  assert.ok(words_.film && words_.univers && words_.tout && words_.works);
  console.log('Apprentissage du pilote : tout va bien.');
} finally { server.close(); }
process.exit(0);
