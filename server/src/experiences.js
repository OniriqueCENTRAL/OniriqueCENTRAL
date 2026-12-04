// LES EXPÉRIENCES DU COCKPIT : la boucle qui relie ce que l'IA ou les chiffres suggèrent à ce que l'atelier monte vraiment.
//   1. Une idée (un essai de la relecture IA, ou une piste des recettes d'un morceau) devient une expérience proposée, pour UN morceau en campagne.
//   2. L'artiste l'accepte ou la refuse. Rien ne s'applique sans son accord.
//   3. Acceptée, elle règle UN seul choix de montage (un gène) sur une vidéo sur trois de ce morceau ; les deux autres suivent sa recette (exploitation).
//   4. Chaque vidéo de l'essai porte l'expérience dans sa génération (recette) : elle se retrouve après publication, même quand la vidéo a quitté le cloud.
//   5. Les vidéos de l'essai sont comparées aux autres vidéos de l'atelier du même morceau, sur la même période (qualité : vues, enregistrements,
//      partages). Le résultat dit le nombre de vidéos et sa fiabilité ; il ne parle jamais de certitude sur 2 vidéos.
//   6. Après 6 vidéos de l'essai mesurées (ou 30 jours), l'expérience se termine seule et rejoint l'historique du morceau. L'apprentissage du
//      morceau (morceaux.js) voit alors ces vidéos comme les autres. L'artiste peut l'arrêter à tout moment (retour à la recette, rien n'est effacé).
import { db, get, all, run, now } from './db.js';
import { HttpError, can, rateLimit } from './auth.js';
import { GENES, lessonsFor } from './apprentissage.js';
import { contextOf, songAnalysis, geneLabel, MIN_RECIPE } from './morceaux.js';
import { activeSongs, json } from './selection.js';

const DAY = 86_400_000;
export const EVERY = 3; // une vidéo sur trois au plus sert l'essai
export const ENOUGH = 6; // vidéos de l'essai mesurées pour conclure
export const MAX_DAYS = 30;
const REST_DAYS = 60; // une idée refusée ou finie ne revient pas avant

db.exec(`CREATE TABLE IF NOT EXISTS cockpit_experiments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  song       TEXT NOT NULL,
  gene       TEXT NOT NULL,
  value      TEXT NOT NULL,
  source     TEXT NOT NULL,          -- 'ia' (relecture), 'piste' (recettes du morceau)
  why        TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL,          -- proposee, acceptee, refusee, terminee, arretee
  result     TEXT,                   -- le dernier bilan, gardé à la fin
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  ended_at   INTEGER
)`);
db.exec('CREATE INDEX IF NOT EXISTS cockpit_experiments_user ON cockpit_experiments (user_id, song, status)');

export const STATUS = { proposee: 'Proposée', acceptee: 'En cours', refusee: 'Refusée', terminee: 'Terminée', arretee: 'Arrêtée' };
const med = (xs) => { const s = xs.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const round = (x, k = 2) => (x == null ? null : Math.round(x * 10 ** k) / 10 ** k);

/** Les nouvelles idées d'expérience pour chaque morceau en campagne (deux en attente au plus par morceau). Rend le nombre ajouté. */
export function propose(userId, tz, at = now()) {
  const active = [...activeSongs(userId, at)];
  if (!active.length) return 0;
  const ia = (lessonsFor(userId)?.tests || []).filter((t) => GENES[t.gene]?.options.includes(t.value));
  let added = 0;
  for (const song of active) {
    const open = all("SELECT gene, value, status, COALESCE(ended_at, decided_at, created_at) AS at FROM cockpit_experiments WHERE user_id = ? AND song = ?", userId, song);
    const blocked = (gene, value) => open.some((e) => e.gene === gene && e.value === value && (['proposee', 'acceptee'].includes(e.status) || at - e.at < REST_DAYS * DAY));
    let room = 2 - open.filter((e) => e.status === 'proposee').length;
    if (room <= 0) continue;
    const a = songAnalysis(userId, song, tz, at);
    if (!a) continue;
    const ideas = [];
    // Les pistes du morceau : un écart vu sur au moins 3 vidéos, pas encore sûr. L'essai dit si ça tient.
    for (const l of a.recipes.leads) if (GENES[l.gene]?.options.includes(String(l.value)) && l.change.startsWith('+'))
      ideas.push({ gene: l.gene, value: String(l.value), source: 'piste', why: `Piste sur « ${a.title} » : ${l.text.toLowerCase()} (${l.change} sur ${l.n} vidéos). Une corrélation : l’essai dira si elle tient.` });
    // Les idées de la relecture IA (pour tout le compte), essayées ici sur un morceau à la fois.
    for (const t of ia) ideas.push({ gene: t.gene, value: t.value, source: 'ia', why: `Idée de l’IA, à vérifier sur « ${a.title} » : ${t.why || geneLabel(t.gene, t.value)}` });
    for (const i of ideas) {
      if (room <= 0) break;
      if (blocked(i.gene, i.value)) continue;
      // Déjà la recette gagnante du morceau : rien à apprendre.
      if (a.recipes.reproduce.some((r) => r.gene === i.gene && String(r.value) === i.value)) continue;
      run('INSERT INTO cockpit_experiments (user_id, song, gene, value, source, why, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', userId, song, i.gene, i.value, i.source, i.why.slice(0, 400), 'proposee', at);
      open.push({ gene: i.gene, value: i.value, status: 'proposee', at });
      room--; added++;
    }
  }
  return added;
}

/** L'expérience en cours d'un morceau, s'il y en a une. */
export const runningOf = (userId, song) => get("SELECT * FROM cockpit_experiments WHERE user_id = ? AND song = ? AND status = 'acceptee' ORDER BY decided_at DESC LIMIT 1", userId, song) || null;
/** Pour l'atelier : l'expérience que doit porter la prochaine vidéo de ce morceau, ou null (une vidéo sur trois au plus, la première tout de suite). */
export function forGeneration(userId, song) {
  const e = runningOf(userId, song);
  if (!e) return null;
  const since = all("SELECT recipe FROM cockpit_generations WHERE user_id = ? AND song = ? AND created_at >= ? AND status != 'echec'", userId, song, e.decided_at);
  const tagged = since.filter((g) => json(g.recipe, {})?.experiment?.id === e.id).length;
  return tagged * EVERY <= since.length ? { id: e.id, gene: e.gene, value: e.value, text: geneLabel(e.gene, e.value) } : null;
}

/** Le bilan d'une expérience : les vidéos de l'essai contre les autres vidéos de l'atelier du même morceau, publiées sur la même période. */
export function resultOf(x, e, at = now()) {
  const gens = all('SELECT id, video_id, recipe FROM cockpit_generations WHERE user_id = ? AND song = ? AND created_at >= ?', e.user_id, e.song, e.decided_at || e.created_at);
  const inTest = new Set(), inOthers = new Set();
  for (const g of gens) (json(g.recipe, {})?.experiment?.id === e.id ? inTest : inOthers).add(g.id);
  const videoGen = new Map(gens.filter((g) => g.video_id).map((g) => [g.video_id, g.id]));
  const genOf = (p) => p.generation_id || videoGen.get(p.cut_video_id) || null;
  const mine = x.tiktok.filter((p) => p.key === e.song && p.proven);
  const measured = (set) => mine.filter((p) => set.has(genOf(p)) && x.quality.has(p.id)).map((p) => x.quality.get(p.id).q);
  const published = (set) => mine.filter((p) => set.has(genOf(p))).length;
  const test = measured(inTest), others = measured(inOthers), mt = med(test), mo = med(others);
  const base = { made: inTest.size, published: published(inTest), measured: test.length, control: others.length, quality: round(mt), controlQuality: round(mo), at };
  if (test.length < MIN_RECIPE) return { ...base, verdict: 'attente', text: `En attente : ${test.length} vidéo${test.length > 1 ? 's' : ''} de l’essai mesurée${test.length > 1 ? 's' : ''} sur ${MIN_RECIPE} au moins (48 h après publication).` };
  if (others.length < MIN_RECIPE) return { ...base, verdict: 'sans-comparaison', text: `Pas encore assez d’autres vidéos de ce morceau sur la même période pour comparer (${others.length}).` };
  const diff = mt / mo - 1, sure = test.length >= 5 && others.length >= 5 && Math.abs(diff) >= .15;
  const pct = (diff >= 0 ? '+' : '−') + Math.round(Math.abs(diff) * 100) + ' %';
  const verdict = Math.abs(diff) < .08 ? 'egal' : diff > 0 ? 'mieux' : 'moins';
  const text = verdict === 'egal' ? `Pas de différence nette (${pct}) entre ${test.length} vidéos de l’essai et ${others.length} autres.`
    : `${pct} de qualité pour l’essai (${test.length} vidéos) par rapport aux autres vidéos du morceau (${others.length}) : ${sure ? 'un écart net' : 'une tendance à confirmer, pas une certitude'}.`;
  return { ...base, verdict, sure, change: pct, text };
}

/** Termine les expériences qui ont assez de vidéos mesurées, ou qui durent depuis trop longtemps. */
export function settle(userId, tz, at = now()) {
  const list = all("SELECT * FROM cockpit_experiments WHERE user_id = ? AND status = 'acceptee'", userId);
  if (!list.length) return 0;
  const x = contextOf(userId, tz, at);
  let ended = 0;
  for (const e of list) {
    const r = resultOf(x, e, at);
    if (r.measured >= ENOUGH || at - e.decided_at > MAX_DAYS * DAY) {
      run("UPDATE cockpit_experiments SET status = 'terminee', result = ?, ended_at = ? WHERE id = ?", JSON.stringify(r), at, e.id);
      ended++;
    }
  }
  return ended;
}

const view = (e, r) => ({ id: e.id, song: e.song, gene: e.gene, value: e.value, text: geneLabel(e.gene, e.value), what: GENES[e.gene]?.label || e.gene,
  source: e.source, sourceText: e.source === 'ia' ? 'Idée de l’IA' : 'Piste des chiffres', why: e.why, status: e.status, statusText: STATUS[e.status],
  createdAt: e.created_at, decidedAt: e.decided_at, endedAt: e.ended_at, result: r });
/** Toutes les expériences d'un membre (ou d'un morceau), avec leur bilan à jour. */
export function experimentsOf(userId, tz, song = null, at = now()) {
  const rows = all(`SELECT * FROM cockpit_experiments WHERE user_id = ? ${song ? 'AND song = ?' : ''} ORDER BY (status = 'acceptee') DESC, (status = 'proposee') DESC, COALESCE(ended_at, decided_at, created_at) DESC LIMIT 80`, userId, ...(song ? [song] : []));
  if (!rows.length) return [];
  const x = rows.some((e) => e.status === 'acceptee') ? contextOf(userId, tz, at) : null;
  return rows.map((e) => view(e, e.status === 'acceptee' ? resultOf(x, e, at) : json(e.result, null)));
}

export function mountExperiences(app, { requireUser, wake = () => {} }) {
  const member = (req, _res, next) => (can(req.user, 'cockpit') ? next() : next(new HttpError(403, 'Le Cockpit est réservé aux membres ONIRIQUE et aux abonnés CLOUD qui ont pris l’option Cockpit.')));
  const own = (req) => { const e = get('SELECT * FROM cockpit_experiments WHERE id = ? AND user_id = ?', Number(req.params.id) || 0, req.user.id); if (!e) throw new HttpError(404, 'Expérience introuvable.'); return e; };
  app.get('/api/cockpit/experiences', requireUser, member, (req, res) => {
    const song = req.query.song ? String(req.query.song) : null;
    propose(req.user.id, req.query.tz);
    settle(req.user.id, req.query.tz);
    res.json({ experiments: experimentsOf(req.user.id, req.query.tz, song), rules: { every: EVERY, enough: ENOUGH, maxDays: MAX_DAYS } });
  });
  // Accepter : la prochaine vidéo de ce morceau porte l'essai. Une seule expérience à la fois par morceau, pour savoir ce qui a joué.
  app.post('/api/cockpit/experiences/:id/accept', requireUser, member, (req, res) => {
    rateLimit(`experiences:${req.user.id}`, 100, DAY);
    const e = own(req);
    if (e.status !== 'proposee') throw new HttpError(409, 'Cette expérience n’est plus en attente.');
    if (!activeSongs(req.user.id).has(e.song)) throw new HttpError(400, 'Ce morceau n’est plus en campagne : remets-le en campagne d’abord.');
    if (runningOf(req.user.id, e.song)) throw new HttpError(409, 'Une expérience tourne déjà pour ce morceau : arrête-la d’abord. Un seul réglage testé à la fois.');
    run("UPDATE cockpit_experiments SET status = 'acceptee', decided_at = ? WHERE id = ?", now(), e.id);
    wake(req.user.id);
    res.json({ ok: true });
  });
  app.post('/api/cockpit/experiences/:id/refuse', requireUser, member, (req, res) => {
    const e = own(req);
    if (e.status !== 'proposee') throw new HttpError(409, 'Cette expérience n’est plus en attente.');
    run("UPDATE cockpit_experiments SET status = 'refusee', decided_at = ? WHERE id = ?", now(), e.id);
    res.json({ ok: true });
  });
  // Arrêter : retour à la recette du morceau. Les vidéos déjà faites restent, leur bilan est gardé.
  app.post('/api/cockpit/experiences/:id/stop', requireUser, member, (req, res) => {
    const e = own(req);
    if (e.status !== 'acceptee') throw new HttpError(409, 'Cette expérience ne tourne pas.');
    const r = resultOf(contextOf(req.user.id, req.query.tz, now()), e);
    run("UPDATE cockpit_experiments SET status = 'arretee', result = ?, ended_at = ? WHERE id = ?", JSON.stringify(r), now(), e.id);
    res.json({ ok: true });
  });
}
