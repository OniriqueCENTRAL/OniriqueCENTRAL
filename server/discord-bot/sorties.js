// /sortie : la dernière sortie de chaque artiste ONIRIQUE (artists.json, les mêmes que les annonces de releases.js),
// postée dans le salon en embeds (pochette, titres, durée, bouton Spotify). « artiste » : un seul.
// Les sorties déjà lues sont gardées dans STATE_DIR/sorties.json (une page d'album ne change pas) : à chaque /sortie,
// seules les pages des artistes sont relues, et les albums pas encore connus. Le cache est rempli au démarrage du bot.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { page, metas, albumIdsOf, releaseFrom, announcement } from './releases.js';

const WEB = 'https://open.spotify.com';
const FILE = `${process.env.STATE_DIR || '/var/lib/onirique-discord-bot'}/sorties.json`;
export const ARTISTS = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'artists.json'), 'utf8'));
const COOLDOWN = 60_000;

export const SORTIE_COMMANDS = [{
  name: 'sortie', description: 'Les dernières sorties des artistes ONIRIQUE',
  options: [{ name: 'artiste', description: 'Un seul artiste', type: 3, required: false,
    choices: ARTISTS.slice(0, 25).map((a) => ({ name: a.name, value: a.id })) }],
}];

// albumId → sortie, ou { artistes: [...] } pour un album où l'artiste n'est qu'invité (clé artiste:album).
let cache = null;
const load = () => (cache ??= (() => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; } })());
const save = () => { try { fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(cache)); fs.renameSync(`${FILE}.tmp`, FILE); } catch (e) { console.error('Sorties (cache) :', e.message); } };

// La sortie la plus récente parmi celles de l'artiste (les albums où il n'est qu'invité sont écartés).
export const latestOf = (releases) => releases.filter(Boolean).sort((a, b) => b.date.localeCompare(a.date))[0] || null;

async function releaseCached(id, artistId) {
  const c = load(), key = `${artistId}:${id}`;
  if (key in c) return c[key];
  const [html, embed] = await Promise.all([page(`${WEB}/album/${id}`), page(`${WEB}/embed/album/${id}`)]);
  // Page incomplète (Spotify la sert parfois sans ses balises) : pas gardée, relue la prochaine fois.
  if (!metas(html, 'music:musician').length || !metas(html, 'music:release_date')[0]) return null;
  return (c[key] = releaseFrom(id, artistId, html, embed));
}

export async function latestRelease(artist) {
  const ids = albumIdsOf(await page(`${WEB}/artist/${artist.id}`));
  const releases = [];
  for (const id of ids) releases.push(await releaseCached(id, artist.id).catch((e) => { console.error(`${artist.name} / ${id} :`, e.message); return null; }));
  save();
  return latestOf(releases);
}

// Le message d'une dernière sortie : celui des annonces, présenté comme la dernière en date.
export function latestMessage(r, artist) {
  const m = announcement(r, artist);
  m.embeds[0].author.name = `Dernière sortie · ${artist.name}`;
  m.embeds[0].description = `**${r.artists || artist.name}** · ${r.type}`;
  delete m.embeds[0].timestamp;
  return m;
}

const last = new Map(); // serveur → dernière /sortie
export async function onSortie(i) {
  const wait = (last.get(i.guildId) || 0) + COOLDOWN - Date.now();
  if (wait > 0) return i.reply({ content: `Les sorties viennent d’être postées : réessaie dans ${Math.ceil(wait / 1000)} s.`, flags: 64 });
  last.set(i.guildId, Date.now());
  const only = i.options.getString('artiste');
  await i.deferReply();
  const found = [];
  for (const artist of ARTISTS.filter((a) => !only || a.id === only)) {
    try { const r = await latestRelease(artist); if (r) found.push([r, artist]); } catch (e) { console.error(`Sorties ${artist.name} :`, e.message); }
  }
  found.sort(([a], [b]) => b.date.localeCompare(a.date));
  if (!found.length) return i.editReply({ content: 'Spotify ne répond pas pour le moment : réessaie dans un instant.' });
  await i.editReply(latestMessage(...found[0]));
  for (const f of found.slice(1)) await i.followUp(latestMessage(...f));
}

// Au démarrage : le cache se remplit en fond, pour que la première /sortie soit rapide.
export async function warmSorties() {
  for (const artist of ARTISTS) await latestRelease(artist).catch((e) => console.error(`Sorties ${artist.name} :`, e.message));
}
