// ONIRIQUE BUILDER (page builder) : chacun dessine son plugin dans le navigateur (façade, commandes, chaîne de moteurs
// ONIRIQUE) et l'envoie dans sa propre Centrale. Ouvert aux ONIRIQUE, beta-testeurs et fondateurs, et à qui a le droit au produit onirique-builder
// (l'abonnement Builder : le plugin pris au mois). Ce droit perdu, la page, l'envoi et la Centrale se ferment.
// Une création ne se voit que de son auteur ; « envoyer dans ma Centrale » la fige en une version numérotée.
import { db, get, all, run, now } from './db.js';
import { HttpError, BETA } from './auth.js';
import { entitlement } from './licensing.js';
import { askLocal, NoAI } from './cutagent.js';

db.exec(`
CREATE TABLE IF NOT EXISTS builder_designs (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  data       TEXT NOT NULL,
  version    INTEGER NOT NULL DEFAULT 0,
  pushed     TEXT,
  pushed_at  INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS builder_designs_user ON builder_designs(user_id);
`);

// Le plugin ONIRIQUE BUILDER, qui joue les créations : réservé aux ONIRIQUE (avec beta-testeurs et fondateurs) à sa création. Son prix au mois
// (l'abonnement Builder) se règle dans le panel admin, comme celui des autres plugins.
export const BUILDER_SLUG = 'onirique-builder';
if (!get('SELECT 1 FROM products WHERE slug = ?', BUILDER_SLUG)) {
  run(`INSERT INTO products (slug, name, tagline, description, published, onirique_only, creator, created_at)
       VALUES (?, 'ONIRIQUE BUILDER', 'Le plugin que tu dessines', ?, 1, 1, 'onirique', ?)`, BUILDER_SLUG,
  'Dessine ton plugin sur onirique.store/builder, avec les moteurs des plugins ONIRIQUE, et retrouve-le dans ton DAW.', now());
}

/** Le droit au Builder : ONIRIQUE, beta-testeur, fondateur, ou un droit (licence, abonnement) sur le produit onirique-builder. */
export function builderAccess(user) {
  if (['vip', ...BETA, 'founder'].includes(user.role)) return true;
  const product = get('SELECT id FROM products WHERE slug = ?', BUILDER_SLUG);
  return !!product && !!entitlement(user.id, product.id);
}

export const BUILDER_LIMITS = { designs: 50, controls: 64, modules: 16, bytes: 200_000 };

const clean = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

// Le dessin reste du JSON libre (la page en fixe la forme), mais borné : taille, nombre de commandes et de moteurs.
function design(body) {
  const b = body && typeof body === 'object' ? body : {};
  const name = clean(b.name, 40);
  if (!name) throw new HttpError(400, 'Donne un nom à ton plugin.');
  const data = b.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, 'Création illisible.');
  if (!Array.isArray(data.controls) || data.controls.length > BUILDER_LIMITS.controls) throw new HttpError(400, `${BUILDER_LIMITS.controls} commandes au plus.`);
  if (!Array.isArray(data.modules) || data.modules.length > BUILDER_LIMITS.modules) throw new HttpError(400, `${BUILDER_LIMITS.modules} moteurs au plus.`);
  const text = JSON.stringify(data);
  if (text.length > BUILDER_LIMITS.bytes) throw new HttpError(413, 'Création trop lourde (image de fond trop grande ?).');
  return { name, text };
}

const view = (d, full) => ({
  id: d.id, name: d.name, version: d.version, pushedAt: d.pushed_at, updatedAt: d.updated_at,
  changed: !!d.pushed && d.pushed !== d.data, // modifiée depuis le dernier envoi
  ...(full ? { data: JSON.parse(d.data) } : {}),
});

//==============================================================================
//  IA : on décrit son plugin, l'IA du VPS (gratuite, une question à la fois) répond par une fiche courte (type, forme,
//  couleurs, potards, noms) que la page pose elle-même. Une demande prend une à trois minutes : la page interroge le job.
//==============================================================================
const KNOBS = ['usine', 'orbite', 'epine', 'etoile', 'spectre', 'viseur', 'eclipse', 'constellation', 'ronce', 'nova', 'sceau', 'halo', 'braise',
  'comete', 'cadran', 'iris', 'lune', 'pulsar', 'facette', 'vortex', 'abime'];
const hex = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' };
export const BRIEF_SCHEMA = { type: 'object', required: ['message', 'type', 'c1', 'c2', 'accent', 'ink', 'shape', 'shadow', 'knob'], properties: {
  message: { type: 'string' },
  type: { type: 'string', enum: ['garder', 'sat', 'verb', 'delay', 'voice', 'blank'] },
  name: { type: 'string' }, c1: hex, c2: hex, accent: hex, ink: hex,
  texture: { type: 'string', enum: ['aucune', 'brosse', 'carbone', 'grain'] },
  shape: { type: 'string', enum: ['rect', 'arrondi', 'capsule', 'biseau', 'rack', 'pedale', 'hublot'] },
  shadow: { type: 'string', enum: ['aucune', 'douce', 'forte', 'contour', 'lueur'] },
  knob: { type: 'string', enum: KNOBS }, screws: { type: 'boolean' }, angle: { type: 'number' },
  labels: { type: 'array', items: { type: 'string' } },
} };
const AI_SYSTEM = `Tu dessines la façade d'un plugin audio pour ONIRIQUE BUILDER. Réponds seulement par l'objet JSON demandé.
- message : une phrase en français, tutoiement, qui dit ce que tu as fait.
- type : « garder » pour garder le plugin actuel et changer seulement son allure ; sinon le type de départ : sat (saturation),
  verb (reverb), delay, voice (chaîne voix), blank (vide). Ne change de type que si la demande parle d'un autre effet.
- name : le nom du plugin en MAJUSCULES, court (vide pour garder le nom).
- c1, c2 : les deux couleurs du dégradé de la façade (#rrggbb) ; accent : la couleur des potards et voyants ; ink : la couleur des
  textes, bien lisible sur c1 et c2.
- texture : aucune, brosse (métal), carbone, grain. shape : rect, arrondi, capsule, biseau (coins coupés), rack (façade 19 pouces),
  pedale (pédale d'effet), hublot (rond). shadow : aucune, douce, forte, contour (pour un fond clair), lueur (néon).
- knob : le style des potards, parmi ${KNOBS.join(', ')}.
- screws : des vis aux coins ou non. angle : l'angle du dégradé en degrés.
- labels : les noms des commandes dans l'ordre (2 à 12 lettres chacun), seulement si la demande en parle.`;
const aiJobs = new Map();
const AI_TTL = 30 * 60_000;

export function mountBuilder(app, { requireUser }) {
  const team = (req, res, next) => (builderAccess(req.user) ? next() : next(new HttpError(403, 'Le Builder est réservé aux ONIRIQUE, aux beta-testeurs et aux fondateurs, ou demande l’abonnement Builder.')));
  const mine = (req) => {
    const d = get('SELECT * FROM builder_designs WHERE id = ? AND user_id = ?', Number(req.params.id) || 0, req.user.id);
    if (!d) throw new HttpError(404, 'Création introuvable.');
    return d;
  };
  const guard = [requireUser, team];

  app.get('/api/builder/designs', ...guard, (req, res) => {
    res.set('Cache-Control', 'no-store').json({ designs: all('SELECT * FROM builder_designs WHERE user_id = ? ORDER BY updated_at DESC', req.user.id).map((d) => view(d)) });
  });
  app.get('/api/builder/designs/:id', ...guard, (req, res) => res.set('Cache-Control', 'no-store').json(view(mine(req), true)));

  app.post('/api/builder/designs', ...guard, (req, res) => {
    const { name, text } = design(req.body);
    if (get('SELECT COUNT(*) n FROM builder_designs WHERE user_id = ?', req.user.id).n >= BUILDER_LIMITS.designs) throw new HttpError(400, `${BUILDER_LIMITS.designs} créations au plus : supprime-en une.`);
    const t = now();
    const id = run('INSERT INTO builder_designs (user_id, name, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', req.user.id, name, text, t, t).lastInsertRowid;
    res.status(201).json(view(get('SELECT * FROM builder_designs WHERE id = ?', id)));
  });

  app.put('/api/builder/designs/:id', ...guard, (req, res) => {
    const d = mine(req);
    const { name, text } = design(req.body);
    run('UPDATE builder_designs SET name = ?, data = ?, updated_at = ? WHERE id = ?', name, text, now(), d.id);
    res.json(view(get('SELECT * FROM builder_designs WHERE id = ?', d.id)));
  });

  app.delete('/api/builder/designs/:id', ...guard, (req, res) => {
    run('DELETE FROM builder_designs WHERE id = ?', mine(req).id);
    res.json({ ok: true });
  });

  // Envoyer dans sa Centrale : la version enregistrée devient celle que la Centrale installe.
  app.post('/api/builder/designs/:id/push', ...guard, (req, res) => {
    const d = mine(req);
    if (d.pushed === d.data) throw new HttpError(400, 'Cette version est déjà dans ta Centrale.');
    run('UPDATE builder_designs SET pushed = data, version = version + 1, pushed_at = ? WHERE id = ?', now(), d.id);
    res.json(view(get('SELECT * FROM builder_designs WHERE id = ?', d.id)));
  });

  app.post('/api/builder/ai', ...guard, (req, res) => {
    const prompt = clean(req.body?.prompt, 400);
    if (!prompt) throw new HttpError(400, 'Décris le plugin que tu veux.');
    for (const [id, j] of aiJobs) if (now() - j.at > AI_TTL) aiJobs.delete(id);
    if ([...aiJobs.values()].some((j) => j.user === req.user.id && j.status === 'wait')) throw new HttpError(429, 'L’IA dessine déjà ta demande précédente.');
    const cur = req.body?.current && typeof req.body.current === 'object' ? req.body.current : {};
    const context = `Plugin actuel : type ${clean(cur.type, 10) || 'inconnu'}, nom « ${clean(cur.name, 40)} », forme ${clean(cur.shape, 10) || 'rect'}, couleurs ${clean(cur.c1, 7)} → ${clean(cur.c2, 7)}, accent ${clean(cur.accent, 7)}.`;
    const id = Math.random().toString(36).slice(2, 10), job = { user: req.user.id, status: 'wait', at: now() };
    aiJobs.set(id, job);
    askLocal(AI_SYSTEM, `${context}\nDemande : ${prompt}`, [], BRIEF_SCHEMA)
      .then((brief) => Object.assign(job, { status: 'done', brief: brief && typeof brief === 'object' ? brief : {} }))
      .catch((error) => Object.assign(job, { status: 'error', error: error instanceof NoAI ? `L’IA du serveur n’est pas disponible (${error.message}).` : `L’IA n’a pas abouti : ${error.message}.` }));
    res.status(202).json({ id });
  });
  app.get('/api/builder/ai/:id', ...guard, (req, res) => {
    const job = aiJobs.get(req.params.id);
    if (!job || job.user !== req.user.id) throw new HttpError(404, 'Demande introuvable.');
    res.set('Cache-Control', 'no-store').json({ status: job.status, brief: job.brief, error: job.error });
  });

  // Ce que la Centrale de ce compte installe : les versions envoyées, et seulement les siennes.
  app.get('/api/builder/centrale', ...guard, (req, res) => {
    res.set('Cache-Control', 'no-store').json({
      plugins: all('SELECT id, name, version, pushed, pushed_at FROM builder_designs WHERE user_id = ? AND pushed IS NOT NULL ORDER BY name', req.user.id)
        .map((d) => ({ id: d.id, name: d.name, version: d.version, pushedAt: d.pushed_at, data: JSON.parse(d.pushed) })),
    });
  });
}
