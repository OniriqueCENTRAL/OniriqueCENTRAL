// Le bot musique ONIRIQUE sur Discord : /play joue un son cherché par son nom ou un lien YouTube / SoundCloud (yt-dlp),
// un lien d'écoute ONIRIQUE (un titre, un projet ou un pack entier) ou l'adresse d'un fichier audio, dans le salon
// vocal de la personne. Une file par serveur Discord. /mute et /ban : votes de modération (votes.js).
// Tourne sur le VPS à côté de l'API (service onirique-discord-bot, réglé par deploy/onirique-discord).
import { Client, GatewayIntentBits } from 'discord.js';
import {
  joinVoiceChannel, createAudioPlayer, AudioPlayerStatus,
  VoiceConnectionStatus, entersState, NoSubscriberBehavior,
} from '@discordjs/voice';
import { tracksOf } from './tracks.js';
import { resourceOf } from './audio.js';
import { VOTE_COMMANDS, startVote, watchMutes } from './votes.js';
import { onVerifyButton } from './verify.js';
import { ensurePanels } from './panneaux.js';
import { card, note, privateNote } from './look.js';
import { ROOM_COMMANDS, cleanRooms, onRoomVoice, invite, expel, setOpen, roomOwner, setKept } from './rooms.js';
import { onJobs } from './metiers.js';
import { watchShop } from './boutique.js';
import { SORTIE_COMMANDS, onSortie, warmSorties } from './sorties.js';
import { onGuardMessage } from './garde.js';
import { VILLE_COMMANDS, onVille, pushSnapshot, onVoiceMove, watchSnapshot } from './ville.js';

const API = (process.env.ONIRIQUE_API || 'http://127.0.0.1:4850').replace(/\/+$/, '');
const MAX_QUEUE = 200;          // titres en attente par serveur
const LOAD_TIMEOUT = 30_000;    // un titre qui ne démarre pas en 30 s est passé
const ALONE_TIMEOUT = 60_000;   // seul dans le salon depuis 1 min : le bot s'en va
// id du serveur Discord → { player, connection, tracks, current, channel, skipping, alone, loading }
const queues = new Map();

const COMMANDS = [
  { name: 'play', description: 'Joue un son : son nom, un lien YouTube ou un lien d’écoute ONIRIQUE', options: [{ name: 'son', description: 'Nom du son (« ninho jefe »), lien YouTube ou onirique.store/ecoute?t=…', type: 3, required: true }] },
  { name: 'skip', description: 'Passe au titre suivant' },
  { name: 'pause', description: 'Met en pause ou reprend la lecture' },
  { name: 'stop', description: 'Arrête la musique et quitte le salon' },
  { name: 'file', description: 'Montre le titre en cours et ce qui suit' },
  ...VOTE_COMMANDS,
  ...ROOM_COMMANDS,
  ...SORTIE_COMMANDS,
  ...VILLE_COMMANDS,
];

const embed = (title, description) => card({ title, text: description }); // D.A commune : look.js
const line = (t) => `**${t.title.slice(0, 120)}**${t.artist ? ` · ${t.artist.slice(0, 60)}` : ''}`;
const say = (q, message) => q.channel.send({ embeds: [typeof message === 'string' ? note(message) : message] }).catch(() => {});
const botChannelId = (q) => q.connection.joinConfig.channelId;

// Quitter le salon et oublier la file ; sans danger si c'est déjà fait.
function leave(guildId) {
  const q = queues.get(guildId);
  if (!q) return;
  queues.delete(guildId);
  clearTimeout(q.alone);
  clearTimeout(q.loading);
  q.tracks = [];
  q.player.state.resource?.metadata.kill();
  q.player.stop(true);
  if (q.connection.state.status !== VoiceConnectionStatus.Destroyed) q.connection.destroy();
}

function next(guildId) {
  const q = queues.get(guildId);
  if (!q) return;
  q.skipping = false;
  clearTimeout(q.loading);
  q.current = q.tracks.shift() || null;
  if (!q.current) return leave(guildId);
  const resource = resourceOf(q.current);
  q.player.play(resource);
  // yt-dlp ou ffmpeg bloqué (réseau, YouTube) : le titre est passé au lieu de garder le salon muet.
  q.loading = setTimeout(() => { if (q.player.state.resource === resource && resource.playbackDuration === 0) q.player.stop(true); }, LOAD_TIMEOUT);
  if (!q.current.retried) say(q, embed('▶ En lecture', line(q.current)).setThumbnail(q.current.cover || null));
}

function createQueue(i, voice) {
  const guildId = i.guildId;
  const connection = joinVoiceChannel({ channelId: voice.id, guildId, adapterCreator: i.guild.voiceAdapterCreator, selfDeaf: true });
  // Pendant une coupure de la connexion, le titre continue au lieu de se mettre en pause pour toujours.
  const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play } });
  connection.subscribe(player);
  const q = { player, connection, tracks: [], current: null, channel: i.channel, skipping: false, alone: null, loading: null };
  queues.set(guildId, q);

  player.on('stateChange', (before, after) => {
    if (after.status !== AudioPlayerStatus.Idle || before.status === AudioPlayerStatus.Idle) return;
    const { track, kill } = before.resource.metadata;
    kill();
    if (queues.get(guildId) !== q) return;
    // Fini sans avoir rien joué, et pas passé à la main : YouTube a refusé, lien mort, fichier illisible.
    // Un son YouTube est retenté une fois (refus passager de YouTube) avant d'être déclaré illisible.
    if (before.resource.playbackDuration < 1500 && !q.skipping) {
      if (track.yt && !track.retried) q.tracks.unshift({ ...track, retried: true });
      else say(q, `⚠️ Impossible de lire ${line(track)}, titre passé.`);
    }
    next(guildId);
  });
  player.on('error', (e) => console.error('Lecture :', e.message));
  connection.on('error', (e) => console.error('Salon vocal :', e.message));
  // Déconnecté (kick, salon supprimé, coupure réseau) : 5 s pour revenir, sinon la file s'arrête.
  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      await Promise.race([entersState(connection, VoiceConnectionStatus.Signalling, 5000), entersState(connection, VoiceConnectionStatus.Connecting, 5000)]);
    } catch {
      if (queues.get(guildId) === q) leave(guildId);
    }
  });
  connection.on(VoiceConnectionStatus.Destroyed, () => { if (queues.get(guildId) === q) leave(guildId); });
  return q;
}

// Une autre personne ne pilote pas la musique depuis un autre salon.
function notHere(i, q) {
  const voice = i.member?.voice?.channel;
  if (!voice) return "Rejoins d'abord un salon vocal.";
  if (q && voice.id !== botChannelId(q)) return `La musique tourne dans <#${botChannelId(q)}> : rejoins ce salon.`;
  return null;
}

async function play(i) {
  const voice = i.member?.voice?.channel;
  let q = queues.get(i.guildId);
  const refused = notHere(i, q);
  if (refused) return i.reply(privateNote(refused));
  // Salon plein (limite de places) ou sans droit Se connecter : Discord ignore la demande sans rien répondre.
  if (!q && !voice.joinable) {
    const why = voice.full ? `**${voice.name}** est plein (${voice.userLimit} places) : agrandis la limite, ou donne au bot la permission « Déplacer des membres ».` : `Le bot n'a pas le droit de se connecter à **${voice.name}**.`;
    return i.reply(privateNote(why));
  }
  await i.deferReply();
  let tracks;
  try {
    tracks = await tracksOf(i.options.getString('son', true), API);
  } catch (e) {
    return i.editReply({ embeds: [note(`⚠️ ${e.message || 'Impossible de lire ce son.'}`)] });
  }
  q = queues.get(i.guildId);
  if (q && notHere(i, q)) return i.editReply({ embeds: [note(notHere(i, q))] }); // la recherche a pris du temps : la situation a pu changer
  if (!q) {
    q = createQueue(i, voice);
    try {
      await entersState(q.connection, VoiceConnectionStatus.Ready, 20_000);
    } catch {
      leave(i.guildId);
      return i.editReply({ embeds: [note('⚠️ Impossible de rejoindre le salon vocal, réessaie dans un instant.')] });
    }
    if (queues.get(i.guildId) !== q) return i.editReply({ embeds: [note('⏹ Musique arrêtée entre-temps.')] });
  }
  const room = MAX_QUEUE - q.tracks.length;
  if (room <= 0) return i.editReply({ embeds: [note(`⚠️ La file est pleine (${MAX_QUEUE} titres).`)] });
  const added = tracks.slice(0, room);
  q.tracks.push(...added);
  const cut = tracks.length > added.length ? ` (${tracks.length - added.length} laissés de côté : file pleine)` : '';
  await i.editReply({ embeds: [embed('Ajouté à la file', added.length > 1 ? `${added.length} titres ajoutés : ${line(added[0])}…${cut}` : `Ajouté : ${line(added[0])}`)] });
  if (!q.current) next(i.guildId);
}

// Lire le texte des messages (garde.js) demande l'option « Message Content » du portail développeur : sans elle, Discord
// refuserait la connexion, donc on ne la demande que si l'application l'a (bits 18 et 19 de ses drapeaux).
const appFlags = await fetch('https://discord.com/api/v10/applications/@me', { headers: { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}` } })
  .then((r) => r.json()).then((a) => a.flags || 0).catch(() => 0);
const intents = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessages];
if (appFlags & (3 << 18)) intents.push(GatewayIntentBits.MessageContent);
const client = new Client({ intents });

client.once('clientReady', async () => {
  // Commandes posées sur chaque serveur (visibles tout de suite) ; les globales, que Discord tardait à montrer, sont vidées
  // pour ne pas les avoir en double.
  for (const guild of client.guilds.cache.values()) await guild.commands.set(COMMANDS).catch((e) => console.error(`Commandes (${guild.name}) :`, e.message));
  await client.application.commands.set([]);
  watchMutes(client);
  await ensurePanels(client); // vérification, règles, métiers, vocaux à soi (panneaux.js)
  // un salon dont la propriétaire a acheté la maison dans le jeu n'est jamais supprimé (server/src/ville.js)
  setKept((id) => fetch(`${API}/api/ville/salon-garde/${id}`).then((r) => r.json()).then((d) => d.garde === true));
  await cleanRooms(client);   // vocaux à soi restés vides (rooms.js)
  pushSnapshot(client, API, roomOwner); // qui est dans quel vocal, pour la ville du jeu (ville.js)
  watchSnapshot(client, API, roomOwner);
  watchShop(client);          // forum des plugins et annonces de la boutique (boutique.js)
  warmSorties();              // cache des sorties des artistes pour /sortie (sorties.js)
  console.log(`Connecté en tant que ${client.user.tag} sur ${client.guilds.cache.size} serveur(s).`);
});

client.on('interactionCreate', async (i) => {
  if (i.guildId && i.isButton() && i.customId.startsWith('verif:')) return onVerifyButton(i).catch((e) => console.error('Vérification :', e.message));
  if (i.guildId && (i.isButton() || i.isStringSelectMenu()) && i.customId.startsWith('metiers:')) return onJobs(i).catch((e) => console.error('Métiers :', e.message));
  if (!i.isChatInputCommand() || !i.guildId) return;
  const q = queues.get(i.guildId);
  const private_ = (content) => i.reply(privateNote(content));
  try {
    if (i.commandName === 'play') return await play(i);
    if (i.commandName === 'mute' || i.commandName === 'ban') return await startVote(i);
    if (i.commandName === 'inviter') return await invite(i);
    if (i.commandName === 'expulser') return await expel(i);
    if (i.commandName === 'fermer' || i.commandName === 'ouvrir') return await setOpen(i, i.commandName === 'ouvrir');
    if (i.commandName === 'sortie') return await onSortie(i);
    if (i.commandName === 'ville') return await onVille(i, API);
    if (i.commandName === 'file') {
      if (!q?.current) return private_('La file est vide.');
      const rest = q.tracks.slice(0, 10).map((t, n) => `${n + 1}. ${line(t)}`).join('\n');
      const more = q.tracks.length > 10 ? `\n… et ${q.tracks.length - 10} autre(s)` : '';
      return i.reply({ embeds: [embed('File d’attente', `▶ ${line(q.current)}${rest ? `\n\n${rest}${more}` : ''}`)] });
    }
    if (!q?.current) return private_('Rien en lecture.');
    const refused = notHere(i, q);
    if (refused) return private_(refused);
    switch (i.commandName) {
      case 'skip':
        q.skipping = true;
        q.player.stop(true); // passe en Idle, qui lance le suivant
        return i.reply({ embeds: [note('⏭ Titre suivant.')] });
      case 'pause':
        if (q.player.state.status === AudioPlayerStatus.Paused) { q.player.unpause(); return i.reply({ embeds: [note('▶ Reprise.')] }); }
        q.player.pause();
        return i.reply({ embeds: [note('⏸ En pause.')] });
      case 'stop':
        leave(i.guildId);
        return i.reply({ embeds: [note('⏹ Musique arrêtée.')] });
    }
  } catch (e) {
    console.error(e);
    const msg = privateNote('Une erreur est survenue, réessaie.');
    (i.deferred || i.replied ? i.followUp(msg) : i.reply(msg)).catch(() => {});
  }
});

// Seul dans le salon (tout le monde est parti) : le bot attend une minute, puis s'en va.
client.on('voiceStateUpdate', (before, after) => {
  const guild = after.guild, q = queues.get(guild.id);
  if (!q) return;
  const humans = guild.channels.cache.get(botChannelId(q))?.members.filter((m) => !m.user.bot).size ?? 0;
  if (humans > 0) { clearTimeout(q.alone); q.alone = null; return; }
  q.alone ??= setTimeout(() => {
    if (queues.get(guild.id) !== q) return;
    leave(guild.id);
    say(q, '👋 Plus personne dans le salon : musique arrêtée.');
  }, ALONE_TIMEOUT);
});

// Salon « vérification » créé pendant que le bot tourne (deploy/discord-build.mjs) : le message y est posé tout de suite.
client.on('channelCreate', () => ensurePanels(client));
// Un métier ajouté, renommé ou retiré : les panneaux se refont (attente courte, la construction crée les rôles d'un coup).
let jobsTimer;
const refreshJobs = () => { clearTimeout(jobsTimer); jobsTimer = setTimeout(() => ensurePanels(client), 5000); };
for (const event of ['roleCreate', 'roleUpdate', 'roleDelete']) client.on(event, refreshJobs);
// SIMCICOUILLE : les salons vocaux sont les maisons de la ville ; chaque déplacement part en direct vers le jeu.
client.on('voiceStateUpdate', (before, after) => onVoiceMove(before, after, API, roomOwner));
for (const event of ['channelCreate', 'channelUpdate', 'channelDelete']) client.on(event, () => pushSnapshot(client, API, roomOwner));
client.on('voiceStateUpdate', (before, after) => onRoomVoice(before, after).catch((e) => console.error('Salons :', e.message)));

client.on('messageCreate', onGuardMessage); // liens d'arnaque, slowmode, retour contre retour (garde.js)

client.on('guildCreate', (guild) => guild.commands.set(COMMANDS).catch((e) => console.error(`Commandes (${guild.name}) :`, e.message)));
client.on('error', (e) => console.error('Discord :', e.message));
process.on('unhandledRejection', (e) => console.error('Non géré :', e));

if (!process.env.DISCORD_BOT_TOKEN) {
  console.error('DISCORD_BOT_TOKEN manquant (onirique-discord sur le VPS).');
  process.exit(1);
}
client.login(process.env.DISCORD_BOT_TOKEN);
