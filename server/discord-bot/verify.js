// Vérification à l'arrivée : dans le salon « vérification », le bot pose un message avec un bouton. Le bouton ouvre un
// petit captcha (cliquer l'instrument demandé parmi cinq, boutons mélangés) ; réussi, il donne le rôle « Membre »,
// qui ouvre le reste du serveur. Raté : 30 s d'attente. Un serveur sans salon « vérification » n'est pas concerné.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, ChannelType } from 'discord.js';
import { randomBytes } from 'node:crypto';
import { ICONS, challenge } from './welcome-rules.js';

export const VERIFY_CHANNEL = 'vérification';
export const MEMBER_ROLE = 'Membre';
const COLOR = 0xE5384A;
const TTL = 2 * 60_000, COOLDOWN = 30_000;
const key = (name) => String(name).trim().toLowerCase().replace(/\s+/g, '-');
const pending = new Map(); // `${serveur}:${membre}` → { nonce, answer, until }
const blocked = new Map(); // `${serveur}:${membre}` → fin de l'attente

const panel = () => ({
  embeds: [new EmbedBuilder().setColor(COLOR)
    .setAuthor({ name: 'ONIRIQUE', iconURL: 'https://onirique.store/assets/logo-small.png' })
    .setTitle('Bienvenue au studio')
    .setDescription('Avant d’entrer, montre que tu n’es pas un robot.\n\n**1.** Clique sur **Entrer**.\n**2.** Clique sur l’instrument demandé.\n\nTous les salons s’ouvrent juste après.')
    .setFooter({ text: 'onirique.store' })],
  components: [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('verif:start').setLabel('Entrer').setEmoji('🎧').setStyle(ButtonStyle.Danger))],
});

// Pose le message de vérification dans chaque serveur qui a le salon, s'il n'y est pas déjà.
export async function ensurePanels(client) {
  for (const guild of client.guilds.cache.values()) {
    const channel = guild.channels.cache.find((c) => c.type === ChannelType.GuildText && key(c.name) === key(VERIFY_CHANNEL));
    if (!channel) continue;
    try {
      const recent = await channel.messages.fetch({ limit: 20 });
      const there = recent.some((m) => m.author.id === client.user.id && m.components.some((row) => row.components.some((b) => b.customId === 'verif:start')));
      if (!there) await channel.send(panel());
    } catch (e) { console.error('Vérification :', e.message); }
  }
}

// Rend true si l'interaction était un bouton de vérification (traité ici).
export async function onVerifyButton(i) {
  if (!i.isButton() || !i.customId.startsWith('verif:')) return false;
  const id = `${i.guildId}:${i.user.id}`;
  const role = i.guild.roles.cache.find((r) => r.name === MEMBER_ROLE);
  const private_ = (content) => ({ content, embeds: [], components: [], flags: MessageFlags.Ephemeral });
  if (!role) { await i.reply(private_(`Le rôle « ${MEMBER_ROLE} » n’existe pas encore : préviens un admin.`)); return true; }
  if (i.member.roles.cache.has(role.id)) { await i.reply(private_('Tu es déjà vérifié : tout est ouvert.')); return true; }

  if (i.customId === 'verif:start') {
    const wait = (blocked.get(id) || 0) - Date.now();
    if (wait > 0) { await i.reply(private_(`Raté juste avant : réessaie dans ${Math.ceil(wait / 1000)} s.`)); return true; }
    const { choices, answer } = challenge();
    const nonce = randomBytes(4).toString('hex');
    pending.set(id, { nonce, answer, until: Date.now() + TTL });
    const row = new ActionRowBuilder().addComponents(choices.map((n) =>
      new ButtonBuilder().setCustomId(`verif:pick:${nonce}:${n}`).setEmoji(ICONS[n][0]).setStyle(ButtonStyle.Secondary)));
    await i.reply({ embeds: [new EmbedBuilder().setColor(COLOR).setDescription(`Clique sur **${ICONS[answer][1]}**.`)], components: [row], flags: MessageFlags.Ephemeral });
    return true;
  }

  const [, , nonce, pick] = i.customId.split(':');
  const p = pending.get(id);
  if (!p || p.nonce !== nonce || p.until < Date.now()) { await i.update(private_('Captcha expiré : reclique sur **Entrer**.')); return true; }
  pending.delete(id);
  if (Number(pick) !== p.answer) {
    blocked.set(id, Date.now() + COOLDOWN);
    await i.update(private_('Raté. Réessaie dans 30 s avec **Entrer**.'));
    return true;
  }
  try {
    await i.member.roles.add(role, 'Vérification réussie');
  } catch (e) {
    console.error('Vérification, rôle :', e.message);
    await i.update(private_('Le bot ne peut pas donner le rôle (son rôle doit être au-dessus de « Membre ») : préviens un admin.'));
    return true;
  }
  await i.update({ content: '', embeds: [new EmbedBuilder().setColor(COLOR).setDescription('Bienvenue chez ONIRIQUE. Tous les salons sont ouverts.')], components: [] });
  return true;
}
