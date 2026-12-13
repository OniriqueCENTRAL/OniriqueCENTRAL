// LE RECYCLAGE DES CONTENUS : une vidéo du cloud CUT (montée par l'atelier, ou montée dans CUT avec un morceau et une phrase) devient le point de
// départ de variantes vraiment différentes, montées par l'atelier du serveur (pilote.js), une par une, dans la file normale.
//   - Une variante garde les réglages gagnants de son parent (ses gènes) et ne change que ce que son type demande : une autre accroche, un autre
//     passage, plus court, plus serré, une autre structure… Toujours le même morceau : les recettes d'un morceau ne passent jamais à un autre.
//   - Le contrôle de répétition refuse une variante trop proche de son parent, d'une sœur, ou une accroche publiée ces 30 derniers jours.
//   - Filiation : cut_videos.parent_id (la vidéo d'origine) ; la génération (cockpit_generations, via « variante ») garde le parent, sa génération,
//     le type, la plateforme et les réglages. Aucun fichier source n'est copié : l'atelier remonte depuis le son et la banque de fonds.
//   - Supprimer une variante ne touche jamais à son parent (deux lignes, deux fichiers) ; supprimer le parent laisse ses variantes.
//   - Une variante n'entre pas au plan du jour : elle est gardée dans le cloud (pas de purge à 14 jours) et s'ouvre dans CUT comme toute vidéo.
import { db, get, all, run, now } from './db.js';
import { HttpError, can, rateLimit } from './auth.js';
import { GENES, genesOfEdit } from './apprentissage.js';
import { activeSongs, json, newId } from './selection.js';
import { songKey } from './cockpitsongs.js';
import { judgedOk } from './accroches.js';
import { MOUNTED } from './pilotregles.js';

const DAY = 86_400_000;
db.exec(`CREATE TABLE IF NOT EXISTS cut_videos (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  stored_as  TEXT NOT NULL,
  size       INTEGER NOT NULL,
  duration   REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
)`); // le schéma d'origine de cut.js, si ce module est chargé avant lui
const cols = all('PRAGMA table_info(cut_videos)').map((c) => c.name);
if (!cols.includes('parent_id')) db.exec('ALTER TABLE cut_videos ADD COLUMN parent_id INTEGER'); // sans clé étrangère : le parent peut disparaître, la variante reste
db.exec('CREATE INDEX IF NOT EXISTS cut_videos_parent ON cut_videos (user_id, parent_id)');

export const PENDING_MAX = 6;   // variantes en attente par artiste : l'atelier ne monte qu'une vidéo à la fois pour tout le serveur
export const PER_PARENT = 8;    // variantes au plus par vidéo d'origine
export const PER_REQUEST = 3;
const MIN_DIFF = 2;             // réglages différents au moins, entre une variante et son parent ou une sœur

/** Les formats verticaux de chaque plateforme. Repères écrits le 4/12/2026 d'après les pages d'aide officielles ci-dessous, à revérifier : les
 *  plateformes les changent sans prévenir. Les vidéos de l'atelier font 1080 × 1920 et 35 s au plus, sous toutes les limites. */
export const PLATFORMS = {
  tiktok: { label: 'TikTok', size: '1080 × 1920 (9:16)', maxSeconds: 600, safe: 'garder le texte hors du bas (description, son) et de la colonne de droite (boutons)', caption: 4000, hashtags: 5,
    source: 'https://support.tiktok.com/fr/using-tiktok/creating-videos' },
  reels: { label: 'Instagram Reels', size: '1080 × 1920 (9:16)', maxSeconds: 180, safe: 'le bas de l’image est couvert par la légende et le nom du compte : texte au milieu', caption: 2200, hashtags: 5,
    source: 'https://help.instagram.com/270447560766967' },
  shorts: { label: 'YouTube Shorts', size: '1080 × 1920 (9:16)', maxSeconds: 180, safe: 'le bas est couvert par le titre et la chaîne, la droite par les boutons', caption: 100, hashtags: 3,
    source: 'https://support.google.com/youtube/answer/10059070' },
};

const other = (options, current, prefer) => (prefer || options).find((v) => v !== String(current) && options.includes(v)) ?? null;
/** Les types de variantes : ce que chacun change aux réglages du parent. phrase : 'autre' (accroche) ou 'loin' (passage du morceau éloigné). */
export const KINDS = {
  accroche: { label: 'Nouvelle accroche', phrase: 'autre' },
  passage: { label: 'Nouveau passage musical', phrase: 'loin' },
  court: { label: 'Montage plus court', change: (g) => ({ length: other(GENES.length.options, g.length, ['12', '16']), pace: '1' }) },
  dynamique: { label: 'Montage plus dynamique', change: (g) => ({ pace: '1', transition: other(GENES.transition.options, g.transition, ['flash', 'shake', 'cut']) }) },
  structure: { label: 'Nouvelle structure', change: (g) => ({ black: other(GENES.black.options, g.black, ['2', '4', '0']), cold: g.cold === 'oui' ? 'non' : 'oui', pace: other(GENES.pace.options, g.pace) }) },
  intro: { label: 'Nouvelle introduction', change: (g) => ({ black: other(GENES.black.options, g.black, ['4', '2', '0']), transition: other(GENES.transition.options, g.transition, ['black', 'cut']) }) },
  fin: { label: 'Nouvelle fin', change: (g) => ({ length: other(GENES.length.options, g.length, ['20', '25', '16']), cold: g.cold === 'oui' ? 'non' : 'oui' }) },
  texte: { label: 'Nouveau texte à l’écran', change: (g) => ({ mode: other(GENES.mode.options, g.mode), font: other(GENES.font.options, g.font), caps: g.caps === 'oui' ? 'non' : 'oui' }) },
  plans: { label: 'Nouvelle sélection de plans', change: (g) => ({ pace: other(GENES.pace.options, g.pace, ['2', '1', '4']), size: other(GENES.size.options, g.size) }) },
  visuel: { label: 'Nouvelle présentation visuelle', change: (g) => ({ frame: other(GENES.frame.options, g.frame, ['full', '43', '169']), rhyme: g.rhyme === 'oui' ? 'non' : 'oui' }) },
};

const diff = (a, b) => Object.keys(GENES).filter((k) => a[k] != null && b[k] != null && String(a[k]) !== String(b[k])).length;
const genesOf = (v) => json(v.detail, {})?.genes || genesOfEdit(json(v.edit, null)) || null;
const spotOf = (ph) => (ph?.at == null ? null : Number(ph.at));

/** Les variantes d'une vidéo, déjà faites ou demandées (leurs générations). */
const familyOf = (userId, parentId) => all("SELECT id, phrase_id, recipe, status, video_id FROM cockpit_generations WHERE user_id = ? AND via = 'variante' AND status != 'echec'", userId)
  .filter((g) => json(g.recipe, {})?.variant?.parent === parentId);

/** Prépare les variantes demandées pour une vidéo ; rend { queued, skipped } : chaque refus dit pourquoi (trop proche, pas d'autre phrase…). */
export function requestVariants(userId, videoId, kinds, platform = 'tiktok', at = now()) {
  const v = get('SELECT * FROM cut_videos WHERE id = ? AND user_id = ?', videoId, userId);
  if (!v) throw new HttpError(404, 'Vidéo introuvable.');
  if (!PLATFORMS[platform]) throw new HttpError(400, 'Plateforme inconnue.');
  const list = [...new Set((Array.isArray(kinds) ? kinds : []).map(String))].filter((k) => KINDS[k]);
  if (!list.length) throw new HttpError(400, 'Choisis au moins un type de variante.');
  if (list.length > PER_REQUEST) throw new HttpError(400, `${PER_REQUEST} variantes au plus à la fois : l’atelier les monte une par une.`);
  const phrase = v.phrase_id && get('SELECT * FROM cockpit_phrases WHERE id = ? AND user_id = ?', v.phrase_id, userId);
  const song = v.song || (phrase && songKey(phrase.title));
  if (!phrase || !song) throw new HttpError(400, 'Cette vidéo n’a ni morceau ni phrase connus : l’atelier ne peut pas la décliner. Monte-la depuis un son d’ONIRIQUE CLOUD.');
  if (!activeSongs(userId, at).has(song)) throw new HttpError(400, 'Ce morceau n’est pas en campagne : mets-le en campagne pour en faire des variantes.');
  const base = genesOf(v) || {};
  const pending = get("SELECT COUNT(*) AS n FROM cockpit_generations WHERE user_id = ? AND via = 'variante' AND status IN ('demandee', 'en cours')", userId).n;
  const family = familyOf(userId, v.id);
  if (family.length >= PER_PARENT) throw new HttpError(409, `Déjà ${family.length} variantes de cette vidéo : publie ou compare-les avant d’en faire d’autres.`);
  const sisters = family.map((g) => json(g.recipe, {}).variant?.genes || {});
  // Les phrases déjà publiées ou montées ces 30 jours, celles des sœurs et du parent : une nouvelle accroche n'en reprend aucune.
  const recent = new Set([v.phrase_id, ...family.map((g) => g.phrase_id), ...all('SELECT phrase_id FROM cockpit_posts WHERE user_id = ? AND posted_at > ? AND phrase_id IS NOT NULL', userId, at - 30 * DAY).map((r) => r.phrase_id),
    ...all("SELECT phrase_id FROM cockpit_generations WHERE user_id = ? AND created_at > ? AND phrase_id IS NOT NULL AND via = 'variante' AND status != 'echec'", userId, at - 30 * DAY).map((r) => r.phrase_id)]);
  const pool = all('SELECT * FROM cockpit_phrases WHERE user_id = ? AND COALESCE(hidden, 0) = 0', userId).filter((p) => songKey(p.title) === song && spotOf(p) != null)
    .sort((a, b) => (b.note ?? -1) - (a.note ?? -1) || (b.score ?? 0) - (a.score ?? 0));
  const queued = [], skipped = [];
  for (const kind of list) {
    if (pending + queued.length >= PENDING_MAX) { skipped.push({ kind, why: `${PENDING_MAX} variantes attendent déjà l’atelier : reviens quand elles sont prêtes.` }); continue; }
    const k = KINDS[kind];
    let phraseId = v.phrase_id, genes = { ...base, ...(k.change ? k.change(base) : {}) };
    for (const [g, value] of Object.entries(genes)) if (value == null || !GENES[g]?.options.includes(String(value))) delete genes[g];
    // Le texte ne descend jamais en bas : sur les trois plateformes, le bas de l'image est couvert (description, compte, boutons).
    if (genes.place === 'bottom') genes.place = 'middle';
    if (k.phrase) {
      const far = (p) => k.phrase === 'autre' || Math.abs(spotOf(p) - spotOf(phrase)) >= 20;
      const pick = pool.find((p) => !recent.has(p.id) && far(p));
      if (!pick) { skipped.push({ kind, why: k.phrase === 'autre' ? 'Aucune phrase de ce morceau qui n’ait pas servi ces 30 jours.' : 'Aucune phrase de ce morceau à plus de 20 s de ce passage qui n’ait pas déjà servi.' }); continue; }
      phraseId = pick.id; recent.add(pick.id);
    } else {
      const near = [base, ...sisters, ...queued.map((q) => q.genes)].find((g) => diff(genes, g) < MIN_DIFF);
      if (near) { skipped.push({ kind, why: near === base ? 'Trop proche de la vidéo d’origine : rien d’assez différent à changer.' : 'Trop proche d’une variante déjà faite ou demandée.' }); continue; }
    }
    const id = newId(), variant = { parent: v.id, parentGeneration: v.generation_id || null, kind, platform, genes, phraseId, parentPhrase: v.phrase_id };
    run("INSERT INTO cockpit_generations (id, user_id, song, phrase_id, format, via, recipe, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'variante', ?, 'demandee', ?, ?)",
      id, userId, song, phraseId, v.format || '', JSON.stringify({ variant }), at, at);
    queued.push({ id, kind, label: k.label, genes });
  }
  return { queued, skipped };
}

/** Pour l'atelier : la plus ancienne variante demandée par ce membre, prête à monter, ou null. */
export function variantNeed(userId) {
  const g = get("SELECT * FROM cockpit_generations WHERE user_id = ? AND via = 'variante' AND status = 'demandee' ORDER BY created_at LIMIT 1", userId);
  if (!g) return null;
  const v = json(g.recipe, {}).variant, parent = get('SELECT format, account FROM cut_videos WHERE id = ? AND user_id = ?', v.parent, userId);
  return { phraseId: v.phraseId, format: g.format || parent?.format || '', day: null, account: '', variant: { ...v, generation: g.id } };
}

/** La légende adaptée à la plateforme : longueur et nombre de hashtags (le reste du texte ne change pas). */
export function captionFor(caption, platform) {
  const p = PLATFORMS[platform] || PLATFORMS.tiktok;
  let tags = 0;
  const text = String(caption || '').replace(/#[\p{L}\p{N}_]+/gu, (t) => (++tags <= p.hashtags ? t : '')).replace(/\s{2,}/g, ' ').trim();
  return text.length > p.caption ? text.slice(0, p.caption - 1).trimEnd() + '…' : text;
}

const statsOf = (userId, videoIds) => {
  const rows = videoIds.length ? all(`SELECT cut_video_id, network, views, likes, shares, saves, comments, url FROM cockpit_posts WHERE user_id = ? AND cut_video_id IN (${videoIds.map(() => '?').join(',')})`, userId, ...videoIds) : [];
  return new Map(rows.map((r) => [r.cut_video_id, { network: r.network, views: r.views, likes: r.likes, shares: r.shares, saves: r.saves, comments: r.comments, url: r.url }]));
};
/** La famille d'une vidéo : ses ancêtres jusqu'à l'original, ses variantes (faites, en cours, demandées), et leurs chiffres publiés. */
export function familyView(userId, videoId) {
  const v = get('SELECT * FROM cut_videos WHERE id = ? AND user_id = ?', videoId, userId);
  if (!v) throw new HttpError(404, 'Vidéo introuvable.');
  const chain = [];
  for (let p = v.parent_id, seen = new Set(); p && !seen.has(p) && chain.length < 10; seen.add(p)) {
    const row = get('SELECT id, name, parent_id, origin, made, created_at FROM cut_videos WHERE id = ? AND user_id = ?', p, userId);
    chain.unshift(row ? { id: row.id, name: row.name, origin: row.origin === 'cockpit' ? 'Générée par le Cockpit' : row.made ? 'Atelier' : 'Montée ou importée' } : { id: p, name: 'Vidéo supprimée', gone: true });
    p = row?.parent_id;
  }
  const family = familyOf(userId, v.id), stats = statsOf(userId, [v.id, ...family.map((g) => g.video_id).filter(Boolean)]);
  const phrases = new Map(all('SELECT id, text FROM cockpit_phrases WHERE user_id = ?', userId).map((p) => [p.id, p.text]));
  return { video: { id: v.id, name: v.name, song: v.song, parentId: v.parent_id || null, stats: stats.get(v.id) || null, phrase: phrases.get(v.phrase_id) || null }, ancestors: chain,
    variants: family.map((g) => { const r = json(g.recipe, {}).variant || {}; return { generation: g.id, status: g.status, videoId: g.video_id, kind: r.kind, label: KINDS[r.kind]?.label || r.kind,
      platform: r.platform, platformLabel: PLATFORMS[r.platform]?.label, phrase: phrases.get(g.phrase_id) || null, stats: stats.get(g.video_id) || null }; }),
    kinds: Object.fromEntries(Object.entries(KINDS).map(([k, x]) => [k, x.label])), platforms: PLATFORMS };
}

/** Les vidéos qui ont gagné, par morceau en campagne : à recycler d'abord (vues au moins 1,5 fois la médiane du morceau, 5 publications mesurées au moins). */
export function winnersOf(userId, at = now()) {
  const active = activeSongs(userId, at), out = [];
  const posts = all("SELECT p.cut_video_id, p.views, v.song, v.name FROM cockpit_posts p JOIN cut_videos v ON v.id = p.cut_video_id AND v.user_id = p.user_id WHERE p.user_id = ? AND p.network = 'tiktok' AND p.views IS NOT NULL AND p.posted_at < ?", userId, at - 2 * DAY);
  for (const song of active) {
    const mine = posts.filter((p) => p.song === song);
    if (mine.length < 5) continue;
    const s = mine.map((p) => p.views).sort((a, b) => a - b), median = s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
    for (const p of mine) if (median > 0 && p.views >= 1.5 * median) out.push({ videoId: p.cut_video_id, name: p.name, song, views: p.views, median, lift: Math.round((p.views / median) * 10) / 10, measured: mine.length });
  }
  return out.sort((a, b) => b.lift - a.lift).slice(0, 12);
}


// ——— « Créer une vidéo » de l'appli mobile : sans vidéo d'origine, l'artiste choisit le morceau (en campagne), la phrase qui ouvre la vidéo et
// le dossier de sa banque de fonds (ou toute la banque) ; l'atelier la monte dans la même file que les variantes, à son style (pilote.js).
const ORDER_LABEL = 'Vidéo demandée depuis l’appli';
const atelierOn = (userId) => get('SELECT pilot FROM cockpit_settings WHERE user_id = ?', userId)?.pilot === 1;
export function requestOrder(userId, phraseId, folder = '', at = now()) {
  const phrase = get('SELECT * FROM cockpit_phrases WHERE id = ? AND user_id = ? AND COALESCE(hidden, 0) = 0', phraseId, userId);
  if (!phrase) throw new HttpError(404, 'Phrase introuvable.');
  const song = songKey(phrase.title);
  if (!activeSongs(userId, at).has(song)) throw new HttpError(400, 'Ce morceau n’est pas en campagne : mets-le en campagne dans le Cockpit.');
  if (!judgedOk(phrase)) throw new HttpError(400, 'Cette phrase a été jugée trop faible pour ouvrir une vidéo : prends-en une autre.');
  folder = String(folder || '').slice(0, 100);
  if (folder && !get('SELECT 1 FROM cut_bg_folders WHERE user_id = ? AND name = ?', userId, folder)) throw new HttpError(400, 'Dossier de fonds introuvable.');
  if (!atelierOn(userId)) throw new HttpError(409, 'L’atelier du Cockpit est éteint pour ton compte : rallume le pilote dans le Cockpit sur onirique.store.');
  if (get("SELECT COUNT(*) AS n FROM cockpit_generations WHERE user_id = ? AND via = 'variante' AND status IN ('demandee', 'en cours')", userId).n >= PENDING_MAX)
    throw new HttpError(409, `${PENDING_MAX} vidéos attendent déjà l’atelier : reviens quand elles sont prêtes.`);
  const id = newId(), variant = { parent: null, kind: 'commande', platform: 'tiktok', genes: {}, phraseId: phrase.id, folder };
  run("INSERT INTO cockpit_generations (id, user_id, song, phrase_id, format, via, recipe, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'variante', ?, 'demandee', ?, ?)",
    id, userId, song, phrase.id, MOUNTED[1], JSON.stringify({ variant }), at, at);
  return { id };
}
/** Ce qu'il faut à l'appli pour composer : les morceaux en campagne et leurs phrases, les dossiers de fonds, et les commandes de ces 3 jours. */
export function orderView(userId, at = now()) {
  const active = activeSongs(userId, at), songs = new Map();
  for (const p of all('SELECT id, title, text, at, note FROM cockpit_phrases WHERE user_id = ? AND COALESCE(hidden, 0) = 0 ORDER BY COALESCE(note, 0) DESC, id', userId)) {
    const key = songKey(p.title);
    if (!active.has(key) || !judgedOk(p)) continue;
    if (!songs.has(key)) songs.set(key, { key, title: p.title, phrases: [] });
    songs.get(key).phrases.push({ id: p.id, text: p.text, at: p.at });
  }
  const bgs = all('SELECT id, folder_id, mime FROM cut_backgrounds WHERE user_id = ? ORDER BY id', userId);
  const folders = all('SELECT id, name FROM cut_bg_folders WHERE user_id = ? ORDER BY name COLLATE NOCASE', userId).map((f) => {
    const mine = bgs.filter((b) => b.folder_id === f.id);
    return { name: f.name, count: mine.length, cover: (mine.find((b) => b.mime.startsWith('image/')) || mine[0])?.id || null };
  }).filter((f) => f.count);
  const texts = new Map(all('SELECT id, text FROM cockpit_phrases WHERE user_id = ?', userId).map((p) => [p.id, p.text]));
  const orders = all("SELECT id, phrase_id, status, error, video_id, recipe, created_at FROM cockpit_generations WHERE user_id = ? AND via = 'variante' AND created_at > ? ORDER BY created_at DESC", userId, at - 3 * DAY)
    .filter((g) => json(g.recipe, {}).variant?.kind === 'commande')
    .map((g) => ({ id: g.id, status: g.status, phrase: texts.get(g.phrase_id) || '', error: g.error || null, videoId: g.video_id || null, folder: json(g.recipe, {}).variant.folder || '', createdAt: g.created_at }));
  return { songs: [...songs.values()], folders, total: bgs.length, orders, atelier: atelierOn(userId), max: PENDING_MAX };
}

export function mountVariantes(app, { requireUser, wake = () => {} }) {
  const member = (req, _res, next) => (can(req.user, 'cockpit') ? next() : next(new HttpError(403, 'Le Cockpit est réservé aux membres ONIRIQUE et aux abonnés CLOUD qui ont pris l’option Cockpit.')));
  app.get('/api/cockpit/variantes', requireUser, member, (req, res) => {
    const pending = all("SELECT id, recipe, status, created_at FROM cockpit_generations WHERE user_id = ? AND via = 'variante' AND status IN ('demandee', 'en cours') ORDER BY created_at", req.user.id)
      .map((g) => { const r = json(g.recipe, {}).variant || {}; return { generation: g.id, status: g.status, parent: r.parent, label: KINDS[r.kind]?.label || (r.kind === 'commande' ? ORDER_LABEL : r.kind), platform: PLATFORMS[r.platform]?.label }; });
    res.json({ winners: winnersOf(req.user.id), pending, kinds: Object.fromEntries(Object.entries(KINDS).map(([k, x]) => [k, x.label])), platforms: PLATFORMS, limits: { pending: PENDING_MAX, perParent: PER_PARENT, perRequest: PER_REQUEST } });
  });
  app.get('/api/cockpit/variantes/:id', requireUser, member, (req, res) => {
    const f = familyView(req.user.id, Number(req.params.id) || 0), v = get('SELECT caption FROM cut_videos WHERE id = ?', f.video.id);
    res.json({ ...f, captions: Object.fromEntries(Object.keys(PLATFORMS).map((p) => [p, captionFor(v.caption, p)])) });
  });
  app.post('/api/cockpit/variantes/:id', requireUser, member, (req, res) => {
    rateLimit(`variantes:${req.user.id}`, 40, DAY);
    const r = requestVariants(req.user.id, Number(req.params.id) || 0, req.body?.kinds, String(req.body?.platform || 'tiktok'));
    if (r.queued.length) wake(req.user.id);
    res.status(r.queued.length ? 201 : 200).json(r);
  });
  app.get('/api/cut/commande', requireUser, member, (req, res) => res.json(orderView(req.user.id)));
  app.post('/api/cut/commande', requireUser, member, (req, res) => {
    rateLimit(`commande:${req.user.id}`, 30, DAY);
    const r = requestOrder(req.user.id, Number(req.body?.phraseId) || 0, req.body?.folder);
    wake(req.user.id);
    res.status(201).json(r);
  });
  // Annuler une variante pas encore montée (rien n'a été fabriqué).
  app.delete('/api/cockpit/variantes/demande/:generation', requireUser, member, (req, res) => {
    const g = get("SELECT id FROM cockpit_generations WHERE id = ? AND user_id = ? AND via = 'variante' AND status = 'demandee'", String(req.params.generation), req.user.id);
    if (!g) throw new HttpError(404, 'Demande introuvable ou déjà en montage.');
    run("UPDATE cockpit_generations SET status = 'annulee', updated_at = ? WHERE id = ?", now(), g.id);
    res.json({ ok: true });
  });
}
