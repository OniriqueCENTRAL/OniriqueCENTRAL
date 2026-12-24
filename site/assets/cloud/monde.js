// Ce qui fait tourner le décor en 3D : la toile, la boucle, la souris, la molette, le doigt et le son.
// Le décor lui-même (orage.js) ne connaît que ce qu'on lui passe à chaque image.
import { create } from "./orage.js?v=1";

/** Peut-on dessiner en 3D ici ? Non en mode léger ou sans WebGL 2. Un appareil qui demande moins d'animations a le décor, immobile. */
export const possible = () => {
  if (document.documentElement.classList.contains("lite") || !window.OffscreenCanvas) return false;
  const gl = document.createElement("canvas").getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return !!gl;
};

export function monde({ canvas, levels, live: now, onFocus, onOpen, onDisc, onLabel, onMenu, onHover }) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, powerPreference: "high-performance" });
  const calm = matchMedia("(prefers-reduced-motion: reduce)"), barre = document.querySelector("header.cap"), fil = document.getElementById("nu-crumb");
  let world = null, items = [], bas = 0, goal = 0, whole = 0, active = true, browse = true, slot = null, last = null, raf = 0, before = 0, veil = 0, veilTo = 0, out = 0, outTo = 0, scene = 0;
  let mouse = [0, 0], soft = [0, 0], settle = 0, drag = null, bass = 0, mean = 0, level = 0, live = null, settled = 0, hover = null, vu = 0, lettres = false, absent = false;

  const clampAt = (v) => Math.max(0, Math.min(items.length - 1, v));
  const land = (i, silent) => { const n = clampAt(Math.round(i)); goal = n; if (n !== whole) { whole = n; if (!silent) onFocus(n); } wake(); };
  const nudge = (d) => { goal = Math.max(-.35, Math.min(items.length - .65, goal + d)); const n = clampAt(Math.round(goal)); if (n !== whole) { whole = n; onFocus(n); } clearTimeout(settle); settle = setTimeout(() => land(goal), 170); wake(); };

  function sound(dt) {
    const l = live.playing && levels();
    const b = l ? l.bass : 0;
    mean += (b - mean) * Math.min(1, dt * 1.6);
    const beat = !!l && b > .34 && b > mean * 1.16 + .03 && b > bass + .02;
    bass += (b - bass) * Math.min(1, dt * (b > bass ? 26 : 7));
    level += ((l ? l.mid : 0) - level) * Math.min(1, dt * 6);
    return { bass: Math.max(0, bass - .3) / .7, level, beat, playing: live.playing, id: live.id };
  }
  function loop(time) {
    raf = 0;
    if (!world || document.hidden || document.documentElement.classList.contains("onirique-parked")) { before = 0; return; } // garée : l'application CENTRAL montre un autre écran
    // Au-delà de 100 images par seconde, l'œil ne gagne rien ; quand rien ne bouge, trente suffisent : la batterie dure plus longtemps.
    // L'application rangée près de l'horloge se dit toujours visible : sans clavier ni souris ici, le décor passe au ralenti, puis s'arrête sans musique.
    absent = !!window.oniriqueApp && !document.hasFocus() && time - vu > 8000 && !now().scene;
    const plein = !absent && (now().playing ? !calm.matches : calm.matches || time - vu < 4000), pas = absent ? 125 : plein ? 10 : calm.matches ? 90 : 30;
    if (before && time - before < pas) { raf = requestAnimationFrame(loop); return; }
    const dt = before ? Math.min(.05, (time - before) / 1000) : .016; before = time; live = now();
    for (let i = 0; i < 2; i++) soft[i] += (mouse[i] - soft[i]) * Math.min(1, dt * 3.4);
    veil += (veilTo - veil) * Math.min(1, dt * 5); out += (outTo - out) * Math.min(1, dt * 3.6); bas += ((document.body.classList.contains("has-player") ? 88 : 0) - bas) * Math.min(1, dt * 4); // la scène remonte quand le lecteur arrive
    scene += (+!!live.scene - scene) * Math.min(1, dt * 2.6);
    const box = slot?.isConnected && slot.offsetParent ? slot.getBoundingClientRect() : null;
    if (box) last = { x: box.x, y: box.y, w: box.width, h: box.height };
    const w = innerWidth, h = innerHeight;
    world.frame(dt, calm.matches ? 12 : time / 1000, { w, h, dpr: devicePixelRatio, focus: goal, slot: box, last, mouse: soft, audio: sound(dt), played: live.progress, bas, onAir: live.on && live.playing, veil, out, haut: barre.offsetHeight + (fil.hidden ? 20 : 60), scene: calm.matches ? +!!live.scene : scene, texte: live.scene ? live.texte : null, still: calm.matches, plein, lettres });
    // Derrière un tableau ou un texte, une image suffit : la carte graphique se repose. Pareil sans animation demandée.
    const idle = (veilTo > .5 && Math.abs(veil - veilTo) < .01) || ((calm.matches || absent) && !live.playing);
    settled = idle ? settled + 1 : 0;
    if (settled < 40) raf = requestAnimationFrame(loop);
  }
  const wake = () => { settled = 0; vu = performance.now(); if (!raf && world && active) { before = 0; raf = requestAnimationFrame(loop); } };

  const ndc = (e) => [e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2];
  const under = (e) => (world && browse ? world.pick(...ndc(e)) : null);
  addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch" && !drag) return;
    mouse = ndc(e); vu = performance.now(); if (absent) wake();
    if (drag) { const d = e.clientX - drag.x; if (Math.abs(e.clientX - drag.x0) > 6) drag.moved = true; if (drag.moved) nudge(-d / Math.min(320, innerWidth * .32)); drag.x = e.clientX; return; }
    if (e.target !== canvas) { if (hover) { hover = null; onHover(null); } return; }
    const p = under(e); hover = p; canvas.style.cursor = p ? "pointer" : "grab"; onHover(p, e);
  }, { passive: true });
  canvas.addEventListener("pointerdown", (e) => { if (e.button || !browse) return; drag = { x: e.clientX, x0: e.clientX, moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointerup", (e) => {
    const was = drag; drag = null;
    if (!was) return;
    if (was.moved) return land(goal);
    const p = under(e);
    if (p?.index !== undefined) p.index === whole ? onOpen(p.index) : land(p.index);
    else if (p?.disc !== undefined) onDisc(p.disc);
    else if (p?.label) onLabel();
  });
  canvas.addEventListener("pointercancel", () => { drag = null; land(goal); });
  canvas.addEventListener("contextmenu", (e) => { const p = under(e); if (p?.index === undefined) return; e.preventDefault(); onMenu(p.index, e); });
  canvas.addEventListener("wheel", (e) => { if (!browse) return; e.preventDefault(); const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; nudge(Math.sign(d) * Math.min(1, Math.abs(d) * (e.deltaMode ? 34 : 1) / 100) * .9); }, { passive: false });
  document.addEventListener("visibilitychange", wake);
  for (const n of ["resize", "focus"]) addEventListener(n, () => wake());
  if (window.oniriqueApp) new MutationObserver(wake).observe(document.documentElement, { attributeFilter: ["class"] });
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); world = null; });
  canvas.addEventListener("webglcontextrestored", start);

  let disc;
  function start() { world = create(gl, wake); world.set(items); world.jump(whole); if (disc !== undefined) world.disc(disc); wake(); }
  start();
  // Les grandes lettres attendent leur police : dessinées trop tôt, elles garderaient celle du navigateur.
  Promise.resolve(document.fonts?.load("800 40px Unbounded")).catch(() => {}).then(() => { lettres = true; wake(); });
  return {
    wake,
    set(list, at = 0) { const same = list.length === items.length && list.every((x, i) => x.id === items[i].id); items = list; whole = clampAt(at); goal = whole; if (same) world?.refresh?.(list); else world?.set(list); wake(); },
    go: land, step: (d) => land(whole + d),
    slot(node) { slot = node; wake(); }, browse(on) { browse = on; canvas.classList.toggle("browse", on); wake(); },
    veil(v) { veilTo = v; wake(); }, out(on) { outTo = on ? 1 : 0; },
    disc(d) { disc = d; world?.disc(d); wake(); },
  };
}
