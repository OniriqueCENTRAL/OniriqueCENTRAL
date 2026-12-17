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

// Les rôles métiers (menu du salon « tes-rôles ») : ceux rangés sous le séparateur « ━━ MÉTIERS ━━ », jusqu'au
// séparateur suivant (un nom qui commence par ━). Discord limite un menu à 25 choix.
export function jobRoles(roles) {
  const sorted = [...roles].sort((a, b) => b.position - a.position);
  const start = sorted.findIndex((r) => r.name.startsWith('━') && r.name.includes('MÉTIERS'));
  const out = [];
  if (start < 0) return out;
  for (const r of sorted.slice(start + 1)) {
    if (r.name.startsWith('━') || r.position === 0) break;
    if (!r.managed) out.push(r);
  }
  return out.slice(0, 25);
}

// « 🎤 Artiste » → { emoji: '🎤', label: 'Artiste' } ; sans emoji devant, le nom entier.
export function splitEmoji(name) {
  const m = name.match(/^(\S+)\s+(.+)$/);
  return m && !/[\p{L}\p{N}]/u.test(m[1]) ? { emoji: m[1], label: m[2] } : { emoji: null, label: name };
}
