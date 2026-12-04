// LES SONS DU COCKPIT : le catalogue de l'artiste (tous ses titres, leur date, leur pochette) et le son de chaque publication.
// Le catalogue part de la page Spotify réglée dans le Cockpit : son nom et ses titres les plus écoutés (popularity.js)
// servent à retrouver le même artiste sur Deezer, dont l'API publique et documentée donne toutes les sorties. L'artiste
// Deezer n'est retenu que s'il partage au moins un titre avec la page Spotify (les homonymes sont écartés).
import { db, get, all, run, now } from './db.js';
import { config } from './config.js';

db.exec(`CREATE TABLE IF NOT EXISTS cockpit_songs (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key      TEXT NOT NULL,
  title    TEXT NOT NULL,
  released TEXT,
  album    TEXT NOT NULL DEFAULT '',
  last_day TEXT,
  cover    TEXT,
  url      TEXT,
  PRIMARY KEY (user_id, key)
)`);
// Le rang Deezer de chaque titre (0 à 1 000 000), jour après jour : le seul suivi des titres hors du haut de la page Spotify.
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_song_days (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day     TEXT NOT NULL,
  key     TEXT NOT NULL,
  rank    INTEGER NOT NULL,
  PRIMARY KEY (user_id, day, key)
)`);
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_catalog (
  user_id  INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  spotify  TEXT NOT NULL,
  deezer   INTEGER NOT NULL,
  read_at  INTEGER NOT NULL DEFAULT 0
)`);

// Les morceaux que l'artiste a retirés du Cockpit (fiche créée par erreur, titre qui n'est pas à lui) : masqués partout, rien n'est effacé.
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_hidden_songs (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key     TEXT NOT NULL,
  title   TEXT NOT NULL DEFAULT '',
  at      INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
)`);
const HOUR = 3_600_000;
const fold = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** La clé d'un son : son titre sans « (feat. …) », ni accents, ni ponctuation. */
export const songKey = (title) => fold(String(title || '').replace(/[([](feat|ft|avec|with)\b[^)\]]*[)\]]/gi, ' '));
const httpsOn = (value, host) => { try { const u = new URL(value); return u.protocol === 'https:' && host.test(u.hostname) ? u.href : null; } catch { return null; } };
const cover = (a) => httpsOn(a?.cover_medium, /(^|\.)dzcdn\.net$/);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

async function deezer(path) {
  const r = await fetch(config.deezerApi + path, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`Deezer répond ${r.status}`);
  const d = await r.json();
  if (d.error) throw new Error('Deezer : ' + String(d.error.message || d.error.type || 'erreur').slice(0, 80));
  return d;
}

/** Le relevé du catalogue : le rang de chaque titre à chaque fois, les sorties une fois par jour. spotify : popularity(). */
export async function collectSongs(userId, artistId, spotify, day, at = now()) {
  let link = get('SELECT * FROM cockpit_catalog WHERE user_id = ? AND spotify = ?', userId, artistId), top = null;
  if (!link) {
    const known = new Set(spotify.tracks.map((t) => songKey(t.name)));
    const { data = [] } = await deezer(`/search/artist?q=${encodeURIComponent(spotify.name)}&limit=10`);
    for (const a of data.filter((x) => fold(x.name) === fold(spotify.name) && Number.isInteger(x.id)).slice(0, 4)) {
      const list = (await deezer(`/artist/${a.id}/top?limit=100`)).data || [];
      if (list.some((t) => known.has(songKey(t.title)))) { link = { deezer: a.id, read_at: 0 }; top = list; break; }
    }
    if (!link) throw new Error(`« ${spotify.name} » introuvable sur Deezer : le catalogue se limite aux titres de la page Spotify`);
    // Un autre artiste Spotify a été réglé : son catalogue remplace l'ancien.
    run('DELETE FROM cockpit_songs WHERE user_id = ?', userId);
    run('DELETE FROM cockpit_song_days WHERE user_id = ?', userId);
    run('INSERT INTO cockpit_catalog (user_id, spotify, deezer) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET spotify = excluded.spotify, deezer = excluded.deezer, read_at = 0', userId, artistId, link.deezer);
  }
  top ||= (await deezer(`/artist/${link.deezer}/top?limit=100`)).data || [];
  if (at - link.read_at > 20 * HOUR) {
    const songs = new Map();
    const add = (t, album, date) => {
      const key = songKey(t.title), released = DAY_RE.test(date || '') && date !== '0000-00-00' ? date : null;
      if (!key) return;
      const s = songs.get(key);
      // Le même titre en single puis sur l'EP : sa date est la première, sa dernière sortie compte pour les nouveautés.
      if (s) { if (released && (!s.last_day || released > s.last_day)) { s.last_day = released; s.album = album.title; } return; }
      songs.set(key, { title: String(t.title).slice(0, 160), released, last_day: released, album: String(album.title || '').slice(0, 160), cover: cover(album), url: httpsOn(t.link, /(^|\.)deezer\.com$/) });
    };
    const albums = ((await deezer(`/artist/${link.deezer}/albums?limit=100`)).data || []).sort((a, b) => String(a.release_date).localeCompare(String(b.release_date)));
    for (const a of albums) for (const t of (await deezer(`/album/${Number(a.id)}`)).tracks?.data || []) add(t, a, a.release_date);
    // Les featurings sur les sorties des autres : seulement dans les titres les plus écoutés.
    for (const t of top) if (!songs.has(songKey(t.title))) add(t, t.album || {}, (await deezer(`/track/${Number(t.id)}`)).release_date);
    db.exec('BEGIN');
    try {
      run('DELETE FROM cockpit_songs WHERE user_id = ?', userId);
      for (const [key, s] of songs) run('INSERT INTO cockpit_songs (user_id, key, title, released, album, last_day, cover, url) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', userId, key, s.title, s.released, s.album, s.last_day, s.cover, s.url);
      run('UPDATE cockpit_catalog SET read_at = ? WHERE user_id = ?', at, userId);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  for (const t of top) if (songKey(t.title) && Number.isFinite(t.rank)) run('INSERT OR REPLACE INTO cockpit_song_days (user_id, day, key, rank) VALUES (?, ?, ?, ?)', userId, day, songKey(t.title), Math.round(t.rank));
  return { songs: get('SELECT COUNT(*) AS n FROM cockpit_songs WHERE user_id = ?', userId).n };
}

/** Tous les sons connus (clé → son) : le catalogue, puis les titres Spotify, les sorties notées et les titres de la banque. */
export function songsOf(userId) {
  const songs = new Map(all('SELECT key, title, released, album, last_day, cover, url FROM cockpit_songs WHERE user_id = ?', userId).map((s) => [s.key, s]));
  const add = (title, more = {}) => { const key = songKey(title); if (key && !songs.has(key)) songs.set(key, { key, title, released: null, album: '', last_day: null, cover: null, url: null, ...more }); };
  for (const t of all('SELECT name FROM cockpit_tracks WHERE user_id = ? GROUP BY track_id', userId)) add(t.name);
  for (const r of all('SELECT title, day FROM cockpit_releases WHERE user_id = ? ORDER BY day DESC', userId)) add(r.title, { released: r.day, last_day: r.day, album: r.title });
  for (const p of all('SELECT DISTINCT title FROM cockpit_phrases WHERE user_id = ?', userId)) add(p.title);
  // Un titre du CLOUD relié à la main (rotation, fiche d'une sortie) compte comme un morceau, même pas encore sorti (accroches.js, linkSong).
  for (const l of all('SELECT t.title FROM cockpit_song_links l JOIN sound_tracks t ON t.id = l.track_id WHERE l.user_id = ? AND t.trashed_at IS NULL', userId)) add(l.title);
  for (const h of all('SELECT key FROM cockpit_hidden_songs WHERE user_id = ?', userId)) songs.delete(h.key);
  return songs;
}

/** Le son d'une publication, lu directement : choisi à la main, sinon celui de sa phrase, de sa vidéo CUT, de la musique TikTok,
 *  d'un hashtag, d'un « artiste - titre » ou d'un titre entre guillemets, ou d'un titre de plusieurs mots écrit dans la légende
 *  (un titre d'un seul mot, « BRILLER », se confondrait avec une phrase). */
export const songOfPost = (p, songs) => songWhy(p, songs)[0];
/** Les façons de trouver le son qui le prouvent : choisi par l'artiste, sa phrase (vidéo du Cockpit ou publication notée à la main),
 *  sa vidéo CUT, la musique TikTok qui porte le titre. Le reste (légende, hashtag, paroles, légende jumelle) n'est qu'une supposition. */
export const PROVEN = new Set(['choisi', 'phrase', 'video', 'musique', 'son-tiktok']);
/** [clé ou null, comment] */
function songWhy(p, songs) {
  if (p.song) return p.song === '-' ? [null, 'choisi'] : [p.song, 'choisi'];
  // Une phrase venue d'une vidéo, ou choisie dans le formulaire, désigne le son ; trouvée dans la légende d'une vidéo relevée seule, non.
  if (p.phraseTitle) return [songKey(p.phraseTitle) || null, p.cut_video_id || !p.ext_id ? 'phrase' : 'paroles'];
  const keys = [...songs.keys()].sort((a, b) => b.length - a.length), caption = String(p.caption || '');
  const inside = (text, list) => { const t = ` ${fold(text)} `; return list.find((k) => k.length >= 3 && t.includes(` ${k} `)) || null; };
  const fromVideo = p.videoName ? inside(p.videoName.replace(/\s*-\s*ONIRIQUE CUT.*$/i, ''), keys) : null;
  if (fromVideo) return [fromVideo, 'video'];
  if (p.music && songs.has(songKey(p.music))) return [songKey(p.music), 'musique'];
  const tags = new Set([...caption.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => fold(m[1]).replaceAll(' ', '')));
  const tagged = keys.find((k) => tags.has(k.replaceAll(' ', '')));
  if (tagged) return [tagged, 'hashtag'];
  // « euhZ - DEAD (ft. …) » : ce qui suit un tiret entouré d'espaces commence par le titre.
  for (const part of caption.split(/\s[-–—]\s/).slice(1)) { const t = fold(part) + ' ', k = keys.find((x) => t.startsWith(x + ' ')); if (k) return [k, 'legende']; }
  // « PAS LES RÉPONSES ft. … » entre guillemets.
  for (const m of caption.matchAll(/[«“"]\s*([^»”"]{2,80}?)\s*[»”"]/g)) { const t = fold(m[1]), k = keys.find((x) => t === x || t.startsWith(x + ' ft ') || t.startsWith(x + ' feat ')); if (k) return [k, 'legende']; }
  // Un titre de plusieurs mots ; court (« A DEUX »), il doit être écrit en capitales.
  const long = inside(caption, keys.filter((k) => k.includes(' ') && k.length >= 8));
  const found = long || inside(caption.replace(/\p{Ll}/gu, '·'), keys.filter((k) => k.includes(' ') && k.length < 8));
  return [found, found ? 'legende' : null];
}

/** Les suites de 4 mots d'une légende (sans hashtags, mentions ni « le son : … »), assez longues pour désigner des paroles. */
function grams(text) {
  const words = fold(String(text || '').replace(/[#@][\p{L}\p{N}_.]+|https?:\S+/gu, ' ').split(/\b(?:le\s+)?(?:son|visu|visuel)\s*:/i)[0]).split(' ').filter(Boolean);
  return words.slice(3).map((_, i) => words.slice(i, i + 4).join(' ')).filter((g) => g.length >= 12);
}
/** Le son de chaque publication d'un membre (id → clé ou null). Une légende qui ne dit pas son titre est rapprochée des paroles
 *  (celles d'ONIRIQUE CLOUD, la banque de phrases), puis des légendes jumelles déjà rattachées : en choisir une à la main suffit. */
export function postSongs(userId, songs = songsOf(userId)) {
  return new Map([...postSongProofs(userId, songs)].map(([id, x]) => [id, x.key]));
}
/** Le son de chaque publication et comment il a été trouvé (id → { key, how, proven }). Le son TikTok (son identifiant) d'une
 *  publication au son prouvé prouve aussi celui des autres publications qui l'utilisent. */
export function postSongProofs(userId, songs = songsOf(userId)) {
  const rows = all(`SELECT c.id, c.song, c.caption, c.music, c.music_id, c.ext_id, c.cut_video_id, p.title AS phraseTitle, v.name AS videoName FROM cockpit_posts c LEFT JOIN cockpit_phrases p ON p.id = c.phrase_id
    LEFT JOIN cut_videos v ON v.id = c.cut_video_id AND v.user_id = c.user_id WHERE c.user_id = ?`, userId);
  const how = new Map(), found = new Map(rows.map((p) => { const [key, why] = songWhy(p, songs); if (why) how.set(p.id, why); return [p.id, key]; }));
  const learn = (index, text, key) => { for (const g of grams(text)) index.set(g, index.has(g) && index.get(g) !== key ? null : key); };
  const guess = (index, why) => {
    for (const p of rows) {
      if (found.get(p.id) || p.song === '-') continue;
      const votes = new Map();
      for (const g of grams(p.caption)) { const k = index.get(g); if (k) votes.set(k, (votes.get(k) || 0) + 1); }
      const best = [...votes].sort((a, b) => b[1] - a[1]);
      if (best.length && (best.length === 1 || best[0][1] > best[1][1])) { found.set(p.id, best[0][0]); how.set(p.id, why); }
    }
  };
  const lyrics = new Map();
  for (const t of all("SELECT t.title, t.lyrics FROM sound_tracks t JOIN sound_projects p ON p.id = t.project_id WHERE p.user_id = ? AND t.lyrics != ''", userId)) {
    const title = songKey(t.title), key = songs.has(title) ? title : [...songs.keys()].find((k) => title.startsWith(k + ' '));
    if (key) learn(lyrics, t.lyrics.replace(/\[[^\]]*\]/g, ' '), key);
  }
  for (const p of all('SELECT title, text FROM cockpit_phrases WHERE user_id = ?', userId)) learn(lyrics, p.text, songKey(p.title));
  guess(lyrics, 'paroles');
  const twins = new Map();
  for (const p of rows) if (found.get(p.id)) learn(twins, p.caption, found.get(p.id));
  guess(twins, 'jumelles');
  // L'identifiant du son TikTok : un même son ne porte qu'un morceau (s'il en désigne deux, il ne prouve rien).
  const sounds = new Map();
  for (const p of rows) if (p.music_id && found.get(p.id) && PROVEN.has(how.get(p.id))) sounds.set(p.music_id, sounds.has(p.music_id) && sounds.get(p.music_id) !== found.get(p.id) ? null : found.get(p.id));
  for (const p of rows) {
    const k = p.music_id && sounds.get(p.music_id);
    if (k && p.song !== '-' && !PROVEN.has(how.get(p.id))) { found.set(p.id, k); how.set(p.id, 'son-tiktok'); }
  }
  return new Map(rows.map((p) => [p.id, { key: found.get(p.id) || null, how: found.get(p.id) ? how.get(p.id) || null : null, proven: !!found.get(p.id) && PROVEN.has(how.get(p.id)) }]));
}
