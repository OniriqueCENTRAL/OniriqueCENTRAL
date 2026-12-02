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
#avent .av-wheel svg.av-disc { width: 100%; height: 100%; display: block; filter: drop-shadow(0 20px 60px rgba(var(--acc), .35)); }
#avent .av-wheel.ready svg.av-disc { animation: av-sway 3.4s ease-in-out infinite; }
@keyframes av-sway { 0%, 100% { transform: rotate(-2.5deg); } 50% { transform: rotate(2.5deg); } }
#avent .av-pin { position: absolute; left: 50%; top: -10px; width: 34px; height: 46px; margin-left: -17px; z-index: 2; transform-origin: 50% 12%;
  background: linear-gradient(180deg, #fff, var(--mist) 60%, #d9c6c9); clip-path: polygon(0 0, 100% 0, 50% 100%); filter: drop-shadow(0 0 10px var(--ember)); }
#avent .av-hub { position: absolute; inset: 37%; border-radius: 50%; display: grid; place-items: center; z-index: 1; padding: 5px;
  background: var(--night); box-shadow: 0 0 0 4px rgba(var(--acc), .35), 0 10px 30px rgba(0,0,0,.6); }
#avent .av-spin { position: relative; width: 100%; height: 100%; border-radius: 50%; border: 0; padding: 0; cursor: pointer; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 6px; color: #fff; text-decoration: none; text-align: center;
  font: 800 clamp(10px, 1.05vw, 13px)/1 var(--f-display); letter-spacing: .04em; text-transform: uppercase;
  text-box: trim-both cap alphabetic; /* centre les majuscules elles-mêmes, pas leur boîte (la police laisse plus d'air au-dessus) */
  background: radial-gradient(circle at 50% 30%, rgb(var(--acc-hi)), rgb(var(--acc)) 48%, rgb(var(--acc-lo)) 100%);
  box-shadow: inset 0 2px 0 rgba(255,255,255,.4), inset 0 -8px 16px rgba(0,0,0,.35), 0 0 34px rgba(var(--acc), .75);
  transition: transform .18s cubic-bezier(.2,1.6,.4,1), box-shadow .2s; }
#avent .av-spin small { font: 500 8px/1 var(--f-mono); letter-spacing: .14em; opacity: .85; text-box: trim-both cap alphabetic; }
#avent .av-spin::before, #avent .av-spin::after { content: ""; position: absolute; inset: -5px; border-radius: 50%; border: 2px solid rgba(var(--acc), .8);
  animation: av-ring 2.2s ease-out infinite; pointer-events: none; }
#avent .av-spin::after { animation-delay: 1.1s; }
@keyframes av-ring { from { transform: scale(1); opacity: .9; } to { transform: scale(1.6); opacity: 0; } }
#avent .av-spin:hover { transform: scale(1.07); box-shadow: inset 0 2px 0 rgba(255,255,255,.4), inset 0 -8px 16px rgba(0,0,0,.35), 0 0 50px rgba(var(--acc), 1); }
#avent .av-spin:active { transform: scale(.93); }
#avent .av-spin:disabled { cursor: default; transform: scale(.93); filter: saturate(.7) brightness(.85); }
#avent .av-spin:disabled::before, #avent .av-spin:disabled::after { animation: none; opacity: 0; }
#avent .av-wait { display: grid; gap: 6px; text-align: center; color: var(--mist); }
#avent .av-wait small { font: 500 9px/1.2 var(--f-mono); letter-spacing: .14em; text-transform: uppercase; color: var(--haze); }
#avent .av-wait b { font: 600 clamp(13px, 1.4vw, 17px)/1 var(--f-mono); letter-spacing: .04em; font-variant-numeric: tabular-nums; }
.av-bulb { fill: #ffe3e7; animation: av-blink 1.3s steps(1) infinite; }
.av-bulb.b2 { animation-delay: .65s; }
@keyframes av-blink { 50% { fill: rgb(var(--acc)); opacity: .5; } }
#avent .av-wheel.spinning .av-bulb { animation-duration: .24s; }
#avent .av-wheel.spinning .av-bulb.b2 { animation-delay: .12s; }
#avent .av-wheel.win .av-bulb { animation: av-flash .16s steps(1) infinite; }
#avent .av-wheel.win .av-bulb.b2 { animation-delay: .08s; }
@keyframes av-flash { 50% { fill: #fff; opacity: .2; } }
#avent .av-hit { animation: av-hit .45s ease-in-out 6 alternate; }
@keyframes av-hit { to { filter: brightness(1.8) saturate(1.3); } }
#avent .av-spark { position: absolute; left: 50%; top: 50%; width: 16px; height: 16px; margin: -8px; z-index: 3; pointer-events: none;
  clip-path: polygon(50% 0, 58% 42%, 100% 50%, 58% 58%, 50% 100%, 42% 58%, 0 50%, 42% 42%); }
#avent .av-result { animation: av-pop .7s cubic-bezier(.2,1.5,.4,1); }
@keyframes av-pop { from { opacity: 0; transform: translateY(12px) scale(.92); } }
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
#avent .av-admin { margin: 18px 0 0; padding: 14px 16px; border: 1px dashed rgba(var(--acc), .55); border-radius: 14px; font-size: 14px; color: var(--soft); }
#avent .av-admin .eyebrow { margin-bottom: 10px; }
#avent .av-admin .av-nums { display: flex; flex-wrap: wrap; gap: 8px 22px; margin-bottom: 8px; }
#avent .av-admin .av-nums b { display: block; font: 700 26px/1.1 var(--f-display); color: var(--mist); }
#avent .av-admin p { margin: 0; font-size: 13px; color: var(--muted); }
#avent .av-msg { color: var(--rose); margin: 0 0 14px; min-height: 1em; }
@media (prefers-reduced-motion: reduce) { #avent .av-wheel.ready svg.av-disc, .av-bulb, #avent .av-spin::before, #avent .av-spin::after { animation: none; } }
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
    const disc = svg("svg", { viewBox: "-222 -222 444 444", class: "av-disc", role: "img", "aria-label": "Roue du calendrier de l'Avent" });
    const point = (deg, r) => [Math.sin(deg * Math.PI / 180) * r, -Math.cos(deg * Math.PI / 180) * r];
    disc.append(svg("circle", { r: R + 18, fill: "var(--deep)", stroke: "rgba(var(--acc), .6)", "stroke-width": 2 }));
    const rot = svg("g", { class: "av-rot" });
    disc.append(rot);
    for (let i = 0; i < 28; i++) {
      const [x, y] = point(i * 360 / 28, R + 10);
      disc.append(svg("circle", { cx: x, cy: y, r: 4.2, class: i % 2 ? "av-bulb b2" : "av-bulb" }));
    }
    gains.forEach((g, i) => {
      const [x1, y1] = point(i * seg, R), [x2, y2] = point((i + 1) * seg, R);
      const big = g.chances <= 5; // les gros lots se voient
      rot.append(svg("path", { "data-i": i, d: `M0 0 L${x1} ${y1} A${R} ${R} 0 0 1 ${x2} ${y2} Z`,
        fill: big ? "rgb(var(--acc))" : i % 2 ? "var(--deep-2)" : "rgb(var(--acc-lo))", stroke: "var(--night)", "stroke-width": 2 }));
      const label = svg("text", { transform: `rotate(${i * seg + seg / 2}) translate(0 ${-R * 0.62}) rotate(${i * seg + seg / 2 < 180 ? -90 : 90})`, "text-anchor": "middle",
        "dominant-baseline": "middle", fill: "var(--mist)", "font-family": "var(--f-display)", "font-weight": 700, "font-size": g.label.length > 6 ? 15 : 22 });
      label.textContent = g.label;
      rot.append(label);
    });
    for (let i = 0; i < n; i++) { const [x, y] = point(i * seg, R - 4); rot.append(svg("circle", { cx: x, cy: y, r: 3.5, fill: "var(--mist)" })); }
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
    if (s.stats) {
      const st = s.stats, num = (n, label) => el("span", {}, el("b", { textContent: n }), label);
      side.append(el("div", { className: "av-admin" },
        el("span", { className: "eyebrow", textContent: "Admin · tours illimités" }),
        el("div", { className: "av-nums" }, num(st.aujourdHui, "personnes aujourd'hui"), num(st.personnes, "personnes depuis le 1er"), num(st.tours, "tours"), num(st.codesUtilises, "codes utilisés")),
        el("p", { textContent: s.gains.map((g) => `${g.label} : ${st.parGain[g.id] || 0}`).join(" · ") + ". Tes relances ne comptent pas." })));
    }
    hub();
    tag.textContent = !token() || !s.dejaTourne ? "Tourne la roue" : "";
  }

  function codeLine(code, note) {
    const copy = el("button", { type: "button", textContent: "Copier" });
    copy.onclick = () => navigator.clipboard?.writeText(code).then(() => { copy.textContent = "Copié"; });
    return el("span", { className: "av-code" }, code, copy, note ? el("small", { textContent: note, style: "font-family:var(--f-body);letter-spacing:0;color:var(--muted)" }) : null,
      el("a", { href: "boutique", textContent: "Boutique", style: "font:500 12px/1 var(--f-body);letter-spacing:0;color:var(--mist)" }));
  }

  let countdown = 0;
  // Secondes jusqu'à minuit à Paris (pas de changement d'heure en décembre).
  const untilMidnight = () => { const [h, m, sec] = new Date().toLocaleTimeString("sv-SE", { timeZone: "Europe/Paris" }).split(":").map(Number); return 86400 - (h * 3600 + m * 60 + sec); };
  function hub() {
    const center = wheel.querySelector(".av-hub");
    const s = state;
    clearInterval(countdown);
    wheel.classList.toggle("ready", !!token() && !s.dejaTourne);
    if (!token()) return center.replaceChildren(el("a", { className: "av-spin", href: "compte?inscription=1" }, "Jouer", el("small", { textContent: "connexion" })));
    if (s.dejaTourne) {
      const time = el("b");
      const tickClock = () => {
        const left = untilMidnight();
        if (left <= 1 || left > 86000) { clearInterval(countdown); load().then((next) => { if (next && next.ouvert) { state = next; render(null); } }); return; }
        time.textContent = [Math.floor(left / 3600), Math.floor(left / 60) % 60, left % 60].map((v) => String(v).padStart(2, "0")).join(":");
      };
      tickClock();
      countdown = setInterval(tickClock, 1000);
      return center.replaceChildren(el("div", { className: "av-wait" }, el("small", { textContent: "Prochain tour" }), time));
    }
    const button = el("button", { className: "av-spin", type: "button" }, "Tourner", el("small", { textContent: s.stats ? "illimité" : "1 tour / jour" }));
    button.onclick = spin;
    center.replaceChildren(button);
  }

  // Le son : un petit clic à chaque case qui passe sous l'aiguille, trois notes à l'arrivée. Créé au clic (navigateurs).
  let audio = null;
  function click(gain = .12) {
    if (!audio) return;
    const length = Math.floor(audio.sampleRate * .03), buffer = audio.createBuffer(1, length, audio.sampleRate), data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 6);
    const source = audio.createBufferSource(), volume = audio.createGain();
    source.buffer = buffer; volume.gain.value = gain;
    source.connect(volume).connect(audio.destination);
    source.start();
  }
  function chime() {
    if (!audio) return;
    [659.25, 830.61, 987.77, 1318.5].forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * .09;
      o.type = "triangle"; o.frequency.value = f;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.09, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + .9);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 1);
    });
  }
  function sparks() {
    for (let i = 0; i < 34; i++) {
      const spark = el("span", { className: "av-spark" });
      spark.style.background = i % 3 ? "var(--mist)" : "rgb(var(--acc-hi))";
      wheel.append(spark);
      const a = Math.random() * Math.PI * 2, d = 120 + Math.random() * 200, size = .5 + Math.random();
      spark.animate([
        { transform: "translate(0, 0) scale(0) rotate(0deg)", opacity: 1 },
        { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) scale(${size}) rotate(${Math.random() * 360}deg)`, opacity: 1, offset: .7 },
        { transform: `translate(${Math.cos(a) * d * 1.15}px, ${Math.sin(a) * d * 1.15 + 30}px) scale(0) rotate(${Math.random() * 360}deg)`, opacity: 0 },
      ], { duration: 1100 + Math.random() * 700, easing: "cubic-bezier(.15,.8,.3,1)" }).onfinish = () => spark.remove();
    }
  }

  async function spin() {
    if (spinning) return;
    spinning = true;
    try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch { audio = null; }
    const button = wheel.querySelector(".av-spin");
    if (button) { button.disabled = true; button.firstChild.textContent = "…"; }
    const msg = document.getElementById("av-msg");
    msg.textContent = "";
    try {
      const response = await fetch("/api/avent/tourner", { method: "POST", headers: auth() });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "La roue s'est bloquée, réessaie dans un instant.");
      const seg = 360 / state.gains.length;
      const jitter = (Math.random() - 0.5) * seg * 0.6;
      const from = turn;
      turn += 360 * 7 + (360 - ((turn % 360) + data.index * seg + seg / 2) % 360) + jitter;
      const to = turn;
      const rot = wheel.querySelector(".av-disc .av-rot"), pin = wheel.querySelector(".av-pin");
      const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const back = reduce ? 0 : 16, wind = reduce ? 0 : 420, run = reduce ? 700 : 6200;
      wheel.classList.remove("ready");
      wheel.classList.add("spinning");
      await new Promise((done) => {
        const start = performance.now();
        let lastSeg = Math.floor(from / seg);
        const frame = (now) => {
          const t = now - start;
          let a;
          if (t < wind) a = from - back * Math.sin((t / wind) * Math.PI / 2);
          else { const p = Math.min(1, (t - wind) / run); a = from - back + (to - from + back) * (1 - Math.pow(1 - p, 4)); }
          rot.setAttribute("transform", `rotate(${a})`);
          const current = Math.floor(a / seg);
          if (current !== lastSeg) {
            lastSeg = current;
            click();
            pin.animate([{ transform: "rotate(0)" }, { transform: "rotate(-24deg)" }, { transform: "rotate(0)" }], { duration: 140, easing: "ease-out" });
          }
          if (t < wind + run) requestAnimationFrame(frame); else done();
        };
        requestAnimationFrame(frame);
      });
      wheel.classList.remove("spinning");
      wheel.classList.add("win");
      rot.querySelector(`path[data-i="${data.index}"]`)?.classList.add("av-hit");
      chime();
      if (!reduce) sparks();
      setTimeout(() => { wheel.classList.remove("win"); rot.querySelector(".av-hit")?.classList.remove("av-hit"); }, 2800);
      state = await load();
      render(data);
    } catch (error) {
      msg.textContent = error.message;
      wheel.classList.remove("spinning");
      hub();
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
