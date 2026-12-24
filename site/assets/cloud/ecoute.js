// Des façons d'écouter que le lecteur n'a pas : deux versions coupées par la lame, les enchaînements d'un projet,
// l'évolution d'un titre de sa première à sa dernière version, et le lecteur flottant par-dessus les autres logiciels.
import { brut, volume, couleur } from "./commun.js?v=1";

/** Des traits serrés entre x et x+w, d'après le volume du son entre deux moments. */
function traits(g, d, { peaks, de, a, x, w, y, h, teinte, plat }) {
  const pas = 4 * d, n = Math.max(1, Math.floor(w / pas)); g.fillStyle = teinte;
  for (let i = 0; i < n; i++) { const e = Math.max(2 * d, (plat ? .34 : volume(peaks, de + (a - de) * i / n, de + (a - de) * (i + 1) / n)) * h); g.fillRect(x + i * pas, y + (h - e) / 2, 2 * d, e); }
}
/** La toile, à la bonne définition ; rend son dessin, sa taille et la densité de l'écran. */
function toile(c) {
  const d = Math.min(2, devicePixelRatio), w = Math.round(c.clientWidth * d), h = Math.round(c.clientHeight * d);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext("2d"); g.clearRect(0, 0, w, h);
  return { g, w, h, d };
}
const lame = (g, x, h, pente, large, teinte) => { g.strokeStyle = teinte; g.lineWidth = large; g.beginPath(); g.moveTo(x - pente, h); g.lineTo(x + pente, 0); g.stroke(); };

// ——— Deux versions, une lame : à gauche on entend A, à droite on entend B ———
const duo = { tid: null, sons: [new Audio(), new Audio()], lame: .5, cote: 0, ui: null, dessine: null };
const taire = () => duo.sons.forEach((a) => a.pause());
export function comparer(t) {
  if (duo.tid === t.id && duo.ui && t.versions.length === duo.n) { duo.dessine(); return duo.ui; }
  taire();
  const liste = t.versions.slice().sort((a, b) => b.n - a.n), actuelle = live(t), ids = [(liste.find((v) => v.id !== actuelle.id) || actuelle).id, actuelle.id];
  let aveugle = null, egal = null, tient = null, boucle = 0;
  Object.assign(duo, { tid: t.id, n: t.versions.length, lame: .5, cote: 0 });
  const version = (i) => t.versions.find((v) => v.id === ids[i]), entendu = () => duo.sons[duo.cote], duree = () => entendu().duration || version(duo.cote).duration || 1, ici = () => entendu().currentTime / duree();
  const nom = (i) => (aveugle ? "Version " + (i + 1) : "v" + version(i).n + (version(i).note ? ", " + version(i).note : ""));
  const c = el("canvas", { className: "duo-onde", tabIndex: 0, role: "slider", ariaLabel: "La lame : à sa gauche la version A, à sa droite la version B" });
  const joue = el("button", { className: "btn btn-primary", type: "button" }), temps = el("span", { className: "op-time" }), mot = el("p", { className: "muted" });
  const cotes = [0, 1].map((i) => el("button", { type: "button", onclick: () => glisser(i ? 0 : 1) }));
  const choix = [0, 1].map((i) => { const s = el("select", { ariaLabel: "Version " + "AB"[i], onchange: () => { ids[i] = Number(s.value); egal = null; charger(i); mesurer(); dessine(); } }, ...liste.map((v) => el("option", { value: v.id, textContent: "v" + v.n + (v.note ? ", " + v.note : "") + ", " + day(v.createdAt) }))); s.value = String(ids[i]); return s; });
  const bascule = (label, aide, change) => { const x = el("input", { type: "checkbox", ariaLabel: label, onchange: () => change(x.checked) }); return [x, el("label", { className: "duo-option", title: aide }, el("span", { textContent: label }), el("span", { className: "switch" }, x, el("span")))]; };
  const [boiteEgal, optionEgal] = bascule("À volume égal", "La version la plus forte est baissée au niveau de l’autre : on juge le mix, pas le volume", (on) => { egal = on ? "attend" : null; volumes(); mesurer(); dessine(); });
  const [, optionAveugle] = bascule("À l’aveugle", "Les noms et les formes d’onde disparaissent, l’ordre est tiré au sort", (on) => {
    aveugle = on ? { choisi: null } : null;
    if (on && Math.random() < .5) { ids.reverse(); choix.forEach((s, i) => { s.value = String(ids[i]); }); [0, 1].forEach(charger); if (Array.isArray(egal)) egal.reverse(); volumes(); }
    dessine();
  });
  const volumes = () => duo.sons.forEach((a, i) => { a.volume = Array.isArray(egal) ? Math.min(1, 10 ** ((Math.min(...egal) - egal[i]) / 20)) : 1; });
  // Le volume moyen de chaque version (LUFS), mesuré sur le fichier entier, une seule fois.
  async function mesurer() {
    if (!boiteEgal.checked) return;
    const pour = ids.join(); egal = "attend"; dessine();
    try { const l = await Promise.all(ids.map((id) => lufs(t.versions.find((v) => v.id === id)))); if (ids.join() === pour && boiteEgal.checked) egal = l; else if (boiteEgal.checked) egal = ids.map((id) => l[pour.split(",").indexOf(String(id))]); }
    catch { egal = null; boiteEgal.checked = false; alert("Impossible de mesurer le volume de ces deux versions."); }
    volumes(); dessine();
  }
  const charger = (i) => { const a = duo.sons[i], at = entendu().currentTime || 0, tourne = !duo.sons[1 - i].paused; a.src = version(i).url; a.muted = i !== duo.cote; a.addEventListener("loadedmetadata", () => { a.currentTime = Math.min(at, a.duration || at); if (tourne) a.play().catch(() => {}); }, { once: true }); };
  // Celle qui devient audible se cale sur le moment de l'autre, puis prend le relais.
  const passer = (i) => {
    if (i === duo.cote) return;
    const de = entendu(), vers = duo.sons[i], fin = () => { if (duo.cote === i) { vers.muted = false; de.muted = true; } };
    duo.cote = i;
    if (Math.abs(vers.currentTime - de.currentTime) > .035) { vers.addEventListener("seeked", fin, { once: true }); vers.currentTime = Math.min(de.currentTime, vers.duration || de.currentTime); } else fin();
    if (!de.paused && vers.paused) vers.play().catch(() => {});
  };
  let but = null;
  const glisser = (x) => { but = x; tourner(); };
  function dessine() {
    const { g, w, h, d } = toile(c), x = duo.lame * w, pente = 14 * d, teintes = [couleur("--mist"), couleur("--ember")], haut = h - 8 * d;
    if (!w) return;
    [0, 1].forEach((i) => { g.save(); g.beginPath(); const b = i ? w + 99 : -99; g.moveTo(b, 0); g.lineTo(x + pente, 0); g.lineTo(x - pente, h); g.lineTo(b, h); g.clip(); g.globalAlpha = duo.cote === i ? 1 : .42; traits(g, d, { peaks: version(i).peaks, de: 0, a: 1, x: 0, w, y: 4 * d, h: haut, teinte: aveugle ? teintes[0] : teintes[i], plat: !!aveugle }); g.restore(); });
    lame(g, x, h, pente, 2 * d, couleur("--onde-tete"));
    const p = ici() * w; g.fillStyle = couleur("--onde-tete"); g.fillRect(p - d, 0, 2 * d, h); g.beginPath(); g.moveTo(p - 5 * d, 0); g.lineTo(p + 5 * d, 0); g.lineTo(p, 7 * d); g.fill();
    joue.replaceChildren(icon(entendu().paused ? "play" : "pause"), entendu().paused ? "Écouter" : "Pause");
    temps.textContent = OP.time(entendu().currentTime || 0) + " / " + OP.time(duree());
    cotes.forEach((b, i) => { b.className = "duo-cote" + (i === duo.cote ? " on" : ""); b.ariaPressed = String(i === duo.cote); b.replaceChildren(el("b", { textContent: "AB"[i] }), brut("span", nom(i))); });
    choix.forEach((s) => { s.hidden = !!aveugle; });
    vote.hidden = !aveugle || aveugle.choisi !== null;
    const ecart = Array.isArray(egal) ? egal[1] - egal[0] : 0, forte = ecart > 0 ? 1 : 0;
    mot.textContent = aveugle ? (aveugle.choisi === null ? "Écoute les deux, puis dis laquelle tu gardes." : "Tu as gardé la v" + version(aveugle.choisi).n + (version(aveugle.choisi).note ? " (" + version(aveugle.choisi).note + ")" : "") + ", contre la v" + version(1 - aveugle.choisi).n + ".")
      : egal === "attend" ? "Mesure du volume des deux versions" : Array.isArray(egal) ? (Math.abs(ecart) < .3 ? "Les deux versions ont le même volume." : "La v" + version(forte).n + " était plus forte de " + Math.abs(ecart).toFixed(1).replace(".", ",") + " dB, elle est baissée d’autant.")
      : "Tire la lame : à sa gauche tu entends A, à sa droite tu entends B. Touches A et B, C pour couper ici.";
    c.setAttribute("aria-valuemin", 0); c.setAttribute("aria-valuemax", 100); c.setAttribute("aria-valuenow", Math.round(duo.lame * 100)); c.setAttribute("aria-valuetext", "Coupe à " + OP.time(duo.lame * duree()));
  }
  function tourner() {
    if (boucle) return;
    const tour = () => {
      boucle = 0;
      if (but !== null) { duo.lame += (but - duo.lame) * .24; if (Math.abs(but - duo.lame) < .002) { duo.lame = but; but = null; } }
      passer(ici() < duo.lame ? 0 : 1); dessine();
      if (!$("details").open || !c.isConnected) return taire();
      if (!entendu().paused || but !== null) boucle = requestAnimationFrame(tour);
    };
    boucle = requestAnimationFrame(tour);
  }
  joue.onclick = () => { if (!entendu().paused) { taire(); return dessine(); } player.audio.pause(); if (ici() > .995) duo.sons.forEach((a) => { a.currentTime = 0; }); duo.sons[1 - duo.cote].currentTime = entendu().currentTime; Promise.all(duo.sons.map((a) => a.play())).then(tourner, (e) => alert(e.message)); };
  const part = (e) => { const r = c.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  const placer = (f) => { duo.sons.forEach((a, i) => { a.currentTime = f * (a.duration || version(i).duration || 0); }); passer(f < duo.lame ? 0 : 1); dessine(); };
  c.onpointerdown = (e) => { const r = c.getBoundingClientRect(), y = 1 - (e.clientY - r.top) / r.height * 2; tient = Math.abs(e.clientX - r.left - duo.lame * r.width - y * 14) < 16 ? "lame" : "temps"; c.setPointerCapture(e.pointerId); c.onpointermove(e); };
  c.onpointermove = (e) => { if (!tient) { const r = c.getBoundingClientRect(), y = 1 - (e.clientY - r.top) / r.height * 2; c.style.cursor = Math.abs(e.clientX - r.left - duo.lame * r.width - y * 14) < 16 ? "ew-resize" : "pointer"; return; } if (tient === "lame") { but = null; duo.lame = part(e); passer(ici() < duo.lame ? 0 : 1); dessine(); } else placer(part(e)); };
  c.onpointerup = c.onpointercancel = () => { tient = null; };
  c.onkeydown = (e) => { const pas = { ArrowLeft: -.02, ArrowRight: .02 }[e.key]; if (pas) { e.preventDefault(); duo.lame = Math.max(0, Math.min(1, duo.lame + pas)); passer(ici() < duo.lame ? 0 : 1); dessine(); } };
  duo.touche = (k) => { if (k === "a") glisser(1); else if (k === "b") glisser(0); else if (k === "c") glisser(ici()); else return false; return true; };
  const vote = el("div", { className: "row" }, ...[0, 1].map((i) => el("button", { className: "btn btn-ghost", type: "button", textContent: "Je garde " + "AB"[i], onclick: () => { aveugle.choisi = i; taire(); dessine(); } })));
  duo.sons.forEach((a) => { a.onended = () => { if (a === entendu()) { taire(); dessine(); } }; a.onloadeddata = dessine; });
  charger(0); charger(1);
  duo.dessine = dessine;
  duo.ui = el("div", { className: "duo" }, c, el("div", { className: "duo-cotes" }, ...cotes), el("div", { className: "row duo-jeu" }, joue, el("button", { className: "btn btn-ghost", type: "button", textContent: "Couper ici", onclick: () => glisser(ici()) }), t.versions.length > 2 ? el("button", { className: "btn btn-ghost", type: "button", textContent: "Évolution", title: "Le même passage dans chaque version, de la première à la dernière", onclick: () => { $("details").close(); evolution(t); } }) : "", temps), vote, mot, el("div", { className: "duo-options" }, optionEgal, optionAveugle), el("div", { className: "duo-choix" }, el("label", {}, "A", choix[0]), el("label", {}, "B", choix[1])));
  requestAnimationFrame(dessine);
  return duo.ui;
}
document.addEventListener("keydown", (e) => { if ($("details").open && duo.ui?.isConnected && !e.ctrlKey && !e.metaKey && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && duo.touche?.(e.key.toLowerCase())) e.preventDefault(); });
$("details").addEventListener("close", taire);
player.audio.addEventListener("play", taire);
const mesures = new Map();
const lufs = (v) => { if (!mesures.has(v.id)) mesures.set(v.id, (async () => {
  const r = await fetch(v.url); if (!r.ok) throw new Error(r.status);
  const son = await OniriqueAudio.render(await OniriqueAudio.decode(await r.blob()), { rate: 48000 }), channels = Array.from({ length: son.numberOfChannels }, (_, i) => son.getChannelData(i).slice());
  return new Promise((ok, non) => { const w = new Worker("assets/loudness-worker.js"); w.onmessage = (e) => { w.terminate(); e.data.error ? non(new Error(e.data.error)) : ok(e.data.integrated); }; w.onerror = () => { w.terminate(); non(new Error("mesure")); }; w.postMessage({ channels, sampleRate: 48000 }, channels.map((x) => x.buffer)); });
})().catch((e) => { mesures.delete(v.id); throw e; })); return mesures.get(v.id); };

// ——— La bande : des morceaux de sons joués bout à bout, le suivant toujours prêt pour ne pas ajouter de blanc ———
let bande = null;
/** groupes : [{ titre, sous, morceaux: [{ v, de, a }] }], de et a en secondes. */
function derouler(nom, groupes) {
  fermerBande();
  const tous = groupes.flatMap((g, k) => g.morceaux.map((m) => ({ ...m, g, k }))), sons = [new Audio(), new Audio()];
  let i = -1, a = null, horloge = 0;
  const c = el("canvas", { className: "bande-onde", ariaHidden: "true" }), titre = brut("b", ""), sous = el("small"), pause = el("button", { className: "round white", type: "button" });
  const bouton = (label, ic, f) => el("button", { className: "round", type: "button", ariaLabel: label, title: label, onclick: f }, icon(ic));
  const preparer = (n) => { const x = sons[n % 2], m = tous[n]; if (!m || x.rang === n) return x; x.rang = n; x.src = m.v.url; x.preload = "auto"; const poser = () => { x.currentTime = m.de; }; x.readyState ? poser() : x.addEventListener("loadedmetadata", poser, { once: true }); return x; };
  const jouer = (n) => {
    if (n >= tous.length) return fermerBande();
    if (a) a.pause();
    i = Math.max(0, n); a = preparer(i); a.volume = 1;
    if (a.readyState && Math.abs(a.currentTime - tous[i].de) > .05) a.currentTime = tous[i].de;
    a.play().catch((e) => { fermerBande(); alert("Lecture impossible : " + e.message); });
    preparer(i + 1); dessine();
  };
  const groupe = (k) => jouer(tous.findIndex((m) => m.k === Math.max(0, k)) < 0 ? tous.length : tous.findIndex((m) => m.k === Math.max(0, k)));
  function dessine() {
    const { g, w, h, d } = toile(c), m = tous[i], trou = 14 * d, coupe = 9 * d;
    titre.textContent = m.g.titre(m); sous.textContent = nom + " " + (m.k + 1) + " sur " + groupes.length + (m.g.sous ? ", " + m.g.sous : "");
    pause.replaceChildren(icon(a.paused ? "play" : "pause")); pause.ariaLabel = a.paused ? "Écouter" : "Pause";
    const total = tous.reduce((n, x) => n + x.a - x.de, 0), libre = w - trou * (groupes.length - 1);
    let x = 0;
    tous.forEach((t, n) => {
      const l = (t.a - t.de) / total * libre, meme = tous[n + 1]?.k === t.k, u = t.v.duration || 1;
      g.globalAlpha = t.k === m.k ? 1 : .4;
      traits(g, d, { peaks: t.v.peaks, de: t.de / u, a: t.a / u, x, w: l - (meme ? coupe : 0), y: 0, h, teinte: couleur(n === i ? "--ember" : n < i ? "--mist" : "--onde") });
      if (n === i) { g.fillStyle = couleur("--onde-tete"); g.fillRect(x + l * Math.max(0, Math.min(1, (a.currentTime - t.de) / (t.a - t.de))) - d, 0, 2 * d, h); }
      if (meme) lame(g, x + l - coupe * .6, h, 6 * d, 1.5 * d, couleur("--onde-tete"));
      x += l + (meme ? 0 : trou);
    });
    g.globalAlpha = 1;
  }
  pause.onclick = () => { if (a.paused) { player.audio.pause(); a.play(); } else a.pause(); dessine(); };
  c.onclick = (e) => { const r = c.getBoundingClientRect(), f = (e.clientX - r.left) / r.width; let x = 0; const total = tous.reduce((n, t) => n + t.a - t.de, 0); jouer(Math.max(0, tous.findIndex((t) => (x += (t.a - t.de) / total) >= f))); };
  const ui = el("section", { id: "bande", ariaLabel: nom }, pause, el("div", { className: "bande-titre" }, titre, sous), c, bouton("Précédent", "prev", () => groupe(tous[i].k - 1)), bouton("Suivant", "next", () => groupe(tous[i].k + 1)), bouton("Fermer", "close", () => fermerBande()));
  player.audio.pause(); document.body.append(ui); document.body.classList.add("en-bande");
  horloge = setInterval(() => {
    const m = tous[i], reste = m.a - a.currentTime, naturel = m.a >= (m.v.duration || 0) - .05;
    if (!naturel && reste < .35) a.volume = Math.max(0, reste / .35); // un morceau coupé avant sa fin s'efface
    if (a.ended || reste <= .012) return jouer(i + 1);
    if (!a.paused) dessine();
  }, 25);
  bande = () => { clearInterval(horloge); sons.forEach((x) => { x.pause(); x.removeAttribute("src"); }); ui.remove(); document.body.classList.remove("en-bande"); };
  jouer(0);
}
export const fermerBande = () => { bande?.(); bande = null; };
player.audio.addEventListener("play", fermerBande);

const EXTRAIT = 8;
const lisibles = (p) => p.tracks.filter((t) => t.versions.length && !t.locked && live(t).duration);
export const enchainable = (p) => lisibles(p).length > 1;
/** La fin de chaque titre puis le début du suivant : c'est là qu'un projet se tient ou se casse. */
export function enchainements(p) {
  const l = lisibles(p);
  derouler("Enchaînement", l.slice(1).map((t, i) => { const a = live(l[i]), b = live(t); return { titre: () => l[i].title + " → " + t.title, morceaux: [{ v: a, de: Math.max(0, a.duration - EXTRAIT), a: a.duration }, { v: b, de: 0, a: Math.min(EXTRAIT, b.duration) }] }; }));
}
/** Le même passage dans chaque version, de la première à la dernière. */
export function evolution(t) {
  const l = t.versions.filter((v) => v.duration).sort((a, b) => a.n - b.n), v = live(t), haut = (v.peaks || []).reduce((m, x, i, p) => (x > p[m] ? i : m), 0) / (v.peaks?.length || 1) * v.duration;
  const de = Math.max(0, Math.min(haut - 2, Math.min(...l.map((x) => x.duration)) - EXTRAIT));
  derouler("Version", l.map((x) => ({ titre: () => t.title + ", v" + x.n, sous: x.note, morceaux: [{ v: x, de, a: Math.min(x.duration, de + EXTRAIT) }] })));
}

// ——— Le lecteur flottant : une petite fenêtre toujours au-dessus, pour réécouter en travaillant dans un autre logiciel ———
export const peutFlotter = "documentPictureInPicture" in window && !window.oniriqueApp; // l'application a son propre mini lecteur
export async function flotter() {
  if (documentPictureInPicture.window) return documentPictureInPicture.window.close();
  const w = await documentPictureInPicture.requestWindow({ width: 360, height: 148 }), D = w.document;
  D.head.append(Object.assign(D.createElement("style"), { textContent: `*{box-sizing:border-box}body{margin:0;height:100vh;display:grid;grid-template:1fr auto/auto 1fr auto;align-items:center;gap:4px 12px;padding:12px;background:#0b0c0e;color:#ecedee;font:400 14px/1.35 "Hanken Grotesk",system-ui,sans-serif;overflow:hidden}
img{width:72px;height:72px;object-fit:cover;border-radius:2px;background:#1a1c20}div{min-width:0}b,small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}b{font-weight:600;font-size:15px}small{color:#9599a0;font-size:13px}em{display:block;margin-top:4px;font-style:normal;color:#bbbec3;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
nav{display:flex;gap:4px}button{width:36px;height:36px;display:grid;place-items:center;border:0;border-radius:8px;background:none;color:inherit;cursor:pointer}button:hover{background:rgba(236,237,238,.1)}button.main{border-radius:50%;background:#ecedee;color:#0b0c0e}button:focus-visible{outline:2px solid #ecedee;outline-offset:2px}input{grid-column:1/-1;width:100%;margin:0;accent-color:#ecedee}` }));
  const img = el("img", { alt: "" }), b = el("b"), s = el("small"), ligne = el("em"), barre = el("input", { type: "range", min: 0, max: 1000, value: 0, ariaLabel: "Position", oninput: () => { player.audio.currentTime = barre.value / 1000 * (player.audio.duration || 0); } });
  const bt = (label, ic, f, cls = "") => { const l = OniriqueI18n.t(label); return el("button", { type: "button", className: cls, ariaLabel: l, title: l, onclick: f }, icon(ic)); }; // cette fenêtre est hors de la page : on la traduit ici
  const joue = bt("Lecture ou pause", "play", () => player.toggle(), "main");
  D.body.append(img, el("div", {}, b, s, ligne), el("nav", {}, bt("Précédent", "prev", () => document.querySelector('.op-pill [aria-label="Précédent"]').click()), joue, bt("Suivant", "next", () => document.querySelector('.op-pill [aria-label="Suivant"]').click())), barre);
  let paroles = [], pour = null;
  const suivre = () => {
    const t = player.item, a = player.audio; if (!t) return;
    if (pour !== t.key) { pour = t.key; b.textContent = t.title; s.textContent = t.subtitle || ""; t.cover ? (img.src = new URL(t.cover + "?w=160", location.href).href) : img.removeAttribute("src"); paroles = parseLyrics(t.lyrics).filter((l) => l.at !== null && l.text); D.title = t.title; }
    joue.replaceChildren(icon(a.paused ? "play" : "pause"));
    if (!barre.matches(":active")) barre.value = a.duration ? a.currentTime / a.duration * 1000 : 0;
    ligne.textContent = paroles.findLast((l) => l.at <= a.currentTime + .1)?.text || "";
  };
  for (const n of ["timeupdate", "play", "pause", "loadedmetadata"]) player.audio.addEventListener(n, suivre);
  w.addEventListener("pagehide", () => { for (const n of ["timeupdate", "play", "pause", "loadedmetadata"]) player.audio.removeEventListener(n, suivre); });
  suivre();
}
