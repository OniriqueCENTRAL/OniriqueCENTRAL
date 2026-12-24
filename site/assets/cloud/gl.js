// Le peu de WebGL 2 dont les mondes du CLOUD ont besoin : programmes, vecteurs, caméra, textures des pochettes, cibles de rendu.
// Écrit à la main pour ne rien charger d'autre (la politique de sécurité du site n'accepte que ses propres fichiers).

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => mul(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));
export const mix = (a, b, t) => a + (b - a) * t;
export const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
/** Suivre une cible sans à-coup, quelle que soit la cadence de l'écran : rate = part du chemin faite par seconde (en e). */
export const ease = (from, to, rate, dt) => to + (from - to) * Math.exp(-rate * dt);

/** Une base (droite, haut, normale) d'après un lacet, un tangage et un roulis, en radians. */
export function basis(yaw = 0, pitch = 0, roll = 0) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  const x = [cy, 0, -sy], y = [sy * sp, cp, cy * sp], n = [sy * cp, -sp, cy * cp];
  return { x: add(mul(x, cr), mul(y, sr)), y: add(mul(y, cr), mul(x, -sr)), n };
}

/** La caméra : position, base, et la matrice monde → écran. */
export function camera({ pos, yaw = 0, pitch = 0, fov = 0.63, aspect, near = 0.05, far = 90, shift = 0 }) {
  const { x, y, n } = basis(yaw, pitch), f = mul(n, -1), ty = Math.tan(fov / 2), tx = ty * aspect;
  const a = (far + near) / (near - far), b = 2 * far * near / (near - far);
  const row = (v, s) => [v[0] * s, v[1] * s, v[2] * s, -dot(v, pos) * s];
  const X = row(x, 1 / tx), Y = row(y, 1 / ty), Z = row(n, 1);
  const vp = new Float32Array(16);
  for (let c = 0; c < 4; c++) { vp[c * 4] = X[c]; vp[c * 4 + 1] = Y[c] - Z[c] * shift; vp[c * 4 + 2] = Z[c] * a + (c === 3 ? b : 0); vp[c * 4 + 3] = -Z[c]; }
  // shift : toute l'image glisse vers le haut (en hauteurs d'écran), sans changer la perspective.
  const front = sub(f, mul(y, ty * shift)), ray = (nx, ny) => norm(add(front, add(mul(x, nx * tx), mul(y, ny * ty))));
  return { pos, x, y, f, front, tx, ty, near, far, vp, ray, aspect, shift };
}
/** Où un rectangle (centre, base, demi-tailles) est touché par un rayon : { t, u, v } ou null. */
export function hit(cam, dir, o) {
  const d = dot(dir, o.b.n);
  if (Math.abs(d) < 1e-5) return null;
  const t = dot(sub(o.c, cam.pos), o.b.n) / d;
  if (t < cam.near) return null;
  const rel = sub(add(cam.pos, mul(dir, t)), o.c), u = dot(rel, o.b.x) / o.w, v = dot(rel, o.b.y) / o.h;
  return Math.abs(u) <= 1 && Math.abs(v) <= 1 ? { t, u, v } : null;
}

export function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, "#version 300 es\nprecision highp float;\nprecision highp sampler3D;\nprecision highp sampler2DArray;\n" + src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + "\n" + src.split("\n").map((l, i) => i + 5 + " " + l).join("\n"));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const at = {}, unit = {};
  for (let i = 0, k = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const u = gl.getActiveUniform(p, i), name = u.name.replace(/\[0\]$/, "");
    at[name] = { loc: gl.getUniformLocation(p, u.name), type: u.type };
    if ([gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_2D_ARRAY].includes(u.type)) unit[name] = k++;
  }
  const TARGET = { [gl.SAMPLER_2D]: gl.TEXTURE_2D, [gl.SAMPLER_3D]: gl.TEXTURE_3D, [gl.SAMPLER_2D_ARRAY]: gl.TEXTURE_2D_ARRAY };
  /** Active le programme et pose ses réglages, d'après leur nom : nombres, vecteurs, matrices ou textures. */
  return (values = {}) => {
    gl.useProgram(p);
    for (const name in values) {
      const u = at[name], v = values[name];
      if (!u) continue;
      if (unit[name] !== undefined) { gl.activeTexture(gl.TEXTURE0 + unit[name]); gl.bindTexture(TARGET[u.type], v); gl.uniform1i(u.loc, unit[name]); }
      else if (u.type === gl.FLOAT) typeof v === "number" ? gl.uniform1f(u.loc, v) : gl.uniform1fv(u.loc, v);
      else if (u.type === gl.INT) gl.uniform1i(u.loc, v);
      else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.loc, v);
      else if (u.type === gl.FLOAT_VEC3) gl.uniform3fv(u.loc, v);
      else if (u.type === gl.FLOAT_VEC4) gl.uniform4fv(u.loc, v);
      else if (u.type === gl.FLOAT_MAT4) gl.uniformMatrix4fv(u.loc, false, v);
    }
  };
}

export const FULL = "out vec2 vUv; void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUv = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }";
export const fullscreen = (gl) => gl.drawArrays(gl.TRIANGLES, 0, 3);

/** Un pavé unité (-1 à 1), avec ses normales : pochettes, boîtiers, plateaux. */
export function box(gl) {
  const F = [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]], data = [];
  for (const n of F) {
    const x = n[0] ? [0, 0, -n[0]] : [n[2] || 1, 0, 0], y = n[1] ? [0, 0, -n[1]] : [0, 1, 0], xx = n[1] ? [1, 0, 0] : x;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      const p = add(n, add(mul(xx, u), mul(y, v)));
      data.push(...p, ...n, (u + 1) / 2, (v + 1) / 2);
    }
  }
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
  [3, 3, 2].reduce((at, n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 32, at); return at + n * 4; }, 0);
  gl.bindVertexArray(null);
  return { draw() { gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, data.length / 8); gl.bindVertexArray(null); } };
}

/** La scène en 3D : dessinée lissée (4 échantillons), puis rendue en texture avec sa profondeur. */
export function stage(gl) {
  const half = gl.getExtension("EXT_color_buffer_float");
  let w = 0, h = 0, ms, msColor, msDepth, fb, color, depth;
  const tex = (internal, format, type, filter) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  };
  const free = () => { gl.deleteFramebuffer(ms); gl.deleteFramebuffer(fb); gl.deleteRenderbuffer(msColor); gl.deleteRenderbuffer(msDepth); gl.deleteTexture(color); gl.deleteTexture(depth); };
  return {
    get color() { return color; }, get depth() { return depth; }, half: !!half,
    size(W, H) {
      if (W === w && H === h) return;
      if (w) free();
      w = W; h = H;
      const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
      const rb = (format) => { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h); return r; };
      ms = gl.createFramebuffer(); msColor = rb(gl.RGBA8); msDepth = rb(gl.DEPTH_COMPONENT24);
      gl.bindFramebuffer(gl.FRAMEBUFFER, ms);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, msColor);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, msDepth);
      fb = gl.createFramebuffer(); color = tex(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR); depth = tex(gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
    },
    begin(clear = [0, 0, 0, 0]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, ms);
      gl.viewport(0, 0, w, h);
      gl.enable(gl.DEPTH_TEST);
      gl.clearColor(...clear); gl.clearDepth(1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    },
    end() {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fb);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      gl.disable(gl.DEPTH_TEST);
    },
    free() { if (w) free(); w = h = 0; },
  };
}
/** Une cible de rendu en demi-précision (les nuages, les lueurs) ; repli en 8 bits sans l'extension. */
export function target(gl, half) {
  let w = 0, h = 0, fb, tex;
  return {
    get tex() { return tex; }, get w() { return w; }, get h() { return h; },
    size(W, H) {
      if (W === w && H === h) return false;
      if (w) { gl.deleteFramebuffer(fb); gl.deleteTexture(tex); }
      w = W; h = H; fb = gl.createFramebuffer(); tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, half ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, half ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return true;
    },
    bind() { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, w, h); },
    free() { if (w) { gl.deleteFramebuffer(fb); gl.deleteTexture(tex); } w = h = 0; },
  };
}

/** Les pochettes : un tableau de textures de 512 px, rempli au fur et à mesure (les moins regardées laissent leur place),
 *  et la pochette au premier plan en 1024 px. Sans pochette, un carton noir au nom du projet. */
export function covers(gl, arrivee, layers = 32, side = 512) {
  const array = gl.createTexture(), levels = Math.log2(side) + 1, slot = new Map(), wait = new Map();
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, array);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, gl.RGBA8, side, side, layers);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  const big = { tex: null, key: null };
  let clock = 0, dead = false;
  const blank = (item, px) => {
    const c = new OffscreenCanvas(px, px), g = c.getContext("2d");
    g.fillStyle = "#17181b"; g.fillRect(0, 0, px, px);
    g.fillStyle = "#e9eaec"; g.textBaseline = "top";
    let size = px * .13;
    const words = (item.title || "Sans titre").toUpperCase().split(/\s+/);
    do { g.font = `700 ${size}px Unbounded, sans-serif`; size *= .94; } while (words.some((w) => g.measureText(w).width > px * .84) && size > 8);
    words.slice(0, 6).forEach((w, i) => g.fillText(w, px * .08, px * .08 + i * size * 1.12));
    return c;
  };
  async function picture(item, px) {
    if (!item.cover) { await document.fonts?.load("700 40px Unbounded").catch(() => {}); return blank(item, px); }
    const blob = await fetch(item.cover + (item.cover.includes("?") ? "" : "?w=" + (px > 512 ? 960 : 480))).then((r) => { if (!r.ok) throw 0; return r.blob(); });
    const raw = await createImageBitmap(blob), s = Math.min(raw.width, raw.height);
    const out = await createImageBitmap(raw, (raw.width - s) / 2, (raw.height - s) / 2, s, s, { resizeWidth: px, resizeHeight: px, resizeQuality: "high" });
    raw.close();
    return out;
  }
  const key = (item) => item.cover || "∅" + item.title;
  // La lumière d'une pochette : la moyenne de ses couleurs vives, ramenée à pleine intensité ; blanche si elle est en noir et blanc.
  const glow = (g) => {
    const c = new OffscreenCanvas(24, 24), t = c.getContext("2d"), sum = [0, 0, 0]; let w = .001;
    t.drawImage(g.canvas, 0, 0, 24, 24);
    const px = t.getImageData(0, 0, 24, 24).data;
    for (let i = 0; i < px.length; i += 4) {
      const hi = Math.max(px[i], px[i + 1], px[i + 2]), sat = hi ? (hi - Math.min(px[i], px[i + 1], px[i + 2])) / hi : 0, k = sat * sat * hi / 255;
      w += k; for (let j = 0; j < 3; j++) sum[j] += px[i + j] / 255 * k;
    }
    if (w < 9) return [.8, .84, .92];
    const rgb = sum.map((v) => v / w), hi = Math.max(...rgb), lo = Math.min(...rgb);
    return rgb.map((v) => clamp(((v - lo * .75) / (hi - lo * .75)) ** 1.15, .03, 1));
  };
  return {
    array,
    /** La couleur que renvoie une pochette, de 0 à 1 par canal ; un gris clair tant qu'elle n'est pas chargée. */
    tint: (item) => slot.get(key(item))?.glow || [.55, .58, .64],
    /** La couche d'une pochette, ou -1 tant qu'elle n'est pas là (elle se charge). */
    layer(item) {
      const k = key(item), s = slot.get(k);
      if (s) { s.used = ++clock; return s.ready ? s.at : -1; }
      if (wait.size >= 4 || wait.has(k)) return -1;
      wait.set(k, 1);
      picture(item, side).catch(() => blank(item, side)).then((img) => {
        wait.delete(k);
        if (dead) return;
        let at = slot.size;
        if (at >= layers) { const [old, v] = [...slot].sort((a, b) => a[1].used - b[1].used)[0]; at = v.at; slot.delete(old); }
        const cell = { at, ready: performance.now(), used: ++clock };
        slot.set(k, cell);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, array);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        // Une image déjà décodée ne se retourne pas à l'envoi : elle passe par un canevas.
        const c = new OffscreenCanvas(side, side), g = c.getContext("2d");
        g.drawImage(img, 0, 0, side, side); img.close?.();
        cell.glow = glow(g);
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, at, side, side, 1, gl.RGBA, gl.UNSIGNED_BYTE, c);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
        arrivee();
      });
      return -1;
    },
    /** 0 à 1 : l'arrivée d'une pochette, le temps d'un fondu. */
    shown(item) { const s = slot.get(key(item)); return s ? clamp((performance.now() - s.ready) / 500) : 0; },
    /** La pochette en grand ; null tant qu'elle n'est pas prête (la petite sert en attendant). */
    large(item) {
      const k = key(item);
      if (big.key === k) return big.tex;
      if (big.asked === k) return null;
      big.asked = k;
      picture(item, 1024).then((img) => {
        if (dead || big.asked !== k) return;
        const c = new OffscreenCanvas(1024, 1024), t = gl.createTexture();
        c.getContext("2d").drawImage(img, 0, 0, 1024, 1024); img.close?.();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
        if (big.tex) gl.deleteTexture(big.tex);
        big.tex = t; big.key = k;
      }).catch(() => {});
      return null;
    },
    free() { dead = true; gl.deleteTexture(array); if (big.tex) gl.deleteTexture(big.tex); },
  };
}

/** Un bruit en volume qui se répète sans raccord (64³) : r, des nuages (Perlin et cellules) ; g et b, des cellules de plus en
 *  plus fines ; a, un bruit doux. Calculé une fois, par la carte graphique. */
export function noise3d(gl, n = 64) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, tex);
  gl.texStorage3D(gl.TEXTURE_3D, Math.log2(n) + 1, gl.RGBA8, n, n, n);
  for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const use = program(gl, FULL, `
    in vec2 vUv; out vec4 o; uniform float uZ;
    vec3 h3(vec3 p) { uvec3 q = uvec3(ivec3(p) + 1024) * uvec3(1597334673u, 3812015801u, 2798796415u); q = (q.x ^ q.y ^ q.z) * uvec3(1597334673u, 3812015801u, 2798796415u); return vec3(q) / 4294967295.; }
    float perlin(vec3 x, float f) {
      x *= f; vec3 p = floor(x), w = fract(x), u = w * w * w * (w * (w * 6. - 15.) + 10.); float r = 0.;
      for (int i = 0; i < 8; i++) { vec3 c = vec3(i & 1, (i >> 1) & 1, (i >> 2) & 1), g = h3(mod(p + c, f)) * 2. - 1.; vec3 k = mix(1. - u, u, c); r += dot(g, w - c) * k.x * k.y * k.z; }
      return r;
    }
    float cells(vec3 x, float f) {
      x *= f; vec3 p = floor(x), w = fract(x); float d = 9.;
      for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++) { vec3 k = vec3(a, b, c), v = k + h3(mod(p + k, f)) - w; d = min(d, dot(v, v)); }
      return 1. - sqrt(d);
    }
    void main() {
      vec3 p = vec3(vUv, uZ);
      float s = 0., a = 1.; for (float f = 4.; f < 33.; f *= 2.) { s += perlin(p, f) * a; a *= .55; }
      float w1 = cells(p, 4.) * .62 + cells(p, 8.) * .26 + cells(p, 16.) * .12, w2 = cells(p, 8.) * .62 + cells(p, 16.) * .26 + cells(p, 24.) * .12, w3 = cells(p, 16.) * .7 + cells(p, 32.) * .3;
      float q = clamp(s * .5 + .5, 0., 1.);
      o = vec4(clamp(mix(w1, 1., 0.) * .55 + q * .55 - .08, 0., 1.), w2, w3, q);
    }`);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.viewport(0, 0, n, n);
  gl.disable(gl.DEPTH_TEST);
  for (let z = 0; z < n; z++) { gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, 0, z); use({ uZ: (z + .5) / n }); fullscreen(gl); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(fb);
  gl.bindTexture(gl.TEXTURE_3D, tex);
  gl.generateMipmap(gl.TEXTURE_3D);
  return tex;
}
