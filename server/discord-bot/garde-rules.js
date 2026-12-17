// Règles de garde.js, sans dépendance pour être testées : liens d'arnaque, salon qui s'emballe, retour contre retour.

// Adresses officielles : un lien vers l'une d'elles n'est jamais une arnaque.
const OFFICIAL = ['discord.com', 'discord.gg', 'discordapp.com', 'discordapp.net', 'discord.gift', 'discord.media',
  'discord.new', 'discordstatus.com', 'steampowered.com', 'steamcommunity.com', 'steamstatic.com'];
// Un nom qui imite Discord, Steam ou Nitro (dlscord, d1scord, steamcomunity, stearn…).
const LOOKALIKE = /d[il1!|][s5][ck]o?r?[dcl]|steam|stearn|n[il1]tro/i;
const BAIT = /(free|gratuit|gift|cadeau|offert)\W+(?:\w+\W+){0,3}nitro|nitro\W+(?:\w+\W+){0,3}(free|gratuit|offert)|airdrop|claim your/i;

export const hostsOf = (text) => [...String(text).matchAll(/https?:\/\/([^\s/<>?#]+)/gi)].map((m) => m[1].toLowerCase().replace(/^www\./, ''));
export const hasLink = (text) => hostsOf(text).length > 0;
const official = (host) => OFFICIAL.some((d) => host === d || host.endsWith(`.${d}`));

// Vrai pour un message à supprimer : un lien qui imite une adresse officielle, ou un appât « Nitro gratuit » avec lien.
export function isScam(text) {
  const hosts = hostsOf(text);
  if (hosts.some((h) => !official(h) && LOOKALIKE.test(h))) return true;
  return hosts.some((h) => !official(h)) && BAIT.test(text);
}

// Un salon s'emballe quand il reçoit BURST messages en WINDOW ms.
export const BURST = 15, WINDOW = 30_000;
export function burst(times, now) {
  while (times.length && times[0] <= now - WINDOW) times.shift();
  times.push(now);
  return times.length >= BURST;
}

// Retour contre retour : un avis (réponse d'au moins REVIEW_MIN caractères au son de quelqu'un d'autre) donne le droit
// de poster un son. Le premier son est offert. state : { credits, posted, given: [id des sons commentés] }.
export const REVIEW_MIN = 40, MAX_CREDITS = 3;
export function onReview(state, targetId, text) {
  if (String(text).trim().length < REVIEW_MIN || state.given.includes(targetId)) return false;
  state.given = [...state.given, targetId].slice(-200);
  state.credits = Math.min(MAX_CREDITS, state.credits + 1);
  return true;
}
export function onSong(state) {
  if (!state.posted) { state.posted = true; return true; }
  if (state.credits < 1) return false;
  state.credits -= 1;
  return true;
}
