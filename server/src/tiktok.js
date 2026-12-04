// ENVOYER SUR TIKTOK, PAR LA VOIE OFFICIELLE : l'API Content Posting de TikTok, mode « Upload » (brouillon dans la boîte de réception),
// developers.tiktok.com, relu en décembre 2026. Le compte se relie par la connexion officielle de TikTok (OAuth, portées user.info.basic et
// video.upload) ; jamais de mot de passe, de cookie ni de robot. Les jetons restent sur le serveur, chiffrés (seal) ; le jeton d'accès dure 2 h
// et se renouvelle seul, le jeton de renouvellement (180 jours) change à chaque renouvellement.
// Le Cockpit envoie le fichier, TikTok le range dans la boîte de réception de l'artiste, qui touche la notification et finit dans l'appli
// (texte, visibilité, musique, publication). Ce que TikTok demande, et ce que ce module fait :
//   - rien ne part sans l'accord explicite de l'artiste ; l'artiste voit la vidéo avant ; aucune marque ONIRIQUE n'est ajoutée ;
//   - dire qu'il faut toucher la notification de TikTok pour finir, et que la vidéo peut mettre quelques minutes à arriver ;
//   - suivre l'état chez TikTok (status/fetch) ; au plus 5 brouillons en attente par 24 h et par compte.
// Pas de Direct Post : TikTok l'interdit aux comptes publics tant que l'application n'est pas auditée, et l'artiste ne veut pas de compte privé.
// Un envoi n'est jamais fait deux fois : une vidéo déjà en route, dans la boîte ou publiée sur un compte est refusée.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { db, all, get, run, now } from './db.js';
import { HttpError, can, rateLimit } from './auth.js';
import { seal, unseal } from './payments.js';
import { libDir } from './cut.js';
import { notePosted } from './pilote.js';

const API = 'https://open.tiktokapis.com/v2';
const SCOPE = 'user.info.basic,video.upload';
const MB = 1024 * 1024, CHUNK = 10 * MB; // morceaux de 5 à 64 Mo, le dernier jusqu'à 128 Mo ; jusqu'à 64 Mo : d'un seul coup (chunk_size = taille)
let http = (...args) => fetch(...args);
/** Pour les tests : remplace l'accès au réseau. */
export const setHttp = (f) => { http = f; };

db.exec(`CREATE TABLE IF NOT EXISTS tiktok_accounts (
  user_id            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  open_id            TEXT NOT NULL,
  username           TEXT NOT NULL DEFAULT '',
  nickname           TEXT NOT NULL DEFAULT '',
  access_token       TEXT NOT NULL,          -- chiffré (seal)
  expires_at         INTEGER NOT NULL,
  refresh_token      TEXT NOT NULL,          -- chiffré (seal)
  refresh_expires_at INTEGER NOT NULL,
  scope              TEXT NOT NULL DEFAULT '',
  error              TEXT NOT NULL DEFAULT '',
  created_at         INTEGER NOT NULL,
  PRIMARY KEY (user_id, open_id)
)`);
db.exec(`CREATE TABLE IF NOT EXISTS tiktok_publishes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  open_id     TEXT NOT NULL,
  video_id    INTEGER NOT NULL,
  publish_id  TEXT,
  status      TEXT NOT NULL,          -- envoi, traitement, boite (brouillon arrivé), publiee, echec
  step        TEXT NOT NULL DEFAULT '',
  fail_reason TEXT NOT NULL DEFAULT '',
  privacy     TEXT NOT NULL,
  title       TEXT NOT NULL DEFAULT '',
  options     TEXT NOT NULL DEFAULT '{}',
  post_id     INTEGER,                -- la publication du journal, une fois confirmée
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
)`);
db.exec('CREATE INDEX IF NOT EXISTS tiktok_publishes_user ON tiktok_publishes (user_id, video_id)');

export const configured = () => !!(config.tiktokClientKey && config.tiktokClientSecret);
const redirectUri = () => `${config.publicUrl}/api/cockpit/tiktok/callback`;
// Les raisons d'échec de TikTok, en clair ; retry : la même vidéo peut être renvoyée.
const FAIL = {
  file_format_check_failed: ['Format de fichier refusé par TikTok.', false], duration_check_failed: ['Durée refusée par TikTok (trop longue pour ce compte).', false],
  frame_rate_check_failed: ['Images par seconde refusées par TikTok (23 à 60).', false], picture_size_check_failed: ['Taille d’image refusée par TikTok (360 à 4 096 px).', false],
  internal: ['Erreur interne de TikTok.', true], video_pull_failed: ['TikTok n’a pas pu récupérer la vidéo.', true], publish_cancelled: ['Publication annulée.', true],
  auth_removed: ['L’autorisation a été retirée sur TikTok : relie le compte à nouveau.', false], spam_risk_too_many_posts: ['Limite de publications du jour atteinte sur ce compte TikTok.', false],
  spam_risk_user_banned_from_posting: ['TikTok empêche ce compte de publier.', false], spam_risk_text: ['TikTok refuse la description (risque de spam).', false], spam_risk: ['TikTok refuse cette publication (risque de spam).', false],
  spam_risk_too_many_pending_share: ['Déjà 5 brouillons en attente dans ta boîte TikTok : publie-les ou supprime-les, puis renvoie.', false],
  unaudited_client_can_only_post_to_private_accounts: ['L’application ONIRIQUE n’est pas encore validée par TikTok : seul un compte privé peut publier, en « Moi seulement ».', false],
  reached_active_user_cap: ['TikTok limite le nombre de comptes qui publient par ONIRIQUE aujourd’hui : réessaie demain.', true],
  rate_limit_exceeded: ['Trop de demandes à TikTok en une minute : réessaie dans un instant.', true],
  access_token_invalid: ['Autorisation TikTok expirée : relie le compte à nouveau.', false], scope_not_authorized: ['Le compte n’a pas donné l’autorisation de publier : relie-le à nouveau.', false],
};
export const failText = (code, fallback = '') => FAIL[code]?.[0] || (fallback ? `TikTok refuse : ${fallback}` : `TikTok refuse (${code || 'erreur inconnue'}).`);

/** Un appel à l'API v2 : le JSON, ou une erreur claire (error.code de TikTok). */
async function tt(url, { token, body, form, method = 'POST' } = {}) {
  const response = await http(url, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json; charset=UTF-8' },
    body: form ? new URLSearchParams(form) : body ? JSON.stringify(body) : undefined });
  const data = await response.json().catch(() => ({}));
  const code = data.error?.code ?? data.error;
  if (!response.ok || (code && code !== 'ok')) throw Object.assign(new HttpError(response.status === 429 ? 429 : 502, failText(code, data.error?.message || data.error_description)), { code });
  return data;
}

// ——— Le compte ———
const pending = new Map(); // state → { userId, expires }
export function connectUrl(userId, at = now()) {
  if (!configured()) throw new HttpError(503, 'La publication TikTok n’est pas encore ouverte sur ONIRIQUE.');
  for (const [k, e] of pending) if (e.expires < at) pending.delete(k);
  const state = crypto.randomBytes(24).toString('base64url');
  pending.set(state, { userId, expires: at + 10 * 60_000 });
  return 'https://www.tiktok.com/v2/auth/authorize/?' + new URLSearchParams({ client_key: config.tiktokClientKey, scope: SCOPE, response_type: 'code', redirect_uri: redirectUri(), state });
}
const saveTokens = (userId, openId, t, at) => run(`INSERT INTO tiktok_accounts (user_id, open_id, access_token, expires_at, refresh_token, refresh_expires_at, scope, error, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, '', ?) ON CONFLICT (user_id, open_id) DO UPDATE SET access_token = excluded.access_token, expires_at = excluded.expires_at,
  refresh_token = excluded.refresh_token, refresh_expires_at = excluded.refresh_expires_at, scope = excluded.scope, error = ''`,
userId, openId, seal(t.access_token), at + (t.expires_in || 7200) * 1000, seal(t.refresh_token), at + (t.refresh_expires_in || 180 * 86400) * 1000, String(t.scope || ''), at);
/** Le retour de TikTok : le code devient des jetons, rangés chiffrés ; le nom affiché vient de user/info. Rend l'open_id. */
export async function finishConnect(state, code, at = now()) {
  const entry = pending.get(state);
  pending.delete(state);
  if (!entry || entry.expires < at || !code) throw new HttpError(400, 'Connexion TikTok expirée ou refusée : recommence depuis le Cockpit.');
  const t = await tt(`${API}/oauth/token/`, { form: { client_key: config.tiktokClientKey, client_secret: config.tiktokClientSecret, code: decodeURIComponent(code), grant_type: 'authorization_code', redirect_uri: redirectUri() } });
  if (!t.open_id || !t.access_token) throw new HttpError(502, 'TikTok n’a pas rendu de compte.');
  if (!String(t.scope || '').includes('video.upload')) throw new HttpError(400, 'Il faut accepter l’autorisation « envoyer des vidéos » sur TikTok pour envoyer depuis le Cockpit.');
  saveTokens(entry.userId, t.open_id, t, at);
  try { const p = await profileOf(entry.userId, t.open_id); run('UPDATE tiktok_accounts SET nickname = ? WHERE user_id = ? AND open_id = ?', p.nickname, entry.userId, t.open_id); } catch { /* le nom viendra à l'ouverture de la feuille */ }
  return { userId: entry.userId, openId: t.open_id };
}
const accountOf = (userId, openId) => { const a = get('SELECT * FROM tiktok_accounts WHERE user_id = ? AND open_id = ?', userId, String(openId || '')); if (!a) throw new HttpError(404, 'Ce compte TikTok n’est pas relié.'); return a; };
/** Un jeton d'accès valide : renouvelé s'il expire dans les 5 minutes ; une autorisation perdue est notée sur le compte. */
export async function tokenOf(userId, openId, at = now()) {
  const a = accountOf(userId, openId);
  if (a.expires_at - at > 5 * 60_000) return unseal(a.access_token);
  if (a.refresh_expires_at <= at) { run("UPDATE tiktok_accounts SET error = 'expiree' WHERE user_id = ? AND open_id = ?", userId, a.open_id); throw new HttpError(401, 'Autorisation TikTok expirée : relie le compte à nouveau.'); }
  try {
    const t = await tt(`${API}/oauth/token/`, { form: { client_key: config.tiktokClientKey, client_secret: config.tiktokClientSecret, grant_type: 'refresh_token', refresh_token: unseal(a.refresh_token) } });
    saveTokens(userId, a.open_id, t, at);
    return t.access_token;
  } catch (error) { run("UPDATE tiktok_accounts SET error = 'expiree' WHERE user_id = ? AND open_id = ?", userId, a.open_id); throw new HttpError(401, 'Autorisation TikTok expirée : relie le compte à nouveau.'); }
}
export async function disconnect(userId, openId) {
  const a = accountOf(userId, openId);
  try { await tt(`${API}/oauth/revoke/`, { form: { client_key: config.tiktokClientKey, client_secret: config.tiktokClientSecret, token: unseal(a.access_token) } }); } catch { /* déjà retirée côté TikTok */ }
  run('DELETE FROM tiktok_accounts WHERE user_id = ? AND open_id = ?', userId, a.open_id); // l'historique des publications reste
}

/** Le nom et la photo du compte, relus chez TikTok (user.info.basic), pour que l'artiste voie où part la vidéo. */
export async function profileOf(userId, openId) {
  const d = (await tt(`${API}/user/info/?fields=open_id,display_name,avatar_url`, { token: await tokenOf(userId, openId), method: 'GET' })).data?.user || {};
  return { nickname: d.display_name || '', avatar: d.avatar_url || '' };
}

/** Les morceaux d'un fichier : [début, fin] en octets ; le dernier prend le reste. */
export function chunksOf(size) {
  // Un morceau plus grand que le fichier est refusé par TikTok (« chunk size is invalid ») : un fichier jusqu'à 64 Mo part d'un seul coup.
  if (size <= 64 * MB) return { chunkSize: size, chunks: [[0, size - 1]] };
  const count = Math.max(1, Math.floor(size / CHUNK));
  return { chunkSize: CHUNK, chunks: Array.from({ length: count }, (_, i) => [i * CHUNK, i === count - 1 ? size - 1 : (i + 1) * CHUNK - 1]) };
}
const live = (userId, videoId, openId) => get("SELECT * FROM tiktok_publishes WHERE user_id = ? AND video_id = ? AND open_id = ? AND status IN ('envoi', 'traitement', 'boite', 'publiee')", userId, videoId, openId);
const setStep = (id, fields) => run(`UPDATE tiktok_publishes SET ${Object.keys(fields).map((k) => k + ' = ?').join(', ')}, updated_at = ? WHERE id = ?`, ...Object.values(fields), now(), id);

/** Envoie une vidéo du cloud CUT en brouillon : vérifie, initialise chez TikTok, envoie le fichier, puis TikTok la range (suivi par followUp). */
export async function publish(user, body, at = now()) {
  const videoId = Number(body?.videoId) || 0, openId = String(body?.openId || '');
  const v = get('SELECT * FROM cut_videos WHERE id = ? AND user_id = ?', videoId, user.id);
  if (!v) throw new HttpError(404, 'Vidéo introuvable dans ton cloud CUT.');
  const file = path.join(libDir, v.stored_as);
  if (!fs.existsSync(file)) throw new HttpError(410, 'Le fichier de cette vidéo n’est plus dans le cloud.');
  accountOf(user.id, openId);
  if (live(user.id, v.id, openId)) throw new HttpError(409, 'Cette vidéo est déjà envoyée sur ce compte TikTok : rien n’est renvoyé.');
  if (body?.consent !== true) throw new HttpError(400, 'Coche l’accord d’envoi : sans lui, rien ne part chez TikTok.');
  const title = String(body.title ?? '').replace(/[\u0000-\u0008\u000b-\u001f]+/g, ' ').slice(0, 2200);
  const size = fs.statSync(file).size, { chunkSize, chunks } = chunksOf(size);
  // La ligne d'abord : un second clic pendant l'envoi trouve « envoi » et s'arrête (une seule publication).
  const id = Number(run(`INSERT INTO tiktok_publishes (user_id, open_id, video_id, status, step, privacy, title, options, created_at, updated_at) VALUES (?, ?, ?, 'envoi', 'init', '', ?, '{}', ?, ?)`,
    user.id, openId, v.id, title, at, at).lastInsertRowid);
  try {
    const token = await tokenOf(user.id, openId);
    const init = (await tt(`${API}/post/publish/inbox/video/init/`, { token, body: { source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunkSize, total_chunk_count: chunks.length } } })).data || {};
    if (!init.publish_id || !init.upload_url) throw new HttpError(502, 'TikTok n’a pas ouvert l’envoi.');
    setStep(id, { publish_id: init.publish_id, step: 'envoi du fichier' });
    const fd = fs.openSync(file, 'r');
    try {
      for (const [from, to] of chunks) {
        const part = Buffer.alloc(to - from + 1);
        fs.readSync(fd, part, 0, part.length, from);
        const r = await http(init.upload_url, { method: 'PUT', headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(part.length), 'Content-Range': `bytes ${from}-${to}/${size}` }, body: part });
        if (![200, 201, 206].includes(r.status)) throw new HttpError(502, `TikTok a refusé l’envoi du fichier (code ${r.status}).`);
      }
    } finally { fs.closeSync(fd); }
    setStep(id, { status: 'traitement', step: 'TikTok prépare le brouillon' });
  } catch (error) {
    setStep(id, { status: 'echec', step: '', fail_reason: String(error.message).slice(0, 300) });
    throw error;
  }
  return publishView(get('SELECT * FROM tiktok_publishes WHERE id = ?', id));
}

/** Le suivi chez TikTok : arrivée dans la boîte, puis publiée (elle entre au journal, une seule fois) ; refusée, la raison est gardée. */
export async function followUp(row, at = now()) {
  if (!['traitement', 'boite'].includes(row.status) || !row.publish_id) return row;
  const d = (await tt(`${API}/post/publish/status/fetch/`, { token: await tokenOf(row.user_id, row.open_id), body: { publish_id: row.publish_id } })).data || {};
  if (d.status === 'PUBLISH_COMPLETE') {
    const user = get('SELECT * FROM users WHERE id = ?', row.user_id), v = get('SELECT * FROM cut_videos WHERE id = ? AND user_id = ?', row.video_id, row.user_id);
    const a = get('SELECT username FROM tiktok_accounts WHERE user_id = ? AND open_id = ?', row.user_id, row.open_id), postId = (d.publicaly_available_post_id || [])[0];
    const url = a?.username ? `https://www.tiktok.com/@${a.username}${postId ? '/video/' + postId : ''}` : '';
    let post = get("SELECT id FROM cockpit_posts WHERE user_id = ? AND cut_video_id = ? AND network = 'tiktok'", row.user_id, row.video_id)?.id ?? null;
    if (!post && v && user) post = notePosted(user, v, url, at).id;
    setStep(row.id, { status: 'publiee', step: 'publiée', post_id: post });
  } else if (d.status === 'FAILED') setStep(row.id, { status: 'echec', step: '', fail_reason: failText(d.fail_reason) });
  else if (d.status === 'SEND_TO_USER_INBOX') setStep(row.id, { status: 'boite', step: 'TikTok dit l’avoir mise dans ta boîte de réception' });
  else setStep(row.id, { step: row.status === 'boite' ? 'TikTok dit l’avoir mise dans ta boîte de réception' : 'TikTok prépare le brouillon' });
  return get('SELECT * FROM tiktok_publishes WHERE id = ?', row.id);
}
/** Chaque minute : les publications en traitement depuis plus de 20 s ; une publication bloquée plus de 2 h est notée en échec. */
export async function followDue(at = now()) {
  // Un brouillon dans la boîte est suivi 7 jours (l'artiste le publie quand il veut), toutes les 10 minutes.
  for (const row of all("SELECT * FROM tiktok_publishes WHERE ((status = 'traitement' AND updated_at <= ?) OR (status = 'boite' AND updated_at <= ? AND created_at > ?)) LIMIT 20", at - 20_000, at - 10 * 60_000, at - 7 * 86_400_000)) {
    if (row.status === 'traitement' && at - row.created_at > 2 * 3600_000) { setStep(row.id, { status: 'echec', step: '', fail_reason: 'TikTok n’a pas confirmé l’envoi en 2 h : regarde ta boîte de réception TikTok avant de renvoyer.' }); continue; }
    try { await followUp(row, at); } catch (error) { setStep(row.id, { step: 'suivi : ' + String(error.message).slice(0, 120) }); }
  }
  // Un envoi resté en route (serveur redémarré pendant l'envoi) : noté en échec, la vidéo peut repartir.
  run("UPDATE tiktok_publishes SET status = 'echec', fail_reason = 'Envoi interrompu : rien n’a été publié, tu peux renvoyer.', updated_at = ? WHERE status = 'envoi' AND updated_at < ?", at, at - 30 * 60_000);
}

const STATUS = { envoi: 'Envoi en cours', traitement: 'TikTok prépare le brouillon', boite: 'Envoyée, selon TikTok', publiee: 'Publiée', echec: 'Échec' };
export const publishView = (r) => ({ id: r.id, openId: r.open_id, videoId: r.video_id, status: r.status, statusText: STATUS[r.status], step: r.step, error: r.fail_reason || null,
  title: r.title, postId: r.post_id, createdAt: r.created_at, updatedAt: r.updated_at });
/** L'état de la publication TikTok d'un membre, pour l'écran Connexions et la feuille de publication. */
export function stateOf(userId, at = now()) {
  const accounts = all('SELECT * FROM tiktok_accounts WHERE user_id = ? ORDER BY created_at', userId).map((a) => ({ openId: a.open_id, username: a.username, nickname: a.nickname,
    state: a.error === 'expiree' || a.refresh_expires_at <= at ? 'autorisation expirée' : 'connecté', since: a.created_at }));
  // Réservée aux fondateurs pour l'instant : pour les autres, elle reste fermée.
  const founder = get('SELECT role FROM users WHERE id = ?', userId)?.role === 'founder';
  return { configured: configured() && founder, audited: config.tiktokAudited, accounts,
    publishes: all('SELECT * FROM tiktok_publishes WHERE user_id = ? ORDER BY created_at DESC LIMIT 30', userId).map(publishView),
    rules: { scheduling: 'L’envoi part au moment où tu le valides. Pour plus tard : le Cockpit prépare la vidéo et te rappelle à l’heure choisie.',
      inbox: 'La vidéo arrive en brouillon dans ta boîte de réception TikTok : touche la notification de TikTok pour la finir (texte, visibilité, musique) et la publier. Elle peut mettre quelques minutes à arriver. Au plus 5 brouillons en attente par 24 h.',
      unaudited: null } };
}

export function mountTiktok(app, { requireUser, wrap }) {
  const member = (req, _res, next) => (can(req.user, 'cockpit') ? next() : next(new HttpError(403, 'Le Cockpit est réservé aux membres ONIRIQUE et aux abonnés CLOUD qui ont pris l’option Cockpit.')));
  const founder = (req, _res, next) => (req.user.role === 'founder' ? next() : next(new HttpError(403, 'La publication TikTok officielle est réservée aux fondateurs pour l’instant.')));
  app.get('/api/cockpit/tiktok', requireUser, member, (req, res) => res.json(stateOf(req.user.id)));
  app.post('/api/cockpit/tiktok/connect', requireUser, member, founder, (req, res) => { rateLimit(`tiktok-connect:${req.user.id}`, 20, 3600_000); res.json({ url: connectUrl(req.user.id) }); });
  // Le retour de TikTok, sans jeton ONIRIQUE (c'est TikTok qui redirige) : le state dit de quel membre il s'agit.
  app.get('/api/cockpit/tiktok/callback', wrap(async (req, res) => {
    const back = (status, message = '') => res.redirect(`${config.siteUrl}/cockpit?tiktok=${status}${message ? '&raison=' + encodeURIComponent(message.slice(0, 200)) : ''}#plus/connexions`);
    if (req.query.error) return back('refus', String(req.query.error_description || 'Connexion refusée sur TikTok.'));
    try { await finishConnect(String(req.query.state || ''), String(req.query.code || '')); back('ok'); } catch (error) { back('erreur', error.message); }
  }));
  app.delete('/api/cockpit/tiktok/:openId', requireUser, member, founder, wrap(async (req, res) => { await disconnect(req.user.id, req.params.openId); res.json(stateOf(req.user.id)); }));
  app.get('/api/cockpit/tiktok/:openId/profile', requireUser, member, founder, wrap(async (req, res) => { rateLimit(`tiktok-profile:${req.user.id}`, 20, 60_000); res.json(await profileOf(req.user.id, req.params.openId)); }));
  app.post('/api/cockpit/tiktok/publish', requireUser, member, founder, wrap(async (req, res) => {
    rateLimit(`tiktok-publish:${req.user.id}`, 30, 86_400_000);
    res.status(202).json(await publish(req.user, req.body));
  }));
  app.get('/api/cockpit/tiktok/publish/:id', requireUser, member, wrap(async (req, res) => {
    let row = get('SELECT * FROM tiktok_publishes WHERE id = ? AND user_id = ?', Number(req.params.id) || 0, req.user.id);
    if (!row) throw new HttpError(404, 'Publication introuvable.');
    if (['traitement', 'boite'].includes(row.status) && now() - row.updated_at > 10_000) { rateLimit(`tiktok-status:${req.user.id}`, 30, 60_000); try { row = await followUp(row); } catch { /* la tâche de fond réessaie */ } }
    res.json(publishView(row));
  }));
}
