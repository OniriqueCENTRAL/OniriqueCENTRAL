// LES CONSIGNES À L'IA, PAR COMPTE : dans « Ma semaine », l'artiste écrit librement ce qui marche et ce qu'il veut (« l'accroche « … » sur ce son
// fonctionne bien sur TikTok, utilise-la au maximum, parce que… »). Ce qui se lit sans IA est appliqué tout de suite : la phrase citée entre
// guillemets est retrouvée dans ses paroles et l'atelier (pilote.js) la prend pour chaque vidéo de ce morceau sur ce compte. L'IA du VPS lit
// ensuite la consigne, dit ce qu'elle a compris (pourquoi ça marche) et en tire des réglages de montage (gènes, format) que l'atelier applique
// aussi. Une consigne vaut jusqu'à ce que l'artiste la supprime.

import { db, get, all, run, now } from './db.js';
import { HttpError, rateLimit } from './auth.js';
import { GENES } from './apprentissage.js';
import { MOUNTED } from './pilotregles.js';
import { plain, riskyLine, promotable, parseLyrics } from './accroches.js';
import { songKey, songsOf } from './cockpitsongs.js';
import { tiktokOthers } from './cockpit.js';
import { askLocal } from './cutagent.js';
import { json } from './selection.js';

db.exec(`CREATE TABLE IF NOT EXISTS cockpit_consignes (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account    TEXT NOT NULL DEFAULT '',
  text       TEXT NOT NULL,
  song       TEXT,
  quote      TEXT NOT NULL DEFAULT '',
  phrase_id  INTEGER,
  rules      TEXT NOT NULL DEFAULT '[]',
  understood TEXT NOT NULL DEFAULT '',
  ai_state   TEXT NOT NULL DEFAULT 'attente',
  created_at INTEGER NOT NULL
)`);
// forced : l'artiste a forcé une accroche que le filtre TikTok écarte ; sa phrase (cachée de la banque) n'existe que pour cette consigne.
if (!all('PRAGMA table_info(cockpit_consignes)').some((c) => c.name === 'forced')) db.exec('ALTER TABLE cockpit_consignes ADD COLUMN forced INTEGER NOT NULL DEFAULT 0');

/** Le texte cité entre guillemets (« », " ", “ ”), le plus long s'il y en a plusieurs. */
export const quoteOf = (text) => [...String(text).matchAll(/[«"“]\s*([^«»"“”]{3,200}?)\s*[»"”]/g)].map((m) => m[1].trim()).sort((a, b) => b.length - a.length)[0] || '';

/** La phrase des paroles qui correspond le mieux à la citation (la même, ou l'une contient l'autre). */
function phraseOf(userId, quote) {
  const q = plain(quote);
  if (q.length < 3) return null;
  return all('SELECT id, title, text FROM cockpit_phrases WHERE user_id = ? AND COALESCE(hidden, 0) = 0', userId)
    .map((ph) => { const t = plain(ph.text); return { ph, d: t === q ? 0 : t.includes(q) ? t.length - q.length : q.includes(t) && t.length >= 8 ? q.length - t.length + 1 : null }; })
    .filter((x) => x.d != null).sort((a, b) => a.d - b.d)[0]?.ph || null;
}
/** Forcer une accroche écartée de la banque (mot que TikTok bride, phrase trop longue…) : la ligne est cherchée dans les paroles calées des
 *  morceaux montables et gardée comme phrase cachée, pour que seule cette consigne la prenne (jamais le reste du planning). */
function forcedPhrase(userId, quote, at = now()) {
  const q = plain(quote);
  for (const t of promotable(userId, at).values()) {
    const l = parseLyrics(t.lyrics).find((x) => { const p = plain(x.text); return x.at != null && p && (p.includes(q) || (p.length >= 8 && q.startsWith(p))); });
    if (l) return { id: Number(run("INSERT INTO cockpit_phrases (user_id, title, text, auto, why, at, track_id, hidden, created_at) VALUES (?, ?, ?, 0, 'forcée par une consigne', ?, ?, 1, ?)",
      userId, t.title, quote.charAt(0).toUpperCase() + quote.slice(1), l.at, t.id, at).lastInsertRowid), title: t.title };
  }
  return null;
}
/** La phrase forcée d'une consigne part avec elle, sauf si une vidéo ou une publication s'en sert. */
const dropForced = (c) => c?.forced && c.phrase_id && !get('SELECT 1 FROM cut_videos WHERE phrase_id = ?', c.phrase_id) && !get('SELECT 1 FROM cockpit_posts WHERE phrase_id = ?', c.phrase_id)
  && run('DELETE FROM cockpit_phrases WHERE id = ? AND hidden = 1 AND auto = 0', c.phrase_id);
/** Le morceau nommé dans la consigne (son titre écrit en toutes lettres), sinon null. */
function songNamed(userId, text) {
  const t = ' ' + plain(text) + ' ';
  return [...songsOf(userId).values()].filter((s) => plain(s.title).length >= 2 && t.includes(' ' + plain(s.title) + ' ')).sort((a, b) => b.title.length - a.title.length)[0]?.key || null;
}

/** Les dossiers de la banque de fonds CUT du membre (ceux qui ont au moins un fond) : une consigne peut dire à l'atelier lesquels monter. */
export const foldersOf = (userId) => all('SELECT DISTINCT f.name FROM cut_bg_folders f JOIN cut_backgrounds b ON b.folder_id = f.id WHERE f.user_id = ? ORDER BY f.name', userId)
  .map((f) => f.name).filter((n) => n && !/ONIRIQUE CUT/i.test(n));
/** Le dossier de fonds nommé dans la consigne (son nom écrit en toutes lettres), sinon null. */
function folderNamed(userId, text) {
  const t = ' ' + plain(text) + ' ';
  return foldersOf(userId).filter((n) => plain(n).length >= 2 && t.includes(' ' + plain(n) + ' ')).sort((a, b) => b.length - a.length)[0] || null;
}

/** Les réglages que l'IA peut demander, vérifiés un à un : un réglage inconnu est ignoré. « dossier » : un dossier de la banque CUT du membre. */
const ALLOWED = { ...Object.fromEntries(Object.entries(GENES).map(([k, g]) => [k, g.options])), format: MOUNTED };
export const cleanRules = (list, folders = []) => (Array.isArray(list) ? list : []).map((r) => ({ param: String(r?.param || ''), op: r?.op === 'eviter' ? 'eviter' : 'privilegier', value: String(r?.value ?? '') }))
  .filter((r) => (r.param === 'dossier' ? folders : ALLOWED[r.param])?.includes(r.value)).filter((r, i, a) => a.findIndex((x) => x.param === r.param) === i).slice(0, 8);

const systemFor = (folders) => `Tu es l'IA de montage TikTok d'un artiste. Il t'écrit une consigne pour un de ses comptes TikTok. Réponds en français.
« comprehension » : en 2 à 4 phrases, ce que tu as compris de sa consigne, pourquoi ça marche d'après lui, et comment tu vas l'appliquer dans les prochaines vidéos. Ne promets rien que tu ne sais pas faire.
Pour citer un titre ou une phrase, utilise « » et jamais de guillemets droits.
« reglages » : seulement si la consigne le demande clairement, des réglages de montage parmi cette liste (param : valeurs possibles) ; sinon une liste vide.
${Object.entries(ALLOWED).map(([k, v]) => `${k} (${k === 'format' ? 'format de la vidéo' : GENES[k].label}) : ${v.join(' | ')}`).join('\n')}${folders.length ? `
dossier (le dossier de sa banque de fonds CUT dont l'atelier monte les vidéos) : ${folders.join(' | ')}` : ''}
op vaut « privilegier » ou « eviter ».`;
const SCHEMA = { type: 'object', required: ['comprehension', 'reglages'], properties: { comprehension: { type: 'string' },
  reglages: { type: 'array', items: { type: 'object', required: ['param', 'op', 'value'], properties: { param: { type: 'string' }, op: { type: 'string' }, value: { type: 'string' } } } } } };

function understand(id) {
  const c = get('SELECT * FROM cockpit_consignes WHERE id = ?', id);
  if (!c) return;
  const folders = foldersOf(c.user_id), kept = json(c.rules, []); // le dossier choisi ou nommé reste, quoi que dise l'IA
  const facts = [`Compte : ${c.account ? '@' + c.account : 'compte principal'}`, c.song ? `Morceau : ${songsOf(c.user_id).get(c.song)?.title || c.song}` : 'Tous ses morceaux',
    c.quote ? `Accroche citée : « ${c.quote} »${c.phrase_id ? ' (retrouvée dans ses paroles, elle sera utilisée)' : ' (introuvable dans ses paroles)'}` : '',
    folders.length ? `Dossiers de sa banque de fonds CUT : ${folders.map((n) => `« ${n} »`).join(', ')}` : 'Sa banque de fonds CUT est vide',
    kept.length ? `Déjà réglé : ${kept.map((r) => `${r.param} = ${r.value}`).join(', ')}` : '', `Consigne : ${c.text}`].filter(Boolean).join('\n');
  return askLocal(systemFor(folders), facts, [], SCHEMA)
    .then((r) => run("UPDATE cockpit_consignes SET understood = ?, rules = ?, ai_state = 'fait' WHERE id = ?", String(r?.comprehension || '').slice(0, 1500),
      JSON.stringify(cleanRules([...kept, ...(Array.isArray(r?.reglages) ? r.reglages : [])], folders)), id))
    .catch(() => run("UPDATE cockpit_consignes SET ai_state = 'echec' WHERE id = ?", id));
}

/** Les consignes qui valent pour une vidéo de ce morceau sur ce compte, la plus récente d'abord. */
export const consignesFor = (userId, song, account = '') => all('SELECT * FROM cockpit_consignes WHERE user_id = ? AND account = ? AND (song IS NULL OR song = ?) ORDER BY id DESC', userId, account || '', song)
  .map((c) => ({ ...c, rules: json(c.rules, []) }));

const view = (userId) => (c) => ({ id: c.id, account: c.account, text: c.text, song: c.song, songTitle: c.song ? songsOf(userId).get(c.song)?.title || c.song : null, quote: c.quote,
  phraseFound: !!c.phrase_id, risky: !!c.quote && riskyLine(c.quote), forced: !!c.forced, rules: json(c.rules, []).map((r) => `${r.param === 'format' ? 'Format' : r.param === 'dossier' ? 'Vidéos du dossier' : GENES[r.param]?.label} : ${r.op === 'eviter' ? 'éviter ' : ''}${GENES[r.param]?.names?.[r.value] || r.value}`),
  understood: c.understood, aiState: c.ai_state, createdAt: c.created_at });

export function mountConsignes(app, { requireUser, member }) {
  // Une relecture coupée par un redémarrage repart.
  for (const c of all("SELECT id FROM cockpit_consignes WHERE ai_state = 'attente'")) understand(c.id);
  app.get('/api/cockpit/consignes', requireUser, member, (req, res) => res.json({ accounts: ['', ...tiktokOthers(req.user.id)], folders: foldersOf(req.user.id),
    consignes: all('SELECT * FROM cockpit_consignes WHERE user_id = ? ORDER BY id DESC', req.user.id).map(view(req.user.id)) }));
  app.post('/api/cockpit/consignes', requireUser, member, (req, res) => {
    rateLimit(`consignes:${req.user.id}`, 40, 86_400_000);
    const text = String(req.body?.text || '').trim().slice(0, 2000), account = String(req.body?.account || '').replace(/^@/, '');
    if (text.length < 5) throw new HttpError(400, 'Écris ta consigne.');
    if (account && !tiktokOthers(req.user.id).includes(account)) throw new HttpError(400, 'Ce compte TikTok n’est pas dans tes comptes.');
    const quote = quoteOf(text), phrase = quote ? phraseOf(req.user.id, quote) : null, song = phrase ? songKey(phrase.title) : songNamed(req.user.id, text);
    // Le dossier de la banque CUT : choisi dans la liste, ou nommé dans la consigne ; pris tout de suite, sans attendre l'IA.
    const folders = foldersOf(req.user.id), picked = String(req.body?.folder || '');
    if (picked && !folders.includes(picked)) throw new HttpError(400, 'Ce dossier n’est pas dans ta banque de fonds CUT.');
    const folder = picked || folderNamed(req.user.id, text), rules = folder ? [{ param: 'dossier', op: 'privilegier', value: folder }] : [];
    const id = Number(run('INSERT INTO cockpit_consignes (user_id, account, text, song, quote, phrase_id, rules, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', req.user.id, account, text, song, quote, phrase?.id ?? null, JSON.stringify(rules), now()).lastInsertRowid);
    understand(id);
    res.status(201).json({ ...view(req.user.id)(get('SELECT * FROM cockpit_consignes WHERE id = ?', id)),
      note: phrase ? `Accroche retrouvée dans « ${phrase.title} » : l’atelier la prend pour les prochaines vidéos de ce morceau sur ce compte.`
        : quote && riskyLine(quote) ? 'Cette accroche contient un mot que TikTok bride (violence, drogue, sexe, insulte…) : l’atelier écarte ces phrases pour ne pas faire couper ou masquer ta vidéo, elle ne sera donc pas utilisée.'
        : quote ? 'Accroche introuvable dans tes paroles synchronisées : vérifie l’orthographe, ou que le morceau est calé dans ONIRIQUE CLOUD.'
        : folder ? `L’atelier monte maintenant les vidéos de ton dossier CUT « ${folder} » pour ce compte, dès la prochaine vidéo (« Tout revoir » refait celles déjà prêtes). L’IA relit le reste de ta consigne.` : 'Consigne enregistrée : l’IA la relit.' });
  });
  app.post('/api/cockpit/consignes/:id/forcer', requireUser, member, (req, res) => {
    const c = get('SELECT * FROM cockpit_consignes WHERE id = ? AND user_id = ?', Number(req.params.id) || 0, req.user.id);
    if (!c) throw new HttpError(404, 'Consigne introuvable.');
    if (c.phrase_id) throw new HttpError(409, 'Cette accroche est déjà utilisée.');
    if (!c.quote) throw new HttpError(400, 'Cette consigne ne cite pas d’accroche entre guillemets.');
    const ph = forcedPhrase(req.user.id, c.quote);
    if (!ph) throw new HttpError(404, 'Accroche introuvable dans les paroles calées de tes morceaux (ONIRIQUE CLOUD, bouton « Caler ») : vérifie l’orthographe.');
    run('UPDATE cockpit_consignes SET phrase_id = ?, song = ?, forced = 1 WHERE id = ?', ph.id, songKey(ph.title), c.id);
    res.json({ ...view(req.user.id)(get('SELECT * FROM cockpit_consignes WHERE id = ?', c.id)), note: `Accroche forcée dans « ${ph.title} » : l’atelier la prend pour les prochaines vidéos de ce morceau sur ce compte.` });
  });
  app.delete('/api/cockpit/consignes/:id', requireUser, member, (req, res) => {
    dropForced(get('SELECT * FROM cockpit_consignes WHERE id = ? AND user_id = ?', Number(req.params.id) || 0, req.user.id));
    if (!run('DELETE FROM cockpit_consignes WHERE id = ? AND user_id = ?', Number(req.params.id) || 0, req.user.id).changes) throw new HttpError(404, 'Consigne introuvable.');
    res.json({ ok: true });
  });
}
