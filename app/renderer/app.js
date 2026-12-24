import { h, toast, eyebrow, button, attempt, led, navIcon, starKnob, ROLES, isStaff, hasPanel, defaultAvatar, modal, applyAccent, DEFAULT_ACCENT } from './ui.js';
import { authView, offlineView } from './views/auth.js';
import { libraryView, detailView, status } from './views/library.js';
import { licensesView } from './views/licenses.js';
import { subscriptionView } from './views/subscription.js';
import { accountView } from './views/account.js';
import { adminView, fillMissingDemos } from './views/admin.js';
import { supportView } from './views/support.js';
import { supportAdminView } from './views/support-admin.js';
import { clipsView } from './views/clips.js';
import { showReleve } from './releve.js';
import { brancher, compteur } from './compteur.js';
import { eclairer } from './lumiere.js';
import { guirlande, ouverture } from './ouverture.js';

const central = window.central;

/** État de l'application : `data` est la dernière réponse de `load`, `route` l'écran affiché. */
export const state = {
  data: null,
  offline: null,
  route: { name: 'plugins', id: null },
  busy: {},          // productId → { phase, ratio } pendant une installation
  adminTab: 'overview',
  update: null,      // version téléchargée, installée à la prochaine fermeture
};

export const call = (channel, ...args) => central.call(channel, ...args);

// Les écrans d'avant, pour « Retour » quand l'outil n'a plus de page d'avant (arrivé sur la carte depuis CLOUD…).
const past = [];
export function go(name, id = null, back = false) {
  if (!back && state.route.name !== name) past.push(state.route);
  if (past.length > 30) past.shift();
  state.route = { name, id };
  render();
  document.querySelector('.main')?.scrollTo(0, 0);
}

let lastLoad = 0, warmed = false;
export async function refresh() {
  try {
    state.data = await call('load');
    window.OniriqueI18n?.add(state.data.catalog?.en); // les fiches traduites par le serveur
    state.offline = null;
  } catch (error) {
    state.offline = error.message;
  }
  lastLoad = Date.now();
  render();
  // Quelques secondes après l'ouverture, CUT se prépare en fond (chez qui s'en sert) : il s'ouvrira sans attendre la page.
  if (state.data?.me?.user && !warmed) { warmed = true; setTimeout(() => call('tool:warm', window.OniriqueI18n?.lang).catch(() => {}), 8000); }
  fillMissingDemos();
  guirlande();
  showSurprises();
}

/** Les animations d'ouverture, une seule à la fois : l'ouverture de Noël, la relève de RISER, puis la
    fenêtre « nouveauté ». Qui part voir un plugin depuis l'une d'elles n'en voit pas d'autre derrière : ce sera la fois d'après. */
let opened = Promise.resolve(), surprising = false;
async function showSurprises() {
  if (surprising) return;
  surprising = true;
  try {
    await opened;
    const me = state.data?.me, user = me?.user?.id;
    if (!user) return;
    let left = false;
    const doors = { media: (path, width) => call('media', path, width), open: (id) => { left = true; go('plugins', id); } };
    await showReleve(me.releve, user, doors);
    if (!left) showNews();
  } finally { surprising = false; }
}

/** La fenêtre « nouveauté » (réglée dans le panel, la même que sur le site) : une fois par nouveauté, à l'ouverture,
    une fois connecté. Le bouton ouvre la fiche du plugin dans l'application. */
function showNews() {
  const p = state.data?.popup;
  if (!p || !p.id || !state.data.me || document.getElementById('overlay').hasChildNodes() || document.querySelector('.noel')) return;
  try {
    if (localStorage.getItem('onirique.popup.seen') === p.id) return;
    localStorage.setItem('onirique.popup.seen', p.id);
  } catch { return; }
  const product = p.slug ? state.data.catalog.products.find((x) => x.slug === p.slug) : null;
  const picture = h('div', { class: 'news-shot' });
  if (p.image) call('media', p.image, 1280).then((src) => picture.replaceChildren(h('img', { src, alt: p.title }))).catch(() => picture.remove());
  else picture.remove();
  modal(p.title, h('div', { class: 'news' }, picture, p.text ? h('p', { class: 'muted' }, p.text) : null),
    product ? [{ label: p.linkLabel || 'Découvrir', run: () => go('plugins', product.id) }] : [], p.kicker || 'Nouveauté');
}

//------------------------------------------------------------------------------
const icon = (path) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 10 10');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', path);
  svg.append(p);
  return svg;
};

/** Le globe de la langue, dessiné (une icône d'emoji ferait générique). */
export function globe(size = 13) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('class', 'lang-globe');
  svg.setAttribute('aria-hidden', 'true');
  for (const [tag, attrs] of [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z' }]]) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries({ ...attrs, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7 })) el.setAttribute(k, v);
    svg.append(el);
  }
  return svg;
}

/** FR | EN : français par défaut, anglais au choix (i18n.js, le même moteur que le site). La pastille ne se traduit pas. */
function langSwitch() {
  const i18n = window.OniriqueI18n;
  const current = i18n?.lang || 'fr';
  return h('div', { class: 'lang-switch', role: 'group', 'aria-label': 'Langue / Language', 'data-no-translate': '' },
    globe(),
    ...[['fr', 'FR', 'Français'], ['en', 'EN', 'English']].map(([code, label, title]) => h('button', {
      lang: code, title, 'aria-pressed': String(current === code),
      onclick: () => { if (i18n && current !== code) i18n.set(code); },
    }, label)));
}

/** L'étoile à quatre branches de la barre du haut, comme sur VOCALBOX. */
function titleStar() {
  const box = h('span', { class: 'sigil', 'aria-hidden': 'true' });
  box.innerHTML = '<svg viewBox="0 0 20 20" width="20" height="20"><path d="M10 0Q11.2 8.8 20 10Q11.2 11.2 10 20Q8.8 11.2 0 10Q8.8 8.8 10 0Z" fill="#FFECEE"/></svg>';
  return box;
}

//------------------------------------------------------------------------------ Paramètres : la couleur de l'application
// La couleur choisie colore toute l'application (et CUT, CLOUD, les fenêtres de confirmation) ; gardée sur ce PC.
const ACCENTS = [['#e5384a', 'Braise'], ['#ff6a3d', 'Corail'], ['#e8b33a', 'Or'], ['#22c28a', 'Émeraude'], ['#2bb8d6', 'Lagon'],
  ['#3d7bff', 'Océan'], ['#8b5cf6', 'Améthyste'], ['#e64aa8', 'Fuchsia'], ['#a3a3a3', 'Acier']];
// Gardée par main.js (store.js) ; une couleur choisie avant, restée dans le localStorage, y est reprise une fois.
const prefs = { ...central.prefs }; // copie : l'objet venu du preload est gelé
if (!prefs.accent) { try { prefs.accent = localStorage.getItem('onirique.accent') || undefined; } catch {} }
const savedAccent = () => prefs.accent || DEFAULT_ACCENT;
function setAccent(hex, keep = true) {
  const p = applyAccent(hex);
  if (keep) { prefs.accent = hex; central.setPref('accent', hex).catch(() => {}); }
  call('theme:accent', p).catch(() => {});
}
setAccent(savedAccent(), !central.prefs?.accent && !!prefs.accent);

// L'image de fond choisie dans les Paramètres (gardée sur ce PC), sous un voile qui garde les textes lisibles.
function setBackground(src) {
  const box = document.querySelector('.backdrop');
  box.style.background = src ? `linear-gradient(rgba(13, 8, 9, .68), rgba(13, 8, 9, .68)), url("${src}") center / cover no-repeat, var(--night)` : '';
}
call('settings:background').then(setBackground, () => {});

const gearIcon = () => {
  const box = h('span', { 'aria-hidden': 'true', style: { display: 'grid' } });
  box.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
  return box;
};
// Le micro des vocaux (messagerie et caméra de la WATCHPARTY), la sortie du son et la caméra : gardés par leur nom,
// '' pour ceux de l'ordinateur.
function audioPicker(kind, key, fallback) {
  const select = h('select', { 'aria-label': { audioinput: 'Micro', audiooutput: 'Sortie du son', videoinput: 'Caméra' }[kind] });
  const draw = (devices) => {
    const names = [...new Set(devices.filter((d) => d.kind === kind && d.label && !/^(default|communications)$/.test(d.deviceId)).map((d) => d.label))];
    const saved = prefs[key] || '';
    if (saved && !names.includes(saved)) names.push(saved);
    select.replaceChildren(h('option', { value: '' }, fallback), ...names.map((n) => h('option', { value: n, selected: n === saved },
      n + (devices.some((d) => d.label === n) ? '' : ' (débranché)'))));
  };
  // Sans autorisation du micro (ou de la caméra), les appareils n'ont pas de nom : on la demande une fois, sans rien enregistrer.
  (async () => {
    let devices = await navigator.mediaDevices.enumerateDevices();
    if (!devices.some((d) => d.kind === kind && d.label)) {
      const stream = await navigator.mediaDevices.getUserMedia(kind === 'videoinput' ? { video: true } : { audio: true }).catch(() => null);
      stream?.getTracks().forEach((t) => t.stop());
      devices = await navigator.mediaDevices.enumerateDevices();
    }
    draw(devices);
  })().catch(() => draw([]));
  select.addEventListener('change', () => { prefs[key] = select.value; central.setPref(key, select.value).catch(() => {}); });
  return select;
}

// Twitch et YouTube connectés dans l'application : leurs lecteurs, dans la WATCHPARTY, reconnaissent le compte et ses
// avantages (abonné à la chaîne ou Turbo, YouTube Premium : sans pub). Chacun selon son propre compte.
function accountsBox() {
  const box = h('div', { class: 'stack', style: { gap: '8px' } });
  const SITES = [['twitch', 'Twitch', 'abonné à la chaîne ou Turbo'], ['youtube', 'YouTube', 'YouTube Premium']];
  const draw = (st) => box.replaceChildren(...SITES.map(([name, label, perk]) => h('div', { class: 'row', style: { gap: '12px', 'align-items': 'center', 'justify-content': 'space-between' } },
    h('span', null, h('b', null, label), h('br'), h('span', { class: 'muted' }, st[name] ? `Connecté : sans pub si tu es ${perk}.` : `Pas connecté (sans pub si ${perk}).`)),
    button(st[name] ? 'Déconnecter' : 'Connecter', async () => {
      try { draw(await call(st[name] ? 'accounts:logout' : 'accounts:login', name)); } catch (error) { toast(error.message, true); }
    }, 'small quiet'))));
  draw({});
  call('accounts:state').then(draw, () => {});
  return box;
}

function openSettings() {
  const start = savedAccent();
  const custom = h('input', { type: 'color', value: start, 'aria-label': 'Couleur personnalisée', class: 'accent-custom' });
  const swatches = h('div', { class: 'accent-grid', role: 'radiogroup', 'aria-label': "Couleur de l'application" });
  const draw = (current) => swatches.replaceChildren(...ACCENTS.map(([hex, name]) => h('button', {
    type: 'button', role: 'radio', class: 'accent-swatch', 'aria-checked': String(current.toLowerCase() === hex), title: name,
    style: { '--swatch': hex }, onclick: () => { setAccent(hex); custom.value = hex; draw(hex); },
  }, h('i'), h('span', null, name))));
  draw(start);
  custom.addEventListener('input', () => { setAccent(custom.value); draw(custom.value); });
  // Le mini ROCKY qui construit les playlists dans CLOUD : réglé par compte (le serveur le garde, CLOUD le relit).
  const user = state.data?.me?.user;
  const rocky = user && h('input', { type: 'checkbox', checked: user.rocky !== false, 'aria-label': 'Animations de ROCKY' });
  rocky?.addEventListener('change', async () => {
    const on = rocky.checked;
    try { await call('api', 'POST', '/api/me/profile', { rocky: on }); user.rocky = on; }
    catch (error) { rocky.checked = !on; toast(error.message || 'Réglage non enregistré.', true); }
  });
  // Ouvrir la CENTRAL au démarrage de Windows : coupé tant qu'on ne le coche pas, réglé dans Windows (main.js).
  const atLogin = h('input', { type: 'checkbox', disabled: true, 'aria-label': 'Ouvrir la CENTRAL au démarrage de Windows' });
  call('settings:login').then((on) => { atLogin.checked = on; atLogin.disabled = false; }, () => {});
  atLogin.addEventListener('change', async () => {
    const on = atLogin.checked;
    atLogin.disabled = true;
    try { atLogin.checked = await call('settings:login', on); } catch (error) { atLogin.checked = !on; toast(error.message, true); }
    atLogin.disabled = false;
  });
  const bgButton = (label, action) => button(label, async () => {
    try { setBackground(await call('settings:background', action)); } catch (error) { toast(error.message, true); }
  }, 'small quiet');
  modal('Paramètres', h('div', { class: 'stack' },
    eyebrow('Démarrage'),
    h('label', { class: 'row', style: { gap: '12px', 'align-items': 'center' } }, atLogin,
      h('span', null, h('b', null, 'Ouvrir la CENTRAL au démarrage de Windows'), h('br'),
        h('span', { class: 'muted' }, 'Elle s’ouvre toute seule quand tu allumes le PC : tes clips sont prêts sans y penser.'))),
    eyebrow("Couleur de l'application"),
    h('p', { class: 'muted', style: { margin: 0 } }, 'Toute la CENTRAL prend cette couleur : boutons, voyants, lueurs, CUT et CLOUD compris.'),
    swatches,
    h('label', { class: 'row accent-own' }, custom, h('span', null, 'Une autre couleur…')),
    eyebrow('Image de fond'),
    h('p', { class: 'muted', style: { margin: 0 } }, "Une image de ce PC derrière toute la CENTRAL, voilée pour garder les textes lisibles. Elle reste sur ce PC."),
    h('div', { class: 'row', style: { gap: '10px' } }, bgButton('Choisir une image…', 'pick'), bgButton("Retirer l'image", 'remove')),
    eyebrow('Micro, casque et caméra'),
    h('p', { class: 'muted', style: { margin: 0 } }, 'Le micro de tes vocaux et de ta vignette dans la WATCHPARTY, où part le son de CLOUD, des messages et des pages d’écoute, et la caméra de la WATCHPARTY.'),
    h('label', { class: 'stack', style: { gap: '6px' } }, h('span', null, 'Micro'), audioPicker('audioinput', 'mic', 'Celui de l’ordinateur')),
    h('label', { class: 'stack', style: { gap: '6px' } }, h('span', null, 'Casque ou haut-parleurs'), audioPicker('audiooutput', 'speaker', 'Ceux de l’ordinateur')),
    h('label', { class: 'stack', style: { gap: '6px' } }, h('span', null, 'Caméra'), audioPicker('videoinput', 'camera', 'Celle de l’ordinateur')),
    eyebrow('WATCHPARTY sans pub'),
    h('p', { class: 'muted', style: { margin: 0 } }, 'Connecte tes comptes : les vidéos Twitch et YouTube de la WATCHPARTY appliquent tes avantages. Les autres voient selon leur propre compte.'),
    accountsBox(),
    rocky && eyebrow('ROCKY'),
    rocky && h('label', { class: 'row', style: { gap: '12px', 'align-items': 'center' } }, rocky,
      h('span', null, h('b', null, 'Animations de ROCKY'), h('br'),
        h('span', { class: 'muted' }, 'Le mini ROCKY qui construit tes playlists et range tes sons dans CLOUD. Réglé pour ton compte.')))),
    [{ label: 'Par défaut', kind: 'quiet', run: () => { setAccent(DEFAULT_ACCENT); custom.value = DEFAULT_ACCENT; draw(DEFAULT_ACCENT); return false; } },
      { label: 'Valider', run: () => { kept = true; } }], 'Paramètres');
  // Fermée sans « Valider » (Annuler, Échap, clic à côté) : la couleur d'avant revient.
  let kept = false;
  const overlay = document.getElementById('overlay');
  new MutationObserver((_m, obs) => { if (!overlay.hasChildNodes()) { obs.disconnect(); if (!kept) setAccent(start); } }).observe(overlay, { childList: true });
}

function titlebar() {
  const mac = central.platform === 'darwin'; // macOS dessine ses propres boutons, à gauche
  return h('header', { class: `titlebar${mac ? ' mac' : ''}` },
    titleStar(),
    h('div', { class: 'wordmark' }, h('b', null, 'ONIRIQUE'), h('i', null, 'Central')),
    h('div', { class: 'spacer' }),
    compteur(state.data?.catalog),
    h('button', { class: 'title-gear', type: 'button', title: 'Paramètres', 'aria-label': 'Paramètres', onclick: openSettings }, gearIcon()),
    langSwitch(),
    state.update ? h('button', { class: 'update-pill', title: 'Fermer et rouvrir l\'application pour installer la mise à jour', onclick: () => central.installUpdate() },
      h('span', { class: 'led on' }), `Version ${state.update} prête · Redémarrer`) : null,
    mac ? null : h('div', { class: 'win-controls' },
      h('button', { 'aria-label': 'Réduire', onclick: () => central.window('minimize') }, icon('M0 5h10')),
      h('button', { 'aria-label': 'Agrandir', onclick: () => central.window('maximize') }, icon('M0.5 0.5h9v9h-9z')),
      h('button', { class: 'close', 'aria-label': 'Fermer', onclick: () => central.window('close') }, icon('M0 0l10 10M10 0L0 10'))));
}

/** Nombre de plugins possédés dont une version plus récente attend. */
function pendingUpdates({ catalog }) {
  return catalog.products.filter((p) => status(p).right && status(p).update).length;
}

/** La photo de profil d'un compte ; en attendant qu'elle arrive, ou s'il n'en a pas, l'avatar par défaut. */
export function avatar(user, big = false) {
  const image = h('img', { class: `avatar${big ? ' big' : ''}`, alt: '', src: defaultAvatar(user) });
  if (user.avatar) call('media', user.avatar).then((src) => { image.src = src; }).catch(() => {});
  return image;
}

/** Les outils du site, affichés dans l'application avec la session du compte (la vue est posée par main.js). */
const TOOL_ROUTES = ['cut', 'session', 'cloud', 'carte', 'watchparty'];

// Tant qu'une fenêtre de l'application est ouverte, l'outil affiché n'est plus qu'une image : la fenêtre passe
// devant lui et les clics ne traversent plus jusqu'à la page.
// L'image reste posée même si l'écran de l'outil est redessiné pendant que la fenêtre est ouverte ; main.js garde de
// son côté l'outil caché (tool:show ne le remontre pas) jusqu'à la fermeture.
let frozen = false, frozenShot = null;
const paintFrozen = () => document.querySelectorAll('.tool-host').forEach((host) => {
  host.style.background = frozen && frozenShot ? `url("${frozenShot}") center / 100% 100% no-repeat` : '';
});
new MutationObserver(async () => {
  const open = document.getElementById('overlay').hasChildNodes();
  if (open === frozen) return;
  frozen = open;
  if (open) {
    const shot = await call('tool:freeze').catch(() => null);
    if (frozen && shot) frozenShot = shot;
  } else {
    frozenShot = null;
    await call('tool:thaw').catch(() => {});
  }
  paintFrozen();
}).observe(document.getElementById('overlay'), { childList: true });

function toolPage(tool) {
  const host = h('div', { class: 'tool-host' }, h('div', { class: 'tool-wait' }, starKnob(0.4, 110), h('div', { class: 'eyebrow' }, 'Ouverture…')));
  // La page du site suit exactement la place de ce cadre, même quand la fenêtre change de taille. Pendant que le menu se
  // déplie ou se replie, elle prend tout de suite sa largeur d'arrivée et glisse avec le bord du menu : changer sa taille
  // à chaque image ferait attendre à la fenêtre qu'elle se redessine à chaque taille (images sautées, menu saccadé).
  const sync = () => {
    if (!host.isConnected || state.route.name !== tool) return;
    const r = host.getBoundingClientRect();
    const width = slideTo === null ? r.width : r.right - slideTo;
    call('tool:show', tool, { x: r.left, y: r.top, width, height: r.height }, window.OniriqueI18n?.lang)
      .then(() => { host.replaceChildren(); paintFrozen(); }, (error) => toast(error.message, true));
  };
  new ResizeObserver(sync).observe(host);
  host.addEventListener('resync', sync);
  return host;
}

// Dans CUT et CLOUD, le menu se replie en une colonne étroite : l'outil ouvert, sa flèche pour déplier le menu, et
// « Réinitialiser » pour repartir de zéro (ce qui est fait dans l'outil est gardé quand on passe de l'un à l'autre).
let menuOpen = false;
let slideTo = null, slides = 0; // pendant l'animation du menu : le bord gauche d'arrivée de la page de l'outil
const chevron = (up) => {
  const box = h('span', { 'aria-hidden': 'true', style: { display: 'grid' } });
  box.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${up ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'}"/></svg>`;
  return box;
};
const TOOL_NAMES = { cut: ['CUT', 'Clips sur le beat'], session: ['SESSION', 'Stems → projet'], cloud: ['CLOUD', 'Mes sons · projets'], carte: ['CARTE', 'Membres · villes'], watchparty: ['WATCHPARTY', 'Regarder ensemble'] };
// Déplier ou replier le menu de CUT et CLOUD en douceur : la colonne s'élargit ou se resserre (la page de l'outil glisse
// avec elle), et les rubriques apparaissent en fondu, l'une après l'autre.
function toggleMenu(open) {
  const before = document.querySelector('.shell .sidebar')?.getBoundingClientRect().width;
  menuOpen = open;
  render();
  const shell = document.querySelector('.shell'), bar = shell?.querySelector('.sidebar');
  if (!shell || !bar || !before || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const after = bar.getBoundingClientRect().width, ease = 'cubic-bezier(.2, .8, .2, 1)';
  slideTo = shell.getBoundingClientRect().left + after;
  const slide = shell.animate({ gridTemplateColumns: [`${before}px 1fr`, `${after}px 1fr`] }, { duration: 320, easing: ease });
  const mine = ++slides;
  // Arrivée (ou autre écran ouvert entre-temps) : la page reprend la place exacte de son cadre.
  slide.finished.catch(() => {}).then(() => { if (mine === slides) { slideTo = null; document.querySelector('.tool-host')?.dispatchEvent(new Event('resync')); } });
  // Les rubriques gardent leur largeur d'arrivée pendant que la colonne change de taille (elle les dévoile ou les recouvre) :
  // sinon elles seraient remises en page et redessinées, ombres comprises, à chaque image.
  const widths = [...bar.children].map((node) => node.getBoundingClientRect().width);
  [...bar.children].forEach((node, i) => { node.style.width = `${widths[i]}px`; });
  slide.finished.catch(() => {}).then(() => [...bar.children].forEach((node) => { node.style.width = ''; }));
  [...bar.children].forEach((node, i) => node.animate(
    { opacity: [0, 1], transform: [`translateX(${open ? -10 : 6}px)`, 'none'] },
    { duration: 260, delay: 60 + Math.min(i, 8) * 22, easing: ease, fill: 'backwards' }));
}

// Les boutons du haut de CLOUD, rangés dans la colonne de gauche : leur état (« HM · 3 », SCAN caché…) est relu dans
// CLOUD chaque seconde tant qu'il est ouvert, et la colonne n'est redessinée que s'il change.
let cloudButtons = [], cloudPoll = null;
function drawCloudActions(box) {
  box.replaceChildren(...cloudButtons.map((b, i) => b.hidden ? null : h('button', {
    class: `menu-toggle tool-action${b.pressed ? ' on' : ''}`, type: 'button', title: b.title || b.label, 'aria-pressed': b.pressed ? 'true' : null,
    onclick: () => call('tool:cloud-press', i).catch(() => {}),
  }, b.label)).filter(Boolean));
}
function cloudActions() {
  const box = h('div', { class: 'tool-actions' });
  drawCloudActions(box);
  clearInterval(cloudPoll);
  const poll = async () => {
    if (!box.isConnected) { clearInterval(cloudPoll); cloudPoll = null; return; }
    const next = await call('tool:cloud-buttons').catch(() => null);
    if (!next || JSON.stringify(next) === JSON.stringify(cloudButtons)) return;
    cloudButtons = next;
    drawCloudActions(box);
  };
  cloudPoll = setInterval(poll, 1000);
  setTimeout(poll, 0); // une fois la colonne posée dans la page : avant, la boîte n'y est pas encore et le relevé s'arrêterait
  return box;
}

// Dans la WATCHPARTY, la colonne repliée relie Twitch et YouTube (sans pub selon son compte) : une coche quand c'est fait.
let watchAccounts = {};
function watchActions() {
  const box = h('div', { class: 'tool-actions', title: 'Regarder sans pub : relie tes comptes' });
  const SITES = [['twitch', 'Twitch'], ['youtube', 'YouTube']];
  const draw = () => box.replaceChildren(...SITES.map(([name, label]) => h('button', {
    class: `menu-toggle tool-action account${watchAccounts[name] ? ' on' : ''}`, type: 'button', 'aria-pressed': watchAccounts[name] ? 'true' : 'false',
    title: watchAccounts[name] ? `${label} relié : sans pub si ton compte y a droit. Cliquer pour le délier.` : `Relier ${label} pour regarder sans pub (abonnement, Turbo, Premium)`,
    onclick: async () => {
      if (!watchAccounts[name]) { watchAccounts = await call('accounts:login', name).catch((e) => (toast(e.message, true), watchAccounts)); return draw(); }
      modal(`Délier ${label}`, h('p', { class: 'muted', style: { margin: 0 } }, `Les vidéos ${label} de la WATCHPARTY ne reconnaîtront plus ton compte.`),
        [{ label: 'Délier', run: async () => { watchAccounts = await call('accounts:logout', name).catch(() => watchAccounts); draw(); } }], `Délier ${label}`);
    },
  }, watchAccounts[name] ? h('span', { class: 'check', 'aria-hidden': 'true' }, '✓') : null, label)));
  draw();
  call('accounts:state').then((st) => { watchAccounts = st; if (box.isConnected) draw(); }, () => {});
  return box;
}

function compactSidebar() {
  const name = state.route.name, [label] = TOOL_NAMES[name];
  return h('nav', { class: 'sidebar compact' },
    h('button', { class: 'nav-item active', title: `${label} : accueil`, 'aria-current': 'page', onclick: () => call('tool:home', name).catch(() => {}) },
      navIcon(name), h('span', { class: `name${label.length > 6 ? ' long' : ''}` }, label)),
    h('button', { class: 'menu-toggle tool-back', type: 'button', title: 'Revenir à la page précédente', 'aria-label': 'Revenir à la page précédente',
      onclick: async () => {
        // D'abord la page d'avant dans l'outil, sinon l'écran d'avant dans l'application.
        if (await call('tool:back', name).catch(() => false)) return;
        const prev = past.pop();
        if (prev) { menuOpen = false; go(prev.name, prev.id, true); }
      } }, h('span', { class: 'row', style: { gap: '6px' } }, '←', h('span', null, 'Retour'))),
    h('button', { class: 'menu-toggle', type: 'button', title: 'Afficher le menu', 'aria-label': 'Afficher le menu', 'aria-expanded': 'false',
      onclick: () => toggleMenu(true) }, chevron(false)),
    name === 'cloud' ? cloudActions() : name === 'watchparty' ? watchActions() : null,
    h('div', { class: 'spacer' }),
    h('button', { class: 'tool-reset', type: 'button', title: `Réinitialiser ${label} : la page repart de zéro`, onclick: async () => {
      if (await attempt(() => call('tool:reset', name))) toast(`${label} est réinitialisé.`);
    } }, '↺', h('span', null, 'Reset')));
}

function sidebar() {
  if (TOOL_ROUTES.includes(state.route.name) && !menuOpen) return compactSidebar();
  const { me } = state.data;
  // Une rubrique : un carré de la chaîne, avec son icône, son nom, sa ligne de description et son témoin.
  const item = (name, label, sub, count) => h('button', {
    class: `nav-item${state.route.name === name ? ' active' : ''}`,
    onclick: () => (state.route.name === name && TOOL_ROUTES.includes(name) ? call('tool:home', name).catch(() => {}) : (menuOpen = false, go(name))),
    'aria-current': state.route.name === name ? 'page' : null,
  }, navIcon(name), h('span', { class: 'name' }, label), count ? h('span', { class: 'count' }, String(count)) : led(state.route.name === name),
    h('span', { class: 'sub' }, sub));

  const subscribed = me.subscription?.status === 'active' && (me.subscription.kind === 'pick' ? 'À la carte' : 'All Access');
  // Le rôle du compte reste visible, à côté de l'abonnement s'il y en a un.
  const plan = [me.user.role !== 'user' ? ROLES[me.user.role] : null, subscribed].filter(Boolean).join(' · ') || 'Compte';
  return h('nav', { class: 'sidebar' },
    TOOL_ROUTES.includes(state.route.name) ? h('button', { class: 'menu-toggle open', type: 'button', title: 'Replier le menu', 'aria-label': 'Replier le menu', 'aria-expanded': 'true',
      onclick: () => toggleMenu(false) }, h('span', { class: 'row', style: { gap: '6px' } }, chevron(true), 'Replier le menu')) : null,
    h('div', { class: 'eyebrow nav-label' }, 'Central'),
    item('plugins', 'Plugins', 'Bibliothèque', pendingUpdates(state.data)),
    item('licenses', 'Licences', 'Clés · machines'),
    item('subscription', 'Abonnement', 'Formules · packs'),
    item('support', 'Support', 'Écrire à l\'équipe'),
    h('div', { class: 'eyebrow nav-label' }, 'Outils'),
    item('cut', 'CUT', 'Clips sur le beat'),
    item('session', 'SESSION', 'Stems → projet'),
    item('cloud', 'CLOUD', 'Mes sons · projets'),
    item('carte', 'CARTE', 'Membres · villes'),
    canWatch(me.user) ? item('watchparty', 'WATCHPARTY', 'Regarder ensemble') : null,
    canWatch(me.user) ? item('clips', 'CLIPS', 'Tes moments · F8') : null,
    hasPanel(me.user) ? [h('div', { class: 'eyebrow nav-label' }, 'Studio'), item('admin', 'Panel admin', 'Catalogue · ventes'),
      isStaff(me.user) ? item('support-admin', 'Panel support', 'Demandes reçues') : null,
      // L'équipe et les partenaires s'accordent tous les plugins, ou y renoncent pour voir l'application comme un client.
      h('button', {
        class: 'nav-item', 'aria-pressed': String(!!me.user.selfLicenses),
        title: me.user.selfLicenses ? 'Tous les plugins sont offerts à ce compte. Cliquer pour couper.' : 'Ce compte n\'a que les licences qu\'il possède. Cliquer pour s\'accorder tous les plugins.',
        onclick: async () => {
          const enabled = !me.user.selfLicenses;
          if (await attempt(() => call('api', 'POST', '/api/me/self-licenses', { enabled }),
            enabled ? 'Vos licences sont activées : tous les plugins sont offerts à ce compte.' : 'Vos licences sont désactivées : vous voyez l\'application comme un client.')) await refresh();
        },
      }, navIcon('self'), h('span', { class: 'name' }, 'Mes licences'), led(!!me.user.selfLicenses),
        h('span', { class: 'sub' }, me.user.selfLicenses ? 'Activées' : 'Désactivées'))] : null,
    h('div', { class: 'spacer' }),
    // Le site ONIRIQUE, juste au-dessus du compte.
    h('button', { class: 'site-link', title: 'Ouvrir onirique.store dans le navigateur', onclick: () => call('open:site', '') },
      h('img', { src: 'assets/sigil.png', alt: '' }),
      h('span', null, h('b', null, 'Le site ONIRIQUE'), h('small', null, 'onirique.store')),
      h('i', { 'aria-hidden': 'true' }, '↗')),
    h('button', { class: 'user-chip', onclick: () => go('account') },
      avatar(me.user),
      h('div', { class: 'who' },
        h('div', { class: 'email' }, me.user.name || me.user.email),
        h('div', { class: 'plan' }, plan))));
}

const VIEWS = {
  plugins: () => (state.route.id ? detailView(state.route.id) : libraryView()),
  licenses: licensesView,
  subscription: subscriptionView,
  support: supportView,
  account: accountView,
  admin: adminView,
  'support-admin': supportAdminView,
  cut: () => toolPage('cut'),
  session: () => toolPage('session'),
  cloud: () => toolPage('cloud'),
  carte: () => toolPage('carte'),
  watchparty: () => toolPage('watchparty'),
  clips: clipsView,
};

/** Les écrans réservés : le panel admin (équipe et partenaires), le panel support (équipe seulement). */
const ADMIN_ROUTES = ['admin', 'support-admin'];
// La WATCHPARTY et les clips : membres ONIRIQUE, beta-testeurs, équipe et fondateurs (comme server/src/watchparty.js et main/clips.js).
const canWatch = (user) => ['vip', 'beta', 'betaf', 'admin', 'founder'].includes(user.role);
const allowed = (route, user) => (route === 'admin' ? hasPanel(user) : route === 'support-admin' ? isStaff(user) : route === 'watchparty' || route === 'clips' ? canWatch(user) : true);

/** Tant que l'adresse e-mail du compte n'est pas validée : le rappel, et de quoi redemander le lien. */
function verifyBanner() {
  const { user } = state.data.me;
  if (user.emailVerified !== false) return null;
  return h('div', { class: 'panel', style: { 'margin-top': 0, 'margin-bottom': '22px', 'border-color': 'rgba(255, 170, 90, 0.4)' } },
    eyebrow('Adresse e-mail à valider'),
    h('div', { class: 'row between wrap' },
      h('p', { class: 'muted', style: { margin: 0, 'max-width': '62ch' } },
        `Un lien de validation a été envoyé à ${user.email}. Ouvrez-le pour activer votre compte : d'ici là, les essais gratuits, les achats et l'activation des plugins restent fermés. Pensez à regarder dans les indésirables.`),
      h('div', { class: 'row' },
        button('Renvoyer le lien', () => attempt(() => call('api', 'POST', '/api/auth/verify/resend'), 'Lien renvoyé. Il est valable 48 heures.'), 'small'),
        button('C\'est fait', refresh, 'small quiet'))));
}

/** Tant que l'adresse e-mail n'est pas validée, l'application est fermée : installations, essais et licences attendent le lien. */
function verifyGate() {
  const { user } = state.data.me;
  return h('div', { class: 'auth-box verify-gate' },
    starKnob(0.62),
    h('div', { class: 'wordmark' }, h('b', null, 'ONIRIQUE'), h('i', null, 'Central')),
    h('div', { class: 'panel stack', style: { 'text-align': 'left' } },
      eyebrow('Une dernière étape'),
      h('h2', { style: { margin: 0 } }, 'Validez votre adresse e-mail'),
      h('p', { class: 'muted', style: { margin: 0 } },
        `Un lien a été envoyé à ${user.email}. Ouvrez-le pour activer votre compte : ONIRIQUE CENTRAL s'ouvre ensuite, avec l'installation des plugins, les essais gratuits et vos licences. Pensez à regarder dans les indésirables.`),
      h('div', { class: 'row wrap' },
        button('J\'ai validé mon adresse', refresh, 'primary'),
        button('Renvoyer le lien', () => attempt(() => call('api', 'POST', '/api/auth/verify/resend'), 'Lien renvoyé. Il est valable 48 heures.'), 'quiet')),
      h('button', { class: 'btn small quiet', type: 'button', onclick: async () => { await call('auth:logout'); await refresh(); } }, 'Utiliser un autre compte')));
}

export function render() {
  const root = document.getElementById('app');
  let content;
  if (state.offline) content = h('div', { class: 'auth' }, offlineView());
  else if (!state.data) content = h('div', { class: 'auth' }, h('div', { class: 'auth-box' }, starKnob(0.35), h('div', { class: 'eyebrow', style: { 'justify-content': 'center' } }, 'Connexion au serveur…')));
  else if (!state.data.me) content = h('div', { class: 'auth' }, authView());
  else if (state.data.me.user.emailVerified === false) content = h('div', { class: 'auth' }, verifyGate());
  else {
    if (!allowed(state.route.name, state.data.me.user)) state.route = { name: 'plugins', id: null };
    content = h('div', { class: `shell${TOOL_ROUTES.includes(state.route.name) && !menuOpen ? ' compact' : ''}` }, sidebar(),
      h('main', { class: 'main' }, h('div', { class: TOOL_ROUTES.includes(state.route.name) ? 'inner tool' : 'inner' }, verifyBanner(), VIEWS[state.route.name]())));
  }
  const scroll = document.querySelector('.main')?.scrollTop ?? 0;
  root.replaceChildren(titlebar(), content);
  const main = document.querySelector('.main');
  if (main) main.scrollTop = scroll;
  eclairer();
  // Hors de CUT et CLOUD (autre rubrique, connexion, hors ligne), leur page est retirée de l'écran.
  if (!document.querySelector('.tool-host')) call('tool:hide').catch(() => {});
}

central.onProgress(({ id, phase, ratio }) => {
  if (state.busy[id]) Object.assign(state.busy[id], { phase, ratio });
  document.querySelectorAll(`[data-progress="${CSS.escape(String(id))}"]`).forEach((el) => {
    el.querySelector('i').style.width = `${Math.round(ratio * 100)}%`;
  });
  document.querySelectorAll(`[data-phase="${CSS.escape(String(id))}"]`).forEach((el) => {
    const percent = `${Math.round(ratio * 100)} %`;
    el.textContent = { install: 'Installation…', upload: `Envoi du fichier ${percent}`, demo: `Création de la démo interactive ${percent} (l'interface du plugin s'ouvre à l'écran, ne la fermez pas)`,
      'clip-prepare': 'Préparation du lien : le serveur fait la version lue par Discord…',
      'demo-upload': `Envoi de la démo ${percent}` }[phase] ?? `Téléchargement ${percent}`;
  });
});

// Au retour dans la fenêtre (par exemple après un paiement dans le navigateur), l'état est relu.
window.addEventListener('focus', () => {
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  const idle = !Object.keys(state.busy).length && !document.getElementById('overlay').hasChildNodes();
  if (state.data?.me && idle && !typing && !ADMIN_ROUTES.includes(state.route.name) && Date.now() - lastLoad > 20_000) refresh();
});
// La boutique ouverte suit le catalogue : une fiche, une image ou une version changée sur le serveur (depuis le site,
// le panel d'un autre administrateur ou une publication) apparaît ici dans la minute, sans redémarrer. L'écran n'est
// redessiné que si le catalogue a vraiment changé, pour ne rien interrompre.
async function suivre() {
  compteur(state.data?.catalog);
  guirlande(); // restée ouverte jusqu'au 2 janvier : la guirlande s'enlève d'elle-même
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  const idle = !Object.keys(state.busy).length && !document.getElementById('overlay').hasChildNodes();
  if (!state.data || !idle || typing || ADMIN_ROUTES.includes(state.route.name)) return;
  try {
    const data = await call('load');
    if (JSON.stringify(data.catalog) === JSON.stringify(state.data.catalog) && data.popup?.id === state.data.popup?.id) return;
    state.data = data;
    window.OniriqueI18n?.add(data.catalog?.en);
    state.offline = null;
    lastLoad = Date.now();
    render();
    guirlande();
    showSurprises();   // une nouveauté publiée pendant que l'application est ouverte
  } catch { /* hors ligne : le prochain passage réessaiera */ }
}
setInterval(suivre, 60_000);
brancher({ ouvert: async () => { await suivre(); compteur(state.data?.catalog); }, voir: (id) => go('plugins', id) });
window.addEventListener('unhandledrejection', (event) => toast(event.reason?.message || 'Erreur inattendue.', true));

central.onNavigate((route) => { if (VIEWS[route] && state.data?.me) go(route); });
central.onUpdateReady((version) => {
  state.update = version;
  toast(`La version ${version} est téléchargée : elle s'installera à la fermeture de l'application.`);
  render();
});
central.updateReady().then((version) => { if (version) { state.update = version; render(); } });

render();
opened = ouverture();
refresh();
