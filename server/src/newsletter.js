import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { all, db, get, run, now, transaction } from './db.js';
import { HttpError, isStaff, requireUser } from './auth.js';
import { mailEnabled, sendMail } from './mail.js';
import { escapeHtml, renderEmail } from './mailtemplate.js';
import { realOpen } from './packsend.js';
import { entitlement } from './licensing.js';
import { saleOf, soldesEnCours } from './soldes.js';
import { mailSoldes } from './mailsoldes.js';

//==============================================================================
//  Les e-mails d'ONIRIQUE aux inscrits : consentement, désinscription, envois depuis le panel admin
//==============================================================================
// users.marketing : 1 a accepté de recevoir les nouveautés, 0 n'a rien dit, -1 s'est désinscrit (on ne lui écrit plus
// rien de promotionnel, même s'il est client).
db.exec(`
CREATE TABLE IF NOT EXISTS mailings (
  id         INTEGER PRIMARY KEY,
  subject    TEXT NOT NULL,
  content    TEXT NOT NULL,
  audience   TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'sending',
  total      INTEGER NOT NULL DEFAULT 0,
  sent       INTEGER NOT NULL DEFAULT 0,
  failed     INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  done_at    INTEGER
);
CREATE TABLE IF NOT EXISTS mailing_recipients (
  id         INTEGER PRIMARY KEY,
  mailing_id INTEGER NOT NULL REFERENCES mailings(id) ON DELETE CASCADE,
  user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
  email      TEXT NOT NULL,
  sent_at    INTEGER,
  error      TEXT
);
CREATE INDEX IF NOT EXISTS mailing_pending ON mailing_recipients(mailing_id, sent_at);
`);
// Le suivi : première ouverture (image invisible) et premier clic de chaque destinataire, nombre de clics.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('mailing_recipients') WHERE name = 'opened_at'`).get()) {
  db.exec('ALTER TABLE mailing_recipients ADD COLUMN opened_at INTEGER');
  db.exec('ALTER TABLE mailing_recipients ADD COLUMN clicked_at INTEGER');
  db.exec('ALTER TABLE mailing_recipients ADD COLUMN clicks INTEGER NOT NULL DEFAULT 0');
}
if (!db.prepare(`SELECT 1 FROM pragma_table_info('users') WHERE name = 'marketing'`).get()) {
  db.exec('ALTER TABLE users ADD COLUMN marketing INTEGER NOT NULL DEFAULT 0');
  db.exec('ALTER TABLE users ADD COLUMN marketing_at INTEGER');
}

// Le lien de désinscription porte une signature : personne ne peut désinscrire un autre compte en changeant le numéro.
const keyPath = path.join(config.keysDir, 'mail.key');
if (!fs.existsSync(keyPath)) fs.writeFileSync(keyPath, crypto.randomBytes(32), { mode: 0o600 });
const mailKey = fs.readFileSync(keyPath);
const signature = (userId) => crypto.createHmac('sha256', mailKey).update(`unsubscribe:${userId}`).digest('base64url').slice(0, 24);
export const unsubscribeUrl = (userId) => `${config.publicUrl}/api/newsletter/unsubscribe?u=${userId}&t=${signature(userId)}`;

// Les liens suivis sont signés aussi : personne ne peut s'en servir pour rediriger vers un autre site.
const sign = (what) => crypto.createHmac('sha256', mailKey).update(what).digest('base64url').slice(0, 16);
const sameSig = (given, expected) => typeof given === 'string' && given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
const openUrl = (rid) => `${config.publicUrl}/api/newsletter/o/${rid}/${sign(`open:${rid}`)}.gif`;
const clickUrl = (rid, url) => `${config.publicUrl}/api/newsletter/c/${rid}/${sign(`click:${rid}:${url}`)}?u=${encodeURIComponent(url)}`;
const unescapeAttr = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** Le message d'un destinataire, suivi : chaque lien passe par le serveur (sauf la désinscription), une image invisible compte l'ouverture. */
export function tracked(html, rid) {
  return html
    .replace(/<a href="(https?:[^"]+)"/g, (m, href) => {
      const url = unescapeAttr(href);
      return url.includes('/api/newsletter/unsubscribe') ? m : `<a href="${escapeHtml(clickUrl(rid, url))}"`;
    })
    .replace(/<\/body>/i, `<img src="${openUrl(rid)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">$&`);
}

export function setMarketing(userId, on) {
  run('UPDATE users SET marketing = ?, marketing_at = ? WHERE id = ?', on ? 1 : -1, now(), userId);
}

//------------------------------------------------------------------------------ Les destinataires
// newsletter : ceux qui l'ont accepté. customers : les clients (un achat payé), sauf ceux qui se sont désinscrits.
// all : tous les comptes à l'adresse validée, pour une information de service seulement (changement des conditions,
// sécurité, panne) : la loi interdit d'y mettre de la publicité sans consentement.
const AUDIENCES = {
  newsletter: { label: 'Inscrits aux nouveautés', where: 'u.marketing = 1' },
  customers: { label: 'Clients et inscrits', where: `u.marketing != -1 AND (u.marketing = 1 OR EXISTS (SELECT 1 FROM orders o WHERE o.user_id = u.id AND o.amount_cents > 0 AND o.provider IN ('stripe', 'lemon', 'stripe-managed')))` },
  all: { label: 'Tous les comptes (information de service)', where: '1 = 1', service: true },
};
const recipients = (audience) => all(`SELECT u.id, u.email, u.name FROM users u WHERE u.email_verified != 0 AND (${AUDIENCES[audience].where}) ORDER BY u.id`);

//------------------------------------------------------------------------------ Le contenu
const IMAGE_LINE = /^!\[([^\]]*)\]\((\S+)\)$/; // « ![légende](adresse) » seul sur sa ligne
const str = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/** Le message composé dans le panel, vérifié. */
function composition(body) {
  const c = {
    subject: str(body.subject, 140), preheader: str(body.preheader, 160), eyebrow: str(body.eyebrow, 40) || 'Nouveautés',
    title: str(body.title, 120), text: str(body.text, 12000),
    buttonLabel: str(body.buttonLabel, 40), buttonUrl: str(body.buttonUrl, 500), image: str(body.image, 500),
    productIds: Array.isArray(body.productIds) ? body.productIds.map(Number).filter(Boolean).slice(0, 4) : [],
    modele: body.modele === 'soldes' ? 'soldes' : '', // la mise en page : le message composé ici, ou le mail des soldes (mailsoldes.js)
    promoCode: str(body.promoCode, 40).toUpperCase(), promoText: str(body.promoText, 140),
  };
  if (!c.subject) throw new HttpError(400, 'Écrivez un objet.');
  if (c.modele === 'soldes') {
    if (body.audience === 'all') throw new HttpError(400, 'Le mail des soldes est de la publicité : choisissez les inscrits aux nouveautés, ou les clients et inscrits.');
    if (!soldesEnCours()) throw new HttpError(400, 'Les soldes sont terminées.');
    return c;
  }
  if (!c.text && !c.productIds.length) throw new HttpError(400, 'Écrivez le message, ou ajoutez au moins un plugin.');
  if (c.buttonUrl && !/^https:\/\//.test(c.buttonUrl)) throw new HttpError(400, 'Le lien du bouton doit commencer par https://.');
  if (c.image && !/^(https:\/\/|\/api\/media\/)/.test(c.image)) throw new HttpError(400, 'L\'image doit être une adresse https:// ou une image de la boutique.');
  for (const line of c.text.split('\n')) {
    const image = line.trim().match(IMAGE_LINE);
    if (image && !/^(https:\/\/|\/api\/media\/|\/assets\/)/.test(image[2])) throw new HttpError(400, `L'image « ${image[1]} » doit être une adresse https:// ou une image du site.`);
  }
  if (c.buttonLabel && !c.buttonUrl) throw new HttpError(400, 'Le bouton a besoin d\'un lien.');
  return c;
}

const CREATOR_LABELS = { onirique: 'ONIRIQUE', abrasion: 'ONIRIQUE × ABRASION', relic: 'RELIC' };

/** Le message prêt pour une personne : {prenom} est remplacé par son prénom (ou rien), le pied porte son lien de désinscription. */
function personal(c, user, service) {
  const name = (user?.name || '').trim().split(/\s+/)[0] || '';
  const fill = (text) => text.replace(/\{prenom\}/gi, name).replace(/ ,/g, ',').replace(/\s{2,}/g, (m) => (m.includes('\n') ? m : ' '));
  const blocks = [];
  if (c.image) blocks.push({ image: c.image, alt: c.title || c.subject, url: c.buttonUrl || undefined });
  // Les plugins choisis, avec leur prix soldé (et l'ancien barré) pendant les soldes.
  const products = () => c.productIds.map((id) => get('SELECT * FROM products WHERE id = ? AND published = 1 AND founders_only = 0 AND beta_only = 0 AND onirique_only = 0', id)).filter(Boolean)
    .map((p) => ({ product: { slug: p.slug, name: p.name, tagline: p.tagline, priceCents: saleOf(p)?.priceCents ?? p.price_cents,
      wasCents: saleOf(p) ? p.price_cents : null, image: p.image ? `/api/media/${p.image}` : null, creatorLabel: CREATOR_LABELS[p.creator] } }));
  // Dans le texte : « ![légende](adresse) » seul sur sa ligne met une image à cet endroit, « [plugins] » les plugins choisis.
  let placed = false;
  for (const chunk of fill(c.text).split(/\n{2,}/).filter((t) => t.trim())) {
    const image = chunk.trim().match(IMAGE_LINE);
    if (image) blocks.push({ image: image[2], alt: image[1] });
    else if (chunk.trim() === '[plugins]') { blocks.push(...products()); placed = true; }
    else blocks.push(/^#\s+/.test(chunk) ? { heading: chunk.replace(/^#\s+/, '') } : { text: chunk.trim() });
  }
  if (!placed) blocks.push(...products());
  if (c.promoCode) blocks.push({ code: c.promoCode, caption: 'Code promo', detail: c.promoText || 'À entrer au moment d\'acheter, sur le site ou dans ONIRIQUE CENTRAL.' });
  if (c.buttonUrl) blocks.push({ button: { label: c.buttonLabel || 'Découvrir', url: c.buttonUrl } });
  const footer = service
    ? ['Message de service envoyé à tous les comptes ONIRIQUE.']
    : [user ? `Vous recevez ce message parce que vous êtes inscrit chez ONIRIQUE. <a href="${unsubscribeUrl(user.id)}" style="color:#c9b3b6">Se désinscrire</a>`
      : 'Aperçu : le lien de désinscription de chaque destinataire s\'affiche ici.'];
  if (c.modele === 'soldes') {
    const m = mailSoldes({ preheader: c.preheader, footer });
    if (!m) throw new Error('soldes terminées'); // un envoi encore en file à la fin des soldes : les messages restants ne partent pas
    return { subject: fill(c.subject), html: m.html, text: user ? `${m.text}\n\nSe désinscrire : ${unsubscribeUrl(user.id)}` : m.text };
  }
  const html = renderEmail({ preheader: c.preheader, eyebrow: c.eyebrow, title: fill(c.title), blocks, footer });
  const plain = fill(c.text).split(/\n{2,}/).filter((chunk) => !IMAGE_LINE.test(chunk.trim()) && chunk.trim() !== '[plugins]').join('\n\n');
  const text = [fill(c.title), plain, c.promoCode ? `Code promo : ${c.promoCode}${c.promoText ? ' — ' + c.promoText : ''}` : '',
    c.buttonUrl ? `${c.buttonLabel || 'Découvrir'} : ${c.buttonUrl}` : '',
    service ? '' : user ? `Se désinscrire : ${unsubscribeUrl(user.id)}` : ''].filter(Boolean).join('\n\n');
  return { subject: fill(c.subject), html, text };
}

//------------------------------------------------------------------------------ L'envoi, un message à la fois
// Le serveur de messagerie d'ONIRIQUE limite le débit : un message toutes les MAILING_INTERVAL_MS (3 s par défaut,
// soit 1 200 par heure). La file est dans la base : un redémarrage du serveur reprend où il en était.
let busy = false;
async function sendNext() {
  if (busy || !mailEnabled) return;
  const next = get(`SELECT r.*, m.content, m.audience FROM mailing_recipients r JOIN mailings m ON m.id = r.mailing_id
                    WHERE m.status = 'sending' AND r.sent_at IS NULL ORDER BY m.id, r.id LIMIT 1`);
  if (!next) {
    for (const m of all(`SELECT id FROM mailings WHERE status = 'sending'`)) run(`UPDATE mailings SET status = 'sent', done_at = ? WHERE id = ?`, now(), m.id);
    return;
  }
  busy = true;
  const user = next.user_id ? get('SELECT id, email, name, marketing FROM users WHERE id = ?', next.user_id) : null;
  const service = !!AUDIENCES[next.audience]?.service;
  try {
    // Désinscrit entre-temps : il ne reçoit plus rien de promotionnel.
    if (!user || (!service && user.marketing === -1)) throw new Error('désinscrit');
    const m = personal(JSON.parse(next.content), user, service);
    await sendMail(user.email, m.subject, m.text, config.supportEmail || undefined, {
      html: tracked(m.html, next.id),
      headers: service ? undefined : { 'List-Unsubscribe': `<${unsubscribeUrl(user.id)}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    });
    transaction(() => {
      run('UPDATE mailing_recipients SET sent_at = ? WHERE id = ?', now(), next.id);
      run('UPDATE mailings SET sent = sent + 1 WHERE id = ?', next.mailing_id);
    });
  } catch (error) {
    transaction(() => {
      run('UPDATE mailing_recipients SET sent_at = ?, error = ? WHERE id = ?', now(), String(error.message).slice(0, 200), next.id);
      run('UPDATE mailings SET failed = failed + 1 WHERE id = ?', next.mailing_id);
    });
  }
  busy = false;
}
setInterval(() => sendNext().catch((error) => console.error('Envoi groupé :', error.message)), Number(process.env.MAILING_INTERVAL_MS || 3000)).unref();

//------------------------------------------------------------------------------ Les nouvelles versions des plugins
// Une version publiée (panel, publish-plugin.mjs ou add-version.mjs : tous écrivent dans versions) part, une seule fois
// par numéro, aux clients du plugin (licence achetée ou abonnement qui le couvre), sauf aux désinscrits. Le délai laisse
// arriver la version de l'autre système et corriger la note. Les versions d'avant ce mail ne sont jamais annoncées.
const UPDATE_AUDIENCE = 'clients-plugin';
const UPDATE_DELAY = 30 * 60_000;
const firstRun = !get(`SELECT 1 AS yes FROM sqlite_master WHERE type = 'table' AND name = 'version_mailings'`);
db.exec('CREATE TABLE IF NOT EXISTS version_mailings (product_id INTEGER NOT NULL, version TEXT NOT NULL, mailing_id INTEGER, PRIMARY KEY (product_id, version))');
if (firstRun) db.exec('INSERT OR IGNORE INTO version_mailings (product_id, version) SELECT DISTINCT product_id, version FROM versions');

export function announceVersions(at = now()) {
  // Les versions réservées aux fondateurs ne s'annoncent pas ; rendues publiques, elles partent au passage suivant.
  const fresh = all(`SELECT v.product_id, v.version, MAX(v.created_at) AS last FROM versions v
                     WHERE v.founders_only = 0 AND NOT EXISTS (SELECT 1 FROM version_mailings m WHERE m.product_id = v.product_id AND m.version = v.version)
                     GROUP BY v.product_id, v.version HAVING MAX(v.created_at) <= ?`, at - UPDATE_DELAY);
  for (const { product_id: productId, version } of fresh) {
    const p = get('SELECT * FROM products WHERE id = ?', productId);
    const users = !p || !p.published || p.founders_only || p.beta_only || p.onirique_only ? [] : all(
      `SELECT u.id, u.email FROM users u WHERE u.email_verified != 0 AND u.marketing != -1
         AND (EXISTS (SELECT 1 FROM licenses l WHERE l.user_id = u.id AND l.product_id = ? AND l.type != 'trial' AND l.status = 'active')
              OR EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = u.id))`, productId)
      .filter((u) => ['license', 'subscription'].includes(entitlement(u.id, productId)?.via) && entitlement(u.id, productId).type !== 'trial');
    transaction(() => {
      let mailingId = null;
      if (users.length) {
        const notes = get(`SELECT notes FROM versions WHERE product_id = ? AND version = ? AND founders_only = 0 AND notes != '' ORDER BY platform = 'win' DESC LIMIT 1`, productId, version)?.notes || '';
        const content = {
          subject: `${p.name} ${version} est disponible`, preheader: notes.split('\n')[0].slice(0, 160), eyebrow: 'Mise à jour',
          title: `${p.name} ${version}`, text: `Bonjour {prenom},\n\nUne nouvelle version de ${p.name} est sortie. ONIRIQUE CENTRAL l'installe en un clic, depuis votre bibliothèque.${notes ? `\n\n# Nouveautés\n\n${notes}` : ''}`,
          buttonLabel: 'Voir le plugin', buttonUrl: `${config.siteUrl}/boutique/${encodeURIComponent(p.slug)}`, image: '', productIds: [], promoCode: '', promoText: '',
        };
        mailingId = run('INSERT INTO mailings (subject, content, audience, total, created_at) VALUES (?, ?, ?, ?, ?)',
          content.subject, JSON.stringify(content), UPDATE_AUDIENCE, users.length, now()).lastInsertRowid;
        for (const u of users) run('INSERT INTO mailing_recipients (mailing_id, user_id, email) VALUES (?, ?, ?)', mailingId, u.id, u.email);
      }
      run('INSERT INTO version_mailings (product_id, version, mailing_id) VALUES (?, ?, ?)', productId, version, mailingId);
    });
  }
}
setInterval(() => { try { announceVersions(); } catch (error) { console.error('Mail des nouvelles versions :', error.message); } }, 10 * 60_000).unref();

const mailingView = (m) => ({ id: m.id, subject: m.subject, audience: m.audience,
  audienceLabel: AUDIENCES[m.audience]?.label ?? (m.audience === UPDATE_AUDIENCE ? 'Clients du plugin (nouvelle version)' : m.audience),
  status: m.status, total: m.total, sent: m.sent, failed: m.failed, opened: m.opened ?? 0, clicked: m.clicked ?? 0, clicks: m.clicks ?? 0, createdAt: m.created_at, doneAt: m.done_at, author: m.author ?? null });

//------------------------------------------------------------------------------ Les routes
const unsubscribedPage = (title, text) => `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} — ONIRIQUE</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(120% 60% at 50% 0%,#5c0008,#0d0809 70%);color:#f6eeee;font:16px/1.6 'Segoe UI',system-ui,sans-serif;padding:24px;box-sizing:border-box">
<div style="max-width:460px;text-align:center;padding:36px 28px;border:1px solid #3a1c20;border-radius:24px;background:#1a080a">
<div style="font:800 15px/1 'Arial Black',sans-serif;letter-spacing:.32em">ONIRIQUE</div>
<h1 style="font:800 24px/1.25 'Arial Black',sans-serif;margin:22px 0 10px">${escapeHtml(title)}</h1>
<p style="color:#b39a9d;margin:0 0 22px">${escapeHtml(text)}</p>
<a href="${config.siteUrl}/compte" style="display:inline-block;padding:13px 24px;border-radius:999px;background:#f6eeee;color:#0d0809;font-weight:700;text-decoration:none">Mon compte</a>
</div></body></html>`;

export function mountNewsletter(app, admin) {
  // Désinscription en un clic, depuis le lien du message (GET) ou le bouton de la messagerie (POST, List-Unsubscribe-Post).
  const unsubscribe = (req, res) => {
    const userId = Number(req.query.u);
    const given = String(req.query.t || '');
    const expected = signature(userId);
    if (!userId || given.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
      return res.status(400).type('html').send(unsubscribedPage('Lien invalide', 'Ce lien de désinscription n\'est pas valable. Vous pouvez aussi vous désinscrire depuis votre page compte.'));
    }
    if (get('SELECT id FROM users WHERE id = ?', userId)) setMarketing(userId, false);
    res.type('html').send(unsubscribedPage('Vous êtes désinscrit', 'Vous ne recevrez plus les nouveautés d\'ONIRIQUE. Les e-mails liés à vos achats et à votre compte continuent d\'arriver. Vous pouvez vous réinscrire depuis votre page compte.'));
  };
  app.get('/api/newsletter/unsubscribe', unsubscribe);
  app.post('/api/newsletter/unsubscribe', unsubscribe);

  // Ouverture : l'image invisible. Un clic compte aussi comme ouverture (messageries qui bloquent les images).
  const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  app.get('/api/newsletter/o/:rid/:sig.gif', (req, res) => {
    const rid = Number(req.params.rid);
    const r = rid && sameSig(req.params.sig, sign(`open:${rid}`)) ? get('SELECT sent_at FROM mailing_recipients WHERE id = ?', rid) : null;
    if (r && realOpen(r, req.headers['user-agent'])) run('UPDATE mailing_recipients SET opened_at = ? WHERE id = ? AND opened_at IS NULL', now(), rid);
    res.set('Cache-Control', 'no-store').type('gif').send(GIF);
  });
  app.get('/api/newsletter/c/:rid/:sig', (req, res) => {
    const rid = Number(req.params.rid);
    const url = String(req.query.u || '');
    if (!rid || !/^https?:\/\//.test(url) || !sameSig(req.params.sig, sign(`click:${rid}:${url}`))) return res.redirect(302, config.siteUrl);
    const r = get('SELECT sent_at FROM mailing_recipients WHERE id = ?', rid);
    // Les antivirus des messageries ouvrent les liens juste après la réception : ce ne sont pas des clics.
    if (!r || !realOpen(r, req.headers['user-agent'])) return res.redirect(302, url);
    const t = now();
    run('UPDATE mailing_recipients SET clicks = clicks + 1, clicked_at = COALESCE(clicked_at, ?), opened_at = COALESCE(opened_at, ?) WHERE id = ?', t, t, rid);
    res.redirect(302, url);
  });

  app.post('/api/me/newsletter', requireUser, (req, res) => {
    setMarketing(req.user.id, req.body.enabled === true);
    res.json({ ok: true, newsletter: req.body.enabled === true });
  });

  // Le panel : réservé à l'équipe (les partenaires n'ont pas accès à cette partie du panel).
  const staffOnly = (req) => { if (!isStaff(req.user)) throw new HttpError(403, 'Réservé aux administrateurs.'); };
  admin.get('/mailings', (req, res) => {
    staffOnly(req);
    res.json({
      mailEnabled, from: config.mailFrom,
      audiences: Object.entries(AUDIENCES).map(([id, a]) => ({ id, label: a.label, service: !!a.service, count: recipients(id).length })),
      mailings: all(`SELECT m.*, u.email AS author,
          (SELECT COUNT(*) FROM mailing_recipients r WHERE r.mailing_id = m.id AND r.opened_at IS NOT NULL) AS opened,
          (SELECT COUNT(*) FROM mailing_recipients r WHERE r.mailing_id = m.id AND r.clicked_at IS NOT NULL) AS clicked,
          (SELECT COALESCE(SUM(r.clicks), 0) FROM mailing_recipients r WHERE r.mailing_id = m.id) AS clicks
        FROM mailings m LEFT JOIN users u ON u.id = m.created_by ORDER BY m.created_at DESC LIMIT 50`).map(mailingView),
    });
  });
  admin.post('/mailings/preview', (req, res) => {
    staffOnly(req);
    const service = req.body.audience === 'all';
    res.json(personal(composition(req.body), { id: 0, name: req.user.name, email: req.user.email }, service));
  });
  admin.post('/mailings/test', async (req, res, next) => {
    try {
      staffOnly(req);
      if (!mailEnabled) throw new HttpError(503, 'Aucun serveur de messagerie n\'est relié au serveur.');
      const m = personal(composition(req.body), req.user, req.body.audience === 'all');
      await sendMail(req.user.email, `[Essai] ${m.subject}`, m.text, undefined, { html: m.html });
      res.json({ ok: true, to: req.user.email });
    } catch (error) { next(error.status ? error : new HttpError(502, `L'essai n'est pas parti : ${error.message}`)); }
  });
  admin.post('/mailings', (req, res) => {
    staffOnly(req);
    if (!mailEnabled) throw new HttpError(503, 'Aucun serveur de messagerie n\'est relié au serveur.');
    const audience = AUDIENCES[req.body.audience] ? req.body.audience : null;
    if (!audience) throw new HttpError(400, 'Choisissez les destinataires.');
    if (AUDIENCES[audience].service && req.body.service !== true) {
      throw new HttpError(400, 'Un message à tous les comptes doit être une information de service, sans publicité : cochez la case qui le confirme.');
    }
    const c = composition(req.body);
    const list = recipients(audience);
    if (!list.length) throw new HttpError(400, 'Aucun destinataire pour le moment.');
    const id = transaction(() => {
      const { lastInsertRowid } = run(`INSERT INTO mailings (subject, content, audience, total, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
        c.subject, JSON.stringify(c), audience, list.length, req.user.id, now());
      for (const user of list) run('INSERT INTO mailing_recipients (mailing_id, user_id, email) VALUES (?, ?, ?)', lastInsertRowid, user.id, user.email);
      return lastInsertRowid;
    });
    res.status(201).json(mailingView(get('SELECT * FROM mailings WHERE id = ?', id)));
  });
  admin.post('/mailings/:id/cancel', (req, res) => {
    staffOnly(req);
    const { changes } = run(`UPDATE mailings SET status = 'cancelled', done_at = ? WHERE id = ? AND status = 'sending'`, now(), Number(req.params.id));
    if (!changes) throw new HttpError(404, 'Aucun envoi en cours sous ce numéro.');
    res.json({ ok: true });
  });
}
