// Changer de rubrique dans le menu : la lumière quitte l'ancienne case, traverse celles du milieu, puis se répand dans la
// nouvelle depuis le point cliqué. Les cases gardent leur forme et leurs couleurs : tout s'efface à la fin.
// `render` refait tout le menu : `eclairer` est appelé après chaque dessin, et reprend l'animation là où elle en était.
const LENGTH = 950, ease = 'cubic-bezier(.2, .8, .2, 1)';
const nameOf = (el) => el.querySelector('.name')?.textContent;
let chosen = null, seen = false, trip = null, press = null;
addEventListener('pointerdown', (event) => { press = { x: event.clientX, y: event.clientY, at: event.timeStamp }; }, { capture: true, passive: true });

export function eclairer() {
  const menu = document.querySelector('.sidebar'), active = menu?.querySelector('.nav-item.active'), name = active ? nameOf(active) : null;
  if (name !== chosen) {
    const from = chosen; chosen = name; trip = null;
    if (name && seen) {
      const clock = new Animation(new KeyframeEffect(null, null, LENGTH), document.timeline); clock.pause();
      const mine = trip = { from, clock, held: [clock], press: press && performance.now() - press.at < 700 ? press : null };
      // Tout part une fois la nouvelle page affichée : un PC occupé joue l'animation un peu plus tard, il ne la saute pas.
      requestAnimationFrame(() => requestAnimationFrame(() => { mine.held.forEach((a) => a.play()); mine.held = null; }));
    }
  }
  if (menu) seen = true;
  if (trip && trip.clock.playState !== 'finished') play(menu, active);
}

function play(menu, active) {
  const now = trip.clock.currentTime ?? 0, run = (el, frames, options) => { const a = el.animate(frames, { easing: ease, fill: 'both', ...options }); a.currentTime = now; if (trip.held) { a.pause(); trip.held.push(a); } if (el.matches('.lueur')) a.onfinish = () => el.remove(); };
  const items = [...menu.querySelectorAll('.nav-item, .menu-toggle')], old = items.find((el) => el !== active && nameOf(el) === trip.from);
  const middle = (el) => { const b = el.getBoundingClientRect(); return b.top + b.height / 2; };
  // L'ancienne case a disparu (le menu se replie en entrant dans un outil) : la lumière part du point cliqué.
  const end = middle(active), start = trip.start ??= old ? middle(old) : trip.press?.y ?? end + 120, down = Math.sign(end - start) || 1;
  const travel = Math.min(250, Math.max(150, 130 + Math.abs(end - start) * 0.25)), arrival = travel * 0.7;
  document.querySelector('.shell')?.style.setProperty('--sens', down); // la page arrive du même côté que la lumière

  /** Une tache de lumière ronde dans une case, centrée en (x, y) ; elle couvre toute la case à l'échelle 1. */
  const spot = (el, x, y) => {
    const b = el.getBoundingClientRect(), r = 1.18 * Math.hypot(Math.max(x, b.width - x), Math.max(y, b.height - y)), dot = document.createElement('i');
    dot.className = 'lueur'; Object.assign(dot.style, { left: `${x - r}px`, top: `${y - r}px`, width: `${2 * r}px`, height: `${2 * r}px` }); el.append(dot); return dot;
  };
  const box = active.getBoundingClientRect(), hit = trip.press && trip.press.x > box.left && trip.press.x < box.right && trip.press.y > box.top && trip.press.y < box.bottom;
  const x = hit ? trip.press.x - box.left : old ? Math.min(26, box.width / 2) : box.width / 2, y = hit ? trip.press.y - box.top : old ? box.height / 2 : down > 0 ? 0 : box.height;

  if (old) {
    const b = old.getBoundingClientRect();
    run(old, { borderColor: ['rgba(var(--acc-hi), .75)', 'var(--line)'], boxShadow: ['0 0 0 1px rgba(var(--acc-hi),.5) inset, 0 0 36px rgba(var(--acc),.28), 0 18px 40px rgba(0,0,0,.5)', 'var(--glass-shadow)'] }, { duration: 320, fill: 'none' });
    run(spot(old, Math.min(x, b.width), down > 0 ? b.height : 0), [{ transform: 'scale(1)', opacity: 0 }, { transform: 'scale(.82)', opacity: 0.8, offset: 0.22 }, { transform: 'scale(.05)', opacity: 0 }], { duration: 300, easing: 'cubic-bezier(.4, 0, .6, 1)' });
  }
  for (const el of items) {
    if (el === active || el === old) continue;
    const m = middle(el), k = (m - start) / (end - start || 1); if (k <= 0 || k >= 1) continue;
    const sweep = document.createElement('i'); sweep.className = 'lueur passage'; el.append(sweep);
    run(sweep, [{ transform: `translateY(${-100 * down}%)`, opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: `translateY(${100 * down}%)`, opacity: 0 }], { duration: 240, delay: Math.max(0, travel * k - 60), easing: 'linear' });
    run(el, { borderColor: ['var(--line)', 'rgba(var(--acc-hi), .7)', 'var(--line)'] }, { duration: 280, delay: Math.max(0, travel * k - 60), easing: 'ease-in-out', fill: 'none' });
  }
  run(active, [{ borderColor: 'var(--line)', boxShadow: 'var(--glass-shadow)' }, {}], { duration: 360, delay: arrival, fill: 'backwards' });
  run(active, { scale: ['1', '1.025', '1'] }, { duration: 460, delay: arrival, fill: 'none' });
  run(spot(active, x, y), [{ transform: 'scale(.04)', opacity: 0 }, { opacity: 1, offset: 0.12 }, { transform: 'scale(1)', opacity: 0.85, offset: 0.62, easing: 'ease-out' }, { transform: 'scale(1)', opacity: 0 }], { duration: LENGTH - arrival, delay: arrival, easing: 'cubic-bezier(.25, .6, .3, 1)' });
  const ico = active.querySelector('.ico');
  if (ico) run(ico, [{ transform: 'scale(.72)', opacity: 0.35 }, { transform: 'scale(1.16)', opacity: 1, offset: 0.5 }, { transform: 'none', opacity: 1 }], { duration: 420, delay: arrival, fill: 'backwards' });
}

/** À l'ouverture de l'application : la lumière descend dans toutes les cases du menu, l'une après l'autre. */
export function cascade() {
  document.querySelectorAll('.sidebar .nav-item').forEach((el, i) => {
    const sweep = document.createElement('i'), delay = i * 45; sweep.className = 'lueur passage'; el.append(sweep);
    sweep.animate([{ transform: 'translateY(-100%)', opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: 'translateY(100%)', opacity: 0 }], { duration: 380, delay, fill: 'both' }).onfinish = () => sweep.remove();
    el.animate({ borderColor: ['rgba(var(--acc-hi), .7)'], offset: [0.4] }, { duration: 420, delay, easing: 'ease-in-out' });
  });
}
