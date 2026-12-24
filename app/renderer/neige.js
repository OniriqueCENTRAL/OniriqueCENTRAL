// La neige et les confettis des fêtes : un seul canvas, partagé par l'ouverture (ouverture.js), l'annonce de la relève
// (releve.js) et l'ouverture de Noël (ouverture.js). Les flocons sont des images préparées une fois, 60 images par seconde au
// plus, et sur un PC qui peine le dessin s'allège tout seul : moins fin, puis moins de flocons, puis plus de neige du tout.

const COLORS = ['#e5384a', '#ff8e9a', '#f2c14e', '#ffe7a3', '#2fbf71', '#9be8bf', '#ffffff'];

function flocon(size, blur) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d'), r = size / 2, g = x.createRadialGradient(r, r, 0, r, r, r);
  g.addColorStop(0, 'rgba(255, 248, 249, 1)');
  g.addColorStop(blur, 'rgba(255, 244, 246, .82)');
  g.addColorStop(1, 'rgba(255, 244, 246, 0)');
  x.fillStyle = g; x.fillRect(0, 0, size, size);
  return c;
}

/** Lance la neige. flakes : nombre de flocons. Rend burst (confettis), calm (la neige finit de tomber, puis s'arrête) et stop. */
export function sky(canvas, { flakes: count = 90 } = {}) {
  const x = canvas.getContext('2d');
  const SPRITES = [flocon(16, 0.35), flocon(24, 0.25), flocon(48, 0.1)];
  const flakes = [], bits = [];
  let w = 0, hgt = 0, dpr = 1, most = 1.5, last = 0, frame = 0, alive = true, calming = false;
  let slow = 0, seen = 0, level = 0;
  const size = () => {
    dpr = Math.min(most, devicePixelRatio || 1);
    w = canvas.clientWidth; hgt = canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(hgt * dpr);
  };
  size();
  addEventListener('resize', size);
  // La profondeur : loin (petits, lents, nets), près (grands, rapides, flous et rares).
  for (let i = 0; i < count; ++i) {
    const z = Math.random(), near = z > 0.93;
    flakes.push({ x: Math.random(), y: Math.random(), d: near ? 14 + Math.random() * 16 : 2.5 + z * 5, v: near ? 80 + Math.random() * 40 : 16 + z * 42,
      s: Math.random() * 6.28, sway: near ? 0.02 : 0.006 + z * 0.006, a: near ? 0.22 : 0.35 + z * 0.5, img: SPRITES[near ? 2 : z > 0.5 ? 1 : 0] });
  }
  const burst = (n, fromX, fromY, spread = 1, aim = -Math.PI / 2, power = 1) => {
    if (level) n = Math.ceil(n / 2);
    for (let i = 0; i < n; ++i) {
      const a = aim + (Math.random() - 0.5) * 1.9 * spread, speed = (420 + Math.random() * 640) * power;
      bits.push({ x: fromX * w, y: fromY * hgt, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 14,
        wob: Math.random() * 6.28, sz: 5 + Math.random() * 7, color: COLORS[(Math.random() * COLORS.length) | 0], shape: Math.random() < 0.18 ? 'star' : Math.random() < 0.5 ? 'rect' : 'ribbon', life: 0 });
    }
  };
  const star = (r) => {
    x.beginPath();
    for (let k = 0; k < 8; ++k) { const rr = k % 2 ? r * 0.28 : r, t = k * Math.PI / 4; x.lineTo(Math.cos(t) * rr, Math.sin(t) * rr); }
    x.closePath(); x.fill();
  };
  const stop = () => { alive = false; cancelAnimationFrame(frame); removeEventListener('resize', size); };
  // Une seconde sous 40 images par seconde : un cran plus léger (trois au plus).
  const watch = (gap) => {
    if (gap > 0.2) return; // fenêtre qui revient au premier plan
    if (gap > 0.025) slow++;
    if (++seen < 45) return;
    if (slow > 28 && level < 3) {
      level++;
      if (level === 1) { most = 1; size(); } else if (level === 2) flakes.length = Math.min(flakes.length, 28); else flakes.length = 0;
    }
    seen = slow = 0;
  };
  const tick = (t) => {
    if (!alive) return;
    frame = requestAnimationFrame(tick);
    if (last && t - last < 14) return; // écrans à 120 ou 240 Hz : 60 images par seconde suffisent
    const gap = last ? (t - last) / 1000 : 0.016, dt = Math.min(0.05, gap); last = t;
    watch(gap);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, w, hgt);
    for (let i = flakes.length - 1; i >= 0; --i) {
      const f = flakes[i];
      f.y += f.v * dt / hgt; f.s += dt;
      if (f.y > 1.04) { if (calming) { flakes.splice(i, 1); continue; } f.y = -0.04; f.x = Math.random(); }
      x.globalAlpha = f.a;
      x.drawImage(f.img, (f.x + Math.sin(f.s) * f.sway) * w - f.d / 2, f.y * hgt - f.d / 2, f.d, f.d);
    }
    for (let i = bits.length - 1; i >= 0; --i) {
      const b = bits[i];
      b.life += dt; b.vy += 900 * dt; b.vx *= 1 - 1.6 * dt; b.vy *= 1 - 1.1 * dt; b.wob += dt * 9; b.rot += b.vr * dt;
      b.x += (b.vx + Math.sin(b.wob) * 40) * dt; b.y += b.vy * dt;
      if (b.y > hgt + 40 || b.life > 7) { bits.splice(i, 1); continue; }
      x.save(); x.translate(b.x, b.y); x.rotate(b.rot); x.fillStyle = b.color;
      x.globalAlpha = Math.min(1, (7 - b.life) / 1.5);
      if (b.shape === 'star') star(b.sz * 0.9);
      else if (b.shape === 'rect') { x.scale(1, Math.cos(b.wob)); x.fillRect(-b.sz / 2, -b.sz / 3, b.sz, b.sz * 0.66); }
      else { x.scale(Math.cos(b.wob), 1); x.fillRect(-b.sz * 0.15, -b.sz, b.sz * 0.3, b.sz * 2); }
      x.restore();
    }
    x.globalAlpha = 1;
    if (calming && !flakes.length && !bits.length) stop();
  };
  frame = requestAnimationFrame(tick);
  return { burst, stop, calm: () => { calming = true; } };
}
