// /ville : entrer dans SIMCICOUILLE, la ville du serveur (jeu Godot). Le bot inscrit la personne auprès de l'API
// (son nom, son avatar, son rôle le plus haut), ce qui lui donne un quartier, et lui montre en privé un code à
// coller dans le jeu.
export const VILLE_COMMANDS = [{ name: 'ville', description: 'Ton code pour entrer dans SIMCICOUILLE, la ville du serveur' }];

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
  return i.reply(privateNote(`Ton code pour **SIMCICOUILLE** : \`${d.code}\`\nColle-le dans le jeu (« Se connecter »). Il sert une seule fois, pendant 10 minutes.\nTon quartier est sur la case ${d.slot.join(', ')} de la ville.`));
}
