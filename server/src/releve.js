// LA RELÈVE (choix de Nov, 24/12/2026) : ONIRIQUE RISER prend sa retraite, ONIRIQUE SLIDE FX le remplace, gratuit pour tous.
// À l'heure dite, SLIDE FX sort des plugins réservés aux fondateurs (une seule fois : un fondateur peut ensuite changer
// ce réglage dans le panel), et RISER disparaît de la boutique, de l'application et du plan du site.
// Rien n'est retiré à qui l'utilise : la licence reste active, le plugin reste installé, il se réinstalle depuis la
// Centrale pour rouvrir un ancien projet, et les montées déjà créées (Documents/Onirique/Riser/Exports) ne sont jamais
// touchées. L'application joue l'annonce une fois par compte (releve dans /api/me), jusqu'au 15 janvier.
import { get, now, run, setSetting, setting, transaction } from './db.js';
import { entitlement } from './licensing.js';

export const RELEVE = {
  id: 'riser-slide-fx-2026',
  ancien: 'onirique-riser',
  nouveau: 'onirique-slide-fx',
  debut: Date.parse('2026-12-24T20:00:00+01:00'),
  annonceJusquA: Date.parse('2027-01-15T23:59:59+01:00'),
};

const produit = (slug) => get('SELECT * FROM products WHERE slug = ?', slug);
/** La relève est faite : l'heure est passée et le remplaçant est vraiment visible par tous. */
const faite = (at) => at >= RELEVE.debut && !!get('SELECT 1 AS oui FROM products WHERE slug = ? AND published = 1 AND founders_only = 0', RELEVE.nouveau);

/** Rend SLIDE FX public à l'heure dite. Rend true la seule fois où elle le fait. */
export function faireReleve(at = now()) {
  const cle = `releve:${RELEVE.id}`;
  if (at < RELEVE.debut || setting(cle) || !produit(RELEVE.nouveau)) return false;
  transaction(() => {
    run('UPDATE products SET founders_only = 0 WHERE slug = ?', RELEVE.nouveau);
    setSetting(cle, at);
  });
  return true;
}

export const estRetire = (product, at = now()) => product?.slug === RELEVE.ancien && faite(at);
/** Un plugin à la retraite ne se montre qu'aux comptes qui y ont droit : eux seuls peuvent encore le réinstaller. */
export const retireePour = (product, user, at = now()) => estRetire(product, at) && !(user?.id && entitlement(user.id, product.id));

/** Le remplaçant d'un plugin à la retraite, pour sa fiche dans l'application ; undefined pour les autres. */
export function remplacant(product, at = now()) {
  if (!estRetire(product, at)) return undefined;
  const p = produit(RELEVE.nouveau);
  return { id: p.id, slug: p.slug, name: p.name };
}

/** Ce que l'application annonce à l'ouverture, ou null. */
export function releveView(at = now()) {
  if (!faite(at) || at > RELEVE.annonceJusquA) return null;
  const p = produit(RELEVE.nouveau), ancien = produit(RELEVE.ancien);
  if (!ancien) return null;
  return { id: RELEVE.id, old: ancien.name, productId: p.id, slug: p.slug, name: p.name, image: p.image ? `/api/media/${p.image}` : null };
}
