// Le décor des fêtes du site : une guirlande en haut de page et quelques flocons, du 24 décembre au 1er janvier. Chargé par
// /api/announce.js (server/src/noel.js) pendant ces jours-là seulement, une fois la page affichée. Rien ne bouge dans la page
// (tout est posé hors du flux, sans prendre de place ni de clic ; la guirlande pend sous le menu, derrière les textes et les boutons) ; la neige tombe une vingtaine de secondes puis s'arrête
// pour de bon, se tait dans un onglet caché, et n'est pas lancée si le visiteur a réduit les animations ou économise ses données.
(function () {
  "use strict";
  var path = location.pathname.replace(/\.html$/, "").replace(/\/$/, "");
  // Les pages publiques seulement : les outils (CUT, Cockpit, CLOUD…) gardent toute la machine pour eux.
  if (!/^(|\/index|\/onirique|\/boutique(\/.*)?|\/abonnement|\/outils|\/tutoriels|\/mix-master|\/credits|\/compte|\/support)$/.test(path)) return;
  if (document.querySelector(".fetes-guirlande")) return;
  compteur(window.ONIRIQUE_CADEAU);

  // Le compteur du cadeau, en bas à gauche : hors du flux, fermable, un seul texte changé par seconde. Il ne dit pas ce
  // qu'est le cadeau ; son lien passe par la fiche de RISER, que le serveur renvoie vers le remplaçant une fois l'heure passée.
  function compteur(fin) {
    if (!fin) return;
    var CLOSED = "onirique.cadeau.ferme", ouvert = Date.now() - fin > 90000, timer = 0, digits;
    try { if (localStorage.getItem(CLOSED) === (ouvert ? "2" : "1")) return; } catch (e) {}
    var css = document.createElement("style");
    css.textContent = ".fetes-cadeau{position:fixed;left:16px;bottom:calc(16px + env(safe-area-inset-bottom));z-index:55;display:flex;align-items:center;height:44px;border-radius:14px;"
      + "border:1px solid rgba(255,236,238,.14);background:rgba(18,10,12,.94);color:#f3e9ea;font:500 11px var(--f-mono,ui-monospace,monospace);letter-spacing:.08em;text-transform:uppercase;white-space:nowrap;contain:layout paint}"
      + ".fetes-cadeau .face{display:flex;align-items:center;gap:10px;height:100%;padding-left:14px;color:inherit;text-decoration:none}"
      + ".fetes-cadeau i{width:14px;height:14px;border-radius:2px;background:linear-gradient(#f2c14e,#f2c14e) center/2px 100% no-repeat,linear-gradient(#f2c14e,#f2c14e) 0 5px/100% 2px no-repeat,#e5384a}"
      + ".fetes-cadeau b{font-weight:500;font-size:14px;letter-spacing:.03em;color:#fff;font-variant-numeric:tabular-nums}"
      + ".fetes-cadeau button{all:unset;box-sizing:border-box;width:40px;height:44px;text-align:center;font-size:18px;color:#c9b8ba;cursor:pointer}"
      + ".fetes-cadeau button:hover{color:#fff}.fetes-cadeau a:focus-visible,.fetes-cadeau button:focus-visible{outline:2px solid #fff;outline-offset:-4px;border-radius:12px}"
      + "@media print{.fetes-cadeau{display:none}}";
    document.head.appendChild(css);
    var el = document.createElement("div"), close = document.createElement("button");
    el.className = "fetes-cadeau";
    close.type = "button"; close.textContent = "×"; close.setAttribute("aria-label", "Fermer");
    close.onclick = function () { clearTimeout(timer); el.remove(); try { localStorage.setItem(CLOSED, ouvert ? "2" : "1"); } catch (e) {} };
    el.appendChild(close);
    function face(tag, text) {
      var f = document.createElement(tag), t = document.createElement("span"), old = el.querySelector(".face");
      f.className = "face"; t.textContent = text; f.appendChild(document.createElement("i")); f.appendChild(t);
      if (old) old.remove();
      el.insertBefore(f, close); return f;
    }
    function pret() { ouvert = true; face("a", "Ton cadeau est là").href = "/boutique/onirique-riser"; }
    function deux(n) { return (n < 10 ? "0" : "") + n; }
    function tic() {
      clearTimeout(timer);
      var ms = fin - Date.now(), s = Math.max(0, Math.ceil(ms / 1000));
      // Le serveur ouvre le cadeau dans la minute, et la boutique est gardée une minute : on laisse passer les deux.
      if (ms < -90000) return pret();
      if (!document.hidden) digits.textContent = deux(Math.floor(s / 3600)) + ":" + deux(Math.floor(s / 60) % 60) + ":" + deux(s % 60);
      timer = setTimeout(tic, ms > 0 ? ms % 1000 || 1000 : 5000);
    }
    if (ouvert) pret();
    else {
      digits = document.createElement("b"); digits.setAttribute("data-no-translate", "");
      face("span", "Cadeau de Noël").appendChild(digits); tic();
      document.addEventListener("visibilitychange", function () { if (!ouvert && el.isConnected && !document.hidden) tic(); });
    }
    document.body.appendChild(el);
  }
  var calm = matchMedia("(prefers-reduced-motion: reduce)").matches, save = navigator.connection && navigator.connection.saveData;

  // La guirlande : trois calques répétés (le fil, deux groupes d'ampoules), dessinés ici en SVG, sans autre requête.
  var POS = [[20, "e5384a", 0], [60, "f2c14e", 1], [100, "2fbf71", 0], [140, "fff1d6", 1], [180, "e5384a", 0], [220, "f2c14e", 1]];
  function bulb(x, c, lit) {
    var u = x % 120 / 120, t = 3 + 52 * u * (1 - u);
    var drop = '<path d="M' + x + " " + (t + 3).toFixed(1) + 'c3.4 2.2 4 5.6 2.6 8.4c-1 1.9-4.2 1.9-5.2 0c-1.4-2.8-.8-6.2 2.6-8.4z" fill="#' + c + '"';
    return lit ? '<circle cx="' + x + '" cy="' + (t + 8).toFixed(1) + '" r="13" fill="url(#g' + c + ')"/>' + drop + "/>"
      : '<rect x="' + (x - 2) + '" y="' + (t - 1).toFixed(1) + '" width="4" height="4.5" rx="1" fill="#3a2a2d"/>' + drop + ' opacity=".35"/>';
  }
  function layer(body, defs) {
    return 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="40" viewBox="0 0 240 40">' + (defs || "") + body + "</svg>") + '")';
  }
  function lights(group) {
    var mine = POS.filter(function (p) { return p[2] === group; }), done = {};
    return layer(mine.map(function (p) { return bulb(p[0], p[1], 1); }).join(""), "<defs>" + mine.map(function (p) {
      if (done[p[1]]) return ""; done[p[1]] = 1;
      return '<radialGradient id="g' + p[1] + '"><stop offset="0" stop-color="#' + p[1] + '" stop-opacity=".55"/><stop offset="1" stop-color="#' + p[1] + '" stop-opacity="0"/></radialGradient>';
    }).join("") + "</defs>");
  }
  var box = document.createElement("div");
  box.className = "fetes-guirlande"; box.setAttribute("aria-hidden", "true");
  var head = document.querySelector("header"), under = head ? Math.max(0, Math.round(head.getBoundingClientRect().bottom + scrollY)) : 0;
  if (under > 160) under = 0;
  box.style.cssText = "position:absolute;top:" + under + "px;left:0;right:0;height:28px;z-index:-1;pointer-events:none;overflow:hidden;contain:strict";
  var sheets = [layer('<path d="M0 3Q60 29 120 3Q180 29 240 3" fill="none" stroke="#1d3a2a" stroke-width="1.6"/>' + POS.map(function (p) { return bulb(p[0], p[1], 0); }).join("")), lights(0), lights(1)]
    .map(function (image) {
      var i = document.createElement("i");
      i.style.cssText = "position:absolute;inset:0;background:center top/168px 28px repeat-x"; i.style.backgroundImage = image;
      box.appendChild(i); return i;
    });
  document.body.appendChild(box);
  if (box.animate && !calm) {
    box.animate([{ transform: "translateY(-30px)" }, { transform: "none" }], { duration: 800, easing: "cubic-bezier(.2,1.4,.3,1)" });
    [[sheets[1], 700], [sheets[2], 950]].forEach(function (s) {
      s[0].animate([{ opacity: 0 }, { opacity: 1 }], { delay: s[1], duration: 260, easing: "steps(3)", fill: "backwards" });
      s[0].animate([{ opacity: 1 }, { opacity: 0.3 }, { opacity: 1 }], { delay: s[1] + 1200, duration: 1700, iterations: 4, easing: "ease-in-out" });
    });
  }
  if (calm || save) return;

  // La neige : des flocons préparés une fois, 30 images par seconde, moins nombreux sur un téléphone.
  var canvas = document.createElement("canvas"), x = canvas.getContext("2d");
  if (!x) return;
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:98;pointer-events:none";
  var w = 0, h = 0, flakes = [], last = 0, start = 0, slow = 0, seen = 0;
  function size() { w = canvas.width = innerWidth; h = canvas.height = innerHeight; }
  size(); addEventListener("resize", size);
  var dot = document.createElement("canvas"); dot.width = dot.height = 24;
  var c = dot.getContext("2d"), g = c.createRadialGradient(12, 12, 0, 12, 12, 12);
  g.addColorStop(0, "rgba(255,248,249,1)"); g.addColorStop(0.3, "rgba(255,244,246,.8)"); g.addColorStop(1, "rgba(255,244,246,0)");
  c.fillStyle = g; c.fillRect(0, 0, 24, 24);
  for (var n = w < 700 ? 22 : 46; n--;) { var z = Math.random(); flakes.push({ x: Math.random(), y: -Math.random() * 0.9, d: 3 + z * 6, v: 26 + z * 46, s: Math.random() * 6.28, a: 0.3 + z * 0.45 }); }
  document.body.appendChild(canvas);
  function end() { removeEventListener("resize", size); canvas.remove(); }
  function tick(t) {
    if (!start) start = t;
    if (last && t - last < 30) return requestAnimationFrame(tick);
    var gap = last ? (t - last) / 1000 : 0.033, dt = Math.min(0.06, gap), over = t - start > 20000; last = t;
    // Un appareil qui peine (deux secondes sous 18 images par seconde) : la neige s'arrête.
    if (gap < 0.5) { if (gap > 0.055) slow++; if (++seen === 40) { if (slow > 24) return end(); seen = slow = 0; } }
    x.clearRect(0, 0, w, h);
    for (var i = flakes.length; i--;) {
      var f = flakes[i]; f.y += f.v * dt / h; f.s += dt;
      if (f.y > 1.03) { if (over) { flakes.splice(i, 1); continue; } f.y = -0.03; f.x = Math.random(); }
      x.globalAlpha = f.a; x.drawImage(dot, (f.x + Math.sin(f.s) * 0.012) * w, f.y * h, f.d, f.d);
    }
    if (flakes.length) requestAnimationFrame(tick); else end();
  }
  requestAnimationFrame(tick);
})();
