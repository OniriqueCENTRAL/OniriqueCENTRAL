// Les formules ONIRIQUE en cartes (pages Abonnement et Boutique) : ESSENTIAL, ALL ACCESS (la populaire, au centre) et
// l'offre CLOUD, avec Mensuel / Annuel. Chaque page donne ses boutons (opts.button), le reste est commun.
//   OniriqueOffers.render(racine, { catalog, sub, tools, cockpit, showCloud, button(formule, { all, mine, name }) })
// La racine contient .period (les deux boutons), .offers (la grille) et #period-save (« jusqu'à −31 % »).
(() => {
  const euros = (cents) => (cents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
  const price = (cents) => (cents % 100 ? euros(cents) : (cents / 100).toLocaleString("fr-FR") + " €");   // « 129 € », « 14,99 € »
  const per = (interval) => (interval === "year" ? "an" : "mois");
  const date = (ms) => new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  const el = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text != null) e.textContent = text; return e; };
  const saving = (year, month) => (month > 0 ? Math.round((1 - year / (month * 12)) * 100) : 0);

  /** Une ligne de la liste : « <b>gras</b> suite », ou un texte simple ; plus = l'icône + (ce qui s'ajoute). */
  function item(bold, rest, plus) {
    const li = el("li", plus ? "plus" : "");
    const span = el("span");
    if (bold) span.append(el("b", "", bold));
    if (rest) span.append(rest);
    li.append(span);
    return li;
  }

  function card({ name, tag, tagClass, lead, cost, was, unit, note, lines, buttons, className }) {
    const box = el("article", "offer " + (className || ""));
    const top = el("div", "o-top");
    const head = el("div", "o-name");
    head.append(el("h3", "", name));
    if (tag) head.append(el("span", "tag " + tagClass, tag));
    const amount = el("div", "o-price");
    amount.append(el("b", "", cost), el("span", "", unit));
    if (was) amount.append(el("s", "", was));
    top.append(head, el("p", "o-lead", lead), amount, el("p", "o-note", note || ""));
    const list = el("ul");
    list.append(...lines.filter(Boolean));
    const foot = el("div", "o-foot");
    const inner = el("div");
    inner.append(...buttons.filter(Boolean));
    foot.append(inner);
    box.append(top, el("h4", "", "Inclus"), list, foot);
    return box;
  }

  function spark() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = '<path d="M8 1.5l1.6 4.4 4.4 1.6-4.4 1.6L8 13.5l-1.6-4.4L2 7.5l4.4-1.6z" fill="currentColor"/>';
    return svg;
  }

  function render(root, opts) {
    const { catalog, sub, tools = {}, showCloud } = opts;
    const cp = opts.cockpit || tools.cockpitPrices || { month: 200, year: 2400 };
    root._period ||= sub?.interval === "year" ? "year" : "month";
    const period = root._period;
    root.querySelectorAll(".period button").forEach((b) => {
      b.classList.toggle("on", b.dataset.period === period);
      b.onclick = () => { root._period = b.dataset.period; render(root, opts); };
    });

    // Les formules par famille (« ESSENTIAL — mensuel » et « — annuel » ne font qu'une carte).
    const families = new Map();
    for (const p of catalog.plans || []) {
      const name = p.name.split(" — ")[0].replace(/\s+ONIRIQUE$/, "").trim();
      if (!families.has(name)) families.set(name, {});
      families.get(name)[p.interval] = p;
    }
    const onirique = catalog.products.filter((x) => x.creator === "onirique" && x.priceCents > 0);
    const short = (id) => (catalog.products.find((x) => x.id === id)?.name || "").replace(/^ONIRIQUE\s+/, "");
    const smaller = [...families.keys()].filter((n) => Object.values(families.get(n))[0].productIds?.length);
    const order = [...families.keys()].sort((x, y) => (smaller.includes(y) ? 1 : 0) - (smaller.includes(x) ? 1 : 0));
    const savings = [];

    const cards = order.map((name) => {
      const byPeriod = families.get(name);
      const p = byPeriod[period] || byPeriod.month || byPeriod.year;
      const all = !p.productIds?.length;
      const mine = !!sub && sub.planId === p.id;
      const onSale = p.sale && !sub;
      const cents = onSale ? p.sale.priceCents : p.priceCents;
      const off = byPeriod.year && byPeriod.month ? saving(byPeriod.year.priceCents, byPeriod.month.priceCents) : 0;
      if (off > 0) savings.push(off);
      const note = onSale ? p.sale.label + " " + p.sale.periodText + ", puis " + euros(p.priceCents) + " par " + per(p.interval)
        : p.interval === "year" ? "soit " + euros(Math.round(p.priceCents / 12)) + " par mois" + (off > 0 ? " · −" + off + " %" : "") : "";
      const ids = all ? onirique.map((x) => x.id) : p.productIds;
      const lines = all
        ? [item("Les " + ids.length + " plugins ONIRIQUE", onirique.some((x) => /VOCALBOX/.test(x.name)) ? ", VOCALBOX compris" : ""),
          item("", "Les nouveaux plugins, ajoutés d’eux-mêmes"), item("", "Toutes les mises à jour"),
          item("", "ONIRIQUE CLOUD et ta page de liens"), item("", "ONIRIQUE CUT, tes clips sur le beat"),
          ...smaller.map((n) => item("", "Tout " + n, true))]
        : [item(ids.length + " plugins", " : " + ids.map(short).filter(Boolean).join(", ")), item("", "Toutes les mises à jour"),
          item("", "ONIRIQUE CLOUD et ta page de liens"), item("", "ONIRIQUE CUT, tes clips sur le beat"), item("", "Résiliable à tout moment")];
      const button = opts.button(p, { all, mine, name });
      if (button && all && !mine && !sub) button.prepend(spark());
      return card({
        name, className: (all ? "pop" : "") + (mine ? " mine" : ""),
        tag: mine ? "Actuelle" : all ? "Populaire" : /^ESSENTIAL/i.test(name) ? "L’essentiel" : "",
        tagClass: mine ? "soft" : all ? "hot" : "soft",
        lead: all ? "Tous les plugins ONIRIQUE, et ceux qui sortent, sans jamais rien racheter."
          : ids.length + " plugins pour une voix propre, du préampli au compresseur.",
        cost: price(cents), was: onSale ? price(p.priceCents) : "", unit: "/ " + per(p.interval), note, lines, buttons: [button],
      });
    });

    if (showCloud) {
      const prices = tools.prices || { month: 199, year: 1999 };
      const off = saving(prices.year, prices.month);
      if (off > 0) savings.push(off);
      const ended = tools.subscription && !tools.subscription.active;
      const link = (label, href, className) => { const a = el("a", "cta " + className, label); a.href = href; return a; };
      cards.push(card({
        name: "CLOUD", className: "cloud", tag: "Outils", tagClass: "rose",
        lead: ended ? "Ton abonnement s’est terminé le " + date(tools.subscription.periodEnd) + " : tes sons t’attendent."
          : "Tes projets, ta page de liens et tes clips, pour sortir ta musique.",
        cost: price(prices[period]), unit: "/ " + per(period),
        note: period === "year" ? "soit " + euros(Math.round(prices.year / 12)) + " par mois" + (off > 0 ? " · −" + off + " %" : "") : "",
        lines: [item("ONIRIQUE CLOUD", " : tes versions, tes collabs, un lien d’écoute"), item("Mes liens", " : tout derrière une seule adresse"),
          item("ONIRIQUE CUT", " : tes clips en 9:16 pour TikTok"),
          item("Cockpit", " en option, +" + price(cp[period]) + " par " + per(period) + " : ta promo planifiée", true)],
        buttons: [link("Prendre le CLOUD", "cloud#abonnement", "rose"), link("Avec le Cockpit", "cloud?cockpit=1#abonnement", "")],
      }));
    }
    // L'abonnement Builder (page Abonnement, à qui ne l'a pas) : au mois seulement, quelle que soit la période choisie.
    if (opts.builder) {
      cards.push(card({
        name: "BUILDER", className: "builder", tag: "Créer", tagClass: "soft",
        lead: "Dessine tes propres plugins et joue-les dans ton DAW.",
        cost: price(opts.builder.cents), unit: "/ mois", note: period === "year" ? "au mois seulement" : "",
        lines: [item("Le Builder", " : façade, commandes et chaîne, dans ton navigateur"), item("Les moteurs ONIRIQUE", " dans tes créations"),
          item("Le plugin ONIRIQUE BUILDER", " : tes créations dans ton DAW"), item("", "Tes créations restent sur ton compte"),
          item("", "Résiliable à tout moment")],
        buttons: [opts.builder.button],
      }));
    }
    const save = root.querySelector("#period-save");
    if (save) save.textContent = savings.length ? "jusqu’à −" + Math.max(...savings) + " %" : "";
    const grid = root.querySelector(".offers");
    grid.style.setProperty("--cols", String(Math.max(1, cards.length)));
    grid.replaceChildren(...cards);
    root.hidden = !cards.length;
  }

  window.OniriqueOffers = { render };
})();
