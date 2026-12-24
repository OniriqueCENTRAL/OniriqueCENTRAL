// La recherche (Ctrl K) : sons, projets, paroles, retours et actions, au même endroit. Entrée fait le plus utile, Ctrl Entrée l'autre geste.
import { tousLesSons, allerA, brut, vignette, dernier } from "./commun.js?v=1";
import { trouver, note, endroit, plat } from "./recherche.js?v=1";

const GENRES = { son: "Sons", projet: "Projets et dossiers", paroles: "Paroles", retour: "Retours", action: "Aller à" };
const boite = document.body.appendChild(el("dialog", { id: "palette", ariaLabel: "Chercher dans ton CLOUD" }));
let entrees = [], lignes = [], ou = 0;

function rassembler(actions) {
  const e = (genre, label, plus, faire, autre, reste = {}) => ({ genre, label, titre: plat(label), tout: plat(label + " " + plus), faire, autre, ...reste });
  const ouvrir = (p) => () => navigate("#/p/" + p.id), sons = tousLesSons();
  return [
    ...sons.map(({ p, t }) => e("son", t.title, [t.credits.feat, t.credits.beat, p.title].join(" "), () => allerA(p, t), ouvrir(p), { sous: p.title + (t.credits.feat ? ", feat. " + t.credits.feat : ""), p, at: live(t).createdAt })),
    ...data.projects.map((p) => e("projet", p.title, p.artist || p.owner.name, ouvrir(p), () => playProject(p), { sous: (p.kind === "pack" ? "Pack, " : p.kind === "playlist" ? "Playlist, " : "") + count(p.tracks.length, "titre", "titres"), p, at: dernier(p) })),
    ...(data.folders || []).map((d) => e("projet", d.title, "dossier", () => { location.hash = "#/f/" + d.id; }, null, { sous: "Dossier", at: d.createdAt })),
    ...sons.flatMap(({ p, t }) => (t.lyrics ? parseLyrics(t.lyrics) : []).filter((l) => l.text.trim()).map((l) => e("paroles", l.text, "", () => allerA(p, t, Math.max(0, (l.at || 0) - .4)), () => openDetails(t.id, "lyrics"), { sous: t.title + (l.at === null ? "" : ", " + OP.time(l.at)), p }))),
    ...sons.flatMap(({ p, t }) => t.comments.filter((c) => !c.voice && c.body).map((c) => e("retour", c.body, c.author, () => allerA(p, t, Math.max(0, c.at - 1)), () => openDetails(t.id, "comments"), { sous: c.author + ", " + t.title + ", " + OP.time(c.at) + (c.resolved ? ", réglé" : ""), p, at: c.createdAt }))),
    ...actions.filter(Boolean).map(([label, plus, faire, touche]) => e("action", label, plus, faire, null, { touche })),
  ];
}
const gras = (texte, q) => { const r = endroit(texte, q); return r ? [texte.slice(0, r[0]), el("mark", { textContent: texte.slice(...r) }), texte.slice(r[1])] : [texte]; };

export function ouvrirRecherche(actions) {
  if (boite.open) return;
  entrees = rassembler(actions());
  const champ = el("input", { type: "text", placeholder: "Un titre, une phrase de tes paroles, un retour", ariaLabel: "Chercher dans ton CLOUD", autocomplete: "off", spellcheck: false, role: "combobox" });
  const liste = el("div", { className: "pal-liste", id: "pal-liste", role: "listbox", ariaLabel: "Résultats" });
  champ.setAttribute("aria-controls", "pal-liste"); champ.setAttribute("aria-expanded", "true");
  const viser = (i) => {
    lignes[ou]?.node.setAttribute("aria-selected", "false"); ou = (i + lignes.length) % (lignes.length || 1);
    const x = lignes[ou]; if (!x) return champ.removeAttribute("aria-activedescendant");
    x.node.setAttribute("aria-selected", "true"); x.node.scrollIntoView({ block: "nearest" }); champ.setAttribute("aria-activedescendant", x.node.id);
  };
  const faire = (x, autre) => { boite.close(); (autre && x.autre ? x.autre : x.faire)(); };
  const dessiner = () => {
    const q = plat(champ.value), recents = q ? null : entrees.filter((x) => x.genre === "son").sort((a, b) => b.at - a.at).slice(0, 5);
    const groupes = q ? [...trouver(entrees, q)].sort((a, b) => note(b[1][0], q) - note(a[1][0], q)) : [["son", recents], ["action", entrees.filter((x) => x.genre === "action")]];
    lignes = [];
    liste.replaceChildren(...groupes.filter(([, l]) => l.length).map(([genre, l]) => el("div", { role: "group", ariaLabel: GENRES[genre] }, el("h3", { textContent: q ? GENRES[genre] : genre === "son" ? "Derniers sons" : GENRES[genre] }), ...l.map((x) => {
      const titre = el("b", {}, ...gras(x.label, q)); if (genre !== "action") titre.dataset.noTranslate = "";
      const node = el("div", { className: "pal-ligne", role: "option", id: "pal-" + lignes.length, ariaSelected: "false", onclick: (e) => faire(x, e.ctrlKey || e.metaKey) }, x.p ? vignette(x.p) : "", el("div", {}, titre, x.sous ? (genre === "son" || genre === "paroles" ? brut("small", x.sous) : el("small", { textContent: x.sous })) : ""), x.touche ? el("kbd", { textContent: x.touche }) : "");
      const i = lignes.push({ ...x, node }) - 1; node.onpointermove = () => { if (ou !== i) viser(i); };
      return node;
    }))), lignes.length ? "" : el("p", { className: "pal-rien", textContent: "Rien pour « " + champ.value.trim() + " »" }));
    viser(0); liste.scrollTop = 0;
  };
  champ.oninput = dessiner;
  champ.onkeydown = (e) => {
    const pas = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (pas) { e.preventDefault(); viser(ou + pas); }
    else if (e.key === "Enter" && lignes[ou]) { e.preventDefault(); faire(lignes[ou], e.ctrlKey || e.metaKey); }
  };
  boite.replaceChildren(el("div", { className: "pal-champ" }, champ, el("button", { className: "x", type: "button", ariaLabel: "Fermer", onclick: () => boite.close() }, icon("close"))), liste, el("p", { className: "pal-aide" }, el("kbd", { textContent: "Entrée" }), "écouter ou ouvrir", el("kbd", { textContent: "Ctrl Entrée" }), "voir le projet, les paroles ou les retours"));
  dessiner(); boite.showModal(); champ.focus();
}
lightClose(boite);
