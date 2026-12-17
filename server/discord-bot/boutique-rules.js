// Ce que la boutique sur Discord (boutique.js) compare et affiche, sans discord.js : testé par test.mjs.
export const SITE = 'https://onirique.store';
export const euros = (c) => (c / 100).toLocaleString('fr-FR', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }) + ' €';
export const priceText = (p) => (!p.priceCents ? 'Gratuit'
  : p.sale ? `~~${euros(p.priceCents)}~~ **${euros(p.sale.priceCents)}** (${p.sale.label})` : euros(p.priceCents))
  + (p.monthlyCents ? ` · ou ${euros(p.monthlyCents)}/mois` : '');
export const url = (p) => `${SITE}/boutique/${encodeURIComponent(p.slug)}`;
export const abs = (u) => (u && u.startsWith('/') ? SITE + u : u);
export const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

// Ce qu'on retient d'un plugin pour voir ce qui a changé.
export const snapshot = (p) => ({ name: p.name, price: p.priceCents, monthly: p.monthlyCents, sale: p.sale?.label || null, version: p.latest?.version || null });

// Les changements entre deux passages, une ligne chacun.
export function changes(before, products) {
  const out = [], now = new Set();
  for (const p of products) {
    now.add(p.slug);
    const a = before[p.slug], b = snapshot(p), name = `[${p.name}](${url(p)})`;
    if (!a) { out.push({ slug: p.slug, kind: 'nouveau', text: `🆕 ${name} arrive dans la boutique : ${priceText(p)}` }); continue; }
    if (a.price !== b.price || a.monthly !== b.monthly) out.push({ slug: p.slug, kind: 'prix', text: `🏷️ ${name} : nouveau prix, ${priceText(p)}` });
    if (!a.sale && b.sale) out.push({ slug: p.slug, kind: 'promo', text: `🔥 ${name} en promo : ${priceText(p)}${p.sale.until ? `, jusqu’au ${p.sale.until}` : ''}` });
    if (a.sale && !b.sale) out.push({ slug: p.slug, kind: 'fin-promo', text: `⌛ ${name} : fin de la promo, ${priceText(p)}` });
    if (b.version && a.version !== b.version) out.push({ slug: p.slug, kind: 'version', text: `⬆️ ${name} passe en **${b.version}**` });
  }
  for (const [slug, a] of Object.entries(before)) if (!now.has(slug)) out.push({ slug, kind: 'retire', text: `🚫 ${a.name} n’est plus en vente` });
  return out;
}

