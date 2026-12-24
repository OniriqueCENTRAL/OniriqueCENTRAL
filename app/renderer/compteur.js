// LE COMPTEUR DU CADEAU DE NOËL, dans la barre de titre : il descend jusqu'à l'heure où le serveur ouvre le cadeau
// (RELEVE.debut, server/src/releve.js), sans dire ce que c'est. À zéro il appelle `ouvert`, qui relit le catalogue ;
// quand le cadeau est vraiment là, il devient un bouton qui mène à lui. Ouverte après l'heure, l'application n'a pas de
// compteur : c'est l'annonce (releve.js) qui parle. Un seul texte change, une fois par seconde, et rien dans une fenêtre cachée.
import { h } from './ui.js';

const FIN = Date.parse('2026-12-24T20:00:00+01:00'), DEBUT = Date.parse('2026-12-24T00:00:00+01:00');
const CADEAU = 'onirique-slide-fx';
const deux = (n) => String(n).padStart(2, '0');
/** « 05:04:09 » : arrondi au-dessus, pour n'afficher zéro qu'à l'heure juste. */
export const reste = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${deux(Math.floor(s / 3600))}:${deux(Math.floor(s / 60) % 60)}:${deux(s % 60)}`; };

let el = null, label, digits, timer = 0, gift = null, ouvert = () => {}, voir = () => {};
export function brancher(actions) { ({ ouvert, voir } = actions); }

function tic() {
  clearTimeout(timer);
  const ms = FIN - Date.now();
  if (ms <= 0) {
    digits.remove();
    label.textContent = 'Ton cadeau arrive';
    // Chacun à son moment dans les vingt premières secondes : le serveur n'est pas appelé par tout le monde à la fois.
    timer = setTimeout(() => ouvert(), 3000 + Math.random() * 17000);
    return;
  }
  if (!document.hidden) digits.textContent = reste(ms);
  timer = setTimeout(tic, (ms % 1000) || 1000);
}
document.addEventListener('visibilitychange', () => { if (el && !document.hidden && Date.now() < FIN) tic(); });

/** Le compteur à poser dans la barre de titre, ou null. Toujours le même élément : la page se redessine sans le relancer. */
export function compteur(catalog) {
  if (!el) {
    const at = Date.now();
    if (at < DEBUT || at >= FIN) return null;
    label = h('span', { class: 'compteur-label' }, 'Cadeau de Noël');
    digits = h('b', { 'data-no-translate': '' });
    el = h('button', { class: 'compteur', type: 'button', disabled: true, onclick: () => gift && voir(gift.id) }, h('i', { 'aria-hidden': 'true' }), label, digits);
    tic();
  }
  gift = Date.now() >= FIN ? catalog?.products.find((p) => p.slug === CADEAU && !p.foundersOnly) : null;
  if (gift) { clearTimeout(timer); label.textContent = 'Ton cadeau est là'; el.disabled = false; el.classList.add('pret'); }
  return el;
}
