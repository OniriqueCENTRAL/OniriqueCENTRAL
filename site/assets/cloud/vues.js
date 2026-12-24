// Les rubriques : Sons (tous les titres, en liste ou par étape), Retours (ce qu'on t'a demandé de changer),
// Pouls (l'année en forme d'onde), Découvrir (les playlists des autres membres).
import { lire, garder, brut, depuis, longueur, tousLesSons, famille, allerA, onde, sommet, vignette } from "./commun.js?v=1";
import { plat } from "./recherche.js?v=1";

const JOUR = 864e5;
const tete = (titre, sous, ...droite) => el("div", { className: "vue-tete" }, el("div", {}, el("h1", { textContent: titre }), el("p", { textContent: sous })), el("div", { className: "vue-outils" }, ...droite));
const choix = (nom, liste, choisi, choisir) => el("div", { className: "nu-side", role: "group", ariaLabel: nom }, ...liste.map(([cle, label, n]) => el("button", { type: "button", ariaPressed: String(cle === choisi), onclick: () => choisir(cle) }, label, n ? el("small", { textContent: n }) : "")));
const vide = (titre, texte, ...boutons) => el("div", { className: "vue-vide" }, el("b", { textContent: titre }), el("p", { textContent: texte }), ...boutons);
const jouerListe = (liste, i) => player.play(liste.map(({ p, t }) => itemOf(p, t)), i);
const fort = (t) => { const v = live(t), i = (v.peaks || []).indexOf(sommet(v.peaks)); return i > 0 ? Math.max(0, i / v.peaks.length * (v.duration || 0) - 4) : 0; };
const marquer = () => { for (const r of document.querySelectorAll("[data-son]")) r.classList.toggle("now", Number(r.dataset.son) === player.item?.trackId); };
for (const n of ["play", "pause"]) player.audio.addEventListener(n, marquer);

// ——— Sons ———
const etat = { q: "", filtre: "tout", tri: "at", sens: -1, vue: lire("cloud.sons", "liste"), max: 200 };
const SONS = [["tout", "Tous", () => true], ["maquette", "Maquettes", (x) => famille(x.t) === "maquette"], ["version", "En cours", (x) => famille(x.t) === "version"], ["final", "Finals", (x) => x.t.stage === "final"], ["sans", "Sans étape", (x) => !x.t.stage],
  ["regler", "À régler", (x) => toFix(x.t)], ["paroles", "Sans paroles", (x) => !x.t.lyrics], ["tempo", "Sans tempo", (x) => !x.t.bpm]];
const RANG = { "": 0, maquette: 1, version: 2, final: 3 };
// clé, nom, valeur pour trier, premier sens du tri (1 : croissant), chiffres alignés à droite
const COLONNES = [["titre", "Titre", (x) => plat(x.t.title), 1], ["etape", "Étape", (x) => RANG[famille(x.t)] * 100 + (parseInt(x.t.stage.slice(1)) || 0), -1], ["bpm", "Tempo", (x) => x.t.bpm || 0, 1, true], ["cle", "Tonalité", (x) => x.t.key || "~", 1], ["", ""], ["ecoutes", "Écoutes", (x) => x.t.plays || 0, -1, true], ["at", "Modifié", (x) => live(x.t).createdAt, -1], ["duree", "Durée", (x) => live(x.t).duration || 0, 1, true]];
let analyse = null;

function sons(box) {
  const tous = tousLesSons(), garde = box.querySelector(".vue-champ input");
  const champ = garde || el("input", { type: "search", placeholder: "Titre, feat, projet, beatmaker", ariaLabel: "Filtrer les sons", value: etat.q, autocomplete: "off" });
  champ.oninput = () => { etat.q = champ.value; etat.max = 200; corps(); }; // le champ survit aux redessins, pas la liste qu'il filtre
  const zone = el("div"), sous = tous.length ? count(tous.length, "son", "sons") + ", " + longueur(tous.reduce((n, x) => n + (live(x.t).duration || 0), 0)) : "";
  const mots = () => plat(etat.q).split(" ").filter(Boolean);
  function corps() {
    const m = mots(), garder1 = SONS.find(([c]) => c === etat.filtre)[2], [, , lit] = COLONNES.find(([c]) => c === etat.tri);
    const liste = tous.filter((x) => garder1(x) && m.every((w) => plat(x.t.title + " " + x.t.credits.feat + " " + x.t.credits.beat + " " + x.p.title + " " + (x.t.key || "")).includes(w)))
      .sort((a, b) => { const u = lit(a), v = lit(b); return (u < v ? -1 : u > v ? 1 : live(a.t).createdAt - live(b.t).createdAt) * etat.sens; });
    zone.replaceChildren(!liste.length ? vide(tous.length ? "Aucun son ne correspond" : "Ton CLOUD attend son premier son", tous.length ? "Change de filtre ou cherche autre chose." : "Dépose un fichier audio n’importe où sur la page.") : etat.vue === "etapes" ? tableau(liste) : tableDe(liste));
    marquer();
  }
  const trier = ([c, , , sens]) => { etat.sens = etat.tri === c ? -etat.sens : sens; etat.tri = c; corps(); };
  function tableDe(liste) {
    const lignes = liste.slice(0, etat.max).map((x, i) => {
      const { p, t } = x, v = live(t), jouer = () => (player.item?.trackId === t.id ? player.toggle() : jouerListe(liste, i));
      const r = el("tr", { tabIndex: 0, title: "Écouter", onclick: jouer, onkeydown: (e) => { if (e.key === "Enter" && e.target === r) jouer(); } },
        el("td", {}, el("div", { className: "son" }, vignette(p), el("div", {}, el("div", { className: "tline" }, brut("b", t.title), t.credits.feat ? brut("span", "feat. " + t.credits.feat, { className: "feat" }) : ""),
          el("small", {}, brut("a", p.title, { href: "#/p/" + p.id, onclick: (e) => e.stopPropagation() }), ", v" + v.n, toFix(t) ? el("em", { textContent: ", " + count(toFix(t), "retour", "retours") + " à régler" }) : "")))),
        el("td", {}, stageButton(t, !data.vanish)), el("td", { className: "nb", textContent: t.bpm || "" }), el("td", { textContent: t.key || "" }), el("td", { className: "c-onde" }, onde(t)),
        el("td", { className: "nb", textContent: t.plays || "" }), el("td", { className: "quand", textContent: depuis(v.createdAt) }), el("td", { className: "nb", textContent: v.duration ? OP.time(v.duration) : "" }),
        el("td", {}, el("button", { className: "dots", type: "button", ariaLabel: "Options de " + t.title, onclick: (e) => { e.stopPropagation(); openDetails(t.id); } }, icon("more"))));
      r.dataset.son = t.id; return r;
    });
    return el("div", { className: "table" }, el("table", { className: "sons" }, el("thead", {}, el("tr", {}, ...COLONNES.map((c) => { const th = el("th", { className: c[4] ? "nb" : "" }, c[0] ? el("button", { type: "button", textContent: c[1], onclick: () => trier(c) }) : ""); if (c[0] === etat.tri) th.setAttribute("aria-sort", etat.sens > 0 ? "ascending" : "descending"); return th; }), el("th"))), el("tbody", {}, ...lignes)),
      liste.length > etat.max ? el("button", { className: "btn btn-ghost", type: "button", textContent: "Afficher les " + (liste.length - etat.max) + " autres", onclick: () => { etat.max = 1e9; corps(); } }) : "");
  }
  /** Quatre colonnes, de la maquette au final : on fait avancer un son en le glissant. */
  const tableau = (liste) => el("div", { className: "tableau" }, ...[["", "Sans étape"], ["maquette", "Maquettes"], ["version", "En cours"], ["final", "Finals"]].map(([nom, label]) => {
    const dedans = liste.filter((x) => famille(x.t) === nom);
    const col = el("section", { ariaLabel: label }, el("h2", {}, label, el("small", { textContent: dedans.length })), ...dedans.slice(0, etat.max).map((x) => {
      const carte = el("div", { className: "carte", tabIndex: 0, draggable: !data.vanish, onclick: () => jouerListe(dedans, dedans.indexOf(x)), onkeydown: (e) => { if (e.key === "Enter" && e.target === carte) carte.onclick(); } }, vignette(x.p), el("div", {}, brut("b", x.t.title), brut("small", x.p.title + ", v" + live(x.t).n)), stageButton(x.t, !data.vanish));
      carte.dataset.son = x.t.id; carte.ondragstart = (e) => { e.dataTransfer.setData("text/x-son", String(x.t.id)); carte.classList.add("dragging"); }; carte.ondragend = () => carte.classList.remove("dragging");
      return carte;
    }));
    const tient = (e) => e.dataTransfer.types.includes("text/x-son");
    col.ondragover = (e) => { if (tient(e)) { e.preventDefault(); col.classList.add("vise"); } };
    col.ondragleave = (e) => { if (!col.contains(e.relatedTarget)) col.classList.remove("vise"); };
    col.ondrop = (e) => {
      col.classList.remove("vise");
      if (!tient(e)) return;
      e.preventDefault(); e.stopPropagation();
      const { t } = findTrack(Number(e.dataTransfer.getData("text/x-son")));
      if (!t || famille(t) === nom) return;
      t.stage = nom === "version" ? "v" + Math.min(99, live(t).n) : nom; corps();
      api("PATCH", "/me/sounds/tracks/" + t.id, { stage: t.stage }).then(refresh, (erreur) => { fail(erreur); refresh(); });
    };
    return col;
  }));
  const aTrouver = data.vanish ? [] : tous.filter((x) => !x.t.bpm && !x.t.foreign);
  const bouton = aTrouver.length || analyse ? el("button", { className: "btn btn-ghost", type: "button", title: "Écoute chaque son et note son tempo et sa tonalité", onclick: () => { if (analyse) { analyse.stop = true; return; } if (confirm("Chercher le tempo et la tonalité de " + count(aTrouver.length, "son", "sons") + " ? Chaque fichier est lu en entier : ça peut prendre quelques minutes, et tu peux arrêter quand tu veux.")) analyser(aTrouver); } }) : "";
  if (bouton) bouton.textContent = analyse ? "Arrêter (" + analyse.fait + " sur " + analyse.total + ")" : "Trouver " + count(aTrouver.length, "tempo", "tempos");
  const barre = el("div", { className: "vue-barre" }, choix("Filtres", SONS.map(([c, label, f]) => [c, label, c === "tout" ? 0 : tous.filter(f).length]).filter(([c, , n]) => c === "tout" || c === etat.filtre || n), etat.filtre, (c) => { etat.filtre = c; etat.max = 200; sons(box); }),
    choix("Affichage", [["liste", "Liste"], ["etapes", "Par étape"]], etat.vue, (c) => { etat.vue = c; garder("cloud.sons", c); sons(box); }));
  const focus = document.activeElement === champ;
  box.replaceChildren(tete("Sons", sous, bouton, el("label", { className: "vue-champ" }, champ)), barre, zone);
  if (focus) champ.focus();
  corps();
}
/** Le tempo et la tonalité des sons qui n'en ont pas, l'un après l'autre, avec le même calcul que l'outil « BPM et tonalité ». */
async function analyser(liste) {
  const moi = analyse = { fait: 0, total: liste.length, stop: false }, redessine = () => { if (vue() === "sons") sons($("sons-view")); };
  redessine();
  for (const { t } of liste) {
    if (moi.stop) break;
    try {
      const r = await fetch(live(t).url); if (!r.ok) throw new Error(r.status);
      const trouve = await detectProd(await r.blob()), body = {};
      if (trouve.tempo?.bpm >= 40 && trouve.tempo.bpm <= 300) body.bpm = Math.round(trouve.tempo.bpm);
      if (!t.key && trouve.key) body.key = KEY_NAMES[trouve.key.tonic] + (trouve.key.mode === "major" ? " maj" : " min");
      if (body.bpm || body.key) { await api("PATCH", "/me/sounds/tracks/" + t.id, body); Object.assign(t, body); }
    } catch (erreur) { console.warn("Analyse impossible : " + t.title, erreur); }
    moi.fait++; redessine();
  }
  analyse = null; refresh().catch(fail);
}

// ——— Retours ———
let regles = false;
function retours(box) {
  const tous = data.vanish ? [] : tousLesSons().filter((x) => x.t.comments.length), n = tous.reduce((m, x) => m + toFix(x.t), 0), faits = tous.reduce((m, x) => m + x.t.comments.length - toFix(x.t), 0);
  const groupes = tous.map((x) => ({ ...x, liste: x.t.comments.filter((c) => !!c.resolved === regles).sort((a, b) => a.at - b.at) })).filter((x) => x.liste.length).sort((a, b) => Math.max(...b.liste.map((c) => c.createdAt)) - Math.max(...a.liste.map((c) => c.createdAt)));
  const jouer = (x, c) => { const v = x.t.versions.find((y) => y.id === c.versionId); if (!v || v.id === live(x.t).id) return allerA(x.p, x.t, Math.max(0, c.at - 1)); playVersion(x.p, x.t, v); player.audio.addEventListener("loadedmetadata", () => { player.audio.currentTime = Math.max(0, c.at - 1); }, { once: true }); };
  box.replaceChildren(tete("Retours", n ? count(n, "retour à régler", "retours à régler") + " dans " + count(tous.filter((x) => toFix(x.t)).length, "son", "sons") : "Rien à régler", choix("Retours", [["non", "À régler", n], ["oui", "Réglés", faits]], regles ? "oui" : "non", (c) => { regles = c === "oui"; retours(box); })),
    groupes.length ? el("div", { className: "retours" }, ...groupes.map((x) => {
      const d = live(x.t).duration || 1, g = el("article", {}, el("header", {}, vignette(x.p), el("div", {}, brut("b", x.t.title), el("small", {}, brut("a", x.p.title, { href: "#/p/" + x.p.id }), ", v" + live(x.t).n)),
        el("button", { className: "round", type: "button", ariaLabel: "Envoyer une nouvelle version de " + x.t.title, title: "Envoyer une nouvelle version", onclick: () => pickFiles({ track: x.t }) }, icon("plus"))),
        onde(x.t, { points: x.liste.map((c) => c.at / d) }),
        el("ul", {}, ...x.liste.map((c) => {
          const v = x.t.versions.find((y) => y.id === c.versionId), li = el("li", {},
            el("button", { className: "at", type: "button", textContent: OP.time(c.at), title: "Écouter ce moment", onclick: () => jouer(x, c) }),
            el("div", {}, c.voice ? OP.voiceChip(c, player.audio) : brut("p", c.body), el("small", { textContent: c.author + ", " + depuis(c.createdAt) + (v && v.id !== live(x.t).id ? ", sur la v" + v.n : "") })),
            el("button", { className: "btn btn-ghost", type: "button", textContent: regles ? "Remettre" : "Réglé", ariaLabel: (regles ? "Remettre à régler : " : "Marquer comme réglé : ") + c.body, onclick: (e) => { e.currentTarget.disabled = true; li.classList.add("coupe"); Promise.all([api("PATCH", "/me/sounds/comments/" + c.id, { resolved: !regles }), new Promise((ok) => setTimeout(ok, 320))]).then(refresh, (erreur) => { li.classList.remove("coupe"); fail(erreur); refresh(); }); } }));
          return li;
        })));
      g.dataset.son = x.t.id; return g;
    })) : regles ? vide("Aucun retour réglé pour l’instant", "Un retour coché « Réglé » arrive ici, et tu peux le remettre à régler.") : vide("Tout est réglé", "Les commentaires laissés sur tes liens d’écoute arrivent ici, au moment exact du son dont ils parlent."));
}

// ——— Pouls ———
let semaine = null;
function pouls(box) {
  const tous = tousLesSons(), versions = tous.flatMap((x) => x.t.versions.map((v) => ({ ...x, v }))), lundi = new Date(); lundi.setHours(0, 0, 0, 0); lundi.setDate(lundi.getDate() - (lundi.getDay() + 6) % 7);
  const debut = (i) => { const d = new Date(lundi); d.setDate(d.getDate() - (51 - i) * 7); return d.getTime(); };
  const semaines = Array.from({ length: 52 }, (_, i) => versions.filter((x) => x.v.createdAt >= debut(i) && x.v.createdAt < (i === 51 ? Infinity : debut(i + 1)))), max = Math.max(1, ...semaines.map((s) => s.length));
  if (semaine === null || !semaines[semaine]) semaine = 51;
  if (!tous.length) return box.replaceChildren(tete("Pouls", "L’année de ton CLOUD, semaine par semaine"), vide("Rien à mesurer pour l’instant", "Envoie un premier son : chaque version ajoutée fera battre la courbe."));
  const jour = (at) => new Date(at).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
  const detail = el("div", { className: "pouls-semaine" });
  const montrer = (i) => {
    semaine = i; for (const [k, b] of [...courbe.children].entries()) b.setAttribute("aria-pressed", String(k === i));
    const s = semaines[i], sonsDe = [...new Map(s.map((x) => [x.t.id, x])).values()];
    detail.replaceChildren(el("h2", { textContent: i === 51 ? "Cette semaine" : "Semaine du " + jour(debut(i)) }), el("p", { textContent: s.length ? count(s.length, "version", "versions") + " sur " + count(sonsDe.length, "son", "sons") : "Aucune version envoyée." }), ...sonsDe.slice(0, 6).map((x) => petit(x, "v" + s.filter((y) => y.t === x.t).map((y) => y.v.n).sort((a, b) => a - b).join(", v"), sonsDe)));
    marquer();
  };
  const courbe = el("div", { className: "pouls-onde", role: "group", ariaLabel: "Versions envoyées, semaine par semaine" }, ...semaines.map((s, i) => el("button", { type: "button", style: "--h:" + (s.length ? Math.max(.08, s.length / max) : 0), ariaLabel: "Semaine du " + jour(debut(i)) + " : " + count(s.length, "version", "versions"), onclick: () => montrer(i), onpointerenter: (e) => { if (e.pointerType === "mouse") montrer(i); } })));
  const mois = el("div", { className: "pouls-mois", ariaHidden: "true" }, ...semaines.map((_, i) => { const d = new Date(debut(i)); return d.getDate() <= 7 ? el("span", { style: "--i:" + i, textContent: d.toLocaleDateString("fr-FR", { month: "short" }) }) : ""; }));
  function petit(x, note, liste) { const b = el("button", { className: "petit", type: "button", title: "Écouter", onclick: () => jouerListe(liste, liste.indexOf(x)) }, vignette(x.p), el("span", {}, brut("b", x.t.title), el("small", {}, brut("span", x.p.title), ", ", note))); b.dataset.son = x.t.id; return b; }
  const dort = dorment(), ecoutes = tous.filter((x) => x.t.plays).sort((a, b) => b.t.plays - a.t.plays).slice(0, 5), total = tous.reduce((n, x) => n + (x.t.plays || 0), 0), parts = [["final", "Finals"], ["version", "En cours"], ["maquette", "Maquettes"], ["", "Sans étape"]].map(([f, label]) => [f, label, tous.filter((x) => famille(x.t) === f).length]);
  const chiffre = (n, label) => el("div", {}, el("b", { textContent: n }), el("span", { textContent: label }));
  box.replaceChildren(tete("Pouls", "L’année de ton CLOUD, semaine par semaine"),
    el("div", { className: "pouls-haut" }, el("div", {}, courbe, mois), detail),
    el("div", { className: "chiffres" }, chiffre(tous.length.toLocaleString("fr-FR"), "sons"), chiffre(versions.length.toLocaleString("fr-FR"), "versions"), chiffre(longueur(tous.reduce((n, x) => n + (live(x.t).duration || 0), 0)), "de musique"), chiffre(total.toLocaleString("fr-FR"), "écoutes par tes liens"), data.quota.limit ? chiffre(Math.round(data.quota.used / data.quota.limit * 100) + " %", "de " + size(data.quota.limit) + " utilisés") : ""),
    el("div", { className: "pouls-bas" },
      el("section", {}, el("h2", { textContent: "Sons qui dorment" }), dort.length ? el("p", { textContent: count(dort.length, "son pas fini, sans nouvelle version", "sons pas finis, sans nouvelle version") + " depuis un mois." }) : el("p", { textContent: "Tous tes sons pas finis ont bougé ce mois-ci." }), ...dort.slice(0, 5).map((x) => petit(x, "laissé " + depuis(live(x.t).createdAt), dort)), dort.length ? el("button", { className: "btn btn-ghost", type: "button", textContent: "Réveille-moi un son", onclick: reveil }) : ""),
      el("section", {}, el("h2", { textContent: "Où en sont tes sons" }), el("div", { className: "part", role: "img", ariaLabel: parts.map(([, l, n]) => l + " : " + n).join(", ") }, ...parts.filter(([, , n]) => n).map(([f, , n]) => el("i", { className: f || "sans", style: "flex:" + n }))), el("dl", {}, ...parts.map(([f, label, n]) => el("div", {}, el("dt", {}, el("i", { className: f || "sans" }), label), el("dd", { textContent: n }))))),
      el("section", {}, el("h2", { textContent: "Les plus écoutés" }), ecoutes.length ? el("ol", {}, ...ecoutes.map((x) => el("li", { style: "--p:" + x.t.plays / ecoutes[0].t.plays }, petit(x, count(x.t.plays, "écoute", "écoutes"), ecoutes)))) : el("p", { textContent: "Partage un lien : les écoutes se comptent ici." }))));
  montrer(semaine);
}
const dorment = () => tousLesSons().filter((x) => x.t.stage !== "final" && x.p.mine && Date.now() - live(x.t).createdAt > 30 * JOUR).sort((a, b) => live(b.t).createdAt - live(a.t).createdAt);
/** Un son oublié, tiré au hasard, qui démarre juste avant son passage le plus fort. */
export function reveil() {
  const liste = dorment(), x = liste[Math.floor(Math.random() * liste.length)];
  if (!x) return alert("Aucun son ne dort : ils ont tous bougé depuis un mois.");
  allerA(x.p, x.t, fort(x.t));
}

// ——— Découvrir ———
let vitrine = null;
async function decouvrir(box) {
  if (!box.firstChild) box.replaceChildren(tete("Découvrir", "Les playlists publiques des autres membres"), el("div", { className: "vitrine" }));
  if (vitrine) return;
  vitrine = await OniriqueRatings.discover();
  if (vitrine) vitrine.open = true;
  box.lastChild.replaceChildren(vitrine || vide("Découvrir ne répond pas", "Recharge la page dans un instant."));
}

const VUES = { sons, retours, pouls, decouvrir };
export const dessiner = (nom) => VUES[nom]($(nom + "-view"));
