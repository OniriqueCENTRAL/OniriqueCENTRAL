// LA MÉMOIRE DES EXTRAITS (atelier du Cockpit) : quels moments de chaque fond ont déjà été montrés, pour ne pas refaire la même vidéo ; et ce
// qu'est chaque fond, un extrait de film ou un univers visuel (low poly, 3D, animation), pour pouvoir se passer des films.
import { db, all, get, run, now } from './db.js';
import { plain } from './accroches.js';
import { VISUAL } from './pilotregles.js';

db.exec(`CREATE TABLE IF NOT EXISTS cut_bg_uses (
  id       INTEGER PRIMARY KEY,
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bg_id    INTEGER NOT NULL REFERENCES cut_backgrounds(id) ON DELETE CASCADE,
  video_id INTEGER NOT NULL,   -- la vidéo peut disparaître : ce qu'elle montrait reste su
  start    REAL NOT NULL,
  end      REAL NOT NULL,
  at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS cut_bg_uses_user ON cut_bg_uses(user_id, bg_id);
CREATE TABLE IF NOT EXISTS cut_bg_kinds (
  bg_id  INTEGER PRIMARY KEY REFERENCES cut_backgrounds(id) ON DELETE CASCADE,
  kind   TEXT NOT NULL,        -- film | univers
  source TEXT NOT NULL         -- ia | main
)`);
const json = (s) => { try { return JSON.parse(s) || {}; } catch { return {}; } };

// ——— Ce qu'est un fond ———
const FILMED = /\b(scenes?|extraits?|trailer|teaser|bande annonce|films?|movie|season|saison|ending|scene ?pack|vf|vostfr|pixar|ghibli)\b|\b(19|20)\d\d\b/;
/** Ce que disent le nom et le dossier d'un fond ; '' quand rien ne le dit. Un dossier parle pour tout ce qu'il contient. */
export function guessKind(name, folder = '') {
  const f = plain(folder), t = plain(name).replace(/#/g, ' ');
  if (f) return VISUAL.test(f) || /univers|visuel|3d|anim/.test(f) ? 'univers' : 'film';
  return VISUAL.test(t) ? 'univers' : FILMED.test(t) ? 'film' : '';
}
/** film ou univers : choisi à la main, sinon d'après le nom, sinon vu par l'IA ; '' tant qu'on ne sait pas (traité comme un film). */
export function kindOf(bg, folder) {
  const k = get('SELECT kind, source FROM cut_bg_kinds WHERE bg_id = ?', bg.id);
  return k?.source === 'main' ? k.kind : guessKind(bg.name, folder) || k?.kind || '';
}
export const setKind = (bgId, kind, source) => run('INSERT INTO cut_bg_kinds (bg_id, kind, source) VALUES (?, ?, ?) ON CONFLICT (bg_id) DO UPDATE SET kind = excluded.kind, source = excluded.source', bgId, kind, source);

// ——— Ce qui a déjà été montré ———
/** Les moments montrés de chaque fond du membre : id du fond → [{ from, to, at }]. Ceux de l'atelier, et ceux des montages CUT (films en zone, répliques). */
export function usesOf(userId) {
  const out = new Map(), add = (id, from, to, at) => { if (!(to > from)) return; if (!out.has(id)) out.set(id, []); out.get(id).push({ from, to, at }); };
  for (const u of all('SELECT bg_id, start, end, at FROM cut_bg_uses WHERE user_id = ?', userId)) add(u.bg_id, u.start, u.end, u.at);
  const named = new Map(all('SELECT id, name FROM cut_backgrounds WHERE user_id = ?', userId).map((b) => [plain(b.name), b.id]));
  for (const v of all('SELECT edit, created_at FROM cut_videos WHERE user_id = ? AND edit IS NOT NULL ORDER BY created_at DESC LIMIT 60', userId)) {
    const e = json(v.edit), p = e.prefs || {}, clips = e.clips || [];
    for (const c of clips) { const id = named.get(plain(c?.name)); if (id && Array.isArray(c.zone) && Number.isFinite(Number(c.zone[0]))) add(id, Number(c.zone[0]), Number(c.zone[1]) > Number(c.zone[0]) ? Math.min(Number(c.zone[1]), Number(c.zone[0]) + 60) : Number(c.zone[0]) + (Number(p.duration) || 15), v.created_at); }
    const intro = p.introOn && named.get(plain(clips[p.introClip || 0]?.name));
    if (intro && p.introLen > 0) add(intro, Number(p.introIn) || 0, (Number(p.introIn) || 0) + Number(p.introLen), v.created_at);
  }
  return out;
}
/** Retient les moments montrés par une vidéo : { id, from, to }. */
export function noteUses(userId, videoId, list, at = now()) {
  for (const u of list) if (u.id && u.to > u.from) run('INSERT INTO cut_bg_uses (user_id, bg_id, video_id, start, end, at) VALUES (?, ?, ?, ?, ?, ?)', userId, u.id, videoId, u.from, u.to, at);
}
/** Les réglages de CUT qui passeraient devant ces coupes (la suite du film, une vidéo par fond, le ralenti). */
export const SAME_CUTS = { filmContinue: false, batch: 'one', afterClip: -1, slowmo: '100' };
/** Les coupes d'un montage de l'atelier dans la forme que CUT relit ([{ t0, t1, clip, from }], temps depuis le drop) : sans elles, CUT
 *  refaisait son propre découpage et montrait d'autres extraits. shots : [{ id, from, len }] dans l'ordre ; null si un fond manque. */
export function manualOf(clips, shots) {
  let t = 0;
  const out = shots.map((s) => { const x = { t0: t, t1: t + s.len, clip: clips.findIndex((c) => c.bg === s.id), from: s.from }; t += s.len; return x; });
  return out.length && out.every((x) => x.clip >= 0) ? out : null;
}
/** Les coupes d'une vidéo de l'atelier faite avant qu'elles soient gardées, retrouvées dans les moments notés (la réplique est notée en dernier). */
export function storedManual(videoId, edit) {
  const shots = all('SELECT bg_id AS id, start AS "from", end - start AS len FROM cut_bg_uses WHERE video_id = ? ORDER BY id', videoId);
  if (edit.prefs?.introOn) shots.pop();
  return manualOf(edit.clips || [], shots);
}
/** L'accroche « artiste - titre » avec le nom une seule fois : le titre d'un son vient souvent du nom du fichier (« Novi - Sentinelle »),
 *  et une accroche déjà doublée (« Novi - Novi - Sentinelle ») était reprise telle quelle à chaque vidéo. Le nom de l'artiste n'est gardé
 *  qu'en tête, et deux morceaux pareils qui se suivent n'en font qu'un (casse et accents ignorés). Sans artiste : le titre nettoyé. */
export function hookOf(artist, title = '') {
  const same = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const who = same(artist), parts = String(title || '').split(/\s+[-–—]\s+/).map((p) => p.trim()).filter(Boolean);
  const rest = parts.filter((p, i) => (!who || same(p) !== who) && (i === 0 || same(p) !== same(parts[i - 1])));
  return [String(artist || '').trim(), ...(rest.length ? rest : parts.slice(0, 1))].filter(Boolean).join(' - ');
}
/** Ce que l'atelier dessine (atelier.js : buildAss, renderArgs), dans les réglages de CUT : CUT repart de ses réglages de base puis prend
 *  ceux-ci, sans quoi le style du texte, l'accroche et les effets restaient ceux du dernier montage fait à la main. */
export function atelierPrefs({ mode, font, caps, color = '#ffffff', stack = true, rhymeColor = '#ff2525', hook = '', replica = null }) {
  const word = mode !== 'justify', loud = (f) => f === 'Anton' || f === 'Press Start 2P';
  return { ...SAME_CUTS, snap: false, textColor: color, caps: !!caps || (word && loud(font)), pixel: false, retro: false, zoom: false, flash: false, place: 'none',
    stroke: word ? 4 : 2, strokeColor: '#000000', glow: 0, shadowColor: '#000000', shadowBlur: word ? 0 : 3, shadowOffset: word ? 0 : 3,
    strongSize: 100, strongColor: color, strongGlow: 0, strongFont: '', strongFx: 'none', songVoices: false, hiddenWords: {},
    wordStack: !word && stack, rhymeColor, hookOn: !!hook, hook, hookSize: 75, // l'accroche : Hanken Grotesk 26 en ASS, 44 × 75 % dans CUT
    photoMove: true, brightness: 95, contrast: 104, saturation: 100, bw: false, shake: false, rgbSplit: false, fadeEnds: false, vignette: 0, tintAmount: 0,
    ...(replica ? { introSubMode: 'word', iOwn: true, iFx: '', iFont: replica.font, iSize: Math.round(replica.size * 100), iColor: replica.color, iCaps: !!caps || loud(replica.font),
      iStroke: 5, iStrokeColor: '#3a0000', iGlow: 0, iShadowBlur: 0, iShadowOffset: 0, iBox: false, iMark: false, iPlace: 'middle', introVoices: false,
      filmVol: Math.round(replica.volume * 100), filmDialog: false, underPart: 'none', introType: false, introFade: false } : {}) };
}
/** Le montage tel que CUT le rouvre : seulement les fonds de ses coupes (et de la réplique), pas tout le dossier de l'univers. CUT retélécharge
 *  chaque fond de la liste, et un seul qui manque lui faisait abandonner les coupes. Le moment d'un fond est porté par les coupes. */
export function cutsOnly(edit) {
  const p = edit.prefs || {}, clips = edit.clips || [];
  if (!edit.manual) return { ...edit, clips: clips.map((c) => ({ ...c, zone: Array.isArray(c.zone) ? c.zone : null })) };
  const used = [...new Set([...(p.introOn ? [p.introClip || 0] : []), ...edit.manual.map((x) => x.clip)])].filter((i) => clips[i]);
  const at = (i) => used.indexOf(i);
  return { ...edit, prefs: p.introOn ? { ...p, introClip: at(p.introClip || 0) } : p, clips: used.map((i) => ({ ...clips[i], zone: null })),
    manual: edit.manual.map((x) => ({ ...x, clip: at(x.clip) })) };
}
/** Une vidéo jamais montrée à personne libère ses moments. */
export const freeUses = (videoId) => run('DELETE FROM cut_bg_uses WHERE video_id = ?', videoId);

/** Les secondes déjà montrées entre from et to (un moment montré deux fois compte deux fois). */
export const seenIn = (uses, from, to) => (uses || []).reduce((s, u) => s + Math.max(0, Math.min(to, u.to) - Math.max(from, u.from)), 0);
/** Les débuts jamais montrés (à une seconde et demie près). */
export const freshOf = (starts, len, uses) => starts.filter((s) => !seenIn(uses, s - 1.5, s + len + 1.5));
/** Le film à prendre et les débuts possibles : d'abord ceux qui ont encore des moments jamais montrés, le moins montré en tête ; sinon le moins vu. */
export function filmOrder(films, uses) {
  const share = (f) => seenIn(uses.get(f.id), 0, f.duration) / Math.max(1, f.duration), last = (f) => Math.max(0, ...(uses.get(f.id) || []).map((u) => u.at));
  return [...films].sort((a, b) => share(a) - share(b) || last(a) - last(b));
}
