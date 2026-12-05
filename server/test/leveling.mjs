// Leveling des voix d'ONIRIQUE SESSION (site/assets/session/leveling.js) sur une voix simulée.
import assert from 'node:assert/strict';
import { level, zip } from '../../site/assets/session/leveling.js';

const rate = 8000;
let seed = 3;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
const rms = (x, from, to) => { let s = 0; for (let i = from; i < to; i++) s += x[i] * x[i]; return 20 * Math.log10(Math.sqrt(s / (to - from))); };
// Une « voix » (bruit modulé à 200 Hz) : 2 s à -20 dBFS, 1 s de souffle à -60, 2 s à -28 (trop bas), 2 s à -12 (trop haut), 2 s à -20.
const parts = [[2, -20], [1, -60], [2, -28], [2, -12], [2, -20]];
const voice = new Float32Array(parts.reduce((n, [s]) => n + s * rate, 0));
let at = 0;
for (const [seconds, dB] of parts) {
  const amp = 10 ** (dB / 20) * Math.SQRT2;
  for (let i = 0; i < seconds * rate; i++, at++) voice[at] = amp * Math.sin(2 * Math.PI * 200 * at / rate) * (0.8 + 0.4 * rand());
}
const at$ = (s) => Math.round(s * rate);
const { channels: [out], target } = level([voice], rate);

assert.equal(out.length, voice.length, 'la durée ne change pas');
assert.ok(Math.abs(target - -20) < 3, `cible au niveau habituel de la voix (mesuré sans le grave) (${target})`);
// Au milieu de chaque phrase, toutes à moins de 2 dB les unes des autres.
const mids = [[0.5, 1.5], [3.5, 4.5], [5.5, 6.5], [7.5, 8.5]].map(([a, b]) => rms(out, at$(a), at$(b)));
assert.ok(Math.max(...mids) - Math.min(...mids) < 2, `phrases égalisées : ${mids.map((x) => x.toFixed(1))}`);
// Le souffle n'est jamais remonté.
assert.ok(rms(out, at$(2.3), at$(2.7)) <= rms(voice, at$(2.3), at$(2.7)) + 0.1, 'le souffle n\'est pas remonté');
// Bornes : une phrase à -50 ne monte pas de plus de 9 dB.
const quiet = new Float32Array(at$(4));
for (let i = 0; i < quiet.length; i++) quiet[i] = (i < at$(2) ? 0.1 : 0.0045) * Math.sin(2 * Math.PI * 200 * i / rate);
const q = level([quiet], rate).channels[0];
assert.ok(rms(q, at$(3), at$(3.8)) - rms(quiet, at$(3), at$(3.8)) <= 9.01, 'hausse bornée à 9 dB');
// Jamais de saturation.
assert.ok(out.every((x) => Math.abs(x) <= 0.99));
// Le stéréo garde son image : la même correction sur les deux voies.
const [l, r] = level([voice, voice.map((x) => x / 2)], rate).channels;
assert.ok(Math.abs(l[at$(4)] / 2 - r[at$(4)]) < 1e-6);
// Un souffle collé à un mot trop faible n'est pas remonté avec lui, et un mot garde sa forme (son crescendo de 6 dB).
const take = new Float32Array(at$(6.5));
for (let i = 0; i < take.length; i++) {
  const t = i / rate, tone = Math.sin(2 * Math.PI * 180 * t);
  take[i] = t < 1.5 ? 0.15 * tone // une phrase au niveau habituel
    : t < 2 ? 0 : t < 3 ? 0.15 * tone * 10 ** (-6 * (3 - t) / 20) // un mot qui monte de 6 dB, au niveau habituel à la fin
    : t < 3.5 ? 0 : t < 3.9 ? 0.006 * rand() // un souffle (bruit, sans hauteur)…
    : t < 4.7 ? 0.04 * tone // … collé à un mot trop faible
    : t < 5 ? 0 : 0.15 * tone;
}
const shaped = level([take], rate).channels[0];
assert.ok(rms(shaped, at$(3.55), at$(3.75)) <= rms(take, at$(3.55), at$(3.75)) + 0.5, 'le souffle collé au mot n\'est pas remonté');
assert.ok(rms(shaped, at$(4.2), at$(4.6)) - rms(take, at$(4.2), at$(4.6)) > 5, 'le mot faible est remonté');
const ramp = (x) => rms(x, at$(2.85), at$(2.95)) - rms(x, at$(2.1), at$(2.2));
assert.ok(Math.abs(ramp(shaped) - ramp(take)) < 1, `le crescendo est gardé (${ramp(take).toFixed(1)} → ${ramp(shaped).toFixed(1)} dB)`);
// Une piste muette revient telle quelle.
assert.deepEqual([...level([new Float32Array(800)], rate).channels[0]], [...new Float32Array(800)]);

// Le .zip : signature, nombre de fichiers, contenu à sa place.
const bytes = new Uint8Array(await zip([{ name: 'Lead.wav', bytes: new Uint8Array([1, 2, 3]) }, { name: 'Backs é.wav', bytes: new Uint8Array([4]) }]).arrayBuffer());
const v = new DataView(bytes.buffer);
assert.equal(v.getUint32(0, true), 0x04034b50);
assert.equal(v.getUint16(bytes.length - 12, true), 2);
assert.deepEqual([...bytes.subarray(30 + 8, 30 + 8 + 3)], [1, 2, 3]);
console.log('leveling : ok');
