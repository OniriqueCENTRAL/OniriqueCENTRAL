// Salons vocaux à soi : rejoindre « ➕ Créer ton salon » crée un vocal privé au nom de la personne, dans la même
// catégorie, et l'y emmène. Elle seule y a des droits (entrer, parler, gérer le salon et ses permissions, déplacer et
// rendre muet) ; les autres le voient mais n'entrent que si elle les invite (/inviter). Vide, le salon est supprimé.
// Les salons créés sont notés dans STATE_DIR/salons.json pour être nettoyés après un redémarrage du bot.
import { ChannelType, MessageFlags } from 'discord.js';
import { roomOverwrites } from './welcome-rules.js';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';

export const HUB = '➕ Créer ton salon';
const FILE = `${process.env.STATE_DIR || '/var/lib/onirique-discord-bot'}/salons.json`;
const key = (name) => String(name).trim().toLowerCase().replace(/\s+/g, '-');

export const ROOM_COMMANDS = [
  { name: 'inviter', description: 'Ouvre ton salon vocal à quelqu’un', options: [{ name: 'membre', description: 'La personne à laisser entrer', type: 6, required: true }] },
];

const load = () => { try { return JSON.parse(readFileSync(FILE, 'utf8')); } catch { return {}; } }; // salon → propriétaire
const rooms = load();
const save = () => { try { writeFileSync(`${FILE}.tmp`, JSON.stringify(rooms)); renameSync(`${FILE}.tmp`, FILE); } catch (e) { console.error('Salons :', e.message); } };
const creating = new Set();

async function drop(channel) {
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
  if (!hub || before.channelId === after.channelId || key(hub.name) !== key(HUB) || !after.member) return;
  const member = after.member, guild = hub.guild;
  // Déjà un salon à soi : on y retourne au lieu d'en créer un second.
  const mine = Object.entries(rooms).find(([id, owner]) => owner === member.id && guild.channels.cache.has(id));
  if (mine) return member.voice.setChannel(mine[0]).catch(() => {});
  if (creating.has(member.id)) return;
  creating.add(member.id);
  try {
    const parent = [...(hub.parent?.permissionOverwrites.cache.values() || [])].map((o) => ({ id: o.id, type: o.type, allow: o.allow.bitfield, deny: o.deny.bitfield }));
    const room = await guild.channels.create({
      name: `🎧・${member.displayName}`.slice(0, 100), type: ChannelType.GuildVoice, parent: hub.parentId,
      permissionOverwrites: roomOverwrites(parent, guild.id, member.id), reason: `Salon vocal de ${member.user.tag}`,
    });
    rooms[room.id] = member.id; save();
    await member.voice.setChannel(room).catch(() => drop(room)); // parti entre-temps : le salon ne reste pas
  } catch (e) {
    console.error('Salons, création :', e.message);
  } finally {
    creating.delete(member.id);
  }
}

// /inviter @membre : la propriétaire ouvre son salon à quelqu'un.
export async function invite(i) {
  const room = Object.entries(rooms).find(([id, owner]) => owner === i.user.id && i.guild.channels.cache.has(id));
  if (!room) return i.reply({ content: `Tu n’as pas de salon : rejoins **${HUB}** pour en créer un.`, flags: MessageFlags.Ephemeral });
  const guest = i.options.getUser('membre', true);
  await i.guild.channels.cache.get(room[0]).permissionOverwrites.edit(guest.id, { ViewChannel: true, Connect: true, Speak: true, Stream: true, UseVAD: true });
  return i.reply({ content: `${guest} peut entrer dans <#${room[0]}>.`, allowedMentions: { users: [guest.id] } });
}
