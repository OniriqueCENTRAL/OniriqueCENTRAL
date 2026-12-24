// LA RELÈVE : ONIRIQUE RISER prend sa retraite, ONIRIQUE SLIDE FX le remplace, gratuit (server/src/releve.js). L'annonce
// joue une fois par compte sur ce PC, dans le décor du cadeau de Noël : la montée de RISER grandit barre par barre, la tête
// de lecture la traverse et la change en zones d'effets, l'interface de SLIDE FX apparaît, le tampon OFFERT tombe.
import { h } from './ui.js';
import { sky } from './neige.js';

const BARS = 72;
// Les zones de SLIDE FX, à leurs couleurs dans le plugin : début et fin en barres.
const ZONES = [
  { a: 3, b: 13, name: 'REVERSE', c: [255, 142, 160] }, { a: 15, b: 25, name: 'GLITCH', c: [178, 209, 78] },
  { a: 28, b: 39, name: 'BURN', c: [255, 107, 64] }, { a: 42, b: 51, name: 'ANGEL', c: [222, 200, 168] },
  { a: 53, b: 59, name: 'THROW', c: [130, 160, 235] }, { a: 61, b: 71, name: 'DEMON', c: [229, 56, 74] },
];
const clamp = (v) => Math.max(0, Math.min(1, v));
const out = (k) => 1 - Math.pow(1 - clamp(k), 3);
const back = (k) => { k = clamp(k) - 1; return 1 + 2.4 * k * k * k + 1.4 * k * k; };
/** Une forme d'onde toujours la même : pas de hasard, l'annonce est identique partout. */
const wobble = (i) => 0.5 + 0.5 * Math.sin(i * 1.7) * Math.cos(i * 0.53 + 1.2);
const RISE = Array.from({ length: BARS }, (_, i) => 0.03 + Math.pow(i / (BARS - 1), 2.1) * (0.8 + 0.2 * wobble(i)));
const VOICE = Array.from({ length: BARS }, (_, i) => (0.28 + 0.5 * wobble(i * 1.31 + 4)) * (0.72 + 0.28 * Math.sin(i * 0.23 + 0.6)));

// La mise en scène, en millisecondes.
const RISE_AT = 700, SWEEP_AT = 2900, SWEEP = 1700, SHOT_AT = SWEEP_AT + SWEEP + 650, STAMP_AT = SHOT_AT + 900, TITLE_AT = STAMP_AT + 420;

/** Dessine la scène au temps t ; tout se lit dans t, rien n'est gardé d'une image à l'autre. */
function draw(x, w, hgt, t) {
  x.clearRect(0, 0, w, hgt);
  const pad = w * 0.045, inner = w - pad * 2, step = inner / BARS, bar = Math.max(2, step * 0.52), mid = hgt * 0.56, half = hgt * 0.36;
  const head = clamp((t - SWEEP_AT) / SWEEP), e = head < 0.5 ? 2 * head * head : 1 - Math.pow(-2 * head + 2, 2) / 2, at = e * (BARS + 2) - 1;
  // Les zones, derrière les barres : chacune s'ouvre quand la tête de lecture l'atteint.
  for (const z of ZONES) {
    const since = clamp((at - z.a) / (z.b - z.a));
    if (since <= 0) continue;
    const x0 = pad + z.a * step - step * 0.2, x1 = x0 + (z.b - z.a + 0.4) * step * since, [r, g, b] = z.c;
    x.fillStyle = `rgba(${r}, ${g}, ${b}, .17)`;
    x.beginPath(); x.roundRect(x0, hgt * 0.1, x1 - x0, hgt * 0.84, 7); x.fill();
    x.fillStyle = `rgba(${r}, ${g}, ${b}, .92)`;
    x.beginPath(); x.roundRect(x0, hgt * 0.1, x1 - x0, hgt * 0.085, [7, 7, 0, 0]); x.fill();
    if (since === 1) {
      x.fillStyle = 'rgba(16, 7, 9, .92)';
      x.font = `700 ${Math.max(8, hgt * 0.046)}px "Hanken Grotesk", sans-serif`; x.textBaseline = 'middle';
      x.fillText(z.name, x0 + 6, hgt * 0.146, x1 - x0 - 8);
    }
  }
  for (let i = 0; i < BARS; ++i) {
    const born = back((t - RISE_AT - i * 17) / 520);
    if (t < RISE_AT + i * 17) continue;
    const turned = out((at - i) / 5), k = (RISE[i] * (1 - turned) + VOICE[i] * turned) * born;
    // Au passage de la tête, la barre bondit.
    const near = head > 0 && head < 1 ? Math.max(0, 1 - Math.abs(at - i) / 3) : 0, tall = Math.max(1.5, half * (k + near * 0.22));
    const zone = ZONES.find((z) => i >= z.a && i < z.b), to = zone ? zone.c : [150, 96, 104], from = [229, 56 + 40 * (1 - i / BARS), 74 + 40 * (1 - i / BARS)];
    const c = from.map((v, n) => Math.round(v + (to[n] - v) * turned));
    x.fillStyle = `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${(0.45 + 0.55 * Math.max(turned, i / BARS)).toFixed(2)})`;
    x.beginPath(); x.roundRect(pad + i * step + (step - bar) / 2, mid - tall, bar, tall * 2, bar / 2); x.fill();
  }
  if (head > 0 && head < 1) {
    const px = pad + (at + 0.5) * step, glow = x.createLinearGradient(px - 60, 0, px, 0);
    glow.addColorStop(0, 'rgba(255, 231, 163, 0)'); glow.addColorStop(1, 'rgba(255, 231, 163, .34)');
    x.fillStyle = glow; x.fillRect(px - 60, hgt * 0.06, 60, hgt * 0.9);
    x.fillStyle = '#fff6e0'; x.fillRect(px - 1, hgt * 0.06, 2, hgt * 0.9);
    x.beginPath(); x.moveTo(px - 7, hgt * 0.04); x.lineTo(px + 7, hgt * 0.04); x.lineTo(px, hgt * 0.1); x.fill();
  }
}

/**
 * L'annonce, si le serveur la propose à ce compte et qu'il ne l'a pas encore vue sur ce PC. news : state.data.me.releve ;
 * media(chemin) → l'image (data:) ; open(productId) : la fiche du plugin. Rend une promesse tenue à la fermeture, ou null
 * si rien n'est joué.
 */
export function showReleve(news, userId, { media, open }) {
  if (!news || document.querySelector('.noel')) return null;
  const key = 'onirique.releve.seen', value = `${news.id}:${userId}`;
  try {
    if (localStorage.getItem(key) === value) return null;
    localStorage.setItem(key, value);
  } catch { return null; }

  return new Promise((done) => {
    const short = (name) => name.replace(/^ONIRIQUE\s+/i, '');
    const canvas = h('canvas', { class: 'noel-sky', 'aria-hidden': 'true' });
    const stage = h('canvas', { class: 'releve-stage', 'aria-hidden': 'true' });
    const shot = h('div', { class: 'releve-shot' });
    const stamp = h('span', { class: 'noel-stamp releve-stamp' }, 'OFFERT');
    const thanks = h('p', { class: 'releve-thanks' }, 'Merci pour toutes ces montées.');
    const frame = h('div', { class: 'releve-frame' }, stage, thanks, shot);
    const first = h('div', { class: 'releve-line' }, h('p', { class: 'noel-kicker' }, 'Une page se tourne'),
      h('p', { class: 'releve-bye' }, `${news.old} prend sa retraite`));
    const letters = [...short(news.name)].map((c) => h('span', null, c === ' ' ? '\u00a0' : c));
    const title = h('h2', { class: 'releve-title', 'aria-label': news.name, 'data-no-translate': '' }, ...letters);
    const second = h('div', { class: 'releve-line' }, h('p', { class: 'noel-kicker' }, 'Pour les fêtes, voici la relève'), title);
    const text = h('p', { class: 'noel-text' }, `Dessine tes effets directement sur ta voix : 14 effets, montées inversées comprises. ${news.name} est gratuit, pour tout le monde.`);
    const keep = h('p', { class: 'releve-keep' }, `Les montées déjà créées avec ${news.old} restent dans tes sessions, à leur place.`);
    const timers = [];
    let closed = false, raf = 0, fx = null;
    const later = (ms, fn) => timers.push(setTimeout(fn, ms));
    const close = () => {
      if (closed) return;
      closed = true;
      timers.forEach(clearTimeout); cancelAnimationFrame(raf);
      removeEventListener('keydown', onKey); removeEventListener('resize', size);
      root.style.pointerEvents = 'none';
      root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400, easing: 'ease', fill: 'forwards' });
      setTimeout(() => { fx?.stop(); root.remove(); done(); }, 420);
    };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const see = h('button', { class: 'btn primary', type: 'button', onclick: () => { close(); open(news.productId); } }, `Découvrir ${short(news.name)}`);
    const actions = h('div', { class: 'noel-actions' }, h('button', { class: 'btn quiet', type: 'button', onclick: close }, 'Plus tard'), see);
    const card = h('div', { class: 'noel-card releve-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': `${news.name} remplace ${news.old}` },
      h('div', { class: 'releve-head' }, first, second), h('div', { class: 'releve-box' }, frame, stamp), text, keep, actions);
    const root = h('div', { class: 'noel' }, canvas, card);
    document.body.append(root);
    addEventListener('keydown', onKey);
    if (news.image) media(news.image, 1280).then((src) => shot.append(h('img', { src, alt: '' }))).catch(() => {});
    fx = sky(canvas, { flakes: 70 });

    const x = stage.getContext('2d');
    let w = 0, hgt = 0, dpr = 1;
    const size = () => { dpr = Math.min(1.5, devicePixelRatio || 1); w = stage.clientWidth; hgt = stage.clientHeight; stage.width = Math.round(w * dpr); stage.height = Math.round(hgt * dpr); };
    size(); addEventListener('resize', size);
    const t0 = performance.now();
    let last = 0;
    const tick = (now) => {
      const t = now - t0;
      if (closed || t > SHOT_AT + 1000) return; // l'image du plugin a pris la place : plus rien à dessiner
      raf = requestAnimationFrame(tick);
      if (now - last < 14) return;
      last = now;
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(x, w, hgt, t);
    };
    raf = requestAnimationFrame(tick);

    // Web Animations, comme le cadeau : joue aussi quand Windows a coupé les animations.
    const SPRING = 'cubic-bezier(.2, 1.4, .3, 1)', SMOOTH = 'cubic-bezier(.2, .8, .2, 1)';
    const play = (el, frames, delay, duration, easing = SMOOTH, extra = {}) => el.animate(frames, { delay, duration, easing, fill: 'both', ...extra });
    const rise = (el, delay, duration = 600) => play(el, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], delay, duration);
    play(root, [{ opacity: 0 }, { opacity: 1 }], 0, 450);
    play(frame, [{ opacity: 0, transform: 'translateY(26px) scale(.94)' }, { opacity: 1, transform: 'none' }], 200, 800);
    rise(first, 380);
    rise(thanks, 1750, 500);
    play(thanks, [{ opacity: 1 }, { opacity: 0 }], SWEEP_AT - 100, 300, 'ease', { fill: 'forwards' });
    play(first, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-14px)' }], SWEEP_AT + 200, 450, 'ease', { fill: 'forwards' });
    play(second.firstChild, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], SWEEP_AT + 700, 600);
    play(shot, [{ opacity: 0, transform: 'scale(1.06)' }, { opacity: 1, transform: 'none' }], SHOT_AT, 900);
    play(shot, [{ transform: 'translateX(-120%)' }, { transform: 'translateX(120%)' }], SHOT_AT + 350, 1300, 'ease', { pseudoElement: '::after' });
    play(stamp, [{ opacity: 0, transform: 'scale(2.6) rotate(-14deg)' }, { opacity: 1, transform: 'scale(.92) rotate(-7deg)', offset: 0.6 }, { opacity: 1, transform: 'scale(1) rotate(-7deg)' }],
      STAMP_AT, 520, 'cubic-bezier(.2, 1.5, .4, 1)');
    letters.forEach((l, i) => play(l, [{ opacity: 0, transform: 'translateY(26px) scale(.6) rotate(-8deg)' }, { opacity: 1, transform: 'none' }], TITLE_AT + i * 50, 650, SPRING));
    later(STAMP_AT + 150, () => fx.burst(120, 0.5, 0.55, 1.2));
    later(STAMP_AT + 400, () => { fx.burst(80, 0.06, 1.02, 0.45, -1.15, 1.7); fx.burst(80, 0.94, 1.02, 0.45, -Math.PI + 1.15, 1.7); });
    rise(text, TITLE_AT + 700); rise(keep, TITLE_AT + 950); rise(actions, TITLE_AT + 1100);
    later(TITLE_AT + 1200, () => see.focus());
  });
}
