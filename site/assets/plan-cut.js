// « Monter la semaine » (ONIRIQUE CUT) : du plan du Cockpit aux montages. Où la phrase prévue est chantée dans les paroles,
// quel titre d'ONIRIQUE CLOUD est celui de la phrase, et quels formats CUT sait monter seul.

const tokens = (text) => String(text || "").replace(/\*\*/g, "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/œ/g, "oe")
  .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const titleKey = (title) => tokens(String(title || "").replace(/[([](feat|ft|avec|with)\b[^)\]]*[)\]]/gi, " ")).join(" ");

/** Les formats que CUT monte seul : { replica } dit s'il commence par une réplique de film. Les autres se tournent (null). */
export function montageOf(format) {
  return { "replique drop": { replica: true }, "univers visuel en serie": { replica: false }, "clip paroles": { replica: false } }[tokens(format).join(" ")] || null;
}

/** Le titre de CLOUD d'une phrase : le même nom (sans « (feat. …) »), sinon celui qui commence ainsi ; celui dont les paroles
 *  sont calées mot par mot d'abord. list : [{ t: { id, title, lyrics } }] ; null si aucun. */
export function trackFor(title, list) {
  const key = titleKey(title);
  if (!key) return null;
  const timed = (x) => (/<\d+:\d/.test(x.t.lyrics || "") ? 2 : /^\s*\[\d+:\d/m.test(x.t.lyrics || "") ? 1 : 0);
  const best = (found) => found.sort((a, b) => timed(b) - timed(a))[0] || null;
  return best(list.filter((x) => titleKey(x.t.title) === key)) || best(list.filter((x) => titleKey(x.t.title).startsWith(key + " ")));
}

/** Le moment (en secondes) où la phrase commence dans les paroles ([{ at, words: [{ at, text }] | null, text }]), à quelques mots
 *  près ; la première fois si elle revient ; null si moins de 70 % de ses mots s'y trouvent, dans l'ordre. */
export function findPhrase(lines, phrase) {
  const want = tokens(phrase), n = want.length;
  if (!n) return null;
  const sung = lines.flatMap((l) => (l.words || [{ at: l.at, text: l.text }]).flatMap((w) => tokens(w.text).map((t) => ({ t, at: w.at }))));
  const slack = Math.ceil(n * .3);
  let best = 0, from = -1;
  for (let i = 0; i < sung.length; i++) {
    // La plus longue suite de mots communs, dans l'ordre, entre la phrase et les mots chantés à partir d'ici.
    let row = new Array(n + 1).fill(0);
    for (let j = i; j < Math.min(sung.length, i + n + slack); j++) {
      const next = [0];
      for (let k = 1; k <= n; k++) next[k] = sung[j].t === want[k - 1] ? row[k - 1] + 1 : Math.max(row[k], next[k - 1]);
      row = next;
    }
    // À égalité juste après : la phrase commence plus près de ce mot.
    if (row[n] > best || (row[n] === best && from >= 0 && i === from + 1)) { best = row[n]; from = i; }
  }
  return from >= 0 && best / n >= .7 ? sung[from].at : null;
}
