/* Les petits « i » du Cockpit et de Mes vidéos : survolés (souris), touchés ou atteints au clavier, ils disent à quoi sert
   l'option d'à côté. const aides = aide({ clé: texte }) puis aides() après chaque rendu. La clé : data-aide de l'élément,
   sinon « #id » du champ pour une étiquette, sinon le texte du titre. */
function aide(textes) {
  document.head.append(Object.assign(document.createElement("style"), { textContent: `
.aide { position: relative; flex: none; display: inline-grid; place-items: center; width: 20px; height: 20px; margin-left: 8px; padding: 0; border: 1.5px solid currentColor; border-radius: 50%; background: none;
  color: var(--haze); font: 700 12px/1 Georgia, serif; font-style: italic; letter-spacing: 0; text-transform: none; vertical-align: middle; cursor: help; -webkit-tap-highlight-color: transparent; }
.aide::after { content: ""; position: absolute; inset: -11px; }
.aide:hover, .aide[aria-expanded="true"] { color: var(--ember-text, var(--ember)); }
.aide-k { display: inline-flex; align-items: center; }
.aide-bulle { position: fixed; inset: auto; margin: 0; width: max-content; max-width: min(340px, calc(100vw - 24px)); max-height: 60vh; overflow: auto; padding: 12px 14px; border: 1px solid var(--line); border-radius: 12px;
  background: #1f181a; color: var(--mist); box-shadow: 0 12px 34px rgba(0,0,0,.6); font: 400 14px/1.45 var(--f-body); letter-spacing: 0; text-transform: none; white-space: pre-line; }` }));
  const bulle = Object.assign(document.createElement("div"), { className: "aide-bulle", id: "aide-bulle", popover: "manual" });
  bulle.setAttribute("role", "tooltip");
  document.body.append(bulle);
  let ouvert = null, fixe = false; // fixe : ouverte d'un toucher, elle reste jusqu'au toucher suivant
  const fermer = () => {
    if (!ouvert) return;
    ouvert.setAttribute("aria-expanded", "false");
    ouvert = null; fixe = false;
    bulle.hidePopover();
  };
  const ouvrir = (bouton, texte) => {
    if (ouvert === bouton) return;
    fermer();
    ouvert = bouton;
    bouton.setAttribute("aria-expanded", "true");
    bulle.textContent = texte;
    bulle.showPopover();
    const b = bouton.getBoundingClientRect(), h = bulle.offsetHeight, w = bulle.offsetWidth;
    bulle.style.left = Math.max(12, Math.min(b.left + b.width / 2 - w / 2, innerWidth - w - 12)) + "px";
    bulle.style.top = (b.bottom + 8 + h < innerHeight - 8 ? b.bottom + 8 : Math.max(8, b.top - 8 - h)) + "px";
  };
  document.addEventListener("click", fermer);
  addEventListener("scroll", (event) => { if (event.target !== bulle) fermer(); }, true);
  addEventListener("hashchange", fermer);
  // Échap ferme la bulle avant la fenêtre qui est dessous.
  addEventListener("keydown", (event) => { if (event.key === "Escape" && ouvert) { event.preventDefault(); event.stopPropagation(); fermer(); } }, true);

  function creer(texte) {
    const bouton = Object.assign(document.createElement("button"), { type: "button", className: "aide", textContent: "i" });
    bouton.setAttribute("aria-label", "À quoi ça sert");
    bouton.setAttribute("aria-description", texte);
    bouton.setAttribute("aria-expanded", "false");
    bouton.onpointerenter = (event) => { if (event.pointerType === "mouse") ouvrir(bouton, texte); };
    bouton.onpointerleave = (event) => { if (event.pointerType === "mouse" && !fixe) fermer(); };
    bouton.onfocus = () => { if (bouton.matches(":focus-visible")) ouvrir(bouton, texte); };
    bouton.onblur = fermer;
    bouton.onclick = (event) => {
      event.preventDefault(); event.stopPropagation(); // ne déplie pas le volet, ne coche pas la case d'à côté
      if (fixe && ouvert === bouton) return fermer();
      ouvrir(bouton, texte);
      fixe = true;
    };
    return bouton;
  }
  return () => {
    if (ouvert && !ouvert.isConnected) fermer();
    for (const node of document.querySelectorAll("[data-aide], label, h1, h2, summary, .kpi > span, th.n")) {
      if (node.querySelector(":scope > .aide, :scope > .aide-k")) continue;
      const champ = node.matches("label") && node.querySelector("input, select, textarea"), premier = node.firstChild;
      const cle = node.dataset.aide || (champ ? "#" + champ.id : premier ? premier.textContent.trim() : "");
      if (!Object.hasOwn(textes, cle)) continue;
      const bouton = creer(textes[cle]);
      if (premier && premier.nodeType === Node.TEXT_NODE && premier.textContent.trim()) {
        // Le texte et son « i » restent sur la même ligne, même dans une étiquette rangée en grille.
        const k = Object.assign(document.createElement("span"), { className: "aide-k" });
        premier.replaceWith(k);
        k.append(premier, bouton);
      } else node.append(bouton);
    }
  };
}
