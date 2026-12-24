// Monde « Orage » : tes pochettes dressées dans une mer de nuages en noir et blanc. La seule couleur vient de tes sons.
// Dans le ciel, une éclipse : le disque du projet regardé. Ses bandes claires sont ses passages forts, du bord vers le centre,
// et ce qui a déjà été joué prend la couleur de la pochette.
import { add, mul, mix, mix3, clamp, smooth, ease, basis, camera, hit, norm, program, FULL, fullscreen, box, stage, target, covers, noise3d } from "./gl.js?v=1";

const S = .7, LIGHTS = 9, RINGS = 4, SEEN = 16, WHITE = [.86, .9, 1];

const SOLID = `
layout(location = 0) in vec3 aPos; layout(location = 1) in vec3 aNor; layout(location = 2) in vec2 aUv;
uniform mat4 uVP; uniform vec3 uC, uX, uY, uN, uHalf; out vec3 vW, vNor; out vec2 vUv; flat out float vFront;
void main() {
  vW = uC + uX * aPos.x * uHalf.x + uY * aPos.y * uHalf.y + uN * aPos.z * uHalf.z;
  vNor = uX * aNor.x + uY * aNor.y + uN * aNor.z; vUv = aUv; vFront = aNor.z;
  gl_Position = uVP * vec4(vW, 1.);
}`;

// Le ciel, le même pour le fond et pour la brume des nuages lointains : sombre en haut, clair autour de l'éclipse.
const SKY = `
uniform vec3 uEye, uFx, uFy, uF; uniform vec4 uMoon; uniform float uCorona, uFlash, uTime, uBass, uRest;
float hash(vec3 v) { uvec3 x = uvec3(ivec3(v) + 4096); for (int i = 0; i < 3; i++) x = ((x >> 8u) ^ x.yzx) * 1103515245u; return float(x.x) / 4294967295.; }
float ring(float a) { return .5 + .5 * sin(a * 3. + uTime * .13) * sin(a * 7. - uTime * .09) + .35 * sin(a * 17. + uTime * .21); }
vec3 fog(vec3 rd) { vec3 d = normalize(rd), m = normalize(uMoon.xyz - uEye); float c = max(dot(d, m), 0.); return vec3(.03 + .06 * exp(-max(d.y + .03, 0.) * 7.) + uCorona * (.2 * pow(c, 14.) + .16 * pow(c, 60.)) + uFlash * .1) * vec3(.95, .98, 1.04); }
vec3 sky(vec3 rd) {
  vec3 d = normalize(rd), m = normalize(uMoon.xyz - uEye);
  float far = length(uMoon.xyz - uEye), rim = uMoon.w / far;
  vec3 off = d / max(dot(d, m), .05) - m; float r = length(off), out_ = max(r - rim, 0.);
  float a = atan(off.y, dot(off, normalize(cross(m, vec3(0., 1., 0.)))));
  float low = exp(-max(d.y + .03, 0.) * 7.);
  float v = .014 + .085 * low;
  float reach = 1. + uBass * .5;
  float halo = exp(-out_ * 34. / reach) * (.55 + .3 * ring(a)) + exp(-out_ * 9.) * .24 + exp(-out_ * 3.2) * .1;
  // Le disque a quitté le ciel : il n'y reste qu'une lueur derrière les nuages.
  v += mix(halo * uCorona, exp(-r * 3.4) * .1, uRest) + uFlash * low * .22;
  return vec3(v) * vec3(.95, .98, 1.04);
}`;

const COVER = `
in vec3 vW, vNor; in vec2 vUv; flat in float vFront; out vec4 o;
uniform sampler2DArray uCovers; uniform sampler2D uBig; uniform float uLayer, uHasBig, uShown, uMist, uHot; ${SKY}
void main() {
  vec3 N = normalize(vNor), V = normalize(uEye - vW), key = normalize(vec3(-.55, .8, .6)); float d = distance(uEye, vW);
  vec3 c = vec3(.055) + .16 * max(dot(N, normalize(uMoon.xyz - vW)), 0.) + .05 * max(N.y, 0.);
  if (vFront > .5) {
    vec3 img = uHasBig > .5 ? texture(uBig, vUv).rgb : uLayer >= 0. ? texture(uCovers, vec3(vUv, uLayer)).rgb : vec3(.07);
    c = mix(vec3(.05), img, uShown);
    vec2 e = min(vUv, 1. - vUv); float edge = 1. - smoothstep(0., .006, min(e.x, e.y));
    float gloss = pow(max(dot(N, normalize(key + V)), 0.), 38.) * .16 + pow(max(dot(reflect(-V, N), normalize(vec3(-.4, .55, .75))), 0.), 6.) * .05;
    c = c * (1. - .1 * (1. - vUv.y)) + gloss * uShown + edge * .1;
  }
  c += uFlash * .05;
  c = mix(c, fog(vW - uEye), clamp(1. - exp(-max(d - 5., 0.) * uMist), 0., .93));
  o = vec4(c, 1.);
}`;

// Le disque : sillons, reflets en éventail comme sur un vrai vinyle, bandes d'après le volume, étiquette à l'image du projet.
const DISC = `
in vec3 vW, vNor; in vec2 vUv; flat in float vFront; out vec4 o;
uniform sampler2D uBands, uBig; uniform sampler2DArray uCovers; uniform float uLayer, uHasBig, uTurn, uPlayed, uFan, uShown, uClose; uniform vec3 uTint; ${SKY}
void main() {
  if (vFront < .5) discard;
  vec2 p = vUv * 2. - 1.; float r = length(p), a = atan(p.y, p.x), px = max(fwidth(r), 1e-5), alpha = clamp((1. - r) / px + .5, 0., 1.);
  if (alpha < .01) discard;
  float t = (.965 - r) / (.965 - .37); vec2 b = t > 0. && t < 1. ? texture(uBands, vec2(t, .5)).rg : vec2(0.);
  float n = mix(95., 170., uClose), line = mix(.5, abs(fract(r * n) - .5) * 2., clamp(1.3 - px * n * 1.7, 0., 1.));
  float dust = sin(a * 2. + uTurn * 2. + r * 9.) * .5 + sin(a * 5. + uTurn * 5.) * .3;
  float fan = pow(abs(cos(a - uFan + dust * .035)), 26.) + .55 * pow(abs(cos(a - uFan - 1.12 + dust * .05)), 60.);
  float lum = .022 + b.r * b.r * .075 + fan * (.12 + .5 * b.r) * (.35 + .65 * line) * mix(.75, 1., b.g);
  float gap = (1. - b.g) * step(0., t) * step(t, 1.); lum = mix(lum, .012 + fan * .5, gap);
  vec3 c = vec3(lum);
  float done = smoothstep(-px, px, uPlayed - t) * step(0., t) * step(.0001, uPlayed);
  c = mix(c, uTint * (lum * 2.6 + .05 + b.r * .12), done * .92);
  float needle = exp(-pow((t - uPlayed) / (px * 1.6 + .0016), 2.)) * step(.0001, uPlayed); c += needle * vec3(.9);
  if (r < .37) {
    vec2 q = mat2(cos(uTurn), -sin(uTurn), sin(uTurn), cos(uTurn)) * p / .35 * .5 + .5;
    vec3 img = uHasBig > .5 ? texture(uBig, q).rgb : uLayer >= 0. ? texture(uCovers, vec3(q, uLayer)).rgb : vec3(.12);
    c = mix(c, mix(vec3(.12), img, uShown) * (.86 + .3 * fan), smoothstep(px, -px, r - .345));
    c = mix(c, vec3(.004), smoothstep(px, -px, r - .022));
  }
  c += (1. - smoothstep(0., .012, 1. - r)) * .22 * (.4 + .6 * uCorona);
  o = vec4(c, 1.) * alpha;
}`;

// Les lettres : le titre dressé dans la mer, en vraies plaques empilées pour lui donner de l'épaisseur.
const WORD = `
in vec3 vW, vNor; in vec2 vUv; flat in float vFront; out vec4 o;
uniform sampler2D uText; uniform float uDeep, uMist, uUp; ${SKY}
void main() {
  if (vFront < .5) discard;
  float s = texture(uText, vUv).r, a = clamp((s - .5) / max(fwidth(s), .02) + .5, 0., 1.) * smoothstep(0., .25, uUp);
  if (a < .02) discard;
  float lum = uDeep >= 1. ? mix(.72, 1., smoothstep(0., .6, vUv.y)) : mix(.03, .2, uDeep) * (.5 + .5 * vUv.y);
  if (uDeep < 1.) a = step(.5, s) * smoothstep(0., .25, uUp);
  vec3 c = vec3(lum) * vec3(.97, .985, 1.);
  c = mix(c, fog(vW - uEye), clamp(1. - exp(-distance(uEye, vW) * uMist), 0., .9)) + uFlash * .12;
  o = vec4(c, 1.) * a;
}`;

const DEPTH = `uniform sampler2D uDepth; uniform vec2 uNF; float far(vec2 uv) { float z = texture(uDepth, uv).r; return z >= 1. ? 1e4 : 2. * uNF.x * uNF.y / (uNF.y + uNF.x - (z * 2. - 1.) * (uNF.y - uNF.x)); }`;

const CLOUDS = `
in vec2 vUv; out vec4 o; uniform sampler3D uNoise; uniform float uFrame, uSea, uRough; uniform vec4 uLight[${LIGHTS}], uRing[${RINGS}]; uniform vec3 uTint[${LIGHTS}]; ${SKY} ${DEPTH}
const float TOP = 1.15, LOW = -1.5;
float swell(vec2 q) { float h = 0.; for (int i = 0; i < ${RINGS}; i++) { float r = length(q - uRing[i].xy) - uRing[i].z; h += uRing[i].w * exp(-r * r * 7.); } return h; }
float shape(vec3 p) {
  vec3 w = vec3(uTime * .009, 0., uTime * .014);
  float bank = .62 * smoothstep(-3.5, -12., p.z);
  return textureLod(uNoise, p * vec3(.066, .085, .066) + w, 0.).r * 1.9 + textureLod(uNoise, p * .2 + w * 1.6, 0.).r * .8 - 1.17 - (p.y - uSea - bank) * 1.3 + swell(p.xz);
}
float body(vec3 p, float t) {
  float d = shape(p); if (d < -.32) return d;
  vec3 w = vec3(-uTime * .016, uTime * .01, uTime * .008);
  float soft = 1. - smoothstep(9., 26., t);
  return d + (textureLod(uNoise, p * .5 + w, t * .045).g - .5) * .62 * (.45 + .55 * soft) + (textureLod(uNoise, p * 1.35 - w, t * .09).b - .5) * .34 * uRough * soft;
}
void main() {
  vec2 n = vUv * 2. - 1.; vec3 rd = uF + uFx * n.x + uFy * n.y; float end = min(far(vUv), 60.), t = .25; vec3 sum = vec3(0.); float T = 1.;
  float a = (TOP + uSea - uEye.y) / rd.y, b = (LOW + uSea - uEye.y) / rd.y;
  if (uEye.y > TOP + uSea) { if (rd.y >= -.002) { o = vec4(0., 0., 0., 1.); return; } t = a; end = min(end, b); } else end = min(end, rd.y > 0. ? a : b);
  float grain = hash(vec3(gl_FragCoord.xy, mod(uFrame, 256.)));
  vec3 toMoon = uMoon.xyz - uEye, md = normalize(toMoon), vd = normalize(rd); float len = length(rd), mu = max(dot(vd, md), 0.);
  float phase = .62 + 1.5 * pow(mu, 8.) + 1.6 * pow(mu, 50.);
  vec3 haze = fog(rd); float step_ = max(.07, t * .034); t += step_ * grain;
  for (int i = 0; i < 72; i++) {
    if (t > end || T < .025) break;
    vec3 p = uEye + rd * t; float d = body(p, t); step_ = max(.07, t * .034);
    if (d > 0.) {
      vec3 L = normalize(uMoon.xyz + vec3(0., 6., 0.) - p);
      float lit = exp(-max(body(p + L * .26, 99.), 0.) * 2.6 - max(shape(p + L * .85), 0.) * 3.2), up = clamp((d - shape(p + vec3(0., .4, 0.))) * 1.1, 0., 1.);
      float core = 1. - .5 * clamp(d * 1.3, 0., 1.);
      vec3 c = vec3(.01 + .085 * up * core + lit * phase * (.08 + .5 * uCorona)) * vec3(.95, .98, 1.04);
      for (int k = 0; k < ${LIGHTS}; k++) { vec3 q = uLight[k].xyz - p; c += uTint[k] * uLight[k].w * (.35 + .65 * core) / (.2 + dot(q, q) * 1.5); }
      c = mix(c, haze, 1. - exp(-t * .026));
      float al = 1. - exp(-d * step_ * len * 13.); sum += T * al * c; T *= 1. - al;
    }
    t += step_ * (d < -.2 ? 1. - d * 1.6 : 1.);
  }
  o = vec4(sum, T);
}`;

const RESOLVE = `
in vec2 vUv; out vec4 o; uniform sampler2D uNow, uPast; uniform mat4 uPastVP; uniform vec3 uEye, uFx, uFy, uF; uniform float uKeep, uSea;
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy), m = textureSize(uNow, 0) - 1; vec4 c = texelFetch(uNow, q, 0), lo = c, hi = c;
  for (int i = 0; i < 9; i++) { vec4 s = texelFetch(uNow, clamp(q + ivec2(i % 3 - 1, i / 3 - 1), ivec2(0), m), 0); lo = min(lo, s); hi = max(hi, s); }
  vec2 n = vUv * 2. - 1.; vec3 rd = uF + uFx * n.x + uFy * n.y; float t = rd.y < -.01 ? min((uSea - uEye.y) / rd.y, 50.) : 50.;
  vec4 w = uPastVP * vec4(uEye + rd * t, 1.); vec2 uv = w.xy / w.w * .5 + .5;
  o = uv == clamp(uv, 0., 1.) ? mix(c, clamp(texture(uPast, uv), lo, hi), uKeep) : c;
}`;

const FINAL = `
in vec2 vUv; out vec4 o; uniform sampler2D uScene, uClouds; uniform vec2 uLow; uniform float uFrame, uDark, uVeil; ${SKY} ${DEPTH}
void main() {
  vec2 n = vUv * 2. - 1.; vec4 s = texture(uScene, vUv); vec3 c = s.rgb + sky(uF + uFx * n.x + uFy * n.y) * (1. - s.a);
  vec2 g = vUv * uLow - .5, b = floor(g), f = g - b; float z = min(far(vUv), 200.), w = 0.; vec4 k = vec4(0.);
  for (int i = 0; i < 4; i++) {
    vec2 e = vec2(i & 1, i >> 1), q = clamp(b + e, vec2(0.), uLow - 1.); float m = mix(1. - f.x, f.x, e.x) * mix(1. - f.y, f.y, e.y) / (.015 + abs(z - min(far((q + .5) / uLow), 200.)) / z);
    k += texelFetch(uClouds, ivec2(q), 0) * m; w += m;
  }
  k /= max(w, 1e-6); c = c * k.a + k.rgb;
  c *= 1. - uDark * smoothstep(.54, -.02, vUv.y) - (1. - uRest) * .3 * smoothstep(.5, .1, vUv.x) * smoothstep(.42, .3, vUv.y) * smoothstep(.06, .2, vUv.y);
  c *= 1. - uRest * .5 * smoothstep(.24, .46, vUv.x) * smoothstep(1.05, .7, vUv.y);
  c = mix(c, vec3(.043, .046, .055), uVeil);
  c *= 1. - .22 * dot(n * .72, n * .72);
  float g1 = hash(vec3(gl_FragCoord.xy, mod(uFrame, 256.))) - .5;
  float top = max(c.r, max(c.g, c.b)); if (top > .8) c *= (1. - .2 * exp((.8 - top) * 5.)) / top; // une lumière trop forte s'adoucit sans changer de couleur
  c = mix(c, c * c * (3. - 2. * c), .35);
  o = vec4(c + g1 * (.012 + .02 * c.g), 1.);
}`;

/** arrivee : appelé quand une pochette vient de se charger, pour la montrer même si le décor était au repos. */
export function create(gl, arrivee) {
  const use = { cover: program(gl, SOLID, COVER), disc: program(gl, SOLID, DISC), word: program(gl, SOLID, WORD), clouds: program(gl, FULL, CLOUDS), resolve: program(gl, FULL, RESOLVE), final: program(gl, FULL, FINAL) };
  const cube = box(gl), scene = stage(gl), now_ = target(gl, scene.half), past = [target(gl, scene.half), target(gl, scene.half)], art = covers(gl, arrivee), noise = noise3d(gl);
  const bands = gl.createTexture(), words = [word(gl), word(gl)];
  let items = [], next = null, rise = 0, at = 0, speed = 0, open = 0, frame = 0, front = 0, disc = null, pastVP = null, cam = null, quality = .5, slow = 0, seen = [], turn = 0, wide = 1;
  let rings = Array.from({ length: RINGS }, () => ({ x: 0, z: 0, r: 9, a: 0 })), flash = { a: 0, x: 0, z: -9, tint: WHITE }, idle = 6, lastBeat = 0, sun = null;

  /** Où se tient une pochette, selon son rang par rapport à celle qu'on regarde : les suivantes s'enfoncent vers l'horizon. */
  const place = (k, i, t) => {
    const d = Math.max(k, 0), b = Math.min(k, 0), sway = Math.sin(t * .5 + i * 2.1) * .018;
    const x = mix(.02 + 1.05 * d - .02 * d * d + b * 1.5, -1.12 + 1.62 * d - .03 * d * d + b * 2.05, wide);
    return { c: [x, S - .36 + sway - .02 * d, -1.6 * d - .06 * d * d - b * .75], yaw: -.38 * smooth(0, 1.2, k) + .55 * smooth(0, 1, -k), roll: Math.sin(i * 12.9898) * .035 * smooth(0, 1, k) + sway * .25 };
  };
  const ringAt = (x, z, a) => { const r = rings.reduce((o, r) => (r.a < o.a ? r : o)); Object.assign(r, { x, z, r: 0, a }); };

  return {
    set(list) { if (!items.length) { items = list; rise = 0; } else next = list; },
    refresh(list) { if (next) next = list; else items = list; },
    get at() { return at; },
    jump(i) { at = i; speed = 0; },
    /** Le profil du disque : le volume de chaque titre, bout à bout, avec un blanc entre deux. */
    disc(d) {
      if (disc?.key === d?.key) { if (disc && d) disc.item = d.item; return; }
      disc = d;
      const px = new Uint8Array(1024 * 2);
      if (d) for (let i = 0; i < 1024; i++) {
        const t = i / 1024 * d.total, s = d.sides.find((s) => t >= s.from && t < s.to);
        if (!s) continue;
        const p = s.peaks, u = (t - s.from) / (s.to - s.from);
        px[i * 2] = p?.length ? clamp(p[Math.min(p.length - 1, Math.floor(u * p.length))] / (s.max || 1)) * 255 : 90; px[i * 2 + 1] = 255;
      }
      gl.bindTexture(gl.TEXTURE_2D, bands);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, 1024, 1, 0, gl.RG, gl.UNSIGNED_BYTE, px);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    },
    /** Ce qu'il y a sous le doigt : une pochette (son rang) ou un moment du disque (0 à 1). */
    pick(nx, ny) {
      if (!cam) return null;
      const dir = cam.ray(nx, ny);
      const on = seen.map((o) => ({ o, h: hit(cam, dir, o) })).filter((x) => x.h).sort((a, b) => a.h.t - b.h.t)[0];
      const d = sun && hit(cam, dir, sun), r = d ? Math.hypot(d.u, d.v) : 9, t = (.965 - r) / (.965 - .37);
      if (on && (!d || on.h.t < d.t || t < 0)) return { index: on.o.i };
      return t >= 0 && t <= 1 ? { disc: t } : r < .37 ? { label: true } : null;
    },
    frame(dt, time, s) {
      const { w, h, focus, slot, mouse, audio, still } = s, aspect = w / h;
      if (s.plein && dt > .021 && dt < .1) { if (++slow > 45 && quality > .26) { quality *= .85; slow = 0; } } else slow = Math.max(0, slow - .5);
      wide = smooth(.75, 1.25, aspect);
      const W = canvasSize(gl, w, h, s.dpr), LW = Math.round(W[0] * quality), LH = Math.round(W[1] * quality);
      // La liste change (un dossier ouvert, une recherche) : l'ancienne coule, la nouvelle se lève.
      if (next) { rise -= dt * 3.2; if (rise <= 0) { items = next; next = null; rise = 0; at = focus; } } else rise = Math.min(1 + SEEN * .07, rise + dt * (still ? 99 : .95));
      const was = at; at = still ? focus : ease(at, focus, 5.2, dt); speed = ease(speed, (at - was) / Math.max(dt, .001), 8, dt);
      open = still ? +!!slot : ease(open, slot ? 1 : 0, slot ? 4.6 : 5.6, dt); if (Math.abs(open - +!!slot) < .0006) open = +!!slot;
      const o = open * open * (3 - 2 * open), beat = audio.beat && time - lastBeat > .24;
      const playing = items.findIndex((x) => x.id === audio.id), here = items[Math.round(at)];

      // La caméra : au-dessus de la mer, elle penche avec la vitesse et suit un peu la souris.
      const sc = s.scene * s.scene * (3 - 2 * s.scene), drift = still ? 0 : sc, down = Math.max(sc, Math.min(1, s.veil / .9)); // ailleurs que dans le nuage, tout coule sous la mer
      const dist = mix(8.4, 5.3, wide), eye = [mouse[0] * .16 + Math.sin(time * .21) * .03 + Math.sin(time * .07) * .6 * drift, 1.34 + mouse[1] * .09 + Math.sin(time * .17) * .02 + o * .34 - sc * .34, dist];
      const pitch = mix(mix(-.118, -.152, wide), .062, sc) + mouse[1] * .008 + o * .06, yaw = -mouse[0] * .012 + Math.sin(time * .07) * .05 * drift;
      const dock = s.bas / h * (1 - o) * (1 - sc);
      cam = camera({ pos: eye, yaw, pitch, fov: .64 * (1 + dock), aspect, shift: dock });
      const flat = { x: cam.x, y: cam.y, n: mul(cam.f, -1) };

      const list = [], lights = [], lit = [];
      const from = Math.max(0, Math.floor(at) - 2), to = Math.min(items.length - 1, Math.ceil(at) + SEEN);
      let heroine = null;
      for (let i = from; i <= to; i++) {
        const it = items[i], k = i - at, p = place(k, i, time), up = smooth(0, 1, rise - Math.max(0, k) * .07), mine = i === Math.round(focus), near = 1 - smooth(0, 1, Math.abs(k));
        let half = S * (1 + .16 * near), c = [p.c[0], p.c[1] + (half - S) - (1 - up) * 2.6 - (mine ? 0 : o * 2.9) - down * 3.4, p.c[2]], b = basis(p.yaw + mouse[0] * .04 * (mine ? 1 : .3), mine ? -mouse[1] * .03 : 0, p.roll);
        const free = half;
        if (mine && open > 0 && s.last) {
          const r = s.last, D = S * h / (r.h * cam.ty), X = ((r.x + r.w / 2) / w * 2 - 1) * cam.tx, Y = (1 - (r.y + r.h / 2) / h * 2 - cam.shift) * cam.ty;
          const spot = add(cam.pos, mul(add(cam.f, add(mul(cam.x, X), mul(cam.y, Y))), D * .5)), q = basis(yaw + mouse[0] * .07, pitch - mouse[1] * .05, 0);
          c = mix3(c, spot, o); half = mix(free, S * .5, o);
          b = { x: norm(mix3(b.x, q.x, o)), y: norm(mix3(b.y, q.y, o)), n: norm(mix3(b.n, q.n, o)) };
        }
        const obj = { i, it, c, b, w: half, h: half, k, up, mine };
        if (mine) heroine = obj;
        list.push(obj);
        if (k > -1.6 && lights.length < LIGHTS - 1) {
          const hot = i === playing ? 1 + audio.bass * 1.6 : mine ? 1 : .62;
          lights.push(c[0], Math.min(c[1] - half * .75, .12), c[2] + .32, hot * up * (mine ? 1 - o * .55 : 1 - o) * .3); lit.push(...art.tint((it.covers || [it])[0]));
        }
      }
      // En scène, les pochettes ont coulé : leurs couleurs restent au pied des lettres et battent avec les graves.
      if (sc > .01) [-5.5, 0, 5.5].forEach((x, n) => { const it = items[playing] || here; if (!it) return; lights.splice(n * 4, 4, x + eye[0], .12, n % 2 ? -5.4 : -7.2, (.3 + audio.bass * 1.1) * sc); lit.splice(n * 3, 3, ...art.tint((it.covers || [it])[0])); });
      // Un coup de grosse caisse : une vague part du son qui joue, un éclair s'allume dans les nuages.
      const src = playing >= 0 ? list.find((x) => x.i === playing)?.c || [2, 0, -8] : heroine?.c || [0, 0, 0];
      if (beat && !still) { lastBeat = time; ringAt(src[0], src[2], .12 + audio.bass * .34); if (audio.bass > .5) flash = { a: .5 + audio.bass * .7, x: src[0] + (Math.random() - .3) * 9, z: src[2] - 2 - Math.random() * 9, tint: Math.random() < .5 ? WHITE : art.tint(items[playing] || {}) }; }
      if (!still && !audio.playing && time > idle) { idle = time + 7 + Math.random() * 11; flash = { a: .9, x: (Math.random() - .2) * 22, z: -12 - Math.random() * 10, tint: WHITE }; }
      flash.a *= Math.exp(-dt * (6 + 9 * Math.random()));
      lights.push(flash.x, .15, flash.z, flash.a * 1.3); lit.push(...flash.tint);
      while (lights.length < LIGHTS * 4) { lights.push(0, -99, 0, 0); lit.push(0, 0, 0); }
      for (const r of rings) { r.r += dt * 3.1; r.a *= Math.exp(-dt * 1.15); }

      // L'éclipse descend dans sa pochette quand on ouvre le projet : le même disque, du ciel à la main.
      const rest = mix3([mix(1.5, 9.5, wide), mix(5.4, 2.9, wide), -24], [0, 4.4, -24], sc), big = mix(mix(3.7, 4.7, wide), mix(3.9, 6.1, wide), sc), v = smooth(.12, 1, o);
      if (heroine) {
        const h0 = heroine, sleeve = add(h0.c, add(mul(h0.b.x, h0.w * mix(.08, .72, s.out)), mul(h0.b.n, -.02))), sky0 = basis(-.1 + mouse[0] * .05, .06, 0);
        const lerp = 1 - (1 - v) ** 2.2;
        sun = { c: mix3(rest, sleeve, lerp), w: mix(big, h0.w * .955, 1 - (1 - v) ** 3.2), b: { x: norm(mix3(sky0.x, h0.b.x, v)), y: norm(mix3(sky0.y, h0.b.y, v)), n: norm(mix3(sky0.n, h0.b.n, v)) } }; sun.h = sun.w;
      } else sun = { c: rest, w: big, h: big, b: basis(-.1, .06, 0) };
      turn += still ? 0 : dt * (s.onAir ? 3.49 : .12);

      const sea = -.02 - o * .2, common = {
        uVP: cam.vp, uEye: cam.pos, uF: cam.front, uFx: mul(cam.x, cam.tx), uFy: mul(cam.y, cam.ty), uTime: time, uBass: still ? 0 : audio.bass, uMoon: [...mix3(rest, [rest[0] + 3, rest[1] - 2.4, rest[2]], o), big], uCorona: (s.veil < .6 ? mix(.62, .2, o) * mix(1, .5, sc) : 0) * smooth(0, .8, rise) + (audio.playing ? .1 + audio.level * .12 : 0), uFlash: flash.a * .8, uRest: smooth(0, .55, o),
        uNF: [cam.near, cam.far], uSea: sea, uFrame: frame,
      };
      scene.size(...W); scene.begin();
      gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      // Le titre se lève quand on s'arrête sur un projet, et coule quand on repart.
      const title = !s.lettres ? null : s.scene > .4 && s.texte != null ? s.texte : here && !slot && s.scene < .2 && s.veil < .3 && Math.abs(focus - at) < .42 ? here.title : null, cur = words[front], z = mix(mix(-7, -10.5, wide), -8.5, sc), depth = cam.pos[2] - z;
      const ray = cam.ray(0, 1 - 2 * s.haut / h), lift = mix(mix(1.55, .98, wide), mix(1, .46, wide), sc), roof = cam.pos[1] + ray[1] * (z - cam.pos[2]) / ray[2] - lift;
      const room = [depth * cam.tx * 2 * mix(mix(.9, .76, wide), mix(.9, .8, wide), sc), Math.min(roof, depth * cam.ty * 2 * mix(mix(.13, .262, wide), .5, sc))], mid = cam.pos[0] + cam.f[0] / cam.f[2] * (z - cam.pos[2]);
      if (title && cur.text !== title) { front = 1 - front; words[front].write(title, room[0] / room[1], s.scene > .4); words[front].up = 0; }
      for (const x of words) {
        const wanted = x === words[front] && !!title && rise > .3;
        x.up = still ? +wanted : ease(x.up, wanted ? 1 : 0, sc > .5 ? (wanted ? 9 : 14) : wanted ? 3.1 : 6.5, dt);
        if (x.up < .004 || !x.tex) continue;
        // Jamais sous la barre du haut, jamais plus large que la place : une ligne seule reste un peu moins haute.
        const hh = Math.min(room[1] * (x.lines > 1 ? 1 : mix(mix(.77, .9, wide), .6, sc)), room[0] / x.ratio) * .5;
        const c = [mix(0, -depth * cam.tx * .845 + hh * x.ratio, wide * (1 - sc)) + mid * sc, hh + lift - (1 - x.up) * (hh * 2 + 1.4), z];
        for (let l = 0; l < 24; l++) { use.word({ ...common, uC: [c[0], c[1], c[2] + l * .02], uX: [1, 0, 0], uY: [0, 1, 0], uN: [0, 0, 1], uHalf: [hh * x.ratio, hh, 0], uText: x.tex, uDeep: l / 23, uMist: .012, uUp: x.up }); cube.draw(); }
      }
      if (disc && sun && s.veil < .6) {
        const l = disc.item.cover ? art.layer(disc.item) : -1, g = !disc.item.cover ? null : disc.item === here && open > .3 ? art.large(disc.item) : null;
        use.disc({ ...common, uC: sun.c, uX: sun.b.x, uY: sun.b.y, uN: sun.b.n, uHalf: [sun.w, sun.h, 0], uBands: bands, uCovers: art.array, uBig: g, uHasBig: +!!g, uLayer: l, uShown: art.shown(disc.item), uTurn: turn, uPlayed: s.played, uFan: .62 + mouse[0] * .3 + Math.sin(time * .1) * .1, uTint: art.tint(disc.item), uClose: v });
        cube.draw();
      }
      gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      seen = list;
      for (const x of list.slice().reverse()) {
        if (x.up <= 0 || (x.c[1] < -S - 1.2)) continue;
        const pile = x.it.covers || [x.it];
        pile.slice(0, 4).forEach((it, n) => {
          const l = art.layer(it), g = x.mine && !n && !x.it.covers ? art.large(it) : null, off = n ? add(mul(x.b.n, -.09 * n), add(mul(x.b.x, .1 * n), mul(x.b.y, .012 * n))) : [0, 0, 0];
          use.cover({ ...common, uC: add(x.c, off), uX: x.b.x, uY: x.b.y, uN: x.b.n, uHalf: [x.w, x.h, .018 * x.w / S], uCovers: art.array, uBig: g, uHasBig: +!!g, uLayer: l, uShown: l >= 0 || g ? art.shown(it) : 0, uMist: .062 });
          cube.draw();
        });
      }
      scene.end();

      const same = !now_.size(LW, LH); past[0].size(LW, LH); past[1].size(LW, LH);
      now_.bind(); gl.disable(gl.BLEND);
      use.clouds({ ...common, uNoise: noise, uDepth: scene.depth, uLight: lights, uTint: lit, uRing: rings.flatMap((r) => [r.x, r.z, r.r, r.a]), uRough: 1 }); fullscreen(gl);
      const a = past[frame & 1], b = past[1 - (frame & 1)];
      a.bind(); use.resolve({ ...common, uNow: now_.tex, uPast: b.tex, uPastVP: pastVP || cam.vp, uKeep: same && pastVP ? .86 : 0 }); fullscreen(gl);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W[0], W[1]);
      use.final({ ...common, uScene: scene.color, uClouds: a.tex, uDepth: scene.depth, uLow: [LW, LH], uDark: mix(.86, .55, o), uVeil: s.veil || 0 }); fullscreen(gl);
      pastVP = cam.vp; frame++;
      return { at, speed, open: o, quality };
    },
    free() { scene.free(); now_.free(); past.forEach((p) => p.free()); art.free(); gl.deleteTexture(noise); gl.deleteTexture(bands); words.forEach((x) => x.tex && gl.deleteTexture(x.tex)); },
  };
}

function canvasSize(gl, w, h, dpr) {
  const k = Math.min(dpr || 1, 1.5, 2400 / Math.max(w, h)), W = Math.round(w * k), H = Math.round(h * k), c = gl.canvas;
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  return [W, H];
}

/** Un titre en texture, sur une ou deux lignes, à la taille qui remplit le mieux la largeur. */
function word(gl) {
  return {
    tex: null, ratio: 1, text: null, up: 0,
    /** place : largeur sur hauteur de l'endroit où le texte se tient ; on garde le nombre de lignes qui donne les plus grandes lettres. */
    write(text, place, centre) {
      this.text = text;
      const c = document.createElement("canvas"), g = c.getContext("2d"), all = (text || "Sans titre").toUpperCase().trim();
      const font = (px) => `800 ${px}px Unbounded, "Hanken Grotesk", sans-serif`;
      const lines = [1, 2, 3, 4].map((n) => rows(all, n)).map((l) => [Math.min(1 / l.length, place / (Math.max(...l.map((x) => x.length)) * .84)) * (1 - .06 * l.length), l]).sort((a, b) => b[0] - a[0])[0][1];
      this.lines = lines.length;
      g.font = font(200);
      const size = Math.min(300, 200 * 1960 / Math.max(...lines.map((l) => g.measureText(l).width)));
      g.font = font(size);
      // Une ligne qui porte un accent prend plus de place au-dessus d'elle : il ne touche jamais la précédente.
      const base = []; let y = 12;
      for (const l of lines) { y += g.measureText(l).actualBoundingBoxAscent; base.push(y); y += size * .2; }
      c.width = 2048; c.height = Math.ceil(y - size * .16 + 12);
      g.font = font(size); g.textBaseline = "alphabetic"; g.fillStyle = "#fff";
      const large = lines.map((l) => g.measureText(l).width), right = Math.max(...large) + 24;
      lines.forEach((l, i) => g.fillText(l, centre ? (right - large[i]) / 2 : 12, base[i]));
      const out = document.createElement("canvas"); out.width = Math.ceil(right); out.height = c.height; out.getContext("2d").drawImage(c, 0, 0);
      this.ratio = out.width / out.height;
      this.tex ||= gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, out);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    },
  };
}
/** Un texte en n lignes au plus, coupé entre les mots, aux longueurs les plus égales possible. */
const rows = (s, n) => {
  const w = s.split(/\s+/); let best = null;
  for (let max = Math.max(Math.ceil(s.length / n), ...w.map((x) => x.length)); !best; max++) { const l = [w[0]]; for (const x of w.slice(1)) l.at(-1).length + 1 + x.length <= max ? (l[l.length - 1] += " " + x) : l.push(x); if (l.length <= n) best = l; }
  return best;
};
