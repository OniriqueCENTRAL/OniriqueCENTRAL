// Les titres de Deezer dans les playlists d'ONIRIQUE CLOUD (mes-sons.html), mêlés aux sons du CLOUD. Le serveur
// (server/src/platforms.js) relaie l'extrait officiel de 30 s de chaque titre ; l'écoute entière se fait sur Deezer.
// Spotify et Apple Music n'y sont plus (leur lecture entière demandait un Electron à DRM).
//
//   OniriquePlatforms.setup({ api, el, icon, player, changed })   api(method, path, body) → Promise ; changed() redessine
//   OniriquePlatforms.load() → Promise                            les comptes liés et les titres de toutes les playlists
//   OniriquePlatforms.mixed(p) → [{ key, track } | { key, item }] la playlist p dans son ordre (sons du CLOUD et titres)
//   OniriquePlatforms.playerItem(item)                            ce que joue le lecteur pour un titre de plateforme
//   OniriquePlatforms.row(p, item, i, onPlay)                     la ligne d'un titre de plateforme dans la playlist
//   OniriquePlatforms.order(p, keys) → Promise                    le nouvel ordre (["t12", "x5", …])
(() => {
  const NAMES = { spotify: "Spotify", deezer: "Deezer", apple: "Apple Music" };
  let ctx = null;
  let state = { accounts: [], items: [], positions: {} };
  const time = (s) => (s ? Math.floor(s / 60) + ":" + String(Math.round(s) % 60).padStart(2, "0") : "");

  const style = document.createElement("style");
  style.textContent = `
.pf-tag { flex: none; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--line); font: 600 10.5px/1.5 var(--f-mono); letter-spacing: .06em; color: var(--haze); white-space: nowrap; }
.trk .pf-cover { width: 34px; height: 34px; border-radius: 8px; object-fit: cover; }
`;
  document.head.append(style);

  function setup(options) { ctx = options; }
  async function load() {
    try { state = await ctx.api("GET", "/me/platforms"); } catch { state = { accounts: [], items: [], positions: {} }; }
    return state;
  }

  const itemsOf = (pid) => state.items.filter((x) => x.projectId === pid);
  /** La playlist dans son ordre : les sons du CLOUD (à leur place) et les titres des plateformes. */
  function mixed(p) {
    const tracks = p.tracks.map((t, i) => ({ key: "t" + t.id, track: t, at: state.positions[t.id] ?? i, rank: 0 }));
    const items = itemsOf(p.id).map((x) => ({ key: "x" + x.id, item: x, at: x.position, rank: 1 }));
    return [...tracks, ...items].sort((a, b) => a.at - b.at || a.rank - b.rank);
  }
  // L'extrait de 30 s, relayé par le serveur.
  const playerItem = (x) => ({ key: "x" + x.id, id: null, trackId: null, title: x.title, artist: x.artist,
    subtitle: [x.artist, (NAMES[x.platform] || "") + " · extrait 30 s"].filter(Boolean).join(" · "), cover: x.cover, url: x.listen,
    duration: 30, peaks: [], comments: [], lyrics: "" });

  function row(p, x, i, onPlay) {
    const { el, icon } = ctx;
    const remove = el("button", { className: "dots", type: "button", ariaLabel: "Retirer " + x.title + " de la playlist", title: "Retirer de la playlist" }, icon("close"));
    remove.onclick = (event) => {
      event.stopPropagation();
      ctx.api("DELETE", "/me/sounds/platform-items/" + x.id).then(load).then(ctx.changed, (error) => alert(error.message));
    };
    const li = el("li", { className: "trk pf", tabIndex: 0, title: "Écouter" },
      // La pochette du titre, là où un son du CLOUD a son numéro : on voit d'un coup d'œil ce qui vient d'une plateforme.
      x.cover ? el("img", { className: "pf-cover", src: x.cover, alt: "", loading: "lazy" }) : el("span", { className: "num", textContent: String(i + 1) }),
      el("div", {}, el("div", { className: "tline" }, el("b", { textContent: x.title })),
        el("small", { textContent: [x.artist, "extrait 30 s"].filter(Boolean).join(" · ") })),
      el("span", { className: "badges" }, el("span", { className: "pf-tag", textContent: NAMES[x.platform] || x.platform })),
      el("span", { className: "len", textContent: time(x.duration) }),
      remove);
    li.dataset.key = "x" + x.id;
    li.onclick = onPlay;
    li.onkeydown = (event) => { if (event.key === "Enter") onPlay(); };
    return li;
  }
  const order = (p, keys) => ctx.api("PUT", "/me/sounds/projects/" + p.id + "/mixed-order", { keys }).then(load);

  window.OniriquePlatforms = { NAMES, setup, load, itemsOf, mixed, playerItem, row, order };
})();
