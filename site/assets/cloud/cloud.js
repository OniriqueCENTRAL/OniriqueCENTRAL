// La coque d'ONIRIQUE CLOUD : la barre du haut, la vue Nuage (3D ou grille), et le lien entre la page et le décor.
// Tout ce qui touche aux sons (envois, partage, versions, ventes…) reste dans mes-sons.html : ici on l'appelle par son nom.
import { monde, possible } from "./monde.js?v=1";
import { lire, garder, brut, couleur, dernier, depuis, longueur, enCours, allerA, sommet, volume, etapes, onde as petite } from "./commun.js?v=1";
import { dessiner, reveil } from "./vues.js?v=1";
import { ouvrirRecherche } from "./chercher.js?v=1";
import { enCouche } from "./habillage.js?v=1";
import { comparer, enchainements, enchainable, fermerBande, flotter, peutFlotter } from "./ecoute.js?v=1";

const racine = document.documentElement, corps = document.body, RUBRIQUES = ["sons", "retours", "pouls", "decouvrir"], appli = !!window.oniriqueApp;
// Dans l'application CENTRAL : la feuille d'ici passe devant son habillage, et le logo, qui menait à l'accueil du site, s'en va.
if (appli) {
  const css = await fetch(document.querySelector('link[href*="cloud/cloud.css"]').href).then((r) => r.text()).catch(() => "");
  document.head.append(el("style", { textContent: enCouche(css) }));
  document.querySelector(".cap-brand").remove();
}
// Les rubriques et les fenêtres de cette interface, posées dans la page ; « Voir en visiteur » rejoint les autres boutons du projet.
document.querySelector("main").prepend(...RUBRIQUES.map((nom) => el("section", { className: "vue", id: nom + "-view", hidden: true })));
$("nuage").append(el("div", { className: "nu-avis", id: "nu-avis", hidden: true }));
$("project-more").before($("visitor-bar"));
$("project-more").before(el("button", { className: "edit-toggle", id: "fondus", type: "button", textContent: "Enchaînements", title: "Écouter la fin de chaque titre, puis le début du suivant", onclick: () => enchainements(project()) }));
$("project-more").closest(".row").after(el("div", { id: "project-steps" }));
window.compareView = comparer; // la fiche d'un titre ouvre la comparaison à la lame au lieu de l'ancienne
const FILTRES = [["tout", "Mon CLOUD"], ["packs", "Packs"], ["playlists", "Playlists"], ["recus", "Reçus"]];

let filtre = "tout", mode = lire("cloud.mode", "3d"), liste = [], ici = 0, M = null, parts = [], force = [], anime = 0;
const place = new Map(); // où l'on s'était arrêté, par dossier et par filtre

// ——— La liste montrée dans le nuage ———
const deProjet = (p) => ({ id: "p" + p.id, title: p.title, cover: p.cover || p.visuals?.[0]?.image || "", project: p, x: p, at: dernier(p) });
const deRecu = (x) => ({ id: "s" + x.id, title: x.title, cover: x.cover || "", saved: x, x, at: x.createdAt });
function deDossier(d) {
  const ids = [d.id, ...below(d.id)], dedans = [...data.projects, ...data.saved].filter((x) => ids.includes(x.folderId)).sort((a, b) => dernier(b) - dernier(a));
  return { id: "f" + d.id, title: d.title, cover: "", covers: dedans.length ? dedans.slice(0, 4).map((x) => ({ title: x.title, cover: x.cover || "" })) : null, folder: d, dedans, at: Math.max(d.createdAt, ...dedans.map(dernier)) };
}
function listeDe(nom, dossier) {
  const tout = [...data.projects.filter((p) => !data.vanish || vanishAccount === null || p.owner.id === vanishAccount).map(deProjet), ...data.saved.filter((x) => x.available).map(deRecu)];
  const dans = (it) => data.vanish || (it.x.folderId || null) === (dossier ? dossier.id : null);
  const choix = nom === "packs" ? tout.filter((it) => it.x.kind === "pack" || it.x.kind === "covers") : nom === "playlists" ? tout.filter((it) => it.x.kind === "playlist") : nom === "recus" ? tout.filter((it) => it.saved || !it.x.mine)
    : [...tout.filter((it) => dans(it) && it.x.kind !== "playlist"), ...(data.vanish ? [] : subfolders(dossier ? dossier.id : null).map(deDossier))];
  return choix.sort((a, b) => b.at - a.at);
}

// ——— La légende du projet regardé ———
function legende() {
  const it = liste[ici], p = it?.project, s = it?.saved, d = it?.folder;
  $("nu-title").textContent = it ? it.title : "Mon CLOUD"; $("nu-title").toggleAttribute("data-no-translate", !!it);
  if (!it) { $("nu-meta").textContent = { packs: "Aucun pack pour l’instant.", playlists: "Aucune playlist pour l’instant.", recus: "Rien reçu pour l’instant : les projets qu’on te partage et que tu enregistres arrivent ici." }[filtre] || "Ce dossier est vide."; $("nu-steps").replaceChildren(); $("nu-acts").replaceChildren(); return; }
  const bouts = [];
  if (p) {
    const feat = projectFeat(p), regler = p.tracks.reduce((n, t) => n + toFix(t), 0), sortie = OP.releaseLabel(p.releaseDate);
    if (feat) bouts.push(brut("b", "feat. " + feat));
    if (!p.mine) bouts.push("projet de " + (p.artist || p.owner.name));
    bouts.push(p.kind === "covers" ? count((p.visuals || []).length, "pochette", "pochettes") : p.kind === "pack" ? count(p.tracks.length, "prod", "prods") : count(entriesOf(p).length, "titre", "titres"));
    if (p.tracks.length) bouts.push(longueur(projectLength(p)));
    bouts.push("modifié " + depuis(it.at));
    if (sortie) bouts.push(sortie.startsWith("Date de sortie prévue") ? "sortie " + countdown(p.releaseDate).replace("D", "d") : sortie);
    if (regler) bouts.push(el("em", { textContent: count(regler, "retour à régler", "retours à régler") }));
  } else if (d) bouts.push("Dossier", ...(it.dedans.length ? [count(it.dedans.length, "projet", "projets"), "modifié " + depuis(it.at)] : ["vide"]));
  else bouts.push("Reçu de " + s.owner, "enregistré " + depuis(s.createdAt));
  $("nu-meta").replaceChildren(...bouts.flatMap((b, i) => (i ? [", ", b] : [b])));
  $("nu-steps").replaceChildren(...[p && etapes(p.tracks)].filter(Boolean));
  const joue = p && enCours()?.p.id === p.id && player.playing;
  const btn = (label, nom, cls, onclick) => el("button", { className: cls, type: "button", ariaLabel: label, title: cls === "round" ? label : "", onclick }, icon(nom), cls === "round" ? "" : label);
  $("nu-acts").replaceChildren(...[
    (p ? entriesOf(p).length : s) && btn(joue ? "Pause" : "Écouter", joue ? "pause" : "play", "btn btn-primary", () => ecouter(it)),
    el("button", { className: "btn btn-ghost", type: "button", textContent: "Ouvrir", onclick: () => ouvrir(it) }),
    M && p && p.tracks.some((t) => live(t)) && btn("Mode scène", "lyrics", "round", () => { if (enCours()?.p.id !== p.id) playProject(p); entrer(true); }),
    p && btn("Partager", "link", "round", () => openShare("project", p.id)),
    (p || d) && btn("Plus d’options", "more", "round", (e) => (p ? projectMenu(e.currentTarget, p) : folderMenu(e.currentTarget, d))),
  ].filter(Boolean));
}
function ecouter(it) {
  if (it.saved) return playSaved(it.saved);
  if (!it.project) return ouvrir(it);
  enCours()?.p.id === it.project.id ? player.toggle() : playProject(it.project);
}
function ouvrir(it) {
  if (it.folder) location.hash = "#/f/" + it.folder.id;
  else if (it.saved) openSaved(it.saved);
  else navigate("#/p/" + it.project.id);
}

// ——— Le disque du projet : ses titres bout à bout ———
function faces(p) {
  let at = 0;
  const sides = p.tracks.filter((t) => t.versions.length).map((t) => { const v = live(t), d = v.duration || 120, s = { t, from: at, to: at + d, peaks: v.peaks, max: sommet(v.peaks) }; at += d * 1.0 + (p.tracks.length > 1 ? 4 : 0); return s; });
  return { sides, total: at || 1, key: p.id + ":" + sides.map((s) => live(s.t).id).join(",") };
}
let disque = null;
function poserDisque() {
  const it = liste[ici], p = it?.project;
  if (!it) { disque = null; return M?.disc(null); }
  // Un dossier : les sons de tout ce qu'il contient. Un projet reçu : ses titres ne sont pas connus d'ici, le disque reste lisse.
  const f = faces(p || { id: it.id, tracks: (it.dedans || []).flatMap((x) => x.tracks || []) });
  disque = p?.tracks.length ? { ...f, p } : null; M?.disc({ ...f, item: it.covers ? { ...it, ...it.covers[0] } : it });
}
/** L'état du son pour le décor : quel projet joue, et où en est le disque. */
const vivant = () => {
  const c = enCours();
  if (!c) return { id: null, progress: 0, playing: player.playing, ...scene() };
  const s = disque?.p.id === c.p.id && disque.sides.find((x) => x.t.id === c.t.id);
  return { id: "p" + c.p.id, playing: player.playing, progress: s ? (s.from + Math.min(player.audio.currentTime || 0, s.to - s.from)) / disque.total : 0, on: !!s, ...scene() };
};
function surDisque(f) {
  if (!disque) return;
  const at = f * disque.total, s = disque.sides.findLast((x) => at >= x.from) || disque.sides[0];
  if (!s.t.locked) allerA(disque.p, s.t, Math.min(at - s.from, s.to - s.from - 1));
}

// ——— La forme d'onde de tout le CLOUD : un trait par morceau de son, une place par projet ———
function onde() {
  const c = $("nu-onde"), r = c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio);
  if (!r.width || !liste.length) return;
  if (c.width !== Math.round(r.width * d)) { c.width = Math.round(r.width * d); c.height = Math.round(r.height * d); }
  const g = c.getContext("2d"), W = c.width, H = c.height, pas = 3 * d, trou = Math.min(10 * d, W / liste.length * .25);
  const poids = liste.map((it) => 1.4 + Math.min(12, it.project?.tracks.length || it.dedans?.length || 1)), total = poids.reduce((a, b) => a + b, 0), libre = W - trou * (liste.length - 1);
  g.clearRect(0, 0, W, H);
  const vif = couleur("--teinte") || couleur("--mist"), doux = couleur("--onde"), tete = couleur("--onde-tete"), e = vivant();
  let x = 0; parts = [];
  liste.forEach((it, i) => {
    const w = libre * poids[i] / total, sons = (it.project?.tracks || it.dedans?.flatMap((q) => q.tracks || []) || []).filter((t) => t.versions?.length), f = force[i] ?? 0, n = Math.max(1, Math.floor(w / pas));
    parts.push([x / d, (x + w) / d]);
    for (let k = 0; k < n; k++) {
      const u = k / n * sons.length, t = sons[Math.floor(u)], pk = t && live(t).peaks, m = pk?.length ? pk[Math.floor((u % 1) * pk.length)] / sommet(pk) : .16;
      const lu = e.id === it.id && enCours() && (sons.indexOf(enCours().t) + (player.audio.currentTime || 0) / (player.audio.duration || 1)) / sons.length > k / n;
      const h = Math.max(2 * d, m * H * (.42 + .56 * f));
      g.fillStyle = lu || f > .5 ? vif : doux; g.globalAlpha = lu ? 1 : .55 + .45 * f;
      g.fillRect(x + k * pas, H - h, 1.6 * d, h);
    }
    x += w + trou;
  });
  g.globalAlpha = 1;
  // La lame : la tête de lecture, couchée comme celle du logo.
  if (e.id && enCours()) {
    const i = liste.findIndex((it) => it.id === e.id);
    if (i >= 0) { const sons = liste[i].project.tracks.filter((t) => t.versions.length), u = (sons.indexOf(enCours().t) + (player.audio.currentTime || 0) / (player.audio.duration || 1)) / sons.length, px = (parts[i][0] + (parts[i][1] - parts[i][0]) * u) * d; g.strokeStyle = tete; g.lineWidth = 1.5 * d; g.beginPath(); g.moveTo(px - 5 * d, H); g.lineTo(px + 9 * d, 0); g.stroke(); }
  }
  c.setAttribute("aria-valuemax", liste.length); c.setAttribute("aria-valuenow", ici + 1); c.setAttribute("aria-valuetext", liste[ici]?.title || "");
}
function animerOnde() {
  if (anime) return;
  const tour = () => {
    let bouge = false;
    liste.forEach((_, i) => { const but = i === ici ? 1 : 0, f = force[i] ?? 0; if (Math.abs(but - f) > .01) { force[i] = f + (but - f) * .22; bouge = true; } else force[i] = but; });
    onde(); anime = bouge && !$("nuage").hidden ? requestAnimationFrame(tour) : 0;
  };
  anime = requestAnimationFrame(tour);
}
const partSous = (e) => { const x = e.clientX - $("nu-onde").getBoundingClientRect().left; let n = parts.findIndex(([, b]) => x <= b); return n < 0 ? parts.length - 1 : n; };
{
  const c = $("nu-onde"); let tient = false;
  c.addEventListener("pointerdown", (e) => { tient = true; c.setPointerCapture(e.pointerId); M?.go(partSous(e)); });
  c.addEventListener("pointermove", (e) => { const i = partSous(e); if (tient) M?.go(i); if (liste[i]) bulle(liste[i], e.clientX, c.getBoundingClientRect().top - 16, true); });
  for (const n of ["pointerup", "pointercancel"]) c.addEventListener(n, () => { tient = false; });
  c.addEventListener("pointerleave", () => bulle(null));
}
function bulle(it, x, y, dessus) {
  const b = $("nu-tip"); b.hidden = !it;
  if (!it) return;
  b.replaceChildren(brut("span", it.title), el("small", { textContent: it.folder ? "Dossier, " + count(it.dedans.length, "projet", "projets") : it.saved ? "Reçu de " + it.saved.owner : count(entriesOf(it.project).length, "titre", "titres") }));
  const r = b.getBoundingClientRect();
  b.style.transform = `translate(${Math.max(8, Math.min(innerWidth - r.width - 8, x + (dessus ? -r.width / 2 : 18)))}px, ${Math.max(8, y - (dessus ? r.height : -18))}px)`;
}

// ——— Filtres, et le passage entre la 3D et la grille ———
function filtres() {
  const box = document.createDocumentFragment();
  for (const [nom, label] of FILTRES) {
    const n = nom === "tout" ? 0 : listeDe(nom).length;
    if (nom !== "tout" && !n && nom !== filtre) continue;
    box.append(el("button", { type: "button", ariaPressed: String(filtre === nom), onclick: () => { filtre = nom; if (folderId() || openId() || vue()) location.hash = ""; else render(); } }, label, n ? el("small", { textContent: n }) : ""));
  }
  if (M) box.append(el("hr"), ...[["3d", "3D"], ["grille", "Grille"]].map(([nom, label]) => el("button", { type: "button", ariaPressed: String(mode === nom), textContent: label, onclick: () => { mode = nom; garder("cloud.mode", nom); render(); } })));
  return box;
}
function barreGrille(dossier) {
  let bar = $("grille-bar");
  if (!bar) { bar = el("div", { className: "grille-bar", id: "grille-bar" }); $("grid-view").prepend(bar); }
  bar.hidden = !!dossier;
  bar.replaceChildren(el("h1", { textContent: FILTRES.find(([n]) => n === filtre)[1] }), el("div", { className: "nu-side" }, filtres()));
}

// ——— À chaque dessin de la page ———
function rendre() {
  const p = openId() && project(), v = vue(), f = folderId() ? folder() : p && p.folderId ? folder(p.folderId) : null;
  for (const id of ["cap-nav", "find-open", "add-open", "plus-open"]) $(id).hidden = false;
  const regler = data.projects.reduce((n, q) => n + q.tracks.reduce((m, t) => m + toFix(t), 0), 0);
  for (const a of $("cap-nav").children) {
    a.toggleAttribute("aria-current", false); if (a.dataset.vue === v) a.setAttribute("aria-current", "page");
    if (a.dataset.vue === "retours") a.replaceChildren("Retours", regler ? el("i", { textContent: regler }) : "");
  }
  if (p && !listeDe(filtre, f).some((it) => it.id === "p" + p.id)) filtre = p.kind === "playlist" ? "playlists" : "tout";
  if (f && !p) filtre = "tout";
  const cle = filtre + ":" + (filtre === "tout" && f ? f.id : ""), garde = place.get(cle);
  liste = listeDe(filtre, filtre === "tout" ? f : null);
  ici = Math.max(0, liste.findIndex((it) => it.id === (p ? "p" + p.id : garde)));
  place.set(cle, liste[ici]?.id);
  racine.dataset.lieu = v || (p ? "projet" : "nuage");
  for (const nom of RUBRIQUES) $(nom + "-view").hidden = v !== nom;
  if (v) dessiner(v);
  const vide = !liste.length && filtre === "tout" && !f, nuage = !!M && mode === "3d" && !p && !v && !vide && !data.vanish; // VANISH a besoin de la liste des comptes : la grille
  corps.classList.toggle("en3d", !!M); corps.classList.toggle("nuage", nuage);
  $("nuage").hidden = !nuage;
  if (nuage) $("grid-view").hidden = true;
  else if (!p && !v) { barreGrille(f); if (filtre !== "tout") $("tiles").replaceChildren(...liste.map((it) => (it.saved ? savedTile(it.saved) : projectTile(it.project)))); }
  if (M) {
    M.set(liste, ici); M.browse(nuage); M.slot(p ? $("cover") : null); M.out(!!p); M.veil(v || (!p && !nuage) ? .9 : 0);
    poserDisque();
  }
  if (p) projet(p, f);
  if (!nuage) { bulle(null); return; }
  // Ce que la grille affiche au-dessus des projets : l'offre gratuite et le disque plein ne doivent pas disparaître en 3D.
  const g = data.free, avis = data.quota.full ? $("disk-full").textContent : g ? "CLOUD gratuit, " + g.used + " sur " + count(g.limit, "son", "sons") : "";
  $("nu-avis").replaceChildren(avis, avis && g ? el("a", { className: "btn btn-ghost", href: "cloud", textContent: "Passer à l’abonnement" }) : ""); $("nu-avis").hidden = !avis;
  const c = $("nu-crumb"); c.hidden = !f;
  if (f) { const haut = folderPath(f).slice(0, -1).at(-1); c.replaceChildren(el("button", { className: "round", type: "button", ariaLabel: haut ? "Retour à " + haut.title : "Retour à mon CLOUD", onclick: () => { location.hash = haut ? "#/f/" + haut.id : ""; } }, icon("back")), el("div", {}, brut("b", f.title), el("small", { textContent: " " + (haut ? "dans " + haut.title : "") })), el("button", { className: "round", type: "button", ariaLabel: "Options du dossier", onclick: (e) => folderMenu(e.currentTarget, f) }, icon("more"))); }
  $("nu-side").replaceChildren(filtres());
  regarder(ici, true);
}
function regarder(i, muet) {
  ici = i;
  const it = liste[i], f = folderId();
  place.set(filtre + ":" + (filtre === "tout" && f ? f : ""), it?.id);
  legende(); if (!muet) poserDisque(); animerOnde();
  if (it?.cover) tintOf(it.cover).then((t) => { if (liste[ici] === it) { racine.style.setProperty("--teinte", t?.accent || "var(--mist)"); corps.style.setProperty("--ember", t?.accent || ""); onde(); } });
  else { racine.style.removeProperty("--teinte"); corps.style.removeProperty("--ember"); }
}

// ——— La page d'un projet : ce que la 3D et la nouvelle mise en page y ajoutent ———
function projet(p, dossier) {
  $("crumb-owner").previousElementSibling.textContent = dossier ? dossier.title : filtre === "playlists" ? "Playlists" : "Mon CLOUD";
  $("project-steps").replaceChildren(...[etapes(p.tracks)].filter(Boolean));
  $("fondus").hidden = p.kind === "covers" || p.kind === "pack" || !enchainable(p);
  for (const row of $("tracklist").querySelectorAll(".trk[data-id]")) {
    const t = p.tracks.find((x) => x.id === Number(row.dataset.id));
    if (!t || !live(t)) continue;
    row.querySelector(".len").before(petite(t));
  }
}
// ——— Le mode Scène : la mer, le disque, et les paroles en grandes lettres au moment où elles sont dites ———
let enScene = false, texte = [], pour = null, repos = 0;
function scene() {
  if (!enScene) return null;
  const t = player.item, a = player.audio.currentTime || 0;
  if (!t) return { scene: true, texte: "" };
  if (pour !== t.key) { pour = t.key; texte = parseLyrics(t.lyrics).filter((l) => l.at !== null); $("scene-son").replaceChildren(brut("b", t.title), brut("small", t.subtitle || "")); }
  const i = texte.findLastIndex((l) => l.at <= a + .12), l = texte[i];
  // Avant la première ligne, le titre ; après un long silence, plus rien. Une ligne répétée se relève quand même (caractère invisible).
  return { scene: true, texte: !l ? t.title : a - l.at > 9 ? "" : l.text + (i % 2 ? "\u200b" : "") };
}
const sceneUI = corps.appendChild(el("div", { id: "scene-ui", hidden: true }, el("div", { id: "scene-son" }), el("div", { className: "row" },
  document.fullscreenEnabled ? el("button", { className: "btn btn-ghost", type: "button", textContent: "Plein écran", onclick: () => (document.fullscreenElement ? document.exitFullscreen() : racine.requestFullscreen()) }) : "",
  el("button", { className: "btn btn-ghost", type: "button", textContent: "Quitter la scène", onclick: () => entrer(false) }))));
function bouger() { racine.toggleAttribute("data-bouge", true); clearTimeout(repos); repos = setTimeout(() => racine.toggleAttribute("data-bouge", false), 2600); }
function entrer(on) {
  if (!M || on === enScene) return;
  if (on) {
    if (!player.item) { const it = liste.find((x) => x.project && entriesOf(x.project).length); if (!it) return; playProject((liste[ici]?.project && entriesOf(liste[ici].project).length ? liste[ici] : it).project); }
    else if (!player.playing) player.toggle();
    // Le disque du ciel doit être celui du son qui joue.
    const c = enCours(); mode = "3d"; filtre = "tout";
    if (c) place.set("tout:" + (c.p.folderId || ""), "p" + c.p.id);
    const vers = c?.p.folderId ? "#/f/" + c.p.folderId : "#";
    location.hash === vers || (vers === "#" && !location.hash) ? render() : (location.hash = vers);
    addEventListener("pointermove", bouger); bouger();
  } else { removeEventListener("pointermove", bouger); if (document.fullscreenElement) document.exitFullscreen(); }
  enScene = on; pour = null; sceneUI.hidden = !on; racine.toggleAttribute("data-scene", on); M.veil(0);
}

// ——— Clavier ———
const RACCOURCIS = [["Ctrl K ou /", "Chercher partout"], ["← →", "Passer d’un projet à l’autre"], ["Entrée", "Ouvrir le projet"], ["Espace", "Écouter ou mettre en pause"], ["S", "Mode scène"], ["G", "3D ou grille"], ["A, B, C", "Dans une comparaison : version A, version B, couper ici"], ["Échap", "Revenir en arrière"], ["?", "Cette liste"]];
function raccourcis() {
  const d = $("raccourcis") || corps.appendChild(el("dialog", { id: "raccourcis", ariaLabel: "Raccourcis clavier" }));
  d.replaceChildren(el("div", { className: "dlg-head" }, el("b", { textContent: "Raccourcis clavier" }), el("button", { className: "x", type: "button", ariaLabel: "Fermer", onclick: () => d.close() }, icon("close"))), el("dl", {}, ...RACCOURCIS.map(([k, label]) => el("div", {}, el("dt", {}, el("kbd", { textContent: k })), el("dd", { textContent: label })))));
  d.showModal();
}
const chercher = () => ouvrirRecherche(() => [
  ["Nuage", "projets accueil", () => { location.hash = ""; }], ["Sons", "titres liste etapes tableau", () => { location.hash = "#/sons"; }], ["Retours", "commentaires a regler", () => { location.hash = "#/retours"; }], ["Pouls", "statistiques annee ecoutes", () => { location.hash = "#/pouls"; }], ["Découvrir", "playlists membres", () => { location.hash = "#/decouvrir"; }],
  ["Ajouter des sons, un projet, un dossier", "nouveau importer envoyer pack playlist", () => addMenu($("add-open"))],
  M && ["Mode scène", "paroles plein ecran karaoke", () => entrer(true), "S"], peutFlotter && ["Lecteur flottant", "mini lecteur fenetre daw", flotter],
  ["Réveille-moi un son", "oublie hasard dort", reveil], ["Écouter à plusieurs (HM)", "jam ensemble", () => $("hm-open").click()],
  ["Corbeille", "supprimes restaurer", () => openTrash()], ["Réglages du CLOUD", "notifications ancienne interface", () => $("settings-open").click()], ["Raccourcis clavier", "touches aide", raccourcis, "?"],
]);
addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k" && data && !document.querySelector("dialog[open]:not(#palette)")) { e.preventDefault(); return $("palette").open ? $("palette").close() : chercher(); }
  if (e.defaultPrevented || document.querySelector("dialog[open]") || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable || e.ctrlKey || e.metaKey || e.altKey) return;
  if (!data) return;
  if (enScene) { if (e.key === "Escape" || e.key.toLowerCase() === "s") { e.preventDefault(); entrer(false); } return; }
  if (e.key === "Escape" && corps.classList.contains("en-bande")) return fermerBande();
  const vite = { "/": chercher, "?": raccourcis, s: () => entrer(true), g: () => { if (M && !openId() && !vue()) { mode = mode === "3d" ? "grille" : "3d"; garder("cloud.mode", mode); render(); } } }[e.key.toLowerCase()];
  if (vite) { e.preventDefault(); return vite(); }
  if ($("nuage").hidden) { if (e.key === "Escape" && (openId() || vue()) && !document.querySelector(".menu, .op-stage:not([hidden])")) openId() ? $("back").click() : (location.hash = ""); return; }
  const pas = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, PageDown: 5, PageUp: -5 }[e.key];
  if (pas) { e.preventDefault(); M.step(pas); }
  else if (e.key === "Home" || e.key === "End") M.go(e.key === "Home" ? 0 : liste.length - 1);
  else if (e.key === "Enter" && !/^(BUTTON|A)$/.test(e.target.tagName) && liste[ici]) ouvrir(liste[ici]);
  else if (e.key === " " && !player.item && !/^(BUTTON|A)$/.test(e.target.tagName) && liste[ici]) { e.preventDefault(); ecouter(liste[ici]); }
  else if (e.key === "Escape" && folderId()) { const f = folder(); location.hash = f?.parentId ? "#/f/" + f.parentId : ""; }
});

// ——— Barre du haut ———
$("find-open").onclick = chercher;
$("add-open").onclick = () => addMenu($("add-open"));
$("plus-open").append(icon("more"));
$("plus-open").onclick = () => menu($("plus-open"), [
  { label: "Réglages du CLOUD", icon: "star", onclick: () => $("settings-open").click() },
  { label: "Écouter à plusieurs (HM)", icon: "user", onclick: () => $("hm-open").click() },
  !$("scan-open").hidden && { label: "Chercher mes prods volées (SCAN)", icon: "queue", onclick: () => $("scan-open").click() },
  { label: "Corbeille" + (data.trash ? " (" + data.trash + ")" : ""), icon: "close", onclick: () => openTrash() },
  peutFlotter && player.item && { label: "Lecteur flottant", icon: "expand", onclick: flotter },
  matchMedia("(hover: hover)").matches && { label: "Raccourcis clavier", icon: "sliders", onclick: raccourcis },
  "-",
  matchMedia("(max-width: 860px)").matches && $("rocky") && { label: "Parler à Rocky", icon: "comment", onclick: () => document.querySelector("#rocky .rk-fab").click() },
  !appli && { label: "Toutes les pages, et la langue", icon: "share", onclick: () => document.querySelector(".sn-burger")?.click() },
  { label: "Mon profil", icon: "user", onclick: () => { location.href = "profil"; } },
  { label: "Messages", icon: "share", onclick: () => { location.href = "messages"; } },
  !$("install").hidden && { label: "Mettre le CLOUD sur l’écran d’accueil", icon: "download", onclick: () => $("install").click() },
]);
addEventListener("scroll", () => racine.classList.toggle("defile", scrollY > 8), { passive: true });
addEventListener("resize", onde);

// ——— Le décor ———
// Sur iPhone et iPad, un son analysé en direct se tait quand l'écran se verrouille : le décor y suit le volume déjà mesuré du fichier.
function niveaux() {
  if (!ios) return player.levels();
  const c = enCours(), ou = (player.audio.currentTime || 0) / (player.audio.duration || 1), v = c ? volume(live(c.t).peaks, ou, ou) : 0;
  return { bass: v * .8, mid: v * .5 };
}
addEventListener("cloud:rendu", rendre);
if (possible()) try {
  M = monde({
    canvas: $("scene"), levels: niveaux, live: vivant,
    onFocus: (i) => regarder(i), onOpen: (i) => liste[i] && ouvrir(liste[i]), onDisc: surDisque,
    onLabel: () => liste[ici] && ecouter(liste[ici]),
    onMenu: (i, e) => { const it = liste[i]; if (it.project) projectMenu(atPointer(e), it.project); else if (it.folder) folderMenu(atPointer(e), it.folder); },
    onHover: (h, e) => bulle(h?.index !== undefined && h.index !== ici ? liste[h.index] : null, e?.clientX, e?.clientY),
  });
} catch (erreur) { console.error(erreur); } // une carte graphique qui refuse le décor : la grille, sans 3D
for (const n of ["play", "pause"]) player.audio.addEventListener(n, () => { M?.wake(); if (data && !$("nuage").hidden) { legende(); onde(); } });
player.audio.addEventListener("timeupdate", () => { if (!$("nuage").hidden && !anime && !enScene) onde(); });
if (data) render();
else if (M) { corps.classList.add("en3d"); M.disc({ sides: [], total: 1, key: "accueil", item: { id: "accueil", title: "ONIRIQUE", cover: "/assets/app-icon-180.png?v=2" } }); } // pas encore connecté : la mer et son disque
