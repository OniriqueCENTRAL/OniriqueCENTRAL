// Les dessins des potards ONIRIQUE, partagés par l'onglet KNOB de l'administration (server/src/potards.html) et
// ONIRIQUE BUILDER (site/builder.html).
//
//   PotardsDessins.draw(g, id, c, R, t, accent)   dessine le potard id centré en (c, c), rayon de course R, valeur t (0 à 1),
//                                                  dans la couleur accent (« #rrggbb », rouge ONIRIQUE par défaut)
//   PotardsDessins.MODELES                         [{ id, name, size }] ; size : rayon du corps rapporté à R (relief 360°)
//   Le dessin déborde de la course jusqu'à environ 1,25 R : prévoir une toile d'au moins 2,6 R de côté.
(() => {
const BONE = "#FFECEE", DIM = "rgba(255,236,238,.22)", PI = Math.PI;
const MONO = getComputedStyle(document.documentElement).getPropertyValue("--f-mono").trim() || "monospace";
let EMBER = "#E23444", ER = "226,52,68", HUE = 354.5, RGB = [226, 52, 68];
// De la couleur d'accent vers le blanc os : f = 0 l'accent, f = 1 le blanc ; a : opacité.
const toBone = (f, a) => `rgba(${RGB.map((v, i) => Math.round(v + ([255, 236, 238][i] - v) * f)).join(",")},${a})`;
function setAccent(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "") || [0, "E23444"];
  RGB = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)); EMBER = "#" + m[1]; ER = RGB.join(",");
  const [r, g, b] = RGB.map((v) => v / 255), max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  HUE = !d ? 354.5 : max === r ? 60 * ((g - b) / d % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
}
// La course : de -135° à +135° autour du haut, comme tous les potards ONIRIQUE.
const ang = (t) => -1.25 * PI + 1.5 * PI * t;
const at = (c, r, a) => [c + r * Math.cos(a), c + r * Math.sin(a)];
const glow = (g, color, blur) => { g.shadowColor = color; g.shadowBlur = blur; };
const noGlow = (g) => { g.shadowBlur = 0; };

// L'étoile à quatre branches du logo, côtés creusés.
function star(g, x, y, r, rot = 0, fill = BONE, blur = 10) {
  g.save(); g.translate(x, y); g.rotate(rot); g.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = i * PI / 2 - PI / 2, b = a + PI / 4;
    if (i === 0) g.moveTo(r * Math.cos(a), r * Math.sin(a));
    g.quadraticCurveTo(r * .16 * Math.cos(b), r * .16 * Math.sin(b), r * Math.cos(a + PI / 2), r * Math.sin(a + PI / 2));
  }
  g.closePath(); glow(g, fill, blur); g.fillStyle = fill; g.fill(); g.restore();
}
function body(g, c, r) {
  const grad = g.createRadialGradient(c - r * .35, c - r * .4, r * .1, c, c, r);
  grad.addColorStop(0, "#36161a"); grad.addColorStop(.6, "#160a0c"); grad.addColorStop(1, "#080405");
  g.beginPath(); g.arc(c, c, r, 0, 2 * PI); g.fillStyle = grad;
  g.shadowColor = "rgba(0,0,0,.8)"; g.shadowBlur = r * .25; g.shadowOffsetY = r * .08; g.fill();
  g.shadowOffsetY = 0; noGlow(g);
  g.strokeStyle = "rgba(255,220,225,.08)"; g.lineWidth = 1; g.stroke();
}
function arc(g, c, r, t0, t1, color, width, blur = 0, dash = []) {
  if (t1 <= t0) return;
  g.beginPath(); g.arc(c, c, r, ang(t0), ang(t1)); g.setLineDash(dash);
  g.strokeStyle = color; g.lineWidth = width; g.lineCap = dash.length ? "butt" : "round";
  if (blur) glow(g, color, blur); g.stroke(); noGlow(g); g.setLineDash([]);
}
function line(g, [x1, y1], [x2, y2], color, width, blur = 0) {
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.strokeStyle = color; g.lineWidth = width; g.lineCap = "round";
  if (blur) glow(g, color, blur); g.stroke(); noGlow(g);
}
// Un anneau irrégulier, comme du métal liquide ; spikes : épines qui en sortent.
function liquidRing(g, c, r, seed, width, spikes = 0) {
  g.beginPath();
  for (let i = 0; i <= 120; i++) {
    const a = i / 120 * 2 * PI;
    let k = 1 + .07 * Math.sin(3 * a + seed) + .045 * Math.sin(5 * a + seed * 2.3) + .03 * Math.sin(9 * a + seed * .7);
    if (spikes) { const d = (a * spikes / (2 * PI)) % 1; k += .16 * Math.max(0, 1 - Math.abs(d - .5) * 14); }
    const [x, y] = at(c, r * k, a); i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.closePath(); g.strokeStyle = BONE; g.lineWidth = width; g.lineJoin = "round"; glow(g, "rgba(255,236,238,.9)", width * 3); g.stroke(); noGlow(g);
}
function thorn(g, from, to, w, color) {
  const [x1, y1] = from, [x2, y2] = to, a = Math.atan2(y2 - y1, x2 - x1), n = a + PI / 2;
  g.beginPath(); g.moveTo(x1 + w * Math.cos(n), y1 + w * Math.sin(n)); g.lineTo(x2, y2); g.lineTo(x1 - w * Math.cos(n), y1 - w * Math.sin(n)); g.closePath();
  g.fillStyle = color; g.fill();
}

const DRAW = {
  orbite(g, c, R, t) {
    arc(g, c, R, 0, 1, "rgba(255,236,238,.3)", 2, 0, [3, 5]);
    arc(g, c, R, 0, t, EMBER, 2.6, 10, [3, 5]);
    for (const a of [PI, 0]) line(g, at(c, R + 4, a), at(c, R + 14, a), "rgba(255,236,238,.3)", 1.5);
    body(g, c, R * .5);
    g.beginPath(); g.arc(c, c, R * .56, 0, 2 * PI); g.strokeStyle = BONE; g.lineWidth = R * .11; glow(g, "rgba(255,236,238,.85)", R * .28); g.stroke(); noGlow(g);
    line(g, at(c, R * .12, ang(t)), at(c, R * .4, ang(t)), EMBER, 2.2, 6);
    star(g, ...at(c, R, ang(t)), R * .1);
  },
  epine(g, c, R, t) {
    body(g, c, R * .66);
    const N = 37;
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1), a = ang(u), long = i % 4 === 0 ? 1.04 : .94, lit = u <= t + 1e-6;
      glow(g, lit ? EMBER : "transparent", lit ? 8 : 0);
      thorn(g, at(c, R * .75, a), at(c, R * long, a), 1.8, lit ? EMBER : DIM);
    }
    noGlow(g);
    const a = ang(t), tip = at(c, R * .7, a), side = at(c, R * .35, a - .12);
    const grad = g.createLinearGradient(c, c, ...tip); grad.addColorStop(0, "#ff8e9a"); grad.addColorStop(1, "#ffd6db");
    g.beginPath(); const n = a + PI / 2;
    g.moveTo(c + 4 * Math.cos(n), c + 4 * Math.sin(n)); g.quadraticCurveTo(...side, ...tip); g.lineTo(c - 4 * Math.cos(n), c - 4 * Math.sin(n)); g.closePath();
    g.fillStyle = grad; glow(g, EMBER, 12); g.fill(); noGlow(g);
    g.beginPath(); g.arc(c, c, R * .07, 0, 2 * PI); g.fillStyle = "#050203"; g.fill(); g.strokeStyle = "rgba(255,236,238,.25)"; g.stroke();
  },
  etoile(g, c, R, t) {
    arc(g, c, R, 0, 1, "rgba(255,236,238,.12)", 3);
    arc(g, c, R, 0, t, EMBER, 3, 12);
    body(g, c, R * .74);
    star(g, ...at(c, R, ang(t)), R * .09);
    star(g, c, c, R * .44, ang(t) + PI / 2, BONE, 16);
  },
  spectre(g, c, R, t) {
    g.beginPath(); g.arc(c, c, R * .82, 0, 2 * PI); g.fillStyle = "rgba(20,8,10,.9)"; g.fill();
    g.strokeStyle = "rgba(255,236,238,.08)"; g.lineWidth = 6; g.stroke();
    liquidRing(g, c, R * .58, 1.3 + t * 2, R * .1);
    const a = ang(t); line(g, at(c, R * 1.02, a), at(c, R * .42, a), BONE, 1.6, 6);
    star(g, ...at(c, R * 1.06, a), R * .09);
  },
  viseur(g, c, R, t) {
    g.beginPath(); g.arc(c, c, R * 1.02, 0, 2 * PI); g.setLineDash([1, 5]); g.strokeStyle = "rgba(255,236,238,.3)"; g.lineWidth = 1.3; g.stroke(); g.setLineDash([]);
    arc(g, c, R * .9, 0, t, EMBER, 2.6, 12);
    body(g, c, R * .6);
    g.beginPath(); g.arc(c, c, R * .56, 0, 2 * PI); g.strokeStyle = "rgba(255,236,238,.65)"; g.lineWidth = 1.2; g.stroke();
    const a = ang(t);
    for (let k = 1; k < 4; k++) line(g, at(c, R * .58, a + k * PI / 2), at(c, R * .78, a + k * PI / 2), "rgba(255,236,238,.4)", 1.3);
    line(g, at(c, R * .22, a), at(c, R * 1.12, a), BONE, 1.6, 8);
    star(g, ...at(c, R * 1.14, a), R * .07);
    star(g, c, c, R * .08, 0, "rgba(255,236,238,.8)", 4);
  },
  eclipse(g, c, R, t) {
    for (let i = 0; i < 120; i++) {
      const a = i / 120 * 2 * PI, u = (((a - ang(0)) % (2 * PI)) + 2 * PI) % (2 * PI) / (1.5 * PI);
      const lit = u <= 1 && u <= t, len = (lit ? .3 : .1) * (.6 + .4 * Math.abs(Math.sin(i * 7.31)));
      line(g, at(c, R * .73, a), at(c, R * (.73 + len), a), lit ? BONE : "rgba(255,236,238,.45)", lit ? 1.4 : 1, lit ? 6 : 3);
    }
    g.beginPath(); g.arc(c, c, R * .7, 0, 2 * PI); g.fillStyle = "#000"; g.fill();
    g.strokeStyle = BONE; g.lineWidth = 2; glow(g, BONE, 16); g.stroke(); noGlow(g);
    star(g, ...at(c, R * .7, ang(t)), R * .1);
  },
  constellation(g, c, R, t) {
    body(g, c, R * .62);
    g.beginPath(); g.arc(c, c, R * .5, 0, 2 * PI); g.setLineDash([1, 4]); g.strokeStyle = `rgba(${ER},.4)`; g.lineWidth = 1.2; g.stroke(); g.setLineDash([]);
    for (let i = 0; i < 6; i++) { const [x, y] = at(c, R * (.12 + .07 * i), i * 2.4); g.fillStyle = "rgba(255,236,238,.35)"; g.fillRect(x, y, 1.4, 1.4); }
    const N = 11, pts = Array.from({ length: N }, (_, i) => at(c, R * (i % 2 ? .97 : 1.03), ang(i / (N - 1))));
    for (let i = 1; i < N; i++) line(g, pts[i - 1], pts[i], (i / (N - 1)) <= t + 1e-6 ? EMBER : "rgba(255,236,238,.16)", 1, (i / (N - 1)) <= t ? 6 : 0);
    pts.forEach((p, i) => { const lit = i / (N - 1) <= t + 1e-6 && t > 0; star(g, ...p, R * (i % 5 === 0 ? .075 : .055), 0, lit ? BONE : "rgba(255,236,238,.4)", lit ? 8 : 0); });
    star(g, ...at(c, R * .62, ang(t)), R * .09, 0, "#ffc2c8", 12);
  },
  ronce(g, c, R, t) {
    const N = 26;
    arc(g, c, R * .92, 0, 1, "rgba(255,236,238,.18)", 1.6);
    arc(g, c, R * .92, 0, t, EMBER, 2, 10);
    for (let i = 0; i < N; i++) {
      const u = (i + .5) / N, a = ang(u), lit = u <= t;
      thorn(g, at(c, R * .92, a), at(c, R * (i % 2 ? 1.02 : 1.08), a + .06), 1.6, lit ? EMBER : "rgba(255,236,238,.22)");
    }
    body(g, c, R * .7);
    liquidRing(g, c, R * .5, 4.1, R * .065, 9);
    line(g, at(c, R * .1, ang(t)), at(c, R * .38, ang(t)), EMBER, 2, 6);
  },
  nova(g, c, R, t) {
    arc(g, c, R, 0, 1, "rgba(255,236,238,.1)", 1.5);
    arc(g, c, R, 0, t, EMBER, 3, 12);
    for (let i = 0; i < 7; i++) { const u = i / 6; star(g, ...at(c, R * 1.16, ang(u)), R * .05, 0, u <= t ? EMBER : "rgba(255,236,238,.35)", u <= t ? 6 : 0); }
    body(g, c, R * .72);
    for (let i = 0; i < 8; i++) line(g, [c, c], at(c, R * (i % 2 ? .45 : .62), ang(t) + PI / 8 + i * PI / 4), "rgba(255,236,238,.3)", 1);
    const a = ang(t), end = at(c, R * 1.08, a), grad = g.createLinearGradient(c, c, ...end);
    grad.addColorStop(0, BONE); grad.addColorStop(1, EMBER);
    line(g, [c, c], end, grad, 2, 10);
    star(g, c, c, R * .12);
  },
  sceau(g, c, R, t) {
    arc(g, c, R, 0, 1, "rgba(255,236,238,.1)", 1.5);
    arc(g, c, R, 0, t, EMBER, 3, 12);
    body(g, c, R * .8);
    for (const k of [.72, .6, .44]) { g.beginPath(); g.arc(c, c, R * k, 0, 2 * PI); g.strokeStyle = "rgba(255,236,238,.11)"; g.lineWidth = 1.2; g.stroke(); }
    g.beginPath(); g.arc(c, c, R * .1, 0, 2 * PI); g.strokeStyle = BONE; g.lineWidth = 2; glow(g, BONE, 8); g.stroke(); noGlow(g);
    const a = ang(t);
    for (let k = 0; k < 4; k++) star(g, ...at(c, R * .52, a + k * PI / 2), R * (k ? .06 : .09), 0, k ? "rgba(255,236,238,.45)" : EMBER, k ? 0 : 10);
  },
  halo(g, c, R, t) {
    const bloom = g.createRadialGradient(c, c, R * .5, c, c, R * 1.3);
    bloom.addColorStop(0, `rgba(${ER},${.06 + .32 * t})`); bloom.addColorStop(1, `rgba(${ER},0)`);
    g.fillStyle = bloom; g.fillRect(0, 0, 2 * c, 2 * c);
    for (const k of [1.14, 1.21]) { g.beginPath(); g.arc(c, c, R * k, 0, 2 * PI); g.strokeStyle = "rgba(255,236,238,.07)"; g.lineWidth = 1; g.stroke(); }
    arc(g, c, R, 0, 1, "rgba(255,236,238,.07)", 9);
    if (t > .005) {
      // Dégradé le long de la course (1,5 π sur un tour). Il commence un peu avant le départ : sinon le bout arrondi de
      // l'arc, qui déborde en arrière, reprend le blanc de la fin du tour et laisse une tache claire au départ.
      const back = .3, pos = (u) => (back + 1.5 * PI * u) / (2 * PI), fade = g.createConicGradient(ang(0) - back, c, c);
      fade.addColorStop(0, `rgba(${ER},0)`); fade.addColorStop(pos(0), `rgba(${ER},0)`); fade.addColorStop(pos(t * .55), EMBER);
      fade.addColorStop(pos(t), "#ffd2d7"); fade.addColorStop(1, "#ffd2d7");
      glow(g, EMBER, 18); arc(g, c, R, 0, t, fade, 9);
    }
    body(g, c, R * .7);
    g.beginPath(); g.arc(c, c, R * .58, 0, 2 * PI); g.strokeStyle = "rgba(255,236,238,.12)"; g.lineWidth = 1; g.stroke();
    const p = at(c, R * .47, ang(t));
    g.beginPath(); g.arc(...p, R * .055, 0, 2 * PI); g.fillStyle = BONE; glow(g, EMBER, 14); g.fill(); noGlow(g);
    star(g, c, c, R * .12, 0, `rgba(255,236,238,${.35 + .6 * t})`, 4 + 10 * t);
  },
  braise(g, c, R, t) {
    const N = 24, gap = 1.5 * PI / N * .14;
    for (let i = 0; i < N; i++) {
      const u = (i + 1) / N, lit = i / N < t, a0 = ang(i / N) + gap, a1 = ang(u) - gap;
      g.beginPath(); g.arc(c, c, R * 1.07, a0, a1); g.arc(c, c, R * .87, a1, a0, true); g.closePath();
      const heat = `hsl(${HUE - 3 + 30 * u}, 92%, ${42 + 42 * u * u}%)`;
      if (lit) { g.fillStyle = heat; glow(g, heat, 4 + 10 * u); } else g.fillStyle = "rgba(255,236,238,.06)";
      g.fill(); noGlow(g);
    }
    body(g, c, R * .7);
    // Le charbon : des fissures qui tournent avec le bouton et rougeoient avec la valeur.
    g.save(); g.beginPath(); g.arc(c, c, R * .66, 0, 2 * PI); g.clip();
    g.strokeStyle = `rgba(255,${90 + 90 * t | 0},${60 + 50 * t | 0},${.12 + .75 * t})`; g.lineWidth = 1.2; g.lineJoin = "round"; glow(g, EMBER, 12 * t);
    for (let k = 0; k < 7; k++) {
      let a = ang(t) + k * 2.1 + .4, r = R * .14;
      g.beginPath(); g.moveTo(...at(c, r, a));
      for (let s = 0; s < 4; s++) { a += Math.sin(k * 3.7 + s * 5.1) * .35; r += R * .14; g.lineTo(...at(c, r, a)); }
      g.stroke();
    }
    noGlow(g); g.restore();
    g.beginPath(); g.arc(c, c, R * .16, 0, 2 * PI); g.fillStyle = "#0b0506"; g.fill(); g.strokeStyle = "rgba(255,236,238,.12)"; g.lineWidth = 1; g.stroke();
    line(g, at(c, R * .44, ang(t)), at(c, R * .64, ang(t)), BONE, 3, 10);
  },
  comete(g, c, R, t) {
    arc(g, c, R, 0, 1, "rgba(255,236,238,.08)", 1.4);
    for (let i = 0; i <= 8; i++) line(g, at(c, R * (i % 4 ? .9 : .86), ang(i / 8)), at(c, R * .93, ang(i / 8)), i / 8 <= t + 1e-6 ? "rgba(255,236,238,.55)" : "rgba(255,236,238,.18)", 1.2);
    const tail = Math.min(t, .42), S = 48;
    g.lineCap = "butt";
    for (let i = 0; i < S; i++) {
      const k = (i + 1) / S, u0 = t - tail * (1 - i / S), u1 = t - tail * (1 - k);
      g.beginPath(); g.arc(c, c, R, ang(u0), ang(u1) + .004);
      g.strokeStyle = toBone(k * k, k * k); g.lineWidth = 1 + 6 * k; g.stroke();
    }
    for (let j = 1; j < 12; j++) {
      const [x, y] = at(c, R * (1 + .09 * Math.sin(j * 7.7)), ang(t - tail * j / 12));
      g.fillStyle = `rgba(255,236,238,${.7 * (1 - j / 12)})`; g.fillRect(x, y, 1.6, 1.6);
    }
    const head = at(c, R, ang(t)), halo = g.createRadialGradient(...head, 0, ...head, R * .22);
    halo.addColorStop(0, "rgba(255,236,238,.55)"); halo.addColorStop(1, `rgba(${ER},0)`);
    g.fillStyle = halo; g.beginPath(); g.arc(...head, R * .22, 0, 2 * PI); g.fill();
    star(g, ...head, R * .11, ang(t), BONE, 14);
    body(g, c, R * .58);
    g.beginPath(); g.arc(c, c, R * .2, 0, 2 * PI); g.strokeStyle = "rgba(255,236,238,.14)"; g.lineWidth = 1; g.stroke();
    line(g, at(c, R * .22, ang(t)), at(c, R * .48, ang(t)), EMBER, 2.4, 8);
  },
  cadran(g, c, R, t) {
    g.font = `600 ${Math.round(R * .13)}px ${MONO}`; g.textAlign = "center"; g.textBaseline = "middle";
    for (let i = 0; i <= 10; i++) {
      const lit = i / 10 <= t + 1e-6;
      g.fillStyle = lit ? BONE : "rgba(255,236,238,.3)"; if (lit) glow(g, EMBER, 6);
      g.fillText(i, ...at(c, R * 1.18, ang(i / 10))); noGlow(g);
    }
    for (let i = 0; i <= 50; i++) {
      const u = i / 50, major = i % 5 === 0;
      line(g, at(c, R * (major ? .9 : .94), ang(u)), at(c, R * 1.01, ang(u)), u <= t + 1e-6 ? EMBER : "rgba(255,236,238,.22)", major ? 1.6 : 1, u <= t && major ? 6 : 0);
    }
    body(g, c, R * .82);
    for (let i = 0; i < 90; i++) line(g, at(c, R * .72, ang(t) + i * PI / 45), at(c, R * .8, ang(t) + i * PI / 45), i % 2 ? "rgba(0,0,0,.55)" : "rgba(255,236,238,.14)", 1.4);
    const cap = g.createRadialGradient(c - R * .22, c - R * .26, R * .02, c, c, R * .68);
    cap.addColorStop(0, "#4d2328"); cap.addColorStop(.55, "#1d0b0e"); cap.addColorStop(1, "#0b0506");
    g.beginPath(); g.arc(c, c, R * .68, 0, 2 * PI); g.fillStyle = cap; g.fill(); g.strokeStyle = "rgba(255,236,238,.16)"; g.lineWidth = 1; g.stroke();
    for (const k of [.2, .32, .44, .56]) { g.beginPath(); g.arc(c, c, R * k, 0, 2 * PI); g.strokeStyle = "rgba(255,236,238,.035)"; g.stroke(); }
    line(g, at(c, R * .16, ang(t)), at(c, R * .6, ang(t)), EMBER, 3, 8);
    g.beginPath(); g.arc(...at(c, R * .6, ang(t)), 2.4, 0, 2 * PI); g.fillStyle = BONE; g.fill();
  },
  iris(g, c, R, t) {
    arc(g, c, R, 0, 1, "rgba(255,236,238,.1)", 2);
    arc(g, c, R, 0, t, EMBER, 2.6, 12);
    star(g, ...at(c, R, ang(t)), R * .08);
    const Rb = R * .76, r0 = R * (.08 + .5 * t), N = 8, rot = t * PI / 2.5;
    body(g, c, R * .84);
    const light = g.createRadialGradient(c, c, 0, c, c, Rb);
    light.addColorStop(0, "#fff1f2"); light.addColorStop(.3, EMBER); light.addColorStop(1, "#3a0d12");
    g.beginPath(); g.arc(c, c, Rb, 0, 2 * PI); g.fillStyle = light; g.fill();
    // Les lames : chaque côté de l'ouverture se prolonge jusqu'au bord, comme un vrai diaphragme.
    const P = Array.from({ length: N }, (_, i) => at(0, r0, rot + i * 2 * PI / N));
    const toRim = ([px, py], [qx, qy]) => {
      let dx = qx - px, dy = qy - py; const n = Math.hypot(dx, dy); dx /= n; dy /= n;
      const b = px * dx + py * dy, s = -b + Math.sqrt(b * b - px * px - py * py + Rb * Rb);
      return [px + s * dx, py + s * dy];
    };
    g.save(); g.translate(c, c);
    for (let i = 0; i < N; i++) {
      const A = P[i], B = P[(i + 1) % N], C = P[(i + 2) % N], E1 = toRim(A, B), E2 = toRim(B, C);
      const a1 = Math.atan2(E1[1], E1[0]), d = ((Math.atan2(E2[1], E2[0]) - a1) % (2 * PI) + 3 * PI) % (2 * PI) - PI;
      g.beginPath(); g.moveTo(...B); g.lineTo(...E1);
      for (let s = 1; s <= 12; s++) g.lineTo(...at(0, Rb, a1 + d * s / 12));
      g.closePath();
      const shade = g.createLinearGradient(...B, ...at(0, Rb, a1 + d / 2));
      shade.addColorStop(0, i % 2 ? "#3a171c" : "#2b1115"); shade.addColorStop(1, "#0c0506");
      g.fillStyle = shade; g.shadowColor = "rgba(0,0,0,.7)"; g.shadowBlur = 6; g.fill(); noGlow(g);
      line(g, B, E1, "rgba(255,236,238,.2)", 1);
    }
    g.restore();
    g.beginPath(); g.arc(c, c, Rb, 0, 2 * PI); g.strokeStyle = "rgba(255,236,238,.5)"; g.lineWidth = 2; g.stroke();
  },
  lune(g, c, R, t) {
    arc(g, c, R * .95, 0, 1, "rgba(255,236,238,.3)", 1.5, 0, [1, 6]);
    arc(g, c, R * .95, 0, t, BONE, 1.8, 8);
    for (let i = 0; i < 5; i++) { const u = i / 4, lit = u <= t + 1e-6; star(g, ...at(c, R * 1.13, ang(u)), R * (i % 2 ? .035 : .055), 0, lit ? BONE : "rgba(255,236,238,.3)", lit ? 6 : 0); }
    star(g, ...at(c, R * .95, ang(t)), R * .07, 0, BONE, 10);
    const r = R * .64, k = 1 - 2 * t;
    g.beginPath(); g.arc(c, c, r + 3, 0, 2 * PI); g.fillStyle = "#070304"; g.fill();
    g.save(); g.translate(c, c);
    g.beginPath(); g.arc(0, 0, r, 0, 2 * PI); g.fillStyle = "#1a0b0d"; g.fill(); g.clip();
    // La partie éclairée : la moitié droite, puis le terminateur en demi-ellipse.
    g.beginPath(); g.arc(0, 0, r, -PI / 2, PI / 2); g.ellipse(0, 0, Math.abs(k) * r, r, 0, PI / 2, -PI / 2, k > 0);
    const lit = g.createRadialGradient(r * .3, -r * .3, r * .1, 0, 0, r * 1.1);
    lit.addColorStop(0, "#fff4f5"); lit.addColorStop(1, "#d79ba3");
    g.fillStyle = lit; glow(g, "rgba(255,236,238,.9)", 18); g.fill(); noGlow(g);
    for (const [x, y, s] of [[.25, -.3, .16], [-.3, .1, .12], [.1, .38, .1], [.48, .18, .07], [-.12, -.5, .08]]) {
      g.beginPath(); g.arc(x * r, y * r, s * r, 0, 2 * PI); g.fillStyle = "rgba(120,30,42,.22)"; g.fill();
    }
    g.restore();
    g.beginPath(); g.arc(c, c, r, 0, 2 * PI); g.strokeStyle = "rgba(255,236,238,.18)"; g.lineWidth = 1; g.stroke();
  },
  pulsar(g, c, R, t) {
    const N = 44;
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1), h = .25 + .75 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * .63)), lit = t > 0 && u <= t + 1e-6;
      const col = lit ? `hsl(${HUE - 1 + 16 * h}, 92%, ${52 + 36 * h * u}%)` : "rgba(255,236,238,.14)";
      line(g, at(c, R * .8, ang(u)), at(c, R * (.84 + .3 * h), ang(u)), col, 2.2, lit ? 8 : 0);
    }
    body(g, c, R * .7);
    const gloss = g.createLinearGradient(c, c - R * .66, c, c - R * .05);
    gloss.addColorStop(0, "rgba(255,236,238,.16)"); gloss.addColorStop(1, "rgba(255,236,238,0)");
    g.beginPath(); g.ellipse(c, c - R * .3, R * .48, R * .3, 0, 0, 2 * PI); g.fillStyle = gloss; g.fill();
    for (const k of [.1, .17, .24]) { g.beginPath(); g.arc(c, c, R * k, 0, 2 * PI); g.strokeStyle = `rgba(${ER},${.5 - k * 1.5})`; g.lineWidth = 1; g.stroke(); }
    const p = at(c, R * .5, ang(t));
    g.beginPath(); g.arc(...p, R * .065, 0, 2 * PI); g.fillStyle = EMBER; glow(g, EMBER, 16); g.fill(); noGlow(g);
    g.beginPath(); g.arc(...p, R * .025, 0, 2 * PI); g.fillStyle = BONE; g.fill();
  },
  facette(g, c, R, t) {
    for (let i = 0; i <= 8; i++) {
      const u = i / 8, lit = u <= t + 1e-6, s = R * (i % 4 ? .045 : .065);
      g.save(); g.translate(...at(c, R * 1.08, ang(u))); g.rotate(ang(u) + PI / 4);
      g.fillStyle = lit ? EMBER : "rgba(255,236,238,.22)"; if (lit) glow(g, EMBER, 8);
      g.fillRect(-s / 2, -s / 2, s, s); g.restore();
    }
    arc(g, c, R * .96, 0, t, EMBER, 1.6, 8);
    // Une pierre taillée : couronne de huit facettes éclairées d'en haut à gauche, table au centre.
    const N = 8, a0 = ang(t), V = (r, i) => at(c, r, a0 + i * 2 * PI / N);
    g.beginPath(); for (let i = 0; i < N; i++) g.lineTo(...V(R * .86, i)); g.closePath();
    g.fillStyle = "#0b0506"; g.shadowColor = "rgba(0,0,0,.85)"; g.shadowBlur = R * .2; g.shadowOffsetY = R * .06; g.fill(); g.shadowOffsetY = 0; noGlow(g);
    for (let i = 0; i < N; i++) {
      const b = .5 + .5 * Math.cos(a0 + (i + .5) * 2 * PI / N + .75 * PI);
      g.beginPath(); g.moveTo(...V(R * .86, i)); g.lineTo(...V(R * .86, i + 1)); g.lineTo(...V(R * .44, i + 1)); g.lineTo(...V(R * .44, i)); g.closePath();
      g.fillStyle = `rgb(${24 + 110 * b | 0},${9 + 34 * b | 0},${12 + 38 * b | 0})`; g.fill();
      g.strokeStyle = "rgba(255,220,225,.16)"; g.lineWidth = 1; g.stroke();
    }
    const table = g.createRadialGradient(c - R * .14, c - R * .16, R * .02, c, c, R * .48);
    table.addColorStop(0, "#5c1e26"); table.addColorStop(1, "#1a090c");
    g.beginPath(); for (let i = 0; i < N; i++) g.lineTo(...V(R * .44, i)); g.closePath();
    g.fillStyle = table; g.fill(); g.strokeStyle = "rgba(255,236,238,.28)"; g.stroke();
    line(g, V(R * .44, 0), V(R * .86, 0), BONE, 2, 10);
    star(g, ...V(R * .86, 0), R * .07);
  },
  vortex(g, c, R, t) {
    arc(g, c, R, 0, 1, "rgba(255,236,238,.08)", 2);
    const S = 48; glow(g, EMBER, 8); g.lineCap = "round";
    for (let i = 0; i < S * t; i++) {
      const u0 = i / S, u1 = Math.min(t, (i + 1) / S);
      g.beginPath(); g.arc(c, c, R, ang(u0), ang(u1));
      g.strokeStyle = `hsl(${HUE - 3 + 12 * u1}, 88%, ${48 + 40 * u1 * u1}%)`; g.lineWidth = 1 + 6 * u1; g.stroke();
    }
    noGlow(g);
    body(g, c, R * .72);
    g.save(); g.beginPath(); g.arc(c, c, R * .7, 0, 2 * PI); g.clip();
    // Six bras en spirale qui finissent tous sur la valeur ; le premier, rouge, sert d'aiguille.
    for (let arm = 5; arm >= 0; arm--) {
      g.beginPath();
      for (let s = 0; s <= 40; s++) { const f = s / 40; g.lineTo(...at(c, R * (.08 + .62 * f), ang(t) + arm * PI / 3 - (1 - f) * 2.4)); }
      g.strokeStyle = arm ? "rgba(255,236,238,.14)" : EMBER; g.lineWidth = arm ? 1.2 : 2.4; if (!arm) glow(g, EMBER, 10);
      g.stroke(); noGlow(g);
    }
    g.restore();
    g.beginPath(); g.arc(c, c, R * .1, 0, 2 * PI); g.fillStyle = "#000"; g.fill();
    g.strokeStyle = BONE; g.lineWidth = 1.5; glow(g, BONE, 10); g.stroke(); noGlow(g);
  },
  abime(g, c, R, t) {
    arc(g, c, R * 1.12, 0, 1, "rgba(255,236,238,.12)", 1.2);
    arc(g, c, R * 1.12, 0, t, BONE, 1.6, 8);
    const well = g.createRadialGradient(c, c, 0, c, c, R);
    well.addColorStop(0, "#000"); well.addColorStop(.7, "#12070a"); well.addColorStop(1, "#220c10");
    g.beginPath(); g.arc(c, c, R * 1.02, 0, 2 * PI); g.fillStyle = well; g.fill();
    // Les anneaux plus profonds se décalent vers la valeur : on regarde le fond du puits de biais.
    const a = ang(t), N = 8;
    for (let i = 0; i < N; i++) {
      const f = i / (N - 1), lit = t > 0 && f <= t + 1e-6;
      g.beginPath(); g.arc(...at(c, R * .14 * f, a), R * (.96 - .82 * f), 0, 2 * PI);
      g.strokeStyle = lit ? `rgba(${ER},${1 - .55 * f})` : `rgba(255,236,238,${.16 - .1 * f})`; g.lineWidth = 1.8 - f;
      if (lit) glow(g, EMBER, 10 - 6 * f); g.stroke(); noGlow(g);
    }
    star(g, ...at(c, R * .14, a), R * .07, 0, `rgba(255,236,238,${.3 + .7 * t})`, 4 + 12 * t);
    star(g, ...at(c, R * 1.12, a), R * .08);
  },
};

const MODELES = [
  ["orbite", "Orbite", .5], ["epine", "Épine", .66], ["etoile", "Étoile", .74], ["spectre", "Spectre", .82], ["viseur", "Viseur", .6],
  ["eclipse", "Éclipse", .7], ["constellation", "Constellation", .62], ["ronce", "Ronce", .7], ["nova", "Nova", .72], ["sceau", "Sceau", .8],
  ["halo", "Halo", .7], ["braise", "Braise", .7], ["comete", "Comète", .58], ["cadran", "Cadran", .82], ["iris", "Iris", .84],
  ["lune", "Lune", .67], ["pulsar", "Pulsar", .7], ["facette", "Facette", .86], ["vortex", "Vortex", .72], ["abime", "Abîme", 1.02],
].map(([id, name, size]) => ({ id, name, size }));
window.PotardsDessins = {
  MODELES,
  draw(g, id, c, R, t, accent) { setAccent(accent); DRAW[id](g, c, R, t); setAccent(); },
};
})();
