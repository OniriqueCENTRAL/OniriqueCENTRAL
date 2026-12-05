// MES SONS EN ROTATION : de 1 à 3 morceaux choisis par l'artiste sur l'accueil. Quand la rotation est allumée, ce sont les SEULS morceaux que le plan,
// la journée et l'atelier utilisent (selection.js, activeSongs) ; éteinte, les morceaux en campagne reprennent la main, rien n'est effacé.
// Tout morceau de la discographie peut entrer dans la rotation ; être dans la rotation et pouvoir être monté sont deux états séparés. Seul un morceau
// synchronisé avec ONIRIQUE CLOUD est monté (son dans le CLOUD avec ses paroles, fichier audio présent sur le serveur, paroles calées, phrases dans la
// banque) ; les autres restent affichés « en attente » et entrent seuls dans les générations le jour où leur synchronisation est vérifiée.
// Répartition : équilibrée (autant pour chacun) ou par priorité (haute 3, moyenne 2, basse 1), avec ce qui a déjà été publié ou monté (pilotregles.js).

import fs from 'node:fs';
import path from 'node:path';
import { db, get, all, run, now } from './db.js';
import { HttpError, can, rateLimit } from './auth.js';
import { config } from './config.js';
import { songsOf, songKey } from './cockpitsongs.js';
import { promotable, syncPhrases, linkedTracks, linkSong } from './accroches.js';

export const MAX = 3;
export const PRIORITIES = { haute: 3, moyenne: 2, basse: 1 };
export const SYNC = { synchronise: 'Synchronisé', 'non-synchronise': 'Non synchronisé', erreur: 'Erreur de synchronisation' };
export const MODES = { equilibree: 'Équilibrée : autant de vidéos pour chaque son', priorite: 'Par priorité : plus de vidéos pour les sons prioritaires' };
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_rotation (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  song     TEXT NOT NULL,
  position INTEGER NOT NULL,
  priority TEXT NOT NULL DEFAULT 'moyenne',
  added_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, song)
)`);
let ready = false;
const ensure = () => { // cockpit_settings vient de cockpitauto.js, chargé avant ou après ce module
  if (ready) return true;
  const cols = all('PRAGMA table_info(cockpit_settings)').map((c) => c.name);
  if (!cols.length) return false;
  if (!cols.includes('rotation_on')) db.exec('ALTER TABLE cockpit_settings ADD COLUMN rotation_on INTEGER NOT NULL DEFAULT 0');
  if (!cols.includes('rotation_mode')) db.exec("ALTER TABLE cockpit_settings ADD COLUMN rotation_mode TEXT NOT NULL DEFAULT 'equilibree'");
  return (ready = true);
};
const soundsDir = path.join(config.dataDir, 'sounds');
const timed = (l) => /<\d+:\d/.test(l) || /^\s*\[\d+:\d/m.test(l);

/** L'état de synchronisation de chaque morceau de la discographie : ce qui manque pour que l'atelier puisse le monter. */
export function syncOf(userId, at = now()) {
  const tracks = promotable(userId, at), linked = linkedTracks(userId), phrases = new Map();
  for (const p of all('SELECT title, COUNT(*) AS n FROM cockpit_phrases WHERE user_id = ? AND COALESCE(hidden, 0) = 0 GROUP BY title', userId)) phrases.set(songKey(p.title), (phrases.get(songKey(p.title)) || 0) + p.n);
  const inCloud = new Set(all(`SELECT t.title FROM sound_tracks t JOIN sound_projects p ON p.id = t.project_id WHERE p.user_id = ? AND p.trashed_at IS NULL AND t.trashed_at IS NULL`, userId).map((t) => songKey(t.title)));
  return new Map([...songsOf(userId).values()].map((s) => {
    const t = tracks.get(s.key), problems = [];
    const v = t?.versionId ? get('SELECT stored_as FROM sound_versions WHERE id = ?', t.versionId) : null;
    let broken = false; // une ressource déclarée mais inaccessible : erreur, pas une simple attente
    if (!t) problems.push(linked.has(s.key) ? 'le son relié n’a pas encore de paroles dans ONIRIQUE CLOUD' : inCloud.has(s.key) || [...inCloud].some((k) => k.startsWith(s.key + ' ')) ? 'paroles absentes ou date de sortie à venir dans ONIRIQUE CLOUD' : 'pas de son à ce titre dans ONIRIQUE CLOUD');
    else {
      if (!v || !fs.existsSync(path.join(soundsDir, v.stored_as))) { broken = true; problems.push('fichier audio introuvable sur le serveur : renvoie le son dans ONIRIQUE CLOUD'); }
      if (!timed(t.lyrics)) problems.push('paroles pas calées sur le son (bouton « Caler » dans ONIRIQUE CLOUD)');
      if (!phrases.get(s.key)) problems.push('aucune phrase dans la banque (« Synchroniser le morceau » la remplit)');
    }
    const status = !problems.length ? 'synchronise' : broken ? 'erreur' : 'non-synchronise';
    return [s.key, { key: s.key, title: s.title, cover: s.cover, released: s.released, ok: !problems.length, status, statusText: SYNC[status], problems, trackId: t?.id || null }];
  }));
}

/** La rotation telle qu'elle est enregistrée (sans vérifier la synchronisation : rapide). */
export function rotationOf(userId) {
  const s = ensure() ? get('SELECT rotation_on, rotation_mode FROM cockpit_settings WHERE user_id = ?', userId) : null;
  const songs = all('SELECT song, position, priority, added_at FROM cockpit_rotation WHERE user_id = ? ORDER BY position', userId);
  const on = !!s?.rotation_on && songs.length > 0, mode = MODES[s?.rotation_mode] ? s.rotation_mode : 'equilibree';
  return { on, mode, songs, placeOf: (key) => { const r = on && songs.find((x) => x.song === key); return r ? { position: r.position, priority: r.priority, mode } : null; } };
}
/** Les morceaux de la rotation qui peuvent être montés (synchronisation vérifiée), ou null si la rotation est éteinte (les campagnes s'appliquent).
 *  C'est la seule règle d'éligibilité : le plan, la journée, l'atelier et le laboratoire passent tous par activeSongs (selection.js). */
export function rotationSongs(userId, at = now()) {
  const r = rotationOf(userId);
  if (!r.on) return null;
  const sync = syncOf(userId, at);
  return new Set(r.songs.map((x) => x.song).filter((k) => sync.get(k)?.ok));
}
/** Le poids de chaque morceau montable pour l'ordre des phrases (pilotregles.js) ; null hors rotation. Un morceau en attente n'a pas de poids :
 *  ses places vont aux autres morceaux de la rotation, jamais à un morceau hors rotation. */
export function rotationWeights(userId, at = now()) {
  const r = rotationOf(userId);
  if (!r.on) return null;
  const ok = rotationSongs(userId, at);
  return new Map(r.songs.filter((x) => ok.has(x.song)).map((x) => [x.song, r.mode === 'priorite' ? PRIORITIES[x.priority] || 2 : 1]));
}

function save(userId, { on, mode, songs }, at = now()) {
  ensure();
  run('INSERT INTO cockpit_settings (user_id) VALUES (?) ON CONFLICT (user_id) DO NOTHING', userId);
  db.exec('BEGIN');
  try {
    if (songs) {
      const keep = new Map(all('SELECT song, added_at FROM cockpit_rotation WHERE user_id = ?', userId).map((x) => [x.song, x.added_at]));
      run('DELETE FROM cockpit_rotation WHERE user_id = ?', userId);
      songs.forEach((x, i) => run('INSERT INTO cockpit_rotation (user_id, song, position, priority, added_at) VALUES (?, ?, ?, ?, ?)', userId, x.song, i + 1, x.priority, keep.get(x.song) || at));
    }
    if (on != null) run('UPDATE cockpit_settings SET rotation_on = ? WHERE user_id = ?', on ? 1 : 0, userId);
    if (mode) run('UPDATE cockpit_settings SET rotation_mode = ? WHERE user_id = ?', mode, userId);
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}

const CLOUD_TRACKS = `SELECT t.id, t.title, t.lyrics, t.current_id FROM sound_tracks t JOIN sound_projects p ON p.id = t.project_id WHERE p.user_id = ? AND p.trashed_at IS NULL
  AND t.trashed_at IS NULL AND p.kind NOT IN ('pack', 'covers', 'trash')`;
/** Ce qu'on peut mettre en rotation : les titres d'ONIRIQUE CLOUD (sortis ou non), un par morceau. La clé est celle de la discographie quand le
 *  titre y est ; track est le titre du CLOUD qui sera relié s'il ne l'est pas déjà. */
// Pour un titre pas encore relié, ce que dit le CLOUD lui-même : paroles calées et fichier présent = prêt dès l'ajout (la banque se remplit seule).
const readiness = (t) => {
  const v = t.current_id ? get('SELECT stored_as FROM sound_versions WHERE id = ?', t.current_id) : null;
  if (!v || !fs.existsSync(path.join(soundsDir, v.stored_as))) return [0, 'fichier audio à renvoyer'];
  return timed(t.lyrics || '') ? [3, 'paroles calées, prêt'] : t.lyrics ? [2, 'paroles à caler'] : [1, 'sans paroles'];
};
function cloudChoices(userId, sync, at) {
  const songs = songsOf(userId), hidden = new Set(all('SELECT key FROM cockpit_hidden_songs WHERE user_id = ?', userId).map((h) => h.key));
  const best = promotable(userId, at), linked = linkedTracks(userId), out = new Map();
  for (const t of all(CLOUD_TRACKS + ' ORDER BY t.id DESC', userId)) {
    const title = songKey(t.title);
    if (!title) continue;
    const key = songs.has(title) || hidden.has(title) ? title : [...songs.keys()].find((k) => k.length >= 3 && title.startsWith(k + ' ')) || title;
    const [rank, text] = readiness(t), known = out.get(key);
    if (known && known.rank >= rank) continue; // plusieurs versions du même titre : celle aux paroles calées, sinon la plus récente
    out.set(key, { key, title: sync.get(key)?.title || t.title, track: t.id, rank, text });
  }
  return [...out.values()].map(({ rank, text, ...c }) => {
    const s = sync.get(c.key), chosen = linked.get(c.key)?.id || best.get(c.key)?.id;
    if (chosen) c.track = chosen; // déjà relié ou déjà montable : on garde ce son-là
    if (s?.ok || s?.status === 'erreur') return { ...c, ready: !!s.ok, status: s.status, statusText: s.statusText };
    return { ...c, ready: rank === 3, status: 'non-synchronise', statusText: text };
  }).sort((a, b) => b.ready - a.ready || a.title.localeCompare(b.title, 'fr'));
}

export function rotationView(userId, at = now()) {
  const r = rotationOf(userId), sync = syncOf(userId, at);
  const stats = new Map(all(`SELECT song, COUNT(*) AS n, MAX(created_at) AS last FROM cockpit_generations WHERE user_id = ? AND status != 'echec' GROUP BY song`, userId).map((g) => [g.song, g]));
  const posted = new Map(all("SELECT v.song, COUNT(*) AS n FROM cockpit_posts p JOIN cut_videos v ON v.id = p.cut_video_id AND v.user_id = p.user_id WHERE p.user_id = ? AND p.network = 'tiktok' GROUP BY v.song", userId).map((p) => [p.song, p.n]));
  const card = (key, extra = {}) => { const s = sync.get(key) || { key, title: key, ok: false, problems: ['n’est plus dans ta discographie'] };
    return { ...s, generated: stats.get(key)?.n || 0, lastGeneration: stats.get(key)?.last || null, published: posted.get(key) || 0, ...extra }; };
  return { on: r.on, saved: rotationOf(userId).songs.length > 0, enabled: !!(ensure() && get('SELECT rotation_on FROM cockpit_settings WHERE user_id = ?', userId)?.rotation_on), mode: r.mode, modes: MODES, priorities: Object.keys(PRIORITIES), max: MAX,
    songs: r.songs.map((x) => card(x.song, { position: x.position, priority: x.priority })),
    choices: cloudChoices(userId, sync, at),
    waiting: r.songs.filter((x) => !sync.get(x.song)?.ok).length, sync: SYNC };
}

export function mountRotation(app, { requireUser, wake = () => {}, nextOf = () => [], onChange = () => {} }) {
  const member = (req, _res, next) => (can(req.user, 'cockpit') ? next() : next(new HttpError(403, 'Le Cockpit est réservé aux membres ONIRIQUE et aux abonnés CLOUD qui ont pris l’option Cockpit.')));
  app.get('/api/cockpit/rotation', requireUser, member, (req, res) => {
    const v = rotationView(req.user.id);
    res.json({ ...v, next: v.on ? nextOf(req.user.id, req.query.tz) : [] });
  });
  // Toute la rotation d'un coup (enregistrée à chaque changement de l'écran) : sons dans l'ordre, priorités, mode, allumée ou non.
  app.put('/api/cockpit/rotation', requireUser, member, (req, res) => {
    rateLimit(`rotation:${req.user.id}`, 300, 86_400_000);
    const b = req.body || {}, out = {};
    if (Object.hasOwn(b, 'songs')) {
      const list = Array.isArray(b.songs) ? b.songs : [];
      if (list.length > MAX) throw new HttpError(400, `${MAX} sons au plus en rotation.`);
      // Un titre du CLOUD pas encore montable (pas sorti, autre nom) est relié à son morceau : l'atelier peut le monter sans attendre la sortie.
      const ready = promotable(req.user.id);
      let linked = false;
      for (const x of list) {
        if (!x?.track || ready.has(String(x.song || ''))) continue;
        const t = get(CLOUD_TRACKS + ' AND t.id = ?', req.user.id, Number(x.track) || 0), k = t && songKey(t.title);
        if (!t || !(k === x.song || k.startsWith(x.song + ' '))) throw new HttpError(400, 'Ce son n’est pas dans ton ONIRIQUE CLOUD.');
        run('DELETE FROM cockpit_hidden_songs WHERE user_id = ? AND key = ?', req.user.id, String(x.song)); // choisi à nouveau : un morceau retiré revient
        linkSong(req.user.id, String(x.song), t.id);
        linked = true;
      }
      // Les phrases du son relié entrent dans la banque tout de suite : paroles calées, il est synchronisé sans autre clic.
      if (linked) { run('UPDATE cockpit_settings SET lyrics_hash = NULL WHERE user_id = ?', req.user.id); syncPhrases(req.user.id); }
      const sync = syncOf(req.user.id), seen = new Set();
      out.songs = list.map((x) => {
        const song = String(x?.song || ''), priority = PRIORITIES[x?.priority] ? x.priority : 'moyenne', s = sync.get(song);
        if (seen.has(song)) throw new HttpError(400, 'Un son ne peut être qu’une fois dans la rotation.');
        seen.add(song);
        if (!s) throw new HttpError(400, 'Ce son n’est pas dans ta discographie.');
        return { song, priority }; // synchronisé ou non : la synchronisation ne bloque que la génération
      });
    }
    if (Object.hasOwn(b, 'mode')) { if (!MODES[b.mode]) throw new HttpError(400, 'Mode inconnu.'); out.mode = b.mode; }
    if (Object.hasOwn(b, 'on')) out.on = !!b.on;
    const songsAfter = out.songs || rotationOf(req.user.id).songs;
    if (out.on && !songsAfter.length) throw new HttpError(400, 'Choisis au moins un son pour allumer la rotation.');
    if (out.songs && !out.songs.length) out.on = false; // plus de son : la rotation s'éteint, les campagnes reprennent
    save(req.user.id, out);
    onChange(req.user.id, 'rotation modifiée');
    wake(req.user.id);
    const v = rotationView(req.user.id);
    res.json({ ...v, next: v.on ? nextOf(req.user.id, req.query.tz) : [] });
  });
  app.post('/api/cockpit/rotation/relancer', requireUser, member, (req, res) => { wake(req.user.id); res.json({ ok: true }); });
  // « Synchroniser le morceau » : relit ONIRIQUE CLOUD (son, paroles calées) et remplit la banque de phrases ; ce qui manque encore est dit tel quel.
  app.post('/api/cockpit/rotation/synchroniser', requireUser, member, (req, res) => {
    rateLimit(`rotation-sync:${req.user.id}`, 60, 3600_000);
    const song = String(req.body?.song || '');
    if (!songsOf(req.user.id).has(song)) throw new HttpError(404, 'Ce son n’est pas dans ta discographie.');
    run('UPDATE cockpit_settings SET lyrics_hash = NULL WHERE user_id = ?', req.user.id);
    syncPhrases(req.user.id);
    const s = syncOf(req.user.id).get(song);
    if (s.ok) wake(req.user.id);
    res.json({ ...s, next: s.ok ? 'Synchronisé : il entre dans les prochaines générations.' : 'À faire dans ONIRIQUE CLOUD : ' + s.problems.join(' ; ') + '.' });
  });
}
