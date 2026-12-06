// ONIRIQUE BUILDER (site/builder.html) : la vue Routing, la galerie des potards, les habillages et l'IA. Chargé après le
// script de la page, dont il reprend l'état (D, change, render, audio…) et les dessins (ctlEl, shapeStyle…).
window.BuilderPlus = (() => {
  const dlg = document.getElementById("dlg");
  const hexOk = (v) => /^#[0-9a-f]{6}$/i.test(String(v));
  const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };

  function open(title, body, extra = "") {
    dlg.innerHTML = `<div class="dlg-in"><div class="dlg-head"><h2>${esc(title)}</h2>${extra}<button type="button" class="btn" data-close>Fermer</button></div><div class="dlg-body"></div></div>`;
    dlg.querySelector("[data-close]").onclick = () => dlg.close();
    dlg.querySelector(".dlg-body").append(...[].concat(body));
    if (!dlg.open) dlg.showModal();
    return dlg.querySelector(".dlg-body");
  }
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });

  // Une façade dessinée à part (aperçus) : D, mode et sel sont prêtés le temps du dessin.
  function faceEl(data, maxW, maxH) {
    const keep = { D, mode, sel };
    D = { ...D, data }; mode = "play"; sel = { type: "face" };
    try {
      const f = data.face, k = Math.min(maxW / f.w, maxH / f.h, 1), wrap = document.createElement("div"), el = document.createElement("div");
      wrap.style.cssText = `position:relative;width:${f.w * k}px;height:${f.h * k}px`;
      el.className = "face";
      Object.assign(el.style, { position: "absolute", left: "0", top: "0", transformOrigin: "0 0", width: f.w + "px", height: f.h + "px",
        background: `linear-gradient(${f.angle}deg, ${f.c1}, ${f.c2})`, transform: `scale(${k})` }, shapeStyle(f));
      el.innerHTML = bgLayers(f) + shapeDecor(f) + (f.screws ? screwSpots(f).map(([x, y]) => `<i class="screw" style="left:${x}px;top:${y}px"></i>`).join("") : "");
      for (const c of data.controls) el.append(ctlEl(c));
      wrap.append(el);
      return wrap;
    } finally { ({ D, mode, sel } = keep); }
  }

  //------------------------------------------------------------------ Galerie des potards : tous les styles, à tourner
  function knobs(c) {
    const f = D.data.face, gal = document.createElement("div"); gal.className = "gal";
    const all = document.createElement("label"); all.style.cssText = "display:inline-flex;gap:8px;align-items:center;font-size:13px;color:var(--label)";
    all.innerHTML = '<input type="checkbox"> Appliquer à tous les potards de la façade';
    for (const [id, name] of KNOB_STYLES()) {
      const fake = { ...c, id: "g" + id, style: id, size: 92, label: "", shadow: c.shadow };
      const cell = document.createElement("div"); cell.className = "cell" + (c.style === id ? " cur" : "");
      cell.style.background = `linear-gradient(${f.angle}deg, ${f.c1}, ${f.c2})`;
      const k = document.createElement("div"); k.className = "knob ctl" + ((c.shadow || f.shadow || "aucune") !== "aucune" ? " sh-" + (c.shadow || f.shadow) : "");
      k.style.cssText = "position:static"; k.style.setProperty("--glow", accentOf(c));
      const val = document.createElement("small");
      const draw = () => { k.innerHTML = DRAW.knob(fake); val.textContent = Math.round(fake.value * 100) + " %"; };
      k.addEventListener("pointerdown", (ev) => {
        ev.preventDefault(); let y = ev.clientY;
        const move = (e) => { fake.value = clamp(fake.value - (e.clientY - y) / 200, 0, 1); y = e.clientY; draw(); };
        const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); };
        addEventListener("pointermove", move); addEventListener("pointerup", up);
      });
      k.ondblclick = () => { fake.value = c.value; draw(); };
      const b = document.createElement("b"); b.textContent = name; b.style.color = f.ink;
      const pick = button(c.style === id ? "Choisi" : "Choisir", () => {
        change(() => { for (const x of all.firstChild.checked ? D.data.controls.filter((q) => q.kind === "knob") : [c]) x.style = id; });
        dlg.close();
      });
      draw(); cell.append(k, b, val, pick); gal.append(cell);
    }
    const hint = document.createElement("p"); hint.className = "hint"; hint.style.margin = "0 0 14px";
    hint.textContent = "Tourne chaque potard à la souris (haut / bas) pour voir sa course ; double-clic : retour à la position de la commande. Les couleurs sont celles de ta façade.";
    open(`Tous les potards · ${c.label || "Potard"}`, [hint, all, document.createElement("br"), document.createElement("br"), gal]);
  }

  //------------------------------------------------------------------ Habillages : formes et couleurs toutes prêtes
  const LOOKS = [
    { id: "braise", name: "Braise", desc: "Le noir ONIRIQUE, métal brossé.", face: { c1: "#1b1517", c2: "#0c0a0b", angle: 160, texture: "brosse", accent: "#e5384a", ink: "#f4ecec", shape: "rect", shadow: "aucune", screws: true }, knob: "usine" },
    { id: "studio", name: "Studio clair", desc: "Fond clair, commandes ombrées pour rester lisibles.", face: { c1: "#efece7", c2: "#cfc9c1", angle: 170, texture: "brosse", accent: "#e5384a", ink: "#1d1819", shape: "arrondi", shadow: "forte", screws: true }, knob: "usine" },
    { id: "rack", name: "Rack vintage", desc: "Façade 19 pouces, oreilles et vis.", face: { c1: "#cfccc6", c2: "#8e8a84", angle: 180, texture: "brosse", accent: "#ff6a3d", ink: "#141213", shape: "rack", shadow: "douce", screws: true }, knob: "cadran" },
    { id: "pedale", name: "Pédale", desc: "Boîtier de pédale, plaque du pied.", face: { c1: "#237a52", c2: "#0f3b27", angle: 150, texture: "grain", accent: "#e8b33a", ink: "#f2efe4", shape: "pedale", shadow: "douce", screws: true }, knob: "sceau" },
    { id: "hublot", name: "Hublot", desc: "Façade ronde, profondeur bleue.", face: { c1: "#10202a", c2: "#04090c", angle: 140, texture: "aucune", accent: "#2bb8d6", ink: "#dff6fb", shape: "hublot", shadow: "lueur", screws: true }, knob: "orbite" },
    { id: "carbone", name: "Carbone", desc: "Coins coupés, tressage carbone.", face: { c1: "#1d1e20", c2: "#08090a", angle: 160, texture: "carbone", accent: "#22c28a", ink: "#e9f5ef", shape: "biseau", shadow: "douce", screws: true }, knob: "facette" },
    { id: "nuit", name: "Nuit violette", desc: "Capsule, lueur améthyste.", face: { c1: "#2a1745", c2: "#0b0614", angle: 200, texture: "grain", accent: "#8b5cf6", ink: "#efe7ff", shape: "capsule", shadow: "lueur", screws: false }, knob: "nova" },
    { id: "papier", name: "Papier", desc: "Crème et encre, comme une fiche de studio.", face: { c1: "#f4efe4", c2: "#e1d6c2", angle: 170, texture: "grain", accent: "#c0392b", ink: "#2a2420", shape: "arrondi", shadow: "contour", screws: false }, knob: "lune" },
    { id: "neon", name: "Néon", desc: "Noir profond, tout en lumière.", face: { c1: "#08070b", c2: "#000000", angle: 180, texture: "aucune", accent: "#e64aa8", ink: "#ffe3f3", shape: "arrondi", shadow: "lueur", screws: false }, knob: "pulsar" },
    { id: "or", name: "Or noir", desc: "Laiton sur noir, gravure fine.", face: { c1: "#16120d", c2: "#060504", angle: 165, texture: "brosse", accent: "#e8b33a", ink: "#f3e6c4", shape: "biseau", shadow: "forte", screws: true }, knob: "eclipse" },
  ];
  const withLook = (data, look) => {
    const d = structuredClone(data);
    Object.assign(d.face, look.face);
    for (const c of d.controls) { delete c.color; if (c.kind === "knob" && look.knob) c.style = look.knob; }
    return d;
  };
  function looks() {
    const grid = document.createElement("div"); grid.className = "looks";
    for (const look of LOOKS) {
      const b = document.createElement("button"); b.type = "button"; b.className = "look";
      const mini = document.createElement("div"); mini.className = "mini"; mini.append(faceEl(withLook(D.data, look), 220, 120));
      b.append(mini); b.insertAdjacentHTML("beforeend", `<b>${esc(look.name)}</b><small>${esc(look.desc)}</small>`);
      b.onclick = () => { change(() => { D.data = withLook(D.data, look); }); dlg.close(); say(`Habillage « ${look.name} » posé : Annuler le retire.`); };
      grid.append(b);
    }
    const hint = document.createElement("p"); hint.className = "hint"; hint.style.margin = "0 0 14px";
    hint.textContent = "Chaque aperçu montre TA création sous cet habillage : la forme, les couleurs, l'ombre et le style des potards changent, les commandes et les moteurs restent.";
    open("Habillages", [hint, grid]);
  }

  //------------------------------------------------------------------ IA : décrire le plugin, l'IA du serveur le dessine
  const TYPES = ["sat", "verb", "delay", "voice", "blank"];
  // Une réponse de l'IA, vérifiée champ par champ : seules les valeurs connues de la page sont posées.
  function applyBrief(b) {
    change(() => {
      if (TYPES.includes(b.type)) { const t = template(b.type); D.data = t.data; D.name = t.name; }
      const f = D.data.face;
      for (const k of ["c1", "c2", "accent", "ink"]) if (hexOk(b[k])) f[k] = b[k];
      if (["aucune", "brosse", "carbone", "grain"].includes(b.texture)) f.texture = b.texture;
      if (SHAPES.some(([id]) => id === b.shape)) f.shape = b.shape;
      if (SHADOWS.some(([id]) => id === b.shadow)) f.shadow = b.shadow;
      if (typeof b.screws === "boolean") f.screws = b.screws;
      if (Number.isFinite(b.angle)) f.angle = clamp(Math.round(b.angle), 0, 360);
      // Un texte qui se fond dans le fond, ou des commandes claires sur fond clair : l'IA est rattrapée ici.
      const bg = (lum(f.c1) + lum(f.c2)) / 2;
      if (Math.abs(lum(f.ink) - bg) < 0.35) f.ink = bg > 0.5 ? "#1d1819" : "#f4ecec";
      if (bg > 0.6 && (f.shadow || "aucune") === "aucune") f.shadow = "forte";
      const style = KNOB_STYLES().find(([id]) => id === b.knob);
      for (const c of D.data.controls) { if (hexOk(b.accent) || hexOk(b.ink)) delete c.color; if (style && c.kind === "knob") c.style = style[0]; }
      if (typeof b.name === "string" && b.name.trim()) {
        D.name = b.name.trim().toUpperCase().slice(0, 40);
        const title = D.data.controls.find((c) => c.kind === "text"); if (title) title.label = D.name;
      }
      if (Array.isArray(b.labels)) {
        const named = D.data.controls.filter((c) => !["text", "meter"].includes(c.kind));
        b.labels.slice(0, named.length).forEach((t, i) => { if (typeof t === "string" && t.trim()) named[i].label = t.trim().slice(0, 18); });
      }
    }, { structural: true });
  }
  let iaJob = null;
  function ia() {
    const prev = document.createElement("div"); prev.className = "ia-prev";
    const log = document.createElement("div"); log.className = "ia-log";
    const box = document.createElement("div"); box.className = "ia-in";
    const text = document.createElement("textarea"); text.placeholder = "Ex. : « une saturation pour la voix, façon pédale verte, potards dorés, nom LAVE »";
    const send = button("Envoyer", () => go()), back = button("Annuler le dernier changement", () => { $("undo").click(); show(); });
    box.append(text, send);
    const acts = document.createElement("div"); acts.className = "acts"; acts.style.cssText = "display:flex;gap:8px;margin-top:10px"; acts.append(back);
    const hint = document.createElement("p"); hint.className = "hint";
    hint.textContent = "L'IA tourne sur le serveur ONIRIQUE (gratuite, sans clé) : compte une à trois minutes par demande. Elle choisit le type de plugin, la forme, les couleurs, les potards et les noms ; tu reprends tout à la main ensuite.";
    const show = () => { prev.replaceChildren(faceEl(D.data, Math.min(980, innerWidth * 0.86), 300)); };
    const say2 = (who, t) => { const p = document.createElement("p"); p.className = who; p.textContent = t; log.append(p); log.scrollTop = log.scrollHeight; return p; };
    text.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go(); } });
    async function go() {
      const prompt = text.value.trim(); if (!prompt || iaJob) return;
      say2("me", prompt); text.value = ""; send.disabled = true;
      const wait = say2("ai", "L'IA dessine…"); const t0 = Date.now();
      const tick = setInterval(() => { wait.textContent = `L'IA dessine… ${Math.round((Date.now() - t0) / 1000)} s`; }, 1000);
      try {
        const f = D.data.face;
        const { id } = await Outils.api("POST", "/builder/ai", { prompt, current: { type: fromOf(D.data), name: D.name, shape: f.shape || "rect", c1: f.c1, c2: f.c2, accent: f.accent } });
        iaJob = id;
        let r;
        do { await new Promise((ok) => setTimeout(ok, 3000)); r = await Outils.api("GET", `/builder/ai/${id}`); } while (r.status === "wait" && dlg.open);
        if (r.status === "done") { applyBrief(r.brief); show(); wait.textContent = r.brief.message || "Voilà ma proposition."; }
        else if (r.status === "error") wait.textContent = r.error;
      } catch (e) { wait.textContent = e.message; }
      finally { clearInterval(tick); iaJob = null; send.disabled = false; }
    }
    show();
    open("Dessiner avec l'IA", [prev, log, box, acts, hint]);
    text.focus();
  }

  //------------------------------------------------------------------ Routing : voies parallèles, sortie, matrice
  let cur = null; // la case choisie de la matrice : { c: id de commande, m, p }
  function slider(label, value, min, max, step, fmt, on) {
    const row = document.createDocumentFragment(), s = document.createElement("input"), v = document.createElement("span");
    s.type = "range"; Object.assign(s, { min, max, step }); s.value = value; v.className = "val"; v.textContent = fmt(value);
    const l = document.createElement("span"); l.textContent = label;
    let first = true;
    s.oninput = () => { if (first) { undo.push(snapshot()); first = false; } on(Number(s.value)); v.textContent = fmt(Number(s.value)); audio.applyAll(); queueSave(); };
    s.onchange = () => { first = true; };
    row.append(l, s, v); return row;
  }
  function laneCard(i) {
    const r = routing(), post = i === -1, lane = post ? null : r.lanes[i], card = document.createElement("div");
    card.className = "lane" + (post ? " post" : "");
    const mods = D.data.modules.filter((m) => (post ? m.lane === -1 : (m.lane ?? 0) === i));
    card.innerHTML = `<h3>${post ? "Sortie" : "Voie " + LANES[i]}<small>${post ? "Après le mélange des voies" : r.lanes.length > 1 ? "En parallèle des autres voies" : "Ajoute une voie pour traiter en parallèle"} · ${mods.length || "aucun"} moteur${mods.length > 1 ? "s" : ""}</small></h3>`;
    const row = document.createElement("div"); row.className = "mods";
    if (!mods.length) row.insertAdjacentHTML("beforeend", `<span class="hint" style="margin:0">${post ? "Rien après le mélange." : "Son direct (voie sèche)."}</span>`);
    mods.forEach((m, k) => {
      const e = E.get(m.engine), b = document.createElement("span"); b.className = "mod";
      b.innerHTML = `<i class="led${m.on ? " on" : ""}"></i><b>${esc(e.name)}</b>`;
      const mv = document.createElement("span"); mv.className = "mv";
      const swap = (d) => change(() => { const other = mods[k + d]; if (!other) return; const a = D.data.modules.indexOf(m), z = D.data.modules.indexOf(other); [D.data.modules[a], D.data.modules[z]] = [D.data.modules[z], D.data.modules[a]]; }, { structural: true });
      mv.append(button("←", () => swap(-1), ""), button("→", () => swap(1), ""), button("⏻", () => change(() => { m.on = !m.on; }), ""), button("×", () => change(() => {
        D.data.modules.splice(D.data.modules.indexOf(m), 1); for (const c of D.data.controls) c.links = c.links.filter((l) => l.m !== m.id);
      }, { structural: true }), ""));
      const to = selectEl([...r.lanes.map((_, q) => [q, "→ Voie " + LANES[q]]), [-1, "→ Sortie"]], m.lane ?? 0, (v) => change(() => { m.lane = Number(v); }, { structural: true }));
      to.title = "Changer de voie";
      b.append(mv); row.append(b, to);
    });
    const add = selectEl([["", "+ moteur"], ...E.list.map((e) => [e.id, e.name])], "", (v) => { if (v) change(() => { const m = mod(v); m.lane = post ? -1 : i; D.data.modules.push(m); }, { structural: true }); });
    row.append(add);
    const mix = document.createElement("div"); mix.className = "mix";
    if (post) {
      mix.append(slider("Mix global", r.mix, 0, 100, 1, (v) => Math.round(v) + " %", (v) => { r.mix = v; }),
        slider("Volume", r.out, -24, 12, 0.1, dB, (v) => { r.out = v; }));
    } else {
      mix.append(slider("Volume", lane.gain, -36, 12, 0.1, dB, (v) => { lane.gain = v; }),
        slider("Pano", lane.pan, -100, 100, 1, (v) => (Math.abs(v) < 1 ? "centre" : (v < 0 ? "G " : "D ") + Math.round(Math.abs(v))), (v) => { lane.pan = v; }));
      const on = document.createElement("input"); on.type = "checkbox"; on.checked = lane.on !== false;
      on.onchange = () => change(() => { lane.on = on.checked; });
      const l = document.createElement("span"); l.textContent = "Marche";
      mix.append(l, on, document.createElement("span"));
      if (r.lanes.length > 1) {
        const del = button("Retirer la voie", () => change(() => {
          r.lanes.splice(i, 1);
          for (const m of D.data.modules) if ((m.lane ?? 0) === i) m.lane = 0; else if (m.lane > i) m.lane--;
          for (const c of D.data.controls) c.links = c.links.flatMap((l) => {
            const k = l.m === "routing" && /^lane(\d)\.(.+)$/.exec(l.p); if (!k) return [l];
            const n = Number(k[1]); return n === i ? [] : [n > i ? { ...l, p: `lane${n - 1}.${k[2]}` } : l];
          });
        }, { structural: true }), "btn danger");
        del.style.cssText = "grid-column:1/-1;justify-self:start;padding:6px 10px;font-size:12px"; mix.append(del);
      }
    }
    card.append(row, mix);
    return card;
  }
  function matrix() {
    const ctls = D.data.controls.filter((c) => !["text", "meter"].includes(c.kind));
    const groups = [...D.data.modules.map((m, i) => ({ id: m.id, name: `${i + 1}. ${E.get(m.engine).name}`, cols: targetsOf(m.id) })), { id: "routing", name: "Routing", cols: targetsOf("routing") }];
    const wrap = document.createElement("div"); wrap.className = "matrix-wrap";
    wrap.innerHTML = `<h2 style="margin:0 0 4px;font:600 11px/1 var(--f-mono);letter-spacing:.12em;text-transform:uppercase;color:var(--haze)">Matrice : commandes → réglages</h2>
      <p class="hint" style="margin:0 0 10px">Une case : la commande de la ligne pilote le réglage de la colonne. Clic sur une case vide : relier ; sur une case reliée : la régler (bornes, sens) ; un second clic : la retirer. Hachurée : sens inversé.</p>`;
    if (!ctls.length) { wrap.insertAdjacentHTML("beforeend", '<p class="hint">Pose d\'abord des commandes sur la façade.</p>'); return wrap; }
    const t = document.createElement("table"); t.className = "matrix";
    t.innerHTML = `<thead><tr><th></th>${groups.map((g) => `<th class="mod-h" colspan="${g.cols.length}">${esc(g.name)}</th>`).join("")}</tr>
      <tr><th></th>${groups.map((g) => g.cols.map(([, name]) => `<th class="p">${esc(name)}</th>`).join("")).join("")}</tr></thead>`;
    const body = document.createElement("tbody");
    for (const c of ctls) {
      const tr = document.createElement("tr");
      tr.innerHTML = `<th>${esc(c.label || KINDS[c.kind].label)} <small style="color:var(--muted)">${esc(KINDS[c.kind].label)}</small></th>`;
      for (const g of groups) for (const [p] of g.cols) {
        const td = document.createElement("td"), b = document.createElement("button"); b.type = "button";
        const l = c.links.find((x) => x.m === g.id && x.p === p);
        const isCur = cur && cur.c === c.id && cur.m === g.id && cur.p === p;
        b.className = (l ? (l.lo > l.hi ? "inv" : "on") : "") + (isCur ? " cur" : "");
        b.title = `${c.label || KINDS[c.kind].label} → ${g.name} · ${g.cols.find(([id]) => id === p)[1]}`;
        b.onclick = () => {
          if (!l) { change(() => { c.links.push(targetLink(g.id, p)); }); cur = { c: c.id, m: g.id, p }; render(); }
          else if (isCur) { change(() => { c.links.splice(c.links.indexOf(l), 1); }); cur = null; render(); }
          else { cur = { c: c.id, m: g.id, p }; render(); }
        };
        td.append(b); tr.append(td);
      }
      body.append(tr);
    }
    t.append(body); wrap.append(t);
    const c = cur && D.data.controls.find((x) => x.id === cur.c), l = c && c.links.find((x) => x.m === cur.m && x.p === cur.p);
    if (l) {
      const ed = document.createElement("div"), prm = paramOf(l); ed.className = "cell-edit";
      const g = groups.find((x) => x.id === l.m);
      ed.insertAdjacentHTML("beforeend", `<b>${esc(c.label || KINDS[c.kind].label)} → ${esc(g ? g.name : "")} · ${esc((g?.cols.find(([id]) => id === l.p) || ["", ""])[1])}</b>`);
      if (prm && prm.choices) {
        const opts = prm.choices.map((x, i) => [i, x]);
        const a = document.createElement("label"); a.append("Au minimum", selectEl(opts, l.lo, (v) => change(() => { l.lo = Number(v); })));
        const z = document.createElement("label"); z.append("Au maximum", selectEl(opts, l.hi, (v) => change(() => { l.hi = Number(v); })));
        ed.append(a, z);
      } else if (prm) {
        const num = (key, label) => { const x = document.createElement("label"); x.append(label, inp("number", Math.round(l[key] * 100) / 100, (v) => change(() => { l[key] = clamp(v, prm.min, prm.max); }), { min: prm.min, max: prm.max, step: "any" })); return x; };
        ed.append(num("lo", "Au minimum"), num("hi", "Au maximum"));
        ed.insertAdjacentHTML("beforeend", `<span class="hint" style="margin:0">De ${esc(E.format(prm, l.lo))} à ${esc(E.format(prm, l.hi))}</span>`);
      } else ed.insertAdjacentHTML("beforeend", '<span class="hint" style="margin:0">Marche / arrêt : allumé quand la commande dépasse la moitié.</span>');
      if (prm) ed.append(button("Inverser le sens", () => change(() => { [l.lo, l.hi] = [l.hi, l.lo]; })));
      const pos = document.createElement("label"); pos.append("Position de la commande", inp("range", c.value, (v) => { c.value = v; audio.apply(c); renderFace(); queueSave(); }, { min: 0, max: 1, step: 0.001 }));
      ed.append(pos, button("Retirer", () => { change(() => { c.links.splice(c.links.indexOf(l), 1); }); cur = null; render(); }, "btn danger"));
      wrap.append(ed);
    }
    return wrap;
  }
  function routingView() {
    const box = document.getElementById("routing"), r = routing();
    box.innerHTML = "";
    const tools = document.createElement("div"); tools.className = "rt-tools";
    const add = button("+ Voie parallèle", () => change(() => { r.lanes.push({ gain: 0, pan: 0, on: true }); }, { structural: true }));
    add.disabled = r.lanes.length >= 4;
    tools.append(add);
    tools.insertAdjacentHTML("beforeend", '<span class="hint" style="margin:0">L\'entrée part dans chaque voie en même temps ; les voies se mélangent, passent dans la Sortie, puis le Mix global dose le son traité contre le son d\'origine. Le plugin compense la latence de chaque voie.</span>');
    const lanes = document.createElement("div"); lanes.className = "lanes";
    const list = document.createElement("div"); list.className = "lane-list";
    r.lanes.forEach((_, i) => list.append(laneCard(i)));
    list.append(laneCard(-1));
    lanes.insertAdjacentHTML("beforeend", '<div class="io">ENTRÉE</div>'); lanes.append(list); lanes.insertAdjacentHTML("beforeend", '<div class="io">SORTIE</div>');
    box.append(tools, lanes, matrix());
  }

  return { knobs, looks, ia, routing: routingView, applyBrief, LOOKS };
})();
