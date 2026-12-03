import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { config } from './config.js';
import { renderEmail, textToBlocks } from './mailtemplate.js';

// SMTP_HOST=test : rien n'est envoyé, les messages sont gardés dans `outbox` (tests automatiques).
export const testing = config.smtpHost === 'test';
const transport = testing
  ? nodemailer.createTransport({ jsonTransport: true })
  : config.smtpHost && nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpPort === 465,
    auth: { user: config.smtpUser, pass: config.smtpPassword },
  });

export const mailEnabled = !!transport;

/** La boîte mail d'un membre (envoi des mails de ses packs) ; en test, rien ne part. */
export function smtpTransport({ host, port, login, password }) {
  return testing ? nodemailer.createTransport({ jsonTransport: true })
    : nodemailer.createTransport({ host, port, secure: port === 465, auth: { user: login, pass: password }, connectionTimeout: 15000, greetingTimeout: 15000 });
}
export const outbox = [];

/**
 * Envoie un e-mail depuis l'adresse d'ONIRIQUE. Il part en deux versions : le texte simple, et sa mise en page à la
 * charte (mailtemplate.js), faite à partir du texte si `options.html` n'est pas fourni.
 * options : { html, buttonLabel (le bouton d'une adresse seule sur sa ligne), eyebrow, headers, attachments }
 */
export async function sendMail(to, subject, text, replyTo, options = {}) {
  const html = options.html ?? renderEmail({
    title: subject.replace(/\s+—\s+ONIRIQUE$/, ''),
    preheader: String(text).split('\n').find((line) => line.trim() && !/^Bonjour/.test(line)) || '',
    eyebrow: options.eyebrow || 'ONIRIQUE',
    blocks: textToBlocks(text, options.buttonLabel),
  });
  const message = { from: `ONIRIQUE <${config.mailFrom}>`, to, subject, text, html, replyTo, headers: options.headers, attachments: options.attachments };
  if (testing) outbox.push(message);
  return transport.sendMail(message);
}

/**
 * Envoie un message écrit dans la boîte mail du panel (réponse ou nouveau message), et rend sa version brute, pour en
 * garder une copie dans le dossier des messages envoyés.
 */
export async function sendComposed({ to, cc, subject, text, inReplyTo, references, eyebrow, via = transport, from = `ONIRIQUE <${config.mailFrom}>` }) {
  const html = renderEmail({ title: '', eyebrow: eyebrow || 'ONIRIQUE', blocks: textToBlocks(text) });
  const message = { from, to, cc: cc || undefined, subject, text, html, inReplyTo, references };
  if (testing) outbox.push(message);
  const info = await via.sendMail(message);
  const raw = await new MailComposer({ ...message, messageId: info.messageId, date: new Date() }).compile().build();
  return { messageId: info.messageId, raw };
}
