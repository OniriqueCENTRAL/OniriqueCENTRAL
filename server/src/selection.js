// LA SÉLECTION DES MORCEAUX EN CAMPAGNE ET LA MÉMOIRE DES GÉNÉRATIONS (Cockpit). Le module léger, lu par le plan (cockpit.js), le cloud CUT
// (cut.js), les relevés (cockpitauto.js) et l'atelier (pilote.js) : les morceaux choisis par l'artiste (la source de vérité), les générations
// demandées au moteur de CUT et les chiffres de chaque relevé. Les analyses et les recettes sont dans morceaux.js.
import crypto from 'node:crypto';
import { db, get, all, run, now } from './db.js';
import { HttpError } from './auth.js';
import { songsOf, songKey } from './cockpitsongs.js';
import { promotable } from './accroches.js';
import { rotationSongs } from './rotation.js';

db.exec(`CREATE TABLE IF NOT EXISTS cockpit_campaign_songs (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  song       TEXT NOT NULL,
  status     TEXT NOT NULL,            -- active, pause, off
  origin     TEXT NOT NULL DEFAULT 'artiste', -- artiste : choisi par l'artiste ; reprise : repris du pilote d'avant les campagnes
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, song)
)`);
// Chaque changement de statut, pour l'historique d'une campagne.
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_campaign_log (
  id      INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  song    TEXT NOT NULL,
  status  TEXT NOT NULL,
  at      INTEGER NOT NULL
)`);
// Une génération : une vidéo que le Cockpit a demandée au moteur de CUT. Elle reste quand la vidéo part du cloud (status).
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_generations (
  id         TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  song       TEXT NOT NULL,
  video_id   INTEGER,
  phrase_id  INTEGER,
  format     TEXT NOT NULL DEFAULT '',
  via        TEXT NOT NULL DEFAULT 'atelier', -- atelier : monté sur le serveur ; cut : « Monter la semaine » dans CUT
  recipe     TEXT,
  sources    TEXT,
  status     TEXT NOT NULL,            -- en cours, prete, echec, supprimee, expiree, remplacee
  error      TEXT,
  edits      TEXT,                     -- les retouches dans CUT : [{ videoId, at }]
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
)`);
db.exec('CREATE INDEX IF NOT EXISTS cockpit_generations_song ON cockpit_generations (user_id, song, created_at)');
// Les chiffres d'une publication à chaque relevé : les bilans à 24 h, 72 h et 7 jours.
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_post_snaps (
  post_id  INTEGER NOT NULL REFERENCES cockpit_posts(id) ON DELETE CASCADE,
  at       INTEGER NOT NULL,
  views    INTEGER,
  likes    INTEGER,
  comments INTEGER,
  shares   INTEGER,
  saves    INTEGER,
  PRIMARY KEY (post_id, at)
)`);

const DAY = 86_400_000;
export const STATUSES = { active: 'En campagne', pause: 'En pause', off: 'Hors campagne' };
export const GEN_STATUS = { demandee: 'variante demandée', annulee: 'variante annulée', 'en cours': 'en cours de montage', prete: 'prête', echec: 'échec du montage', supprimee: 'supprimée du cloud', expiree: 'retirée du cloud (jamais publiée)', remplacee: 'remplacée' };
export const json = (s, d = null) => { try { return JSON.parse(s) ?? d; } catch { return d; } };

// ——— La sélection : la source de vérité ———
/** Pose la sélection au premier passage. Un membre qui se servait déjà du pilote retrouve en campagne les morceaux qu'il promouvait
 *  (origine « reprise », à garder ou à retirer) : sinon son atelier s'arrêterait d'un coup. Un nouveau membre part de zéro. */
function seed(userId, at) {
  if (get('SELECT campaigns_at FROM cockpit_settings WHERE user_id = ?', userId)?.campaigns_at) return;
  if (!get('SELECT 1 FROM cockpit_campaign_songs WHERE user_id = ?', userId)
    && get('SELECT 1 FROM cut_videos WHERE user_id = ? AND made = 1 UNION ALL SELECT 1 FROM cockpit_posts WHERE user_id = ? AND phrase_id IS NOT NULL LIMIT 1', userId, userId)) {
    for (const key of promotable(userId, at).keys()) {
      run("INSERT OR IGNORE INTO cockpit_campaign_songs (user_id, song, status, origin, created_at, updated_at) VALUES (?, ?, 'active', 'reprise', ?, ?)", userId, key, at, at);
      run("INSERT INTO cockpit_campaign_log (user_id, song, status, at) VALUES (?, ?, 'active', ?)", userId, key, at);
    }
  }
  run('INSERT INTO cockpit_settings (user_id, campaigns_at) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET campaigns_at = excluded.campaigns_at', userId, at);
}
/** Le statut de chaque morceau qui a eu une campagne (clé → { status, origin, since, created }). */
export function campaignsOfUser(userId, at = now()) {
  seed(userId, at);
  return new Map(all('SELECT song, status, origin, created_at, updated_at FROM cockpit_campaign_songs WHERE user_id = ?', userId)
    .map((r) => [r.song, { status: r.status, origin: r.origin, since: r.updated_at, created: r.created_at }]));
}
/** Les clés des morceaux en campagne active : seuls eux peuvent être proposés, montés ou conseillés. */
// La rotation de l'accueil (rotation.js), quand elle est allumée, remplace les campagnes : seuls ses sons prêts dans le CLOUD, jamais un autre.
export const activeSongs = (userId, at = now()) => rotationSongs(userId, at) || new Set([...campaignsOfUser(userId, at)].filter(([, c]) => c.status === 'active').map(([k]) => k));
/** Change le statut d'un morceau de la discographie. Rien n'est effacé : vidéos, générations et chiffres restent. */
export function setCampaign(userId, key, status, at = now()) {
  if (!Object.hasOwn(STATUSES, status)) throw new HttpError(400, 'Statut inconnu : active, pause ou off.');
  if (!songsOf(userId).has(key)) throw new HttpError(404, 'Ce morceau n’est pas dans ta discographie.');
  seed(userId, at);
  const was = get('SELECT status FROM cockpit_campaign_songs WHERE user_id = ? AND song = ?', userId, key);
  if (was?.status === status) return false;
  if (!was && status === 'off') return false;
  if (status === 'active' && get("SELECT COUNT(*) AS n FROM cockpit_campaign_songs WHERE user_id = ? AND status = 'active'", userId).n >= 50) throw new HttpError(400, '50 morceaux en campagne au plus.');
  run(`INSERT INTO cockpit_campaign_songs (user_id, song, status, origin, created_at, updated_at) VALUES (?, ?, ?, 'artiste', ?, ?)
    ON CONFLICT (user_id, song) DO UPDATE SET status = excluded.status, origin = 'artiste', updated_at = excluded.updated_at`, userId, key, status, at, at);
  run('INSERT INTO cockpit_campaign_log (user_id, song, status, at) VALUES (?, ?, ?, ?)', userId, key, status, at);
  return true;
}

// ——— Les générations : ce que le Cockpit demande au moteur de CUT ———
export const newId = () => 'g' + crypto.randomBytes(9).toString('base64url');
export function startGeneration(userId, { song, phraseId = null, format = '', via = 'atelier', recipe = null }, at = now()) {
  const id = newId();
  run("INSERT INTO cockpit_generations (id, user_id, song, phrase_id, format, via, recipe, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'en cours', ?, ?)",
    id, userId, song, phraseId, format, via, recipe ? JSON.stringify(recipe) : null, at, at);
  return id;
}
export function finishGeneration(id, { videoId, sources = [], recipe = null, format = null }, at = now()) {
  run(`UPDATE cockpit_generations SET status = 'prete', video_id = ?, sources = ?, recipe = COALESCE(?, recipe), format = COALESCE(?, format), error = NULL, updated_at = ? WHERE id = ?`,
    videoId, JSON.stringify([...new Set(sources.filter((s) => s != null))]), recipe ? JSON.stringify(recipe) : null, format, at, id);
}
export const failGeneration = (id, error, at = now()) => run("UPDATE cockpit_generations SET status = 'echec', error = ?, updated_at = ? WHERE id = ?", String(error || '').slice(0, 300), at, id);
/** Une vidéo générée quitte le cloud (supprimée, retirée, remplacée) : sa génération le garde en mémoire. Ses sources ne bougent pas. */
export function endVideo(video, status, at = now()) {
  if (!video?.generation_id) return;
  const g = get('SELECT * FROM cockpit_generations WHERE id = ? AND user_id = ?', video.generation_id, video.user_id);
  if (!g) return;
  if (g.video_id === video.id) run('UPDATE cockpit_generations SET status = ?, updated_at = ? WHERE id = ?', status, at, g.id);
  else run('UPDATE cockpit_generations SET edits = ?, updated_at = ? WHERE id = ?', JSON.stringify(json(g.edits, []).map((e) => (e.videoId === video.id ? { ...e, gone: at } : e))), at, g.id);
}
/** La provenance d'une vidéo qui entre dans le cloud CUT depuis CUT. Une vidéo du plan (« Monter la semaine ») est générée par le Cockpit ;
 *  la retouche d'une vidéo du Cockpit garde son origine et sa génération ; tout le reste (import, montage à la main) n'est jamais du Cockpit. */
export function provenanceOf(userId, { phraseId = null, format = '', fromVideo = null }, at = now()) {
  const parent = fromVideo ? get("SELECT id, song, generation_id FROM cut_videos WHERE id = ? AND user_id = ? AND origin = 'cockpit'", Number(fromVideo) || 0, userId) : null;
  if (parent) return { origin: 'cockpit', song: parent.song, generationId: parent.generation_id, editedFrom: parent.id };
  if (phraseId) {
    const ph = get('SELECT title FROM cockpit_phrases WHERE id = ? AND user_id = ?', phraseId, userId);
    if (ph) return { origin: 'cockpit', song: songKey(ph.title), generationId: startGeneration(userId, { song: songKey(ph.title), phraseId, format, via: 'cut', recipe: { via: 'Monter la semaine, dans CUT', format } }, at), editedFrom: null, fresh: true };
  }
  return { origin: '', song: null, generationId: null, editedFrom: null };
}
/** Une fois la vidéo gardée : sa génération la connaît. */
export function noteUpload(prov, videoId, at = now()) {
  if (!prov.generationId) return;
  if (prov.fresh) return finishGeneration(prov.generationId, { videoId }, at);
  const g = get('SELECT edits FROM cockpit_generations WHERE id = ?', prov.generationId);
  if (g) run('UPDATE cockpit_generations SET edits = ?, updated_at = ? WHERE id = ?', JSON.stringify([...json(g.edits, []), { videoId, at }].slice(-30)), at, prov.generationId);
}
/** Les publications d'une vidéo générée portent sa génération. */
export function linkGenerations(userId) {
  run(`UPDATE cockpit_posts SET generation_id = (SELECT v.generation_id FROM cut_videos v WHERE v.id = cockpit_posts.cut_video_id AND v.user_id = cockpit_posts.user_id)
    WHERE user_id = ? AND generation_id IS NULL AND cut_video_id IS NOT NULL`, userId);
}
/** Les vidéos montées par l'atelier avant cette mémoire (made = 1) viennent du Cockpit : elles reçoivent leur génération, une fois. */
export function backfill(at = now()) {
  const uses = !!get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'cut_bg_uses'");
  for (const v of all("SELECT v.*, p.title FROM cut_videos v LEFT JOIN cockpit_phrases p ON p.id = v.phrase_id WHERE v.made = 1 AND v.generation_id IS NULL")) {
    const d = json(v.detail, {}), song = v.title ? songKey(v.title) : '', id = newId();
    const sources = uses ? all('SELECT DISTINCT bg_id FROM cut_bg_uses WHERE video_id = ?', v.id).map((u) => u.bg_id) : [];
    run("INSERT INTO cockpit_generations (id, user_id, song, video_id, phrase_id, format, via, recipe, sources, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'atelier', ?, ?, 'prete', ?, ?)",
      id, v.user_id, song, v.id, v.phrase_id, v.format, JSON.stringify({ genes: d.genes || null, format: v.format, base: 'avant les campagnes' }), JSON.stringify(sources), v.created_at, at);
    run("UPDATE cut_videos SET origin = 'cockpit', song = ?, generation_id = ? WHERE id = ?", song || null, id, v.id);
  }
  run(`UPDATE cockpit_posts SET generation_id = (SELECT v.generation_id FROM cut_videos v WHERE v.id = cockpit_posts.cut_video_id AND v.user_id = cockpit_posts.user_id)
    WHERE generation_id IS NULL AND cut_video_id IS NOT NULL`);
}

// ——— Les relevés : les chiffres d'une publication à chaque passage ———
/** Garde les chiffres du moment d'une publication de moins de 10 jours (les bilans à 24 h, 72 h et 7 jours). */
export function snapPost(postId, f, at = now()) {
  if (!postId || [f.views, f.likes, f.comments, f.shares, f.saves].every((x) => x == null)) return;
  const p = get('SELECT posted_at FROM cockpit_posts WHERE id = ?', postId);
  if (!p || at - p.posted_at > 10 * DAY || at < p.posted_at) return;
  run('INSERT OR REPLACE INTO cockpit_post_snaps (post_id, at, views, likes, comments, shares, saves) VALUES (?, ?, ?, ?, ?, ?, ?)', postId, at, f.views ?? null, f.likes ?? null, f.comments ?? null, f.shares ?? null, f.saves ?? null);
}

