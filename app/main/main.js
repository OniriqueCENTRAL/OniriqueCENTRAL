const { app, BrowserWindow, Menu, Notification, Tray, WebContentsView, clipboard, components, desktopCapturer, dialog, ipcMain, nativeImage, session, shell } = require('electron');
const { spawn, execFile } = require('node:child_process');
const { autoUpdater } = require('electron-updater');
const macUpdate = require('./mac-update');
const { verifierMaj } = require('./signature');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const api = require('./api');
const installer = require('./installer');
const store = require('./store');
const clips = require('./clips');
const { syncBuilder } = require('./builder');

let win = null;

// Une seule application ouverte à la fois : un lien onirique:// (un HM partagé) ouvert alors qu'elle tourne déjà arrive
// dans celle-ci (second-instance), au lieu d'en lancer une deuxième.
if (!app.requestSingleInstanceLock()) app.exit(0);

// Une erreur imprévue est notée dans erreurs.log (dossier de l'application) au lieu d'ouvrir la boîte d'erreur de Windows.
function logError(...parts) {
  const line = `${new Date().toISOString()} ${parts.map((p) => (p instanceof Error ? p.stack : String(p))).join(' ')}\n`;
  console.error(line.trim());
  try { fs.appendFileSync(path.join(app.getPath('userData'), 'erreurs.log'), line); } catch {}
}
process.on('uncaughtException', (error) => logError('uncaughtException', error));
process.on('unhandledRejection', (error) => logError('unhandledRejection', error));
// Une page qui plante (mémoire, pilote graphique…) se recharge au lieu de rester blanche ; une fois par 10 s au plus.
function revive(web) {
  let last = 0;
  web.on('render-process-gone', (_event, { reason }) => {
    logError('render-process-gone', reason, web.getURL());
    if (reason === 'clean-exit' || Date.now() - last < 10_000) return;
    last = Date.now();
    setTimeout(() => { if (!web.isDestroyed()) web.reload(); }, 500);
  });
}

/**
 * Le micro et la sortie choisis dans les Paramètres, pour les pages du site dans l'application : la messagerie enregistre
 * ses vocaux avec ce micro (window.__oniriqueAudio.mic), et tout son joué par un lecteur <audio> part vers cette sortie.
 * Retrouvés par leur nom ; un appareil débranché laisse la place à celui de l'ordinateur.
 */
function setAudioDevices(web) {
  const devices = { mic: store.prefs.mic || '', speaker: store.prefs.speaker || '', camera: store.prefs.camera || '' };
  // Dans chaque cadre de la page : les lecteurs Spotify (et YouTube, Twitch…) jouent dans le leur, qui ne voit les sorties
  // audio par leur nom qu'avec « microphone » dans son attribut allow (le micro reste refusé hors du site, voir toolView).
  const code = `(() => {
    window.__oniriqueAudio = ${JSON.stringify(devices)};
    const proto = HTMLMediaElement.prototype;
    if (proto.__oniriquePlay || !proto.setSinkId) return;
    const allow = (v) => /(^|;)\\s*microphone\\b/.test(v) ? v : (v ? v + "; " : "") + "microphone";
    const desc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "allow");
    Object.defineProperty(HTMLIFrameElement.prototype, "allow", { ...desc, set(v) { desc.set.call(this, allow(String(v))); } });
    const setAttr = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (n, v) { return setAttr.call(this, n, this instanceof HTMLIFrameElement && String(n).toLowerCase() === "allow" ? allow(String(v)) : v); };
    const play = proto.__oniriquePlay = proto.play;
    const sinkOf = async (name) => name ? (await navigator.mediaDevices.enumerateDevices()).find((d) => d.kind === "audiooutput" && d.label === name)?.deviceId || "" : "";
    proto.play = function () {
      const media = this, name = window.__oniriqueAudio.speaker;
      (window.__oniriqueMedia ||= new Set()).add(media); // pour tool:frame-volume
      if (window.__oniriqueVolume != null) media.volume = window.__oniriqueVolume;
      if ((media.__oniriqueSink ?? "") === name) return play.call(media);
      media.__oniriqueSink = name;
      return sinkOf(name).then((id) => media.sinkId === id ? null : media.setSinkId(id)).catch(() => {}).then(() => play.call(media));
    };
  })()`;
  for (const frame of web.mainFrame.framesInSubtree) frame.executeJavaScript(code).catch(() => {});
}

/** CUT et CLOUD : une vue chacun, créée à la première ouverture, gardée tant que le compte ne change pas. */
const toolViews = new Map();
let fullView = null; // la vue en plein écran (vidéo de la WATCHPARTY), qui couvre alors toute la fenêtre
function coverWindow() {
  if (!fullView || !win) return;
  const [width, height] = win.getContentSize();
  fullView.view.setBounds({ x: 0, y: 0, width, height });
}
let shownTool = null, shownView = null, frozen = false; // frozen : une fenêtre de l'application (Paramètres…) est ouverte par-dessus
const toolContents = new Set(); // les pages de CUT et CLOUD, seules à pouvoir ouvrir la fenêtre de confirmation // l'outil à l'écran, pour le bouton « précédent » de la souris
// ONIRIQUE_SITE : un site local, pour essayer CUT et CLOUD avant de les mettre en ligne (comme ONIRIQUE_SERVER pour l'API).
const SITE = (process.env.ONIRIQUE_SITE || 'https://onirique.store').replace(/\/+$/, '');
// « page » : la vue où s'ouvrent, par-dessus CLOUD, les pages qu'on y ouvre (profil, écoute, messages…) ; CLOUD reste
// chargé dessous et son lecteur continue de jouer.
const TOOL_PAGES = { cut: 'cut.html', cloud: 'mes-sons.html', carte: 'carte.html', watchparty: 'watchparty.html', session: 'session.html', page: 'robots.txt' };
// Les pages du site qui ont leur propre écran dans l'application.
const APP_ROUTES = { compte: 'account', boutique: 'plugins', cut: 'cut', 'mes-sons': 'cloud', carte: 'carte', watchparty: 'watchparty', session: 'session' };
const TOOL_SKIN = fs.readFileSync(path.join(__dirname, 'tool-skin.css'), 'utf8');
// Les connexions aux plateformes (Spotify, Apple Music, et les comptes Google, Apple ou Facebook qu'elles proposent)
// restent dans l'application : la vue y passe, ou une petite fenêtre s'ouvre (MusicKit), puis on revient au CLOUD.
const AUTH_HOSTS = /^(accounts\.spotify\.com|challenge\.spotify\.com|[a-z0-9-]+\.apple\.com|accounts\.google\.com|(www|m)\.facebook\.com)$/;
// La connexion à Twitch (WATCHPARTY : un abonné ou un compte Turbo regarde sans pub) : sa page de connexion seulement.
const isAuth = (url) => { try { const u = new URL(url); return u.protocol === 'https:' && (AUTH_HOSTS.test(u.hostname)
  || /^(id|passport)\.twitch\.tv$/.test(u.hostname) || (u.hostname === 'www.twitch.tv' && u.pathname.startsWith('/login'))); } catch { return false; } };
const pageOf = (url) => new URL(url).pathname.replace(/^\/+/, '').replace(/\.html$/, '').split('/')[0];

function toolView(tool, lang) {
  if (!TOOL_PAGES[tool]) throw new Error('Outil inconnu.');
  if (!toolViews.has(tool)) toolViews.set(tool, (async () => {
    // Une session à part, gardée d'une ouverture à l'autre : les connexions à Spotify et Apple Music y restent. Le jeton
    // du compte ONIRIQUE, lui, n'y est jamais écrit (stockage de la vue, effacé à sa fermeture).
    const ses = session.fromPartition('persist:onirique-web');
    // Pas de bandeau d'annonce du site dans l'application : il n'est même pas demandé.
    if (!ses.oniriqueReady) {
      ses.oniriqueReady = true;
      // Le micro et la caméra pour les pages du site seulement : les cadres d'autres sites reçoivent « microphone »
      // (setAudioDevices) pour voir la sortie choisie, pas pour écouter.
      const site = new URL(SITE).origin;
      ses.setPermissionRequestHandler((_web, permission, callback, details) => {
        let origin = '';
        try { origin = new URL(details.requestingUrl).origin; } catch {}
        callback(permission !== 'media' || origin === site);
      });
      ses.webRequest.onBeforeRequest({ urls: [`${SITE}/api/announce.js*`] }, (_details, callback) => callback({ cancel: true }));
      // Twitch connecté : ses cookies sont marqués « SameSite=None », sinon ils ne parviennent pas à son lecteur intégré
      // dans une page du site (un autre site pour lui) ; le lecteur reconnaît alors le compte et l'abonnement (sans pub).
      shareTwitchCookies(ses);
      ses.cookies.on('changed', (_event, cookie, _cause, removed) => { if (!removed && isTwitchCookie(cookie) && cookie.sameSite !== 'no_restriction') shareTwitchCookie(ses, cookie); });
      // Le partage d'écran de la WATCHPARTY : l'écran ou la fenêtre choisis dans la page (tool:screens, tool:screen-pick),
      // avec le son de l'ordinateur sous Windows et macOS 14.2 et plus. Sans choix fait juste avant, rien n'est partagé.
      ses.setDisplayMediaRequestHandler(async (request, callback) => {
        const pick = screenPick && Date.now() - screenPick.at < 15_000 ? screenPick : null;
        screenPick = null;
        const fromSite = (() => { try { return new URL(request.securityOrigin || request.frame?.url || '').origin === new URL(SITE).origin; } catch { return false; } })();
        const source = pick && fromSite && (await desktopCapturer.getSources({ types: ['screen', 'window'] }).catch(() => [])).find((s) => s.id === pick.id);
        if (!source) return callback({});
        callback({ video: source, ...(pick.audio && loopbackSupported() ? { audio: 'loopback' } : {}) });
      });
    }
    // backgroundThrottling : la fenêtre cachée (icône près de l'horloge) ou réduite, la page reste « visible » pour Chromium,
    // et le lecteur Spotify de CLOUD continue de jouer.
    const view = new WebContentsView({ webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, session: ses,
      backgroundThrottling: false, preload: path.join(__dirname, 'tool-preload.js') } });
    toolContents.add(view.webContents.id);
    view.setBackgroundColor('#00000000'); // transparente : le fond de l'application (nuit et braise) continue sous la page
    view.setVisible(false);
    const web = view.webContents;
    revive(web);
    // Tout ce qui commence dans l'application y reste : une page du site s'ouvre dans la vue (sauf celles qui ont leur
    // propre écran : compte, boutique, l'autre outil). Seul ce qui sort du site (paiement, réseaux) part au navigateur.
    const route = (url) => {
      if (isAuth(url)) return true;
      const inSite = url === SITE || url.startsWith(SITE + '/');
      const screen = inSite && APP_ROUTES[pageOf(url)];
      // Depuis CLOUD, une autre page du site s'ouvre par-dessus (vue « page ») au lieu de remplacer CLOUD et son lecteur.
      if (inSite && !screen && tool === 'cloud') { openPage(url); return false; }
      // Depuis la vue « page », un lien vers CLOUD referme la page et revient au CLOUD resté ouvert dessous.
      if (inSite && screen === 'cloud' && tool === 'page') { closePage(new URL(url).hash); return false; }
      if (inSite && (!screen || screen === tool)) return true;
      // Rejoindre une WATCHPARTY depuis CLOUD, ou un HM depuis la WATCHPARTY : l'autre écran s'ouvre sur cette salle.
      const hash = inSite ? new URL(url).hash : '';
      if (screen === 'watchparty' && /^#[\w-]{1,32}$/.test(hash)) { openLink(`onirique://watchparty/${hash.slice(1)}`); return false; }
      if (screen === 'cloud' && /^#\/hm\/[\w-]{1,32}$/.test(hash)) { openLink(`onirique://hm/${hash.slice(5)}`); return false; }
      if (screen) win?.webContents.send('navigate', screen);
      else if (/^https:\/\//.test(url)) shell.openExternal(url);
      return false;
    };
    // Un son qui démarre ailleurs (page d'écoute, CUT, la carte) met en pause celui de CLOUD : jamais deux à la fois.
    if (tool !== 'cloud') web.on('media-started-playing', pauseCloud);
    web.setWindowOpenHandler(({ url }) => {
      // MusicKit ouvre sa connexion dans une fenêtre qui lui répond : elle s'ouvre, au-dessus de l'application.
      if (isAuth(url)) return { action: 'allow', overrideBrowserWindowOptions: { parent: win, width: 520, height: 720, autoHideMenuBar: true, backgroundColor: '#09080A' } };
      if (route(url)) web.loadURL(url);
      return { action: 'deny' };
    });
    web.on('will-navigate', (event, url) => { if (!route(url)) event.preventDefault(); });
    // La fenêtre de connexion à Spotify se ferme d'elle-même une fois le compte connecté (son cookie de session posé) ;
    // à sa fermeture, la page relit l'état de la connexion.
    web.on('did-create-window', (child) => {
      child.on('closed', () => { if (!web.isDestroyed()) web.executeJavaScript('window.onOniriqueAccounts && window.onOniriqueAccounts()').catch(() => {}); });
      child.on('closed', () => { if (!web.isDestroyed()) web.executeJavaScript('window.OniriquePlatforms && window.OniriquePlatforms.spotifyChanged && window.OniriquePlatforms.spotifyChanged()').catch(() => {}); });
      child.webContents.on('did-navigate', async (_event, url) => {
        if (/^https:\/\/open\.spotify\.com\//.test(url) && (await ses.cookies.get({ name: 'sp_dc' }).catch(() => [])).length && !child.isDestroyed()) child.close();
      });
    });
    web.on('did-finish-load', () => { pageTag(web.getURL()).then((tag) => loadedTags.set(web.id, tag)); });
    web.on('did-frame-finish-load', (_event, isMain) => { if (!isMain) setAudioDevices(web); });
    web.on('dom-ready', () => {
      setAudioDevices(web);
      // ONIRIQUE SESSION garde sa propre D.A : pas d'habillage de la CENTRAL sur sa page, seulement la couleur d'accent.
      web.insertCSS((tool === 'session' ? '' : TOOL_SKIN) + (accentVars ? `:root { ${accentVars} }` : '')).catch(() => {});
      // Les fenêtres « OK / Annuler » de la page : celles de l'application (voir tool:dialog), plus la boîte de Windows.
      web.executeJavaScript(`if (window.oniriqueDialog) {
        window.alert = (m) => { window.oniriqueDialog('alert', m); };
        window.confirm = (m) => window.oniriqueDialog('confirm', m) === true;
        window.prompt = (m, v) => { const r = window.oniriqueDialog('prompt', m, v); return typeof r === 'string' ? r : null; };
      }`).catch(() => {});
    });
    web.on('zoom-changed', () => web.setZoomLevel(0));
    // Le plein écran d'une page (la vidéo de la WATCHPARTY) prend tout l'écran : la fenêtre passe en plein écran et la
    // vue la couvre entièrement ; en sortant, tout reprend sa place.
    web.on('enter-html-full-screen', () => {
      if (!win) return;
      fullView = { view, wasFull: win.isFullScreen() };
      win.setFullScreen(true);
      coverWindow();
      mini?.hide(); inviteWin?.hide();
    });
    web.on('leave-html-full-screen', () => {
      if (!win || fullView?.view !== view) return;
      const { wasFull } = fullView;
      fullView = null;
      if (!wasFull) win.setFullScreen(false);
      view.setBounds(toolBounds);
      if (invite && win.isVisible()) inviteWin?.showInactive();
    });
    web.setVisualZoomLevelLimits(1, 1).catch(() => {});
    // La session du compte et la langue de l'application passent par le stockage de la vue, jamais par l'adresse.
    await web.loadURL(SITE + '/robots.txt');
    await web.executeJavaScript(`try { localStorage.setItem("onirique.lang", ${JSON.stringify(lang === 'en' ? 'en' : 'fr')});
      ${store.token ? `sessionStorage.setItem("onirique.token", ${JSON.stringify(store.token)});` : ''} } catch {}`);
    // La vue ne se montre qu'une fois la page chargée et habillée.
    await web.loadURL(`${SITE}/${TOOL_PAGES[tool]}`).catch(() => {});
    web.navigationHistory.clear(); // sinon « Retour » ramène sur robots.txt, la page qui a servi à poser la session
    return view;
  })());
  // Hors ligne au premier essai : l'échec n'est pas gardé, l'outil se réessaie à la prochaine ouverture.
  const pending = toolViews.get(tool);
  if (!pending.watched) pending.watched = pending.catch((error) => { logError('toolView', tool, error); if (toolViews.get(tool) === pending) toolViews.delete(tool); });
  return pending;
}

// La vue « page » par-dessus CLOUD : ouverte à la place de CLOUD (même place à l'écran), refermée par « Retour » quand
// elle n'a plus de page d'avant, un clic sur CLOUD ou un lien vers CLOUD.
let pageOpen = false;
/** La vue montrée pour un outil : la page ouverte par-dessus CLOUD s'il y en a une. */
const viewFor = (tool) => (tool === 'cloud' && pageOpen && toolViews.has('page') ? toolViews.get('page') : toolViews.get(tool));
// La place de l'outil à l'écran (donnée par l'interface) : CLOUD la retrouve en revenant.
let toolBounds = { x: 0, y: 0, width: 0, height: 0 };
/**
 * Cacher une vue. CLOUD, lui, n'est jamais vraiment caché, sinon Chromium le met en veille et Spotify coupe son lecteur :
 * il reste dans la fenêtre, réduit à la taille du lecteur Spotify intégré (posé en bas à droite de la page, et que
 * Spotify arrête dès qu'il sort de la partie affichée), rendu transparent et inerte, glissé sous le mini lecteur.
 */
const PARKED = { width: 320, height: 80 };
let parked = false;
async function hideView(view) {
  const cloud = toolViews.has('cloud') ? await toolViews.get('cloud').catch(() => null) : null;
  if (!view || view !== cloud) return view?.setVisible(false);
  parked = true;
  parkCloud(view);
  view.setVisible(true);
  view.webContents.executeJavaScript('document.documentElement.classList.add("onirique-parked")').catch(() => {});
}
function parkCloud(view) {
  const b = win.getContentBounds(), off = store.miniOffset || { right: 24, bottom: 24 };
  const clamp = (v, max) => Math.round(Math.min(Math.max(0, v), Math.max(0, max)));
  view.setBounds({ x: clamp(b.width - off.right - (MINI.width + PARKED.width) / 2, b.width - PARKED.width),
    y: clamp(b.height - off.bottom - PARKED.height, b.height - PARKED.height), ...PARKED });
}
/** Une vue revient à l'écran : CLOUD redevient opaque et cliquable. */
async function showView(view) {
  view.setVisible(true);
  const cloud = toolViews.has('cloud') ? await toolViews.get('cloud').catch(() => null) : null;
  if (view === cloud) { parked = false; view.webContents.executeJavaScript('document.documentElement.classList.remove("onirique-parked")').catch(() => {}); }
}
async function swapCloud() {
  if (shownTool !== 'cloud' || !toolViews.has('cloud')) return;
  const cloud = await toolViews.get('cloud'), page = toolViews.has('page') ? await toolViews.get('page') : null;
  const [show, hide] = pageOpen ? [page, cloud] : [cloud, page];
  if (!show) return;
  if (!win.contentView.children.includes(show)) win.contentView.addChildView(show);
  show.setBounds(toolBounds);
  await hideView(hide);
  if (frozen) await hideView(show); else await showView(show);
}
async function openPage(url) {
  pageOpen = true;
  const web = (await toolView('page')).webContents;
  await web.loadURL(url).catch(() => {});
  web.navigationHistory.clear(); // « Retour » depuis la première page ouverte revient au CLOUD
  await swapCloud();
}
async function closePage(hash) {
  if (!pageOpen) return;
  pageOpen = false;
  await swapCloud();
  const cloud = toolViews.has('cloud') ? (await toolViews.get('cloud')).webContents : null;
  if (cloud && hash) cloud.executeJavaScript(`location.hash = ${JSON.stringify(hash)}`).catch(() => {});
}
/** « Retour » dans un outil : la page d'avant ; dans la page ouverte par-dessus CLOUD, au bout, CLOUD lui-même. */
async function toolBack(tool) {
  if (!toolViews.has(tool)) return false;
  const web = (await viewFor(tool)).webContents;
  if (web.navigationHistory.canGoBack()) { web.navigationHistory.goBack(); return true; }
  if (tool === 'cloud' && pageOpen) { await closePage(); return true; }
  return false;
}
/** Le son de CLOUD se met en pause (un autre démarre ailleurs). */
async function pauseCloud() {
  if (!toolViews.has('cloud')) return;
  const web = (await toolViews.get('cloud').catch(() => null))?.webContents;
  // oniriqueLocalPause : pendant un HM, cette pause ne vaut que pour ce lecteur (site/assets/hm.js).
  web?.executeJavaScript('typeof player !== "undefined" && player.playing && (window.oniriqueLocalPause = true, player.toggle(), window.oniriqueLocalPause = false)').catch(() => {});
}

// Le mini lecteur flottant : quand le son de CLOUD continue sous une autre page (autre écran, page ouverte par-dessus),
// une petite fenêtre au-dessus de l'application le montre et le pilote. On la déplace où l'on veut ; elle suit la
// fenêtre et garde sa place (décalage depuis le coin bas droit), d'une ouverture à l'autre.
let mini = null, miniShown = false;
const MINI = { width: 340, height: 70 };
const cloudWeb = async () => (toolViews.has('cloud') ? (await toolViews.get('cloud').catch(() => null))?.webContents : null);

// Les pages des outils restent chargées toute la session : une mise en ligne du site ne leur arriverait qu'au
// redémarrage. Toutes les cinq minutes, la version de chaque page (ETag) est relue ; une page dépassée est rechargée
// dès qu'elle est au repos (pas de son, de fenêtre ouverte, de saisie ni d'envoi) et que personne ne la regarde.
const loadedTags = new Map(); // webContents.id → version de la page chargée
async function pageTag(url) {
  try {
    if (!url.startsWith(SITE + '/')) return '';
    const response = await fetch(url.split('#')[0], { method: 'HEAD', cache: 'no-store' });
    return response.ok ? response.headers.get('etag') || response.headers.get('last-modified') || '' : '';
  } catch { return ''; }
}
const IDLE_PAGE = `(() => !document.querySelector("dialog[open]") && !(typeof player !== "undefined" && player && player.playing)
  && !(document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName))
  && !document.querySelector("#uploads:not([hidden])") && ![...document.querySelectorAll("audio, video")].some((m) => !m.paused))()`;
setInterval(async () => {
  if (!win || win.isDestroyed()) return;
  const shown = shownTool && toolViews.has(shownTool) ? await viewFor(shownTool).catch(() => null) : null;
  const watched = win.isVisible() && !win.isMinimized() && win.isFocused();
  for (const pending of toolViews.values()) {
    const view = await pending.catch(() => null), web = view?.webContents;
    if (!web || web.isDestroyed() || web.isLoading() || !loadedTags.get(web.id)) continue;
    if (view === shown && watched) continue;
    const tag = await pageTag(web.getURL());
    if (!tag || tag === loadedTags.get(web.id)) continue;
    if (await web.executeJavaScript(IDLE_PAGE).catch(() => false)) web.reload(); // l'adresse, avec le projet ouvert (#…), est gardée
  }
}, 5 * 60_000).unref();
function placeMini() {
  if (!mini || mini.isDestroyed() || !win) return;
  const b = win.getContentBounds(), off = store.miniOffset || { right: 24, bottom: 24 };
  mini.setPosition(Math.round(b.x + b.width - MINI.width - off.right), Math.round(b.y + b.height - MINI.height - off.bottom));
  if (parked && toolViews.has('cloud')) toolViews.get('cloud').then(parkCloud, () => {}); // la fenêtre change de taille : CLOUD reste dessous
}
// Les invitations d'un ami (HM, WATCHPARTY), où que l'on soit dans l'application : demandées au serveur toutes les 15 s,
// montrées dans un petit pop-up posé sur la fenêtre (« Refuser » / « Rejoindre »), et en notification de Windows quand
// la fenêtre n'est pas au premier plan (réduite, cachée près de l'horloge, autre application devant).
const INVITE = { width: 380, height: 120 };
const INVITE_KINDS = { hm: { base: '/api/hm', says: (n) => `${n} t'invite au HM`, title: 'Invitation au HM' },
  watchparty: { base: '/api/watchparty', says: (n) => `${n} t'invite à sa WATCHPARTY`, title: 'Invitation à la WATCHPARTY' } };
let inviteWin = null, invite = null;
const invitesShown = new Set();
function placeInvite() {
  if (!inviteWin || inviteWin.isDestroyed() || !win) return;
  const b = win.getContentBounds();
  inviteWin.setPosition(Math.round(b.x + b.width - INVITE.width - 20), Math.round(b.y + b.height - INVITE.height - MINI.height - 40));
}
function inviteWindow() {
  if (inviteWin && !inviteWin.isDestroyed()) return inviteWin;
  inviteWin = new BrowserWindow({ parent: win, ...INVITE, show: false, frame: false, transparent: true, resizable: false, skipTaskbar: true,
    minimizable: false, maximizable: false, fullscreenable: false, focusable: true, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'invite-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  revive(inviteWin.webContents);
  inviteWin.loadFile(path.join(__dirname, '..', 'renderer', 'invite.html'));
  for (const e of ['move', 'resize', 'maximize', 'unmaximize']) win.on(e, placeInvite);
  win.on('minimize', () => inviteWin?.hide());
  win.on('restore', () => { if (invite) inviteWin?.showInactive(); });
  return inviteWin;
}
async function showInvite(x) {
  invite = x;
  const w = inviteWindow(), kind = INVITE_KINDS[x.kind], says = kind.says(x.from.name || 'Un ami');
  if (w.webContents.isLoading()) await new Promise((r) => w.webContents.once('did-finish-load', r));
  w.webContents.send('invite:show', { says, name: x.name, avatar: x.from.avatar ? `${SITE}${x.from.avatar}?w=120` : null, accent: { '--acc': lastAccent } });
  placeInvite();
  if (win.isVisible() && !win.isMinimized()) w.showInactive();
  // La fenêtre n'est pas sous les yeux : Windows prévient aussi ; un clic ramène l'application et son pop-up.
  if (!win.isVisible() || win.isMinimized() || !win.isFocused()) {
    const n = new Notification({ title: kind.title, body: `${says} : « ${x.name} »`, icon: path.join(__dirname, '..', 'renderer', 'assets', 'logo.png') });
    n.on('click', () => { showWindow(); if (invite === x) inviteWindow().showInactive(); });
    n.show();
  }
}
ipcMain.on('invite:answer', (event, join) => {
  if (!inviteWin || event.sender !== inviteWin.webContents || !invite) return;
  const x = invite;
  invite = null;
  inviteWin.hide();
  api.request('POST', `${INVITE_KINDS[x.kind].base}/invites/${x.id}/seen`).catch(() => {});
  if (join) { showWindow(); openLink(`onirique://${x.kind}/${x.code}`); }
});
async function checkInvites() {
  if (!store.token || !win || win.isDestroyed()) return;
  for (const kind of Object.keys(INVITE_KINDS)) {
    const list = await api.request('GET', `${INVITE_KINDS[kind].base}/invites`).catch(() => []); // sans accès (403) : rien
    for (const x of [...list].reverse()) {
      if (invitesShown.has(kind + x.id)) continue;
      invitesShown.add(kind + x.id);
      showInvite({ ...x, kind });
    }
  }
}

function createMini() {
  mini = new BrowserWindow({ parent: win, ...MINI, show: false, frame: false, transparent: true, resizable: false, skipTaskbar: true,
    minimizable: false, maximizable: false, fullscreenable: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'mini-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  revive(mini.webContents);
  mini.loadFile(path.join(__dirname, '..', 'renderer', 'mini.html'));
  // Déplacé à la main : sa place est gardée par rapport au coin bas droit de la fenêtre.
  mini.on('moved', () => {
    const b = win.getContentBounds(), [x, y] = mini.getPosition();
    store.miniOffset = { right: b.x + b.width - MINI.width - x, bottom: b.y + b.height - MINI.height - y };
    if (parked && toolViews.has('cloud')) toolViews.get('cloud').then(parkCloud, () => {}); // CLOUD suit, toujours dessous
  });
  for (const e of ['move', 'resize', 'maximize', 'unmaximize']) win.on(e, placeMini);
  for (const e of ['resize', 'enter-full-screen']) win.on(e, coverWindow); // la vidéo en plein écran suit la fenêtre
  win.on('minimize', () => mini.hide());
  placeMini();
  setInterval(refreshMini, 1000).unref();
}
async function refreshMini() {
  if (!mini || mini.isDestroyed() || !win || win.isDestroyed()) return;
  if (fullView) return mini.hide(); // une vidéo en plein écran : rien par-dessus
  const away = shownTool !== 'cloud' || pageOpen; // CLOUD n'est pas à l'écran
  const web = away && !win.isMinimized() && win.isVisible() ? await cloudWeb() : null;
  const s = web ? await web.executeJavaScript(`(() => { if (typeof player === "undefined" || !player.item) return null;
    const v = document.querySelector(".op-vol"), i = player.item;
    return { title: i.title || "", sub: i.subtitle || "", cover: i.cover ? new URL(i.cover + "?w=120", location.href).href : null,
      playing: player.playing, volume: i.engine === "spotifyEmbed" || !v ? null : Number(v.value) }; })()`).catch(() => null) : null;
  // Montré tant qu'un son est chargé (même en pause, pour pouvoir le relancer) ; caché sur CLOUD lui-même.
  if (s) {
    mini.webContents.send('mini:state', { ...s, accent: lastAccent });
    if (!miniShown) { placeMini(); mini.showInactive(); miniShown = true; }
  } else if (miniShown) { mini.hide(); miniShown = false; }
}
ipcMain.on('mini:control', async (event, action, value) => {
  if (!mini || event.sender !== mini.webContents) return;
  const web = await cloudWeb();
  if (!web) return;
  if (action === 'toggle') await web.executeJavaScript('typeof player !== "undefined" && player.item && player.toggle()').catch(() => {});
  else if (action === 'volume') {
    const v = Math.min(1, Math.max(0, Number(value) || 0));
    await web.executeJavaScript(`(() => { const v = document.querySelector(".op-vol"); if (v) { v.value = ${v}; v.dispatchEvent(new Event("input")); } })()`).catch(() => {});
  } else if (action === 'open') { await closePage(); win.webContents.send('navigate', 'cloud'); win.focus(); }
  refreshMini();
});

// La couleur d'accent choisie dans les Paramètres : posée sur CUT, CLOUD (variables de tool-skin.css) et les fenêtres de
// confirmation, à chaque page chargée et à chaque changement.
let accentVars = '', lastAccent = '229, 56, 74'; // lastAccent : la couleur du mini lecteur (r, g, b)
ipcMain.handle('theme:accent', async (event, p) => {
  if (event.sender !== win?.webContents) return false;
  const ok = (v) => typeof v === 'string' && /^\d{1,3}, \d{1,3}, \d{1,3}$/.test(v);
  if (!p || !ok(p.acc) || !ok(p.hi) || !ok(p.lo)) return false;
  lastAccent = p.acc;
  accentVars = `--acc: ${p.acc} !important; --acc-hi: ${p.hi} !important; --acc-lo: ${p.lo} !important;`;
  for (const pending of toolViews.values()) {
    const view = await pending.catch(() => null);
    if (view && !view.webContents.isDestroyed()) view.webContents.executeJavaScript(`document.documentElement.style.cssText += ${JSON.stringify(accentVars)}`).catch(() => {});
  }
  return true;
});

// Spotify connecté sur cet appareil (son cookie de session dans la session de CUT et CLOUD), et la déconnexion.
const webSession = () => session.fromPartition('persist:onirique-web');
// ONIRIQUE SESSION (main/session/) : lire les stems donnés, écrire le projet FL Studio ou Pro Tools. Réservé à sa page.
require('./session').register(ipcMain, (event) => {
  if (!toolContents.has(event.sender.id)) return false;
  try { const u = new URL(event.sender.getURL()); return u.origin === new URL(SITE).origin && pageOf(u.href) === 'session'; } catch { return false; }
}, () => win);

ipcMain.handle('tool:spotify', async (event) => {
  if (!toolContents.has(event.sender.id)) return false;
  return (await webSession().cookies.get({ name: 'sp_dc' })).some((c) => /(^|\.)spotify\.com$/.test(c.domain.replace(/^\./, '')));
});
ipcMain.on('tool:frame-volume', (event, v) => {
  if (!toolContents.has(event.sender.id)) return;
  const volume = Math.min(1, Math.max(0, Number(v) || 0));
  for (const frame of event.sender.mainFrame.framesInSubtree) if (frame !== event.sender.mainFrame) {
    frame.executeJavaScript(`window.__oniriqueVolume = ${volume}; for (const m of window.__oniriqueMedia || []) m.volume = ${volume};`).catch(() => {});
  }
});
// Le son de tout l'ordinateur avec le partage d'écran : Windows, et macOS 14.2 et plus (Darwin 23.2), où Chromium passe
// par l'API CoreAudio Tap ; macOS demande alors l'autorisation « Enregistrement audio du système » (NSAudioCaptureUsageDescription).
function loopbackSupported() {
  if (process.platform === 'win32') return true;
  if (process.platform !== 'darwin') return false;
  const [major, minor] = os.release().split('.').map(Number);
  return major > 23 || (major === 23 && minor >= 2);
}
// Les écrans et fenêtres de l'ordinateur, avec leur aperçu, pour le choix du partage de la WATCHPARTY ; puis le choix fait.
let screenPick = null;
ipcMain.handle('tool:screens', async (event) => {
  if (!toolContents.has(event.sender.id)) return null;
  const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } });
  return { audio: loopbackSupported(), tap: tapSupported(), sources: sources.filter((s) => !s.thumbnail.isEmpty()).map((s) => ({ id: s.id, name: s.name,
    kind: s.id.startsWith('screen:') ? 'screen' : 'window', thumb: s.thumbnail.toDataURL() })) };
});
ipcMain.handle('tool:screen-pick', (event, id, audio) => {
  if (!toolContents.has(event.sender.id) || typeof id !== 'string') return false;
  screenPick = { id, audio: !!audio, at: Date.now() };
  return true;
});
// Le son d'une seule application, ou de tout l'ordinateur sauf une (Discord…), pour le partage de la WATCHPARTY :
// tools/audiotap (API « process loopback » de Windows 11 / build 20348 et plus). Le son arrive en PCM 48 kHz stéréo
// 16 bits et part vers la page qui l'a demandé (tool:loop-pcm), qui en fait une piste audio.
const AUDIOTAP = app.isPackaged ? path.join(process.resourcesPath, 'audiotap.exe') : path.join(__dirname, '..', '..', 'tools', 'audiotap', 'bin', 'audiotap.exe');
const tapSupported = () => process.platform === 'win32' && Number(os.release().split('.')[2]) >= 20348 && fs.existsSync(AUDIOTAP);
let tap = null;
function stopTap() {
  if (!tap) return;
  const { child } = tap;
  tap = null;
  try { child.stdin.end(); } catch { /* déjà fermé */ }
  setTimeout(() => { if (child.exitCode === null) child.kill(); }, 1000);
}
// Les applications ouvertes (avec une fenêtre), chacune par son processus racine : son arbre contient aussi les
// processus qui jouent le son (Discord, les navigateurs en ont plusieurs).
let appsCache = null; // la liste des applis, gardée 20 s (PowerShell met une à deux secondes à la dresser)
ipcMain.handle('tool:apps', async (event) => {
  if (!toolContents.has(event.sender.id) || !tapSupported()) return [];
  if (appsCache && Date.now() - appsCache.at < 20_000) return appsCache.list;
  const list = await listApps();
  appsCache = { at: Date.now(), list };
  return list;
});
async function listApps() {
  const script = "$w = Get-Process | Where-Object { $_.MainWindowTitle } | Select-Object Id, ProcessName, MainWindowTitle; "
    + "$p = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name; @{ w = @($w); p = @($p) } | ConvertTo-Json -Compress -Depth 3";
  const out = await new Promise((resolve) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, maxBuffer: 16e6, timeout: 15000 },
    (error, stdout) => resolve(error ? '' : stdout)));
  let data;
  try { data = JSON.parse(out); } catch { return []; }
  const procs = new Map(data.p.map((x) => [x.ProcessId, x]));
  const apps = new Map();
  for (const w of data.w) {
    let cur = procs.get(w.Id);
    while (cur && procs.get(cur.ParentProcessId)?.Name === cur.Name) cur = procs.get(cur.ParentProcessId);
    const pid = cur ? cur.ProcessId : w.Id;
    if (pid === process.pid || apps.has(w.ProcessName.toLowerCase())) continue;
    apps.set(w.ProcessName.toLowerCase(), { pid, name: w.ProcessName, title: String(w.MainWindowTitle).slice(0, 80) });
  }
  return [...apps.values()].sort((a, b) => a.name.localeCompare(b.name));
}
ipcMain.handle('tool:loop-start', (event, mode, pid) => {
  if (!toolContents.has(event.sender.id) || !tapSupported() || !['include', 'exclude'].includes(mode) || !Number.isInteger(pid) || pid <= 0) return false;
  stopTap();
  const web = event.sender, child = spawn(AUDIOTAP, [mode, String(pid)], { windowsHide: true });
  tap = { child };
  let err = '';
  child.stdout.on('data', (chunk) => { if (!web.isDestroyed()) web.send('tool:loop-pcm', chunk); });
  child.stderr.on('data', (d) => { err += d; });
  child.on('error', (e) => { err += e.message; });
  child.on('exit', (codeOut) => { if (tap?.child === child) tap = null; if (!web.isDestroyed()) web.send('tool:loop-end', codeOut, err.trim().slice(0, 300)); });
  web.once('destroyed', () => { if (tap?.child === child) stopTap(); });
  return true;
});
ipcMain.handle('tool:loop-stop', (event) => { if (toolContents.has(event.sender.id)) stopTap(); });
ipcMain.handle('tool:open-external', (event, url) => {
  if (!toolContents.has(event.sender.id) || !/^https:\/\/accounts\.spotify\.com\/authorize\?/.test(url)) return false;
  return shell.openExternal(url).then(() => true);
});
// Twitch et YouTube connectés dans l'application (leurs cookies dans la session des pages du site) : les lecteurs
// intégrés de la WATCHPARTY reconnaissent alors le compte, et ses avantages (abonnement, Turbo, Premium : sans pub).
const ACCOUNT_SITES = { twitch: { cookie: 'auth-token', hosts: /(^|\.)twitch\.tv$/ }, youtube: { cookie: 'SAPISID', hosts: /(^|\.)(youtube|google)\.com$/ } };
const isTwitchCookie = (c) => /(^|\.)twitch\.tv$/.test(c.domain.replace(/^\./, '')) && c.secure;
function shareTwitchCookie(ses, c) {
  const host = c.domain.replace(/^\./, '');
  ses.cookies.set({ url: `https://${host}${c.path || '/'}`, name: c.name, value: c.value, domain: c.hostOnly ? undefined : c.domain, path: c.path, secure: true,
    httpOnly: c.httpOnly, sameSite: 'no_restriction', ...(c.session ? {} : { expirationDate: c.expirationDate }) }).catch(() => {});
}
async function shareTwitchCookies(ses) {
  for (const c of await ses.cookies.get({}).catch(() => [])) if (isTwitchCookie(c) && c.sameSite !== 'no_restriction') shareTwitchCookie(ses, c);
}
const ACCOUNT_LOGIN = { twitch: 'https://www.twitch.tv/login', youtube: 'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F' };
async function accountsState() {
  const cookies = await webSession().cookies.get({});
  return Object.fromEntries(Object.entries(ACCOUNT_SITES).map(([name, site]) => [name,
    cookies.some((c) => c.name === site.cookie && site.hosts.test(c.domain.replace(/^\./, '')) && (name !== 'youtube' || /youtube\.com$/.test(c.domain)))]));
}
async function accountLogout(name) {
  const site = ACCOUNT_SITES[name], ses = webSession();
  for (const c of await ses.cookies.get({})) {
    const host = c.domain.replace(/^\./, '');
    if (site.hosts.test(host)) await ses.cookies.remove(`https://${host}${c.path}`, c.name).catch(() => {});
  }
  accountsChanged();
}
// Un compte vient d'être connecté ou déconnecté : la WATCHPARTY recharge son lecteur pour le reconnaître.
async function accountsChanged() {
  for (const pending of toolViews.values()) {
    const view = await pending.catch(() => null);
    if (view && !view.webContents.isDestroyed()) view.webContents.executeJavaScript('window.onOniriqueAccounts && window.onOniriqueAccounts()').catch(() => {});
  }
}
ipcMain.handle('tool:accounts', (event) => (toolContents.has(event.sender.id) ? accountsState() : {}));
ipcMain.handle('tool:account-logout', async (event, name) => {
  if (!toolContents.has(event.sender.id) || !ACCOUNT_SITES[name]) return false;
  await accountLogout(name);
  return true;
});
ipcMain.handle('tool:spotify-logout', async (event) => {
  if (!toolContents.has(event.sender.id)) return false;
  const ses = webSession();
  for (const c of await ses.cookies.get({})) {
    const host = c.domain.replace(/^\./, '');
    if (/(^|\.)spotify\.com$/.test(host)) await ses.cookies.remove(`https://${host}${c.path}`, c.name).catch(() => {});
  }
  return true;
});

// La fenêtre de confirmation de CUT et CLOUD, à la DA de l'application : la page attend la réponse (appel synchrone,
// comme alert/confirm/prompt du navigateur) pendant que la fenêtre, posée sur l'application, est ouverte.
ipcMain.on('tool:dialog', (event, kind, message, value) => {
  if (!toolContents.has(event.sender.id) || !['alert', 'confirm', 'prompt'].includes(kind) || !win) { event.returnValue = kind === 'prompt' ? null : false; return; }
  const lines = String(message).split(String.fromCharCode(10)).reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 58)), 0);
  const dialogWin = new BrowserWindow({ parent: win, modal: true, show: false, frame: false, transparent: true, resizable: false, skipTaskbar: true,
    width: 500, height: Math.min(460, 150 + lines * 22 + (kind === 'prompt' ? 56 : 0)), backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'dialog-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  dialogWin.removeMenu();
  let answered = false;
  const reply = (result) => { if (answered) return; answered = true; event.returnValue = result; ipcMain.removeListener('dialog:answer', onAnswer); if (!dialogWin.isDestroyed()) dialogWin.close(); };
  const onAnswer = (e, result) => { if (e.sender === dialogWin.webContents) reply(kind === 'prompt' ? (typeof result === 'string' ? result : null) : result === true); };
  ipcMain.on('dialog:answer', onAnswer);
  dialogWin.on('closed', () => reply(kind === 'prompt' ? null : kind === 'alert'));
  dialogWin.once('ready-to-show', () => dialogWin.show());
  dialogWin.loadFile(path.join(__dirname, '..', 'renderer', 'dialog.html'), { query: { kind, message: String(message).slice(0, 2000), value: String(value).slice(0, 500), accent: accentVars } });
});

/** À la connexion ou à la déconnexion, les vues de l'ancien compte disparaissent. */
async function closeTools() {
  const views = [...toolViews.values()];
  toolViews.clear();
  pageOpen = false;
  for (const pending of views) {
    const view = await pending.catch(() => null);
    if (!view) continue;
    win?.contentView.removeChildView(view);
    view.webContents.close();
  }
  clips.sync().catch(() => {}); // les clips suivent le compte connecté
}

function createWindow() {
  // La fenêtre revient comme on l'a laissée, si elle tient encore sur un écran branché (sinon, la taille par défaut).
  const { screen } = require('electron');
  const saved = store.windowState;
  const fits = saved && Number.isFinite(saved.x) && screen.getAllDisplays().some(({ workArea: a }) =>
    saved.x < a.x + a.width - 100 && saved.x + saved.width > a.x + 100 && saved.y >= a.y - 10 && saved.y < a.y + a.height - 100);
  win = new BrowserWindow({
    width: fits ? saved.width : 1320,
    height: fits ? saved.height : 840,
    ...(fits ? { x: saved.x, y: saved.y } : {}),
    minWidth: 980,
    minHeight: 640,
    // Sur Mac, les trois boutons du système restent en place, posés sur la barre de titre de l'application.
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' } : { frame: false }),
    backgroundColor: '#0d0809',
    show: false,
    icon: path.join(__dirname, '..', 'renderer', 'assets', 'logo.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.removeMenu();
  revive(win.webContents);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (fits && saved.maximized) win.maximize(); win.show(); });
  // Le bouton « précédent » de la souris : comme « Retour » dans l'outil affiché.
  win.on('app-command', (_event, command) => { if (command === 'browser-backward' && shownTool) toolBack(shownTool).catch(() => {}); });
  // La démo d'un plugin qui se lance dans l'application met aussi CLOUD en pause.
  win.webContents.on('media-started-playing', pauseCloud);
  // Fermer la fenêtre la cache : l'application reste ouverte (icône près de l'horloge, ou dans le Dock sur Mac) et le son
  // de CLOUD continue. « Quitter » (menu de l'icône, Cmd+Q, mise à jour) la ferme pour de bon.
  win.on('close', (event) => {
    store.windowState = { ...win.getNormalBounds(), maximized: win.isMaximized() };
    if (quitting) return;
    event.preventDefault();
    win.hide();
    if (tray && process.platform === 'win32' && !store.trayHint) {
      store.trayHint = true;
      tray.displayBalloon({ iconType: 'info', title: 'ONIRIQUE CENTRAL reste ouvert', content: "Il continue ici, près de l'horloge. Clic droit sur l'icône, puis « Quitter », pour le fermer." });
    }
  });
  win.on('maximize', () => win.webContents.send('window:maximized', true));
  win.on('unmaximize', () => win.webContents.send('window:maximized', false));

  // La fenêtre n'affiche que l'application : aucun lien ne peut la faire naviguer ailleurs.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
}

let quitting = false, tray = null;
app.on('before-quit', () => { quitting = true; });
function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
function createTray() {
  const mac = process.platform === 'darwin';
  const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'renderer', 'assets', 'logo.png')).resize({ width: mac ? 18 : 32 });
  tray = new Tray(icon);
  tray.setToolTip('ONIRIQUE CENTRAL');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Ouvrir ONIRIQUE CENTRAL', click: showWindow },
    { type: 'separator' },
    { label: 'Quitter', click: () => app.quit() },
  ]));
  tray.on('click', showWindow); // Windows : clic gauche ; sur Mac, le clic ouvre le menu
}
// Mac : un clic sur l'icône du Dock rouvre la fenêtre cachée.
app.on('activate', showWindow);

/** Les erreurs remontent à l'interface sous forme de données, avec leur message d'origine. */
function handle(channel, fn) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (error) {
      if (!(error instanceof api.ApiError)) console.error(channel, error);
      return { ok: false, error: error.message || 'Erreur inattendue.', status: error.status ?? null };
    }
  });
}

const progress = (id) => (phase, ratio) => win?.webContents.send('progress', { id, phase, ratio });

async function productById(id) {
  const { products } = await api.request('GET', '/api/catalog');
  const product = products.find((p) => p.id === id);
  if (!product) throw new Error('Produit introuvable.');
  return product;
}

async function activateHere(product) {
  const { license } = await api.request('POST', '/api/licenses/activate', {
    productId: product.id, machineId: await installer.machineId(), legacyMachineId: await installer.legacyMachineId(), machineName: os.hostname(),
  });
  installer.writeLicense(product.slug, license);
}

/**
 * Tout ce dont l'interface a besoin, en un appel. Au passage, les fichiers de licence de ce PC
 * sont remis d'accord avec le serveur : renouvelés s'ils sont encore valables, retirés sinon.
 */
const renewed = new Map(); // productId → { key: le droit lu, at: l'heure du dernier renouvellement }
async function load() {
  const catalog = await api.request('GET', '/api/catalog');
  const machineId = await installer.machineId();
  const legacyId = await installer.legacyMachineId(); // les activations faites avant le 15 octobre 2026
  let me = null;
  if (store.token) {
    try {
      me = await api.request('GET', '/api/me');
    } catch (error) {
      if (error.status !== 401) throw error;
      store.token = '';
    }
  }
  const installs = await installer.status(catalog.products);
  if (me) {
    let activated = false;
    for (const product of catalog.products) {
      const right = me.entitlements[product.id];
      const here = me.activations.some((a) => a.productId === product.id && (a.machineId === machineId || a.machineId === legacyId));
      // Un plugin offert (VIP, équipe avec « Mes licences » activé) s'active tout seul là où il est installé :
      // personne n'a de clé à saisir ni de bouton à trouver. Un plugin acheté garde son activation à la main.
      const offered = right?.via === 'vip' && !here && installs[product.id].present;
      // Une activation encore sous l'ancienne empreinte : reprise par le serveur sous la nouvelle, à rafraîchir ici.
      const legacyHere = me.activations.some((a) => a.productId === product.id && a.machineId === legacyId && legacyId !== machineId);
      if (right && (here || offered)) {
        // Le bail du fichier dure 90 jours : le renouveler à chaque passage (toutes les minutes, pour chaque plugin)
        // chargeait le serveur pour rien. Une fois par lancement, puis toutes les 6 heures, ou tout de suite si le droit change.
        // L'échéance d'un droit VIP est recalculée à chaque lecture (« dans N jours ») : elle ne compte pas comme un changement.
        const key = [me.user?.id, right.via, right.type, right.licenseId, right.via === 'vip' ? '' : right.expiresAt].join('|'), last = renewed.get(product.id);
        if (offered || legacyHere || !installer.hasLicense(product.slug) || last?.key !== key || Date.now() - last.at > 6 * 3600_000) {
          try {
            await activateHere(product);
            renewed.set(product.id, { key, at: Date.now() });
            activated ||= offered || legacyHere;
          } catch { /* limite de machines atteinte, serveur injoignable : le plugin reste en démo */ }
        }
      } else {
        renewed.delete(product.id);
        // Un fichier qui résiste ne doit jamais empêcher l'application de s'ouvrir.
        try { installer.removeLicense(product.slug); } catch (error) { console.error(`Licence ${product.slug} :`, error.message); }
      }
      installs[product.id].licensed = installer.hasLicense(product.slug);
    }
    // Les activations qui viennent d'être faites doivent se voir tout de suite dans l'interface.
    if (activated) me = await api.request('GET', '/api/me');
    // Les créations d'ONIRIQUE BUILDER envoyées dans cette Centrale ; sans droit au Builder (403), elles s'effacent.
    try {
      syncBuilder((await api.request('GET', '/api/builder/centrale')).plugins);
    } catch (error) {
      try { if (error.status === 403) syncBuilder([]); } catch { /* un fichier qui résiste n'empêche pas l'ouverture */ }
      if (error.status !== 403) console.error('Builder :', error.message);
    }
  }
  // La fenêtre « nouveauté » réglée dans le panel (nouveau plugin, mise à jour…), la même que sur le site.
  let popup = null;
  try { popup = (await api.request('GET', '/api/site')).popup ?? null; } catch { /* sans elle, l'application s'ouvre quand même */ }
  return {
    catalog, me, machineId, popup,
    machineName: os.hostname(),
    installs,
    settings: { serverUrl: store.serverUrl, vst3Dir: store.vst3Dir, licenseDir: installer.LICENSE_DIR, appVersion: app.getVersion() },
  };
}

//==============================================================================
//  Fichiers choisis par l'admin : seuls les chemins sortis d'une boîte de dialogue sont acceptés.
//==============================================================================
const pickedFiles = new Set();

async function pickFile(kind) {
  const filters = kind === 'image'
    ? [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
    : [{ name: 'Plugin ou installateur', extensions: ['vst3', 'zip', 'exe', 'msi', 'pkg'] }];
  const result = await dialog.showOpenDialog(win, { properties: ['openFile'], filters });
  if (result.canceled) return null;
  const filePath = result.filePaths[0];
  pickedFiles.add(filePath);
  return { path: filePath, name: path.basename(filePath), size: fs.statSync(filePath).size };
}

function picked(filePath) {
  if (!pickedFiles.has(filePath)) throw new Error('Fichier non autorisé.');
  return filePath;
}

app.whenReady().then(async () => {
  // Le lecteur des musiques protégées (Spotify, Apple Music) : celui d'Electron de castlabs, prêt avant la fenêtre.
  if (components) await components.whenReady().catch((error) => console.error('Lecteur protégé :', error.message));
  // Sur Mac, le dossier ONIRIQUE des plugins existe dès l'ouverture, avant la première installation.
  if (process.platform === 'darwin') fs.mkdir(store.vst3Dir, { recursive: true }, () => {});
  // Sur Mac, une fois par version : les plugins déjà installés retrouvent une signature valide (voir installer.repairMac).
  if (process.platform === 'darwin' && store.macRepaired !== app.getVersion()) {
    installer.repairMac().then(() => { store.macRepaired = app.getVersion(); }).catch((error) => console.error('Remise en état des plugins :', error.message));
  }
  handle('load', load);

  // Compte avec l'A2F : sans code, la réponse { twoFactor: true } fait apparaître le champ du code.
  handle('auth:login', async (email, password, code) => {
    try {
      const { token } = await api.request('POST', '/api/auth/login', { email, password, ...(code ? { code } : {}) });
      store.token = token;
      await closeTools();
    } catch (error) {
      if (error.twoFactor && !code) return { twoFactor: true };
      throw error;
    }
  });
  // ref : le code de parrainage d'un ami ; newsletter : la case « recevoir les nouveautés d'ONIRIQUE ».
  handle('auth:register', async (email, password, name, ref, newsletter) => {
    const { token } = await api.request('POST', '/api/auth/register', { email, password, name, ref, newsletter: newsletter === true });
    store.token = token;
    await closeTools();
  });
  handle('auth:logout', async () => {
    await api.request('POST', '/api/auth/logout').catch(() => {});
    store.token = '';
    await closeTools();
  });
  handle('auth:password', async (current, next) => {
    const { token } = await api.request('POST', '/api/me/password', { current, next });
    store.token = token;
    await closeTools();
  });

  // Passe-plat vers l'API pour tout ce qui n'a pas besoin du disque ni du jeton.
  handle('api', (method, route, body) => {
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) throw new Error('Méthode invalide.');
    return api.request(method, route, body);
  });

  // productIds : les plugins choisis pour un abonnement à la carte (kind "pick").
  // promo : le code promo entré au moment de payer (le serveur recalcule le prix).
  handle('checkout', async (kind, id, productIds, promo) => {
    const result = await api.request('POST', '/api/checkout', { kind, id, productIds, promo });
    if (result.url) {
      // Seules les pages de paiement de Stripe et de Lemon Squeezy s'ouvrent d'ici.
      if (!/^https:\/\/(checkout\.stripe\.com|[a-z0-9-]+\.lemonsqueezy\.com)\//.test(result.url)) throw new Error('Adresse de paiement inattendue.');
      await shell.openExternal(result.url);
    }
    return { mode: result.mode };
  });

  handle('plugin:install', async (productId) => {
    const product = await productById(productId);
    const record = await installer.install(product, progress(productId));
    await activateHere(product).catch(() => {});
    return record;
  });
  handle('plugin:uninstall', async (productId) => installer.uninstall(await productById(productId)));
  // « Ouvrir » : le chemin vient de l'état calculé ici, jamais de l'interface.
  handle('plugin:open', async (productId) => {
    const product = await productById(Number(productId));
    const { launch } = (await installer.status([product]))[product.id];
    if (!launch) throw new Error("Ce logiciel est introuvable sur ce PC : réinstallez-le.");
    const problem = await shell.openPath(launch);
    if (problem) throw new Error(`Impossible d'ouvrir ${product.name} : ${problem}`);
  });
  handle('plugin:reveal', (productId) => {
    const record = store.installed[productId];
    if (record?.path && fs.existsSync(record.path)) shell.showItemInFolder(record.path);
    else shell.openPath(store.vst3Dir);
  });
  handle('license:activate', async (productId) => activateHere(await productById(productId)));
  // Une clé entrée dans Licences : rattachée au compte, puis le plugin s'active tout de suite sur ce PC, sans passer par
  // Mes plugins. Une clé ALL LICENCE active ceux de ses plugins déjà installés ici (les autres s'activent à l'installation).
  handle('license:redeem', async (key) => {
    const result = await api.request('POST', '/api/licenses/redeem', { key });
    const { products } = await api.request('GET', '/api/catalog');
    const me = await api.request('GET', '/api/me');
    const installs = result.productId ? null : await installer.status(products);
    const targets = products.filter((p) => me.entitlements[p.id] && (result.productId ? p.id === result.productId : installs[p.id]?.present));
    const activated = [];
    let failure = null;
    for (const product of targets) {
      try { await activateHere(product); activated.push(product.name); } catch (error) { failure = error.message; }
    }
    return { ...result, activated, failure };
  });
  handle('license:deactivate', async (productId, machineId) => {
    const product = await productById(productId);
    const own = await installer.machineId();
    await api.request('POST', '/api/licenses/deactivate', { productId, machineId: machineId || own });
    if (!machineId || machineId === own) installer.removeLicense(product.slug);
  });

  handle('admin:pick', pickFile);

  /**
   * L'image de l'interface d'un plugin qui n'en a pas encore, à partir de son .vst3 (outil onirique-probe : il charge
   * le plugin et ouvre son interface à l'écran). Plus de démo interactive : les fiches montrent des vidéos, sinon
   * l'image. Un plugin qui a déjà son image (les images HD des fiches) n'est pas touché. Un échec ici n'annule pas la
   * version déjà publiée.
   */
  async function publishDemo(productId, vst3Path, report) {
    const probe = app.isPackaged
      ? path.join(process.resourcesPath, 'onirique-probe.exe')
      : path.join(__dirname, '..', '..', 'tools', 'probe', 'build', 'OniriqueProbe_artefacts', 'Release', 'OniriqueProbe.exe');
    if (!fs.existsSync(probe)) throw new Error("l'outil de démo n'est pas installé avec cette application.");

    // Le plugin est photographié activé : sans licence sur ce PC, sa page « Activation requise » couvre l'interface
    // et se retrouve sur l'image du produit et dans toute la démo.
    const product = await productById(productId);
    if (product.image) return;
    if (product.priceCents > 0) {
      await activateHere(product).catch(() => {});
      if (!installer.hasLicense(product.slug)) {
        throw new Error("le plugin n'est pas activé sur ce PC, son aperçu montrerait la page d'activation. Activez-le dans Mes plugins, puis relancez.");
      }
    }

    const out = fs.mkdtempSync(path.join(app.getPath('temp'), 'onirique-demo-'));
    try {
      await new Promise((resolve, reject) => {
        const child = spawn(probe, [vst3Path, out], { windowsHide: false });
        let message = '';
        child.stdout.on('data', (chunk) => {
          for (const line of chunk.toString().split(/\r?\n/)) {
            const step = line.match(/^PROGRESSION (\d+)\/(\d+)/);
            if (step) report('demo', Number(step[1]) / Number(step[2]));
            if (line.startsWith('ERREUR')) message = line.slice(7);
          }
        });
        const timer = setTimeout(() => child.kill(), 15 * 60_000);
        child.on('error', reject);
        child.on('close', (code) => {
          clearTimeout(timer);
          code === 0 ? resolve() : reject(new Error(message || "le plugin n'a pas pu être chargé."));
        });
      });
      await api.upload('PUT', `/api/admin/products/${productId}/image`, path.join(out, 'base.png'), 'image/png', () => {});
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  }
  handle('admin:uploadVersion', async ({ productId, version, notes, filePath, platform }) => {
    const file = picked(filePath);
    const report = progress(`upload:${productId}`);
    const query = new URLSearchParams({ version, notes: notes || '', filename: path.basename(file), platform: platform === 'mac' ? 'mac' : 'win' });
    const published = await api.upload('POST', `/api/admin/products/${Number(productId)}/versions?${query}`, file,
      'application/octet-stream', (ratio) => report('upload', ratio));
    let demo = null; // null : pas un .vst3, donc pas de démo
    if (/\.vst3$/i.test(file) && platform !== 'mac') {
      demo = await publishDemo(Number(productId), file, report).then(() => ({ ok: true }), (error) => ({ ok: false, message: error.message }));
    }
    return { ...published, demo };
  });
  handle('admin:refreshDemo', async (productId) => {
    const product = await productById(Number(productId));
    if (!product.latest || !/\.vst3$/i.test(product.latest.filename)) throw new Error("La version en ligne n'est pas un fichier .vst3.");
    const report = progress(`upload:${product.id}`);
    const temp = path.join(app.getPath('temp'), 'onirique-central', `demo-${product.latest.id}.vst3`);
    try {
      await api.download(`/api/download/${product.latest.id}`, temp, product.latest, (ratio) => report('download', ratio));
      await publishDemo(product.id, temp, report);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  });

  handle('open:webmail', () => shell.openExternal('https://mail.ionos.fr'));
  // Le site ONIRIQUE, dans le navigateur : l'accueil ou une de ses pages (jamais une adresse venue d'ailleurs).
  handle('open:site', (page) => {
    const allowed = ['', 'boutique.html', 'compte.html', 'support.html', 'outils.html', 'compte.html#parrainage'];
    return shell.openExternal('https://onirique.store/' + (allowed.includes(page) ? page : ''));
  });
  // ONIRIQUE CUT et ONIRIQUE CLOUD, dans la fenêtre de l'application : la page du site posée dans le panneau
  // principal, à l'endroit que l'interface indique, et habillée aux couleurs de l'application (tool-skin.css, ici
  // seulement : le site ne change pas).
  handle('tool:show', async (tool, bounds, lang) => {
    await toolView(tool, lang);
    const view = await viewFor(tool);
    toolBounds = Object.fromEntries(['x', 'y', 'width', 'height'].map((k) => [k, Math.max(0, Math.round(Number(bounds?.[k]) || 0))]));
    // L'outil déjà à l'écran change seulement de place (le menu qui se déplie, image par image) : rien d'autre à refaire,
    // sinon CLOUD serait regaré et relu à chaque image de l'animation.
    if (shownTool === tool && shownView === view && !frozen && fullView?.view !== view) return view.setBounds(toolBounds);
    for (const other of toolViews.values()) if ((await other) !== view) await hideView(await other);
    if (!win.contentView.children.includes(view)) win.contentView.addChildView(view);
    if (fullView?.view === view) coverWindow(); else view.setBounds(toolBounds);
    // Une fenêtre de l'application est ouverte : l'outil reste caché derrière son image.
    if (frozen) await hideView(view); else await showView(view);
    shownTool = tool; shownView = frozen ? null : view;
    if (tool === 'cut' && !store.cutUsed) store.cutUsed = true;
  });
  // CUT préparé en fond (page chargée, cachée) pour s'ouvrir sans attente, chez qui s'en sert déjà.
  handle('tool:warm', (lang) => { if (store.token && store.cutUsed && !toolViews.has('cut')) toolView('cut', lang); });
  // Un clic sur la rubrique déjà ouverte : retour à l'accueil de l'outil (après une page d'écoute, une autre page…).
  // « Retour » : la page d'avant dans l'outil (une page de profil, d'écoute, la carte…), comme le bouton précédent de la souris.
  handle('tool:back', (tool) => toolBack(tool));
  // Les boutons du haut de CLOUD (Mon profil, Messages, HM, Réglages, SCAN) : dans l'application, ils sont rangés dans
  // le menu de gauche (tool-skin.css les cache sur la page). L'interface lit leur état et les « clique » dans CLOUD.
  const CLOUD_BUTTONS = 'a.install[href="profil"], a.install[href="messages"], #hm-open, #settings-open, #scan-open';
  handle('tool:cloud-buttons', async () => {
    const web = await cloudWeb();
    if (!web) return [];
    return web.executeJavaScript(`[...document.querySelectorAll(${JSON.stringify(CLOUD_BUTTONS)})].map((b) => ({
      label: b.textContent.trim(), hidden: b.hidden, pressed: b.getAttribute("aria-pressed") === "true", title: b.title || "" }))`).catch(() => []);
  });
  handle('tool:cloud-press', async (index) => {
    const web = await cloudWeb();
    if (!web || !Number.isInteger(index) || index < 0 || index > 10) return;
    // Une fenêtre de CLOUD (HM, Réglages, SCAN) s'ouvre sur CLOUD : la page ouverte par-dessus se referme d'abord.
    await closePage();
    await web.executeJavaScript(`document.querySelectorAll(${JSON.stringify(CLOUD_BUTTONS)})[${index}]?.click()`).catch(() => {});
  });
  handle('tool:home', async (tool) => {
    if (!toolViews.has(tool)) return;
    if (tool === 'cloud' && pageOpen) return closePage();
    const web = (await toolViews.get(tool)).webContents;
    if (pageOf(web.getURL()) !== TOOL_PAGES[tool].replace(/\.html$/, '')) await web.loadURL(`${SITE}/${TOOL_PAGES[tool]}`).catch(() => {});
    else web.executeJavaScript('location.hash = ""; scrollTo(0, 0)').catch(() => {});
  });
  // « Reset » : l'outil repart de zéro (la page rechargée, ce qui était en cours oublié).
  handle('tool:reset', async (tool) => {
    if (!toolViews.has(tool)) return;
    if (tool === 'cloud') await closePage();
    const web = (await toolViews.get(tool)).webContents;
    await web.executeJavaScript(`try { for (const k of Object.keys(sessionStorage)) if (k !== 'onirique.token') sessionStorage.removeItem(k); } catch {}`).catch(() => {});
    await web.loadURL(`${SITE}/${TOOL_PAGES[tool]}`).catch(() => {});
  });
  // Une fenêtre de l'application (Paramètres, confirmation…) s'ouvre : la page de l'outil, posée par-dessus
  // l'interface, passerait devant et prendrait les clics. Elle est remplacée par son image le temps de la fenêtre.
  handle('tool:freeze', async () => {
    frozen = true;
    if (!shownTool || !toolViews.has(shownTool)) return null;
    const view = await viewFor(shownTool);
    const image = view.getVisible() ? await view.webContents.capturePage().catch(() => null) : null;
    if (frozen) await hideView(view);
    return image ? image.toDataURL() : null;
  });
  handle('tool:thaw', async () => {
    frozen = false;
    if (shownTool && toolViews.has(shownTool)) { const view = await viewFor(shownTool); view.setBounds(toolBounds); await showView(view); }
  });
  // Les comptes Twitch et YouTube de la WATCHPARTY, depuis les Paramètres : l'état, la connexion (sa page dans une petite
  // fenêtre, dans la session des pages du site), la déconnexion.
  handle('accounts:state', () => accountsState());
  handle('accounts:login', (name) => new Promise((resolve, reject) => {
    if (!ACCOUNT_LOGIN[name]) return reject(new Error('Compte inconnu.'));
    const w = new BrowserWindow({ parent: win, modal: true, width: 520, height: 760, autoHideMenuBar: true, backgroundColor: '#09080A',
      webPreferences: { session: webSession(), contextIsolation: true, sandbox: true, nodeIntegration: false } });
    w.loadURL(ACCOUNT_LOGIN[name]).catch(() => {});
    // Connecté : la fenêtre se ferme d'elle-même (le cookie du compte vient d'arriver).
    const check = setInterval(async () => { if (!w.isDestroyed() && (await accountsState())[name]) w.close(); }, 1500);
    w.on('closed', async () => { clearInterval(check); accountsChanged(); resolve(await accountsState()); });
  }));
  handle('accounts:logout', async (name) => { if (!ACCOUNT_SITES[name]) throw new Error('Compte inconnu.'); await accountLogout(name); return accountsState(); });
  handle('tool:hide', async () => {
    shownTool = null; for (const view of toolViews.values()) await hideView(await view); });
  // Répondre à une demande de support : la messagerie de ce PC s'ouvre sur un message adressé à la personne.
  handle('open:mail', (email, subject) => {
    if (typeof email !== 'string' || !/^[^\s@<>"'?&]+@[^\s@<>"'?&]+\.[^\s@<>"'?&]+$/.test(email)) throw new Error('Adresse e-mail invalide.');
    return shell.openExternal(`mailto:${email}?subject=${encodeURIComponent(`Re: ${String(subject || '').slice(0, 120)}`)}`);
  });

  const imageType = (file) => {
    const type = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }[path.extname(file).toLowerCase()];
    if (!type) throw new Error('Image attendue : PNG, JPEG ou WebP.');
    return type;
  };
  // L'image choisie est remise à l'interface pour y être cadrée, puis revient rognée (JPEG) pour être envoyée.
  handle('admin:imageData', (filePath) => {
    const file = picked(filePath);
    if (fs.statSync(file).size > 30 * 1024 * 1024) throw new Error('Image trop lourde (30 Mo au plus).');
    return `data:${imageType(file)};base64,${fs.readFileSync(file).toString('base64')}`;
  });
  handle('admin:uploadImageData', async ({ productId, dataUrl }) => {
    const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl));
    if (!match) throw new Error('Image invalide.');
    const file = path.join(app.getPath('temp'), `onirique-image-${crypto.randomBytes(6).toString('hex')}.jpg`);
    fs.writeFileSync(file, Buffer.from(match[1], 'base64'));
    try {
      return await api.upload('PUT', `/api/admin/products/${Number(productId)}/image?manual=1`, file, 'image/jpeg', () => {});
    } finally {
      fs.rmSync(file, { force: true });
    }
  });
  handle('admin:uploadImage', ({ productId, filePath }) => {
    const file = picked(filePath);
    return api.upload('PUT', `/api/admin/products/${Number(productId)}/image?manual=1`, file, imageType(file), () => {});
  });

  // Photo de profil : une image choisie sur cet ordinateur. Rien n'est envoyé si la fenêtre de choix est refermée.
  // La photo d'ingé d'un fondateur, reprise de son profil Instagram. Instagram ne la donne plus aux serveurs : une
  // fenêtre invisible ouvre le profil public, comme un visiteur, depuis la connexion de ce PC ; la photo trouvée est
  // envoyée au serveur. Rien n'est gardé de la visite (session à part, effacée ensuite).
  handle('me:instagramAvatar', async (handle) => {
    if (typeof handle !== 'string' || !/^[A-Za-z0-9._]{1,30}$/.test(handle)) throw new Error('Compte Instagram invalide.');
    const { session } = require('electron');
    const visit = session.fromPartition(`instagram-${Date.now()}`);
    const page = new BrowserWindow({ show: false, width: 1100, height: 900, webPreferences: { session: visit, javascript: true, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    page.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    try {
      page.webContents.setUserAgent(page.webContents.getUserAgent().replace(/ (Electron|onirique-central)\/[\d.]+/gi, ''));
      await page.loadURL(`https://www.instagram.com/${handle}/`);
      let src = null;
      for (let i = 0; i < 30 && !src; i++) {
        await new Promise((r) => setTimeout(r, 500));
        src = await page.webContents.executeJavaScript(`(() => {
          const img = [...document.images].find((i) => /profile picture|photo de profil/i.test(i.alt) && i.naturalWidth > 0);
          return img ? img.src : (document.querySelector('meta[property="og:image"]') || {}).content || null;
        })()`).catch(() => null);
        // L'image par défaut d'Instagram (sans photo ou profil introuvable) ne compte pas.
        if (src && !/cdninstagram\.com\/v\/|fbcdn\.net\/v\//.test(src)) src = null;
      }
      if (!src) throw new Error("Photo introuvable : vérifiez que le compte Instagram existe et qu'il est public.");
      const url = new URL(src);
      if (url.protocol !== 'https:' || !/(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(url.hostname)) throw new Error('Adresse de photo inattendue.');
      const response = await visit.fetch(url.href);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!response.ok || bytes.length < 500 || bytes.length > 2 * 1024 * 1024) throw new Error("La photo d'Instagram n'a pas pu être lue.");
      const file = path.join(os.tmpdir(), `onirique-instagram-${process.pid}.jpg`);
      fs.writeFileSync(file, bytes);
      try {
        return await api.upload('PUT', '/api/me/engineer-avatar', file, 'image/jpeg', () => {});
      } finally {
        fs.rmSync(file, { force: true });
      }
    } finally {
      page.destroy();
      visit.clearStorageData().catch(() => {});
    }
  });

  handle('me:avatar', async () => {
    const file = await pickFile('image');
    if (!file) return null;
    return api.upload('PUT', '/api/me/avatar', file.path, imageType(file.path), () => {});
  });

  // Les images du serveur sont remises à l'interface en data: URL (la CSP n'autorise aucune origine distante).
  const media = new Map();
  // width (facultatif) : la version réduite du serveur (/api/media?w=), pour l'affichage ; sans, l'original (à rogner).
  handle('media', async (route, width) => {
    if (!/^\/api\/media\/[a-f0-9]{32}\.(png|jpg|webp)$/.test(route)) throw new Error('Image invalide.');
    if (width) route += '?w=' + (width === 1920 ? 1920 : 1280);
    if (!media.has(route)) {
      const response = await fetch(store.serverUrl + route);
      if (!response.ok) throw new Error('Image introuvable.');
      const type = response.headers.get('content-type') || 'image/png';
      media.set(route, `data:${type};base64,${Buffer.from(await response.arrayBuffer()).toString('base64')}`);
    }
    return media.get(route);
  });

  // La démo interactive d'un plugin (gros fichier JSON, images comprises) est gardée en mémoire après le premier affichage.
  const demos = new Map();
  handle('demo', async (route) => {
    if (!/^\/api\/media\/[a-f0-9]{32}\.json$/.test(route)) throw new Error('Démo invalide.');
    if (!demos.has(route)) {
      const response = await fetch(store.serverUrl + route);
      if (!response.ok) throw new Error('Démo introuvable.');
      const demo = await response.json();
      if (demo.format !== 'onirique-demo-v1') throw new Error('Démo illisible.');
      demos.set(route, demo);
    }
    return demos.get(route);
  });

  handle('settings:server', async (url) => {
    const parsed = new URL(String(url).trim());
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error("L'adresse doit commencer par http:// ou https://");
    const clean = parsed.origin;
    const response = await fetch(`${clean}/api/health`).catch(() => null);
    if (!response?.ok) throw new Error(`Aucun serveur ONIRIQUE CENTRAL à l'adresse ${clean}.`);
    if (clean !== store.serverUrl) {
      store.serverUrl = clean;
      store.token = '';
      media.clear();
    }
  });
  // L'image de fond choisie : réduite et copiée dans le dossier de l'application, sur ce PC seulement (jamais envoyée).
  const backgroundFile = () => path.join(app.getPath('userData'), 'fond.jpg');
  const backgroundData = () => (store.prefs.background && fs.existsSync(backgroundFile())
    ? `data:image/jpeg;base64,${fs.readFileSync(backgroundFile()).toString('base64')}` : null);
  handle('settings:background', async (action) => {
    if (action === 'remove') { fs.rmSync(backgroundFile(), { force: true }); store.setPref('background', null); return null; }
    if (action !== 'pick') return backgroundData();
    const result = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg'] }] });
    if (result.canceled) return backgroundData();
    let image = nativeImage.createFromPath(result.filePaths[0]);
    if (image.isEmpty()) throw new Error('Image illisible : choisissez un PNG ou un JPEG.');
    if (image.getSize().width > 2560) image = image.resize({ width: 2560, quality: 'best' });
    fs.writeFileSync(backgroundFile(), image.toJPEG(88));
    store.setPref('background', true);
    return backgroundData();
  });
  handle('settings:vst3Dir', async (reset) => {
    if (reset) return void (store.vst3Dir = store.DEFAULT_VST3_DIR);
    const result = await dialog.showOpenDialog(win, { properties: ['openDirectory'], defaultPath: store.vst3Dir });
    if (!result.canceled) store.vst3Dir = result.filePaths[0];
  });

  // Aperçu d'un e-mail du panel admin : sa propre fenêtre, sans script, sans navigation (les liens ne s'ouvrent pas).
  handle('admin:previewMail', (html) => {
    const preview = new BrowserWindow({ width: 720, height: 900, title: 'Aperçu de l\'e-mail', parent: win, autoHideMenuBar: true, backgroundColor: '#0d0809',
      webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    preview.webContents.on('will-navigate', (event) => event.preventDefault());
    preview.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    preview.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(String(html).slice(0, 2_000_000)));
  });
  handle('clipboard', (text) => clipboard.writeText(String(text).slice(0, 5000)));
  // Ouvrir la CENTRAL au démarrage de Windows : sans argument, l'état ; avec true ou false, le change. Seulement pour
  // l'application installée (une version de développement s'inscrirait à sa place).
  handle('settings:login', (on) => {
    if (typeof on === 'boolean') {
      if (!app.isPackaged) throw new Error('Seule l’application installée peut s’ouvrir au démarrage de Windows.');
      app.setLoginItemSettings({ openAtLogin: on });
    }
    return app.getLoginItemSettings().openAtLogin;
  });

  ipcMain.on('window', (_event, action) => {
    if (action === 'minimize') win.minimize();
    else if (action === 'maximize') win.isMaximized() ? win.unmaximize() : win.maximize();
    else if (action === 'close') win.close();
    else if (action === 'reload') win.webContents.reload(); // changement de langue
  });

  createWindow();
  createTray();
  clips.init({ handle, getWin: () => win, site: SITE, audiotap: AUDIOTAP });
  clips.sync().catch(() => {});
  win.webContents.once('did-finish-load', () => openLink(earlyLink || process.argv.find((a) => /^onirique:\/\//i.test(a))));
  createMini();
  setTimeout(checkInvites, 4000);
  setInterval(checkInvites, 15_000).unref();
  startAutoUpdate();
});

// Les liens onirique:// : onirique://hm/CODE ouvre CLOUD sur ce HM, onirique://watchparty/CODE ouvre cette WATCHPARTY (le site le propose avant de le rejoindre dans le
// navigateur). L'application, déjà lancée ou non, vient au premier plan.
// Seule l'application installée s'inscrit : une version de développement (npm start) ne doit pas lui prendre les liens.
if (app.isPackaged) app.setAsDefaultProtocolClient('onirique');
app.on('second-instance', (_event, argv) => {
  showWindow();
  openLink(argv.find((a) => /^onirique:\/\//i.test(a)));
});
// Mac : le lien arrive par open-url, parfois avant la fenêtre.
let earlyLink = null;
app.on('open-url', (event, url) => { event.preventDefault(); if (win) openLink(url); else earlyLink = url; });
let linkSeq = 0;
async function openLink(url) {
  const m = /^onirique:\/\/(hm|watchparty)\/([\w-]{1,32})\/?$/i.exec(String(url || ''));
  if (!m || !win || win.webContents.isLoading()) return;
  const seq = ++linkSeq;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  if (m[1].toLowerCase() === 'watchparty') {
    win.webContents.send('navigate', 'watchparty');
    for (let i = 0; i < 600 && !toolViews.has('watchparty'); i++) await new Promise((r) => setTimeout(r, 500));
    const view = toolViews.has('watchparty') ? await toolViews.get('watchparty').catch(() => null) : null;
    if (view && seq === linkSeq) view.webContents.loadURL(`${SITE}/watchparty#${m[2]}`).catch(() => {});
    return;
  }
  win.webContents.send('navigate', 'cloud');
  // CLOUD se crée quand l'interface l'affiche (après la connexion au compte, s'il le faut) : on l'attend 5 minutes au plus.
  for (let i = 0; i < 600 && !toolViews.has('cloud'); i++) await new Promise((r) => setTimeout(r, 500));
  const web = toolViews.has('cloud') ? (await toolViews.get('cloud').catch(() => null))?.webContents : null;
  if (!web || seq !== linkSeq) return;
  if (pageOpen) await closePage();
  web.executeJavaScript(`location.hash = ${JSON.stringify('#/hm/' + m[2])}`).catch(() => {});
}

/**
 * Mise à jour automatique : à chaque lancement (puis toutes les deux heures), l'application regarde sur le site
 * s'il existe une version plus récente, la télécharge en arrière-plan et l'installe à la fermeture.
 * À la réouverture, c'est la nouvelle version. Le journal est dans le dossier de données de l'application (update.log).
 */
let updateReady = null;
function startAutoUpdate() {
  if (!app.isPackaged) return; // en développement, il n'y a rien à mettre à jour
  const logFile = path.join(app.getPath('userData'), 'update.log');
  const log = (text) => fs.appendFile(logFile, `${new Date().toISOString()} ${text}\n`, () => {});
  try { if (fs.statSync(logFile).size > 200_000) fs.rmSync(logFile); } catch { /* pas encore de journal */ }
  const ready = (version) => {
    updateReady = version;
    win?.webContents.send('update:ready', version);
  };
  // Sur Mac, macOS refuse le mécanisme habituel pour une application non signée : elle se met à jour elle-même.
  if (process.platform === 'darwin') {
    log(`vérification (version installée ${app.getVersion()})`);
    return macUpdate.start(app, log, ready);
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  // La mise à jour téléchargée n'est installée que si sa signature (latest.yml, champ signature) est bonne. electron-updater
  // n'appelle cette vérification que si app-update.yml porte un publisherName (package.json, build.publish).
  let annonce = null;
  autoUpdater.verifyUpdateCodeSignature = async (_noms, fichier) => {
    const refus = await verifierMaj('ONIRIQUE CENTRAL', annonce, fichier);
    if (refus) log(refus);
    return refus;
  };
  autoUpdater.on('checking-for-update', () => log(`vérification (version installée ${app.getVersion()})`));
  autoUpdater.on('update-available', (info) => { annonce = info; log(`version ${info.version} disponible, téléchargement`); });
  autoUpdater.on('update-not-available', () => log('à jour'));
  autoUpdater.on('error', (error) => log(`erreur : ${error.message}`));
  autoUpdater.on('update-downloaded', (info) => {
    log(`version ${info.version} téléchargée, installation à la fermeture`);
    ready(info.version);
  });

  const check = () => autoUpdater.checkForUpdates().catch((error) => log(`vérification impossible : ${error.message}`));
  check();
  setInterval(check, 2 * 3600_000).unref();
}

ipcMain.handle('update:state', () => updateReady);
ipcMain.on('update:install', () => {
  if (!updateReady) return;
  if (process.platform === 'darwin') macUpdate.installNow(app);
  else autoUpdater.quitAndInstall(true, true);
});

// Les réglages de l'interface, lus avant son premier script (preload) et écrits un par un.
// mic et speaker : le nom de l'appareil choisi (les identifiants changent d'une session à l'autre), '' pour celui de Windows ou macOS.
const deviceName = (v) => typeof v === 'string' && v.length <= 200;
const PREFS = { accent: (v) => /^#[0-9a-f]{6}$/i.test(v), lang: (v) => v === 'fr' || v === 'en', mic: deviceName, speaker: deviceName, camera: deviceName };
ipcMain.on('prefs:get', (event) => { event.returnValue = event.sender === win?.webContents ? store.prefs : {}; });
ipcMain.handle('prefs:set', (event, key, value) => {
  if (event.sender !== win?.webContents || !PREFS[key]?.(value)) return false;
  store.setPref(key, value);
  if (key === 'mic' || key === 'speaker' || key === 'camera') for (const v of toolViews.values()) v.then((view) => setAudioDevices(view.webContents), () => {});
  return true;
});

// La fenêtre ne se ferme que pour quitter (voir win.on('close')).
app.on('window-all-closed', () => app.quit());
