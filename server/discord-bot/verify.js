// Vérification à l'arrivée : le panneau du salon « vérification » (panneaux.js) a un bouton « Entrer ». Il ouvre un
// petit captcha (cliquer l'instrument demandé parmi cinq, boutons mélangés) ; réussi, il donne le rôle « Membre »,
// qui ouvre le reste du serveur (avec les séparateurs MÉTIERS et MEMBRES). Raté : 30 s d'attente.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { randomBytes } from 'node:crypto';
import { ICONS, challenge, baseRoles } from './welcome-rules.js';
import { card, note, privateNote } from './look.js';

export const MEMBER_ROLE = 'Membre';
const TTL = 2 * 60_000, COOLDOWN = 30_000;

export const verifyPanel = () => ({
  embeds: [card({
    id: 'verification', image: 'verification', title: 'Bienvenue au studio',
    text: 'Avant d’entrer, montre que tu n’es pas un robot.\n\n**1.** Clique sur **Entrer**.\n**2.** Clique sur l’instrument demandé.\n\nTous les salons s’ouvrent juste après.',
  })],
  components: [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('verif:start').setLabel('Entrer').setEmoji('🎧').setStyle(ButtonStyle.Danger))],
});

// Les trois premiers pas, avec un lien vers chaque salon (son nom s'il n'existe pas).
export function welcomeSteps(guild) {
  const at = (word) => { const c = guild.channels.cache.find((ch) => ch.name?.includes(word)); return c ? `<#${c.id}>` : `**${word}**`; };
  return 'Tous les salons sont ouverts. Trois pas pour bien commencer :\n\n'
    + `**1.** Choisis tes métiers dans ${at('tes-rôles')} : les autres savent ce que tu fais.\n`
    + `**2.** Présente-toi dans ${at('présentations')} : qui tu es, ce que tu cherches.\n`
    + `**3.** Poste ton premier son dans ${at('partage-tes-sons')}. Ensuite, c’est retour contre retour : un avis donné sur le son de quelqu’un = un son posté.`;
}

const pending = new Map(); // `${serveur}:${membre}` → { nonce, answer, until }
const blocked = new Map(); // `${serveur}:${membre}` → fin de l'attente

export async function onVerifyButton(i) {
  const id = `${i.guildId}:${i.user.id}`;
  const role = i.guild.roles.cache.find((r) => r.name === MEMBER_ROLE);
  if (!role) return i.reply(privateNote(`Le rôle « ${MEMBER_ROLE} » n’existe pas encore : préviens un admin.`));
  if (i.member.roles.cache.has(role.id)) return i.reply(privateNote('Tu es déjà vérifié : tout est ouvert.'));

  if (i.customId === 'verif:start') {
    const wait = (blocked.get(id) || 0) - Date.now();
    if (wait > 0) return i.reply(privateNote(`Raté juste avant : réessaie dans ${Math.ceil(wait / 1000)} s.`));
    const { choices, answer } = challenge();
    const nonce = randomBytes(4).toString('hex');
    pending.set(id, { nonce, answer, until: Date.now() + TTL });
    const row = new ActionRowBuilder().addComponents(choices.map((n) =>
      new ButtonBuilder().setCustomId(`verif:pick:${nonce}:${n}`).setEmoji(ICONS[n][0]).setStyle(ButtonStyle.Secondary)));
    return i.reply({ embeds: [note(`Clique sur **${ICONS[answer][1]}**.`)], components: [row], flags: MessageFlags.Ephemeral });
  }

  const [, , nonce, pick] = i.customId.split(':');
  const p = pending.get(id);
  const same = { content: '', components: [] }; // une mise à jour garde le message privé tel quel
  if (!p || p.nonce !== nonce || p.until < Date.now()) return i.update({ ...same, embeds: [note('Captcha expiré : reclique sur **Entrer**.')] });
  pending.delete(id);
  if (Number(pick) !== p.answer) {
    blocked.set(id, Date.now() + COOLDOWN);
    return i.update({ ...same, embeds: [note('Raté. Réessaie dans 30 s avec **Entrer**.')] });
  }
  try {
    // Membre, et les séparateurs qui rangent le profil (welcome-rules.js).
    await i.member.roles.add(baseRoles([...i.guild.roles.cache.values()], [...i.member.roles.cache.keys()]), 'Vérification réussie');
  } catch (e) {
    console.error('Vérification, rôle :', e.message);
    return i.update({ ...same, embeds: [note('Le bot ne peut pas donner le rôle (son rôle doit être au-dessus de « Membre ») : préviens un admin.')] });
  }
  // L'accueil guidé : trois étapes, ici et en message privé (s'il est ouvert) pour le retrouver plus tard.
  const welcome = { embeds: [card({ image: 'bienvenue', title: 'Bienvenue chez ONIRIQUE', text: welcomeSteps(i.guild) })] };
  i.user.send(welcome).catch(() => {});
  return i.update({ ...same, ...welcome });
}
