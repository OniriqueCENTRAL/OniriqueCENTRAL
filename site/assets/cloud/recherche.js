// Le tri des résultats de la recherche : sans la page, pour pouvoir l'essayer seul (server/test/cloud.mjs).
export const plat = (s) => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/œ/g, "oe").replace(/[’'`]/g, " ").replace(/\s+/g, " ").trim();

/** De 0 (rien) à 100 (le titre commence par ça) : chaque mot cherché doit se trouver quelque part. */
export function note(entree, q) {
  if (!q) return 0;
  const { titre, tout } = entree;
  if (titre.startsWith(q)) return titre.length === q.length ? 100 : 90;
  if (titre.includes(" " + q)) return 70;
  if (titre.includes(q)) return 50;
  const mots = q.split(" ");
  if (!mots.every((m) => tout.includes(m))) return 0;
  return mots.every((m) => titre.includes(m)) ? 45 : mots.every((m) => (" " + tout).includes(" " + m)) ? 30 : 10;
}
/** Les meilleurs de chaque genre, les plus récents d'abord à note égale. */
export function trouver(entrees, texte, max = 6) {
  const q = plat(texte), par = new Map();
  for (const e of entrees) { const n = note(e, q); if (n) (par.get(e.genre) || par.set(e.genre, []).get(e.genre)).push([n, e]); }
  return new Map([...par].map(([genre, liste]) => [genre, liste.sort((a, b) => b[0] - a[0] || (b[1].at || 0) - (a[1].at || 0)).slice(0, max).map(([, e]) => e)]));
}
/** Où se trouve le texte cherché dans l'original (accents compris), pour le mettre en gras : [début, fin] ou null. */
export function endroit(original, texte) {
  const q = plat(texte), signes = [...(original || "")];
  let suite = ""; const rang = [];
  signes.forEach((c, i) => { const x = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/œ/g, "oe").replace(/[’'`]/g, " "); suite += x; for (let k = 0; k < x.length; k++) rang.push(i); });
  const a = q ? suite.indexOf(q) : -1;
  return a < 0 ? null : [signes.slice(0, rang[a]).join("").length, signes.slice(0, rang[a + q.length - 1] + 1).join("").length];
}
