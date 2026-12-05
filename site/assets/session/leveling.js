// Leveling des voix dans ONIRIQUE SESSION : le « clip gain » qu'un ingé fait à la main avant le compresseur. La piste est
// découpée en mots et en bouts de phrase ; chacun reçoit un seul gain, ce qui garde sa forme (attaque, fin, appuis) au
// lieu de le compresser. Ce qui est trop fort descend, ce qui est trop faible monte, vers le niveau habituel de la
// piste. Les changements de gain se font dans les blancs entre les mots, là où ils ne s'entendent pas.
//
//  - Le niveau d'un mot se mesure sur ses voyelles (trames voisées, entre 100 Hz et 5 kHz) : un « s », un « t » ou un pop
//    ne le font pas paraître plus fort.
//  - Ce qui n'a pas de voix (souffle, bruit de pièce, sifflante seule) n'est jamais remonté.
//  - Un mot à moins de 0,5 dB du niveau visé n'est pas touché : la voix garde un peu de vie.
// Tout se calcule sur la piste entière, et la durée ne change pas d'un échantillon : la piste levelée se pose à la place.

const HOP = 0.01; // une trame toutes les 10 ms
// Un mot est coupé à son creux le plus profond si ce creux descend de 12 dB sous ses deux côtés (une syllabe à part) ou
// s'il dure plus d'une seconde ; jamais en morceaux de moins de 100 ms.
const MIN = 10, DIP = 12, MAX = 100;
const db = (x) => 10 * Math.log10(Math.max(x, 1e-20)); // d'une énergie

/**
 * channels : les voies (Float32Array) de la piste, rate : sa fréquence. Rend { channels, gains (dB par trame de 10 ms),
 * target, cut, boost, words } ; les voies rendues sont de nouveaux tableaux, de la même longueur.
 * down / up : la plus forte baisse et la plus forte hausse permises (dB) ; keep : l'écart laissé tel quel (dB).
 */
export function level(channels, rate, { down = 12, up = 9, keep = 0.5 } = {}) {
  const n = channels[0].length, hop = Math.max(1, Math.round(HOP * rate)), frames = Math.ceil(n / hop);
  const mono = new Float32Array(n);
  for (const c of channels) for (let i = 0; i < n; i++) mono[i] += c[i] / channels.length;

  // L'énergie de chaque trame dans la bande de la voix, et son pic (dBFS) sur toutes les voies.
  const band = bandpass(mono, rate), energy = new Float64Array(frames), peaks = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    let s = 0, p = 0;
    const from = f * hop, to = Math.min(n, from + hop);
    for (let i = from; i < to; i++) s += band[i] * band[i];
    for (const c of channels) for (let i = from; i < to; i++) p = Math.max(p, Math.abs(c[i]));
    energy[f] = db(s / Math.max(1, to - from));
    peaks[f] = db(p * p);
  }
  const voiced = voicing(mono, rate, hop, frames);

  // Ce qui dépasse le bruit de fond (de 12 dB) et reste à moins de 40 dB des passages forts.
  const sorted = [...energy].sort((a, b) => a - b);
  const floor = Math.max(-60, sorted[Math.floor(frames * 0.1)] + 12, sorted[Math.floor(frames * 0.95)] - 40);
  const active = energy.map((e) => e > floor);
  for (let f = 0; f < frames; f++) voiced[f] &= active[f];

  // Ce qui touche la voix : les trames voisées et les consonnes collées à elles, jusqu'à 60 ms avant (l'attaque) et
  // 150 ms après (une fin en « s », « ch », « t »). Plus loin, c'est un souffle ou un bruit, qui fait son propre passage
  // même s'il touche un mot : on respire avant une phrase, d'où si peu de marge avant.
  const near = new Uint8Array(frames);
  for (let f = 0, last = -1e9; f < frames; f++) { if (voiced[f]) last = f; if (f - last <= 15) near[f] = 1; }
  for (let f = frames - 1, next = 1e9; f >= 0; f--) { if (voiced[f]) next = f; if (next - f <= 6) near[f] = 1; }

  // Les mots : les passages actifs du même genre (voix ou souffle), réunis par-dessus un blanc de moins de 60 ms, puis
  // coupés en syllabes et en bouts de phrase (split).
  const words = [];
  for (let f = 0; f < frames;) {
    if (!active[f]) { f++; continue; }
    let end = f + 1;
    for (let g = end; g < frames && g - end < 6 && (!active[g] || near[g] === near[f]); g++) if (active[g]) end = g + 1;
    if (near[f]) split(f, end); else words.push({ from: f, to: end });
    f = end;
  }
  function split(from, to) {
    const sm = (k) => { let s = 0; for (let j = Math.max(0, k - 2); j <= Math.min(frames - 1, k + 2); j++) s += 10 ** (energy[j] / 10); return db(s / 5); };
    if (to - from < 2 * MIN) { words.push({ from, to }); return; }
    let cut = from + MIN;
    for (let k = from + MIN; k < to - MIN; k++) if (sm(k) < sm(cut)) cut = k;
    let left = -Infinity, right = -Infinity;
    for (let k = from; k < cut; k++) left = Math.max(left, sm(k));
    for (let k = cut + 1; k < to; k++) right = Math.max(right, sm(k));
    if (Math.min(left, right) - sm(cut) < DIP && to - from <= MAX) { words.push({ from, to }); return; }
    split(from, cut);
    split(cut, to);
  }

  // Le niveau de chaque mot (sur ses voyelles), puis le niveau visé : la médiane des mots voisés, pondérée par leur durée.
  for (const w of words) {
    let s = 0, count = 0, all = 0, peak = -Infinity;
    for (let f = w.from; f < w.to; f++) {
      all += 10 ** (energy[f] / 10);
      if (voiced[f]) { s += 10 ** (energy[f] / 10); count++; }
      peak = Math.max(peak, peaks[f]);
    }
    w.voice = count >= 5 && count >= (w.to - w.from) * 0.25; // au moins 50 ms de voix : sinon souffle ou bruit
    w.loud = db(count ? s / count : all / (w.to - w.from));
    w.peak = peak;
  }
  const spoken = words.filter((w) => w.voice).sort((a, b) => a.loud - b.loud);
  const gains = new Float64Array(frames);
  if (!spoken.length) return { channels: channels.map((c) => c.slice()), gains, target: null, cut: 0, boost: 0, words: 0 };
  const total = spoken.reduce((s, w) => s + w.to - w.from, 0);
  let target = spoken[0].loud;
  for (let acc = 0, i = 0; i < spoken.length && acc < total / 2; i++) { acc += spoken[i].to - spoken[i].from; target = spoken[i].loud; }

  // Le gain de chaque mot : vers la cible, moins l'écart gardé, borné, sans pousser un pic au-delà de -1 dBFS.
  for (const w of words) {
    if (!w.voice) continue;
    const off = target - w.loud;
    w.gain = Math.min(Math.max(Math.sign(off) * Math.max(0, Math.abs(off) - keep), -down), up, -1 - w.peak);
  }
  // Sans voix : le gain le plus bas de ses voisins voisés, jamais au-dessus de 0 dB.
  const side = (i, step) => { for (let j = i + step; j >= 0 && j < words.length; j += step) if (words[j].voice) return words[j].gain; return 0; };
  words.forEach((w, i) => { if (!w.voice) w.gain = Math.min(0, side(i, -1), side(i, 1)); });

  // Gain par trame : chaque mot élargi de 30 ms de part et d'autre (le blanc où se fait le passage), les blancs au plus
  // bas des deux mots qui les bordent et jamais au-dessus de 0 dB, puis un fondu de 60 ms centré dans ce blanc.
  const PAD = 3;
  gains.fill(NaN);
  for (const w of words) for (let f = w.from; f < w.to; f++) gains[f] = w.gain;
  for (const w of words) {
    for (let f = w.from - 1; f >= Math.max(0, w.from - PAD) && Number.isNaN(gains[f]); f--) gains[f] = w.gain;
    for (let f = w.to; f < Math.min(frames, w.to + PAD) && Number.isNaN(gains[f]); f++) gains[f] = w.gain;
  }
  for (let f = 0; f < frames;) {
    if (!Number.isNaN(gains[f])) { f++; continue; }
    let g = f;
    while (g < frames && Number.isNaN(gains[g])) g++;
    const fill = Math.min(0, f > 0 ? gains[f - 1] : 0, g < frames ? gains[g] : 0);
    for (let k = f; k < g; k++) gains[k] = fill;
    f = g;
  }
  const smoothed = average(gains, PAD);

  // La correction appliquée échantillon par échantillon, d'une trame à l'autre en ligne droite.
  const out = channels.map(() => new Float32Array(n));
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const t = i / hop - 0.5, f = Math.max(0, Math.min(frames - 1, Math.floor(t))), g = Math.min(frames - 1, f + 1), w = Math.max(0, Math.min(1, t - f));
    const gain = 10 ** ((smoothed[f] * (1 - w) + smoothed[g] * w) / 20);
    for (let c = 0; c < channels.length; c++) peak = Math.max(peak, Math.abs((out[c][i] = channels[c][i] * gain)));
  }
  // Filet : un pic resté au-dessus de -0,1 dBFS fait baisser toute la piste d'autant, plutôt que saturer.
  if (peak > 0.989) for (const c of out) for (let i = 0; i < n; i++) c[i] *= 0.989 / peak;
  let cut = 0, boost = 0;
  for (const w of words) if (w.voice) { cut = Math.min(cut, w.gain); boost = Math.max(boost, w.gain); }
  return { channels: out, gains: smoothed, target, cut, boost, words: spoken.length };
}

/** La bande de la voix, 100 Hz – 5 kHz (deux filtres du second ordre de Butterworth). */
function bandpass(x, rate) {
  const biquad = (input, type, f0) => {
    const w = 2 * Math.PI * Math.min(f0, rate * 0.45) / rate, alpha = Math.sin(w) / Math.SQRT2, cos = Math.cos(w), a0 = 1 + alpha;
    const b = type === "hp" ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2] : [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
    const [b0, b1, b2] = b.map((v) => v / a0), a1 = -2 * cos / a0, a2 = (1 - alpha) / a0;
    const y = new Float32Array(input.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < input.length; i++) {
      const v = b0 * input[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = input[i]; y2 = y1; y1 = v; y[i] = v;
    }
    return y;
  };
  return biquad(biquad(x, "hp", 100), "lp", 5000);
}

/**
 * Les trames où la voix chante ou parle (une hauteur entre 75 et 450 Hz) : autocorrélation normalisée sur 40 ms, sur le
 * son ramené vers 8 kHz. 1 : voisée, 0 : souffle, bruit, sifflante ou silence.
 */
function voicing(x, rate, hop, frames) {
  const D = Math.max(1, Math.round(rate / 8000)), dr = rate / D, d = new Float32Array(Math.floor(x.length / D));
  const k = 1 - Math.exp(-2 * Math.PI * 1500 / rate); // un passe-bas avant d'enlever des échantillons
  let lp = 0;
  for (let i = 0, j = 0; j < d.length; j++) { let s = 0; for (let m = 0; m < D; m++, i++) { lp += k * (x[i] - lp); s += lp; } d[j] = s / D; }
  const W = Math.round(0.04 * dr), lo = Math.round(dr / 450), hi = Math.round(dr / 75), out = new Uint8Array(frames);
  for (let f = 0; f < frames; f++) {
    const c = Math.round((f + 0.5) * hop / D) - (W >> 1);
    if (c < 0 || c + W + hi > d.length) continue;
    let e0 = 0, e1 = 0;
    for (let i = 0; i < W; i++) { e0 += d[c + i] * d[c + i]; e1 += d[c + i + lo - 1] ** 2; }
    if (e0 < 1e-12) continue;
    for (let L = lo; L <= hi; L++) {
      e1 += d[c + W + L - 1] ** 2 - d[c + L - 1] ** 2; // l'énergie de la fenêtre décalée, mise à jour en glissant
      let r = 0;
      for (let i = 0; i < W; i++) r += d[c + i] * d[c + i + L];
      if (r > 0.6 * Math.sqrt(e0 * e1)) { out[f] = 1; break; }
    }
  }
  return out;
}

/** Moyenne glissante centrée sur radius trames de chaque côté. */
function average(values, radius) {
  const sum = new Float64Array(values.length + 1);
  for (let i = 0; i < values.length; i++) sum[i + 1] = sum[i] + values[i];
  return values.map((_, i) => {
    const from = Math.max(0, i - radius), to = Math.min(values.length, i + radius + 1);
    return (sum[to] - sum[from]) / (to - from);
  });
}

/** Un .zip sans compression (un WAV ne se compresse presque pas) : [{ name, bytes: Uint8Array }] → Blob. */
export function zip(files) {
  const table = Array.from({ length: 256 }, (_, k) => { let c = k; for (let j = 0; j < 8; j++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = ~0; for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const parts = [], central = [];
  let offset = 0;
  for (const { name, bytes } of files) {
    const path = new TextEncoder().encode(name), sum = crc(bytes);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x800, true); // noms en UTF-8
    local.setUint32(14, sum, true); local.setUint32(18, bytes.length, true); local.setUint32(22, bytes.length, true); local.setUint16(26, path.length, true);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true); entry.setUint16(4, 20, true); entry.setUint16(6, 20, true); entry.setUint16(8, 0x800, true);
    entry.setUint32(16, sum, true); entry.setUint32(20, bytes.length, true); entry.setUint32(24, bytes.length, true); entry.setUint16(28, path.length, true);
    entry.setUint32(42, offset, true);
    parts.push(local.buffer, path, bytes);
    central.push(entry.buffer, path);
    offset += 30 + path.length + bytes.length;
  }
  const size = central.reduce((s, p) => s + p.byteLength, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: "application/zip" });
}
