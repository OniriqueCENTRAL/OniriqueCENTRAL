// LES RÈGLES DU PILOTE (Cockpit) : sans base ni réseau. Le format reconnu tout seul, ce qui marche vraiment (chaque vidéo comparée à ses
// voisines dans le temps, jamais à une vieille bonne période), les heures, les légendes, l'ordre des accroches et l'avis franc.
import { plain } from './accroches.js';

export const MOUNTED = ['Réplique → drop', 'Univers visuel en série', 'Clip + paroles']; // les formats que l'atelier monte seul
export const FACE = 'Face caméra'; // à tourner soi-même
const med = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
const DAY = 86_400_000;

export const VISUAL = /\b(lowpoly|ps2|blender3?d?|3danimation|3dart|animation|stopmotion|claymation|digidix)/, FILM = /(edit|filmtok|movie|film|scene|cinema|serie|anime|manga)/;
// Les titres de films ne sont plus écrits ici : chaque artiste a les siens, appris de ses propres publications (learnedFilmTags).
const tagsIn = (caption) => [...String(caption || '').matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => plain(m[1]).replace(/[ *]+/g, '')).filter(Boolean);
/** Les hashtags qu'un artiste met lui-même sur ses « Réplique → drop » (au moins 2 fois, format choisi à la main) : ses films à lui. */
export function learnedFilmTags(posts) {
  const count = new Map();
  for (const p of posts) if (p.format === MOUNTED[0] && !p.format_auto) for (const t of new Set(tagsIn(p.caption))) if (!VISUAL.test(t)) count.set(t, (count.get(t) || 0) + 1);
  return new Set([...count].filter(([, k]) => k >= 2).map(([t]) => t));
}
/** Le format d'une publication : celui de son montage CUT, sinon ce que disent ses hashtags (les mots génériques, puis ceux que l'artiste a
 *  appris au Cockpit, learned) ; '' quand rien ne le dit. */
export function detectFormat({ caption = '', edit = null, learned = new Set() }) {
  const list = tagsIn(caption), tags = list.join(' ');
  if (edit?.prefs) {
    if (edit.prefs.introOn) return MOUNTED[0];
    return VISUAL.test(tags) || (edit.clips || []).some((c) => VISUAL.test(plain(c?.name))) ? MOUNTED[1] : MOUNTED[2];
  }
  if (/\b(twitch|react|reaction|joyca|naskid|facecam|explication|anyme)/.test(tags)) return FACE;
  if (VISUAL.test(tags)) return MOUNTED[1];
  return FILM.test(tags) || list.some((t) => learned.has(t)) ? MOUNTED[0] : '';
}

/** Le rendement de chaque vidéo (id → nombre) : ses vues divisées par la médiane des 10 vidéos du même compte les plus proches dans le
 *  temps. 1 = ta normale du moment. Rien en dessous de 5 voisines ou avant 48 h. */
export function lifts(posts, at) {
  const groups = new Map();
  for (const p of posts) if (p.views != null && p.posted_at <= at - 2 * DAY) { const k = p.network + ' ' + (p.account || ''); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); }
  const out = new Map();
  for (const list of groups.values()) for (const p of list) {
    const near = list.filter((q) => q !== p).sort((a, b) => Math.abs(a.posted_at - p.posted_at) - Math.abs(b.posted_at - p.posted_at)).slice(0, 10).map((q) => q.views);
    if (near.length >= 5) out.set(p.id, p.views / Math.max(1, med(near)));
  }
  return out;
}
/** Un rendement ramené vers 1 tant qu'il y a peu de vidéos (comme si 3 vidéos neutres s'ajoutaient). */
export const shrunk = (xs) => (xs.length ? (med(xs) * xs.length + 3) / (xs.length + 3) : 1);
function grouped(posts, lift, keyOf) {
  const groups = new Map();
  for (const p of posts) { const k = keyOf(p); if (!k || !lift.has(p.id)) continue; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(lift.get(p.id)); }
  return [...groups].map(([key, xs]) => ({ key, n: xs.length, lift: shrunk(xs), raw: med(xs), reliable: xs.length >= 5 })).sort((a, b) => b.lift - a.lift);
}
/** Les formats du meilleur au moins bon, sur les 120 derniers jours. */
export const rankFormats = (posts, lift, at) => grouped(posts.filter((p) => p.posted_at >= at - 120 * DAY), lift, (p) => p.format);

/** Le format de la prochaine vidéo : la moitié pour celui qui rend le mieux en ce moment, trois sur dix pour le deuxième, le reste pour le troisième,
 *  d'après ce qui a été publié ou monté dernièrement (recent : les formats, le dernier d'abord) ; avoid : ceux déjà pris ce jour-là. */
export function nextFormat(ranked, recent, avoid = []) {
  const order = [...MOUNTED].sort((a, b) => (ranked.find((f) => f.key === b)?.lift ?? 1) - (ranked.find((f) => f.key === a)?.lift ?? 1)), last = recent.filter((f) => MOUNTED.includes(f)).slice(0, 9);
  const owed = order.map((f, i) => [.5, .3, .2][i] * (last.length + 1) - last.filter((x) => x === f).length - (avoid.includes(f) ? 9 : 0));
  return order[owed.indexOf(Math.max(...owed))];
}

/** Les heures de publication d'un compte (minutes de la journée) : n créneaux, espacés d'au moins 2 h 30 tant que la journée le permet, entre
 *  11 h 30 et 21 h 30 (dernier créneau). Les heures qui ont le mieux rendu ; au départ, la fin d'après-midi et le soir. */
export function bestTimes(posts, lift, n) {
  const start = { 12: 1.02, 17: 1.05, 18: 1.06, 20: 1.05, 21: 1.04 };
  const by = new Map(grouped(posts, lift, (p) => (p.hour >= 11 && p.hour <= 21 ? String(p.hour) : null)).map((g) => [Number(g.key), g.lift]));
  const hours = Array.from({ length: 11 }, (_, i) => i + 11).map((h) => ({ m: h * 60 + 30, s: (by.get(h) ?? 1) * (start[h] ?? 1) })).sort((a, b) => b.s - a.s || b.m - a.m);
  const out = [];
  for (const gap of [150, 90, 45]) for (const { m } of hours) if (out.length < n && out.every((x) => Math.abs(x - m) >= gap)) out.push(m);
  return out.sort((a, b) => a - b);
}
/** Un décalage de −9 à +9 minutes, le même toute la journée : une heure humaine. */
export const jitter = (seed) => { let h = 7; for (const c of String(seed)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (h % 19) - 9; };

const MOODS = [[/\b(mal|peine|pleur\w*|seule?|perd\w*|vide|mort|triste|sommeil|cauchemar\w*|remords)\b/, '😔'], [/\b(coeur|aime\w*|amour|baby|bebe|manqu\w*)\b/, '🥹'],
  [/\b(haine|guerre|feu|sang|casse\w*)\b/, '🔥'], [/\b(nuit|reve\w*|ciel|lune|flamme)\b/, '💭'], [/\b(faux|rappeur\w*|gueule|mens\w*)\b/, '👀']];
export const EMOJIS = ['😔', '🥹', '🤔', '🔥', '💭', '👀', '😪', '🖤', '💔', '🌙', '🥀', '⚡'];
export const emojiFor = (text) => (/\?\s*$/.test(text) ? '🤔' : (MOODS.find(([re]) => re.test(plain(text))) || [null, '🖤'])[1]);
export const tagOf = (t) => '#' + plain(t).replace(/[ *]+/g, '');

/** Les accroches dans l'ordre où les essayer : note des règles et de l'IA, ce qui a déjà rendu, les sorties récentes d'abord, et un même son ne
 *  s'enchaîne pas. focus : clés des sons sortis depuis moins de 28 jours ; recent : clé → publications des 7 derniers jours. */
export function orderPhrases(phrases, { focus = new Set(), recent = new Map(), at = 0, keyOf, weights = null }) {
  if (weights) return weightedOrder(phrases, { focus, recent, at, keyOf, weights });
  const value = (p) => (p.score ?? 60) + (p.note != null ? 4 * (p.note - 5) : 0) + (p.lift != null ? Math.max(-25, Math.min(25, (p.lift - 1) * 15)) : 0)
    + (focus.has(keyOf(p)) ? 15 : 0) - (p.lastUsed && at - p.lastUsed < 21 * DAY ? 45 : 0) - 3 * Math.min(5, recent.get(keyOf(p)) || 0);
  const left = phrases.filter((p) => !(p.rest > at)).map((p) => ({ p, v: value(p), k: keyOf(p) })), out = [], last = [];
  while (left.length) {
    let best = 0, top = -Infinity;
    left.forEach((x, i) => { const v = x.v - 10 * last.filter((k) => k === x.k).length; if (v > top) { top = v; best = i; } });
    const [x] = left.splice(best, 1);
    out.push(x.p); last.push(x.k);
    if (last.length > 4) last.shift();
  }
  return out;
}

/** La rotation : chaque morceau garde son ordre de phrases à lui, puis les morceaux passent à tour de rôle selon leur poids (round-robin pondéré
 *  lissé) ; un morceau déjà beaucoup publié cette semaine part avec du retard. Aucun morceau hors de weights n'entre. */
function weightedOrder(phrases, { focus, recent, at, keyOf, weights }) {
  const queues = new Map([...weights.keys()].map((k) => [k, orderPhrases(phrases.filter((p) => keyOf(p) === k), { focus, recent, at, keyOf })]));
  const total = [...weights.values()].reduce((s, w) => s + w, 0), credit = new Map([...weights.keys()].map((k) => [k, -(recent.get(k) || 0) * total / Math.max(1, weights.size)])), out = [];
  for (;;) {
    const live = [...queues].filter(([, q]) => q.length);
    if (!live.length) return out;
    for (const [k] of live) credit.set(k, credit.get(k) + weights.get(k));
    const [k, q] = live.reduce((a, b) => (credit.get(b[0]) > credit.get(a[0]) ? b : a));
    credit.set(k, credit.get(k) - total);
    out.push(q.shift());
  }
}

const n = (x) => Math.round(x).toLocaleString('fr-FR');
const times = (x) => (x >= 10 ? String(Math.round(x)) : x.toFixed(1).replace('.', ',').replace(',0', ''));
/** L'avis franc : quatre constats au plus, chacun avec ses chiffres. Que des règles : aucun chiffre inventé. posts : le compte principal sur TikTok,
 *  avec le titre du son (title) ; perWeek : l'objectif de la semaine. */
export function frankOpinion({ posts, lift, at, perWeek }) {
  const list = [...posts].sort((a, b) => b.posted_at - a.posted_at), out = [];
  const settled = list.filter((p) => p.views != null && p.posted_at <= at - 2 * DAY), views = (ps) => med(ps.map((p) => p.views));
  const last = settled.slice(0, 10), before = settled.slice(10, 40);
  if (last.length >= 8 && before.length >= 10) {
    const a = views(last), b = views(before);
    if (a < b * .7) out.push({ level: 'mid', text: `Tes 10 dernières vidéos font ${n(a)} vues de médiane, contre ${n(b)} pour les ${before.length} d’avant : ce qui se répète ne prend plus. On change d’abord l’image et la phrase.` });
    else if (a > b * 1.3) out.push({ level: 'ok', text: `Ça remonte : ${n(a)} vues de médiane sur les 10 dernières, contre ${n(b)} avant.` });
  }
  const songs = new Map();
  for (const p of list.slice(0, 10)) if (p.title) songs.set(p.title, (songs.get(p.title) || 0) + 1);
  const top = [...songs].sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] >= 7) out.push({ level: 'mid', text: `${top[1]} de tes 10 dernières vidéos portent sur « ${top[0]} » : le pilote alterne avec tes autres sons.` });
  const formats = rankFormats(posts, lift, at).filter((f) => f.n >= 3), best = formats[0], worst = formats.at(-1);
  if (best && best.raw >= 1.3) out.push({ level: 'ok', text: `« ${best.key} » fait ${times(best.raw)} fois ta normale sur ${best.n} vidéos${worst !== best && worst.raw < .9 ? `, « ${worst.key} » seulement ${times(worst.raw)}` : ''}.` });
  const face = settled.filter((p) => p.format === FACE), since = face.length ? Math.floor((at - Math.max(...face.map((p) => p.posted_at))) / DAY) : 0;
  if (face.length >= 3 && since >= 21 && views(face) >= 2 * views(settled)) out.push({ level: 'mid', text: `Tes vidéos où l’on te voit font ${n(views(face))} vues de médiane, contre ${n(views(settled))} pour l’ensemble, et la dernière date de ${since} jours. Personne ne peut la tourner à ta place : une par semaine, une minute, sans montage.` });
  const week = list.filter((p) => p.posted_at >= at - 7 * DAY).length;
  if (perWeek && week < perWeek * .6) out.push({ level: 'mid', text: `${week} vidéo${week > 1 ? 's' : ''} en 7 jours pour ${perWeek} prévues : c’est le nombre d’essais qui manque.` });
  return out.slice(0, 4);
}
