// LE LABORATOIRE IA DU COCKPIT : la boucle qui relie ce que l'IA ou les chiffres suggèrent à ce que l'atelier monte vraiment.
//   1. Une idée (un essai de la relecture IA, une piste des recettes d'un morceau, une accroche usée, ou une hypothèse de l'artiste) devient une
//      expérience, pour UN morceau en campagne : hypothèse, réglage testé, valeur de référence (la recette du morceau), nouvelle valeur, vidéos prévues.
//   2. Selon le mode choisi par l'artiste : « manuel » (l'IA recommande, l'atelier n'applique rien), « assisté » (l'artiste accepte, l'atelier
//      applique) ou « automatique » (le Cockpit lance lui-même une expérience proposée par morceau, dans le plafond fixé par l'artiste).
//   3. Acceptée, elle règle UN seul choix (montage, format, accroche ou passage du morceau) sur une vidéo sur trois de ce morceau ; les autres suivent
//      sa recette (exploitation). L'atelier (pilote.js) ne la note sur la vidéo que si le réglage a vraiment été appliqué.
//   4. Le bilan compare les vidéos de l'essai aux autres vidéos de l'atelier du même morceau, sur la même période ; il dit le nombre de vidéos et sa
//      fiabilité, jamais une causalité.
//   5. Après les vidéos prévues (6 par défaut) mesurées, ou 30 jours, l'expérience se termine seule : « terminée » si l'écart est net, « à
//      approfondir » sinon. L'historique est relu avant toute nouvelle proposition (et par la relecture IA) : un essai conclu ne revient pas.
import { db, get, all, run, now } from './db.js';
import { HttpError, can, rateLimit } from './auth.js';
import { GENES, lessonsFor } from './apprentissage.js';
import { contextOf, songAnalysis, MIN_RECIPE } from './morceaux.js';
import { activeSongs, json } from './selection.js';
import { MOUNTED } from './pilotregles.js';

const DAY = 86_400_000;
export const EVERY = 3; // une vidéo sur trois au plus sert l'essai
export const ENOUGH = 6; // vidéos de l'essai mesurées pour conclure
export const MAX_DAYS = 30;
const REST_DAYS = 60; // une idée refusée ou à approfondir ne revient pas avant
export const MODES = { manuel: 'Manuel : l’IA recommande, tu décides et tu montes toi-même', assiste: 'Assisté : tu valides, l’atelier applique', auto: 'Automatique : le Cockpit lance les essais dans ton plafond' };
export const CAP = { min: 0, max: 30, default: 6 }; // vidéos d'essai par 7 jours

/** Ce qu'une expérience peut régler : les gènes de montage, et trois choix que l'atelier fait hors des gènes. */
export const PARAMS = { ...GENES,
  format: { label: 'Format', options: MOUNTED },
  accroche: { label: 'Accroche', options: ['nouvelle'], names: { nouvelle: 'une phrase jamais publiée' } },
  passage: { label: 'Passage du morceau', options: ['debut', 'milieu', 'fin'], names: { debut: 'le début du morceau', milieu: 'le milieu du morceau', fin: 'la fin du morceau' } } };
export const paramLabel = (gene, value) => `${PARAMS[gene]?.label || gene} : ${PARAMS[gene]?.names?.[value] || value}`;
const valid = (gene, value) => !!PARAMS[gene]?.options.includes(String(value));

db.exec(`CREATE TABLE IF NOT EXISTS cockpit_experiments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  song       TEXT NOT NULL,
  gene       TEXT NOT NULL,
  value      TEXT NOT NULL,
  source     TEXT NOT NULL,          -- 'ia' (relecture), 'piste' (recettes du morceau), 'regle' (accroche usée), 'artiste'
  why        TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL,          -- proposee, acceptee, refusee, terminee, arretee
  result     TEXT,                   -- le dernier bilan, gardé à la fin
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  ended_at   INTEGER
)`);
db.exec('CREATE INDEX IF NOT EXISTS cockpit_experiments_user ON cockpit_experiments (user_id, song, status)');
const cols = (table) => all(`PRAGMA table_info(${table})`).map((c) => c.name);
for (const [c, type] of [['planned', 'INTEGER'], ['baseline', 'TEXT'], ['auto', 'INTEGER NOT NULL DEFAULT 0']]) if (!cols('cockpit_experiments').includes(c)) db.exec(`ALTER TABLE cockpit_experiments ADD COLUMN ${c} ${type}`);
/** Les réglages du laboratoire vivent avec ceux du Cockpit (table créée par cockpitauto.js, parfois chargée après). */
function ensureSettings() {
  const have = cols('cockpit_settings');
  if (!have.length) return false;
  if (!have.includes('lab_mode')) db.exec("ALTER TABLE cockpit_settings ADD COLUMN lab_mode TEXT NOT NULL DEFAULT 'assiste'");
  if (!have.includes('lab_cap')) db.exec(`ALTER TABLE cockpit_settings ADD COLUMN lab_cap INTEGER NOT NULL DEFAULT ${CAP.default}`);
  return true;
}
ensureSettings();
export function labOf(userId, at = now()) {
  const s = ensureSettings() ? get('SELECT lab_mode, lab_cap FROM cockpit_settings WHERE user_id = ?', userId) : null;
  const used = all("SELECT recipe FROM cockpit_generations WHERE user_id = ? AND created_at >= ? AND status != 'echec'", userId, at - 7 * DAY).filter((g) => json(g.recipe, {})?.experiment?.id).length;
  const mode = MODES[s?.lab_mode] ? s.lab_mode : 'assiste', cap = s?.lab_cap ?? CAP.default;
  return { mode, modeText: MODES[mode], cap, used, left: Math.max(0, cap - used) };
}

export const STATUS = { proposee: 'À tester', acceptee: 'En cours', refusee: 'Refusée', terminee: 'Terminée', arretee: 'Arrêtée' };
export const CATEGORIES = { 'a-tester': 'À tester', 'en-cours': 'En cours', terminee: 'Terminées', 'a-approfondir': 'À approfondir', ecartee: 'Écartées' };
const categoryOf = (e, r) => (e.status === 'proposee' ? 'a-tester' : e.status === 'acceptee' ? 'en-cours' : e.status === 'refusee' ? 'ecartee' : r?.sure ? 'terminee' : 'a-approfondir');
const med = (xs) => { const s = xs.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const round = (x, k = 2) => (x == null ? null : Math.round(x * 10 ** k) / 10 ** k);

/** La valeur que suit aujourd'hui la recette du morceau pour ce réglage (la référence de l'essai), si elle est connue. */
const baselineOf = (a, gene) => { const r = a?.recipes.reproduce.find((x) => x.gene === gene); return r ? String(r.value) : null; };
/** L'historique : ce qui a déjà été essayé, et ce qui est conclu (un écart net) ne revient jamais. */
export function testedOf(userId) {
  return all("SELECT song, gene, value, status, result FROM cockpit_experiments WHERE user_id = ? AND status IN ('terminee', 'arretee', 'refusee') ORDER BY COALESCE(ended_at, decided_at) DESC LIMIT 30", userId)
    .map((e) => ({ choix: e.gene + '=' + e.value, morceau: e.song, statut: STATUS[e.status], resultat: json(e.result, null)?.text || '' }));
}

/** Les nouvelles idées d'expérience pour chaque morceau en campagne (deux en attente au plus par morceau). En mode automatique, la meilleure est
 *  lancée tout de suite s'il n'en tourne aucune. Rend le nombre ajouté. */
export function propose(userId, tz, at = now()) {
  const active = [...activeSongs(userId, at)];
  if (!active.length) return 0;
  const lab = labOf(userId, at);
  const ia = (lessonsFor(userId)?.tests || []).filter((t) => valid(t.gene, t.value));
  let added = 0;
  for (const song of active) {
    const open = all("SELECT gene, value, status, result, COALESCE(ended_at, decided_at, created_at) AS at FROM cockpit_experiments WHERE user_id = ? AND song = ?", userId, song);
    const blocked = (gene, value) => open.some((e) => e.gene === gene && e.value === value && (['proposee', 'acceptee'].includes(e.status) || (e.status === 'terminee' && json(e.result, {})?.sure) || at - e.at < REST_DAYS * DAY));
    let room = 2 - open.filter((e) => e.status === 'proposee').length;
    const a = room > 0 && songAnalysis(userId, song, tz, at);
    if (!a) continue;
    const ideas = [];
    // Les pistes du morceau : un écart vu sur au moins 3 vidéos, pas encore sûr. L'essai dit si ça tient.
    for (const l of a.recipes.leads) if (valid(l.gene, l.value) && l.change.startsWith('+'))
      ideas.push({ gene: l.gene, value: String(l.value), source: 'piste', why: `Hypothèse : sur « ${a.title} », ${l.text.toLowerCase()} fait mieux (${l.change} sur ${l.n} vidéos). Une corrélation : l’essai dira si elle tient.` });
    // L'accroche s'use : les 8 dernières vidéos du morceau tournent sur 3 phrases au plus (assez de vidéos pour le voir).
    const last = all("SELECT phrase_id FROM cockpit_generations WHERE user_id = ? AND song = ? AND status != 'echec' AND phrase_id IS NOT NULL ORDER BY created_at DESC LIMIT 8", userId, song);
    if (last.length >= 6 && new Set(last.map((g) => g.phrase_id)).size <= 3)
      ideas.push({ gene: 'accroche', value: 'nouvelle', source: 'regle', why: `Hypothèse : les ${last.length} dernières vidéos de « ${a.title} » reprennent ${new Set(last.map((g) => g.phrase_id)).size} phrases seulement ; une phrase jamais publiée pourrait relancer l’attention.` });
    // Les idées de la relecture IA (pour tout le compte), essayées ici sur un morceau à la fois.
    for (const t of ia) ideas.push({ gene: t.gene, value: t.value, source: 'ia', why: `Idée de l’IA, à vérifier sur « ${a.title} » : ${t.why || paramLabel(t.gene, t.value)}` });
    for (const i of ideas) {
      if (room <= 0) break;
      if (blocked(i.gene, i.value)) continue;
      // Déjà la recette gagnante du morceau : rien à apprendre.
      if (baselineOf(a, i.gene) === i.value) continue;
      run('INSERT INTO cockpit_experiments (user_id, song, gene, value, source, why, status, baseline, planned, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        userId, song, i.gene, i.value, i.source, i.why.slice(0, 400), 'proposee', baselineOf(a, i.gene), ENOUGH, at);
      open.push({ gene: i.gene, value: i.value, status: 'proposee', at });
      room--; added++;
    }
  }
  if (lab.mode === 'auto' && lab.left > 0) for (const song of active) {
    if (runningOf(userId, song)) continue;
    const e = get("SELECT id FROM cockpit_experiments WHERE user_id = ? AND song = ? AND status = 'proposee' ORDER BY (source = 'piste') DESC, created_at LIMIT 1", userId, song);
    if (e) run("UPDATE cockpit_experiments SET status = 'acceptee', decided_at = ?, auto = 1 WHERE id = ?", at, e.id);
  }
  return added;
}

/** L'expérience en cours d'un morceau, s'il y en a une. */
export const runningOf = (userId, song) => get("SELECT * FROM cockpit_experiments WHERE user_id = ? AND song = ? AND status = 'acceptee' ORDER BY decided_at DESC LIMIT 1", userId, song) || null;
/** Pour l'atelier : l'expérience que doit porter la prochaine vidéo de ce morceau, ou null (mode manuel, plafond atteint, ou pas son tour : une vidéo
 *  sur trois au plus, la première tout de suite). L'atelier ne la note sur la vidéo que s'il a vraiment pu l'appliquer. */
export function forGeneration(userId, song, at = now()) {
  const e = runningOf(userId, song);
  if (!e) return null;
  const lab = labOf(userId, at);
  if (lab.mode === 'manuel' || lab.left <= 0) return null;
  const since = all("SELECT recipe FROM cockpit_generations WHERE user_id = ? AND song = ? AND created_at >= ? AND status != 'echec' AND via != 'variante'", userId, song, e.decided_at);
  const tagged = since.filter((g) => json(g.recipe, {})?.experiment?.id === e.id).length;
  return tagged * EVERY <= since.length ? { id: e.id, gene: e.gene, value: e.value, text: paramLabel(e.gene, e.value) } : null;
}

/** Le bilan d'une expérience : les vidéos de l'essai contre les autres vidéos de l'atelier du même morceau, publiées sur la même période. */
export function resultOf(x, e, at = now()) {
  const gens = all("SELECT id, video_id, recipe FROM cockpit_generations WHERE user_id = ? AND song = ? AND created_at >= ? AND via != 'variante'", e.user_id, e.song, e.decided_at || e.created_at);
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
    : `${pct} de qualité pour l’essai (${test.length} vidéos) par rapport aux autres vidéos du morceau (${others.length}) : ${sure ? 'un écart net sur cette période, pas une preuve de cause (jour, heure et sujet n’étaient pas contrôlés)' : 'une tendance à confirmer, pas une certitude'}.`;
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
    if (r.measured >= (e.planned || ENOUGH) || at - e.decided_at > MAX_DAYS * DAY) {
      run("UPDATE cockpit_experiments SET status = 'terminee', result = ?, ended_at = ? WHERE id = ?", JSON.stringify(r), at, e.id);
      ended++;
    }
  }
  return ended;
}

const SOURCES = { ia: 'Idée de l’IA', piste: 'Piste des chiffres', regle: 'Accroche usée', artiste: 'Ton hypothèse', conseil: 'Conseil du morceau' };
const view = (e, r) => ({ id: e.id, song: e.song, gene: e.gene, value: e.value, text: paramLabel(e.gene, e.value), what: PARAMS[e.gene]?.label || e.gene,
  baseline: e.baseline ? paramLabel(e.gene, e.baseline) : 'la recette du morceau', planned: e.planned || ENOUGH, metrics: 'qualité (vues rapportées à tes médianes, enregistrements, partages, commentaires)',
  source: e.source, sourceText: SOURCES[e.source] || e.source, why: e.why, status: e.status, statusText: STATUS[e.status], category: categoryOf(e, r), auto: !!e.auto,
  createdAt: e.created_at, decidedAt: e.decided_at, endedAt: e.ended_at, result: r });
/** Toutes les expériences d'un membre (ou d'un morceau), avec leur bilan à jour. */
export function experimentsOf(userId, tz, song = null, at = now()) {
  const rows = all(`SELECT * FROM cockpit_experiments WHERE user_id = ? ${song ? 'AND song = ?' : ''} ORDER BY (status = 'acceptee') DESC, (status = 'proposee') DESC, COALESCE(ended_at, decided_at, created_at) DESC LIMIT 120`, userId, ...(song ? [song] : []));
  if (!rows.length) return [];
  const x = rows.some((e) => e.status === 'acceptee') ? contextOf(userId, tz, at) : null;
  return rows.map((e) => view(e, e.status === 'acceptee' ? resultOf(x, e, at) : json(e.result, null)));
}

export function mountExperiences(app, { requireUser, wake = () => {} }) {
  const member = (req, _res, next) => (can(req.user, 'cockpit') ? next() : next(new HttpError(403, 'Le Cockpit est réservé aux membres ONIRIQUE et aux abonnés CLOUD qui ont pris l’option Cockpit.')));
  const own = (req) => { const e = get('SELECT * FROM cockpit_experiments WHERE id = ? AND user_id = ?', Number(req.params.id) || 0, req.user.id); if (!e) throw new HttpError(404, 'Expérience introuvable.'); return e; };
  const startable = (userId, song) => {
    if (labOf(userId).mode === 'manuel') throw new HttpError(409, 'Mode manuel : l’atelier n’applique aucun essai. Passe en mode assisté pour qu’il le monte.');
    if (!activeSongs(userId).has(song)) throw new HttpError(400, 'Ce morceau n’est plus en campagne : remets-le en campagne d’abord.');
    if (runningOf(userId, song)) throw new HttpError(409, 'Une expérience tourne déjà pour ce morceau : arrête-la d’abord. Un seul réglage testé à la fois.');
  };
  app.get('/api/cockpit/experiences', requireUser, member, (req, res) => {
    const song = req.query.song ? String(req.query.song) : null;
    ensureSettings();
    propose(req.user.id, req.query.tz);
    settle(req.user.id, req.query.tz);
    res.json({ experiments: experimentsOf(req.user.id, req.query.tz, song), lab: labOf(req.user.id), modes: MODES, categories: CATEGORIES,
      params: Object.fromEntries(Object.entries(PARAMS).map(([k, p]) => [k, { label: p.label, options: p.options.map((v) => ({ value: v, text: p.names?.[v] || v })) }])),
      rules: { every: EVERY, enough: ENOUGH, maxDays: MAX_DAYS } });
  });
  // Le mode et le plafond (vidéos d'essai sur 7 jours, pour tout le compte) : la charge du serveur reste bornée.
  app.put('/api/cockpit/labo', requireUser, member, (req, res) => {
    const mode = String(req.body?.mode || ''), cap = Number(req.body?.cap);
    if (!MODES[mode]) throw new HttpError(400, 'Mode inconnu.');
    if (!Number.isInteger(cap) || cap < CAP.min || cap > CAP.max) throw new HttpError(400, `Plafond : de ${CAP.min} à ${CAP.max} vidéos d’essai par semaine.`);
    ensureSettings();
    run('INSERT INTO cockpit_settings (user_id) VALUES (?) ON CONFLICT (user_id) DO NOTHING', req.user.id);
    run('UPDATE cockpit_settings SET lab_mode = ?, lab_cap = ? WHERE user_id = ?', mode, cap, req.user.id);
    res.json(labOf(req.user.id));
  });
  // L'hypothèse de l'artiste : un morceau en campagne, un réglage, une valeur. Lancée tout de suite (sauf en mode manuel, où elle reste à tester).
  app.post('/api/cockpit/experiences', requireUser, member, (req, res) => {
    rateLimit(`experiences:${req.user.id}`, 100, DAY);
    const song = String(req.body?.song || ''), gene = String(req.body?.gene || ''), value = String(req.body?.value ?? '');
    const why = String(req.body?.why || '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 400), planned = Math.max(3, Math.min(20, Number(req.body?.planned) || ENOUGH));
    if (!valid(gene, value)) throw new HttpError(400, 'Réglage ou valeur inconnus.');
    if (!activeSongs(req.user.id).has(song)) throw new HttpError(400, 'Choisis un morceau en campagne.');
    const lab = labOf(req.user.id), go = lab.mode !== 'manuel' && !runningOf(req.user.id, song), at = now();
    const a = songAnalysis(req.user.id, song, req.query.tz, at);
    const id = Number(run('INSERT INTO cockpit_experiments (user_id, song, gene, value, source, why, status, baseline, planned, created_at, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      req.user.id, song, gene, value, 'artiste', why || 'Hypothèse de l’artiste.', go ? 'acceptee' : 'proposee', baselineOf(a, gene), planned, at, go ? at : null).lastInsertRowid);
    if (go) wake(req.user.id);
    res.status(201).json({ id, status: go ? 'acceptee' : 'proposee' });
  });
  // Accepter : la prochaine vidéo de ce morceau porte l'essai. Une seule expérience à la fois par morceau, pour savoir ce qui a joué.
  app.post('/api/cockpit/experiences/:id/accept', requireUser, member, (req, res) => {
    rateLimit(`experiences:${req.user.id}`, 100, DAY);
    const e = own(req);
    if (e.status !== 'proposee') throw new HttpError(409, 'Cette expérience n’est plus en attente.');
    startable(req.user.id, e.song);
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
