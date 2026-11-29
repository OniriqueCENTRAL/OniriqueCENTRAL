// Le bandeau d'annonce du site (réglé en direct dans le panel admin), au-dessus de l'en-tête, qu'on peut fermer.
// Chargé dans <head> : le dernier bandeau connu est posé dès que la page commence, avant son premier affichage.
// Posé après coup, il faisait descendre toute la page sous les yeux du visiteur.
// site-nav.js transmet ensuite la réponse du serveur, qui confirme, change ou retire le bandeau :
//   OniriqueAnnounce(annonce ou null)
// Un nouveau texte a un nouveau numéro : il réapparaît chez ceux qui avaient fermé le précédent.
(() => {
  const KEY = "onirique.announce", CLOSED = "onirique.announce.closed";
  const style = document.createElement("style");
  style.textContent = `
.sn-announce { position: relative; z-index: 60; display: flex; align-items: center; justify-content: center; gap: 12px; padding: 10px 48px; font: 600 14px/1.4 var(--f-body, system-ui); text-align: center; }
.sn-announce p { margin: 0; display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 16px; }
.sn-announce span { letter-spacing: .02em; }
.sn-announce a { color: inherit; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; white-space: nowrap; }
.sn-announce-x { position: absolute; right: 10px; top: 50%; transform: translateY(-50%); width: 32px; height: 32px; border: 0; border-radius: 999px; background: rgba(0,0,0,.18); color: inherit; font: 400 20px/1 var(--f-body, system-ui); cursor: pointer; }
.sn-announce.tone-ember { background: linear-gradient(90deg, rgb(var(--acc-lo, 122,13,28)), rgb(var(--acc, 229,56,74)) 60%, rgb(var(--acc-lo, 122,13,28))); color: #fff; }
.sn-announce.tone-gold { background: linear-gradient(90deg, #b8862b, #f2c46d 55%, #b8862b); color: #1a0d02; }
.sn-announce.tone-calm { background: var(--deep-2, #2a0a0e); color: var(--mist, #f6eeee); border-bottom: 1px solid var(--line, rgba(255,210,214,.16)); }`;
  document.head.append(style);

  const closed = (a) => { try { return localStorage.getItem(CLOSED) === a.id; } catch { return false; } };
  const make = (tag, props) => Object.assign(document.createElement(tag), props);

  function build(a) {
    const bar = make("div", { className: "sn-announce tone-" + (a.tone || "ember") });
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Annonce");
    const body = make("p", {});
    body.append(make("span", { textContent: a.text }));
    if (a.link) body.append(make("a", { href: a.link, textContent: (a.linkLabel || "Voir") + " →" }));
    const close = make("button", { type: "button", className: "sn-announce-x", textContent: "×", title: "Fermer l'annonce" });
    close.setAttribute("aria-label", "Fermer l'annonce");
    close.onclick = () => { try { localStorage.setItem(CLOSED, a.id); } catch { /* stockage fermé */ } bar.remove(); };
    bar.append(body, close);
    return bar;
  }

  function place(a) {
    document.querySelector(".sn-announce")?.remove();
    if (!a || !a.text || (a.endsAt && a.endsAt < Date.now()) || closed(a)) return;
    const bar = build(a);
    if (document.body) { document.body.prepend(bar); return; }
    // <body> n'existe pas encore : posé dès qu'il apparaît, avant le premier affichage.
    new MutationObserver((_, observer) => {
      if (!document.body) return;
      observer.disconnect();
      document.body.prepend(bar);
    }).observe(document.documentElement, { childList: true });
  }

  let known = null;
  try { known = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { /* stockage fermé : rien de connu */ }
  place(known);

  window.OniriqueAnnounce = (a) => {
    a = a || null;
    try { localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* stockage fermé */ }
    if (JSON.stringify(a) !== JSON.stringify(known)) { known = a; place(a); }
  };
})();

// La fenêtre « nouveauté » (réglée dans le panel admin) : une fois par visiteur et par nouveauté, à l'ouverture du site.
//   OniriquePopup(nouveauté ou null)  — appelée par /api/announce.js puis par site-nav.js (/api/site)
(() => {
  const SEEN = "onirique.popup.seen";
  let done = false;
  const seen = (id) => { try { return localStorage.getItem(SEEN) === id; } catch { return true; } };
  const make = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(Boolean)); return n; };
  const style = document.createElement("style");
  style.textContent = `
.np-back { position: fixed; inset: 0; z-index: 10000; display: grid; place-items: center; padding: 20px; background: rgba(5,3,4,.62); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); opacity: 0; transition: opacity .35s ease; }
.np-back.in { opacity: 1; }
.np-card { position: relative; width: min(460px, 100%); max-height: calc(100vh - 40px); overflow: auto; border-radius: 24px; border: 1px solid rgba(255,210,214,.16); background: linear-gradient(160deg, rgba(255,255,255,.07), rgba(255,255,255,.02)), #120a0c; box-shadow: 0 30px 80px rgba(0,0,0,.6), 0 0 60px rgba(var(--acc, 229,56,74),.18); color: var(--mist, #f6eeee); text-align: center; transform: translateY(14px) scale(.98); transition: transform .45s cubic-bezier(.2,.8,.2,1); }
.np-back.in .np-card { transform: none; }
.np-img { display: block; width: 100%; aspect-ratio: 16 / 10; object-fit: cover; border-bottom: 1px solid rgba(255,210,214,.12); }
.np-body { padding: 26px 28px 28px; display: grid; gap: 12px; justify-items: center; }
.np-kicker { padding: 7px 14px; border-radius: 999px; background: linear-gradient(180deg, rgba(var(--acc, 229,56,74),.6), rgba(var(--acc-lo, 122,13,28),.6)); border: 1px solid rgba(255,140,150,.5); font: 600 11px/1 var(--f-mono, monospace); letter-spacing: .16em; text-transform: uppercase; color: #fff; }
.np-title { margin: 4px 0 0; font: 800 clamp(24px, 6vw, 32px)/1.1 var(--f-display, system-ui); letter-spacing: .02em; }
.np-text { margin: 0; color: var(--haze, #a88f92); font: 500 15px/1.55 var(--f-body, system-ui); }
.np-cta { margin-top: 8px; display: inline-flex; align-items: center; gap: 8px; padding: 13px 24px; border-radius: 999px; background: linear-gradient(180deg, rgb(var(--acc, 229,56,74)), rgb(var(--acc-lo, 122,13,28))); color: #fff; font: 700 14px/1 var(--f-body, system-ui); letter-spacing: .04em; text-decoration: none; box-shadow: 0 10px 30px rgba(var(--acc, 229,56,74),.35); }
.np-later { border: 0; background: none; color: var(--haze, #a88f92); font: 500 13px/1 var(--f-body, system-ui); cursor: pointer; padding: 6px; }
.np-x { position: absolute; top: 12px; right: 12px; width: 36px; height: 36px; border-radius: 999px; border: 1px solid rgba(255,255,255,.14); background: rgba(0,0,0,.45); color: #fff; font: 400 22px/1 system-ui; cursor: pointer; }
@media (prefers-reduced-motion: reduce) { .np-back, .np-card { transition: none; } }`;
  document.head.append(style);

  // Les soldes (server/src/soldes.js) : une carte à part. Une façade de rack rouge porte un VU-mètre dont l'aiguille monte
  // jusqu'à la remise pendant que le pourcentage compte ; à côté, le temps qui reste et quelques prix barrés.
  // Sans animation pour qui les a coupées dans son système.
  const saleStyle = document.createElement("style");
  saleStyle.textContent = `
.bf-card { position: relative; width: min(900px, 100%); max-height: calc(100vh - 32px); max-height: calc(100dvh - 32px); overflow: auto; display: grid; grid-template-columns: 1.08fr 1fr; border-radius: 14px; background: #0d0809; color: #f6eeee; box-shadow: 0 40px 110px rgba(0,0,0,.75); transform: translateY(22px) scale(.97); transition: transform .5s cubic-bezier(.2,.8,.2,1); }
.np-back.in .bf-card { transform: none; }
.bf-face { position: relative; display: flex; flex-direction: column; justify-content: center; gap: 30px; padding: 56px 34px 34px; background: repeating-linear-gradient(90deg, rgba(255,255,255,.018) 0 1px, transparent 1px 3px), linear-gradient(180deg, #b01c30 0, #971527 45%, #5f0a16 100%); box-shadow: inset 0 2px 0 rgba(255,190,190,.45), inset -3px 0 0 rgba(0,0,0,.35); }
.bf-face > i { position: absolute; width: 14px; height: 14px; border-radius: 50%; background: linear-gradient(#cfc6c2, #7d7370); box-shadow: 0 2px 3px rgba(0,0,0,.55), inset 0 1px 0 #fff; transform: rotate(var(--r)); }
.bf-face > i::before { content: ""; position: absolute; left: 2px; right: 2px; top: 6px; height: 2px; background: #2b2423; }
.bf-name { position: absolute; top: 24px; left: 34px; margin: 0; font: 800 15px/1 var(--f-display, system-ui); }
.bf-vu { display: block; width: 100%; height: auto; border-radius: 8px; box-shadow: 0 0 0 8px #17100f, 0 0 0 9px rgba(255,255,255,.18), 0 10px 22px 6px rgba(0,0,0,.45); }
.bf-needle { transform-origin: 200px 236px; transform: rotate(-50deg); }
.np-back.in .bf-needle { transform: rotate(50deg); transition: transform 1.15s cubic-bezier(.3,1.45,.45,1) .45s; }
.bf-big { margin: 0 -24px 0 -28px; font: 900 clamp(84px, 11.8vw, 128px)/1 var(--f-display, system-ui); letter-spacing: -.05em; text-align: center; white-space: nowrap; color: #f6eeee; text-shadow: 0 2px 0 #b9a6a6, 0 4px 0 #7d6a6b, 0 6px 0 #4a3a3b, 0 18px 20px rgba(0,0,0,.6); font-variant-numeric: tabular-nums; }
.bf-body { display: grid; align-content: center; gap: 15px; padding: 30px 34px 16px; text-align: left; }
.bf-title { margin: 0; padding-right: 28px; font: 800 25px/1.2 var(--f-display, system-ui); text-wrap: balance; }
.bf-text { margin: -6px 0 0; color: #cdb8bb; font: 400 15px/1.5 var(--f-body, system-ui); }
.bf-clock { display: flex; gap: 22px; }
.bf-clock span { font: 800 34px/1 var(--f-display, system-ui); font-variant-numeric: tabular-nums; }
.bf-clock small { display: block; margin-top: 6px; font: 400 13px/1 var(--f-body, system-ui); color: #cdb8bb; }
.bf-deals { display: grid; margin: 0; padding: 0; list-style: none; border-top: 1px solid #3a1c20; }
.bf-deals li { display: grid; grid-template-columns: 60px 1fr auto; align-items: center; gap: 14px; padding: 7px 0; border-bottom: 1px solid #3a1c20; }
.bf-deals img { width: 60px; height: 40px; object-fit: cover; object-position: top; border-radius: 4px; background: #1a080a; }
.bf-deals a { color: inherit; text-decoration: none; font: 700 15px/1.25 var(--f-body, system-ui); }
.bf-deals a:hover { text-decoration: underline; text-underline-offset: 3px; }
.bf-deals .bf-price { text-align: right; white-space: nowrap; font: 700 16px/1.2 var(--f-body, system-ui); }
.bf-deals s { display: block; font: 400 13px/1.2 var(--f-body, system-ui); color: #b39a9d; }
.bf-cta { display: block; padding: 18px 20px; border-radius: 10px; background: #d32438; color: #fff; text-align: center; text-decoration: none; font: 800 17px/1.2 var(--f-display, system-ui); transition: background .15s; }
.bf-cta:hover { background: #e23a4d; }
.bf-body .np-later { justify-self: center; margin-top: -8px; color: #cdb8bb; font-size: 14px; }
.bf-card .np-x { z-index: 2; }
@media (max-width: 760px) {
  .bf-card { width: min(440px, 100%); grid-template-columns: 1fr; }
  .bf-face { padding: 46px 26px 0; gap: 16px; box-shadow: inset 0 2px 0 rgba(255,190,190,.45); }
  .bf-vu { width: min(250px, 100%); margin: 0 auto; }
  .bf-big { font-size: clamp(76px, 24vw, 104px); }
  .bf-body { padding: 28px 22px 18px; gap: 16px; }
  .bf-title { padding: 0; font-size: 22px; }
  .bf-clock span { font-size: 32px; }
  .bf-face > i:nth-of-type(n+3) { display: none; }
  .bf-name { top: 18px; }
  .bf-big { margin-bottom: -14px; }
  .bf-deals { order: 1; }
  .bf-body .np-later { order: 2; margin: 0; }
}
@media (prefers-reduced-motion: reduce) { .bf-card, .np-back.in .bf-needle { transition: none; } }`;
  document.head.append(saleStyle);
  const euros = (cents) => (cents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: cents % 100 ? 2 : 0 });

  // Le cadran, de 0 à `top` sur 100° : l'aiguille finit en butée sur la remise.
  function dial(top) {
    const at = (deg, r) => { const a = (deg - 90) * Math.PI / 180; return [200 + r * Math.cos(a), 236 + r * Math.sin(a)].map((v) => v.toFixed(1)); };
    const angle = (v) => -50 + v / top * 100;
    const arc = (a, b, r) => `M${at(angle(a), r)}A${r} ${r} 0 0 1 ${at(angle(b), r)}`;
    let marks = "";
    for (let i = 0; i <= 25; i++) {
      const v = top * i / 25, big = i % 5 === 0, color = i >= 20 ? "#c4172b" : "#231a14";
      const [x1, y1] = at(angle(v), 165), [x2, y2] = at(angle(v), big ? 181 : 173), [x, y] = at(angle(v), 196);
      marks += `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${color}" stroke-width="${big ? 3 : 1.6}"/>`;
      if (big) marks += `<text x="${x}" y="${y}" transform="rotate(${angle(v)} ${x} ${y})" text-anchor="middle" dominant-baseline="middle" font-size="${i === 25 ? 20 : 15}" font-weight="700" fill="${color}">${Math.round(v)}</text>`;
    }
    const box = make("div");
    box.innerHTML = `<svg class="bf-vu" viewBox="0 0 400 220" aria-hidden="true" style="font-family:var(--f-display,system-ui)">
<defs><radialGradient id="bf-paper" cx="50%" cy="112%" r="105%"><stop offset="0" stop-color="#fff3cf"/><stop offset=".55" stop-color="#f3e2b8"/><stop offset="1" stop-color="#cfb27c"/></radialGradient></defs>
<rect width="400" height="220" fill="url(#bf-paper)"/><path d="${arc(0, top * .8, 165)}" fill="none" stroke="#231a14" stroke-width="2.4"/><path d="${arc(top * .8, top, 169)}" fill="none" stroke="#c4172b" stroke-width="10"/>${marks}
<text x="200" y="142" text-anchor="middle" font-size="17" font-weight="800" fill="#231a14">BLACK FRIDAY</text><text x="200" y="162" text-anchor="middle" font-size="12.5" font-weight="600" fill="#5b4634" style="font-family:var(--f-body,system-ui)">réduction en %</text>
<g class="bf-needle"><path d="M204 238L204 64" stroke="#000" stroke-opacity=".16" stroke-width="5"/><path d="M200 236L200 59" stroke="#15100d" stroke-width="3.4"/></g><path d="M140 220a60 52 0 0 1 120 0z" fill="#1a1310"/><circle cx="200" cy="212" r="9" fill="#3a2d26"/></svg>`;
    return box.firstChild;
  }

  function saleCard(p, x, close) {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const top = Number((p.title.match(/(\d+)/) || [])[1]) || 0;
    const big = make("p", { className: "bf-big", textContent: `-${calm ? top : 0}%` });
    big.setAttribute("aria-label", p.title);
    // Le pourcentage compte avec l'aiguille.
    if (!calm && top) setTimeout(() => { const t0 = performance.now(); const step = (t) => { const k = Math.max(0, Math.min(1, (t - t0) / 800)); big.textContent = `-${Math.round(top * (1 - (1 - k) ** 3))}%`; if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); }, 1150);
    const unit = (label) => { const n = make("span", { textContent: "00" }); n.append(make("small", { textContent: label })); return n; };
    const parts = [unit("jours"), unit("h"), unit("min"), unit("s")];
    const tick = () => {
      const left = Math.max(0, Math.floor((p.endsAt - Date.now()) / 1000));
      const values = [Math.floor(left / 86400), Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60];
      values.forEach((v, i) => { parts[i].firstChild.nodeValue = String(v).padStart(2, "0"); });
      parts[0].hidden = !values[0];
      if (!left || !parts[0].isConnected && started) clearInterval(timer);
      started = started || parts[0].isConnected;
    };
    let started = false;
    const timer = p.endsAt ? setInterval(tick, 1000) : null;
    if (p.endsAt) tick();
    const deals = make("ul", { className: "bf-deals" }, ...(p.deals || []).map((d) => make("li", {},
      make("img", { src: d.image || "/assets/logo-small.png", alt: "", style: d.image ? "" : "object-fit:contain" }),
      make("a", { href: d.href || "/boutique/" + encodeURIComponent(d.slug), textContent: d.name, onclick: close }),
      make("span", { className: "bf-price" }, make("s", { textContent: euros(d.priceCents) }), euros(d.sale.priceCents)))));
    const cta = make("a", { className: "bf-cta", href: p.link || "/boutique", textContent: p.linkLabel || "Voir les offres" });
    // Déjà sur la page de la boutique : le bouton découvre les offres, sans recharger la page.
    cta.onclick = (e) => { if (/^\/boutique(\.html)?\/?$/.test(location.pathname)) { e.preventDefault(); close(); } };
    const screws = [["left:10px;top:10px", 20], ["right:10px;top:10px", -35], ["left:10px;bottom:10px", 70], ["right:10px;bottom:10px", 10]].map(([pos, r]) => make("i", { style: `${pos};--r:${r}deg` }));
    return make("div", { className: "bf-card" }, x,
      make("div", { className: "bf-face" }, ...screws, make("p", { className: "bf-name", textContent: "ONIRIQUE" }), dial(top || 50), big),
      make("div", { className: "bf-body" },
        make("h2", { className: "bf-title", textContent: "Dernier jour. Toute la boutique à moitié prix." }),
        p.text ? make("p", { className: "bf-text", textContent: p.text }) : null,
        p.endsAt ? make("div", { className: "bf-clock", role: "timer" }, ...parts) : null,
        deals, cta,
        make("button", { type: "button", className: "np-later", textContent: "Plus tard", onclick: close })));
  }

  // Les soldes ne s'ouvrent pas à l'arrivée sur le site : seulement quand le visiteur entre dans la boutique (la page
  // boutique ou la fiche d'un plugin), une fois par visiteur. Les autres nouveautés gardent l'ouverture du site.
  const inShop = () => /^\/boutique(\.html)?(\/|$)/.test(location.pathname);
  function show(p) {
    if (done || !p || !p.id || seen(p.id) || location.pathname.startsWith("/admin")) return;
    if (p.theme === "black-friday" && !inShop()) return;
    done = true;
    try { localStorage.setItem(SEEN, p.id); } catch { /* stockage fermé */ }
    const back = make("div", { className: "np-back" });
    back.setAttribute("role", "dialog");
    back.setAttribute("aria-modal", "true");
    back.setAttribute("aria-label", p.kicker || p.title);
    const close = () => { back.classList.remove("in"); setTimeout(() => back.remove(), 350); document.removeEventListener("keydown", onKey); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    const x = make("button", { type: "button", className: "np-x", textContent: "×", title: "Fermer" });
    x.setAttribute("aria-label", "Fermer");
    x.onclick = close;
    const card = p.theme === "black-friday" ? saleCard(p, x, close) : make("div", { className: "np-card" },
      x,
      p.image ? make("img", { className: "np-img", src: p.image, alt: p.title, loading: "eager" }) : null,
      make("div", { className: "np-body" },
        p.kicker ? make("span", { className: "np-kicker", textContent: p.kicker }) : null,
        make("h2", { className: "np-title", textContent: p.title }),
        p.text ? make("p", { className: "np-text", textContent: p.text }) : null,
        p.link ? make("a", { className: "np-cta", href: p.link, textContent: (p.linkLabel || "Voir") + " →" }) : null,
        make("button", { type: "button", className: "np-later", textContent: "Plus tard", onclick: close })));
    back.append(card);
    back.addEventListener("click", (e) => { if (e.target === back) close(); });
    document.addEventListener("keydown", onKey);
    const open = () => { document.body.append(back); requestAnimationFrame(() => requestAnimationFrame(() => back.classList.add("in"))); };
    // un court instant après l'ouverture de la page, pas en même temps que son premier affichage
    const later = () => setTimeout(open, 700);
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", later, { once: true }); else later();
  }
  window.OniriquePopup = (p) => show(p || null);
})();
