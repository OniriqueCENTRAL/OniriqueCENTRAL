// Le lecteur de « Mes sons », commun à mes-sons.html (le membre) et ecoute.html (l'auditeur d'un lien) : une barre
// flottante en bas de page (pochette, forme d'onde, précédent, lecture, suivant, aléatoire, répétition, file, volume)
// et, en la dépliant, la grande forme d'onde avec les commentaires placés dessus, la vitesse et la boucle. Sur téléphone,
// la barre s'ouvre en lecteur plein écran : pochette ronde, forme d'onde qui défile sous la tête de lecture, partager,
// précédent, lecture, suivant, répétition, et en bas la file, les commentaires, les paroles et les réglages.
//
//   const player = OniriquePlayer.create({ onPlay(item), onComment(item, at, text, name) → Promise<comment>, askName,
//                                          onDelete(item, comment) → Promise, onChange(item), onShare(item) })
//   player.play(items, index)   joue une liste (un projet) à partir de ce titre ; player.enqueue(item) l'ajoute à la file
//   item : { key, id, trackId, title, feat, subtitle, cover, url, downloadUrl, duration, peaks, comments, lyrics }
//   OniriquePlayer.parseLyrics(text) → [{ at, text }] : les paroles au format LRC, at en secondes (null : ligne sans repère)
//   player.setAccent(color)      la couleur de la lecture (celle de la pochette du projet), null : celle de la page (du compte)
//   OniriquePlayer.peaksOf(file) → Promise<{ peaks, duration }>, calculés dans le navigateur à l'envoi
//   OniriquePlayer.tint(url)     → Promise<{ accent, glow, deep } | null>, les couleurs tirées d'une pochette
//   OniriquePlayer.stageLabel(s) → « Maquette », « V2 », « Final », le texte libre du membre, ou rien
//   OniriquePlayer.releaseLabel(d) → « Date de sortie prévue : 4 décembre 2026 » (à venir) ou « Date de sortie : … » (passée)
//   OniriquePlayer.engines       les lecteurs des plateformes (assets/platforms.js) : un titre { engine, extId }
//                                se joue en entier par le compte de l'auditeur, sous la même interface ; sans compte
//                                (ou si la plateforme refuse), son url (l'extrait de 30 s) prend le relais.
//   OniriquePlayer.icon(name)    → une icône SVG (play, pause, prev, next, shuffle, repeat, repeat1, queue, volume, mute,
//                                  link, more, plus, close, back, download, chevron, star)
(() => {
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter((c) => c !== null && c !== undefined));
    return node;
  };
  const time = (s) => {
    s = Math.max(0, Math.floor(s || 0));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  };

  const PATHS = {
    play: '<path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.6-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill="currentColor"/>',
    pause: '<rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/>',
    prev: '<path d="M18 6.5v11a.8.8 0 0 1-1.25.66L9 12.66a.8.8 0 0 1 0-1.32l7.75-5.5A.8.8 0 0 1 18 6.5Z" fill="currentColor"/><rect x="5.5" y="6" width="2.4" height="12" rx="1" fill="currentColor"/>',
    next: '<path d="M6 6.5v11a.8.8 0 0 0 1.25.66L15 12.66a.8.8 0 0 0 0-1.32l-7.75-5.5A.8.8 0 0 0 6 6.5Z" fill="currentColor"/><rect x="16.1" y="6" width="2.4" height="12" rx="1" fill="currentColor"/>',
    shuffle: '<path d="M3 7h3.5c2 0 3 1 4.2 2.8l2.6 4.4C14.5 16 15.5 17 17.5 17H21M3 17h3.5c1.4 0 2.3-.5 3.1-1.4M14.4 8.4c.8-.9 1.7-1.4 3.1-1.4H21M18.5 4.5 21 7l-2.5 2.5M18.5 14.5 21 17l-2.5 2.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    repeat: '<path d="M4 11V9.5A3.5 3.5 0 0 1 7.5 6H19m0 0-2.5-2.5M19 6l-2.5 2.5M20 13v1.5a3.5 3.5 0 0 1-3.5 3.5H5m0 0 2.5 2.5M5 18l2.5-2.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    repeat1: '<path d="M4 11V9.5A3.5 3.5 0 0 1 7.5 6H19m0 0-2.5-2.5M19 6l-2.5 2.5M20 13v1.5a3.5 3.5 0 0 1-3.5 3.5H5m0 0 2.5 2.5M5 18l2.5-2.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M11.2 10.2 12.4 9.4v5.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
    queue: '<path d="M4 6h16M4 11h16M4 16h9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M16 14.5v5l4-2.5Z" fill="currentColor"/>',
    volume: '<path d="M4 9.5h3l4.5-4v13L7 14.5H4Z" fill="currentColor"/><path d="M15 9a4 4 0 0 1 0 6M17.5 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    mute: '<path d="M4 9.5h3l4.5-4v13L7 14.5H4Z" fill="currentColor"/><path d="m15.5 9.5 5 5m0-5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    user: '<circle cx="12" cy="8" r="3.6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4.8 20a7.2 7.2 0 0 1 14.4 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    more: '<circle cx="5.5" cy="12" r="1.7" fill="currentColor"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/><circle cx="18.5" cy="12" r="1.7" fill="currentColor"/>',
    plus: '<path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    close: '<path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    back: '<path d="M15 5 8 12l7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    chevron: '<path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    download: '<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
    down: '<path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    share: '<path d="M12 15V4m0 0L8 8m4-4 4 4M7 11H6a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    lyrics: '<path d="M12 3.5a3 3 0 0 0-3 3V12a3 3 0 0 0 6 0V6.5a3 3 0 0 0-3-3ZM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    comment: '<path d="M12 4c4.7 0 8.5 3.2 8.5 7.2S16.7 18.4 12 18.4c-1 0-2-.1-2.9-.4L4.5 20l1.3-3.7C4.3 15 3.5 13.2 3.5 11.2 3.5 7.2 7.3 4 12 4Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
    sliders: '<path d="M4 7h9m4 0h3M4 12h3m4 0h9M4 17h11m4 0h1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="15" cy="7" r="2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="9" cy="12" r="2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="17" cy="17" r="2" fill="none" stroke="currentColor" stroke-width="1.8"/>',
    expand: '<path d="m6 15 6-6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15ZM10 20.5a2.2 2.2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>',
    star: '<path d="M12 1.5 13.3 10.7 22.5 12 13.3 13.3 12 22.5 10.7 13.3 1.5 12 10.7 10.7Z" fill="currentColor"/>',
  };
  const icon = (name) => {
    const span = document.createElement("span");
    span.className = "op-icon";
    span.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">${PATHS[name]}</svg>`;
    return span;
  };

  const css = `
.op-icon { display: inline-grid; place-items: center; line-height: 0; }
.op-pill { position: fixed; left: 50%; bottom: calc(14px + env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 40; width: min(1120px, calc(100vw - 24px));
  display: flex; align-items: center; gap: 10px; padding: 8px 12px 8px 8px; border-radius: 999px; border: 1px solid var(--line);
  background: var(--glass-deep); box-shadow: 0 20px 60px -20px rgba(0,0,0,.9), 0 0 40px -18px var(--op-accent, rgba(var(--acc),.55)); }
.op-pill[hidden], .op-sheet[hidden], .op-queue[hidden], .op-comments[hidden] { display: none; }
.op-cover { flex: none; width: 44px; height: 44px; border-radius: 50%; object-fit: cover; background: linear-gradient(135deg, rgb(var(--acc-lo)), var(--deep)); border: 1px solid var(--line); cursor: pointer; }
.op-pill.playing .op-cover { animation: op-spin 9s linear infinite; will-change: transform; }
@keyframes op-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .op-pill.playing .op-cover { animation: none; } }
.op-meta { min-width: 0; width: 170px; flex: none; cursor: pointer; line-height: 1.25; }
.op-meta b { display: block; font: 700 13px var(--f-body); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.op-meta b .op-feat, .op-head b .op-feat { display: inline-block; margin-left: 6px; padding: 1px 8px; border-radius: 999px; border: 1px solid var(--line); background: rgba(255,255,255,.05); font: 600 10.5px/1.5 var(--f-body); color: var(--mist); vertical-align: 1px; }
.op-meta > span { display: block; font-size: 12px; color: var(--haze); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.op-mini { flex: 1; min-width: 200px; height: 44px; cursor: pointer; touch-action: none; display: block; }
.op-time { flex: none; font: 500 11px var(--f-mono); color: var(--haze); white-space: nowrap; }
.op-btn { flex: none; width: 36px; height: 36px; display: grid; place-items: center; border: 0; border-radius: 50%; background: none; color: var(--mist); cursor: pointer; }
.op-btn:hover { background: rgba(255,255,255,.06); }
.op-btn.on { color: var(--op-accent, var(--ember)); }
.op-btn.main { width: 42px; height: 42px; background: var(--lit); color: #fff; box-shadow: var(--lit-shadow); }
.op-btn.main:hover { background: var(--lit); box-shadow: 0 0 0 1px rgba(var(--acc-hi),.7) inset, 0 8px 26px rgba(var(--acc),.45); }
/* Le volume : un rail fin rempli de la couleur de lecture jusqu'au niveau (--p), et un petit bouton rond qui grossit au survol. */
.op-vol { -webkit-appearance: none; appearance: none; width: 84px; height: 18px; min-height: 0; margin: 0; padding: 0; border: 0; background: none; cursor: pointer; --p: 100%; }
.op-vol::-webkit-slider-runnable-track { height: 4px; border-radius: 99px; background: linear-gradient(90deg, var(--op-accent, var(--ember)) var(--p), rgba(246,238,238,.16) var(--p)); }
.op-vol::-moz-range-track { height: 4px; border-radius: 99px; background: rgba(246,238,238,.16); }
.op-vol::-moz-range-progress { height: 4px; border-radius: 99px; background: var(--op-accent, var(--ember)); }
.op-vol::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; margin-top: -4px; border: 0; border-radius: 50%; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.6); transition: transform .15s; }
.op-vol::-moz-range-thumb { width: 12px; height: 12px; border: 0; border-radius: 50%; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.6); transition: transform .15s; }
.op-vol:hover::-webkit-slider-thumb, .op-vol:active::-webkit-slider-thumb { transform: scale(1.25); }
.op-vol:hover::-moz-range-thumb, .op-vol:active::-moz-range-thumb { transform: scale(1.25); }
.op-vol:focus-visible { outline: 2px solid var(--op-accent, var(--ember)); outline-offset: 3px; border-radius: 99px; }
.op-sheet, .op-queue { position: fixed; left: 50%; transform: translateX(-50%); bottom: calc(80px + env(safe-area-inset-bottom)); z-index: 39; width: min(1120px, calc(100vw - 24px));
  max-height: min(62vh, 560px); overflow: auto; padding: 18px; border-radius: 22px; border: 1px solid var(--line);
  background: var(--glass-deep); box-shadow: 0 20px 60px -20px rgba(0,0,0,.9); display: grid; gap: 14px; }
.op-head { display: flex; align-items: center; gap: 12px; }
.op-head b { flex: 1; min-width: 0; font: 700 16px var(--f-display); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.op-wave { width: 100%; height: 110px; display: block; cursor: pointer; touch-action: none; }
.op-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; font-size: 13px; color: var(--haze); }
.op-tools label { display: inline-flex; flex-direction: row; align-items: center; gap: 8px; font: 400 13px var(--f-body); letter-spacing: 0; text-transform: none; color: var(--haze); }
.op-tools input[type=range] { width: 120px; min-height: 0; padding: 0; accent-color: var(--ember); }
.op-tools input[type=checkbox] { width: 16px; height: 16px; min-height: 0; margin: 0; accent-color: var(--ember); }
.op-chip { display: inline-flex; align-items: center; gap: 6px; padding: 7px 12px; border-radius: 999px; border: 1px solid var(--line); background: none; color: var(--mist); font: 600 12px var(--f-body); cursor: pointer; text-decoration: none; }
.op-chip:hover { border-color: var(--ember); }
.op-chip.on { background: var(--op-accent, var(--ember)); border-color: var(--op-accent, var(--ember)); color: var(--night); }
.op-comments { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; font-size: 14px; }
.op-comments li { display: flex; gap: 10px; align-items: baseline; }
.op-comments button.at { flex: none; font: 600 12px var(--f-mono); color: var(--ember); background: none; border: 0; padding: 0; cursor: pointer; }
.op-comments .who { color: var(--haze); }
.op-voice { display: inline-flex; align-items: center; gap: 10px; width: 270px; max-width: 100%; padding: 2px 0; vertical-align: middle; }
.op-voice .vplay { flex: none; width: 34px; height: 34px; border-radius: 50%; border: 0; padding: 0; background: var(--mist); color: var(--night); display: grid; place-items: center; cursor: pointer; }
.op-voice .vplay svg { width: 16px; height: 16px; }
.op-voice .vbars { flex: 1; min-width: 0; height: 26px; display: flex; align-items: center; gap: 2px; cursor: pointer; }
.op-voice .vbars i { flex: 1; min-width: 2px; border-radius: 2px; background: rgba(246,238,238,.35); }
.op-voice .vbars i.on { background: var(--mist); }
.op-voice small { flex: none; width: 34px; font: 500 11px var(--f-mono); color: rgba(246,238,238,.75); text-align: right; }
.op-voice .vspeed { flex: none; padding: 4px 8px; border-radius: 999px; border: 1px solid rgba(246,238,238,.3); background: rgba(0,0,0,.2); color: var(--mist); font: 600 11px var(--f-mono); cursor: pointer; }
.op-voice .vspeed:hover { border-color: var(--mist); }
.op-say { display: flex; flex-wrap: wrap; gap: 8px; }
.op-say input { flex: 1 1 220px; min-height: 40px; }
.op-say input.op-name { flex: 0 1 150px; }
.op-queue ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
.op-queue li button { width: 100%; display: flex; align-items: center; gap: 12px; padding: 8px; border: 0; border-radius: 12px; background: none; color: var(--mist); font: 500 14px var(--f-body); text-align: left; cursor: pointer; }
.op-queue li button:hover { background: rgba(255,255,255,.05); }
.op-queue li.now button { color: var(--ember); }
.op-queue img, .op-queue .op-q-cover { width: 36px; height: 36px; border-radius: 8px; object-fit: cover; flex: none; background: linear-gradient(135deg, rgb(var(--acc-lo)), var(--deep)); }
.op-queue small { display: block; color: var(--haze); font-size: 12px; }
@media (max-width: 1000px) { .op-vol { display: none; } .op-mini { min-width: 120px; } }
/* Les boutons : couleurs et bordures en fondu, petit enfoncement au clic, léger soulèvement des boutons principaux.
   scale / translate (et non transform) : les éléments déjà placés avec transform (barre, bouton +, panneaux) restent en place. */
button, .btn, .op-chip, a.op-chip, .tile .art, .trk, .item, .dots, .stage, .feat, .play, .round, .fab, .install, .edit-toggle, .add-bar {
  transition: background-color .22s ease, border-color .22s ease, color .22s ease, box-shadow .25s ease, opacity .2s ease, scale .16s ease, translate .22s ease; }
button:active:not(:disabled), .btn:active, .op-chip:active, .stage:active, .feat:active, .dots:active, .install:active, .edit-toggle:active { scale: .94; }
.op-btn.main:active, .round.white:active, .play-all:active, .tile .fab-play:active { scale: .9; }
.trk:active, .item:active, .add-bar:active { scale: .985; }
.tile .art:active { scale: .97; }
/* (.btn-primary, .round.white, .play-all : leur survol vient de da.css) */
.op-btn.main:hover, .fab:hover { translate: 0 -2px; }
.tile .art:hover { translate: 0 -3px; box-shadow: 0 18px 40px -18px rgba(0,0,0,.9); }
.tile .fab-play { transition: background-color .2s ease, scale .2s ease, opacity .2s ease; }
.tile .art:hover .fab-play { scale: 1.08; }
/* Menus, fenêtres et panneaux : ouverture en fondu, avec un léger zoom ou une montée. */
@keyframes op-pop { from { opacity: 0; scale: .96; } }
@keyframes op-rise { from { opacity: 0; translate: 0 14px; } }
@keyframes op-fade { from { opacity: 0; } }
.menu { animation: op-pop .16s ease-out; transform-origin: top center; }
dialog[open]::backdrop { animation: op-fade .22s ease-out; }
.op-sheet, .op-queue, .uploads { animation: op-rise .26s cubic-bezier(.2, .8, .2, 1); }
.op-pill { animation: op-rise .35s cubic-bezier(.2, .8, .2, 1); }
.details-right > *, .share-body > * { animation: op-fade .25s ease-out both; }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after, dialog::backdrop { animation: none !important; transition: none !important; }
}
@media (max-width: 720px) {
  .op-pill { gap: 4px; padding-right: 8px; }
  .op-meta { width: auto; flex: 1; }
  .op-mini, .op-time, .op-hide-sm { display: none; }
}
/* Écran très étroit : le titre garde sa place ; précédent et la file restent dans le lecteur plein écran. */
@media (max-width: 360px) { .op-hide-xs { display: none; } }
/* La bulle de ROCKY passe au-dessus de la barre de lecture au lieu de cacher ses boutons. */
html:has(.op-pill:not([hidden])) #rocky { bottom: calc(88px + env(safe-area-inset-bottom)); }
/* Le lecteur plein écran du téléphone. */
.op-full { position: fixed; inset: 0; z-index: 50; display: flex; flex-direction: column; justify-content: center; gap: 18px; overflow: hidden;
  padding: calc(52px + env(safe-area-inset-top)) 14px calc(18px + env(safe-area-inset-bottom)); background: var(--night); color: var(--mist, #f6eeee);
  animation: op-rise .3s cubic-bezier(.2, .8, .2, 1); touch-action: none; }
.op-full[hidden] { display: none; }
.op-full-bg { position: absolute; inset: -60px; z-index: -1; background-size: cover; background-position: center; filter: blur(50px) brightness(.3) saturate(1.2); }
.op-full-bg::after { content: ""; position: absolute; inset: 0; background: radial-gradient(120% 70% at 50% 35%, transparent, rgba(13,8,9,.85)); }
.op-full-top { position: absolute; top: calc(8px + env(safe-area-inset-top)); left: 10px; }
.op-full-top .op-btn { width: 44px; height: 44px; }
.op-card { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); justify-items: center; gap: 22px; padding: 26px 18px 22px; border-radius: 34px; overflow: hidden;
  background: rgba(255,236,238,.06); border: 1px solid var(--line); box-shadow: 0 30px 80px -30px rgba(0,0,0,.9); }
.op-card-title { text-align: center; max-width: 100%; }
.op-card-title b { display: block; font: 600 clamp(18px, 5.6vw, 23px)/1.25 var(--f-body); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.op-card-title b .op-feat { display: inline-block; margin-left: 6px; padding: 1px 8px; border-radius: 999px; border: 1px solid var(--line); font: 600 11px/1.5 var(--f-body); vertical-align: 3px; }
.op-card-title span { display: block; margin-top: 4px; font-size: 15px; color: var(--haze, #b9a9ab); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.op-disc { width: min(66vw, 300px, 34vh); aspect-ratio: 1; border-radius: 50%; object-fit: cover; background: linear-gradient(135deg, rgb(var(--acc-lo)), var(--deep));
  border: 3px solid rgba(255,236,238,.18); box-shadow: 0 24px 60px -24px rgba(0,0,0,.95), 0 0 70px -30px var(--op-accent, var(--ember)); }
.op-full.playing .op-disc { animation: op-spin 14s linear infinite; }
.op-scrub { width: calc(100% + 36px); height: 64px; display: block; touch-action: none; cursor: grab; }
.op-full-time { font: 500 15px var(--f-mono, monospace); letter-spacing: .02em; }
@keyframes op-lyrics-in { from { opacity: 0; translate: 0 18px; } }
.op-full-controls { width: 100%; display: flex; align-items: center; justify-content: space-between; }
.op-full-controls .op-btn { width: 52px; height: 52px; color: var(--mist, #f6eeee); }
.op-full-controls .op-btn svg { width: 28px; height: 28px; }
.op-full-controls .op-btn.big { width: 72px; height: 72px; color: #fff; }
.op-full-controls .op-btn.big svg { width: 54px; height: 54px; }
.op-full-controls .op-btn.on { color: var(--op-accent, var(--ember)); }
.op-full-bar { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.op-full-bar > div, .op-full-bar > button { display: flex; align-items: center; gap: 6px; height: 62px; padding: 0 10px; border-radius: 999px; background: rgba(255,236,238,.07); border: 1px solid var(--line); }
.op-full-bar .op-btn { width: 46px; height: 46px; }
.op-full-bar svg { width: 24px; height: 24px; }
.op-full-bar > button.op-settings { gap: 10px; padding: 0 22px 0 18px; color: var(--mist, #f6eeee); font: 500 17px var(--f-body); cursor: pointer; }
.op-full-bar .op-btn.on, .op-full-bar > button.on { color: var(--op-accent, var(--ember)); }
html.op-full-open, html.op-full-open body { overflow: hidden; }
/* Le bouton de ROCKY ne passe pas devant les commandes du lecteur plein écran. */
html.op-full-open #rocky { display: none; }
/* Avec une souris (petite fenêtre, panneau latéral d'un navigateur), le plein écran garde un réglage du volume ; un téléphone a ses boutons. */
.op-full-vol { display: none; align-items: center; gap: 10px; width: 100%; }
.op-full-vol .op-btn { width: 40px; height: 40px; flex: none; }
.op-full-vol .op-vol { display: block; flex: 1; width: auto; }
@media (pointer: fine) { .op-full-vol { display: flex; } }
/* Les paroles en grand, sur toute la page : la pochette floutée en fond, teintée de sa couleur, qui respire avec le son
   (--op-level, de 0 à 1) ; la ligne chantée s'allume, les suivantes attendent en retrait. La barre du lecteur reste dessus. */
.op-stage { position: fixed; inset: 0; z-index: 38; display: flex; flex-direction: column; overflow: hidden; isolation: isolate;
  color: var(--mist, #f6eeee); background: var(--night); animation: op-stage-in .45s cubic-bezier(.2, .8, .2, 1) both; }
.op-stage[hidden] { display: none; }
.op-stage:focus { outline: none; }
.op-stage-bg { position: absolute; inset: -90px; z-index: -1; background: center / cover no-repeat;
  filter: blur(80px) saturate(1.5) brightness(calc(.38 + var(--op-level, 0) * .14)); transform: scale(calc(1.05 + var(--op-level, 0) * .05)); transition: transform .14s linear, filter .14s linear; }
.op-stage-bg::after { content: ""; position: absolute; inset: 0;
  background: radial-gradient(80% 60% at 18% 12%, color-mix(in srgb, var(--op-glow, var(--op-accent, var(--ember))) 38%, transparent), transparent 70%),
    radial-gradient(70% 55% at 90% 100%, color-mix(in srgb, var(--op-glow, var(--op-accent, var(--ember))) 22%, transparent), transparent 70%),
    linear-gradient(180deg, rgba(13,8,9,.25), rgba(13,8,9,.78)); }
.op-stage-top { flex: none; display: flex; align-items: center; gap: 14px; padding: calc(16px + env(safe-area-inset-top)) clamp(16px, 4vw, 48px) 8px; }
.op-stage-top img { width: 52px; height: 52px; flex: none; border-radius: 12px; object-fit: cover; box-shadow: 0 10px 30px -10px rgba(0,0,0,.9), 0 0 36px -14px var(--op-accent, var(--ember)); }
.op-stage-top > div { flex: 1; min-width: 0; display: grid; gap: 2px; }
.op-stage-top small { font: 500 11px/1 var(--f-mono, monospace); letter-spacing: .18em; text-transform: uppercase; color: var(--op-glow, var(--op-accent, var(--ember))); }
.op-stage-top b { font: 700 17px/1.25 var(--f-display, sans-serif); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.op-stage-top span { font-size: 13px; color: rgba(246,238,238,.62); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.op-stage-top .op-btn { width: 44px; height: 44px; border-radius: 14px; background: rgba(255,236,238,.08); }
.op-stage-lyrics { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; overscroll-behavior: contain; padding: 12vh clamp(20px, 9vw, 140px) 46vh;
  -webkit-mask-image: linear-gradient(transparent, #000 10%, #000 78%, transparent); mask-image: linear-gradient(transparent, #000 10%, #000 78%, transparent); }
.op-stage-lyrics::-webkit-scrollbar { display: none; }
.op-stage-lyrics p { max-width: 1000px; margin: 0 auto; padding: .2em 0; font: 700 clamp(26px, 3.9vw, 50px)/1.2 var(--f-display, sans-serif); letter-spacing: -.015em;
  color: rgba(255,236,238,.92); overflow-wrap: anywhere; transform-origin: left center; animation: op-lyrics-in .6s cubic-bezier(.2, .8, .2, 1) both; animation-delay: calc(var(--i, 0) * 45ms + 120ms); }
.op-stage-lyrics p.gap { min-height: .7em; }
.op-stage-lyrics p.none { font-size: clamp(18px, 2.2vw, 24px); color: rgba(246,238,238,.6); }
.op-stage-lyrics.synced p { color: rgba(255,236,238,.26); cursor: pointer; transition: color .4s, transform .4s cubic-bezier(.2, .8, .2, 1), text-shadow .2s, opacity .4s; }
.op-stage-lyrics.synced p:hover { color: rgba(255,236,238,.6); }
.op-stage-lyrics.synced p.past { color: rgba(255,236,238,.5); }
.op-stage-lyrics.synced p.on { color: #fff; transform: scale(1.03);
  text-shadow: 0 0 calc(14px + var(--op-level, 0) * 34px) color-mix(in srgb, var(--op-glow, var(--op-accent, var(--ember))) 75%, transparent); }
html.op-stage-open, html.op-stage-open body { overflow: hidden; }
/* La barre du site (z-index 60 pour ses menus, da.css) repasse sous les paroles en grand et le lecteur plein écran. */
html:is(.op-stage-open, .op-full-open) body > header { z-index: auto; }
@media (max-width: 720px) {
  .op-stage-lyrics { padding: 6vh 22px 42vh; }
  .op-stage-lyrics p { font-size: clamp(25px, 7.4vw, 34px); }
}
.op-ext .op-tools, .op-ext .op-say, .op-ext .op-comments, .op-ext .op-chip, .op-full.op-ext .op-full-bar > div > button:nth-child(2), .op-full.op-ext .op-full-bar > div + button, .op-full.op-ext .op-full-controls > button:first-child { visibility: hidden; }
/* Choisir des lignes pour une story : les lignes touchées s'allument, la lecture ne fait plus défiler. */
.op-stage.picking .op-stage-lyrics p { color: rgba(255,236,238,.36); cursor: pointer; transform: none; text-shadow: none; }
.op-stage.picking .op-stage-lyrics p.picked { color: #fff; }
.op-stage.picking .op-stage-lyrics p.gap { pointer-events: none; }
.op-pick-bar { position: absolute; left: 50%; bottom: calc(22px + env(safe-area-inset-bottom)); translate: -50% 0; display: flex; gap: 10px; }
.op-pick-bar[hidden] { display: none; }
.op-pick-bar button, .op-story-actions button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 48px; padding: 0 22px; border-radius: 999px;
  border: 1px solid rgba(255,236,238,.18); background: rgba(20,9,11,.7); color: var(--mist, #f6eeee); font: 700 15px var(--f-body); cursor: pointer; backdrop-filter: blur(12px); white-space: nowrap; }
.op-pick-bar button.go, .op-story-actions button.go { background: #fff; border-color: #fff; color: #120a0c; }
.op-pick-bar button:disabled { opacity: .45; cursor: default; }
html.op-picking .op-pill { display: none; }
/* La carte à partager, comme une story : un aperçu qu'on touche pour changer la couleur, puis Partager. */
.op-story { position: fixed; inset: 0; z-index: 60; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 14px;
  padding: calc(16px + env(safe-area-inset-top)) 16px calc(18px + env(safe-area-inset-bottom)); background: rgba(5,2,3,.78); backdrop-filter: blur(10px); animation: op-fade .2s ease-out; }
.op-story[hidden] { display: none; }
.op-story-sheet { width: min(460px, 100%); max-height: 100%; display: grid; justify-items: center; gap: 14px; padding: 12px 16px 18px; border-radius: 28px;
  background: var(--glass-deep); border: 1px solid var(--line); box-shadow: 0 30px 90px -30px #000; animation: op-rise .3s cubic-bezier(.2, .8, .2, 1); overflow: auto; }
.op-story-sheet::before { content: ""; width: 40px; height: 4px; border-radius: 2px; background: rgba(255,236,238,.25); }
.op-story canvas { height: min(54vh, 560px); aspect-ratio: 9 / 16; max-width: 100%; border-radius: 18px; cursor: pointer; box-shadow: 0 20px 50px -20px #000; }
.op-story small { font-size: 13px; color: rgba(246,238,238,.6); text-align: center; }
.op-story-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
@keyframes op-stage-in { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .op-stage, .op-stage-lyrics p { animation: none; } .op-stage-bg { transform: none; transition: none; } .op-stage-lyrics.synced p.on { transform: none; } }
html.op-full-open .op-sheet, html.op-full-open .op-queue { z-index: 51; bottom: calc(92px + env(safe-area-inset-bottom)); max-height: 58vh; }
@media (max-height: 680px) { .op-card { gap: 12px; padding: 16px 14px; } .op-full { gap: 10px; } .op-scrub { height: 48px; } }
`;

  // Les moteurs des plateformes : { load(item, fire) → Promise, play(), pause(), stop(), seek(s), paused, currentTime,
  // duration, setVolume(v) }. fire(type) prévient le lecteur (play, pause, playing, timeupdate, loadedmetadata, ended).
  const engines = {};
  /** Ce que le lecteur appelle « audio » : l'élément <audio>, ou le moteur de la plateforme du titre en cours. */
  function media(element) {
    const TYPES = ["timeupdate", "loadedmetadata", "play", "pause", "ended", "playing", "error"];
    const listeners = {};
    let engine = null;
    const fire = (type) => (listeners[type] || []).forEach((fn) => fn());
    for (const type of TYPES) element.addEventListener(type, () => { if (!engine) fire(type); });
    const off = () => { if (engine) { try { engine.stop(); } catch {} engine = null; } };
    return {
      el: element,
      addEventListener(type, fn) { if (TYPES.includes(type)) (listeners[type] ||= []).push(fn); else element.addEventListener(type, fn); },
      /** Le titre suivant : par sa plateforme si son moteur est prêt, sinon par son fichier (ou son extrait). */
      load(item) {
        const next = item && item.engine && engines[item.engine];
        if (engine && engine !== next) off();
        if (!next) { element.src = item.url; return; }
        element.pause();
        engine = next;
        const fallback = () => { if (engine !== next) return; off(); element.src = item.url; element.play().catch(() => {}); };
        return Promise.resolve(next.load(item, (type) => { if (engine === next) fire(type); })).then((ok) => { if (ok === false) fallback(); }, fallback);
      },
      play() { return engine ? Promise.resolve(engine.play()) : element.play(); },
      pause() { if (engine) engine.pause(); else element.pause(); },
      get paused() { return engine ? engine.paused : element.paused; },
      get currentTime() { return engine ? engine.currentTime : element.currentTime; },
      set currentTime(value) { if (engine) engine.seek(value); else element.currentTime = value; },
      get duration() { return engine ? engine.duration : element.duration; },
      get volume() { return element.volume; },
      set volume(value) { element.volume = value; for (const e of Object.values(engines)) e.setVolume?.(value); },
      get playbackRate() { return element.playbackRate; },
      set playbackRate(value) { element.playbackRate = value; },
      get preservesPitch() { return element.preservesPitch; },
      set preservesPitch(value) { element.preservesPitch = value; },
      get preload() { return element.preload; },
      set preload(value) { element.preload = value; },
      get src() { return element.src; },
      set src(value) { off(); element.src = value; },
      get error() { return engine ? null : element.error; },
    };
  }

  function create({ onPlay, onComment, askName, onDelete, onChange, onShare } = {}) {
    document.head.append(el("style", { textContent: css }));
    const audio = media(new Audio());
    audio.preload = "metadata";
    let list = [], index = -1, upNext = [], shuffle = false, repeat = "off", loop = null;
    // Sans pochette, la couleur de la page : celle choisie sur le compte (assets/accent.js), la braise sinon.
    const ember = () => getComputedStyle(document.documentElement).getPropertyValue("--ember").trim() || "#E23444";
    let volume = 1, accent = ember();
    try { volume = Math.min(1, Math.max(0, Number(localStorage.getItem("onirique.volume") ?? 1))); } catch {}
    audio.volume = volume;

    const btn = (name, label, extra = "") => {
      const b = el("button", { className: "op-btn " + extra, type: "button", ariaLabel: label, title: label });
      b.append(icon(name));
      return b;
    };
    const setIcon = (b, name) => b.replaceChildren(icon(name));

    // La barre.
    const cover = el("img", { className: "op-cover", alt: "" });
    const title = el("b"), sub = el("span");
    const meta = el("div", { className: "op-meta", title: "Détails" }, title, sub);
    const mini = el("canvas", { className: "op-mini", ariaLabel: "Forme d'onde : cliquer pour aller à ce moment" });
    const clock = el("span", { className: "op-time" });
    const prev = btn("prev", "Précédent", "op-hide-xs"), play = btn("play", "Lecture", "main"), next = btn("next", "Suivant");
    const shuffleBtn = btn("shuffle", "Aléatoire", "op-hide-sm"), repeatBtn = btn("repeat", "Répéter", "op-hide-sm");
    const queueBtn = btn("queue", "File d'attente", "op-hide-xs"), volBtn = btn("volume", "Couper le son", "op-hide-sm");
    const vol = el("input", { className: "op-vol op-hide-sm", type: "range", min: 0, max: 1, step: 0.01, value: volume, ariaLabel: "Volume" });
    vol.style.setProperty("--p", volume * 100 + "%");
    const more = btn("expand", "Détails : commentaires, vitesse, boucle");
    const stageBtn = btn("lyrics", "Paroles en grand", "op-hide-sm");
    stageBtn.hidden = true;
    const pill = el("div", { className: "op-pill", hidden: true, role: "region", ariaLabel: "Lecteur" },
      cover, meta, mini, clock, prev, play, next, shuffleBtn, repeatBtn, stageBtn, queueBtn, volBtn, vol, more);

    // Le panneau déplié : grande forme d'onde, commentaires, vitesse, boucle, téléchargement.
    const sheetTitle = el("b");
    const download = el("a", { className: "op-chip", hidden: true }, icon("download"), "Télécharger");
    const closeSheet = btn("close", "Fermer");
    const wave = el("canvas", { className: "op-wave", ariaLabel: "Forme d'onde : cliquer pour aller à ce moment" });
    const speed = el("input", { type: "range", min: 50, max: 150, step: 5, value: 100 });
    const speedText = el("span", { textContent: "100 %" });
    const keepPitch = el("input", { type: "checkbox", checked: true });
    const loopA = el("button", { className: "op-chip", type: "button", textContent: "Début boucle" });
    const loopB = el("button", { className: "op-chip", type: "button", textContent: "Fin boucle" });
    const loopOff = el("button", { className: "op-chip", type: "button", textContent: "Sans boucle", hidden: true });
    const comments = el("ul", { className: "op-comments" });
    const name = el("input", { className: "op-name", placeholder: "Ton nom", maxLength: 60, ariaLabel: "Ton nom" });
    const text = el("input", { placeholder: "Un commentaire à ce moment du titre…", maxLength: 1000, ariaLabel: "Commentaire" });
    const send = el("button", { className: "op-chip", type: "submit", textContent: "Commenter" });
    const say = el("form", { className: "op-say" }, askName ? name : null, text, send);
    const sheet = el("div", { className: "op-sheet", hidden: true },
      el("div", { className: "op-head" }, sheetTitle, download, closeSheet),
      wave,
      el("div", { className: "op-tools" },
        el("label", {}, "Vitesse", speed, speedText),
        el("label", {}, keepPitch, "Garder la hauteur"),
        loopA, loopB, loopOff),
      comments, onComment ? say : null);

    // La file d'attente.
    const queueList = el("ol");
    const closeQueue = btn("close", "Fermer");
    const queue = el("div", { className: "op-queue", hidden: true },
      el("div", { className: "op-head" }, el("b", { textContent: "File d'attente" }), closeQueue), queueList);
    // Le lecteur plein écran (téléphone).
    const phone = () => matchMedia("(max-width: 720px)").matches;
    const fullBg = el("div", { className: "op-full-bg" });
    const fullClose = btn("down", "Réduire le lecteur");
    const fullTitle = el("b"), fullSub = el("span");
    const disc = el("img", { className: "op-disc", alt: "" });
    const scrub = el("canvas", { className: "op-scrub", ariaLabel: "Forme d'onde : glisser pour avancer ou reculer" });
    const fullClock = el("div", { className: "op-full-time" });
    const fullShare = btn("share", "Partager"), fullPrev = btn("prev", "Précédent"), fullPlay = btn("play", "Lecture", "big");
    const fullNext = btn("next", "Suivant"), fullRepeat = btn("repeat", "Répéter");
    const fullQueue = btn("queue", "File d'attente"), fullComments = btn("comment", "Commentaires"), fullLyricsBtn = btn("lyrics", "Paroles");
    const fullSettings = el("button", { className: "op-settings", type: "button", ariaLabel: "Vitesse, boucle et téléchargement" }, icon("sliders"), "Réglages");
    const fullMute = btn("volume", "Couper le son");
    const fullVol = el("input", { className: "op-vol", type: "range", min: 0, max: 1, step: 0.01, value: volume, ariaLabel: "Volume" });
    fullVol.style.setProperty("--p", volume * 100 + "%");
    const full = el("div", { className: "op-full", hidden: true, role: "dialog", ariaLabel: "Lecteur" }, fullBg,
      el("div", { className: "op-full-top" }, fullClose),
      el("div", { className: "op-card" }, el("div", { className: "op-card-title" }, fullTitle, fullSub), disc, scrub, fullClock,
        el("div", { className: "op-full-controls" }, onShare ? fullShare : el("span", { style: "width:52px" }), fullPrev, fullPlay, fullNext, fullRepeat),
        el("div", { className: "op-full-vol" }, fullMute, fullVol)),
      el("div", { className: "op-full-bar" }, el("div", {}, fullQueue, fullComments, fullLyricsBtn), fullSettings));
    // Les paroles en grand : toute la page, la barre du lecteur par-dessus (sur téléphone aussi, depuis le plein écran).
    const stageBg = el("div", { className: "op-stage-bg" }), stageCover = el("img", { alt: "" });
    const stageTitle = el("b"), stageSub = el("span"), stageMode = el("small");
    const stageClose = btn("close", "Fermer les paroles"), stageShare = btn("share", "Partager des paroles en story");
    const stageLyrics = el("div", { className: "op-stage-lyrics" });
    const pickCancel = el("button", { type: "button", textContent: "Annuler" }), pickNext = el("button", { className: "go", type: "button" });
    const pickBar = el("div", { className: "op-pick-bar", hidden: true }, pickCancel, pickNext);
    const stage = el("div", { className: "op-stage", hidden: true, role: "dialog", ariaLabel: "Paroles", tabIndex: -1 }, stageBg,
      el("div", { className: "op-stage-top" }, stageCover, el("div", {}, stageMode, stageTitle, stageSub), stageShare, stageClose), stageLyrics, pickBar);
    // La carte des paroles choisies, à partager en story.
    const storyCanvas = el("canvas", { width: 1080, height: 1920, title: "Toucher pour changer la couleur" });
    const storyShare = el("button", { className: "go", type: "button" }, icon("share"), "Partager");
    const storySave = el("button", { type: "button" }, icon("download"), "Enregistrer");
    const storyEdit = el("button", { type: "button", textContent: "Modifier les paroles" });
    const storySheet = el("div", { className: "op-story-sheet" }, storyCanvas, el("small", { textContent: "Touche la carte pour changer sa couleur" }),
      el("div", { className: "op-story-actions" }, storyShare, storySave, storyEdit));
    const story = el("div", { className: "op-story", hidden: true, role: "dialog", ariaLabel: "Partager des paroles" }, storySheet);
    document.body.append(stage, full, sheet, queue, pill, story);

    const item = () => list[index] || null;
    const duration = () => (Number.isFinite(audio.duration) && audio.duration) || (item() && item().duration) || 0;

    function drawWave(canvas, gap, markers) {
      const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      const g = canvas.getContext("2d");
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const t = item(), d = duration(), progress = d ? audio.currentTime / d : 0;
      if (loop && d) { g.globalAlpha = .2; g.fillStyle = accent; g.fillRect(loop.a / d * w, 0, ((loop.b ?? d) - loop.a) / d * w, h); g.globalAlpha = 1; }
      const peaks = t && t.peaks && t.peaks.length ? t.peaks : null;
      const top = markers ? 8 : 0, bars = Math.max(1, Math.floor(w / gap));
      for (let i = 0; i < bars; i++) {
        const p = peaks ? peaks[Math.floor(i / bars * peaks.length)] : 0.1;
        const bh = Math.max(2, p * (h - top - 4));
        g.fillStyle = i / bars < progress ? accent : "rgba(246,238,238,.32)";
        g.fillRect(i * gap, top + (h - top - bh) / 2, Math.max(1, gap - 1), bh);
      }
      g.fillStyle = "#FFECEE";
      g.fillRect(Math.round(progress * w), top, 1.5, h - top);
      if (markers && t && d) for (const c of t.comments || []) {
        g.beginPath(); g.arc(Math.min(w - 4, Math.max(4, c.at / d * w)), 4, 3.5, 0, 7); g.fill();
      }
    }
    // La forme d'onde du plein écran : la tête de lecture reste au milieu et le titre défile dessous, STEP pixels par valeur.
    const STEP = 3;
    function drawScrub() {
      const dpr = window.devicePixelRatio || 1, w = scrub.clientWidth, h = scrub.clientHeight;
      if (!w || !h) return;
      if (scrub.width !== Math.round(w * dpr) || scrub.height !== Math.round(h * dpr)) { scrub.width = Math.round(w * dpr); scrub.height = Math.round(h * dpr); }
      const g = scrub.getContext("2d");
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const t = item(), d = duration(), peaks = t && t.peaks && t.peaks.length ? t.peaks : null;
      const n = peaks ? peaks.length : 600, at = (d ? audio.currentTime / d : 0) * n, mid = w / 2;
      const first = Math.max(0, Math.floor(at - mid / STEP)), last = Math.min(n - 1, Math.ceil(at + (w - mid) / STEP));
      for (let i = first; i <= last; i++) {
        const x = mid + (i - at) * STEP, bh = Math.max(3, (peaks ? peaks[i] : 0.1) * (h - 6));
        g.fillStyle = x < mid ? "rgba(246,238,238,.3)" : "rgba(246,238,238,.8)";
        g.fillRect(x, (h - bh) / 2, 1.5, bh);
      }
      g.fillStyle = accent;
      g.fillRect(mid - 1.5, 0, 3, h);
    }
    const draw = () => { if (!pill.hidden) drawWave(mini, 3, false); if (!sheet.hidden) drawWave(wave, 3, true); if (!full.hidden) drawScrub(); };

    function listComments() {
      const t = item();
      comments.replaceChildren(...((t && t.comments) || []).slice().sort((a, b) => a.at - b.at).map((c) => el("li", {},
        el("button", { className: "at", type: "button", textContent: time(c.at), onclick: () => { audio.currentTime = c.at; audio.play(); } }),
        el("span", {}, el("span", { className: "who", textContent: c.author + " — " }), c.voice ? voiceChip(c, audio) : c.body),
        onDelete ? el("button", { className: "at", type: "button", textContent: "✕", ariaLabel: "Supprimer ce commentaire", onclick: async () => {
          if (!confirm("Supprimer ce commentaire ?")) return;
          try { await onDelete(t, c); t.comments.splice(t.comments.indexOf(c), 1); listComments(); draw(); } catch (error) { alert(error.message); }
        } }) : null)));
      // Ouverts depuis le plein écran sans aucun commentaire : une ligne dit où ils apparaîtront.
      if (!comments.children.length && full.dataset.panel === "comments") comments.append(el("li", { className: "who", textContent: onComment
        ? "Pas encore de commentaire : écris le premier, il sera placé à ce moment du titre."
        : "Pas encore de commentaire. Ceux qui écoutent tes liens peuvent en laisser un à un moment précis du titre." }));
      comments.hidden = !comments.children.length || full.dataset.panel === "settings";
    }
    function listQueue() {
      const rows = list.map((t, i) => ({ t, i, now: i === index })).filter((r) => r.i >= index).concat(upNext.map((t) => ({ t, i: -1 })));
      queueList.replaceChildren(...rows.map(({ t, i, now }) => el("li", { className: now ? "now" : "" }, el("button", {
        type: "button", onclick: () => (i >= 0 ? go(i) : (upNext.splice(upNext.indexOf(t), 1), insertNext(t))),
      }, t.cover ? el("img", { src: t.cover + "?w=160", alt: "" }) : el("span", { className: "op-q-cover" }),
      el("span", {}, t.title, el("small", { textContent: (now ? "En cours · " : "") + (t.subtitle || "") }))))));
    }
    const insertNext = (t) => { list.splice(index + 1, 0, t); go(index + 1); };

    function tick() {
      const now = time(audio.currentTime) + " / " + time(duration());
      if (clock.textContent !== now) clock.textContent = fullClock.textContent = now;
      if (loop && loop.b != null && audio.currentTime >= loop.b) audio.currentTime = loop.a;
      draw(); syncLyrics(); pulse();
    }
    // Les paroles du titre en cours, redessinées quand elles changent (un titre suivant, ou des paroles enregistrées).
    // La scène suit la ligne chantée et la garde au tiers de sa hauteur.
    let lyricsOf = null;
    const lyricBoxes = [[stageLyrics, 0.36]];
    function syncLyrics() {
      const t = item(), text = (t && t.lyrics) || "";
      if (text !== lyricsOf) {
        lyricsOf = text;
        const lines = parseLyrics(text), synced = lines.some((l) => l.at !== null);
        for (const [box] of lyricBoxes) {
          box.dataset.line = -1;
          box.classList.toggle("synced", synced);
          box.replaceChildren(...(text ? lines : []).map((l, i) => {
            const row = el("p", { className: l.text.trim() ? "" : "gap", textContent: l.text.trim() ? l.text : l.at === null ? "" : "♪" });
            row.dataset.at = l.at ?? "";
            row.style.setProperty("--i", Math.min(i, 12)); // les premières lignes arrivent l'une après l'autre
            if (l.text.trim()) row.onclick = () => (picking ? pick(row) : l.at !== null && (audio.currentTime = l.at, audio.play().catch(() => {})));
            return row;
          }));
          box.scrollTop = 0;
        }
        if (!text && t) stageLyrics.append(el("p", { className: "none", textContent: "Pas encore de paroles pour « " + t.title + " »." }));
        stageMode.textContent = !text ? "Paroles" : synced ? "Paroles synchronisées" : "Paroles";
        fullLyricsBtn.hidden = stageBtn.hidden = stageShare.hidden = !text;
        stopPicking();
      }
      const now = audio.currentTime + 0.15;
      for (const [box, at] of lyricBoxes) {
        if (!box.classList.contains("synced") || stage.hidden || picking) continue;
        const rows = box.children;
        let current = -1;
        for (let i = 0; i < rows.length; i++) if (rows[i].dataset.at !== "" && Number(rows[i].dataset.at) <= now) current = i;
        if (current === Number(box.dataset.line)) continue;
        box.dataset.line = current;
        for (let i = 0; i < rows.length; i++) { rows[i].classList.toggle("on", i === current); rows[i].classList.toggle("past", i < current); }
        const on = rows[current];
        if (on) box.scrollTo({ top: on.offsetTop - box.offsetTop - box.clientHeight * at + on.offsetHeight / 2, behavior: "smooth" });
      }
    }
    // Partager des paroles, comme Spotify : on touche des lignes, puis une carte se
    // dessine (pochette, titre, lignes, ONIRIQUE) en image de story, envoyée par le partage du téléphone (Instagram…).
    const MAX_PICK = 6;
    let picking = false, storyColor = 0;
    const picked = () => [...stageLyrics.children].filter((p) => p.classList.contains("picked"));
    function showPicks() {
      const n = picked().length;
      stageMode.textContent = "Sélectionne les paroles";
      stageSub.textContent = n ? n + (n > 1 ? " lignes sélectionnées" : " ligne sélectionnée") : "Touche jusqu'à " + MAX_PICK + " lignes";
      pickNext.textContent = "Suivant";
      pickNext.disabled = !n;
    }
    function pick(row) {
      if (!row.classList.contains("picked") && picked().length >= MAX_PICK) return;
      row.classList.toggle("picked");
      showPicks();
    }
    function startPicking() {
      picking = true;
      stage.classList.add("picking"); pickBar.hidden = false; stageShare.hidden = true;
      document.documentElement.classList.add("op-picking");
      showPicks();
    }
    function stopPicking() {
      if (!picking) return;
      picking = false;
      stage.classList.remove("picking"); pickBar.hidden = true; story.hidden = true;
      stageShare.hidden = !lyricsOf;
      document.documentElement.classList.remove("op-picking");
      for (const p of picked()) p.classList.remove("picked");
      const t = item();
      stageMode.textContent = parseLyrics(lyricsOf).some((l) => l.at !== null) ? "Paroles synchronisées" : "Paroles";
      stageSub.textContent = (t && t.subtitle) || "";
      stageLyrics.dataset.line = -1; syncLyrics();
    }
    // Le texte en lignes d'au plus « width » pixels.
    function wrap(g, text, width) {
      const lines = [];
      for (const para of text) {
        let line = "";
        for (const word of para.split(/\s+/)) {
          const next = line ? line + " " + word : word;
          if (line && g.measureText(next).width > width) { lines.push(line); line = word; } else line = next;
        }
        lines.push(line);
      }
      return lines;
    }
    const loadImage = (src) => new Promise((resolve) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => resolve(null); img.src = src; });
    const roundRect = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); };
    // La teinte d'une pochette (moyenne des couleurs vives) et sa saturation ; une pochette en noir et blanc donne s = 0.
    function coverTone(img) {
      try {
        const c = el("canvas", { width: 40, height: 40 }), g = c.getContext("2d", { willReadFrequently: true });
        g.drawImage(img, 0, 0, 40, 40);
        const px = g.getImageData(0, 0, 40, 40).data;
        let x = 0, y = 0, weight = 0;
        for (let i = 0; i < px.length; i += 4) {
          const [h, s, l] = hsl(px[i], px[i + 1], px[i + 2]), w = s * (1 - Math.abs(l - 0.5) * 1.6);
          if (w > 0) { x += Math.cos(h * 2 * Math.PI) * w; y += Math.sin(h * 2 * Math.PI) * w; weight += w; }
        }
        const strength = weight / 1600;
        return { h: Math.round(((Math.atan2(y, x) / (2 * Math.PI)) + 1) % 1 * 360), s: strength < 0.06 ? 0 : Math.min(1, 0.45 + strength) };
      } catch { return null; }
    }
    // Les quatre cartes, toutes tirées de la pochette : sa couleur en profondeur, vive, claire, et la nuit d'ONIRIQUE.
    function storyThemes(tone) {
      const h = tone ? tone.h : 354, s = tone ? tone.s : 0.75, p = (v) => Math.round(v * s) + "%";
      return [
        { from: `hsl(${h} ${p(55)} 32%)`, to: `hsl(${h} ${p(60)} 15%)`, fg: "#fff", soft: `hsl(${h} ${p(70)} 82%)` },
        { from: `hsl(${h} ${p(78)} 62%)`, to: `hsl(${h} ${p(74)} 48%)`, fg: `hsl(${h} ${p(60)} 9%)`, soft: `hsl(${h} ${p(55)} 18%)` },
        { from: `hsl(${h} ${p(45)} 94%)`, to: `hsl(${h} ${p(38)} 84%)`, fg: `hsl(${h} ${p(50)} 11%)`, soft: `hsl(${h} ${p(55)} 34%)` },
        { from: "#1c1215", to: "#0b0708", fg: "#f6eeee", soft: `hsl(${h} ${p(80)} 68%)` },
      ];
    }
    async function drawStory() {
      const t = item(), lines = picked().map((p) => p.textContent.trim());
      const css = getComputedStyle(document.documentElement);
      const body = css.getPropertyValue("--f-body").trim() || "system-ui, sans-serif", display = css.getPropertyValue("--f-display").trim() || body;
      const mono = '"JetBrains Mono", ui-monospace, monospace';
      await Promise.all([document.fonts.load("700 80px " + display), document.fonts.load("700 40px " + body), document.fonts.load("500 40px " + body),
        document.fonts.load("500 24px " + mono)]).catch(() => {});
      const [cover, logo] = await Promise.all([t.cover ? loadImage(t.cover + "?w=480") : null, loadImage("/assets/logo-small.png")]);
      const tone = cover ? coverTone(cover) : null, themes = storyThemes(tone), theme = themes[storyColor % themes.length];
      const g = storyCanvas.getContext("2d"), W = 1080, H = 1920, X = 92, CW = W - 2 * X, PAD = 76;
      const spacing = (px) => { if ("letterSpacing" in g) g.letterSpacing = px + "px"; };
      g.reset ? g.reset() : g.setTransform(1, 0, 0, 1, 0, 0);
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
      // Le fond : la pochette réduite puis agrandie (un flou qui marche dans tous les navigateurs), assombrie vers le bas.
      g.fillStyle = theme.to; g.fillRect(0, 0, W, H);
      if (cover) {
        const side = Math.min(cover.width, cover.height * 9 / 16), tall = side * 16 / 9;
        const small = el("canvas", { width: 18, height: 32 }), mid = el("canvas", { width: 72, height: 128 });
        small.getContext("2d").drawImage(cover, (cover.width - side) / 2, (cover.height - tall) / 2, side, tall, 0, 0, 18, 32);
        Object.assign(mid.getContext("2d"), { imageSmoothingQuality: "high" }).drawImage(small, 0, 0, 72, 128);
        g.drawImage(mid, -60, -100, W + 120, H + 200);
      }
      const shade = g.createLinearGradient(0, 0, 0, H);
      shade.addColorStop(0, "rgba(8,5,6,.30)"); shade.addColorStop(0.5, "rgba(8,5,6,.42)"); shade.addColorStop(1, "rgba(8,5,6,.78)");
      g.fillStyle = shade; g.fillRect(0, 0, W, H);
      // Les paroles en Unbounded, comme les paroles en grand : la plus grande taille qui tient (une dizaine de lignes au plus).
      let size = 84, text;
      for (;; size -= 3) {
        g.font = `700 ${size}px ${display}`; spacing(-size * 0.02);
        text = lines.map((l) => wrap(g, [l], CW - 2 * PAD)); // une phrase choisie = un bloc, séparé du suivant
        if (size <= 40 || (text.flat().length * size * 1.2 + (text.length - 1) * size * 0.45 <= 820 && text.flat().every((l) => g.measureText(l).width <= CW - 2 * PAD))) break;
      }
      const lead = Math.round(size * 1.2), apart = Math.round(size * 0.45), headH = 132, gapTop = 92, gapBottom = 104, footH = 56;
      const CH = PAD + headH + gapTop + text.flat().length * lead + (text.length - 1) * apart + gapBottom + footH + PAD, Y = Math.round((H - CH) / 2 - 20);
      // La carte : dégradé de sa couleur, ombre portée et un filet de lumière sur le bord.
      g.save(); g.shadowColor = "rgba(0,0,0,.55)"; g.shadowBlur = 90; g.shadowOffsetY = 36;
      const card = g.createLinearGradient(X, Y, X + CW * 0.4, Y + CH);
      card.addColorStop(0, theme.from); card.addColorStop(1, theme.to);
      g.fillStyle = card; roundRect(g, X, Y, CW, CH, 56); g.fill(); g.restore();
      g.strokeStyle = "rgba(255,255,255,.10)"; g.lineWidth = 2; roundRect(g, X + 1, Y + 1, CW - 2, CH - 2, 55); g.stroke();
      // L'en-tête : la pochette, le titre, et l'artiste avec son feat.
      let x = X + PAD, y = Y + PAD;
      if (cover) {
        const side = Math.min(cover.width, cover.height);
        g.save(); g.shadowColor = "rgba(0,0,0,.35)"; g.shadowBlur = 24; g.shadowOffsetY = 8;
        roundRect(g, x, y, headH, headH, 22); g.fillStyle = "#000"; g.fill(); g.restore();
        g.save(); roundRect(g, x, y, headH, headH, 22); g.clip();
        g.drawImage(cover, (cover.width - side) / 2, (cover.height - side) / 2, side, side, x, y, headH, headH); g.restore();
        x += headH + 34;
      }
      const room = X + CW - PAD - x;
      const fit = (s) => { while (s.length > 1 && g.measureText(s).width > room) s = s.slice(0, -2).trimEnd() + "…"; return s; };
      const artist = [t.artist || t.subtitle || "", t.feat ? "feat. " + t.feat : ""].filter(Boolean).join(" ");
      g.textBaseline = "middle"; g.fillStyle = theme.fg;
      g.font = `700 48px ${body}`; spacing(-0.5);
      g.fillText(fit(t.title), x, y + (artist ? headH / 2 - 26 : headH / 2));
      if (artist) { g.font = `500 38px ${body}`; spacing(0); g.globalAlpha = .74; g.fillText(fit(artist), x, y + headH / 2 + 30); g.globalAlpha = 1; }
      // Les lignes choisies.
      g.textBaseline = "alphabetic";
      g.font = `700 ${size}px ${display}`; spacing(-size * 0.02);
      y = Y + PAD + headH + gapTop + Math.round(size * 0.92);
      for (const block of text) { for (const line of block) { g.fillText(line, X + PAD, y); y += lead; } y += apart; }
      // Le pied : l'emblème et ONIRIQUE à gauche, « PAROLES » à droite.
      y = Y + CH - PAD - footH / 2;
      if (logo) { const lh = footH, lw = lh * logo.width / logo.height; g.drawImage(logo, X + PAD, y - lh / 2, lw, lh); x = X + PAD + lw + 18; } else x = X + PAD;
      g.textBaseline = "middle"; g.fillStyle = theme.fg;
      g.font = `700 30px ${display}`; spacing(6); g.fillText("ONIRIQUE", x, y + 1);
      g.font = `500 22px ${mono}`; spacing(5); g.fillStyle = theme.soft; g.textAlign = "right";
      g.fillText("PAROLES", X + CW - PAD, y + 1);
      g.textAlign = "left"; spacing(0);
    }
    // L'image est prête avant le toucher sur Partager : Safari n'ouvre le partage que dans le geste lui-même.
    let storyImage = null;
    async function paintStory() {
      storyImage = null; storyShare.disabled = storySave.disabled = true;
      await drawStory();
      storyImage = await new Promise((resolve) => storyCanvas.toBlob((blob) => resolve(new File([blob], "onirique-paroles.png", { type: "image/png" })), "image/png"));
      storyShare.disabled = storySave.disabled = false;
    }
    function openStory() {
      story.hidden = false; pickBar.hidden = true;
      paintStory();
    }
    function shareStory() {
      if (!storyImage) return;
      // Le partage du téléphone (Instagram, Snapchat…) ; sans lui, l'image s'enregistre.
      if (navigator.canShare && navigator.canShare({ files: [storyImage] })) navigator.share({ files: [storyImage] }).catch((error) => { if (error.name !== "AbortError") saveStory(); });
      else saveStory();
    }
    function saveStory() {
      if (!storyImage) return;
      const a = el("a", { href: URL.createObjectURL(storyImage), download: "onirique-paroles.png" });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }
    stageShare.onclick = startPicking;
    pickCancel.onclick = stopPicking;
    pickNext.onclick = openStory;
    storyCanvas.onclick = () => { storyColor++; paintStory(); };
    storyShare.onclick = shareStory;
    storySave.onclick = saveStory;
    storyEdit.onclick = () => { story.hidden = true; pickBar.hidden = false; };
    story.onclick = (event) => { if (event.target === story) storyEdit.onclick(); };
    // Le fond de la scène respire avec le son : l'énergie des graves, lissée, de 0 à 1. Le son passe par un analyseur
    // créé au premier affichage (il faut un geste de l'auditeur) ; s'il ne peut pas l'être, la scène reste immobile.
    let analyser = null, bins = null, level = 0;
    function listen() {
      if (analyser !== null) return;
      try {
        const context = new (window.AudioContext || window.webkitAudioContext)();
        const source = context.createMediaElementSource(audio.el);
        analyser = context.createAnalyser();
        analyser.fftSize = 256; analyser.smoothingTimeConstant = 0.7;
        source.connect(analyser); analyser.connect(context.destination);
        bins = new Uint8Array(analyser.frequencyBinCount);
        audio.addEventListener("play", () => context.resume());
        context.resume();
      } catch { analyser = false; }
    }
    // Les niveaux du moment, pour les décors en 3D (assets/cloud/) : graves, médiums et aigus de 0 à 1 ; null en pause
    // ou quand le navigateur refuse l'analyse.
    let fine = null, fineBins = null;
    function levels() {
      if (!item() || audio.paused) return null;
      listen();
      if (!analyser) return null;
      if (!fine) {
        fine = analyser.context.createAnalyser(); fine.fftSize = 2048; fine.smoothingTimeConstant = 0.35;
        analyser.connect(fine); fineBins = new Uint8Array(fine.frequencyBinCount);
      }
      fine.getByteFrequencyData(fineBins);
      const band = (from, to) => { let v = 0; for (let i = from; i < to; i++) v += fineBins[i]; return v / (to - from) / 255; };
      return { bass: band(2, 7), mid: band(14, 110), high: band(170, 500), bins: fineBins };
    }
    function pulse() {
      if (stage.hidden) return;
      let v = 0;
      if (analyser && !audio.paused) {
        analyser.getByteFrequencyData(bins);
        for (let i = 1; i < 9; i++) v += bins[i];
        v = Math.max(0, (v / 8 / 255 - 0.25) / 0.55);
      }
      level = audio.paused ? 0 : level + (Math.min(1, v) - level) * (v > level ? 0.45 : 0.12);
      stage.style.setProperty("--op-level", level.toFixed(3));
    }
    function openStage() {
      if (!item()) return;
      stage.hidden = false; sheet.hidden = queue.hidden = true;
      more.classList.remove("on"); queueBtn.classList.remove("on"); stageBtn.classList.add("on");
      document.documentElement.classList.add("op-stage-open");
      stageLyrics.dataset.line = -1;
      // Le focus quitte le bouton micro : Entrée et Espace ne le « recliquent » pas (ce qui refermerait la scène).
      stage.focus({ preventScroll: true });
      listen(); tick();
      if (audio.paused) pulse();
    }
    function closeStage() {
      stopPicking();
      stage.hidden = true; stageBtn.classList.remove("on");
      document.documentElement.classList.remove("op-stage-open");
    }
    // Pendant la lecture, la forme d'onde suit l'image (timeupdate ne tombe que ~4 fois par seconde).
    let frame = 0;
    const animate = () => { tick(); frame = audio.paused ? 0 : requestAnimationFrame(animate); };
    /** Le BPM et la tonalité à côté du titre, dans le menu déroulé (ceux d'un titre Spotify arrivent après son analyse). */
    function showTags(t) {
      sheetTitle.querySelector(".op-bpmkey")?.remove();
      const text = [t.bpm ? t.bpm + " BPM" : "", t.musicKey || ""].filter(Boolean).join(" · ");
      if (text) sheetTitle.append(el("span", { className: "op-feat op-bpmkey", textContent: text }));
    }
    function show() {
      const t = item();
      pill.hidden = false;
      document.body.style.paddingBottom = "110px";
      // Le titre, avec son « feat. » en badge s'il y en a un.
      for (const node of [title, sheetTitle, fullTitle]) node.replaceChildren(t.title, t.feat ? el("span", { className: "op-feat", textContent: "feat. " + t.feat }) : "");
      showTags(t);
      sub.textContent = fullSub.textContent = t.subtitle || "";
      for (const img of [cover, disc, stageCover]) if (t.cover) img.src = t.cover + (img === disc ? "?w=960" : "?w=160"); else img.removeAttribute("src");
      stageCover.hidden = !t.cover;
      stageTitle.textContent = t.title + (t.feat ? " (feat. " + t.feat + ")" : "");
      stageSub.textContent = t.subtitle || "";
      fullBg.style.backgroundImage = stageBg.style.backgroundImage = t.cover ? `url("${t.cover}?w=960")` : "";
      // La lueur des paroles et le halo de l'écran prennent la couleur de la pochette du son (sinon celle du projet).
      stage.style.removeProperty("--op-glow");
      if (t.cover) tint(t.cover).then((c) => { if (c && item() === t) stage.style.setProperty("--op-glow", c.accent); });
      download.hidden = !t.downloadUrl;
      // Un titre d'une plateforme (Spotify) : ni commentaires, ni vitesse, ni boucle, ni paroles, ni partage, ni export.
      for (const node of [sheet, full, stage]) node.classList.toggle("op-ext", !!t.engine || /^(x|pv)/.test(t.key));
      if (t.downloadUrl) download.href = t.downloadUrl;
      listComments(); listQueue(); tick();
      if ("mediaSession" in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.subtitle || "", artwork: t.cover ? [{ src: t.cover + "?w=480" }] : [] });
      if (onChange) onChange(t);
    }
    function go(i, autoplay = true) {
      if (i < 0 || i >= list.length) return;
      index = i; loop = null;
      const loading = audio.load(list[i]);
      applySpeed(); showLoop(); show();
      if (autoplay) Promise.resolve(loading).then(() => audio.play()).catch(() => {});
    }
    // La suite : la file d'abord, puis la liste (au hasard si demandé), puis du début si la répétition est mise.
    // Le HM (assets/hm.js) prend la main : suivant, précédent et fin de son passent par lui.
    let control = null;
    function advance(manual) {
      if (control) return control(manual ? "next" : "ended");
      if (repeat === "one" && !manual) { audio.currentTime = 0; audio.play(); return; }
      if (upNext.length) return insertNext(upNext.shift());
      if (shuffle && list.length > 1) { let j; do j = Math.floor(Math.random() * list.length); while (j === index); return go(j); }
      if (index + 1 < list.length) return go(index + 1);
      if (repeat === "all" && list.length) return go(0);
      audio.pause(); audio.currentTime = 0;
    }

    audio.addEventListener("timeupdate", tick);
    audio.addEventListener("loadedmetadata", tick);
    const playing = (on) => {
      for (const b of [play, fullPlay]) { setIcon(b, on ? "pause" : "play"); b.ariaLabel = b.title = on ? "Pause" : "Lecture"; }
      pill.classList.toggle("playing", on); full.classList.toggle("playing", on);
    };
    audio.addEventListener("play", () => { if (!frame) frame = requestAnimationFrame(animate); playing(true); });
    audio.addEventListener("pause", () => { playing(false); pulse(); });
    audio.addEventListener("ended", () => advance(false));
    let counted = null;
    audio.addEventListener("playing", () => { const t = item(); if (onPlay && t && counted !== t.key) { counted = t.key; onPlay(t); } });
    audio.addEventListener("error", () => { if (item()) sub.textContent = "Lecture impossible : recharge la page."; });
    play.onclick = () => (audio.paused ? audio.play() : audio.pause());
    prev.onclick = () => control ? control("prev") : (audio.currentTime > 3 || index === 0 ? (audio.currentTime = 0) : go(index - 1));
    next.onclick = () => advance(true);
    shuffleBtn.onclick = () => { shuffle = !shuffle; shuffleBtn.classList.toggle("on", shuffle); };
    repeatBtn.onclick = () => {
      repeat = { off: "all", all: "one", one: "off" }[repeat];
      for (const b of [repeatBtn, fullRepeat]) {
        b.classList.toggle("on", repeat !== "off");
        setIcon(b, repeat === "one" ? "repeat1" : "repeat");
        b.title = b.ariaLabel = { off: "Répéter", all: "Répéter la liste", one: "Répéter le titre" }[repeat];
      }
    };
    const setVolume = (v) => {
      audio.volume = v; vol.value = v; vol.style.setProperty("--p", v * 100 + "%");
      fullVol.value = v; fullVol.style.setProperty("--p", v * 100 + "%");
      setIcon(volBtn, v ? "volume" : "mute");
      setIcon(fullMute, v ? "volume" : "mute");
      try { localStorage.setItem("onirique.volume", String(v)); } catch {}
    };
    let before = volume || 1;
    vol.oninput = () => setVolume(Number(vol.value));
    volBtn.onclick = () => { if (audio.volume) { before = audio.volume; setVolume(0); } else setVolume(before); };
    fullVol.oninput = () => setVolume(Number(fullVol.value));
    fullMute.onclick = volBtn.onclick;
    // Les boutons du bas du plein écran s'allument avec le panneau qu'ils ouvrent.
    const marks = () => {
      fullQueue.classList.toggle("on", !queue.hidden);
      fullComments.classList.toggle("on", !sheet.hidden && full.dataset.panel === "comments");
      fullSettings.classList.toggle("on", !sheet.hidden && full.dataset.panel === "settings");
    };
    // Le panneau en entier (barre de l'ordinateur), ou seulement ses commentaires ou ses réglages (plein écran).
    const tools = sheet.querySelector(".op-tools");
    const part = (which) => { full.dataset.panel = which || ""; tools.hidden = wave.hidden = which === "comments"; say.hidden = comments.hidden = which === "settings"; if (which !== "settings") listComments(); };
    queueBtn.onclick = () => { queue.hidden = !queue.hidden; sheet.hidden = true; queueBtn.classList.toggle("on", !queue.hidden); listQueue(); marks(); };
    closeQueue.onclick = () => { queue.hidden = true; queueBtn.classList.remove("on"); marks(); };
    const toggleSheet = () => { part(null); sheet.hidden = !sheet.hidden; queue.hidden = true; more.classList.toggle("on", !sheet.hidden); draw(); };
    closeSheet.onclick = () => { sheet.hidden = true; more.classList.remove("on"); marks(); };

    // Le plein écran : ouvert depuis la barre sur téléphone, refermé par la flèche ou en glissant vers le bas.
    function openFull() {
      if (!item()) return;
      full.hidden = false; sheet.hidden = queue.hidden = true;
      document.documentElement.classList.add("op-full-open");
      marks(); tick();
    }
    function closeFull() {
      full.hidden = sheet.hidden = queue.hidden = true;
      document.documentElement.classList.remove("op-full-open");
      more.classList.remove("on"); queueBtn.classList.remove("on");
    }
    more.onclick = meta.onclick = cover.onclick = () => (phone() ? openFull() : toggleSheet());
    fullClose.onclick = closeFull;
    fullPlay.onclick = () => play.onclick();
    fullPrev.onclick = () => prev.onclick();
    fullNext.onclick = () => next.onclick();
    fullRepeat.onclick = () => repeatBtn.onclick();
    fullShare.onclick = () => item() && onShare(item());
    fullQueue.onclick = () => queueBtn.onclick();
    const panel = (which) => {
      if (!sheet.hidden && full.dataset.panel === which) sheet.hidden = true;
      else { part(which); sheet.hidden = false; queue.hidden = true; }
      marks(); draw();
    };
    fullComments.onclick = () => panel("comments");
    fullSettings.onclick = () => panel("settings");
    // Sur téléphone, le micro du plein écran ouvre les paroles en grand, avec la barre du lecteur en bas.
    fullLyricsBtn.onclick = () => { closeFull(); openStage(); };
    stageBtn.onclick = () => (stage.hidden ? openStage() : closeStage());
    stageClose.onclick = closeStage;
    addEventListener("resize", () => { if (!full.hidden && !phone()) closeFull(); });
    // Glisser vers le bas (ailleurs que sur la forme d'onde ou un bouton) referme le plein écran.
    let swipe = null;
    full.addEventListener("pointerdown", (event) => {
      if (event.target === scrub || event.target.closest("button, input, a, .op-lyrics")) return;
      swipe = { y: event.clientY, id: event.pointerId };
    });
    full.addEventListener("pointermove", (event) => {
      if (swipe && swipe.id === event.pointerId) full.style.translate = `0 ${Math.max(0, event.clientY - swipe.y)}px`;
    });
    const endSwipe = (event) => {
      if (!swipe || swipe.id !== event.pointerId) return;
      const dy = event.clientY - swipe.y;
      swipe = null; full.style.translate = "";
      if (dy > 110) closeFull();
    };
    full.addEventListener("pointerup", endSwipe);
    full.addEventListener("pointercancel", endSwipe);
    // Glisser la forme d'onde : vers la gauche pour avancer, vers la droite pour reculer.
    let drag = null;
    scrub.addEventListener("pointerdown", (event) => { scrub.setPointerCapture(event.pointerId); drag = { x: event.clientX, t: audio.currentTime }; });
    scrub.addEventListener("pointermove", (event) => {
      const t = item(), d = duration();
      if (!drag || !d) return;
      const n = t.peaks && t.peaks.length ? t.peaks.length : 600;
      audio.currentTime = Math.max(0, Math.min(d - 0.05, drag.t - (event.clientX - drag.x) / STEP / n * d));
      tick();
    });
    scrub.addEventListener("pointerup", () => { drag = null; });
    scrub.addEventListener("pointercancel", () => { drag = null; });

    const seek = (canvas) => (event) => {
      const r = canvas.getBoundingClientRect(), d = duration();
      if (d) { audio.currentTime = Math.max(0, Math.min(1, (event.clientX - r.left) / r.width)) * d; tick(); }
    };
    for (const c of [mini, wave]) {
      c.addEventListener("pointerdown", (event) => { seek(c)(event); c.setPointerCapture(event.pointerId); });
      c.addEventListener("pointermove", (event) => { if (event.buttons) seek(c)(event); });
    }
    function applySpeed() {
      audio.playbackRate = speed.value / 100;
      audio.preservesPitch = keepPitch.checked;
      speedText.textContent = speed.value + " %";
    }
    speed.oninput = applySpeed;
    keepPitch.onchange = applySpeed;
    function showLoop() { loopA.classList.toggle("on", !!loop); loopB.classList.toggle("on", !!(loop && loop.b != null)); loopOff.hidden = !loop; draw(); }
    loopA.onclick = () => { loop = { a: audio.currentTime, b: null }; showLoop(); };
    loopB.onclick = () => {
      if (!loop) loop = { a: 0, b: null };
      if (audio.currentTime > loop.a) loop.b = audio.currentTime;
      showLoop();
    };
    loopOff.onclick = () => { loop = null; showLoop(); };
    say.onsubmit = async (event) => {
      event.preventDefault();
      const t = item();
      if (!t || !text.value.trim()) return;
      send.disabled = true;
      try {
        const c = await onComment(t, audio.currentTime, text.value.trim(), name.value.trim());
        (t.comments ||= []).push(c);
        text.value = "";
        listComments(); draw();
      } catch (error) { alert(error.message); } finally { send.disabled = false; }
    };
    addEventListener("resize", draw);
    document.addEventListener("keydown", (event) => {
      if (document.querySelector("dialog[open]")) return;
      // Sur les paroles en grand, Entrée et Espace lancent ou mettent en pause, même si un bouton du lecteur a gardé le focus.
      const onStage = !stage.hidden && (event.key === "Enter" || event.code === "Space") && !/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);
      if (onStage || (event.code === "Space" && item() && !/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(event.target.tagName))) { event.preventDefault(); play.onclick(); }
      if (event.key === "Escape" && !stage.hidden) (picking ? (story.hidden ? stopPicking() : storyEdit.onclick()) : closeStage());
    });
    if ("mediaSession" in navigator) {
      navigator.mediaSession.setActionHandler("previoustrack", () => prev.onclick());
      navigator.mediaSession.setActionHandler("nexttrack", () => next.onclick());
    }

    return {
      audio,
      get item() { return item(); },
      get playing() { return !audio.paused; },
      play(items, i = 0, autoplay = true) {
        const same = item() && items[i] && items[i].key === item().key && items[i].url === item().url;
        list = items.slice();
        if (same) { index = i; listQueue(); if (autoplay) audio.play(); return; }
        go(i, autoplay);
      },
      toggle() { play.onclick(); },
      levels,
      set control(fn) { control = fn; },
      enqueue(t) { upNext.push(t); if (index < 0) { list = []; insertNext(upNext.shift()); } listQueue(); },
      openDetails() { if (phone()) { openFull(); panel("comments"); } else if (sheet.hidden) toggleSheet(); },
      setAccent(color) {
        accent = color || ember();
        for (const node of [pill, sheet, queue, stage]) node.style.setProperty("--op-accent", accent);
        draw();
      },
      redraw() { if (item()) { listComments(); draw(); showTags(item()); } },
    };
  }

  /** La forme d'onde (600 valeurs entre 0 et 1) et la durée d'un fichier, lus dans le navigateur ; null si le format ne se décode pas. */
  async function peaksOf(file) {
    try {
      const context = new (window.AudioContext || window.webkitAudioContext)();
      const buffer = await context.decodeAudioData(await file.arrayBuffer());
      context.close();
      const data = buffer.getChannelData(0), n = 600, size = Math.max(1, Math.floor(data.length / n)), peaks = [];
      for (let i = 0; i < n; i++) {
        let max = 0;
        for (let j = i * size, end = Math.min(data.length, j + size); j < end; j += 4) max = Math.max(max, Math.abs(data[j]));
        peaks.push(max);
      }
      const top = Math.max(...peaks) || 1;
      return { peaks: peaks.map((p) => Math.round(p / top * 1000) / 1000), duration: buffer.duration };
    } catch {
      return null;
    }
  }

  /** Les couleurs d'une pochette : la teinte dominante (pondérée par sa saturation), éclaircie pour l'accent, assombrie
   *  pour le fond. Une pochette en noir et blanc donne un thème gris. null si l'image ne se lit pas. */
  function tint(url) {
    return new Promise((resolve) => {
      if (!url) return resolve(null);
      const img = new Image();
      img.crossOrigin = "anonymous"; // les pochettes Spotify (i.scdn.co) se lisent ainsi ; celles du site ne changent pas
      img.onload = () => {
        try {
          const c = document.createElement("canvas");
          c.width = c.height = 40;
          const g = c.getContext("2d", { willReadFrequently: true });
          g.drawImage(img, 0, 0, 40, 40);
          const px = g.getImageData(0, 0, 40, 40).data;
          let x = 0, y = 0, weight = 0, sat = 0, n = 0;
          for (let i = 0; i < px.length; i += 4) {
            const [h, s, l] = hsl(px[i], px[i + 1], px[i + 2]);
            const w = s * (1 - Math.abs(l - 0.5) * 1.6);
            if (w > 0) { x += Math.cos(h * 2 * Math.PI) * w; y += Math.sin(h * 2 * Math.PI) * w; weight += w; }
            sat += s; n++;
          }
          const hue = Math.round(((Math.atan2(y, x) / (2 * Math.PI)) + 1) % 1 * 360);
          const grey = weight / n < 0.06 || sat / n < 0.1;
          resolve(grey
            ? { accent: "hsl(0 0% 82%)", glow: "hsla(0, 0%, 55%, .55)", deep: "hsla(0, 0%, 20%, .5)" }
            : { accent: `hsl(${hue} 78% 62%)`, glow: `hsla(${hue}, 80%, 40%, .8)`, deep: `hsla(${hue}, 90%, 18%, .5)` });
        } catch { resolve(null); }
      };
      img.onerror = () => resolve(null);
      img.src = url + "?w=160"; // 40 px lus : inutile de décoder la pochette entière
    });
  }
  function hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
    if (!d) return [0, 0, l];
    const s = d / (1 - Math.abs(2 * l - 1));
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, s, l];
  }
  // La ponctuation reste avec son mot : « ? », « , », « . », « ! », « » » vont avec le mot d'avant ; « « », « ( », « ¿ » avec le mot d'après.
  // ti : le mot principal du groupe (celui qu'on marque FORT), parts : tous les morceaux d'origine.
  const PUNCT_ONLY = /^[\p{P}\p{S}]+$/u, OPENS = /^[«“‘(\[{¿¡]+$/u;
  function gluePunct(words) {
    const out = [], join = (a, b, main) => ({ ...a, text: a.text + " " + b.text, strong: !!(a.strong || b.strong), ti: main.ti, parts: [...(a.parts || [a.ti]), ...(b.parts || [b.ti])] });
    let open = null, quotes = 0;
    for (const w of words) {
      const bare = w.text.replace(/\*\*/g, ""), punct = PUNCT_ONLY.test(bare);
      const opening = punct && (OPENS.test(bare) || (/^["']+$/.test(bare) && quotes++ % 2 === 0) || !out.length);
      if (opening) { open = open ? join(open, w, open) : w; continue; }
      if (punct) { out[out.length - 1] = join(out.at(-1), w, out.at(-1)); continue; }
      out.push(open ? join(open, w, w) : w);
      open = null;
    }
    if (open) { if (out.length) out[out.length - 1] = join(out.at(-1), open, out.at(-1)); else out.push(open); }
    return out;
  }
  // « [mm:ss.cc] texte » : une ligne synchronisée ; sans repère, la ligne s'affiche sans suivre la lecture.
  // Synchronisée mot par mot (pour ONIRIQUE CUT) : « [mm:ss.cc] <mm:ss.cc>mot <mm:ss.cc>mot… » ; words garde le moment de chaque mot.
  const parseLyrics = (text) => (text || "").split("\n").map((line) => {
    const m = line.match(/^\[(\d+):(\d{1,2}(?:\.\d+)?)\]\s?/), rest = m ? line.slice(m[0].length) : line;
    // Un mot entouré de ** est un mot FORT (il ressort en grand dans ONIRIQUE CUT) : affiché sans les étoiles.
    const bare = (t) => t.replace(/\*\*(.+?)\*\*/g, "$1");
    const words = gluePunct([...rest.matchAll(/<(\d+):(\d{1,2}(?:\.\d+)?)>\s*([^<]*)/g)]
      .map((w) => ({ at: Number(w[1]) * 60 + Number(w[2]), text: bare(w[3].trim()), ...(/^\*\*.+\*\*/.test(w[3].trim()) ? { strong: true } : {}) })).filter((w) => w.text))
      .map(({ ti, parts, ...w }) => w);
    return { at: m ? Number(m[1]) * 60 + Number(m[2]) : null, text: words.length ? words.map((w) => w.text).join(" ") : bare(rest),
      ...(words.length ? { words } : {}), ...(!words.length && rest.includes("**") ? { marked: rest } : {}) };
  });
  const stageLabel = (s) => (s === "maquette" ? "Maquette" : s === "final" ? "Final" : /^v\d+$/.test(s || "") ? s.toUpperCase() : s || "");

  const releaseLabel = (day) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || "");
    if (!m) return "";
    const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])), today = new Date();
    today.setHours(0, 0, 0, 0);
    const text = date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
    return date > today ? `Date de sortie prévue : ${text}` : `Date de sortie : ${text}`;
  };

  // Les boutons d'un pack à la couleur choisie par le beatmaker, le texte foncé ou clair selon ce qui se lit le mieux.
  const buttonColor = (node, hex) => {
    if (!hex) { node.style.removeProperty("--buy"); node.style.removeProperty("--buy-ink"); return; }
    const n = parseInt(hex.slice(1), 16), light = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
    node.style.setProperty("--buy", hex);
    node.style.setProperty("--buy-ink", light > 150 ? "#0D0809" : "#F6EEEE");
  };
  // Le fond d'un projet : une image (réduite à 1920 px), un GIF, ou une courte vidéo MP4 / WebM jouée en boucle, sans le son.
  const pageBackground = (node, url) => {
    const video = /\.(mp4|webm)$/.test(url || "");
    if (node.dataset.src !== (url || "")) {
      node.dataset.src = url || "";
      node.style.backgroundImage = url && !video ? 'url("' + url + (/\.gif$/.test(url) ? "" : "?w=1920") + '")' : "";
      const v = video ? Object.assign(document.createElement("video"), { src: url, autoplay: true, muted: true, defaultMuted: true, loop: true, playsInline: true }) : null;
      node.replaceChildren(...(v ? [v] : []));
    }
    node.classList.toggle("on", !!url);
  };
  // Les boutons (lecture, « Ajouter »…) aux couleurs de la pochette du projet ouvert : les teintes --acc de da.css,
  // posées au-dessus de la couleur du compte tant que le projet est ouvert (null : la couleur du compte revient).
  const projectAccent = (t) => {
    let style = document.getElementById("project-accent");
    if (!t || !window.OniriqueAccent) { if (style) style.remove(); return; }
    const g = document.createElement("canvas").getContext("2d");
    g.fillStyle = t.accent; // « hsl(…) » relu en « #rrggbb »
    const p = window.OniriqueAccent.palette(g.fillStyle);
    if (!style) style = document.head.appendChild(Object.assign(document.createElement("style"), { id: "project-accent" }));
    style.textContent = `:root { --acc: ${p.acc} !important; --acc-hi: ${p.hi} !important; --acc-lo: ${p.lo} !important; }`;
  };
  // Un retour vocal (c.voice : { url, duration }), lu comme un vocal des messages : lecture, onde où l'on clique pour
  // avancer (flèches au clavier), durée et vitesse (×1, ×1,5, ×2). Pendant le vocal, le morceau (main, l'<audio> du
  // lecteur) se met en pause, puis reprend quand le vocal s'arrête ; un seul vocal joue à la fois.
  const SPEEDS = [1, 1.5, 2], BARS = 34;
  let voiceNow = null;
  const voiceChip = (c, main) => {
    const audio = new Audio();
    const bars = el("div", { className: "vbars", role: "slider", ariaLabel: "Position dans le vocal", tabIndex: 0 }, ...Array.from({ length: BARS }, () => el("i", { style: "height:30%" })));
    const play = el("button", { className: "vplay", type: "button", ariaLabel: "Écouter le retour vocal de " + c.author }, icon("play"));
    const clock = el("small", { textContent: time(c.voice.duration || 0) });
    const speed = el("button", { className: "vspeed", type: "button", ariaLabel: "Vitesse de lecture", textContent: "×1" });
    let duration = c.voice.duration || 0, loaded = null, resume = false;
    const draw = () => {
      const at = duration ? audio.currentTime / duration : 0;
      [...bars.children].forEach((b, i) => b.classList.toggle("on", (i + 0.5) / BARS <= at));
      clock.textContent = time(audio.currentTime > 0 && !audio.ended ? audio.currentTime : duration);
      bars.ariaValueText = time(audio.currentTime) + " sur " + time(duration);
    };
    // Le son, chargé au premier geste : sa vraie forme d'onde et sa vraie durée.
    const load = () => loaded ||= fetch(c.voice.url).then((r) => { if (!r.ok) throw new Error(); return r.blob(); }).then(async (blob) => {
      audio.src = URL.createObjectURL(blob);
      audio.playbackRate = Number(speed.dataset.rate || 1);
      const wave = await peaksOf(blob).catch(() => null);
      if (wave) {
        duration = wave.duration || duration;
        [...bars.children].forEach((b, i) => {
          const part = wave.peaks.slice(Math.floor(i * wave.peaks.length / BARS), Math.floor((i + 1) * wave.peaks.length / BARS));
          b.style.height = Math.max(12, Math.round(Math.max(0, ...part) * 100)) + "%";
        });
      }
      draw();
    }).catch(() => { loaded = null; throw new Error("Ce vocal ne se lit pas : recharge la page."); });
    const setIcon = () => { play.replaceChildren(icon(audio.paused ? "play" : "pause")); play.ariaLabel = audio.paused ? "Écouter le retour vocal de " + c.author : "Mettre en pause"; };
    const release = () => { if (resume && main) main.play().catch(() => {}); resume = false; };
    audio.addEventListener("play", () => {
      if (voiceNow && voiceNow !== audio) voiceNow.pause();
      voiceNow = audio;
      if (main && !main.paused) { resume = true; main.pause(); }
      setIcon();
    });
    audio.addEventListener("pause", () => { setIcon(); if (!audio.seeking) release(); });
    audio.addEventListener("ended", () => { audio.currentTime = 0; setIcon(); draw(); release(); });
    audio.addEventListener("timeupdate", draw);
    play.onclick = async (e) => { e.stopPropagation(); try { await load(); } catch (error) { alert(error.message); return; } audio.paused ? audio.play().catch(() => {}) : audio.pause(); };
    speed.onclick = (e) => {
      e.stopPropagation();
      const next = SPEEDS[(SPEEDS.indexOf(audio.playbackRate) + 1) % SPEEDS.length];
      audio.playbackRate = next; speed.dataset.rate = String(next);
      speed.textContent = "×" + String(next).replace(".", ",");
    };
    const seek = async (fraction) => {
      try { await load(); } catch { return; }
      if (duration) { audio.currentTime = Math.max(0, Math.min(1, fraction)) * duration; draw(); }
    };
    bars.onclick = (e) => { e.stopPropagation(); const r = bars.getBoundingClientRect(); seek((e.clientX - r.left) / r.width); };
    bars.onkeydown = (e) => { if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && duration) { e.preventDefault(); seek((audio.currentTime + (e.key === "ArrowRight" ? 5 : -5)) / duration); } };
    load().catch(() => {}); // l'onde tout de suite, comme dans les messages
    return el("div", { className: "op-voice", onclick: (e) => e.stopPropagation() }, play, bars, clock, speed);
  };
  window.OniriquePlayer = { create, voiceChip, engines, peaksOf, time, icon, tint, stageLabel, releaseLabel, parseLyrics, gluePunct, buttonColor, pageBackground, projectAccent };
})();
