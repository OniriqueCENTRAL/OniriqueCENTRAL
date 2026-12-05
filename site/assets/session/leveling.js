// Leveling des voix dans ONIRIQUE SESSION : le « clip gain » qu'un ingé fait à la main avant le compresseur, mot par
// mot et phrase par phrase. Ce qui est trop fort descend, ce qui est trop faible monte, vers le niveau habituel de la
// piste (sa médiane, pas sa phrase la plus forte). Les silences, souffles et bruits de pièce ne sont jamais remontés.
// Tout se calcule sur la piste entière (pas de retard : la correction anticipe), et la durée ne change pas d'un
// échantillon : la piste levelée se pose à la place de l'autre.

const HOP = 0.01;      // une mesure toutes les 10 ms
const WINDOW = 0.3;    // niveau mesuré sur 300 ms : l'échelle d'un mot, pas d'une onde (sinon on compresse)
const SMOOTH = 0.12;   // la correction glisse sur ~240 ms (deux moyennes de 120 ms)
const db = (x) => 20 * Math.log10(Math.max(x, 1e-9));

/**
 * channels : les voies (Float32Array) de la piste, rate : sa fréquence. Rend { channels, gains (dB toutes les 10 ms),
 * target, cut, boost } ; les voies rendues sont de nouveaux tableaux, de la même longueur.
 * down / up : la plus forte baisse et la plus forte hausse permises (dB).
 */
export function level(channels, rate, { down = 12, up = 9 } = {}) {
  const n = channels[0].length, hop = Math.max(1, Math.round(HOP * rate)), frames = Math.ceil(n / hop);
  // Le niveau se mesure sans le grave sous ~80 Hz : un pop ou un ronflement ne passe pas pour une phrase forte.
  const sq = new Float64Array(n + 1), a = 1 / (1 + 2 * Math.PI * 80 / rate);
  let y = 0, prev = 0;
  for (let i = 0; i < n; i++) {
    let x = 0;
    for (const c of channels) x += c[i];
    x /= channels.length;
    y = a * (y + x - prev);
    prev = x;
    sq[i + 1] = sq[i] + y * y;
  }
  const half = Math.round(WINDOW * rate / 2), levels = new Float64Array(frames), peaks = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    const mid = f * hop + (hop >> 1), from = Math.max(0, mid - half), to = Math.min(n, mid + half);
    levels[f] = db(Math.sqrt((sq[to] - sq[from]) / Math.max(1, to - from)));
    let p = 0;
    for (const c of channels) for (let i = f * hop, end = Math.min(n, i + hop); i < end; i++) p = Math.max(p, Math.abs(c[i]));
    peaks[f] = db(p);
  }
  // La voix : ce qui dépasse -55 dBFS et reste à moins de 35 dB des passages forts. Le reste est du silence ou du souffle.
  const sorted = [...levels].sort((x, z) => x - z), loud = sorted[Math.floor(frames * 0.95)] ?? -120;
  const floor = Math.max(-55, loud - 35), active = levels.map((l) => l > floor);
  const voiced = levels.filter((_, f) => active[f]).sort((x, z) => x - z);
  if (!voiced.length) return { channels: channels.map((c) => c.slice()), gains: new Float64Array(frames), target: null, cut: 0, boost: 0 };
  const target = voiced[voiced.length >> 1];

  // La correction voulue sur la voix, bornée, sans pousser un pic au-delà de -1 dBFS ; ailleurs, celle de la phrase
  // voisine, sans jamais monter.
  const gains = new Float64Array(frames).fill(NaN);
  for (let f = 0; f < frames; f++) if (active[f]) gains[f] = Math.min(Math.max(target - levels[f], -down), up, -1 - peaks[f]);
  let last = NaN;
  for (let f = 0; f < frames; f++) if (active[f]) last = gains[f]; else gains[f] = last;
  const first = gains.find((g) => !Number.isNaN(g));
  for (let f = 0; f < frames; f++) if (!active[f]) gains[f] = Math.min(0, Number.isNaN(gains[f]) ? first : gains[f]);
  // Le lissage fait monter la piste un peu avant la phrase : le souffle juste avant reste plafonné à 0 dB, avec un
  // dernier lissage de 30 ms pour que la reprise ne s'entende pas.
  const glide = average(average(gains, Math.round(SMOOTH / HOP)), Math.round(SMOOTH / HOP));
  const smoothed = average(glide.map((g, f) => (active[f] ? g : Math.min(0, g))), 3);

  // La correction appliquée échantillon par échantillon, d'une mesure à l'autre en ligne droite.
  const out = channels.map((c) => new Float32Array(n));
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const t = i / hop - 0.5, f = Math.max(0, Math.min(frames - 1, Math.floor(t))), g = Math.min(frames - 1, f + 1), w = Math.max(0, Math.min(1, t - f));
    const gain = 10 ** ((smoothed[f] * (1 - w) + smoothed[g] * w) / 20);
    for (let c = 0; c < channels.length; c++) peak = Math.max(peak, Math.abs((out[c][i] = channels[c][i] * gain)));
  }
  // Filet : un pic resté au-dessus de -0,1 dBFS fait baisser toute la piste d'autant, plutôt que saturer.
  if (peak > 0.989) for (const c of out) for (let i = 0; i < n; i++) c[i] *= 0.989 / peak;
  let cut = 0, boost = 0;
  for (let f = 0; f < frames; f++) if (active[f]) { cut = Math.min(cut, smoothed[f]); boost = Math.max(boost, smoothed[f]); }
  return { channels: out, gains: smoothed, target, cut, boost };
}

/** Moyenne glissante centrée sur radius mesures de chaque côté. */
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
