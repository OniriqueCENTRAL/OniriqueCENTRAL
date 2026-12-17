// Les panneaux fixes du serveur : chacun vit dans le salon dont le nom contient un mot (« vérification », « règles »,
// « tes-rôles », « cmds-vocaux », « site », « application », « aide »). Au démarrage, à la création d'un salon et quand les rôles changent, le bot pose
// le panneau s'il manque, ou refait le sien (texte, images, menu à jour). Un serveur sans ces salons n'a rien.
import { ChannelType } from 'discord.js';
import { verifyPanel } from './verify.js';
import { jobsPanel } from './metiers.js';
import { roomsPanel } from './rooms.js';
import { rulesPanel } from './regles.js';
import { sitePanel, appPanel, helpPanel } from './liens.js';

const key = (name) => String(name).trim().toLowerCase().replace(/\s+/g, '-');
// [mot du salon, repère du panneau, (serveur) → message ou null]
const PANELS = [
  ['vérification', 'verification', verifyPanel],
  ['règles', 'regles', rulesPanel],
  ['tes-rôles', 'metiers', jobsPanel],
  ['cmds-vocaux', 'vocaux', roomsPanel],
  ['site', 'site', sitePanel],
  ['application', 'application', appPanel],
  ['aide', 'aide', helpPanel],
];

// Une seule pose à la fois, et les demandes rapprochées (40 salons créés d'un coup) n'en font qu'une : sinon deux
// poses en même temps ne voient pas le panneau de l'autre et le postent deux fois.
let running = null, again = false;
export function ensurePanels(client) {
  if (running) { again = true; return running; }
  running = (async () => {
    do { again = false; await new Promise((r) => setTimeout(r, 2000)); await placeAll(client); } while (again);
    running = null;
  })();
  return running;
}

async function placeAll(client) {
  for (const guild of client.guilds.cache.values()) {
    for (const [word, id, make] of PANELS) {
      const channel = guild.channels.cache.find((c) => c.type === ChannelType.GuildText && key(c.name).includes(word));
      const content = channel && make(guild);
      if (!content) continue;
      try {
        const recent = await channel.messages.fetch({ limit: 30 });
        const mine = recent.find((m) => m.author.id === client.user.id && m.embeds[0]?.author?.url?.endsWith(`#${id}`));
        await (mine ? mine.edit(content) : channel.send(content));
      } catch (e) { console.error(`Panneau ${id} :`, e.message); }
    }
  }
}
