import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { config } from './config.js';
import { HttpError, rateLimit, validEmail } from './auth.js';
import { sendComposed, smtpTransport, testing } from './mail.js';

//==============================================================================
//  La boîte mail d'ONIRIQUE (IONOS) dans le panel des fondateurs : lue par IMAP, réponses envoyées par SMTP
//==============================================================================
// Le compte est celui de l'envoi des e-mails du serveur (voir config.js) : aucun mot de passe ne passe par le panel.
export const mailboxEnabled = !!(config.imapHost && config.imapUser && config.imapPassword);

/** Le texte d'un message seulement en HTML (pour citer dans une réponse) : balises retirées, en un passage. */
export const plainText = (html) => (typeof html === 'string' ? html : '')
  .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]*>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

/** Une boîte IMAP : celle d'ONIRIQUE (plus bas), ou celle qu'un membre a reliée à son compte (personal()). */
export function openBox(acc) {

// La connexion reste ouverte tant que quelqu'un se sert de la boîte (un quart d'heure après la dernière demande) : s'identifier à IONOS coûte plus
// d'une demi-seconde. Elle prévient aussi quand un message arrive, part ou est lu ailleurs : ce qui est gardé en mémoire est alors oublié.
const STAY = 15 * 60_000;
let client = null, opening = null, closing = null;
async function connected() {
  if (!acc.enabled) throw new HttpError(503, "Aucune boîte mail n'est reliée.");
  if (client?.usable) return client;
  return opening ||= (async () => {
    const c = new ImapFlow({
      host: acc.host, port: acc.port, secure: acc.port === 993,
      auth: { user: acc.user, pass: acc.pass }, logger: false, socketTimeout: 5 * 60_000,
    });
    c.on('error', () => {}); // une coupure se voit à la demande suivante
    c.on('close', () => { if (client === c) client = null; });
    for (const event of ['exists', 'expunge', 'flags']) c.on(event, () => kept.clear());
    try { await c.connect(); } catch (error) { throw new HttpError(502, `Connexion à la boîte mail impossible : ${error.responseText || error.message}`); }
    kept.clear();
    return (client = c);
  })().finally(() => { opening = null; });
}
let line = Promise.resolve();
/** Une demande à la boîte, chacune son tour sur la même connexion ; si elle s'était coupée entre-temps, une seconde tentative sur une neuve. Les
 *  écritures (once) ne se rejouent pas. */
function withClient(fn, once = false) {
  const job = line.then(async () => {
    const c = await connected();
    try { return await fn(c); }
    catch (error) {
      if (c.usable || error instanceof HttpError || once) throw error;
      client = null;
      return fn(await connected());
    } finally {
      clearTimeout(closing);
      closing = setTimeout(() => { const c2 = client; client = null; c2?.logout().catch(() => c2.close()); }, STAY);
      closing.unref();
    }
  });
  line = job.catch(() => {});
  return job;
}
/** Ce qui vient d'être lu, gardé en mémoire : resservi tel quel pendant une minute ; jusqu'à dix minutes, resservi aussi mais relu derrière. */
const kept = new Map(), reading = new Map();
function remember(key, load) {
  const k = kept.get(key), age = k ? Date.now() - k.at : Infinity;
  const read = () => {
    if (!reading.has(key)) reading.set(key, load().then((value) => { if (kept.size > 80) kept.delete(kept.keys().next().value); kept.set(key, { at: Date.now(), value }); return value; }).finally(() => reading.delete(key)));
    return reading.get(key);
  };
  if (age < 60_000) return Promise.resolve(k.value);
  if (age < 10 * 60_000) { read().catch(() => {}); return Promise.resolve(k.value); }
  return read();
}
/** Après une écriture : rien de ce qui était gardé ne vaut plus. */
const changed = (result) => { kept.clear(); return result; };

const FOLDER_NAMES = { '\\Inbox': 'Boîte de réception', '\\Sent': 'Envoyés', '\\Drafts': 'Brouillons', '\\Trash': 'Corbeille', '\\Junk': 'Indésirables', '\\Archive': 'Archives' };
const folderName = (path) => String(path || '').slice(0, 200);
const address = (list) => (list?.value || list || []).map((a) => ({ name: a.name || '', address: a.address || '' }));
const short = (a) => (a?.[0] ? a[0].name || a[0].address : '');

const folders = () => remember('dossiers', () => readFolders());
async function readFolders() {
  return withClient(async (client) => {
    const list = await client.list({ statusQuery: { messages: true, unseen: true } });
    const order = ['\\Inbox', '\\Sent', '\\Drafts', '\\Junk', '\\Archive', '\\Trash'];
    return list.filter((f) => !f.flags?.has('\\Noselect'))
      .map((f) => ({ path: f.path, name: FOLDER_NAMES[f.specialUse] || f.name, specialUse: f.specialUse || null, total: f.status?.messages ?? 0, unseen: f.status?.unseen ?? 0 }))
      .sort((a, b) => ((order.indexOf(a.specialUse) + 1 || 99) - (order.indexOf(b.specialUse) + 1 || 99)) || a.name.localeCompare(b.name));
  });
}

/** Une page de messages, les plus récents d'abord ; les premiers sont lus d'avance, sans être marqués comme lus. */
async function messages(folder, page = 1, perPage = 40) {
  const list = await remember(`liste|${folder}|${page}|${perPage}`, () => readMessages(folder, page, perPage));
  if (!process.env.MAILBOX_TEST) ahead(folder, list.messages).catch(() => {});
  return list;
}
async function ahead(folder, list) {
  for (const m of list.slice(0, 8)) if (m.size < 2e6 && !bodies.has(`${folder}|${m.uid}`)) await withClient((c) => body(c, folder, m.uid));
}
async function readMessages(folder, page, perPage) {
  return withClient(async (client) => {
    const lock = await client.getMailboxLock(folderName(folder) || 'INBOX');
    try {
      const total = client.mailbox.exists;
      const end = Math.max(0, total - (page - 1) * perPage), start = Math.max(1, end - perPage + 1);
      const items = [];
      if (end >= 1) {
        for await (const m of client.fetch(`${start}:${end}`, { uid: true, flags: true, envelope: true, internalDate: true, size: true, bodyStructure: true })) {
          const attachments = JSON.stringify(m.bodyStructure || {}).includes('"disposition":"attachment"');
          items.push({
            uid: m.uid, subject: m.envelope?.subject || '(sans objet)', from: short(m.envelope?.from), fromAddress: m.envelope?.from?.[0]?.address || '',
            to: short(m.envelope?.to), date: (m.internalDate || m.envelope?.date || new Date()).getTime(), seen: m.flags?.has('\\Seen') ?? false,
            flagged: m.flags?.has('\\Flagged') ?? false, attachments, size: m.size,
          });
        }
      }
      return { folder: client.mailbox.path, total, page, pages: Math.max(1, Math.ceil(total / perPage)), messages: items.reverse() };
    } finally {
      lock.release();
    }
  });
}

// Les derniers messages lus, en mémoire (le contenu d'un message ne change jamais) : 30 au plus, 3 Mo chacun.
const bodies = new Map();
async function body(client, folder, uid) {
  const key = `${folder}|${uid}`;
  if (bodies.has(key)) return bodies.get(key);
  const lock = await client.getMailboxLock(folderName(folder) || 'INBOX');
  try {
    const message = await client.fetchOne(String(uid), { source: true, flags: true }, { uid: true });
    if (!message) throw new HttpError(404, 'Message introuvable.');
    // Sans la conversion HTML → texte ni la recherche des liens : sur une grosse newsletter, elles pouvaient tenir le serveur
    // entier (connexion comprise) le temps de les calculer. Le texte d'un message seulement en HTML est tiré plus bas (message()).
    const found = { mail: await simpleParser(message.source, { skipHtmlToText: true, skipTextToHtml: true, skipTextLinks: true }), seen: !!message.flags?.has('\\Seen') };
    if (message.source.length < 3e6) { if (bodies.size >= 30) bodies.delete(bodies.keys().next().value); bodies.set(key, found); }
    return found;
  } finally {
    lock.release();
  }
}
/** Un message ouvert par quelqu'un : marqué comme lu, derrière, sans faire attendre. */
async function parsed(folder, uid) {
  const found = bodies.get(`${folder}|${uid}`) || await withClient((c) => body(c, folder, uid));
  if (!found.seen) {
    found.seen = true;
    withClient(async (c) => {
      const lock = await c.getMailboxLock(folderName(folder) || 'INBOX');
      try { await c.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true }); } finally { lock.release(); }
    }).then(changed, () => { found.seen = false; });
  }
  return found.mail;
}

/** Un message lu : le marque comme lu. Le HTML est rendu tel quel au panel, qui l'affiche isolé, sans script. */
async function message(folder, uid) {
    const mail = await parsed(folder, uid);
    return {
      uid: Number(uid), folder, subject: mail.subject || '(sans objet)', date: mail.date?.getTime() ?? null,
      from: address(mail.from), to: address(mail.to), cc: address(mail.cc), replyTo: address(mail.replyTo),
      messageId: mail.messageId || null, references: [].concat(mail.references || []),
      text: mail.text || plainText(mail.html), html: typeof mail.html === 'string' ? mail.html : '',
      attachments: (mail.attachments || []).map((a, index) => ({ index, filename: a.filename || `piece-jointe-${index + 1}`, size: a.size, contentType: a.contentType })),
    };
}

async function attachment(folder, uid, index) {
    const mail = await parsed(folder, uid);
    const file = (mail.attachments || [])[Number(index)];
    if (!file) throw new HttpError(404, 'Pièce jointe introuvable.');
    return { filename: file.filename || `piece-jointe-${Number(index) + 1}`, contentType: file.contentType || 'application/octet-stream', content: file.content };
}

async function setSeen(folder, uid, seen) {
  return withClient(async (client) => {
    const lock = await client.getMailboxLock(folderName(folder) || 'INBOX');
    try {
      const known = bodies.get(`${folder}|${uid}`);
      if (known) known.seen = seen;
      if (seen) await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true });
      else await client.messageFlagsRemove(String(uid), ['\\Seen'], { uid: true });
    } finally { lock.release(); }
    return changed({ ok: true });
  }, true);
}

/** Met le message à la corbeille (ou l'efface pour de bon s'il y est déjà). */
async function trash(folder, uid) {
  return withClient(async (client) => {
    const list = await client.list();
    const bin = list.find((f) => f.specialUse === '\\Trash')?.path;
    const lock = await client.getMailboxLock(folderName(folder) || 'INBOX');
    try {
      if (bin && bin !== client.mailbox.path) await client.messageMove(String(uid), bin, { uid: true });
      else await client.messageDelete(String(uid), { uid: true });
    } finally { lock.release(); }
    return changed({ ok: true });
  }, true);
}

const recipients = (value) => {
  const list = String(value || '').split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
  for (const a of list) if (!validEmail(a.replace(/^.*<([^>]+)>$/, '$1'))) throw new HttpError(400, `Adresse invalide : ${a}`);
  return list;
};

/** Envoie une réponse ou un nouveau message depuis l'adresse d'ONIRIQUE, et en garde une copie dans les envoyés. */
async function send(user, body) {
  rateLimit(`mailbox-send:${user.id}`, 30, 60 * 60_000);
  const to = recipients(body.to), cc = recipients(body.cc);
  if (!to.length) throw new HttpError(400, 'Indiquez au moins un destinataire.');
  const subject = String(body.subject || '').trim().slice(0, 200);
  const text = String(body.text || '').trim().slice(0, 50_000);
  if (!subject || !text) throw new HttpError(400, 'Écrivez un objet et un message.');
  const { raw } = await sendComposed({
    to, cc, subject, text, eyebrow: body.inReplyTo ? 'Réponse' : 'ONIRIQUE',
    inReplyTo: body.inReplyTo || undefined, references: Array.isArray(body.references) ? body.references.slice(-20) : undefined,
    ...(acc.smtp ? { via: acc.smtp, from: acc.user } : {}),
  });
  // Copie dans les envoyés : un échec ne défait pas l'envoi.
  if (acc.enabled) {
    await withClient(async (client) => {
      const sent = (await client.list()).find((f) => f.specialUse === '\\Sent')?.path;
      if (sent) await client.append(sent, raw, ['\\Seen']);
    }, true).then(changed).catch((error) => console.error('Copie dans les envoyés :', error.message));
  }
  return { ok: true };
}
  /** Referme la connexion (boîte déconnectée du compte). */
  const close = () => { clearTimeout(closing); const c = client; client = null; c?.logout().catch(() => c.close()); };
  return { folders, messages, message, attachment, setSeen, trash, send, close };
}

// La boîte d'ONIRIQUE (compte d'envoi du serveur, config.js) : onglet Mail des fondateurs et réponses au support.
const shared = openBox({ enabled: mailboxEnabled, host: config.imapHost, port: config.imapPort, user: config.imapUser, pass: config.imapPassword });
export const { folders, messages, message, attachment, setSeen, trash, send } = shared;

// La boîte d'un membre, ouverte avec l'adresse et le mot de passe qu'il a donnés lui-même (chiffrés dans la base) ;
// une par compte, gardée en mémoire tant qu'elle sert. IONOS par défaut : imap.ionos.fr et smtp.ionos.fr.
const IMAP_HOST = 'imap.ionos.fr', SMTP_HOST = 'smtp.ionos.fr';
const personalBoxes = new Map();
export function personal(userId, address, password) {
  const key = `${userId}|${address}`;
  if (!personalBoxes.has(key)) {
    for (const k of personalBoxes.keys()) if (k.startsWith(userId + '|')) { personalBoxes.get(k).close(); personalBoxes.delete(k); }
    personalBoxes.set(key, openBox({ enabled: true, host: IMAP_HOST, port: 993, user: address, pass: password,
      smtp: smtpTransport({ host: SMTP_HOST, port: 587, login: address, password }) }));
  }
  return personalBoxes.get(key);
}
export function forgetPersonal(userId) {
  for (const k of personalBoxes.keys()) if (k.startsWith(userId + '|')) { personalBoxes.get(k).close(); personalBoxes.delete(k); }
}
/** Vérifie une adresse et son mot de passe auprès d'IONOS avant de les garder. */
export async function checkLogin(address, password) {
  if (testing) { if (password !== 'bon-mot-de-passe') throw new HttpError(400, 'Adresse ou mot de passe refusé par la boîte mail.'); return; }
  const c = new ImapFlow({ host: IMAP_HOST, port: 993, secure: true, auth: { user: address, pass: password }, logger: false, socketTimeout: 20_000 });
  c.on('error', () => {});
  try { await c.connect(); } catch (error) { throw new HttpError(400, 'Adresse ou mot de passe refusé par la boîte mail.'); }
  await c.logout().catch(() => c.close());
}
