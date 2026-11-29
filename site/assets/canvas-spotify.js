/* Le Canvas Spotify de CUT : une pochette, un style, une boucle verticale muette prête pour Spotify for Artists.
   Chaque style (canvas-styles.js) est un petit shader (WebGL 2) qui part de la pochette et de sa version floutée, compilé à sa
   première image. Chaque mouvement est une fonction de la phase p (0 à 1) qui revient exactement à son départ : la boucle n'a pas de raccord visible.
   Règles de Spotify (aide officielle) : 3 à 8 secondes, 9:16, MP4, pas de coupe rapide ni de flash, les bords peuvent être
   rognés sur certains téléphones, inutile d'y écrire le titre ou le nom. */

import { BASE, FAMILIES } from "./canvas-styles.js?v=1";

export const STYLES = [...BASE, ...FAMILIES.flatMap(([, list]) => list)];
const FPS = 30;

const VERTEX = `#version 300 es
void main() { vec2 v = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(v * 2. - 1., 0., 1.); }`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uCover, uBlur;
uniform vec2 uSize, uOrigin;
uniform float uP, uAspect, uMove, uGrain, uDark, uSeed, uTurns;
out vec4 color;
const float TAU = 6.28318530718;

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
vec2 mirrored(vec2 u) { return 1. - abs(1. - mod(u, 2.)); }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float box(vec2 q, vec2 b, float r) { vec2 d = abs(q) - b + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
/* La pochette plein écran : q en largeurs d'image (x de -0,5 à 0,5 ; y de -0,889 à 0,889, vers le bas). */
vec2 full() { float h = 16. / 9.; return uAspect * h >= 1. ? vec2(h * uAspect, h) : vec2(1., 1. / uAspect); }
vec3 fill(vec2 q, float zoom, vec2 pan) { return texture(uCover, clamp((q / zoom + pan) / full() + .5, .001, .999)).rgb; }
/* La pochette au carré (recadrée au centre). u : 0 à 1. */
vec3 square(vec2 u) { vec2 s = uAspect >= 1. ? vec2(1. / uAspect, 1.) : vec2(1., uAspect); return texture(uCover, clamp((u - .5) * s + .5, .001, .999)).rgb; }
/* Le fond flouté, qui ondule lentement. */
vec3 back(vec2 q, float move) {
  float t = TAU * uP;
  vec2 u = q * .42 + .5;
  u += move * .07 * vec2(sin(t + q.y * 2.6), cos(t + q.x * 2.2 + 1.3));
  return texture(uBlur, mirrored(u)).rgb;
}

float lum(vec3 c) { return dot(c, vec3(.299, .587, .114)); }
vec3 meanColor() { return textureLod(uBlur, vec2(.5), 10.).rgb; }
/* La version floutée, au même endroit que fill. */
vec3 blurAt(vec2 q, float zoom, vec2 pan) { vec2 s = uAspect >= 1. ? vec2(1. / uAspect, 1.) : vec2(1., uAspect); return texture(uBlur, clamp((q / zoom + pan) / full() / s + .5, 0., 1.)).rgb; }
/* fill, adouci sur un rayon r : seize points en spirale. */
vec3 soft(vec2 q, float zoom, vec2 pan, float r) {
  vec3 c = vec3(0.);
  float lod = max(0., log2(r * float(textureSize(uCover, 0).x) / full().x * .5));
  for (float i = 0.; i < 16.; i++) {
    vec2 d = r * sqrt((i + .5) / 16.) * vec2(cos(i * 2.39996), sin(i * 2.39996));
    c += textureLod(uCover, clamp(((q + d) / zoom + pan) / full() + .5, .001, .999), lod).rgb;
  }
  return c / 16.;
}
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y); }
float fbm(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 4; i++) { v += a * noise(p + 37.); p = p * 2.03 * rot(.5); a *= .5; } return v / .9375; }
/* Des grains de lumière : chacun naît, dérive et s'éteint dans la boucle. */
float motes(vec2 q, float scale, vec2 drift, float size, float k) {
  vec2 g = q * scale, b = floor(g), f = fract(g);
  float v = 0.;
  for (float y = -2.; y <= 2.; y++) for (float x = -1.; x <= 1.; x++) {
    vec2 id = b + vec2(x, y), h = vec2(hash(id), hash(id + 57.3));
    float l = fract(uP * k + h.x), life = sin(l * 3.14159);
    vec2 d = vec2(x, y) + .5 + (h - .5) * .8 + drift * (l - .5) - f;
    float r = size * (.4 + .9 * h.y);
    v += smoothstep(r, 0., length(d)) * life * life * step(.3, h.y);
  }
  return v;
}

void main() {
  vec2 px = gl_FragCoord.xy - uOrigin;
  vec2 q = vec2(px.x / uSize.x - .5, (.5 - px.y / uSize.y) * 16. / 9.);
  float t = TAU * uP, m = uMove;
  vec3 c = vec3(0.);

{
@@CORPS@@
  }

  c *= 1. - uDark * mix(.75, 1., smoothstep(.1, .9, abs(q.y)));
  // Le grain, et toujours un soupçon de bruit : il évite les bandes dans les dégradés une fois la vidéo compressée.
  float g = hash(px + uSeed * vec2(17.13, 41.7)) + hash(px * 1.37 + uSeed * vec2(5.1, 23.9)) - 1.;
  c += g * (.006 + uGrain * .085);
  color = vec4(clamp(c, 0., 1.), 1.);
}`;

const CSS = `
.sc-body { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 32px; align-items: start; max-width: 1080px; margin: 0 auto; }
#canvas-page .cloud-head { max-width: 1080px; margin: 0 auto; }
.sc-side { position: sticky; top: 96px; display: grid; gap: 14px; }
.sc-set { display: grid; gap: 22px; }
.sc-drop { display: grid; justify-items: center; gap: 12px; padding: 44px 20px; border: 1.5px dashed var(--line); border-radius: 18px; background: rgba(0,0,0,.25); text-align: center; }
.sc-drop.full { grid-template-columns: 72px 1fr auto; justify-items: start; align-items: center; padding: 12px; border-style: solid; text-align: left; }
.sc-drop.over { border-color: var(--ember); background: rgba(var(--acc), .12); }
.sc-drop img { width: 72px; height: 72px; border-radius: 10px; object-fit: cover; }
.sc-drop p { margin: 0; }
.sc-styles { display: grid; grid-template-columns: repeat(auto-fill, minmax(116px, 1fr)); gap: 12px; }
.sc-styles button { display: grid; gap: 8px; align-content: start; padding: 8px 8px 12px; border: 1px solid var(--line); border-radius: 14px; background: rgba(0,0,0,.25); color: var(--mist); text-align: left; cursor: pointer; font: 600 14px/1.2 var(--f-body); }
.sc-styles canvas { width: 100%; aspect-ratio: 9 / 16; border-radius: 8px; background: #000; }
.sc-styles small { color: var(--haze); font: 400 12px/1.35 var(--f-body); }
.sc-styles button:hover { border-color: rgba(var(--acc), .6); }
.sc-styles button[aria-pressed="true"] { border-color: var(--ember); background: rgba(var(--acc), .16); }
.sc-more { display: grid; gap: 14px; }
.sc-more h3 { margin: 12px 0 0; font: 700 15px/1.2 var(--f-body); color: var(--label); }
.sc-opts { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 18px; }
.sc-opts .field input { width: 100%; }
.sc-phone { position: relative; aspect-ratio: 9 / 16; border-radius: 26px; overflow: hidden; border: 1px solid var(--line); background: #000; container-type: inline-size; }
.sc-phone > canvas { width: 100%; height: 100%; display: block; }
.sc-ui { position: absolute; inset: auto 0 0; padding: 26cqw 6cqw 7cqw; display: grid; gap: 4cqw; color: #fff; background: linear-gradient(transparent, rgba(0,0,0,.62)); font: 600 4.4cqw/1.25 var(--f-body); pointer-events: none; }
.sc-ui small { display: block; opacity: .75; font-weight: 400; font-size: 3.8cqw; }
.sc-ui i { height: 1.1cqw; border-radius: 9px; background: linear-gradient(to right, #fff 32%, rgba(255,255,255,.3) 0); }
.sc-ui div { display: flex; justify-content: center; align-items: center; gap: 9cqw; }
.sc-ui svg { width: 8cqw; height: 8cqw; fill: #fff; } .sc-ui svg.big { width: 15cqw; height: 15cqw; }
@media (max-width: 860px) { .sc-body { grid-template-columns: minmax(0, 1fr); } .sc-side { position: static; order: -1; justify-self: center; width: min(100%, 300px); } }`;

/** La pochette floutée : 96 px de côté, trois passes de moyenne (le flou d'un canvas n'existe pas partout). */
function blurred(image) {
  const S = 96, R = 9, c = Object.assign(document.createElement("canvas"), { width: S, height: S }), x = c.getContext("2d", { willReadFrequently: true });
  const side = Math.min(image.width, image.height);
  x.imageSmoothingQuality = "high";
  x.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, S, S);
  const data = x.getImageData(0, 0, S, S), d = data.data, line = new Float32Array(S);
  const pass = (start, step, k) => {
    for (let i = 0; i < S; i++) line[i] = d[start + i * step + k];
    for (let i = 0; i < S; i++) { let sum = 0; for (let j = -R; j <= R; j++) sum += line[Math.max(0, Math.min(S - 1, i + j))]; d[start + i * step + k] = sum / (2 * R + 1); }
  };
  for (let n = 0; n < 3; n++) for (let i = 0; i < S; i++) for (let k = 0; k < 3; k++) { pass(i * S * 4, 4, k); pass(i * 4, S * 4, k); }
  x.putImageData(data, 0, 0);
  return c;
}

/** Le moteur : un programme par style, deux textures. draw() dessine un style à une phase, dans le coin bas gauche de son canvas. */
export function engine() {
  const canvas = document.createElement("canvas"), gl = canvas.getContext("webgl2", { antialias: false, alpha: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error("Ce navigateur n’a pas WebGL 2 : ouvre CUT dans un Chrome, Edge ou Safari à jour.");
  const programs = new Map();
  function programOf(key) {
    if (programs.has(key)) return programs.get(key);
    const program = gl.createProgram(), body = (STYLES.find(([k]) => k === key) || STYLES[0])[3];
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT.replace("@@CORPS@@", () => body)]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, source); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(key + " : " + gl.getShaderInfoLog(s));
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(key + " : " + gl.getProgramInfoLog(program));
    const u = Object.fromEntries(["uCover", "uBlur", "uSize", "uOrigin", "uP", "uAspect", "uMove", "uGrain", "uDark", "uSeed", "uTurns"].map((k) => [k, gl.getUniformLocation(program, k)]));
    programs.set(key, { program, u });
    return programs.get(key);
  }
  const textures = [0, 1].map((i) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    return t;
  });
  const load = (i, source) => {
    gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, textures[i]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source); gl.generateMipmap(gl.TEXTURE_2D);
  };
  let aspect = 1;
  return {
    canvas,
    size(w, h) { if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } },
    cover(image) { load(0, image); load(1, blurred(image)); aspect = image.width / image.height; },
    draw(style, p, o, w = canvas.width, h = canvas.height) {
      const { program, u } = programOf(style);
      gl.useProgram(program);
      gl.viewport(0, 0, w, h);
      gl.uniform1i(u.uCover, 0); gl.uniform1i(u.uBlur, 1);
      gl.uniform2f(u.uSize, w, h); gl.uniform2f(u.uOrigin, 0, 0);
      gl.uniform1f(u.uP, p); gl.uniform1f(u.uAspect, aspect);
      gl.uniform1f(u.uMove, o.move / 100); gl.uniform1f(u.uGrain, o.grain / 100); gl.uniform1f(u.uDark, o.dark / 100);
      gl.uniform1f(u.uSeed, o.seed); gl.uniform1f(u.uTurns, Math.max(1, Math.round(o.duration * .5))); // un nombre entier de tours, vers 30 tours par minute
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

/** Les images de la boucle. 8 s : 237 images (7,9 s), car Spotify refuse ce qui dépasse 8 s d'un rien. */
export const frameCount = (duration) => Math.min(237, Math.round(duration * FPS));

/** La boucle encodée en H.264 brut (une image après l'autre, à son instant exact). */
async function encode(gl, style, o, codecs, w, h, progress) {
  // realtime pour la petite taille : jamais d'images B, que le serveur devrait sinon réencoder en 1080 × 1920.
  const config = (codec) => ({ codec, width: w, height: h, bitrate: w > 720 ? 7_500_000 : 4_000_000, framerate: FPS, bitrateMode: "variable", latencyMode: w > 720 ? "quality" : "realtime", avc: { format: "annexb" } });
  let codec = null;
  if (window.VideoEncoder && window.VideoFrame) for (const x of codecs) { try { if ((await VideoEncoder.isConfigSupported(config(x))).supported) { codec = x; break; } } catch { /* suivant */ } }
  if (!codec) throw new Error("Ce navigateur ne sait pas encoder la vidéo : ouvre CUT dans un Chrome, Edge ou Safari à jour.");
  const chunks = [];
  let failed = null, latest = -1, reordered = false;
  const encoder = new VideoEncoder({ error: (e) => { failed = e; }, output: (chunk) => {
    if (chunk.timestamp < latest) reordered = true;
    latest = Math.max(latest, chunk.timestamp);
    const bytes = new Uint8Array(chunk.byteLength); chunk.copyTo(bytes); chunks.push(bytes);
  } });
  encoder.configure(config(codec));
  gl.size(w, h);
  const count = frameCount(o.duration);
  try {
    for (let n = 0; n < count && !failed; n++) {
      gl.draw(style, n / count, { ...o, seed: n + 1 });
      const frame = new VideoFrame(gl.canvas, { timestamp: Math.round(n * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
      encoder.encode(frame, { keyFrame: n % FPS === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 3 && !failed) await new Promise((r) => setTimeout(r, 4));
      if (n % 6 === 0) { progress(n / count); await new Promise((r) => setTimeout(r)); }
    }
    if (!failed) await encoder.flush();
    if (failed) throw failed;
  } finally { if (encoder.state !== "closed") encoder.close(); }
  return Object.assign(new Blob(chunks, { type: "video/h264" }), { reordered });
}

/** La page Canvas, dans la section page de CUT. upload, save, codecs, paintRanges : ceux de CUT. Rend { open, close }. */
export function mountCanvas(page, { upload, save, codecs, paintRanges }) {
  document.head.append(Object.assign(document.createElement("style"), { textContent: CSS }));
  page.innerHTML = `
    <header class="cloud-head"><div><h2>Canvas Spotify</h2><p class="muted">La boucle vidéo derrière ton son, faite à partir de ta pochette.</p></div><button class="mini" type="button" data-x="close">Fermer ✕</button></header>
    <div class="sc-body">
      <div class="sc-set">
        <div class="sc-drop" data-x="drop"><img alt="" hidden><p data-x="what">Glisse ta pochette ici</p><button class="go" type="button" data-x="pick">Choisir une image</button><input type="file" accept="image/*" hidden></div>
        <p class="muted" data-x="note" hidden></p>
        <div class="sc-opts" hidden>
          <div class="field">Durée<div class="chips" role="group" aria-label="Durée de la boucle">${[4, 6, 8].map((s) => `<button type="button" data-v="${s}">${s} s</button>`).join("")}</div></div>
          <label class="field">Mouvement<input type="range" min="0" max="100" data-o="move"></label>
          <label class="field">Grain<input type="range" min="0" max="100" data-o="grain"></label>
          <label class="field">Assombrir<input type="range" min="0" max="70" data-o="dark"></label>
        </div>
        <div class="sc-styles" role="group" aria-label="Style d’animation" data-x="base" hidden></div>
        <div class="sc-more" data-x="more" hidden></div>
        <button class="go ghost" type="button" data-x="toggle" aria-expanded="false" hidden></button>
        <p class="hint">Pour le poser : appli Spotify for Artists, Musique, ton titre, Canvas. MP4 vertical sans son, 8 secondes au plus. Spotify affiche déjà le titre et ton nom : inutile de les écrire. Les bords peuvent être rognés sur certains téléphones.</p>
      </div>
      <aside class="sc-side" hidden>
        <div class="sc-phone"><canvas width="540" height="960" aria-label="Aperçu du Canvas"></canvas>
          <div class="sc-ui" aria-hidden="true"><span>Ton titre<small>Ton nom</small></span><i></i><div><svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM9 12l10-7v14z"/></svg><svg class="big" viewBox="0 0 24 24"><path d="M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22zM9 7h2v10H9zm4 0h2v10h-2z"/></svg><svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM5 5l10 7-10 7z"/></svg></div></div></div>
        <label class="check"><input type="checkbox" data-x="ui" checked> Voir comme dans Spotify</label>
        <label class="check"><input type="checkbox" data-x="small"> Taille réduite <small>576 × 1024, si Spotify refuse le fichier</small></label>
        <button class="go wide" type="button" data-x="export">Exporter le Canvas</button>
        <p class="muted" data-x="state" aria-live="polite"></p>
      </aside>
    </div>`;
  const $ = (x) => page.querySelector(`[data-x="${x}"]`), file = page.querySelector("input[type=file]"), screen = page.querySelector(".sc-phone canvas"), view = screen.getContext("2d");
  const o = { move: 55, grain: 18, dark: 0, duration: 8, style: "souffle" };
  try { Object.assign(o, JSON.parse(localStorage.getItem("onirique.cut.canvas") || "{}")); } catch { /* réglages de départ */ }
  if (!STYLES.some(([k]) => k === o.style)) o.style = "souffle";
  const keep = () => { try { localStorage.setItem("onirique.cut.canvas", JSON.stringify(o)); } catch { /* stockage indisponible */ } };
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let gl = null, name = "", busy = false, raf = 0, turn = 0;

  const extra = STYLES.length - BASE.length;
  let more = !BASE.some(([k]) => k === o.style); // le style gardé est dans la longue liste : elle s'ouvre
  // Seules les vignettes à l'écran sont dessinées (il y en a plus de cinquante).
  const seen = new Set(), watch = new IntersectionObserver((list) => { for (const x of list) { if (x.isIntersecting) seen.add(x.target); else seen.delete(x.target); } });
  const thumbOf = ([key, label, about], target) => {
    const b = document.createElement("button"), c = Object.assign(document.createElement("canvas"), { width: 144, height: 256 }), text = document.createElement("span"), small = document.createElement("small");
    b.type = "button"; text.textContent = label; small.textContent = about;
    b.append(c, text, small);
    b.onclick = () => { o.style = key; keep(); paint(); };
    target.append(b); watch.observe(c);
    return { key, b, c, x: c.getContext("2d") };
  };
  const thumbs = BASE.map((x) => thumbOf(x, $("base")));
  for (const [family, list] of FAMILIES) {
    const h = document.createElement("h3"), grid = document.createElement("div");
    h.textContent = family; grid.className = "sc-styles"; grid.setAttribute("role", "group"); grid.setAttribute("aria-label", family);
    $("more").append(h, grid);
    thumbs.push(...list.map((x) => thumbOf(x, grid)));
  }
  function unfold() {
    $("more").hidden = !more || !gl; $("toggle").hidden = !gl;
    $("toggle").textContent = more ? "Voir moins" : `En voir plus (${extra} effets)`;
    $("toggle").setAttribute("aria-expanded", String(more));
  }
  $("toggle").onclick = () => { more = !more; unfold(); };
  const chips = [...page.querySelectorAll(".chips button")];
  for (const b of chips) b.onclick = () => { o.duration = Number(b.dataset.v); keep(); paint(); };
  for (const r of page.querySelectorAll("[data-o]")) { r.value = o[r.dataset.o]; r.oninput = () => { o[r.dataset.o] = Number(r.value); keep(); }; }
  function paint() {
    for (const { key, b } of thumbs) b.setAttribute("aria-pressed", String(key === o.style));
    for (const b of chips) b.setAttribute("aria-pressed", String(Number(b.dataset.v) === o.duration));
    paintRanges();
  }
  // L'aperçu, et une vignette de style à chaque image (chacune son tour).
  function frame(ms) {
    raf = requestAnimationFrame(frame);
    if (!gl || busy) return;
    const p = still.matches ? .2 : (ms / 1000 / o.duration) % 1, seed = Math.floor(ms / 40) % 500;
    gl.size(540, 960);
    const shown = thumbs.filter((t) => seen.has(t.c));
    if (shown.length) {
      const t = shown[turn++ % shown.length];
      gl.draw(t.key, p, { ...o, seed }, 144, 256);
      t.x.drawImage(gl.canvas, 0, 960 - 256, 144, 256, 0, 0, 144, 256);
    }
    gl.draw(o.style, p, { ...o, seed });
    view.drawImage(gl.canvas, 0, 0);
  }
  async function take(f) {
    if (!f || busy) return;
    $("note").hidden = true;
    try {
      const bitmap = await createImageBitmap(f).catch(() => { throw new Error("Cette image ne s’ouvre pas : essaie en JPEG, PNG ou WebP."); });
      // 2048 px au plus : largement de quoi remplir 1080 × 1920, et toutes les cartes graphiques l’acceptent.
      const k = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height)), c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(bitmap.width * k)); c.height = Math.max(1, Math.round(bitmap.height * k));
      const x = c.getContext("2d");
      x.imageSmoothingQuality = "high"; x.drawImage(bitmap, 0, 0, c.width, c.height); bitmap.close();
      gl ||= engine();
      gl.cover(c);
      name = f.name.replace(/\.[^.]+$/, "");
      const img = page.querySelector(".sc-drop img");
      if (img.src) URL.revokeObjectURL(img.src);
      img.src = URL.createObjectURL(f); img.hidden = false;
      $("drop").classList.add("full"); $("what").textContent = f.name; $("pick").textContent = "Changer"; $("pick").className = "mini";
      $("base").hidden = false;
      for (const s of [".sc-opts", ".sc-side"]) page.querySelector(s).hidden = false;
      unfold();
      if (Math.min(c.width, c.height) < 1000) { $("note").hidden = false; $("note").textContent = `Ta pochette fait ${c.width} × ${c.height} px : en plein écran elle sera un peu floue. Idéal : 3000 × 3000.`; }
      $("state").textContent = "";
      paint();
    } catch (error) { $("note").hidden = false; $("note").textContent = error.message; }
  }
  $("pick").onclick = () => file.click();
  file.onchange = () => { take(file.files[0]); file.value = ""; };
  // Les fichiers lâchés ici sont pour le Canvas, pas pour le montage derrière.
  for (const type of ["dragenter", "dragover", "dragleave", "drop"]) page.addEventListener(type, (event) => {
    event.preventDefault(); event.stopPropagation();
    $("drop").classList.toggle("over", type === "dragover" || type === "dragenter");
    if (type === "drop") take([...event.dataTransfer.files].find((f) => f.type.startsWith("image/")));
  });
  // Les raccourcis de CUT (lecture, étapes, export) se taisent tant que cette page est ouverte ; Échap la ferme.
  const keys = (event) => { event.stopPropagation(); if (event.key === "Escape" && !busy) close(); };
  $("ui").onchange = () => { page.querySelector(".sc-ui").hidden = !$("ui").checked; };
  $("export").onclick = async () => {
    const [w, h] = $("small").checked ? [576, 1024] : [1080, 1920], say = (t) => { $("state").textContent = t; };
    busy = true; $("export").disabled = true;
    try {
      const raw = await encode(gl, o.style, { ...o }, codecs, w, h, (p) => say(`Fabrication de la boucle… ${Math.round(p * 100)} %`));
      say("Préparation du MP4…");
      const mp4 = await upload("/api/cut/mp4?raw=h264" + (raw.reordered ? "&reorder=1" : ""), raw, "blob", () => {});
      save(mp4, (name.replace(/[\\/:*?"<>|]+/g, "").trim().slice(0, 60) || "Canvas") + " - Canvas Spotify.mp4");
      say(`Prêt : ${(frameCount(o.duration) / FPS).toFixed(1).replace(".", ",")} s, ${(mp4.size / 1e6).toFixed(1).replace(".", ",")} Mo.`);
    } catch (error) { say(error.message); }
    finally { busy = false; $("export").disabled = false; }
  };
  function close() {
    page.hidden = true; document.body.style.overflow = ""; cancelAnimationFrame(raf);
    removeEventListener("keydown", keys, true);
  }
  $("close").onclick = () => { if (!busy) close(); };
  return { close, open() { page.hidden = false; document.body.style.overflow = "hidden"; addEventListener("keydown", keys, true); raf = requestAnimationFrame(frame); $(gl ? "close" : "pick").focus(); } };
}
