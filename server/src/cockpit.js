// COCKPIT (site/cockpit) : la mémoire de la promo des membres ONIRIQUE. Le journal de ce qui est publié (réseau, vidéo du
// cloud CUT, phrase des paroles, format, accroche), les chiffres relevés à 48 h (vues, enregistrements), la banque de
// phrases par titre, le minimum quotidien qui colore le calendrier, les modes de la semaine (Normal, Sortie, Réduit, Pause),
// les points, le joker et le rattrapage, l'analyse de ce qui marche (formats, titres, heures, accroches), l'usure d'un
// format, le plan de la semaine, les sorties (S-3 à S+4), l'audience, les contacts, le radar des films et les bilans.
// Tout se mesure en actions, jamais en vues espérées ; les chiffres d'analyse disent quand ils sont trop peu nombreux.
import { db, get, all, run, now } from './db.js';
import { HttpError, can, canSql } from './auth.js';
import { localNow } from './cut.js';
import { push } from './push.js';
import { songsOf, postSongs, songKey } from './cockpitsongs.js';
import { MOUNTED, lifts, rankFormats, orderPhrases } from './pilotregles.js';
import { activeSongs } from './selection.js';
import { rotationWeights } from './rotation.js';
import { momentLabel } from './periodes.js';
import { contactsOf } from './reseau.js';
import { judgedOk } from './accroches.js';

db.exec(`CREATE TABLE IF NOT EXISTS cockpit_posts (
  id           INTEGER PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  network      TEXT NOT NULL,
  cut_video_id INTEGER,
  phrase_id    INTEGER,
  format       TEXT NOT NULL DEFAULT '',
  hook         TEXT NOT NULL DEFAULT '',
  url          TEXT NOT NULL DEFAULT '',
  posted_at    INTEGER NOT NULL,
  views        INTEGER,
  saves        INTEGER,
  created_at   INTEGER NOT NULL
)`);
// La musique TikTok de la publication (son titre), quand elle est connue.
if (!all('PRAGMA table_info(cockpit_posts)').some((c) => c.name === 'music')) db.exec('ALTER TABLE cockpit_posts ADD COLUMN music TEXT');
// Le son choisi à la main pour une publication (clé de cockpitsongs.js) ; « - » : aucun ; vide : trouvé tout seul.
if (!all('PRAGMA table_info(cockpit_posts)').some((c) => c.name === 'song')) db.exec('ALTER TABLE cockpit_posts ADD COLUMN song TEXT');
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_phrases (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  text       TEXT NOT NULL,
  created_at INTEGER NOT NULL
)`);
// auto : tirée des paroles ; score : la note des règles ; note : celle de l'IA (0 à 10) ; at : le moment de la phrase dans le titre track_id ;
// hidden : écartée par le membre (elle ne revient pas) ; rest : mise de côté jusqu'à cette date.
for (const [column, type] of [['auto', 'INTEGER NOT NULL DEFAULT 0'], ['score', 'REAL'], ['note', 'REAL'], ['why', "TEXT NOT NULL DEFAULT ''"], ['emoji', "TEXT NOT NULL DEFAULT ''"],
  ['at', 'REAL'], ['track_id', 'INTEGER'], ['hidden', 'INTEGER NOT NULL DEFAULT 0'], ['rest', 'INTEGER']]) {
  if (!all('PRAGMA table_info(cockpit_phrases)').some((c) => c.name === column)) db.exec(`ALTER TABLE cockpit_phrases ADD COLUMN ${column} ${type}`);
}
// Une ligne par jour coché « réponses aux commentaires faites » (jour local AAAA-MM-JJ).
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_days (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day     TEXT NOT NULL,
  PRIMARY KEY (user_id, day)
)`);
// La semaine (son lundi) : le mode choisi, le joker posé, le bilan du lundi fait, le stock vu en dernier (pour ses points).
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_weeks (
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week      TEXT NOT NULL,
  mode      TEXT,
  joker_day TEXT,
  reviewed  INTEGER NOT NULL DEFAULT 0,
  stock_end INTEGER,
  PRIMARY KEY (user_id, week)
)`);
// Le bilan du soir : la vidéo qui a le mieux marché et pourquoi, une leçon.
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_evenings (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day     TEXT NOT NULL,
  best    TEXT NOT NULL DEFAULT '',
  lesson  TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, day)
)`);
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_releases (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  day        TEXT NOT NULL,
  created_at INTEGER NOT NULL
)`);
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_audience (
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day       TEXT NOT NULL,
  spotify   INTEGER,
  tiktok    INTEGER,
  instagram INTEGER,
  youtube   INTEGER,
  PRIMARY KEY (user_id, day)
)`);
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_contacts (
  id           INTEGER PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  role         TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'à contacter',
  last_contact TEXT,
  next_action  TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL
)`);
// Le radar : les sorties de films, séries ou jeux autour desquelles préparer des répliques.
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_events (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  day        TEXT NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
)`);
// Les rappels déjà envoyés (un par sorte et par jour).
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_alerts (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind    TEXT NOT NULL,
  day     TEXT NOT NULL,
  PRIMARY KEY (user_id, kind, day)
)`);

// Les comptes TikTok en plus du principal (comptes spam…). Un compte retiré garde sa ligne (active = 0) : ses vidéos ne passent
// pas pour celles du compte principal.
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_tiktok (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  handle  TEXT NOT NULL,
  active  INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, handle)
)`);
/** Les autres comptes TikTok relevés. */
export const tiktokOthers = (userId) => all('SELECT handle FROM cockpit_tiktok WHERE user_id = ? AND active = 1 ORDER BY rowid', userId).map((r) => r.handle);
/** Rend la fonction qui dit, d'après son lien, de quel autre compte TikTok vient une publication ('' : compte principal ou autre réseau). */
export function accountsOf(userId) {
  const others = new Set(all('SELECT handle FROM cockpit_tiktok WHERE user_id = ?', userId).map((r) => r.handle));
  return (url) => { const h = /tiktok\.com\/@([A-Za-z0-9._]+)/.exec(url || '')?.[1].toLowerCase(); return others.has(h) ? h : ''; };
}

export const NETWORKS = ['tiktok', 'instagram', 'youtube'];
export const MODES = {
  normal: { label: 'Normal', perDay: 2, perWeek: 14 },
  sortie: { label: 'Sortie', perDay: 3, perWeek: 20 },
  reduit: { label: 'Réduit', perDay: 1, perWeek: 7 },
  pause: { label: 'Pause annoncée', perDay: 0, perWeek: 0 },
};
export const TARGETS = { tiktoksPerDay: 2, tiktoksPerWeek: 14, producedPerWeek: 18, stockMin: 2, hooksPerWeek: 3, weekKept: 110, weekMax: 151, reliable: 5 };
export const LEVELS = [50, 100, 200, 374]; // 374 : les vidéos TikTok de Priilick en 10 mois
export const CONTACT_STATUSES = ['à contacter', 'en discussion', 'en cours', 'fait'];
// Les semaines d'une sortie, autour de sa semaine S0 : objectif de vidéos de ce titre et ce qu'on y fait.
export const RELEASE_PLAN = [
  { s: -3, target: 6, todo: 'Extrait « ça sort ou pas ? », 3 accroches différentes' },
  { s: -2, target: 8, todo: 'Les 2 meilleures accroches sur 4 habillages chacune ; annonce de la date' },
  { s: -1, target: 6, todo: 'Pré-sauvegarde, coulisses du studio, une prise de parole' },
  { s: 0, target: 7, todo: '« Dispo partout » + les 3 meilleures vidéos reprises avec la mention' },
  { s: 1, target: 3, todo: 'Recyclage des gagnantes tant que la médiane tient' },
  { s: 2, target: 3, todo: 'Recyclage, Reels et Shorts' },
  { s: 3, target: 3, todo: 'Recyclage, nouvelle accroche sur la meilleure vidéo' },
  { s: 4, target: 3, todo: 'Le titre rejoint le catalogue' },
];
export const CANDIDATES = ['Réplique → drop', 'Univers visuel en série', 'Le son naît dans ONIRIQUE'];
export const norm = (s) => String(s || '').toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
const SPEAK = ['L’histoire d’une phrase', 'Réponse à un commentaire'].map(norm); // les formats qui sont une prise de parole
export const BORROWED = ['Réplique → drop', 'Remix d’un thème connu'].map(norm); // les œuvres des autres : un tiers au plus
const DAY = 86_400_000;
const DAY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const shift = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * DAY).toISOString().slice(0, 10);
export const monday = (day) => shift(day, -((new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7));
const weeksBetween = (a, b) => Math.round((Date.parse(monday(b)) - Date.parse(monday(a))) / (7 * DAY)); // semaines de a à b
const zone = (tz) => { try { new Intl.DateTimeFormat('fr', { timeZone: String(tz) }); return String(tz); } catch { return 'Europe/Paris'; } };
export const median = (xs) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const rate = (p) => (p.views >= 100 && p.saves != null ? Math.round((p.saves * 1000) / p.views) : null); // enregistrements pour 1 000 vues
const shareRate = (p) => (p.views >= 100 && p.shares != null ? Math.round((p.shares * 1000) / p.views) : null); // partages pour 1 000 vues

/** La couleur d'une journée : 'ok' quand le minimum est fait, 'part' quand une partie l'est, 'none' sinon. */
export function dayStatus({ tiktoks, replies, missingStats, perDay = TARGETS.tiktoksPerDay }) {
  if (tiktoks >= perDay && replies && missingStats === 0) return 'ok';
  return tiktoks > 0 || replies ? 'part' : 'none';
}

/** Les points d'une semaine (151 au plus ; tenue à 110). */
export function weekPoints({ daysOk, produced, newHooks, spoke, reviewed, stockOk }) {
  const parts = { days: Math.min(7, daysOk) * 10, produced: Math.min(TARGETS.producedPerWeek, produced) * 2, hooks: Math.min(TARGETS.hooksPerWeek, newHooks) * 5,
    spoke: spoke ? 10 : 0, reviewed: reviewed ? 10 : 0, stock: stockOk ? 10 : 0 };
  return { parts, total: Object.values(parts).reduce((s, x) => s + x, 0) };
}

const hourBand = momentLabel;
const WEEKDAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
/** Ce qui marche : médianes des vues et des enregistrements pour 1 000 vues, par format, titre, réseau, heure, jour, accroche.
 *  measured = publications dont les vues sont notées, chacune avec day, hour, title et text. */
export function analysisOf(every) {
  // Un Reel ou un Short ne se compare jamais à un TikTok : tout se compte sur TikTok seul, sauf le tableau par réseau.
  const measured = every.filter((p) => p.network === 'tiktok');
  const group = (keyOf, list = measured) => {
    const groups = new Map();
    for (const p of list) { const k = keyOf(p); if (!k) continue; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); }
    return [...groups].map(([key, ps]) => ({ key, n: ps.length, views: median(ps.map((p) => p.views)), rate: median(ps.map(rate)), shares: median(ps.map(shareRate)), reliable: ps.length >= TARGETS.reliable }))
      .sort((a, b) => (b.reliable - a.reliable) || ((b.rate ?? -1) - (a.rate ?? -1)) || (b.views - a.views));
  };
  // Les tests d'accroches : une même phrase publiée avec au moins deux accroches différentes.
  const byPhrase = new Map();
  for (const p of measured) {
    if (!p.phrase_id || !p.hook) continue;
    if (!byPhrase.has(p.phrase_id)) byPhrase.set(p.phrase_id, { phraseId: p.phrase_id, title: p.title, text: p.text, posts: [] });
    byPhrase.get(p.phrase_id).posts.push(p);
  }
  const hooks = [...byPhrase.values()].map((g) => {
    const byHook = new Map();
    for (const p of g.posts) { const k = norm(p.hook); if (!byHook.has(k)) byHook.set(k, { hook: p.hook, ps: [] }); byHook.get(k).ps.push(p); }
    const tests = [...byHook.values()].map((h) => ({ hook: h.hook, n: h.ps.length, views: median(h.ps.map((p) => p.views)), rate: median(h.ps.map(rate)) }))
      .sort((a, b) => ((b.rate ?? -1) - (a.rate ?? -1)) || (b.views - a.views));
    return { phraseId: g.phraseId, title: g.title, text: g.text, tests };
  }).filter((g) => g.tests.length >= 2);
  return {
    baseline: { n: measured.length, views: median(measured.map((p) => p.views)), rate: median(measured.map(rate)) },
    byFormat: group((p) => p.format), byTitle: group((p) => p.title), byNetwork: group((p) => p.network, every),
    byHour: group((p) => hourBand(p.hour)), byWeekday: group((p) => WEEKDAYS[(new Date(p.day + 'T12:00:00Z').getUTCDay() + 6) % 7]),
    months: group((p) => p.day.slice(0, 7)).sort((a, b) => (a.key < b.key ? -1 : 1)),
    hooks,
  };
}

/** L'usure : un format dont la médiane des 5 dernières vidéos tombe sous la moitié de sa meilleure série de 5. */
export function wearOf(measured) {
  const byFormat = new Map();
  for (const p of [...measured].sort((a, b) => a.posted_at - b.posted_at)) { if (!p.format) continue; if (!byFormat.has(p.format)) byFormat.set(p.format, []); byFormat.get(p.format).push(p.views); }
  const alerts = [];
  for (const [format, views] of byFormat) {
    if (views.length < 10) continue;
    let best = 0;
    for (let i = 0; i + 5 <= views.length; i++) best = Math.max(best, median(views.slice(i, i + 5)));
    const last = median(views.slice(-5));
    if (last < best / 2) alerts.push({ format, best, now: last, n: views.length });
  }
  return alerts;
}

/** Le plan des jours qui restent dans la semaine : pour chaque publication prévue, une phrase et un format.
 *  Règles du dossier : une gagnante, puis un test ; jamais la même phrase deux jours de suite ; au plus 40 % sur un format
 *  et un tiers d'œuvres empruntées ; pendant une sortie, une publication sur deux sur son titre. Les vidéos déjà montées pour
 *  le plan (ready) passent d'abord, à leur jour ou au premier libre ensuite. */
export function planWeek({ today, perDay, postedToday = 0, phrases, formats, releaseTitle = null, ready = [], end = shift(monday(today), 6), perDayOf = () => perDay, candidates = CANDIDATES, rotation = null }) {
  const days = [];
  for (let d = today; d <= end; d = shift(d, 1)) days.push({ day: d, slots: Math.max(0, perDayOf(d) - (d === today ? postedToday : 0)) });
  const total = days.reduce((s, d) => s + d.slots, 0);
  if (!total) return { items: [], formats: [] };
  // Les formats : les 3 meilleurs mesurés (5 vidéos au moins), complétés par les 3 formats-candidats du dossier.
  const top = formats.filter((f) => f.reliable).slice(0, 3).map((f) => f.key);
  for (const c of candidates) if (top.length < 3 && !top.some((f) => norm(f) === norm(c))) top.push(c);
  const weights = [0.4, 0.35, 0.25], cap = Math.ceil(total * 0.4), isBorrowed = (f) => BORROWED.includes(norm(f));
  // Les formats-candidats à soi s'ajoutent en réserve, pour recevoir ce que les œuvres empruntées n'ont pas le droit de prendre.
  const list = [...top, ...candidates.filter((c) => !isBorrowed(c) && !top.some((f) => norm(f) === norm(c)))];
  const counts = list.map((_, i) => (i < top.length ? Math.floor(total * weights[i]) : 0));
  for (let i = 0; counts.reduce((s, x) => s + x, 0) < total; i = (i + 1) % top.length) counts[i]++;
  // Un tiers au plus d'œuvres empruntées : le surplus passe aux formats à soi, chacun jusqu'à 40 %.
  let surplus = Math.max(0, list.reduce((s, f, i) => s + (isBorrowed(f) ? counts[i] : 0), 0) - Math.floor(total / 3));
  for (let i = list.length - 1; i >= 0 && surplus > 0; i--) if (isBorrowed(list[i])) { const cut = Math.min(counts[i], surplus); counts[i] -= cut; surplus -= cut; }
  const own = list.map((f, i) => (isBorrowed(f) ? -1 : i)).filter((i) => i >= 0);
  // Les places libérées vont aux formats à soi les moins remplis ; au-delà de 40 % seulement s'il n'y a pas d'autre choix.
  for (let missing = total - counts.reduce((s, x) => s + x, 0); missing > 0 && own.length; missing--) {
    const room = own.filter((i) => counts[i] < cap), pool = room.length ? room : own;
    counts[pool.reduce((a, b) => (counts[b] < counts[a] ? b : a))]++;
  }
  const sequence = [], left = [...counts];
  for (let k = 0; k < total; k++) { const i = left.indexOf(Math.max(...left)); sequence.push(list[i]); left[i]--; }
  // Les phrases : gagnantes (meilleur taux) et tests (jamais utilisées, puis les plus anciennes).
  // Une phrase déjà montée ne repasse qu'en dernier.
  const prepared = new Set(ready.map((v) => v.phraseId)), fresh = (list) => list.sort((a, b) => prepared.has(a.id) - prepared.has(b.id));
  const winners = fresh(phrases.filter((p) => p.best != null).sort((a, b) => b.best - a.best));
  const tests = fresh([...phrases].sort((a, b) => (a.uses > 0) - (b.uses > 0) || (a.lastUsed || 0) - (b.lastUsed || 0)));
  const release = fresh(releaseTitle ? phrases.filter((p) => norm(p.title) === norm(releaseTitle)) : []);
  const used = new Set(), has = (p, day) => used.has(p.id + ' ' + day); // « phrase jour » déjà prévus
  const pick = (list, day) => list.find((p) => ![-1, 0, 1].some((n) => has(p, shift(day, n)))) || list.find((p) => !has(p, day)) || null;
  const waiting = [...ready].sort((a, b) => (a.day || '9').localeCompare(b.day || '9'));
  for (const d of days) {
    d.ready = [];
    for (let i; d.ready.length < d.slots && (i = waiting.findIndex((v) => !v.day || v.day <= d.day)) >= 0;) {
      const [v] = waiting.splice(i, 1), at = sequence.findIndex((f) => norm(f) === norm(v.format));
      sequence.splice(at >= 0 ? at : sequence.length - 1, 1);
      used.add(v.phraseId + ' ' + d.day);
      d.ready.push({ ...v, day: d.day, why: 'montée dans CUT' });
    }
  }
  // La rotation (rotation.js) : chaque créneau revient d'abord à un son selon son poids (tour de rôle pondéré lissé), puis à la meilleure phrase de
  // ce son ; sans ça, la sortie récente, les gagnantes et les phrases jamais testées d'un seul son prenaient toutes les places.
  const turns = [];
  if (rotation?.size) {
    const sum = [...rotation.values()].reduce((s, w) => s + w, 0), credit = new Map([...rotation.keys()].map((key) => [key, 0]));
    for (let i = 0; i < total; i++) {
      for (const [key, w] of rotation) credit.set(key, credit.get(key) + w);
      const key = [...credit.keys()].reduce((a, b) => (credit.get(b) > credit.get(a) ? b : a));
      credit.set(key, credit.get(key) - sum);
      turns.push(key);
    }
    // Les vidéos déjà prêtes ont pris leur place : seuls les créneaux restants de chaque son sont à remplir (le plan est refait après chaque montage).
    for (const v of ready) { const i = turns.indexOf(songKey(v.title || '')); if (i >= 0) turns.splice(i, 1); }
  }
  const items = [];
  let k = 0;
  for (const { day, slots, ready: done } of days) {
    items.push(...done);
    for (let s = done.length; s < slots; s++, k++) {
      let phrase = null, why = '';
      const want = turns[k], mine = (list) => (want && phrases.some((p) => songKey(p.title) === want) ? list.filter((p) => songKey(p.title) === want) : list);
      if (release.length && k % 2 === 0) { phrase = pick(mine(release), day); why = phrase ? 'sortie de ' + releaseTitle : ''; }
      if (!phrase && k % 2 === 0 && winners.length) { phrase = pick(mine(winners), day); why = phrase ? `gagnante (${Math.round(phrase.best)} pour 1 000)` : ''; }
      if (!phrase) { phrase = pick(mine(tests), day); why = phrase ? (phrase.uses ? 'la moins utilisée récemment' : 'jamais testée') : ''; }
      if (phrase) used.add(phrase.id + ' ' + day);
      items.push({ day, format: sequence[k], phraseId: phrase ? phrase.id : null, title: phrase ? phrase.title : null, text: phrase ? phrase.text : null, why: why || 'ajoute des phrases à la banque' });
    }
  }
  return { items, formats: [...new Set([...list, ...items.map((i) => i.format)])].map((f) => ({ format: f, count: items.filter((i) => i.format === f).length })).filter((f) => f.count > 0) };
}

/** Les vidéos du cloud CUT pas encore postées sur TikTok : le stock d'avance. */
export const stockOf = (userId, manual = false) => get(`SELECT COUNT(*) AS n FROM cut_videos v WHERE v.user_id = ? AND v.account = ''
  ${manual ? "AND v.made = 0 AND v.origin != 'cockpit'" : ''} AND NOT EXISTS (SELECT 1 FROM cockpit_posts p WHERE p.user_id = v.user_id AND p.cut_video_id = v.id AND p.network = 'tiktok')`, userId).n;

const postView = (p) => ({ id: p.id, network: p.network, cutVideoId: p.cut_video_id, phraseId: p.phrase_id, format: p.format, hook: p.hook, url: p.url, account: p.account || '',
  postedAt: p.posted_at, views: p.views, saves: p.saves, rate: rate(p), likes: p.likes ?? null, shares: p.shares ?? null, comments: p.comments ?? null,
  caption: p.caption || '', auto: !!p.ext_id, song: p.songKey || null, songSet: p.song || null, title: p.title || null });

/** Jours pendant lesquels une vidéo montée et pas publiée est encore proposée en rattrapage. */
const CATCH_UP = 2;

/** Tout ce que montre la page, vu depuis le fuseau tz ; maxPosts : combien de publications rendre. */
export function cockpitOf(userId, tz, at = now(), maxPosts = 150) {
  tz = zone(tz);
  const local = (ms) => localNow(ms, tz), today = local(at).day, thisWeek = monday(today), start = shift(thisWeek, -49);
  const phraseRows = all('SELECT * FROM cockpit_phrases WHERE user_id = ? ORDER BY title COLLATE NOCASE, id', userId);
  const phraseById = new Map(phraseRows.map((p) => [p.id, p]));
  const songs = songsOf(userId), songOf = postSongs(userId, songs);
  const accountOf = accountsOf(userId);
  const posts = all('SELECT * FROM cockpit_posts WHERE user_id = ? ORDER BY posted_at DESC LIMIT 5000', userId).map((p) => {
    const l = local(p.posted_at), ph = phraseById.get(p.phrase_id), key = songOf.get(p.id);
    return { ...p, account: accountOf(p.url), day: l.day, hour: Math.floor(l.minutes / 60), songKey: key, title: songs.get(key)?.title ?? null, text: ph ? ph.text : null };
  });
  const byDay = new Map();
  for (const p of posts) { if (!byDay.has(p.day)) byDay.set(p.day, []); byDay.get(p.day).push(p); }
  // Objectifs et analyse : le compte principal seul (un compte spam n'a ni le même rythme ni les mêmes vues).
  const tiktoksOn = (d, others = false) => (byDay.get(d) || []).filter((p) => p.network === 'tiktok' && !!p.account === others).length;
  const replied = new Set(all('SELECT day FROM cockpit_days WHERE user_id = ? AND day >= ?', userId, shift(start, -7)).map((r) => r.day));
  const weekRows = new Map(all('SELECT * FROM cockpit_weeks WHERE user_id = ?', userId).map((w) => [w.week, w]));
  const releases = all('SELECT * FROM cockpit_releases WHERE user_id = ? ORDER BY day', userId);
  const releaseOf = (week) => releases.find((r) => { const s = weeksBetween(r.day, week); return s >= -3 && s <= 0; }) || null;
  const modeOf = (week) => weekRows.get(week)?.mode || (releaseOf(week) ? 'sortie' : 'normal');
  // Les points ne comptent que le travail de l'artiste : ni l'atelier (made), ni « Monter ma semaine » (origin cockpit) ne remplissent « produites » ou le stock.
  const videos = all("SELECT created_at FROM cut_videos WHERE user_id = ? AND made = 0 AND origin != 'cockpit' AND created_at >= ?", userId, at - 70 * DAY).map((v) => local(v.created_at).day);
  const stock = stockOf(userId), stockManual = stockOf(userId, true);
  // Le premier jour où chaque accroche a servi (pour compter les accroches nouvelles de la semaine).
  const firstHook = new Map();
  for (const p of [...posts].reverse()) if (p.hook && !firstHook.has(norm(p.hook))) firstHook.set(norm(p.hook), p.day);

  const entry = (d, perDay, joker) => {
    const tiktoks = tiktoksOn(d), replies = replied.has(d), missingStats = (byDay.get(shift(d, -2)) || []).filter((p) => p.views == null && !p.ext_id).length; // une vidéo relevée seule n'est pas à noter
    const status = d > today ? 'future' : perDay === 0 ? 'pause' : joker === d ? 'joker' : dayStatus({ tiktoks, replies, missingStats, perDay });
    return { day: d, tiktoks, replies, missingStats, perDay, status, caught: false };
  };
  const weekOf = (week, mode) => {
    const row = weekRows.get(week) || {}, end = shift(week, 6), perDay = MODES[mode].perDay;
    const days = Array.from({ length: 7 }, (_, i) => entry(shift(week, i), perDay, row.joker_day));
    const past = days.filter((e) => e.status !== 'future'), inWeek = (d) => d >= week && d <= end;
    const daysOk = past.filter((e) => ['ok', 'joker', 'pause'].includes(e.status)).length;
    const newHooks = [...firstHook.values()].filter(inWeek).length;
    const spoke = posts.some((p) => inWeek(p.day) && SPEAK.includes(norm(p.format)));
    const stockEnd = week === thisWeek ? stockManual : row.stock_end;
    const produced = videos.filter(inWeek).length;
    const points = weekPoints({ daysOk, produced, newHooks, spoke, reviewed: !!row.reviewed, stockOk: stockEnd != null && stockEnd >= TARGETS.stockMin });
    return { week, mode, label: MODES[mode].label, perDay, perWeek: MODES[mode].perWeek, days, tiktoks: past.reduce((s, e) => s + e.tiktoks, 0),
      daysOk, daysPast: past.length, produced, newHooks, spoke, reviewed: !!row.reviewed, joker: row.joker_day || null, points: points.total, parts: points.parts };
  };
  // Mode Réduit automatique : deux semaines d'affilée sous 110 points (après 3 semaines de journal), sauf mode choisi.
  let mode = modeOf(thisWeek), autoReduced = false;
  // Depuis quand le journal est tenu : l'historique récupéré d'avant le Cockpit n'est pas une semaine manquée.
  const oldest = posts.length ? local(Math.min(...posts.map((p) => Math.max(p.posted_at, p.ext_id ? p.created_at : 0)))).day : today;
  if (!weekRows.get(thisWeek)?.mode && mode === 'normal' && oldest <= shift(thisWeek, -14)) {
    const low = [-7, -14].every((k) => { const w = shift(thisWeek, k); return weekOf(w, modeOf(w)).points < TARGETS.weekKept; });
    if (low) { mode = 'reduit'; autoReduced = true; }
  }
  const weeks = Array.from({ length: 8 }, (_, i) => { const w = shift(start, i * 7); return weekOf(w, w === thisWeek ? mode : modeOf(w)); });
  const current = weeks.at(-1), todayEntry = current.days.find((d) => d.day === today), allDays = weeks.flatMap((w) => w.days);
  // Rattrapage : un jour manqué redevient « en partie » si ses publications sont faites dans les 48 h, en plus de celles de
  // ces jours-là. Chaque publication en trop ne rattrape qu'un jour (le plus récent d'abord).
  const usedSurplus = new Map(), dayIndex = new Map(allDays.map((e) => [e.day, e]));
  for (const e of [...allDays].reverse()) {
    if (e.status !== 'none' || e.day >= today) continue;
    let need = e.perDay - e.tiktoks;
    for (const k of [1, 2]) {
      const next = dayIndex.get(shift(e.day, k));
      if (!next || next.status === 'future' || need <= 0) continue;
      const take = Math.min(need, Math.max(0, next.tiktoks - next.perDay - (usedSurplus.get(next.day) || 0)));
      usedSurplus.set(next.day, (usedSurplus.get(next.day) || 0) + take);
      need -= take;
    }
    if (need <= 0) { e.status = 'part'; e.caught = true; }
  }

  const usage = new Map(), lift = lifts(posts, at);
  for (const p of posts) {
    if (!p.phrase_id) continue;
    const u = usage.get(p.phrase_id) || { n: 0, last: 0, best: null, lifts: [] };
    u.n++; u.last = Math.max(u.last, p.posted_at);
    if (lift.has(p.id)) u.lifts.push(lift.get(p.id));
    const r = rate(p); if (r != null) u.best = Math.max(u.best ?? 0, r);
    usage.set(p.phrase_id, u);
  }
  const phrases = phraseRows.filter((ph) => !ph.hidden).map((ph) => { const u = usage.get(ph.id); return { id: ph.id, title: ph.title, text: ph.text, uses: u ? u.n : 0, lastUsed: u ? u.last : null, best: u ? u.best : null,
    auto: !!ph.auto, score: ph.score, note: ph.note, why: ph.why, rest: ph.rest, lift: u && u.lifts.length ? Math.round(median(u.lifts) * 100) / 100 : null }; });
  // Une vidéo de moins de 48 h n'a pas fini sa course : elle n'entre pas dans l'analyse.
  const settled = posts.filter((p) => p.views != null && p.posted_at <= at - 2 * DAY), measured = settled.filter((p) => !p.account);
  const accounts = [...new Set([...tiktokOthers(userId), ...settled.map((p) => p.account)])].filter(Boolean)
    .map((handle) => ({ handle, analysis: analysisOf(settled.filter((p) => p.account === handle)) }));
  const analysis = analysisOf(measured), wear = wearOf(measured.filter((p) => p.network === 'tiktok'));
  // Seuls les morceaux en campagne active entrent dans le plan, la journée et l'atelier (morceaux.js) : leurs accroches, leur sortie, leurs vidéos prêtes.
  const active = activeSongs(userId, at), inCampaign = (title) => active.has(songKey(title));
  const release = releaseOf(thisWeek), releasePlanned = release && inCampaign(release.title) ? release : null;
  // Les vidéos montées pour le plan (« Monter la semaine », CUT) et pas encore sur TikTok.
  const ready = all(`SELECT v.id, v.phrase_id, v.format, v.scheduled_day FROM cut_videos v WHERE v.user_id = ? AND v.phrase_id IS NOT NULL AND v.account = ''
    AND NOT EXISTS (SELECT 1 FROM cockpit_posts p WHERE p.user_id = v.user_id AND p.cut_video_id = v.id AND p.network = 'tiktok') ORDER BY v.created_at`, userId)
    .filter((v) => phraseById.has(v.phrase_id) && inCampaign(phraseById.get(v.phrase_id).title)).map((v) => { const ph = phraseById.get(v.phrase_id); return { videoId: v.id, day: v.scheduled_day, format: v.format, phraseId: ph.id, title: ph.title, text: ph.text }; });
  // Les formats qui rendent le mieux en ce moment, parmi ceux qui se montent seuls ; les accroches dans l'ordre où les essayer. Une « gagnante »
  // fait au moins 1,3 fois le taux d'enregistrements habituel ; une accroche des paroles attend trois semaines avant de revenir.
  const mine = posts.filter((p) => p.network === 'tiktok' && !p.account), noFilms = get('SELECT * FROM cockpit_settings WHERE user_id = ?', userId)?.pilot_films === 0;
  const formats = rankFormats(mine, lift, at).filter((f) => (noFilms ? [MOUNTED[1]] : MOUNTED).some((m) => norm(m) === norm(f.key)));
  const focus = new Set([...songs.values()].filter((s) => s.last_day && s.last_day <= today && s.last_day >= shift(today, -28)).map((s) => s.key)), recent = new Map();
  for (const p of mine) if (p.songKey && p.posted_at >= at - 7 * DAY) recent.set(p.songKey, (recent.get(p.songKey) || 0) + 1);
  const ordered = orderPhrases(phrases.filter((p) => inCampaign(p.title) && judgedOk(p)), { focus, recent, at, keyOf: (p) => songKey(p.title), weights: rotationWeights(userId) }).map((p) => ({ ...p, best: p.best != null && p.best >= 1.3 * (analysis.baseline.rate ?? 0) && !(p.auto && at - p.lastUsed < 21 * DAY) ? p.best : null }));
  const planning = { rotation: rotationWeights(userId), today, perDay: MODES[mode].perDay, postedToday: todayEntry.tiktoks, phrases: ordered, formats, candidates: noFilms ? [MOUNTED[1]] : MOUNTED, releaseTitle: releasePlanned ? releasePlanned.title : null, ready };
  // Une vidéo montée et jamais publiée passe en rattrapage aujourd'hui pendant deux jours. Ensuite elle reste dans CUT, mais ne prend plus de place :
  // sinon les vieilles vidéos remplissaient tout le plan, plus rien ne se montait et « Ma semaine » affichait 0.
  const caughtUp = (from) => ready.filter((v) => !v.day || v.day >= from);
  const plan = planWeek({ ...planning, ready: caughtUp(shift(today, -CATCH_UP)) });
  if (!active.size) for (const i of plan.items) if (!i.phraseId && !i.videoId) i.why = 'aucun morceau en campagne';
  // Ce qu'il reste à monter : les 7 prochains jours, semaine suivante comprise. Une vidéo en retard n'y compte jamais comme montée.
  const toMount = planWeek({ ...planning, ready: caughtUp(today), end: shift(today, 6), perDayOf: (d) => MODES[monday(d) === thisWeek ? mode : modeOf(monday(d))].perDay }).items.filter((i) => !i.videoId);

  const releasesView = releases.map((r) => ({ id: r.id, title: r.title, day: r.day, weeks: RELEASE_PLAN.map((step) => {
    const week = shift(monday(r.day), step.s * 7), end = shift(week, 6);
    const done = posts.filter((p) => p.day >= week && p.day <= end && !p.account && p.songKey === songKey(r.title)).length;
    return { ...step, week, done, current: week === thisWeek, past: end < today };
  }) }));
  const audience = all('SELECT * FROM cockpit_audience WHERE user_id = ? ORDER BY day', userId).map(({ user_id: _, ...a }) => a);
  const contacts = contactsOf(userId, today); // le réseau professionnel (reseau.js)
  const events = all('SELECT * FROM cockpit_events WHERE user_id = ? AND day >= ? ORDER BY day', userId, shift(today, -7)).map((e) => ({ id: e.id, title: e.title, day: e.day, note: e.note,
    inDays: Math.round((Date.parse(e.day) - Date.parse(today)) / DAY) }));
  const evenings = all('SELECT * FROM cockpit_evenings WHERE user_id = ? ORDER BY day DESC LIMIT 14', userId);
  const toFill = posts.filter((p) => p.views == null && !p.ext_id && p.posted_at <= at - 2 * DAY).reverse().map(postView);
  const tiktokTotal = posts.filter((p) => p.network === 'tiktok' && !p.account).length;

  // Les alertes du jour, de la plus urgente à la moins urgente.
  const alerts = [], dayAt = (d) => allDays.find((e) => e.day === d);
  const missed1 = dayAt(shift(today, -1))?.status === 'none', missed2 = dayAt(shift(today, -2))?.status === 'none';
  if (missed1 && posts.length) alerts.push({ level: missed2 ? 'high' : 'mid',
    text: missed2 ? 'Deux jours manqués : aujourd’hui, seulement le minimum, rien d’autre.' : 'Hier manqué : rattrape-le dans les 48 h (ses publications en plus de celles du jour).' });
  if (stock < TARGETS.stockMin) alerts.push({ level: 'high', text: `Stock à ${stock} : la prochaine séance de montage passe avant tout le reste.` });
  if (autoReduced) alerts.push({ level: 'mid', text: 'Deux semaines sous 110 points : mode Réduit cette semaine (1 TikTok par jour). On baisse la cible au lieu d’abandonner.' });
  for (const w of wear) alerts.push({ level: 'mid', text: `Usure : « ${w.format} » est passé de ${Math.round(w.best).toLocaleString('fr-FR')} à ${Math.round(w.now).toLocaleString('fr-FR')} vues médianes. Garde-le en appoint et relance 2 formats-candidats.` });
  if (toFill.length) alerts.push({ level: 'low', text: `${toFill.length} vidéo${toFill.length > 1 ? 's attendent leurs' : ' attend ses'} chiffres à 48 h.` });
  if (today === thisWeek && !current.reviewed) alerts.push({ level: 'mid', text: 'Lundi : fais le bilan de la semaine (onglet Semaine).' });
  if (!audience.some((a) => a.day >= thisWeek)) alerts.push({ level: 'low', text: 'Note tes chiffres d’audience de la semaine (onglet Audience).' });
  for (const e of events) if (e.inDays >= 0 && e.inDays <= 7) alerts.push({ level: 'low', text: `Radar : « ${e.title} » ${e.inDays === 0 ? 'sort aujourd’hui' : `sort dans ${e.inDays} jour${e.inDays > 1 ? 's' : ''}`}, prépare tes répliques.` });
  const overdue = contacts.filter((c) => c.overdue).length;
  if (overdue) alerts.push({ level: 'low', text: `${overdue} contact${overdue > 1 ? 's' : ''} à relancer (Croissance, Réseau).` });

  return {
    tz, today: { ...todayEntry, others: tiktoksOn(today, true) }, mode: { key: mode, ...MODES[mode], auto: autoReduced }, modes: MODES, targets: TARGETS, stock, stockManual, alerts,
    week: current, weeks: weeks.map(({ days, ...w }) => w), calendar: allDays,
    level: { count: tiktokTotal, levels: LEVELS, next: LEVELS.find((l) => l > tiktokTotal) || null },
    campaigns: { active: [...active], count: active.size }, plan, toMount, release: release ? { title: release.title, day: release.day, s: weeksBetween(release.day, thisWeek) } : null,
    analysis, accounts, wear, toFill, posts: posts.slice(0, maxPosts * (1 + accounts.length)).map(postView), songs: [...songs.values()].map((s) => ({ key: s.key, title: s.title })).sort((a, b) => a.title.localeCompare(b.title, 'fr')), phrases, releases: releasesView, releasePlan: RELEASE_PLAN,
    audience, contacts, contactStatuses: CONTACT_STATUSES, events, evenings: evenings.map((e) => ({ day: e.day, best: e.best, lesson: e.lesson })),
  };
}

/** Les rappels du Cockpit (vérifiés chaque minute), pour qui a réglé son rappel CUT (on connaît alors son fuseau) :
 *  à 13 h si rien n'est publié, à 21 h si le minimum n'est pas fait, le lundi à 10 h pour le bilan. Une fois par jour chacun. */
export function remindCockpit(at = now()) {
  const sent = [];
  for (const r of all(`SELECT r.user_id, r.tz FROM cut_reminders r JOIN users u ON u.id = r.user_id WHERE ${canSql('cockpit', 'u.role', 'u.id')}`)) {
    const { day, minutes } = localNow(at, r.tz), hour = Math.floor(minutes / 60);
    const kind = hour === 13 ? 'midi' : hour === 21 ? 'soir' : hour === 10 && monday(day) === day ? 'lundi' : null;
    if (!kind || get('SELECT 1 FROM cockpit_alerts WHERE user_id = ? AND kind = ? AND day = ?', r.user_id, kind, day)) continue;
    run('INSERT OR IGNORE INTO cockpit_alerts (user_id, kind, day) VALUES (?, ?, ?)', r.user_id, kind, day);
    const c = cockpitOf(r.user_id, r.tz, at);
    let body = null;
    if (kind === 'midi' && c.today.tiktoks === 0 && c.mode.perDay > 0) body = `Rien de publié aujourd'hui : ${c.mode.perDay} TikTok t'attendent (stock : ${c.stock}).`;
    if (kind === 'soir' && !['ok', 'pause', 'joker'].includes(c.today.status)) {
      const left = [c.today.tiktoks < c.mode.perDay && `${c.today.tiktoks}/${c.mode.perDay} TikTok`, !c.today.replies && 'les commentaires', c.today.missingStats > 0 && 'les chiffres à 48 h'].filter(Boolean);
      body = `Minimum pas encore fait : ${left.join(', ')}.` + (c.calendar.find((d) => d.day === shift(day, -1))?.status === 'none' ? ' Jamais deux jours de suite.' : '');
    }
    if (kind === 'lundi') body = `Bilan du lundi : ${c.weeks.at(-2).points} points la semaine dernière (tenue à 110). Choisis le mode de la semaine.`;
    if (!body) continue;
    push(r.user_id, { title: 'ONIRIQUE COCKPIT', body, url: '/cockpit' });
    sent.push({ userId: r.user_id, kind });
  }
  return sent;
}

const text = (value, max) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max) : '');
const count = (value, label) => {
  if (value === null || value === '' || value === undefined) return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 1e10) throw new HttpError(400, `${label} : un nombre entier attendu.`);
  return n;
};
const dayOrNull = (value, label) => {
  if (value === null || value === undefined || value === '') return null;
  if (!DAY_RE.test(String(value))) throw new HttpError(400, `${label} : jour invalide.`);
  return String(value);
};
/** Les champs d'une publication, vérifiés ; p = la publication modifiée (ses valeurs restent pour ce qui n'est pas donné). */
function postFields(body, userId, p = null) {
  const has = (k) => body && Object.hasOwn(body, k);
  const network = has('network') ? String(body.network) : p ? p.network : 'tiktok';
  if (!NETWORKS.includes(network)) throw new HttpError(400, 'Réseau inconnu.');
  const url = has('url') ? text(body.url, 500) : p ? p.url : '';
  if (url && !/^https:\/\/\S+$/.test(url)) throw new HttpError(400, 'Lien attendu en https://');
  const own = (table, id, label) => {
    if (id === null || id === undefined || id === '') return null;
    const row = get(`SELECT id FROM ${table} WHERE id = ? AND user_id = ?`, Number(id) || 0, userId);
    if (!row) throw new HttpError(404, `${label} introuvable.`);
    return row.id;
  };
  const songChoice = (v) => {
    if (v === null || v === '') return null;
    if (v !== '-' && !songsOf(userId).has(String(v))) throw new HttpError(404, 'Son introuvable.');
    return String(v);
  };
  const cutVideoId = has('cutVideoId') ? own('cut_videos', body.cutVideoId, 'Vidéo') : p ? p.cut_video_id : null;
  // Une vidéo montée pour le plan apporte sa phrase, son format et son compte à sa publication.
  const video = !p && cutVideoId ? get('SELECT phrase_id, format, account FROM cut_videos WHERE id = ?', cutVideoId) : null;
  const postedAt = has('postedAt') ? Number(body.postedAt) : p ? p.posted_at : now();
  if (!(postedAt > now() - 366 * DAY && postedAt < now() + 3600_000)) throw new HttpError(400, 'Date de publication invalide.');
  return {
    network, url: url || (network === 'tiktok' && video?.account ? `https://www.tiktok.com/@${video.account}` : ''), posted_at: postedAt,
    cut_video_id: cutVideoId,
    phrase_id: has('phraseId') ? own('cockpit_phrases', body.phraseId, 'Phrase') : p ? p.phrase_id : video?.phrase_id ?? null,
    format: has('format') ? text(body.format, 60) : p ? p.format : video?.format || '',
    hook: has('hook') ? text(body.hook, 200) : p ? p.hook : '',
    views: has('views') ? count(body.views, 'Vues') : p ? p.views : null,
    saves: has('saves') ? count(body.saves, 'Enregistrements') : p ? p.saves : null,
    song: has('song') ? songChoice(body.song) : p ? p.song : null,
  };
}
// Une cellule CSV : entre guillemets si besoin ; une formule (= + - @) est désamorcée pour le tableur.
export const csvCell = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return /[";\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

export function mountCockpit(app, { requireUser }) {
  const member = (req, _res, next) => (can(req.user, 'cockpit') ? next() : next(new HttpError(403, 'Le Cockpit est réservé aux membres ONIRIQUE et aux abonnés CLOUD qui ont pris l’option Cockpit.')));
  const own = (table, label) => (req) => {
    const row = get(`SELECT * FROM ${table} WHERE id = ? AND user_id = ?`, Number(req.params.id) || 0, req.user.id);
    if (!row) throw new HttpError(404, `${label} introuvable.`);
    return row;
  };
  const viewOf = (id) => { const p = get('SELECT * FROM cockpit_posts WHERE id = ?', id); return postView({ ...p, account: accountsOf(p.user_id)(p.url) }); };
  const ownPost = own('cockpit_posts', 'Publication');
  const limit = (table, userId, max, label) => { if (get(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`, userId).n >= max) throw new HttpError(400, `${label} : ${max} au plus.`); };
  const dayParam = (req) => { const day = dayOrNull(req.params.day, 'Jour'); if (!day) throw new HttpError(400, 'Jour invalide.'); return day; };

  app.get('/api/cockpit', requireUser, member, (req, res) => {
    const c = cockpitOf(req.user.id, req.query.tz);
    // Le stock vu en dernier pendant la semaine compte pour ses points, une fois la semaine passée.
    run('INSERT INTO cockpit_weeks (user_id, week, stock_end) VALUES (?, ?, ?) ON CONFLICT (user_id, week) DO UPDATE SET stock_end = excluded.stock_end', req.user.id, c.week.week, c.stockManual);
    res.json({ ...c, canMount: req.user.role === 'founder' }); // AUTOMATIQUE de CUT (outil de montage dans le navigateur) est aux fondateurs ; « Monter ma semaine » est à tous
  });
  // Le journal en CSV (pour un tableur) : séparateur « ; », comme Excel en français.
  app.get('/api/cockpit/export.csv', requireUser, member, (req, res) => {
    const phrases = new Map(all('SELECT id, title, text FROM cockpit_phrases WHERE user_id = ?', req.user.id).map((p) => [p.id, p]));
    const rows = all('SELECT * FROM cockpit_posts WHERE user_id = ? ORDER BY posted_at', req.user.id);
    const lines = [['date', 'réseau', 'titre', 'phrase', 'format', 'accroche', 'lien', 'vues', 'enregistrements', 'pour 1000 vues']]
      .concat(rows.map((p) => [new Date(p.posted_at).toISOString(), p.network, phrases.get(p.phrase_id)?.title, phrases.get(p.phrase_id)?.text, p.format, p.hook, p.url, p.views, p.saves, rate(p)]));
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="cockpit-journal.csv"' });
    res.send('﻿' + lines.map((l) => l.map(csvCell).join(';')).join('\r\n'));
  });

  app.post('/api/cockpit/posts', requireUser, member, (req, res) => {
    if (get('SELECT COUNT(*) AS n FROM cockpit_posts WHERE user_id = ? AND created_at > ?', req.user.id, now() - DAY).n >= 100) throw new HttpError(429, 'Cent publications notées en un jour : c’est le maximum.');
    const f = postFields(req.body, req.user.id);
    const id = run(`INSERT INTO cockpit_posts (user_id, network, cut_video_id, phrase_id, format, hook, url, posted_at, views, saves, song, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, req.user.id, f.network, f.cut_video_id, f.phrase_id, f.format, f.hook, f.url, f.posted_at, f.views, f.saves, f.song, now()).lastInsertRowid;
    res.status(201).json(viewOf(id));
  });
  app.patch('/api/cockpit/posts/:id', requireUser, member, (req, res) => {
    const p = ownPost(req), f = postFields(req.body, req.user.id, p);
    run(`UPDATE cockpit_posts SET network = ?, cut_video_id = ?, phrase_id = ?, format = ?, hook = ?, url = ?, posted_at = ?, views = ?, saves = ?, song = ? WHERE id = ?`,
      f.network, f.cut_video_id, f.phrase_id, f.format, f.hook, f.url, f.posted_at, f.views, f.saves, f.song, p.id);
    res.json(viewOf(p.id));
  });
  app.delete('/api/cockpit/posts/:id', requireUser, member, (req, res) => {
    run('DELETE FROM cockpit_posts WHERE id = ?', ownPost(req).id);
    res.json({ ok: true });
  });
  // « J'ai répondu aux commentaires » : coché ou décoché pour un jour.
  app.put('/api/cockpit/days/:day', requireUser, member, (req, res) => {
    const day = dayParam(req);
    if (req.body?.replies === true) run('INSERT OR IGNORE INTO cockpit_days (user_id, day) VALUES (?, ?)', req.user.id, day);
    else run('DELETE FROM cockpit_days WHERE user_id = ? AND day = ?', req.user.id, day);
    res.json({ day, replies: req.body?.replies === true });
  });
  // La semaine : le mode (null : celui par défaut), le joker (un jour de la semaine, ou null), le bilan du lundi fait.
  app.put('/api/cockpit/weeks/:day', requireUser, member, (req, res) => {
    const week = dayParam(req);
    if (monday(week) !== week) throw new HttpError(400, 'Une semaine se désigne par son lundi.');
    const row = get('SELECT * FROM cockpit_weeks WHERE user_id = ? AND week = ?', req.user.id, week) || {};
    const body = req.body || {};
    const mode = Object.hasOwn(body, 'mode') ? body.mode ?? null : row.mode ?? null;
    if (mode !== null && !Object.hasOwn(MODES, mode)) throw new HttpError(400, 'Mode inconnu.');
    if (mode === 'pause' && row.mode !== 'pause' && get(`SELECT 1 FROM cockpit_weeks WHERE user_id = ? AND mode = 'pause' AND week != ? AND week > ?`, req.user.id, week, shift(week, -84))) {
      throw new HttpError(400, 'Une seule semaine de pause par trimestre : la dernière date de moins de 12 semaines.');
    }
    const joker = Object.hasOwn(body, 'joker') ? dayOrNull(body.joker, 'Joker') : row.joker_day ?? null;
    if (joker && (joker < week || joker > shift(week, 6))) throw new HttpError(400, 'Le joker se pose sur un jour de cette semaine.');
    const reviewed = Object.hasOwn(body, 'reviewed') ? (body.reviewed ? 1 : 0) : row.reviewed ?? 0;
    run(`INSERT INTO cockpit_weeks (user_id, week, mode, joker_day, reviewed) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (user_id, week) DO UPDATE SET mode = excluded.mode, joker_day = excluded.joker_day, reviewed = excluded.reviewed`, req.user.id, week, mode, joker, reviewed);
    res.json({ week, mode, joker, reviewed: !!reviewed });
  });
  app.put('/api/cockpit/evenings/:day', requireUser, member, (req, res) => {
    const day = dayParam(req), best = text(req.body?.best, 500), lesson = text(req.body?.lesson, 500);
    run('INSERT INTO cockpit_evenings (user_id, day, best, lesson) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, day) DO UPDATE SET best = excluded.best, lesson = excluded.lesson', req.user.id, day, best, lesson);
    res.json({ day, best, lesson });
  });

  // Une phrase (text), ou plusieurs d'un coup (texts : une par ligne collée dans la page, 50 au plus).
  app.post('/api/cockpit/phrases', requireUser, member, (req, res) => {
    const title = text(req.body?.title, 100), many = Array.isArray(req.body?.texts);
    const texts = (many ? req.body.texts.slice(0, 50) : [req.body?.text]).map((t) => text(t, 300)).filter(Boolean);
    if (!title || !texts.length) throw new HttpError(400, 'Le titre et la phrase sont attendus.');
    if (get('SELECT COUNT(*) AS n FROM cockpit_phrases WHERE user_id = ?', req.user.id).n + texts.length > 2000) throw new HttpError(400, 'Phrases : 2000 au plus.');
    const made = texts.map((t) => ({ id: Number(run('INSERT INTO cockpit_phrases (user_id, title, text, created_at) VALUES (?, ?, ?, ?)', req.user.id, title, t, now()).lastInsertRowid),
      title, text: t, uses: 0, lastUsed: null, best: null }));
    res.status(201).json(many ? made : made[0]);
  });
  app.patch('/api/cockpit/phrases/:id', requireUser, member, (req, res) => {
    const ph = own('cockpit_phrases', 'Phrase')(req);
    const title = req.body?.title === undefined ? ph.title : text(req.body.title, 100), phrase = req.body?.text === undefined ? ph.text : text(req.body.text, 300);
    if (!title || !phrase) throw new HttpError(400, 'Le titre et la phrase sont attendus.');
    run('UPDATE cockpit_phrases SET title = ?, text = ? WHERE id = ?', title, phrase, ph.id);
    res.json({ id: ph.id, title, text: phrase });
  });
  // Une phrase retirée : les publications qui l'utilisaient restent, sans phrase.
  app.delete('/api/cockpit/phrases/:id', requireUser, member, (req, res) => {
    const ph = own('cockpit_phrases', 'Phrase')(req);
    run('UPDATE cockpit_posts SET phrase_id = NULL WHERE phrase_id = ?', ph.id);
    run('UPDATE cut_videos SET phrase_id = NULL WHERE phrase_id = ?', ph.id);
    // Tirée des paroles : elle reste écartée, sinon elle reviendrait à la prochaine lecture.
    if (ph.auto) run('UPDATE cockpit_phrases SET hidden = 1 WHERE id = ?', ph.id);
    else run('DELETE FROM cockpit_phrases WHERE id = ?', ph.id);
    res.json({ ok: true });
  });

  app.post('/api/cockpit/releases', requireUser, member, (req, res) => {
    const title = text(req.body?.title, 100), day = dayOrNull(req.body?.day, 'Date de sortie');
    if (!title || !day) throw new HttpError(400, 'Le titre et la date de sortie sont attendus.');
    limit('cockpit_releases', req.user.id, 200, 'Sorties');
    const id = run('INSERT INTO cockpit_releases (user_id, title, day, created_at) VALUES (?, ?, ?, ?)', req.user.id, title, day, now()).lastInsertRowid;
    run('DELETE FROM cockpit_hidden_songs WHERE user_id = ? AND key = ?', req.user.id, songKey(title)); // une nouvelle sortie fait revenir un morceau retiré
    res.status(201).json({ id: Number(id), title, day });
  });
  app.delete('/api/cockpit/releases/:id', requireUser, member, (req, res) => {
    run('DELETE FROM cockpit_releases WHERE id = ?', own('cockpit_releases', 'Sortie')(req).id);
    res.json({ ok: true });
  });

  app.put('/api/cockpit/audience/:day', requireUser, member, (req, res) => {
    const day = dayParam(req);
    const v = { spotify: count(req.body?.spotify, 'Spotify'), tiktok: count(req.body?.tiktok, 'TikTok'), instagram: count(req.body?.instagram, 'Instagram'), youtube: count(req.body?.youtube, 'YouTube') };
    if (Object.values(v).every((x) => x == null)) throw new HttpError(400, 'Au moins un chiffre attendu.');
    run(`INSERT INTO cockpit_audience (user_id, day, spotify, tiktok, instagram, youtube) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (user_id, day) DO UPDATE SET spotify = excluded.spotify, tiktok = excluded.tiktok, instagram = excluded.instagram, youtube = excluded.youtube`, req.user.id, day, v.spotify, v.tiktok, v.instagram, v.youtube);
    res.json({ day, ...v });
  });
  app.delete('/api/cockpit/audience/:day', requireUser, member, (req, res) => {
    run('DELETE FROM cockpit_audience WHERE user_id = ? AND day = ?', req.user.id, dayParam(req));
    res.json({ ok: true });
  });

  // Les contacts : reseau.js (réseau professionnel, une seule base).

  app.post('/api/cockpit/events', requireUser, member, (req, res) => {
    const title = text(req.body?.title, 120), day = dayOrNull(req.body?.day, 'Date'), note = text(req.body?.note, 300);
    if (!title || !day) throw new HttpError(400, 'Le titre et la date sont attendus.');
    limit('cockpit_events', req.user.id, 1000, 'Radar');
    const id = run('INSERT INTO cockpit_events (user_id, title, day, note, created_at) VALUES (?, ?, ?, ?, ?)', req.user.id, title, day, note, now()).lastInsertRowid;
    res.status(201).json({ id: Number(id), title, day, note });
  });
  app.delete('/api/cockpit/events/:id', requireUser, member, (req, res) => {
    run('DELETE FROM cockpit_events WHERE id = ?', own('cockpit_events', 'Événement')(req).id);
    res.json({ ok: true });
  });
}
