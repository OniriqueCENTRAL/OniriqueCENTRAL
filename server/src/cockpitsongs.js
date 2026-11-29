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
  return songs;
}

/** Le son d'une publication : choisi à la main, sinon celui de sa phrase, de sa vidéo CUT, d'un hashtag, ou d'un titre de
 *  plusieurs mots écrit dans la légende (un titre d'un seul mot, « BRILLER », se confondrait avec une phrase). */
export function songOfPost(p, songs) {
  if (p.song) return p.song === '-' ? null : p.song;
  if (p.phraseTitle) return songKey(p.phraseTitle) || null;
  const keys = [...songs.keys()].sort((a, b) => b.length - a.length);
  const inside = (text, list) => { const t = ` ${fold(text)} `; return list.find((k) => k.length >= 3 && t.includes(` ${k} `)) || null; };
  const fromVideo = p.videoName ? inside(p.videoName.replace(/\s*-\s*ONIRIQUE CUT.*$/i, ''), keys) : null;
  if (fromVideo) return fromVideo;
  const tags = new Set([...String(p.caption || '').matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => fold(m[1]).replaceAll(' ', '')));
  return keys.find((k) => tags.has(k.replaceAll(' ', ''))) || inside(p.caption, keys.filter((k) => k.includes(' ')));
}
/** Le son de chaque publication d'un membre (id → clé ou null). */
export function postSongs(userId, songs = songsOf(userId)) {
  return new Map(all(`SELECT c.id, c.song, c.caption, p.title AS phraseTitle, v.name AS videoName FROM cockpit_posts c LEFT JOIN cockpit_phrases p ON p.id = c.phrase_id
    LEFT JOIN cut_videos v ON v.id = c.cut_video_id AND v.user_id = c.user_id WHERE c.user_id = ?`, userId).map((p) => [p.id, songOfPost(p, songs)]));
}
