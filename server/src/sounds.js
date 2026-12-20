// « ONIRIQUE CLOUD » : l'espace des membres ONIRIQUE (et des fondateurs) pour leur musique en cours, façon [untitled].
// Des projets, des titres et leurs versions successives, des liens d'écoute privés (mot de passe, date de fin,
// téléchargement au choix), les écoutes comptées et des commentaires placés à un moment du titre.
// Les fichiers vont dans data/sounds/ ; chaque membre a un quota, et plus rien n'entre quand le disque est plein à 80 %.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { db, get, all, run, now, setting, setSetting, transaction } from './db.js';
import { HttpError, rateLimit, optionalUser, hashPassword, verifyPassword, can, canSql, signedUntil } from './auth.js';
import { sendMail } from './mail.js';
import { escapeHtml } from './mailtemplate.js';
import { textImage } from './linkpage.js';
import { push, wants, prefsOf } from './push.js';
import { mailDraft, packMailHtml } from './packmail.js';
import { mountBeatStore, offersOf, filesOf, sellerView, licensesOf, licensePricesOf, payMethods } from './beatstore.js';
import { mountPackSend, recipientFor, trackRecipient, coverPalette } from './packsend.js';
import { writeZip, zipName, zipSize } from './zipstream.js';
import { mountBeatTube } from './beattube.js';
import { mountBeatScan, queueScan, scansOf, scanConfigured } from './beatscan.js';
import { nextPosition, firstPosition, shareItems } from './platforms.js'; // la fin d'une playlist compte aussi ses titres Spotify, Deezer, Apple Music

db.exec(`
CREATE TABLE IF NOT EXISTS sound_projects (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  cover      TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sound_tracks (
  id         INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES sound_projects(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  position   INTEGER NOT NULL DEFAULT 0,
  current_id INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sound_versions (
  id         INTEGER PRIMARY KEY,
  track_id   INTEGER NOT NULL REFERENCES sound_tracks(id) ON DELETE CASCADE,
  filename   TEXT NOT NULL,
  stored_as  TEXT NOT NULL,
  mime       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  duration   REAL NOT NULL DEFAULT 0,
  peaks      TEXT NOT NULL DEFAULT '[]',
  note       TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sound_links (
  id            INTEGER PRIMARY KEY,
  token         TEXT NOT NULL UNIQUE,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id    INTEGER REFERENCES sound_projects(id) ON DELETE CASCADE,
  track_id      INTEGER REFERENCES sound_tracks(id) ON DELETE CASCADE,
  label         TEXT NOT NULL DEFAULT '',
  password_hash TEXT,
  expires_at    INTEGER,
  download      INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sound_plays (
  link_id    INTEGER NOT NULL REFERENCES sound_links(id) ON DELETE CASCADE,
  track_id   INTEGER NOT NULL REFERENCES sound_tracks(id) ON DELETE CASCADE,
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sound_plays_by_link ON sound_plays (link_id, track_id);
CREATE TABLE IF NOT EXISTS sound_comments (
  id         INTEGER PRIMARY KEY,
  track_id   INTEGER NOT NULL REFERENCES sound_tracks(id) ON DELETE CASCADE,
  version_id INTEGER REFERENCES sound_versions(id) ON DELETE SET NULL,
  link_id    INTEGER REFERENCES sound_links(id) ON DELETE SET NULL,
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  author     TEXT NOT NULL,
  at         REAL NOT NULL DEFAULT 0,
  body       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
`);

// Un lien peut n'ouvrir qu'aux personnes connectées à un compte ONIRIQUE.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_links') WHERE name = 'require_account'`).get()) {
  db.exec('ALTER TABLE sound_links ADD COLUMN require_account INTEGER NOT NULL DEFAULT 0');
}
// Où en est un titre : maquette, V1 à V99 ou final ('' : non précisé).
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_tracks') WHERE name = 'stage'`).get()) {
  db.exec(`ALTER TABLE sound_tracks ADD COLUMN stage TEXT NOT NULL DEFAULT ''`);
}
export const STAGE = /^(|maquette|final|v[1-9][0-9]?)$/;
// Le suivi d'une écoute : l'auditeur (son compte, sinon un identifiant gardé par son navigateur), jusqu'où il est allé
// dans le titre et la durée du titre, en secondes.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_plays') WHERE name = 'listener'`).get()) {
  db.exec(`ALTER TABLE sound_plays ADD COLUMN listener TEXT NOT NULL DEFAULT '';
    ALTER TABLE sound_plays ADD COLUMN reached REAL NOT NULL DEFAULT 0;
    ALTER TABLE sound_plays ADD COLUMN length REAL NOT NULL DEFAULT 0;`);
}
// Un commentaire coché « Réglé » : un retour de mix traité (null : encore à régler).
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_comments') WHERE name = 'resolved_at'`).get()) {
  db.exec('ALTER TABLE sound_comments ADD COLUMN resolved_at INTEGER');
}
// Un retour vocal : le fichier enregistré au micro (dans commentsDir), son format et sa durée en secondes.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_comments') WHERE name = 'audio'`).get()) {
  db.exec(`ALTER TABLE sound_comments ADD COLUMN audio TEXT;
    ALTER TABLE sound_comments ADD COLUMN audio_mime TEXT;
    ALTER TABLE sound_comments ADD COLUMN audio_duration REAL NOT NULL DEFAULT 0;`);
}
// Les crédits d'un titre (beatmaker, ingés mix, master, rec) et l'auteur de la pochette d'un projet.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_tracks') WHERE name = 'credits'`).get()) {
  db.exec(`ALTER TABLE sound_tracks ADD COLUMN credits TEXT NOT NULL DEFAULT '{}'`);
}
// Le nom d'artiste affiché pour le projet (« dias7am & Nay »…) ; vide : le nom du compte de l'auteur.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_projects') WHERE name = 'artist'`).get()) {
  db.exec(`ALTER TABLE sound_projects ADD COLUMN artist TEXT NOT NULL DEFAULT ''`);
}
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_projects') WHERE name = 'cover_by'`).get()) {
  db.exec(`ALTER TABLE sound_projects ADD COLUMN cover_by TEXT NOT NULL DEFAULT ''`);
}
export const CREDIT_ROLES = ['feat', 'beat', 'mix', 'master', 'rec'];
// La répartition d'un titre (split sheet) : chaque personne, son rôle, sa part du master et des éditions, en %.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_tracks') WHERE name = 'splits'`).get()) {
  db.exec(`ALTER TABLE sound_tracks ADD COLUMN splits TEXT NOT NULL DEFAULT '[]'`);
}
// Les paroles d'un titre, une ligne par ligne ; « [mm:ss.cc] » en tête d'une ligne la synchronise (format LRC).
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_tracks') WHERE name = 'lyrics'`).get()) {
  db.exec(`ALTER TABLE sound_tracks ADD COLUMN lyrics TEXT NOT NULL DEFAULT ''`);
}
// « À propos de l'artiste » : la fiche d'un membre (photo, texte, lien), affichée à côté de ses projets s'il le choisit.
db.exec(`CREATE TABLE IF NOT EXISTS sound_artists (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  photo TEXT, bio TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '', visible INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL
)`);
// La date de sortie d'un projet (AAAA-MM-JJ, '' : pas de date) : prévue si elle est à venir, passée sinon.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_projects') WHERE name = 'release_date'`).get()) {
  db.exec(`ALTER TABLE sound_projects ADD COLUMN release_date TEXT NOT NULL DEFAULT ''`);
}
// La préparation de la sortie d'un projet : ses tâches (nom, jour par rapport à la sortie, faite ou non) et le choix des
// rappels par e-mail ; « reminded » note les rappels envoyés pour la date en cours (« 2026-11-20:7,1 »).
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_projects') WHERE name = 'plan'`).get()) {
  db.exec(`ALTER TABLE sound_projects ADD COLUMN plan TEXT NOT NULL DEFAULT '';
    ALTER TABLE sound_projects ADD COLUMN reminded TEXT NOT NULL DEFAULT '';`);
}
// Les dossiers d'un membre, et les projets d'autres membres qu'il a enregistrés (par leur lien d'écoute : le lien
// coupé, le projet disparaît de sa page). Un dossier supprimé laisse ses projets à la racine.
db.exec(`
CREATE TABLE IF NOT EXISTS sound_folders (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sound_saves (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  link_id    INTEGER NOT NULL REFERENCES sound_links(id) ON DELETE CASCADE,
  folder_id  INTEGER REFERENCES sound_folders(id) ON DELETE SET NULL,
  pass       TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, link_id)
);
`);
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_projects') WHERE name = 'folder_id'`).get()) {
  db.exec('ALTER TABLE sound_projects ADD COLUMN folder_id INTEGER REFERENCES sound_folders(id) ON DELETE SET NULL');
}
// Un dossier peut être rangé dans un autre (null : à la racine de ONIRIQUE CLOUD).
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_folders') WHERE name = 'parent_id'`).get()) {
  db.exec('ALTER TABLE sound_folders ADD COLUMN parent_id INTEGER REFERENCES sound_folders(id) ON DELETE SET NULL');
}
// Les collaborateurs d'un projet (invités par un lien que l'auteur crée, coupe ou renouvelle) : ils écoutent, ajoutent
// des titres et des versions, modifient noms, étapes, crédits et notes, et le partagent par leurs propres liens d'écoute
// (qui ne s'ouvrent plus s'ils quittent le projet). Supprimer le projet et gérer ses collaborateurs restent à l'auteur ;
// ce qu'ils envoient compte dans son espace.
db.exec(`
CREATE TABLE IF NOT EXISTS sound_collabs (
  project_id INTEGER NOT NULL REFERENCES sound_projects(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, user_id)
);
`);
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_projects') WHERE name = 'invite_token'`).get()) {
  db.exec('ALTER TABLE sound_projects ADD COLUMN invite_token TEXT');
}
// Un collaborateur range lui aussi le projet dans ses propres dossiers (null : à la racine de sa page).
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_collabs') WHERE name = 'folder_id'`).get()) {
  db.exec('ALTER TABLE sound_collabs ADD COLUMN folder_id INTEGER REFERENCES sound_folders(id) ON DELETE SET NULL');
}
// La cloche d'ONIRIQUE CLOUD : ce qui est arrivé aux sons du membre (écoutes, commentaires…) et ce qu'ont fait les
// collaborateurs de ses projets. who : le nom affiché ; text : la suite de la phrase ; seen : déjà vue à l'ouverture.
db.exec(`
CREATE TABLE IF NOT EXISTS sound_notices (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  actor_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  who        TEXT NOT NULL,
  text       TEXT NOT NULL,
  project_id INTEGER REFERENCES sound_projects(id) ON DELETE CASCADE,
  at         INTEGER NOT NULL,
  seen       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS sound_notices_user ON sound_notices (user_id, at);
CREATE TABLE IF NOT EXISTS sound_sheet_rows (
  id         INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES sound_projects(id) ON DELETE CASCADE,
  position   INTEGER NOT NULL DEFAULT 0,
  role       TEXT NOT NULL DEFAULT '',
  member_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name       TEXT NOT NULL DEFAULT '',
  task       TEXT NOT NULL DEFAULT '',
  price      INTEGER,
  status     TEXT NOT NULL DEFAULT 'a_demander',
  deadline   TEXT NOT NULL DEFAULT '',
  note       TEXT NOT NULL DEFAULT '',
  paid       INTEGER NOT NULL DEFAULT 0,
  paid_at    INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sound_sheet_rows_project ON sound_sheet_rows (project_id, position);
`);
// Le tableur des projets : les grades qui y ont accès, et les étapes d'une ligne.
export const SHEET_ROLES = ['vip', 'admin', 'founder'];
export const SHEET_STATUSES = ['a_demander', 'devis', 'accepte', 'envoye', 'rendu'];
const eurosFr = (cents) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
/** Ajoute la notification à chacun (sauf à celui qui a fait le geste) ; on en garde 200 par membre. */
function notice(userIds, kind, { actor = null, who, text, projectId = null }) {
  for (const uid of new Set(userIds)) {
    if (!uid || uid === actor?.id) continue;
    run('INSERT INTO sound_notices (user_id, kind, actor_id, who, text, project_id, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      uid, kind, actor?.id || null, who || (actor && (actor.name || actor.email)) || "Quelqu'un", text, projectId, now());
    run('DELETE FROM sound_notices WHERE user_id = ? AND id NOT IN (SELECT id FROM sound_notices WHERE user_id = ? ORDER BY at DESC, id DESC LIMIT 200)', uid, uid);
  }
}
// L'auteur et les collaborateurs d'un projet.
const membersOf = (pid) => [get('SELECT user_id FROM sound_projects WHERE id = ?', pid)?.user_id,
  ...all('SELECT user_id FROM sound_collabs WHERE project_id = ?', pid).map((c) => c.user_id)];
// Un projet que le membre peut ouvrir : le sien, ou un projet où il est collaborateur (p = sound_projects).
const ACCESS = `(p.kind != 'trash' AND p.trashed_at IS NULL AND (p.user_id = ? OR p.id IN (SELECT project_id FROM sound_collabs WHERE user_id = ?)))`;
// Un lien d'écoute (l = sound_links) dont l'auteur a encore accès au projet : l'auteur du projet ou l'un de ses
// collaborateurs. Celui d'un collaborateur retiré (ou parti) ne s'ouvre plus.
const LINK_OPEN = `EXISTS (SELECT 1 FROM sound_projects lp WHERE lp.id = COALESCE(l.project_id, (SELECT project_id FROM sound_tracks WHERE id = l.track_id))
  AND lp.kind != 'trash' AND lp.trashed_at IS NULL AND (lp.user_id = l.user_id OR lp.id IN (SELECT project_id FROM sound_collabs WHERE user_id = l.user_id)))`;
// Le projet d'un lien et le nom de son auteur (affiché aux auditeurs quand le projet n'a pas de nom d'artiste).
const linkProject = (l) => get(`SELECT p.*, u.name AS author_name, u.avatar AS author_avatar, u.instagram AS author_instagram FROM sound_projects p JOIN users u ON u.id = p.user_id
  WHERE p.id = ?`, l.project_id || get('SELECT project_id FROM sound_tracks WHERE id = ?', l.track_id).project_id);
// La date d'un titre (création, enregistrement…), affichée en badge à côté de son étape ; '' : pas de date.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_tracks') WHERE name = 'day'`).get()) {
  db.exec(`ALTER TABLE sound_tracks ADD COLUMN day TEXT NOT NULL DEFAULT ''`);
}
// L'image de fond d'un projet (sa page et sa page d'écoute), choisie en mode édition.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_projects') WHERE name = 'background'`).get()) {
  db.exec('ALTER TABLE sound_projects ADD COLUMN background TEXT');
}
// La couleur des boutons d'un pack (prix, « Acheter »), choisie par le beatmaker ; '' : celle tirée de la pochette.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_projects') WHERE name = 'button_color'`).get()) {
  db.exec(`ALTER TABLE sound_projects ADD COLUMN button_color TEXT NOT NULL DEFAULT ''`);
}
// Les packs de prods : un projet de beatmaker (kind = 'pack') et le brouillon de son mail ; chaque prod a son BPM, sa
// clé (« C# min »), son prix en centimes et le lien de paiement du beatmaker (0 / '' : pas en vente).
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_projects') WHERE name = 'kind'`).get()) {
  db.exec(`ALTER TABLE sound_projects ADD COLUMN kind TEXT NOT NULL DEFAULT ''`);
  db.exec(`ALTER TABLE sound_projects ADD COLUMN mail TEXT NOT NULL DEFAULT '{}'`);
  db.exec('ALTER TABLE sound_tracks ADD COLUMN bpm INTEGER NOT NULL DEFAULT 0');
  db.exec(`ALTER TABLE sound_tracks ADD COLUMN music_key TEXT NOT NULL DEFAULT ''`);
  db.exec('ALTER TABLE sound_tracks ADD COLUMN price INTEGER NOT NULL DEFAULT 0');
  db.exec(`ALTER TABLE sound_tracks ADD COLUMN buy_url TEXT NOT NULL DEFAULT ''`);
}
// La corbeille : un titre supprimé part dans un projet caché de l'auteur (kind = 'trash'), que ACCESS et LINK_OPEN
// écartent, avec le projet d'où il vient et l'heure de la suppression ; il est effacé pour de bon 30 jours après.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_tracks') WHERE name = 'trashed_at'`).get()) {
  db.exec('ALTER TABLE sound_tracks ADD COLUMN trashed_from INTEGER');
  db.exec('ALTER TABLE sound_tracks ADD COLUMN trashed_at INTEGER');
}
// Un projet supprimé reste en place, marqué (trashed_at) : caché partout, puis effacé 30 jours après.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_projects') WHERE name = 'trashed_at'`).get()) {
  db.exec('ALTER TABLE sound_projects ADD COLUMN trashed_at INTEGER');
}
export const TRASH_DAYS = 30;
// Un son d'un autre membre, ajouté à une playlist depuis un lien enregistré : via_link est ce lien, via_track le titre
// d'origine. Le lien supprimé ou le titre effacé emportent la copie (ON DELETE CASCADE) ; dropRevoked() retire le reste.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_tracks') WHERE name = 'via_link'`).get()) {
  db.exec(`ALTER TABLE sound_tracks ADD COLUMN via_link INTEGER REFERENCES sound_links(id) ON DELETE CASCADE;
    ALTER TABLE sound_tracks ADD COLUMN via_track INTEGER REFERENCES sound_tracks(id) ON DELETE CASCADE;`);
}
// Un son privé : seuls les membres de son projet (auteur et collaborateurs) l'écoutent ; les autres le voient, grisé.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_tracks') WHERE name = 'private'`).get()) {
  db.exec('ALTER TABLE sound_tracks ADD COLUMN private INTEGER NOT NULL DEFAULT 0');
}
/** Le son t (une ligne de sound_tracks) est-il fermé au compte uid ? Une copie dans une playlist suit aussi le son d'origine. */
function lockedFor(t, uid) {
  if (t.private && !(uid && membersOf(t.project_id).includes(uid))) return true;
  const src = t.via_track && get('SELECT project_id, private FROM sound_tracks WHERE id = ?', t.via_track);
  return !!(src && src.private && !(uid && membersOf(src.project_id).includes(uid)));
}
// Ce qu'un membre peut faire d'un projet : un projet classique (''), un pack de prods, ou une playlist (des sons déjà
// dans ONIRIQUE CLOUD, ajoutés par « Ajouter à… » sans être renvoyés).
// covers : un pack de pochettes (coverpacks.js), fait de visuels de la vitrine au lieu de sons.
const KINDS = ['', 'pack', 'playlist', 'covers'];
// La vente des prods, façon BeatStars : les licences de chaque beatmaker (MP3, WAV, Track Stems, Exclusive…), les
// fichiers livrés avec chaque prod, son compte de paiement (Stripe ou PayPal, clés chiffrées), les commandes, et ses
// listes d'adresses pour les mails (importées d'un CSV).
db.exec(`
CREATE TABLE IF NOT EXISTS sound_licenses (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  price      INTEGER NOT NULL,
  files      TEXT NOT NULL DEFAULT '[]',
  terms      TEXT NOT NULL DEFAULT '',
  exclusive  INTEGER NOT NULL DEFAULT 0,
  position   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sound_deliverables (
  track_id   INTEGER NOT NULL REFERENCES sound_tracks(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  filename   TEXT NOT NULL,
  stored_as  TEXT NOT NULL,
  mime       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (track_id, kind)
);
CREATE TABLE IF NOT EXISTS sound_sellers (
  user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  provider   TEXT NOT NULL DEFAULT '',
  client_id  TEXT NOT NULL DEFAULT '',
  secret     TEXT,
  sandbox    INTEGER NOT NULL DEFAULT 0,
  account    TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sound_orders (
  id           INTEGER PRIMARY KEY,
  token        TEXT NOT NULL UNIQUE,
  seller_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  track_id     INTEGER REFERENCES sound_tracks(id) ON DELETE SET NULL,
  link_id      INTEGER REFERENCES sound_links(id) ON DELETE SET NULL,
  track_title  TEXT NOT NULL,
  artist       TEXT NOT NULL,
  license      TEXT NOT NULL,
  amount       INTEGER NOT NULL,
  currency     TEXT NOT NULL DEFAULT 'eur',
  provider     TEXT NOT NULL,
  sandbox      INTEGER NOT NULL DEFAULT 0,
  provider_ref TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'pending',
  buyer_email  TEXT NOT NULL DEFAULT '',
  buyer_name   TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL,
  paid_at      INTEGER
);
CREATE INDEX IF NOT EXISTS sound_orders_by_seller ON sound_orders (seller_id, created_at);
CREATE TABLE IF NOT EXISTS sound_mail_lists (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  emails     TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);
`);
// Une prod en vente (licences du beatmaker), et vendue en exclusivité : alors plus personne ne peut l'acheter.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_tracks') WHERE name = 'for_sale'`).get()) {
  db.exec('ALTER TABLE sound_tracks ADD COLUMN for_sale INTEGER NOT NULL DEFAULT 0');
  db.exec('ALTER TABLE sound_tracks ADD COLUMN sold INTEGER NOT NULL DEFAULT 0');
}
// Le prix de chaque licence pour une prod, quand il change de celui du beatmaker : { idLicence: centimes, 0 : pas proposée }.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_tracks') WHERE name = 'license_prices'`).get()) {
  db.exec(`ALTER TABLE sound_tracks ADD COLUMN license_prices TEXT NOT NULL DEFAULT '{}'`);
}
// Le modèle de contrat de licence du beatmaker (voir beatstore.js).
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_sellers') WHERE name = 'contract'`).get()) {
  db.exec(`ALTER TABLE sound_sellers ADD COLUMN contract TEXT NOT NULL DEFAULT '{}'`);
}
// Le webhook Stripe du beatmaker : seul lui confirme qu'une commande est payée.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_sellers') WHERE name = 'webhook_secret'`).get()) {
  db.exec('ALTER TABLE sound_sellers ADD COLUMN webhook_secret TEXT');
  db.exec(`ALTER TABLE sound_sellers ADD COLUMN webhook_id TEXT NOT NULL DEFAULT ''`);
}
// Une liste de contacts partagée par un fondateur avec tous les membres ONIRIQUE (par exemple « CSV ARTISTES BY ONIRIQUE »).
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_mail_lists') WHERE name = 'shared'`).get()) {
  db.exec('ALTER TABLE sound_mail_lists ADD COLUMN shared INTEGER NOT NULL DEFAULT 0');
}
// PayPal à côté de Stripe : un beatmaker peut brancher les deux, l'acheteur choisit. Un compte PayPal branché avant
// (dans les colonnes de Stripe) est déplacé dans les siennes.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_sellers') WHERE name = 'paypal_secret'`).get()) {
  db.exec(`ALTER TABLE sound_sellers ADD COLUMN paypal_client_id TEXT NOT NULL DEFAULT ''`);
  db.exec('ALTER TABLE sound_sellers ADD COLUMN paypal_secret TEXT');
  db.exec('ALTER TABLE sound_sellers ADD COLUMN paypal_sandbox INTEGER NOT NULL DEFAULT 0');
  db.exec(`UPDATE sound_sellers SET paypal_client_id = client_id, paypal_secret = secret, paypal_sandbox = sandbox,
    provider = '', client_id = '', secret = NULL, sandbox = 0, account = '' WHERE provider = 'paypal'`);
}
// Un compte Stripe branché par « Se connecter avec Stripe » (Stripe Connect, acct_…) : pas de clé du beatmaker, la
// plateforme parle en son nom (beatstore.js).
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_sellers') WHERE name = 'connect_account'`).get()) {
  db.exec(`ALTER TABLE sound_sellers ADD COLUMN connect_account TEXT NOT NULL DEFAULT ''`);
}
// La vidéo YouTube d'une prod (beattube.js) : un titre à elle (sinon le modèle) et une image à elle (sinon la pochette du pack).
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_tracks') WHERE name = 'video_title'`).get()) {
  db.exec(`ALTER TABLE sound_tracks ADD COLUMN video_title TEXT NOT NULL DEFAULT '';
    ALTER TABLE sound_tracks ADD COLUMN video_cover TEXT;`);
}
// Le compte relié par Connect au moment de l'achat : une commande se vérifie là où elle a été faite.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_orders') WHERE name = 'connect_account'`).get()) {
  db.exec(`ALTER TABLE sound_orders ADD COLUMN connect_account TEXT NOT NULL DEFAULT ''`);
}
// Le tag du producteur : un son court, un par beatmaker, proposé sur tous ses packs à qui veut collaborer.
db.exec(`CREATE TABLE IF NOT EXISTS sound_tags (
  user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  filename   TEXT NOT NULL,
  stored_as  TEXT NOT NULL,
  mime       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  created_at INTEGER NOT NULL
)`);
// Le jour où l'auteur a publié son pack (ses abonnés ont été prévenus).
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_projects') WHERE name = 'published_at'`).get()) {
  db.exec(`ALTER TABLE sound_projects ADD COLUMN published_at INTEGER`);
}
// Les sommes reversées par ONIRIQUE aux beatmakers dont elle a encaissé les ventes, et leurs demandes de versement.
db.exec(`CREATE TABLE IF NOT EXISTS sound_payouts (
  id         INTEGER PRIMARY KEY,
  seller_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount     INTEGER NOT NULL,
  founder_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
)`);
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sound_sellers') WHERE name = 'payout_asked_at'`).get()) {
  db.exec(`ALTER TABLE sound_sellers ADD COLUMN payout_asked_at INTEGER`);
}
/** « c#m », « Bb minor », « F majeur »… → « C# min », « Bb min », « F maj » ; null si ce n'est pas une tonalité. */
export function musicKey(value) {
  const m = /^([a-g])\s*(#|♯|b|♭)?\s*(m|min|minor|mineur|maj|major|majeur)?$/i.exec(String(value || '').trim());
  if (!m) return null;
  return m[1].toUpperCase() + (m[2] ? (/[#♯]/.test(m[2]) ? '#' : 'b') : '') + (/^(m|min)/i.test(m[3] || '') && !/^maj/i.test(m[3]) ? ' min' : ' maj');
}
/** Le titre d'une prod d'après son fichier, son BPM (« 140bpm ») et sa clé (« C#min », « Am ») s'ils y sont. */
export function prodFromFilename(name) {
  let title = String(name).replace(/\.[a-z0-9]{2,5}$/i, '');
  let bpm = 0, key = '';
  title = title.replace(/(\d{2,3})\s*bpm|bpm\s*(\d{2,3})/i, (all, a, b) => { const n = Number(a || b); if (n < 40 || n > 300) return all; bpm = n; return ' '; });
  const sep = '(^|[\\s_\\-.()\\[\\]])';
  title = title.replace(new RegExp(sep + '([a-g](?:#|♯|b|♭)?)\\s?(minor|min|major|maj|mineur|majeur|m)(?=$|[\\s_\\-.()\\[\\]])', 'i'), (all, before, note, mode) => {
    // « Am » seul n'est une clé qu'en majuscule et à côté d'un BPM (« I Am Legend » garde son titre).
    if (key || (mode.toLowerCase() === 'm' && (note[0] !== note[0].toUpperCase() || (!bpm && note.length === 1)))) return all;
    key = musicKey(note + mode); return before + ' ';
  });
  title = title.replace(/_+/g, ' ').replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/(\s*[-–|·]\s*){2,}/g, ' - ')
    .replace(/^[\s\-–|·]+|[\s\-–|·]+$/g, '').replace(/\s+/g, ' ').trim();
  return { title: title || String(name).replace(/\.[a-z0-9]{2,5}$/i, ''), bpm, key };
}
const isDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z'))
  && new Date(value + 'T00:00:00Z').toISOString().startsWith(value);

export const soundsDir = path.join(config.dataDir, 'sounds');
fs.mkdirSync(soundsDir, { recursive: true });
// Les retours vocaux, à part des sons : le ménage de soundsDir ne les connaît pas.
const commentsDir = path.join(config.dataDir, 'sound-comments');
fs.mkdirSync(commentsDir, { recursive: true });
const MAX_VOICE = 12 * 1024 * 1024; // une dizaine de minutes au micro

const MAX_FILE = 500 * 1024 * 1024;
export const FREE_TRACKS = 30;
const GB = 1024 ** 3;
const str = (value, max = 200) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const id = (value) => (Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0);

/** Le quota de chaque membre (en Go) et le remplissage du disque au-delà duquel plus rien n'entre, réglables par un fondateur. */
export const quotaBytes = () => setting('sounds_quota_gb', 10) * GB;
const diskMax = () => setting('sounds_disk_max', 0.8);

/** Le disque du serveur : taille et place occupée. */
function disk() {
  const s = fs.statfsSync(config.dataDir);
  const total = s.blocks * s.bsize;
  return { total, used: total - s.bavail * s.bsize };
}
// Les versions et les fichiers livrés avec les prods comptent dans l'espace du membre (pas ceux de la corbeille).
// Un fichier présent dans plusieurs projets ne compte qu'une fois.
export const usedBy = (userId) => get(`SELECT COALESCE(SUM(size), 0) AS n FROM (SELECT DISTINCT v.stored_as, v.size FROM sound_versions v JOIN sound_tracks t ON t.id = v.track_id
  JOIN sound_projects p ON p.id = t.project_id WHERE p.user_id = ? AND p.kind != 'trash' AND p.trashed_at IS NULL AND t.via_link IS NULL)`, userId).n + get(`SELECT COALESCE(SUM(d.size), 0) AS n FROM sound_deliverables d
  JOIN sound_tracks t ON t.id = d.track_id JOIN sound_projects p ON p.id = t.project_id WHERE p.user_id = ? AND p.kind != 'trash' AND p.trashed_at IS NULL`, userId).n;

/** Le format d'un fichier audio, lu sur ses premiers octets : WAV, AIFF, FLAC, MP3, OGG ou M4A. */
export function audioType(head) {
  const at = (start, end) => head.toString('latin1', start, end);
  if (at(0, 4) === 'RIFF' && at(8, 12) === 'WAVE') return 'audio/wav';
  if (at(0, 4) === 'FORM' && ['AIFF', 'AIFC'].includes(at(8, 12))) return 'audio/aiff';
  if (at(0, 4) === 'fLaC') return 'audio/flac';
  if (at(0, 4) === 'OggS') return 'audio/ogg';
  if (at(4, 8) === 'ftyp') return 'audio/mp4';
  if (at(0, 3) === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  return null;
}

// Les adresses des fichiers audio sont signées et valables quelques heures : un lecteur <audio> n'envoie pas de jeton.
let key = null; // lue une fois : elle ne change jamais
function signKey() {
  key ||= setting('sounds_key', null);
  if (!key) { key = crypto.randomBytes(32).toString('hex'); setSetting('sounds_key', key); }
  return key;
}
const sign = (text) => crypto.createHmac('sha256', signKey()).update(text).digest('base64url');
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
// Un téléchargement depuis un lien d'écoute porte ce lien (l), pour prévenir celui qui l'a partagé, et le destinataire du
// mail qui l'a amené là (r), pour son suivi, et le compte connecté qui télécharge (u), pour son nom et sa photo.
function audioUrl(versionId, download = false, linkId = 0, r = '', userId = 0) {
  const e = signedUntil(), d = download ? 1 : 0, l = download ? linkId : 0, rr = l ? r : '', u = l ? userId || 0 : 0;
  return `/api/sounds/audio/${versionId}?e=${e}&d=${d}${l ? `&l=${l}` : ''}${rr ? `&r=${rr}` : ''}${u ? `&u=${u}` : ''}&s=${sign(`${versionId}.${e}.${d}${l ? `.${l}` : ''}${rr ? `.r${rr}` : ''}${u ? `.u${u}` : ''}`)}`;
}
// Le HM (hm.js) : un son du CLOUD y entre par l'adresse signée que son auteur écoute (elle prouve son accès), puis chaque
// participant en reçoit une adresse fraîche.
// grace : une adresse expirée depuis moins que ça est encore acceptée (CLOUD resté ouvert des heures dans l'application).
export function signedVersion(url, grace = 0) {
  const m = /^\/api\/sounds\/audio\/(\d+)\?e=(\d+)&d=0&s=([\w-]+)$/.exec(String(url));
  return m && Number(m[2]) > now() - grace && same(m[3], sign(`${m[1]}.${m[2]}.0`)) ? Number(m[1]) : null;
}
export function versionAudio(vid) {
  const v = get('SELECT id, duration, peaks FROM sound_versions WHERE id = ?', vid);
  return v && { url: audioUrl(v.id), duration: v.duration, peaks: JSON.parse(v.peaks || '[]') };
}
// Le laissez-passer d'un lien protégé, rendu une fois le mot de passe donné.
const passFor = (link) => sign(`link.${link.id}.${link.password_hash}`);

const versionView = (v, i, download) => ({
  id: v.id, n: i + 1, filename: v.filename, size: v.size, duration: v.duration, peaks: JSON.parse(v.peaks), note: v.note,
  createdAt: v.created_at, url: audioUrl(v.id), downloadUrl: download ? audioUrl(v.id, true) : null,
});
// Un retour vocal se lit par une adresse signée, comme les sons : un lecteur <audio> n'envoie pas de jeton.
const commentAudioUrl = (cid) => { const e = signedUntil(); return `/api/sounds/comment-audio/${cid}?e=${e}&s=${sign(`comment.${cid}.${e}`)}`; };
const commentView = (c) => ({ id: c.id, trackId: c.track_id, versionId: c.version_id, author: c.author, at: c.at, body: c.body, createdAt: c.created_at, resolved: !!c.resolved_at,
  voice: c.audio ? { url: commentAudioUrl(c.id), duration: c.audio_duration || 0 } : null });
const media = (name) => (name ? `/api/media/${name}` : null);
const MAX_TAG = 10 * 1024 * 1024;
/** Le tag d'un producteur : son nom et un lien signé de six heures (lecture et téléchargement) ; null s'il n'en a pas. */
function tagOf(userId) {
  const g = get('SELECT filename FROM sound_tags WHERE user_id = ?', userId), e = signedUntil();
  return g ? { filename: g.filename, url: `/api/sounds/tag/${userId}?e=${e}&s=${sign(`tag.${userId}.${e}`)}` } : null;
}
/** Le tag du producteur d'une prod de pack (sound_tags) ; null hors pack ou sans tag. */
const packTag = (v) => get(`SELECT g.* FROM sound_tracks t JOIN sound_projects p ON p.id = t.project_id
  JOIN sound_tags g ON g.user_id = p.user_id WHERE t.id = ? AND p.kind = 'pack'`, v.track_id) || null;
// Le tag revient au début puis toutes les 30 secondes, sur toute la prod ; le résultat est un MP3 320 kbit/s gardé
// jusqu'au prochain démarrage (sweepSounds). Le fichier propre ne se récupère qu'en achetant une licence.
const taggedDir = path.join(config.dataDir, 'sounds-tagues');
export const TAG_FILTER = '[0:a]aresample=44100,aformat=channel_layouts=stereo[b];'
  + '[1:a]aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur=30,aloop=loop=-1:size=1323000[t];'
  + '[b][t]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[m]';
export async function taggedFile(beat, tag, name) {
  const out = path.join(taggedDir, `${name}.mp3`);
  if (fs.existsSync(out)) return out;
  fs.mkdirSync(taggedDir, { recursive: true });
  const temporary = `${out}.${crypto.randomBytes(6).toString('hex')}.mp3`; // deux demandes à la fois : jamais de fichier à moitié écrit
  await new Promise((resolve, reject) => execFile('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', beat, '-i', tag,
    '-filter_complex', TAG_FILTER, '-map', '[m]', '-c:a', 'libmp3lame', '-b:a', '320k', temporary], { timeout: 5 * 60_000 },
  (error, _out, stderr) => {
    if (!error) return resolve();
    fs.rmSync(temporary, { force: true });
    reject(new Error(String(stderr || error.message).trim().slice(-300)));
  }));
  fs.renameSync(temporary, out);
  return out;
}
// La fiche artiste d'un membre ; sans lien choisi, sa page de liens ONIRIQUE s'il en a une. Une fiche masquée n'est
// montrée qu'à son auteur (pour la modifier).
function aboutOf(userId, mine) {
  const a = get('SELECT * FROM sound_artists WHERE user_id = ?', userId);
  if (!a ? !mine : !a.visible && !mine) return null;
  const handle = get('SELECT handle FROM link_pages WHERE user_id = ?', userId)?.handle;
  return { photo: media(a?.photo), bio: a?.bio || '', link: a?.link || '', visible: a ? !!a.visible : false,
    linkPage: handle ? `${config.linksUrl}/${handle}` : null, profile: profileHandle(userId) };
}
// Les fiches affichées des collaborateurs d'un projet, sous celle de l'auteur.
const aboutsOf = (people) => people.map((u) => { const a = aboutOf(u.id, false); return a && { ...a, name: u.name || 'ONIRIQUE' }; }).filter(Boolean);
// Ce que disent les écoutes d'un titre : auditeurs différents, part écoutée en moyenne, écoutes menées au bout et, pour
// chaque dixième du titre, la part des écoutes encore là. Les écoutes d'avant ce suivi ne comptent que dans le total.
function listenStats(rows) {
  const who = new Set(rows.map((r) => r.listener).filter(Boolean));
  const parts = rows.filter((r) => r.length > 0).map((r) => Math.min(1, r.reached / r.length));
  const share = (test) => (parts.length ? parts.filter(test).length / parts.length : null);
  return { listeners: who.size, followed: parts.length, average: parts.length ? parts.reduce((s, x) => s + x, 0) / parts.length : null,
    complete: share((x) => x >= 0.9), curve: parts.length ? Array.from({ length: 10 }, (_, i) => share((x) => x >= (i + 1) / 10 - 0.02)) : [] };
}
const planOf = (row) => { try { return row.plan ? JSON.parse(row.plan) : null; } catch { return null; } };
/** Le plan de sortie envoyé par le membre : 40 tâches au plus, chacune à un jour donné autour de la sortie. */
function planIn(body) {
  if (body === null) return '';
  if (!body || !Array.isArray(body.items) || body.items.length > 40) throw new HttpError(400, 'Préparation de la sortie : 40 tâches au plus.');
  const items = body.items.map((x) => ({ label: str(x?.label, 100), note: str(x?.note, 160), days: Math.max(-365, Math.min(365, Math.round(Number(x?.days) || 0))), done: !!x?.done }))
    .filter((x) => x.label);
  return JSON.stringify({ items, remind: body.remind !== false });
}
const splitsOf = (row) => { try { return JSON.parse(row.splits || '[]'); } catch { return []; } };
/** La répartition envoyée par le membre : 20 personnes au plus, des parts de 0 à 100 % qui ne dépassent pas 100 % en tout. */
function splitsIn(list) {
  if (!Array.isArray(list) || list.length > 20) throw new HttpError(400, 'Répartition : 20 personnes au plus.');
  const share = (value) => {
    const n = Math.round(Number(String(value ?? '').replace(',', '.') || 0) * 100) / 100;
    if (!(n >= 0 && n <= 100)) throw new HttpError(400, 'Répartition : une part va de 0 à 100 %.');
    return n;
  };
  const rows = list.map((r) => ({ name: str(r?.name, 80), role: str(r?.role, 60), master: share(r?.master), publishing: share(r?.publishing) })).filter((r) => r.name);
  for (const [k, label] of [['master', 'du master'], ['publishing', 'des éditions']]) {
    if (rows.reduce((sum, r) => sum + r[k], 0) > 100.001) throw new HttpError(400, `Répartition : les parts ${label} dépassent 100 %.`);
  }
  return rows;
}
const creditsOf = (row) => { try { return JSON.parse(row.credits || '{}'); } catch { return {}; } };
// handle : l'adresse de sa page de profil (profiles.js), pour rendre son nom cliquable ; null s'il n'en a pas.
const profileHandle = (userId) => get('SELECT handle FROM user_profiles WHERE user_id = ?', userId)?.handle || null;
const person = (u) => ({ id: u.id, name: u.name || 'ONIRIQUE', avatar: media(u.avatar), handle: profileHandle(u.id) });
// Un lien vers tout un pack de covers s'ouvre sur /covers ; les autres sur /ecoute (les deux mènent à la même page).
const sharePath = (l) => (!l.track_id && get('SELECT kind FROM sound_projects WHERE id = ?', l.project_id)?.kind === 'covers' ? 'covers' : 'ecoute');
const linkView = (l) => ({
  id: l.id, url: `${config.siteUrl}/${sharePath(l)}?t=${l.token}`, projectId: l.project_id, trackId: l.track_id, label: l.label,
  password: !!l.password_hash, expiresAt: l.expires_at, download: !!l.download, requireAccount: !!l.require_account, createdAt: l.created_at,
});

// Tout un projet dans un .zip : chaque titre dans son dossier avec toutes ses versions et ses paroles, la pochette, et
// une fiche texte qui reprend les crédits, la répartition, les notes de version et les retours (en UTF-8 marqué, pour
// que les accents s'affichent dans tous les éditeurs).
function projectZip(p) {
  const folder = zipName(p.title), entries = [], pct = (n) => `${String(n).replace('.', ',')} %`;
  const info = [p.title.toUpperCase(), p.artist ? `Artiste : ${p.artist}` : '', p.release_date ? `Date de sortie : ${p.release_date.split('-').reverse().join('/')}` : '',
    p.cover_by ? `Pochette : ${p.cover_by}` : '', ''].filter((line, i) => line || i === 4);
  if (p.cover) {
    const file = path.join(config.mediaDir, path.basename(p.cover));
    if (fs.existsSync(file)) entries.push({ name: `${folder}/Pochette${path.extname(file)}`, path: file });
  }
  const labels = { feat: 'Feat.', beat: 'Beatmaker', mix: 'Ingé mix', master: 'Ingé master', rec: 'Ingé rec' };
  all('SELECT * FROM sound_tracks WHERE project_id = ? AND via_link IS NULL ORDER BY position, id', p.id).forEach((t, i) => {
    const dir = `${folder}/${String(i + 1).padStart(2, '0')} - ${zipName(t.title)}`, credits = creditsOf(t);
    const versions = all('SELECT * FROM sound_versions WHERE track_id = ? ORDER BY id', t.id);
    versions.forEach((v, n) => {
      const file = path.join(soundsDir, v.stored_as);
      if (fs.existsSync(file)) entries.push({ name: `${dir}/v${n + 1} - ${zipName(v.filename)}`, path: file });
    });
    if (t.lyrics) entries.push({ name: `${dir}/Paroles.txt`, data: Buffer.from('﻿' + t.lyrics.replace(/\n/g, '\r\n')) });
    const comments = all('SELECT * FROM sound_comments WHERE track_id = ? ORDER BY at', t.id);
    const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    info.push(`${i + 1}. ${t.title}${credits.feat ? ` (feat. ${credits.feat})` : ''}${t.stage ? ` · ${t.stage.toUpperCase()}` : ''}`,
      ...Object.entries(labels).filter(([k]) => k !== 'feat' && credits[k]).map(([k, label]) => `   ${label} : ${credits[k]}`),
      ...splitsOf(t).map((r) => `   Part de ${r.name}${r.role ? ` (${r.role})` : ''} : master ${pct(r.master)}, éditions ${pct(r.publishing)}`),
      ...versions.map((v, n) => `   v${n + 1}${v.id === t.current_id ? ' (en avant)' : ''} : ${v.filename}${v.note ? ` · ${v.note}` : ''}`),
      ...comments.map((c) => `   ${c.resolved_at ? '[réglé] ' : ''}${clock(c.at)} ${c.author} : ${c.body}`), '');
  });
  entries.unshift({ name: `${folder}/Infos du projet.txt`, data: Buffer.from('﻿' + info.join('\r\n')) });
  return entries;
}

// Un même fichier peut servir à plusieurs titres (« Ajouter à… ») : il n'est effacé qu'une fois plus utilisé nulle part.
function removeVersionFiles(rows) {
  for (const r of rows) if (!get('SELECT 1 FROM sound_versions WHERE stored_as = ? UNION ALL SELECT 1 FROM sound_deliverables WHERE stored_as = ?', r.stored_as, r.stored_as)) fs.rmSync(path.join(soundsDir, r.stored_as), { force: true });
}
/** Efface un titre pour de bon : ses versions, ses fichiers livrés, ses commentaires et ses écoutes. */
function eraseTrack(trackId) {
  const files = all('SELECT stored_as FROM sound_versions WHERE track_id = ? UNION ALL SELECT stored_as FROM sound_deliverables WHERE track_id = ?', trackId, trackId);
  run('DELETE FROM sound_tracks WHERE id = ?', trackId);
  removeVersionFiles(files);
}
/** Efface un projet pour de bon avec ses titres (sa pochette et son fond partent au ménage de media/). */
function eraseProject(projectId) {
  const files = all(`SELECT v.stored_as FROM sound_versions v JOIN sound_tracks t ON t.id = v.track_id WHERE t.project_id = ?
    UNION ALL SELECT d.stored_as FROM sound_deliverables d JOIN sound_tracks t ON t.id = d.track_id WHERE t.project_id = ?`, projectId, projectId);
  run('DELETE FROM sound_projects WHERE id = ?', projectId);
  removeVersionFiles(files);
}
/** Retire des playlists les sons d'autres membres dont l'accès est coupé : lien fermé ou expiré, auteur plus membre,
 *  titre sorti du projet partagé, ou lien retiré de ses enregistrements par celui qui a fait la playlist. */
export function dropRevoked(userId = null) {
  const gone = all(`SELECT t.id FROM sound_tracks t JOIN sound_projects mp ON mp.id = t.project_id JOIN sound_links l ON l.id = t.via_link
      JOIN users u ON u.id = l.user_id LEFT JOIN sound_tracks src ON src.id = t.via_track
    WHERE (? IS NULL OR mp.user_id = ?) AND (src.id IS NULL OR NOT ${LINK_OPEN} OR NOT ${canSql('sounds', 'u.role', 'u.id')}
      OR (l.expires_at IS NOT NULL AND l.expires_at < ?) OR (l.track_id IS NOT NULL AND l.track_id != src.id) OR (l.track_id IS NULL AND src.project_id != l.project_id)
      OR NOT EXISTS (SELECT 1 FROM sound_saves s WHERE s.link_id = l.id AND s.user_id = mp.user_id))`, userId, userId, now());
  for (const t of gone) eraseTrack(t.id);
  return gone.length;
}
/** Vide la corbeille de ce qui a été supprimé il y a plus de 30 jours ; rend le nombre de titres et de projets effacés. */
export function purgeTrash() {
  dropRevoked();
  const limit = now() - TRASH_DAYS * 86400_000;
  const tracks = all('SELECT id FROM sound_tracks WHERE trashed_at < ?', limit), projects = all('SELECT id FROM sound_projects WHERE trashed_at < ?', limit);
  for (const t of tracks) eraseTrack(t.id);
  for (const p of projects) eraseProject(p.id);
  return tracks.length + projects.length;
}
/** Les fichiers qui ne correspondent plus à aucune version (compte supprimé, envoi interrompu) sont effacés au démarrage. */
export function sweepSounds() {
  fs.rmSync(taggedDir, { recursive: true, force: true }); // les copies taguées se refont à la demande
  const kept = new Set(all('SELECT stored_as FROM sound_versions UNION SELECT stored_as FROM sound_deliverables UNION SELECT stored_as FROM sound_tags').map((r) => r.stored_as));
  for (const name of fs.readdirSync(soundsDir)) if (!kept.has(name)) fs.rmSync(path.join(soundsDir, name), { force: true });
  const voices = new Set(all('SELECT audio FROM sound_comments WHERE audio IS NOT NULL').map((r) => r.audio));
  for (const name of fs.readdirSync(commentsDir)) if (!voices.has(name)) fs.rmSync(path.join(commentsDir, name), { force: true });
}

//==============================================================================
//  L'aperçu d'un lien d'écoute (Discord, WhatsApp, iMessage…) : la page porte son titre, sa description et une image
//  1200 × 630 aux couleurs de la pochette. Un lien protégé (mot de passe ou compte exigé) ne dévoile rien du projet.
//==============================================================================
// Les pages du site : à côté du serveur en développement, dans /var/www/site en production.
const SITE_DIRS = [process.env.SITE_DIR, path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site'), '/var/www/site'];
const listeningPage = () => {
  const dir = SITE_DIRS.find((d) => d && fs.existsSync(path.join(d, 'ecoute.html')));
  return dir ? fs.readFileSync(path.join(dir, 'ecoute.html'), 'utf8') : null;
};

let coverPacks = null; // coverpacks.js, chargé au montage des routes (mountSounds)
const euroText = (cents) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100).replace(/\u202f/g, ' ');
// Un pack de covers : « 12 covers · prix entre 25 € et 49,99 € ».
const coversText = (v) => [`${v.count} cover${v.count > 1 ? 's' : ''}`,
  v.min ? (v.min === v.max ? `prix : ${euroText(v.min)}` : `prix entre ${euroText(v.min)} et ${euroText(v.max)}`) : ''].filter(Boolean).join(' · ');
/** Le lien et ce que son aperçu peut montrer ; null si le lien n'existe pas, n'est plus valable ou que l'auteur n'est plus membre. */
function previewOf(token) {
  const l = get(`SELECT l.*, u.name AS owner_name, u.role AS owner_role FROM sound_links l JOIN users u ON u.id = l.user_id WHERE l.token = ? AND ${LINK_OPEN}`, String(token || '').slice(0, 40));
  if (!l || !can({ role: l.owner_role, id: l.user_id }, 'sounds') || (l.expires_at && l.expires_at < now())) return null;
  if (l.password_hash || l.require_account) return { link: l, locked: true };
  const t = l.track_id ? get('SELECT * FROM sound_tracks WHERE id = ?', l.track_id) : null;
  const p = linkProject(l);
  // Un pack de covers : ses covers et leurs prix au lieu des titres ; sa première cover s'il n'a pas de pochette.
  if (p.kind === 'covers' && !l.track_id && coverPacks) {
    const c = coverPacks.coverSummary(p.id);
    return { link: l, locked: false, covers: true, owner: p.artist || p.author_name || 'ONIRIQUE', title: p.title, project: p.title, cover: p.cover,
      coverFile: p.cover ? null : c.firstFile, count: c.count, min: c.min, max: c.max, seconds: 0, release: '', stage: '' };
  }
  // Les sons privés ne comptent ni dans le nombre de titres ni dans la durée.
  const tracks = l.track_id ? [t] : all('SELECT * FROM sound_tracks WHERE project_id = ? AND private = 0 ORDER BY position, id', p.id);
  const seconds = tracks.reduce((sum, x) => sum + (get('SELECT duration FROM sound_versions WHERE id = ?', x.current_id)?.duration || 0), 0);
  return { link: l, locked: false, owner: p.artist || p.author_name || 'ONIRIQUE', title: t ? t.title : p.title, project: p.title, cover: p.cover,
    count: tracks.length, seconds, release: p.release_date, stage: t ? t.stage : '' };
}
const releaseText = (day) => {
  if (!day) return '';
  const [y, m, d] = day.split('-').map(Number), date = new Date(Date.UTC(y, m - 1, d));
  const text = date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (date.getTime() > Date.now() ? 'Sortie prévue le ' : 'Sorti le ') + text;
};
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const previewKey = (v) => crypto.createHash('sha1').update(JSON.stringify(v ? { ...v, link: v.link.id } : null)).digest('hex').slice(0, 12);

/** La couleur dominante d'une pochette, éclaircie pour être lisible sur un fond sombre ; gris pour une pochette en noir et blanc. */
async function accentOf(file, sharp) {
  try {
    const { dominant: { r, g, b } } = await sharp(file).stats();
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max - min < 24) return '#d9d4d5';
    const k = 200 / max; // même teinte, poussée vers le clair
    return '#' + [r, g, b].map((c) => Math.min(255, Math.round(c * k + 30)).toString(16).padStart(2, '0')).join('');
  } catch { return '#e23444'; }
}

async function previewImage(v) {
  const sharp = (await import('sharp')).default;
  const W = 1200, H = 630, layers = [];
  const cover = v && !v.locked && v.cover ? path.join(config.mediaDir, path.basename(v.cover)) : v && !v.locked && v.coverFile ? v.coverFile : null;
  const hasCover = cover && fs.existsSync(cover);
  const accent = hasCover ? await accentOf(cover, sharp) : '#e23444';
  // Le fond : la pochette floutée et assombrie, sinon le dégradé sang et nuit d'ONIRIQUE.
  const gradient = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><radialGradient id="g" cx="25%" cy="0%" r="110%">
    <stop offset="0" stop-color="#8c0614"/><stop offset=".45" stop-color="#2a0a0e"/><stop offset="1" stop-color="#0d0809"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`);
  const base = hasCover
    ? await sharp(cover).resize(W, H, { fit: 'cover' }).blur(48).modulate({ brightness: 0.42, saturation: 1.3 }).png().toBuffer().catch(() => gradient)
    : gradient;
  layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><linearGradient id="s" x1="0" x2="1">
    <stop offset="0" stop-color="#0d0809" stop-opacity=".15"/><stop offset="1" stop-color="#0d0809" stop-opacity=".75"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#s)"/></svg>`), left: 0, top: 0 });

  let left = 80;
  if (!v || v.locked || hasCover) {
    const size = 440, top = Math.round((H - size) / 2);
    const mask = Buffer.from(`<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="34" fill="#fff"/></svg>`);
    const art = hasCover
      ? await sharp(cover).resize(size, size, { fit: 'cover' }).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer()
      : Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><defs><radialGradient id="c" cx="30%" cy="20%" r="90%"><stop offset="0" stop-color="#e23444"/><stop offset=".6" stop-color="#5c0008"/><stop offset="1" stop-color="#0d0809"/></radialGradient></defs>
        <rect width="${size}" height="${size}" rx="34" fill="url(#c)"/>
        ${v && v.locked
          ? `<g transform="translate(${size / 2 - 60} ${size / 2 - 76})" fill="none" stroke="#f6eeee" stroke-width="12" stroke-linecap="round"><rect x="0" y="62" width="120" height="96" rx="18" fill="#f6eeee" stroke="none"/><path d="M24 64V42a36 36 0 0 1 72 0v22"/></g>`
          : `<path transform="translate(${size / 2 - 80} ${size / 2 - 80}) scale(6.67)" d="M12 1.5 13.3 10.7 22.5 12 13.3 13.3 12 22.5 10.7 13.3 1.5 12 10.7 10.7Z" fill="#f6eeee" fill-opacity=".85"/>`}</svg>`);
    layers.push({ input: art, left, top });
    left += size + 64;
  }
  const width = W - left - 70;
  const title = !v ? 'Lien introuvable' : v.locked ? "Lien d'écoute protégé" : v.title;
  const lines = [];
  lines.push({ img: await textImage(v && v.locked ? 'ÉCOUTE PRIVÉE · PROTÉGÉE' : v && v.covers ? 'PACK DE COVERS' : 'ÉCOUTE PRIVÉE', 'JetBrains Mono', 'JetBrainsMono500.ttf', 20, accent, width), gap: 22 });
  const big = await textImage(title, 'Unbounded', 'Unbounded800.ttf', title.length > 34 ? 40 : title.length > 18 ? 50 : 62, '#f6eeee', width);
  lines.push({ img: big.height > 260 ? { ...big, data: await sharp(big.data).extract({ left: 0, top: 0, width: big.width, height: 260 }).png().toBuffer(), height: 260 } : big, gap: 24 });
  const meta = !v ? "Ce lien n'existe pas, ou n'est plus valable."
    : v.locked ? `Partagé par ${v.link.owner_name || 'un membre'} · ${v.link.password_hash ? 'mot de passe demandé' : 'compte ONIRIQUE demandé'}`
      : v.covers ? [`par ${v.owner}`, coversText(v)].join(' · ')
      : [`par ${v.owner}`, v.title !== v.project ? `extrait de ${v.project}` : `${v.count} titre${v.count > 1 ? 's' : ''}`, v.seconds ? clock(v.seconds) : ''].filter(Boolean).join(' · ');
  lines.push({ img: await textImage(meta, 'Hanken Grotesk', 'HankenGrotesk600.ttf', 26, '#dccfd1', width), gap: 18 });
  const release = v && !v.locked ? releaseText(v.release) : '';
  if (release) lines.push({ img: await textImage(release, 'Hanken Grotesk', 'HankenGrotesk600.ttf', 24, accent, width), gap: 0 });
  const block = lines.reduce((sum, l) => sum + l.img.height + l.gap, 0);
  let top = Math.max(50, Math.round((H - block) / 2));
  for (const l of lines) { layers.push({ input: l.img.data, left, top }); top += l.img.height + l.gap; }
  const mark = await textImage('✦ ONIRIQUE', 'JetBrains Mono', 'JetBrainsMono500.ttf', 18, '#f6eeee', 300, '65%');
  layers.push({ input: mark.data, left: W - mark.width - 50, top: H - mark.height - 40 });
  return { png: await sharp(base).composite(layers).png({ compressionLevel: 9 }).toBuffer(), accent };
}

/** La page d'écoute avec les balises de partage de ce lien (le reste de la page ne change pas). */
function listeningHtml(v, token) {
  const page = listeningPage();
  if (!page) return null;
  const site = config.siteUrl;
  const title = !v ? 'Écoute privée · ONIRIQUE' : v.locked ? `${v.link.owner_name || 'ONIRIQUE'} — Écoute privée` : `${v.owner} — ${v.title}`;
  const description = !v ? "Ce lien d'écoute n'existe pas, ou n'est plus valable."
    : v.locked ? `Lien d'écoute protégé, partagé sur ONIRIQUE${v.link.password_hash ? ' : mot de passe demandé' : ' : compte ONIRIQUE demandé'}.`
      : v.covers ? [coversText(v), 'Pack de covers sur ONIRIQUE'].join(' · ')
      : [v.title !== v.project ? `Un titre extrait de ${v.project}` : `${v.count} titre${v.count > 1 ? 's' : ''}${v.seconds ? ` · ${clock(v.seconds)}` : ''}`,
        releaseText(v.release), 'Écoute privée sur ONIRIQUE'].filter(Boolean).join(' · ');
  const image = `${site}/api/sounds/share/${encodeURIComponent(token)}/apercu.png?v=${previewKey(v)}`;
  const tags = `<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta property="og:type" content="${v && v.covers ? 'website' : 'music.album'}">
<meta property="og:site_name" content="ONIRIQUE">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${escapeHtml(`${site}/${v && v.covers ? 'covers' : 'ecoute'}?t=${encodeURIComponent(token)}`)}">
<meta property="og:image" content="${escapeHtml(image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${escapeHtml(title)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
<meta name="twitter:image" content="${escapeHtml(image)}">
<meta name="theme-color" content="${escapeHtml(v && v.accent ? v.accent : '#e23444')}">`;
  return page.replace(/<title>[^<]*<\/title>/, tags);
}

export function mountSounds(app, { requireUser, receiveFile, receiveImage, removeMedia, wrap }) {
  // Les pochettes des packs de pochettes, chargées après coup : coverpacks.js dépend de la vitrine, montée après ce fichier.
  import('./coverpacks.js').then((m) => { coverPacks = m; });
  const visualsOf = (p) => (p.kind === 'covers' && coverPacks ? coverPacks.projectVisuals(p.id) : []);
  purgeTrash();
  sweepSounds();
  const member = (req, _res, next) => (can(req.user, 'sounds') ? next()
    : next(new HttpError(403, 'ONIRIQUE CLOUD demande un abonnement : 1,99 € par mois ou 19,99 € par an, sur onirique.store/cloud.')));
  // CLOUD gratuit : tout compte connecté y entre, avec FREE_TRACKS sons au plus ; le reste (liens d'écoute, packs, mails,
  // collaborateurs, fiche artiste, fond, ZIP, projets enregistrés) demande l'abonnement (pro).
  const me = [requireUser];
  const pro = [requireUser, member];
  const ownTracks = (userId) => get(`SELECT COUNT(*) AS n FROM sound_tracks t JOIN sound_projects p ON p.id = t.project_id
    WHERE p.user_id = ? AND p.kind != 'trash' AND p.trashed_at IS NULL AND t.via_link IS NULL`, userId).n;
  /** Refuse d'ajouter n sons dans l'espace d'un compte gratuit qui dépasserait FREE_TRACKS. */
  function freeRoom(ownerId, n = 1) {
    const owner = get('SELECT id, role FROM users WHERE id = ?', ownerId);
    if (!owner || can(owner, 'sounds') || ownTracks(ownerId) + n <= FREE_TRACKS) return;
    throw new HttpError(402, `CLOUD gratuit : ${FREE_TRACKS} sons au plus. Passe à l'abonnement ONIRIQUE CLOUD (1,99 € par mois ou 19,99 € par an) pour des sons sans limite.`);
  }

  const project = (req, pid) => {
    const row = get(`SELECT p.* FROM sound_projects p WHERE p.id = ? AND ${ACCESS}`, id(pid), req.user.id, req.user.id);
    if (!row) throw new HttpError(404, 'Projet introuvable.');
    return row;
  };
  // Ce que seul l'auteur fait : supprimer, ranger dans ses dossiers, gérer les collaborateurs.
  const ownProject = (req, pid) => {
    const row = project(req, pid);
    if (row.user_id !== req.user.id) throw new HttpError(403, "Seul l'auteur du projet peut faire ça.");
    return row;
  };
  const track = (req, tid) => {
    const row = get(`SELECT t.*, p.user_id AS owner_id FROM sound_tracks t JOIN sound_projects p ON p.id = t.project_id WHERE t.id = ? AND ${ACCESS}`, id(tid), req.user.id, req.user.id);
    if (!row) throw new HttpError(404, 'Titre introuvable.');
    return row;
  };
  const versionOf = (req, vid) => {
    const row = get(`SELECT v.*, t.current_id FROM sound_versions v JOIN sound_tracks t ON t.id = v.track_id JOIN sound_projects p ON p.id = t.project_id
      WHERE v.id = ? AND ${ACCESS}`, id(vid), req.user.id, req.user.id);
    if (!row) throw new HttpError(404, 'Version introuvable.');
    return row;
  };

  /** La place qui reste au membre, si ce fichier peut entrer sans dépasser son quota ni le seuil du disque. */
  function room(req, length, ownerId = req.user.id) {
    const d = disk();
    if ((d.used + length) / d.total > diskMax()) throw new HttpError(507, "L'espace de stockage d'ONIRIQUE est plein pour le moment : aucun envoi n'est possible. Réessaie plus tard.");
    const left = quotaBytes() - usedBy(ownerId);
    if (length > left) throw new HttpError(413, ownerId !== req.user.id ? "L'espace de l'auteur du projet est plein : il doit faire de la place pour que tu envoies d'autres sons." : `Ton espace est plein (${Math.round(quotaBytes() / GB)} Go) : supprime des versions ou des titres pour en envoyer d'autres.`);
    return left;
  }
  /** Reçoit un fichier audio : refusé si le quota du membre ou le seuil du disque serait dépassé. */
  async function receiveAudio(req, ownerId = req.user.id) {
    const length = Number(req.headers['content-length']);
    if (!Number.isFinite(length) || length <= 0) throw new HttpError(411, 'Taille du fichier inconnue.');
    if (length > MAX_FILE) throw new HttpError(413, 'Fichier trop volumineux : 500 Mo au plus par fichier.');
    const file = await receiveFile(req, soundsDir, Math.min(MAX_FILE, room(req, length, ownerId)));
    const stored = path.join(soundsDir, file.storedAs);
    const head = Buffer.alloc(12);
    const fd = fs.openSync(stored, 'r');
    fs.readSync(fd, head, 0, 12, 0);
    fs.closeSync(fd);
    const mime = audioType(head);
    if (!mime) {
      fs.rmSync(stored, { force: true });
      throw new HttpError(400, "Ce fichier n'est pas un son reconnu : WAV, AIFF, FLAC, MP3, OGG ou M4A.");
    }
    return { ...file, mime, filename: str(req.query.filename, 200) || 'son' };
  }
  const addVersion = (trackId, file, note) => run(
    `INSERT INTO sound_versions (track_id, filename, stored_as, mime, size, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    trackId, file.filename, file.storedAs, file.mime, file.size, note, now()).lastInsertRowid;

  // Tout l'espace du membre en une fois : projets, titres, versions, commentaires, liens et place occupée.
  app.get('/api/me/sounds', ...me, (req, res) => {
    const u = req.user.id;
    dropRevoked(u);
    // VANISH : un fondateur voit les projets de tous les comptes, en lecture seule ; rien n'est compté ni signalé.
    const vanish = req.query.vanish === '1' && req.user.role === 'founder';
    const scope = vanish ? `p.kind != 'trash' AND p.trashed_at IS NULL` : ACCESS, args = vanish ? [] : [u, u];
    const projects = all(`SELECT p.*, o.name AS owner_name, o.avatar AS owner_avatar, o.instagram AS owner_instagram FROM sound_projects p JOIN users o ON o.id = p.user_id
      WHERE ${scope} ORDER BY p.created_at DESC`, ...args);
    const collabFolders = new Map(all('SELECT project_id, folder_id FROM sound_collabs WHERE user_id = ?', u).map((c) => [c.project_id, c.folder_id]));
    const collabs = all(`SELECT c.project_id, u.id, u.name, u.avatar FROM sound_collabs c JOIN users u ON u.id = c.user_id
      JOIN sound_projects p ON p.id = c.project_id WHERE ${scope} ORDER BY c.created_at`, ...args);
    const tracks = all(`SELECT t.* FROM sound_tracks t JOIN sound_projects p ON p.id = t.project_id WHERE ${scope} ORDER BY t.position, t.id`, ...args);
    const versions = all(`SELECT v.* FROM sound_versions v JOIN sound_tracks t ON t.id = v.track_id JOIN sound_projects p ON p.id = t.project_id
      WHERE ${scope} ORDER BY v.id`, ...args);
    const comments = all(`SELECT c.* FROM sound_comments c JOIN sound_tracks t ON t.id = c.track_id JOIN sound_projects p ON p.id = t.project_id
      WHERE ${scope} ORDER BY c.at`, ...args);
    const links = all(`SELECT l.*, (SELECT COUNT(*) FROM sound_plays WHERE link_id = l.id) AS plays,
      (SELECT MAX(created_at) FROM sound_plays WHERE link_id = l.id) AS last_play FROM sound_links l WHERE l.user_id = ? ORDER BY l.created_at DESC`, req.user.id);
    // Les écoutes de chaque titre, tous liens confondus (ceux de l'auteur et des collaborateurs), et les auditeurs
    // connectés (le dernier venu d'abord).
    const plays = all(`SELECT s.track_id, s.link_id, s.created_at, s.listener, s.reached, s.length, u.id, u.name, u.avatar FROM sound_plays s
      JOIN sound_tracks t ON t.id = s.track_id JOIN sound_projects p ON p.id = t.project_id
      LEFT JOIN users u ON u.id = s.user_id WHERE ${scope} ORDER BY s.created_at DESC`, ...args);
    const listeners = (rows) => [...new Map(rows.filter((r) => r.id).map((r) => [r.id, { ...person(r), at: r.created_at }])).values()];
    const d = disk();
    const scans = scansOf(u);
    // Rangés une fois par titre ou par projet : sinon chaque titre relit toutes les écoutes et toutes les versions.
    const by = (rows, k) => { const m = new Map(); for (const r of rows) { const list = m.get(r[k]); if (list) list.push(r); else m.set(r[k], [r]); } return (id) => m.get(id) || []; };
    const tracksOf = by(tracks, 'project_id'), versionsOf = by(versions, 'track_id'), commentsOn = by(comments, 'track_id'), playsOf = by(plays, 'track_id'), playsBy = by(plays, 'link_id'), collabsOf = by(collabs, 'project_id');
    res.json({
      owner: person(req.user), founder: req.user.role === 'founder', sheet: SHEET_ROLES.includes(req.user.role),
      // CLOUD gratuit : la page montre la limite de sons et pousse vers l'abonnement.
      free: can(req.user, 'sounds') ? null : { limit: FREE_TRACKS, used: ownTracks(u) }, vanish, scanReady: scanConfigured(),
      // Le compte de paiement et les licences, pour les badges de vente des packs.
      store: projects.some((p) => p.kind === 'pack' && p.user_id === u) ? { seller: { ...sellerView(u), sellable: payMethods(u).length > 0 }, licenses: licensesOf(u) } : null,
      tag: tagOf(u),
      gifSearch: !!config.klipyKey,
      quota: { used: usedBy(req.user.id), limit: quotaBytes(), full: d.used / d.total >= diskMax() },
      // Ce qui attend dans la corbeille (titres et projets), pour la tuile « Corbeille ».
      trash: get(`SELECT (SELECT COUNT(*) FROM sound_tracks t JOIN sound_projects p ON p.id = t.project_id WHERE p.kind = 'trash' AND p.user_id = ?)
        + (SELECT COUNT(*) FROM sound_projects WHERE user_id = ? AND trashed_at IS NOT NULL) AS n`, u, u).n,
      projects: projects.map((p) => ({
        id: p.id, kind: p.kind, publishedAt: p.published_at || null, title: p.title, artist: p.artist, cover: media(p.cover), background: media(p.background), buttonColor: p.button_color, coverBy: p.cover_by, releaseDate: p.release_date, plan: planOf(p), createdAt: p.created_at,
        // Chacun range le projet dans ses dossiers : l'auteur dans le projet, un collaborateur dans sa place de collaborateur.
        mine: p.user_id === u, membersAdd: !!p.members_add, public: p.public !== 0, folderId: vanish ? null : p.user_id === u ? p.folder_id : collabFolders.get(p.id) ?? null,
        owner: person({ id: p.user_id, name: p.owner_name, avatar: p.owner_avatar }),
        collaborators: collabsOf(p.id).map(person),
        inviteUrl: p.user_id === u && p.invite_token ? `${config.siteUrl}/mes-sons#/invite/${p.invite_token}` : null,
        about: aboutOf(p.user_id, p.user_id === u), collabAbouts: aboutsOf(collabsOf(p.id)),
        // Le mail d'un pack (sa liste d'adresses comprise) ne se montre qu'à son auteur.
        // « Contacter le vendeur », comme sur la page d'écoute (montré en mode visiteur).
        contact: p.kind === 'pack' ? p.owner_instagram || null : null,
        mail: p.kind === 'pack' && p.user_id === u ? mailDraft(JSON.parse(p.mail || '{}')) : null,
        ...(p.kind === 'covers' ? { visuals: visualsOf(p) } : {}),
        tracks: tracksOf(p.id).map((t) => {
          const mine = playsOf(t.id);
          // locked : un son privé d'un autre (copie dans une playlist, ou VANISH) : ni adresse, ni paroles.
          const locked = lockedFor(t, vanish ? null : u);
          return {
            id: t.id, title: t.title, stage: t.stage, day: t.day, credits: creditsOf(t), splits: splitsOf(t), lyrics: locked ? '' : t.lyrics, currentId: t.current_id, createdAt: t.created_at,
            private: !!t.private, locked,
            bpm: t.bpm, key: t.music_key, forSale: !!t.for_sale, sold: !!t.sold,
            ...(p.kind === 'pack' ? { files: filesOf(t.id), licensePrices: JSON.parse(t.license_prices || '{}'), videoTitle: t.video_title, videoCover: media(t.video_cover) } : {}),
            ...(p.kind === 'pack' && p.user_id === u ? { scan: scans.get(t.id) || null } : {}),
            versions: versionsOf(t.id).map((v, i) => (locked ? { ...versionView(v, i, false), url: null } : versionView(v, i, !t.via_link))), foreign: !!t.via_link,
            comments: commentsOn(t.id).map(commentView),
            plays: mine.length, lastPlay: mine[0]?.created_at ?? null, listeners: listeners(mine), stats: listenStats(mine),
          };
        }),
      })),
      links: links.map((l) => {
        const mine = playsBy(l.id);
        return { ...linkView(l), plays: l.plays, lastPlay: l.last_play, listeners: listeners(mine) };
      }),
      folders: all('SELECT id, title, parent_id, created_at FROM sound_folders WHERE user_id = ? ORDER BY created_at DESC', req.user.id)
        .map((f) => ({ id: f.id, title: f.title, parentId: f.parent_id, createdAt: f.created_at })),
      // Les projets des autres, enregistrés : encore ouverts si le lien vit et que son auteur est toujours membre.
      saved: all(`SELECT s.id, s.folder_id, s.pass, s.created_at, l.id AS link_id, l.token, l.track_id, l.expires_at, l.password_hash,
          a.name AS owner_name, a.avatar AS owner_avatar, u.role AS owner_role, l.user_id AS owner_id, p.title AS project_title, p.cover, p.artist, p.kind, t.title AS track_title,
          (SELECT COUNT(*) FROM sound_tracks WHERE project_id = p.id AND private = 0) AS tracks, ${LINK_OPEN} AS open
        FROM sound_saves s JOIN sound_links l ON l.id = s.link_id JOIN users u ON u.id = l.user_id
        LEFT JOIN sound_tracks t ON t.id = l.track_id JOIN sound_projects p ON p.id = COALESCE(l.project_id, t.project_id) JOIN users a ON a.id = p.user_id
        WHERE s.user_id = ? ORDER BY s.created_at DESC`, req.user.id).map((r) => ({
        id: r.id, token: r.token, folderId: r.folder_id, title: r.track_id ? r.track_title : r.project_title, owner: r.artist || r.owner_name || 'ONIRIQUE',
        ownerAvatar: media(r.owner_avatar), cover: media(r.cover), tracks: r.track_id ? 1 : r.tracks, createdAt: r.created_at, kind: r.track_id ? '' : r.kind,
        available: !!r.open && can({ role: r.owner_role, id: r.owner_id }, 'sounds') && !(r.expires_at && r.expires_at < now()),
        pass: r.password_hash && r.pass && same(r.pass, passFor({ id: r.link_id, password_hash: r.password_hash })) ? r.pass : null,
      })),
    });
  });

  // Les dossiers.
  const folderOf = (req, value) => {
    if (value === null || value === '' || value === undefined) return null;
    const f = get('SELECT id FROM sound_folders WHERE id = ? AND user_id = ?', id(value), req.user.id);
    if (!f) throw new HttpError(404, 'Dossier introuvable.');
    return f.id;
  };
  // Les dossiers au-dessus d'un dossier, du parent à la racine.
  const ancestors = (fid) => {
    const up = [];
    for (let at = get('SELECT parent_id FROM sound_folders WHERE id = ?', fid)?.parent_id; at && up.length < 50; at = get('SELECT parent_id FROM sound_folders WHERE id = ?', at)?.parent_id) up.push(at);
    return up;
  };
  const MAX_DEPTH = 8;
  // Le dossier où en ranger un autre : jamais lui-même ni l'un de ses sous-dossiers, et pas plus de MAX_DEPTH niveaux.
  const parentFor = (req, fid, value) => {
    const parent = folderOf(req, value);
    if (parent === null) return null;
    if (fid && (parent === fid || ancestors(parent).includes(fid))) throw new HttpError(400, 'Un dossier ne peut pas aller dans lui-même ni dans un de ses sous-dossiers.');
    const below = (id) => Math.max(0, ...all('SELECT id FROM sound_folders WHERE parent_id = ?', id).map((c) => 1 + below(c.id)));
    if (ancestors(parent).length + 2 + (fid ? below(fid) : 0) > MAX_DEPTH) throw new HttpError(400, `Pas plus de ${MAX_DEPTH} niveaux de dossiers.`);
    return parent;
  };
  app.post('/api/me/sounds/folders', ...me, (req, res) => {
    rateLimit(`sounds:${req.user.id}`, 300);
    const title = str(req.body.title, 80);
    if (!title) throw new HttpError(400, 'Donne un nom au dossier.');
    const parent = parentFor(req, null, req.body.parentId);
    res.status(201).json({ id: run('INSERT INTO sound_folders (user_id, title, parent_id, created_at) VALUES (?, ?, ?, ?)', req.user.id, title, parent, now()).lastInsertRowid });
  });
  // Renommer un dossier, ou le ranger dans un autre (parentId null : à la racine).
  app.patch('/api/me/sounds/folders/:id', ...me, (req, res) => {
    const fid = folderOf(req, req.params.id);
    if (req.body.title !== undefined) {
      const title = str(req.body.title, 80);
      if (!title) throw new HttpError(400, 'Donne un nom au dossier.');
      run('UPDATE sound_folders SET title = ? WHERE id = ?', title, fid);
    }
    if (req.body.parentId !== undefined) run('UPDATE sound_folders SET parent_id = ? WHERE id = ?', parentFor(req, fid, req.body.parentId), fid);
    res.json({ ok: true });
  });
  // Supprimer un dossier : ce qu'il contient (projets, projets enregistrés, sous-dossiers) remonte d'un niveau, rien n'est effacé.
  app.delete('/api/me/sounds/folders/:id', ...me, (req, res) => {
    const fid = folderOf(req, req.params.id);
    const parent = get('SELECT parent_id FROM sound_folders WHERE id = ?', fid).parent_id;
    transaction(() => {
      run('UPDATE sound_folders SET parent_id = ? WHERE parent_id = ?', parent, fid);
      run('UPDATE sound_projects SET folder_id = ? WHERE folder_id = ?', parent, fid);
      run('UPDATE sound_collabs SET folder_id = ? WHERE folder_id = ?', parent, fid);
      run('UPDATE sound_saves SET folder_id = ? WHERE folder_id = ?', parent, fid);
      run('DELETE FROM sound_folders WHERE id = ?', fid);
    });
    res.json({ ok: true, parentId: parent });
  });

  // Les projets enregistrés : rangés dans un dossier, ou retirés de la page.
  const ownSave = (req) => {
    const save = get('SELECT * FROM sound_saves WHERE id = ? AND user_id = ?', id(req.params.id), req.user.id);
    if (!save) throw new HttpError(404, 'Projet enregistré introuvable.');
    return save;
  };
  app.patch('/api/me/sounds/saves/:id', ...me, (req, res) => {
    run('UPDATE sound_saves SET folder_id = ? WHERE id = ?', folderOf(req, req.body.folderId), ownSave(req).id);
    res.json({ ok: true });
  });
  app.delete('/api/me/sounds/saves/:id', ...me, (req, res) => {
    run('DELETE FROM sound_saves WHERE id = ?', ownSave(req).id);
    res.json({ ok: true });
  });

  app.post('/api/me/sounds/projects', ...me, (req, res) => {
    rateLimit(`sounds:${req.user.id}`, 300);
    const title = str(req.body.title, 120);
    if (!title) throw new HttpError(400, 'Donne un nom au projet.');
    const kind = KINDS.includes(req.body.kind) ? req.body.kind : '';
    if (kind === 'pack' && !can(req.user, 'sounds')) throw new HttpError(402, "Les packs de prods à vendre font partie de l'abonnement ONIRIQUE CLOUD.");
    // Une nouvelle playlist est privée : son créateur la rend publique quand il le veut (bouton public / privé).
    res.status(201).json({ id: run('INSERT INTO sound_projects (user_id, title, kind, public, created_at) VALUES (?, ?, ?, ?, ?)', req.user.id, title, kind, kind === 'playlist' ? 0 : 1, now()).lastInsertRowid });
  });
  app.patch('/api/me/sounds/projects/:id', ...me, (req, res) => {
    const p = project(req, req.params.id);
    if (req.body.title !== undefined) {
      const title = str(req.body.title, 120);
      if (!title) throw new HttpError(400, 'Donne un nom au projet.');
      run('UPDATE sound_projects SET title = ? WHERE id = ?', title, p.id);
      if (title !== p.title) notice(membersOf(p.id), 'rename', { actor: req.user, text: `a renommé « ${p.title} » en « ${title} »`, projectId: p.id });
    }
    // Un projet devient un pack de prods (ou redevient un projet) : son BPM et sa clé, quand il en manque, sont lus dans le
    // nom du fichier de chaque son ; la page détecte ensuite sur le son ceux que le nom ne donne pas.
    if (req.body.kind !== undefined) {
      const kind = KINDS.includes(req.body.kind) ? req.body.kind : '';
      // Un pack de pochettes le reste, et un projet de sons ne le devient pas : leurs contenus n'ont rien en commun.
      if ((kind === 'covers') !== (p.kind === 'covers')) throw new HttpError(400, "Un pack de pochettes ne change pas de type.");
      if (kind === 'pack' && !can(req.user, 'sounds')) throw new HttpError(402, "Les packs de prods à vendre font partie de l'abonnement ONIRIQUE CLOUD.");
      if (kind === 'pack' && get('SELECT 1 FROM sound_tracks WHERE project_id = ? AND via_link IS NOT NULL', p.id)) throw new HttpError(400, "Cette playlist contient des sons d'autres membres : elle ne peut pas devenir un pack.");
      run('UPDATE sound_projects SET kind = ? WHERE id = ?', kind, ownProject(req, p.id).id);
      if (kind === 'pack') {
        for (const t of all('SELECT t.id, t.title, t.bpm, t.music_key, v.filename FROM sound_tracks t JOIN sound_versions v ON v.id = t.current_id WHERE t.project_id = ?', p.id)) {
          const prod = prodFromFilename(t.filename);
          // Un titre jamais renommé (le nom du fichier) perd son BPM et sa clé, affichés à côté, comme à l'envoi dans un pack.
          const title = t.title === t.filename.replace(/\.[a-z0-9]{2,5}$/i, '') ? prod.title || t.title : t.title;
          run('UPDATE sound_tracks SET title = ?, bpm = ?, music_key = ? WHERE id = ?', title, t.bpm || prod.bpm, t.music_key || prod.key, t.id);
        }
      } else run('DELETE FROM sound_scans WHERE track_id IN (SELECT id FROM sound_tracks WHERE project_id = ?)', p.id); // le scan ne concerne que les packs
    }
    if (req.body.mail !== undefined) {
      if (ownProject(req, p.id).kind !== 'pack') throw new HttpError(400, "Seul un pack de prods a un mail.");
      run('UPDATE sound_projects SET mail = ? WHERE id = ?', JSON.stringify(mailDraft(req.body.mail)), p.id);
    }
    if (req.body.buttonColor !== undefined) {
      const color = String(req.body.buttonColor || '').toLowerCase();
      if (color && !/^#[0-9a-f]{6}$/.test(color)) throw new HttpError(400, 'Couleur invalide.');
      run('UPDATE sound_projects SET button_color = ? WHERE id = ?', color, p.id);
    }
    if (req.body.coverBy !== undefined) run('UPDATE sound_projects SET cover_by = ? WHERE id = ?', str(req.body.coverBy, 80), p.id);
    if (req.body.artist !== undefined) run('UPDATE sound_projects SET artist = ? WHERE id = ?', str(req.body.artist, 120), p.id);
    if (req.body.folderId !== undefined) {
      const fid = folderOf(req, req.body.folderId);
      if (p.user_id === req.user.id) run('UPDATE sound_projects SET folder_id = ? WHERE id = ?', fid, p.id);
      else run('UPDATE sound_collabs SET folder_id = ? WHERE project_id = ? AND user_id = ?', fid, p.id, req.user.id);
    }
    if (req.body.plan !== undefined) run('UPDATE sound_projects SET plan = ? WHERE id = ?', planIn(req.body.plan), p.id);
    if (req.body.releaseDate !== undefined) {
      const day = String(req.body.releaseDate || '');
      if (day && !isDay(day)) throw new HttpError(400, 'Date de sortie invalide.');
      run('UPDATE sound_projects SET release_date = ? WHERE id = ?', day, p.id);
      if (day !== p.release_date) run(`UPDATE sound_projects SET reminded = '' WHERE id = ?`, p.id);
    }
    // L'ordre des titres : la liste de leurs identifiants, seulement ceux de ce projet.
    if (Array.isArray(req.body.order)) transaction(() => req.body.order.forEach((tid, i) =>
      run('UPDATE sound_tracks SET position = ? WHERE id = ? AND project_id = ?', i, id(tid), p.id)));
    res.json({ ok: true });
  });
  // Une image du mail d'un pack (en tête ou sous le message), importée depuis l'ordinateur : son adresse complète,
  // que le brouillon garde comme une adresse collée.
  app.put('/api/me/sounds/projects/:id/mail/image', ...pro, wrap(async (req, res) => {
    const p = ownProject(req, req.params.id);
    if (p.kind !== 'pack') throw new HttpError(400, "Seul un pack de prods a un mail.");
    rateLimit(`sounds-cover:${req.user.id}`, 30);
    res.json({ url: config.siteUrl + media(await receiveImage(req, 5 * 1024 * 1024)) });
  }));
  // L'aperçu du mail d'un pack, tel qu'il est en train d'être rempli (rien n'est enregistré ni envoyé).
  app.post('/api/me/sounds/projects/:id/mail/preview', ...pro, wrap(async (req, res) => {
    const p = ownProject(req, req.params.id);
    rateLimit(`sounds-mail:${req.user.id}`, 600);
    const tracks = all('SELECT * FROM sound_tracks WHERE project_id = ? ORDER BY position, id', p.id);
    const link = get('SELECT token FROM sound_links WHERE project_id = ? AND user_id = ? ORDER BY created_at DESC', p.id, req.user.id);
    const draft = mailDraft(req.body), palette = draft.coverColors ? await coverPalette(p.cover) : null;
    res.json({ palette, html: packMailHtml(palette ? { ...draft, colors: palette } : draft, {
      // Sans lien encore créé (il l'est à l'envoi), l'aperçu montre quand même les boutons « Écouter ».
      title: p.title, artist: p.artist || req.user.name || 'ONIRIQUE', cover: media(p.cover), listenUrl: link ? `${config.siteUrl}/ecoute?t=${link.token}` : `${config.siteUrl}/ecoute`,
      tracks: tracks.map((t) => ({ id: t.id, title: t.title, bpm: t.bpm, key: t.music_key })),
    }) });
  }));
  // Supprimer un projet l'envoie dans la corbeille : caché pour tous (collaborateurs et liens compris) pendant 30 jours.
  app.delete('/api/me/sounds/projects/:id', ...me, (req, res) => {
    run('UPDATE sound_projects SET trashed_at = ? WHERE id = ?', now(), ownProject(req, req.params.id).id);
    res.json({ ok: true, trashDays: TRASH_DAYS });
  });
  // Le fond de la page du projet : une image (8 Mo au plus) ; DELETE le retire.
  app.put('/api/me/sounds/projects/:id/background', ...pro, wrap(async (req, res) => {
    const p = project(req, req.params.id);
    rateLimit(`sounds-cover:${req.user.id}`, 30);
    // Une image, un GIF ou une courte vidéo MP4 / WebM (30 Mo au plus, comme le fond d'une page de profil).
    const name = await receiveImage(req, 30 * 1024 * 1024, { motion: true });
    run('UPDATE sound_projects SET background = ? WHERE id = ?', name, p.id);
    if (p.background) removeMedia(p.background);
    res.json({ background: media(name) });
  }));
  // Un GIF choisi dans la recherche (KLIPY, comme pour la page de profil), copié chez nous.
  app.put('/api/me/sounds/projects/:id/background-gif', ...pro, wrap(async (req, res) => {
    const p = project(req, req.params.id);
    rateLimit(`sounds-cover:${req.user.id}`, 30);
    // profiles.js s'importe ici : chargé au démarrage, il passerait avant la création des tables du CLOUD.
    const { copyKlipyGif } = await import('./profiles.js');
    const name = await copyKlipyGif(req.body?.url);
    run('UPDATE sound_projects SET background = ? WHERE id = ?', name, p.id);
    if (p.background) removeMedia(p.background);
    res.json({ background: media(name) });
  }));
  app.delete('/api/me/sounds/projects/:id/background', ...pro, (req, res) => {
    const p = project(req, req.params.id);
    run('UPDATE sound_projects SET background = NULL WHERE id = ?', p.id);
    if (p.background) removeMedia(p.background);
    res.json({ ok: true });
  });
  // La fiche « À propos de l'artiste » du membre : texte, lien (http ou https) et affichage ; la photo à part.
  const ensureAbout = (userId) => run('INSERT OR IGNORE INTO sound_artists (user_id, updated_at) VALUES (?, ?)', userId, now());
  app.patch('/api/me/sounds/about', ...pro, (req, res) => {
    ensureAbout(req.user.id);
    const b = req.body || {};
    if (typeof b.bio === 'string') {
      const bio = b.bio.replace(/\r\n?/g, '\n').split('\n').map((line) => line.replace(/[^\S\n]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1500);
      run('UPDATE sound_artists SET bio = ? WHERE user_id = ?', bio, req.user.id);
    }
    if (typeof b.link === 'string') {
      let link = b.link.trim().slice(0, 300);
      if (link && !/^https?:\/\//i.test(link)) link = 'https://' + link;
      if (link) { try { new URL(link); } catch { throw new HttpError(400, 'Lien invalide.'); } }
      run('UPDATE sound_artists SET link = ? WHERE user_id = ?', link, req.user.id);
    }
    if (b.visible !== undefined) run('UPDATE sound_artists SET visible = ? WHERE user_id = ?', b.visible ? 1 : 0, req.user.id);
    run('UPDATE sound_artists SET updated_at = ? WHERE user_id = ?', now(), req.user.id);
    res.json(aboutOf(req.user.id, true));
  });
  app.put('/api/me/sounds/about/photo', ...pro, wrap(async (req, res) => {
    rateLimit(`sounds-cover:${req.user.id}`, 30);
    const name = await receiveImage(req, 5 * 1024 * 1024);
    ensureAbout(req.user.id);
    const before = get('SELECT photo FROM sound_artists WHERE user_id = ?', req.user.id).photo;
    run('UPDATE sound_artists SET photo = ?, updated_at = ? WHERE user_id = ?', name, now(), req.user.id);
    if (before) removeMedia(before);
    res.json({ photo: media(name) });
  }));
  app.delete('/api/me/sounds/about/photo', ...pro, (req, res) => {
    const before = get('SELECT photo FROM sound_artists WHERE user_id = ?', req.user.id)?.photo;
    run('UPDATE sound_artists SET photo = NULL WHERE user_id = ?', req.user.id);
    if (before) removeMedia(before);
    res.json({ ok: true });
  });
  app.put('/api/me/sounds/projects/:id/cover', ...me, wrap(async (req, res) => {
    const p = project(req, req.params.id);
    rateLimit(`sounds-cover:${req.user.id}`, 30);
    const name = await receiveImage(req, 5 * 1024 * 1024);
    run('UPDATE sound_projects SET cover = ? WHERE id = ?', name, p.id);
    if (p.cover) removeMedia(p.cover);
    res.json({ cover: media(name) });
  }));

  // Un nouveau titre : le fichier en corps brut, son nom dans ?filename= ; il devient sa version 1.
  app.post('/api/me/sounds/projects/:id/tracks', ...me, wrap(async (req, res) => {
    const p = project(req, req.params.id);
    if (p.kind === 'covers') throw new HttpError(400, "Un pack de pochettes contient des visuels de ta vitrine, pas des sons.");
    rateLimit(`sounds-upload:${req.user.id}`, 200, 3600_000);
    freeRoom(p.user_id);
    const file = await receiveAudio(req, p.user_id);
    // Dans un pack, le BPM et la clé écrits dans le nom du fichier deviennent ceux de la prod.
    const prod = p.kind === 'pack' ? prodFromFilename(file.filename) : { title: file.filename.replace(/\.[a-z0-9]{2,5}$/i, ''), bpm: 0, key: '' };
    const title = str(req.query.title, 120) || str(prod.title, 120);
    const trackId = transaction(() => {
      const position = firstPosition(p.id);
      const tid = run('INSERT INTO sound_tracks (project_id, title, position, bpm, music_key, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        p.id, title, position, prod.bpm, prod.key || '', now()).lastInsertRowid;
      run('UPDATE sound_tracks SET current_id = ? WHERE id = ?', addVersion(tid, file, ''), tid);
      return tid;
    });
    notice(membersOf(p.id), 'add', { actor: req.user, text: `a ajouté « ${title} » à « ${p.title} »`, projectId: p.id });
    queueScan([trackId]);
    res.status(201).json({ id: trackId, versionId: get('SELECT current_id FROM sound_tracks WHERE id = ?', trackId).current_id });
  }));
  // Une nouvelle version d'un titre : elle devient celle qu'on écoute, les précédentes restent dans l'historique.
  app.post('/api/me/sounds/tracks/:id/versions', ...me, wrap(async (req, res) => {
    const t = track(req, req.params.id);
    rateLimit(`sounds-upload:${req.user.id}`, 200, 3600_000);
    const file = await receiveAudio(req, t.owner_id);
    const vid = addVersion(t.id, file, str(req.query.note, 300));
    run('UPDATE sound_tracks SET current_id = ? WHERE id = ?', vid, t.id);
    notice(membersOf(t.project_id), 'version', { actor: req.user, text: `a envoyé une nouvelle version de « ${t.title} »`, projectId: t.project_id });
    queueScan([t.id]);
    res.status(201).json({ id: vid });
  }));
  app.patch('/api/me/sounds/tracks/:id', ...me, (req, res) => {
    const t = track(req, req.params.id);
    // Les crédits : un nom par rôle, un rôle vide est retiré.
    if (req.body.credits && typeof req.body.credits === 'object') {
      const credits = Object.fromEntries(CREDIT_ROLES.map((role) => [role, str(req.body.credits[role], 120)]).filter(([, name]) => name));
      run('UPDATE sound_tracks SET credits = ? WHERE id = ?', JSON.stringify(credits), t.id);
    }
    if (req.body.splits !== undefined) run('UPDATE sound_tracks SET splits = ? WHERE id = ?', JSON.stringify(splitsIn(req.body.splits)), t.id);
    if (typeof req.body.lyrics === 'string') {
      // Une ligne synchronisée mot par mot porte le moment de chaque mot (« <mm:ss.cc>mot ») : elle est bien plus longue.
      const lyrics = req.body.lyrics.replace(/\r\n?/g, '\n').split('\n').map((line) => line.replace(/\s+/g, ' ').trim().slice(0, 2000)).join('\n').trim().slice(0, 60000);
      run('UPDATE sound_tracks SET lyrics = ? WHERE id = ?', lyrics, t.id);
    }
    if (req.body.day !== undefined) {
      const day = String(req.body.day || '');
      if (day && !isDay(day)) throw new HttpError(400, 'Date invalide.');
      run('UPDATE sound_tracks SET day = ? WHERE id = ?', day, t.id);
    }
    // La prod d'un pack : BPM (0 : aucun), clé ('' : aucune), mise en vente selon les licences du beatmaker.
    if (req.body.bpm !== undefined) {
      const bpm = Math.round(Number(req.body.bpm) || 0);
      if (bpm && (bpm < 40 || bpm > 300)) throw new HttpError(400, 'Le BPM va de 40 à 300.');
      run('UPDATE sound_tracks SET bpm = ? WHERE id = ?', bpm, t.id);
    }
    if (req.body.key !== undefined) {
      const key = req.body.key ? musicKey(req.body.key) : '';
      if (key === null) throw new HttpError(400, 'Clé inconnue : écris par exemple « C# min » ou « F maj ».');
      run('UPDATE sound_tracks SET music_key = ? WHERE id = ?', key, t.id);
    }
    if (req.body.private !== undefined) run('UPDATE sound_tracks SET private = ? WHERE id = ?', req.body.private ? 1 : 0, t.id);
    if (req.body.forSale !== undefined) run('UPDATE sound_tracks SET for_sale = ? WHERE id = ? AND sold = 0', req.body.forSale ? 1 : 0, t.id);
    if (req.body.licensePrices !== undefined) run('UPDATE sound_tracks SET license_prices = ? WHERE id = ?', licensePricesOf(req.body.licensePrices, t.owner_id), t.id);
    if (req.body.stage !== undefined) {
      // Maquette, V1 à V99, final, ou un texte libre du membre.
      const raw = String(req.body.stage).replace(/\s+/g, ' ').trim();
      if (raw.length > 40) throw new HttpError(400, 'Étape trop longue : 40 caractères au plus.');
      const stage = STAGE.test(raw.toLowerCase()) ? raw.toLowerCase() : raw;
      run('UPDATE sound_tracks SET stage = ? WHERE id = ?', stage, t.id);
    }
    if (req.body.title !== undefined) {
      const title = str(req.body.title, 120);
      if (!title) throw new HttpError(400, 'Donne un nom au titre.');
      run('UPDATE sound_tracks SET title = ? WHERE id = ?', title, t.id);
      if (title !== t.title) notice(membersOf(t.project_id), 'rename', { actor: req.user, text: `a renommé « ${t.title} » en « ${title} »`, projectId: t.project_id });
    }
    if (req.body.currentId !== undefined) {
      if (!get('SELECT 1 FROM sound_versions WHERE id = ? AND track_id = ?', id(req.body.currentId), t.id)) throw new HttpError(400, 'Version inconnue.');
      run('UPDATE sound_tracks SET current_id = ? WHERE id = ?', id(req.body.currentId), t.id);
    }
    // Déplacer le titre dans un autre projet du membre : il arrive à la fin.
    if (req.body.projectId !== undefined && id(req.body.projectId) !== t.project_id) {
      const to = project(req, req.body.projectId);
      if (t.via_link && to.kind !== 'playlist') throw new HttpError(400, "Ce son vient d'un autre membre : il ne peut aller que dans une playlist.");
      run('UPDATE sound_tracks SET project_id = ?, position = ? WHERE id = ?', to.id, nextPosition(to.id), t.id);
    }
    res.json({ ok: true });
  });
  // Dupliquer un titre : un nouveau titre juste après, avec une copie du fichier de la version en avant.
  app.post('/api/me/sounds/tracks/:id/duplicate', ...me, (req, res) => {
    const t = track(req, req.params.id);
    if (t.via_link) throw new HttpError(400, "Ce son vient d'un autre membre : il ne se duplique pas.");
    rateLimit(`sounds-upload:${req.user.id}`, 200, 3600_000);
    const v = get('SELECT * FROM sound_versions WHERE id = ?', t.current_id);
    freeRoom(t.owner_id);
    room(req, v.size, t.owner_id);
    const storedAs = crypto.randomBytes(16).toString('hex');
    fs.copyFileSync(path.join(soundsDir, v.stored_as), path.join(soundsDir, storedAs));
    const tid = transaction(() => {
      run('UPDATE sound_tracks SET position = position + 1 WHERE project_id = ? AND position > ?', t.project_id, t.position);
      // La copie garde tout ce qui décrit le son (étape, feat et crédits, partages, paroles, date) ; elle repart non vendue.
      const created = run(`INSERT INTO sound_tracks (project_id, title, position, stage, credits, splits, lyrics, day, bpm, music_key, price, buy_url, license_prices, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        t.project_id, str(`${t.title} (copie)`, 120), t.position + 1, t.stage, t.credits, t.splits, t.lyrics, t.day, t.bpm, t.music_key, t.price, t.buy_url, t.license_prices, now()).lastInsertRowid;
      const vid = run(`INSERT INTO sound_versions (track_id, filename, stored_as, mime, size, duration, peaks, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        created, v.filename, storedAs, v.mime, v.size, v.duration, v.peaks, v.note, now()).lastInsertRowid;
      run('UPDATE sound_tracks SET current_id = ? WHERE id = ?', vid, created);
      return created;
    });
    res.status(201).json({ id: tid });
  });
  // Ajouter un titre à un autre projet (playlist, album, pack) sans le renvoyer : un nouveau titre à la fin de ce projet,
  // avec les mêmes versions, qui pointent sur les mêmes fichiers (rien n'est copié sur le disque).
  app.post('/api/me/sounds/tracks/:id/add', ...me, (req, res) => {
    const t = track(req, req.params.id), to = project(req, req.body.projectId);
    if (to.id === t.project_id) throw new HttpError(400, 'Ce titre est déjà dans ce projet.');
    if (!t.via_link) freeRoom(to.user_id);
    const versions = all('SELECT * FROM sound_versions WHERE track_id = ? ORDER BY id', t.id);
    // Un autre propriétaire (projet où l'on collabore) : le fichier compte dans son espace à lui.
    if (to.user_id !== t.owner_id && !t.via_link) room(req, versions.reduce((n, v) => n + v.size, 0), to.user_id);
    // Le son d'un autre membre ne va que dans une playlist.
    if (t.via_link && to.kind !== 'playlist') throw new HttpError(400, "Ce son vient d'un autre membre : il ne peut aller que dans une playlist.");
    res.status(201).json({ id: copyTrack(t, versions, to.id, t.via_link, t.via_track) });
  });
  function copyTrack(t, versions, projectId, viaLink = null, viaTrack = null) {
    return transaction(() => {
      const created = run(`INSERT INTO sound_tracks (project_id, title, position, stage, credits, splits, lyrics, day, bpm, music_key, price, buy_url, for_sale, sold, license_prices, via_link, via_track, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        projectId, t.title, nextPosition(projectId), t.stage, t.credits, t.splits, t.lyrics, t.day, t.bpm, t.music_key, t.price, t.buy_url, t.for_sale, t.sold, t.license_prices, viaLink, viaTrack, now()).lastInsertRowid;
      for (const v of versions) {
        const vid = run(`INSERT INTO sound_versions (track_id, filename, stored_as, mime, size, duration, peaks, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          created, v.filename, v.stored_as, v.mime, v.size, v.duration, v.peaks, v.note, v.created_at).lastInsertRowid;
        if (v.id === t.current_id) run('UPDATE sound_tracks SET current_id = ? WHERE id = ?', vid, created);
      }
      return created;
    });
  }
  // Ajouter à une de mes playlists un son d'un projet enregistré (le lien d'un autre membre) : rien n'est copié sur le
  // disque ni compté dans mon espace, et le son s'en va si l'accès est coupé.
  app.post('/api/me/sounds/saves/:id/add', ...pro, (req, res) => {
    const save = ownSave(req), to = project(req, req.body.projectId);
    if (to.kind !== 'playlist') throw new HttpError(400, "Les sons des autres ne s'ajoutent qu'à une playlist.");
    const link = get(`SELECT l.* FROM sound_links l JOIN users u ON u.id = l.user_id WHERE l.id = ? AND ${LINK_OPEN} AND ${canSql('sounds', 'u.role', 'u.id')}`, save.link_id);
    if (!link || (link.expires_at && link.expires_at < now())) throw new HttpError(404, "Ce lien d'écoute n'est plus valable.");
    if (link.password_hash && !(save.pass && same(save.pass, passFor(link)))) throw new HttpError(403, 'Ouvre ce lien une fois avec son mot de passe pour en ajouter les sons.');
    const t = get(`SELECT * FROM sound_tracks WHERE id = ? AND ${link.track_id ? 'id' : 'project_id'} = ?`, id(req.body.trackId), link.track_id || link.project_id);
    if (!t || lockedFor(t, req.user.id)) throw new HttpError(404, "Ce son n'est pas dans ce lien.");
    // Une playlist d'un autre membre : seulement si son créateur autorise l'ajout de ses sons (réglage de la playlist).
    const from = link.project_id && get('SELECT kind, members_add, user_id FROM sound_projects WHERE id = ?', link.project_id);
    if (from && from.kind === 'playlist' && !from.members_add && from.user_id !== req.user.id) throw new HttpError(403, "Le créateur de cette playlist n'autorise pas l'ajout de ses sons.");
    const versions = all('SELECT * FROM sound_versions WHERE track_id = ? ORDER BY id', t.id);
    res.status(201).json({ id: copyTrack(t, versions, to.id, link.id, t.id) });
  });
  // Supprimer un titre l'envoie dans la corbeille de l'auteur du projet (même supprimé par un collaborateur).
  app.delete('/api/me/sounds/tracks/:id', ...me, (req, res) => {
    const t = track(req, req.params.id);
    const trash = get(`SELECT id FROM sound_projects WHERE user_id = ? AND kind = 'trash'`, t.owner_id)?.id
      ?? run(`INSERT INTO sound_projects (user_id, title, kind, created_at) VALUES (?, 'Corbeille', 'trash', ?)`, t.owner_id, now()).lastInsertRowid;
    run('UPDATE sound_tracks SET project_id = ?, trashed_from = ?, trashed_at = ? WHERE id = ?', trash, t.project_id, now(), t.id);
    res.json({ ok: true, trashDays: TRASH_DAYS });
  });
  // La corbeille du membre : ses titres supprimés, le projet d'où ils viennent et le jour où ils seront effacés.
  const trashed = (req, tid) => {
    const row = get(`SELECT t.* FROM sound_tracks t JOIN sound_projects p ON p.id = t.project_id WHERE t.id = ? AND p.kind = 'trash' AND p.user_id = ?`, id(tid), req.user.id);
    if (!row) throw new HttpError(404, "Ce titre n'est plus dans la corbeille.");
    return row;
  };
  const trashedProject = (req, pid) => {
    const row = get('SELECT * FROM sound_projects WHERE id = ? AND user_id = ? AND trashed_at IS NOT NULL', id(pid), req.user.id);
    if (!row) throw new HttpError(404, "Ce projet n'est plus dans la corbeille.");
    return row;
  };
  app.get('/api/me/sounds/trash', ...me, (req, res) => {
    const projects = all(`SELECT p.id, p.title, p.cover, p.trashed_at, (SELECT COUNT(*) FROM sound_tracks WHERE project_id = p.id) AS tracks,
        (SELECT COALESCE(SUM(v.size), 0) FROM sound_versions v JOIN sound_tracks t ON t.id = v.track_id WHERE t.project_id = p.id) AS size
      FROM sound_projects p WHERE p.user_id = ? AND p.trashed_at IS NOT NULL ORDER BY p.trashed_at DESC`, req.user.id);
    const rows = all(`SELECT t.id, t.title, t.trashed_at, f.title AS from_title, f.kind AS from_kind,
        (SELECT COALESCE(SUM(size), 0) FROM sound_versions WHERE track_id = t.id) AS size
      FROM sound_tracks t JOIN sound_projects p ON p.id = t.project_id LEFT JOIN sound_projects f ON f.id = t.trashed_from
      WHERE p.kind = 'trash' AND p.user_id = ? ORDER BY t.trashed_at DESC`, req.user.id);
    res.json({ days: TRASH_DAYS, projects: projects.map((p) => ({ id: p.id, title: p.title, cover: media(p.cover), tracks: p.tracks, size: p.size,
      trashedAt: p.trashed_at, purgeAt: p.trashed_at + TRASH_DAYS * 86400_000 })), tracks: rows.map((r) => ({ id: r.id, title: r.title, from: r.from_kind === 'trash' ? null : r.from_title ?? null, size: r.size,
      trashedAt: r.trashed_at, purgeAt: r.trashed_at + TRASH_DAYS * 86400_000 })) });
  });
  // Restaurer : le titre revient à la fin de son projet, ou dans « Sons restaurés » si ce projet a été supprimé entre-temps.
  app.post('/api/me/sounds/trash/:id/restore', ...me, (req, res) => {
    const t = trashed(req, req.params.id);
    if (!t.via_link) freeRoom(req.user.id);
    const to = get(`SELECT id FROM sound_projects WHERE id = ? AND kind != 'trash' AND trashed_at IS NULL`, t.trashed_from)?.id
      ?? get(`SELECT id FROM sound_projects WHERE user_id = ? AND kind = '' AND title = 'Sons restaurés'`, req.user.id)?.id
      ?? run(`INSERT INTO sound_projects (user_id, title, kind, created_at) VALUES (?, 'Sons restaurés', '', ?)`, req.user.id, now()).lastInsertRowid;
    run(`UPDATE sound_tracks SET project_id = ?, trashed_from = NULL, trashed_at = NULL, position = ? WHERE id = ?`, to, nextPosition(to), t.id);
    res.json({ ok: true, projectId: to });
  });
  app.post('/api/me/sounds/trash/projects/:id/restore', ...me, (req, res) => {
    const tp = trashedProject(req, req.params.id);
    freeRoom(req.user.id, get('SELECT COUNT(*) AS n FROM sound_tracks WHERE project_id = ? AND via_link IS NULL', tp.id).n);
    run('UPDATE sound_projects SET trashed_at = NULL WHERE id = ?', tp.id);
    res.json({ ok: true });
  });
  app.delete('/api/me/sounds/trash/projects/:id', ...me, (req, res) => {
    eraseProject(trashedProject(req, req.params.id).id);
    res.json({ ok: true });
  });
  app.delete('/api/me/sounds/trash/:id', ...me, (req, res) => {
    eraseTrack(trashed(req, req.params.id).id);
    res.json({ ok: true });
  });

  // La forme d'onde et la durée, calculées par le navigateur à l'envoi ; la note de version.
  app.patch('/api/me/sounds/versions/:id', ...me, (req, res) => {
    const v = versionOf(req, req.params.id);
    if (Array.isArray(req.body.peaks)) {
      const peaks = req.body.peaks.slice(0, 2000).map((n) => Math.min(1, Math.max(0, Math.round(Number(n) * 1000) / 1000 || 0)));
      run('UPDATE sound_versions SET peaks = ? WHERE id = ?', JSON.stringify(peaks), v.id);
    }
    if (Number.isFinite(Number(req.body.duration))) run('UPDATE sound_versions SET duration = ? WHERE id = ?', Math.max(0, Number(req.body.duration)), v.id);
    if (req.body.note !== undefined) run('UPDATE sound_versions SET note = ? WHERE id = ?', str(req.body.note, 300), v.id);
    res.json({ ok: true });
  });
  app.delete('/api/me/sounds/versions/:id', ...me, (req, res) => {
    const v = versionOf(req, req.params.id);
    const others = all('SELECT id FROM sound_versions WHERE track_id = ? AND id != ? ORDER BY id DESC', v.track_id, v.id);
    if (!others.length) throw new HttpError(400, "C'est la seule version de ce titre : supprime le titre à la place.");
    transaction(() => {
      run('DELETE FROM sound_versions WHERE id = ?', v.id);
      if (v.current_id === v.id) run('UPDATE sound_tracks SET current_id = ? WHERE id = ?', others[0].id, v.track_id);
    });
    removeVersionFiles([v]);
    res.json({ ok: true });
  });

  // Les liens d'écoute : un projet entier ou un seul titre, créés par l'auteur ou par un collaborateur (chacun gère les siens).
  app.post('/api/me/sounds/links', ...pro, (req, res) => {
    rateLimit(`sounds:${req.user.id}`, 300);
    const projectId = req.body.projectId ? project(req, req.body.projectId).id : null;
    const trackId = !projectId && req.body.trackId ? track(req, req.body.trackId).id : null;
    if (!projectId && !trackId) throw new HttpError(400, 'Choisis un projet ou un titre à partager.');
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (password && password.length < 4) throw new HttpError(400, 'Mot de passe : 4 caractères au moins.');
    const expiresAt = req.body.expiresAt ? Number(req.body.expiresAt) : null;
    if (expiresAt !== null && !(expiresAt > now())) throw new HttpError(400, 'La date de fin doit être dans le futur.');
    const token = crypto.randomBytes(12).toString('base64url');
    const defaults = prefsOf(req.user.id).links;
    const lid = run(`INSERT INTO sound_links (token, user_id, project_id, track_id, label, password_hash, expires_at, download, require_account, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, token, req.user.id, projectId, trackId, str(req.body.label, 80), password ? hashPassword(password) : null,
    expiresAt, (req.body.download ?? defaults.download) ? 1 : 0, (req.body.requireAccount ?? defaults.requireAccount) ? 1 : 0, now()).lastInsertRowid;
    res.status(201).json(linkView(get('SELECT * FROM sound_links WHERE id = ?', lid)));
  });
  // Publier un pack : un lien d'écoute ouvert à tous (le premier déjà fait, sinon un nouveau), et les abonnés de la page
  // du beatmaker prévenus (activité et notification), une seule fois par pack.
  app.post('/api/me/sounds/projects/:id/publish', ...pro, (req, res) => {
    const p = project(req, req.params.id);
    if (p.kind !== 'pack' || p.user_id !== req.user.id) throw new HttpError(400, "Seul l'auteur d'un pack de prods le publie.");
    if (p.published_at) throw new HttpError(409, 'Ce pack est déjà publié.');
    if (!get('SELECT 1 FROM sound_tracks WHERE project_id = ?', p.id)) throw new HttpError(400, "Ajoute d'abord des prods au pack.");
    rateLimit(`sounds-publish:${req.user.id}`, 10, 86400_000);
    let link = get(`SELECT * FROM sound_links WHERE project_id = ? AND user_id = ? AND password_hash IS NULL AND require_account = 0
      AND (expires_at IS NULL OR expires_at > ?) ORDER BY id LIMIT 1`, p.id, req.user.id, now());
    if (!link) {
      const lid = run(`INSERT INTO sound_links (token, user_id, project_id, label, download, created_at) VALUES (?, ?, ?, 'Publication', 1, ?)`,
        crypto.randomBytes(12).toString('base64url'), req.user.id, p.id, now()).lastInsertRowid;
      link = get('SELECT * FROM sound_links WHERE id = ?', lid);
    }
    run('UPDATE sound_projects SET published_at = ? WHERE id = ?', now(), p.id);
    const fans = all('SELECT follower_id AS id FROM user_follows WHERE followed_id = ?', req.user.id).map((r) => r.id).filter((x) => x !== req.user.id);
    for (const fan of fans) {
      run(`INSERT INTO user_notifications (user_id, kind, actor_id, page, body, created_at) VALUES (?, 'pack', ?, ?, ?, ?)`, fan, req.user.id, link.token, p.title.slice(0, 140), now());
      push(fan, { title: 'Nouveau pack de prods', body: `${req.user.name || 'Un beatmaker'} a publié « ${p.title} »`, url: `/ecoute?t=${link.token}` });
    }
    res.json({ publishedAt: now(), url: linkView(link).url, notified: fans.length });
  });
  const ownLink = (req) => {
    const l = get('SELECT * FROM sound_links WHERE id = ? AND user_id = ?', id(req.params.id), req.user.id);
    if (!l) throw new HttpError(404, 'Lien introuvable.');
    return l;
  };
  // Les réglages d'un lien : téléchargement, compte exigé, mot de passe ('' le retire), date de fin (null la retire).
  app.patch('/api/me/sounds/links/:id', ...pro, (req, res) => {
    const l = ownLink(req);
    if (typeof req.body.password === 'string' && req.body.password && req.body.password.length < 4) throw new HttpError(400, 'Mot de passe : 4 caractères au moins.');
    const at = req.body.expiresAt ? Number(req.body.expiresAt) : null;
    if (req.body.expiresAt !== undefined && at !== null && !(at > now())) throw new HttpError(400, 'La date de fin doit être dans le futur.');
    if (req.body.download !== undefined) run('UPDATE sound_links SET download = ? WHERE id = ?', req.body.download ? 1 : 0, l.id);
    if (req.body.requireAccount !== undefined) run('UPDATE sound_links SET require_account = ? WHERE id = ?', req.body.requireAccount ? 1 : 0, l.id);
    if (typeof req.body.password === 'string') run('UPDATE sound_links SET password_hash = ? WHERE id = ?', req.body.password ? hashPassword(req.body.password) : null, l.id);
    if (req.body.expiresAt !== undefined) run('UPDATE sound_links SET expires_at = ? WHERE id = ?', at, l.id);
    res.json(linkView(get('SELECT * FROM sound_links WHERE id = ?', l.id)));
  });
  // Une nouvelle adresse pour le lien : l'ancienne ne s'ouvre plus, les réglages et les écoutes restent.
  app.post('/api/me/sounds/links/:id/reset', ...pro, (req, res) => {
    const l = ownLink(req);
    run('UPDATE sound_links SET token = ? WHERE id = ?', crypto.randomBytes(12).toString('base64url'), l.id);
    res.json(linkView(get('SELECT * FROM sound_links WHERE id = ?', l.id)));
  });
  app.delete('/api/me/sounds/links/:id', ...me, (req, res) => {
    if (!run('DELETE FROM sound_links WHERE id = ? AND user_id = ?', id(req.params.id), req.user.id).changes) throw new HttpError(404, 'Lien introuvable.');
    res.json({ ok: true });
  });
  app.delete('/api/me/sounds/comments/:id', ...me, (req, res) => {
    const c = get(`SELECT c.id, c.audio FROM sound_comments c JOIN sound_tracks t ON t.id = c.track_id JOIN sound_projects p ON p.id = t.project_id
      WHERE c.id = ? AND p.user_id = ?`, id(req.params.id), req.user.id);
    if (!c) throw new HttpError(404, 'Commentaire introuvable.');
    run('DELETE FROM sound_comments WHERE id = ?', c.id);
    if (c.audio) fs.rmSync(path.join(commentsDir, c.audio), { force: true });
    res.json({ ok: true });
  });

  // « Réglé » : l'auteur ou un collaborateur coche un retour traité, ou le remet à régler.
  app.patch('/api/me/sounds/comments/:id', ...me, (req, res) => {
    const c = get(`SELECT c.id FROM sound_comments c JOIN sound_tracks t ON t.id = c.track_id JOIN sound_projects p ON p.id = t.project_id
      WHERE c.id = ? AND ${ACCESS}`, id(req.params.id), req.user.id, req.user.id);
    if (!c) throw new HttpError(404, 'Commentaire introuvable.');
    run('UPDATE sound_comments SET resolved_at = ? WHERE id = ?', req.body.resolved ? now() : null, c.id);
    res.json(commentView(get('SELECT * FROM sound_comments WHERE id = ?', c.id)));
  });

  // L'invitation à collaborer : un lien que l'auteur crée (ou renouvelle, l'ancien ne marche plus) et peut couper.
  // La cloche : les 60 dernières notifications des types choisis, avec la pochette du projet quand le membre y a encore accès.
  app.get('/api/me/sounds/notices', ...me, (req, res) => {
    const shown = Object.entries(prefsOf(req.user.id).inbox).filter(([, on]) => on).map(([kind]) => kind);
    const rows = all(`SELECT n.*, u.id AS actor_uid, u.name AS actor_name, u.avatar AS actor_avatar, p.cover, p.id AS pid FROM sound_notices n
      LEFT JOIN users u ON u.id = COALESCE(n.actor_id, CASE WHEN n.kind IN ('play', 'comment', 'save')
        THEN (SELECT MIN(x.id) FROM users x WHERE x.name = n.who HAVING COUNT(*) = 1) END) LEFT JOIN sound_projects p ON p.id = n.project_id AND ${ACCESS}
      WHERE n.user_id = ? AND n.kind IN (${shown.map(() => '?').join(',') || "''"}) ORDER BY n.at DESC, n.id DESC LIMIT 60`,
    req.user.id, req.user.id, req.user.id, ...shown);
    res.json({ items: rows.map((n) => ({ id: n.id, kind: n.kind, who: n.who, text: n.text, at: n.at, seen: !!n.seen, projectId: n.pid || null, cover: media(n.cover),
      actor: n.actor_uid ? person({ id: n.actor_uid, name: n.actor_name, avatar: n.actor_avatar }) : null })) });
  });
  app.post('/api/me/sounds/notices/seen', ...me, (req, res) => {
    run('UPDATE sound_notices SET seen = 1 WHERE user_id = ? AND seen = 0', req.user.id);
    res.json({ ok: true });
  });

  app.post('/api/me/sounds/projects/:id/invite', ...pro, (req, res) => {
    const p = ownProject(req, req.params.id);
    const token = crypto.randomBytes(12).toString('base64url');
    run('UPDATE sound_projects SET invite_token = ? WHERE id = ?', token, p.id);
    res.json({ url: `${config.siteUrl}/mes-sons#/invite/${token}` });
  });
  app.delete('/api/me/sounds/projects/:id/invite', ...me, (req, res) => {
    run('UPDATE sound_projects SET invite_token = NULL WHERE id = ?', ownProject(req, req.params.id).id);
    res.json({ ok: true });
  });
  // Retirer un collaborateur (l'auteur), ou quitter le projet (le collaborateur lui-même).
  app.delete('/api/me/sounds/projects/:id/collabs/:user', ...me, (req, res) => {
    const p = project(req, req.params.id), who = id(req.params.user);
    if (p.user_id !== req.user.id && who !== req.user.id) throw new HttpError(403, "Seul l'auteur du projet peut retirer un collaborateur.");
    run('DELETE FROM sound_collabs WHERE project_id = ? AND user_id = ?', p.id, who);
    res.json({ ok: true });
  });
  const invitation = (token) => {
    const p = get(`SELECT p.*, u.name AS owner_name, u.avatar AS owner_avatar FROM sound_projects p JOIN users u ON u.id = p.user_id
      WHERE p.invite_token = ? AND p.trashed_at IS NULL`, str(token, 40));
    if (!p || !p.invite_token) throw new HttpError(404, "Cette invitation n'existe pas ou n'est plus valable.");
    return p;
  };
  app.get('/api/sounds/invite/:token', ...pro, (req, res) => {
    const p = invitation(req.params.token);
    res.json({ project: p.title, cover: media(p.cover), owner: person({ id: p.user_id, name: p.owner_name, avatar: p.owner_avatar }),
      projectId: p.id, mine: p.user_id === req.user.id,
      already: !!get('SELECT 1 FROM sound_collabs WHERE project_id = ? AND user_id = ?', p.id, req.user.id) });
  });
  app.post('/api/sounds/invite/:token/accept', ...pro, (req, res) => {
    rateLimit(`sounds-invite:${req.user.id}`, 60);
    const p = invitation(req.params.token);
    if (p.user_id === req.user.id) throw new HttpError(400, "C'est ton propre projet.");
    if (run('INSERT OR IGNORE INTO sound_collabs (project_id, user_id, created_at) VALUES (?, ?, ?)', p.id, req.user.id, now()).changes) {
      notice(membersOf(p.id), 'join', { actor: req.user, text: `a rejoint « ${p.title} »`, projectId: p.id });
    }
    res.json({ projectId: p.id });
  });


  // ——— Le tableur d'un projet (menu ⋯ « Tableur ») : qui fait quoi, pour combien, et si c'est payé. ———
  // Réservé aux grades ONIRIQUE, admins et fondateurs. Aucun argent ne passe par le site : le prix est une promesse,
  // l'auteur du projet coche « Payé » quand il a réglé la personne lui-même.
  const sheetProject = (req) => {
    if (!SHEET_ROLES.includes(req.user.role)) throw new HttpError(403, 'Le tableur est réservé aux membres ONIRIQUE, aux admins et aux fondateurs.');
    return project(req, req.params.id);
  };
  const sheetRow = (p, rid) => {
    const r = get('SELECT * FROM sound_sheet_rows WHERE id = ? AND project_id = ?', id(rid), p.id);
    if (!r) throw new HttpError(404, 'Ligne introuvable.');
    return r;
  };
  const sheetView = (p, viewer) => {
    const collabs = new Set(membersOf(p.id));
    const rows = all(`SELECT r.*, u.name AS member_name, u.avatar AS member_avatar FROM sound_sheet_rows r
      LEFT JOIN users u ON u.id = r.member_id WHERE r.project_id = ? ORDER BY r.position, r.id`, p.id).map((r) => ({
      id: r.id, role: r.role, name: r.member_id ? r.member_name : r.name, memberId: r.member_id,
      member: r.member_id ? person({ id: r.member_id, name: r.member_name, avatar: r.member_avatar }) : null,
      task: r.task, price: r.price, status: r.status, deadline: r.deadline, note: r.note, paid: !!r.paid, paidAt: r.paid_at,
      inProject: !!r.member_id && collabs.has(r.member_id), mine: r.member_id === viewer.id,
    }));
    const sum = (f) => rows.filter(f).reduce((s, r) => s + (r.price || 0), 0);
    return { title: p.title, owner: p.user_id === viewer.id, rows,
      total: sum(() => true), paid: sum((r) => r.paid), due: sum((r) => !r.paid) };
  };
  const sheetFields = (b, r, owner) => {
    const out = {};
    if (owner) {
      if (b.role !== undefined) out.role = str(b.role, 60);
      if (b.name !== undefined) out.name = str(b.name, 80);
      if (b.task !== undefined) out.task = str(b.task, 200);
      if (b.deadline !== undefined) out.deadline = /^\d{4}-\d{2}-\d{2}$/.test(b.deadline) ? b.deadline : '';
      if (b.memberId !== undefined) {
        const m = b.memberId ? get('SELECT id, role FROM users WHERE id = ?', id(b.memberId)) : null;
        if (b.memberId && !SHEET_ROLES.includes(m?.role)) throw new HttpError(400, 'Choisis un membre ONIRIQUE, un admin ou un fondateur.');
        out.member_id = m?.id || null;
      }
      if (b.paid !== undefined) { out.paid = b.paid ? 1 : 0; out.paid_at = b.paid ? (r?.paid ? r.paid_at : now()) : null; }
    }
    // Le prix (le devis), le statut et la note : l'auteur, ou la personne de la ligne.
    if (b.price !== undefined) {
      const cents = Math.round(Number(b.price) * 100);
      if (b.price !== null && b.price !== '' && !(cents >= 0 && cents <= 10_000_000)) throw new HttpError(400, 'Prix invalide.');
      out.price = b.price === null || b.price === '' ? null : cents;
    }
    if (b.status !== undefined) {
      if (!SHEET_STATUSES.includes(b.status)) throw new HttpError(400, 'Statut inconnu.');
      out.status = b.status;
    }
    if (b.note !== undefined) out.note = typeof b.note === 'string' ? b.note.trim().slice(0, 1000) : '';
    return out;
  };
  app.get('/api/me/sounds/projects/:id/sheet', ...me, (req, res) => res.json(sheetView(sheetProject(req), req.user)));
  app.post('/api/me/sounds/projects/:id/sheet', ...me, (req, res) => {
    const p = sheetProject(req);
    if (p.user_id !== req.user.id) throw new HttpError(403, "Seul l'auteur du projet ajoute des lignes.");
    rateLimit(`sheet:${req.user.id}`, 200);
    const f = sheetFields(req.body || {}, null, true);
    const pos = get('SELECT COALESCE(MAX(position), 0) + 1 AS n FROM sound_sheet_rows WHERE project_id = ?', p.id).n;
    const cols = Object.keys(f);
    run(`INSERT INTO sound_sheet_rows (project_id, position, created_at${cols.map((c) => `, ${c}`).join('')})
      VALUES (?, ?, ?${cols.map(() => ', ?').join('')})`, p.id, pos, now(), ...Object.values(f));
    res.json(sheetView(p, req.user));
  });
  app.patch('/api/me/sounds/projects/:id/sheet/:row', ...me, (req, res) => {
    const p = sheetProject(req), r = sheetRow(p, req.params.row), owner = p.user_id === req.user.id;
    if (!owner && r.member_id !== req.user.id) throw new HttpError(403, "Seuls l'auteur du projet et la personne de la ligne la modifient.");
    const f = sheetFields(req.body || {}, r, owner);
    if (Object.keys(f).length) run(`UPDATE sound_sheet_rows SET ${Object.keys(f).map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, ...Object.values(f), r.id);
    // La personne de la ligne donne son prix : l'auteur est prévenu.
    if (!owner && f.price !== undefined && f.price !== r.price) {
      notice([p.user_id], 'sheet', { actor: req.user, text: `propose ${f.price === null ? 'un prix' : eurosFr(f.price)} pour « ${r.task || r.role || p.title} » (${p.title})`, projectId: p.id });
    }
    res.json(sheetView(p, req.user));
  });
  app.delete('/api/me/sounds/projects/:id/sheet/:row', ...me, (req, res) => {
    const p = sheetProject(req);
    if (p.user_id !== req.user.id) throw new HttpError(403, "Seul l'auteur du projet retire des lignes.");
    run('DELETE FROM sound_sheet_rows WHERE id = ?', sheetRow(p, req.params.row).id);
    res.json(sheetView(p, req.user));
  });
  // Inviter la personne de la ligne dans le projet : elle devient collaboratrice (pistes, versions, tableur).
  app.post('/api/me/sounds/projects/:id/sheet/:row/invite', ...me, (req, res) => {
    const p = sheetProject(req), r = sheetRow(p, req.params.row);
    if (p.user_id !== req.user.id) throw new HttpError(403, "Seul l'auteur du projet invite.");
    if (!r.member_id) throw new HttpError(400, "Choisis d'abord un membre ONIRIQUE sur cette ligne.");
    if (r.member_id !== p.user_id && run('INSERT OR IGNORE INTO sound_collabs (project_id, user_id, created_at) VALUES (?, ?, ?)', p.id, r.member_id, now()).changes) {
      notice([r.member_id], 'join', { actor: req.user, text: `t'a ajouté au projet « ${p.title} » (${r.task || r.role || 'tableur'})`, projectId: p.id });
      push(r.member_id, { title: `Projet « ${p.title} »`, body: `${req.user.name || 'Un membre'} t'a ajouté au projet : ${r.task || r.role || 'ouvre le tableur'}.`, url: `${config.siteUrl}/mes-sons#/p/${p.id}` });
    }
    res.json(sheetView(p, req.user));
  });
  // Les membres qu'on peut mettre sur une ligne (recherche par nom).
  app.get('/api/me/sounds/sheet-members', ...me, (req, res) => {
    if (!SHEET_ROLES.includes(req.user.role)) throw new HttpError(403, 'Réservé aux membres ONIRIQUE.');
    const q = `%${str(req.query.q, 40).replace(/[%_]/g, '')}%`;
    res.json({ members: all(`SELECT id, name, avatar FROM users WHERE role IN (${SHEET_ROLES.map(() => '?').join(', ')})
      AND name LIKE ? ORDER BY name LIMIT 12`, ...SHEET_ROLES, q).map(person) });
  });

  // Le quota par membre et le seuil du disque, pour les fondateurs.
  app.get('/api/admin/sounds', requireUser, (req, res) => {
    if (req.user.role !== 'founder') throw new HttpError(403, 'Réservé aux fondateurs.');
    const d = disk();
    res.json({ quotaGb: quotaBytes() / GB, diskUsed: d.used, diskTotal: d.total, diskMax: diskMax(),
      stored: get('SELECT COALESCE(SUM(size), 0) AS n FROM sound_versions').n });
  });
  app.put('/api/admin/sounds', requireUser, (req, res) => {
    if (req.user.role !== 'founder') throw new HttpError(403, 'Réservé aux fondateurs.');
    const gb = Number(req.body.quotaGb);
    if (!(gb >= 0.1 && gb <= 1000)) throw new HttpError(400, 'Quota : entre 0,1 et 1000 Go.');
    setSetting('sounds_quota_gb', gb);
    res.json({ quotaGb: gb });
  });

  // ——— Le côté auditeur : ecoute.html?t=<jeton> ———

  /** Le lien demandé, s'il est encore valable et que son auteur est toujours membre ; le mot de passe ou le laissez-passer vérifié. */
  /** Un membre connecté qui n'est pas l'auteur peut enregistrer le projet dans « ONIRIQUE CLOUD ». */
  function saveState(req, link) {
    const viewer = optionalUser(req);
    const p = linkProject(link);
    const canSave = !!viewer && can(viewer, 'sounds') && viewer.id !== link.user_id && viewer.id !== p.user_id
      && !get('SELECT 1 FROM sound_collabs WHERE project_id = ? AND user_id = ?', p.id, viewer.id);
    return { canSave, saved: canSave && !!get('SELECT 1 FROM sound_saves WHERE user_id = ? AND link_id = ?', viewer.id, link.id) };
  }

  function openLink(req) {
    const link = get(`SELECT l.*, u.name AS owner_name, u.email AS owner_email, u.avatar AS owner_avatar FROM sound_links l JOIN users u ON u.id = l.user_id
      WHERE l.token = ? AND ${LINK_OPEN} AND ${canSql('sounds', 'u.role', 'u.id')}`, str(req.params.token, 40));
    if (!link || (link.expires_at && link.expires_at < now())) throw new HttpError(404, "Ce lien d'écoute n'existe pas ou n'est plus valable.");
    if (link.require_account && !optionalUser(req)) {
      throw Object.assign(new HttpError(401, 'Connecte-toi à ton compte ONIRIQUE pour écouter ce lien.'), { data: { account: true } });
    }
    if (link.password_hash) {
      const pass = typeof req.body?.pass === 'string' ? req.body.pass : '';
      if (!(pass && same(pass, passFor(link)))) {
        const password = typeof req.body?.password === 'string' ? req.body.password : '';
        if (!password) throw new HttpError(401, 'Ce lien est protégé par un mot de passe.');
        rateLimit(`sounds-password:${req.ip}`, 20);
        if (!verifyPassword(password, link.password_hash)) throw new HttpError(401, 'Mot de passe incorrect.');
      }
    }
    return link;
  }
  const linkTracks = (link) => all(`SELECT t.*, v.id AS vid, v.filename, v.size, v.duration, v.peaks, v.note, v.created_at AS vat, v.track_id
    FROM sound_tracks t JOIN sound_versions v ON v.id = t.current_id
    WHERE ${link.track_id ? 't.id = ?' : 't.project_id = ?'} ORDER BY t.position, t.id`, link.track_id || link.project_id);

  // Prévient celui qui a partagé le lien, sur ses appareils et par e-mail, selon ses réglages. Un même geste d'une même
  // personne ne prévient qu'une fois par jour ; l'e-mail attend de savoir qui c'est (compte ou nom donné).
  const told = new Map();
  function tell(link, event, { who, title, key, actor = null }) {
    const k = `${event}:${link.id}:${key}`;
    if (told.get(k) > now()) return;
    if (told.size > 20000) told.clear();
    told.set(k, now() + 86400_000);
    const where = link.label ? ` (lien « ${link.label} »)` : '';
    const verb = {
      play: `écoute « ${title} »`,
      download: `a téléchargé « ${title} »`,
      comment: `a commenté « ${title} »`,
      save: `a ajouté « ${title} » à son ONIRIQUE CLOUD`,
    }[event];
    const text = `${who || "Quelqu'un"} ${verb}`;
    notice([link.user_id], event, { actor, who, text: verb + where, projectId: link.project_id || get('SELECT project_id FROM sound_tracks WHERE id = ?', link.track_id)?.project_id });
    if (wants(link.user_id, event, 'push')) push(link.user_id, { title: 'ONIRIQUE CLOUD', body: text + where, url: '/mes-sons' });
    if (who && wants(link.user_id, event, 'mail')) {
      sendMail(link.owner_email, `${text} — ONIRIQUE`, `${text}${where}.\n\n${config.siteUrl}/mes-sons\n\nONIRIQUE`,
        undefined, { buttonLabel: 'Ouvrir ONIRIQUE CLOUD', eyebrow: 'ONIRIQUE CLOUD' }).catch((error) => console.error('Avis ONIRIQUE CLOUD :', error.message));
    }
  }
  const nameOf = (user) => (user ? user.name || user.email : null);
  // Le destinataire d'un mail de pack venu par son lien (r) : son nom, sinon son adresse.
  const contactOf = (link, req) => recipientFor(link.user_id, req.body?.r || req.query?.r);
  const contactName = (r) => (r ? r.name || r.email : null);
  const linkTitle = (link) => (link.track_id ? get('SELECT title FROM sound_tracks WHERE id = ?', link.track_id)?.title
    : get('SELECT title FROM sound_projects WHERE id = ?', link.project_id)?.title) || '';

  app.post('/api/sounds/share/:token/save', ...pro, (req, res) => {
    const link = openLink(req);
    if (!saveState(req, link).canSave) throw new HttpError(400, "Ce projet est déjà dans ONIRIQUE CLOUD : c'est le tien, ou tu y collabores.");
    run('INSERT OR IGNORE INTO sound_saves (user_id, link_id, pass, created_at) VALUES (?, ?, ?, ?)',
      req.user.id, link.id, link.password_hash ? passFor(link) : null, now());
    tell(link, 'save', { actor: req.user, who: nameOf(req.user), title: linkTitle(link), key: req.user.id });
    res.status(201).json({ saved: true });
  });
  app.delete('/api/sounds/share/:token/save', ...me, (req, res) => {
    run('DELETE FROM sound_saves WHERE user_id = ? AND link_id = (SELECT id FROM sound_links WHERE token = ?)', req.user.id, str(req.params.token, 40));
    res.json({ saved: false });
  });

  app.post('/api/sounds/share/:token', (req, res) => {
    rateLimit(`sounds-share:${req.ip}`, 300);
    const link = openLink(req);
    const p = linkProject(link);
    const viewerId = optionalUser(req)?.id;
    const tracks = linkTracks(link).filter((t) => !lockedFor(t, viewerId));
    const comments = all(`SELECT * FROM sound_comments WHERE link_id = ? ORDER BY at`, link.id);
    // Un fondateur peut simuler l'achat d'une prod en vente, même sans compte de paiement branché, pour voir les licences.
    const simulate = p.kind === 'pack' && optionalUser(req)?.role === 'founder';
    // Les prods d'un pack se téléchargent toujours ; le destinataire d'un mail est suivi jusqu'au téléchargement.
    const download = !!link.download || p.kind === 'pack', contact = contactOf(link, req);
    trackRecipient(contact, 'visit');
    res.set('Cache-Control', 'no-store');
    res.json({
      pass: link.password_hash ? passFor(link) : null,
      ...saveState(req, link), simulate, pay: p.kind === 'pack' ? payMethods(p.user_id) : [],
      owner: p.artist || p.author_name || 'ONIRIQUE', ownerAvatar: media(p.author_avatar), ownerHandle: profileHandle(p.user_id), title: link.track_id ? get('SELECT title FROM sound_tracks WHERE id = ?', link.track_id)?.title : p.title, project: p.title, cover: media(p.cover), background: media(p.background), buttonColor: p.button_color, coverBy: p.cover_by, releaseDate: p.release_date,
      download, about: aboutOf(p.user_id, false), contact: p.kind === 'pack' ? p.author_instagram || null : null,
      tag: p.kind === 'pack' ? tagOf(p.user_id) : null,
      collabAbouts: aboutsOf(all('SELECT u.id, u.name FROM sound_collabs c JOIN users u ON u.id = c.user_id WHERE c.project_id = ? ORDER BY c.created_at', p.id)),
      // Une playlist : ses titres Spotify (ou Deezer, Apple Music) aussi, à leur place parmi les sons du CLOUD.
      items: p.kind === 'playlist' && !link.track_id ? shareItems(p.id, optionalUser(req)?.id) : [],
      // Un pack de pochettes : ses visuels (copies filigranées) au lieu de sons.
      kind: p.kind, visuals: link.track_id ? [] : visualsOf(p),
      tracks: tracks.map((t) => ({
        id: t.id, position: t.position, title: t.title, stage: t.stage, day: t.day, credits: creditsOf(t), lyrics: t.lyrics, bpm: t.bpm, key: t.music_key,
        offers: p.kind === 'pack' ? offersOf(t, p.user_id, simulate) : [], sold: !!t.sold,
        version: { id: t.vid, filename: t.filename, duration: t.duration, peaks: JSON.parse(t.peaks), url: audioUrl(t.vid), downloadUrl: download && !t.via_link ? audioUrl(t.vid, true, link.id, contact?.token, viewerId) : null },
        comments: comments.filter((c) => c.track_id === t.id).map(commentView), private: !!t.private,
      })),
      // Les sons privés, pour qui n'en est pas membre : leur place et leur nom, rien pour les écouter.
      hidden: linkTracks(link).filter((t) => lockedFor(t, viewerId)).map((t) => ({ id: t.id, position: t.position, title: t.title })),
    });
  });

  // Une écoute : comptée, et l'auteur prévenu (une fois par jour, par titre et par auditeur).
  app.post('/api/sounds/share/:token/play', (req, res) => {
    rateLimit(`sounds-play:${req.ip}`, 200);
    const link = openLink(req);
    const listener = optionalUser(req);
    const t = linkTracks(link).find((row) => row.id === id(req.body.trackId) && !lockedFor(row, listener?.id));
    if (!t) throw new HttpError(404, 'Titre introuvable.');
    const listenerId = listener && listener.id !== link.user_id ? listener.id : null;
    // L'auditeur : son compte s'il est connecté, sinon l'identifiant que son navigateur garde (pour compter les personnes).
    const who = listener ? `u${listener.id}` : str(req.body.listener, 40).replace(/[^\w-]/g, '');
    const play = run('INSERT INTO sound_plays (link_id, track_id, user_id, listener, created_at) VALUES (?, ?, ?, ?, ?)', link.id, t.id, listenerId, who, now()).lastInsertRowid;
    const contact = contactOf(link, req);
    trackRecipient(contact, 'play', t.title);
    if (listener?.id !== link.user_id) tell(link, 'play', { actor: contactName(contact) ? null : listener, who: contactName(contact) || nameOf(listener), title: t.title, key: `${t.id}:${listenerId || contact?.id || req.ip}` });
    res.json({ ok: true, play });
  });
  // Jusqu'où l'écoute est allée : envoyé pendant la lecture, seul le point le plus loin est gardé.
  app.post('/api/sounds/share/:token/progress', (req, res) => {
    rateLimit(`sounds-progress:${req.ip}`, 600);
    const link = openLink(req);
    const reached = Number(req.body.reached), length = Number(req.body.length);
    if (!(reached >= 0 && length > 0 && length < 86400)) throw new HttpError(400, 'Écoute invalide.');
    run('UPDATE sound_plays SET reached = MAX(reached, ?), length = ? WHERE rowid = ? AND link_id = ?', Math.min(reached, length), length, id(req.body.play), link.id);
    res.json({ ok: true });
  });

  const addComment = (t, linkId, user, author, { body: raw, at: moment }, voice = null) => {
    const body = str(raw, 1000);
    if (!body && !voice) throw new HttpError(400, 'Écris ton commentaire.');
    const at = Math.max(0, Math.min(Number(moment) || 0, t.duration || 86400));
    const cid = run(`INSERT INTO sound_comments (track_id, version_id, link_id, user_id, author, at, body, audio, audio_mime, audio_duration, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, t.id, t.vid, linkId, user?.id ?? null, author, at, body,
      voice?.file ?? null, voice?.mime ?? null, voice?.duration ?? 0, now()).lastInsertRowid;
    return commentView(get('SELECT * FROM sound_comments WHERE id = ?', cid));
  };
  app.post('/api/sounds/share/:token/comments', (req, res) => {
    rateLimit(`sounds-comment:${req.ip}`, 30);
    const link = openLink(req);
    const listener = optionalUser(req);
    const t = linkTracks(link).find((row) => row.id === id(req.body.trackId) && !lockedFor(row, listener?.id));
    if (!t) throw new HttpError(404, 'Titre introuvable.');
    const author = str(listener?.name, 60) || str(req.body.name, 60);
    if (!author) throw new HttpError(400, 'Indique ton nom.');
    const c = addComment(t, link.id, listener, author, req.body);
    if (listener?.id !== link.user_id) tell(link, 'comment', { actor: listener, who: author, title: t.title, key: `c${c.id}` });
    res.status(201).json(c);
  });
  // Un membre du projet commente un titre sans passer par un lien : seuls les membres le voient.
  app.post('/api/me/sounds/tracks/:id/comments', ...me, (req, res) => {
    rateLimit(`sounds:${req.user.id}`, 300);
    const own = track(req, req.params.id);
    const t = !lockedFor(own, req.user.id) && get(`SELECT t.*, v.id AS vid, v.duration FROM sound_tracks t LEFT JOIN sound_versions v ON v.id = t.current_id WHERE t.id = ?`, own.id);
    if (!t) throw new HttpError(404, 'Titre introuvable.');
    const c = addComment(t, null, req.user, str(req.user.name, 60) || 'ONIRIQUE', req.body);
    notice(membersOf(t.project_id), 'comment', { actor: req.user, text: `a commenté « ${t.title} »`, projectId: t.project_id });
    res.status(201).json(c);
  });

  // Un retour vocal d'un membre du projet : le son enregistré au micro, envoyé tel quel (M4A, MP3, OGG, WAV ou WebM),
  // posé à ?at= secondes du titre, d'une durée de ?duration= secondes.
  app.post('/api/me/sounds/tracks/:id/comments/voice', ...me, wrap(async (req, res) => {
    rateLimit(`sounds:${req.user.id}`, 300);
    const own = track(req, req.params.id);
    const t = !lockedFor(own, req.user.id) && get(`SELECT t.*, v.id AS vid, v.duration FROM sound_tracks t LEFT JOIN sound_versions v ON v.id = t.current_id WHERE t.id = ?`, own.id);
    if (!t) throw new HttpError(404, 'Titre introuvable.');
    const file = await receiveFile(req, commentsDir, MAX_VOICE);
    const stored = path.join(commentsDir, file.storedAs);
    const head = Buffer.alloc(12);
    const fd = fs.openSync(stored, 'r');
    fs.readSync(fd, head, 0, 12, 0);
    fs.closeSync(fd);
    const mime = head.subarray(0, 4).equals(Buffer.from('1a45dfa3', 'hex')) ? 'audio/webm' : audioType(head);
    if (!mime) {
      fs.rmSync(stored, { force: true });
      throw new HttpError(400, 'Envoie un vocal (M4A, MP3, OGG, WAV ou WebM).');
    }
    const duration = Math.max(0, Math.min(3600, Number(req.query.duration) || 0));
    const c = addComment(t, null, req.user, str(req.user.name, 60) || 'ONIRIQUE', { body: '', at: req.query.at }, { file: file.storedAs, mime, duration });
    notice(membersOf(t.project_id), 'comment', { actor: req.user, text: `a laissé un retour vocal sur « ${t.title} »`, projectId: t.project_id });
    res.status(201).json(c);
  }));
  // Le son d'un retour vocal, par son adresse signée.
  app.get('/api/sounds/comment-audio/:id', (req, res, next) => {
    const cid = id(req.params.id), e = Number(req.query.e), s = String(req.query.s || '');
    if (!(e > now()) || !same(s, sign(`comment.${cid}.${e}`))) throw new HttpError(403, 'Ce vocal a expiré : recharge la page.');
    const c = get('SELECT audio, audio_mime FROM sound_comments WHERE id = ?', cid);
    if (!c?.audio) throw new HttpError(404, 'Vocal introuvable.');
    res.set({ 'Cache-Control': 'private, max-age=21600', 'X-Content-Type-Options': 'nosniff' }).type(c.audio_mime || 'audio/mp4')
      .sendFile(path.join(commentsDir, c.audio), (error) => error && next(new HttpError(404, 'Vocal introuvable.')));
  });

  // La page d'écoute, servie avec l'aperçu de son lien (nginx envoie /ecoute et /covers ici).
  app.get(['/ecoute', '/ecoute.html', '/covers', '/covers.html'], wrap(async (req, res) => {
    const token = String(req.query.t || '');
    const v = previewOf(token);
    // La couleur de l'aperçu Discord (theme-color) vient de la pochette ; calculée avec l'image, puis gardée.
    if (v && !v.locked && v.cover) {
      const file = path.join(config.mediaDir, path.basename(v.cover));
      if (fs.existsSync(file)) v.accent = await accentOf(file, (await import('sharp')).default);
    }
    const html = listeningHtml(v, token);
    if (!html) throw new HttpError(404, 'Page introuvable.');
    res.set('Cache-Control', 'no-cache').type('html').send(html);
  }));
  // L'image d'aperçu : fabriquée une fois par version (titre, pochette, date…), puis gardée.
  app.get('/api/sounds/share/:token/apercu.png', wrap(async (req, res) => {
    rateLimit(`sounds-apercu:${req.ip}`, 120);
    const v = previewOf(req.params.token);
    const dir = path.join(config.mediaDir, 'apercus-sons');
    const name = `${v ? v.link.id : 'x'}-${previewKey(v)}.png`;
    const target = path.join(dir, name);
    if (!fs.existsSync(target)) {
      fs.mkdirSync(dir, { recursive: true });
      if (v) for (const old of fs.readdirSync(dir)) if (old.startsWith(`${v.link.id}-`)) fs.rmSync(path.join(dir, old), { force: true });
      fs.writeFileSync(target, (await previewImage(v)).png);
    }
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' }).sendFile(target);
  }));

  // Le fichier audio, par une adresse signée ; la lecture peut sauter n'importe où (Range, géré par sendFile).
  app.get('/api/sounds/audio/:id', wrap(async (req, res) => {
    const e = Number(req.query.e), d = req.query.d === '1' ? 1 : 0, l = d ? id(req.query.l) : 0, s = String(req.query.s || '');
    const rr = l ? str(req.query.r, 64) : '', u = l ? id(req.query.u) : 0;
    if (!(e > now()) || !same(s, sign(`${id(req.params.id)}.${e}.${d}${l ? `.${l}` : ''}${rr ? `.r${rr}` : ''}${u ? `.u${u}` : ''}`))) throw new HttpError(403, "Ce lien d'écoute a expiré : recharge la page.");
    const v = get('SELECT * FROM sound_versions WHERE id = ?', id(req.params.id));
    if (!v) throw new HttpError(404, 'Son introuvable.');
    // Une prod de pack téléchargée depuis un lien part avec le tag de son producteur (s'il en a un).
    const tag = l && packTag(v);
    let file = path.join(soundsDir, v.stored_as);
    if (tag) {
      try { file = await taggedFile(file, path.join(soundsDir, tag.stored_as), `${v.id}-${path.parse(tag.stored_as).name}`); } catch (error) {
        console.error(`[tag] version ${v.id} : ${error.message}`);
        throw new HttpError(503, 'Téléchargement indisponible pour le moment : réessaie dans un instant.');
      }
    }
    res.set({ 'Content-Type': tag ? 'audio/mpeg' : v.mime, 'Cache-Control': 'private, max-age=21600', 'X-Content-Type-Options': 'nosniff' });
    if (d) res.attachment(tag ? `${path.parse(v.filename).name}.mp3` : v.filename);
    const link = l && get('SELECT l.*, u.email AS owner_email FROM sound_links l JOIN users u ON u.id = l.user_id WHERE l.id = ?', l);
    if (link) {
      const title = get('SELECT title FROM sound_tracks WHERE id = ?', v.track_id)?.title || v.filename, contact = recipientFor(link.user_id, rr);
      // Un lecteur qui reprend le fichier par morceaux (Range) ne compte qu'une fois.
      if (!req.headers.range || /^bytes=0-/.test(req.headers.range)) trackRecipient(contact, 'download', title);
      const actor = u ? get('SELECT id, name, email FROM users WHERE id = ?', u) : null;
      tell(link, 'download', { actor: contactName(contact) ? null : actor, who: contactName(contact) || nameOf(actor), title, key: `${v.id}:${contact?.id || u || req.ip}` });
    }
    res.sendFile(file);
  }));

  // Télécharger un projet entier : un lien signé de dix minutes (un téléchargement ne porte pas la connexion), qui vérifie
  // encore l'accès au moment de l'envoi, puis le .zip, écrit au fil de l'envoi.
  app.post('/api/me/sounds/projects/:id/zip', ...pro, (req, res) => {
    const p = project(req, req.params.id), e = now() + 10 * 60_000;
    res.json({ url: `/api/sounds/zip/${p.id}?u=${req.user.id}&e=${e}&s=${sign(`zip.${p.id}.${req.user.id}.${e}`)}` });
  });
  app.get('/api/sounds/zip/:id', wrap(async (req, res) => {
    rateLimit(`sounds-zip:${req.ip}`, 30);
    const pid = id(req.params.id), uid = id(req.query.u), e = Number(req.query.e), s = String(req.query.s || '');
    if (!(e > now()) || !same(s, sign(`zip.${pid}.${uid}.${e}`))) throw new HttpError(403, 'Ce lien de téléchargement a expiré : relance-le depuis ONIRIQUE CLOUD.');
    const p = get(`SELECT p.* FROM sound_projects p WHERE p.id = ? AND ${ACCESS}`, pid, uid, uid);
    if (!p) throw new HttpError(404, 'Projet introuvable.');
    const entries = projectZip(p), bytes = zipSize(entries);
    if (bytes > 0xFFFFFFFE) throw new HttpError(413, 'Ce projet dépasse 4 Go : télécharge ses titres un par un.');
    res.set({ 'Content-Type': 'application/zip', 'Content-Length': String(bytes), 'Cache-Control': 'no-store' });
    res.attachment(`${zipName(p.title)}.zip`);
    // Une coupure en cours d'envoi (fichier disparu, connexion fermée) arrête l'archive : le navigateur la voit incomplète.
    await writeZip(res, entries).catch((error) => { console.error(`[zip] projet ${p.id} : ${error.message}`); res.destroy(); });
  }));

  // Le tag du producteur : le fichier en corps brut (10 Mo au plus), son nom dans ?filename= ; le nouveau remplace l'ancien.
  const dropTag = (userId) => {
    const old = get('SELECT stored_as FROM sound_tags WHERE user_id = ?', userId);
    run('DELETE FROM sound_tags WHERE user_id = ?', userId);
    if (old) fs.rmSync(path.join(soundsDir, old.stored_as), { force: true });
  };
  app.put('/api/me/sounds/tag', ...pro, wrap(async (req, res) => {
    rateLimit(`sounds-upload:${req.user.id}`, 200, 3600_000);
    if (Number(req.headers['content-length']) > MAX_TAG) throw new HttpError(413, 'Tag trop lourd : 10 Mo au plus.');
    const file = await receiveAudio(req);
    dropTag(req.user.id);
    run('INSERT INTO sound_tags (user_id, filename, stored_as, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?)', req.user.id, file.filename, file.storedAs, file.mime, file.size, now());
    res.status(201).json({ tag: tagOf(req.user.id) });
  }));
  app.delete('/api/me/sounds/tag', ...me, (req, res) => { dropTag(req.user.id); res.json({ tag: null }); });
  app.get('/api/sounds/tag/:id', (req, res) => {
    const uid = id(req.params.id), e = Number(req.query.e);
    if (!(e > now()) || !same(String(req.query.s || ''), sign(`tag.${uid}.${e}`))) throw new HttpError(403, 'Ce lien a expiré : recharge la page.');
    const g = get('SELECT * FROM sound_tags WHERE user_id = ?', uid);
    if (!g) throw new HttpError(404, 'Tag introuvable.');
    res.set({ 'Content-Type': g.mime, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    if (req.query.d === '1') res.attachment(g.filename);
    res.sendFile(path.join(soundsDir, g.stored_as));
  });

  mountBeatStore(app, { me: pro, track, room, receiveFile, openLink, linkTracks: (link) => linkTracks(link).filter((t) => !t.private), linkProject, soundsDir, audioType, wrap });
  mountPackSend(app, { me: pro, ownProject, sign, wrap });
  mountBeatTube(app, { me: pro, track, soundsDir, wrap, receiveImage, removeMedia });
  mountBeatScan(app, { me: pro, soundsDir });
}

// Les rappels de sortie : sept jours avant et la veille, à partir de 9 h (heure de Paris), un e-mail à l'auteur du projet et
// à ses collaborateurs avec ce qu'il reste à faire. Chaque rappel ne part qu'une fois par date de sortie.
const parisDay = (date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(date);
const parisHour = () => Number(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
const dayShift = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400_000).toISOString().slice(0, 10);
const longDate = (day) => new Date(day + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export async function remindReleases({ force = false } = {}) {
  if (!force && parisHour() < 9) return 0;
  const today = parisDay();
  let sent = 0;
  for (const p of all(`SELECT * FROM sound_projects WHERE release_date > ? AND plan != '' AND trashed_at IS NULL`, today)) {
    const plan = planOf(p);
    const left = Math.round((Date.parse(p.release_date) - Date.parse(today)) / 86400_000);
    if (!plan || !plan.remind || ![7, 1].includes(left)) continue;
    const [date, marks = ''] = p.reminded.split(':');
    const done = date === p.release_date ? marks.split(',') : [];
    if (done.includes(String(left))) continue;
    run('UPDATE sound_projects SET reminded = ? WHERE id = ?', `${p.release_date}:${[...done, left].filter(Boolean).join(',')}`, p.id);
    const todo = plan.items.filter((x) => !x.done);
    const when = left === 1 ? 'demain' : `dans ${left} jours`;
    const text = [`« ${p.title} » sort ${when}, le ${longDate(p.release_date)}.`, '',
      ...(todo.length ? [`Il reste ${todo.length} tâche${todo.length > 1 ? 's' : ''} à faire :`, ...todo.map((x) => `- ${x.label} (${x.days === 0 ? 'le jour J' : `pour le ${longDate(dayShift(p.release_date, x.days))}`})`)]
        : ['Toutes les tâches de la préparation sont faites. Bonne sortie !']),
      '', `${config.siteUrl}/mes-sons#/p/${p.id}`, '', 'ONIRIQUE'].join('\n');
    const people = all(`SELECT email FROM users WHERE id = ? OR id IN (SELECT user_id FROM sound_collabs WHERE project_id = ?)`, p.user_id, p.id);
    for (const u of people) {
      await sendMail(u.email, `« ${p.title} » sort ${when} — ONIRIQUE`, text, undefined, { buttonLabel: 'Ouvrir le projet', eyebrow: 'Préparation de la sortie' })
        .then(() => { sent++; }, (error) => console.error('Rappel de sortie :', error.message));
    }
  }
  return sent;
}
