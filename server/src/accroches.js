// LES ACCROCHES DU COCKPIT : la banque de phrases se remplit seule avec les paroles d'ONIRIQUE CLOUD. Chaque ligne (ou deux lignes
// qui se suivent) est notée sur 100 : longueur, adresse (je, tu), émotion, contraste, refrain, début de partie ; une phrase qui ne se
// comprend pas seule, des ad-libs ou un sujet que TikTok bride l'écartent. Ce qui a déjà marché (vues comparées aux vidéos voisines)
// compte aussi. L'IA du VPS note ensuite les meilleures (pilote.js) : elle juge des phrases qui existent, elle n'en invente pas.
// Seuls les sons déjà sortis (catalogue du Cockpit) ou dont la sortie est notée entrent : un inédit du CLOUD n'est jamais proposé.
import { createHash } from 'node:crypto';
import { db, all, get, run, now } from './db.js';
import { songsOf, songKey } from './cockpitsongs.js';

const PER_SONG = 12;
export const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/g, 'oe').replace(/[^\p{L}\p{N}*]+/gu, ' ').trim();
const wordsOf = (s) => plain(s).split(' ').filter(Boolean);
const seconds = (m, s) => Number(m) * 60 + Number(s);

/** Les paroles en lignes : [{ at, end, text, words: [{ at, text }] }]. at : null sans calage ; words : [] sans calage mot par mot. */
export function parseLyrics(lyrics) {
  const out = [];
  for (const raw of String(lyrics || '').split(/\r?\n/)) {
    const head = /^\s*\[(\d+):(\d+(?:\.\d+)?)\]/.exec(raw), body = raw.replace(/^\s*(\[\d+:\d+(?:\.\d+)?\]\s*)+/, '');
    if (/^\s*\[[^\]]*\]\s*$/.test(body)) continue; // [Refrain]
    const words = [...body.matchAll(/<(\d+):(\d+(?:\.\d+)?)>\s*([^<]*)/g)].map((m) => ({ at: seconds(m[1], m[2]), text: clean(m[3]) })).filter((w) => w.text);
    const text = words.length ? words.map((w) => w.text).join(' ') : clean(body.replace(/<[^>]*>/g, ' '));
    if (text) out.push({ at: head ? seconds(head[1], head[2]) : words[0]?.at ?? null, text, words });
    else if (head && out.length) out.at(-1).end ??= seconds(head[1], head[2]); // une ligne vide : la fin de la précédente
  }
  out.forEach((l, i) => { const next = out[i + 1]?.at; l.end = Math.min(l.end ?? Infinity, next ?? Infinity, (l.words.at(-1)?.at ?? l.at ?? 0) + 2.5); });
  return out;
}
const clean = (t) => String(t).replace(/\*\*/g, '').replace(/[′`]/g, '’').replace(/\s+/g, ' ').trim();
/** Le texte sans ad-libs entre parenthèses ni ponctuation de fin (« ? » et « ! » restent). */
const bare = (t) => t.replace(/\([^)]*\)/g, ' ').replace(/[\s,]+(?:-\p{L}+|hm+|anh|nan|yeah|eh|hey|oh|ouh|uh|han|mh)(?:[\s,]+(?:-\p{L}+|hm+|anh|nan|yeah|eh|hey|oh|ouh|uh|han|mh))*\s*$/iu, '').replace(/\s+/g, ' ').replace(/\s+([,.])/g, '$1').replace(/[\s,;:.\-–—]+$/, '').trim();

const FUNCTION = new Set('a à au aux avec ce ces cette comme d de des du dans en et est il elle j je l la le les leur ma mais me mes mon ne ni notre nos ou par pas pour qu que quand qui sa se ses si son sous sur t ta te tes ton tu un une vos votre y c m n s'.split(' ').map(plain));
export const EMOTION = /\b(mal|peine|seul|seule|pleur\w*|larme\w*|coeur|aime\w*|amour|haine|peur|mort|meurs|vide|perd\w*|perdu\w*|manqu\w*|oubli\w*|souvenir\w*|reve\w*|cauchemar\w*|nuit|sang|fier\w*|mere|pere|mama\w*|frere\w*|famille|enfan\w*|verite|mens\w*|menson\w*|trahi\w*|paix|guerre|feu|froid|noir|lumiere|dieu|ciel|monde|vie|temps|regret\w*|pardon\w*|courir|fuir|partir|jamais|toujours|baby|bebe|sommeil|bonheur|solitude|douleur|souffr\w*|brul\w*|cass\w*|tomb\w*|bless\w*|aller mieux|burn)\b/g;
export const CONTRAST = /\b(pas|plus|jamais|rien|personne|meme|mais|sans|pourtant|alors que|trop|seulement|encore)\b/g;
const PERSON = /\b(j|je|jsuis|moi|me|m|t|tu|toi|te|on|nous)\b/;
// Les sujets que TikTok bride ou retire : la phrase n'est jamais proposée seule, sans contexte.
const SENSITIVE = /\b(suicid\w*|me tuer|m tuer|te tuer|tuer|crever|pendre|overdose|viol|violer|violee?s?|pedo\w*|nazi\w*|facho\w*|f cho|f\*cho|hitler|porn\w*|sexe|baise\w*|encul\w*|bite|chatte|suce\w*|putes?|salope\w*|coke|cocaine|crack|heroine|codeine|lean|kalash\w*|glock|flingue\w*|negro\w*|pd|pede\w*|tapette|saute dans le vide|sauter dans le vide|ouvrir les veines|m enterrer|vais die|tranche\w*|egorge\w*|gorges?|aryen\w*|medicaments?|passerai meme pas|tirent dessus|(?:petites?|gamines?)\b.*\b1[0-7])\b/;
const NOISE = /^(yeah|eh|hey|oh|ah|ouh|uh|han|hmm|la|na|ouais|yo|skrt|brr|prr|wouh|euh|ha|no|oui|non)$/;

/** La règle du juge : aucune vidéo pour une phrase qu'il a notée sous 6 sur 10 (une phrase pas encore notée attend son tour, elle n'est pas écartée). */
export const MIN_NOTE = 6;
export const judgedOk = (p) => p.note == null || p.note >= MIN_NOTE;

/** La note d'une phrase (0 à 100) et pourquoi ; null quand elle ne se propose pas. more : { chorus (fois chantée), start (début de partie) }. */
export function scorePhrase(text, { chorus = 1, start = false } = {}) {
  const p = plain(text), words = p.split(' ').filter(Boolean), n = words.length;
  if (n < 4 || n > 15 || text.length > 90 || SENSITIVE.test(p)) return null;
  if (words.filter((w) => NOISE.test(w)).length * 3 > n || new Set(words).size * 2 < n) return null; // des ad-libs, ou le même mot répété
  const why = [];
  let score = 40 + (n >= 5 && n <= 10 ? 15 : n <= 12 ? 8 : 0);
  if (PERSON.test(p)) { score += 10; why.push(/\b(tu|toi|t|te)\b/.test(p) ? 's’adresse à quelqu’un' : 'parle à la première personne'); }
  const emotion = new Set(p.match(EMOTION) || []).size, contrast = new Set(p.match(CONTRAST) || []).size;
  if (emotion) { score += Math.min(15, emotion * 6); why.push('émotion'); }
  if (contrast) { score += Math.min(12, contrast * 5); why.push('contraste'); }
  if (/\?\s*$/.test(text)) { score += 8; why.push('question'); }
  if (chorus >= 2) { score += 10; why.push('refrain'); }
  if (start) { score += 5; why.push('début de partie'); }
  const last = words.at(-1);
  if (FUNCTION.has(last) && !/^(pas|moi|toi)$/.test(last)) score -= 30; // coupée au milieu
  if (last.length === 1 && !/\d/.test(last)) score -= 20;
  if (/^(qu|que|et|dans|pour|qui|dont|ou|puis|car)$/.test(words[0])) score -= 8;
  if (/\b(fuck|f\*ck|merde|putain|nique\w*|connard\w*|fdp|batard\w*)\b/.test(p)) { score -= 10; why.push('mot cru'); }
  return { score: Math.max(0, Math.min(100, Math.round(score))), why };
}

const alike = (a, b) => { const A = new Set(wordsOf(a)), B = new Set(wordsOf(b)); let k = 0; for (const w of A) if (B.has(w)) k++; return k / Math.max(1, Math.min(A.size, B.size)); };
/** Les meilleures accroches d'un titre : [{ text, at, score, why }], variées, la meilleure d'abord. */
export function hooksOf(lyrics, max = PER_SONG) {
  const lines = parseLyrics(lyrics), counts = new Map();
  for (const l of lines) { const k = plain(bare(l.text)); counts.set(k, (counts.get(k) || 0) + 1); }
  const found = new Map();
  const add = (text, at, more) => {
    const t = bare(text), k = plain(t), s = scorePhrase(t, more);
    if (s && s.score >= 45 && !(found.get(k)?.score >= s.score)) found.set(k, { text: t.charAt(0).toUpperCase() + t.slice(1), at: found.get(k)?.at ?? at, score: s.score, why: s.why });
  };
  lines.forEach((l, i) => {
    const prev = lines[i - 1], next = lines[i + 1], gap = prev && l.at != null && prev.at != null ? l.at - prev.end : 0;
    const more = { chorus: counts.get(plain(bare(l.text))) || 1, start: !prev || gap > 1.5 };
    add(l.text, l.at, more);
    // Deux lignes d'une même phrase (la seconde part tout de suite après, courte ou sans majuscule).
    if (next && (l.at == null || next.at - l.end < .6) && (wordsOf(next.text).length <= 5 || /^\p{Ll}/u.test(next.text))) add(l.text.replace(/[\s.,;]+$/, '') + (/^\p{Ll}/u.test(next.text) ? ' ' : ', ') + next.text.charAt(0).toLowerCase() + next.text.slice(1), l.at, more);
  });
  const out = [];
  for (const h of [...found.values()].sort((a, b) => b.score - a.score || (a.at ?? 0) - (b.at ?? 0))) if (out.length < max && !out.some((o) => alike(o.text, h.text) >= .6)) out.push(h);
  return out;
}

/** Le titre d'ONIRIQUE CLOUD de chaque son qu'on a le droit de promouvoir (clé du son → titre) : calé mot par mot d'abord, déjà monté dans
 *  CUT ensuite, le plus récent enfin. Un son sorti, ou dont la sortie est notée dans les trois semaines. */
// Le son du CLOUD choisi par l'artiste pour un morceau (fiche du morceau ou de la sortie) : il l'emporte sur celui trouvé par le titre
// et compte tout de suite pour l'atelier, même avant la sortie, pour lancer les TikTok en avance.
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_song_links (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key      TEXT NOT NULL,
  track_id INTEGER NOT NULL,
  at       INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
)`);
/** clé du morceau → titre du CLOUD relié (encore présent et à l'artiste). */
export function linkedTracks(userId) {
  return new Map(all(`SELECT l.key, t.id, t.title, t.lyrics, t.current_id FROM cockpit_song_links l JOIN sound_tracks t ON t.id = l.track_id JOIN sound_projects p ON p.id = t.project_id
    WHERE l.user_id = ? AND p.user_id = l.user_id AND p.trashed_at IS NULL AND t.trashed_at IS NULL`, userId).map((r) => [r.key, r]));
}
/** Relie (ou détache, trackId null) un son du CLOUD à un morceau ; seulement un titre de l'artiste. Rend false si le titre n'est pas à lui. */
export function linkSong(userId, key, trackId, at = now()) {
  if (trackId == null) { run('DELETE FROM cockpit_song_links WHERE user_id = ? AND key = ?', userId, key); return true; }
  if (!get('SELECT 1 FROM sound_tracks t JOIN sound_projects p ON p.id = t.project_id WHERE t.id = ? AND p.user_id = ? AND t.trashed_at IS NULL AND p.trashed_at IS NULL', Number(trackId) || 0, userId)) return false;
  run('INSERT OR REPLACE INTO cockpit_song_links (user_id, key, track_id, at) VALUES (?, ?, ?, ?)', userId, key, Number(trackId), at);
  return true;
}
export function promotable(userId, at = now()) {
  const songs = songsOf(userId), today = new Date(at).toISOString().slice(0, 10), soon = new Date(at + 21 * 864e5).toISOString().slice(0, 10);
  const dated = new Map(all('SELECT title, day FROM cockpit_releases WHERE user_id = ?', userId).map((r) => [songKey(r.title), r.day]));
  const cut = new Map();
  for (const v of all("SELECT json_extract(edit, '$.cloudTrack') AS t FROM cut_videos WHERE user_id = ? AND edit IS NOT NULL AND json_valid(edit)", userId)) if (v.t) cut.set(Number(v.t), (cut.get(Number(v.t)) || 0) + 1);
  const timed = (l) => (/<\d+:\d/.test(l) ? 2 : /^\s*\[\d+:\d/m.test(l) ? 1 : 0);
  const best = new Map();
  for (const t of all(`SELECT t.id, t.title, t.lyrics, t.current_id, p.title AS project FROM sound_tracks t JOIN sound_projects p ON p.id = t.project_id
    WHERE p.user_id = ? AND p.trashed_at IS NULL AND t.trashed_at IS NULL AND p.kind NOT IN ('pack', 'covers', 'trash') AND t.lyrics != ''`, userId)) {
    const title = songKey(t.title), key = songs.has(title) ? title : [...songs.keys()].find((k) => k.length >= 3 && title.startsWith(k + ' '));
    if (!key) continue;
    const s = songs.get(key), released = s.released || s.last_day || null, day = dated.get(key) || released;
    if (!day || day > (dated.has(key) ? soon : today)) continue;
    const rank = timed(t.lyrics) * 100 + Math.min(50, (cut.get(t.id) || 0) * 10);
    const known = best.get(key);
    if (!known || rank > known.rank || (rank === known.rank && t.id > known.id)) best.set(key, { id: t.id, key, title: s.title, lyrics: t.lyrics, versionId: t.current_id, lastDay: s.last_day || day, rank });
  }
  // Un son relié par l'artiste l'emporte sur celui trouvé par son titre, et sans attendre la date de sortie.
  for (const [key, r] of linkedTracks(userId)) {
    const s = songs.get(key);
    if (s && r.lyrics) best.set(key, { id: r.id, key, title: s.title, lyrics: r.lyrics, versionId: r.current_id, lastDay: s.last_day || today, rank: 1000, linked: true });
  }
  return best;
}

/** Met la banque à jour avec les paroles : seulement si elles ont changé. Rend true quand elle a bougé. */
export function syncPhrases(userId, at = now()) {
  const tracks = [...promotable(userId, at).values()];
  const hash = createHash('sha1').update('v1' + JSON.stringify(tracks.map((t) => [t.id, t.key, t.lyrics]))).digest('hex');
  if (get('SELECT lyrics_hash FROM cockpit_settings WHERE user_id = ?', userId)?.lyrics_hash === hash) return false;
  db.exec('BEGIN');
  try {
    const known = new Map(all('SELECT * FROM cockpit_phrases WHERE user_id = ?', userId).map((p) => [songKey(p.title) + '|' + plain(p.text), p])), kept = new Set();
    for (const t of tracks) for (const h of hooksOf(t.lyrics)) {
      const p = known.get(t.key + '|' + plain(h.text));
      if (p) { kept.add(p.id); run('UPDATE cockpit_phrases SET score = ?, why = ?, at = ?, track_id = ? WHERE id = ?', h.score, h.why.join(', '), h.at, t.id, p.id); }
      else run('INSERT INTO cockpit_phrases (user_id, title, text, auto, score, why, at, track_id, created_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)', userId, t.title, h.text, h.score, h.why.join(', '), h.at, t.id, at);
    }
    // Une accroche qui n'est plus dans les paroles part, sauf si une publication ou une vidéo s'en sert, ou si elle a été écartée.
    for (const p of known.values()) if (p.auto && !p.hidden && !kept.has(p.id) && !get('SELECT 1 FROM cockpit_posts WHERE phrase_id = ?', p.id) && !get('SELECT 1 FROM cut_videos WHERE phrase_id = ?', p.id)) run('DELETE FROM cockpit_phrases WHERE id = ?', p.id);
    run('INSERT INTO cockpit_settings (user_id, lyrics_hash) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET lyrics_hash = excluded.lyrics_hash', userId, hash);
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  return true;
}
/** Une ligne que TikTok bride (elle ne se montre pas dans un montage automatique). */
export const riskyLine = (text) => SENSITIVE.test(plain(text));
