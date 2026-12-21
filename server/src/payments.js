import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { get, run, now, transaction, setting } from './db.js';
import { HttpError, isStaff } from './auth.js';
import { createLicense, parseProductIds, pickPriceCents } from './licensing.js';
import { sendMail } from './mail.js';
import { afterPurchase, rewardSponsor, holdPromo, PROMO_PAGE_MS } from './promos.js';

const PERIOD_MS = { month: 31 * 86400_000, year: 366 * 86400_000 };
/** L'abonnement aux outils : ONIRIQUE CLOUD et la page de liens, encaissé par le compte ONIRIQUE. */
export const TOOLS = { name: 'ONIRIQUE CLOUD et page de liens', prices: { month: 199, year: 1999 }, cockpit: { month: 200, year: 2400 } };

//==============================================================================
//  Ce qu'un paiement réussi accorde (commun au mode démo et à Stripe)
//==============================================================================
function recordOrder(userId, kind, refId, amount, provider, providerRef) {
  if (providerRef && get('SELECT id FROM orders WHERE provider_ref = ?', providerRef)) return false;
  run('INSERT INTO orders (user_id, kind, ref_id, amount_cents, provider, provider_ref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    userId, kind, refId, amount, provider, providerRef, now());
  return true;
}

const RESELLERS = { lemon: 'Lemon Squeezy', 'stripe-managed': 'Link (Stripe)' };
const stripeProvider = (account) => (account.managed ? 'stripe-managed' : 'stripe');

/** Remboursement complet d'un achat : la licence qu'il avait créée est révoquée, et ses machines libérées. */
function revokePurchase(userId, productId, source) {
  transaction(() => {
    run(`UPDATE licenses SET status = 'revoked' WHERE id = (SELECT id FROM licenses WHERE user_id = ? AND product_id = ?
           AND source = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1)`, userId, productId, source);
    // le plugin offert avec cet achat (VOCAL MINI avec VOCALBOX) part avec lui
    const gift = get(`SELECT id, product_id FROM licenses WHERE user_id = ? AND bundle = ? AND source = ? AND status = 'active'
                       ORDER BY created_at DESC LIMIT 1`, userId, `gift:${productId}`, source);
    if (gift) run(`UPDATE licenses SET status = 'revoked' WHERE id = ?`, gift.id);
    for (const id of gift ? [productId, gift.product_id] : [productId]) {
      const still = get(`SELECT id FROM licenses WHERE user_id = ? AND product_id = ? AND status = 'active'
                          AND (expires_at IS NULL OR expires_at > ?)`, userId, id, now());
      if (!still) run('DELETE FROM activations WHERE user_id = ? AND product_id = ?', userId, id);
    }
  });
}

/** Confirmation de commande par e-mail, pour un paiement réel. Un envoi raté ne retire rien à l'acheteur. */
const LICENSE_READY = 'Votre licence est déjà sur votre compte : ouvrez ONIRIQUE CENTRAL, installez le plugin, il s\'active tout seul.\n';
function confirmOrder(userId, what, amountCents, renewal = '', provider = 'stripe', currency = 'eur', ready = LICENSE_READY) {
  const user = get('SELECT email, name FROM users WHERE id = ?', userId);
  if (!user) return;
  let amount;
  try {
    // Certaines monnaies n'ont pas de centimes (yen, won) : Intl sait combien de décimales chacune en a.
    const format = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: String(currency).toUpperCase() });
    amount = format.format(amountCents / 10 ** format.resolvedOptions().maximumFractionDigits);
  } catch {
    amount = `${amountCents / 100} ${currency}`;
  }
  sendMail(user.email, 'Confirmation de commande — ONIRIQUE',
    `Bonjour${user.name ? ' ' + user.name : ''},\n\nMerci pour votre commande.\n\n  ${what}\n  ${amount} TTC${renewal}\n\n`
    + ready
    + `Application et compte : ${config.siteUrl}\n\n`
    + (RESELLERS[provider]
      ? `Le paiement est encaissé par notre revendeur ${RESELLERS[provider]}, qui vous envoie le reçu séparément.\n\n`
      : `Le contenu vous est fourni dès le paiement, comme vous l'avez demandé en commandant : le droit de rétractation ne s'applique plus (${config.siteUrl}/remboursement).\n\n`)
    + `Une question : ${config.supportEmail}\n\nONIRIQUE`, undefined, { eyebrow: 'Commande' })
    .catch((error) => console.error('Confirmation de commande :', error.message));
}

//==============================================================================
//  Plugins offerts : acheter un plugin en offre un autre (licence définitive, liée à l'achat)
//==============================================================================
// Acheter VOCALBOX offre VOCAL MINI, sauf à qui l'a déjà (licence définitive active, pas un essai). La licence offerte
// porte bundle « gift:<id du plugin acheté> » : un remboursement de VOCALBOX la retire avec lui.
export const GIFTS = [
  { with: 'vocalbox', gives: 'onirique-vocal-mini' },
];
const ownsForGood = (userId, productId) => get(`SELECT 1 AS yes FROM licenses WHERE user_id = ? AND product_id = ? AND type = 'perpetual'
                                                 AND status = 'active' AND source != 'trial' LIMIT 1`, userId, productId);
/** Le plugin offert avec ce plugin (la ligne de la table products), ou null. */
export function giftOf(product) {
  const gift = GIFTS.find((g) => g.with === product.slug);
  return gift ? get('SELECT * FROM products WHERE slug = ?', gift.gives) ?? null : null;
}
function grantGift(userId, product, provider) {
  const gift = giftOf(product);
  if (!gift || ownsForGood(userId, gift.id)) return null;
  createLicense({ productId: gift.id, userId, source: provider, note: `Offert avec ${product.name}`, bundle: `gift:${product.id}` });
  return gift;
}
/** Ce que dit la confirmation de commande d'un plugin (et du plugin offert avec lui, s'il vient d'être accordé). */
const productLine = (product, granted) => `${product.name} — licence définitive`
  + (granted?.gift ? `\n  ${granted.gift.name} — offert avec ${product.name}, licence définitive` : '');

/** amount : ce qui a été réellement payé (après un code promo), le prix du plugin sinon. Rend false si la commande était
 *  déjà enregistrée, sinon { gift } (le plugin offert accordé avec, ou null). */
export function grantProduct(userId, product, provider, providerRef = null, amount = product.price_cents) {
  return transaction(() => {
    if (!recordOrder(userId, 'product', product.id, amount, provider, providerRef)) return false;
    createLicense({ productId: product.id, userId, source: provider, note: 'Achat' });
    return { gift: grantGift(userId, product, provider) };
  });
}

/**
 * Un pack payé : une licence définitive par plugin du pack, réunies sous la référence de la commande (bundle), ce qui
 * permet de toutes les révoquer si la commande est remboursée.
 */
export function grantPack(userId, pack, provider, providerRef = null, amount = pack.price_cents) {
  const ref = providerRef || `${provider}_${crypto.randomBytes(8).toString('hex')}`;
  return transaction(() => {
    if (!recordOrder(userId, 'pack', pack.id, amount, provider, ref)) return false;
    for (const productId of parseProductIds(pack.product_ids) || []) {
      if (get('SELECT id FROM products WHERE id = ?', productId)) {
        createLicense({ productId, userId, source: provider, note: `Pack ${pack.name}`, bundle: `pack:${ref}` });
      }
    }
    return true;
  });
}

function revokePack(userId, providerRef) {
  transaction(() => {
    const licences = get(`SELECT GROUP_CONCAT(product_id) AS ids FROM licenses WHERE user_id = ? AND bundle = ? AND status = 'active'`, userId, `pack:${providerRef}`);
    run(`UPDATE licenses SET status = 'revoked' WHERE user_id = ? AND bundle = ?`, userId, `pack:${providerRef}`);
    for (const productId of String(licences?.ids || '').split(',').filter(Boolean).map(Number)) {
      const still = get(`SELECT id FROM licenses WHERE user_id = ? AND product_id = ? AND status = 'active' AND (expires_at IS NULL OR expires_at > ?)`, userId, productId, now());
      if (!still) run('DELETE FROM activations WHERE user_id = ? AND product_id = ?', userId, productId);
    }
  });
}

/** productIds : les plugins couverts par un abonnement à la carte ; null pour un abonnement à tout le catalogue. */
export function setSubscription(userId, planId, { status, periodEnd, cancelAtPeriodEnd = 0, stripeId = null, productIds = null }) {
  run(`INSERT INTO subscriptions (user_id, plan_id, status, current_period_end, cancel_at_period_end, stripe_subscription, product_ids, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET plan_id = excluded.plan_id, status = excluded.status,
         current_period_end = excluded.current_period_end, cancel_at_period_end = excluded.cancel_at_period_end,
         stripe_subscription = excluded.stripe_subscription, product_ids = excluded.product_ids, updated_at = excluded.updated_at`,
    userId, planId, status, periodEnd, cancelAtPeriodEnd ? 1 : 0, stripeId,
    productIds?.length ? JSON.stringify(productIds) : null, now());
}

// cockpit : l'option Cockpit (1 ou 0) ; laissée de côté (null), celle déjà enregistrée reste.
export function setToolsSubscription(userId, { interval, status, periodEnd, cancelAtPeriodEnd = 0, stripeId = null, cockpit = null }) {
  run(`INSERT INTO tool_subscriptions (user_id, interval, status, current_period_end, cancel_at_period_end, stripe_subscription, updated_at, cockpit)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET interval = excluded.interval, status = excluded.status, current_period_end = excluded.current_period_end,
         cancel_at_period_end = excluded.cancel_at_period_end, stripe_subscription = excluded.stripe_subscription, updated_at = excluded.updated_at,
         cockpit = CASE WHEN ? IS NULL THEN tool_subscriptions.cockpit ELSE excluded.cockpit END`,
    userId, interval === 'year' ? 'year' : 'month', status, periodEnd, cancelAtPeriodEnd ? 1 : 0, stripeId, now(), cockpit ? 1 : 0, cockpit);
}
/** L'abonnement aux outils d'un compte, tel que la page le montre ; null s'il n'en a jamais eu. */
export function toolsSubscription(userId) {
  const s = get('SELECT * FROM tool_subscriptions WHERE user_id = ?', userId);
  return !s ? null : { interval: s.interval, active: s.status === 'active' && s.current_period_end > now(), periodEnd: s.current_period_end, cancelAtPeriodEnd: !!s.cancel_at_period_end, cockpit: !!s.cockpit };
}

/** Ajoute le Cockpit à un abonnement CLOUD en cours : le prix passe à CLOUD + Cockpit, la différence est facturée au prorata. */
export async function addCockpit(userId) {
  const s = get('SELECT * FROM tool_subscriptions WHERE user_id = ?', userId);
  if (!s || s.status !== 'active' || s.current_period_end <= now()) throw new HttpError(404, 'Aucun abonnement ONIRIQUE CLOUD en cours.');
  if (s.cockpit) throw new HttpError(409, 'Le Cockpit est déjà dans ton abonnement.');
  const mode = paymentsMode();
  if (mode === 'demo' && !s.stripe_subscription) return run('UPDATE tool_subscriptions SET cockpit = 1, updated_at = ? WHERE user_id = ?', now(), userId);
  const platform = stripeAccount('onirique');
  if (mode !== 'stripe' || !s.stripe_subscription || !platform) throw new HttpError(409, "Cet abonnement ne peut pas changer d'ici : écris au support.");
  const item = (await stripe('GET', `/subscriptions/${s.stripe_subscription}`, undefined, platform.key)).items.data[0];
  const updated = await stripe('POST', `/subscriptions/${s.stripe_subscription}`, {
    items: { 0: { id: item.id, price_data: { currency: 'eur', unit_amount: TOOLS.prices[s.interval] + TOOLS.cockpit[s.interval], recurring: { interval: s.interval },
      tax_behavior: 'inclusive', product: typeof item.price.product === 'string' ? item.price.product : item.price.product.id } } },
    proration_behavior: 'always_invoice', payment_behavior: 'pending_if_incomplete',
  }, platform.key);
  if (updated.pending_update) throw new HttpError(402, "Le paiement de la différence n'est pas passé : le Cockpit n'est pas ajouté. Vérifie ta carte (Paiement et factures).");
  // Les métadonnées s'ajoutent à celles déjà là (user_id, tools) : le webhook garde ainsi l'option.
  applyStripeSubscription(await stripe('POST', `/subscriptions/${s.stripe_subscription}`, { metadata: { cockpit: '1' } }, platform.key));
}

//==============================================================================
//  Comptes Stripe : un par créateur de plugins (ONIRIQUE et chaque partenaire), branché depuis le panel admin
//==============================================================================
const STRIPE_VERSION = '2025-03-31.basil'; // la première version qui connaît Managed Payments
const STRIPE_EVENTS = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'charge.refunded', 'charge.dispute.closed',
  'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'invoice.paid'];

/** Met les webhooks déjà branchés à jour de STRIPE_EVENTS (au démarrage), sans changer leur secret. */
export async function syncStripeHooks() {
  const creators = [...new Set(['onirique', ...get(`SELECT GROUP_CONCAT(creator) AS c FROM stripe_accounts`).c?.split(',') ?? []])];
  for (const creator of creators) {
    const account = stripeAccount(creator);
    if (!account) continue;
    const url = `${config.publicUrl}/api/stripe/webhook/${creator}`;
    for (const hook of (await stripe('GET', '/webhook_endpoints?limit=100', undefined, account.key)).data) {
      if (hook.url === url && STRIPE_EVENTS.some((e) => !hook.enabled_events.includes(e))) {
        await stripe('POST', `/webhook_endpoints/${hook.id}`, { enabled_events: STRIPE_EVENTS }, account.key);
      }
    }
  }
}

// Les clés sont chiffrées dans la base avec une clé gardée à part (dossier keys/) : une copie de la base seule ne les livre pas.
const sealPath = path.join(config.keysDir, 'secrets.key');
if (!fs.existsSync(sealPath)) fs.writeFileSync(sealPath, crypto.randomBytes(32), { mode: 0o600 });
const sealKey = fs.readFileSync(sealPath);
export function seal(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', sealKey, iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}
export function unseal(stored) {
  const raw = Buffer.from(stored, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', sealKey, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

/** Le compte Stripe d'un créateur : celui du panel admin, sinon, pour ONIRIQUE, celui du fichier .env (onirique-stripe). */
export function stripeAccount(creator) {
  const row = get('SELECT * FROM stripe_accounts WHERE creator = ?', String(creator));
  if (row) {
    return { creator: row.creator, key: unseal(row.secret_key), hook: unseal(row.webhook_secret), hookId: row.webhook_id,
      name: row.name, test: !!row.test, managed: !!row.managed };
  }
  if (creator === 'onirique' && config.stripeSecretKey) {
    return { creator, key: config.stripeSecretKey, hook: config.stripeWebhookSecret, hookId: null, name: '',
      test: config.stripeSecretKey.includes('_test_'), managed: config.stripeManaged, fromEnv: true };
  }
  return null;
}

/** Ce que le panel admin affiche d'un compte : jamais ses clés. */
export function stripeAccountView(creator) {
  const account = stripeAccount(creator);
  return { creator, connected: !!account, name: account?.name ?? '', test: !!account?.test, managed: account ? account.managed : true, fromEnv: !!account?.fromEnv };
}

/**
 * Le mode de vente en vigueur. Sans réglage dans le fichier .env, la vente par Stripe s'ouvre toute seule dès qu'un
 * compte est branché depuis le panel admin ; un fondateur peut la refermer (réglage payments_open).
 */
export const paymentsMode = () => (config.paymentsMode !== 'off' ? config.paymentsMode
  : setting('payments_open', true) && get('SELECT 1 AS yes FROM stripe_accounts LIMIT 1') ? 'stripe' : 'off');

/** Les créateurs dont les plugins peuvent être achetés par le public : compte branché, avec une clé réelle. */
export const sellers = (creators) => creators.filter((creator) => { const account = stripeAccount(creator); return account && !account.test; });

/** La vente : Stripe vendeur officiel (Managed Payments), ou vente en nom propre avec la case obligatoire des conditions. */
const sellerOptions = (managed) => (managed ? { managed_payments: { enabled: true } } : {
  // Conditions de vente, et fourniture immédiate d'un contenu numérique (ce qui met fin au droit de rétractation).
  // Demande une adresse de CGV réglée dans le tableau de bord Stripe.
  consent_collection: { terms_of_service: 'required' },
  custom_text: { terms_of_service_acceptance: { message:
    `J'accepte les [conditions générales de vente](${config.siteUrl}/cgv) et je demande à recevoir mon achat tout de suite : je renonce à mon droit de rétractation.` } },
});
const lineItems = (kind, name, cents, interval) => [{
  quantity: 1,
  price_data: {
    currency: 'eur', unit_amount: cents, recurring: kind === 'plan' ? { interval } : undefined,
    tax_behavior: 'inclusive', // les prix affichés sont TTC : la TVA est comprise dedans, pas ajoutée au paiement
    // Catégorie fiscale exigée par Managed Payments : logiciel téléchargé, ou logiciel par abonnement.
    product_data: { name, tax_code: kind === 'plan' ? 'txcd_10103100' : 'txcd_10202000' },
  },
}];

/**
 * Branche le compte Stripe d'un créateur. La clé est essayée pour de bon avant d'être gardée : le compte répond,
 * Stripe accepte une page de paiement faite comme celles du site, puis le webhook qui annonce les paiements est créé.
 */
export async function connectStripe(creator, secretKey, managed) {
  if (!/^(sk|rk)_(live|test)_[A-Za-z0-9]{10,}$/.test(secretKey)) {
    throw new HttpError(400, 'Ce n\'est pas une clé secrète Stripe : elle commence par sk_live_ ou sk_test_.');
  }
  const test = secretKey.includes('_test_');
  const account = await stripe('GET', '/account', undefined, secretKey);
  if (!test && !account.charges_enabled) throw new HttpError(400, 'Ce compte Stripe ne peut pas encore encaisser : terminez son activation dans le tableau de bord Stripe.');
  // Les abonnements passent tous par le compte ONIRIQUE : lui seul est essayé avec une page d'abonnement.
  for (const kind of creator === 'onirique' ? ['product', 'plan'] : ['product']) {
    const session = await stripe('POST', '/checkout/sessions', {
      mode: kind === 'plan' ? 'subscription' : 'payment', locale: 'fr', success_url: config.siteUrl,
      ...sellerOptions(managed), line_items: lineItems(kind, 'Essai de réglage ONIRIQUE', 100, 'month'),
    }, secretKey);
    await stripe('POST', `/checkout/sessions/${session.id}/expire`, undefined, secretKey).catch(() => {});
  }
  const url = `${config.publicUrl}/api/stripe/webhook/${creator}`;
  for (const hook of (await stripe('GET', '/webhook_endpoints?limit=100', undefined, secretKey)).data) {
    if (hook.url === url) await stripe('DELETE', `/webhook_endpoints/${hook.id}`, undefined, secretKey);
  }
  const hook = await stripe('POST', '/webhook_endpoints', { url, api_version: STRIPE_VERSION, enabled_events: STRIPE_EVENTS }, secretKey);
  saveStripeAccount(creator, { secretKey, webhookSecret: hook.secret, webhookId: hook.id, test, managed,
    name: account.settings?.dashboard?.display_name || account.business_profile?.name || account.email || account.id });
}

export function saveStripeAccount(creator, { secretKey, webhookSecret, webhookId = null, name = '', test = false, managed = true }) {
  run(`INSERT INTO stripe_accounts (creator, secret_key, webhook_secret, webhook_id, name, test, managed, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (creator) DO UPDATE SET secret_key = excluded.secret_key, webhook_secret = excluded.webhook_secret,
         webhook_id = excluded.webhook_id, name = excluded.name, test = excluded.test, managed = excluded.managed, updated_at = excluded.updated_at`,
    creator, seal(secretKey), seal(webhookSecret), webhookId, String(name).slice(0, 120), test ? 1 : 0, managed ? 1 : 0, now());
}

/** Débranche un compte : son webhook est retiré chez Stripe si possible, puis ses clés sont effacées d'ici. */
export async function disconnectStripe(creator) {
  const account = stripeAccount(creator);
  if (!account || account.fromEnv) throw new HttpError(404, 'Aucun compte Stripe branché depuis le panel pour ce créateur.');
  if (account.hookId) await stripe('DELETE', `/webhook_endpoints/${account.hookId}`, undefined, account.key).catch(() => {});
  run('DELETE FROM stripe_accounts WHERE creator = ?', creator);
}

//==============================================================================
//  Stripe (API REST, sans SDK)
//==============================================================================
function flatten(object, prefix = '', out = new URLSearchParams()) {
  for (const [key, value] of Object.entries(object)) {
    const name = prefix ? `${prefix}[${key}]` : key;
    if (value !== null && typeof value === 'object') flatten(value, name, out);
    else if (value !== undefined && value !== null) out.append(name, String(value));
  }
  return out;
}

async function stripe(method, path, body, key) {
  const response = await fetch(`https://api.stripe.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Stripe-Version': STRIPE_VERSION,
    },
    body: body ? flatten(body) : undefined,
  });
  const json = await response.json();
  if (!response.ok) throw new HttpError(502, `Stripe : ${json.error?.message || response.status}`);
  return json;
}

/** La remise d'un achat (code promo, remise de parrainage), telle qu'elle voyage chez Stripe ou Lemon Squeezy. */
const discountMeta = (item) => (item.discount ? {
  promo_id: item.discount.promoId ? String(item.discount.promoId) : undefined,
  welcome: item.discount.welcome ? '1' : undefined,
  discount_cents: String(item.discount.discountCents),
} : {});
const discountFrom = (meta = {}) => ({ promoId: Number(meta.promo_id) || null, welcome: meta.welcome === '1', discountCents: Number(meta.discount_cents) || 0 });

/** Le coupon Stripe des soldes pour cette remise d'abonnement : créé une fois, puis réutilisé (son id dit tout). */
async function saleCoupon(sale, key) {
  const id = `soldes-${new Date(sale.endsAt).toISOString().slice(0, 10)}-${sale.percent}-${sale.months}m`;
  try {
    return (await stripe('GET', `/coupons/${id}`, undefined, key)).id;
  } catch {
    return (await stripe('POST', '/coupons', {
      id, name: `${sale.name} ${sale.label}`, percent_off: sale.percent,
      // Un an payé d'un coup : la remise porte sur la première facture. Au mois : sur les premiers mois.
      ...(sale.months === 12 ? { duration: 'once' } : { duration: 'repeating', duration_in_months: sale.months }),
      redeem_by: Math.floor(sale.endsAt / 1000),
    }, key)).id;
  }
}

async function stripeCheckout(user, kind, item) {
  const recurring = kind === 'plan' || kind === 'tools' || kind === 'monthly' || kind === 'lease';
  // Un plugin au mois ou en plusieurs fois est encaissé, comme son achat, par son créateur ; les autres abonnements et les packs par ONIRIQUE.
  const creator = kind === 'monthly' || kind === 'lease' || kind === 'product' ? item.creator : 'onirique';
  const account = stripeAccount(creator);
  // Compte en mode essai : rien n'est encaissé, donc seuls l'équipe et le partenaire concerné peuvent commander, pour essayer.
  if (!account || (account.test && !isStaff(user) && user.role !== creator)) {
    throw new HttpError(503, recurring && kind !== 'monthly' && kind !== 'lease' ?'Les abonnements ne sont pas encore ouverts.' : 'Ce plugin n\'est pas encore en vente.');
  }
  // Un client Stripe n'existe que dans le compte qui l'a créé : il n'est réutilisé que chez ONIRIQUE.
  const customer = creator === 'onirique' ? user.stripe_customer : null;
  const body = {
    mode: recurring ? 'subscription' : 'payment',
    customer: customer || undefined,
    customer_email: customer ? undefined : user.email,
    client_reference_id: user.id,
    locale: 'fr',
    ...sellerOptions(account.managed),
    success_url: item.successUrl || `${config.publicUrl}/checkout/done`,
    cancel_url: item.cancelUrl || `${config.publicUrl}/checkout/cancelled`,
    metadata: { user_id: user.id, kind, ref_id: item.id, ...discountMeta(item) },
    // Avec un code promo, la page ne reste ouverte que le temps où le code est retenu (Stripe : 30 min au moins).
    expires_at: item.discount?.promoId ? Math.floor((now() + PROMO_PAGE_MS) / 1000) : undefined,
    // Les plugins d'un abonnement à la carte voyagent avec l'abonnement : c'est Stripe qui les rend au webhook.
    subscription_data: kind === 'plan'
      ? { metadata: { user_id: user.id, plan_id: item.id, product_ids: item.productIds ? JSON.stringify(item.productIds) : undefined } }
      : kind === 'tools' ? { metadata: { user_id: user.id, tools: item.interval, ...(item.cockpit ? { cockpit: '1' } : {}) } }
        : kind === 'monthly' ? { metadata: { user_id: user.id, monthly_product: item.id } }
          : kind === 'lease' ? { metadata: { user_id: user.id, lease_product: item.id, lease_months: item.leaseMonths } } : undefined,
    line_items: lineItems(recurring ? 'plan' : kind, item.name, item.price_cents, item.interval),
  };
  // Soldes sur un abonnement : un coupon Stripe remet le début de l'abonnement (la première année, ou les premiers mois),
  // puis le prix normal revient tout seul. Si Stripe refuse la remise, la page de paiement s'ouvre quand même, au prix
  // normal (c'est celui que le client voit et paie), et l'erreur est notée.
  if (kind === 'plan' && item.sale) {
    try {
      return { mode: 'stripe', url: (await stripe('POST', '/checkout/sessions', { ...body, discounts: [{ coupon: await saleCoupon(item.sale, account.key) }] }, account.key)).url };
    } catch (error) {
      console.error("[soldes] remise d'abonnement refusée par Stripe :", error.message);
    }
  }
  const session = await stripe('POST', '/checkout/sessions', body, account.key);
  return { mode: 'stripe', url: session.url };
}

// Selon la version de l'API, la fin de période est sur l'abonnement ou sur sa ligne.
const stripePeriodEnd = (sub) => (sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end ?? 0) * 1000;

// Un plugin au mois : sa licence dure jusqu'à la fin du mois payé, plus quelques jours le temps que le paiement suivant passe.
const MONTHLY_GRACE = 3 * 86400_000;
/** Crée ou prolonge la licence d'un plugin au mois ; ref : l'abonnement (Stripe, ou démo) qui la porte. */
export function applyMonthly(userId, product, { ref, live, periodEnd, provider = 'stripe' }) {
  const bundle = `sub:${ref}`;
  const license = get('SELECT * FROM licenses WHERE user_id = ? AND bundle = ?', userId, bundle);
  const expiresAt = live ? periodEnd + MONTHLY_GRACE : Math.min(now(), periodEnd + MONTHLY_GRACE);
  if (license) return run('UPDATE licenses SET expires_at = ? WHERE id = ?', expiresAt, license.id);
  if (live) createLicense({ productId: product.id, userId, type: 'timed', expiresAt, source: provider, note: 'Abonnement mensuel', bundle });
}
function applyStripeMonthly(sub, account) {
  const userId = Number(sub.metadata?.user_id);
  const product = get('SELECT * FROM products WHERE id = ? AND creator = ?', Number(sub.metadata?.monthly_product), account.creator);
  if (!userId || !product) return null;
  applyMonthly(userId, product, { ref: sub.id, live: ['active', 'trialing', 'past_due'].includes(sub.status), periodEnd: stripePeriodEnd(sub) });
  return product;
}

// Le paiement en plusieurs fois : le prix du plugin (soldé s'il l'est) en mensualités, de LEASE.minMonths à
// LEASE.months au choix du client. Tant qu'il n'est pas soldé, la licence suit les mois payés, comme au mois ; à la
// dernière mensualité, elle devient définitive et l'abonnement Stripe s'arrête. Arrêté avant, le plugin s'en va à la fin
// du mois payé, sans remboursement.
export const LEASE = { minMonths: 2, months: 10, minCents: 3000 };
export const leaseMonthlyCents = (totalCents, months = LEASE.months) => Math.ceil(totalCents / months);
/** Crée, prolonge ou solde la licence d'un plugin pris en plusieurs fois ; paid : les mensualités payées. Rend true quand il vient d'être soldé. */
export function applyLease(userId, product, { ref, live, periodEnd, paid, months = LEASE.months, provider = 'stripe' }) {
  const bundle = `lease:${ref}`;
  const license = get('SELECT * FROM licenses WHERE user_id = ? AND bundle = ?', userId, bundle);
  if (license?.type === 'perpetual') return false;
  if (paid >= months) {
    if (license) run(`UPDATE licenses SET type = 'perpetual', expires_at = NULL, note = ? WHERE id = ?`, `Payé en ${months} fois`, license.id);
    else createLicense({ productId: product.id, userId, source: provider, note: `Payé en ${months} fois`, bundle });
    return true;
  }
  const expiresAt = live ? periodEnd + MONTHLY_GRACE : Math.min(now(), periodEnd + MONTHLY_GRACE);
  const note = `Paiement en ${months} fois · ${paid}/${months}${license?.note?.includes('résilié') ? ' · résilié' : ''}`;
  if (license) run('UPDATE licenses SET expires_at = ?, note = ? WHERE id = ?', expiresAt, note, license.id);
  else if (live) createLicense({ productId: product.id, userId, type: 'timed', expiresAt, source: provider, note, bundle });
  return false;
}
async function applyStripeLease(sub, account) {
  const userId = Number(sub.metadata?.user_id);
  const product = get('SELECT * FROM products WHERE id = ? AND creator = ?', Number(sub.metadata?.lease_product), account.creator);
  if (!userId || !product) return null;
  const months = Number(sub.metadata.lease_months) || LEASE.months;
  // Les mensualités payées, comptées chez Stripe : la seule source sûre, quel que soit l'ordre d'arrivée des événements.
  const invoices = await stripe('GET', `/invoices?subscription=${encodeURIComponent(sub.id)}&status=paid&limit=100`, undefined, account.key);
  const paid = invoices.data.filter((invoice) => invoice.amount_paid > 0).length;
  const live = ['active', 'trialing', 'past_due'].includes(sub.status);
  if (applyLease(userId, product, { ref: sub.id, live, periodEnd: stripePeriodEnd(sub), paid, months })) {
    if (sub.status !== 'canceled') await stripe('DELETE', `/subscriptions/${sub.id}`, undefined, account.key)
      .catch((error) => console.error('Fin du paiement en plusieurs fois :', error.message));
    const user = get('SELECT email, name FROM users WHERE id = ?', userId);
    if (user) {
      sendMail(user.email, `${product.name} est à vous — ONIRIQUE`,
        `Bonjour${user.name ? ' ' + user.name : ''},\n\nVotre dernière mensualité est payée : ${product.name} est à vous, avec une licence définitive. `
        + `Plus aucun prélèvement.\n\nApplication et compte : ${config.siteUrl}\n\nONIRIQUE`, undefined, { eyebrow: 'Commande' })
        .catch((error) => console.error('Fin du paiement en plusieurs fois :', error.message));
    }
  }
  return { ...product, leaseMonths: months };
}

function applyStripeSubscription(sub) {
  const userId = Number(sub.metadata?.user_id);
  if (userId && sub.metadata?.tools) {
    return setToolsSubscription(userId, { interval: sub.metadata.tools, status: ['active', 'trialing', 'past_due'].includes(sub.status) ? 'active' : 'ended',
      periodEnd: stripePeriodEnd(sub), cancelAtPeriodEnd: sub.cancel_at_period_end, stripeId: sub.id, cockpit: sub.metadata.cockpit === '1' ? 1 : 0 });
  }
  const planId = Number(sub.metadata?.plan_id);
  if (!userId || !planId) return;
  const live = ['active', 'trialing', 'past_due'].includes(sub.status);
  setSubscription(userId, planId, {
    status: live ? 'active' : 'ended',
    periodEnd: stripePeriodEnd(sub),
    cancelAtPeriodEnd: sub.cancel_at_period_end,
    stripeId: sub.id,
    productIds: parseProductIds(sub.metadata?.product_ids),
  });
}

export function verifyStripeSignature(rawBody, header, secret) {
  if (!secret) throw new HttpError(400, 'Webhook sans secret.'); // une clé vide se devine : rien n'est accepté
  const parts = Object.fromEntries(String(header || '').split(',').map((part) => part.split('=')));
  if (!parts.t || !parts.v1) throw new HttpError(400, 'Signature absente.');
  if (Math.abs(now() / 1000 - Number(parts.t)) > 300) throw new HttpError(400, 'Signature périmée.');
  const expected = crypto.createHmac('sha256', secret).update(`${parts.t}.${rawBody}`).digest();
  const given = Buffer.from(parts.v1, 'hex');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    throw new HttpError(400, 'Signature invalide.');
  }
}

/** account : le compte Stripe (stripeAccount) dont le webhook a reçu l'événement. Il n'agit que sur ses propres plugins. */
export async function handleStripeEvent(event, account) {
  const object = event.data.object;
  const platform = account.creator === 'onirique'; // les abonnements et les clients enregistrés ne passent que par ONIRIQUE
  // Paiement différé (virement, prélèvement) : la commande n'est honorée qu'une fois l'argent reçu.
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const userId = Number(object.metadata?.user_id);
    if (!userId) return;
    if (object.customer && platform) run('UPDATE users SET stripe_customer = ? WHERE id = ?', object.customer, userId);
    if (object.mode === 'payment' && object.payment_status === 'paid' && object.metadata?.kind === 'pack' && platform) {
      const pack = get('SELECT * FROM packs WHERE id = ?', Number(object.metadata.ref_id));
      const paid = object.amount_total ?? pack?.price_cents ?? 0;
      if (pack && grantPack(userId, pack, 'stripe', object.id, paid)) {
        rewardSponsor(userId);
        confirmOrder(userId, `Pack ${pack.name} — licences définitives`, paid, '', stripeProvider(account), object.currency || 'eur');
      }
    } else if (object.mode === 'payment' && object.payment_status === 'paid') {
      const product = get('SELECT * FROM products WHERE id = ? AND creator = ?', Number(object.metadata.ref_id), account.creator);
      const paid = object.amount_total ?? product?.price_cents ?? 0;
      const granted = product && grantProduct(userId, product, 'stripe', object.id, paid);
      if (granted) {
        afterPurchase(userId, product.id, { ...discountFrom(object.metadata), orderRef: object.id, paidCents: paid });
        confirmOrder(userId, productLine(product, granted), paid, '', stripeProvider(account), object.currency || 'eur');
      }
    } else if (object.mode === 'subscription' && object.subscription && object.metadata?.kind === 'monthly') {
      const product = applyStripeMonthly(await stripe('GET', `/subscriptions/${object.subscription}`, undefined, account.key), account);
      if (product && event.type === 'checkout.session.completed' && recordOrder(userId, 'monthly', product.id, object.amount_total ?? 0, 'stripe', object.id)) {
        confirmOrder(userId, `${product.name} — abonnement mensuel`, object.amount_total ?? 0,
          `, puis le même montant chaque mois jusqu'à résiliation (page Compte du site)`, stripeProvider(account), object.currency || 'eur');
      }
    } else if (object.mode === 'subscription' && object.subscription && object.metadata?.kind === 'lease') {
      const product = await applyStripeLease(await stripe('GET', `/subscriptions/${object.subscription}`, undefined, account.key), account);
      if (product && event.type === 'checkout.session.completed' && recordOrder(userId, 'lease', product.id, object.amount_total ?? 0, 'stripe', object.id)) {
        confirmOrder(userId, `${product.name} — paiement en ${product.leaseMonths} fois`, object.amount_total ?? 0,
          `, puis le même montant chaque mois, ${product.leaseMonths} mensualités en tout : à la dernière, le plugin est à vous pour de bon (page Abonnement du site)`,
          stripeProvider(account), object.currency || 'eur');
      }
    } else if (object.mode === 'subscription' && object.subscription && platform && object.metadata?.kind === 'tools') {
      const sub = await stripe('GET', `/subscriptions/${object.subscription}`, undefined, account.key);
      applyStripeSubscription(sub);
      if (event.type === 'checkout.session.completed' && recordOrder(userId, 'tools', 0, object.amount_total ?? 0, 'stripe', object.id)) {
        confirmOrder(userId, `Abonnement ${TOOLS.name}${sub.metadata?.cockpit === '1' ? ' + Cockpit' : ''}`, object.amount_total ?? 0,
          `, puis le même montant chaque ${sub.metadata?.tools === 'year' ? 'année' : 'mois'} jusqu'à résiliation (${config.siteUrl}/cloud)`, stripeProvider(account),
          object.currency || 'eur', `ONIRIQUE CLOUD et votre page de liens sont ouverts : ${config.siteUrl}/mes-sons\n`);
      }
    } else if (object.mode === 'subscription' && object.subscription && platform) {
      applyStripeSubscription(await stripe('GET', `/subscriptions/${object.subscription}`, undefined, account.key));
      const plan = get('SELECT name, interval FROM plans WHERE id = ?', Number(object.metadata.ref_id));
      if (plan && event.type === 'checkout.session.completed') {
        // Le premier paiement entre dans l'historique des achats (les renouvellements, eux, restent chez Stripe).
        recordOrder(userId, 'plan', Number(object.metadata.ref_id), object.amount_total ?? 0, 'stripe', object.id);
        if (object.amount_total > 0) rewardSponsor(userId); // un abonnement payé compte comme premier achat d'un filleul
        confirmOrder(userId, `Abonnement ${plan.name}`, object.amount_total ?? 0,
          `, puis le même montant chaque ${plan.interval === 'year' ? 'année' : 'mois'} jusqu'à résiliation (onglet Abonnement de l'application)`, stripeProvider(account), object.currency || 'eur');
      }
    }
  } else if (event.type === 'charge.refunded' || event.type === 'charge.dispute.closed') {
    // Remboursement complet (par l'éditeur, ou par Stripe quand il est le vendeur) ou litige perdu : l'argent est
    // repris, la licence aussi. La commande est retrouvée par son paiement.
    const gone = event.type === 'charge.refunded' ? object.refunded : object.status === 'lost';
    if (!gone || !object.payment_intent) return;
    const session = (await stripe('GET', `/checkout/sessions?payment_intent=${encodeURIComponent(object.payment_intent)}&limit=1`, undefined, account.key)).data?.[0];
    const userId = Number(session?.metadata?.user_id), productId = Number(session?.metadata?.ref_id);
    if (session?.metadata?.kind === 'pack' && userId && platform && get('SELECT id FROM orders WHERE provider_ref = ?', session.id)) return revokePack(userId, session.id);
    if (session?.mode === 'payment' && userId && productId && get('SELECT id FROM orders WHERE provider_ref = ?', session.id)
        && get('SELECT id FROM products WHERE id = ? AND creator = ?', productId, account.creator)) revokePurchase(userId, productId, 'stripe');
  } else if (event.type.startsWith('customer.subscription.') && object.metadata?.monthly_product) {
    applyStripeMonthly(object, account);
  } else if (event.type.startsWith('customer.subscription.') && object.metadata?.lease_product) {
    await applyStripeLease(object, account);
  } else if (event.type === 'invoice.paid') {
    // Une mensualité payée : seul le paiement en plusieurs fois s'en sert (le compte des mois payés).
    const details = object.parent?.subscription_details ?? object.subscription_details;
    const subId = details?.subscription ?? object.subscription;
    if (subId && details?.metadata?.lease_product) await applyStripeLease(await stripe('GET', `/subscriptions/${subId}`, undefined, account.key), account);
  } else if (event.type.startsWith('customer.subscription.') && platform && object.metadata?.product_ids) {
    // À la carte : la liste change en deux temps (prix, puis liste) et Stripe n'envoie pas les événements dans l'ordre.
    // Un événement en retard remettrait l'ancienne liste : on relit l'abonnement tel qu'il est maintenant.
    applyStripeSubscription(await stripe('GET', `/subscriptions/${object.id}`, undefined, account.key));
  } else if (event.type.startsWith('customer.subscription.') && platform) {
    applyStripeSubscription(object);
  }
}

//==============================================================================
//  Lemon Squeezy : revendeur officiel, il encaisse, facture, gère la TVA et reverse le reste
//==============================================================================
async function lemon(method, path, body) {
  const response = await fetch(`https://api.lemonsqueezy.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${config.lemonApiKey}`,
      Accept: 'application/vnd.api+json',
      'Content-Type': 'application/vnd.api+json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new HttpError(502, `Lemon Squeezy : ${json.errors?.[0]?.detail || response.status}`);
  return json;
}

async function lemonCheckout(user, kind, item) {
  const variant = kind === 'plan' ? config.lemonVariants[item.interval] : config.lemonVariants.once;
  if (!variant) throw new HttpError(503, 'Cette formule n\'est pas encore ouverte à la vente.');
  const { data } = await lemon('POST', '/checkouts', { data: {
    type: 'checkouts',
    attributes: {
      custom_price: item.price_cents, // pour un abonnement, ce prix vaut aussi pour chaque renouvellement
      product_options: { name: item.name, redirect_url: `${config.publicUrl}/checkout/done`, enabled_variants: [Number(variant)] },
      checkout_options: { locale: 'fr' },
      // Ces valeurs reviennent telles quelles dans chaque événement de la commande ou de l'abonnement.
      checkout_data: { email: user.email, custom: {
        user_id: String(user.id), kind, ref_id: String(item.id), ...discountMeta(item),
        product_ids: item.productIds ? JSON.stringify(item.productIds) : undefined,
      } },
    },
    relationships: {
      store: { data: { type: 'stores', id: String(config.lemonStoreId) } },
      variant: { data: { type: 'variants', id: String(variant) } },
    },
  } });
  return { mode: 'lemon', url: data.attributes.url };
}

export function verifyLemonSignature(rawBody, header) {
  if (!config.lemonWebhookSecret) throw new HttpError(400, 'Webhook sans secret.');
  const expected = crypto.createHmac('sha256', config.lemonWebhookSecret).update(rawBody).digest();
  const given = Buffer.from(String(header || ''), 'hex');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) throw new HttpError(400, 'Signature invalide.');
}

export function handleLemonEvent(event) {
  const name = String(event.meta?.event_name || '');
  const custom = event.meta?.custom_data || {};
  const attributes = event.data?.attributes || {};
  const userId = Number(custom.user_id), refId = Number(custom.ref_id);
  if (!userId || !refId) return; // une vente faite hors de ce site : rien à accorder ici
  const orderRef = `ls_order_${event.data.id}`;

  if (name === 'order_created') {
    if (attributes.status !== 'paid') return;
    if (custom.kind === 'pack') {
      const pack = get('SELECT * FROM packs WHERE id = ?', refId);
      const paid = attributes.total ?? pack?.price_cents ?? 0;
      if (pack && grantPack(userId, pack, 'lemon', orderRef, paid)) {
        rewardSponsor(userId);
        confirmOrder(userId, `Pack ${pack.name} — licences définitives`, paid, '', 'lemon');
      }
    } else if (custom.kind === 'product') {
      const product = get('SELECT * FROM products WHERE id = ?', refId);
      const paid = attributes.total ?? product?.price_cents ?? 0;
      const granted = product && grantProduct(userId, product, 'lemon', orderRef, paid);
      if (granted) {
        afterPurchase(userId, product.id, { ...discountFrom(custom), orderRef, paidCents: paid });
        confirmOrder(userId, productLine(product, granted), paid, '', 'lemon');
      }
    } else if (custom.kind === 'plan') {
      // La première échéance d'un abonnement : l'accès lui-même arrive par l'événement subscription_created.
      const plan = get('SELECT name, interval FROM plans WHERE id = ?', refId);
      if (plan && recordOrder(userId, 'plan', refId, attributes.total ?? 0, 'lemon', orderRef)) {
        if (attributes.total > 0) rewardSponsor(userId);
        confirmOrder(userId, `Abonnement ${plan.name}`, attributes.total ?? 0,
          `, puis le même montant chaque ${plan.interval === 'year' ? 'année' : 'mois'} jusqu'à résiliation (onglet Abonnement de l'application)`, 'lemon');
      }
    }
  } else if (name === 'order_refunded') {
    // Remboursement complet d'un achat : la licence qu'il avait créée est révoquée, et ses machines libérées.
    if (custom.kind === 'pack' && attributes.status === 'refunded' && get('SELECT id FROM orders WHERE provider_ref = ?', orderRef)) return revokePack(userId, orderRef);
    if (custom.kind !== 'product' || attributes.status !== 'refunded' || !get('SELECT id FROM orders WHERE provider_ref = ?', orderRef)) return;
    revokePurchase(userId, refId, 'lemon');
  } else if (name.startsWith('subscription_') && !name.startsWith('subscription_payment')) {
    // Résilié : l'abonné garde l'accès jusqu'à la fin de la période payée (ends_at), puis reçoit « expired ».
    const cancelled = attributes.status === 'cancelled';
    const live = ['on_trial', 'active', 'past_due', 'cancelled'].includes(attributes.status);
    setSubscription(userId, refId, {
      status: live ? 'active' : 'ended',
      periodEnd: Date.parse(cancelled ? attributes.ends_at : attributes.renews_at) || 0,
      cancelAtPeriodEnd: cancelled,
      stripeId: String(event.data.id),
      productIds: parseProductIds(custom.product_ids),
    });
  }
}

//==============================================================================
//  Points d'entrée
//==============================================================================
export async function checkout(user, kind, item) {
  if (item.price_cents === 0 && kind === 'product') {
    // Gratuit par lui-même, ou rendu gratuit par un code (un plugin offert à un parrain, par exemple).
    if (grantProduct(user.id, item, item.discount ? 'promo' : 'free')) afterPurchase(user.id, item.id, item.discount ?? {});
    return { mode: 'free', granted: true };
  }
  const mode = paymentsMode();
  if (kind === 'monthly' && mode === 'demo') {
    applyMonthly(user.id, item, { ref: `demo_${crypto.randomBytes(8).toString('hex')}`, live: true, periodEnd: now() + PERIOD_MS.month, provider: 'demo' });
    return { mode: 'demo', granted: true };
  }
  if (kind === 'lease' && mode === 'demo') {
    applyLease(user.id, item, { ref: `demo_${crypto.randomBytes(8).toString('hex')}`, live: true, periodEnd: now() + PERIOD_MS.month, paid: 1, months: item.leaseMonths, provider: 'demo' });
    return { mode: 'demo', granted: true };
  }
  if ((kind === 'monthly' || kind === 'lease') && mode !== 'stripe') throw new HttpError(503, 'Les achats ne sont pas encore ouverts.');
  if (kind === 'tools' && mode === 'demo') {
    setToolsSubscription(user.id, { interval: item.interval, status: 'active', periodEnd: now() + PERIOD_MS[item.interval], cockpit: item.cockpit ? 1 : 0 });
    return { mode: 'demo', granted: true };
  }
  if (kind === 'tools' && mode !== 'stripe') throw new HttpError(503, 'Les abonnements ne sont pas encore ouverts.');
  if (mode === 'demo') {
    if (kind === 'pack') {
      if (grantPack(user.id, get('SELECT * FROM packs WHERE id = ?', item.id), 'demo', null, item.price_cents)) rewardSponsor(user.id);
      return { mode: 'demo', granted: true };
    }
    if (kind === 'product' && grantProduct(user.id, item, 'demo', null, item.price_cents)) afterPurchase(user.id, item.id, item.discount ?? {});
    else setSubscription(user.id, item.id, { status: 'active', periodEnd: now() + PERIOD_MS[item.interval], productIds: item.productIds ?? null });
    return { mode: 'demo', granted: true };
  }
  if (mode !== 'stripe' && mode !== 'lemon') throw new HttpError(503, 'Les achats ne sont pas encore ouverts.');
  const release = holdPromo(user.id, item.id, item.discount);
  try {
    return await (mode === 'stripe' ? stripeCheckout(user, kind, item) : lemonCheckout(user, kind, item));
  } catch (error) {
    release();
    throw error;
  }
}

export async function cancelSubscription(userId) {
  const sub = get('SELECT * FROM subscriptions WHERE user_id = ?', userId);
  if (!sub || sub.status !== 'active') throw new HttpError(404, 'Aucun abonnement en cours.');
  const platform = stripeAccount('onirique');
  if (sub.stripe_subscription && paymentsMode() === 'stripe' && platform) {
    await stripe('POST', `/subscriptions/${sub.stripe_subscription}`, { cancel_at_period_end: true }, platform.key);
  }
  // Chez Lemon Squeezy, supprimer un abonnement le résilie à la fin de la période payée.
  if (sub.stripe_subscription && paymentsMode() === 'lemon') await lemon('DELETE', `/subscriptions/${sub.stripe_subscription}`);
  run('UPDATE subscriptions SET cancel_at_period_end = 1, updated_at = ? WHERE user_id = ?', now(), userId);
}

/** Résilie l'abonnement aux outils à la fin de la période payée : l'accès reste ouvert jusque-là. */
export async function cancelToolsSubscription(userId) {
  const sub = get('SELECT * FROM tool_subscriptions WHERE user_id = ?', userId);
  if (!sub || sub.status !== 'active') throw new HttpError(404, 'Aucun abonnement en cours.');
  const platform = stripeAccount('onirique');
  if (sub.stripe_subscription && platform) await stripe('POST', `/subscriptions/${sub.stripe_subscription}`, { cancel_at_period_end: true }, platform.key);
  run('UPDATE tool_subscriptions SET cancel_at_period_end = 1, updated_at = ? WHERE user_id = ?', now(), userId);
}

/** Annule une résiliation pas encore arrivée à terme : l'abonnement (aux plugins, ou aux outils) sera de nouveau reconduit. */
export async function resumeSubscription(userId, tools = false) {
  const table = tools ? 'tool_subscriptions' : 'subscriptions';
  const sub = get(`SELECT * FROM ${table} WHERE user_id = ?`, userId);
  if (!sub || sub.status !== 'active' || sub.current_period_end <= now()) throw new HttpError(404, 'Aucun abonnement en cours.');
  if (sub.stripe_subscription) {
    const platform = stripeAccount('onirique');
    // Chez Lemon Squeezy, la résiliation a supprimé l'abonnement : il ne se reprend pas d'ici.
    if (paymentsMode() === 'lemon' || !platform) throw new HttpError(409, "Cet abonnement ne peut pas reprendre d'ici : écris au support.");
    await stripe('POST', `/subscriptions/${sub.stripe_subscription}`, { cancel_at_period_end: false }, platform.key);
  }
  run(`UPDATE ${table} SET cancel_at_period_end = 0, updated_at = ? WHERE user_id = ?`, now(), userId);
}

/**
 * Passe l'abonnement aux plugins en cours à une autre formule (d'ESSENTIAL ou d'à la carte vers ALL ACCESS, du mois à
 * l'année…). Stripe facture tout de suite la différence au prorata ; si ce paiement échoue, rien ne change.
 */
export async function changeSubscription(userId, plan) {
  const sub = get('SELECT * FROM subscriptions WHERE user_id = ?', userId);
  if (!sub || sub.status !== 'active' || sub.current_period_end <= now()) throw new HttpError(404, 'Aucun abonnement en cours.');
  if (sub.plan_id === plan.id) throw new HttpError(409, 'Tu as déjà cette formule.');
  const mode = paymentsMode();
  if (mode === 'demo' && !sub.stripe_subscription) return setSubscription(userId, plan.id, { status: 'active', periodEnd: sub.current_period_end });
  const platform = stripeAccount('onirique');
  // Un abonnement offert (sans paiement) ou passé par Lemon Squeezy ne change pas de formule d'ici.
  if (mode !== 'stripe' || !sub.stripe_subscription || !platform) throw new HttpError(409, "Cet abonnement ne peut pas changer de formule d'ici : écris au support.");
  const current = await stripe('GET', `/subscriptions/${sub.stripe_subscription}`, undefined, platform.key);
  const product = await stripe('POST', '/products', { name: plan.name, tax_code: 'txcd_10103100' }, platform.key);
  const updated = await stripe('POST', `/subscriptions/${sub.stripe_subscription}`, {
    items: { 0: { id: current.items.data[0].id, price_data: { currency: 'eur', unit_amount: plan.price_cents, recurring: { interval: plan.interval },
      tax_behavior: 'inclusive', product: product.id } } },
    proration_behavior: 'always_invoice', payment_behavior: 'pending_if_incomplete',
  }, platform.key);
  if (updated.pending_update) throw new HttpError(402, "Le paiement de la différence n'est pas passé : ta formule ne change pas. Vérifie ta carte (Paiement et factures).");
  // Ce paramètre ne s'envoie pas avec pending_if_incomplete : la formule et la reprise suivent, une fois le paiement passé.
  applyStripeSubscription(await stripe('POST', `/subscriptions/${sub.stripe_subscription}`, {
    cancel_at_period_end: false, metadata: { user_id: userId, plan_id: plan.id, product_ids: '' },
  }, platform.key));
}

/**
 * Ajoute des plugins à un abonnement à la carte en cours (products : déjà vérifiés, ONIRIQUE et payants). Le prix passe
 * à celui de la nouvelle liste ; Stripe facture tout de suite la différence au prorata, et si ce paiement échoue, rien
 * ne change. Renvoie la nouvelle liste.
 */
export async function addToPick(userId, products) {
  const sub = get(`SELECT s.*, p.kind AS plan_kind, p.name AS plan_name, p.product_ids AS plan_product_ids, p.interval
    FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.user_id = ?`, userId);
  if (!sub || sub.status !== 'active' || sub.current_period_end <= now()) throw new HttpError(404, 'Aucun abonnement en cours.');
  if (sub.plan_kind !== 'pick') {
    throw new HttpError(409, parseProductIds(sub.plan_product_ids)
      ? `Votre formule ${sub.plan_name} a sa liste de plugins : passez à ALL ACCESS pour avoir tout le catalogue.`
      : `Votre formule ${sub.plan_name} couvre déjà tous les plugins ONIRIQUE.`);
  }
  const current = parseProductIds(sub.product_ids) ?? [];
  const added = products.filter((p) => !current.includes(p.id));
  if (!added.length) throw new HttpError(409, 'Ces plugins sont déjà dans votre abonnement.');
  const ids = [...current, ...added.map((p) => p.id)];
  if (ids.length > 50) throw new HttpError(400, 'Un abonnement à la carte compte 50 plugins au plus.');
  const mode = paymentsMode();
  if (mode === 'demo' && !sub.stripe_subscription) {
    setSubscription(userId, sub.plan_id, { status: 'active', periodEnd: sub.current_period_end, cancelAtPeriodEnd: sub.cancel_at_period_end, productIds: ids });
    return ids;
  }
  const platform = stripeAccount('onirique');
  // Un abonnement offert (sans paiement) ou passé par Lemon Squeezy ne change pas d'ici.
  if (mode !== 'stripe' || !sub.stripe_subscription || !platform) throw new HttpError(409, "Cet abonnement ne peut pas changer d'ici : écrivez au support.");
  const names = ids.map((id) => get('SELECT name FROM products WHERE id = ?', id)?.name).filter(Boolean);
  const stripeSub = await stripe('GET', `/subscriptions/${sub.stripe_subscription}`, undefined, platform.key);
  const product = await stripe('POST', '/products', {
    name: `ONIRIQUE à la carte — ${names.map((n) => n.replace(/^ONIRIQUE\s+/i, '')).join(', ')}`.slice(0, 120), tax_code: 'txcd_10103100',
  }, platform.key);
  const updated = await stripe('POST', `/subscriptions/${sub.stripe_subscription}`, {
    items: { 0: { id: stripeSub.items.data[0].id, price_data: { currency: 'eur', unit_amount: pickPriceCents(ids.length), recurring: { interval: sub.interval },
      tax_behavior: 'inclusive', product: product.id } } },
    proration_behavior: 'always_invoice', payment_behavior: 'pending_if_incomplete',
  }, platform.key);
  if (updated.pending_update) throw new HttpError(402, "Le paiement de la différence n'est pas passé : aucun plugin n'est ajouté. Vérifiez votre carte (Paiement et factures).");
  // La liste suit, une fois le paiement passé (ce paramètre ne s'envoie pas avec pending_if_incomplete).
  applyStripeSubscription(await stripe('POST', `/subscriptions/${sub.stripe_subscription}`, {
    metadata: { user_id: userId, plan_id: sub.plan_id, product_ids: JSON.stringify(ids) },
  }, platform.key));
  return ids;
}

/** La page Stripe du client : carte bancaire, factures. Seulement pour un compte qui a déjà payé chez ONIRIQUE. */
export async function billingPortal(user) {
  const platform = stripeAccount('onirique');
  if (paymentsMode() !== 'stripe' || !platform || !user.stripe_customer) throw new HttpError(404, 'Aucun paiement enregistré sur ce compte.');
  return (await stripe('POST', '/billing_portal/sessions', { customer: user.stripe_customer, return_url: `${config.siteUrl}/abonnement` }, platform.key)).url;
}

/** Résilie un plugin au mois (sa licence) : plus de prélèvement, la licence va jusqu'au bout du mois payé. */
export async function cancelMonthly(userId, licenseId) {
  const license = get(`SELECT l.*, p.creator FROM licenses l JOIN products p ON p.id = l.product_id
    WHERE l.id = ? AND l.user_id = ? AND (l.bundle LIKE 'sub:%' OR (l.bundle LIKE 'lease:%' AND l.type = 'timed'))`, licenseId, userId);
  if (!license) throw new HttpError(404, 'Abonnement introuvable.');
  if (license.note.includes('résilié')) return;
  const ref = license.bundle.slice(license.bundle.indexOf(':') + 1), account = stripeAccount(license.creator);
  if (!ref.startsWith('demo_')) {
    if (!account) throw new HttpError(503, 'La résiliation est momentanément impossible : écrivez au support.');
    await stripe('POST', `/subscriptions/${ref}`, { cancel_at_period_end: true }, account.key);
  }
  run(`UPDATE licenses SET note = ? WHERE id = ?`, license.bundle.startsWith('lease:') ? `${license.note} · résilié` : 'Abonnement mensuel · résilié', license.id);
}
