// Calendrier de l'Avent de la page d'accueil : la roue à tourner une fois par jour, du 1er au 24 décembre.
// Le serveur tire le gain (/api/avent/tourner) ; ici, on dessine la roue, on la fait tourner jusqu'à la case gagnée,
// et on montre les gains du compte (codes à entrer au paiement). Hors période, la section reste cachée.
// Sur la page, seule la moitié de la roue dépasse du bord droit ; un clic l'ouvre en entier, par-dessus la page.
(() => {
  const section = document.getElementById("avent");
  if (!section) return;
  const token = () => { try { return sessionStorage.getItem("onirique.token") || localStorage.getItem("onirique.token"); } catch { return null; } };
  const auth = () => (token() ? { Authorization: "Bearer " + token() } : {});
  const NS = "http://www.w3.org/2000/svg";
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter((c) => c !== null && c !== undefined));
    return node;
  };
  const svg = (tag, attrs = {}) => {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };
  const dateFr = (ms) => new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "long" }).replace(/^1 /, "1er ");

  document.head.append(el("style", { textContent: `
#avent { position: fixed; inset: 0; z-index: 95; overflow-y: auto; display: grid; align-items: center; padding: clamp(56px, 6vw, 80px) 0 32px;
  background: rgba(9, 8, 10, .86); backdrop-filter: blur(14px); opacity: 0; visibility: hidden; transition: opacity .35s, visibility .35s; }
#avent.open { opacity: 1; visibility: visible; }
#avent .av-grid { transform: translateX(18%) scale(.94); transition: transform .5s cubic-bezier(.2,.8,.2,1); }
#avent.open .av-grid { transform: none; }
#avent .av-close { position: fixed; top: 18px; right: 18px; width: 44px; height: 44px; border-radius: 50%; border: 1px solid var(--line);
  background: rgba(255,255,255,.04); color: var(--mist); font: 400 26px/1 var(--f-body); cursor: pointer; }
.av-peek { position: fixed; right: 0; top: 55%; z-index: 80; width: clamp(130px, 17vw, 230px); aspect-ratio: 1; padding: 0; border: 0; border-radius: 50%;
  background: none; cursor: pointer; transform: translate(50%, -50%); transition: transform .35s cubic-bezier(.2,.8,.2,1); }
.av-peek:hover, .av-peek:focus-visible { transform: translate(40%, -50%); }
.av-peek svg { width: 100%; height: 100%; display: block; animation: av-idle 40s linear infinite; filter: drop-shadow(0 0 30px rgba(var(--acc), .45)); }
.av-peek .av-tag { position: absolute; right: 100%; top: 50%; transform: translate(-10px, -50%); white-space: nowrap; padding: 8px 12px; border-radius: 999px;
  font: 600 12px/1 var(--f-mono); letter-spacing: .08em; text-transform: uppercase; color: var(--night); background: var(--mist); box-shadow: 0 0 24px rgba(var(--acc), .6); }
.av-peek .av-tag:empty { display: none; }
body.av-open .av-peek { transform: translate(100%, -50%); }
body.av-open { overflow: hidden; }
@keyframes av-idle { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .av-peek svg { animation: none; } }
#avent .av-grid { display: grid; grid-template-columns: minmax(280px, 460px) 1fr; gap: clamp(28px, 5vw, 72px); align-items: center; }
@media (max-width: 860px) { #avent .av-grid { grid-template-columns: 1fr; justify-items: center; } }
#avent .av-wheel { position: relative; width: 100%; max-width: 460px; aspect-ratio: 1; }
#avent .av-wheel svg.av-disc { width: 100%; height: 100%; display: block; transition: transform 5.2s cubic-bezier(.12,.72,.08,1); filter: drop-shadow(0 20px 60px rgba(var(--acc), .35)); }
#avent .av-pin { position: absolute; left: 50%; top: -6px; width: 30px; height: 40px; transform: translateX(-50%); z-index: 2;
  background: var(--mist); clip-path: polygon(0 0, 100% 0, 50% 100%); filter: drop-shadow(0 0 8px var(--ember)); }
#avent .av-hub { position: absolute; inset: 39%; border-radius: 50%; display: grid; place-items: center; z-index: 1;
  background: var(--night); border: 1px solid var(--line); box-shadow: 0 0 0 6px rgba(var(--acc), .18), inset 0 0 30px rgba(var(--acc), .25); }
#avent .av-hub .btn { padding: 12px 14px; font-size: 13px; }
#avent .av-side h2 { font-size: clamp(30px, 4vw, 52px); margin: 14px 0 12px; }
#avent .av-side .lede { color: var(--soft); max-width: 52ch; margin: 0 0 22px; }
#avent .av-days { display: grid; grid-template-columns: repeat(12, 1fr); gap: 6px; max-width: 460px; margin: 0 0 22px; }
#avent .av-days i { font: 500 11px/1 var(--f-mono); font-style: normal; aspect-ratio: 1; display: grid; place-items: center; border-radius: 6px;
  border: 1px solid var(--line); color: var(--muted); }
#avent .av-days i.won { background: rgba(var(--acc), .28); border-color: rgba(var(--acc), .6); color: var(--mist); }
#avent .av-days i.today { outline: 1px solid var(--mist); color: var(--mist); }
#avent .av-result { border: 1px solid rgba(var(--acc), .5); border-radius: 16px; padding: 18px 20px; margin: 0 0 20px; background: rgba(var(--acc), .08); }
#avent .av-result b { display: block; font: 700 22px/1.2 var(--f-display); margin-bottom: 6px; }
#avent .av-code { display: inline-flex; gap: 10px; align-items: center; font: 600 15px/1 var(--f-mono); letter-spacing: .08em; margin-top: 8px; }
#avent .av-code button { font: 500 12px/1 var(--f-body); color: var(--mist); background: none; border: 1px solid var(--line); border-radius: 999px; padding: 7px 12px; cursor: pointer; }
#avent .av-list { list-style: none; padding: 0; margin: 0 0 14px; display: grid; gap: 8px; font-size: 15px; color: var(--soft); }
#avent .av-list li { display: flex; flex-wrap: wrap; gap: 6px 14px; }
#avent .av-list .av-used { text-decoration: line-through; opacity: .6; }
#avent .av-odds { font-size: 13px; color: var(--muted); margin: 0; }
#avent .av-msg { color: var(--rose); margin: 0 0 14px; min-height: 1em; }
@media (prefers-reduced-motion: reduce) { #avent .av-wheel svg.av-disc { transition-duration: .01s; } }
` }));

  let state = null, spinning = false, turn = 0;
  const wheel = el("div", { className: "av-wheel" });
  const side = el("div", { className: "av-side" });
  const closer = el("button", { type: "button", className: "av-close", ariaLabel: "Fermer", textContent: "×" });
  section.append(closer, el("div", { className: "wrap" }, el("div", { className: "av-grid" }, wheel, side)));
  const peek = el("button", { type: "button", className: "av-peek", ariaLabel: "Ouvrir la roue du calendrier de l'Avent" });
  const tag = el("span", { className: "av-tag" });
  const open = () => { section.classList.add("open"); document.body.classList.add("av-open"); closer.focus(); };
  const close = () => { if (spinning) return; section.classList.remove("open"); document.body.classList.remove("av-open"); peek.focus(); };
  peek.onclick = open;
  closer.onclick = close;
  section.addEventListener("click", (e) => { if (e.target === section) close(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && section.classList.contains("open")) close(); });

  function drawWheel(gains) {
    const n = gains.length, seg = 360 / n, R = 200;
    const disc = svg("svg", { viewBox: "-210 -210 420 420", class: "av-disc", role: "img", "aria-label": "Roue du calendrier de l'Avent" });
    const point = (deg, r) => [Math.sin(deg * Math.PI / 180) * r, -Math.cos(deg * Math.PI / 180) * r];
    disc.append(svg("circle", { r: R + 8, fill: "var(--deep)", stroke: "rgba(var(--acc), .55)", "stroke-width": 2 }));
    gains.forEach((g, i) => {
      const [x1, y1] = point(i * seg, R), [x2, y2] = point((i + 1) * seg, R);
      const big = g.chances <= 5; // les gros lots se voient
      disc.append(svg("path", { d: `M0 0 L${x1} ${y1} A${R} ${R} 0 0 1 ${x2} ${y2} Z`,
        fill: big ? "rgb(var(--acc))" : i % 2 ? "var(--deep-2)" : "rgb(var(--acc-lo))", stroke: "var(--night)", "stroke-width": 2 }));
      const label = svg("text", { transform: `rotate(${i * seg + seg / 2}) translate(0 ${-R * 0.62}) rotate(${i * seg + seg / 2 < 180 ? -90 : 90})`, "text-anchor": "middle",
        "dominant-baseline": "middle", fill: "var(--mist)", "font-family": "var(--f-display)", "font-weight": 700, "font-size": g.label.length > 6 ? 15 : 22 });
      label.textContent = g.label;
      disc.append(label);
    });
    for (let i = 0; i < n; i++) { const [x, y] = point(i * seg, R + 1); disc.append(svg("circle", { cx: x, cy: y, r: 4, fill: "var(--mist)" })); }
    return disc;
  }

  function render(result) {
    const s = state;
    side.replaceChildren();
    side.append(el("span", { className: "eyebrow", textContent: "Calendrier de l'Avent" }));
    const h2 = el("h2", {}, "Une roue par jour, ", el("em", { className: "dream", textContent: "jusqu'à Noël." }));
    side.append(h2, el("p", { className: "lede", textContent: "Du 1er au 24 décembre, tourne la roue une fois par jour : remises sur ton prochain plugin, un plugin offert pendant un mois, ou un plugin offert pour de bon." }));

    const won = new Set(s.tours.map((t) => t.jour));
    const today = +s.jour.slice(8);
    side.append(el("div", { className: "av-days", ariaHidden: "true" }, ...Array.from({ length: 24 }, (_, i) => {
      const d = `2026-12-${String(i + 1).padStart(2, "0")}`;
      return el("i", { className: [won.has(d) ? "won" : "", i + 1 === today ? "today" : ""].join(" "), textContent: i + 1 });
    })));

    if (result) {
      const box = el("div", { className: "av-result", role: "status" }, el("b", { textContent: result.label === "1 mois offert" ? "1 mois offert !" : `${result.label} !` }),
        result.licence ? `${result.licence.name} est à toi jusqu'au ${dateFr(result.licence.expiresAt)}. Il est déjà dans ton application ONIRIQUE CENTRAL.` : result.detail);
      if (result.code) box.append(el("br"), codeLine(result.code));
      side.append(box);
    }
    side.append(el("p", { className: "av-msg", id: "av-msg" }));

    const mine = s.tours.filter((t) => !result || t.jour !== s.jour);
    if (mine.length) {
      side.append(el("p", { className: "eyebrow", textContent: "Tes gains" }));
      side.append(el("ul", { className: "av-list" }, ...mine.map((t) => el("li", { className: t.used ? "av-used" : "" },
        el("span", { textContent: `${+t.jour.slice(8)} déc. · ${t.detail}` }),
        t.code ? codeLine(t.code, t.used ? "utilisé" : t.expiresAt ? `jusqu'au ${dateFr(t.expiresAt)}` : "") : null))));
    }
    side.append(el("p", { className: "av-odds", textContent: "Chances : " + s.gains.map((g) => `${g.label} (${g.chances} %)`).join(" · ") + ". Codes valables 30 jours, une fois, sur un plugin ONIRIQUE." }));
    hub();
    tag.textContent = !token() || !s.dejaTourne ? "Tourne la roue" : "";
  }

  function codeLine(code, note) {
    const copy = el("button", { type: "button", textContent: "Copier" });
    copy.onclick = () => navigator.clipboard?.writeText(code).then(() => { copy.textContent = "Copié"; });
    return el("span", { className: "av-code" }, code, copy, note ? el("small", { textContent: note, style: "font-family:var(--f-body);letter-spacing:0;color:var(--muted)" }) : null,
      el("a", { href: "boutique", textContent: "Boutique", style: "font:500 12px/1 var(--f-body);letter-spacing:0;color:var(--mist)" }));
  }

  function hub() {
    const center = wheel.querySelector(".av-hub");
    const s = state;
    let button;
    if (!token()) button = el("a", { className: "btn btn-primary", href: "compte?inscription=1", textContent: "Connexion" });
    else if (s.dejaTourne) button = el("span", { className: "eyebrow", textContent: "Demain", style: "font-size:11px" });
    else {
      button = el("button", { className: "btn btn-primary", type: "button", textContent: "Tourner" });
      button.onclick = spin;
    }
    center.replaceChildren(button);
  }

  async function spin() {
    if (spinning) return;
    spinning = true;
    const msg = document.getElementById("av-msg");
    msg.textContent = "";
    try {
      const response = await fetch("/api/avent/tourner", { method: "POST", headers: auth() });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "La roue s'est bloquée, réessaie dans un instant.");
      const seg = 360 / state.gains.length;
      const jitter = (Math.random() - 0.5) * seg * 0.6;
      turn += 360 * 6 + (360 - ((turn % 360) + data.index * seg + seg / 2) % 360) + jitter;
      const disc = wheel.querySelector(".av-disc");
      disc.style.transform = `rotate(${turn}deg)`;
      await new Promise((done) => { disc.addEventListener("transitionend", done, { once: true }); setTimeout(done, 5600); });
      turn -= jitter; // la prochaine fois, on repart du centre de la case
      state = await load();
      render(data);
    } catch (error) {
      msg.textContent = error.message;
    } finally {
      spinning = false;
    }
  }

  const load = () => fetch("/api/avent", { headers: auth() }).then((r) => (r.ok ? r.json() : null));

  load().then((s) => {
    if (!s || !s.ouvert) return;
    state = s;
    wheel.append(el("span", { className: "av-pin", ariaHidden: "true" }), drawWheel(s.gains), el("div", { className: "av-hub" }));
    peek.append(drawWheel(s.gains), tag);
    document.body.append(peek);
    render(null);
    section.hidden = false;
    if (location.hash === "#avent") open();
  }).catch(() => {});
  // Connexion faite ailleurs sur la page : on relit l'état du compte.
  document.addEventListener("onirique:account", () => { if (state) load().then((s) => { if (s) { state = s; render(null); } }); });
})();
