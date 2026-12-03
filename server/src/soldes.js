// LES SOLDES DU SITE : une remise qui s'applique toute seule au paiement, sans code, pendant une période donnée.
// Elle passe par quote() (promos.js), comme les codes : c'est la plus forte remise qui gagne, rien ne se cumule, et le
// prix est toujours recalculé par le serveur au moment de payer. Seuls les plugins ONIRIQUE payants sont concernés
// (pas ceux des partenaires). Une fois la date passée, tout revient au prix normal sans rien toucher.
//
// Black Friday 2026, dernier jour : -50 % sur tous les plugins ONIRIQUE payants et sur les abonnements, jusqu'au lundi
// 30 novembre à 12 h (heure de Paris).
import { all, get, now, run, setting, setSetting } from './db.js';
import { config } from './config.js';

export const SOLDES = {
  id: 'black-friday-2026-dernier-jour',
  nom: 'Black Friday',
  fin: Date.parse('2026-11-30T12:00:00+01:00'),
  finTexte: "jusqu'au lundi 30 novembre à 12 h",
  remise: 50,
  // Le dernier sorti passe en tête de la liste des offres.
  enTete: 'onirique-onecomp',
  // Les abonnements (ALL ACCESS, ESSENTIAL ; pas la formule à la carte) : la remise porte sur le début de l'abonnement,
  // puis le prix normal revient tout seul. Un coupon Stripe s'en charge (payments.js) ; il n'est plus accepté après la date.
  abonnements: {
    year: { percent: 50, months: 12, texte: 'la première année' },
    month: { percent: 50, months: 3, texte: 'les 3 premiers mois' },
  },
};

// SOLDES=off coupe les soldes (les tests qui vérifient les prix normaux).
export const soldesEnCours = (at = now()) => process.env.SOLDES !== 'off' && at <= SOLDES.fin;

/** La remise d'un plugin en ce moment, ou null : { percent, priceCents (prix soldé), label, name, endsAt, until }. */
export function saleOf(p, at = now()) {
  const percent = SOLDES.remise;
  const price = p?.price_cents ?? p?.priceCents ?? 0;
  if (!soldesEnCours(at) || price <= 0 || (p.creator && p.creator !== 'onirique')) return null;
  // Au centime inférieur : jamais moins que la remise annoncée (149,99 € → 74,99 €).
  return { percent, priceCents: Math.floor(price * (100 - percent) / 100), label: `-${percent} %`, name: SOLDES.nom, endsAt: SOLDES.fin, until: SOLDES.finTexte };
}

/**
 * La remise d'une formule d'abonnement en ce moment, ou null : { percent, priceCents (prix remisé d'une période), months,
 * label, name, endsAt, until, periodText }. Pas avec Lemon Squeezy, qui ne sait pas remettre un abonnement au prix normal.
 */
export function planSaleOf(plan, at = now()) {
  const offer = SOLDES.abonnements[plan?.interval];
  const price = plan?.price_cents ?? plan?.priceCents ?? 0;
  if (!offer || plan.kind !== 'all' || !soldesEnCours(at) || price <= 0 || config.paymentsMode === 'lemon') return null;
  return { percent: offer.percent, priceCents: Math.round(price * (100 - offer.percent) / 100), months: offer.months,
    label: `-${offer.percent} %`, name: SOLDES.nom, endsAt: SOLDES.fin, until: SOLDES.finTexte, periodText: offer.texte };
}

/** Les plugins en soldes que tout le monde peut acheter : le dernier sorti d'abord, puis du plus cher au moins cher. */
export const salePlugins = (at = now()) => all('SELECT slug, name, tagline, price_cents, creator, image FROM products WHERE published = 1 AND founders_only = 0 AND beta_only = 0 AND onirique_only = 0')
  .map((p) => ({ slug: p.slug, name: p.name, tagline: p.tagline, priceCents: p.price_cents, sale: saleOf(p, at), image: p.image ? `/api/media/${p.image}` : null }))
  .filter((d) => d.sale)
  .sort((a, b) => (b.slug === SOLDES.enTete) - (a.slug === SOLDES.enTete) || b.sale.percent - a.sale.percent || b.priceCents - a.priceCents);

/** La fenêtre d'annonce des soldes (vue une seule fois par visiteur, comme toute nouveauté), ou null après la date. */
export function salePopup(at = now()) {
  if (!soldesEnCours(at)) return null;
  const deals = salePlugins(at);
  if (!deals.length) return null;
  // L'abonnement le plus avantageux (l'annuel ALL ACCESS) ferme la liste, sous les trois premiers plugins.
  const plan = get(`SELECT * FROM plans WHERE active = 1 AND kind = 'all' AND interval = 'year' AND product_ids IS NULL ORDER BY price_cents DESC LIMIT 1`)
    || get(`SELECT * FROM plans WHERE active = 1 AND kind = 'all' ORDER BY price_cents DESC LIMIT 1`);
  const planSale = plan && planSaleOf(plan, at);
  const planDeal = planSale && { slug: null, href: '/boutique#plans', name: `${plan.name.replace(/\s*[—-]\s*(annuel|mensuel)\s*$/i, '')}, ${planSale.periodText}`,
    priceCents: plan.price_cents, sale: planSale };
  return {
    id: SOLDES.id, theme: 'black-friday', kicker: 'BLACK FRIDAY', title: `-${SOLDES.remise} %`,
    text: `Tous les plugins ONIRIQUE et les abonnements à moitié prix, ${SOLDES.finTexte}. La remise s'applique toute seule au paiement, sans code.`,
    link: '/boutique', linkLabel: 'Voir les offres', endsAt: SOLDES.fin, deals: planDeal ? [...deals.slice(0, 3), planDeal] : deals.slice(0, 4),
  };
}

// Les prix qui changent après le 1er décembre (choix de Nov, 16/11/2026) : VOCALBOX passe de 149,99 € à 199,99 €.
// Pendant les soldes, le prix barré reste le plus bas des 30 derniers jours, comme la loi le demande. Une seule fois, et
// seulement si le prix n'a pas été changé entre-temps dans l'admin. Vérifié au démarrage puis toutes les heures (index.js).
export const PRIX_APRES = { vocalbox: { de: 14999, a: 19999 } };
export const PRIX_APRES_LE = Date.parse('2026-12-01T23:59:59+01:00');
export function appliquerPrixApres(at = now()) {
  if (at <= PRIX_APRES_LE || setting('prix_apres_soldes', null) === SOLDES.id) return 0;
  let changes = 0;
  for (const [slug, { de, a }] of Object.entries(PRIX_APRES)) {
    changes += run('UPDATE products SET price_cents = ? WHERE slug = ? AND price_cents = ?', a, slug, de).changes;
  }
  setSetting('prix_apres_soldes', SOLDES.id);
  return changes;
}
