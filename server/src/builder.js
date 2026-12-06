// ONIRIQUE BUILDER (page builder) : chacun dessine son plugin dans le navigateur (façade, commandes, chaîne de moteurs
// ONIRIQUE) et l'envoie dans sa propre Centrale. Ouvert aux ONIRIQUE, beta-testeurs et fondateurs, et à qui a le droit au produit onirique-builder
// (l'abonnement Builder : le plugin pris au mois). Ce droit perdu, la page, l'envoi et la Centrale se ferment.
// Une création ne se voit que de son auteur ; « envoyer dans ma Centrale » la fige en une version numérotée.
import { db, get, all, run, now } from './db.js';
import { HttpError, BETA } from './auth.js';
import { entitlement } from './licensing.js';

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

  // Ce que la Centrale de ce compte installe : les versions envoyées, et seulement les siennes.
  app.get('/api/builder/centrale', ...guard, (req, res) => {
    res.set('Cache-Control', 'no-store').json({
      plugins: all('SELECT id, name, version, pushed, pushed_at FROM builder_designs WHERE user_id = ? AND pushed IS NOT NULL ORDER BY name', req.user.id)
        .map((d) => ({ id: d.id, name: d.name, version: d.version, pushedAt: d.pushed_at, data: JSON.parse(d.pushed) })),
    });
  });
}
