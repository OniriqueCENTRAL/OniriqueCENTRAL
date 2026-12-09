// ONIRIQUE CUT (site/cut) : le montage se fait dans le navigateur, qui encode la vidéo image par image en H.264 (ou, faute
// de WebCodecs, l'enregistre en temps réel). Le serveur en fait le MP4 que TikTok, Instagram et YouTube acceptent sans
// broncher : H.264 + AAC, 1080 × 1920, 30 images par seconde constantes. Réservé aux comptes qui ont
// ONIRIQUE CLOUD (membres ONIRIQUE et abonnés aux outils). Rien n'est gardé : les fichiers sont effacés aussitôt.
// Seule exception : le cloud CUT des fondateurs (les vidéos qu'ils choisissent de garder, dossier cut-library), qu'ils
// retrouvent aussi sur téléphone dans l'appweb ONIRIQUE CUT (site/mes-videos), pour les envoyer vers TikTok.
//
// Le son : la page envoie d'abord celui du passage tel qu'il est dans le fichier (WAV, POST /api/cut/audio), puis la
// vidéo (POST /api/cut/mp4?audio=…&offset=…). Le son n'est encodé qu'une fois, en AAC 320 kb/s, à sa fréquence d'origine,
// au lieu de passer par l'enregistrement du navigateur (déjà compressé) puis par une seconde compression.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { HttpError, rateLimit, can, canSql, signedUntil } from './auth.js';
import { testing } from './mail.js';
import { db, get, all, run, now, setting, setSetting } from './db.js';
import { push } from './push.js';
import { platformConfigured, instagramAccess, instagramName } from './social.js';
import { stockOf, TARGETS } from './cockpit.js';
import { provenanceOf, noteUpload, endVideo, campaignsOfUser, STATUSES } from './selection.js';
import { songsOf } from './cockpitsongs.js';
import { storedManual, cutsOnly, atelierPrefs, hookOf } from './extraits.js';
import { fontOf } from './atelier.js';
import { treeOf } from './cutbrain.js';

db.exec(`CREATE TABLE IF NOT EXISTS cut_videos (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  stored_as  TEXT NOT NULL,
  size       INTEGER NOT NULL,
  duration   REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
)`);
// La corbeille de « Trier mes vidéos » : la ligne de la vidéo telle quelle, son fichier dans cut-library/corbeille, 7 jours.
db.exec(`CREATE TABLE IF NOT EXISTS cut_video_trash (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  row        TEXT NOT NULL,
  trashed_at INTEGER NOT NULL
)`);
export const TRASH_DAYS = 7;
// Le rappel quotidien des fondateurs (« poste ton TikTok ») : leur heure, leur fuseau, et le dernier jour où il est parti.
db.exec(`CREATE TABLE IF NOT EXISTS cut_reminders (
  user_id  INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  time     TEXT NOT NULL,
  tz       TEXT NOT NULL,
  last_day TEXT NOT NULL DEFAULT ''
)`);
// Les Reels Instagram programmés depuis le cloud CUT (fondateurs) : la vidéo est copiée ici et part à l'heure dite.
// trial : '' (Reel normal), 'MANUAL' (Reel d'essai, montré d'abord aux non-abonnés ; on le partage à ses abonnés dans
// l'appli) ou 'SS_PERFORMANCE' (Reel d'essai partagé tout seul à ses abonnés s'il marche bien).
db.exec(`CREATE TABLE IF NOT EXISTS cut_reels (
  id           INTEGER PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cut_video_id INTEGER,
  name         TEXT NOT NULL,
  stored_as    TEXT NOT NULL,
  size         INTEGER NOT NULL,
  caption      TEXT NOT NULL DEFAULT '',
  trial        TEXT NOT NULL DEFAULT '',
  publish_at   INTEGER NOT NULL,
  status       TEXT NOT NULL DEFAULT 'scheduled',
  media_id     TEXT,
  permalink    TEXT,
  error        TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL
)`);
const reelsDir = path.join(config.dataDir, 'cut-reels');
fs.mkdirSync(reelsDir, { recursive: true });
const TRIALS = ['', 'MANUAL', 'SS_PERFORMANCE'];
// Un envoi coupé par un redémarrage a peut-être abouti : il n'est pas refait tout seul, pour ne pas publier deux fois.
run(`UPDATE cut_reels SET status = 'failed', error = 'Envoi interrompu par un redémarrage du serveur : regarde sur Instagram avant de reprogrammer.' WHERE status = 'uploading'`);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, testing ? 0 : ms));
/** Un Reel publié en trois temps : Instagram va chercher la vidéo ici (lien signé), la prépare, puis on la publie. */
async function publishReel(reel, { igId, token, call, graph }) {
  const videoUrl = config.publicUrl + reelUrl(reel.id, 3);
  const body = new URLSearchParams({ media_type: 'REELS', video_url: videoUrl, caption: reel.caption, access_token: token });
  if (reel.trial) body.set('trial_params', JSON.stringify({ graduation_strategy: reel.trial }));
  else body.set('share_to_feed', 'true');
  const { id: container } = await call(`${graph}/${igId}/media`, { method: 'POST', body });
  // Instagram prépare la vidéo (quelques secondes à quelques minutes) : on regarde toutes les 15 s, 10 minutes au plus.
  for (let k = 0; ; k++) {
    const { status_code: state } = await call(`${graph}/${container}?${new URLSearchParams({ fields: 'status_code', access_token: token })}`);
    if (state === 'FINISHED') break;
    if (state === 'ERROR' || state === 'EXPIRED' || k >= 40) throw new Error(state === 'ERROR' ? 'Instagram n\'a pas accepté la vidéo (format ou durée).' : 'Instagram n\'a pas fini de préparer la vidéo à temps.');
    await pause(15_000);
  }
  const { id } = await call(`${graph}/${igId}/media_publish`, { method: 'POST', body: new URLSearchParams({ creation_id: container, access_token: token }) });
  const { permalink = null } = await call(`${graph}/${id}?${new URLSearchParams({ fields: 'permalink', access_token: token })}`).catch(() => ({}));
  return { id, permalink };
}
let reelsBusy = false;
/** Publie les Reels dont l'heure est passée, un à la fois (appelé chaque minute). Un Reel publié ne garde plus son fichier ici. */
export async function publishDueReels() {
  if (reelsBusy) return;
  reelsBusy = true;
  try {
    for (const reel of all(`SELECT * FROM cut_reels WHERE status = 'scheduled' AND publish_at <= ? ORDER BY publish_at`, now())) {
      const access = await instagramAccess(reel.user_id).catch(() => null);
      if (!access) {
        // Instagram pas encore relié : le Reel attend. Après 12 h de retard, il ne part plus tout seul (pas de rafale le jour où l'on relie).
        if (now() - reel.publish_at > 12 * 3600_000) run(`UPDATE cut_reels SET status = 'failed', error = ? WHERE id = ?`, "Instagram n'était pas relié à l'heure prévue : relie-le, puis reprogramme ce Reel.", reel.id);
        else run(`UPDATE cut_reels SET error = ? WHERE id = ?`, 'En attente : relie ton compte Instagram pour qu\'il parte.', reel.id);
        continue;
      }
      run(`UPDATE cut_reels SET status = 'uploading', error = '' WHERE id = ?`, reel.id);
      try {
        const { id, permalink } = await publishReel(reel, access);
        run(`UPDATE cut_reels SET status = 'published', media_id = ?, permalink = ?, error = '' WHERE id = ?`, id, permalink, reel.id);
        fs.rmSync(path.join(reelsDir, reel.stored_as), { force: true });
      } catch (error) {
        run(`UPDATE cut_reels SET status = 'failed', error = ? WHERE id = ?`, String(error.message).replace(/^Instagram refuse : .*permission.*/i, 'Instagram refuse la publication : reconnecte ton compte Instagram (la permission de publier a été ajoutée).').slice(0, 300), reel.id);
      }
    }
  } finally {
    reelsBusy = false;
  }
}
const clocks = new Map(); // fuseau → son horloge : en créer une coûte cent fois plus que de s'en servir
/** Le jour (AAAA-MM-JJ) et la minute de la journée à l'instant ms, dans le fuseau tz. */
export function localNow(ms, tz) {
  let f = clocks.get(tz);
  if (!f) clocks.set(tz, f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
  const p = Object.fromEntries(f.formatToParts(ms).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}
const minutesOf = (time) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
/** Vérifié chaque minute : le rappel part une fois par jour, dans l'heure qui suit l'heure choisie (un serveur redémarré ne le rate pas). */
export function remindCut(at = now()) {
  const sent = [];
  for (const r of all("SELECT r.* FROM cut_reminders r JOIN users u ON u.id = r.user_id WHERE u.role IN ('vip', 'beta', 'betaf', 'admin', 'founder')")) {
    const { day, minutes } = localNow(at, r.tz), late = minutes - minutesOf(r.time);
    if (r.last_day === day || late < 0 || late >= 60) continue;
    run('UPDATE cut_reminders SET last_day = ? WHERE user_id = ?', day, r.user_id);
    // La vidéo prévue pour aujourd'hui, s'il y en a une : le rappel la nomme et l'ouvre.
    const planned = get(`SELECT id, name FROM cut_videos v WHERE user_id = ? AND scheduled_day = ?
      AND NOT EXISTS (SELECT 1 FROM cockpit_posts p WHERE p.user_id = v.user_id AND p.cut_video_id = v.id AND p.network = 'tiktok') ORDER BY created_at LIMIT 1`, r.user_id, day);
    // Le stock d'avance (vidéos du cloud pas encore postées sur TikTok, d'après le Cockpit) : sous le minimum, le rappel le dit.
    const stock = stockOf(r.user_id), low = stock < TARGETS.stockMin ? ` Stock bas (${stock}) : monte des vidéos aujourd'hui.` : ` Stock : ${stock} vidéos d'avance.`;
    push(r.user_id, planned
      ? { title: 'ONIRIQUE CUT', body: `C'est l'heure de poster ton TikTok du jour : « ${planned.name} ».${low}`, url: '/mes-videos?v=' + planned.id }
      : { title: 'ONIRIQUE CUT', body: `C'est l'heure de poster ton TikTok du jour.${low}`, url: '/mes-videos' });
    sent.push(r.user_id);
  }
  return sent;
}

// Le planning : le jour où une vidéo gardée doit être postée (AAAA-MM-JJ, dans le fuseau du fondateur).
if (!all('PRAGMA table_info(cut_videos)').some((c) => c.name === 'scheduled_day')) db.exec('ALTER TABLE cut_videos ADD COLUMN scheduled_day TEXT');
// La description proposée par CUT (style TikTok), reprise par l'appweb et pour YouTube.
if (!all('PRAGMA table_info(cut_videos)').some((c) => c.name === 'caption')) db.exec("ALTER TABLE cut_videos ADD COLUMN caption TEXT NOT NULL DEFAULT ''");
// La recette du montage (le son, le passage, les réglages, les clips, les coupes retouchées), pour le rééditer plus tard.
// Les clips eux-mêmes restent sur l'appareil du fondateur : seuls leurs noms et tailles sont ici.
// La phrase (banque du Cockpit) et le format d'une vidéo montée pour le plan de la semaine.
if (!all('PRAGMA table_info(cut_videos)').some((c) => c.name === 'phrase_id')) db.exec('ALTER TABLE cut_videos ADD COLUMN phrase_id INTEGER');
if (!all('PRAGMA table_info(cut_videos)').some((c) => c.name === 'format')) db.exec("ALTER TABLE cut_videos ADD COLUMN format TEXT NOT NULL DEFAULT ''");
if (!all('PRAGMA table_info(cut_videos)').some((c) => c.name === 'edit')) db.exec('ALTER TABLE cut_videos ADD COLUMN edit TEXT');
// Le compte TikTok à qui la vidéo est destinée ('' : le principal) ; made : montée par l'atelier du Cockpit (pilote.js), detail : comment.
// origin : 'cockpit' pour une vidéo générée par le Cockpit (atelier, ou « Monter la semaine »), '' pour une vidéo importée ou montée à la main ;
// song : la clé du morceau, generation_id : sa génération (morceaux.js) ; edited_from : la vidéo du Cockpit dont celle-ci est une retouche dans CUT.
for (const [column, type] of [['account', "TEXT NOT NULL DEFAULT ''"], ['made', 'INTEGER NOT NULL DEFAULT 0'], ['detail', 'TEXT'],
  ['origin', "TEXT NOT NULL DEFAULT ''"], ['song', 'TEXT'], ['generation_id', 'TEXT'], ['edited_from', 'INTEGER']]) {
  if (!all('PRAGMA table_info(cut_videos)').some((c) => c.name === column)) db.exec(`ALTER TABLE cut_videos ADD COLUMN ${column} ${type}`);
}
// Le TikTok d'une vidéo gardée, jamais envoyé tout seul : tiktok_at NULL = à l'heure de son Short YouTube, 0 = pas de rappel,
// sinon l'heure choisie. tiktok_notified : l'heure pour laquelle la notification est déjà partie (une heure changée en renvoie une).
for (const column of ['tiktok_at', 'tiktok_notified']) if (!all('PRAGMA table_info(cut_videos)').some((c) => c.name === column)) db.exec(`ALTER TABLE cut_videos ADD COLUMN ${column} INTEGER`);
// La banque de fonds : les clips (vidéos, photos) qu'un fondateur garde pour les réutiliser d'un son à l'autre.
db.exec(`CREATE TABLE IF NOT EXISTS cut_backgrounds (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  stored_as  TEXT NOT NULL,
  mime       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  created_at INTEGER NOT NULL
)`);
// Les dossiers de la banque (« Harry Potter », « Mangas »…) : chaque fond est dans un dossier, ou dans aucun.
db.exec(`CREATE TABLE IF NOT EXISTS cut_bg_folders (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  created_at INTEGER NOT NULL
)`);
if (!all('PRAGMA table_info(cut_backgrounds)').some((c) => c.name === 'folder_id')) db.exec('ALTER TABLE cut_backgrounds ADD COLUMN folder_id INTEGER');
// Un Short fait depuis le cloud CUT garde la vidéo d'où il vient : elle ne peut pas partir deux fois.
if (!all('PRAGMA table_info(youtube_videos)').some((c) => c.name === 'cut_video_id')) db.exec('ALTER TABLE youtube_videos ADD COLUMN cut_video_id INTEGER');
/** Les vidéos gardées (cols) avec l'heure de leur Short (youtube_at ; les Shorts d'avant le lien se reconnaissent à leur nom) et leur heure
 *  TikTok (slot, null sans heure). Avec userId : celles d'un membre. */
const tiktokRows = (cols, userId = null) => all(`SELECT ${cols}, (SELECT MAX(p.posted_at) FROM cockpit_posts p WHERE p.user_id = v.user_id AND p.cut_video_id = v.id AND p.network = 'tiktok') AS posted_at,
    (SELECT MAX(y.publish_at) FROM youtube_videos y WHERE y.user_id = v.user_id AND y.kind != 'beat' AND y.status != 'draft'
      AND (y.cut_video_id = v.id OR (y.cut_video_id IS NULL AND y.filename = v.name || '.mp4'))) AS youtube_at
  FROM cut_videos v WHERE ? IS NULL OR v.user_id = ? ORDER BY v.created_at DESC`, userId, userId)
  .map((v) => ({ ...v, slot: v.tiktok_at === 0 ? null : v.tiktok_at ?? v.youtube_at }));
/** Vérifié chaque minute : à l'heure TikTok d'une vidéo pas encore postée, une notification l'ouvre, prête à envoyer (dans
 *  l'heure qui suit au plus : un serveur redémarré ne la rate pas, et une vieille heure ne sonne pas). */
export function remindTiktok(at = now()) {
  const sent = [];
  const members = new Set(all(`SELECT u.id FROM users u WHERE ${canSql('cockpit', 'u.role', 'u.id')}`).map((u) => u.id));
  for (const v of tiktokRows('v.id, v.user_id, v.name, v.tiktok_at, v.tiktok_notified, v.made, v.account')) {
    if (!v.slot || v.slot > at || at - v.slot >= 3600_000 || v.tiktok_notified === v.slot || v.posted_at || !members.has(v.user_id)) continue;
    run('UPDATE cut_videos SET tiktok_notified = ? WHERE id = ?', v.slot, v.id);
    push(v.user_id, { title: 'TikTok à publier', body: `« ${v.name} » est prête${v.account ? ` pour @${v.account}` : ''} : touche pour l'envoyer sur TikTok.`, url: v.made ? '/cockpit#jour' : '/mes-videos?v=' + v.id });
    sent.push(v.id);
  }
  return sent;
}
const LIBRARY_MAX = 1024 * 1024 * 1024; // une vidéo gardée : 1 Go au plus
// La banque de fonds est ouverte aux abonnés CLOUD, limitée à 3 Go ; les membres ONIRIQUE n'ont pas de limite (max null).
export const bankMax = (user) => (['vip', 'beta', 'betaf', 'admin', 'founder'].includes(user.role) ? null : setting('cut_bank_max', 3 * 1024 ** 3));
export const bankUsed = (userId) => get('SELECT COALESCE(SUM(size), 0) AS n FROM cut_backgrounds WHERE user_id = ?', userId).n;
/** Le type d'un fond d'après ses premiers octets (jamais d'après ce qu'annonce le navigateur) ; null si ce n'est ni une vidéo ni une photo. */
export function backgroundType(head) {
  if (head.toString('latin1', 4, 8) === 'ftyp') return head.toString('latin1', 8, 10) === 'qt' ? 'video/quicktime' : 'video/mp4';
  if (head.readUInt32BE(0) === 0x1a45dfa3) return 'video/webm';
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
// Les liens de lecture et de téléchargement des vidéos gardées : signés, valables 6 heures (une balise <video> n'envoie pas de jeton).
let key = null; // lue une fois : elle ne change jamais
function signKey() {
  key ||= setting('cut_key', null);
  if (!key) { key = crypto.randomBytes(32).toString('hex'); setSetting('cut_key', key); }
  return key;
}
const sign = (text) => crypto.createHmac('sha256', signKey()).update(text).digest('base64url');
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const videoUrl = (id, download = false) => { const e = signedUntil(), d = download ? 1 : 0; return `/api/cut/video/${id}?e=${e}&d=${d}&s=${sign(`cutvideo.${id}.${e}.${d}`)}`; };
// L'image d'aperçu : le lien change une fois par jour, pour que le téléphone la garde en cache d'une visite à l'autre.
const DAY = 86_400_000;
const posterUrl = (id) => { const e = (Math.floor(now() / DAY) + 2) * DAY; return `/api/cut/poster/${id}?e=${e}&s=${sign(`cutposter.${id}.${e}`)}`; };
export const videoView = (v) => ({ id: v.id, name: v.name, size: v.size, duration: v.duration, createdAt: v.created_at, scheduledDay: v.scheduled_day || null, phraseId: v.phrase_id ?? null, format: v.format || '', caption: v.caption || '', account: v.account || '', made: !!v.made, hasEdit: !!v.edit,
  // La catégorie du cloud CUT : 'cockpit' (générée par le Cockpit, retouchée ou non dans CUT) ou '' (importée, ou montée à la main).
  origin: v.origin === 'cockpit' ? 'cockpit' : '', song: v.song || null, generationId: v.generation_id || null, editedFrom: v.edited_from || null, parentId: v.parent_id || null,
  url: videoUrl(v.id), downloadUrl: videoUrl(v.id, true), poster: posterUrl(v.id) });
const shortUrl = (id) => { const e = signedUntil(); return `/api/cut/short/${id}?e=${e}&s=${sign(`cutshort.${id}.${e}`)}`; };
const reelUrl = (id, hours = 6) => { const e = now() + hours * 3600_000; return `/api/cut/reel/${id}?e=${e}&s=${sign(`cutreel.${id}.${e}`)}`; };
const backgroundUrl = (id) => { const e = signedUntil(); return `/api/cut/background/${id}?e=${e}&s=${sign(`cutbg.${id}.${e}`)}`; };
const backgroundView = (b) => ({ id: b.id, name: b.name, type: b.mime, size: b.size, createdAt: b.created_at, folderId: b.folder_id || null, url: backgroundUrl(b.id) });
// L'aperçu (une image de la vidéo, 360 px de large) est fait par ffmpeg à sa première demande, puis gardé à côté de la
// vidéo. Un à la fois : le serveur a peu de mémoire.
let posterQueue = Promise.resolve();
const makePoster = (video, poster, duration) => (posterQueue = posterQueue.then(() => (fs.existsSync(poster) || testing ? null
  : new Promise((resolve) => execFile('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-ss', Math.min(1, duration / 2).toFixed(2), '-i', video,
    '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '4', poster], { timeout: 60_000 }, () => resolve()))))); // pas de ffmpeg pendant les tests

const MAX_BYTES = 600 * 1024 * 1024; // une minute en 1080p tient largement dedans
const AUDIO_MAX = 300 * 1024 * 1024; // trois minutes en WAV 24 bits stéréo 48 kHz : 52 Mo
const VIDEO_TTL = 60 * 60_000; // une vidéo prête se télécharge pendant une heure
const AUDIO_TTL = 30 * 60_000; // un son envoyé sans vidéo derrière est effacé au bout d'une demi-heure

/** offset : de combien de secondes le son démarre après le début de la vidéo (négatif : avant). */
// raw : la vidéo arrive en H.264 brut, encodée image par image par la page : gardée telle quelle à 30 images par seconde
// exactes (aucun second encodage, donc aucune perte, et presque rien à faire pour le serveur). Sinon, l'enregistrement en
// temps réel est réencodé en x264, réglé pour tenir dans la mémoire du serveur (1 cœur, moins de 2 Go).
// reorder : le H.264 brut a des images rangées dans le désordre (images B, encodeurs d'Apple). Copié tel quel, il perdrait
// leur ordre d'affichage (une image qui revient en arrière à chaque coupe sur iPhone) : il est alors décodé dans le bon
// ordre et réencodé en x264, sans images B. fast (case « Export rapide ») : ce réencodage va 3 à 5 fois plus vite.
// hq (« Export Haute qualité ») : 60 images par seconde, et un réencodage encore plus fin (CRF 12).
export const cutArgs = (input, output, audio = null, offset = 0, raw = false, reorder = false, fast = false, hq = false) => ['-y', '-hide_banner', '-loglevel', 'error',
  ...(raw ? ['-r', hq ? '60' : '30', '-f', 'h264'] : []), '-i', input,
  ...(audio ? [...(offset > 0 ? ['-itsoffset', offset.toFixed(3)] : offset < 0 ? ['-ss', (-offset).toFixed(3)] : []), '-i', audio,
    // Pas de -shortest avec le H.264 brut copié : ffmpeg y perd tout le son (le son a déjà la durée exacte de la vidéo).
    '-map', '0:v:0', '-map', '1:a:0', ...(raw ? [] : ['-shortest'])] : []),
  ...(raw && !reorder ? ['-c:v', 'copy'] : ['-vf', 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=' + (hq ? 60 : 30) + ',format=yuv420p',
    '-c:v', 'libx264', '-preset', hq ? 'medium' : fast ? 'veryfast' : 'slow', '-crf', hq ? '12' : fast ? '15' : '14', '-threads', '1', '-x264-params', 'rc-lookahead=20', '-profile:v', 'high', '-tune', 'film',
    ...(reorder ? ['-bf', '0'] : [])]),
  '-c:a', 'aac', '-b:a', '320k',
  '-movflags', '+faststart', output];

function toMp4(input, output, audio, offset, raw, reorder = false, fast = false, hq = false) {
  if (testing) { fs.copyFileSync(input, output); return Promise.resolve(); } // pas de ffmpeg pendant les tests
  return new Promise((resolve, reject) => execFile('ffmpeg', cutArgs(input, output, audio, offset, raw, reorder, fast, hq), { timeout: (hq ? 30 : 10) * 60_000 }, (error, _out, stderr) =>
    (error ? reject(new HttpError(500, 'La conversion en MP4 a échoué : ' + (String(stderr || error.message).trim().split('\n').pop().slice(0, 160) || 'ffmpeg'))) : resolve())));
}

/** Le titre d'un Short qui n'en a pas reçu : la phrase entre « » de la description (réplique du film ou ligne chantée),
 *  sinon le nom de la vidéo sans « - ONIRIQUE CUT » (jamais « Titre - ONIRIQUE CUT »). */
export function shortTitle(name, caption = '') {
  const quote = (/«\s*(.+?)\s*»/.exec(String(caption)) || [])[1];
  const base = quote ? `« ${quote} »` : String(name || '').replace(/\s*-?\s*ONIRIQUE CUT.*$/i, '').trim();
  return base.replace(/[<>]/g, '').trim().slice(0, 100) || 'Short';
}

/** Le numéro d'une nouvelle vidéo : jamais celui d'une vidéo effacée (SQLite le redonnerait, et le téléphone montrerait l'ancienne, gardée chez lui). */
export function nextVideoId() {
  const id = Math.max(Number(setting('cut_video_seq', 0)) || 0, get('SELECT MAX(m) AS m FROM (SELECT MAX(id) AS m FROM cut_videos UNION ALL SELECT MAX(cut_video_id) FROM cockpit_posts UNION ALL SELECT MAX(cut_video_id) FROM youtube_videos UNION ALL SELECT MAX(cut_video_id) FROM cut_reels)').m || 0) + 1;
  setSetting('cut_video_seq', id);
  return id;
}
export const libDir = path.join(config.dataDir, 'cut-library');
const trashDir = path.join(libDir, 'corbeille');
/** La corbeille de plus de 7 jours part pour de bon (fichiers compris). */
export function purgeTrash(userId, at = now()) {
  for (const t of all('SELECT id, row FROM cut_video_trash WHERE user_id = ? AND trashed_at < ?', userId, at - TRASH_DAYS * 86_400_000)) {
    const row = JSON.parse(t.row);
    for (const f of [row.stored_as, row.stored_as + '.jpg']) fs.rmSync(path.join(trashDir, f), { force: true });
    run('DELETE FROM cut_video_trash WHERE id = ?', t.id);
  }
}
const channelOf = (userId) => get('SELECT channel_title FROM youtube_accounts WHERE user_id = ?', userId)?.channel_title || null;
/** Programme une vidéo du cloud CUT en Short : elle est copiée vers les Shorts (youtube.js), qui la publie à l'heure dite. */
export function scheduleShort(v, { title, description, publishAt, tags = '' }) {
  if (!channelOf(v.user_id)) throw new HttpError(400, 'Relie d\'abord ta chaîne YouTube dans ton compte (Shorts YouTube).');
  if (get(`SELECT COUNT(*) AS n FROM youtube_videos WHERE user_id = ? AND status != 'published'`, v.user_id).n >= 30) {
    throw new HttpError(400, 'Trente Shorts attendent déjà : laisse-en partir avant d\'en programmer d\'autres.');
  }
  // Déjà en Short (programmé, en attente ou publié) : on ne la renvoie pas. Les Shorts d'avant le lien se reconnaissent à leur nom.
  if (get('SELECT 1 FROM youtube_videos WHERE user_id = ? AND (cut_video_id = ? OR (cut_video_id IS NULL AND filename = ?))', v.user_id, v.id, v.name + '.mp4')) {
    throw new HttpError(409, 'Cette vidéo est déjà en Short (programmée ou publiée) : elle ne part pas deux fois.');
  }
  const storedAs = crypto.randomBytes(16).toString('hex');
  fs.mkdirSync(config.videosDir, { recursive: true });
  fs.copyFileSync(path.join(libDir, v.stored_as), path.join(config.videosDir, storedAs));
  return run(`INSERT INTO youtube_videos (user_id, stored_as, filename, mime, size, title, description, publish_at, status, tags, cut_video_id, created_at)
    VALUES (?, ?, ?, 'video/mp4', ?, ?, ?, ?, 'scheduled', ?, ?, ?)`, v.user_id, storedAs, v.name + '.mp4', v.size, title, description, publishAt, tags, v.id, now()).lastInsertRowid;
}

export function mountCut(app, { requireUser, receiveFile, wrap }) {
  const dir = path.join(config.dataDir, 'cut');
  fs.mkdirSync(dir, { recursive: true });
  for (const name of fs.readdirSync(dir)) fs.rmSync(path.join(dir, name), { force: true }); // restes d'un redémarrage

  const member = (req, _res, next) => (can(req.user, 'sounds') ? next()
    : next(new HttpError(403, 'ONIRIQUE CUT est réservé aux membres ONIRIQUE et aux abonnés CLOUD : onirique.store/cloud.')));

  // Les sons envoyés, en attente de leur vidéo : id → { userId, file, timer }.
  const audios = new Map();
  const forget = (id) => {
    const a = audios.get(id);
    if (!a) return;
    clearTimeout(a.timer);
    fs.rmSync(a.file, { force: true });
    audios.delete(id);
  };

  // Les vidéos prêtes, à télécharger par lien signé (?link=1) : id → { userId, file, size }.
  const videos = new Map();

  // ——— Le cloud CUT des membres ONIRIQUE (vip, admin, fondateurs) ———
  fs.mkdirSync(libDir, { recursive: true });
  // Les fichiers dont la vidéo n'existe plus (compte supprimé, par exemple) partent au démarrage. Les dossiers
  // (la corbeille de « Trier mes vidéos ») restent : rmSync sans recursive refuse un dossier et arrêtait le serveur.
  const kept = new Set(all('SELECT stored_as FROM cut_videos').map((v) => v.stored_as));
  for (const entry of fs.readdirSync(libDir, { withFileTypes: true })) {
    if (entry.isFile() && !kept.has(entry.name.replace(/\.jpg$/, ''))) fs.rmSync(path.join(libDir, entry.name), { force: true });
  }
  // Les membres ONIRIQUE, l'équipe et les abonnés CLOUD qui ont l'option Cockpit (le Cockpit y range ses vidéos).
  const onirique = (req, _res, next) => (can(req.user, 'cockpit') ? next() : next(new HttpError(403, 'Le cloud CUT vient avec le Cockpit.')));
  const ownVideo = (req) => {
    const v = get('SELECT * FROM cut_videos WHERE id = ? AND user_id = ?', Number(req.params.id) || 0, req.user.id);
    if (!v) throw new HttpError(404, 'Vidéo introuvable.');
    return v;
  };

  app.post('/api/cut/library', requireUser, member, onirique, wrap(async (req, res) => {
    rateLimit(`cut-library:${req.user.id}`, 120, 3600_000);
    // ?from= : une vidéo que l'export vient de préparer (déjà sur le serveur, pas renvoyée par le navigateur).
    const from = req.query.from ? videos.get(String(req.query.from)) : null;
    if (req.query.from && (!from || from.userId !== req.user.id)) throw new HttpError(404, "La vidéo de l'export n'est plus sur le serveur : relance l'export.");
    const length = from ? from.size : Number(req.headers['content-length']);
    if (!Number.isFinite(length) || length <= 0) throw new HttpError(411, 'Taille de la vidéo inconnue.');
    // Le même seuil que les sons de ONIRIQUE CLOUD : le disque ne se remplit jamais au-delà.
    const disk = fs.statfsSync(config.dataDir), total = disk.blocks * disk.bsize, used = total - disk.bavail * disk.bsize;
    if ((used + length) / total > setting('sounds_disk_max', 0.8)) throw new HttpError(507, "Le disque du serveur est presque plein : la vidéo n'a pas été gardée.");
    const stored = from ? { storedAs: crypto.randomBytes(16).toString('hex'), size: from.size } : await receiveFile(req, libDir, LIBRARY_MAX), file = path.join(libDir, stored.storedAs);
    if (from) await fs.promises.copyFile(from.file, file);
    const head = Buffer.alloc(12), fd = fs.openSync(file, 'r');
    fs.readSync(fd, head, 0, 12, 0);
    fs.closeSync(fd);
    if (head.toString('latin1', 4, 8) !== 'ftyp') { fs.rmSync(file, { force: true }); throw new HttpError(400, 'Vidéo MP4 attendue.'); }
    const name = String(req.query.name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').trim().slice(0, 100) || 'Vidéo ONIRIQUE CUT';
    const duration = Math.max(0, Math.min(3600, Number(req.query.duration) || 0));
    const caption = String(req.query.caption || '').replace(/[\u0000-\u0009\u000b-\u001f]+/g, '').trim().slice(0, 2200);
    // Montée pour le plan du Cockpit : sa phrase (à soi), son format et son jour.
    const phrase = req.query.phrase ? get('SELECT id FROM cockpit_phrases WHERE id = ? AND user_id = ?', Number(req.query.phrase) || 0, req.user.id) : null;
    const format = phrase ? String(req.query.format || '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 60) : '';
    const day = phrase && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(req.query.day)) ? String(req.query.day) : null;
    // Sa catégorie, fixée à l'entrée : une vidéo du plan du Cockpit (« Monter la semaine ») ou la retouche d'une vidéo du Cockpit (?from_video=)
    // est rangée dans « Générées par Cockpit » ; tout le reste dans « Mes vidéos ».
    const prov = provenanceOf(req.user.id, { phraseId: phrase?.id ?? null, format, fromVideo: req.query.from_video || null });
    const id = run('INSERT INTO cut_videos (id, user_id, name, stored_as, size, duration, caption, phrase_id, format, scheduled_day, origin, song, generation_id, edited_from, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      nextVideoId(), req.user.id, name, stored.storedAs, stored.size, duration, caption, phrase?.id ?? null, format, day, prov.origin, prov.song, prov.generationId, prov.editedFrom, now()).lastInsertRowid;
    noteUpload(prov, Number(id));
    res.status(201).json(videoView(get('SELECT * FROM cut_videos WHERE id = ?', id)));
  }));
  app.get('/api/cut/library', requireUser, member, onirique, (req, res) => {
    purgeTrash(req.user.id);
    // tiktokAt : le jour où la vidéo est partie sur TikTok, d'après le Cockpit (« J'ai posté sur TikTok ») ; tiktokSlot : l'heure
    // prévue, tiktokChoice : le réglage (null : comme YouTube, 0 : pas de rappel, sinon l'heure choisie).
    // cockpit : les morceaux de la catégorie « Générées par Cockpit » (ceux de la discographie qui ont des vidéos générées, et ceux en campagne).
    const songs = songsOf(req.user.id), campaigns = campaignsOfUser(req.user.id), list = tiktokRows('v.*', req.user.id).map((v) => ({ ...videoView(v), songTitle: v.song ? songs.get(v.song)?.title || null : null, tiktokAt: v.posted_at, tiktokSlot: v.slot, tiktokChoice: v.tiktok_at, youtubeAt: v.youtube_at }));
    const keys = new Set([...list.filter((v) => v.origin === 'cockpit' && v.song).map((v) => v.song), ...[...campaigns].filter(([, c]) => c.status !== 'off').map(([k]) => k)]);
    res.json({ videos: list, stock: stockOf(req.user.id), devices: get('SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?', req.user.id).n,
      cockpit: [...keys].filter((k) => songs.has(k)).map((k) => ({ key: k, title: songs.get(k).title, status: campaigns.get(k)?.status || 'off', label: STATUSES[campaigns.get(k)?.status || 'off'], count: list.filter((v) => v.origin === 'cockpit' && v.song === k).length }))
        .sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || a.title.localeCompare(b.title, 'fr')) });
  });
  // Supprimer une vidéo n'efface que ce fichier : jamais les fonds ni les clips dont elle est faite. Générée par le Cockpit, sa génération
  // reste dans l'historique de la campagne (morceaux.js).
  app.delete('/api/cut/library/:id', requireUser, member, onirique, (req, res) => {
    const v = ownVideo(req);
    endVideo(v, 'supprimee');
    run('DELETE FROM cut_videos WHERE id = ?', v.id);
    fs.rmSync(path.join(libDir, v.stored_as), { force: true });
    fs.rmSync(path.join(libDir, v.stored_as + '.jpg'), { force: true });
    res.json({ ok: true });
  });
  // « Trier mes vidéos » : toutes les vidéos générées par le Cockpit jusqu'à maintenant, d'un coup. Jamais une vidéo importée ou montée à la main,
  // ni la retouche d'une vidéo du Cockpit faite dans CUT ; jamais un son, des paroles, un fond ou une publication. Elles vont 7 jours dans une
  // corbeille (fichier gardé à part, ligne gardée telle quelle) d'où « Restaurer » les remet ; leurs publications et générations restent au journal.
  const generatedBefore = (userId, before) => all(`SELECT v.*, EXISTS (SELECT 1 FROM cockpit_posts p WHERE p.user_id = v.user_id AND p.cut_video_id = v.id) AS posted
    FROM cut_videos v WHERE v.user_id = ? AND v.origin = 'cockpit' AND v.edited_from IS NULL AND v.created_at <= ?`, userId, before);
  app.get('/api/cut/library/cockpit/tri', requireUser, member, onirique, (req, res) => {
    purgeTrash(req.user.id);
    const at = now(), list = generatedBefore(req.user.id, at);
    const trash = get('SELECT COUNT(*) AS n, MAX(trashed_at) AS at FROM cut_video_trash WHERE user_id = ?', req.user.id);
    res.json({ at, count: list.length, songs: new Set(list.map((v) => v.song).filter(Boolean)).size, bytes: list.reduce((n, v) => n + (v.size || 0), 0),
      published: list.filter((v) => v.posted).length, unpublished: list.filter((v) => !v.posted).length,
      kept: get("SELECT COUNT(*) AS n FROM cut_videos WHERE user_id = ? AND origin = 'cockpit' AND edited_from IS NOT NULL", req.user.id).n,
      trash: trash.n ? { count: trash.n, until: trash.at + TRASH_DAYS * 86_400_000 } : null });
  });
  app.post('/api/cut/library/cockpit/supprimer', requireUser, member, onirique, (req, res) => {
    rateLimit(`cut-tri:${req.user.id}`, 20, 3600_000);
    const before = Number(req.body?.before);
    if (!Number.isFinite(before) || before > now()) throw new HttpError(400, 'Relance « Trier mes vidéos » : le décompte a changé.');
    const list = generatedBefore(req.user.id, before), at = now();
    fs.mkdirSync(trashDir, { recursive: true });
    for (const v of list) {
      const { posted: _, ...row } = v;
      for (const f of [v.stored_as, v.stored_as + '.jpg']) { try { fs.renameSync(path.join(libDir, f), path.join(trashDir, f)); } catch { /* vignette absente */ } }
      run('INSERT INTO cut_video_trash (id, user_id, row, trashed_at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET row = excluded.row, trashed_at = excluded.trashed_at', v.id, req.user.id, JSON.stringify(row), at);
      endVideo(v, 'supprimee');
      run('DELETE FROM cut_videos WHERE id = ?', v.id);
    }
    res.json({ count: list.length, bytes: list.reduce((n, v) => n + (v.size || 0), 0), until: at + TRASH_DAYS * 86_400_000 });
  });
  app.post('/api/cut/library/corbeille/restaurer', requireUser, member, onirique, (req, res) => {
    purgeTrash(req.user.id);
    let n = 0;
    for (const t of all('SELECT * FROM cut_video_trash WHERE user_id = ?', req.user.id)) {
      const row = JSON.parse(t.row);
      if (get('SELECT 1 FROM cut_videos WHERE id = ?', row.id)) { run('DELETE FROM cut_video_trash WHERE id = ?', t.id); continue; }
      for (const f of [row.stored_as, row.stored_as + '.jpg']) { try { fs.renameSync(path.join(trashDir, f), path.join(libDir, f)); } catch { /* vignette absente */ } }
      run(`INSERT INTO cut_videos (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, ...Object.values(row));
      if (row.generation_id) run("UPDATE cockpit_generations SET status = 'prete', updated_at = ? WHERE id = ? AND user_id = ? AND video_id = ? AND status = 'supprimee'", now(), row.generation_id, req.user.id, row.id);
      run('DELETE FROM cut_video_trash WHERE id = ?', t.id);
      n++;
    }
    res.json({ restored: n });
  });
  // La recette du montage : gardée juste après l'export, relue par « Rééditer ce montage ».
  app.put('/api/cut/library/:id/edit', requireUser, member, onirique, (req, res) => {
    const v = ownVideo(req), body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Montage attendu.');
    const edit = JSON.stringify(body);
    if (edit.length > 150_000) throw new HttpError(413, 'Ce montage est trop long à garder.');
    run('UPDATE cut_videos SET edit = ? WHERE id = ?', edit, v.id);
    res.json({ ok: true });
  });
  app.get('/api/cut/library/:id/edit', requireUser, member, onirique, (req, res) => {
    const v = ownVideo(req);
    if (!v.edit) throw new HttpError(404, "Cette vidéo a été faite avant que CUT ne garde ses montages.");
    const edit = JSON.parse(v.edit);
    if (!edit.cockpit) return res.json(edit);
    // Une vidéo de l'atelier d'avant : ses coupes sont retrouvées, pour que CUT rouvre les mêmes extraits.
    if (!edit.manual) edit.manual = storedManual(v.id, edit);
    if (!edit.look) { // le style de l'atelier n'était pas gardé : celui qu'il donnait à ces réglages (accroche « artiste - titre », couleurs de l'arborescence)
      const p = edit.prefs ||= {}, d = JSON.parse(v.detail || '{}'), tree = treeOf().values;
      Object.assign(p, atelierPrefs({ mode: p.lyricsMode, font: p.lyricFont, caps: p.caps, rhymeColor: tree.rhymeColor || '#ff2525', hook: d.words?.artist ? hookOf(d.words.artist, edit.title) : '',
        replica: p.introOn && { font: fontOf(tree.iFont || 'Anton'), size: (Number(tree.iSize) || 80) / 100, color: tree.iColor || '#ff2525', volume: 1 } }));
    }
    res.json(cutsOnly(edit));
  });
  // Le planning : le jour où la vidéo doit partir (null : pas de jour).
  app.patch('/api/cut/library/:id', requireUser, member, onirique, (req, res) => {
    const v = ownVideo(req);
    // Le titre et la description (page « Mes vidéos CUT ») ; le jour prévu (appweb), seulement s'il est donné.
    if (typeof req.body?.name === 'string') {
      const name = req.body.name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').trim().slice(0, 100);
      if (!name) throw new HttpError(400, 'Titre attendu.');
      run('UPDATE cut_videos SET name = ? WHERE id = ?', name, v.id);
    }
    if (typeof req.body?.caption === 'string') run('UPDATE cut_videos SET caption = ? WHERE id = ?', req.body.caption.replace(/[\u0000-\u0009\u000b-\u001f]+/g, '').trim().slice(0, 2200), v.id);
    if ('day' in (req.body || {})) {
      const day = req.body.day ?? null;
      if (day !== null && !/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(day))) throw new HttpError(400, 'Jour invalide.');
      run('UPDATE cut_videos SET scheduled_day = ? WHERE id = ?', day, v.id);
    }
    // Le rappel TikTok : null (à l'heure du Short), 0 (pas de rappel) ou une heure à venir.
    if ('tiktok' in (req.body || {})) {
      const t = req.body.tiktok;
      if (t !== null && t !== 0 && !(Number.isInteger(t) && t > now() - 60_000 && t < now() + 366 * DAY)) throw new HttpError(400, "Choisis une date à venir, dans l'année.");
      run('UPDATE cut_videos SET tiktok_at = ? WHERE id = ?', t, v.id);
    }
    res.json(videoView(get('SELECT * FROM cut_videos WHERE id = ?', v.id)));
  });

  // En Short YouTube programmé : la vidéo est copiée ici vers les Shorts (youtube.js), qui la publie à l'heure dite.
  app.post('/api/cut/library/:id/youtube', requireUser, member, onirique, wrap(async (req, res) => {
    if (!can(req.user, 'youtube')) throw new HttpError(403, "Les Shorts YouTube ne sont pas ouverts à ce compte.");
    const v = ownVideo(req);
    if (!channelOf(req.user.id)) throw new HttpError(400, 'Relie d\'abord ta chaîne YouTube dans ton compte (Shorts YouTube).');
    const title = String(req.body?.title || '').replace(/[<>]/g, '').trim().slice(0, 100) || shortTitle(v.name, v.caption);
    const description = String(req.body?.description ?? v.caption).replace(/[<>]/g, '').trim().slice(0, 5000);
    const publishAt = Number(req.body?.publishAt);
    // Les mots-clés cachés du Short (« lyrics video », « rap fr »…) : 500 caractères au plus, comme YouTube.
    const tags = (Array.isArray(req.body?.tags) ? req.body.tags : []).map((t) => String(t).replace(/[<>,]/g, '').trim().slice(0, 30)).filter(Boolean).join(',').slice(0, 500);
    if (!(publishAt > now() - 60_000 && publishAt < now() + 366 * 86_400_000)) throw new HttpError(400, "Choisis une date à venir, dans l'année.");
    const id = scheduleShort(v, { title, description, publishAt, tags });
    res.status(201).json({ id, title, publishAt });
  }));
  // Les Shorts déjà programmés (leurs heures), pour trouver le prochain jour libre.
  app.get('/api/cut/youtube', requireUser, member, onirique, wrap(async (req, res) => {
    const allowed = can(req.user, 'youtube');
    const shorts = allowed ? all('SELECT id, stored_as, filename, status, publish_at, cut_video_id FROM youtube_videos WHERE user_id = ? AND kind != ?', req.user.id, 'beat') : [];
    const names = new Map(all('SELECT id, name FROM cut_videos WHERE user_id = ?', req.user.id).map((v) => [v.name + '.mp4', v.id]));
    res.json({ allowed, channel: allowed ? channelOf(req.user.id) : null,
      scheduled: shorts.filter((x) => x.status === 'scheduled' || x.status === 'uploading').map((x) => x.publish_at),
      // Les vidéos du cloud CUT déjà en Short, et la lecture des Shorts pas encore partis (leur fichier attend ici).
      inShorts: [...new Set(shorts.map((x) => x.cut_video_id ?? names.get(x.filename)).filter(Boolean))],
      // L’heure prévue (ou l’état) du Short de chaque vidéo du cloud CUT, affichée sur son aperçu.
      slots: Object.fromEntries(shorts.map((x) => [x.cut_video_id ?? names.get(x.filename), { at: x.publish_at, status: x.status }]).filter(([id]) => id)),
      plays: Object.fromEntries(shorts.filter((x) => x.status !== 'published' && fs.existsSync(path.join(config.videosDir, x.stored_as))).map((x) => [x.id, shortUrl(x.id)])) });
  }));
  // La lecture d'un Short qui attend son heure, par lien signé (une balise <video> n'envoie pas de jeton).
  app.get('/api/cut/short/:id', (req, res) => {
    const id = Number(req.params.id) || 0, e = Number(req.query.e), sig = String(req.query.s || '');
    if (!(e > now()) || !same(sig, sign(`cutshort.${id}.${e}`))) throw new HttpError(403, 'Ce lien a expiré : rouvre le menu Shorts.');
    const x = get('SELECT * FROM youtube_videos WHERE id = ?', id);
    if (!x || !fs.existsSync(path.join(config.videosDir, x.stored_as))) throw new HttpError(404, 'Vidéo introuvable.');
    res.sendFile(path.join(config.videosDir, x.stored_as), { headers: { 'Content-Type': x.mime, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
  });

  // ——— Les Reels Instagram programmés (fondateurs, droit « instagram ») ———
  const reelsRight = (req, _res, next) => (can(req.user, 'instagram') ? next() : next(new HttpError(403, "Les Reels Instagram ne sont pas ouverts à ce compte.")));
  const reelView = (r) => ({ id: r.id, cutVideoId: r.cut_video_id, name: r.name, caption: r.caption, trial: r.trial, publishAt: r.publish_at, status: r.status, error: r.error, url: r.permalink || null,
    play: r.status !== 'published' && fs.existsSync(path.join(reelsDir, r.stored_as)) ? reelUrl(r.id) : null });
  const ownReel = (req) => {
    const r = get('SELECT * FROM cut_reels WHERE id = ? AND user_id = ?', Number(req.params.id) || 0, req.user.id);
    if (!r) throw new HttpError(404, 'Reel introuvable.');
    if (r.status === 'uploading') throw new HttpError(409, 'Ce Reel est en train de partir sur Instagram.');
    return r;
  };
  const reelFields = (body, r = {}) => {
    const caption = typeof body?.caption === 'string' ? body.caption.trim().slice(0, 2200) : r.caption ?? '';
    if ((caption.match(/#[\p{L}\p{N}_]+/gu) || []).length > 30) throw new HttpError(400, 'Instagram accepte 30 hashtags au plus.');
    const trial = body?.trial === undefined ? r.trial ?? '' : String(body.trial || '');
    if (!TRIALS.includes(trial)) throw new HttpError(400, 'Type de Reel inconnu.');
    const publishAt = body?.publishAt === undefined ? r.publish_at : Number(body.publishAt);
    if (!(publishAt > now() - 60_000 && publishAt < now() + 366 * 86_400_000)) throw new HttpError(400, "Choisis une date à venir, dans l'année.");
    return { caption, trial, publishAt };
  };
  app.get('/api/cut/reels', requireUser, member, onirique, (req, res) => {
    const allowed = can(req.user, 'instagram'), reels = allowed ? all('SELECT * FROM cut_reels WHERE user_id = ? ORDER BY publish_at', req.user.id) : [];
    res.json({ allowed, configured: platformConfigured(), account: allowed ? instagramName(req.user.id) : null, reels: reels.map(reelView),
      inReels: [...new Set(reels.map((r) => r.cut_video_id).filter(Boolean))] });
  });
  app.post('/api/cut/library/:id/reel', requireUser, member, onirique, reelsRight, (req, res) => {
    const v = ownVideo(req), { caption, trial, publishAt } = reelFields({ caption: v.caption, ...req.body });
    if (get(`SELECT COUNT(*) AS n FROM cut_reels WHERE user_id = ? AND status != 'published'`, req.user.id).n >= 30) {
      throw new HttpError(400, 'Trente Reels attendent déjà : laisse-en partir avant d\'en programmer d\'autres.');
    }
    if (get('SELECT 1 FROM cut_reels WHERE user_id = ? AND cut_video_id = ?', req.user.id, v.id)) {
      throw new HttpError(409, 'Cette vidéo est déjà en Reel (programmé ou publié) : elle ne part pas deux fois.');
    }
    const storedAs = crypto.randomBytes(16).toString('hex');
    fs.copyFileSync(path.join(libDir, v.stored_as), path.join(reelsDir, storedAs));
    const id = run(`INSERT INTO cut_reels (user_id, cut_video_id, name, stored_as, size, caption, trial, publish_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      req.user.id, v.id, v.name, storedAs, v.size, caption, trial, publishAt, now()).lastInsertRowid;
    res.status(201).json(reelView(get('SELECT * FROM cut_reels WHERE id = ?', id)));
  });
  // La description, le type (normal ou d'essai) et l'heure ; un Reel raté repart programmé.
  app.patch('/api/cut/reels/:id', requireUser, member, onirique, reelsRight, (req, res) => {
    const r = ownReel(req);
    if (r.status === 'published') throw new HttpError(409, 'Ce Reel est déjà publié.');
    if (!fs.existsSync(path.join(reelsDir, r.stored_as))) throw new HttpError(410, 'La vidéo de ce Reel n\'est plus là : retire-le et reprogramme-la depuis le cloud CUT.');
    const { caption, trial, publishAt } = reelFields(req.body, r);
    run(`UPDATE cut_reels SET caption = ?, trial = ?, publish_at = ?, status = 'scheduled', error = '' WHERE id = ?`, caption, trial, publishAt, r.id);
    res.json(reelView(get('SELECT * FROM cut_reels WHERE id = ?', r.id)));
  });
  // Retire le Reel d'ici (un Reel publié reste sur Instagram : seule sa ligne disparaît, et la vidéo pourra repartir).
  app.delete('/api/cut/reels/:id', requireUser, member, onirique, reelsRight, (req, res) => {
    const r = ownReel(req);
    fs.rmSync(path.join(reelsDir, r.stored_as), { force: true });
    run('DELETE FROM cut_reels WHERE id = ?', r.id);
    res.json({ ok: true });
  });
  // La vidéo d'un Reel par lien signé : Instagram vient la chercher là à l'heure dite ; la page la lit aussi (« Lire »).
  app.get('/api/cut/reel/:id', (req, res) => {
    const id = Number(req.params.id) || 0, e = Number(req.query.e), sig = String(req.query.s || '');
    if (!(e > now()) || !same(sig, sign(`cutreel.${id}.${e}`))) throw new HttpError(403, 'Ce lien a expiré.');
    const r = get('SELECT * FROM cut_reels WHERE id = ?', id);
    if (!r || !fs.existsSync(path.join(reelsDir, r.stored_as))) throw new HttpError(404, 'Vidéo introuvable.');
    res.sendFile(path.join(reelsDir, r.stored_as), { headers: { 'Content-Type': 'video/mp4', 'Cache-Control': 'private, max-age=21600', 'X-Content-Type-Options': 'nosniff' } });
  });

  // ——— La banque de fonds des fondateurs : des clips gardés pour les réutiliser d'un son à l'autre ———
  const bgDir = path.join(config.dataDir, 'cut-backgrounds');
  fs.mkdirSync(bgDir, { recursive: true });
  const bgKept = new Set(all('SELECT stored_as FROM cut_backgrounds').map((b) => b.stored_as));
  for (const name of fs.readdirSync(bgDir)) if (!bgKept.has(name)) fs.rmSync(path.join(bgDir, name), { force: true });
  app.post('/api/cut/backgrounds', requireUser, member, wrap(async (req, res) => {
    rateLimit(`cut-bg:${req.user.id}`, 200, 3600_000);
    const length = Number(req.headers['content-length']);
    if (!Number.isFinite(length) || length <= 0) throw new HttpError(411, 'Taille du fichier inconnue.');
    const disk = fs.statfsSync(config.dataDir), total = disk.blocks * disk.bsize, used = total - disk.bavail * disk.bsize;
    if ((used + length) / total > setting('sounds_disk_max', 0.8)) throw new HttpError(507, "Le disque du serveur est presque plein : le fond n'a pas été gardé.");
    const max = bankMax(req.user);
    if (max && bankUsed(req.user.id) + length > max) throw new HttpError(413, `Ta banque de fonds est pleine (${max / 1024 ** 3} Go avec l'abonnement CLOUD) : retire des fonds pour en garder d'autres.`);
    const stored = await receiveFile(req, bgDir, max ? Math.min(LIBRARY_MAX, max - bankUsed(req.user.id)) : LIBRARY_MAX), file = path.join(bgDir, stored.storedAs);
    const head = Buffer.alloc(16), fd = fs.openSync(file, 'r');
    fs.readSync(fd, head, 0, 16, 0);
    fs.closeSync(fd);
    const mime = backgroundType(head);
    if (!mime) { fs.rmSync(file, { force: true }); throw new HttpError(400, 'Vidéo (MP4, MOV, WebM) ou photo (JPEG, PNG, WebP) attendue.'); }
    const name = String(req.query.name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').trim().slice(0, 100) || 'Fond';
    const folder = get('SELECT id FROM cut_bg_folders WHERE id = ? AND user_id = ?', Number(req.query.folder) || 0, req.user.id);
    const id = run('INSERT INTO cut_backgrounds (user_id, name, stored_as, mime, size, created_at, folder_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
      req.user.id, name, stored.storedAs, mime, stored.size, now(), folder ? folder.id : null).lastInsertRowid;
    res.status(201).json(backgroundView(get('SELECT * FROM cut_backgrounds WHERE id = ?', id)));
  }));
  app.get('/api/cut/backgrounds', requireUser, member, (req, res) => {
    res.json({ backgrounds: all('SELECT * FROM cut_backgrounds WHERE user_id = ? ORDER BY created_at DESC', req.user.id).map(backgroundView),
      folders: all('SELECT id, name FROM cut_bg_folders WHERE user_id = ? ORDER BY name COLLATE NOCASE', req.user.id),
      used: bankUsed(req.user.id), max: bankMax(req.user) });
  });
  // Ranger un fond dans un dossier (folderId null : hors dossier), ou le renommer.
  app.patch('/api/cut/backgrounds/:id', requireUser, member, (req, res) => {
    const b = get('SELECT * FROM cut_backgrounds WHERE id = ? AND user_id = ?', Number(req.params.id) || 0, req.user.id);
    if (!b) throw new HttpError(404, 'Fond introuvable.');
    if ('folderId' in (req.body || {})) {
      const f = req.body.folderId == null ? null : get('SELECT id FROM cut_bg_folders WHERE id = ? AND user_id = ?', Number(req.body.folderId) || 0, req.user.id);
      if (req.body.folderId != null && !f) throw new HttpError(404, 'Dossier introuvable.');
      run('UPDATE cut_backgrounds SET folder_id = ? WHERE id = ?', f ? f.id : null, b.id);
    }
    if (typeof req.body?.name === 'string') run('UPDATE cut_backgrounds SET name = ? WHERE id = ?', folderName(req.body.name) || b.name, b.id);
    res.json(backgroundView(get('SELECT * FROM cut_backgrounds WHERE id = ?', b.id)));
  });
  const folderName = (x) => String(x || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  app.post('/api/cut/background-folders', requireUser, member, (req, res) => {
    const name = folderName(req.body?.name);
    if (!name) throw new HttpError(400, 'Donne un nom au dossier.');
    if (all('SELECT 1 FROM cut_bg_folders WHERE user_id = ?', req.user.id).length >= 200) throw new HttpError(400, 'Pas plus de 200 dossiers.');
    const id = run('INSERT INTO cut_bg_folders (user_id, name, created_at) VALUES (?, ?, ?)', req.user.id, name, now()).lastInsertRowid;
    res.status(201).json({ id: Number(id), name });
  });
  app.patch('/api/cut/background-folders/:id', requireUser, member, (req, res) => {
    const f = get('SELECT * FROM cut_bg_folders WHERE id = ? AND user_id = ?', Number(req.params.id) || 0, req.user.id);
    if (!f) throw new HttpError(404, 'Dossier introuvable.');
    const name = folderName(req.body?.name);
    if (!name) throw new HttpError(400, 'Donne un nom au dossier.');
    run('UPDATE cut_bg_folders SET name = ? WHERE id = ?', name, f.id);
    res.json({ id: f.id, name });
  });
  // Supprimer un dossier : ses fonds restent dans la banque, hors dossier.
  app.delete('/api/cut/background-folders/:id', requireUser, member, (req, res) => {
    const f = get('SELECT * FROM cut_bg_folders WHERE id = ? AND user_id = ?', Number(req.params.id) || 0, req.user.id);
    if (!f) throw new HttpError(404, 'Dossier introuvable.');
    run('UPDATE cut_backgrounds SET folder_id = NULL WHERE folder_id = ?', f.id);
    run('DELETE FROM cut_bg_folders WHERE id = ?', f.id);
    res.json({ ok: true });
  });
  app.delete('/api/cut/backgrounds/:id', requireUser, member, (req, res) => {
    const b = get('SELECT * FROM cut_backgrounds WHERE id = ? AND user_id = ?', Number(req.params.id) || 0, req.user.id);
    if (!b) throw new HttpError(404, 'Fond introuvable.');
    run('DELETE FROM cut_backgrounds WHERE id = ?', b.id);
    fs.rmSync(path.join(bgDir, b.stored_as), { force: true });
    res.json({ ok: true });
  });
  app.get('/api/cut/background/:id', (req, res) => {
    const id = Number(req.params.id) || 0, e = Number(req.query.e), sig = String(req.query.s || '');
    if (!(e > now()) || !same(sig, sign(`cutbg.${id}.${e}`))) throw new HttpError(403, 'Ce lien a expiré : rouvre ta banque de fonds.');
    const b = get('SELECT * FROM cut_backgrounds WHERE id = ?', id);
    if (!b) throw new HttpError(404, 'Fond introuvable.');
    res.sendFile(path.join(bgDir, b.stored_as), { headers: { 'Content-Type': b.mime, 'Cache-Control': 'private, max-age=21600', 'X-Content-Type-Options': 'nosniff' } });
  });

  // Le rappel quotidien : il arrive sur les appareils où les notifications sont activées (l'appweb sur le téléphone).
  app.get('/api/cut/reminder', requireUser, member, onirique, (req, res) => {
    const r = get('SELECT time, tz FROM cut_reminders WHERE user_id = ?', req.user.id);
    res.json(r ? { on: true, time: r.time, tz: r.tz } : { on: false, time: '18:00' });
  });
  app.put('/api/cut/reminder', requireUser, member, onirique, (req, res) => {
    const time = String(req.body?.time || '18:00'), tz = String(req.body?.tz || 'Europe/Paris');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new HttpError(400, 'Heure invalide.');
    try { localNow(now(), tz); } catch { throw new HttpError(400, 'Fuseau horaire inconnu.'); }
    if (req.body?.on !== true) { run('DELETE FROM cut_reminders WHERE user_id = ?', req.user.id); return res.json({ on: false, time }); }
    // Réglé après l'heure du jour : le premier rappel part demain.
    const { day, minutes } = localNow(now(), tz);
    run(`INSERT INTO cut_reminders (user_id, time, tz, last_day) VALUES (?, ?, ?, ?)
      ON CONFLICT (user_id) DO UPDATE SET time = excluded.time, tz = excluded.tz, last_day = excluded.last_day`, req.user.id, time, tz, minutes >= minutesOf(time) ? day : '');
    res.json({ on: true, time, tz });
  });

  // La lecture (avec avance rapide) et le téléchargement, par lien signé.
  app.get('/api/cut/video/:id', (req, res) => {
    const vid = Number(req.params.id) || 0, e = Number(req.query.e), d = req.query.d === '1' ? 1 : 0, s = String(req.query.s || '');
    if (!(e > now()) || !same(s, sign(`cutvideo.${vid}.${e}.${d}`))) throw new HttpError(403, 'Ce lien a expiré : rouvre « Mes vidéos CUT ».');
    const v = get('SELECT * FROM cut_videos WHERE id = ?', vid);
    if (!v) throw new HttpError(404, 'Vidéo introuvable.');
    if (d) res.attachment(v.name + '.mp4');
    res.sendFile(path.join(libDir, v.stored_as), { headers: { 'Content-Type': 'video/mp4', 'Cache-Control': 'private, max-age=21600', 'X-Content-Type-Options': 'nosniff' } });
  });

  app.get('/api/cut/poster/:id', wrap(async (req, res) => {
    const vid = Number(req.params.id) || 0, e = Number(req.query.e), s = String(req.query.s || '');
    if (!(e > now()) || !same(s, sign(`cutposter.${vid}.${e}`))) throw new HttpError(403, 'Ce lien a expiré : rouvre « Mes vidéos CUT ».');
    const v = get('SELECT * FROM cut_videos WHERE id = ?', vid);
    if (!v) throw new HttpError(404, 'Vidéo introuvable.');
    const poster = path.join(libDir, v.stored_as + '.jpg');
    await makePoster(path.join(libDir, v.stored_as), poster, v.duration);
    if (!fs.existsSync(poster)) throw new HttpError(404, "Pas d'aperçu pour cette vidéo.");
    res.sendFile(poster, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' } });
  }));

  app.post('/api/cut/audio', requireUser, member, wrap(async (req, res) => {
    rateLimit(`cut-audio:${req.user.id}`, 60, 3600_000);
    const stored = await receiveFile(req, dir, AUDIO_MAX), file = path.join(dir, stored.storedAs);
    const head = Buffer.alloc(12), fd = fs.openSync(file, 'r');
    fs.readSync(fd, head, 0, 12, 0);
    fs.closeSync(fd);
    if (head.toString('latin1', 0, 4) !== 'RIFF' || head.toString('latin1', 8, 12) !== 'WAVE') {
      fs.rmSync(file, { force: true });
      throw new HttpError(400, 'Son attendu au format WAV.');
    }
    const timer = setTimeout(() => forget(stored.storedAs), AUDIO_TTL);
    timer.unref?.();
    audios.set(stored.storedAs, { userId: req.user.id, file, timer });
    res.status(201).json({ id: stored.storedAs });
  }));

  app.post('/api/cut/mp4', requireUser, member, wrap(async (req, res) => {
    rateLimit(`cut:${req.user.id}`, 30, 3600_000);
    const audioId = String(req.query.audio || ''), audio = audioId ? audios.get(audioId) : null;
    if (audioId && (!audio || audio.userId !== req.user.id)) throw new HttpError(400, "Le son de l'export n'est plus disponible : relance l'export.");
    const offset = Math.max(-5, Math.min(5, Number(req.query.offset) || 0));
    const file = await receiveFile(req, dir, MAX_BYTES);
    const input = path.join(dir, file.storedAs), output = input + '.mp4';
    const clean = () => { fs.rmSync(input, { force: true }); fs.rmSync(output, { force: true }); };
    // Le son ne sert qu'une fois : effacé dès que le MP4 est fait (ou raté).
    try { await toMp4(input, output, audio?.file, offset, req.query.raw === 'h264', req.query.reorder === '1', req.query.fast === '1', req.query.hq === '1'); } catch (error) { clean(); throw error; } finally { if (audio) forget(audioId); }
    // ?link=1 : la vidéo reste une heure ici et le navigateur la télécharge par un lien. La recevoir dans la page la coupait
    // dès le début quand le navigateur manquait de place (disque presque plein).
    if (req.query.link === '1') {
      fs.rmSync(input, { force: true });
      const id = file.storedAs, size = fs.statSync(output).size, e = now() + VIDEO_TTL;
      videos.set(id, { userId: req.user.id, file: output, size });
      setTimeout(() => { videos.delete(id); fs.rmSync(output, { force: true }); }, VIDEO_TTL).unref?.();
      return res.status(201).json({ id, size, url: `/api/cut/mp4/${id}?e=${e}&s=${sign(`cutmp4.${id}.${e}`)}` });
    }
    res.set({ 'Content-Type': 'video/mp4', 'Content-Length': fs.statSync(output).size, 'Cache-Control': 'no-store' });
    const stream = fs.createReadStream(output);
    stream.on('close', clean);
    stream.pipe(res);
  }));
  app.get('/api/cut/mp4/:id', (req, res) => {
    const id = String(req.params.id), e = Number(req.query.e), v = videos.get(id);
    if (!(e > now()) || !same(String(req.query.s || ''), sign(`cutmp4.${id}.${e}`))) throw new HttpError(403, "Ce lien a expiré : relance l'export.");
    if (!v) throw new HttpError(404, "La vidéo de l'export n'est plus sur le serveur : relance l'export.");
    res.attachment((String(req.query.name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').trim().slice(0, 120) || 'ONIRIQUE CUT') + '.mp4');
    res.sendFile(v.file, { headers: { 'Content-Type': 'video/mp4', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
  });
}
