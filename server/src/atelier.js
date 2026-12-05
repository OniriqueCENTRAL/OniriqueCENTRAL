// L'ATELIER DU COCKPIT : les vidéos du plan montées sur le serveur, sans ordinateur ni réglage. Le passage part de l'accroche, les paroles
// s'écrivent mot par mot (calage d'ONIRIQUE CLOUD), les images viennent de la banque de fonds de CUT, dans le style des derniers montages CUT
// du membre. « Réplique → drop » reprend une réplique déjà choisie dans CUT, suivie d'une autre phrase. Un seul montage à la fois, en priorité
// la plus basse ; chaque vidéo est contrôlée (durée, son, images noires, texte) avant d'entrer dans le cloud CUT.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLyrics, riskyLine, plain } from './accroches.js';

const W = 1080, H = 1920, FPS = 60, SAFE = 108, SAFE_W = W - 2 * SAFE;
const FRAMES = { full: 0, 169: 9 / 16, 43: 3 / 4, 11: 1 };
const fontsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fonts');
// Chaque police : line, la hauteur d'une ligne pour 1 px de corps (libass mesure ainsi) ; char, la largeur moyenne d'un caractère ; word, le corps
// d'un mot seul à l'écran (les proportions de CUT).
const FONTS = { 'Press Start 2P': { line: 1, char: 1, word: 92 }, 'Jersey 10': { line: 1, char: .42, word: 165 }, 'Archivo Narrow': { line: 1.36, char: .42, word: 160 },
  Anton: { line: 1.505, char: .45, word: 165 }, 'Bebas Neue': { line: 1.2, char: .4, word: 165 }, 'Hanken Grotesk': { line: 1.303, char: .56, word: 140 } };
export const fontOf = (name) => (FONTS[name] ? name : 'Archivo Narrow');
const NARROW = new Set([...'iljtfr\'’.,!:;I1 ']), WIDE = new Set([...'mwMW@—']);
/** La largeur d'un texte en pixels (estimée : chasse fixe pour Press Start 2P, trois largeurs de lettre sinon). */
const textWidth = (text, font, size) => [...text].reduce((s, c) => s + (font === 'Press Start 2P' ? 1 : NARROW.has(c) ? .58 : WIDE.has(c) ? 1.65 : /\p{Lu}/u.test(c) ? 1.2 : 1), 0) * FONTS[font].char * size;

/** La bande de l'image : tout l'écran, ou une bande au milieu. */
export function frameOf(frame) { const ratio = FRAMES[frame] ?? 3 / 4, h = ratio ? Math.round(W * ratio / 2) * 2 : H; return { y: (H - h) / 2, h }; }

/** Le passage qui part de l'accroche : { start, end, lines } (lignes calées dans le titre). Il finit sur une fin de ligne, le plus près possible de la
 *  durée voulue ; il s'arrête avant une ligne que TikTok bride. null s'il ne tient pas. */
export function passageOf(lyrics, at, target, duration = Infinity) {
  const lines = parseLyrics(lyrics).filter((l) => l.at != null);
  if (at == null || !lines.length) return null;
  const from = lines.reduce((b, l, i) => (Math.abs(l.at - at) < Math.abs(lines[b].at - at) ? i : b), 0);
  if (Math.abs(lines[from].at - at) > 1.5) return null;
  const start = Math.max(0, lines[from].at - .1);
  let best = null;
  for (let i = from; i < lines.length; i++) {
    if (i > from && riskyLine(lines[i].text)) break;
    const end = Math.min(duration, lines[i].end + .25), len = end - start;
    if (len > target * 1.35) break;
    if (len >= 7 && (!best || Math.abs(len - target) < Math.abs(best.end - start - target))) best = { start, end, lines: lines.slice(from, i + 1) };
  }
  return best;
}

/** Les mots d'une ligne avec leur moment ; sans calage mot par mot, ils se partagent la durée de la ligne selon leur longueur. */
export function timedWords(line) {
  if (line.words.length) return line.words;
  const words = line.text.split(' '), length = Math.min(line.end - line.at, words.length * .55 + .6), sum = words.reduce((s, w) => s + w.length + 2, 0);
  let at = line.at;
  return words.map((text) => { const w = { at, text }; at += (text.length + 2) / sum * length; return w; });
}
/** Les numéros des mots en n lignes au plus, les plus égales possible. */
export function evenRows(widths, n, gap) {
  const fill = (max) => { const rows = []; let w = Infinity; widths.forEach((x, i) => { if (w + gap + x > max + .01) { rows.push([i]); w = x; } else { rows.at(-1).push(i); w += gap + x; } }); return rows; };
  const tries = widths.flatMap((_, i) => widths.slice(i).map((_, k) => widths.slice(i, i + k + 1).reduce((a, b) => a + gap + b))).sort((a, b) => a - b);
  return tries.map(fill).find((rows) => rows.length <= n) || [];
}

const assTime = (s) => { const c = Math.max(0, Math.round(s * 100)); return `${Math.floor(c / 360000)}:${String(Math.floor(c / 6000) % 60).padStart(2, '0')}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`; };
const assText = (t) => String(t).replace(/[{}\\]/g, '').replace(/\s+/g, ' ').trim();
const assColor = (hex) => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || ''); return m ? `&H${m[3]}${m[2]}${m[1]}&` : '&HFFFFFF&'; };
const shown = (t) => t.replace(/\([^)]*\)?/g, '').replace(/[.,;:]+$/, '').trim(); // ni ad-lib ni ponctuation à l'écran ; « ? » et « ! » restent

/** Les sous-titres (ASS) : la réplique (facultative), puis les paroles du passage, dans le style choisi. offset : où commence le passage dans la vidéo. */
export function buildAss({ passage, style, offset = 0, replica = null, hook = '' }) {
  const r = frameOf(style.frame), cy = r.y + r.h * ({ top: .24, bottom: .78 }[style.place] ?? .5), font = fontOf(style.font), events = [];
  const total = offset + passage.end - passage.start, t = (s) => s - passage.start + offset;
  const say = (from, to, tags, text) => { if (to - from > .02 && text) events.push(`Dialogue: 1,${assTime(from)},${assTime(Math.min(to, total))},P,,0,0,0,,{${tags}}${assText(text)}`); };
  const fs_ = (px, f) => `\\fn${f}\\fs${Math.round(px * FONTS[f].line)}`;
  // Un mot seul au milieu de l'image.
  const word = (w, from, to, f, color, size, extra) => { const text = style.caps || f === 'Anton' || f === 'Press Start 2P' ? shown(w).toUpperCase() : shown(w), max = W * .84, fit = Math.min(1, max / Math.max(1, textWidth(text, f, size))); say(from, to, `\\an5\\pos(540,${Math.round(cy)})${fs_(size * fit, f)}\\c${assColor(color)}${extra}`, text); };

  if (hook) events.push(`Dialogue: 0,${assTime(0)},${assTime(total)},P,,0,0,0,,{\\an5\\pos(540,${Math.round(r.y ? Math.max(70, r.y - 60) : H * .1)})${fs_(26, 'Hanken Grotesk')}\\b600\\c&HFFFFFF&}${assText(hook)}`);
  if (replica) {
    const words = replica.lines.flatMap((l) => timedWords(l).map((w, i, all) => ({ ...w, end: all[i + 1]?.at ?? Math.min(l.end, w.at + 1.2) })));
    for (const w of words) if (w.at < replica.len) word(w.text, w.at, Math.min(w.end, replica.len), fontOf(replica.font || 'Anton'), replica.color || '#ff2525', FONTS[fontOf(replica.font || 'Anton')].word * (replica.size || .8), '\\bord5\\3c&H00003A&\\shad0');
  }
  passage.lines.forEach((line, k) => {
    const words = timedWords(line), next = passage.lines[k + 1]?.at ?? passage.end, end = Math.min(next, line.end + 1.2);
    if (style.mode === 'word') words.forEach((w, i) => word(w.text, t(w.at), t(Math.min(words[i + 1]?.at ?? end, w.at + 1.5)), font, style.rhyme && i === words.length - 1 ? style.rhymeColor : style.color, FONTS[font].word * style.size, '\\bord4\\3c&H000000&\\3a&H50&\\shad0\\blur3'));
    else {
      // La phrase étirée : trois mots par ligne environ, écartés d'un bord à l'autre ; empilée, chaque mot arrive à son moment.
      const list = words.map((w) => ({ at: w.at, text: (style.caps ? shown(w.text).toUpperCase() : shown(w.text).toLowerCase()) })).filter((w) => w.text);
      if (!list.length) return;
      let size = 150 * style.size, rows, width;
      for (let pass = 0; pass < 4; pass++) {
        width = (w) => textWidth(w.text, font, size);
        rows = evenRows(list.map(width), Math.ceil(list.length / 3), size * .24);
        const widest = Math.max(...rows.map((row) => row.reduce((n, i) => n + width(list[i]) + size * .24, -size * .24))), tall = rows.length * size * 1.08;
        const fit = Math.min(1, SAFE_W / widest, (r.h * .9) / tall);
        if (fit > .995) break;
        size *= fit;
      }
      rows.forEach((row, j) => {
        const y = Math.round(cy + (j - (rows.length - 1) / 2) * size * 1.08), sum = row.reduce((n, i) => n + width(list[i]), 0), room = row.length > 1 ? (SAFE_W - sum) / (row.length - 1) : 0;
        let x = SAFE;
        row.forEach((i, m) => {
          const w = list[i], last = m === row.length - 1 && m > 0, wide = width(w);
          const spot = m === 0 ? `\\an4\\pos(${SAFE},${y})` : last ? `\\an6\\pos(${W - SAFE},${y})` : `\\an5\\pos(${Math.round(x + wide / 2)},${y})`;
          say(t(style.stack ? w.at : line.at), t(end), `${spot}${fs_(size, font)}\\fsp${(-size * .03).toFixed(1)}\\c${assColor(style.rhyme && i === list.length - 1 ? style.rhymeColor : style.color)}\\bord2\\3c&H000000&\\3a&H90&\\shad3\\4a&H50&\\blur1`, w.text);
          x += wide + room;
        });
      });
    }
  });
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n`
    + `Style: P,Archivo Narrow,60,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${events.join('\n')}\n`;
}

/** Les coupes (en secondes depuis le début du passage) : au début de chaque ligne chantée, et au milieu d'une ligne longue. pace : '1' serré, '4' lent. */
export function cutsOf(passage, pace = '2') {
  const len = passage.end - passage.start, marks = [0];
  const push = (x) => { if (x - marks.at(-1) >= (pace === '4' ? 2.2 : .75) && len - x >= .75) marks.push(x); };
  passage.lines.forEach((l, i) => {
    const from = Math.max(0, l.at - passage.start), to = (passage.lines[i + 1]?.at ?? passage.end) - passage.start;
    push(from);
    if (pace !== '4' && to - from > (pace === '1' ? 1.6 : 2.6)) { const words = timedWords(l), mid = words[Math.floor(words.length / 2)]; push(Math.max(from, (mid?.at ?? 0) - passage.start)); }
  });
  return marks.map((x, i) => ({ from: x, len: (marks[i + 1] ?? len) - x }));
}
const frac = (x) => x - Math.floor(x);
/** Une image qui se montre : ni presque noire, ni presque blanche (le texte blanc s'y perd), ni vide (logo, carton de fin). */
export const goodFrame = ({ y, e }) => y >= 34 && y <= 200 && e >= .5;
/** Les débuts possibles d'un plan de len secondes dans un clip : là où toutes les images relevées (scan) se montrent ; à défaut, le milieu. */
export function goodStarts(clip, len) {
  const last = Math.max(0, clip.duration - len - .15), out = [];
  for (let at = 0; at <= last; at += .25) {
    const seen = (clip.scan || []).filter((f) => f.at >= at - .3 && f.at <= at + len + .3);
    if (!clip.scan || (seen.length && seen.every(goodFrame))) out.push(at);
  }
  return out.length ? out : [last / 2];
}
/** La luminosité moyenne d'un clip entre from et to (0-255) ; null sans relevé. */
export function lightOf(clip, from, to) { const ys = (clip.scan || []).filter((f) => f.at >= from - 1 && f.at <= to + 1).map((f) => f.y); return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : null; }
/** Les images d'un clip, deux par seconde (les images clés d'un film long) : { at, y (luminosité 0-255), e (richesse 0-1) }. */
export async function scanClip(file, duration) {
  const { out } = await quiet('ffmpeg', ['-v', 'error', '-threads', '2', ...(duration > 90 ? ['-skip_frame', 'nokey'] : []), '-i', file, '-an', '-vf',
    (duration > 90 ? '' : 'fps=2,') + 'scale=160:-2,entropy,signalstats,metadata=print:file=-', '-fps_mode', 'passthrough', '-f', 'null', '-'], 5 * 60_000);
  return out.split(/^frame:/m).slice(1).map((b) => ({ at: Number(/pts_time:([\d.]+)/.exec(b)?.[1]), y: Number(/YAVG=([\d.]+)/.exec(b)?.[1]), e: Number(/normalized_entropy\.normal\.Y=([\d.]+)/.exec(b)?.[1]) }))
    .filter((f) => [f.at, f.y, f.e].every(Number.isFinite));
}
/** Les plans : { file, in, len } pour chaque coupe. un film : d'un seul tenant ; clips courts : on tourne entre eux (uses : ce qui a déjà été montré, voir extraits.js). */
export function shotsOf(cuts, clips, seed = 0, uses = new Map()) {
  if (clips.length === 1 && clips[0].zone != null) { let at = clips[0].zone; return cuts.map((c) => { const s = { clip: clips[0], in: at, len: c.len }; at += c.len; return s; }); }
  // Chaque coupe prend le moment le moins montré (dans les vidéos d'avant, puis dans celle-ci), jamais deux plans de suite du même clip.
  const here = new Map(), shown = (clip, from, to) => (uses.get(clip.id) || []).reduce((s, u) => s + (u.to > from && u.from < to ? 1 : 0), 0) + 6 * (here.get(clip) || []).reduce((s, u) => s + (u.to > from && u.from < to ? 1 : 0), 0);
  let last = null;
  return cuts.map((c, i) => {
    const options = clips.flatMap((clip, k) => {
      if (clip === last && clips.length > 1) return [];
      const starts = clip.image ? [0] : goodStarts(clip, c.len), step = Math.max(1, Math.floor(starts.length / 24));
      return starts.filter((_, j) => j % step === 0).map((from, j) => ({ clip, from, cost: shown(clip, from, from + c.len) + .4 * (here.get(clip) || []).length + frac((k + 1) * .618 + j * .37 + i * .29 + (seed % 97) * .13) * .3 }));
    });
    const best = options.reduce((a, b) => (b.cost < a.cost ? b : a));
    last = best.clip;
    if (!here.has(last)) here.set(last, []);
    here.get(last).push({ from: best.from, to: best.from + c.len });
    return { clip: last, in: best.from, len: c.len };
  });
}

/** Les arguments de ffmpeg, en haute qualité comme le bouton de CUT (1080 × 1920, 60 images par seconde, 50 Mb/s au plus). replica : { file, in, len, volume }, la réplique qui ouvre la vidéo ; blackStart : secondes de noir au début du passage ;
 *  transition : ce qui arrive sur le drop, après la réplique (cut, black, flash, shake). */
export function renderArgs({ shots, audio, passage, ass, output, style, replica = null, blackStart = 0, transition = 'cut' }) {
  const r = frameOf(style.frame), len = passage.end - passage.start, args = ['-y', '-hide_banner', '-loglevel', 'error', '-threads', '2'], filters = [], inputs = [];
  const add = (...a) => { args.push(...a); inputs.push(1); return inputs.length - 1; };
  const fit = `scale=${W}:${r.h}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${r.h},fps=${FPS},setsar=1,format=yuv420p`;
  const parts = [];
  if (replica) { const i = add('-ss', replica.in.toFixed(3), '-t', replica.len.toFixed(3), '-i', replica.file); filters.push(`[${i}:v]${fit},tpad=stop_mode=clone:stop_duration=1,trim=duration=${replica.len.toFixed(3)},setpts=PTS-STARTPTS[v0]`); parts.push('[v0]'); replica.index = i; }
  const big = Math.round(W * 1.08 / 2) * 2, fx = { flash: ',fade=t=in:st=0:d=0.18:color=white', shake: `,scale=${big}:-2:flags=lanczos,crop=${W}:${r.h}:x='(iw-ow)/2+26*sin(t*60)*exp(-5*t)':y='(ih-oh)/2+14*cos(t*47)*exp(-5*t)'` };
  shots.forEach((s, k) => {
    const i = s.clip.image ? add('-loop', '1', '-t', s.len.toFixed(3), '-i', s.clip.file) : add('-ss', s.in.toFixed(3), '-t', (s.len + .1).toFixed(3), '-i', s.clip.file), name = `[v${parts.length}]`;
    const move = s.clip.image ? `scale=${W * 1.3}:-2:flags=lanczos,zoompan=z='1+0.0006*on':d=${Math.ceil(s.len * FPS)}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${W}x${W}:fps=${FPS},` : '';
    const look = s.clip.dark ? 'eq=gamma=1.35:contrast=1.05' : s.clip.cold ? 'colorchannelmixer=rr=.70:gg=.78:bb=.88' : 'eq=brightness=-0.05:contrast=1.04';
    filters.push(`[${i}:v]${move}${fit},${look},tpad=stop_mode=clone:stop_duration=1,trim=duration=${s.len.toFixed(3)},setpts=PTS-STARTPTS${replica && !k && fx[transition] || ''}${name}`);
    parts.push(name);
  });
  const a = add('-ss', passage.start.toFixed(3), '-t', len.toFixed(3), '-i', audio), before = replica ? replica.len : 0, total = before + len;
  filters.push(`${parts.join('')}concat=n=${parts.length}:v=1:a=0,pad=${W}:${H}:0:${r.y}:black${blackStart ? `,drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill:enable='between(t,${before.toFixed(3)},${(before + blackStart).toFixed(3)})'` : ''},ass='${esc(ass)}':fontsdir='${esc(fontsDir)}'[v]`);
  filters.push(`[${a}:a]aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=0.012,afade=t=out:st=${Math.max(0, len - .35).toFixed(3)}:d=0.35,apad=whole_dur=${len.toFixed(3)}[song]`);
  if (replica) filters.push(`[${replica.index}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${replica.volume.toFixed(2)},alimiter=limit=0.95,afade=t=out:st=${Math.max(0, replica.len - .06).toFixed(3)}:d=0.06,apad=whole_dur=${replica.len.toFixed(3)}[film]`, '[film][song]concat=n=2:v=0:a=1[a]');
  else filters.push('[song]anull[a]');
  return [...args, '-filter_complex', filters.join(';'), '-map', '[v]', '-map', '[a]', '-t', total.toFixed(3), '-c:v', 'libx264', '-preset', 'medium', '-crf', '11', '-maxrate', '50M', '-bufsize', '100M', '-profile:v', 'high', '-threads', '3', '-r', String(FPS), '-pix_fmt', 'yuv420p',
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart', '-f', 'mp4', output];
}
const esc = (file) => file.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");

/** Un programme en priorité la plus basse ; rend { out, err }. */
export function quiet(program, args, timeout = 10 * 60_000) {
  const low = process.platform === 'linux';
  return new Promise((resolve, reject) => execFile(low ? 'nice' : program, low ? ['-n', '19', program, ...args] : args, { timeout, maxBuffer: 20e6 }, (error, out, err) =>
    (error ? reject(new Error(String(err || error.message).trim().split('\n').pop().slice(0, 200))) : resolve({ out, err }))));
}
export async function probe(file) {
  const { out } = await quiet('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', file], 60_000), d = JSON.parse(out);
  const v = (d.streams || []).find((s) => s.codec_type === 'video');
  return { duration: Number(d.format?.duration) || 0, width: v?.width || 0, height: v?.height || 0, audio: (d.streams || []).some((s) => s.codec_type === 'audio') };
}

/** Le contrôle d'une vidéo finie : [] si tout va bien, sinon ce qui cloche (la vidéo n'est alors pas gardée). */
export function verdict({ expected, info, meanVolume, black, texts, firstText }) {
  const out = [];
  if (!info.audio || meanVolume == null || meanVolume < -32) out.push('le son est trop faible ou absent');
  if (Math.abs(info.duration - expected) > .4) out.push('la durée ne correspond pas au passage');
  if (info.width !== W || info.height !== H) out.push('le format n’est pas 1080 × 1920');
  if (black > expected * .25) out.push('des images sont noires');
  if (texts < 4) out.push('presque pas de paroles à l’écran');
  if (firstText > 2.5) out.push('rien à lire dans les premières secondes');
  return out;
}
/** Contrôle la vidéo montée. black : les secondes noires de l'image (hors bandes), moins le noir voulu au début. */
export async function check(file, { expected, style, ass, blackStart = 0 }) {
  const r = frameOf(style.frame), info = await probe(file);
  const { err } = await quiet('ffmpeg', ['-hide_banner', '-nostats', '-threads', '2', '-i', file, '-vf', `crop=${W}:${r.h}:0:${r.y},fps=10,blackdetect=d=0.3:pix_th=0.06:pic_th=0.97`, '-af', 'volumedetect', '-f', 'null', '-'], 4 * 60_000);
  const black = [...err.matchAll(/black_duration:([\d.]+)/g)].reduce((s, m) => s + Number(m[1]), 0) - blackStart, mean = /mean_volume:\s*(-?[\d.]+)/.exec(err);
  const texts = [...ass.matchAll(/^Dialogue: 1,(\d+):(\d+):([\d.]+)/gm)].map((m) => Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]));
  return verdict({ expected, info, meanVolume: mean ? Number(mean[1]) : null, black, texts: texts.length, firstText: texts.length ? Math.min(...texts) : Infinity });
}

/** Le début d'une scène dans un film : la coupe la plus proche après `from` (dans les 20 s), sinon `from`. */
export async function sceneStart(file, from) {
  try {
    const { err } = await quiet('ffmpeg', ['-hide_banner', '-nostats', '-ss', from.toFixed(2), '-t', '20', '-i', file, '-an', '-vf', "scale=160:-2,select='gt(scene,0.35)',showinfo", '-f', 'null', '-'], 90_000);
    const m = /pts_time:([\d.]+)/.exec(err);
    return from + (m ? Number(m[1]) + .04 : 0);
  } catch { return from; }
}

/** Monte une vidéo dans le dossier work et rend { file, duration, problems }. */
export async function render({ work, name, passage, style, shots, audio, replica = null, hook = '', blackStart = 0, transition = 'cut' }) {
  const ass = path.join(work, name + '.ass'), file = path.join(work, name + '.mp4'), offset = replica ? replica.len : 0;
  const text = buildAss({ passage, style, offset, replica, hook });
  fs.writeFileSync(ass, text);
  try {
    await quiet('ffmpeg', renderArgs({ shots, audio, passage, ass, output: file, style, replica, blackStart, transition }), 25 * 60_000);
    const expected = offset + passage.end - passage.start;
    return { file, duration: expected, problems: await check(file, { expected, style, ass: text, blackStart }) };
  } catch (error) { fs.rmSync(file, { force: true }); throw error; }
  finally { fs.rmSync(ass, { force: true }); }
}
export const sameName = (a, b) => plain(a) === plain(b);
