// LES CONSEILS D'UN MORCEAU, APPLICABLES : tirés des seules vidéos de ce morceau (les recettes de morceaux.js), chacun avec son raisonnement, ses
// chiffres, le nombre de vidéos comparées, sa fiabilité et le réglage de CUT qu'il touche. « Appliquer à mes prochaines vidéos » crée une règle
// pour ce morceau seulement (1, 3, 5 générations ou jusqu'à désactivation) ; l'atelier (pilote.js) la lit à chaque montage et règle vraiment les
// gènes, le format, l'accroche ou le passage transmis au rendu. Chaque génération qui la porte est notée : le bilan compare ces vidéos aux autres
// vidéos du même morceau sur la même période, sans jamais conclure sur trop peu de vidéos. Un conseil peut aussi partir au laboratoire (expérience).

import { db, get, all, run, now } from './db.js';
import { HttpError, can, rateLimit } from './auth.js';
import { GENES } from './apprentissage.js';
import { songAnalysis, MIN_RECIPE } from './morceaux.js';
import { songsOf } from './cockpitsongs.js';
import { activeSongs, json } from './selection.js';
import { MOUNTED } from './pilotregles.js';
import { PARAMS } from './experiences.js';

const DAY = 86_400_000;
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_song_rules (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  song        TEXT NOT NULL,
  param       TEXT NOT NULL,
  op          TEXT NOT NULL DEFAULT 'privilegier',
  value       TEXT NOT NULL,
  advice      TEXT NOT NULL DEFAULT '',
  text        TEXT NOT NULL DEFAULT '',
  basis       TEXT NOT NULL DEFAULT '',
  scope       TEXT NOT NULL,
  remaining   INTEGER,
  used        INTEGER NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'active',
  created_at  INTEGER NOT NULL,
  ended_at    INTEGER,
  end_reason  TEXT NOT NULL DEFAULT ''
)`);
// Une règle posée par le bilan de la semaine (bilan.js) : sa source, le bilan d'origine et la valeur qu'elle remplace.
for (const [c, t] of [['source', "TEXT NOT NULL DEFAULT 'conseil'"], ['review_id', 'INTEGER'], ['old_value', 'TEXT']]) if (!all('PRAGMA table_info(cockpit_song_rules)').some((x) => x.name === c)) db.exec(`ALTER TABLE cockpit_song_rules ADD COLUMN ${c} ${t}`);
db.exec('CREATE INDEX IF NOT EXISTS cockpit_song_rules_user ON cockpit_song_rules (user_id, song, status)');
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_song_rule_uses (
  rule_id       INTEGER NOT NULL REFERENCES cockpit_song_rules(id) ON DELETE CASCADE,
  generation_id TEXT NOT NULL,
  at            INTEGER NOT NULL,
  PRIMARY KEY (rule_id, generation_id)
)`);
// Les conseils déjà montrés, pour l'historique (proposés, acceptés, écartés).
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_song_advice_log (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  song    TEXT NOT NULL,
  advice  TEXT NOT NULL,
  text    TEXT NOT NULL,
  first_at INTEGER NOT NULL,
  last_at  INTEGER NOT NULL,
  PRIMARY KEY (user_id, song, advice)
)`);

export const SCOPES = { 1: 'la prochaine génération', 3: 'les 3 prochaines générations', 5: 'les 5 prochaines générations', toujours: 'toutes les prochaines, jusqu’à désactivation' };
const EXTRAIT = { début: 'debut', milieu: 'milieu', fin: 'fin' };
/** Les réglages qu'un conseil peut toucher dans l'atelier ; l'horaire, le jour, le compte et les hashtags se règlent à la publication. */
export const PARAM_LABELS = { ...Object.fromEntries(Object.entries(GENES).map(([k, g]) => [k, g.label])), format: 'Format', accroche: 'Type d’accroche', passage: 'Passage du morceau' };
export const valueName = (param, v) => GENES[param]?.names?.[v] || PARAMS[param]?.names?.[v] || v;
/** Un fait des recettes (gène, valeur) → le réglage de l'atelier qu'il commande, ou null s'il ne se règle pas au montage. */
export function paramOf(f) {
  if (GENES[f.gene]) return { param: f.gene, value: String(f.value) };
  if (f.gene === 'format') return MOUNTED.includes(f.value) ? { param: 'format', value: f.value } : null;
  if (f.gene === 'extrait') return EXTRAIT[f.value] ? { param: 'passage', value: EXTRAIT[f.value] } : f.value === 'refrain' ? { param: 'accroche', value: 'phrase du refrain' } : null;
  if (f.gene === 'accroche' && f.value !== 'autre phrase') return { param: 'accroche', value: f.value };
  return null;
}
const ADVICE = {
  privilegier: (t, f) => `Les vidéos de ce morceau avec ${t} font ${f.change} par rapport à ses autres vidéos. Je recommande de privilégier ce choix sur les prochaines générations.`,
  eviter: (t, f) => `Avec ${t}, les vidéos de ce morceau font ${f.change} par rapport aux autres. Je recommande de l’abandonner sur les prochaines générations.`,
  piste: (t, f) => `Piste à vérifier : avec ${t}, ${f.change} sur ${f.n} vidéos. C’est une corrélation, pas encore une recette : testons-la davantage.`,
};

/** Les conseils d'un morceau, calculés sur ses seules vidéos vérifiées. */
export function adviceOf(userId, key, tz, at = now()) {
  const a = songAnalysis(userId, key, tz, at);
  if (!a) throw new HttpError(404, 'Ce morceau n’est pas dans ta discographie.');
  const r = a.recipes, out = [];
  const add = (f, kind) => {
    const target = paramOf(f), t = f.text.replace(/^[^:]+ : /, '').toLowerCase(), label = target ? PARAM_LABELS[target.param] : null;
    const op = kind === 'eviter' ? 'eviter' : 'privilegier';
    out.push({ id: `${kind}:${f.gene}:${f.value}`, kind, op, text: ADVICE[kind](`${f.text.split(' : ')[0].toLowerCase()} « ${t} »`, f),
      reasoning: kind === 'piste' ? 'L’écart existe mais reste dans le bruit habituel des vidéos de ce morceau.' : 'Comparaison de la qualité (vues rapportées à tes médianes, enregistrements, partages, commentaires) entre ses vidéos avec et sans ce choix.',
      stats: `${f.change} · ${f.n} vidéo${f.n > 1 ? 's' : ''} avec ce choix sur ${r.videos} vidéos du morceau`, n: f.n, compared: r.videos, level: f.level, confidence: f.confidence,
      param: target?.param || null, value: target?.value || null, paramText: label ? `${label} : ${valueName(target.param, target.value)}` : 'se règle à la publication, pas dans CUT',
      applicable: !!target && kind !== 'piste', testable: kind !== 'eviter' && !!target && !!(PARAMS[target.param]?.options.includes(target.value)) });
  };
  for (const f of r.reproduce) add(f, 'privilegier');
  for (const f of r.drop) add(f, 'eviter');
  for (const f of r.leads) add(f, 'piste');
  for (const x of out) run(`INSERT INTO cockpit_song_advice_log (user_id, song, advice, text, first_at, last_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, song, advice) DO UPDATE SET text = excluded.text, last_at = excluded.last_at`, userId, key, x.id, x.text, at, at);
  return { song: key, title: a.title, videos: r.videos, min: MIN_RECIPE, advice: out, summary: a.summary,
    enough: r.videos >= MIN_RECIPE * 2, note: r.videos < MIN_RECIPE * 2 ? `Seulement ${r.videos} vidéo${r.videos > 1 ? 's' : ''} vérifiée${r.videos > 1 ? 's' : ''} de ce morceau : aucune conclusion sûre pour l’instant.` : '' };
}

/** Lance (ou propose, en laboratoire manuel) une expérience sur un réglage d'un morceau : une vidéo sur trois la porte. */
export function startExperiment(userId, key, param, value, why, source) {
  if (get("SELECT 1 FROM cockpit_experiments WHERE user_id = ? AND song = ? AND status = 'acceptee'", userId, key)) throw new HttpError(409, 'Une expérience tourne déjà pour ce morceau : un seul réglage testé à la fois.');
  const at = now(), go = get('SELECT lab_mode FROM cockpit_settings WHERE user_id = ?', userId)?.lab_mode !== 'manuel';
  const id = Number(run('INSERT INTO cockpit_experiments (user_id, song, gene, value, source, why, status, baseline, planned, created_at, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    userId, key, param, value, source, why, go ? 'acceptee' : 'proposee', null, 6, at, go ? at : null).lastInsertRowid);
  return { id, status: go ? 'acceptee' : 'proposee' };
}
/** Les règles actives d'un morceau, la plus récente d'abord (une seule par réglage). */
export const rulesFor = (userId, song) => all("SELECT * FROM cockpit_song_rules WHERE user_id = ? AND song = ? AND status = 'active' ORDER BY id DESC", userId, song);
/** Applique les règles d'un morceau aux choix d'un montage. genes est modifié sur place ; rend { format, accroche, passage, applied }.
 *  « éviter » choisit la valeur suivante de la liste ; accroche et passage sont rendus pour que l'atelier change de phrase. */
export function applyRules(rules, { genes, format }) {
  const applied = [], out = { format, accroche: null, passage: null };
  for (const r of rules) {
    if (GENES[r.param]) {
      const opts = GENES[r.param].options, before = genes[r.param];
      genes[r.param] = r.op === 'eviter' ? (before === r.value || before == null ? opts.find((v) => v !== r.value) : before) : r.value;
      applied.push(r);
    } else if (r.param === 'format') {
      out.format = r.op === 'eviter' ? (format === r.value ? MOUNTED.find((m) => m !== r.value && m !== MOUNTED[0]) || MOUNTED.find((m) => m !== r.value) : format) : r.value;
      applied.push(r);
    } else if (r.param === 'accroche' || r.param === 'passage') { out[r.param] = r; applied.push(r); }
  }
  return { ...out, applied };
}
/** Après le montage : ne compte que les règles réellement respectées par la vidéo finale ; une règle à durée limitée s'use. */
export function noteRuleUses(rules, { genes, format, phraseOk }, generation, at = now()) {
  const kept = [];
  for (const r of rules) {
    const ok = GENES[r.param] ? genes[r.param] != null && (r.op === 'eviter' ? genes[r.param] !== r.value : genes[r.param] === r.value)
      : r.param === 'format' ? (r.op === 'eviter' ? format !== r.value : format === r.value) : !!phraseOk?.[r.param];
    if (!ok) continue;
    run('INSERT OR IGNORE INTO cockpit_song_rule_uses (rule_id, generation_id, at) VALUES (?, ?, ?)', r.id, generation, at);
    const left = r.remaining == null ? null : r.remaining - 1;
    run(`UPDATE cockpit_song_rules SET used = used + 1, remaining = ?, status = CASE WHEN ? IS NOT NULL AND ? <= 0 THEN 'terminee' ELSE status END,
      ended_at = CASE WHEN ? IS NOT NULL AND ? <= 0 THEN ? ELSE ended_at END, end_reason = CASE WHEN ? IS NOT NULL AND ? <= 0 THEN 'générations prévues faites' ELSE end_reason END WHERE id = ?`,
    left, left, left, left, left, at, left, left, r.id);
    kept.push({ id: r.id, param: r.param, op: r.op, value: r.value, label: `${PARAM_LABELS[r.param] || r.param} : ${r.op === 'eviter' ? 'éviter ' : ''}${valueName(r.param, r.value)}` });
  }
  return kept;
}
/** Une phrase qui respecte une règle d'accroche (type) : la même si elle va, sinon la mieux notée du morceau. */
export function hookFits(rule, ph, hookType) { const same = hookType(ph) === rule.value; return rule.op === 'eviter' ? !same : same; }

const med = (xs) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** Le bilan d'une règle : ses vidéos publiées (48 h au moins) contre les autres vidéos du morceau depuis sa création. */
export function ruleResult(userId, r, at = now()) {
  const gens = new Set(all('SELECT generation_id FROM cockpit_song_rule_uses WHERE rule_id = ?', r.id).map((u) => u.generation_id));
  const posts = all(`SELECT p.views, v.generation_id FROM cockpit_posts p JOIN cut_videos v ON v.id = p.cut_video_id AND v.user_id = p.user_id
    WHERE p.user_id = ? AND p.network = 'tiktok' AND p.views IS NOT NULL AND p.posted_at >= ? AND p.posted_at <= ? AND v.song = ?`, userId, r.created_at, at - 2 * DAY, r.song);
  const withRule = posts.filter((p) => gens.has(p.generation_id)).map((p) => p.views), others = posts.filter((p) => !gens.has(p.generation_id)).map((p) => p.views);
  const a = med(withRule), b = med(others);
  if (withRule.length < MIN_RECIPE) return { n: withRule.length, others: others.length, text: `En attente : ${withRule.length} vidéo${withRule.length > 1 ? 's' : ''} publiée${withRule.length > 1 ? 's' : ''} et mesurée${withRule.length > 1 ? 's' : ''} avec ce conseil (${MIN_RECIPE} au moins).` };
  if (others.length < MIN_RECIPE) return { n: withRule.length, others: others.length, medianWith: a, text: `Médiane ${Math.round(a)} vues sur ${withRule.length} vidéos avec ce conseil ; pas assez d’autres vidéos du morceau sur la même période pour comparer.` };
  const sure = withRule.length >= 5 && others.length >= 5 && b > 0 && Math.abs(a / b - 1) >= .15;
  return { n: withRule.length, others: others.length, medianWith: a, medianOthers: b, sure, verdict: !sure ? 'proche' : a > b ? 'mieux' : 'moins',
    text: `Médiane ${Math.round(a)} vues avec ce conseil (${withRule.length} vidéos) contre ${Math.round(b)} sans (${others.length}). ${sure ? (a > b ? 'Écart net en faveur du conseil' : 'Écart net en sa défaveur') : 'Écart pas assez net pour conclure'} : ce qui va avec les vues, pas ce qui les cause.` };
}
const ruleView = (userId, r, at) => ({ id: r.id, param: r.param, paramText: `${PARAM_LABELS[r.param] || r.param} : ${r.op === 'eviter' ? 'éviter ' : ''}${valueName(r.param, r.value)}`, op: r.op, value: r.value,
  text: r.text, basis: r.basis, scope: r.scope, scopeText: SCOPES[r.scope], remaining: r.remaining, used: r.used, status: r.status, createdAt: r.created_at, endedAt: r.ended_at, endReason: r.end_reason, source: r.source || 'conseil', reviewId: r.review_id ?? null, oldValue: r.old_value ?? null,
  generations: all('SELECT generation_id FROM cockpit_song_rule_uses WHERE rule_id = ? ORDER BY at DESC LIMIT 20', r.id).map((u) => u.generation_id), result: ruleResult(userId, r, at) });
export const rulesHistory = (userId, song, at = now()) => all('SELECT * FROM cockpit_song_rules WHERE user_id = ? AND song = ? ORDER BY id DESC LIMIT 60', userId, song).map((r) => ruleView(userId, r, at));

export function mountConseilsMorceau(app, { requireUser, wake = () => {} }) {
  const member = (req, _res, next) => (can(req.user, 'cockpit') ? next() : next(new HttpError(403, 'Le Cockpit est réservé aux membres ONIRIQUE et aux abonnés CLOUD qui ont pris l’option Cockpit.')));
  const songOf = (req) => { const key = String(req.params.key); if (!songsOf(req.user.id).has(key)) throw new HttpError(404, 'Ce morceau n’est pas dans ta discographie.'); return key; };
  app.get('/api/cockpit/morceaux/:key/conseils', requireUser, member, (req, res) => {
    const key = songOf(req), d = adviceOf(req.user.id, key, req.query.tz);
    const active = new Map(rulesFor(req.user.id, key).map((r) => [r.advice, r]));
    res.json({ ...d, advice: d.advice.map((x) => ({ ...x, active: active.has(x.id) ? active.get(x.id).id : null })), rules: rulesHistory(req.user.id, key), scopes: SCOPES,
      log: all('SELECT advice, text, first_at, last_at FROM cockpit_song_advice_log WHERE user_id = ? AND song = ? ORDER BY last_at DESC LIMIT 40', req.user.id, key),
      inCampaign: activeSongs(req.user.id).has(key) });
  });
  // Appliquer un ou plusieurs conseils compatibles (un seul par réglage). Un conseil sur un réglage déjà réglé remplace l'ancien (gardé dans l'historique).
  app.post('/api/cockpit/morceaux/:key/conseils/appliquer', requireUser, member, (req, res) => {
    rateLimit(`conseils:${req.user.id}`, 120, DAY);
    const key = songOf(req), ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(String))].slice(0, 12), scope = String(req.body?.scope || '');
    if (!SCOPES[scope]) throw new HttpError(400, 'Choisis : 1, 3, 5 ou toutes les prochaines générations.');
    if (!ids.length) throw new HttpError(400, 'Coche au moins un conseil.');
    const d = adviceOf(req.user.id, key, req.query.tz), chosen = ids.map((id) => d.advice.find((x) => x.id === id));
    if (chosen.some((x) => !x)) throw new HttpError(409, 'Un conseil a changé depuis l’affichage : recharge la fiche.');
    if (chosen.some((x) => !x.applicable)) throw new HttpError(400, 'Un des conseils ne se règle pas dans CUT (piste à vérifier, horaire ou jour de publication).');
    const params = chosen.map((x) => x.param);
    if (new Set(params).size !== params.length) throw new HttpError(400, 'Deux conseils touchent le même réglage : garde-en un seul.');
    const at = now(), made = [];
    db.exec('BEGIN');
    try {
      for (const x of chosen) {
        for (const old of all("SELECT id FROM cockpit_song_rules WHERE user_id = ? AND song = ? AND param = ? AND status = 'active'", req.user.id, key, x.param))
          run("UPDATE cockpit_song_rules SET status = 'remplacee', ended_at = ?, end_reason = 'remplacée par un autre conseil' WHERE id = ?", at, old.id);
        made.push(Number(run('INSERT INTO cockpit_song_rules (user_id, song, param, op, value, advice, text, basis, scope, remaining, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          req.user.id, key, x.param, x.op, x.value, x.id, x.text, x.stats, scope, scope === 'toujours' ? null : Number(scope), at).lastInsertRowid));
      }
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    wake(req.user.id);
    res.status(201).json({ rules: made, inCampaign: activeSongs(req.user.id).has(key),
      note: activeSongs(req.user.id).has(key) ? 'L’atelier applique ces réglages dès la prochaine vidéo de ce morceau.' : 'Ce morceau n’est ni en campagne ni en rotation : les réglages s’appliqueront quand il le sera.' });
  });
  // Désactiver : la recette du morceau reprend la main (retour aux réglages d'avant), rien n'est effacé.
  app.post('/api/cockpit/morceaux/:key/regles/:id/desactiver', requireUser, member, (req, res) => {
    const key = songOf(req), r = get("SELECT * FROM cockpit_song_rules WHERE id = ? AND user_id = ? AND song = ?", Number(req.params.id) || 0, req.user.id, key);
    if (!r) throw new HttpError(404, 'Règle introuvable.');
    if (r.status === 'active') run("UPDATE cockpit_song_rules SET status = 'desactivee', ended_at = ?, end_reason = 'désactivée par toi' WHERE id = ?", now(), r.id);
    res.json({ ok: true });
  });
  // Suivre un conseil comme une expérience du laboratoire : une vidéo sur trois le porte, le bilan dit s'il a aidé.
  app.post('/api/cockpit/morceaux/:key/conseils/experience', requireUser, member, (req, res) => {
    const key = songOf(req), x = adviceOf(req.user.id, key, req.query.tz).advice.find((a) => a.id === String(req.body?.id || ''));
    if (!x || !x.testable) throw new HttpError(400, 'Ce conseil ne peut pas devenir une expérience (réglage non testable).');
    if (!activeSongs(req.user.id).has(key)) throw new HttpError(400, 'Mets ce morceau en campagne ou en rotation pour l’essayer.');
    const e = startExperiment(req.user.id, key, x.param, x.value, `Conseil du morceau : ${x.text} (${x.stats})`, 'conseil');
    if (e.status === 'acceptee') wake(req.user.id);
    res.status(201).json(e);
  });
}
