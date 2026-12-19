// ONIROPOLIS (ex-SIMCICOUILLE), la ville du serveur Discord (jeu Godot, dépôt mtheo54/SIMCICOUILLE) : une seule ville partagée,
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
-- Salons vocaux à soi achetés dans le jeu par leur propriétaire : le bot ne les supprime plus quand ils se vident.
CREATE TABLE IF NOT EXISTS ville_salons_gardes (
  channel_id TEXT PRIMARY KEY,
  discord_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
-- Journal du jeu : erreurs de script et plantages envoyés par les joueurs, regroupés par message et par version.
CREATE TABLE IF NOT EXISTS ville_journal (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  version    TEXT NOT NULL,
  kind       TEXT NOT NULL,
  message    TEXT NOT NULL,
  detail     TEXT,
  system     TEXT,
  discord_id TEXT,
  count      INTEGER NOT NULL DEFAULT 1,
  first_at   INTEGER NOT NULL,
  last_at    INTEGER NOT NULL,
  UNIQUE (version, kind, message)
);
-- Parcelles voisines achetées dans le jeu pour agrandir son quartier : chacune est un quartier de plus, numéroté (n).
CREATE TABLE IF NOT EXISTS ville_parcelles (
  slot_x     INTEGER NOT NULL,
  slot_z     INTEGER NOT NULL,
  discord_id TEXT NOT NULL,
  n          INTEGER NOT NULL,
  layout     TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (slot_x, slot_z),
  UNIQUE (discord_id, n)
);
CREATE TABLE IF NOT EXISTS ville_codes (
  code       TEXT PRIMARY KEY,
  discord_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
`);
if (!get(`SELECT 1 FROM pragma_table_info('ville_membres') WHERE name = 'look'`)) db.exec('ALTER TABLE ville_membres ADD COLUMN look TEXT');

const GRID = 3;                 // comme game.gd : cases de -3 à 3, le centre (Grande Place) exclu
const PARCELLES_MAX = 3;        // par membre, comme LAND_MAX dans eco.gd
const RESERVE = 8;              // cases toujours gardées pour les nouveaux membres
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
const taken = () => new Set(all('SELECT slot_x, slot_z FROM ville_membres UNION ALL SELECT slot_x, slot_z FROM ville_parcelles').map((r) => `${r.slot_x},${r.slot_z}`));

function memberOf(req) {
  const token = clean(req.headers['x-ville-jeton'], 100);
  const m = token && get('SELECT * FROM ville_membres WHERE token_hash = ?', sha(token));
  if (!m) throw new HttpError(401, 'Connecte-toi avec le code donné par /ville sur Discord.');
  return m;
}
// L'apparence de l'avatar (scripts/player/human.gd du jeu) : seules ces valeurs sont gardées.
const COLOR = /^#[0-9a-f]{6}$/i;
const LOOK = {
  sex: ['m', 'f'], hair: ['', 'hair_long', 'hair_buns', 'hair_buzzedfemale', 'hair_simpleparted', 'hair_buzzed'],
  top: ['tshirt', 'debardeur', 'sweat', 'chemise', 'veste'], bottom: ['jean', 'jogging', 'short', 'jupe'],
  style: ['', 'affaires', 'costard', 'decontracte', 'capuche', 'punk', 'rock', 'citadine', 'robe'],
};
function cleanLook(look) {
  if (!look || typeof look !== 'object' || Array.isArray(look)) throw new HttpError(400, 'Apparence invalide.');
  const out = {};
  for (const [k, choices] of Object.entries(LOOK)) if (choices.includes(look[k])) out[k] = look[k];
  for (const k of ['skin', 'hair_col', 'top_col', 'bottom_col', 'shoe_col']) if (COLOR.test(look[k])) out[k] = look[k].toLowerCase();
  if (typeof look.beard === 'boolean') out.beard = look.beard;
  // personnage MakeHuman du jeu (0.1.15) : son identifiant, la liste vit dans le jeu (Human.PERSOS)
  if (typeof look.perso === 'string' && /^[a-z][a-z0-9_]{0,39}$/.test(look.perso)) out.perso = look.perso;
  return out;
}

// --- En direct : le bot envoie qui est dans quel salon vocal ; le jeu le reçoit par un flux (text/event-stream).
// Rien n'est gardé en base : au redémarrage, le bot renvoie tout (snapshot).
const presence = new Map(); // id Discord → { id, name, avatar, channel }
const channels = new Map(); // id du salon vocal → { id, name, owner, position }
const streams = new Set();
// Dans le salon à soi de quelqu'un, on reste dans son quartier : seul le propriétaire laisse sortir (salon → membres libres).
// Quitter le salon remet à zéro.
const libres = new Map();
// Où se promène chaque joueur connecté (le jeu l'envoie quelques fois par seconde) : les autres le voient bouger.
const positions = new Map(); // id Discord → { id, p: [x, y, z], r, t }
const POS_TTL = 30_000;
// Qui a le jeu ouvert (flux en direct ouvert avec son jeton) : un salon à soi ne retient les gens dans le quartier de
// son propriétaire que pendant que celui-ci joue. id Discord → nombre de flux ouverts (plusieurs fenêtres possibles).
const ingame = new Map();
// Rien n'est gardé en base : après un redémarrage de l'API, on redemande tout au bot (réponse « snapshot: true »).
let snapshotSeen = false;
const MAX_STREAMS = 300;
const SNOWFLAKE = /^\d{5,25}$/;
const write = (res, type, data) => { if (!res.writableEnded && !res.destroyed) res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`); };
const broadcast = (type, data) => { for (const res of streams) write(res, type, data); };
const snapshot = () => ({ channels: [...channels.values()], presence: [...presence.values()],
  libres: Object.fromEntries([...libres].map(([c, set]) => [c, [...set]])),
  positions: [...positions.values()].filter((x) => Date.now() - x.t < POS_TTL).map(({ id, p, r }) => ({ id, p, r })),
  enjeu: [...ingame.keys()] });
// Le propriétaire d'un salon vocal à soi reçoit un quartier dans la ville, même sans avoir fait /ville : c'est là que
// ceux de son vocal restent. who : sa fiche (nom, avatar) s'il est dans le vocal.
function ensureOwner(ch, who) {
  if (!ch?.owner || get('SELECT 1 FROM ville_membres WHERE discord_id = ?', ch.owner)) return;
  const used = taken();
  const slot = SLOTS.find((s) => !used.has(s.join(',')));
  if (!slot) return;
  const name = (who?.id === ch.owner && who.name) || ch.name.replace(/^[^\p{L}\p{N}]+/u, '').trim() || 'Membre';
  run('INSERT INTO ville_membres (discord_id, name, avatar, slot_x, slot_z, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    ch.owner, name.slice(0, 40), who?.id === ch.owner ? who.avatar : null, ...slot, now());
}
// Après un snapshot ou un départ : on ne garde libres que ceux qui sont encore dans le salon.
const pruneLibres = () => { for (const [c, set] of libres) { for (const id of set) if (presence.get(id)?.channel !== c) set.delete(id); if (!set.size) libres.delete(c); } };
const channelOf = (c) => (c && SNOWFLAKE.test(c.id) ? { id: c.id, name: clean(c.name, 100) || 'Salon',
  owner: SNOWFLAKE.test(c.owner) ? c.owner : null, position: Number.isInteger(c.position) ? c.position : 0 } : null);
const personOf = (m) => ({ id: clean(m?.id, 30), name: clean(m?.name, 40) || 'Membre', avatar: clean(m?.avatar, 300) || null });

const lastUpdate = () => get('SELECT MAX(t) AS t FROM (SELECT MAX(updated_at) AS t FROM ville_membres UNION ALL SELECT MAX(updated_at) FROM ville_parcelles)').t || 0;
const parcellesOf = (id) => all('SELECT slot_x, slot_z, n FROM ville_parcelles WHERE discord_id = ? ORDER BY n', id);

export function mountVille(app) {
  // La ville entière. ?depuis=<updated> : rien de plus si rien n'a changé (le jeu la relit régulièrement).
  app.get('/api/ville', (req, res) => {
    const updated = lastUpdate();
    res.set('Cache-Control', 'no-store');
    if (Number(req.query.depuis) === updated) return res.json({ updated });
    const rows = all('SELECT * FROM ville_membres ORDER BY rank, name');
    res.json({
      updated,
      members: rows.map((m) => ({ id: m.discord_id, name: m.name, avatar: m.avatar, role: m.role, color: m.color, rank: m.rank, look: m.look ? JSON.parse(m.look) : null })),
      slots: Object.fromEntries(rows.map((m) => [m.discord_id, [m.slot_x, m.slot_z]])),
      layouts: Object.fromEntries(rows.map((m) => [m.discord_id, JSON.parse(m.layout)])),
      parcelles: all('SELECT * FROM ville_parcelles ORDER BY discord_id, n').map((p) => ({ id: p.discord_id, n: p.n, slot: [p.slot_x, p.slot_z], layout: JSON.parse(p.layout) })),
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

  // Son quartier, ou l'une de ses parcelles (parcelle: n) : la liste des placements, au format de game.gd (layouts[id]).
  app.put('/api/ville/quartier', (req, res) => {
    const m = memberOf(req);
    const layout = req.body?.layout;
    if (!Array.isArray(layout)) throw new HttpError(400, 'Quartier invalide.');
    const json = JSON.stringify(layout);
    if (json.length > LAYOUT_MAX) throw new HttpError(413, 'Quartier trop chargé.');
    const n = req.body.parcelle;
    if (n === undefined) run('UPDATE ville_membres SET layout = ?, updated_at = ? WHERE discord_id = ?', json, now(), m.discord_id);
    else if (!Number.isInteger(n) || !run('UPDATE ville_parcelles SET layout = ?, updated_at = ? WHERE discord_id = ? AND n = ?', json, now(), m.discord_id, n).changes) {
      throw new HttpError(404, 'Cette parcelle n’est pas à toi.');
    }
    res.json({ ok: true, updated: lastUpdate() });
  });

  // Acheter une parcelle libre qui touche son terrain (par un côté). Le prix se paie dans le jeu, où vit l'économie.
  app.post('/api/ville/parcelle', (req, res) => {
    const m = memberOf(req);
    const [x, z] = Array.isArray(req.body?.slot) ? req.body.slot : [];
    if (!SLOTS.some((s) => s[0] === x && s[1] === z)) throw new HttpError(400, 'Emplacement invalide.');
    const mine = parcellesOf(m.discord_id), used = taken();
    if (mine.length >= PARCELLES_MAX) throw new HttpError(409, 'Tu as déjà toutes les parcelles possibles.');
    if (used.has(`${x},${z}`)) throw new HttpError(409, 'Cette parcelle est déjà prise.');
    if (![m, ...mine].some((s) => Math.abs(s.slot_x - x) + Math.abs(s.slot_z - z) === 1)) throw new HttpError(409, 'Cette parcelle ne touche pas ton terrain.');
    if (SLOTS.length - used.size <= RESERVE) throw new HttpError(409, 'Les dernières cases sont gardées pour les nouveaux habitants.');
    const n = (mine.at(-1)?.n || 0) + 1;
    run('INSERT INTO ville_parcelles (slot_x, slot_z, discord_id, n, layout, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      x, z, m.discord_id, n, JSON.stringify([{ t: 'achat', le: Math.floor(now() / 1000) }]), now());
    res.json({ ok: true, n, updated: lastUpdate() });
  });

  // Déménager son quartier sur une case libre.
  app.put('/api/ville/emplacement', (req, res) => {
    const m = memberOf(req);
    const [x, z] = Array.isArray(req.body?.slot) ? req.body.slot : [];
    if (!SLOTS.some((s) => s[0] === x && s[1] === z)) throw new HttpError(400, 'Emplacement invalide.');
    if (parcellesOf(m.discord_id).length) throw new HttpError(409, 'Avec des parcelles autour, ton quartier ne déménage plus.');
    if (taken().has(`${x},${z}`) && !(m.slot_x === x && m.slot_z === z)) throw new HttpError(409, 'Cet emplacement est déjà pris.');
    run('UPDATE ville_membres SET slot_x = ?, slot_z = ?, updated_at = ? WHERE discord_id = ?', x, z, now(), m.discord_id);
    res.json({ ok: true, updated: lastUpdate() });
  });

  // Son avatar : coupe, couleurs, vêtements. Les autres joueurs le voient changer tout de suite.
  app.put('/api/ville/look', (req, res) => {
    const m = memberOf(req);
    const look = cleanLook(req.body?.look);
    run('UPDATE ville_membres SET look = ?, updated_at = ? WHERE discord_id = ?', JSON.stringify(look), now(), m.discord_id);
    broadcast('look', { id: m.discord_id, look });
    res.json({ ok: true, look, updated: lastUpdate() });
  });

  // Le bot : { type: 'snapshot', channels, presence } au démarrage, puis { type: 'move', member, channel } à chaque
  // changement de salon vocal (channel null : la personne a quitté le vocal).
  app.post('/api/ville/direct', (req, res) => {
    if (!isLocal(req)) throw new HttpError(403, 'Réservé au bot Discord.');
    const b = req.body || {};
    if (b.type === 'snapshot') {
      channels.clear();
      presence.clear();
      for (const c of Array.isArray(b.channels) ? b.channels : []) { const ch = channelOf(c); if (ch) channels.set(ch.id, ch); }
      const people = (Array.isArray(b.presence) ? b.presence : []).map(personOf);
      for (const ch of channels.values()) ensureOwner(ch, people.find((p) => p.id === ch.owner));
      for (const p of Array.isArray(b.presence) ? b.presence : []) {
        const who = personOf(p), ch = channelOf(p.channel);
        if (SNOWFLAKE.test(who.id) && ch) { channels.set(ch.id, ch); presence.set(who.id, { ...who, channel: ch.id }); }
      }
      snapshotSeen = true;
      pruneLibres();
      broadcast('snapshot', snapshot());
      return res.json({ ok: true });
    }
    if (b.type === 'ping') return res.json({ ok: true, snapshot: !snapshotSeen });
    if (b.type !== 'move') throw new HttpError(400, 'Événement inconnu.');
    const who = personOf(b.member), to = channelOf(b.channel);
    if (!SNOWFLAKE.test(who.id)) throw new HttpError(400, 'Membre invalide.');
    const from = presence.get(who.id)?.channel || null;
    if (to) { channels.set(to.id, to); presence.set(who.id, { ...who, channel: to.id }); ensureOwner(to, who); } else presence.delete(who.id);
    if (from && from !== to?.id) pruneLibres();
    broadcast('move', { member: who, from, to });
    res.json({ ok: true, snapshot: !snapshotSeen });
  });

  // Le propriétaire d'un salon à soi laisse sortir de son quartier (libre: true) ou y retient (false) quelqu'un de son vocal.
  app.post('/api/ville/sortie', (req, res) => {
    const m = memberOf(req);
    const id = clean(req.body?.membre, 30), libre = req.body?.libre !== false;
    const p = presence.get(id);
    if (!p) throw new HttpError(404, 'Cette personne n’est pas dans un vocal.');
    if (channels.get(p.channel)?.owner !== m.discord_id) throw new HttpError(403, 'Seul le propriétaire du salon peut laisser sortir.');
    if (libre) { if (!libres.has(p.channel)) libres.set(p.channel, new Set()); libres.get(p.channel).add(id); } else libres.get(p.channel)?.delete(id);
    pruneLibres();
    broadcast('sortie', { channel: p.channel, member: id, libre });
    res.json({ ok: true });
  });

  // Sa position dans la ville, quand on s'y promène : { p: [x, y, z], r: orientation } ; p: null quand on s'arrête.
  app.put('/api/ville/position', (req, res) => {
    const m = memberOf(req);
    const p = req.body?.p, r = Number(req.body?.r ?? 0);
    if (p === null) {
      positions.delete(m.discord_id);
      broadcast('pos', { id: m.discord_id, p: null, r: 0 });
      return res.json({ ok: true });
    }
    if (!Array.isArray(p) || p.length !== 3 || !p.every((v) => Number.isFinite(v) && Math.abs(v) < 10_000) || !Number.isFinite(r)) {
      throw new HttpError(400, 'Position invalide.');
    }
    const last = positions.get(m.discord_id), t = Date.now();
    if (last && t - last.t < 150) return res.json({ ok: true }); // pas plus de ~6 par seconde
    const pos = { id: m.discord_id, p: p.map((v) => Math.round(v * 100) / 100), r: Math.round(r * 1000) / 1000 };
    positions.set(m.discord_id, { ...pos, t });
    broadcast('pos', pos);
    res.json({ ok: true });
  });

  // Le propriétaire achète sa maison dans le jeu : son salon à soi ne disparaît plus quand il se vide.
  app.put('/api/ville/salon-garde', (req, res) => {
    const m = memberOf(req);
    const id = clean(req.body?.salon, 30);
    if (channels.get(id)?.owner !== m.discord_id) throw new HttpError(403, 'Tu ne peux garder que ton propre salon vocal.');
    run('INSERT OR IGNORE INTO ville_salons_gardes (channel_id, discord_id, created_at) VALUES (?, ?, ?)', id, m.discord_id, now());
    res.json({ ok: true });
  });

  // Le bot, avant de supprimer un salon vide : est-il gardé ?
  app.get('/api/ville/salon-garde/:id', (req, res) => {
    if (!isLocal(req)) throw new HttpError(403, 'Réservé au bot Discord.');
    res.json({ garde: Boolean(get('SELECT 1 FROM ville_salons_gardes WHERE channel_id = ?', clean(req.params.id, 30))) });
  });

  // Le jeu s'abonne : d'abord tout l'état, puis chaque déplacement et chaque changement d'avatar.
  app.get('/api/ville/direct', (req, res) => {
    if (streams.size >= MAX_STREAMS) throw new HttpError(503, 'Trop de joueurs connectés, réessaie dans un instant.');
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
    res.flushHeaders();
    let who = null;
    try { who = memberOf(req).discord_id; } catch { /* regarder la ville sans être connecté */ }
    if (who) {
      ingame.set(who, (ingame.get(who) || 0) + 1);
      if (ingame.get(who) === 1) broadcast('enjeu', { id: who, on: true });
    }
    streams.add(res);
    write(res, 'snapshot', snapshot());
    const ping = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, 25_000);
    req.on('close', () => {
      clearInterval(ping);
      streams.delete(res);
      if (who && ingame.has(who)) {
        if (ingame.get(who) > 1) ingame.set(who, ingame.get(who) - 1);
        else { ingame.delete(who); broadcast('enjeu', { id: who, on: false }); }
      }
    });
  });

  // Le jeu envoie ses erreurs et, au lancement suivant, la fin du journal d'une partie qui s'est mal terminée.
  // Sans compte (on peut regarder la ville sans se connecter) ; borné par adresse et par taille.
  app.post('/api/ville/journal', (req, res) => {
    rateLimit(`ville-journal:${req.ip}`, 60, 60 * 60_000);
    const list = Array.isArray(req.body?.entries) ? req.body.entries.slice(0, 20) : [];
    const version = clean(req.body?.version, 20) || '?';
    const system = clean(req.body?.system, 120);
    let who = null;
    try { who = memberOf(req).discord_id; } catch { /* anonyme */ }
    let kept = 0;
    for (const e of list) {
      const kind = ['erreur', 'avertissement', 'plantage'].includes(e?.kind) ? e.kind : null;
      const message = clean(e?.message, 500);
      if (!kind || !message) continue;
      const detail = typeof e.detail === 'string' ? e.detail.slice(0, kind === 'plantage' ? 16_000 : 2_000) : null;
      const n = Math.min(Math.max(parseInt(e.count, 10) || 1, 1), 10_000);
      run(`INSERT INTO ville_journal (version, kind, message, detail, system, discord_id, count, first_at, last_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (version, kind, message) DO UPDATE SET count = count + excluded.count,
        last_at = excluded.last_at, detail = COALESCE(excluded.detail, detail), system = excluded.system`,
        version, kind, message, detail, system, who, n, now(), now());
      kept++;
    }
    res.json({ ok: true, kept });
  });

  // Lecture du journal, depuis le VPS seulement (pour corriger le jeu) : les plus récents d'abord.
  app.get('/api/ville/journal', (req, res) => {
    if (!isLocal(req)) throw new HttpError(403, 'Réservé au serveur.');
    res.json({ entries: all('SELECT * FROM ville_journal ORDER BY last_at DESC LIMIT 200') });
  });
}
