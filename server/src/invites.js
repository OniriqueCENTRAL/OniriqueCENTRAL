// Pages des invités (onirique.store/invite/<nom>) : leur contenu, déposé par SFTP sur le VPS, est servi par nginx sous
// /invite-contenu/ à la seule condition d'un cookie d'accès. Ce cookie n'est donné qu'aux membres ONIRIQUE (vip, beta),
// admins et fondateurs ; nginx le fait vérifier par /api/invites/verifier (auth_request).
import crypto from 'node:crypto';
import { HttpError, rateLimit } from './auth.js';
import { db, get, all, run } from './db.js';
import { config } from './config.js';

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

// Pages qui ont une API, avec leurs tableaux de départ et leur ordre (« asc » : le plus petit gagne, un temps, des coups).
// Un tableau inconnu est créé par son premier score, avec l'ordre envoyé ce jour-là.
const JEUX = {
  morgane: {
    'mines.facile': 'asc', 'mines.moyen': 'asc', 'mines.difficile': 'asc', golf: 'asc',
    solitaire: 'desc', serpent: 'desc', briques: 'desc', route: 'desc', flipper: 'desc',
  },
  legoat: {}, // page perso de Tom : données et scores pour ses apps
};
const TOP = 10;
const ALPHABET_CODE = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sans 0/O, 1/I/L
const SALON_DUREE = 7 * 86400_000; // un salon vit une semaine
const SALON_MAX = 20; // personnes
db.exec(`
DROP TABLE IF EXISTS invite_codes;
DROP TABLE IF EXISTS invite_amis;
CREATE TABLE IF NOT EXISTS invite_salons (page TEXT NOT NULL, code TEXT NOT NULL, createur INTEGER NOT NULL, d INTEGER NOT NULL, PRIMARY KEY (page, code));
CREATE TABLE IF NOT EXISTS invite_salon_membres (page TEXT NOT NULL, code TEXT NOT NULL, user_id INTEGER NOT NULL, d INTEGER NOT NULL, PRIMARY KEY (page, code, user_id));
`);
const TABLEAUX_MAX = 100; // par page
const COMMENTAIRE_MAX = 40;
const DONNEE_MAX = 200 * 1024; // caractères par clé, comme la limite du corps JSON de /api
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
CREATE TABLE IF NOT EXISTS invite_tableaux (
  page TEXT NOT NULL, cle TEXT NOT NULL, ordre TEXT NOT NULL CHECK (ordre IN ('asc', 'desc')), PRIMARY KEY (page, cle)
);
`);
for (const [page, tableaux] of Object.entries(JEUX)) {
  for (const [c, o] of Object.entries(tableaux)) run('INSERT OR IGNORE INTO invite_tableaux (page, cle, ordre) VALUES (?, ?, ?)', page, c, o);
}

const ordre = (page, c) => get('SELECT ordre FROM invite_tableaux WHERE page = ? AND cle = ?', page, c)?.ordre;
const tableau = (page, c, o = ordre(page, c)) =>
  all(`SELECT n, s, c, d FROM invite_scores WHERE page = ? AND cle = ? ORDER BY s ${o === 'asc' ? 'ASC' : 'DESC'}, d ASC LIMIT ${TOP}`, page, c);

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
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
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
    res.json(Object.fromEntries(all('SELECT cle FROM invite_tableaux WHERE page = ? ORDER BY cle', page).map(({ cle: c }) => [c, tableau(page, c)])));
  });
  // POST /scores/<tableau> {n, s, c, ordre} ; l'ancienne forme POST /scores {cle, n, s, c} reste acceptée.
  app.post(['/api/invites/:page/scores', '/api/invites/:page/scores/:tableau'], wrap((req, res) => {
    const { page } = req.params;
    const uid = membre(req);
    const { cle, n, s, c = '', ordre: voulu = 'desc' } = req.body || {};
    const t = req.params.tableau ?? cle;
    if (typeof t !== 'string' || !/^[a-zA-Z0-9._-]{1,40}$/.test(t)) throw new HttpError(400, 'Tableau : 1 à 40 caractères a-z, 0-9, . _ -');
    if (typeof n !== 'string' || !/^[A-Z0-9]{3}$/.test(n)) throw new HttpError(400, 'Initiales : 3 caractères A-Z ou 0-9.');
    if (typeof s !== 'number' || !Number.isFinite(s)) throw new HttpError(400, 'Score : un nombre.');
    if (typeof c !== 'string' || c.length > COMMENTAIRE_MAX) throw new HttpError(400, `Commentaire : un texte de ${COMMENTAIRE_MAX} caractères au plus.`);
    let o = ordre(page, t);
    if (!o && !['asc', 'desc'].includes(voulu)) throw new HttpError(400, 'Ordre : « asc » ou « desc ».');
    rateLimit(`invite-score:${req.ip}`, 6, 60_000);
    rateLimit(`invite-score-membre:${uid}`, 6, 60_000);
    if (!o) {
      if (get('SELECT COUNT(*) AS n FROM invite_tableaux WHERE page = ?', page).n >= TABLEAUX_MAX) throw new HttpError(413, `${TABLEAUX_MAX} tableaux au plus.`);
      run('INSERT INTO invite_tableaux (page, cle, ordre) VALUES (?, ?, ?)', page, t, (o = voulu));
    }
    // Un seul score par initiales : le nouveau ne remplace l'ancien que s'il est meilleur.
    const ancien = get('SELECT id, s FROM invite_scores WHERE page = ? AND cle = ? AND n = ?', page, t, n);
    if (!ancien || (o === 'asc' ? s < ancien.s : s > ancien.s)) {
      if (ancien) run('DELETE FROM invite_scores WHERE id = ?', ancien.id);
      run('INSERT INTO invite_scores (page, cle, n, s, c, d) VALUES (?, ?, ?, ?, ?, ?)', page, t, n, s, c.trim(), Date.now());
      run(`DELETE FROM invite_scores WHERE page = ? AND cle = ? AND id NOT IN
        (SELECT id FROM invite_scores WHERE page = ? AND cle = ? ORDER BY s ${o === 'asc' ? 'ASC' : 'DESC'}, d ASC LIMIT ${TOP})`, page, t, page, t);
    }
    res.json(tableau(page, t, o));
  }));

  app.get('/api/invites/:page/aide', (req, res) => {
    const racine = `/api/invites/${req.params.page}`;
    res.json({
      cookie: 'Ouvrir la page depuis onirique.store pose le cookie ; appels avec credentials: "include".',
      scores: {
        lire: `GET ${racine}/scores → { tableau: [{n, s, c, d}] } (lecture libre)`,
        envoyer: `POST ${racine}/scores/<tableau> {n, s, c?, ordre?} → [{n, s, c, d}] (top ${TOP})`,
        n: '3 caractères A-Z ou 0-9', s: 'un nombre', c: `texte facultatif, ${COMMENTAIRE_MAX} caractères au plus`,
        ordre: '« desc » (plus grand gagne, par défaut) ou « asc » ; fixé au premier score du tableau, ignoré ensuite',
        tableau: `1 à 40 caractères a-z, 0-9, . _ - ; créé au premier score ; ${TABLEAUX_MAX} tableaux au plus`,
        regles: 'un seul score par initiales (le meilleur), date d en millisecondes, 6 envois par minute',
      },
      donnees: {
        lire: `GET ${racine}/donnees/<cle> → l'objet enregistré, ou {} s'il n'y a rien`,
        ecrire: `PUT ${racine}/donnees/<cle> (Content-Type: application/json, un objet) → {ok: true}`,
        cle: '1 à 64 caractères a-z, 0-9, . _ -', taille: '200 Ko au plus par clé',
        limites: `${DONNEES_PAR_MEMBRE} clés par membre, 60 écritures par minute ; propres à chaque membre`,
      },
    });
  });

  // Petit stockage clé/valeur, propre à chaque membre (comme le localStorage qu'il remplace).
  const cleValide = (k) => { if (!/^[a-zA-Z0-9._-]{1,64}$/.test(k)) throw new HttpError(400, 'Clé : 1 à 64 caractères a-z, 0-9, . _ -'); return k; };
  app.get('/api/invites/:page/donnees/:cle', wrap((req, res) => {
    const row = get('SELECT valeur FROM invite_donnees WHERE page = ? AND user_id = ? AND cle = ?', req.params.page, membre(req), cleValide(req.params.cle));
    res.json(row ? JSON.parse(row.valeur) : {});
  }));
  app.put('/api/invites/:page/donnees/:cle', wrap((req, res) => {
    const { page } = req.params;
    const uid = membre(req);
    const k = cleValide(req.params.cle);
    if (!req.is('application/json') || !req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      throw new HttpError(400, 'Corps attendu : un objet JSON (Content-Type: application/json).');
    }
    const valeur = JSON.stringify(req.body);
    if (valeur.length > DONNEE_MAX) throw new HttpError(413, 'Trop gros (200 Ko au plus par clé).');
    rateLimit(`invite-donnees:${uid}`, 60, 60_000);
    const deja = get('SELECT 1 AS x FROM invite_donnees WHERE page = ? AND user_id = ? AND cle = ?', page, uid, k);
    if (!deja && get('SELECT COUNT(*) AS n FROM invite_donnees WHERE page = ? AND user_id = ?', page, uid).n >= DONNEES_PAR_MEMBRE) {
      throw new HttpError(413, `${DONNEES_PAR_MEMBRE} clés au plus.`);
    }
    run(`INSERT INTO invite_donnees (page, user_id, cle, valeur, d) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (page, user_id, cle) DO UPDATE SET valeur = excluded.valeur, d = excluded.d`, page, uid, k, valeur, Date.now());
    res.json({ ok: true });
  }));

  // Salons d'une page : quelqu'un crée un salon (code de 6 caractères), d'autres l'entrent ; les membres d'un salon voient
  // les données « public.watchlist » des autres (pour les soirées ciné de Watchlister). Jamais d'adresse mail.
  const nomDe = (uid) => String(get('SELECT name FROM users WHERE id = ?', uid)?.name || '').trim().slice(0, 60) || `Membre ${uid}`;
  const codeSalon = (c) => {
    c = String(c || '').toUpperCase().replace(/[\s-]/g, '');
    if (!/^[A-Z2-9]{6}$/.test(c)) throw new HttpError(400, 'Code de salon : 6 lettres et chiffres.');
    return c;
  };
  const salonVivant = (page, code) => get('SELECT createur FROM invite_salons WHERE page = ? AND code = ? AND d > ?', page, code, Date.now() - SALON_DUREE);
  const etatSalon = (page, code, uid) => ({
    code, createur: salonVivant(page, code).createur, moi: uid,
    membres: all('SELECT user_id FROM invite_salon_membres WHERE page = ? AND code = ? ORDER BY d', page, code).map(({ user_id: id }) => {
      const row = get("SELECT valeur FROM invite_donnees WHERE page = ? AND user_id = ? AND cle = 'public.watchlist'", page, id);
      return { id, nom: nomDe(id), liste: row ? JSON.parse(row.valeur) : {} };
    }),
  });
  const estMembre = (page, code, uid) => !!get('SELECT 1 AS x FROM invite_salon_membres WHERE page = ? AND code = ? AND user_id = ?', page, code, uid);
  app.post('/api/invites/:page/salons', wrap((req, res) => {
    const { page } = req.params, uid = membre(req);
    rateLimit(`invite-salon:${uid}`, 10, 60_000);
    const vieux = Date.now() - SALON_DUREE;
    run('DELETE FROM invite_salon_membres WHERE (page, code) IN (SELECT page, code FROM invite_salons WHERE d <= ?)', vieux);
    run('DELETE FROM invite_salons WHERE d <= ?', vieux);
    let code;
    for (;;) {
      code = Array.from(crypto.randomBytes(6), (o) => ALPHABET_CODE[o % ALPHABET_CODE.length]).join('');
      try { run('INSERT INTO invite_salons (page, code, createur, d) VALUES (?, ?, ?, ?)', page, code, uid, Date.now()); break; } catch { /* code pris : un autre */ }
    }
    run('INSERT INTO invite_salon_membres (page, code, user_id, d) VALUES (?, ?, ?, ?)', page, code, uid, Date.now());
    res.json(etatSalon(page, code, uid));
  }));
  app.post('/api/invites/:page/salons/:code/rejoindre', wrap((req, res) => {
    const { page } = req.params, uid = membre(req), code = codeSalon(req.params.code);
    rateLimit(`invite-salon:${uid}`, 10, 60_000);
    if (!salonVivant(page, code)) throw new HttpError(404, 'Salon introuvable ou expiré.');
    if (!estMembre(page, code, uid)) {
      if (get('SELECT COUNT(*) AS n FROM invite_salon_membres WHERE page = ? AND code = ?', page, code).n >= SALON_MAX) throw new HttpError(409, `Salon plein (${SALON_MAX} personnes).`);
      run('INSERT INTO invite_salon_membres (page, code, user_id, d) VALUES (?, ?, ?, ?)', page, code, uid, Date.now());
    }
    res.json(etatSalon(page, code, uid));
  }));
  app.get('/api/invites/:page/salons/:code', wrap((req, res) => {
    const { page } = req.params, uid = membre(req), code = codeSalon(req.params.code);
    if (!salonVivant(page, code)) throw new HttpError(404, 'Salon introuvable ou expiré.');
    if (!estMembre(page, code, uid)) throw new HttpError(403, 'Entre le code pour rejoindre ce salon.');
    res.json(etatSalon(page, code, uid));
  }));
  app.post('/api/invites/:page/salons/:code/quitter', wrap((req, res) => {
    const { page } = req.params, uid = membre(req), code = codeSalon(req.params.code);
    run('DELETE FROM invite_salon_membres WHERE page = ? AND code = ? AND user_id = ?', page, code, uid);
    if (!get('SELECT 1 AS x FROM invite_salon_membres WHERE page = ? AND code = ?', page, code)) run('DELETE FROM invite_salons WHERE page = ? AND code = ?', page, code);
    res.json({ ok: true });
  }));

  // Relais TMDB en lecture seule (films et séries) : la clé du serveur ne quitte jamais le serveur. Chemins listés un à un.
  app.use('/api/invites/:page/tmdb', wrap(async (req, res) => {
    if (req.method !== 'GET') throw new HttpError(405, 'Lecture seule.');
    const uid = membre(req);
    const chemin = cheminTmdb(req.path);
    if (!chemin) throw new HttpError(404, 'Chemin TMDB non ouvert.');
    if (!config.tmdbToken) throw new HttpError(503, 'TMDB pas branché sur le serveur (onirique-tmdb).');
    rateLimit(`invite-tmdb:${uid}`, 240, 60_000);
    const params = new URLSearchParams({ language: 'fr-FR' });
    for (const [k, v] of Object.entries(req.query)) {
      if (/^[a-z_.]{1,40}$/.test(k) && k !== 'api_key' && typeof v === 'string' && v.length <= 200) params.set(k, v);
    }
    const bearer = config.tmdbToken.length > 60;
    if (!bearer) params.set('api_key', config.tmdbToken);
    const cle = chemin + '?' + params;
    const cache = CACHE_TMDB.get(cle);
    if (cache && cache.t > Date.now() - 3600_000) return res.type('json').send(cache.corps);
    const r = await fetch(`${config.tmdbApi}/3${chemin}?${params}`, { headers: bearer ? { Authorization: `Bearer ${config.tmdbToken}` } : {}, signal: AbortSignal.timeout(15_000) });
    const corps = await r.text();
    if (!r.ok) throw new HttpError(r.status === 404 ? 404 : 502, `TMDB répond ${r.status}.`);
    if (CACHE_TMDB.size >= 2000) CACHE_TMDB.delete(CACHE_TMDB.keys().next().value);
    CACHE_TMDB.set(cle, { t: Date.now(), corps });
    res.type('json').send(corps);
  }));
  // Letterboxd : le flux RSS public d'un membre (ses 100 derniers films vus, avec l'identifiant TMDB, sa note et son like),
  // lu par le serveur et rendu en JSON. Seulement ce flux, prévu pour être lu par des programmes ; rien d'autre du site.
  app.get('/api/invites/:page/letterboxd/:pseudo', wrap(async (req, res) => {
    const uid = membre(req);
    const pseudo = String(req.params.pseudo).toLowerCase();
    if (!/^[a-z0-9_]{1,40}$/.test(pseudo)) throw new HttpError(400, 'Pseudo Letterboxd : lettres, chiffres et _ seulement.');
    const cache = CACHE_LB.get(pseudo);
    if (cache && cache.t > Date.now() - 600_000) return res.json(cache.films);
    rateLimit(`invite-letterboxd:${uid}`, 10, 60_000);
    const r = await fetch(`https://letterboxd.com/${pseudo}/rss/`, { headers: { 'User-Agent': 'ONIRIQUE-Watchlister/1.0 (+https://onirique.store)' }, signal: AbortSignal.timeout(15_000) });
    if (r.status === 404) throw new HttpError(404, 'Aucun profil Letterboxd à ce nom.');
    if (!r.ok) throw new HttpError(502, `Letterboxd répond ${r.status}.`);
    const films = lireRssLetterboxd(await r.text());
    if (CACHE_LB.size >= 200) CACHE_LB.delete(CACHE_LB.keys().next().value);
    CACHE_LB.set(pseudo, { t: Date.now(), films });
    res.json(films);
  }));
}

const CACHE_LB = new Map(); // dix minutes par pseudo
// Les films d'un flux RSS Letterboxd : [{ tmdb, titre, annee, note (0,5 à 5, ou null), like, vu (AAAA-MM-JJ) }].
export function lireRssLetterboxd(xml) {
  const champ = (item, nom) => (item.match(new RegExp(`<${nom}>([^<]*)</${nom}>`)) || [])[1];
  const films = [];
  for (const [, item] of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const tmdb = Number(champ(item, 'tmdb:movieId'));
    if (!Number.isInteger(tmdb) || tmdb <= 0) continue; // listes et autres entrées sans film
    const note = Number(champ(item, 'letterboxd:memberRating'));
    films.push({ tmdb, titre: (champ(item, 'letterboxd:filmTitle') || '').replace(/&amp;/g, '&').replace(/&#039;|&apos;/g, "'").replace(/&quot;/g, '"').slice(0, 200),
      annee: champ(item, 'letterboxd:filmYear') || '', note: note >= 0.5 && note <= 5 ? note : null,
      like: champ(item, 'letterboxd:memberLike') === 'Yes', vu: champ(item, 'letterboxd:watchedDate') || '' });
  }
  return films;
}

const CACHE_TMDB = new Map(); // une heure, 2000 réponses au plus
// Les seuls chemins de TMDB ouverts aux pages : découvrir, chercher, tendances, fiches, plateformes. Rend le chemin ou null.
export function cheminTmdb(chemin) {
  return /^\/(discover\/(movie|tv)|genre\/(movie|tv)\/list|trending\/(all|movie|tv)\/(day|week)|search\/(multi|movie|tv)|watch\/providers\/(movie|tv|regions)|(movie|tv)\/\d{1,9}(\/(recommendations|similar|videos|keywords|watch\/providers))?)$/.test(chemin) ? chemin : null;
}
