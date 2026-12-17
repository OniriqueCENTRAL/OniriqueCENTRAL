// Le captcha d'arrivée (verify.js) et les permissions des vocaux à soi (rooms.js), sans dépendance pour être testés.
import { PermissionFlagsBits as P } from './build.js';

export const ICONS = [['🎧', 'le casque'], ['🎹', 'le piano'], ['🥁', 'la batterie'], ['🎸', 'la guitare'], ['🎤', 'le micro'],
  ['🎻', 'le violon'], ['🎷', 'le saxophone'], ['🎺', 'la trompette'], ['📻', 'la radio'], ['💿', 'le disque']];

// Cinq instruments au hasard, dans le désordre, et celui à cliquer.
export function challenge(rand = Math.random) {
  const pool = ICONS.map((_, n) => n);
  for (let n = pool.length - 1; n > 0; n--) { const k = Math.floor(rand() * (n + 1)); [pool[n], pool[k]] = [pool[k], pool[n]]; }
  const choices = pool.slice(0, 5);
  return { choices, answer: choices[Math.floor(rand() * choices.length)] };
}

const ROLE = 0, MEMBER = 1; // types de permissions de Discord
export const OWNER = P.ViewChannel | P.Connect | P.Speak | P.Stream | P.UseVAD | P.ManageChannels | P.ManageRoles
  | P.MoveMembers | P.MuteMembers | P.DeafenMembers | P.PrioritySpeaker;

// Permissions du salon créé : celles de la catégorie, sans le droit d'entrer pour personne, sauf la propriétaire.
// parent : [{ id, type, allow, deny }] (bigint) ; rend la même forme.
export function roomOverwrites(parent, guildId, ownerId) {
  const out = parent.filter((o) => o.type === ROLE).map((o) => ({ ...o, allow: o.allow & ~P.Connect, deny: o.deny | P.Connect }));
  if (!out.some((o) => o.id === guildId)) out.push({ id: guildId, type: ROLE, allow: 0n, deny: P.Connect });
  out.push({ id: ownerId, type: MEMBER, allow: OWNER, deny: 0n });
  return out;
}
