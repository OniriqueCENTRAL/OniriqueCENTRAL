// /ville : entrer dans SIMCICOUILLE, la ville du serveur (jeu Godot). Le bot inscrit la personne auprès de l'API
// (son nom, son avatar, son rôle le plus haut), ce qui lui donne un quartier, et lui montre en privé un code à
// coller dans le jeu.
export const VILLE_COMMANDS = [{ name: 'ville', description: 'Ton code pour entrer dans ONIROPOLIS, la ville du serveur' }];

// Ce que l'API garde du membre. Testé sans discord.js : look.js n'est chargé qu'au moment de répondre.
export function profileOf(i) {
  const top = i.member?.roles?.highest;
  const role = top && top.id !== i.guildId ? top : null; // @everyone n'est pas un rôle à montrer
  return {
    id: i.user.id, name: i.member?.displayName || i.user.globalName || i.user.username,
    avatar: i.user.displayAvatarURL({ extension: 'png', size: 128 }),
    role: role?.name, color: role && role.color ? role.hexColor : undefined, rank: role ? -role.position : 9,
  };
}

export async function onVille(i, api) {
  const { privateNote } = await import('./look.js');
  const r = await fetch(`${api}/api/ville/code`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(profileOf(i)),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return i.reply(privateNote(d.error || 'La ville ne répond pas, réessaie dans un instant.'));
  return i.reply(privateNote(`Ton code pour **ONIROPOLIS** : \`${d.code}\`\nColle-le dans le jeu (« Code de /ville », puis « Connexion »). Il sert une seule fois, pendant 10 minutes.\nTon quartier est sur la case ${d.slot.join(', ')} de la ville.`));
}

// --- En direct : chaque salon vocal est une maison de la ville (un salon à soi : la maison de sa propriétaire),
// et le jeu fait marcher l'avatar d'une maison à l'autre quand quelqu'un change de salon.
const VOICE = new Set([2, 13]); // vocal, conférence
const post = (api, body) => fetch(`${api}/api/ville/direct`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then((r) => { if (!r.ok) console.error('Ville en direct :', r.status); return r.ok && r.json ? r.json().catch(() => ({})) : {}; })
  .catch((e) => { console.error('Ville en direct :', e.message); return {}; });
export const channelInfo = (c, owner) => (c ? { id: c.id, name: c.name, owner: owner(c.id), position: c.rawPosition ?? c.position ?? 0 } : null);
export const personInfo = (m) => ({ id: m.id, name: m.displayName, avatar: m.displayAvatarURL?.({ extension: 'png', size: 128 }) ?? null });

// Tout l'état, au démarrage et quand un salon vocal apparaît, change de nom ou disparaît.
export function snapshotOf(guilds, owner) {
  const channels = [], presence = [];
  for (const g of guilds) {
    for (const c of g.channels.cache.values()) if (VOICE.has(c.type)) channels.push(channelInfo(c, owner));
    for (const v of g.voiceStates.cache.values()) {
      if (v.channel && v.member && !v.member.user.bot) presence.push({ ...personInfo(v.member), channel: channelInfo(v.channel, owner) });
    }
  }
  return { type: 'snapshot', channels, presence };
}

let snapTimer;
export function pushSnapshot(client, api, owner) {
  clearTimeout(snapTimer); // un salon à soi se crée puis on y est déplacé : un seul envoi
  snapTimer = setTimeout(() => post(api, snapshotOf(client.guilds.cache.values(), owner)), 1500);
}

// L'API ne garde rien en base : redémarrée, elle demande tout l'état (réponse « snapshot: true »). On lui demande
// toutes les 30 s si elle l'a, et après chaque déplacement.
export function watchSnapshot(client, api, owner) {
  setInterval(() => post(api, { type: 'ping' }).then((d) => { if (d?.snapshot) pushSnapshot(client, api, owner); }), 30_000);
}

export function onVoiceMove(before, after, api, owner) {
  const member = after.member || before.member;
  if (!member || member.user.bot || before.channelId === after.channelId) return; // micro coupé, caméra… : pas un déplacement
  post(api, { type: 'move', member: personInfo(member), channel: channelInfo(after.channel, owner) })
    .then((d) => { if (d?.snapshot) pushSnapshot(member.client, api, owner); });
}
