// Le choix des métiers : le panneau du salon « tes-rôles » (panneaux.js) a un bouton qui ouvre, pour la personne
// seule, un menu déjà coché avec ses métiers actuels ; ce qu'elle laisse coché devient exactement ses rôles métiers.
// (Un menu public ne montre pas les choix de chacun : le recocher effaçait les métiers déjà pris.)
// Les métiers sont les rôles rangés sous « ━━ MÉTIERS ━━ » (welcome-rules.js).
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, MessageFlags } from 'discord.js';
import { jobRoles, splitEmoji, baseRoles } from './welcome-rules.js';
import { card, note, privateNote } from './look.js';

export function jobsPanel(guild) {
  if (!jobRoles([...guild.roles.cache.values()]).length) return null;
  return {
    embeds: [card({
      id: 'metiers', image: 'metiers', title: 'Tes métiers',
      text: 'Coche ce que tu fais dans la musique : ton rôle s’affiche à côté de ton nom, et on sait à qui parler pour une collab.\n\nTu peux en prendre plusieurs, et changer quand tu veux.',
    })],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('metiers:open').setLabel('Choisir mes métiers').setEmoji('🎭').setStyle(ButtonStyle.Danger))],
  };
}

const menu = (jobs, has) => new ActionRowBuilder().addComponents(
  new StringSelectMenuBuilder().setCustomId('metiers:pick').setPlaceholder('Aucun métier').setMinValues(0).setMaxValues(jobs.length)
    .addOptions(jobs.map((r) => {
      const { emoji, label } = splitEmoji(r.name);
      return { label: label.slice(0, 100), value: r.id, default: has.has(r.id), ...(emoji ? { emoji } : {}) };
    })));

// Bouton « Choisir mes métiers » (metiers:open) ou menu privé validé (metiers:pick).
export async function onJobs(i) {
  const roles = [...i.guild.roles.cache.values()];
  const jobs = jobRoles(roles);
  if (!jobs.length) return i.reply(privateNote('Aucun métier n’est encore proposé.'));
  if (i.customId === 'metiers:open') {
    return i.reply({ embeds: [note('Coche tous tes métiers, puis clique en dehors du menu.')], components: [menu(jobs, i.member.roles.cache)], flags: MessageFlags.Ephemeral });
  }
  const chosen = jobs.filter((r) => i.values.includes(r.id));
  const removed = jobs.filter((r) => !chosen.includes(r) && i.member.roles.cache.has(r.id));
  const added = chosen.filter((r) => !i.member.roles.cache.has(r.id)).map((r) => r.id);
  try {
    if (removed.length) await i.member.roles.remove(removed, 'Métiers choisis');
    // Avec ses métiers, le séparateur MÉTIERS (et Membre s'il manquait) pour que le profil soit rangé.
    const base = chosen.length ? baseRoles(roles, [...i.member.roles.cache.keys()]) : [];
    if (added.length || base.length) await i.member.roles.add([...added, ...base], 'Métiers choisis');
  } catch (e) {
    console.error('Métiers, rôles :', e.message);
    return i.update({ embeds: [note('Le bot ne peut pas donner ces rôles (son rôle doit être tout en haut) : préviens un admin.')], components: [] });
  }
  return i.update({ embeds: [note(chosen.length ? `C’est noté : ${chosen.map((r) => `<@&${r.id}>`).join(' ')}` : 'Plus aucun métier affiché.')], components: [] });
}
