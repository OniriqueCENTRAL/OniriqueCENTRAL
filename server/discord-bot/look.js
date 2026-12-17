// La D.A des messages du bot : tout passe par des embeds construits ici (même couleur, même en-tête, même pied).
// Les images sont servies par le site, dans site/assets/discord/ ; une image absente n'empêche rien (Discord ne
// l'affiche pas). Noms et tailles attendus :
//   logo.png            256 × 256   en-tête (à côté de « ONIRIQUE ») et vignette
//   pied.png             64 ×  64   pied de chaque embed
//   bandeau-*.png      1200 × 400   grande image d'un panneau : verification, bienvenue, regles, metiers, vocaux, musique
// Changer une image : la remplacer et monter V (Discord garde en cache les anciennes adresses).
import { EmbedBuilder, MessageFlags } from 'discord.js';

export const COLOR = 0xE5384A;
const V = '?v=2';
const IMG = 'https://onirique.store/assets/discord';
export const LOGO = `${IMG}/logo.png${V}`;
export const FOOT = `${IMG}/pied.png${V}`;
export const banner = (name) => `${IMG}/bandeau-${name}.png${V}`;

// Un panneau : en-tête ONIRIQUE, titre, texte, bandeau, pied. id : repère invisible (adresse de l'en-tête) qui
// permet au bot de retrouver son panneau pour le refaire au lieu d'en poser un second.
export function card({ title, text, image, id, fields } = {}) {
  const e = new EmbedBuilder().setColor(COLOR)
    .setAuthor({ name: 'ONIRIQUE', iconURL: LOGO, url: `https://onirique.store/${id ? `#${id}` : ''}` })
    .setFooter({ text: 'onirique.store', iconURL: FOOT });
  if (title) e.setTitle(title);
  if (text) e.setDescription(text);
  if (image) e.setImage(banner(image));
  if (fields) e.addFields(fields);
  return e;
}

// Une réponse courte, sans en-tête ni bandeau.
export const note = (text) => new EmbedBuilder().setColor(COLOR).setDescription(text);
// La même, visible seulement par la personne.
export const privateNote = (text) => ({ content: '', embeds: [note(text)], components: [], flags: MessageFlags.Ephemeral });
