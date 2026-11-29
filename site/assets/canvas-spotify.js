/* Le Canvas Spotify de CUT : une pochette, un style, une boucle verticale muette prête pour Spotify for Artists.
   Tout est dessiné par un seul shader (WebGL 2) à partir de la pochette et de sa version floutée. Chaque mouvement est une
   fonction de la phase p (0 à 1) qui revient exactement à son départ : la boucle n'a pas de raccord visible.
   Règles de Spotify (aide officielle) : 3 à 8 secondes, 9:16, MP4, pas de coupe rapide ni de flash, les bords peuvent être
   rognés sur certains téléphones, inutile d'y écrire le titre ou le nom. */

const STYLES = [
  ["souffle", "Souffle", "La pochette plein écran, un zoom lent"],
  ["travelling", "Travelling", "La pochette plein écran, un glissement lent"],
  ["fondu", "Fondu", "La pochette entière, fondue dans ses couleurs"],
  ["cadre", "Cadre", "La pochette encadrée qui flotte"],
  ["aura", "Aura", "Seulement ses couleurs, en mouvement"],
  ["reflet", "Reflet", "La pochette posée sur l’eau"],
  ["verre", "Verre cannelé", "La pochette derrière un verre strié"],
  ["vinyle", "Vinyle", "Un disque qui tourne, la pochette au centre"],
  ["lumiere", "Lumière", "Une lumière douce passe sur la pochette"],
];
const FPS = 30;

const VERTEX = `#version 300 es
void main() { vec2 v = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(v * 2. - 1., 0., 1.); }`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uCover, uBlur;
uniform vec2 uSize, uOrigin;
uniform float uP, uAspect, uMove, uGrain, uDark, uSeed, uTurns;
uniform int uStyle;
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

void main() {
  vec2 px = gl_FragCoord.xy - uOrigin;
  vec2 q = vec2(px.x / uSize.x - .5, (.5 - px.y / uSize.y) * 16. / 9.);
  float t = TAU * uP, m = uMove;
  vec3 c = vec3(0.);

  if (uStyle == 0) { // Souffle
    float z = 1.02 + m * .16 * (.5 - .5 * cos(t));
    c = fill(q, z, m * .012 * vec2(sin(t), sin(t * 2.) * .5));

  } else if (uStyle == 1) { // Travelling
    vec2 room = max((full() - vec2(1., 16. / 9.)) * .5, 0.);
    float z = 1.06;
    vec2 pan = room.x > room.y ? vec2(sin(t) * room.x * min(1., .3 + m * .6), 0.) : vec2(0., sin(t) * room.y * min(1., .3 + m * .6));
    c = fill(q, z, pan);

  } else if (uStyle == 2) { // Fondu
    vec2 o = q - vec2(0., -.1);
    float z = 1. + m * .05 * (.5 - .5 * cos(t));
    vec3 front = square(clamp(o / z + .5, 0., 1.));
    // Hors de la pochette, son reflet flouté : la matière continue de part et d'autre, sans bord.
    vec2 far = mirrored(o + .5 + m * .03 * vec2(sin(t + o.y * 3.), cos(t + o.x * 2.)));
    vec3 around = mix(texture(uBlur, far).rgb, back(q, m), smoothstep(.45, .95, abs(o.y))) * .86;
    c = mix(around, front, smoothstep(.5, .24, abs(o.y)));

  } else if (uStyle == 3) { // Cadre
    vec3 bg = back(q, m);
    c = bg * mix(.62, .34, smoothstep(0., .9, length(q * vec2(1.2, .8))));
    vec2 o = q - vec2(0., -.1 + m * .016 * sin(t));
    float ax = m * .13 * sin(t), ay = m * .17 * cos(t);
    // La pochette est un plan incliné dans l'espace : on cherche où le regard le touche.
    vec3 nx = vec3(cos(ay), 0., sin(ay)), ny = vec3(sin(ax) * sin(ay), cos(ax), -sin(ax) * cos(ay)), nz = cross(nx, ny);
    vec3 eye = vec3(0., 0., -2.6), ray = vec3(o, 2.6);
    vec3 hit = eye + ray * (-dot(eye, nz) / dot(ray, nz));
    vec2 u = vec2(dot(hit, nx), dot(hit, ny));
    float shade = box(o - vec2(-ay * .12, .05 + ax * .1), vec2(.37), .06);
    c *= 1. - .62 * smoothstep(.15, -.06, shade);
    float d = box(u, vec2(.385), .018), e = 1.6 / uSize.x;
    vec3 front = square(u / .77 + .5);
    front += .10 * pow(max(0., 1. - abs(u.x + u.y * .6 - ay * 3.4) * 2.2), 2.);
    c = mix(c, front, smoothstep(e, -e, d));
    c += .10 * smoothstep(e * 2., 0., abs(d + e)) * step(d, 0.);

  } else if (uStyle == 4) { // Aura
    vec2 w = q * .62;
    w += m * .16 * vec2(sin(t + w.y * 3.4), cos(t + w.x * 3.));
    w += m * .09 * vec2(cos(t * 2. + w.y * 5. + 1.), sin(t + w.x * 4.6 + 2.));
    vec3 a = texture(uBlur, mirrored(w * rot(.5) + .5)).rgb;
    vec3 b = texture(uBlur, mirrored(w * rot(-.9 + .35 * m * sin(t)) * 1.35 + vec2(.2, .75))).rgb;
    c = mix(a, b, .5 + .5 * sin(q.y * 1.9 + q.x * 1.1 + t));
    float l = dot(c, vec3(.299, .587, .114));
    c = clamp(mix(vec3(l), c, 1.3), 0., 1.);
    c *= mix(1., .5, smoothstep(.3, 1.05, length(q * vec2(.9, .95))));

  } else if (uStyle == 5) { // Reflet
    float side = .8, line = .2;
    vec2 top = vec2(0., line - side * .5);
    vec3 bg = back(q, m * .6);
    c = bg * .34;
    float e = 1.6 / uSize.x, d = box(q - top, vec2(side * .5), .006);
    if (q.y <= line) c = mix(c, square((q - top) / side + .5), smoothstep(e, -e, d));
    else {
      float deep = q.y - line;
      vec2 r = vec2(q.x, line - deep * 1.06);
      float amp = m * (.004 + deep * .045);
      r.x += amp * (sin(deep * 46. - t * 2.) + .5 * sin(deep * 91. + q.x * 9. - t * 3.));
      r.y += amp * .7 * sin(deep * 60. + q.x * 6. - t * 2.);
      vec3 w = square((r - top) / side + .5);
      float in_ = smoothstep(e * 3., -e * 3., box(r - top, vec2(side * .5), .006));
      c = mix(bg * .26, w * .72 + bg * .05, in_ * exp(-deep * 3.1));
      c += bg * .10 * exp(-deep * 60.);
    }

  } else if (uStyle == 6) { // Verre cannelé
    float ribs = 15., f = fract(q.x * ribs) - .5;
    float bend = f * (.085 + .05 * m) + f * f * f * .16;
    vec2 pan = m * vec2(.10 * sin(t), .03 * sin(t + 1.2));
    vec2 o = vec2(q.x - f / ribs + bend, q.y);
    float s = .012;
    c = (fill(o, 1.12, pan) * 2. + fill(o + vec2(0., s), 1.12, pan) + fill(o - vec2(0., s), 1.12, pan)) * .25;
    c *= .86 + .2 * smoothstep(-.5, .5, f);
    c += .07 * exp(-pow((f - .36) * 11., 2.)) - .10 * exp(-pow((f + .46) * 15., 2.));

  } else if (uStyle == 7) { // Vinyle
    vec3 bg = back(q, m);
    c = bg * mix(.5, .2, smoothstep(0., .95, length(q)));
    vec2 o = q - vec2(0., -.1);
    float r = length(o), R = .445, e = 1.6 / uSize.x;
    c *= 1. - .6 * smoothstep(.1, -.05, length(o - vec2(0., .035)) - R);
    float a = atan(o.y, o.x);
    float groove = .5 + .5 * sin(r * 780.);
    float gap = smoothstep(.004, .0, abs(r - .30)) + smoothstep(.003, .0, abs(r - .375));
    vec3 disc = vec3(.022 + .012 * groove);
    float shine = pow(abs(cos(a - .9)), 18.) + .55 * pow(abs(cos(a - 2.35)), 30.);
    disc += shine * (.19 + .08 * groove) * mix(vec3(1.), bg * 1.6, .55) * smoothstep(.17, .25, r);
    disc *= 1. - .45 * gap;
    vec2 u = o * rot(-TAU * uP * uTurns);
    float label = .17;
    vec3 front = square(u / (label * 2.) + .5);
    disc = mix(disc, front, smoothstep(e, -e, r - label));
    disc = mix(disc, vec3(.0), smoothstep(e, -e, abs(r - label) - .0022) * .6);
    disc = mix(disc, bg * .12, smoothstep(e, -e, r - .011));
    c = mix(c, disc, smoothstep(e, -e, r - R));

  } else { // Lumière
    vec3 base = fill(q, 1.03 + m * .03 * (.5 - .5 * cos(t)), vec2(0.));
    vec2 l = vec2(.34 * sin(t), -.18 + .42 * cos(t)) * (.35 + .65 * m);
    float spot = exp(-dot((q - l) * vec2(1.25, .95), (q - l) * vec2(1.25, .95)) * 3.4);
    vec2 w = q * rot(.5);
    float beam = smoothstep(.55, 0., abs(w.x - .42 * m * sin(t)));
    c = base * (.30 + .72 * spot + .30 * beam);
    c += vec3(1., .86, .68) * (.055 * spot + .035 * beam * beam);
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

/** Le moteur : un shader, deux textures. draw() dessine un style à une phase dans un rectangle de son canvas. */
function engine() {
  const canvas = document.createElement("canvas"), gl = canvas.getContext("webgl2", { antialias: false, alpha: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error("Ce navigateur n’a pas WebGL 2 : ouvre CUT dans un Chrome, Edge ou Safari à jour.");
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(program, s);
  }
  gl.linkProgram(program); gl.useProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  const at = (name) => gl.getUniformLocation(program, name);
  const u = Object.fromEntries(["uSize", "uOrigin", "uP", "uAspect", "uMove", "uGrain", "uDark", "uSeed", "uTurns", "uStyle"].map((k) => [k, at(k)]));
  const textures = ["uCover", "uBlur"].map((name, i) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(at(name), i);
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
      gl.viewport(0, 0, w, h);
      gl.uniform2f(u.uSize, w, h); gl.uniform2f(u.uOrigin, 0, 0);
      gl.uniform1f(u.uP, p); gl.uniform1f(u.uAspect, aspect);
      gl.uniform1f(u.uMove, o.move / 100); gl.uniform1f(u.uGrain, o.grain / 100); gl.uniform1f(u.uDark, o.dark / 100);
      gl.uniform1f(u.uSeed, o.seed); gl.uniform1f(u.uTurns, Math.max(1, Math.round(o.duration * .5))); // un nombre entier de tours, vers 30 tours par minute
      gl.uniform1i(u.uStyle, STYLES.findIndex(([k]) => k === style));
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
        <div class="sc-styles" role="group" aria-label="Style d’animation" hidden></div>
        <div class="sc-opts" hidden>
          <div class="field">Durée<div class="chips" role="group" aria-label="Durée de la boucle">${[4, 6, 8].map((s) => `<button type="button" data-v="${s}">${s} s</button>`).join("")}</div></div>
          <label class="field">Mouvement<input type="range" min="0" max="100" data-o="move"></label>
          <label class="field">Grain<input type="range" min="0" max="100" data-o="grain"></label>
          <label class="field">Assombrir<input type="range" min="0" max="70" data-o="dark"></label>
        </div>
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

  const thumbs = STYLES.map(([key, label, about]) => {
    const b = document.createElement("button"), c = Object.assign(document.createElement("canvas"), { width: 144, height: 256 }), text = document.createElement("span"), small = document.createElement("small");
    b.type = "button"; text.textContent = label; small.textContent = about;
    b.append(c, text, small);
    b.onclick = () => { o.style = key; keep(); paint(); };
    page.querySelector(".sc-styles").append(b);
    return { key, b, x: c.getContext("2d") };
  });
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
    const t = thumbs[turn++ % thumbs.length];
    gl.draw(t.key, p, { ...o, seed }, 144, 256);
    t.x.drawImage(gl.canvas, 0, 960 - 256, 144, 256, 0, 0, 144, 256);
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
      for (const s of [".sc-styles", ".sc-opts", ".sc-side"]) page.querySelector(s).hidden = false;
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
