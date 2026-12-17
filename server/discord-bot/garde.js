// La garde du serveur, faite par le bot et pas par des gens (aucun rôle n'a de droit de modération) :
// - un lien d'arnaque (faux Discord ou Steam, « Nitro gratuit ») est supprimé et son auteur prévenu en privé ;
// - un salon qui s'emballe (15 messages en 30 s) passe 5 min à 10 s entre deux messages ;
// - « partage-tes-sons » : retour contre retour. Un avis (réponse d'au moins 40 caractères au son de quelqu'un, dans le
//   salon ou son fil) donne le droit de poster un son ; le premier est offert. Un son posté sans avis est retiré.
// Lire les messages demande l'option « Message Content » du bot (portail développeur) : sans elle, seul le slowmode marche.
// Les avis comptés sont dans STATE_DIR/retours.json. Règles testées dans garde-rules.js.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { note } from './look.js';
import { isScam, hasLink, burst, onReview, onSong, REVIEW_MIN } from './garde-rules.js';

const SONGS = 'partage-tes-sons';
const CALM = 10, CALM_FOR = 5 * 60_000;
const FILE = `${process.env.STATE_DIR || '/var/lib/onirique-discord-bot'}/retours.json`;

const load = () => { try { return JSON.parse(readFileSync(FILE, 'utf8')); } catch { return {}; } };
const retours = load(); // serveur → membre → { credits, posted, given }
const save = () => { try { writeFileSync(`${FILE}.tmp`, JSON.stringify(retours)); renameSync(`${FILE}.tmp`, FILE); } catch (e) { console.error('Retours :', e.message); } };
const stateOf = (guildId, userId) => ((retours[guildId] ||= {})[userId] ||= { credits: 0, posted: false, given: [] });

// Un mot dans le salon, effacé au bout de 15 s.
const flash = (channel, text, userId) => channel.send({ content: userId ? `<@${userId}>` : '', embeds: [note(text)], allowedMentions: { users: userId ? [userId] : [] } })
  .then((m) => setTimeout(() => m.delete().catch(() => {}), 15_000)).catch(() => {});

const times = new Map(); // salon → heures des derniers messages
async function calm(channel) {
  if (!burst(times.get(channel.id) || times.set(channel.id, []).get(channel.id), Date.now())) return;
  if (!('rateLimitPerUser' in channel) || channel.rateLimitPerUser >= CALM) return;
  const before = channel.rateLimitPerUser;
  await channel.setRateLimitPerUser(CALM, 'Salon qui s’emballe').catch(() => null);
  flash(channel, `Ça s’emballe : ${CALM} s entre deux messages pendant 5 minutes.`);
  setTimeout(() => { if (channel.rateLimitPerUser === CALM) channel.setRateLimitPerUser(before, 'Fin du calme').catch(() => {}); }, CALM_FOR);
}

// Le son auquel répond le message (réponse directe, ou message dans le fil ouvert sur ce son), s'il est d'un autre.
async function reviewedSong(msg) {
  const target = msg.reference?.messageId ? await msg.fetchReference().catch(() => null)
    : msg.channel.isThread?.() ? await msg.channel.fetchStarterMessage().catch(() => null) : null;
  return target && !target.author.bot && target.author.id !== msg.author.id ? target : null;
}

async function songs(msg) {
  const inThread = msg.channel.isThread?.();
  const home = inThread ? msg.channel.parent : msg.channel;
  if (!home?.name?.includes(SONGS)) return;
  const state = stateOf(msg.guildId, msg.author.id);
  const target = await reviewedSong(msg);
  if (target) {
    if (onReview(state, target.id, msg.content)) { save(); msg.react('🎧').catch(() => {}); }
    return;
  }
  if (inThread || !(hasLink(msg.content) || msg.attachments.size)) return; // une discussion, pas un son
  if (onSong(state)) return save();
  await msg.delete().catch(() => {});
  flash(msg.channel, `Avant de poster un son, donne un avis sur celui de quelqu’un : réponds à son message (au moins ${REVIEW_MIN} caractères). Un avis = un son.`, msg.author.id);
}

export async function onGuardMessage(msg) {
  if (!msg.guild || msg.author.bot || msg.webhookId) return;
  try {
    if (isScam(msg.content)) {
      await msg.delete().catch(() => {});
      msg.author.send({ embeds: [note(`Ton message dans **${msg.guild.name}** a été retiré : il contenait un lien qui ressemble à une arnaque. Si ton compte l’a envoyé sans toi, change ton mot de passe Discord.`)] }).catch(() => {});
      return console.log(`Garde : lien d’arnaque retiré (${msg.author.tag}, #${msg.channel.name}).`);
    }
    await calm(msg.channel);
    await songs(msg);
  } catch (e) {
    console.error('Garde :', e.message);
  }
}
