// Le captcha d'arrivée (verify.js) et les permissions des vocaux à soi (rooms.js), sans dépendance pour être testés.
import { PermissionFlagsBits as P } from './permissions.js';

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

// L'ordre des rôles comme Discord l'affiche : position, puis, à égalité, le plus ancien (identifiant le plus petit) en haut.
const byRank = (a, b) => (b.position - a.position) || (a.id.length - b.id.length) || a.id.localeCompare(b.id);
const separator = (roles, word) => roles.find((r) => r.name.startsWith('━') && r.name.includes(word));

// Les rôles rangés sous un séparateur (« ━━ MÉTIERS ━━ », « ━━ ÉQUIPE ━━ »), jusqu'au séparateur suivant.
export function rolesUnder(roles, word) {
  const sorted = [...roles].sort(byRank);
  const start = sorted.indexOf(separator(roles, word));
  const out = [];
  if (start < 0) return out;
  for (const r of sorted.slice(start + 1)) {
    if (r.name.startsWith('━') || r.position === 0) break;
    if (!r.managed) out.push(r);
  }
  return out;
}

// Les métiers du menu du salon « tes-rôles ». Discord limite un menu à 25 choix.
export const jobRoles = (roles) => rolesUnder(roles, 'MÉTIERS').slice(0, 25);

// Ce qu'un membre vérifié doit avoir et n'a pas encore : Membre, les séparateurs MÉTIERS et MEMBRES (ils rangent son
// profil), et ÉQUIPE s'il a un rôle d'équipe. Rend des identifiants de rôles.
export function baseRoles(roles, has) {
  const team = rolesUnder(roles, 'ÉQUIPE').some((r) => has.includes(r.id));
  return [roles.find((r) => r.name === 'Membre'), separator(roles, 'MÉTIERS'), separator(roles, 'MEMBRES'), team && separator(roles, 'ÉQUIPE')]
    .filter(Boolean).map((r) => r.id).filter((id) => !has.includes(id));
}

// « 🎤 Artiste » → { emoji: '🎤', label: 'Artiste' } ; sans emoji devant, le nom entier.
export function splitEmoji(name) {
  const m = name.match(/^(\S+)\s+(.+)$/);
  return m && !/[\p{L}\p{N}]/u.test(m[1]) ? { emoji: m[1], label: m[2] } : { emoji: null, label: name };
}
