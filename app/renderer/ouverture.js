// L'OUVERTURE DE NOËL : du 24 décembre au 1er janvier inclus, l'application s'ouvre sur une guirlande qui s'allume, la neige
// et le logo, moins de trois secondes, puis la page apparaît. Un clic ou une touche la passe. La guirlande reste accrochée
// sous la barre de titre, fixe (rien ne tourne une fois l'ouverture finie). Le 2 janvier, tout disparaît de lui-même, sans
// mise à jour : hors de ces dates, ce fichier ne fait rien.
import { h } from './ui.js';
import { sky } from './neige.js';

const DEBUT = Date.parse('2026-12-24T00:00:00+01:00'), FIN = Date.parse('2027-01-02T00:00:00+01:00');
export const fetes = (at = Date.now()) => at >= DEBUT && at < FIN;

const SPRING = 'cubic-bezier(.2, 1.4, .3, 1)', SMOOTH = 'cubic-bezier(.2, .8, .2, 1)';
const play = (el, frames, delay, duration, easing = SMOOTH, extra = {}) => el.animate(frames, { delay, duration, easing, fill: 'both', ...extra });

/** Pose la guirlande pendant les fêtes, la retire après (appelée à chaque chargement). */
export function guirlande(at = Date.now()) {
  const here = document.querySelector('.guirlande');
  if (!fetes(at)) { here?.remove(); return null; }
  if (here) return here;
  const el = h('div', { class: 'guirlande', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
  document.body.append(el);
  return el;
}

/** Joue l'ouverture. Rend une promesse tenue quand la page est libre pour une autre animation (tout de suite hors des fêtes). */
export function ouverture() {
  if (!fetes()) return Promise.resolve();
  return new Promise((done) => {
    const start = () => {
      const lights = guirlande();
      const canvas = h('canvas', { class: 'noel-sky', 'aria-hidden': 'true' });
      const letters = [...'ONIRIQUE'].map((c) => h('span', null, c));
      const logo = h('img', { class: 'ouverture-sigil', src: 'assets/sigil.png', alt: '' });
      const name = h('div', { class: 'ouverture-name', 'data-no-translate': '' }, ...letters);
      const wish = h('p', { class: 'ouverture-wish' }, 'Joyeuses fêtes');
      const veil = h('div', { class: 'ouverture-veil' });
      const center = h('div', { class: 'ouverture-center' }, h('div', { class: 'ouverture-halo' }), logo, name, wish);
      const root = h('div', { class: 'ouverture', 'aria-hidden': 'true' }, veil, center);
      document.body.append(root, canvas);
      canvas.classList.add('over');
      const fx = sky(canvas, { flakes: 80 });
      let left = false, timer = 0;
      const leave = () => {
        if (left) return;
        left = true;
        clearTimeout(timer);
        removeEventListener('keydown', leave); root.removeEventListener('pointerdown', leave);
        root.style.pointerEvents = 'none';
        play(center, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(1.08)' }], 0, 420, 'ease');
        play(veil, [{ opacity: 1 }, { opacity: 0 }], 80, 620, 'ease');
        play(canvas, [{ opacity: 1 }, { opacity: 0 }], 2600, 1600, 'linear');
        play(lights, [{ transform: `translateY(${-drop}px)` }, { transform: 'none' }], 60, 700, SMOOTH, { fill: 'backwards' });
        lights.classList.remove('over');
        setTimeout(() => hang.cancel(), 60);
        fx.calm();
        setTimeout(() => { root.remove(); done(); }, 720);
        setTimeout(() => { fx.stop(); canvas.remove(); }, 4300);
      };
      const [wire, a, b] = lights.children;
      // Pendant l'ouverture, elle pend du haut de la fenêtre ; elle descend sous la barre de titre quand la page apparaît.
      const drop = lights.offsetTop;
      lights.classList.add('over');
      const hang = play(lights, [{ transform: `translateY(${-drop - 46}px)` }, { transform: `translateY(${-drop}px)` }], 60, 800, SPRING);
      play(a, [{ opacity: 0 }, { opacity: 1 }], 720, 160, 'steps(2)', { fill: 'backwards' });
      play(b, [{ opacity: 0 }, { opacity: 1 }], 980, 160, 'steps(2)', { fill: 'backwards' });
      // Trois clins d'œil, puis la guirlande reste allumée sans rien coûter.
      play(a, [{ opacity: 1 }, { opacity: 0.25 }, { opacity: 1 }], 2300, 1500, 'ease-in-out', { iterations: 3, fill: 'none' });
      play(b, [{ opacity: 0.25 }, { opacity: 1 }, { opacity: 0.25 }], 2300, 1500, 'ease-in-out', { iterations: 3, fill: 'none' });
      wire.style.opacity = '1';
      play(center.firstChild, [{ opacity: 0, transform: 'scale(.5)' }, { opacity: 1, transform: 'none' }], 200, 1300);
      play(logo, [{ opacity: 0, transform: 'scale(.55) rotate(-10deg)' }, { opacity: 1, transform: 'none' }], 260, 900, SPRING);
      letters.forEach((l, i) => play(l, [{ opacity: 0, transform: 'translateY(22px) scale(.8)' }, { opacity: 1, transform: 'none' }], 560 + i * 45, 620, SPRING));
      play(wish, [{ opacity: 0, transform: 'scaleX(1.25)' }, { opacity: 1, transform: 'none' }], 1080, 900);
      timer = setTimeout(leave, 2500);
      addEventListener('keydown', leave); root.addEventListener('pointerdown', leave);
    };
    // Lancée cachée (près de l'horloge) : l'ouverture attend que la fenêtre se montre.
    if (document.visibilityState === 'visible') return start();
    const shown = () => { if (document.visibilityState !== 'visible') return; document.removeEventListener('visibilitychange', shown); start(); };
    document.addEventListener('visibilitychange', shown);
  });
}
