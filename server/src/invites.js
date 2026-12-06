// Pages des invités (onirique.store/invite/<nom>) : leur contenu, déposé par SFTP sur le VPS, est servi par nginx sous
// /invite-contenu/ à la seule condition d'un cookie d'accès. Ce cookie n'est donné qu'aux membres ONIRIQUE (vip, beta),
// admins et fondateurs ; nginx le fait vérifier par /api/invites/verifier (auth_request).
import crypto from 'node:crypto';
import { HttpError, rateLimit } from './auth.js';
import { db, get, all, run } from './db.js';

export const INVITE_ROLES = ['vip', 'beta', 'betaf', 'admin', 'founder'];
const COOKIE = 'onirique_invite';
const DUREE = 12 * 3600; // secondes
// Clé tirée au démarrage : un redémarrage du serveur oblige seulement à rouvrir la page.
const cle = crypto.randomBytes(32);
const signe = (texte) => crypto.createHmac('sha256', cle).update(String(texte)).digest('base64url');

// Jeton « expire.idDuMembre.signature » : renvoie l'id du membre, ou false.
export function jetonValide(valeur, maintenant = Math.floor(Date.now() / 1000)) {
  const [expire, uid, sig] = String(valeur || '').split('.');
  if (!expire || !uid || !sig || Number(expire) < maintenant) return false;
  const attendu = Buffer.from(signe(`${expire}.${uid}`));
  const recu = Buffer.from(sig);
  return recu.length === attendu.length && crypto.timingSafeEqual(recu, attendu) ? Number(uid) : false;
}

// Tableaux des scores des jeux d'une page : clés permises et, par clé, si le plus petit score gagne (un temps).
const JEUX = {
  morgane: {
    cles: ['mines.facile', 'mines.moyen', 'mines.difficile', 'solitaire', 'serpent', 'briques', 'route', 'flipper'],
    petitGagne: (c) => c.startsWith('mines.'),
  },
};
const TOP = 10;
const DONNEE_MAX = 64 * 1024; // caractères par clé
const DONNEES_PAR_MEMBRE = 50;

db.exec(`
CREATE TABLE IF NOT EXISTS invite_scores (
  id INTEGER PRIMARY KEY, page TEXT NOT NULL, cle TEXT NOT NULL, n TEXT NOT NULL, s INTEGER NOT NULL, c TEXT NOT NULL, d INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS invite_scores_page ON invite_scores (page, cle);
CREATE TABLE IF NOT EXISTS invite_donnees (
  page TEXT NOT NULL, user_id INTEGER NOT NULL, cle TEXT NOT NULL, valeur TEXT NOT NULL, d INTEGER NOT NULL,
  PRIMARY KEY (page, user_id, cle)
);
`);

const ordre = (page, c) => (JEUX[page].petitGagne(c) ? 'ASC' : 'DESC');
const tableau = (page, c) => all(`SELECT n, s, c, d FROM invite_scores WHERE page = ? AND cle = ? ORDER BY s ${ordre(page, c)}, d ASC LIMIT ${TOP}`, page, c);

const lireCookie = (req) => (String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`)) || [])[1];

export function mountInvites(app, { requireUser, wrap }) {
  app.post('/api/invites/acces', requireUser, (req, res, next) => {
    if (!INVITE_ROLES.includes(req.user.role)) return next(new HttpError(403, 'Page réservée aux membres ONIRIQUE, aux bêta-testeurs et aux admins.'));
    const expire = Math.floor(Date.now() / 1000) + DUREE;
    const jeton = `${expire}.${req.user.id}.${signe(`${expire}.${req.user.id}`)}`;
    // SameSite=None : le contenu tourne dans un cadre isolé (origine opaque), dont les requêtes comptent comme tierces.
    // Le même cookie ouvre aussi l'API des pages (scores, données), appelée depuis ce cadre.
    res.setHeader('Set-Cookie', ['/invite-contenu/', '/api/invites/'].map((p) => `${COOKIE}=${jeton}; Path=${p}; Max-Age=${DUREE}; HttpOnly; Secure; SameSite=None`));
    res.json({ ok: true });
  });
  app.get('/api/invites/verifier', (req, res) => res.sendStatus(jetonValide(lireCookie(req)) ? 204 : 403));

  // API appelée par le cadre isolé (origine « null ») avec credentials: 'include'.
  app.use('/api/invites/:page', (req, res, next) => {
    if (!JEUX[req.params.page]) return next(new HttpError(404, 'Page inconnue.'));
    res.setHeader('Access-Control-Allow-Origin', 'null');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    if (req.method !== 'OPTIONS') return next();
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '600');
    res.sendStatus(204);
  });
  const membre = (req) => {
    const uid = jetonValide(lireCookie(req));
    if (!uid) throw new HttpError(401, 'Rouvre la page depuis onirique.store pour être reconnu.');
    return uid;
  };

  app.get('/api/invites/:page/scores', (req, res) => {
    const { page } = req.params;
    res.json(Object.fromEntries(JEUX[page].cles.map((c) => [c, tableau(page, c)])));
  });
  app.post('/api/invites/:page/scores', wrap((req, res) => {
    const { page } = req.params;
    const uid = membre(req);
    const { cle: c, n, s, c: couleur = '' } = req.body || {};
    if (!JEUX[page].cles.includes(c)) throw new HttpError(400, 'Jeu inconnu.');
    if (typeof n !== 'string' || !/^[A-Z0-9]{3}$/.test(n)) throw new HttpError(400, 'Initiales : 3 caractères A-Z ou 0-9.');
    if (!Number.isSafeInteger(s) || s < 0) throw new HttpError(400, 'Score : un entier positif.');
    if (couleur !== '' && !/^#[0-9a-f]{6}$/i.test(couleur)) throw new HttpError(400, 'Couleur : vide ou #rrggbb.');
    rateLimit(`invite-score:${req.ip}`, 6, 60_000);
    rateLimit(`invite-score-membre:${uid}`, 6, 60_000);
    run('INSERT INTO invite_scores (page, cle, n, s, c, d) VALUES (?, ?, ?, ?, ?, ?)', page, c, n, s, couleur.toLowerCase(), Date.now());
    // On ne garde que le top de cette clé.
    run(`DELETE FROM invite_scores WHERE page = ? AND cle = ? AND id NOT IN
      (SELECT id FROM invite_scores WHERE page = ? AND cle = ? ORDER BY s ${ordre(page, c)}, d ASC LIMIT ${TOP})`, page, c, page, c);
    res.json(tableau(page, c));
  }));

  // Petit stockage clé/valeur, propre à chaque membre (comme le localStorage qu'il remplace).
  const cleValide = (k) => { if (!/^[a-zA-Z0-9._-]{1,64}$/.test(k)) throw new HttpError(400, 'Clé : 1 à 64 caractères a-z, 0-9, . _ -'); return k; };
  app.get('/api/invites/:page/donnees/:cle', wrap((req, res) => {
    const row = get('SELECT valeur FROM invite_donnees WHERE page = ? AND user_id = ? AND cle = ?', req.params.page, membre(req), cleValide(req.params.cle));
    if (!row) throw new HttpError(404, 'Rien d’enregistré sous cette clé.');
    res.json(JSON.parse(row.valeur));
  }));
  app.put('/api/invites/:page/donnees/:cle', wrap((req, res) => {
    const { page } = req.params;
    const uid = membre(req);
    const k = cleValide(req.params.cle);
    if (req.body === undefined || !req.is('application/json')) throw new HttpError(400, 'Corps attendu : du JSON (Content-Type: application/json).');
    const valeur = JSON.stringify(req.body);
    if (valeur.length > DONNEE_MAX) throw new HttpError(413, 'Trop gros (64 Ko au plus par clé).');
    rateLimit(`invite-donnees:${uid}`, 60, 60_000);
    const deja = get('SELECT 1 AS x FROM invite_donnees WHERE page = ? AND user_id = ? AND cle = ?', page, uid, k);
    if (!deja && get('SELECT COUNT(*) AS n FROM invite_donnees WHERE page = ? AND user_id = ?', page, uid).n >= DONNEES_PAR_MEMBRE) {
      throw new HttpError(413, `${DONNEES_PAR_MEMBRE} clés au plus.`);
    }
    run(`INSERT INTO invite_donnees (page, user_id, cle, valeur, d) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (page, user_id, cle) DO UPDATE SET valeur = excluded.valeur, d = excluded.d`, page, uid, k, valeur, Date.now());
    res.json({ ok: true });
  }));
}
