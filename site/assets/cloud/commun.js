// Ce que partagent les rubriques, la recherche et la vue Nuage : le temps qui passe, les étapes, les petites formes d'onde.
export const lire = (k, v) => { try { return localStorage.getItem(k) ?? v; } catch { return v; } };
export const garder = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
export const couleur = (nom) => getComputedStyle(document.documentElement).getPropertyValue(nom).trim();

/** Un texte écrit par quelqu'un (un titre, une parole, un retour) : la version anglaise du site n'y touche pas. */
export const brut = (tag, texte, props) => { const n = el(tag, { ...props, textContent: texte }); n.dataset.noTranslate = ""; return n; };

export const dernier = (x) => Math.max(x.createdAt, ...(x.tracks || []).flatMap((t) => t.versions.map((v) => v.createdAt)));
const passe = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });
export const depuis = (at) => {
  const d = (at - Date.now()) / 864e5;
  return d > -1 ? (new Date(at).getDate() === new Date().getDate() ? "aujourd’hui" : "hier") : d > -14 ? passe.format(Math.round(d), "day") : d > -60 ? passe.format(Math.round(d / 7), "week") : d > -700 ? passe.format(Math.round(d / 30.4), "month") : passe.format(Math.round(d / 365), "year");
};
export const longueur = (s) => (s >= 3600 ? Math.floor(s / 3600) + " h " + String(Math.round(s % 3600 / 60)).padStart(2, "0") : Math.max(1, Math.round(s / 60)) + " min");

/** Tous les sons que l'on peut ouvrir, chacun une fois, avec son projet (une playlist ne fait que les citer). */
export const tousLesSons = () => data.projects.filter((p) => p.kind !== "playlist").flatMap((p) => p.tracks.filter((t) => t.versions.length && !t.locked).map((t) => ({ p, t })));
export const famille = (t) => (t.stage === "final" ? "final" : t.stage === "maquette" ? "maquette" : t.stage ? "version" : "");

/** Le projet qui contient le son en cours. */
export const enCours = () => { const { p, t } = player.item ? findTrack(player.item.trackId) : {}; return p ? { p, t } : null; };
export function allerA(p, t, seconde = 0) {
  if (player.item?.trackId === t.id) { player.audio.currentTime = seconde; if (!player.playing) player.toggle(); return; }
  playProject(p, entriesOf(p).findIndex((x) => x.track === t));
  if (seconde) { const a = player.audio, poser = () => { a.currentTime = seconde; }; a.readyState ? poser() : a.addEventListener("loadedmetadata", poser, { once: true }); }
}

const sommets = new WeakMap();
export const sommet = (peaks) => { if (!peaks?.length) return 1; if (!sommets.has(peaks)) sommets.set(peaks, Math.max(.001, ...peaks)); return sommets.get(peaks); };
/** Le volume entre deux moments d'un son (de 0 à 1), ramené au plus fort de tout le son. */
export const volume = (peaks, de, a) => { if (!peaks?.length) return .2; const i = Math.min(peaks.length - 1, Math.floor(de * peaks.length)); return Math.max(...peaks.slice(i, Math.max(i + 1, Math.floor(a * peaks.length)))) / sommet(peaks); };

/** La forme d'onde d'un titre en petit ; ce qui est déjà passé prend la couleur du projet, les retours laissent un point. */
export function petiteOnde(c, t, { pas = 3, points = [] } = {}) {
  const d = Math.min(2, devicePixelRatio), w = c.clientWidth, h = c.clientHeight, pk = live(t).peaks, g = c.getContext("2d");
  if (!w) return;
  if (c.width !== Math.round(w * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
  const n = Math.floor(w / pas), lu = player.item?.trackId === t.id ? (player.audio.currentTime || 0) / (player.audio.duration || 1) : 0, vif = couleur("--ember"), doux = couleur("--onde");
  g.clearRect(0, 0, c.width, c.height);
  for (let i = 0; i < n; i++) {
    const e = Math.max(2 * d, volume(pk, i / n, (i + 1) / n) * c.height);
    g.fillStyle = i / n < lu ? vif : doux; g.fillRect(i * pas * d, (c.height - e) / 2, pas * .5 * d, e);
  }
  g.fillStyle = couleur("--mist");
  for (const x of points) { g.beginPath(); g.arc(Math.max(3 * d, x * c.width), c.height - 3 * d, 3 * d, 0, 7); g.fill(); }
}
// Une forme d'onde ne se dessine que si on la voit : un CLOUD peut avoir des centaines de sons.
const vus = new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) e.target.dessine?.(); }, { rootMargin: "120px" });
export function onde(t, options) {
  const c = el("canvas", { className: "trk-onde", ariaHidden: "true" });
  c.dataset.t = t.id; c.dessine = () => petiteOnde(c, t, options); vus.observe(c);
  return c;
}
const suivre = () => { if (player.item) for (const c of document.querySelectorAll('.trk-onde[data-t="' + player.item.trackId + '"]')) c.dessine?.(); };
let avant = null;
player.audio.addEventListener("timeupdate", () => { if (avant !== player.item?.trackId) { for (const c of document.querySelectorAll('.trk-onde[data-t="' + avant + '"]')) c.dessine?.(); avant = player.item?.trackId; } suivre(); });

/** Où en est chaque titre : un trait par son, et le compte en toutes lettres. */
export function etapes(tracks) {
  const n = { final: 0, version: 0, maquette: 0 };
  for (const t of tracks) if (t.stage) n[famille(t)]++;
  if (!n.final && !n.version && !n.maquette) return null;
  return el("div", { className: "pas" }, ...tracks.slice(0, 24).map((t) => el("i", { className: t.stage === "final" ? "final" : "", title: t.title + (t.stage ? " : " + OP.stageLabel(t.stage) : ""), style: famille(t) === "version" ? "--p:50%" : "" })),
    el("span", {}, ...[n.final && count(n.final, "final", "finals"), n.version && n.version + " en cours", n.maquette && count(n.maquette, "maquette", "maquettes")].filter(Boolean).flatMap((x, i) => (i ? [", ", x] : [x]))));
}
export const vignette = (p, w = 160) => (p.cover ? el("img", { className: "mini-cover", src: p.cover + "?w=" + w, alt: "", loading: "lazy" }) : el("span", { className: "mini-cover" }));
