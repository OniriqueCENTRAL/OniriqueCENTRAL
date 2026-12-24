// NOËL : l'animation du cadeau (VOCAL MINI offert du 25 au 31 décembre, server/src/noel.js), une fois par compte sur ce
// PC, à l'ouverture de l'application. Le plugin apparaît, son prix descend jusqu'à zéro, le tampon OFFERT tombe, JOYEUX
// NOËL s'allume et les confettis partent. Tout est dessiné ici (pas d'image à télécharger, à part la vignette du plugin).
import { h } from './ui.js';
import { sky } from './neige.js';

const euros = (cents) => (cents / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

/**
 * L'animation, si ce compte a reçu le cadeau et ne l'a pas encore vue sur ce PC. gift : state.data.me.noel ; userId : le
 * compte ; media(path) → l'image (data:) ; open(productId) : la fiche du plugin. Rend true si l'animation est lancée.
 */
export function showNoel(gift, userId, { media, open }) {
  if (!gift || document.querySelector('.noel')) return false;
  const seenKey = 'onirique.noel.seen', seenValue = `${gift.id}:${userId}`;
  try {
    if (localStorage.getItem(seenKey) === seenValue) return false;
    localStorage.setItem(seenKey, seenValue);
  } catch { return false; }

  const canvas = h('canvas', { class: 'noel-sky', 'aria-hidden': 'true' });
  const shot = h('div', { class: 'noel-shot' }, h('span', { class: 'noel-shot-name', 'data-no-translate': '' }, gift.name.replace(/^ONIRIQUE\s+/i, '')));
  const price = h('span', { class: 'noel-price', 'data-no-translate': '' }, euros(gift.priceCents));
  const was = h('s', { class: 'noel-was', 'data-no-translate': '' }, euros(gift.priceCents));
  const stamp = h('span', { class: 'noel-stamp' }, 'OFFERT');
  // Lettre par lettre pour l’entrée, mot par mot pour le retour à la ligne (jamais au milieu de NOËL).
  const words = ['JOYEUX', 'NOËL'].map((w) => h('span', { class: 'noel-word' }, ...[...w].map((c) => h('span', null, c))));
  const letters = words.flatMap((w) => [...w.children]);
  const title = h('h2', { class: 'noel-title', 'aria-label': 'Joyeux Noël' }, ...words);
  const kicker = h('p', { class: 'noel-kicker' }, 'Cadeau de Noël');
  const text = h('p', { class: 'noel-text' }, `${gift.name} est à toi, pour toujours : un cadeau de toute l’équipe ONIRIQUE. Il t’attend dans tes plugins, prêt à installer.`);
  const timers = [];
  let fx = null, closed = false;
  const later = (ms, fn) => timers.push(setTimeout(fn, ms));
  const close = () => {
    if (closed) return;
    closed = true;
    timers.forEach(clearTimeout);
    removeEventListener('keydown', onKey);
    // Les clics passent tout de suite à l’application ; le calque part à la fin du fondu, quoi qu’il arrive.
    root.style.pointerEvents = 'none';
    root.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(1.02)' }], { duration: 400, easing: 'ease', fill: 'forwards' });
    setTimeout(() => { fx?.stop(); root.remove(); }, 420);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const install = h('button', { class: 'btn primary', type: 'button', onclick: () => { close(); open(gift.productId); } }, `Installer ${gift.name.replace(/^ONIRIQUE\s+/i, '')}`);
  const thanks = h('button', { class: 'btn quiet', type: 'button', onclick: close }, 'Merci !');
  const actions = h('div', { class: 'noel-actions' }, thanks, install);
  const card = h('div', { class: 'noel-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Cadeau de Noël' },
    kicker, shot, h('div', { class: 'noel-prices' }, price, was, stamp), title, text, actions);
  const root = h('div', { class: 'noel' }, canvas, card);
  document.body.append(root);
  addEventListener('keydown', onKey);
  if (gift.image) media(gift.image).then((src) => shot.prepend(h('img', { src, alt: '' }))).catch(() => {});
  fx = sky(canvas);

  // La mise en scène, par l'API Web Animations : elle joue aussi quand Windows a coupé les animations (la règle « réduire
  // les animations » de styles.css ne touche que les animations CSS). Chaque élément reste caché jusqu'à son entrée.
  const SPRING = 'cubic-bezier(.2, 1.4, .3, 1)', SMOOTH = 'cubic-bezier(.2, .8, .2, 1)';
  const play = (el, frames, delay, duration, easing = SMOOTH, extra = {}) => el.animate(frames, { delay, duration, easing, fill: 'both', ...extra });
  const rise = (el, delay, duration = 600) => play(el, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], delay, duration);
  play(root, [{ opacity: 0 }, { opacity: 1 }], 0, 500);
  rise(kicker, 300);
  play(shot, [{ opacity: 0, transform: 'scale(.6) translateY(30px) rotate(-3deg)', filter: 'blur(10px)' }, { opacity: 1, transform: 'none', filter: 'none' }], 350, 1000, SPRING);
  play(shot, [{ transform: 'translateX(-120%)' }, { transform: 'translateX(120%)' }], 850, 1600, 'ease', { pseudoElement: '::after' });
  rise(price, 1450, 500);
  play(was, [{ opacity: 0 }, { opacity: 0.9 }], 1450, 500);
  const COUNT_AT = 1950, COUNT = 1900, STAMP_AT = COUNT_AT + COUNT;
  later(COUNT_AT, () => {
    const t0 = performance.now(), from = gift.priceCents;
    const step = (t) => {
      if (closed) return;
      const k = Math.min(1, (t - t0) / COUNT), e = 1 - Math.pow(1 - k, 3);
      price.textContent = euros(Math.round(from * (1 - e)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  play(price, [{ color: '#F4ECEC' }, { color: 'rgba(244, 236, 236, .35)' }], STAMP_AT, 400, 'ease');
  play(stamp, [{ opacity: 0, transform: 'scale(2.6) rotate(-14deg)' }, { opacity: 1, transform: 'scale(.92) rotate(-7deg)', offset: 0.6 }, { opacity: 1, transform: 'scale(1) rotate(-7deg)' }],
    STAMP_AT, 550, 'cubic-bezier(.2, 1.5, .4, 1)');
  later(STAMP_AT, () => fx.burst(140, 0.5, 0.62, 1.2));
  later(STAMP_AT + 260, () => { fx.burst(90, 0.06, 1.02, 0.45, -1.15, 1.7); fx.burst(90, 0.94, 1.02, 0.45, -Math.PI + 1.15, 1.7); });
  const TITLE_AT = STAMP_AT + 500;
  letters.forEach((l, i) => {
    play(l, [{ opacity: 0, transform: 'translateY(26px) scale(.6) rotate(-8deg)', filter: 'blur(6px)' }, { opacity: 1, transform: 'none', filter: 'none' }], TITLE_AT + i * 55, 700, SPRING);
    play(l, [{ textShadow: '0 0 18px rgba(229, 56, 74, .9), 0 0 42px rgba(242, 193, 78, .45)' }, { textShadow: '0 0 26px rgba(242, 193, 78, .95), 0 0 60px rgba(229, 56, 74, .6)' }],
      TITLE_AT + 1200 + i * 55, 2400, 'ease-in-out', { iterations: Infinity, direction: 'alternate', fill: 'none' });
  });
  rise(text, TITLE_AT + 900);
  rise(actions, TITLE_AT + 1050);
  later(TITLE_AT + 1100, () => install.focus());
  later(TITLE_AT + 2500, () => fx.burst(70, 0.2, 1.02, 0.5, -1.3, 1.6));
  later(TITLE_AT + 3200, () => fx.burst(70, 0.8, 1.02, 0.5, -Math.PI + 1.3, 1.6));
  return true;
}
