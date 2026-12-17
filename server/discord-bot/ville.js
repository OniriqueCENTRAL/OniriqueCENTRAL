// /ville : entrer dans SIMCICOUILLE, la ville du serveur (jeu Godot). Le bot inscrit la personne auprès de l'API
// (son nom, son avatar, son rôle le plus haut), ce qui lui donne un quartier, et lui montre en privé un code à
// coller dans le jeu.
import { privateNote } from './look.js';

export const VILLE_COMMANDS = [{ name: 'ville', description: 'Ton code pour entrer dans SIMCICOUILLE, la ville du serveur' }];

export async function onVille(i, api) {
  const top = i.member?.roles?.highest;
  const role = top && top.id !== i.guildId ? top : null; // @everyone n'est pas un rôle à montrer
  const r = await fetch(`${api}/api/ville/code`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: i.user.id, name: i.member?.displayName || i.user.globalName || i.user.username,
      avatar: i.user.displayAvatarURL({ extension: 'png', size: 128 }),
      role: role?.name, color: role && role.color ? role.hexColor : undefined, rank: role ? -role.position : 9,
    }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return i.reply(privateNote(d.error || 'La ville ne répond pas, réessaie dans un instant.'));
  return i.reply(privateNote(`Ton code pour **SIMCICOUILLE** : \`${d.code}\`\nColle-le dans le jeu (« Se connecter »). Il sert une seule fois, pendant 10 minutes.\nTon quartier est sur la case ${d.slot.join(', ')} de la ville.`));
}
