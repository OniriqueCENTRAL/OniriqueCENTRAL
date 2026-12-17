// Les panneaux de la catégorie ONIRIQUE qui renvoient vers le site (panneaux.js) : salons « site », « application »
// et « aide ». Des boutons-liens seulement : rien à traiter côté bot.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { card } from './look.js';

const SITE = 'https://onirique.store';
const links = (...rows) => rows.map((row) => new ActionRowBuilder().addComponents(row.map(([label, path, emoji]) =>
  new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setEmoji(emoji).setURL(`${SITE}${path}`))));

export const sitePanel = () => ({
  embeds: [card({
    id: 'site', image: 'annonces', title: 'onirique.store',
    text: 'Tout ONIRIQUE au même endroit : les plugins, les outils gratuits pour artistes et beatmakers, ton cloud et ton compte.',
    fields: [
      { name: '🛒 Boutique', value: 'Les plugins ONIRIQUE, à l’achat ou au mois.', inline: true },
      { name: '🧰 Outils', value: 'BPM, tonalité, LUFS, stems, découpe…', inline: true },
      { name: '☁️ Cloud', value: 'Tes sons, tes projets, tes liens d’écoute.', inline: true },
    ],
  })],
  components: links(
    [['Le site', '/', '🌐'], ['Boutique', '/boutique.html', '🛒'], ['Outils', '/outils.html', '🧰']],
    [['Cloud', '/cloud.html', '☁️'], ['Mon compte', '/compte.html', '👤']],
  ),
});

export const appPanel = () => ({
  embeds: [card({
    id: 'application', image: 'braise', title: 'L’application ONIRIQUE',
    text: 'ONIRIQUE CENTRAL installe et met à jour tes plugins, et garde tes licences. Elle se met à jour toute seule.\n\n'
      + 'Le **Navigateur ONIRIQUE** : un navigateur pensé pour la musique, avec ses propres outils.',
  })],
  components: links(
    [['CENTRAL · Windows', '/telechargement/ONIRIQUE-CENTRAL-Setup.exe', '🪟'], ['CENTRAL · Mac', '/telechargement/ONIRIQUE-CENTRAL.dmg', '🍎']],
    [['Navigateur · Windows', '/telechargement/ONIRIQUE-Navigateur-Setup.exe', '🪟'], ['Navigateur · Mac', '/telechargement/ONIRIQUE-Navigateur.dmg', '🍎']],
    [['Tout voir sur le site', '/#telechargement', '🌐']],
  ),
});

export const helpPanel = (guild) => {
  const at = (word) => guild.channels.cache.find((c) => c.name.toLowerCase().includes(word));
  const bugs = at('bugs'), ideas = at('idées');
  return {
    embeds: [card({
      id: 'aide', image: 'support', title: 'Besoin d’aide ?',
      text: 'Les tutoriels répondent à presque tout : installation des plugins, licences, application, outils du site.\n\n'
        + 'Toujours bloqué ? Écris au support depuis le site, on te répond.'
        + (bugs ? `\n\n🐛 Un bug : ${bugs}` : '') + (ideas ? `\n💡 Une idée : ${ideas}` : ''),
    })],
    components: links([['Tutoriels', '/tutoriels.html', '📚'], ['Support', '/support.html', '🆘']]),
  };
};
