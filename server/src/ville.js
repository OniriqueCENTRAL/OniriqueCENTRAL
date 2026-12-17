// SIMCICOUILLE, la ville du serveur Discord (jeu Godot, dépôt mtheo54/SIMCICOUILLE) : une seule ville partagée,
// gardée ici. Un quartier par membre Discord. La commande /ville du bot demande un code à usage unique (appel local,
// depuis le VPS seulement) ; le jeu l'échange contre un jeton qui ne permet de modifier que le quartier de ce membre.
// Tout le monde peut regarder la ville.
import crypto from 'node:crypto';
import { db, get, all, run, now } from './db.js';
import { HttpError, rateLimit } from './auth.js';

db.exec(`
CREATE TABLE IF NOT EXISTS ville_membres (
  discord_id TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  avatar     TEXT,
  role       TEXT,
  color      TEXT,
  rank       INTEGER NOT NULL DEFAULT 9,
  slot_x     INTEGER NOT NULL,
  slot_z     INTEGER NOT NULL,
  layout     TEXT NOT NULL DEFAULT '[]',
  token_hash TEXT,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ville_codes (
  code       TEXT PRIMARY KEY,
  discord_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
`);

const GRID = 3;                 // comme game.gd : cases de -3 à 3, le centre (Grande Place) exclu
const CODE_MS = 10 * 60_000;
const LAYOUT_MAX = 150_000;     // octets de JSON pour un quartier
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const clean = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// Le bot tourne sur le VPS et appelle l'API directement ; ce qui passe par nginx porte toujours X-Forwarded-For.
const LOCAL = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const isLocal = (req) => LOCAL.includes(req.socket.remoteAddress) && !req.headers['x-forwarded-for'];

// Même ordre que _assign_slots dans game.gd : les cases les plus proches du centre d'abord.
const SLOTS = [];
for (let x = -GRID; x <= GRID; x++) for (let z = -GRID; z <= GRID; z++) if (x || z) SLOTS.push([x, z]);
const score = ([x, z]) => Math.max(Math.abs(x), Math.abs(z)) * 10 + Math.hypot(x, z) + (z > 0 ? 0.1 : 0);
SLOTS.sort((a, b) => score(a) - score(b));
const taken = () => new Set(all('SELECT slot_x, slot_z FROM ville_membres').map((r) => `${r.slot_x},${r.slot_z}`));

function memberOf(req) {
  const token = clean(req.headers['x-ville-jeton'], 100);
  const m = token && get('SELECT * FROM ville_membres WHERE token_hash = ?', sha(token));
  if (!m) throw new HttpError(401, 'Connecte-toi avec le code donné par /ville sur Discord.');
  return m;
}
const lastUpdate = () => get('SELECT MAX(updated_at) AS t FROM ville_membres').t || 0;

export function mountVille(app) {
  // La ville entière. ?depuis=<updated> : rien de plus si rien n'a changé (le jeu la relit régulièrement).
  app.get('/api/ville', (req, res) => {
    const updated = lastUpdate();
    res.set('Cache-Control', 'no-store');
    if (Number(req.query.depuis) === updated) return res.json({ updated });
    const rows = all('SELECT * FROM ville_membres ORDER BY rank, name');
    res.json({
      updated,
      members: rows.map((m) => ({ id: m.discord_id, name: m.name, avatar: m.avatar, role: m.role, color: m.color, rank: m.rank })),
      slots: Object.fromEntries(rows.map((m) => [m.discord_id, [m.slot_x, m.slot_z]])),
      layouts: Object.fromEntries(rows.map((m) => [m.discord_id, JSON.parse(m.layout)])),
    });
  });

  // Appelé par le bot (/ville) : inscrit ou met à jour le membre, lui donne une case, rend un code à usage unique.
  app.post('/api/ville/code', (req, res) => {
    if (!isLocal(req)) throw new HttpError(403, 'Réservé au bot Discord.');
    const id = clean(req.body?.id, 30);
    if (!/^\d{5,25}$/.test(id)) throw new HttpError(400, 'Identifiant Discord invalide.');
    const profile = [clean(req.body.name, 40) || 'Membre', clean(req.body.avatar, 300) || null, clean(req.body.role, 40) || null,
      /^#[0-9a-f]{6}$/i.test(req.body.color) ? req.body.color : null, Number.isInteger(req.body.rank) ? req.body.rank : 9];
    if (get('SELECT 1 FROM ville_membres WHERE discord_id = ?', id)) {
      run('UPDATE ville_membres SET name = ?, avatar = ?, role = ?, color = ?, rank = ?, updated_at = ? WHERE discord_id = ?', ...profile, now(), id);
    } else {
      const used = taken();
      const slot = SLOTS.find((s) => !used.has(s.join(',')));
      if (!slot) throw new HttpError(409, 'La ville est pleine : plus aucun quartier libre.');
      run('INSERT INTO ville_membres (discord_id, name, avatar, role, color, rank, slot_x, slot_z, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, ...profile, ...slot, now());
    }
    run('DELETE FROM ville_codes WHERE expires_at < ? OR discord_id = ?', now(), id);
    const code = Array.from(crypto.randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join('');
    run('INSERT INTO ville_codes (code, discord_id, expires_at) VALUES (?, ?, ?)', code, id, now() + CODE_MS);
    const m = get('SELECT slot_x, slot_z FROM ville_membres WHERE discord_id = ?', id);
    res.json({ code, slot: [m.slot_x, m.slot_z] });
  });

  // Le jeu échange le code contre un jeton (un seul jeton par membre : se reconnecter déconnecte l'ancien PC).
  app.post('/api/ville/connexion', (req, res) => {
    rateLimit(`ville:${req.ip}`, 10);
    const code = clean(req.body?.code, 12).toUpperCase();
    const row = code && get('SELECT * FROM ville_codes WHERE code = ? AND expires_at >= ?', code, now());
    if (!row) throw new HttpError(400, 'Code inconnu ou expiré : redemande-le avec /ville sur Discord.');
    run('DELETE FROM ville_codes WHERE code = ?', code);
    const token = crypto.randomBytes(32).toString('base64url');
    run('UPDATE ville_membres SET token_hash = ? WHERE discord_id = ?', sha(token), row.discord_id);
    res.json({ jeton: token, id: row.discord_id });
  });

  // Son quartier : la liste des placements, au format de game.gd (layouts[id]).
  app.put('/api/ville/quartier', (req, res) => {
    const m = memberOf(req);
    const layout = req.body?.layout;
    if (!Array.isArray(layout)) throw new HttpError(400, 'Quartier invalide.');
    const json = JSON.stringify(layout);
    if (json.length > LAYOUT_MAX) throw new HttpError(413, 'Quartier trop chargé.');
    run('UPDATE ville_membres SET layout = ?, updated_at = ? WHERE discord_id = ?', json, now(), m.discord_id);
    res.json({ ok: true, updated: lastUpdate() });
  });

  // Déménager son quartier sur une case libre.
  app.put('/api/ville/emplacement', (req, res) => {
    const m = memberOf(req);
    const [x, z] = Array.isArray(req.body?.slot) ? req.body.slot : [];
    if (!SLOTS.some((s) => s[0] === x && s[1] === z)) throw new HttpError(400, 'Emplacement invalide.');
    if (taken().has(`${x},${z}`) && !(m.slot_x === x && m.slot_z === z)) throw new HttpError(409, 'Cet emplacement est déjà pris.');
    run('UPDATE ville_membres SET slot_x = ?, slot_z = ?, updated_at = ? WHERE discord_id = ?', x, z, now(), m.discord_id);
    res.json({ ok: true, updated: lastUpdate() });
  });
}
