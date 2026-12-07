// ONIRIQUE COCKPIT — le directeur de sortie, le laboratoire IA, les variantes, « Mon audience », Créateurs & UGC, le réseau professionnel,
// « Monter ma semaine » et sa page, les sons en rotation, les conseils de chaque morceau, la recherche UGC guidée et le Visual Finder.
// Script classique chargé après celui de cockpit.html : il en reprend les outils ($, el, api, ask, toast, seg, sparkline, ring, headOf, plural, n,
// short, dayText, inTz, go, show, state, camp, videos, expAll, expRow…). Chaque écran lit sa propre adresse de l'API et ne se redessine pas pendant
// qu'on écrit dedans.

const CR = { cache: {}, drawn: {}, period: 28, dirOpen: null, family: null, nwOpen: null, nwStage: "actifs", draft: null, labSong: "", labParam: "" };

async function crGet(path, force) {
  const c = CR.cache[path];
  if (!force && c && Date.now() - c.at < 60_000) return c.data;
  const data = await api("GET", "/cockpit/" + path + (path.includes("?") ? "&" + inTz.slice(1) : inTz));
  CR.cache[path] = { at: Date.now(), data };
  return data;
}
const crForget = (...paths) => { for (const p of paths.length ? paths : Object.keys(CR.cache)) delete CR.cache[p]; };
/** Une action : erreur affichée, données relues, écran redessiné (même si on était en train d'y écrire). */
const crDo = (fn, done, ...forget) => async (...args) => {
  try { if (await fn(...args) === false) return; crForget(...forget); if (done) toast(done); career(view, sub[view] || SUBS[view]?.[0][0], true); }
  catch (error) { toast(error.message, true); }
};
const crBusy = (root) => root && root.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
function crDraw(id, nodes, data, force) {
  const root = $(id); if (!root) return;
  const key = JSON.stringify(data);
  if (!force && root.childElementCount && (CR.drawn[id] === key || crBusy(root))) return; // un conteneur recréé vide se redessine toujours
  CR.drawn[id] = key;
  root.replaceChildren(...nodes.filter(Boolean));
  if (typeof aides === "function") aides();
}
const fld = (label, input, hint) => el("label", { className: "field" }, label, input, hint ? el("span", { className: "meta", textContent: hint }) : null);
const inp = (props) => el("input", { type: "text", ...props });
function sel(options, value, props = {}) {
  const list = Array.isArray(options) ? options : Object.entries(options);
  return el("select", props, ...list.map(([k, label]) => el("option", { value: k, textContent: label, selected: String(k) === String(value ?? "") })));
}
// Un sous-titre long passe sous le titre : dans l'en-tête il ne se coupe pas et élargirait la page sur téléphone.
const head = (title, kicker) => (kicker && kicker.length > 22 ? [headOf(title, ""), el("p", { className: "kicker", style: "margin:-8px 0 12px", textContent: kicker })] : [headOf(title, kicker)]);
const card = (title, kicker, ...children) => el("div", { className: "card" }, ...head(title, kicker), ...children);
const fold = (title, ...children) => el("details", { className: "card fold" }, el("summary", { textContent: title }), ...children);
const goLink = (path, label) => el("a", { className: "b small", href: "#" + path, textContent: label });
const ext = (url, label) => el("a", { className: "b small", href: url, target: "_blank", rel: "noopener", textContent: label });
const btn = (label, onclick, cls = "") => el("button", { className: "b small " + cls, type: "button", textContent: label, onclick });
const note = (text) => el("p", { className: "muted small lead", textContent: text });
const empty = (text) => el("p", { className: "muted", textContent: text });
const crChip = (text, cls = "") => el("span", { className: "chip " + cls, textContent: text });
const fail = (id, error) => { const root = $(id); if (root) root.replaceChildren(el("div", { className: "card" }, empty("Indisponible : " + error.message))); };
async function crCopy(text, what = "Copié") {
  try { await navigator.clipboard.writeText(text); toast(what); } catch { await ask("Copie ce texte", { fields: [["Texte", text]], ok: "Fermer" }); }
}
const songsList = async () => (await crGet("sorties")).songs || [];
const songOptions = (songs, none) => [...(none ? [["", none]] : []), ...songs.map((s) => [s.key, s.title])];
const fr = (x) => (x == null ? "—" : Number(x).toLocaleString("fr-FR"));
const pctText = (p) => (p == null ? "" : (p > 0 ? "+" : "") + String(p).replace(".", ",") + " %");

/** Appelée par show() de cockpit.html à chaque changement d'écran. */
function career(v, s, force) {
  if (!state) return;
  if (v === "resultats" && s === "ugc") renderUgcGuide(force);
  const job = v === "aujourdhui" ? renderRotation
    : v === "masemaine" ? renderWeek
    : v === "contenus" && s === "visuels" ? renderVisual
    : v === "musique" && s === "sorties" ? renderDirector
    : v === "contenus" && s === "variantes" ? renderVariants
    : v === "contenus" && s === "labo" ? renderLab
    : v === "resultats" && s === "audience" ? renderMyAudience
    : v === "resultats" && s === "ugc" ? renderUgc
    : v === "resultats" && s === "reseau" ? renderNetwork : null;
  if (job) job(force);
}

// ——— Le directeur de sortie (Musique → Sorties) ———
async function renderDirector(force) {
  if (!(view === "musique" && (sub.musique || "morceaux") === "sorties")) return;
  if ($("r-plan")) $("r-plan").hidden = true; // l'ancien plan est remplacé par la chronologie de la fiche
  let data, open = null;
  try {
    data = await crGet("sorties", force);
    if (CR.dirOpen && !data.releases.some((r) => r.id === CR.dirOpen)) CR.dirOpen = null;
    if (!CR.dirOpen) CR.dirOpen = (data.releases.filter((r) => r.inDays >= -28).sort((a, b) => Math.abs(a.inDays) - Math.abs(b.inDays))[0] || data.releases[0])?.id || null;
    if (CR.dirOpen) open = await crGet("sorties/" + CR.dirOpen, force);
    if (open) open.cloudList = (await crGet("pitch/cloud", force)).tracks;
  } catch (error) { return fail("r-list", error); }
  const list = data.releases.length > 1 ? card("Tes sorties", plural(data.releases.length, "sortie"), el("div", { className: "rows" }, ...data.releases.map((r) => el("div", { className: "item" + (r.id === CR.dirOpen ? " now" : "") },
    el("div", { className: "item-top" }, el("b", { textContent: r.title }), crChip(r.inDays > 0 ? "J-" + r.inDays : r.inDays === 0 ? "Aujourd’hui" : "Sortie il y a " + -r.inDays + " j", r.inDays >= 0 && r.inDays <= 14 ? "acc" : "")),
    el("p", { className: "meta", textContent: `${data.kinds[r.kind] || r.kind} · ${dayText(r.day)} · prête à ${r.readiness.score} %` }),
    r.id === CR.dirOpen ? null : el("div", { className: "tools" }, btn("Ouvrir", () => { CR.dirOpen = r.id; renderDirector(true); })))))) : null;
  crDraw("r-list", [open ? directorCard(open, data) : null, list], { data, open }, force);
  if (open) pitchSlot("ri-pitch", open.focus, open.id); // le même pitch que dans la fiche du morceau
}
function directorCard(r, data) {
  const ready = r.readiness, phases = [...new Set(r.timeline.map((s) => s.phase))];
  const tick = (s) => crDo(() => api("POST", `/cockpit/sorties/${r.id}/etapes/${encodeURIComponent(s.key)}${inTz}`, { done: !s.done }), s.done ? "Étape décochée" : "Étape faite", "sorties", "sorties/" + r.id);
  const move = (s) => crDo(async () => { const a = await ask("Déplacer l’étape", { text: s.title, fields: [["Nouvelle date", s.when, "date"]], ok: "Déplacer" }); if (!a) return false;
    await api("POST", `/cockpit/sorties/${r.id}/etapes/${encodeURIComponent(s.key)}${inTz}`, { day: a[0] }); }, "Étape déplacée", "sorties", "sorties/" + r.id);
  const top = el("div", { className: "card glow" }, ...head(r.title, r.inDays > 0 ? "Sortie dans " + plural(r.inDays, "jour") : r.inDays === 0 ? "Sort aujourd’hui" : "Sortie le " + short(r.day)),
    el("div", { className: "grid2 stack" }, ring(ready.score / 100, ready.score + " %", "prête", ready.score === 100),
      el("div", {}, el("p", { className: "small", textContent: ready.next ? `Prochaine action : ${ready.next.title} (${short(ready.next.when)})` : "Rien d’autre de prévu." }),
        ready.next?.go ? goLink(ready.next.go, "Y aller") : null,
        el("div", { className: "chips", style: "margin-top:10px" }, crChip(data.kinds[r.kind] || r.kind), crChip(data.goals[r.goal] || r.goal), crChip(data.distribution[r.distribution] || r.distribution, r.distribution === "confirmee" ? "ok" : "")))),
    el("ul", { className: "rows", style: "margin-top:14px" }, ...ready.items.map((i) => el("li", { className: "item small" },
      el("div", { className: "item-top" }, el("b", { textContent: i.label + (i.detail ? " · " + i.detail : "") }), crChip(i.ok ? (i.declared ? "Déclaré" : "Prêt") : "À faire", i.ok ? "ok" : "")),
      !i.ok && i.how ? el("span", { className: "meta", textContent: i.how }) : null, i.declared ? el("span", { className: "meta", textContent: "Le Cockpit ne peut pas le vérifier : c’est toi qui le dis." }) : null))));
  const timeline = card("Chronologie de lancement", "s’adapte au type, aux morceaux, à l’objectif et au budget",
    note("Des rappels, pas des cases cochées à ta place. Déplace une étape si ton planning change : elle garde son écart si la date de sortie bouge."),
    ...phases.map((p) => el("div", {}, el("p", { className: "kicker", textContent: data.phases[p] || p }),
      el("ol", { className: "timeline" }, ...r.timeline.filter((s) => s.phase === p).map((s) => el("li", { className: s.done ? "passee" : s.state },
        el("span", { className: "when", textContent: dayText(s.when) + (s.moved ? " · déplacée" : "") + (s.done ? " · faite" : "") }), el("b", { textContent: s.title }),
        el("p", { className: "meta", textContent: s.how }),
        el("div", { className: "tools" }, btn(s.done ? "Pas faite" : "Faite", tick(s), s.done ? "" : "main"), btn("Déplacer", move(s)),
          s.go ? goLink(s.go, "Y aller") : null, s.link ? (s.link.startsWith("/") ? el("a", { className: "b small", href: s.link, textContent: "Ouvrir" }) : ext(s.link, "Aide officielle")) : null)))))));
  return el("div", { className: "view" }, top, soundCard(r.focus, r.sound, r.cloudList, null, "sorties", "sorties/" + r.id), timeline, el("div", { id: "ri-pitch" }), ficheForm(r, data), smartCard(r, data), r.review ? reviewCard(r) : null,
    r.contacts.length ? card("Contacts liés à la sortie", plural(r.contacts.length, "contact"), el("div", { className: "chips" }, ...r.contacts.map((c) => el("a", { className: "chip", href: "#resultats/reseau", textContent: c.name, onclick: () => { CR.nwOpen = c.id; } })))) : null,
    el("div", { className: "tools", style: "justify-content:flex-end" }, btn("Supprimer cette sortie", crDo(async () => {
      if (!(await ask("Supprimer la sortie « " + r.title + " » ?", { text: "Sa chronologie et sa fiche disparaissent. Le morceau, son son du CLOUD, ses vidéos et son pitch restent.", ok: "Supprimer" }))) return false;
      await api("DELETE", `/cockpit/releases/${r.id}${inTz}`); CR.dirOpen = null;
    }, "Sortie supprimée", "sorties", "sorties/" + r.id), "danger")));
}
/** Le son d'un morceau dans ONIRIQUE CLOUD (fiche du morceau ou de sa sortie) : relié, l'atelier peut monter des TikTok dessus avant même la sortie. */
function soundCard(key, sound, list, after, ...forget) {
  forget.push("rotation", "semaine", "morceaux/" + key + "/son");
  const act = (fn, done) => async () => { await crDo(fn, done, ...forget)(); if (after) after(); }; // la fiche du morceau ne se redessine pas seule
  const pick = sel([["", "Aucun son relié"], ...list.map((t) => [t.id, `${t.title} · ${t.project}${t.lyrics.has ? "" : " · sans paroles"}`])], sound.trackId, { ariaLabel: "Son du morceau dans ONIRIQUE CLOUD" });
  pick.onchange = act(() => api("PUT", `/cockpit/morceaux/${encodeURIComponent(key)}/son${inTz}`, { trackId: pick.value ? Number(pick.value) : null }), pick.value ? "Son relié au morceau" : "Son détaché");
  const toRotation = act(async () => {
    const rot = await api("GET", "/cockpit/rotation" + inTz), songs = rot.songs.map((x) => ({ song: x.key, priority: x.priority }));
    if (!songs.some((x) => x.song === key)) songs.push({ song: key, priority: "haute" });
    await api("PUT", "/cockpit/rotation" + inTz, { songs, on: true });
  }, "Ajouté à la rotation : « Monter ma semaine » le prendra");
  return card("Le son du morceau", "ONIRIQUE CLOUD",
    note("Relie le son, même s’il n’est pas encore sorti : l’atelier peut monter des TikTok dessus dès maintenant, pour faire monter l’attente avant la sortie."),
    fld("Son dans ONIRIQUE CLOUD", pick, list.length ? "Même si le titre porte un autre nom (une maquette, par exemple)." : "Aucun son dans ton ONIRIQUE CLOUD : envoie-le d’abord."),
    sound.trackId ? el("div", { className: "item small", style: "margin-top:10px" }, el("div", { className: "item-top" }, el("b", { textContent: "Pour l’atelier" }), crChip(sound.statusText, sound.ok ? "ok" : "warn")),
      ...sound.problems.map((t) => el("p", { className: "meta", textContent: "À faire : " + t })),
      el("div", { className: "tools" }, sound.inRotation && sound.rotationOn ? crChip("Dans la rotation de Ma semaine", "ok") : btn(sound.inRotation ? "Allumer la rotation de Ma semaine" : "Ajouter à la rotation de Ma semaine", toRotation, "main"),
        goLink("masemaine", "Ouvrir Ma semaine"))) : null);
}
/** Dans la fiche du morceau : son du CLOUD, et retirer la fiche du Cockpit. */
async function soundSlot(rootId, key) {
  let sound, list;
  try { [sound, list] = await Promise.all([crGet("morceaux/" + key + "/son"), crGet("pitch/cloud").then((d) => d.tracks)]); } catch (error) { return fail(rootId, error); }
  const remove = btn("Retirer ce morceau du Cockpit", async () => {
    if (!(await ask("Retirer « " + sound.title + " » du Cockpit ?", { text: "Il quitte tes morceaux, la rotation et les campagnes ; ses sorties dans le Cockpit sont supprimées. Tes sons du CLOUD, tes vidéos et tes chiffres restent. Une nouvelle sortie à ce titre le fait revenir.", ok: "Retirer" }))) return;
    try { await api("DELETE", `/cockpit/morceaux/${encodeURIComponent(key)}${inTz}`); crForget(); toast("Morceau retiré du Cockpit"); location.hash = "#musique"; location.reload(); } catch (error) { toast(error.message, true); }
  }, "danger");
  crDraw(rootId, [soundCard(key, sound, list, () => soundSlot(rootId, key)), el("div", { className: "tools", style: "justify-content:flex-end" }, remove)], { sound, n: list.length });
}
function ficheForm(r, data) {
  const f = {
    title: inp({ value: r.title, maxLength: 100, required: true }), day: inp({ type: "date", value: r.day, required: true }), kind: sel(data.kinds, r.kind), artist: inp({ value: r.artist, maxLength: 100 }),
    cover: inp({ type: "url", value: r.cover, placeholder: "https://…" }), distribution: sel(data.distribution, r.distribution), distributor: inp({ value: r.distributor, maxLength: 100 }),
    goal: sel(data.goals, r.goal), universe: inp({ value: r.universe, maxLength: 300 }), promo: inp({ value: r.promo, maxLength: 300 }), budget: inp({ type: "number", min: 0, value: r.budget ?? "", placeholder: "0" }),
    presave: inp({ type: "url", value: r.presave, placeholder: "https://…" }), focus: sel(songOptions(data.songs), r.focus),
    linkId: sel([["", data.smartlink.page ? "Aucun" : "Pas encore de page de liens"], ...data.smartlink.links.map((l) => [l.id, l.label + (l.on ? "" : " (masqué)")])], r.linkId),
    metadata: el("input", { type: "checkbox", checked: !!r.checks.metadata }), pitch: el("input", { type: "checkbox", checked: !!r.checks.pitch }),
  };
  const tracks = data.songs.map((s) => el("label", { className: "chip" }, el("input", { type: "checkbox", value: s.key, checked: r.tracks.includes(s.key) }), s.title));
  const stores = data.stores.map((s) => [s, inp({ type: "url", value: r.links[s] || "", placeholder: "https://…" })]);
  const form = el("form", { className: "form" },
    el("div", { className: "grid2 stack" }, fld("Titre", f.title), fld("Date de sortie", f.day), fld("Type", f.kind), fld("Artiste", f.artist)),
    fld("Morceaux de la sortie", el("div", { className: "chips" }, ...(tracks.length ? tracks : [el("span", { className: "meta", textContent: "Ta discographie est vide : ajoute tes morceaux dans Musique." })])), "Choisis-les dans ta discographie : jamais un nom libre."),
    el("div", { className: "grid2 stack" }, fld("Extrait prioritaire", f.focus), fld("Objectif principal", f.goal), fld("Statut de distribution", f.distribution, "Déclaré par toi : le Cockpit ne voit pas ton distributeur."), fld("Distributeur", f.distributor),
      fld("Pochette (lien)", f.cover), fld("Pré-sauvegarde (lien)", f.presave), fld("Budget promo (€)", f.budget), fld("Lien ONIRIQUE de la sortie", f.linkId, "Un lien de ta page « Mes liens » : ses clics s’affichent dans la fiche.")),
    fld("Univers visuel", f.universe), fld("Notes promo", f.promo),
    el("p", { className: "kicker", textContent: "Liens des plateformes" }), el("div", { className: "grid2 stack" }, ...stores.map(([s, i]) => fld(s === "autre" ? "Autre" : s[0].toUpperCase() + s.slice(1), i))),
    el("label", { className: "chip" }, f.metadata, "Métadonnées vérifiées chez le distributeur"), el("label", { className: "chip" }, f.pitch, "Pitch Spotify fait (déclaré)"),
    el("button", { className: "b main", type: "submit", textContent: "Enregistrer la fiche" }));
  form.onsubmit = (e) => { e.preventDefault(); crDo(() => api("PATCH", `/cockpit/sorties/${r.id}${inTz}`, {
    title: f.title.value, day: f.day.value, kind: f.kind.value, artist: f.artist.value, cover: f.cover.value, distribution: f.distribution.value, distributor: f.distributor.value, goal: f.goal.value,
    universe: f.universe.value, promo: f.promo.value, budget: f.budget.value === "" ? null : Number(f.budget.value), presave: f.presave.value, focus: f.focus.value || null, linkId: f.linkId.value || null,
    tracks: tracks.map((t) => t.firstChild).filter((c) => c.checked).map((c) => c.value), links: Object.fromEntries(stores.map(([s, i]) => [s, i.value])),
    checks: { metadata: f.metadata.checked, pitch: f.pitch.checked } }), "Fiche enregistrée", "sorties", "sorties/" + r.id)(); };
  return fold("Fiche de la sortie", form);
}
function smartCard(r, data) {
  const s = r.smartlinkStats, link = data.smartlink.links.find((l) => l.id === r.linkId);
  return card("Lien ONIRIQUE", data.smartlink.page ? data.smartlink.page.replace(/^https?:\/\//, "") : "pas encore créé",
    note("Ta page de liens existante sert de Smartlink : rien n’est recréé. Des clics ne sont pas des écoutes."),
    link ? el("p", { className: "small", textContent: `Lien suivi : ${link.label}${link.on ? "" : " (masqué sur ta page)"}` }) : empty("Aucun lien choisi : choisis-le dans la fiche."),
    s ? el("div", { className: "kpis" }, el("div", { className: "kpi" }, el("span", { textContent: "Clics sur le lien (28 j)" }), el("strong", { textContent: fr(s.clicks) })),
      el("div", { className: "kpi" }, el("span", { textContent: "Visites de la page (28 j)" }), el("strong", { textContent: fr(s.pageViews) }))) : null,
    s ? sparkline(s.daily.map((d) => d.clicks)) : null,
    el("div", { className: "tools" }, el("a", { className: "b small", href: "/mes-liens", textContent: "Gérer mes liens" }), data.smartlink.page ? ext(data.smartlink.page, "Voir ma page") : null));
}
function reviewCard(r) {
  const b = r.review, side = (t, x) => el("div", { className: "kpi" }, el("span", { textContent: t }), el("strong", { textContent: x.medianViews == null ? "—" : fr(Math.round(x.medianViews)) }),
    el("em", { className: "muted", textContent: `médiane des vues · ${plural(x.posts, "vidéo")}, ${x.measured} mesurées` }));
  const val = (x) => (x ? `${fr(x.value)} (${short(x.day)})` : "pas noté");
  const iaGo = crDo(() => api("POST", `/cockpit/sorties/${r.id}/bilan/ia${inTz}`), "Bilan relu par l’IA", "sorties/" + r.id);
  return card(b.complete ? "Bilan de la sortie" : "Bilan en cours", `du ${short(b.from)} au ${short(b.to)}`,
    el("div", { className: "kpis" }, side("Avant la sortie", b.before), side("Après la sortie", b.after)),
    el("ul", { className: "rows", style: "margin-top:12px" },
      el("li", { className: "item small" }, el("b", { textContent: "Auditeurs mensuels : " + val(b.listeners.before) + " → " + val(b.listeners.after) }), el("span", { className: "meta", textContent: b.listeners.source })),
      el("li", { className: "item small" }, el("b", { textContent: "Abonnés TikTok : " + val(b.followers.before) + " → " + val(b.followers.after) }), el("span", { className: "meta", textContent: b.followers.source })),
      b.popularity ? el("li", { className: "item small" }, el("b", { textContent: `Popularité Spotify : ${b.popularity.first.popularity} → ${b.popularity.last.popularity}` }), el("span", { className: "meta", textContent: b.popularity.source })) : null,
      el("li", { className: "item small" }, el("b", { textContent: b.smartlink.linked ? `Lien ONIRIQUE : ${fr(b.smartlink.clicks)} clics, ${fr(b.smartlink.pageViews)} visites` : "Lien ONIRIQUE : aucun associé" }), el("span", { className: "meta", textContent: b.smartlink.note }))),
    b.top.length ? el("div", {}, el("p", { className: "kicker", textContent: "Les vidéos qui ont le mieux marché" }), el("div", { className: "rows" }, ...b.top.map((t) => el("div", { className: "item small" },
      el("div", { className: "item-top" }, el("b", { textContent: fr(t.views) + " vues" }), t.url ? el("a", { href: t.url, target: "_blank", rel: "noopener", textContent: "Voir" }) : null),
      el("span", { className: "meta", textContent: [short(t.day), t.format, t.hook].filter(Boolean).join(" · ") }))))) : null,
    b.formats.length ? el("p", { className: "small", textContent: "Formats : " + b.formats.map((f) => `${f.format} (médiane ${fr(Math.round(f.medianViews))}, ${f.n} vidéos)`).join(" · ") }) : null,
    b.advice.length ? el("div", { className: "advice rule" }, el("b", { textContent: "Pour la prochaine sortie" }), ...b.advice.map((a) => el("p", { textContent: a }))) : null,
    b.ia ? el("div", { className: "advice" }, el("b", { textContent: "Lecture de l’IA · à vérifier" }), ...b.ia.worked.map((a) => el("p", { textContent: a })), ...b.ia.change.map((a) => el("p", { textContent: "À changer : " + a })),
      el("p", { className: "meta", textContent: b.ia.note })) : null,
    el("p", { className: "meta", textContent: b.paid.note + " " + b.discovery.note }),
    el("div", { className: "tools" }, btn(b.ia ? "Relire avec l’IA" : "Demander une lecture à l’IA", iaGo)));
}

// ——— Le laboratoire IA (Contenus → Laboratoire IA) ———
let labData = null;
async function renderLab(force) {
  try { labData = await crGet("experiences", force); } catch (error) { return fail("lb-mode", error); }
  expAll = labData.experiments;
  renderExperimentsAll();
  const lab = labData.lab, MODE_SHORT = { manuel: "Manuel", assiste: "Assisté", auto: "Automatique" };
  const setMode = (mode, cap = lab.cap) => crDo(() => api("PUT", "/cockpit/labo", { mode, cap }), "Laboratoire réglé", "experiences")();
  const cap = inp({ type: "number", min: 0, max: 30, value: lab.cap, inputMode: "numeric" });
  const songs = (morceaux?.songs || []).filter((s) => !camp?.songs?.length || camp.songs.some((c) => (c.key || c.song) === s.key));
  if (!CR.labSong || !songs.some((s) => s.key === CR.labSong)) CR.labSong = songs[0]?.key || "";
  if (!labData.params[CR.labParam]) CR.labParam = Object.keys(labData.params)[0];
  const song = sel(songs.map((s) => [s.key, s.title]), CR.labSong), param = sel(Object.entries(labData.params).map(([k, p]) => [k, p.label]), CR.labParam);
  const value = sel(labData.params[CR.labParam].options.map((o) => [o.value, o.text]));
  param.onchange = () => { CR.labParam = param.value; value.replaceChildren(...labData.params[param.value].options.map((o) => el("option", { value: o.value, textContent: o.text }))); };
  song.onchange = () => { CR.labSong = song.value; };
  const why = inp({ maxLength: 400, placeholder: "Ce que tu penses que ça va changer" }), planned = inp({ type: "number", min: 3, max: 20, value: labData.rules.enough, inputMode: "numeric" });
  const form = el("form", { className: "form" }, el("div", { className: "grid2 stack" }, fld("Morceau en campagne", song), fld("Réglage", param), fld("Valeur à essayer", value), fld("Vidéos d’essai prévues", planned)),
    fld("Ton hypothèse", why), el("button", { className: "b main", type: "submit", textContent: lab.mode === "manuel" ? "Noter l’essai (à tester)" : "Lancer l’essai", disabled: !songs.length }));
  form.onsubmit = (e) => { e.preventDefault(); crDo(() => api("POST", "/cockpit/experiences" + inTz, { song: song.value, gene: param.value, value: value.value, why: why.value, planned: Number(planned.value) }),
    lab.mode === "manuel" ? "Essai noté : à toi de le monter" : "Essai lancé : les prochaines vidéos le portent", "experiences")(); };
  const counts = Object.fromEntries(Object.keys(labData.categories).map((k) => [k, labData.experiments.filter((e) => e.category === k).length]));
  crDraw("lb-mode", [...head("Laboratoire IA", lab.used + " / " + lab.cap + " vidéos d’essai cette semaine"),
    note("Chaque essai change vraiment un réglage de la génération (montage, format, accroche ou passage du morceau), un seul à la fois par morceau. Un résultat dit ce qui va avec les vues, pas ce qui les cause."),
    seg(Object.keys(labData.modes).map((k) => [k, MODE_SHORT[k] || k]), lab.mode, (k) => setMode(k)),
    el("p", { className: "meta", style: "margin-top:8px", textContent: labData.modes[lab.mode] }),
    el("form", { className: "tools", style: "margin-top:12px;align-items:end", onsubmit: (e) => { e.preventDefault(); setMode(lab.mode, Number(cap.value)); } },
      fld("Plafond : vidéos d’essai par 7 jours", cap), el("button", { className: "b small", type: "submit", textContent: "Enregistrer" })),
    el("div", { className: "chips", style: "margin-top:12px" }, ...Object.entries(labData.categories).map(([k, label]) => crChip(label + " · " + counts[k], k === "en-cours" && counts[k] ? "acc" : ""))),
    el("details", { className: "fold", style: "margin-top:14px" }, el("summary", { textContent: "Proposer mon propre essai" }), form,
      songs.length ? null : el("p", { className: "meta", textContent: "Mets un morceau en campagne pour pouvoir l’essayer." }))], { labData, songs: songs.length }, force);
}
// Les expériences rangées par catégorie (remplace la liste à plat de cockpit.html).
renderExperimentsAll = function () {
  const list = expAll || [], cats = labData?.categories || {};
  $("rs-exp-n").textContent = list.length ? plural(list.length, "expérience") : "";
  if (!list.length) return $("rs-exp-list").replaceChildren(el("p", { className: "muted small", textContent: EXP_RULES }), empty(expAll ? "Aucune encore : elles viennent des pistes de chaque morceau en campagne, des idées de l’IA et des tiennes." : "Chargement…"));
  const groups = Object.keys(cats).length ? Object.entries(cats) : [["", ""]];
  $("rs-exp-list").replaceChildren(el("p", { className: "muted small", textContent: EXP_RULES }), ...groups.flatMap(([k, label]) => {
    const l = k ? list.filter((e) => e.category === k) : list;
    return l.length ? [el("p", { className: "kicker", style: "margin-top:8px", textContent: label + " · " + l.length }), ...l.map((e) => expRow(e, true))] : [];
  }));
};

// ——— Variantes (Contenus → Variantes) ———
async function renderVariants(force) {
  let data, fam = null;
  try { data = await crGet("variantes", force); if (CR.family) fam = await crGet("variantes/" + CR.family, force); }
  catch (error) { if (error.status === 404) { CR.family = null; return renderVariants(true); } return fail("va-root", error); }
  const open = (id) => () => { CR.family = id; renderVariants(true); };
  const byId = new Map((videos || []).map((v) => [v.id, v]));
  const pick = sel([["", "Choisir une vidéo de ton cloud…"], ...(videos || []).slice(0, 200).map((v) => [v.id, (v.name || "Vidéo") + (v.parentId ? " (variante)" : "")])], CR.family || "");
  pick.onchange = () => { if (pick.value) open(Number(pick.value))(); };
  const cancel = (g) => crDo(() => api("DELETE", "/cockpit/variantes/demande/" + encodeURIComponent(g)), "Variante annulée", "variantes");
  crDraw("va-root", [
    card("Créer des variantes", `${data.limits.perRequest} par demande · ${data.limits.pending} en attente au plus`,
      note("Une variante repart d’une vidéo qui a marché et change vraiment quelque chose (accroche, passage, rythme, texte…). La vidéo d’origine n’est jamais modifiée ni supprimée, et les variantes passent dans la même file que l’atelier."),
      fld("Vidéo de départ", pick),
      data.winners.length ? el("div", {}, el("p", { className: "kicker", textContent: "Tes vidéos gagnantes" }), el("div", { className: "rows" }, ...data.winners.map((w) => el("div", { className: "item" + (w.videoId === CR.family ? " now" : "") },
        el("div", { className: "item-top" }, el("b", { textContent: w.name || "Vidéo" }), crChip("× " + String(w.lift).replace(".", ","), "ok")),
        el("span", { className: "meta", textContent: `${fr(w.views)} vues contre une médiane de ${fr(Math.round(w.median))} sur ${w.measured} vidéos TikTok du morceau` }),
        el("div", { className: "tools" }, btn("Créer des variantes", open(w.videoId), "main")))))) : empty("Pas encore de gagnante repérée : il faut au moins 5 vidéos TikTok mesurées d’un morceau en campagne. Tu peux partir de n’importe quelle vidéo ci-dessus.")),
    fam ? familyCard(fam, byId) : null,
    data.pending.length ? card("En attente de montage", plural(data.pending.length, "variante"), el("div", { className: "rows" }, ...data.pending.map((p) => el("div", { className: "item small" },
      el("div", { className: "item-top" }, el("b", { textContent: p.label + (p.platform ? " · " + p.platform : "") }), crChip(p.status === "en cours" ? "Au montage" : "Demandée", p.status === "en cours" ? "acc" : "")),
      el("span", { className: "meta", textContent: "D’après : " + (byId.get(p.parent)?.name || "vidéo " + p.parent) }),
      p.status === "demandee" ? el("div", { className: "tools" }, btn("Annuler", cancel(p.generation))) : null)))) : null,
    card("Formats des plateformes", "à revérifier sur leurs pages d’aide", el("div", { className: "rows" }, ...Object.values(data.platforms).map((p) => el("div", { className: "item small" },
      el("b", { textContent: p.label + " · " + p.size + " · " + p.maxSeconds + " s au plus" }), el("span", { className: "meta", textContent: "Zone sûre : " + p.safe + ". Légende : " + p.caption + " caractères, " + p.hashtags + " hashtags conseillés." }),
      el("div", { className: "tools" }, ext(p.source, "Aide officielle")))))),
  ], { data, fam, n: (videos || []).length }, force);
}
function familyCard(f, byId) {
  const kinds = Object.entries(f.kinds).map(([k, label]) => el("label", { className: "chip" }, el("input", { type: "checkbox", value: k }), label));
  let platform = "tiktok";
  const plat = seg(Object.entries(f.platforms).map(([k, p]) => [k, p.label]), platform, (k) => { platform = k; for (const b of plat.children) b.ariaPressed = String(b.textContent === f.platforms[k].label); });
  const ask_ = crDo(async () => {
    const chosen = kinds.map((k) => k.firstChild).filter((c) => c.checked).map((c) => c.value);
    if (!chosen.length) { toast("Choisis au moins un type de variante.", true); return false; }
    const r = await api("POST", "/cockpit/variantes/" + f.video.id, { kinds: chosen, platform });
    for (const s of r.skipped) toast((f.kinds[s.kind] || s.kind) + " : " + s.why, true);
    if (!r.queued.length) return false;
  }, "Variantes demandées : l’atelier les monte une par une", "variantes", "variantes/" + f.video.id);
  const st = (s) => (s ? `${fr(s.views)} vues` : "pas encore publiée");
  return el("div", { className: "card glow" }, ...head(f.video.name || "Vidéo", f.video.stats ? st(f.video.stats) : ""),
    f.ancestors.length ? el("p", { className: "meta", textContent: "Filiation : " + f.ancestors.map((a) => a.name || "vidéo " + a.id).join(" → ") + " → cette vidéo" }) : null,
    f.video.phrase ? el("p", { className: "small", textContent: "« " + f.video.phrase + " »" }) : null,
    el("p", { className: "kicker", style: "margin-top:12px", textContent: "Que changer ? (3 au plus)" }), el("div", { className: "chips" }, ...kinds),
    el("p", { className: "kicker", style: "margin-top:12px", textContent: "Pour quelle plateforme ?" }), plat,
    el("div", { className: "tools", style: "margin-top:12px" }, btn("Créer ces variantes", ask_, "main"), el("a", { className: "b small", href: "/cut", textContent: "Ouvrir CUT" }), btn("Fermer", () => { CR.family = null; renderVariants(true); })),
    f.variants.length ? el("div", {}, el("p", { className: "kicker", style: "margin-top:14px", textContent: "Ses variantes" }), el("div", { className: "rows" }, ...f.variants.map((v) => el("div", { className: "item small" },
      el("div", { className: "item-top" }, el("b", { textContent: v.label + (v.platformLabel ? " · " + v.platformLabel : "") }), crChip(v.videoId ? st(v.stats) : v.status === "demandee" ? "Demandée" : "Au montage")),
      v.phrase ? el("span", { className: "meta", textContent: "« " + v.phrase + " »" }) : null,
      v.videoId && byId.has(v.videoId) ? el("div", { className: "tools" }, btn("Voir ses variantes", () => { CR.family = v.videoId; renderVariants(true); })) : null)))) : null,
    f.captions ? el("details", { className: "fold", style: "margin-top:14px" }, el("summary", { textContent: "Légende adaptée à chaque plateforme" }),
      ...Object.entries(f.captions).map(([k, c]) => el("div", { className: "item small" }, el("b", { textContent: f.platforms[k].label }), el("p", { className: "meta", textContent: c || "(pas de légende)" }),
        c ? el("div", { className: "tools" }, btn("Copier", () => crCopy(c, "Légende copiée"))) : null))) : null);
}

// ——— Mon audience (Croissance → Mon audience) ———
const PLATFORM_NAMES = { spotify: "Spotify", tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube" };
async function renderMyAudience(force) {
  let d; try { d = await crGet("mon-audience", force); } catch (error) { return fail("ma-root", error); }
  const insights = card("Ce qui se passe avec ton public", d.insights.length ? plural(d.insights.length, "constat") : "",
    ...(d.insights.length ? d.insights.map((i) => el("div", { className: "item", style: "margin-bottom:8px" }, el("b", { textContent: i.text }), el("span", { className: "meta", textContent: "Source : " + i.basis }),
      el("div", { className: "tools" }, ...i.actions.map((a) => goLink(a.go, a.label))))) : [empty("Pas encore assez de chiffres pour un constat sûr. Importe un export de Spotify for Artists ou note tes chiffres : les constats n’apparaissent que quand les données le justifient.")]));
  const periods = d.periods.filter((p) => d.series.some((s) => s.periods[p]));
  if (!periods.includes(CR.period)) CR.period = periods.includes(28) ? 28 : periods[0] || 28;
  const platforms = Object.keys(d.metrics).filter((p) => d.series.some((s) => s.platform === p));
  const series = platforms.map((p) => card(PLATFORM_NAMES[p] || p, "à part : les plateformes ne s’additionnent pas", el("div", { className: "rows" }, ...d.series.filter((s) => s.platform === p).sort((a, b) => a.scope.localeCompare(b.scope)).map((s) => {
    const c = s.periods[CR.period];
    return el("div", { className: "item" }, el("div", { className: "item-top" }, el("b", { textContent: s.label + (s.scope ? " · " + s.scope.replace(/^(pays|ville):/, "") : "") }), el("strong", { textContent: fr(s.last.value) })),
      sparkline(s.points.slice(-60).map((x) => x.value)),
      el("span", { className: c ? (c.change > 0 ? "small ok" : c.change < 0 ? "small bad" : "small") : "meta", textContent: c ? `${c.change > 0 ? "+" : ""}${fr(c.change)} ${pctText(c.pct) ? "(" + pctText(c.pct) + ") " : ""}du ${short(c.from)} au ${short(c.to)}` : `Pas assez de chiffres sur ${CR.period} jours.` }),
      el("span", { className: "meta", textContent: `Dernier relevé : ${short(s.last.day)} · source : ${s.sources.join(", ")}` }), s.def ? el("span", { className: "meta", textContent: s.def }) : null);
  }))));
  // L'import d'un export officiel, et la saisie d'un chiffre daté.
  const ip = sel(Object.keys(d.metrics).map((p) => [p, PLATFORM_NAMES[p] || p]), "spotify"), file = el("input", { type: "file", accept: ".csv,text/csv" }), iday = inp({ type: "date" });
  const imp = el("form", { className: "form" }, note("Spotify for Artists → Audience → exporter en CSV. Les colonnes reconnues (auditeurs, écoutes, abonnés, segments…) sont gardées avec la date et le nom du fichier."),
    el("div", { className: "grid2 stack" }, fld("Plateforme", ip), fld("Date (si le fichier n’a pas de colonne date)", iday)), fld("Fichier CSV", file),
    el("button", { className: "b main", type: "submit", textContent: "Importer" }));
  imp.onsubmit = (e) => { e.preventDefault(); crDo(async () => {
    const f = file.files[0]; if (!f) { toast("Choisis un fichier CSV.", true); return false; }
    if (f.size > 600_000) { toast("Fichier trop lourd (600 Ko au plus).", true); return false; }
    const r = await api("POST", "/cockpit/mon-audience/import", { platform: ip.value, csv: await f.text(), day: iday.value || null, file: f.name });
    toast(r.saved ? `${plural(r.saved, "chiffre importé", "chiffres importés")} : ${r.metrics.join(", ")}` : "Aucune colonne reconnue dans ce fichier.", !r.saved);
    if (r.ignored.length) toast("Colonnes ignorées : " + r.ignored.slice(0, 6).join(", "));
  }, "", "mon-audience")(); };
  const mp = sel(Object.keys(d.metrics).map((p) => [p, PLATFORM_NAMES[p] || p]), "spotify"), mm = sel(Object.entries(d.metrics.spotify).map(([k, m]) => [k, m.label]));
  const mdef = el("span", { className: "meta", textContent: d.metrics.spotify[mm.value]?.def || "" });
  mp.onchange = () => { mm.replaceChildren(...Object.entries(d.metrics[mp.value]).map(([k, m]) => el("option", { value: k, textContent: m.label }))); mdef.textContent = d.metrics[mp.value][mm.value]?.def || ""; };
  mm.onchange = () => { mdef.textContent = d.metrics[mp.value][mm.value]?.def || ""; };
  const mday = inp({ type: "date", value: d.today, max: d.today }), mval = inp({ type: "number", min: 0, inputMode: "numeric", required: true });
  const man = el("form", { className: "form" }, el("div", { className: "grid2 stack" }, fld("Plateforme", mp), fld("Chiffre", mm), fld("Date du relevé", mday), fld("Valeur", mval)), mdef,
    el("button", { className: "b", type: "submit", textContent: "Noter ce chiffre" }));
  man.onsubmit = (e) => { e.preventDefault(); crDo(() => api("PUT", "/cockpit/mon-audience/metric", { platform: mp.value, metric: mm.value, day: mday.value, value: mval.value }), "Chiffre noté", "mon-audience")(); };
  crDraw("ma-root", [insights,
    periods.length ? el("div", { className: "card" }, headOf("Période", ""), seg(periods.map((p) => [p, p + " j"]), CR.period, (p) => { CR.period = p; renderMyAudience(true); }), el("p", { className: "meta", style: "margin-top:8px", textContent: d.rules })) : null,
    ...series,
    fold("Importer un export officiel", imp), fold("Noter un chiffre à la main", man),
    card("Fidéliser ton public", "des pistes, pas des promesses", el("div", { className: "rows" }, ...d.loyalty.map((l) => el("div", { className: "item small" }, el("span", { textContent: l.text }), el("div", { className: "tools" }, goLink(l.go, "Y aller"))))),
      el("div", { className: "tools", style: "margin-top:10px" }, ext(d.reference, "Spotify for Artists"))),
  ], { d, p: CR.period }, force);
}

// ——— Créateurs & UGC (Croissance → Créateurs & UGC) ———
const CONF_CLS = { officiel: "ok", verifie: "ok", probable: "acc", inconnu: "bad" };
async function renderUgc(force) {
  let d, songs; try { [d, songs] = await Promise.all([crGet("ugc", force), songsList()]); } catch (error) { return fail("ug-root", error); }
  const urls = el("textarea", { rows: 4, placeholder: "https://www.tiktok.com/@createur/video/…\nune adresse par ligne", style: "width:100%;padding:10px 14px;border-radius:12px;font-size:16px" });
  const song = sel(songOptions(songs, "Je ne sais pas encore"), "");
  const add = el("form", { className: "form" }, fld("Adresses des vidéos", urls, "TikTok, Instagram ou YouTube. Rien n’est téléchargé : le Cockpit garde l’adresse et ce que tu en dis."), fld("Le morceau utilisé", song),
    el("button", { className: "b main", type: "submit", textContent: "Ajouter" }));
  add.onsubmit = (e) => { e.preventDefault(); crDo(async () => {
    const r = await api("POST", "/cockpit/ugc", { urls: urls.value.split(/\s+/).filter(Boolean), song: song.value || null });
    const bad = r.results.filter((x) => x.error), had = r.results.filter((x) => x.existed).length;
    toast(`${plural(r.results.length - bad.length - had, "vidéo ajoutée", "vidéos ajoutées")}${had ? `, ${had} déjà là` : ""}`);
    for (const b of bad.slice(0, 3)) toast(b.url + " : " + b.error, true);
  }, "", "ugc")(); };
  const patch = (u, body, done) => crDo(() => api("PATCH", "/cockpit/ugc/" + u.id, body), done, "ugc");
  const row = (u) => {
    const pickSong = sel(songOptions(songs, "Pas mon morceau / inconnu"), u.song || ""), rights = sel(d.rights, u.rights);
    pickSong.onchange = () => patch(u, { song: pickSong.value || null }, "Morceau corrigé")();
    rights.onchange = () => patch(u, { rights: rights.value }, "Droits mis à jour")();
    const stats = crDo(async () => { const a = await ask("Chiffres de la vidéo", { text: "Relevés sur la page publique de la vidéo.", fields: [["Vues", u.views ?? "", "number"], ["J’aime", u.likes ?? "", "number"], ["Commentaires", u.comments ?? "", "number"], ["Partages", u.shares ?? "", "number"]], ok: "Enregistrer" });
      if (!a) return false; await api("PATCH", "/cockpit/ugc/" + u.id, { views: a[0], likes: a[1], comments: a[2], shares: a[3] }); }, "Chiffres notés", "ugc");
    const toContact = crDo(async () => { let name; if (!u.handle) { const a = await ask("Le créateur", { fields: [["Nom ou pseudo", ""]], ok: "Ajouter" }); if (!a?.[0]) return false; name = a[0]; }
      const r = await api("POST", `/cockpit/ugc/${u.id}/contact`, { name }); toast(r.existed ? "Déjà dans tes contacts : vidéo rattachée" : "Ajouté à ton réseau"); crForget("reseau"); }, "", "ugc");
    const del = crDo(async () => { if (!await ask("Retirer cette vidéo ?", { text: "Elle disparaît de ta liste (la vidéo elle-même n’est pas touchée).", ok: "Retirer" })) return false; await api("DELETE", "/cockpit/ugc/" + u.id); }, "Vidéo retirée", "ugc");
    return el("div", { className: "item" + (u.confidence === "inconnu" ? "" : " now") },
      el("div", { className: "item-top" }, el("a", { href: u.url, target: "_blank", rel: "noopener", textContent: (d.platforms[u.platform] || u.platform) + (u.handle ? " · @" + u.handle : "") }), crChip(u.confidenceText, CONF_CLS[u.confidence])),
      u.title ? el("span", { className: "meta", textContent: u.title }) : null,
      el("span", { className: "small", textContent: u.songTitle ? "Morceau : " + u.songTitle : u.suggestedTitle ? "Peut-être « " + u.suggestedTitle + " » : à confirmer (un nom ou un hashtag ne suffit pas)" : "Morceau inconnu : ne compte pas" }),
      el("span", { className: "meta", textContent: u.views != null ? `${fr(u.views)} vues${u.likes != null ? " · " + fr(u.likes) + " j’aime" : ""} · ${u.statsSource || "saisie"}${u.statsAt ? " le " + new Date(u.statsAt).toLocaleDateString("fr-FR") : ""}` : "Pas de chiffres notés" }),
      el("div", { className: "grid2 stack" }, fld("Morceau", pickSong), fld("Droits", rights)),
      el("div", { className: "tools" }, u.suggested && !u.song ? btn("Confirmer « " + u.suggestedTitle + " »", patch(u, { song: u.suggested }, "Morceau confirmé"), "main") : null,
        btn("Noter les chiffres", stats), u.contactId ? goLink("resultats/reseau", "Voir le créateur") : btn("Ajouter aux contacts", toContact), btn("Retirer", del, "danger")));
  };
  const ytSong = sel(songOptions(songs), songs[0]?.key);
  const yt = crDo(async () => { const r = await api("POST", "/cockpit/ugc/recherche-youtube", { song: ytSong.value }); toast(`${r.found} trouvées, ${r.added} nouvelles. ${r.note}`); }, "", "ugc");
  const refresh = crDo(async () => { const r = await api("POST", "/cockpit/ugc/actualiser"); toast(`${plural(r.updated, "vidéo YouTube actualisée", "vidéos YouTube actualisées")}. ${r.others}`); }, "", "ugc");
  const unknown = d.ugc.filter((u) => u.confidence === "inconnu"), counted = d.ugc.filter((u) => u.confidence !== "inconnu");
  crDraw("ug-root", [
    el("div", { className: "card" }, ...head("Créateurs & UGC", "les vidéos des autres avec ta musique"),
      el("div", { className: "kpis" }, el("div", { className: "kpi" }, el("span", { textContent: "Vidéos avec ton son" }), el("strong", { textContent: fr(d.totals.videos) }), el("em", { className: "muted", textContent: "confirmées ou son officiel" })),
        el("div", { className: "kpi" }, el("span", { textContent: "Créateurs" }), el("strong", { textContent: fr(d.totals.creators) }), el("em", { className: "muted", textContent: fr(d.totals.unverified) + " vidéos à vérifier" }))),
      d.bySong.length ? el("p", { className: "small", style: "margin-top:12px", textContent: d.bySong.map((s) => `${s.title} : ${plural(s.videos, "vidéo")}, ${plural(s.creators, "créateur")}`).join(" · ") }) : null,
      el("p", { className: "meta", style: "margin-top:10px", textContent: "Une vidéo ne compte que si le son officiel est reconnu ou si tu l’as confirmée. Jamais d’association sur un nom ou un hashtag seul, jamais de contact automatique." })),
    d.opportunities.length ? card("Opportunités", plural(d.opportunities.length, "piste"), el("div", { className: "rows" }, ...d.opportunities.map((o) => el("div", { className: "item small" }, el("span", { textContent: o.text }),
      o.contactId ? el("div", { className: "tools" }, el("a", { className: "b small", href: "#resultats/reseau", textContent: "Ouvrir la fiche", onclick: () => { CR.nwOpen = o.contactId; } })) : null)))) : null,
    fold("Ajouter des vidéos", add),
    unknown.length ? card("À vérifier", plural(unknown.length, "vidéo"), el("div", { className: "rows" }, ...unknown.slice(0, 40).map(row))) : null,
    counted.length ? card("Vidéos avec ton son", plural(counted.length, "vidéo"), el("div", { className: "rows" }, ...counted.slice(0, 60).map(row))) : null,
    d.creators.length ? card("Créateurs", "notés sur leur pertinence, pas sur leurs abonnés", note("Note sur 100 : usage de tes sons (50), interactions observées (20), régularité (10), relation (10), univers (10). La confiance dépend du nombre de vidéos analysées."),
      el("div", { className: "rows" }, ...d.creators.slice(0, 30).map((c) => el("div", { className: "item small" },
        el("div", { className: "item-top" }, el("b", { textContent: c.name + (c.platform ? " · " + (d.platforms[c.platform] || c.platform) : "") }), crChip(c.score + " / 100", c.score >= 50 ? "ok" : "")),
        el("span", { className: "meta", textContent: `${c.basis} · confiance ${c.confidence} · ${c.stageText}` }),
        el("span", { className: "meta", textContent: Object.entries(c.parts).map(([k, v]) => `${{ usage: "usage", engagement: "interactions", regularite: "régularité", relation: "relation", univers: "univers" }[k] || k} ${v}`).join(" · ") }))))) : null,
    card("Chercher qui utilise tes sons", "", note("Les recherches s’ouvrent sur les plateformes, avec ton compte : rien n’est aspiré. Colle ensuite les adresses trouvées ci-dessus."),
      el("div", { className: "tools" }, ...d.searches.map((s) => ext(s.url, s.label))),
      el("p", { className: "kicker", style: "margin-top:14px", textContent: "YouTube (recherche officielle)" }),
      d.youtubeLinked ? el("div", { className: "tools", style: "align-items:end" }, fld("Morceau", ytSong), btn("Chercher sur YouTube", yt, "main"), btn("Actualiser les chiffres YouTube", refresh))
        : el("p", { className: "meta", textContent: "Relie ta chaîne YouTube dans ton compte ONIRIQUE (Compte → YouTube) pour utiliser la recherche officielle." }),
      el("details", { className: "fold", style: "margin-top:12px" }, el("summary", { textContent: "Ce que les plateformes permettent vraiment" }),
        ...Object.entries(d.sources).map(([k, t]) => el("p", { className: "meta", textContent: (d.platforms[k] || k) + " : " + t })))),
  ], { d, s: songs.length }, force);
}

// ——— Réseau professionnel (Croissance → Réseau) ———
async function renderNetwork(force) {
  let d, songs, rels, c = null;
  try {
    const so = await crGet("sorties", force); songs = so.songs; rels = so.releases;
    d = await crGet("reseau", force);
    if (CR.nwOpen) c = await crGet("contacts/" + CR.nwOpen, force);
  } catch (error) { if (error.status === 404) { CR.nwOpen = null; return renderNetwork(true); } return fail("nw-root", error); }
  const active = d.contacts.filter((x) => !["refuse", "archive", "realisee"].includes(x.stage));
  const tabs = [["actifs", "En cours · " + active.length], ...Object.entries(d.stages).map(([k, label]) => [k, label.split(" · ")[0] + " · " + d.contacts.filter((x) => x.stage === k).length])].filter(([k, l]) => k === "actifs" || !l.endsWith(" · 0"));
  if (!tabs.some(([k]) => k === CR.nwStage)) CR.nwStage = "actifs";
  const shown = CR.nwStage === "actifs" ? active : d.contacts.filter((x) => x.stage === CR.nwStage);
  crDraw("nw-root", [
    d.followups.length ? el("div", { className: "card glow" }, headOf("À relancer", plural(d.followups.length, "contact")), note("Le Cockpit te le rappelle ; il n’envoie jamais de relance à ta place."),
      el("div", { className: "rows" }, ...d.followups.map((f) => el("div", { className: "item small" }, el("span", { textContent: f.text }), el("div", { className: "tools" }, btn("Ouvrir", () => { CR.nwOpen = f.id; renderNetwork(true); })))))) : null,
    c ? contactCard(c, d, songs, rels) : null,
    el("div", { className: "card" }, headOf("Ton réseau", plural(d.contacts.length, "contact")), seg(tabs, CR.nwStage, (k) => { CR.nwStage = k; renderNetwork(true); }, "wrapy"),
      el("div", { className: "rows", style: "margin-top:12px" }, ...(shown.length ? shown.map((x) => el("div", { className: "item" + (x.overdue ? " now" : "") },
        el("div", { className: "item-top" }, el("b", { textContent: x.name + (x.company ? " · " + x.company : "") }), crChip(x.stageText, x.overdue ? "acc" : ["confirmee", "realisee"].includes(x.stage) ? "ok" : "")),
        el("span", { className: "meta", textContent: [x.kindLabel, x.platform && (d.platforms[x.platform] || x.platform) + (x.handle ? " @" + x.handle : ""), x.city, x.nextDay && "prochaine action le " + short(x.nextDay)].filter(Boolean).join(" · ") }),
        el("div", { className: "tools" }, btn("Ouvrir", () => { CR.nwOpen = x.id; renderNetwork(true); })))) : [empty("Personne à cette étape.")]))),
    fold("Ajouter un contact", contactForm({}, d, songs, rels, true)),
    card("Ton univers", "pour noter les créateurs", (() => { const g = inp({ value: d.genres, maxLength: 200, placeholder: "rap, drill, cloud…" });
      return el("form", { className: "tools", style: "align-items:end", onsubmit: (e) => { e.preventDefault(); crDo(() => api("PUT", "/cockpit/reseau/genres", { genres: g.value }), "Univers enregistré", "reseau", "ugc")(); } },
        fld("Tes genres (séparés par des virgules)", g), el("button", { className: "b small", type: "submit", textContent: "Enregistrer" })); })()),
    el("p", { className: "meta", textContent: `Données personnelles : seulement ce que tu notes toi-même, visibles par toi seul. Supprimer une fiche efface aussi son historique. Une fiche refusée ou archivée sans nouvelle depuis ${d.retentionMonths} mois t’est proposée à la suppression${d.stale ? ` (${d.stale} en ce moment)` : ""}.` }),
  ], { d, c, s: songs.length, r: rels.length, st: CR.nwStage }, force);
}
function contactForm(c, d, songs, rels, isNew) {
  const f = { name: inp({ value: c.name || "", maxLength: 100, required: true }), nickname: inp({ value: c.nickname || "", maxLength: 80 }), kind: sel(d.kinds, c.kind || "createur"),
    kindLabel: inp({ value: c.kind === "autre" ? c.kindLabel || "" : "", maxLength: 60, placeholder: "Ton propre type" }), company: inp({ value: c.company || "", maxLength: 100 }),
    platform: sel([["", "—"], ...Object.entries(d.platforms)], c.platform || ""), handle: inp({ value: c.handle || "", maxLength: 80, placeholder: "@pseudo" }), profileUrl: inp({ type: "url", value: c.profileUrl || "" }),
    email: inp({ type: "email", value: c.email || "" }), city: inp({ value: c.city || "", maxLength: 80 }), country: inp({ value: c.country || "", maxLength: 60 }), genres: inp({ value: c.genres || "", maxLength: 200 }),
    audience: inp({ type: "number", min: 0, value: c.audience ?? "" }), source: inp({ value: c.source || "", maxLength: 200, placeholder: "Où tu l’as trouvé" }), stage: sel(d.stages, c.stage || "a-contacter"),
    lastContact: inp({ type: "date", value: c.lastContact || "" }), nextAction: inp({ value: c.nextAction || "", maxLength: 300 }), nextDay: inp({ type: "date", value: c.nextDay || "" }),
    releaseId: sel([["", "Aucune"], ...rels.map((r) => [r.id, r.title])], c.releaseId || ""),
    notes: el("textarea", { rows: 3, maxLength: 2000, value: c.notes || "", style: "width:100%;padding:10px 14px;border-radius:12px;font-size:16px" }) };
  const tracks = songs.map((s) => el("label", { className: "chip" }, el("input", { type: "checkbox", value: s.key, checked: (c.songs || []).includes(s.key) }), s.title));
  const form = el("form", { className: "form" },
    el("div", { className: "grid2 stack" }, fld("Nom", f.name), fld("Pseudo", f.nickname), fld("Type", f.kind), fld("Type personnalisé (si « Autre »)", f.kindLabel), fld("Média ou entreprise", f.company), fld("Étape", f.stage),
      fld("Plateforme", f.platform), fld("Pseudo sur la plateforme", f.handle), fld("Lien du profil", f.profileUrl), fld("E-mail professionnel", f.email), fld("Ville", f.city), fld("Pays", f.country),
      fld("Genres", f.genres), fld("Audience (déclarée)", f.audience), fld("Dernier contact", f.lastContact), fld("Prochaine action le", f.nextDay)),
    fld("Prochaine action", f.nextAction), fld("Source", f.source), fld("Sortie liée", f.releaseId),
    songs.length ? fld("Morceaux concernés", el("div", { className: "chips" }, ...tracks)) : null, fld("Notes", f.notes),
    el("button", { className: "b main", type: "submit", textContent: isNew ? "Ajouter le contact" : "Enregistrer" }));
  form.onsubmit = (e) => { e.preventDefault(); crDo(async () => {
    const body = { name: f.name.value, nickname: f.nickname.value, kind: f.kind.value, kindLabel: f.kind.value === "autre" ? f.kindLabel.value : "", company: f.company.value, platform: f.platform.value, handle: f.handle.value,
      profileUrl: f.profileUrl.value, email: f.email.value, city: f.city.value, country: f.country.value, genres: f.genres.value, audience: f.audience.value === "" ? null : Number(f.audience.value), source: f.source.value,
      stage: f.stage.value, lastContact: f.lastContact.value || null, nextAction: f.nextAction.value, nextDay: f.nextDay.value || null, releaseId: f.releaseId.value ? Number(f.releaseId.value) : null,
      songs: tracks.map((t) => t.firstChild).filter((x) => x.checked).map((x) => x.value), notes: f.notes.value };
    try { const r = await api(isNew ? "POST" : "PATCH", isNew ? "/cockpit/contacts" + inTz : `/cockpit/contacts/${c.id}${inTz}`, body); if (isNew) CR.nwOpen = r.id; }
    catch (error) { if (error.status === 409) { toast(error.message, true); return false; } throw error; }
  }, isNew ? "Contact ajouté" : "Fiche enregistrée", "reseau", "contacts/" + (c.id || ""), "ugc")(); };
  return form;
}
function contactCard(c, d, songs, rels) {
  const goal = sel(d.messages, c.kind === "createur" ? "collab" : c.kind === "media" || c.kind === "journaliste" ? "media" : c.kind === "producteur" ? "projet" : "soutien");
  const song = sel(songOptions(songs, "Aucun en particulier"), c.songs[0] || ""), ugc = sel([["", "Aucune"], ...c.ugc.map((u) => [u.id, u.url])], c.ugc[0]?.id || "");
  const out = el("div", {});
  const draw = (r) => { CR.draft = { id: c.id, r }; const t = el("textarea", { rows: 8, value: r.ia || r.draft, style: "width:100%;padding:10px 14px;border-radius:12px;font-size:16px" });
    out.replaceChildren(t, el("p", { className: "meta", textContent: (r.ia ? "Relu par l’IA, à vérifier. " : "") + r.note }), el("div", { className: "tools" }, btn("Copier", () => crCopy(t.value, "Message copié : envoie-le toi-même")),
      btn("Noter comme contacté", crDo(() => api("PATCH", `/cockpit/contacts/${c.id}${inTz}`, { stage: "contacte" }), "Étape : contacté", "reseau", "contacts/" + c.id)))); };
  if (CR.draft?.id === c.id) draw(CR.draft.r);
  const message = (ia) => async () => { try { toast(ia ? "L’IA relit le message (peut prendre une minute)…" : "Brouillon prêt"); draw(await api("POST", `/cockpit/contacts/${c.id}/message${inTz}`, { goal: goal.value, song: song.value || null, ugc: ugc.value ? Number(ugc.value) : null, ia })); } catch (error) { toast(error.message, true); } };
  const quick = sel(d.stages, c.stage); quick.onchange = crDo(() => api("PATCH", `/cockpit/contacts/${c.id}${inTz}`, { stage: quick.value }), "Étape changée", "reseau", "contacts/" + c.id);
  const del = crDo(async () => { if (!await ask("Supprimer " + c.name + " ?", { text: "La fiche et son historique sont effacés définitivement. Ses vidéos UGC restent, sans créateur.", ok: "Supprimer" })) return false;
    await api("DELETE", "/cockpit/contacts/" + c.id); CR.nwOpen = null; }, "Contact supprimé", "reseau", "ugc");
  const merge = (other) => crDo(async () => { if (!await ask("Fusionner les fiches ?", { text: `« ${other.name} » est fondue dans « ${c.name} » : notes, vidéos et historique sont gardés.`, ok: "Fusionner" })) return false;
    await api("POST", `/cockpit/contacts/${c.id}/fusion`, { with: other.id }); }, "Fiches fusionnées", "reseau", "contacts/" + c.id, "ugc");
  return el("div", { className: "card glow" }, ...head(c.name, c.kindLabel),
    el("div", { className: "tools", style: "align-items:end" }, fld("Étape", quick), c.profileUrl ? ext(c.profileUrl, "Profil") : null, c.email ? el("a", { className: "b small", href: "mailto:" + c.email, textContent: "E-mail" }) : null,
      btn("Fermer", () => { CR.nwOpen = null; renderNetwork(true); })),
    c.overdue ? el("p", { className: "small accent", textContent: (d.followups.find((f) => f.id === c.id) || {}).text || "À relancer." }) : null,
    c.duplicates.length ? el("div", { className: "advice rule" }, el("b", { textContent: "Doublon possible" }), ...c.duplicates.map((x) => el("div", { className: "tools" }, el("span", { textContent: x.name }), btn("Fusionner", merge(x))))) : null,
    c.release ? el("p", { className: "meta", textContent: `Sortie liée : ${c.release.title} (${short(c.release.day)})` }) : null,
    c.ugc.length ? el("p", { className: "meta", textContent: plural(c.ugc.length, "vidéo") + " avec ton son : " + c.ugc.filter((u) => u.songTitle).map((u) => u.songTitle).join(", ") }) : null,
    el("details", { className: "fold", style: "margin-top:12px", open: true }, el("summary", { textContent: "Préparer un message" }),
      note("Un brouillon personnalisé avec ce que dit la fiche, sans relation inventée. Le Cockpit n’envoie rien : tu relis et tu envoies toi-même."),
      el("div", { className: "grid2 stack" }, fld("But", goal), fld("Morceau", song), c.ugc.length ? fld("Vidéo concernée", ugc) : null),
      el("div", { className: "tools", style: "margin-top:10px" }, btn("Préparer le brouillon", message(false), "main"), btn("Faire relire par l’IA", message(true))), out),
    el("details", { className: "fold", style: "margin-top:12px" }, el("summary", { textContent: "Modifier la fiche" }), contactForm(c, d, songs, rels, false)),
    c.log.length ? el("details", { className: "fold", style: "margin-top:12px" }, el("summary", { textContent: "Historique" }), el("div", { className: "rows" }, ...c.log.map((l) => el("div", { className: "item small" },
      el("span", { className: "meta", textContent: new Date(l.at).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) }), el("span", { textContent: l.text }))))) : null,
    el("div", { className: "tools", style: "margin-top:12px" }, btn("Supprimer la fiche", del, "danger")));
}

if (state) show();

// ——— Mes sons en rotation (Aujourd'hui) ———
const PRIO_NAMES = { haute: "Priorité haute", moyenne: "Priorité moyenne", basse: "Priorité basse" };
const SYNC_TONE = { synchronise: "ok", "non-synchronise": "warn", erreur: "bad" };
async function renderRotation(force) {
  if (view !== "aujourdhui") return;
  let d; try { d = await crGet("rotation", force); } catch (error) { return fail("ro-root", error); }
  const songs = d.songs.map((s) => ({ song: s.key, priority: s.priority }));
  const save = (body, done) => crDo(() => api("PUT", "/cockpit/rotation" + inTz, body), done, "rotation", "semaine")();
  const move = (i, by) => { const l = [...songs]; [l[i], l[i + by]] = [l[i + by], l[i]]; save({ songs: l }, "Ordre enregistré"); };
  const syncSong = (key) => crDo(async () => { const r = await api("POST", "/cockpit/rotation/synchroniser" + inTz, { song: key }); toast(r.next, !r.ok); }, null, "rotation", "semaine");
  const free = d.choices.filter((s) => !songs.some((x) => x.song === s.key));
  // Sortis ou non : les sons aux paroles calées d'abord (ils tournent dès l'ajout), puis ceux qu'il reste à préparer dans le CLOUD.
  const group = (label, list) => (list.length ? el("optgroup", { label }, ...list.map((s) => el("option", { value: s.key, textContent: s.title + " · " + s.statusText }))) : null);
  const pick = el("select", { ariaLabel: "Son à ajouter" }, el("option", { value: "", textContent: free.length ? "Choisir un son de ton CLOUD" : "Aucun autre son dans ton CLOUD" }),
    ...[group("Prêts : paroles calées", free.filter((s) => s.ready)), group("À préparer dans ONIRIQUE CLOUD", free.filter((s) => !s.ready))].filter(Boolean));
  const add = () => { if (!pick.value) return toast("Choisis un son.", true); save({ songs: [...songs, { song: pick.value, track: free.find((s) => s.key === pick.value)?.track, priority: "moyenne" }], ...(d.saved ? {} : { on: true }) }, "Son ajouté à la rotation"); };
  const when = (t) => (t ? new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "jamais");
  const songCard = (s, i) => {
    const prio = sel(Object.entries(PRIO_NAMES), s.priority, { ariaLabel: "Priorité de " + s.title });
    prio.onchange = () => save({ songs: songs.map((x, k) => (k === i ? { ...x, priority: prio.value } : x)) }, "Priorité enregistrée");
    return el("div", { className: "item" + (s.ok ? " now" : "") },
      el("div", { style: "display:flex;gap:12px;align-items:center" }, s.cover ? el("img", { src: s.cover, alt: "", loading: "lazy", style: "width:56px;height:56px;border-radius:10px;object-fit:cover;flex:none" }) : el("span", { className: "chip", textContent: "n° " + s.position }),
        el("div", { style: "min-width:0;flex:1" }, el("div", { className: "item-top" }, el("b", { textContent: s.position + ". " + s.title }), crChip(s.statusText || (s.ok ? "Synchronisé" : "Non synchronisé"), SYNC_TONE[s.status] || (s.ok ? "ok" : "warn"))),
          el("span", { className: "meta", textContent: (s.released ? "Sorti le " + new Date(s.released + "T12:00").toLocaleDateString("fr-FR") + " · " : "") + `${plural(s.generated, "vidéo générée", "vidéos générées")} · ${plural(s.published, "publiée", "publiées")} · dernière génération : ${when(s.lastGeneration)}` }))),
      s.ok ? null : el("p", { className: "small", style: "color:var(" + (s.status === "erreur" ? "--bad" : "--warn,#e8b04a") + ")", textContent: "En attente : aucune vidéo n’est générée pour ce son tant qu’il n’est pas synchronisé (" + s.problems.join(" ; ") + "). Sa place n’est pas donnée à un autre son." }),
      el("div", { className: "tools" }, d.mode === "priorite" ? prio : null, i > 0 ? btn("Monter", () => move(i, -1)) : null, i < songs.length - 1 ? btn("Descendre", () => move(i, 1)) : null,
        s.ok ? null : btn(s.status === "erreur" ? "Relancer la synchronisation" : "Synchroniser le morceau", syncSong(s.key), "main"),
        s.ok ? null : el("a", { className: "b small", href: "/cloud", textContent: "Ouvrir ONIRIQUE CLOUD" }),
        goLink("musique/" + s.key, "Fiche du morceau"), btn("Retirer", () => save({ songs: songs.filter((_, k) => k !== i) }, "Son retiré"), "danger")));
  };
  const mode = sel(Object.entries(d.modes), d.mode, { ariaLabel: "Répartition" });
  mode.onchange = () => save({ mode: mode.value }, "Répartition enregistrée");
  crDraw("ro-root", [el("div", { className: "card" }, ...head("Mes sons en rotation", d.on ? plural(d.songs.length, "son") + " sur " + d.max + " · en marche" + (d.waiting ? " · " + d.waiting + " en attente" : "") : d.saved ? "en pause" : "aucun"),
    note(d.on ? "Les vidéos du jour et de la semaine ne prennent que les sons synchronisés de cette liste. Un son non synchronisé attend : rien n’est généré pour lui." : d.saved ? "En pause : les morceaux en campagne reprennent la main. Ta rotation est gardée." : "Choisis de 1 à 3 sons dans ton ONIRIQUE CLOUD, sortis ou non. Seuls les sons synchronisés avec ONIRIQUE CLOUD (son, paroles calées, phrases) donnent des vidéos ; les autres attendent leur synchronisation."),
    d.songs.length ? el("div", { className: "rows" }, ...d.songs.map(songCard)) : null,
    songs.length < d.max ? el("div", { className: "tools", style: "align-items:end;margin-top:12px" }, fld("Ajouter un son", pick), btn("Ajouter", add, "main")) : el("p", { className: "meta", style: "margin-top:10px", textContent: "3 sons au plus : retires-en un pour en mettre un autre." }),
    d.songs.length ? el("div", { className: "tools", style: "align-items:end;margin-top:12px" }, fld("Répartition", mode), btn(d.on ? "Mettre en pause" : "Relancer la rotation", () => save({ on: !d.on }, d.on ? "Rotation en pause" : "Rotation relancée"), d.on ? "" : "main"),
      d.on ? btn("Relancer les générations", crDo(() => api("POST", "/cockpit/rotation/relancer"), "L’atelier repasse dans quelques minutes", "rotation")) : null) : null,
    d.next?.length ? el("details", { className: "fold", style: "margin-top:12px" }, el("summary", { textContent: "Les prochaines vidéos" }),
      el("div", { className: "rows" }, ...d.next.map((x) => el("div", { className: "item small" }, el("b", { textContent: (x.day ? dayText(x.day) + " · " : "") + (x.title || "") }), el("span", { className: "meta", textContent: [x.format, x.text && "« " + x.text + " »"].filter(Boolean).join(" · ") }))))) : null)], d, force);
}

// ——— Les conseils d'un morceau (fiche du morceau) ———
const STATUS_RULE = { active: ["Active", "ok"], terminee: ["Terminée", ""], desactivee: ["Désactivée", "bad"], remplacee: ["Remplacée", ""] };
async function renderSongAdvice(key, force) {
  if (!$("cs-root")) return;
  let d; try { d = await crGet("morceaux/" + encodeURIComponent(key) + "/conseils", force); } catch (error) { return fail("cs-root", error); }
  if (campSong !== key) return;
  const path = "/cockpit/morceaux/" + encodeURIComponent(key);
  const again = (fn, done) => async () => { try { if (await fn() === false) return; crForget("morceaux/" + encodeURIComponent(key) + "/conseils"); if (done) toast(done); renderSongAdvice(key, true); } catch (error) { toast(error.message, true); } };
  const picked = new Set();
  const scope = sel(Object.entries(d.scopes), "3", { ariaLabel: "Durée" });
  const apply = again(async () => {
    if (!picked.size) { toast("Coche au moins un conseil.", true); return false; }
    const r = await api("POST", path + "/conseils/appliquer" + inTz, { ids: [...picked], scope: scope.value });
    toast(r.note);
  });
  const row = (x) => {
    const box = el("input", { type: "checkbox", ariaLabel: "Choisir ce conseil", disabled: !x.applicable || !!x.active, onchange: (e) => { if (e.target.checked) picked.add(x.id); else picked.delete(x.id); } });
    return el("div", { className: "item" + (x.active ? " now" : "") },
      el("div", { className: "item-top" }, el("label", { style: "display:flex;gap:10px;align-items:flex-start" }, box, el("b", { textContent: x.text })),
        crChip(x.kind === "piste" ? "À vérifier" : x.kind === "eviter" ? "À éviter" : "À privilégier", x.kind === "privilegier" ? "ok" : x.kind === "eviter" ? "bad" : "")),
      el("span", { className: "meta", textContent: "Pourquoi : " + x.reasoning }),
      el("span", { className: "meta", textContent: `${x.stats} · fiabilité ${x.level || "—"}${x.confidence != null ? " (" + x.confidence + ")" : ""}` }),
      el("span", { className: "small", textContent: "Dans CUT : " + x.paramText + (x.active ? " · appliqué" : !x.applicable ? " · ne se règle pas ici" : "") }),
      x.testable ? el("div", { className: "tools" }, btn("Suivre comme expérience", again(async () => { const r = await api("POST", path + "/conseils/experience" + inTz, { id: x.id }); toast(r.status === "acceptee" ? "Expérience lancée : une vidéo sur trois la porte" : "Expérience proposée dans le laboratoire (mode manuel)"); }))) : null);
  };
  const ruleRow = (r) => el("div", { className: "item small" },
    el("div", { className: "item-top" }, el("b", { textContent: r.paramText }), crChip(...(STATUS_RULE[r.status] || [r.status, ""]))),
    el("span", { className: "meta", textContent: `Accepté le ${new Date(r.createdAt).toLocaleDateString("fr-FR")} pour ${r.scopeText} · ${plural(r.used, "génération l’a respecté", "générations l’ont respecté")}${r.remaining != null && r.status === "active" ? " · encore " + r.remaining : ""}${r.endReason ? " · " + r.endReason : ""}` }),
    el("span", { className: "meta", textContent: "Résultat : " + r.result.text }),
    r.status === "active" ? el("div", { className: "tools" }, btn("Désactiver (retour aux réglages d’avant)", again(() => api("POST", `${path}/regles/${r.id}/desactiver`), "Conseil désactivé"), "danger")) : null);
  crDraw("cs-root", [el("div", { className: "card" }, ...head("Conseils de l’IA", "calculés sur ce morceau seul"),
    note(d.enough ? `Comparés sur les ${plural(d.videos, "vidéo vérifiée", "vidéos vérifiées")} de « ${d.title} » : jamais avec les chiffres d’un autre morceau.` : d.note + " Les conseils apparaîtront avec les vidéos mesurées."),
    d.advice.length ? el("div", { className: "rows" }, ...d.advice.map(row)) : empty("Aucun conseil pour l’instant."),
    d.advice.some((x) => x.applicable && !x.active) ? el("div", { className: "tools", style: "align-items:end;margin-top:12px" }, fld("Pour", scope), btn("Appliquer à mes prochaines vidéos", apply, "main")) : null,
    d.advice.length && !d.inCampaign ? el("p", { className: "meta", textContent: "Ce morceau n’est ni en campagne ni en rotation : les réglages acceptés attendront qu’il le soit." }) : null,
    note("Un seul conseil par réglage : un nouveau remplace l’ancien. L’atelier ne compte une génération que si la vidéo finale respecte vraiment le conseil."),
    d.rules.length ? el("details", { className: "fold", open: d.rules.some((r) => r.status === "active") }, el("summary", { textContent: "Conseils acceptés (" + d.rules.length + ")" }), el("div", { className: "rows" }, ...d.rules.map(ruleRow))) : null,
    d.log.length ? el("details", { className: "fold" }, el("summary", { textContent: "Historique des conseils proposés" }),
      ...d.log.map((l) => el("p", { className: "meta", textContent: `${new Date(l.first_at).toLocaleDateString("fr-FR")} → ${new Date(l.last_at).toLocaleDateString("fr-FR")} : ${l.text}` }))) : null)], d, force);
}

// ——— La recherche UGC guidée (Croissance → Créateurs & UGC) ———
const KIND_NAMES = { son: "Son officiel", tiktok: "TikTok", hashtag: "Hashtags", web: "Le Web" };
async function renderUgcGuide(force) {
  let songs, hist, sound = null, ranks;
  try {
    songs = await songsList();
    CR.ugSong = CR.ugSong && songs.some((s) => s.key === CR.ugSong) ? CR.ugSong : songs[0]?.key || "";
    [hist, ranks, sound] = await Promise.all([crGet("ugc/recherches", force), crGet("ugc/classements" + (CR.ugSong ? "?song=" + encodeURIComponent(CR.ugSong) : ""), force), CR.ugSong ? crGet("ugc/son/" + encodeURIComponent(CR.ugSong), force) : null]);
  } catch (error) { return fail("ug-guide", error); }
  if (!songs.length) return crDraw("ug-guide", [card("Recherche guidée", "", empty("Ta discographie est vide : branche ta page Spotify ou range un son dans ONIRIQUE CLOUD."))], {}, force);
  const search = hist.searches.find((s) => s.song === CR.ugSong);
  const forget = ["ugc/recherches", "ugc", "ugc/classements?song=" + encodeURIComponent(CR.ugSong)];
  const songPick = sel(songOptions(songs), CR.ugSong, { ariaLabel: "Morceau" });
  songPick.onchange = () => { CR.ugSong = songPick.value; renderUgcGuide(true); };
  const f = { soundUrl: inp({ value: sound.soundUrl, placeholder: "https://www.tiktok.com/music/…" }), soundName: inp({ value: sound.soundName, placeholder: "son original - " + sound.artist }), isrc: inp({ value: sound.isrc, placeholder: "FRXXX2400001" }), variants: inp({ value: sound.variants, placeholder: "autres écritures du titre, séparées par des virgules" }) };
  const saveSound = el("form", { className: "form" }, fld("Adresse du son sur TikTok", f.soundUrl, sound.help), fld("Nom du son sur TikTok", f.soundName), el("div", { className: "grid2 stack" }, fld("ISRC (facultatif)", f.isrc), fld("Variantes du titre", f.variants)),
    el("div", { className: "tools" }, el("button", { className: "b main", type: "submit", textContent: "Enregistrer" }), sound.soundUrl ? ext(sound.soundUrl, "Vérifier le son sur TikTok") : null));
  saveSound.onsubmit = (e) => { e.preventDefault(); crDo(async () => { await api("PUT", "/cockpit/ugc/son/" + encodeURIComponent(CR.ugSong), Object.fromEntries(Object.entries(f).map(([k, i]) => [k, i.value]))); }, "Son enregistré", "ugc/son/" + encodeURIComponent(CR.ugSong))(); };
  const prepare = crDo(() => api("POST", "/cockpit/ugc/recherches", { song: CR.ugSong }), "Recherches prêtes", ...forget);
  const open = (q) => { window.open(q.url, "_blank", "noopener"); api("POST", `/cockpit/ugc/recherches/${search.id}/ouverte`, { query: q.id }).then(() => { crForget("ugc/recherches"); renderUgcGuide(true); }).catch(() => {}); };
  const qRow = (q) => el("div", { className: "item small" }, el("div", { className: "item-top" }, el("b", { textContent: q.label }), crChip(search.opened[q.id] ? "Ouverte le " + new Date(search.opened[q.id]).toLocaleDateString("fr-FR") : "Recherche non ouverte", search.opened[q.id] ? "ok" : "")),
    el("span", { className: "meta", textContent: q.query }), el("div", { className: "tools" }, btn("Ouvrir", () => open(q), "main"), btn("Copier", () => crCopy(q.query, "Recherche copiée"))));
  const n = (ph) => el("input", { type: "number", min: 0, inputMode: "numeric", placeholder: ph, style: "width:100%" });
  const a = { url: inp({ placeholder: "https://www.tiktok.com/@createur/video/…" }), views: n("vues"), likes: n("j’aime"), comments: n("commentaires"), shares: n("partages"), saves: n("favoris"), day: el("input", { type: "date" }) };
  const addForm = el("form", { className: "form" }, fld("Adresse de la vidéo trouvée", a.url, "Colle l’adresse depuis la plateforme. Le Cockpit en garde l’adresse, l’aperçu officiel et tes chiffres : rien n’est téléchargé."),
    el("div", { className: "grid2 stack" }, fld("Vues", a.views), fld("J’aime", a.likes), fld("Commentaires", a.comments), fld("Partages", a.shares), fld("Favoris", a.saves), fld("Publiée le", a.day)),
    el("button", { className: "b main", type: "submit", textContent: "Ajouter cette vidéo" }));
  addForm.onsubmit = (e) => { e.preventDefault(); crDo(async () => {
    const r = await api("POST", "/cockpit/ugc", { url: a.url.value.trim(), song: CR.ugSong, searchId: search?.id, day: a.day.value || null, ...Object.fromEntries(["views", "likes", "comments", "shares", "saves"].map((k) => [k, a[k].value === "" ? null : Number(a[k].value)])) });
    const x = r.results?.[0];
    if (x?.error) throw new Error(x.error);
    if (x?.existed) return toast("Déjà dans ta liste");
    const o = await api("POST", `/cockpit/ugc/${x.id}/apercu`).catch(() => null);
    toast(o?.ok ? "Vidéo ajoutée avec son aperçu officiel" : "Vidéo ajoutée. " + (o?.why || "Aperçu indisponible."));
  }, "", ...forget)(); };
  const tab = CR.ugTab || "vues", R = ranks[tab];
  const rankRow = (r, i) => el("div", { className: "item small" }, el("div", { style: "display:flex;gap:10px;align-items:center" }, r.thumbnail ? el("img", { src: r.thumbnail, alt: "", loading: "lazy", style: "width:42px;aspect-ratio:9/16;border-radius:8px;object-fit:cover;flex:none" }) : null,
    el("div", { style: "min-width:0;flex:1" }, el("div", { className: "item-top" }, el("a", { href: r.url, target: "_blank", rel: "noopener", textContent: `${i + 1}. ${r.handle ? "@" + r.handle : r.platform}` }), tab === "inspirations" ? crChip(r.score + " / 100", "acc") : null),
      el("span", { className: "meta", textContent: [r.views != null && fr(r.views) + " vues", r.perDay != null && fr(r.perDay) + " / jour", r.engagement != null && String(r.engagement).replace(".", ",") + " % d’engagement", r.ageDays != null ? "il y a " + plural(r.ageDays, "jour") : "date inconnue"].filter(Boolean).join(" · ") }))),
    r.contactId ? null : el("div", { className: "tools" }, btn("Ajouter aux contacts", crDo(async () => { const c = await api("POST", `/cockpit/ugc/${r.id}/contact`, {}); toast(c.existed ? "Déjà dans tes contacts" : "Ajouté à ton réseau"); crForget("reseau"); }, "", ...forget))));
  const group = (title, rows) => (rows?.length ? [el("p", { className: "kicker", style: "margin-top:12px", textContent: title }), el("div", { className: "rows" }, ...rows.slice(0, 10).map(rankRow))] : []);
  const ia = crDo(async () => { const r = await api("POST", "/cockpit/ugc/inspirations/ia"); CR.ugIa = r; }, "", "x");
  const byKind = search ? Object.keys(KIND_NAMES).map((k) => [k, search.queries.filter((q) => q.kind === k)]).filter(([, l]) => l.length) : [];
  crDraw("ug-guide", [
    el("div", { className: "card" }, ...head("Recherche guidée", "sans compte développeur ni clé"), note("Le Cockpit prépare les recherches ; tu les ouvres sur les pages publiques des plateformes, avec ton compte. Il ne lit pas les résultats et ne surveille rien en arrière-plan : il ne dit jamais avoir trouvé une vidéo que tu n’as pas ajoutée."),
      el("div", { className: "tools", style: "align-items:end" }, fld("Morceau", songPick), btn(search ? "Mettre à jour les recherches" : "Préparer les recherches", prepare, search ? "" : "main")),
      el("details", { className: "fold", style: "margin-top:12px", open: !sound.soundUrl }, el("summary", { textContent: sound.soundUrl ? "Son TikTok : enregistré" : "Son TikTok : à renseigner (recommandé)" }), saveSound),
      ...byKind.flatMap(([k, l]) => [el("p", { className: "kicker", style: "margin-top:14px", textContent: KIND_NAMES[k] }), el("div", { className: "rows" }, ...l.map(qRow))]),
      search ? el("p", { className: "meta", style: "margin-top:10px", textContent: `Recherche préparée le ${new Date(search.createdAt).toLocaleDateString("fr-FR")} · ${plural(Object.keys(search.opened).length, "ouverte", "ouvertes")} · ${plural(search.added, "vidéo ajoutée", "vidéos ajoutées")}` }) : null),
    search ? fold("Coller une vidéo trouvée", addForm) : null,
    el("div", { className: "card" }, ...head("Classements", `${plural(R.n ?? R.list?.length ?? 0, "vidéo chiffrée", "vidéos chiffrées")} · fiabilité ${R.reliability}`),
      seg([["vues", "Plus vues"], ["engagement", "Plus engageantes"], ["inspirations", "Meilleures inspirations"]], tab, (k) => { CR.ugTab = k; renderUgcGuide(true); }, "wrapy"),
      note(R.note + (ranks.missing ? ` ${plural(ranks.missing, "vidéo n’a", "vidéos n’ont")} pas encore de chiffres : statistiques inconnues.` : "")),
      ...(tab === "inspirations" ? (R.list.length ? [el("div", { className: "rows" }, ...R.list.map(rankRow))] : [empty("Aucun résultat : note les chiffres des vidéos trouvées.")])
        : [...group("Récentes (30 jours)", R.recentes), ...group("Plus anciennes", R.anciennes), ...group("Sans date", R.sansDate)]),
      tab !== "inspirations" && !R.n ? empty("Aucun résultat : ajoute des vidéos et leurs chiffres.") : null,
      tab === "inspirations" ? el("div", { className: "tools", style: "margin-top:12px" }, btn("Demander à l’IA ce qui mérite d’être repris", ia)) : null,
      tab === "inspirations" && CR.ugIa ? el("div", { className: "rows", style: "margin-top:10px" }, ...CR.ugIa.picks.map((p) => el("p", { className: "small", textContent: "• " + p.why })), note(CR.ugIa.note)) : null),
    hist.searches.length ? fold("Historique des recherches", ...hist.searches.map((s) => el("p", { className: "meta", textContent: `${s.title} · préparée le ${new Date(s.createdAt).toLocaleDateString("fr-FR")} · dernière activité le ${new Date(s.lastAt).toLocaleDateString("fr-FR")} · ${plural(Object.keys(s.opened).length, "recherche ouverte", "recherches ouvertes")} · ${plural(s.added, "vidéo ajoutée", "vidéos ajoutées")}` })), note(hist.note)) : null,
  ], { hist, ranks, sound, tab, ia: CR.ugIa, song: CR.ugSong }, force);
}

// ——— Visual Finder (Contenus) ———
const RIGHTS_CLS = { licence: "ok", "domaine-public": "ok", cc: "ok", autorisation: "ok", soumis: "bad", inconnus: "", indisponible: "bad" };
const MONTAGES = ["Réplique → drop", "Univers visuel en série", "Clip + paroles", "Ambiance de fond", "Transition", "Autre"];
async function renderVisual(force) {
  if (!(view === "contenus" && sub.contenus === "visuels")) return;
  let d, songs; try { [d, songs] = await Promise.all([crGet("visuels", force), songsList()]); } catch (error) { return fail("vf-root", error); }
  CR.vfFilters ||= new Set(); CR.vfLangs ||= new Set(); CR.vfPick ||= new Set(); CR.vfSource ||= "youtube"; CR.vfOpened ||= new Set();
  const query = el("input", { type: "search", value: CR.vfQuery || "", placeholder: "Quel visuel recherches-tu ? Un film, une scène, une ambiance...", ariaLabel: "Quel visuel recherches-tu ?", style: "width:100%;font-size:18px;padding:16px 18px;border-radius:14px" });
  const toggles = (map, set) => el("div", { className: "chips", style: "margin-top:10px" }, ...Object.entries(map).map(([k, label]) => el("button", { type: "button", className: "chip" + (set.has(k) ? " acc" : ""), textContent: label, ariaPressed: String(set.has(k)),
    onclick: () => { if (set.has(k)) set.delete(k); else set.add(k); CR.vfQuery = query.value; renderVisual(true); } })));
  const iaBox = el("input", { type: "checkbox", checked: !!CR.vfIa, onchange: (e) => { CR.vfIa = e.target.checked; } });
  const run = async (event) => {
    event?.preventDefault();
    CR.vfQuery = query.value; CR.vfOpened = new Set();
    try { toast(CR.vfIa ? "Recherches prêtes ; l’IA du serveur réfléchit (jusqu’à quelques minutes)…" : "Recherches prêtes");
      CR.vfPlan = await api("POST", "/cockpit/visuels/recherche", { query: query.value, filters: [...CR.vfFilters], langs: [...CR.vfLangs], ia: !!CR.vfIa }); crForget("visuels"); renderVisual(true); }
    catch (error) { toast(error.message, true); }
  };
  const form = el("form", {}, query, toggles(d.filters, CR.vfFilters), toggles(d.langs, CR.vfLangs),
    el("div", { className: "tools", style: "margin-top:12px;align-items:center" }, el("button", { className: "b main", type: "submit", textContent: "Préparer la recherche" }), el("label", { className: "small", style: "display:flex;gap:8px;align-items:center" }, iaBox, "Demander aussi à l’IA du serveur (plus lent)")));
  form.onsubmit = run;
  const P = CR.vfPlan, source = d.sources.find((s) => s.key === CR.vfSource) || d.sources[0];
  const qRow = (x) => {
    const link = x.links.find((l) => l.source === source.key) || x.links[0], k = link.url;
    return el("div", { className: "item small" }, el("div", { className: "item-top" }, el("b", { textContent: x.q }), x.lang ? crChip(d.langs[x.lang] || x.lang) : null, crChip(CR.vfOpened.has(k) ? "Ouverte" : "Pas encore ouverte", CR.vfOpened.has(k) ? "ok" : "")),
      x.label ? el("span", { className: "meta", textContent: x.label + (x.lang === "vf" || x.lang === "vostfr" ? " · la langue n’est pas garantie : vérifie en regardant" : "") }) : null,
      el("div", { className: "tools" }, el("a", { className: "b small main", href: link.url, target: "_blank", rel: "noopener", textContent: "Ouvrir sur " + (d.sources.find((s) => s.key === link.source)?.name || link.source), onclick: () => { CR.vfOpened.add(k); setTimeout(() => renderVisual(true), 300); } }), btn("Copier", () => crCopy(x.q, "Recherche copiée"))));
  };
  const section = (title, list, hint) => (list?.length ? [el("p", { className: "kicker", style: "margin-top:14px", textContent: title }), hint ? note(hint) : null, el("div", { className: "rows" }, ...list.map(qRow))] : []);
  const sourcePick = sel(P ? P.sources.map((s) => [s.key, s.name]) : [], source.key, { ariaLabel: "Source" });
  sourcePick.onchange = () => { CR.vfSource = sourcePick.value; renderVisual(true); };
  const results = P ? el("div", { className: "card" }, ...head("Recherches prêtes", `« ${P.query} »`), note(P.state),
    el("div", { className: "tools", style: "align-items:end" }, fld("Ouvrir dans", sourcePick)), el("p", { className: "meta", textContent: (P.sources.find((s) => s.key === CR.vfSource) || P.sources[0]).rights }),
    ...section("En français", P.fr), ...section("En anglais", P.en), ...section("Autres interprétations", P.interpretations, "Ta demande peut vouloir dire plusieurs choses : une recherche par piste."),
    ...section("Par plans (description)", P.shots), ...section("Alternatives utilisables légalement", P.legal, "Banques sous licence, domaine public, Creative Commons : la licence reste à lire sur chaque page."),
    ...(P.ia ? [note(P.ia.note), ...section("IA : en français", P.ia.fr), ...section("IA : en anglais", P.ia.en), ...section("IA : interprétations", P.ia.interpretations)] : []),
    el("details", { className: "fold", style: "margin-top:12px" }, el("summary", { textContent: "Les droits de chaque source" }), ...P.sources.map((s) => el("p", { className: "meta", textContent: s.name + " : " + s.rights })))) : null;
  // Ajouter une référence
  const r = { url: inp({ placeholder: "https://…" }), title: inp({ placeholder: "Titre, scène, plan" }), kind: sel(d.kinds, "scene"), lang: sel(d.langs, "inconnue"), langChecked: el("input", { type: "checkbox" }),
    collection: sel([["", "Sans collection"], ...d.collections.map((c) => [c.id, c.name])], CR.vfCol || ""), tags: inp({ placeholder: "pluie, plan de dos, néons" }), moods: inp({ placeholder: "solitude, nostalgie" }),
    montage: sel(MONTAGES.map((m) => [m, m]), MONTAGES[0]), notes: el("textarea", { rows: 2, placeholder: "Ce qui t’intéresse dans ce plan", style: "width:100%;padding:10px 14px;border-radius:12px" }), song: sel(songOptions(songs, "Aucun morceau"), "") };
  const addRef = el("form", { className: "form" }, fld("Adresse (vidéo, image ou page)", r.url), fld("Titre", r.title), el("div", { className: "grid2 stack" }, fld("Type", r.kind), fld("Langue", r.lang), fld("Collection", r.collection), fld("Morceau associé", r.song), fld("Type de montage", r.montage)),
    el("label", { className: "small", style: "display:flex;gap:8px;align-items:center" }, r.langChecked, "J’ai vérifié la langue en regardant"), fld("Tags", r.tags), fld("Ambiances", r.moods), fld("Notes", r.notes),
    el("button", { className: "b main", type: "submit", textContent: "Ajouter à mes références" }));
  addRef.onsubmit = (e) => { e.preventDefault(); crDo(async () => {
    const x = await api("POST", "/cockpit/visuels/refs", { url: r.url.value.trim(), title: r.title.value, kind: r.kind.value, lang: r.lang.value, langChecked: r.langChecked.checked, collectionId: r.collection.value || null, tags: r.tags.value, moods: r.moods.value, montage: r.montage.value, notes: r.notes.value, songs: r.song.value ? [r.song.value] : [] });
    const o = await api("POST", `/cockpit/visuels/refs/${x.id}/apercu`).catch(() => null);
    toast(o?.ok ? "Référence ajoutée avec son aperçu" : "Référence ajoutée" + (o?.why ? " · " + o.why : ""));
  }, "", "visuels")(); };
  // La bibliothèque
  const col = CR.vfCol ? Number(CR.vfCol) : null, refs = d.refs.filter((x) => !col || x.collectionId === col);
  const newCol = crDo(async () => { const a = await ask("Nouvelle collection", { fields: [["Nom", ""]], ok: "Créer" }); if (!a?.[0]) return false; const c = await api("POST", "/cockpit/visuels/collections", { name: a[0] }); CR.vfCol = String(c.id); }, "Collection créée", "visuels");
  const sendToCut = (x) => crDo(async () => {
    const go = await api("POST", `/cockpit/visuels/refs/${x.id}/cut`);
    if (!await ask("Envoyer ton fichier vers CUT", { text: go.note + " Il ira dans le dossier « Références ONIRIQUE » de ta banque de fonds.", ok: "Choisir le fichier" })) return false;
    const file = await new Promise((resolve) => { const i = el("input", { type: "file", accept: "video/*,image/*" }); i.onchange = () => resolve(i.files[0] || null); i.click(); });
    if (!file) return false;
    toast("Envoi vers CUT…");
    const resp = await fetch(`/api/cut/backgrounds?name=${encodeURIComponent(go.name)}&folder=${go.folderId}`, { method: "POST", body: file, headers: { Authorization: "Bearer " + token, "Content-Type": file.type || "application/octet-stream" } });
    const bg = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(bg.error || "Envoi refusé (" + resp.status + ")");
    await api("PATCH", "/cockpit/visuels/refs/" + x.id, { bgId: bg.id });
  }, "Fichier dans ta banque CUT, relié à la référence", "visuels");
  const isTiktok = (url) => /^https?:\/\/([a-z]+\.)?tiktok\.com\//i.test(url);
  const toBank = (id) => crDo(async () => { toast("Téléchargement de la vidéo vers ta banque CUT…"); await api("POST", `/cockpit/visuels/refs/${id}/banque`); }, "Vidéo dans ta banque CUT (dossier « Références ONIRIQUE »)", "visuels");
  const tkUrl = inp({ type: "url", placeholder: "https://www.tiktok.com/@…/video/…", ariaLabel: "Lien de la vidéo TikTok" });
  const quickTk = el("form", { className: "tools", style: "margin-top:12px;align-items:end" }, fld("Une vidéo TikTok droit dans ta banque CUT", tkUrl), el("button", { className: "b main", type: "submit", textContent: "Mettre dans ma banque CUT" }));
  quickTk.onsubmit = async (e) => { e.preventDefault();
    try { const x = await api("POST", "/cockpit/visuels/refs", { url: tkUrl.value.trim(), kind: "video", collectionId: CR.vfCol || null }); crForget("visuels"); await toBank(x.id)(); }
    catch (error) { toast(error.message, true); } };
  const refCard = (x) => {
    const rights = sel(d.rights, x.rights), proof = inp({ value: x.rightsUrl, placeholder: "Lien de la licence ou de l’autorisation" }), attribution = inp({ value: x.attribution, placeholder: "Auteur, licence (si demandé)" });
    const yes = (v) => el("input", { type: "checkbox", checked: v === 1 }), commercial = yes(x.commercial), modify = yes(x.modify), pick = el("input", { type: "checkbox", checked: CR.vfPick.has(x.id), onchange: (e) => { if (e.target.checked) CR.vfPick.add(x.id); else CR.vfPick.delete(x.id); } });
    const saveRights = crDo(() => api("PATCH", "/cockpit/visuels/refs/" + x.id, { rights: rights.value, rightsUrl: proof.value.trim(), attribution: attribution.value, commercial: commercial.checked, modify: modify.checked }), "Droits enregistrés", "visuels");
    return el("div", { className: "item" + (x.usable ? " now" : "") },
      x.thumbnail ? el("img", { src: x.thumbnail, alt: "", loading: "lazy", style: "width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:10px" }) : el("div", { className: "muted small", style: "aspect-ratio:16/9;display:grid;place-items:center;border-radius:10px;background:rgba(255,255,255,.04)", textContent: x.source || "Sans aperçu" }),
      el("div", { className: "item-top" }, el("label", { style: "display:flex;gap:8px;align-items:flex-start;min-width:0" }, pick, el("b", { textContent: x.title || x.url })), crChip(x.rightsText, RIGHTS_CLS[x.rights])),
      el("span", { className: "meta", textContent: [x.source, x.langText + (x.lang !== "inconnue" && !x.langChecked ? " (non vérifiée)" : ""), x.duration != null && Math.floor(x.duration / 60) + " min " + String(x.duration % 60).padStart(2, "0"), x.orientation, x.montage].filter(Boolean).join(" · ") }),
      x.tags.length || x.moods.length ? el("span", { className: "meta", textContent: [...x.tags, ...x.moods].map((t) => "#" + t).join(" ") }) : null,
      x.songs.length ? el("span", { className: "small", textContent: "Morceaux : " + x.songs.map((k) => songs.find((s) => s.key === k)?.title || k).join(", ") }) : null,
      el("span", { className: "small", style: x.usable ? "color:var(--ok)" : "", textContent: x.usable ? (x.bgId ? "Fichier autorisé dans ta banque CUT : l’atelier peut le monter." : "Droits confirmés : tu peux envoyer ton fichier vers CUT.") : x.bgId ? "Dans ta banque CUT : l’atelier la monte. Droits non vérifiés : avant de publier, assure-toi d’avoir le droit d’utiliser cette vidéo." : "Inspiration seulement. " + x.usableWhy }),
      el("details", { className: "fold" }, el("summary", { textContent: "Droits" }), el("div", { className: "form" }, fld("Statut", rights), fld("Preuve", proof), fld("Attribution", attribution),
        el("label", { className: "small", style: "display:flex;gap:8px" }, commercial, "Usage commercial permis (vidéo de promotion)"), el("label", { className: "small", style: "display:flex;gap:8px" }, modify, "Modification permise (montage, recadrage)"),
        note("Vu en ligne ne veut pas dire réutilisable. Ne note « vérifié » que si tu as lu la licence ou obtenu l’autorisation."), btn("Enregistrer les droits", saveRights, "main"))),
      el("div", { className: "tools" }, ext(x.url, "Ouvrir"), !x.bgId && isTiktok(x.url) ? btn("Mettre dans ma banque CUT", toBank(x.id), "main") : x.usable && !x.bgId ? btn("Envoyer mon fichier vers CUT", sendToCut(x), "main") : null, x.bgId ? el("a", { className: "b small", href: "cut", textContent: "Ouvrir dans CUT" }) : null,
        btn("Retirer", crDo(async () => { if (!await ask("Retirer cette référence ?", { text: "Le fichier éventuel reste dans ta banque CUT.", ok: "Retirer" })) return false; CR.vfPick.delete(x.id); await api("DELETE", "/cockpit/visuels/refs/" + x.id); }, "Référence retirée", "visuels"), "danger")));
  };
  const conceptSong = sel(songOptions(songs), songs[0]?.key || "", { ariaLabel: "Morceau" });
  const concepts = crDo(async () => { if (!CR.vfPick.size) { toast("Coche des références dans ta bibliothèque.", true); return false; } toast("L’IA prépare des idées…"); CR.vfConcepts = await api("POST", "/cockpit/visuels/concepts", { song: conceptSong.value, refs: [...CR.vfPick] }); }, "", "x");
  const C = CR.vfConcepts;
  crDraw("vf-root", [
    el("div", { className: "card glow" }, ...head("Visual Finder", "films, scènes, ambiances, low poly"), form,
      note("Le Cockpit prépare des recherches en français et en anglais et les ouvre sur les sites publics. Il ne lit pas les pages de résultats : aucun résultat n’est inventé."), quickTk),
    results,
    fold("Ajouter une référence", addRef),
    el("div", { className: "card" }, ...head("Mes références visuelles", plural(d.refs.length, "référence")),
      el("div", { className: "chips" }, ...[["", "Toutes"], ...d.collections.map((c) => [String(c.id), `${c.name} (${c.n})`])].map(([k, label]) => el("button", { type: "button", className: "chip" + ((CR.vfCol || "") === k ? " acc" : ""), textContent: label, onclick: () => { CR.vfCol = k; renderVisual(true); } })),
        el("button", { type: "button", className: "chip", textContent: "+ Collection", onclick: newCol })),
      refs.length ? el("div", { style: "display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,240px),1fr));gap:12px;margin-top:12px" }, ...refs.map(refCard)) : empty(d.refs.length ? "Rien dans cette collection." : "Aucune référence : colle l’adresse d’un plan qui t’inspire."),
      note(d.rules)),
    el("div", { className: "card" }, ...head("Idées de montage", "à partir des références cochées"),
      el("div", { className: "tools", style: "align-items:end" }, fld("Morceau", conceptSong), btn(`Proposer des idées (${CR.vfPick.size} cochée${CR.vfPick.size > 1 ? "s" : ""})`, concepts, "main")),
      C ? el("div", { className: "rows", style: "margin-top:12px" }, ...C.concepts.map((c) => el("div", { className: "item" }, el("b", { textContent: c.title }), el("span", { textContent: c.idea }), c.shots ? el("span", { className: "meta", textContent: c.shots }) : null, c.onScreen ? el("span", { className: "meta", textContent: "À l’écran : " + c.onScreen }) : null)),
        note(`${C.source === "ia" ? "Idées de l’IA du serveur." : "L’IA du serveur n’a pas répondu : idée tirée de tes références par des règles."} ${C.note} Montables : ${C.usable.length} · inspirations seules : ${C.inspiration.length}.`)) : null),
  ], { d, plan: P, f: [...CR.vfFilters, ...CR.vfLangs], col: CR.vfCol, src: CR.vfSource, op: [...CR.vfOpened], c: C, s: songs.length }, force);
}

// ——— « Monter ma semaine » et la page « Ma semaine » ———
const STEP_DONE = { "a-faire": ["À faire", ""], fait: ["Terminé", "ok"], ignore: ["Ignoré", "rule"] };
const PENDING = { "en-cours": ["En cours de montage", "acc"], "en-file": ["Dans la file", ""], "a-lancer": ["À lancer", ""], bloque: ["Impossible pour l’instant", "bad"] };
const STRAT = { reproduire: "On garde", eviter: "On laisse", tester: "À vérifier", usure: "Usure", formats: "Formats", morceaux: "Morceaux", opportunite: "Opportunité" };
let weekTimer = 0;
/** Le gros bouton : le programme est créé ou actualisé, l'atelier prépare jusqu'au 7e jour ; on arrive sur la page qui suit l'avancement réel. */
async function mountMyWeek() {
  try { CR.cache.semaine = { at: Date.now(), data: await api("POST", "/cockpit/semaine/monter" + inTz) }; go("masemaine"); }
  catch (error) { toast(error.message, true); }
}
function weekVideo(v, d) {
  const tool = (label, fn, cls) => btn(label, crDo(fn, null, "semaine"), cls);
  const posted = !!v.postedAt, validated = !!v.validated;
  return el("div", { className: "wk-video" + (validated ? " valid" : "") + (posted ? " posted" : "") },
    el("video", { src: v.url, poster: v.poster, controls: true, preload: "none", playsInline: true }),
    el("div", { className: "wk-body" },
      el("div", { className: "item-top" }, el("b", { textContent: v.songTitle || v.campaign?.songTitle || v.name }),
        crChip(posted ? "Publiée" : validated ? "Validée" : "À valider", posted ? "ok" : validated ? "acc" : "")),
      el("p", { className: "meta", textContent: [d.weekday, v.at ? hm(v.at) : "", v.format, v.handle && "@" + v.handle.replace(/^@/, ""), v.experiment ? "expérience" : ""].filter(Boolean).join(" · ") }),
      v.text ? el("p", { className: "small", textContent: "Accroche : « " + v.text + " »" }) : null,
      v.caption ? el("p", { className: "meta wk-caption", textContent: v.caption }) : null,
      v.why || v.campaign?.why ? el("p", { className: "meta", textContent: "Pourquoi : " + (v.why || v.campaign.why) }) : null,
      el("div", { className: "tools" },
        posted ? null : tool(validated ? "Retirer la validation" : "Valider pour publication", () => api("POST", `/cockpit/semaine/videos/${v.id}/valider${inTz}`, { on: !validated }), validated ? "" : "main"),
        posted ? null : tool("Marquer comme publiée", async () => { if (!(await ask("Elle est vraiment en ligne sur TikTok ?", { text: "Les points ne comptent qu’une fois la publication confirmée.", ok: "Oui, publiée" }))) return false; await api("POST", `/cockpit/pilot/${v.id}/posted`); }),
        el("a", { className: "b small", href: "cut#reediter/" + v.id, textContent: "Modifier" }),
        v.made && !posted && !validated ? tool("Régénérer", async () => { if (!(await ask("Régénérer cette vidéo ?", { text: "Elle part du cloud ; l’atelier en monte une autre pour ce jour, avec une autre phrase.", ok: "Régénérer" }))) return false; await api("POST", `/cockpit/pilot/${v.id}/replace`); }) : null,
        el("a", { className: "b small", href: "mes-videos", textContent: "Remplacer" }),
        el("a", { className: "b small", href: "cut#reediter/" + v.id, textContent: "Ouvrir dans CUT" }),
        el("a", { className: "b small", href: v.downloadUrl, download: nameOfFile(v), textContent: "Télécharger" }))));
}
async function renderWeek(force) {
  if (view !== "masemaine") return;
  clearTimeout(weekTimer);
  let d; try { d = await crGet("semaine", force); } catch (error) { return fail("ms-root", error); }
  const c = d.counts, working = c.preparing > 0 && (d.mounting || d.program);
  if (working) weekTimer = setTimeout(() => { if (view === "masemaine") { crForget("semaine"); renderWeek(false); } }, 20_000); // l'avancement suit l'atelier, sans rien inventer
  const relaunch = btn(d.program ? "Générer les vidéos manquantes" : "Monter ma semaine", mountMyWeek, "main");
  const hero = el("div", { className: "card glow wk-hero" },
    el("p", { className: "kicker", textContent: `Du ${dayText(d.today)} au ${dayText(d.end)}` + (d.program ? ` · version ${d.program.version}` : "") }),
    el("h2", { className: "wk-title", textContent: d.program ? "Voici ton programme pour cette semaine" : "Ta semaine n’est pas encore montée" }),
    el("div", { className: "wk-stats" }, ...[[c.toPublish, "TikTok à publier"], [c.generated, "générées"], [c.preparing, "en préparation"], [c.songs, "morceaux"], [d.actions.filter((a) => a.status === "a-faire").length, "actions"]].map(([n, t]) => el("div", {}, el("b", { textContent: n }), el("span", { textContent: t })))),
    el("div", { className: "wk-bar", role: "progressbar", ariaValueNow: c.progress, ariaValueMin: 0, ariaValueMax: 100 }, el("i", { style: `width:${c.progress}%` })),
    el("p", { className: "meta", textContent: `${c.progress} % prêt` + (c.blocked ? ` · ${plural(c.blocked, "vidéo impossible", "vidéos impossibles")} pour l’instant` : "") + (d.queue ? " · " + d.queue : "") }),
    el("p", { className: "small wk-summary", textContent: d.summary }),
    d.program?.aiSummary ? el("p", { className: "small wk-ai" }, crChip("IA", "ia"), " " + d.program.aiSummary) : null,
    d.lastError ? el("p", { className: "small", style: "color:var(--danger)", textContent: "Dernier échec de l’atelier : " + d.lastError + " L’atelier réessaie seul ; « Générer les vidéos manquantes » le relance tout de suite." }) : null,
    el("div", { className: "tools" }, relaunch, btn("Tout revoir", redoWeek(d)), goLink("contenus/calendrier", "Modifier mon planning"),
      btn("Télécharger les vidéos", downloadWeek(d)), goLink("aujourdhui", "Retour à Cockpit")));
  const steps = card("Préparation", working ? "en cours" : d.program ? "terminée" : "", el("ol", { className: "wk-steps" }, ...d.steps.map((s) => el("li", { className: s.done ? "done" : working && s.key === "generation" ? "now" : "" }, el("b", { textContent: s.label }), el("span", { className: "meta", textContent: s.detail })))));
  const songs = card("Les morceaux de la semaine", d.rotation ? "ta rotation" : "tes campagnes",
    d.songs.length ? el("div", { className: "rows" }, ...d.songs.map((s) => el("div", { className: "item" + (s.eligible ? " now" : "") },
      el("div", { style: "display:flex;gap:12px;align-items:center" }, s.cover ? el("img", { src: s.cover, alt: "", loading: "lazy", style: "width:56px;height:56px;border-radius:10px;object-fit:cover;flex:none" }) : null,
        el("div", { style: "min-width:0;flex:1" }, el("div", { className: "item-top" }, el("b", { textContent: s.title }), crChip(s.statusText, SYNC_TONE[s.status] || "")),
          el("span", { className: "meta", textContent: s.eligible ? `Priorité ${s.priority} · ${plural(s.planned, "vidéo prévue", "vidéos prévues")} · ${s.generated} prête${s.generated > 1 ? "s" : ""}` : "En attente : aucune vidéo tant qu’il n’est pas synchronisé" }))),
      s.summary ? el("p", { className: "meta", textContent: s.summary }) : null,
      s.advice?.length ? el("p", { className: "meta", textContent: "Conseils appliqués : " + s.advice.join(" · ") }) : null,
      s.eligible ? null : el("div", { className: "tools" }, btn("Synchroniser le morceau", crDo(async () => { const r = await api("POST", "/cockpit/rotation/synchroniser" + inTz, { song: s.key }); toast(r.next, !r.ok); }, null, "semaine", "rotation"), "main"), el("a", { className: "b small", href: "/cloud", textContent: "Ouvrir ONIRIQUE CLOUD" }))))) : empty("Aucun morceau : choisis de 1 à 3 sons dans « Mes sons en rotation »."),
    d.songs.length ? null : goLink("aujourdhui", "Choisir mes sons"));
  const days = card("Le planning", plural(c.toPublish, "TikTok", "TikTok"), ...d.days.map((x) => el("div", { className: "dayblock" }, el("h3", { textContent: dayText(x.day) }),
    x.items.length || x.pending.length ? el("div", { className: "wk-grid" }, ...x.items.map((v) => weekVideo(v, x)),
      ...x.pending.map((p) => el("div", { className: "wk-video wk-pending " + p.state }, el("div", { className: "wk-ph" }, el("span", { className: "wk-spin", ariaHidden: "true" })),
        el("div", { className: "wk-body" }, el("div", { className: "item-top" }, el("b", { textContent: p.song || p.format }), crChip(...PENDING[p.state])),
          el("p", { className: "meta", textContent: [p.format, p.text && "« " + p.text + " »"].filter(Boolean).join(" · ") }), p.why ? el("p", { className: "meta", style: "color:var(--danger)", textContent: "Pourquoi : " + p.why }) : null)))) : el("p", { className: "meta", textContent: "Rien de prévu ce jour-là." }))));
  const setStatus = (a, status) => crDo(() => api("POST", `/cockpit/semaine/actions/${encodeURIComponent(a.key)}${inTz}`, { status }), null, "semaine");
  const actions = card("Ce que tu dois faire cette semaine", plural(d.actions.filter((a) => a.status === "a-faire").length, "action"),
    d.actions.length ? el("div", { className: "rows" }, ...d.actions.map((a) => el("div", { className: "item" + (a.status !== "a-faire" ? " faded" : "") },
      el("div", { className: "item-top" }, el("b", { textContent: a.text }), crChip(...STEP_DONE[a.status])),
      el("p", { className: "meta", textContent: `${a.weekday} · priorité ${a.priority} · ${a.why}` }),
      el("div", { className: "tools" }, a.go ? goLink(a.go, "Y aller") : a.url ? (a.url.startsWith("/") ? el("a", { className: "b small", href: a.url, textContent: "Ouvrir" }) : ext(a.url, "Ouvrir")) : null,
        d.program && a.status !== "fait" ? btn("Terminé", setStatus(a, "fait"), "main") : null, d.program && a.status === "a-faire" ? btn("Ignorer", setStatus(a, "ignore")) : null,
        d.program && a.status !== "a-faire" ? btn("Remettre à faire", setStatus(a, "a-faire")) : null)))) : empty("Rien d’autre cette semaine : les vidéos suffisent."));
  const strategy = card("La stratégie de l’IA cette semaine", "tirée de tes chiffres", d.strategy.length ? el("div", { className: "rows" }, ...d.strategy.map((s) => el("div", { className: "item small" },
    el("div", { className: "item-top" }, el("b", { textContent: s.text }), crChip(STRAT[s.kind] || s.kind, s.kind === "reproduire" ? "ok" : s.kind === "eviter" ? "bad" : "")), el("span", { className: "meta", textContent: s.basis })))) : empty("Pas encore assez de vidéos mesurées pour une stratégie chiffrée : la semaine alterne les formats pour apprendre."));
  const exps = d.experiments.length ? card("Expériences en cours", plural(d.experiments.length, "expérience"), el("div", { className: "rows" }, ...d.experiments.map((e) => el("div", { className: "item small" },
    el("b", { textContent: e.song + " · " + e.param }), el("p", { className: "meta", textContent: "Hypothèse : " + e.hypothesis }), el("p", { className: "meta", textContent: `${plural(e.videos.length, "vidéo")} cette semaine · mesuré avec : ${e.indicators}` }))))) : null;
  const history = d.program?.history?.length ? fold("Historique du programme", el("ul", { className: "rows" }, ...d.program.history.map((h) => el("li", { className: "meta", textContent: `Version ${h.version} · ${new Date(h.at).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} · ${h.reason}` })))) : null;
  if (!force && [...($("ms-root")?.querySelectorAll("video") || [])].some((v) => !v.paused)) return; // pas de coupure en pleine lecture
  crDraw("ms-root", [hero, steps, songs, days, actions, strategy, exps, history], d, force);
  renderConsignes(force);
  renderBilan(force);
}
// Les consignes à l'IA, par compte : l'accroche citée entre guillemets est prise tout de suite, l'IA du VPS dit ce qu'elle a compris ensuite.
const AI_STATE = { attente: ["L’IA la relit…", ""], fait: ["Comprise", "ok"], echec: ["IA indisponible", "bad"] };
async function renderConsignes(force) {
  if (view !== "masemaine") return;
  let d; try { d = await crGet("consignes", force); } catch (error) { return fail("ms-consignes", error); }
  const who = (a) => (a ? "@" + a : "Compte principal" + (auto?.settings?.tiktokHandle ? " (@" + String(auto.settings.tiktokHandle).replace(/^@/, "") + ")" : ""));
  const account = sel(d.accounts.map((a) => [a, who(a)]), CR.consAccount || "", { ariaLabel: "Compte" });
  const text = el("textarea", { rows: 4, value: CR.consDraft || "", placeholder: "Ex. : l’accroche « je suis parti sans rien dire » sur ce son marche très bien sur TikTok, utilise-la un maximum : elle pose une question qu’on veut voir résolue. Garde aussi les paroles en haut." });
  text.oninput = () => { CR.consDraft = text.value; };
  account.onchange = () => { CR.consAccount = account.value; renderConsignes(true); };
  // Les vidéos à monter : un dossier de la banque de fonds CUT (l'atelier ne prend plus que celles-là pour ce compte).
  const folders = d.folders || [], folder = sel([["", "Au choix de l’atelier"], ...folders.map((f) => [f, "Dossier « " + f + " »"])], CR.consFolder || "", { ariaLabel: "Vidéos à monter" });
  folder.onchange = () => { CR.consFolder = folder.value; };
  const send = crDo(async () => {
    const t = text.value.trim() || (folder.value ? `Monte mes vidéos avec les clips de mon dossier CUT « ${folder.value} ».` : "");
    const r = await api("POST", "/cockpit/consignes" + inTz, { account: account.value, text: t, folder: folder.value }); CR.consDraft = ""; CR.consFolder = ""; toast(r.note, !r.phraseFound && !!r.quote);
  }, null, "consignes");
  const list = d.consignes.filter((c) => c.account === account.value);
  crDraw("ms-consignes", [card("Mes consignes à l’IA", "par compte",
    note("Écris librement ce qui marche et ce que tu veux. Cite une accroche entre guillemets : l’atelier la prend pour chaque vidéo de ce morceau sur ce compte. Choisis un dossier de ta banque CUT : l’atelier ne monte plus que ses vidéos. Explique pourquoi : l’IA le relit, te dit ce qu’elle a compris et en tire des réglages de montage."),
    fld("Compte", account), fld("Ta consigne", text),
    folders.length ? fld("Vidéos à monter (ta banque de fonds CUT)", folder) : el("p", { className: "meta" }, "Pour que l’atelier monte tes propres vidéos, range-les dans un dossier de ta banque de fonds ", el("a", { href: "cut", textContent: "CUT" }), " : tu pourras le choisir ici."),
    el("div", { className: "tools" }, btn("Donner la consigne", send, "main")),
    list.length ? el("div", { className: "rows" }, ...list.map((c) => el("div", { className: "item" },
      el("div", { className: "item-top" }, el("b", { textContent: c.songTitle || "Tous mes morceaux" }), crChip(...AI_STATE[c.aiState])),
      el("p", { className: "small", textContent: c.text }),
      c.quote ? el("p", { className: "meta", textContent: c.forced ? `Accroche forcée malgré le filtre TikTok : « ${c.quote} » (le son peut être coupé ou la vidéo moins montrée)` : c.phraseFound ? `Accroche utilisée : « ${c.quote} »` : c.risky ? `« ${c.quote} » : contient un mot que TikTok bride, l’atelier ne l’utilise pas (pour ne pas faire couper ou masquer la vidéo)` : `« ${c.quote} » : introuvable dans tes paroles synchronisées` }) : null,
      c.understood ? el("p", { className: "small wk-ai" }, crChip("IA", "ia"), " Ce que j’ai compris : " + c.understood) : null,
      c.rules.length ? el("p", { className: "meta", textContent: "Réglages appliqués : " + c.rules.join(" · ") }) : null,
      el("div", { className: "tools" }, c.quote && !c.phraseFound ? btn("Forcer cette accroche", crDo(async () => { if (!(await ask("Forcer cette accroche ?", { text: c.risky ? "Elle contient un mot que TikTok bride. Les vidéos qui la portent peuvent avoir le son coupé, être moins montrées ou être retirées, et ton compte peut être pénalisé. Elle ne servira qu’aux vidéos de ce morceau sur ce compte." : "Elle a été écartée de ta banque d’accroches (trop longue, trop courte ou répétitive). Elle ne servira qu’aux vidéos de ce morceau sur ce compte.", ok: "Forcer quand même" }))) return false; const r = await api("POST", `/cockpit/consignes/${c.id}/forcer${inTz}`); toast(r.note); }, null, "consignes")) : null, btn("Supprimer", crDo(async () => { if (!(await ask("Supprimer cette consigne ?", { text: "L’atelier ne l’appliquera plus aux prochaines vidéos.", ok: "Supprimer" }))) return false; await api("DELETE", `/cockpit/consignes/${c.id}${inTz}`); }, "Consigne supprimée", "consignes")))))) : empty("Aucune consigne pour ce compte."))], { d, a: account.value }, force);
  if (list.some((c) => c.aiState === "attente")) setTimeout(() => { if (view === "masemaine") { crForget("consignes"); renderConsignes(false); } }, 30_000);
}
/** « Tout revoir » : les vidéos pas encore publiées partent et l'atelier les remonte avec les consignes et ce que l'IA a appris depuis. */
const redoWeek = (d) => async () => {
  const list = d.days.flatMap((x) => x.items).filter((v) => v.made && !v.postedAt && !v.validated && !v.kept);
  const kept = d.days.flatMap((x) => x.items).filter((v) => !v.postedAt && v.validated).length;
  if (!(await ask("Tout revoir ?", { text: `${plural(list.length, "vidéo pas encore publiée", "vidéos pas encore publiées")} de la semaine ${list.length > 1 ? "sont supprimées" : "est supprimée"} et l’atelier les remonte, une à la fois, avec tes consignes et ce que l’IA a appris depuis.` + (kept ? ` ${plural(kept, "vidéo validée reste", "vidéos validées restent")} telle${kept > 1 ? "s" : ""} quelle${kept > 1 ? "s" : ""}.` : "") + " Les vidéos publiées ne bougent pas.", ok: "Tout revoir" }))) return;
  try { const r = await api("POST", "/cockpit/semaine/regenerer" + inTz); CR.cache.semaine = { at: Date.now(), data: r }; toast(plural(r.removed, "vidéo supprimée", "vidéos supprimées") + " : l’atelier les remonte"); renderWeek(true); }
  catch (error) { toast(error.message, true); }
};
/** Une vidéo après l'autre : le navigateur refuse plusieurs téléchargements lancés d'un coup. */
const downloadWeek = (d) => async () => {
  const list = d.days.flatMap((x) => x.items);
  if (!list.length) return toast("Aucune vidéo prête pour l’instant.", true);
  for (const v of list) { el("a", { href: v.downloadUrl, download: nameOfFile(v) }).click(); await new Promise((r) => setTimeout(r, 900)); }
  toast(plural(list.length, "vidéo") + " en téléchargement");
};

// ——— Le pitch éditorial (pitch.js) : le même composant dans la fiche du morceau et dans une sortie ———
// Le composant garde son nœud d'un affichage à l'autre : la fiche du morceau se redessine pendant que l'agent travaille, le texte en cours reste.
CR.pitch = {};
const PITCH_TONE = { "a-preparer": "", brouillon: "", "a-completer": "warn", valide: "acc", copie: "acc", soumis: "ok" };
const JOBS = { comprendre: ["Lecture des paroles", "Thèmes et émotions", "Identité du morceau", "Fiche de compréhension"], generer: ["Relecture des faits", "Conseils de Spotify", "Trois formulations", "Vérification : rien d’inventé"], ameliorer: ["Relecture du pitch", "Ce qui manque", "Nouvelle formulation", "Vérification : rien d’inventé"] };
const mmss = (s) => (s ? Math.floor(s / 60) + ":" + String(Math.round(s % 60)).padStart(2, "0") : "");
/** Place le pitch d'un morceau dans un conteneur (id) ; releaseId : la sortie d'où on vient. */
function pitchSlot(rootId, key, releaseId = null) {
  const root = $(rootId); if (!root || !key) return;
  const k = key + "|" + (releaseId || ""), s = CR.pitch[k] ||= { key, releaseId, node: el("div"), pick: null, picker: false, q: "", tracks: null, timer: 0, save: 0 };
  root.replaceChildren(s.node);
  if (!s.data) pitchLoad(s);
}
async function pitchLoad(s) {
  try { s.data = await api("GET", `/cockpit/morceaux/${encodeURIComponent(s.key)}/pitch${inTz}${s.releaseId ? "&sortie=" + s.releaseId : ""}`); }
  catch (error) { s.node.replaceChildren(el("div", { className: "card" }, empty("Pitch indisponible : " + error.message))); return; }
  pitchDraw(s);
}
const pitchNow = (s) => s.data.pitches.find((p) => p.id === s.pick) || s.data.pitches[0] || null;
/** Une action sur le pitch : le serveur rend le pitch à jour, on le remet dans la liste et on redessine. */
const pitchDo = (s, fn, done) => async (...args) => {
  try {
    const p = await fn(...args); if (p === false) return;
    if (p?.id) { const i = s.data.pitches.findIndex((x) => x.id === p.id); if (i >= 0) s.data.pitches[i] = p; else s.data.pitches.unshift(p); s.pick = p.id; }
    // L'autre endroit qui montre ce même pitch (fiche du morceau ou sortie) relira le serveur.
    for (const [k, o] of Object.entries(CR.pitch)) if (o !== s && o.key === s.key) delete o.data;
    if (done) toast(done); pitchDraw(s);
  } catch (error) { toast(error.message, true); }
};
const patchPitch = (p, body) => api("PATCH", `/cockpit/pitch/${p.id}${inTz}`, body);
function pitchDraw(s) {
  clearTimeout(s.timer);
  const d = s.data, p = pitchNow(s), ctx = p?.context || d.context;
  const alert = ctx.alert ? el("p", { className: "small", style: `color:var(${ctx.level === "bad" ? "--danger" : "--warn,#e8b04a"});margin-bottom:10px`, textContent: ctx.alert }) : null;
  if (!p) {
    s.node.replaceChildren(el("div", { className: "card" }, ...head("Pitch éditorial", "Spotify for Artists"), alert,
      note("Choisis le son dans ONIRIQUE CLOUD, vérifie les paroles, donne 2 ou 3 mots-clés : l’IA prépare ton pitch. Quelques minutes, rien n’est envoyé à Spotify."),
      btn("Créer mon pitch avec l’IA", pitchDo(s, () => api("POST", `/cockpit/morceaux/${encodeURIComponent(s.key)}/pitch${inTz}`, { releaseId: s.releaseId })), "main")));
    return;
  }
  if (p.job) s.timer = setTimeout(async () => { try { const x = await api("GET", `/cockpit/pitch/${p.id}${inTz}`); const i = s.data.pitches.findIndex((y) => y.id === x.id); s.data.pitches[i] = x; if (!x.job && x.jobError) toast(x.jobError, true); pitchDraw(s); } catch { /* on réessaie */ } }, 6000);
  const stepHead = (n, title, done) => el("div", { className: "pi-step-hd" }, el("span", { className: "pi-num" + (done ? " done" : ""), textContent: done ? "✓" : n }), el("b", { textContent: title }));
  // Étape 1 : le son
  const sound = el("div", { className: "pi-step" }, stepHead(1, "Le son, depuis ONIRIQUE CLOUD", !!p.track),
    p.track ? el("div", {}, el("p", { className: "small", textContent: `${p.track.title} · ${p.track.project}${p.version ? " · " + p.version.filename + (p.version.duration ? " (" + mmss(p.version.duration) + ")" : "") : ""}` }),
      p.version?.url ? el("audio", { src: p.version.url, controls: true, preload: "none", style: "width:100%;margin:8px 0" }) : null,
      el("p", { className: "meta", textContent: [p.track.credits?.beat && "Production : " + p.track.credits.beat, p.track.credits?.feat && "Feat : " + p.track.credits.feat, p.track.bpm && p.track.bpm + " BPM", p.track.key].filter(Boolean).join(" · ") || "Aucun crédit dans ONIRIQUE CLOUD." }))
      : el("p", { className: "meta", textContent: "Aucun son relié à ce pitch." }),
    btn(s.picker ? "Fermer la liste" : p.track ? "Choisir un autre son ou une autre version" : "Identifier le son depuis ONIRIQUE CLOUD", () => { s.picker = !s.picker; if (s.picker && !s.tracks) pitchTracks(s); else pitchDraw(s); }, p.track ? "" : "main"),
    s.picker ? pitchPicker(s, p) : null);
  // Étape 2 : les paroles
  const lyr = el("textarea", { className: "pi-lyrics", rows: 8, value: p.lyrics, placeholder: "Aucune parole trouvée : colle-les ici. Sans paroles, rien ne sera dit sur elles.", ariaLabel: "Paroles du morceau" });
  const lyrFrom = p.lyricsFrom.startsWith("cloud:") ? "Récupérées automatiquement dans ONIRIQUE CLOUD (sans les repères de temps)." : p.lyricsFrom === "colle" ? "Collées ou corrigées par toi." : p.track ? "Ce titre n’a pas de paroles dans ONIRIQUE CLOUD." : "";
  const lyrics = el("div", { className: "pi-step" }, stepHead(2, "Les paroles", p.lyricsOk), lyrFrom ? el("p", { className: "meta", textContent: lyrFrom }) : null, lyr,
    el("div", { className: "tools" }, btn("Enregistrer les paroles", pitchDo(s, () => patchPitch(p, { lyrics: lyr.value }), "Paroles enregistrées")),
      p.lyrics || lyr.value ? btn(p.lyricsOk ? "Paroles confirmées ✓" : "Ce sont bien les paroles de ce morceau", pitchDo(s, () => patchPitch(p, lyr.value !== p.lyrics ? { lyrics: lyr.value, lyricsOk: true } : { lyricsOk: !p.lyricsOk }), p.lyricsOk ? "" : "Paroles confirmées"), p.lyricsOk ? "" : "main") : null,
      p.track && !p.lyricsFrom.startsWith("cloud:") ? btn("Reprendre celles du CLOUD", pitchDo(s, () => patchPitch(p, { lyricsFromTrack: p.track.id }))) : null));
  // Étape 3 : les mots-clés et les informations à confirmer
  const kws = [0, 1, 2].map((i) => inp({ value: p.keywords[i] || "", maxLength: 30, placeholder: ["Mélancolique", "Nocturne", "Introspectif"][i], ariaLabel: "Mot-clé " + (i + 1) }));
  const facts = Object.fromEntries(Object.entries(d.facts).map(([k, label]) => [k, el(["creation", "histoire", "promo", "artiste"].includes(k) ? "textarea" : "input", { value: p.facts[k] || "", maxLength: 400, rows: 2, ariaLabel: label })]));
  const known = [["Production", p.known.production], ["Feat", p.known.feat], ["Mix", p.known.mix], ["Master", p.known.master], ["Tempo", p.known.tempo && p.known.tempo + " BPM"], ["Tonalité", p.known.tonalite], ["Sortie", p.known.sortie], ["Promo de la sortie", p.known.promo_sortie], ["TikTok", p.known.tiktok_en_cours ? "vidéos quotidiennes en cours (rotation ou campagne)" : ""]].filter(([, v]) => v);
  const words = el("div", { className: "pi-step" }, stepHead(3, "Quels mots représentent le mieux ton morceau ?", p.keywords.length >= 2),
    el("div", { className: "pi-kw" }, ...kws),
    known.length ? el("p", { className: "meta", style: "margin-top:10px", textContent: "Récupéré automatiquement : " + known.map(([a, b]) => a + " : " + b).join(" · ") }) : null,
    el("details", { className: "fold", style: "margin-top:10px" }, el("summary", { textContent: "Ce que toi seul peux confirmer (facultatif)" }),
      note("Rien de tout ça n’est deviné : l’IA ne l’utilise que si tu l’écris. Vide, il n’apparaît pas dans le pitch."),
      ...Object.entries(d.facts).map(([k, label]) => fld(label, facts[k]))),
    btn("Enregistrer", pitchDo(s, () => patchPitch(p, { keywords: kws.map((x) => x.value.trim()).filter(Boolean), facts: Object.fromEntries(Object.entries(facts).map(([k, x]) => [k, x.value])) }), "Enregistré"), "main"));
  // Étape 4 : l'IA
  const ai = el("div", { className: "pi-step" }, stepHead(4, "L’IA étudie le morceau, puis écrit", !!p.versions),
    p.job ? el("div", { className: "pi-progress" }, el("span", { className: "wk-spin", ariaHidden: "true" }), el("div", {}, el("b", { textContent: "L’IA du serveur travaille" }), el("ol", { className: "pi-jobsteps" }, ...(JOBS[p.job] || []).map((t) => el("li", { textContent: t }))),
      el("p", { className: "meta", textContent: "Elle tourne sur le serveur ONIRIQUE (rien ne part ailleurs) : compte quelques minutes. Tu peux quitter la page." }))) : null,
    p.jobError ? el("p", { className: "small", style: "color:var(--danger)", textContent: p.jobError }) : null,
    p.stale.length ? el("p", { className: "small", style: "color:var(--warn,#e8b04a)", textContent: p.stale.join(" ") }) : null,
    el("div", { className: "tools" }, p.lyricsOk ? btn("Analyser le morceau", pitchDo(s, () => api("POST", `/cockpit/pitch/${p.id}/comprendre${inTz}`)), p.analysis ? "" : "main") : null,
      btn("Générer mon pitch Spotify", pitchDo(s, () => api("POST", `/cockpit/pitch/${p.id}/generer${inTz}`)), p.analysis || !p.lyricsOk ? "main" : "")),
    !p.lyricsOk ? note("Sans paroles confirmées, le pitch ne s’appuie que sur tes mots-clés et les informations confirmées.") : null,
    p.analysis ? pitchAnalysis(p.analysis) : null);
  // Étape 5 : les versions et l'éditeur
  const V = { ...d.versions, amelioree: "Version améliorée" }, vs = p.versions ? Object.keys(V).filter((x) => p.versions[x]) : [];
  const editor = el("textarea", { className: "pi-editor", rows: 7, value: p.text, placeholder: "Ton pitch apparaît ici : modifie-le librement.", ariaLabel: "Texte du pitch" });
  const limit = inp({ type: "number", min: 50, max: 5000, value: p.limit ?? "", placeholder: "non renseignée", style: "max-width:140px", ariaLabel: "Limite du formulaire Spotify" });
  const counter = el("span", { className: "pi-count", ariaLive: "polite" });
  const count = () => { const n = [...editor.value].length, l = Number(limit.value) || 0; counter.textContent = n + (l ? " / " + l : "") + " caractères"; counter.classList.toggle("over", !!l && n > l); };
  count();
  editor.oninput = () => { count(); clearTimeout(s.save); s.save = setTimeout(async () => { try { const x = await patchPitch(p, { text: editor.value }); Object.assign(p, { text: x.text, status: x.status, statusText: x.statusText, history: x.history }); counter.title = "Enregistré"; } catch (error) { toast(error.message, true); } }, 1200); };
  limit.onchange = pitchDo(s, () => patchPitch(p, { limit: limit.value }));
  const cards = vs.length ? el("div", { className: "pi-cards" }, ...vs.map((x) => el("div", { className: "pi-card" + (p.chosen === x ? " on" : "") }, el("div", { className: "item-top" }, el("b", { textContent: V[x] }), p.chosen === x ? crChip("Choisie", "acc") : null),
    el("p", { className: "small", textContent: p.versions[x] }), el("span", { className: "meta", textContent: [...p.versions[x]].length + " caractères" }),
    p.chosen === x ? null : btn("Choisir cette version", pitchDo(s, async () => { const force = p.status === "valide" && await ask("Remplacer ton pitch validé ?", { text: "L’ancien texte reste dans l’historique.", ok: "Remplacer" }); if (p.status === "valide" && !force) return false; return patchPitch(p, { chosen: x, force: !!force }); }))))) : null;
  const choose = el("div", { className: "pi-step" }, stepHead(5, "Choisis et modifie ton pitch", !!p.text),
    p.versions ? el("p", { className: "meta", textContent: (p.versions.source === "ia" ? "Écrites par l’IA du serveur" : "Brouillon écrit par règles, avec tes seules informations (IA indisponible)") + (p.versions.dropped?.length ? ` · ${p.versions.dropped.length} version écartée : elle affirmait une information absente de tes données` : "") }) : null,
    cards, editor, counter, fld("Limite du formulaire Spotify", limit, "Lis-la sur le formulaire : Spotify ne la publie pas."),
    el("div", { className: "tools" }, btn("Analyser mon pitch", pitchDo(s, () => api("POST", `/cockpit/pitch/${p.id}/relire${inTz}`, {}))), btn("Proposer une version améliorée", pitchDo(s, () => api("POST", `/cockpit/pitch/${p.id}/relire${inTz}`, { ameliorer: true }), "L’IA prépare une version améliorée"))),
    p.check ? el("div", { className: "pi-check" }, el("p", { className: "small", textContent: p.check.summary }),
      p.check.good.length ? el("p", { className: "meta ok", textContent: "Présent : " + p.check.good.join(", ") }) : null,
      p.check.missing.length ? el("p", { className: "meta", style: "color:var(--warn,#e8b04a)", textContent: "Manque : " + p.check.missing.join(", ") }) : null,
      ...p.check.problems.map((t) => el("p", { className: "meta bad", textContent: t })), el("p", { className: "meta", textContent: p.check.note })) : null);
  // Étape 6 : garder, copier, soumettre (à la main)
  const save = el("div", { className: "pi-step" }, stepHead(6, "Sauvegarder et copier", ["valide", "copie", "soumis"].includes(p.status)),
    el("div", { className: "tools" },
      btn("Copier mon pitch", pitchDo(s, async () => { await crCopy(editor.value, "Pitch copié"); return patchPitch(p, { text: editor.value, status: "copie" }); }), "main"),
      p.status === "valide" || p.status === "soumis" ? null : btn("Valider ce pitch", pitchDo(s, () => patchPitch(p, { text: editor.value, status: "valide" }), "Pitch validé")),
      ext("https://artists.spotify.com/", "Ouvrir Spotify for Artists"),
      p.status === "soumis" ? null : btn("Je l’ai soumis sur Spotify for Artists", pitchDo(s, async () => { if (!(await ask("Tu l’as vraiment soumis ?", { text: "Le Cockpit ne voit pas Spotify for Artists : c’est toi qui le déclares.", ok: "Oui, soumis" }))) return false; return patchPitch(p, { text: editor.value, status: "soumis" }); }, "Noté comme soumis"))),
    p.status === "soumis" ? note("Déclaré soumis le " + new Date(p.submittedAt).toLocaleDateString("fr-FR") + ". Aucune place en playlist n’est garantie.") : note("Copier n’est pas soumettre : la soumission se fait dans Spotify for Artists, par toi."));
  const hist = p.history.length ? el("details", { className: "fold", style: "margin-top:10px" }, el("summary", { textContent: "Historique des versions (" + p.history.length + ")" }),
    ...p.history.map((h) => { const out = el("div"); return el("div", { className: "item small" }, el("div", { className: "item-top" }, el("b", { textContent: new Date(h.at).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) + " · " + h.reason }), el("span", { className: "meta", textContent: [...h.text].length + " car." })),
      el("p", { className: "meta", textContent: h.text }), el("div", { className: "tools" }, btn("Comparer avec le texte actuel", () => out.replaceChildren(wordDiff(h.text, editor.value))), btn("Reprendre ce texte", pitchDo(s, () => patchPitch(p, { text: h.text, snapshot: true }), "Texte repris"))), out); })) : null;
  const g = d.guide, guide = el("details", { className: "fold", style: "margin-top:10px" }, el("summary", { textContent: "Ce que dit Spotify (relu le " + new Date(g.checkedAt + "T12:00").toLocaleDateString("fr-FR") + ")" }),
    el("p", { className: "kicker", textContent: "Recommandations officielles" }), el("ul", { className: "bi-list" }, ...g.official.map((t) => el("li", { textContent: t }))),
    el("p", { className: "kicker", textContent: "Conseils généraux" }), el("ul", { className: "bi-list" }, ...g.general.map((t) => el("li", { textContent: t }))),
    el("p", { className: "meta", textContent: g.limit }), el("p", { className: "meta", textContent: "Le Cockpit ne fait pas de recherche sur Internet : ces sources ne se mettent pas à jour toutes seules." }),
    el("div", { className: "tools" }, ...g.sources.map((u, i) => ext(u, i ? "Blog des éditeurs" : "Aide Spotify"))));
  const dossiers = d.pitches.length > 1 ? sel(d.pitches.map((x) => [x.id, (x.label || "Dossier") + " · " + x.statusText]), p.id, { ariaLabel: "Dossier de pitch" }) : null;
  if (dossiers) dossiers.onchange = () => { s.pick = Number(dossiers.value); pitchDraw(s); };
  s.node.replaceChildren(el("div", { className: "card pi" }, ...head("Pitch éditorial", "Spotify for Artists"), alert,
    el("div", { className: "tools", style: "margin-bottom:6px" }, crChip(p.statusText, PITCH_TONE[p.status]), dossiers,
      btn("Nouveau dossier", pitchDo(s, async () => { const a = await ask("Un autre dossier de pitch", { text: "Pour une autre présentation (radio, presse…). L’ancien est gardé.", fields: [["Nom", "", "text"]], ok: "Créer" }); if (!a) return false; return api("POST", `/cockpit/morceaux/${encodeURIComponent(s.key)}/pitch${inTz}`, { nouveau: true, label: a[0], releaseId: s.releaseId }); }))),
    sound, lyrics, words, ai, choose, save, hist, guide));
}
async function pitchTracks(s) {
  try { s.tracks = (await api("GET", `/cockpit/pitch/cloud${inTz}&q=${encodeURIComponent(s.q)}`)).tracks; } catch (error) { toast(error.message, true); s.tracks = []; }
  pitchDraw(s);
}
function pitchPicker(s, p) {
  const q = inp({ type: "search", value: s.q, placeholder: "Rechercher un titre", ariaLabel: "Rechercher un son" });
  q.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); s.q = q.value; s.tracks = null; pitchTracks(s); } };
  const list = s.tracks == null ? [el("p", { className: "meta", textContent: "Chargement de tes sons…" })] : !s.tracks.length ? [empty("Aucun son trouvé dans ton ONIRIQUE CLOUD.")]
    : s.tracks.map((t) => {
      const pick = sel(t.versions.map((v) => [v.id, `${v.filename}${v.note ? " · " + v.note : ""}${v.duration ? " · " + mmss(v.duration) : ""}${v.current ? " · version actuelle" : ""}`]), (t.id === p.track?.id && p.version?.id) || t.versions.find((v) => v.current)?.id, { ariaLabel: "Version de " + t.title });
      const audio = el("audio", { controls: true, preload: "none", style: "width:100%;margin:6px 0", src: (t.versions.find((v) => String(v.id) === pick.value) || t.versions[0])?.url || "" });
      pick.onchange = () => { audio.src = t.versions.find((v) => String(v.id) === pick.value)?.url || ""; };
      return el("div", { className: "item" + (t.id === p.track?.id ? " now" : "") },
        el("div", { className: "item-top" }, el("b", { textContent: t.title }), crChip(t.lyrics.has ? (t.lyrics.timed ? "Paroles calées" : "Paroles") : "Sans paroles", t.lyrics.has ? (t.lyrics.timed ? "ok" : "") : "warn")),
        el("p", { className: "meta", textContent: [t.project, t.artist, t.songTitle ? "fiche : " + t.songTitle : "pas dans ta discographie Cockpit", t.versions.length > 1 ? t.versions.length + " versions" : "", t.credits.beat && "prod. " + t.credits.beat, t.bpm && t.bpm + " BPM"].filter(Boolean).join(" · ") }),
        t.versions.length > 1 ? fld("Version", pick) : null, t.versions.length ? audio : el("p", { className: "meta", textContent: "Aucun fichier audio." }),
        btn("Choisir ce son", pitchDo(s, async () => { if (t.song && t.song !== s.key && !(await ask("Ce son porte un autre titre", { text: `« ${t.title} » est rangé sous « ${t.songTitle} » dans ta discographie. Le relier quand même à ce morceau ?`, ok: "Oui, c’est le bon" }))) return false; s.picker = false; return patchPitch(p, { trackId: t.id, versionId: Number(pick.value) || null }); }, "Son relié au pitch"), "main"));
    });
  return el("div", { className: "pi-picker" }, el("div", { className: "tools", style: "align-items:end" }, fld("Tes sons ONIRIQUE CLOUD", q), btn("Chercher", () => { s.q = q.value; s.tracks = null; pitchTracks(s); })), el("div", { className: "rows" }, ...list));
}
function pitchAnalysis(a) {
  const line = (label, v) => (v && (Array.isArray(v) ? v.length : true) ? el("p", { className: "small" }, el("b", { textContent: label + " : " }), Array.isArray(v) ? v.join(", ") : v, " ", crChip("hypothèse", "warn")) : null);
  return el("details", { className: "fold", style: "margin-top:10px", open: true }, el("summary", { textContent: "Fiche de compréhension du morceau" }), note(a.note),
    line("Sujet", a.sujet), line("Histoire", a.histoire), line("Messages", a.messages), line("Thèmes secondaires", a.themes), line("Point de vue", a.point_de_vue),
    line("Ambiance", a.ambiance), line("Émotions", a.emotions), line("Atmosphère", a.atmosphere), line("Intention", a.intention), line("Genre", a.genre), line("Sous-genre", a.sous_genre), line("Langue", a.langue), line("Énergie", a.energie),
    a.coherence && !a.coherence.ok ? el("p", { className: "small", style: "color:var(--warn,#e8b04a)", textContent: "Tes mots-clés et les paroles ne disent pas tout à fait la même chose : " + (a.coherence.remarque || "à toi de confirmer.") }) : null);
}
/** Ce qui a changé entre deux textes, mot à mot (ajouts soulignés, retraits barrés). */
function wordDiff(a, b) {
  const x = a.split(/(\s+)/), y = b.split(/(\s+)/), m = x.length, n = y.length, L = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = el("p", { className: "small pi-diff" });
  let i = 0, j = 0;
  while (i < m || j < n) {
    if (i < m && j < n && x[i] === y[j]) { out.append(x[i]); i++; j++; }
    else if (j < n && (i >= m || L[i][j + 1] >= L[i + 1][j])) out.append(el("ins", { textContent: y[j++] }));
    else out.append(el("del", { textContent: x[i++] }));
  }
  return out;
}

// ——— Le bilan de la semaine et la progression (bilan.js), sur la page « Ma semaine » ———
const ACTION_TONE = { renforcer: "ok", conserver: "ok", tester: "", reduire: "warn", abandonner: "bad" };
const dec = (x) => (x == null ? "—" : String(x).replace(".", ","));
async function renderBilan(force) {
  if (view !== "masemaine") return;
  const path = "bilan" + (CR.bilanId ? "?id=" + CR.bilanId : "");
  let d; try { d = await crGet(path, force); } catch (error) { return fail("ms-bilan", error); }
  const r = d.review, open = crDo(async () => { CR.bilanId = null; await api("POST", "/cockpit/bilan/ouvrir" + inTz); }, "Bilan calculé", "bilan", path, "bilan/progression?semaines=4", "bilan/progression?semaines=8");
  const mode = sel(Object.entries(d.modes), d.mode, { ariaLabel: "Apprentissage" });
  mode.onchange = crDo(() => api("PUT", "/cockpit/bilan/mode" + inTz, { mode: mode.value }), "Réglage enregistré", "bilan", path, "semaine");
  if (!r) { crDraw("ms-bilan", [el("div", { className: "card" }, ...head("Ton bilan de la semaine", "pas encore"), note("Le bilan s’ouvre tout seul à la fin de ta semaine. Tu peux aussi le calculer maintenant, sur ce qui est déjà publié (provisoire)."),
    el("div", { className: "tools", style: "align-items:end" }, btn("Ouvrir le bilan maintenant", open, "main"), fld("Apprentissage", mode)))], d, force); return renderProgress(force); }
  const c = r.counts, w = r.ai && r.ai.good?.length ? r.ai : r.written, isAI = w === r.ai;
  const stat = (n, t) => el("div", {}, el("b", { textContent: n == null ? "—" : typeof n === "number" ? fr(n) : n }), el("span", { textContent: t }));
  const vid = (v, label) => (v ? el("div", { className: "item small" }, el("div", { className: "item-top" }, el("b", { textContent: label + " : " + (v.songTitle || "son à confirmer") + " · " + (v.format || "format inconnu") }), crChip("note " + dec(v.score), label.startsWith("Meilleure") ? "ok" : "")),
    el("p", { className: "meta", textContent: `${dayText(v.day)}${v.hour != null ? " " + v.hour + " h" : ""} · ${v.account} · ${fr(v.views)} vues · ${v.basis}` }), v.url ? ext(v.url, "Voir sur TikTok") : null) : null);
  const group = (title, g) => (g.length ? el("div", {}, el("p", { className: "kicker", style: "margin-top:12px", textContent: title }), el("div", { className: "chips" }, ...g.slice(0, 6).map((x) => crChip(`${x.key} · ${dec(x.score)} · ${x.n} vid.${x.enough ? "" : " (provisoire)"}`, x.enough ? "" : "rule")))) : null);
  const part = (title, list) => el("div", { className: "bi-part" }, el("h3", { textContent: title }), el("ul", { className: "bi-list" }, ...(list.length ? list : ["Rien à signaler."]).map((t) => el("li", { textContent: t }))));
  const recoBtn = (x, what, label, cls) => btn(label, crDo(() => api("POST", `/cockpit/bilan/${r.id}/recos/${encodeURIComponent(x.id)}${inTz}`, { do: what }), null, "bilan", path, "semaine"), cls);
  const songs = r.songs.map((s) => el("div", { className: "item" }, el("div", { className: "item-top" }, el("b", { textContent: s.title }), crChip(`${s.published} publiée${s.published > 1 ? "s" : ""} · note ${dec(s.score)}`)),
    el("p", { className: "meta", textContent: `Recettes tirées de ${s.videos > 1 ? "ses " + s.videos + " vidéos vérifiées" : s.videos ? "sa seule vidéo vérifiée" : "aucune vidéo vérifiée"}, jamais de celles d’un autre morceau.` }),
    s.recos.length ? el("div", { className: "rows" }, ...s.recos.map((x) => el("div", { className: "item small" + (x.status === "ignoree" ? " faded" : "") },
      el("div", { className: "item-top" }, el("b", { textContent: x.actionText + " : " + x.text }), crChip(x.status === "appliquee" ? "Transmis à l’atelier" : x.status === "testee" ? "En test" : x.status === "ignoree" ? "Ignorée" : x.level, x.status === "appliquee" ? "ok" : ACTION_TONE[x.action])),
      el("p", { className: "meta", textContent: x.basis + " · " + x.paramText }),
      el("div", { className: "tools" }, x.status === "proposee" && x.applicable && d.mode !== "off" ? recoBtn(x, "appliquer", "Appliquer aux prochaines vidéos", "main") : null, x.status === "proposee" && x.testable && d.mode !== "off" ? recoBtn(x, "tester", "Tester (laboratoire)") : null,
        x.status === "proposee" ? recoBtn(x, "ignorer", "Ignorer") : recoBtn(x, "annuler", x.status === "appliquee" ? "Retirer" : "Remettre"))))) : empty("Pas encore de recette sûre pour ce morceau.")));
  const pitches = r.pitches?.length ? card("Pitches des sorties proches", plural(r.pitches.length, "sortie"), el("div", { className: "rows" }, ...r.pitches.map((x) => el("div", { className: "item small" },
    el("div", { className: "item-top" }, el("b", { textContent: `« ${x.release} » · dans ${x.inDays} j` }), crChip(x.statusText, x.submitted ? "ok" : x.late ? "bad" : x.ready ? "acc" : "warn")),
    x.missing.length && !x.ready ? el("p", { className: "meta", textContent: "Manque : " + x.missing.join(", ") }) : null, goLink("musique/" + x.song, "Ouvrir le pitch"))))) : null;
  const rules = r.rules.length ? fold("Ce qui a été transmis à l’atelier (" + r.rules.length + ")", el("div", { className: "rows" }, ...r.rules.map((x) => el("div", { className: "item small" },
    el("b", { textContent: `${x.song} · ${x.paramText}` }), el("p", { className: "meta", textContent: `Avant : ${x.oldText} · ${x.basis} · ${x.status === "active" ? `${x.used} génération${x.used > 1 ? "s" : ""} faite${x.used > 1 ? "s" : ""}, ${x.remaining ?? "∞"} restante${x.remaining > 1 ? "s" : ""}` : "arrêtée"}` }))))) : null;
  const detail = fold("Le détail vidéo par vidéo (" + r.videos.length + ")", ...r.videos.map((v) => el("div", { className: "item small" },
    el("div", { className: "item-top" }, el("b", { textContent: `${dayText(v.day)}${v.hour != null ? " " + v.hour + " h" : ""} · ${v.songTitle || "son à confirmer"} · ${v.format || "format inconnu"}` }), crChip(v.score == null ? "pas de note" : "note " + dec(v.score), v.weak ? "warn" : v.engaging ? "ok" : "")),
    el("p", { className: "meta", textContent: [v.hook && "Accroche « " + v.hook + " »", v.intro && "intro : " + v.intro, v.extrait && "extrait : " + v.extrait, v.length && v.length + " s", ...v.montage].filter(Boolean).join(" · ") }),
    el("p", { className: "meta", textContent: [v.account, `${fr(v.views)} vues`, v.likes != null && fr(v.likes) + " j’aime", v.comments != null && fr(v.comments) + " comm.", v.shares != null && fr(v.shares) + " partages", v.saves != null && fr(v.saves) + " enreg.",
      v.checks.h24 != null && "24 h : " + fr(v.checks.h24), v.checks.h72 != null && "72 h : " + fr(v.checks.h72), v.checks.d7 != null && "7 j : " + fr(v.checks.d7), v.weak && "beaucoup de vues, peu d’interactions", v.engaging && "moins de vues, engagement fort", v.basis].filter(Boolean).join(" · ") }),
    v.recipe.length ? el("p", { className: "meta", textContent: "Recette : " + v.recipe.join(" · ") }) : null, v.hashtags.length ? el("p", { className: "meta", textContent: v.hashtags.join(" ") }) : null)),
    ...r.unavailable.map((t) => el("p", { className: "meta", textContent: t })));
  const other = d.list.length > 1 ? sel(d.list.map((x) => [x.id, `${dayText(x.start)} → ${dayText(x.end)}${x.closed ? "" : " (provisoire)"}`]), r.id, { ariaLabel: "Autre bilan" }) : null;
  if (other) other.onchange = () => { CR.bilanId = Number(other.value); renderBilan(true); };
  crDraw("ms-bilan", [el("div", { className: "card glow" }, ...head("Ton bilan de la semaine", `du ${dayText(r.start)} au ${dayText(r.end)}${r.closed ? "" : " · provisoire"}`),
    el("div", { className: "wk-stats" }, stat(c.generated, "générées"), stat(c.published, "publiées"), stat(c.unpublished, "jamais publiées"), stat(c.views, "vues"), stat(c.likes, "j’aime"), stat(c.comments, "commentaires"), stat(c.shares, "partages"), stat(c.saves, "enregistrements"),
      stat(c.medianViews, "vues médianes"), stat(c.medianLift == null ? null : dec(c.medianLift), "rendement médian")),
    note(`Une vidéo générée mais jamais publiée n’entre dans aucun classement. ${c.mature} vidéo${c.mature > 1 ? "s" : ""} avec 48 h de recul ; les plus jeunes sont comparées à 24 h, à âge égal.${r.young ? " Le bilan s’actualise quand leurs chiffres mûrissent." : ""} Un « — » : chiffre pas relevé.`),
    vid(r.best, "Meilleure vidéo"), vid(r.worst, "Moins performante"),
    group("Par morceau", r.groups.song), group("Formats", r.groups.format), group("Accroches", r.groups.intro), group("Extraits", r.groups.extrait), group("Durées", r.groups.length), group("Comptes", r.groups.account),
    el("details", { className: "fold", style: "margin-top:12px" }, el("summary", { textContent: "Les réponses aux questions de la semaine" }), ...r.answers.map((x) => el("p", { className: "small" }, el("b", { textContent: x.q + " " }), x.a))),
    el("div", { className: "tools", style: "margin-top:12px;align-items:end" }, btn("Actualiser le bilan", open), fld("Apprentissage", mode), other)),
    el("div", { className: "card" }, ...head("L’analyse de ta semaine", isAI ? "écrite par l’IA du serveur" : "écrite par règles"), crChip(isAI ? "IA · chiffres vérifiés" : "règles", isAI ? "ia" : "rule"),
      r.written.provisional ? note("Tendances provisoires : trop peu de vidéos mesurées pour conclure.") : null,
      part("Ce qui a le mieux marché", w.good), part("Ce qui a moins bien marché", w.bad), part("Ce que j’ai appris", w.learned), part("Ce que je recommande pour la semaine prochaine", w.next),
      note("Une corrélation n’est pas une cause : chaque recette reste vérifiée par les vidéos suivantes.")),
    card("Ce qui change dans tes prochaines vidéos", d.modes[d.mode], d.mode === "off" ? note("Apprentissage désactivé : rien n’est transmis à l’atelier.") : null, ...songs), rules, pitches, detail], d, force);
  renderProgress(force);
}
async function renderProgress(force) {
  const n = CR.progWeeks || 8;
  let d; try { d = await crGet("bilan/progression?semaines=" + n, force); } catch (error) { return fail("ms-prog", error); }
  const span = seg([["4", "4 semaines"], ["8", "8 semaines"]], String(n), (k) => { CR.progWeeks = Number(k); renderProgress(false); });
  const cell = (x) => el("td", { textContent: x == null ? "—" : typeof x === "number" ? dec(Math.round(x * 100) / 100) : x });
  crDraw("ms-prog", [el("div", { className: "card" }, ...head("Ta progression semaine après semaine", n + " semaines"), span,
    el("div", { className: "bi-table" }, el("table", {}, el("thead", {}, el("tr", {}, ...["Semaine", "Publiées", "Vues médianes", "Rendement médian", "Engagement", "Recettes fiables", "Tests finis", "Format gagnant", "En perte de vitesse"].map((t) => el("th", { textContent: t })))),
      el("tbody", {}, ...d.weeks.map((w) => el("tr", {}, cell(`${short(w.start)} → ${short(w.end)}`), cell(w.published), cell(w.medianViews == null ? null : Math.round(w.medianViews)), cell(w.medianLift), cell(w.engagement), cell(w.reliable), cell(w.tests), cell(w.best && `${w.best.key} (${w.best.n})`), cell(w.worst && w.worst.key !== w.best?.key ? `${w.worst.key} (${w.worst.n})` : null)))))),
    ...d.weeks.filter((w) => w.songs.length).slice(-1).map((w) => note("Qualité par morceau, dernière semaine mesurée : " + w.songs.map((s) => `${s.title} ${dec(s.score)} (${s.n})`).join(" · "))),
    note("Rendement : les vues comparées aux vidéos voisines du même compte (1 = ta normale). Engagement : enregistrements, partages, commentaires et j’aime pour 1 000 vues, comparés à ton habitude. « Recettes fiables » : seulement les semaines qui ont un bilan."))], { d, n }, force);
}
