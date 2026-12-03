// Page mix et master (mix-master.html) : la page de vente du service et sa demande de devis.
//
// - Le signal du haut : une waveform « brute » qui devient « mixée » au passage de la tête de lecture (décor).
// - Avant / après : les démos de assets/mix-demos.json, seulement celles que l'artiste a autorisées (champ « accord »).
//   Les versions jouent ensemble, calées au même instant ; une seule s'entend. Leur volume perçu est mesuré dans le
//   navigateur (loudness-worker.js, UIT-R BS.1770) et la plus forte est baissée au niveau de la plus faible : on entend
//   le travail, pas un son plus fort. Aucun son ne part avant un clic sur lecture.
// - Prestations : les trois de l'API (/api/devis : Mix, Master, Mix + master), les mêmes que le formulaire.
// - Réalisations : les crédits du site (/api/credits). Ceux où un ingé de l'équipe est crédité sont les réalisations ;
//   les autres (titres faits avec les plugins seuls) sont nommés à part, jamais comme des clients du service.
// - Demande : quatre étapes, le même envoi que l'ancien formulaire (POST /api/devis), anti-spam et validation compris.
// - Mesure : un compteur anonyme par étape (POST /api/devis/event), sans cookie ni identifiant ; rien n'est envoyé si
//   le navigateur demande de ne pas être suivi.
(() => {
  "use strict";
  const root = document.documentElement;
  root.classList.add("mm-js");
  const $ = (id) => document.getElementById(id);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches || root.classList.contains("lite");
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clock = (s) => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
  const accRGB = (v = "--acc") => getComputedStyle(root).getPropertyValue(v).trim() || "229, 56, 74";

  //------------------------------------------------------------------------------ Mesure du parcours (anonyme)
  const quiet = navigator.doNotTrack === "1" || window.doNotTrack === "1" || navigator.globalPrivacyControl === true;
  const sent = new Set();
  function track(event, once = false) {
    if (quiet || (once && sent.has(event))) return;
    sent.add(event);
    const body = JSON.stringify({ event });
    if (navigator.sendBeacon && navigator.sendBeacon("/api/devis/event", new Blob([body], { type: "application/json" }))) return;
    fetch("/api/devis/event", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
  }
  track("visite");
  document.addEventListener("click", (event) => { const el = event.target.closest("[data-track]"); if (el) track(el.dataset.track); });

  //------------------------------------------------------------------------------ Les prestations (celles de l'API)
  const SERVICES = [
    { id: "Mix", tag: "Tes pistes, un titre", glyph: "mix", cta: "Choisir le mix",
      pitch: "Tes pistes séparées deviennent un titre qui sonne : chaque voix à sa place, la prod qui respire.",
      items: ["L’équilibre et la place de chaque piste", "Les voix selon le titre : nettoyage, justesse, compression, égalisation", "Les effets et l’espace : doublages, reverbs, délais", "La cohérence avec ta prod et tes références"],
      for: "Tu as tes pistes (voix, chœurs, prod) et tu veux un son fini.", short: "Tes pistes séparées, mixées en un titre." },
    { id: "Mix + master", tag: "Le plus complet", glyph: "both", featured: true, cta: "Choisir mix + master",
      pitch: "Le mix, puis le master de ce mix par la même équipe : de tes pistes jusqu’à la version de sortie.",
      items: ["Tout le travail du mix", "Puis le master de ce mix", "Une seule équipe et une seule idée du titre, du début à la fin"],
      for: "Tu pars de tes pistes et tu veux un titre prêt à sortir.", short: "De tes pistes à la version de sortie." },
    { id: "Master", tag: "La dernière étape", glyph: "master", cta: "Choisir le master",
      pitch: "Ton mix fini, préparé pour la sortie : équilibre général, volume, cohérence.",
      items: ["L’équilibre général des fréquences", "Un volume adapté à la diffusion, des pics maîtrisés", "La cohérence entre les titres d’un projet"],
      for: "Ton titre est déjà mixé et tu veux le préparer pour la sortie.", short: "Ton mix fini, préparé pour la sortie." },
  ];

  // Le dessin de chaque carte : des lignes grises (brutes) qui deviennent une ligne allumée (traitée).
  function glyph(kind) {
    let seed = kind.length * 7;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    const raw = (y0, x0, x1, amp) => { let d = `M${x0} ${y0}`; for (let x = x0 + 8; x <= x1; x += 8) d += ` L${x} ${(y0 + (rnd() - 0.5) * amp).toFixed(1)}`; return d; };
    const lit = (x0, x1, amp) => { let d = `M${x0} 27`; for (let x = x0 + 4; x <= x1; x += 4) d += ` L${x} ${(27 + Math.sin(x / 9) * amp * Math.min(1, (x - x0) / 40)).toFixed(1)}`; return d; };
    let paths = "";
    if (kind === "mix" || kind === "both") {
      for (const y of [8, 27, 46]) paths += `<path class="raw" d="${raw(y, 0, 110, 12)} Q140 ${y} 160 27"/>`;
      paths += `<path class="lit" d="${lit(160, kind === "both" ? 220 : 300, 9)}"/>`;
      if (kind === "both") paths += `<path class="lit" d="M220 27 ${Array.from({ length: 20 }, (_, i) => `L${224 + i * 4} ${(27 + (i % 2 ? 1 : -1) * 13).toFixed(1)}`).join(" ")}"/>`;
    } else {
      paths += `<path class="raw" d="${raw(27, 0, 140, 40)}"/>`;
      paths += `<path class="lit" d="M140 27 ${Array.from({ length: 40 }, (_, i) => `L${144 + i * 4} ${(27 + (i % 2 ? 1 : -1) * 15).toFixed(1)}`).join(" ")}"/>`;
    }
    return `<svg class="glyph" viewBox="0 0 300 54" preserveAspectRatio="none" aria-hidden="true">${paths}</svg>`;
  }

  $("offers").innerHTML = SERVICES.map((s, i) => `
    <article class="offer rv${s.featured ? " featured" : ""}" style="--d:${i * 0.08}s">
      <span class="offer-tag">${esc(s.tag)}</span>
      ${glyph(s.glyph)}
      <h3>${esc(s.id)}</h3>
      <p>${esc(s.pitch)}</p>
      <ul>${s.items.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
      <div class="offer-foot">
        <p class="for"><b>Pour toi si…</b> ${esc(s.for)}</p>
        <span class="offer-price">Prix : <b>sur devis</b>, gratuit et sans engagement</span>
        <button class="btn${s.featured ? " btn-primary" : ""}" type="button" data-service="${esc(s.id)}">${esc(s.cta)}</button>
      </div>
    </article>`).join("");

  //------------------------------------------------------------------------------ Le signal du haut
  (function scope() {
    const canvas = $("scope");
    const g = canvas.getContext("2d");
    const BARS = 120;
    let seed = 11;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    // Une prise brute : des transitoires qui débordent et des creux ; traitée : compressée, plus pleine, sans débord.
    const raw = Array.from({ length: BARS }, (_, i) => {
      const hit = i % 16 === 0 ? 1 : i % 8 === 4 ? 0.75 : 0;
      return Math.min(1, 0.12 + rnd() * 0.42 + hit * (0.5 + rnd() * 0.3) + (rnd() < 0.07 ? 0.35 : 0));
    });
    const done = raw.map((h) => 0.28 + 0.5 * (1 - Math.exp(-h * 2.4)));
    let w = 0, h = 0, dpr = 1, start = performance.now(), frame = 0, visible = true;
    const size = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    function draw(now) {
      if (!w) size();
      const t = (now - start) / 1000;
      const acc = accRGB(), hi = accRGB("--acc-hi");
      g.clearRect(0, 0, w, h);
      const mid = h * 0.47, span = h * 0.36, x0 = w * 0.06, step = (w * 0.88) / BARS, bar = Math.max(1.5, step * 0.52);
      // tête de lecture : traverse en 7 s, puis repart (sans mouvement : arrêtée aux deux tiers)
      const head = reduced ? 0.64 : ((t / 7) % 1.25) / 1.0;
      const hx = x0 + Math.min(1, head) * w * 0.88;
      // repères du studio : quelques lignes de niveau
      g.strokeStyle = "rgba(255,235,238,.06)"; g.lineWidth = 1;
      for (const k of [-1, -0.5, 0, 0.5, 1]) { g.beginPath(); g.moveTo(x0, mid + k * span); g.lineTo(w - x0, mid + k * span); g.stroke(); }
      for (let i = 0; i < BARS; i++) {
        const x = x0 + i * step;
        const wob = reduced ? 1 : 0.86 + 0.14 * Math.sin(t * 2.2 + i * 0.7);
        const treated = x + bar < hx;
        const v = (treated ? done[i] : raw[i]) * wob;
        g.fillStyle = treated ? `rgba(${acc},${0.55 + 0.45 * done[i]})` : "rgba(205,184,187,.34)";
        if (treated) { g.shadowColor = `rgba(${acc},.6)`; g.shadowBlur = 8; } else g.shadowBlur = 0;
        const y = v * span;
        g.beginPath(); g.roundRect ? g.roundRect(x, mid - y, bar, y * 2, bar / 2) : g.rect(x, mid - y, bar, y * 2); g.fill();
      }
      g.shadowBlur = 0;
      // le plafond du master : une ligne en pointillé que la version traitée ne dépasse jamais
      g.setLineDash([3, 5]); g.strokeStyle = `rgba(${hi},.35)`;
      for (const k of [-1, 1]) { g.beginPath(); g.moveTo(x0, mid + k * span * 0.8); g.lineTo(hx, mid + k * span * 0.8); g.stroke(); }
      g.setLineDash([]);
      if (head <= 1) {
        const grad = g.createLinearGradient(hx - 40, 0, hx, 0);
        grad.addColorStop(0, `rgba(${acc},0)`); grad.addColorStop(1, `rgba(${acc},.22)`);
        g.fillStyle = grad; g.fillRect(hx - 40, mid - span * 1.15, 40, span * 2.3);
        g.strokeStyle = `rgb(${hi})`; g.lineWidth = 2; g.shadowColor = `rgb(${acc})`; g.shadowBlur = 14;
        g.beginPath(); g.moveTo(hx, mid - span * 1.15); g.lineTo(hx, mid + span * 1.15); g.stroke(); g.shadowBlur = 0;
      }
      if (!reduced && visible) frame = requestAnimationFrame(draw);
    }
    new ResizeObserver(() => { size(); if (reduced || !visible) draw(performance.now()); }).observe(canvas);
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && !document.hidden;
      cancelAnimationFrame(frame);
      if (visible) frame = requestAnimationFrame(draw);
    }).observe(canvas);
    document.addEventListener("visibilitychange", () => { visible = !document.hidden; cancelAnimationFrame(frame); if (visible) frame = requestAnimationFrame(draw); });
  })();

  //------------------------------------------------------------------------------ Les réalisations (crédits)
  const sized = (url, w) => (/^\/api\/media\/[a-f0-9]{32}\.(png|jpg|webp)$/.test(url || "") ? url + "?w=" + w : url);
  const pluginName = (p) => String(p.name || "").replace(/^ONIRIQUE\s+/i, "");
  const team = (c) => (c.engineers || (c.engineer ? [c.engineer] : [])).filter(Boolean);
  let spotifyOk = false, works = [], genre = "", shown = 8;

  function workCard(c, i) {
    const year = String(c.released || "").match(/\d{4}/);
    const tags = [c.service && `<li class="acc">${esc(c.service)}</li>`, c.genre && `<li>${esc(c.genre)}</li>`,
      `<li>${esc(c.kind || "Single")}${year ? " · " + year[0] : ""}</li>`].filter(Boolean).join("");
    const chain = (c.plugins || []).map(pluginName).filter(Boolean);
    const spotify = `https://open.spotify.com/${c.spotifyType === "album" ? "album" : "track"}/${encodeURIComponent(c.spotifyId)}`;
    return `<article class="work rv" style="--d:${(i % 4) * 0.06}s">
      <div class="work-cover"><span aria-hidden="true">${esc(String(c.title).slice(0, 2))}</span>
        ${c.cover ? `<img src="${esc(sized(c.cover, 480))}" alt="Pochette de ${esc(c.title)} par ${esc(c.artist)}" width="480" height="480" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
        <button class="work-play" type="button" data-credit="${c.id}" aria-label="Écouter un extrait de ${esc(c.title)} sur Spotify"><i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg></i>Extrait</button>
      </div>
      <h3>${esc(c.title)}</h3>
      <p class="work-artist">${esc(c.artist)}</p>
      <ul class="tags">${tags}</ul>
      <p class="work-chain">Ingé : ${team(c).map((e) => esc(e.name)).join(" &amp; ")}${chain.length ? ` · Chaîne : ${chain.map(esc).join(", ")}` : ""}</p>
      <div class="work-links"><a href="${spotify}" target="_blank" rel="noopener">${c.spotifyType === "album" ? "L’album sur Spotify ↗" : "En entier sur Spotify ↗"}</a>${c.appleMusic ? `<a href="${esc(c.appleMusic)}" target="_blank" rel="noopener">Apple Music ↗</a>` : ""}</div>
    </article>`;
  }

  function renderWorks() {
    const list = works.filter((c) => !genre || (c.genre || "").toLowerCase() === genre);
    $("works").innerHTML = list.slice(0, shown).map(workCard).join("") || '<p class="info">Aucun titre de ce genre pour le moment.</p>';
    $("works-more").hidden = list.length <= shown;
    reveal($("works"));
  }

  // Le lecteur Spotify dépose ses propres cookies : il ne se charge qu'après un clic qui le dit (une fois par visite).
  $("works").addEventListener("click", (event) => {
    const button = event.target.closest(".work-play, .work-consent button");
    if (!button) return;
    const cover = button.closest(".work-cover");
    const c = works.find((x) => String(x.id) === (button.dataset.credit || cover.dataset.credit));
    if (!c) return;
    if (!spotifyOk && !button.closest(".work-consent")) {
      cover.dataset.credit = c.id;
      button.hidden = true;
      cover.insertAdjacentHTML("beforeend", `<div class="work-consent">Le lecteur de Spotify dépose ses propres cookies. <a href="cookies">En savoir plus</a><br><button class="btn btn-primary" type="button">Charger l’extrait</button></div>`);
      cover.querySelector(".work-consent button").focus();
      return;
    }
    spotifyOk = true;
    track("extrait");
    cover.querySelector(".work-consent")?.remove();
    cover.querySelector(".work-play")?.remove();
    const frame = document.createElement("iframe");
    frame.title = "Extrait de " + c.title + " sur Spotify";
    frame.src = `https://open.spotify.com/embed/${c.spotifyType === "album" ? "album" : "track"}/${encodeURIComponent(c.spotifyId)}?theme=0`;
    frame.allow = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
    frame.loading = "lazy";
    cover.classList.add("playing");
    cover.append(frame);
  });
  $("works-more").onclick = () => { shown += 8; renderWorks(); };

  fetch("/api/credits").then((r) => (r.ok ? r.json() : [])).catch(() => []).then((list) => {
    works = list.filter((c) => team(c).length);
    const pluginOnly = list.filter((c) => !team(c).length);
    if (!works.length) {
      $("works").innerHTML = '<p class="info">Les premières réalisations arrivent bientôt.</p>';
    } else {
      // Le filtre par genre n'apparaît que quand les crédits en donnent au moins deux.
      const genres = [...new Map(works.filter((c) => c.genre).map((c) => [c.genre.toLowerCase(), c.genre])).entries()];
      if (genres.length >= 2) {
        const filter = $("work-filter");
        filter.innerHTML = [["", "Tous"], ...genres].map(([k, v]) => `<button type="button" data-genre="${esc(k)}" aria-pressed="${k === "" ? "true" : "false"}">${esc(v)}</button>`).join("");
        filter.hidden = false;
        filter.onclick = (event) => {
          const b = event.target.closest("button");
          if (!b) return;
          genre = b.dataset.genre; shown = 8;
          for (const x of filter.querySelectorAll("button")) x.setAttribute("aria-pressed", String(x === b));
          renderWorks();
        };
      }
      renderWorks();
    }
    if (pluginOnly.length) {
      const box = $("plugin-only");
      box.innerHTML = `<h3>Faits avec nos plugins</h3><p>Ces titres ont utilisé les plugins ONIRIQUE, sans l’équipe au mix ou au master : ${pluginOnly.slice(0, 12).map((c) => `${esc(c.title)} (${esc(c.artist)})`).join(", ")}.</p>`;
      box.hidden = false;
    }
    // La preuve du haut : quelques pochettes et les chiffres des titres travaillés par l'équipe.
    const covers = works.filter((c) => c.cover).slice(0, 5);
    if (works.length) {
      const artists = new Set(works.map((c) => c.artist.trim().toLowerCase())).size;
      const inges = new Set(works.flatMap((c) => team(c).map((e) => e.id ?? e.name))).size;
      $("hero-proof").innerHTML = `<a href="#realisations">${covers.length >= 3 ? `<span class="covers">${covers.map((c) => `<img src="${esc(sized(c.cover, 96))}" alt="" width="44" height="44" decoding="async">`).join("")}</span>` : ""}
        <span class="stat"><b>${works.length}</b>${works.length > 1 ? "titres sortis" : "titre sorti"}</span></a>
        <span class="stat"><b>${artists}</b>${artists > 1 ? "artistes" : "artiste"}</span>
        <span class="stat"><b>${inges}</b>${inges > 1 ? "ingés de l’équipe" : "ingé de l’équipe"}</span>`;
    }
  });

  //------------------------------------------------------------------------------ Avant / après
  const VERSIONS = [["original", "Original", "avant le travail"], ["mix", "Mixé", "après le mix"], ["master", "Masterisé", "après le master"]];
  const LISTEN = { original: "Tu écoutes : la version d’origine", mix: "Tu écoutes : la version mixée", master: "Tu écoutes : la version masterisée" };
  const ab = { demos: [], index: 0, tracks: {}, current: "", ctx: null, nodes: {}, gains: {}, playing: false, startedAt: 0, offset: 0, peaks: null, shownPeaks: null, token: 0 };

  fetch("assets/mix-demos.json?v=1").then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((data) => {
    // Seules les démos autorisées par l'artiste (« accord ») et avec au moins deux versions sont montrées.
    ab.demos = (data.demos || []).filter((d) => d && d.titre && d.accord && VERSIONS.filter(([k]) => d.versions?.[k]).length >= 2);
    if (!ab.demos.length) return;
    $("ecouter").hidden = false;
    $("cta-listen").href = "#ecouter";
    reveal($("ecouter"));
    if (ab.demos.length > 1) {
      $("ab-demos").innerHTML = ab.demos.map((d, i) => `<button type="button" data-i="${i}" aria-pressed="${i === 0}">${esc(d.titre)}${d.artiste ? " · " + esc(d.artiste) : ""}</button>`).join("");
      $("ab-demos").onclick = (event) => {
        const b = event.target.closest("button");
        if (!b || Number(b.dataset.i) === ab.index) return;
        for (const x of $("ab-demos").querySelectorAll("button")) x.setAttribute("aria-pressed", String(x === b));
        choose(Number(b.dataset.i));
      };
    } else $("ab-demos").hidden = true;
    choose(0, true);
  });

  function choose(i, lazy = false) {
    stop();
    ab.index = i; ab.tracks = {}; ab.offset = 0; ab.peaks = null; ab.token++;
    const d = ab.demos[i];
    const kinds = VERSIONS.filter(([k]) => d.versions[k]);
    ab.current = kinds.some(([k]) => k === "original") ? "original" : kinds[0][0];
    $("ab-name").textContent = d.titre + (d.artiste ? " — " + d.artiste : "");
    $("ab-meta").textContent = [d.genre, d.prestation].filter(Boolean).join(" · ");
    $("ab-link").innerHTML = d.lien ? `<a href="${esc(d.lien)}" target="_blank" rel="noopener">Écouter le titre en entier ↗</a>` : "";
    $("ab-versions").innerHTML = kinds.map(([k, label, sub]) => `<button type="button" data-v="${k}" aria-pressed="${k === ab.current}">${esc(label)}<small>${esc(sub)}</small></button>`).join("");
    $("ab-play").disabled = false;
    refresh();
    drawWave();
    // Chargé quand la section approche de l'écran (ou tout de suite si on change de démo).
    if (!lazy) return load();
    $("ab-status").textContent = "Les versions se chargent à l’approche…";
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); load(); } }, { rootMargin: "300px" });
    io.observe($("ab-player"));
  }

  function measure(channels) {
    return new Promise((resolve) => {
      const worker = new Worker("assets/loudness-worker.js");
      worker.onmessage = (e) => { worker.terminate(); resolve(e.data.error ? null : e.data.integrated); };
      worker.onerror = () => { worker.terminate(); resolve(null); };
      worker.postMessage({ channels, sampleRate: 48000 }, channels.map((c) => c.buffer));
    });
  }

  let loading = null;
  function load() {
    if (loading) return loading;
    const token = ab.token, d = ab.demos[ab.index];
    $("ab-status").textContent = "Chargement des versions…";
    $("ab-play").disabled = true;
    loading = Promise.all(VERSIONS.filter(([k]) => d.versions[k]).map(async ([k]) => {
      const bytes = await fetch(d.versions[k]).then((r) => { if (!r.ok) throw new Error(); return r.arrayBuffer(); });
      // Décodé à 48 kHz : la fréquence de la mesure du volume (BS.1770).
      const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const buffer = await new Offline(2, 48000, 48000).decodeAudioData(bytes);
      const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c).slice());
      const lufs = await measure(channels);
      return [k, { buffer, lufs }];
    })).then((list) => {
      if (token !== ab.token) return;
      ab.tracks = Object.fromEntries(list);
      $("ab-status").textContent = "";
      $("ab-play").disabled = false;
      peaksFor(ab.current, true);
      refresh();
    }).catch(() => {
      if (token !== ab.token) return;
      $("ab-status").textContent = "Les versions n’ont pas pu se charger. Réessaie dans un instant.";
      $("ab-play").disabled = false;
    }).finally(() => { if (token === ab.token) loading = null; });
    return loading;
  }

  // On baisse la plus forte au niveau de la plus faible, jamais l'inverse (pas de saturation).
  const levelOf = (kind) => {
    const known = Object.values(ab.tracks).map((t) => t.lufs).filter((v) => Number.isFinite(v));
    const t = ab.tracks[kind];
    if (!$("ab-match").checked || !t || !Number.isFinite(t.lufs) || known.length < 2) return 1;
    return Math.pow(10, (Math.min(...known) - t.lufs) / 20);
  };
  const duration = () => ab.tracks[ab.current]?.buffer.duration || 0;
  const position = () => (ab.playing ? ab.ctx.currentTime - ab.startedAt : ab.offset);

  function start() {
    const AC = window.AudioContext || window.webkitAudioContext;
    ab.ctx = ab.ctx || new AC();
    ab.offset = Math.min(ab.offset, Math.max(0, duration() - 0.05));
    const at = ab.ctx.currentTime + 0.03;
    ab.nodes = {}; ab.gains = {};
    for (const [kind, t] of Object.entries(ab.tracks)) {
      if (ab.offset >= t.buffer.duration) continue;
      const node = ab.ctx.createBufferSource(), gain = ab.ctx.createGain();
      node.buffer = t.buffer;
      gain.gain.value = kind === ab.current ? levelOf(kind) : 0;
      node.connect(gain).connect(ab.ctx.destination);
      node.onended = () => { if (ab.nodes[kind] === node && kind === ab.current && ab.playing) { stop(); ab.offset = 0; refresh(); } };
      node.start(at, ab.offset);
      ab.nodes[kind] = node; ab.gains[kind] = gain;
    }
    ab.startedAt = at - ab.offset;
    ab.playing = true;
    ab.ctx.resume();
    tick();
  }
  function stop() {
    if (!ab.playing) return;
    ab.offset = Math.max(0, position());
    ab.playing = false;
    for (const node of Object.values(ab.nodes)) { try { node.stop(); } catch { /* déjà fini */ } }
    ab.nodes = {}; ab.gains = {};
    refresh();
  }
  function seek(seconds) {
    const was = ab.playing;
    stop();
    ab.offset = Math.max(0, Math.min(duration(), seconds));
    if (was) start();
    refresh(); drawWave();
  }
  function tick() {
    if (!ab.playing) return;
    refresh(); drawWave();
    requestAnimationFrame(tick);
  }
  function refresh() {
    const playing = ab.playing;
    $("ab-play").classList.toggle("playing", playing);
    $("ab-play").setAttribute("aria-label", playing ? "Pause" : "Lecture");
    for (const b of $("ab-versions").querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.v === ab.current));
    $("ab-listening").textContent = LISTEN[ab.current] || "";
    const d = duration(), p = position();
    $("ab-now").textContent = clock(p);
    $("ab-end").textContent = clock(d);
    $("ab-wave").setAttribute("aria-valuenow", d ? String(Math.round(100 * p / d)) : "0");
    $("ab-wave").setAttribute("aria-valuetext", clock(p) + " / " + clock(d));
  }

  // La forme d'onde de la version écoutée, au volume où on l'entend ; elle se transforme en douceur d'une version à l'autre.
  // Une seule échelle pour toutes les versions (la plus haute remplit la hauteur) : leurs tailles se comparent.
  const COLS = 220;
  const peakOf = (kind) => { const d = ab.tracks[kind].buffer.getChannelData(0); let m = 0; for (let j = 0; j < d.length; j += 16) { const v = Math.abs(d[j]); if (v > m) m = v; } return m * levelOf(kind); };
  function peaksFor(kind, instant = false) {
    const t = ab.tracks[kind];
    if (!t) return;
    const scale = 0.94 / Math.max(1e-4, ...Object.keys(ab.tracks).map(peakOf));
    const data = t.buffer.getChannelData(0), per = Math.floor(data.length / COLS), gain = levelOf(kind) * scale;
    const next = new Float32Array(COLS);
    for (let i = 0; i < COLS; i++) { let m = 0; for (let j = i * per, end = j + per; j < end; j += 16) { const v = Math.abs(data[j]); if (v > m) m = v; } next[i] = Math.min(1, m * gain); }
    const from = ab.shownPeaks && !instant && !reduced ? Float32Array.from(ab.shownPeaks) : null;
    ab.peaks = next;
    if (!from) { ab.shownPeaks = next; drawWave(); return; }
    const t0 = performance.now();
    const morph = (now) => {
      const k = Math.min(1, (now - t0) / 280), e = 1 - Math.pow(1 - k, 3);
      ab.shownPeaks = next.map((v, i) => from[i] + (v - from[i]) * e);
      drawWave();
      if (k < 1) requestAnimationFrame(morph);
    };
    requestAnimationFrame(morph);
  }
  function drawWave() {
    const canvas = $("ab-canvas"), g = canvas.getContext("2d");
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w) return;
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const acc = accRGB(), hi = accRGB("--acc-hi");
    const peaks = ab.shownPeaks, d = duration(), played = d ? position() / d : 0;
    const step = w / COLS, bar = Math.max(1.5, step * 0.55), mid = h / 2;
    for (let i = 0; i < COLS; i++) {
      const v = peaks ? peaks[i] : 0.06 + 0.04 * Math.sin(i / 3);
      const y = Math.max(1.5, v * (h * 0.46));
      g.fillStyle = i / COLS < played ? `rgba(${acc},.95)` : "rgba(205,184,187,.32)";
      g.fillRect(i * step, mid - y, bar, y * 2);
    }
    if (d) {
      const x = played * w;
      g.strokeStyle = `rgb(${hi})`; g.lineWidth = 2; g.shadowColor = `rgb(${acc})`; g.shadowBlur = 10;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); g.shadowBlur = 0;
    }
  }
  new ResizeObserver(() => drawWave()).observe($("ab-canvas"));

  $("ab-play").onclick = async () => {
    if (!Object.keys(ab.tracks).length) { await load(); if (!Object.keys(ab.tracks).length) return; }
    if (ab.playing) stop(); else { start(); track("demo_lecture"); }
    refresh();
  };
  $("ab-versions").onclick = (event) => {
    const b = event.target.closest("button");
    if (!b || b.dataset.v === ab.current) return;
    const from = ab.current, kind = b.dataset.v;
    ab.current = kind;
    if (ab.playing) {
      track("demo_ab", true);
      if (ab.gains[kind] && position() < ab.tracks[kind].buffer.duration) {
        // Fondu de 10 ms : l'une baisse pendant que l'autre monte, au même instant du morceau.
        const t = ab.ctx.currentTime;
        ab.gains[from]?.gain.setTargetAtTime(0, t, 0.01);
        ab.gains[kind].gain.setTargetAtTime(levelOf(kind), t, 0.01);
      } else { stop(); if (ab.offset >= duration()) ab.offset = 0; start(); }
    }
    peaksFor(kind);
    refresh();
  };
  $("ab-match").onchange = () => {
    if (ab.playing && ab.gains[ab.current]) ab.gains[ab.current].gain.setTargetAtTime(levelOf(ab.current), ab.ctx.currentTime, 0.02);
    peaksFor(ab.current);
  };
  // Se placer dans l'extrait : au doigt, à la souris (glisser) ou au clavier (flèches, début, fin, espace).
  const wave = $("ab-wave");
  const at = (event) => { const r = wave.getBoundingClientRect(); return Math.max(0, Math.min(1, (event.clientX - r.left) / r.width)) * duration(); };
  wave.addEventListener("pointerdown", (event) => { if (!duration()) return; wave.setPointerCapture(event.pointerId); seek(at(event)); });
  wave.addEventListener("pointermove", (event) => { if (wave.hasPointerCapture(event.pointerId)) { ab.offset = at(event); if (!ab.playing) { refresh(); drawWave(); } } });
  wave.addEventListener("pointerup", (event) => { if (wave.hasPointerCapture(event.pointerId)) seek(at(event)); });
  wave.addEventListener("keydown", (event) => {
    const keys = { ArrowLeft: -5, ArrowRight: 5, ArrowDown: -5, ArrowUp: 5, PageDown: -15, PageUp: 15 };
    if (event.key in keys) seek(position() + keys[event.key]);
    else if (event.key === "Home") seek(0);
    else if (event.key === "End") seek(duration() - 0.1);
    else if (event.key === " ") $("ab-play").click();
    else return;
    event.preventDefault();
  });

  //------------------------------------------------------------------------------ La demande en quatre étapes
  const form = $("form");
  const token = sessionStorage.getItem("onirique.token") || localStorage.getItem("onirique.token");
  const auth = token ? { Authorization: "Bearer " + token } : {};
  let account = null, step = 1;

  $("pick").innerHTML = SERVICES.map((s) => `<label><input type="radio" name="service" value="${esc(s.id)}"><b>${esc(s.id)}</b><span>${esc(s.short)}</span></label>`).join("");
  const service = () => form.querySelector('input[name="service"]:checked')?.value || "";
  const setService = (value) => { const input = [...form.querySelectorAll('input[name="service"]')].find((x) => x.value.toLowerCase() === String(value).toLowerCase()); if (input) input.checked = true; return !!input; };
  // Choix arrivé d'un lien (?service=Master), comme l'ancien formulaire.
  const asked = new URLSearchParams(location.search).get("service");
  if (asked) setService(asked);

  (async () => {
    if (!token) return;
    const response = await fetch("/api/me", { headers: auth }).catch(() => null);
    if (!response?.ok) return;
    account = (await response.json()).user;
    $("identity").hidden = true;
    $("email").required = false;
    $("as").textContent = "Tu écris en tant que " + account.email + ". Le devis arrivera à cette adresse.";
    $("as").hidden = false;
  })();

  const stepper = $("stepper");
  function go(next, { focus = true } = {}) {
    const back = next < step;
    step = next;
    $("error").textContent = "";
    for (const fs of form.querySelectorAll("fieldset.step")) {
      const on = Number(fs.dataset.step) === step;
      fs.hidden = !on;
      fs.classList.toggle("back", on && back);
    }
    for (const li of stepper.children) {
      const n = Number(li.dataset.step);
      li.classList.toggle("done-step", n < step);
      if (n === step) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
      // Une étape déjà faite se rouvre d'un clic.
      const label = li.querySelector("b").textContent;
      li.innerHTML = n < step ? `<button type="button" data-step="${n}" aria-label="Revenir à l’étape ${n} : ${esc(label)}"><span>${n}</span><b>${esc(label)}</b></button>` : `<span>${n}</span><b>${esc(label)}</b>`;
    }
    $("stepper-fill").style.width = step * 25 + "%";
    $("back").hidden = step === 1;
    $("next").textContent = step === 4 ? "Envoyer mon projet à l’équipe" : "Continuer";
    if (step === 4) recap();
    if (step > 1) track("etape_" + step, true);
    if (focus) {
      const fs = form.querySelector(`fieldset[data-step="${step}"]`);
      fs.setAttribute("tabindex", "-1");
      fs.focus({ preventScroll: true });
      const top = $("stepper").getBoundingClientRect().top;
      if (top < 0 || top > innerHeight * 0.6) $("stepper").scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    }
  }
  stepper.addEventListener("click", (event) => { const b = event.target.closest("button[data-step]"); if (b) go(Number(b.dataset.step)); });
  $("back").onclick = () => go(step - 1);

  const fail = (input, message) => {
    $("error").textContent = message;
    if (input) { input.setAttribute("aria-invalid", "true"); input.focus(); }
    return false;
  };
  form.addEventListener("input", (event) => { event.target.removeAttribute?.("aria-invalid"); if ($("error").textContent) $("error").textContent = ""; });
  function valid() {
    if (step === 1) return service() ? true : fail(form.querySelector('input[name="service"]'), "Choisis une prestation pour continuer.");
    if (step === 2) {
      const tracks = Number($("tracks").value);
      if (!Number.isInteger(tracks) || tracks < 1 || tracks > 50) return fail($("tracks"), "Indique un nombre de titres entre 1 et 50.");
      const link = $("link").value.trim();
      if (link && !/^https?:\/\//i.test(link)) $("link").value = "https://" + link;
      if ($("message").value.trim().length < 10) return fail($("message"), "Décris ton projet en quelques mots (10 caractères au moins).");
      return true;
    }
    if (step === 3 && !account) {
      const email = $("email");
      if (!email.value.trim() || !email.checkValidity()) return fail(email, "Indique une adresse e-mail valide pour recevoir le devis.");
    }
    return true;
  }

  function recap() {
    const rows = [
      ["Prestation", service(), 1],
      ["Titres", $("tracks").value, 2],
      ["Genre", $("genre").value.trim(), 2],
      ["Budget", $("budget").value.trim(), 2],
      ["Sortie", $("deadline").value.trim(), 2],
      ["Lien", $("link").value.trim(), 2],
      ["Projet", $("message").value.trim(), 2],
      ["Contact", account ? account.email : [$("name").value.trim(), $("email").value.trim()].filter(Boolean).join(" · "), 3],
    ].filter(([, v]) => v);
    $("recap").innerHTML = rows.map(([k, v, s]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd><dd class="edit"><button type="button" data-step="${s}" aria-label="Modifier : ${esc(k)}">Modifier</button></dd>`).join("");
  }
  $("recap").addEventListener("click", (event) => { const b = event.target.closest("button[data-step]"); if (b) go(Number(b.dataset.step)); });

  const count = () => {
    const n = $("message").value.trim().length;
    $("count").textContent = n < 10 ? `Encore ${10 - n} caractères au moins` : `${n} / 3500`;
  };
  $("message").addEventListener("input", count);
  count();

  for (const type of ["focusin", "input", "change"]) form.addEventListener(type, () => track("form_debut", true));
  // Un clic sur une prestation passe à l'étape suivante ; au clavier (flèches), on reste pour pouvoir comparer.
  let pointer = false;
  $("pick").addEventListener("pointerdown", () => { pointer = true; });
  form.addEventListener("change", (event) => {
    if (event.target.name !== "service") return;
    track("prestation", true);
    if (pointer && step === 1) setTimeout(() => go(2), reduced ? 0 : 220);
    pointer = false;
  });

  form.onsubmit = async (event) => {
    event.preventDefault();
    if (!valid()) return;
    if (step < 4) return go(step + 1);
    $("next").disabled = true;
    $("next").textContent = "Envoi…";
    const email = account ? account.email : $("email").value.trim();
    try {
      const response = await fetch("/api/devis", {
        method: "POST",
        headers: { ...(account ? auth : {}), "Content-Type": "application/json" },
        body: JSON.stringify({ email, name: $("name").value.trim(), service: service(), tracks: $("tracks").value, genre: $("genre").value.trim(), budget: $("budget").value.trim(),
          deadline: $("deadline").value.trim(), link: $("link").value.trim(), message: $("message").value.trim(), website: $("website").value }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Envoi impossible. Réessaie dans un instant.");
      const name = account ? account.name : $("name").value.trim();
      $("done-name").textContent = name ? name + " " : "";
      $("done-service").textContent = "« " + service() + " »";
      $("done-email").textContent = email;
      form.hidden = true; stepper.hidden = true; document.querySelector(".stepper-bar").hidden = true;
      $("done").hidden = false;
      $("done").focus({ preventScroll: true });
      $("done").scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
      $("sticky-cta").hidden = true;
    } catch (error) {
      $("error").textContent = error.message;
      $("next").disabled = false;
      $("next").textContent = "Envoyer mon projet à l’équipe";
    }
  };

  // Les boutons des cartes de prestation : la prestation est choisie, la demande s'ouvre à l'étape du projet.
  $("offers").addEventListener("click", (event) => {
    const b = event.target.closest("button[data-service]");
    if (!b) return;
    track("cta_prestation");
    track("prestation", true);
    setService(b.dataset.service);
    if (!$("done").hidden) return $("commande").scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
    go(2, { focus: false });
    $("commande").scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    setTimeout(() => $("tracks").focus({ preventScroll: true }), reduced ? 0 : 600);
  });
  // Les liens vers la demande défilent en douceur.
  document.addEventListener("click", (event) => {
    const a = event.target.closest('a[href^="#"]');
    if (!a) return;
    const target = document.querySelector(a.getAttribute("href"));
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    history.replaceState(null, "", a.getAttribute("href"));
  });

  //------------------------------------------------------------------------------ Arrivées au défilement, parcours, bouton fixe
  const seen = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add("in"); seen.unobserve(e.target); }
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
  function reveal(scope) {
    for (const el of scope.querySelectorAll(":scope > .eyebrow, :scope > h2, :scope > .section-lede, .rv, .path li, .whys article, .why-quote, .faq, .order, .ab-player")) {
      if (el.classList.contains("in")) continue;
      el.classList.add("rv");
      if (reduced) el.classList.add("in"); else seen.observe(el);
    }
  }
  for (const s of document.querySelectorAll(".mm-section:not([hidden]), .mm-final")) reveal(s);
  for (const [i, el] of [...document.querySelectorAll(".path li, .whys article")].entries()) el.style.setProperty("--d", (i % 5) * 0.05 + "s");

  // La ligne du parcours se remplit au fil du défilement ; chaque étape s'allume quand la ligne l'atteint.
  const path = $("path");
  let pending = false;
  function progress() {
    pending = false;
    const r = path.getBoundingClientRect(), line = innerHeight * 0.62;
    const p = reduced ? 1 : Math.max(0, Math.min(1, (line - r.top) / r.height));
    path.style.setProperty("--p", p.toFixed(3));
    for (const li of path.children) li.classList.toggle("on", reduced || li.getBoundingClientRect().top + 26 < line);
  }
  addEventListener("scroll", () => { if (!pending) { pending = true; requestAnimationFrame(progress); } }, { passive: true });
  progress();

  // Téléphone : un bouton « Faire mixer mon titre » en bas de l'écran, une fois le haut de page passé, caché quand la
  // demande ou le bas de la page sont à l'écran (il ne masque jamais le formulaire).
  const sticky = $("sticky-cta");
  const state = { hero: true, order: false, final: false };
  sticky.hidden = false;
  sticky.classList.add("off");
  const watch = new IntersectionObserver((entries) => {
    for (const e of entries) state[e.target.dataset.watch] = e.isIntersecting;
    sticky.classList.toggle("off", state.hero || state.order || state.final);
  });
  for (const [el, key] of [[document.querySelector(".hero-cta"), "hero"], [$("commande"), "order"], [document.querySelector(".mm-final"), "final"]]) { el.dataset.watch = key; watch.observe(el); }
})();
