// Espace privé d'Art Solidaire (site/artsolidaire) : le bureau interne de leur album caritatif. Tracklist, prods à
// réserver, dépôt des fichiers, calendrier, équipe, annonces et charte, pour les artistes et le gérant du projet.
// Un mot de passe de projet (posé par un admin ONIRIQUE depuis la page) ouvre l'espace, puis chacun entre à son nom avec
// son propre mot de passe, choisi en s'inscrivant. Le compte « Art Solidaire » administre l'espace : lui seul (avec les
// admins ONIRIQUE) construit la tracklist, publie les annonces, tient le calendrier et la charte, et range le bureau.
// La page reçoit des clés tirées de l'empreinte des mots de passe, jamais les mots de passe : en changer ferme l'accès.
// Les fichiers vivent dans data/artsolidaire.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { db, get, all, run, now, setting, transaction } from './db.js';
import { HttpError, rateLimit, hashPassword, verifyPassword, optionalUser, isStaff } from './auth.js';
import { writeZip, zipName } from './zipstream.js';

db.exec(`
CREATE TABLE IF NOT EXISTS as_reglages (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS as_membres (
  id INTEGER PRIMARY KEY, nom TEXT NOT NULL UNIQUE COLLATE NOCASE, role TEXT NOT NULL DEFAULT 'artiste',
  insta TEXT NOT NULL DEFAULT '', charte INTEGER NOT NULL DEFAULT 0, cree INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS as_titres (
  id INTEGER PRIMARY KEY, ordre INTEGER NOT NULL DEFAULT 0, nom TEXT NOT NULL, etat TEXT NOT NULL DEFAULT 'idee',
  artistes TEXT NOT NULL DEFAULT '', prod_id INTEGER, note TEXT NOT NULL DEFAULT '', cree INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS as_fichiers (
  id INTEGER PRIMARY KEY, genre TEXT NOT NULL, titre_id INTEGER, membre_id INTEGER, nom TEXT NOT NULL,
  stored_as TEXT NOT NULL, taille INTEGER NOT NULL, bpm TEXT NOT NULL DEFAULT '', tonalite TEXT NOT NULL DEFAULT '',
  reserve_par INTEGER, cree INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS as_dates (id INTEGER PRIMARY KEY, jour TEXT NOT NULL, quoi TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS as_messages (
  id INTEGER PRIMARY KEY, membre_id INTEGER, texte TEXT NOT NULL, epingle INTEGER NOT NULL DEFAULT 0, cree INTEGER NOT NULL
);
`);
const colonnes = all('PRAGMA table_info(as_membres)').map((c) => c.name);
if (!colonnes.includes('mdp')) db.exec("ALTER TABLE as_membres ADD COLUMN mdp TEXT NOT NULL DEFAULT ''");
if (!colonnes.includes('admin')) db.exec('ALTER TABLE as_membres ADD COLUMN admin INTEGER NOT NULL DEFAULT 0');

export const ROLES = ['artiste', 'beatmaker', 'gerant', 'graphiste', 'ingé son', 'autre'];
export const ETATS = ['idee', 'maquette', 'enregistre', 'mixe', 'masterise', 'valide'];
const GENRES = ['prod', 'son', 'fichier', 'pochette']; // prod à réserver, version écoutable d'un titre, stems ou session, pochette du projet
const IMAGE = /\.(jpe?g|png|webp)$/i;
const PROJET_MAX = 50e9;
const dir = path.join(config.dataDir, 'artsolidaire');
fs.mkdirSync(dir, { recursive: true });

const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, max) : '');
const reglage = (cle) => get('SELECT valeur FROM as_reglages WHERE cle = ?', cle)?.valeur || '';
const poser = (cle, valeur) => run('INSERT INTO as_reglages (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur', cle, valeur);
const cleDe = (quoi) => {
  const hash = reglage(quoi);
  return hash && crypto.createHash('sha256').update(`artsolidaire:${quoi}:${hash}`).digest('hex').slice(0, 32);
};
const cleMembre = (m) => (m?.mdp ? crypto.createHash('sha256').update(`artsolidaire:membre:${m.id}:${m.mdp}`).digest('hex').slice(0, 32) : '');
const egal = (a, b) => !!a && !!b && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const id = (v) => Number.parseInt(v, 10) || 0;

// Le projet 2027, d'après le message du gérant aux artistes ; il se modifie ensuite depuis la page (« Le projet »).
const PROJET_DEFAUT = {
  nom: 'Art Solidaire', asso: 'Nightline France (santé mentale des jeunes et des étudiants)', sortie: '',
  charte: `Ce projet est consacré à la santé mentale des jeunes : 100 % des bénéfices sont reversés à Nightline France, une association qui agit pour la santé mentale des jeunes et des étudiants.

Rendu de ton morceau : le 23 janvier 2027. Si tu as besoin de plus de temps, écris au gérant.
Sortie de l'album : mi-février 2027. Plus tôt les sons arrivent, plus tôt on prépare les visuels avec les monteurs.

Prods : un pack d'une cinquantaine de prods est dans le Drive, et d'autres arrivent au fur et à mesure. Clique sur « Je la prends » avant de poser dessus.`,
};
const projet = () => ({ ...PROJET_DEFAUT, ...JSON.parse(reglage('projet') || '{}') });
// Une seule fois : la date de rendu dans le calendrier (le gérant peut la retirer).
if (!reglage('init')) {
  run('INSERT INTO as_dates (jour, quoi) VALUES (?, ?)', '2027-01-23', 'Rendu des morceaux');
  poser('init', '1');
}
// Le compte « Art Solidaire », l'administrateur de l'espace ; son mot de passe est posé une première fois par un admin ONIRIQUE.
if (!get('SELECT 1 FROM as_membres WHERE admin = 1')) {
  const deja = get('SELECT id FROM as_membres WHERE nom = ?', 'Art Solidaire');
  if (deja) run("UPDATE as_membres SET admin = 1, role = 'gerant' WHERE id = ?", deja.id);
  else run("INSERT INTO as_membres (nom, role, admin, cree) VALUES ('Art Solidaire', 'gerant', 1, ?)", now());
}

export function mountArtSolidaire(app, { requireUser, receiveFile, wrap }) {
  const staff = (req) => { const u = optionalUser(req); return !!u && isStaff(u); };
  // Le membre : la bonne clé de projet, puis la clé tirée de son propre mot de passe (x-as-moi), sans quoi il n'est personne.
  // « gerant » : les droits d'organisation, pour le compte Art Solidaire et les admins ONIRIQUE.
  const membre = (req) => {
    if (!egal(String(req.headers['x-as-cle'] || req.query.k || ''), cleDe('mdp'))) throw new HttpError(401, 'Mot de passe du projet requis.');
    let m = get('SELECT * FROM as_membres WHERE id = ?', id(req.headers['x-as-membre']));
    if (m && !egal(String(req.headers['x-as-moi'] || ''), cleMembre(m))) m = null;
    return { m, gerant: !!m?.admin || staff(req) };
  };
  const ecrivain = (req) => {
    const r = membre(req);
    if (!r.m) throw new HttpError(403, 'Choisis d\'abord ton nom dans l\'équipe.');
    return r;
  };
  const gerant = (req) => {
    const r = membre(req);
    if (!r.gerant) throw new HttpError(403, 'Réservé au compte Art Solidaire.');
    return r;
  };
  const supprimerFichier = (f) => { run('DELETE FROM as_fichiers WHERE id = ?', f.id); fs.rmSync(path.join(dir, f.stored_as), { force: true }); };

  // Ce que voit la page avant le mot de passe : seulement si l'espace est ouvert.
  app.get('/api/artsolidaire/etat', (req, res) => {
    res.set('Cache-Control', 'no-store').json({ ouvert: !!reglage('mdp'), admin: staff(req), nom: projet().nom });
  });

  // Un admin ONIRIQUE pose ou change le mot de passe du projet (le changer déconnecte tout le monde).
  app.post('/api/artsolidaire/mots-de-passe', requireUser, (req, res) => {
    if (!isStaff(req.user)) throw new HttpError(403, 'Réservé aux admins ONIRIQUE.');
    const mdp = String(req.body?.mdp || '');
    if (mdp.length < 6) throw new HttpError(400, 'Six caractères au moins.');
    poser('mdp', hashPassword(mdp));
    res.json({ ok: true });
  });

  app.post('/api/artsolidaire/entrer', (req, res) => {
    rateLimit(`artsolidaire:${req.ip}`, 10, 15 * 60_000);
    const hash = reglage('mdp');
    if (!hash || !verifyPassword(String(req.body?.password || ''), hash)) throw new HttpError(403, 'Mot de passe incorrect.');
    res.json({ cle: cleDe('mdp') });
  });

  // Entrer à son nom : son mot de passe, ou le choisir la première fois (quelqu'un ajouté par l'admin, ou inscrit avant
  // les mots de passe). Celui du compte Art Solidaire, la première fois, est posé par un admin ONIRIQUE.
  app.post('/api/artsolidaire/connexion', (req, res) => {
    membre(req);
    rateLimit(`artsolidaire-moi:${req.ip}`, 10, 15 * 60_000);
    const m = get('SELECT * FROM as_membres WHERE id = ?', id(req.body?.membre));
    if (!m) throw new HttpError(404, 'Membre introuvable.');
    const mdp = String(req.body?.password || '');
    if (m.mdp) {
      if (!verifyPassword(mdp, m.mdp)) throw new HttpError(403, 'Mot de passe incorrect.');
    } else {
      if (m.admin && !staff(req)) throw new HttpError(403, 'Le premier mot de passe de ce compte est posé par un admin ONIRIQUE.');
      if (mdp.length < 6) throw new HttpError(400, 'Six caractères au moins.');
      m.mdp = hashPassword(mdp);
      run('UPDATE as_membres SET mdp = ? WHERE id = ?', m.mdp, m.id);
    }
    res.json({ id: m.id, moi: cleMembre(m) });
  });
  // Changer son mot de passe (l'ancienne clé ne marche plus). L'admin efface celui d'un membre qui l'a oublié : il en
  // choisira un autre en entrant. Un admin ONIRIQUE peut reposer celui du compte Art Solidaire.
  app.put('/api/artsolidaire/membres/:id/mot-de-passe', (req, res) => {
    const { m, gerant: g } = membre(req);
    const cible = get('SELECT * FROM as_membres WHERE id = ?', id(req.params.id));
    if (!cible) throw new HttpError(404, 'Membre introuvable.');
    if (m?.id === cible.id || (cible.admin && staff(req))) {
      const mdp = String(req.body?.password || '');
      if (mdp.length < 6) throw new HttpError(400, 'Six caractères au moins.');
      cible.mdp = hashPassword(mdp);
      run('UPDATE as_membres SET mdp = ? WHERE id = ?', cible.mdp, cible.id);
      return res.json({ moi: m?.id === cible.id ? cleMembre(cible) : '' });
    }
    if (!g || cible.admin) throw new HttpError(403, 'Seul le membre change son mot de passe.');
    run("UPDATE as_membres SET mdp = '' WHERE id = ?", cible.id);
    res.json({ ok: true });
  });

  // Tout l'espace en une fois : la page se recharge après chaque geste (quelques dizaines de lignes).
  app.get('/api/artsolidaire/tout', (req, res) => {
    const { m, gerant: g } = membre(req);
    res.set('Cache-Control', 'no-store').json({
      moi: m ? { ...m, mdp: undefined } : null, gerant: g, projet: projet(), roles: ROLES, etats: ETATS, maintenant: now(), // sans l'empreinte du mot de passe ; l'heure du serveur pour les pastilles
      membres: all("SELECT id, nom, role, insta, charte, cree, admin, mdp != '' AS a_mdp FROM as_membres ORDER BY admin DESC, nom"),
      bureau: JSON.parse(reglage('bureau') || '{}'),
      titres: all('SELECT * FROM as_titres ORDER BY ordre, id'),
      fichiers: all('SELECT id, genre, titre_id, membre_id, nom, taille, bpm, tonalite, reserve_par, cree FROM as_fichiers ORDER BY cree DESC'),
      dates: all('SELECT * FROM as_dates ORDER BY jour'),
      messages: all('SELECT * FROM as_messages ORDER BY epingle DESC, cree DESC LIMIT 200'),
    });
  });

  app.put('/api/artsolidaire/projet', (req, res) => {
    gerant(req);
    const p = { nom: clean(req.body?.nom, 80) || 'Art Solidaire', asso: clean(req.body?.asso, 200), sortie: clean(req.body?.sortie, 10), charte: clean(req.body?.charte, 8000) };
    poser('projet', JSON.stringify(p));
    res.json(p);
  });

  // Le bureau rangé par l'admin : la place de chaque icône en fraction de l'écran, la même pour tout le monde.
  app.put('/api/artsolidaire/bureau', (req, res) => {
    gerant(req);
    const places = {};
    for (const [k, v] of Object.entries(req.body?.places || {}).slice(0, 30)) {
      if (/^[a-z]{1,20}$/.test(k) && Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)) {
        places[k] = v.map((n) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000);
      }
    }
    poser('bureau', JSON.stringify(places));
    res.json(places);
  });

  // L'équipe : chacun s'inscrit avec son mot de passe, se modifie et signe la charte ; l'admin ajoute quelqu'un sans mot
  // de passe (il le choisira en entrant), modifie ou retire n'importe qui, sauf le compte Art Solidaire.
  const champsMembre = (b, avant = {}) => ({
    nom: clean(b?.nom, 40) || avant.nom, role: ROLES.includes(b?.role) ? b.role : (avant.role || 'artiste'),
    insta: b?.insta === undefined ? (avant.insta || '') : clean(b.insta, 60).replace(/^@/, ''),
  });
  app.post('/api/artsolidaire/membres', (req, res) => {
    const { gerant: g } = membre(req);
    rateLimit(`artsolidaire-inscription:${req.ip}`, 20, 60 * 60_000);
    const c = champsMembre(req.body), mdp = String(req.body?.password || '');
    if (!c.nom) throw new HttpError(400, 'Il faut un nom.');
    if ((mdp || !g) && mdp.length < 6) throw new HttpError(400, 'Choisis un mot de passe de six caractères au moins.');
    if (get('SELECT 1 FROM as_membres WHERE nom = ?', c.nom)) throw new HttpError(409, 'Ce nom est déjà dans l\'équipe.');
    const hash = mdp ? hashPassword(mdp) : '';
    const { lastInsertRowid } = run('INSERT INTO as_membres (nom, role, insta, mdp, cree) VALUES (?, ?, ?, ?, ?)', c.nom, c.role, c.insta, hash, now());
    const nouveau = Number(lastInsertRowid);
    res.status(201).json({ id: nouveau, moi: cleMembre({ id: nouveau, mdp: hash }) });
  });
  app.put('/api/artsolidaire/membres/:id', (req, res) => {
    const { m, gerant: g } = membre(req);
    const cible = get('SELECT * FROM as_membres WHERE id = ?', id(req.params.id));
    if (!cible || !(g || m?.id === cible.id)) throw new HttpError(404, 'Membre introuvable.');
    const c = champsMembre(req.body, cible);
    if (get('SELECT 1 FROM as_membres WHERE nom = ? AND id != ?', c.nom, cible.id)) throw new HttpError(409, 'Ce nom est déjà dans l\'équipe.');
    const charte = req.body?.charte === true ? (cible.charte || now()) : req.body?.charte === false ? 0 : cible.charte;
    run('UPDATE as_membres SET nom = ?, role = ?, insta = ?, charte = ? WHERE id = ?', c.nom, c.role, c.insta, charte, cible.id);
    res.json({ ok: true });
  });
  app.delete('/api/artsolidaire/membres/:id', (req, res) => {
    gerant(req);
    if (get('SELECT admin FROM as_membres WHERE id = ?', id(req.params.id))?.admin) throw new HttpError(400, 'Le compte Art Solidaire reste.');
    run('UPDATE as_fichiers SET reserve_par = NULL WHERE reserve_par = ?', id(req.params.id));
    run('DELETE FROM as_membres WHERE id = ?', id(req.params.id));
    res.json({ ok: true });
  });

  // Fichiers : prods, versions écoutables et stems, envoyés d'un bloc (2 Go au plus, la limite de nginx).
  // La pochette du projet : une image (JPEG, PNG ou WebP, 20 Mo au plus) posée par le gérant, qui remplace la précédente.
  app.post('/api/artsolidaire/fichiers', wrap(async (req, res) => {
    const { m, gerant: g } = ecrivain(req);
    const genre = GENRES.includes(req.query.genre) ? req.query.genre : 'fichier';
    const titre = genre === 'pochette' ? 0 : id(req.query.titre);
    if (titre && !get('SELECT 1 FROM as_titres WHERE id = ?', titre)) throw new HttpError(404, 'Titre introuvable.');
    if (genre !== 'prod' && genre !== 'pochette' && !titre) throw new HttpError(400, 'Choisis le titre de ce fichier.');
    const length = Number(req.headers['content-length']);
    if (!Number.isFinite(length) || length <= 0) throw new HttpError(411, 'Taille du fichier inconnue.');
    if (genre === 'pochette') {
      if (!g) throw new HttpError(403, 'Seul le gérant pose la pochette.');
      if (!IMAGE.test(String(req.query.nom || ''))) throw new HttpError(400, 'La pochette doit être une image JPEG, PNG ou WebP.');
      if (length > 20e6) throw new HttpError(413, 'Pochette trop lourde (20 Mo au plus).');
    }
    const used = get('SELECT COALESCE(SUM(taille), 0) AS t FROM as_fichiers').t;
    if (used + length > PROJET_MAX) throw new HttpError(413, 'L\'espace du projet est plein (50 Go).');
    const disk = fs.statfsSync(config.dataDir), total = disk.blocks * disk.bsize, taken = total - disk.bavail * disk.bsize;
    if ((taken + length) / total > setting('sounds_disk_max', 0.8)) throw new HttpError(507, 'Le disque du serveur est presque plein : réessaie plus tard.');
    const stored = await receiveFile(req, dir, PROJET_MAX - used);
    const nom = clean(String(req.query.nom || ''), 200).replace(/[\\/:*?"<>|]/g, '_') || 'fichier';
    if (genre === 'pochette') {
      // Le contenu doit vraiment être une image, pas seulement le nom (elle s'affiche dans la page).
      const tete = Buffer.alloc(12), fd = fs.openSync(path.join(dir, stored.storedAs), 'r');
      fs.readSync(fd, tete, 0, 12, 0); fs.closeSync(fd);
      const image = tete.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) || tete.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
        || (tete.toString('latin1', 0, 4) === 'RIFF' && tete.toString('latin1', 8, 12) === 'WEBP');
      if (!image) { fs.rmSync(path.join(dir, stored.storedAs), { force: true }); throw new HttpError(400, 'Ce fichier n\'est pas une image JPEG, PNG ou WebP.'); }
    }
    const { lastInsertRowid } = run(`INSERT INTO as_fichiers (genre, titre_id, membre_id, nom, stored_as, taille, bpm, tonalite, cree)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, genre, titre || null, m.id, nom, stored.storedAs, stored.size,
    clean(String(req.query.bpm || ''), 10), clean(String(req.query.tonalite || ''), 20), now());
    if (genre === 'pochette') for (const f of all("SELECT * FROM as_fichiers WHERE genre = 'pochette' AND id != ?", lastInsertRowid)) supprimerFichier(f);
    res.status(201).json({ id: Number(lastInsertRowid) });
  }));

  // Réserver une prod (« je la prends »), la rendre, ou changer ses infos.
  app.put('/api/artsolidaire/fichiers/:id', (req, res) => {
    const { m, gerant: g } = ecrivain(req);
    const f = get('SELECT * FROM as_fichiers WHERE id = ?', id(req.params.id));
    if (!f) throw new HttpError(404, 'Fichier introuvable.');
    if (req.body?.reserver === true) {
      if (f.genre !== 'prod') throw new HttpError(400, 'Seule une prod se réserve.');
      if (f.reserve_par && f.reserve_par !== m.id) throw new HttpError(409, 'Cette prod est déjà prise.');
      run('UPDATE as_fichiers SET reserve_par = ? WHERE id = ?', m.id, f.id);
    } else if (req.body?.reserver === false) {
      if (f.reserve_par !== m.id && !g) throw new HttpError(403, 'Seul celui qui l\'a prise, ou le gérant, la rend.');
      run('UPDATE as_fichiers SET reserve_par = NULL WHERE id = ?', f.id);
    } else {
      if (f.membre_id !== m.id && !g) throw new HttpError(403, 'Seul celui qui l\'a déposé, ou le gérant, le modifie.');
      run('UPDATE as_fichiers SET nom = ?, bpm = ?, tonalite = ? WHERE id = ?', clean(req.body?.nom, 200) || f.nom,
        clean(String(req.body?.bpm ?? f.bpm), 10), clean(String(req.body?.tonalite ?? f.tonalite), 20), f.id);
    }
    res.json({ ok: true });
  });
  app.delete('/api/artsolidaire/fichiers/:id', (req, res) => {
    const { m, gerant: g } = ecrivain(req);
    const f = get('SELECT * FROM as_fichiers WHERE id = ?', id(req.params.id));
    if (!f) throw new HttpError(404, 'Fichier introuvable.');
    if (f.membre_id !== m.id && !g) throw new HttpError(403, 'Seul celui qui l\'a déposé, ou le gérant, le supprime.');
    run('UPDATE as_titres SET prod_id = NULL WHERE prod_id = ?', f.id);
    supprimerFichier(f);
    res.json({ ok: true });
  });
  // Les prods d'un coup, en .zip écrit au fil de l'envoi : celles que la page affiche (?ids=), ou toutes.
  app.get('/api/artsolidaire/prods.zip', wrap(async (req, res) => {
    membre(req);
    const ids = new Set(String(req.query.ids || '').split(',').map(id).filter(Boolean));
    const prods = all("SELECT * FROM as_fichiers WHERE genre = 'prod' ORDER BY cree").filter((f) => !ids.size || ids.has(f.id));
    if (!prods.length) throw new HttpError(404, 'Aucune prod à télécharger.');
    const vus = new Map(); // deux prods au même nom : la seconde prend un numéro
    const entries = prods.map((f) => {
      const nom = zipName(f.nom), n = (vus.get(nom.toLowerCase()) || 0) + 1;
      vus.set(nom.toLowerCase(), n);
      return { name: n > 1 ? nom.replace(/(\.[^.]*)?$/, ` (${n})$1`) : nom, path: path.join(dir, f.stored_as) };
    });
    res.writeHead(200, { 'Content-Type': 'application/zip', 'Cache-Control': 'private, no-store',
      'Content-Disposition': `attachment; filename="prods.zip"; filename*=UTF-8''${encodeURIComponent(zipName(`${projet().nom} - prods`))}.zip` });
    await writeZip(res, entries).catch((error) => res.destroy(error));
  }));
  // Écoute (avec avance rapide) ou téléchargement : la clé passe dans l'adresse (?k=) pour la balise <audio>.
  app.get('/api/artsolidaire/fichiers/:id', (req, res) => {
    membre(req);
    const f = get('SELECT * FROM as_fichiers WHERE id = ?', id(req.params.id));
    if (!f) throw new HttpError(404, 'Fichier introuvable.');
    const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
    // Seuls l'audio et la pochette (vérifiée au dépôt) s'ouvrent dans la page : le reste part en téléchargement (une page
    // .html déposée ne doit pas s'exécuter ici).
    const affichable = /\.(mp3|wav|m4a|aac|ogg|flac|aiff?)$/i.test(f.nom) || (f.genre === 'pochette' && IMAGE.test(f.nom));
    if (req.query.dl || !affichable) return res.download(path.join(dir, f.stored_as), f.nom, { headers });
    res.type(path.extname(f.nom)).sendFile(path.join(dir, f.stored_as), { headers });
  });

  // Tracklist : le gérant crée, modifie, range et retire les titres.
  const champsTitre = (b, avant = {}) => {
    const prod = b?.prod_id === undefined ? (avant.prod_id ?? null) : id(b.prod_id) || null;
    if (prod && !get("SELECT 1 FROM as_fichiers WHERE id = ? AND genre = 'prod'", prod)) throw new HttpError(404, 'Prod introuvable.');
    return [clean(b?.nom, 120) || avant.nom || 'Sans titre', ETATS.includes(b?.etat) ? b.etat : (avant.etat || 'idee'),
      b?.artistes === undefined ? (avant.artistes || '') : clean(b.artistes, 300), prod,
      b?.note === undefined ? (avant.note || '') : clean(b.note, 2000)];
  };
  app.post('/api/artsolidaire/titres', (req, res) => {
    gerant(req);
    const ordre = (get('SELECT MAX(ordre) AS o FROM as_titres')?.o || 0) + 1;
    const { lastInsertRowid } = run('INSERT INTO as_titres (nom, etat, artistes, prod_id, note, ordre, cree) VALUES (?, ?, ?, ?, ?, ?, ?)', ...champsTitre(req.body), ordre, now());
    res.status(201).json({ id: Number(lastInsertRowid) });
  });
  app.put('/api/artsolidaire/titres/ordre', (req, res) => {
    gerant(req);
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(id) : [];
    transaction(() => ids.forEach((t, i) => run('UPDATE as_titres SET ordre = ? WHERE id = ?', i + 1, t)));
    res.json({ ok: true });
  });
  app.put('/api/artsolidaire/titres/:id', (req, res) => {
    gerant(req);
    const t = get('SELECT * FROM as_titres WHERE id = ?', id(req.params.id));
    if (!t) throw new HttpError(404, 'Titre introuvable.');
    run('UPDATE as_titres SET nom = ?, etat = ?, artistes = ?, prod_id = ?, note = ? WHERE id = ?', ...champsTitre(req.body, t), t.id);
    res.json({ ok: true });
  });
  app.delete('/api/artsolidaire/titres/:id', (req, res) => {
    gerant(req);
    const t = id(req.params.id);
    for (const f of all("SELECT * FROM as_fichiers WHERE titre_id = ? AND genre != 'prod'", t)) supprimerFichier(f);
    run('UPDATE as_fichiers SET titre_id = NULL WHERE titre_id = ?', t);
    run('DELETE FROM as_titres WHERE id = ?', t);
    res.json({ ok: true });
  });

  // Calendrier : le gérant pose et retire les dates clés.
  app.post('/api/artsolidaire/dates', (req, res) => {
    gerant(req);
    const jour = clean(req.body?.jour, 10), quoi = clean(req.body?.quoi, 200);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(jour) || !quoi) throw new HttpError(400, 'Il faut une date et ce qu\'il se passe.');
    const { lastInsertRowid } = run('INSERT INTO as_dates (jour, quoi) VALUES (?, ?)', jour, quoi);
    res.status(201).json({ id: Number(lastInsertRowid) });
  });
  app.delete('/api/artsolidaire/dates/:id', (req, res) => {
    gerant(req);
    run('DELETE FROM as_dates WHERE id = ?', id(req.params.id));
    res.json({ ok: true });
  });

  // Annonces : seul le compte Art Solidaire (ou un admin ONIRIQUE entré à son nom) publie, épingle et efface.
  app.post('/api/artsolidaire/messages', (req, res) => {
    const { m, gerant: g } = ecrivain(req);
    if (!g) throw new HttpError(403, 'Seul le compte Art Solidaire publie des annonces.');
    rateLimit(`artsolidaire-msg:${m.id}`, 20, 60_000);
    const texte = clean(req.body?.texte, 2000);
    if (!texte) throw new HttpError(400, 'Message vide.');
    const { lastInsertRowid } = run('INSERT INTO as_messages (membre_id, texte, cree) VALUES (?, ?, ?)', m.id, texte, now());
    res.status(201).json({ id: Number(lastInsertRowid) });
  });
  app.put('/api/artsolidaire/messages/:id', (req, res) => {
    gerant(req);
    run('UPDATE as_messages SET epingle = ? WHERE id = ?', req.body?.epingle ? 1 : 0, id(req.params.id));
    res.json({ ok: true });
  });
  app.delete('/api/artsolidaire/messages/:id', (req, res) => {
    gerant(req);
    const msg = get('SELECT * FROM as_messages WHERE id = ?', id(req.params.id));
    if (!msg) throw new HttpError(404, 'Message introuvable.');
    run('DELETE FROM as_messages WHERE id = ?', msg.id);
    res.json({ ok: true });
  });
}
