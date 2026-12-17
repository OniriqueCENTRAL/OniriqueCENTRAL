// Le menu des métiers : le panneau du salon « tes-rôles » (panneaux.js) a un menu où chacun coche ses métiers
// (Artiste, Beatmaker, Ingé son…) ; le bot donne les rôles cochés et retire les autres. Les métiers sont les rôles
// rangés sous « ━━ MÉTIERS ━━ » (welcome-rules.js) : le panneau se refait quand les rôles changent.
import { ActionRowBuilder, StringSelectMenuBuilder } from 'discord.js';
import { jobRoles, splitEmoji } from './welcome-rules.js';
import { card, privateNote } from './look.js';

export function jobsPanel(guild) {
  const jobs = jobRoles([...guild.roles.cache.values()]);
  if (!jobs.length) return null;
  const menu = new StringSelectMenuBuilder().setCustomId('metiers:pick').setPlaceholder('Choisis tes métiers')
    .setMinValues(0).setMaxValues(jobs.length)
    .addOptions(jobs.map((r) => { const { emoji, label } = splitEmoji(r.name); return { label: label.slice(0, 100), value: r.id, ...(emoji ? { emoji } : {}) }; }));
  return {
    embeds: [card({
      id: 'metiers', image: 'metiers', title: 'Tes métiers',
      text: 'Coche ce que tu fais dans la musique : ton rôle s’affiche à côté de ton nom, et on sait à qui parler pour une collab.\n\nTu peux en prendre plusieurs, et changer quand tu veux.',
    })],
    components: [new ActionRowBuilder().addComponents(menu)],
  };
}

export async function onJobSelect(i) {
  const jobs = jobRoles([...i.guild.roles.cache.values()]);
  const chosen = jobs.filter((r) => i.values.includes(r.id));
  const removed = jobs.filter((r) => !chosen.includes(r) && i.member.roles.cache.has(r.id));
  try {
    if (removed.length) await i.member.roles.remove(removed, 'Métiers choisis');
    if (chosen.length) await i.member.roles.add(chosen, 'Métiers choisis');
  } catch (e) {
    console.error('Métiers, rôles :', e.message);
    return i.reply(privateNote('Le bot ne peut pas donner ces rôles (son rôle doit être au-dessus) : préviens un admin.'));
  }
  return i.reply(privateNote(chosen.length ? `C’est noté : ${chosen.map((r) => `<@&${r.id}>`).join(' ')}` : 'Plus aucun métier affiché.'));
}
