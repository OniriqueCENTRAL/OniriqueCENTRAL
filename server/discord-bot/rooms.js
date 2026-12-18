// Salons vocaux à soi : rejoindre « Créer ton salon » crée un vocal privé au nom de la personne, dans la même
// catégorie, et l'y emmène. Elle seule y a des droits (gérer le salon et ses permissions, déplacer et rendre muet).
// Il est ouvert à tous ; /fermer n'y laisse entrer que les invités (/inviter), /ouvrir le rouvre, /expulser sort quelqu'un.
// Ce sont les seuls droits de modération du serveur : aucun rôle n'en a. Vide, le salon est supprimé, sauf si sa
// propriétaire a acheté sa maison dans le jeu ONIROPOLIS (l'API le garde : voir setKept).
// Les salons créés sont notés dans STATE_DIR/salons.json pour être nettoyés après un redémarrage du bot.
import { ChannelType } from 'discord.js';
import { card, note, privateNote } from './look.js';
import { roomOverwrites } from './welcome-rules.js';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';

export const HUB = 'Créer ton salon'; // le vocal dont le nom le contient (« 🎛️ ・ Créer ton salon »)
const FILE = `${process.env.STATE_DIR || '/var/lib/onirique-discord-bot'}/salons.json`;
const key = (name) => String(name).trim().toLowerCase().replace(/\s+/g, '-');

export const ROOM_COMMANDS = [
  { name: 'inviter', description: 'Ouvre ton salon vocal à quelqu’un', options: [{ name: 'membre', description: 'La personne à laisser entrer', type: 6, required: true }] },
  { name: 'fermer', description: 'Ferme ton salon vocal : seuls tes invités peuvent entrer' },
  { name: 'ouvrir', description: 'Rouvre ton salon vocal à tout le monde' },
  { name: 'expulser', description: 'Sort quelqu’un de ton salon vocal et lui en ferme l’entrée', options: [{ name: 'membre', description: 'La personne à sortir', type: 6, required: true }] },
];

const HOW = '**1.** Rejoins le vocal **Créer ton salon** : ton salon se crée et tu y es emmené.\n'
  + '**2.** Il est ouvert à tous. `/fermer` n’y laisse entrer que tes invités (`/inviter @quelqu’un`), `/ouvrir` le rouvre.\n'
  + '**3.** Tu le gères : nom, limite de places, rendre muet. `/expulser @quelqu’un` le sort et lui ferme l’entrée.\n'
  + '**4.** Quand tout le monde est parti, il disparaît.';

// Le panneau du salon « cmds-vocaux » (panneaux.js).
export const roomsPanel = () => ({ embeds: [card({ id: 'vocaux', image: 'vocaux', title: 'Ton salon vocal à toi', text: HOW })] });

const load = () => { try { return JSON.parse(readFileSync(FILE, 'utf8')); } catch { return {}; } }; // salon → propriétaire
const rooms = load();
const save = () => { try { writeFileSync(`${FILE}.tmp`, JSON.stringify(rooms)); renameSync(`${FILE}.tmp`, FILE); } catch (e) { console.error('Salons :', e.message); } };
const creating = new Set();
// Propriétaire d'un salon vocal à soi (la ville du jeu en fait sa maison), ou null.
export const roomOwner = (id) => rooms[id] || null;
// Salon acheté dans le jeu ? (branché par bot.js sur l'API ; par défaut, aucun)
let kept = async () => false;
export const setKept = (fn) => { kept = fn; };

async function drop(channel) {
  if (await kept(channel.id).catch(() => false)) return; // maison achetée : le salon reste, même vide
  delete rooms[channel.id]; save();
  await channel.delete('Salon vocal à soi, vide').catch((e) => console.error('Salons, suppression :', e.message));
}

// Au démarrage : les salons restés vides pendant que le bot était éteint sont supprimés.
export async function cleanRooms(client) {
  for (const id of Object.keys(rooms)) {
    const channel = await client.channels.fetch(id).catch(() => null);
    if (!channel) { delete rooms[id]; continue; }
    if (channel.members.size === 0) await drop(channel);
  }
  save();
}

export async function onRoomVoice(before, after) {
  if (before.channel && rooms[before.channel.id] && before.channelId !== after.channelId && before.channel.members.size === 0) await drop(before.channel);
  const hub = after.channel;
  if (!hub || before.channelId === after.channelId || rooms[hub.id] || !key(hub.name).includes(key(HUB)) || !after.member) return;
  const member = after.member, guild = hub.guild;
  // Déjà un salon à soi : on y retourne au lieu d'en créer un second.
  const mine = Object.entries(rooms).find(([id, owner]) => owner === member.id && guild.channels.cache.has(id));
  if (mine) return member.voice.setChannel(mine[0]).catch(() => {});
  if (creating.has(member.id)) return;
  creating.add(member.id);
  try {
    const parent = [...(hub.parent?.permissionOverwrites.cache.values() || [])].map((o) => ({ id: o.id, type: o.type, allow: o.allow.bitfield, deny: o.deny.bitfield }));
    const room = await guild.channels.create({
      name: `🎧 ・ ${member.displayName}`.slice(0, 100), type: ChannelType.GuildVoice, parent: hub.parentId,
      permissionOverwrites: roomOverwrites(parent, guild.id, member.id), reason: `Salon vocal de ${member.user.tag}`,
    });
    rooms[room.id] = member.id; save();
    await member.voice.setChannel(room).catch(() => drop(room)); // parti entre-temps : le salon ne reste pas
    // Le mode d'emploi dans la discussion du vocal.
    room.send({ content: `${member}`, embeds: [card({ image: 'vocaux', title: 'Ton salon est prêt', text: HOW })], allowedMentions: { users: [member.id] } }).catch(() => {});
  } catch (e) {
    console.error('Salons, création :', e.message);
  } finally {
    creating.delete(member.id);
  }
}

// /inviter @membre : la propriétaire ouvre son salon à quelqu'un.
export async function invite(i) {
  const room = Object.entries(rooms).find(([id, owner]) => owner === i.user.id && i.guild.channels.cache.has(id));
  if (!room) return i.reply(privateNote(`Tu n’as pas de salon : rejoins **${HUB}** pour en créer un.`));
  const guest = i.options.getUser('membre', true);
  await i.guild.channels.cache.get(room[0]).permissionOverwrites.edit(guest.id, { ViewChannel: true, Connect: true, Speak: true, Stream: true, UseVAD: true });
  return i.reply({ content: `${guest}`, embeds: [note(`${guest} peut entrer dans <#${room[0]}>.`)], allowedMentions: { users: [guest.id] } });
}

// /fermer et /ouvrir : la propriétaire retire ou rend le droit d'entrer à tous les rôles (les invités gardent le leur).
export async function setOpen(i, open) {
  const room = Object.entries(rooms).find(([id, owner]) => owner === i.user.id && i.guild.channels.cache.has(id));
  if (!room) return i.reply(privateNote(`Tu n’as pas de salon : rejoins **${HUB}** pour en créer un.`));
  const channel = i.guild.channels.cache.get(room[0]);
  const roles = new Set([i.guild.id, ...channel.permissionOverwrites.cache.filter((o) => o.type === 0).keys()]);
  for (const id of roles) await channel.permissionOverwrites.edit(id, { Connect: open ? null : false });
  return i.reply(privateNote(open ? `<#${room[0]}> est ouvert à tous.` : `<#${room[0]}> est fermé : seuls tes invités peuvent entrer (\`/inviter\`).`));
}

// /expulser @membre : la propriétaire sort quelqu'un de son salon et lui en ferme l'entrée (seulement dans ce salon).
export async function expel(i) {
  const room = Object.entries(rooms).find(([id, owner]) => owner === i.user.id && i.guild.channels.cache.has(id));
  if (!room) return i.reply(privateNote(`Tu n’as pas de salon : rejoins **${HUB}** pour en créer un.`));
  const guest = i.options.getUser('membre', true);
  if (guest.id === i.user.id) return i.reply(privateNote('C’est ton salon : tu ne peux pas t’en expulser.'));
  const channel = i.guild.channels.cache.get(room[0]);
  await channel.permissionOverwrites.edit(guest.id, { Connect: false });
  const member = await i.guild.members.fetch(guest.id).catch(() => null);
  if (member && (member.voice.channelId === channel.id || channel.members.has(member.id))) await member.voice.disconnect('Expulsé du salon par sa propriétaire');
  return i.reply(privateNote(`${guest} ne peut plus entrer dans <#${room[0]}>.`));
}
