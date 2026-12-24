import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import express from 'express';
import { config } from './config.js';
import { all, get, run, now, transaction, grantFounders, setting, setSetting, RECENT_FIRST } from './db.js';
import {
  HttpError, hashPassword, verifyPassword, createSession, destroySession,
  requireUser, requireVerified, requireAdmin, optionalUser, rateLimit, validEmail, publicUser, createResetToken, consumeResetToken,
  ROLES, PARTNERS, isStaff, partnerOf, canSelfLicense, reservedAway, RIGHTS, EDITABLE_ROLES, rolesWith, can, rightsOf,
  createVerifyToken, consumeVerifyToken, mustVerify, shouldConfirm, requireTwoFactor, DECOY_HASH,
} from './auth.js';
import { mailEnabled, sendMail } from './mail.js';
import { MISSING_LICENSE } from './plugincheck.js';
import { scanFile } from './versionscan.js';
import { popularity } from './popularity.js';
import { searchReferences, referencePreview } from './reference.js';
import { diskSpace } from './disk.js';
import {
  activate, activeSubscription, createLicense, entitlement, generateKey, normalizeKey, parseProductIds, pickPlan, pickPriceCents, pickPrices,
  publicKeyPem, publicKeyRaw, userActivations,
} from './licensing.js';
import {
  cancelSubscription, cancelToolsSubscription, addCockpit, cancelMonthly, resumeSubscription, changeSubscription, addToPick, billingPortal, TOOLS, toolsSubscription, setToolsSubscription, checkout, connectStripe, disconnectStripe, handleLemonEvent, handleStripeEvent, paymentsMode, sellers,
  stripeAccount, stripeAccountView, verifyLemonSignature, verifyStripeSignature, GIFTS, giftOf, LEASE, leaseMonthlyCents,
  seal, unseal,
} from './payments.js';
import {
  attachReferrer, normalizeCode, referralSettings, promoFields, promoView, quote, referralStats, referralView, saveReferralSettings,
} from './promos.js';
import { mountNewsletter, setMarketing } from './newsletter.js';
import * as mailbox from './mailbox.js';
import { connectBack, connectUrl, disconnect, finishConnect, videoFile, videoView, youtubeConfigured, youtubeState } from './youtube.js';
import * as social from './social.js';
import { announcementView, deleteAccount, maintenanceView, mountControl, packView, paidSubscription, planView, popupView } from './control.js';
import { enrollment, matchStep, newRecoveryCodes, newSecret, recoveryHash } from './totp.js';
import { mountLinkPages } from './linkpage.js';
import { mountSounds } from './sounds.js';
import { mountMcp, dropMcp } from './mcp.js';
import { mountCut, shortTitle } from './cut.js';
import { mountCutBrain } from './cutbrain.js';
import { mountCockpit } from './cockpit.js';
import { mountCockpitAuto } from './cockpitauto.js';
import { mountCampaigns } from './campaigns.js';
import { mountPilote, wake } from './pilote.js';
import { mountMorceaux } from './morceaux.js';
import { mountExperiences } from './experiences.js';
import { mountSorties } from './sorties.js';
import { mountAudience } from './audience.js';
import { mountVariantes } from './variantes.js';
import { mountReseau } from './reseau.js';
import { mountConseilsMorceau } from './conseilsmorceau.js';
import { mountRotation } from './rotation.js';
import { mountVisuels } from './visuels.js';
import { mountUgcGuide } from './ugcguide.js';
import { mountMaSemaine, noteChange } from './masemaine.js';
import { mountBilan } from './bilan.js';
import { mountPitch } from './pitch.js';
import { cockpitOf as planOf } from './cockpit.js';
import { mountTiktok } from './tiktok.js';
import { mountConseils } from './conseils.js';
import { backfill } from './selection.js';
import { mountBeatStoreHooks } from './beatstore.js';
import { ownsGoogleState, googleMailerCallback } from './packsend.js';
import { mountPush } from './push.js';
import { mountDocs } from './docs.js';
import { mountTierList } from './tierlist.js';
import { mountVille } from './ville.js';
import { mountBuilder, BUILDER_SLUG, builderAccess } from './builder.js';
import { mountHm } from './hm.js';
import { mountWatchparty } from './watchparty.js';
import { mountPlatforms } from './platforms.js';
import { mountTransfer } from './transfer.js';
import { mountEnvoi } from './envoi.js';
import { mountClips } from './clips.js';
import { mountRatings } from './ratings.js';
import { mountProfiles } from './profiles.js';
import { mountMessages } from './messages.js';
import { mountVitrine } from './vitrine.js';
import { mountInvites } from './invites.js';
import { mountArtSolidaire } from './artsolidaire.js';
import { mountCoverPacks } from './coverpacks.js';
import { mountConcerts } from './concerts.js';
import { mountDownloader } from './downloader.js';
import { mountRocky } from './rocky.js';
import { mountTraductions, fichesEn, translateMissing } from './traductions.js';
import { planSaleOf, saleOf } from './soldes.js';
import { fetesDuSite, noelView, offrirNoel } from './noel.js';
import { releveView, remplacant, retireePour } from './releve.js';
import { aventView, tourner } from './avent.js';
import { mountVocalBrain } from './vocalbrain.js';
import { applyPluginFiches, applyRetouches } from './fiches.js';
import { autoriser as autoriserVpn, jetonVpn, VPN_RELAIS } from './vpn.js';
import { mountNavigateur } from './navigateur.js';
import { mountShopPages, reservedVideos } from './shoppages.js';
import { indexParMembre } from './index-base.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** Retire un fichier de media/ et ses versions réduites (media/reduites/, voir /api/media). */
function removeMedia(name) {
  if (!name) return;
  fs.rmSync(path.join(config.mediaDir, name), { force: true });
  const base = /^([a-f0-9]{32})\./.exec(name);
  const dir = path.join(config.mediaDir, 'reduites');
  if (base && fs.existsSync(dir)) for (const n of fs.readdirSync(dir)) if (n.startsWith(base[1] + '-')) fs.rmSync(path.join(dir, n), { force: true });
}
const str = (value, max = 200) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const int = (value, fallback = null) => (Number.isInteger(Number(value)) && value !== '' && value !== null ? Number(value) : fallback);

/** Nom de fichier réduit à un nom simple : jamais de chemin, jamais de caractère réservé. */
function safeFilename(input) {
  const name = path.basename(String(input || '')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim();
  if (!name || name.startsWith('.') || name.length > 120) throw new HttpError(400, 'Nom de fichier invalide.');
  return name;
}

export function compareVersions(a, b) {
  const pa = String(a).split(/[.\-+]/), pb = String(b).split(/[.\-+]/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? '0', y = pb[i] ?? '0';
    const nx = Number(x), ny = Number(y);
    const diff = Number.isNaN(nx) || Number.isNaN(ny) ? x.localeCompare(y) : nx - ny;
    if (diff) return diff;
  }
  return 0;
}

// Ce que contient le fichier d'une version (versionscan.js), gardé en base (versions.scan) : calculé une fois par fichier,
// dans un fil à part. Recalculé en mémoire à chaque démarrage, il figeait l'API 20 s à plus d'une minute (6 Go relus).
// Un fichier remplacé change de taille : il est relu.
const scanKey = (v) => `${v.stored_as}:${v.size}`;
const scanOf = (v) => { try { const s = JSON.parse(v.scan || 'null'); return s?.key === scanKey(v) ? s : null; } catch { return null; } };
const scanJob = (file, filename, platform) => scanFile({ file, filename, platform, publicKeyPem });
let scanLine = Promise.resolve();
const scanning = new Set();
function queueScan(v) {
  if (scanning.has(v.id)) return;
  scanning.add(v.id);
  scanLine = scanLine.then(() => scanJob(path.join(config.filesDir, v.stored_as), v.filename, v.platform))
    .then((s) => run('UPDATE versions SET scan = ? WHERE id = ? AND stored_as = ? AND size = ?', JSON.stringify({ key: scanKey(v), ...s }), v.id, v.stored_as, v.size))
    .catch((error) => console.error(`Analyse de la version ${v.id} :`, error.message))
    .finally(() => scanning.delete(v.id));
}

// Les formats livrés dans le .zip d'une version Mac (VST3, Audio Unit…) ; pas encore lus : rien d'annoncé, le temps de la lecture.
function versionFormats(v) {
  if (v.platform !== 'mac' || !/\.zip$/i.test(v.filename)) return undefined;
  const s = scanOf(v);
  if (!s) queueScan(v);
  return s?.formats ?? undefined;
}

// Une version vérifie-t-elle sa licence ? true / false d'après le contenu du fichier (voir plugincheck.js), null quand
// il ne se lit pas (installateur) ou pas encore.
function versionLicensed(v) {
  const s = scanOf(v);
  if (!s) queueScan(v);
  return s ? s.licensed : null;
}

/** Un fondateur tel que l'affichent les crédits : pseudo d'ingé (sinon nom, jamais l'e-mail), Instagram, photo. */
const personView = (u) => ({
  id: u.id, name: u.engineer_name || u.name || 'ONIRIQUE',
  instagram: u.instagram || null, avatar: u.engineer_avatar ? `/api/media/${u.engineer_avatar}` : null,
});

const versionView = (v) => v && ({
  id: v.id, version: v.version, notes: v.notes, filename: v.filename, size: v.size, sha256: v.sha256, createdAt: v.created_at,
  platform: v.platform, formats: versionFormats(v),
  foundersOnly: !!v.founders_only, // réservée aux fondateurs (voir db.js)
});

/** Le système demandé : "mac" pour l'application Mac, "win" pour tout le reste (application Windows, site). */
const platformOf = (value) => (value === 'mac' ? 'mac' : 'win');

/** Les versions d'un plugin, de la plus récente à la plus ancienne ; celles réservées aux fondateurs seulement si
    withFounders (un fondateur, ou le panel admin). */
function productVersions(productId, withFounders = false) {
  return all(`SELECT * FROM versions WHERE product_id = ? ${withFounders ? '' : 'AND founders_only = 0'}`, productId)
    .sort((a, b) => compareVersions(b.version, a.version) || b.created_at - a.created_at);
}

/**
 * Le paiement en plusieurs fois d'un plugin : son prix (soldé s'il l'est) en minMonths à months mensualités, au choix ;
 * null s'il est trop petit. months et cents : le plus long, que l'application 1.0.96 propose seul.
 */
function leaseOf(p) {
  const total = saleOf(p)?.priceCents ?? p.price_cents;
  return total >= LEASE.minCents ? { minMonths: LEASE.minMonths, months: LEASE.months, cents: leaseMonthlyCents(total), totalCents: total } : null;
}

/** latest est la dernière version pour le système demandé : null si le plugin n'existe pas encore pour lui.
    withFounders : compter aussi les versions réservées aux fondateurs (un fondateur connecté, le panel admin). */
function productView(p, platform, withFounders = false) {
  const versions = productVersions(p.id, withFounders);
  const wanted = platformOf(platform);
  return {
    id: p.id, slug: p.slug, name: p.name, tagline: p.tagline, description: p.description, accent: p.accent, createdAt: p.created_at,
    creator: p.creator, // "onirique" ou un partenaire ("abrasion", "relic")
    // le fondateur à l'origine du plugin (db.js), ou null
    founder: (() => { const u = p.founder_id && get('SELECT id, engineer_name, name, instagram, engineer_avatar FROM users WHERE id = ?', p.founder_id); return u ? personView(u) : null; })(),
    priceCents: p.price_cents, monthlyCents: p.monthly_cents || 0, image: p.image ? `/api/media/${p.image}` : null, published: !!p.published, foundersOnly: !!p.founders_only, betaOnly: !!p.beta_only, oniriqueOnly: !!p.onirique_only,
    demo: p.demo ? `/api/media/${p.demo}` : null,
    retired: remplacant(p), // à la retraite : le plugin qui le remplace (releve.js)
    // imageManual : l'image a été choisie par un admin. demoOff : la démo a été retirée à la main, l'application ne la refabrique pas.
    imageManual: !!p.image_manual, demoOff: !!p.demo_off,
    categories: categoryOf(p, (versions.find((v) => v.platform === wanted) || versions[0])?.filename),
    sale: saleOf(p), // les soldes en cours (soldes.js) : prix barré sur le site, remise appliquée au paiement
    lease: leaseOf(p), // le paiement en plusieurs fois, ou null
    latest: versionView(versions.find((v) => v.platform === wanted)) || null,
    platforms: [...new Set(versions.map((v) => v.platform))], // les systèmes pour lesquels le plugin existe
    versions: versions.map(versionView),
    // plugin offert : gift = celui qu'on reçoit en achetant ce plugin ; giftedWith = les plugins qui offrent celui-ci
    gift: (() => { const g = giftOf(p); return g ? { slug: g.slug, name: g.name } : null; })(),
    giftedWith: GIFTS.filter((g) => g.gives === p.slug).map((g) => get('SELECT slug, name FROM products WHERE slug = ?', g.with)).filter(Boolean),
  };
}

// Les catégories de la boutique et de l'application : chacune a son usage, et un plugin est dans une seule.
// Beatmaking : créer le son (synthés, effets de production). Mix : traiter les pistes, voix comprises. Mastering :
// la finition du morceau. Mesure : les compteurs. Applications : les programmes hors DAW (.exe).
export const CATEGORIES = [
  ['beat', 'Beatmaking'], ['mix', 'Mix'], ['master', 'Mastering'], ['meter', 'Mesure'], ['app', 'Applications'],
];
const CATEGORY_IDS = CATEGORIES.map(([id]) => id);

/** La catégorie d'un plugin (dans un tableau, pour les pages) : celle choisie dans le panel, sinon devinée. */
export function categoryOf(p, latestFilename = '') {
  if (CATEGORY_IDS.includes(p.category)) return [p.category];
  const text = `${p.name} ${p.tagline} ${p.description}`.toLowerCase();
  if (/\.(exe|msi)$/i.test(latestFilename)) return ['app'];
  if (/meter|compteur|loudness|lufs|analy/.test(text)) return ['meter'];
  if (/master|limit/.test(text)) return ['master'];
  if (/synth|wavetable|beat|drum|808|sampler|groove|flanger|chorus/.test(text)) return ['beat'];
  return ['mix'];
}

// Les réseaux proposés dans le panel, dans l'ordre où le site les montre.
const SOCIALS = [['youtube', 'YouTube'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['x', 'X'], ['spotify', 'Spotify'],
  ['soundcloud', 'SoundCloud'], ['discord', 'Discord'], ['twitch', 'Twitch'], ['facebook', 'Facebook']];


// Le dernier lien de validation envoyé à chaque compte : un nouveau ne part qu'une minute après.
// shortcut: gardé en mémoire, un redémarrage du serveur le remet à zéro ; sans gravité pour un délai d'une minute.
const verifySentAt = new Map();
const VERIFY_WAIT = 60_000;

/** Le code de l'application d'authentification, ou un code de secours (qui ne sert qu'une fois). */
function passSecondFactor(user, raw) {
  const code = str(raw, 20).replace(/\s/g, '');
  const step = matchStep(user.totp_secret, code, user.totp_step || 0);
  if (step) {
    run('UPDATE users SET totp_step = ? WHERE id = ?', step, user.id);
    return true;
  }
  const left = JSON.parse(user.totp_recovery || '[]');
  const at = /^[0-9a-f]{5}-?[0-9a-f]{5}$/i.test(code) ? left.indexOf(recoveryHash(code)) : -1;
  if (at < 0) return false;
  left.splice(at, 1);
  run('UPDATE users SET totp_recovery = ? WHERE id = ?', JSON.stringify(left), user.id);
  return true;
}

/** Envoie le lien de validation de l'adresse. Sans attente : l'inscription ne dépend pas du serveur de messagerie. */
function sendVerification(user) {
  verifySentAt.set(user.id, now());
  const link = `${config.siteUrl}/compte?verify=${createVerifyToken(user.id)}`;
  sendMail(user.email, 'Validez votre adresse e-mail — ONIRIQUE',
    `Bonjour${user.name ? ' ' + user.name : ''},\n\n${mustVerify(user) ? 'Bienvenue chez ONIRIQUE. Pour valider votre compte' : 'Pour confirmer votre adresse e-mail'}, ouvrez ce lien `
    + `(valable ${config.verifyHours} heures) :\n\n${link}\n\n`
    + (mustVerify(user) ? "Tant que l'adresse n'est pas validée, les essais gratuits, les achats et l'activation des plugins restent fermés.\n\n" : '')
    + "Si vous n'avez pas créé de compte, ignorez ce message.\n\nONIRIQUE", undefined, { buttonLabel: 'Valider mon adresse', eyebrow: 'Bienvenue' })
    .catch((error) => console.error('Envoi du lien de validation :', error.message));
}

/** Les licences réservées à cette adresse par un admin lui reviennent une fois l'adresse prouvée. */
function claimReserved(user) {
  run(`UPDATE licenses SET user_id = ?, reserved_email = NULL WHERE user_id IS NULL AND reserved_email = ?`, user.id, user.email);
}

const licenseView = (l) => ({
  id: l.id, key: l.key, productId: l.product_id, productName: l.product_name, userId: l.user_id, email: l.email || l.reserved_email || null,
  claimed: !!l.user_id, type: l.type, status: l.status, expiresAt: l.expires_at, maxActivations: l.max_activations,
  source: l.source, note: l.note, createdAt: l.created_at, activations: l.activations ?? undefined,
  bundle: l.bundle ?? null, // la clé du pack ALL LICENCE dont cette licence fait partie
});

/** Ce qu'un compte (ou un visiteur : null) ne voit pas : un produit hors ligne, ou réservé aux fondateurs. */
// ONIRIQUE BUILDER reste réservé aux ONIRIQUE partout (boutique, pages, soldes, calendrier : il y passerait pour gratuit) ;
// qui a l'abonnement Builder le voit et le télécharge dans sa Centrale.
const hiddenFrom = (product, user) => !product.published || retireePour(product, user)
  || (reservedAway(product, user?.role) && !(product.slug === BUILDER_SLUG && user?.id && builderAccess(user)));

/** Les plugins choisis pour un abonnement à la carte (à sa création ou en ajout) : ONIRIQUE, payants, visibles et pas déjà achetés. */
function pickProducts(user, given) {
  const ids = [...new Set((Array.isArray(given) ? given : []).map((id) => int(id, 0)))];
  if (!ids.length || ids.length > 50) throw new HttpError(400, 'Choisissez au moins un plugin.');
  const products = ids.map((id) => get('SELECT * FROM products WHERE id = ? AND published = 1', id));
  if (products.some((p) => !p || hiddenFrom(p, user))) throw new HttpError(404, 'Produit introuvable.');
  const partner = products.find((p) => p.creator !== 'onirique');
  if (partner) throw new HttpError(400, `${partner.name} ne fait pas partie des abonnements : il s'achète à l'unité.`);
  const free = products.find((p) => p.price_cents === 0);
  if (free) throw new HttpError(400, `${free.name} est gratuit : inutile de l'ajouter à un abonnement.`);
  const owned = products.find((p) => entitlement(user.id, p.id)?.via === 'license' && entitlement(user.id, p.id).type !== 'trial');
  if (owned) throw new HttpError(409, `Vous possédez déjà ${owned.name}.`);
  return { ids, products };
}

function findProduct(id) {
  const product = get('SELECT * FROM products WHERE id = ?', int(id, 0));
  if (!product) throw new HttpError(404, 'Produit introuvable.');
  return product;
}

/** Enregistre le corps de la requête dans un fichier, en calculant taille et empreinte. */
async function receiveFile(req, directory, maxBytes) {
  const storedAs = crypto.randomBytes(16).toString('hex');
  const target = path.join(directory, storedAs);
  const hash = crypto.createHash('sha256');
  let size = 0;
  try {
    await pipeline(req, async function* (source) {
      for await (const chunk of source) {
        size += chunk.length;
        if (size > maxBytes) throw new HttpError(413, 'Fichier trop volumineux.');
        hash.update(chunk);
        yield chunk;
      }
    }, fs.createWriteStream(target));
  } catch (error) {
    fs.rmSync(target, { force: true });
    throw error;
  }
  if (!size) {
    fs.rmSync(target, { force: true });
    throw new HttpError(400, 'Fichier vide.');
  }
  return { storedAs, size, sha256: hash.digest('hex') };
}

export const enCours = new Set();

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  // L'API et les pages de liens ne passent pas par les en-têtes communs de nginx : le type annoncé fait foi, l'adresse
  // complète d'une page ne part pas vers un autre site, et le navigateur revient toujours en https.
  app.use(['/api', '/l'], (_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Strict-Transport-Security': 'max-age=31536000' });
    next();
  });
  // Les demandes en cours, pour que le détecteur de blocage (index.js) dise lesquelles tournaient pendant un gel.
  app.use((req, res, next) => {
    const entry = `${req.method} ${req.path}`;
    enCours.add(entry);
    res.on('close', () => enCours.delete(entry));
    next();
  });

  // Stripe signe le corps brut : ce point d'entrée passe avant le parseur JSON.
  // Chaque créateur a son adresse : l'événement est vérifié avec le secret de son compte, et n'agit que sur ses plugins.
  app.post(['/api/stripe/webhook', '/api/stripe/webhook/:creator'], express.raw({ type: '*/*', limit: '1mb' }), wrap(async (req, res) => {
    const account = stripeAccount(req.params.creator || 'onirique');
    if (!account) throw new HttpError(404, 'Introuvable.');
    const raw = req.body.toString('utf8');
    verifyStripeSignature(raw, req.headers['stripe-signature'], account.hook);
    await handleStripeEvent(JSON.parse(raw), account);
    res.json({ received: true });
  }));

  // Les ventes de prods des beatmakers : un webhook par compte Stripe, lui aussi sur le corps brut.
  mountBeatStoreHooks(app, { express, wrap });

  app.post('/api/lemon/webhook', express.raw({ type: '*/*', limit: '1mb' }), wrap(async (req, res) => {
    if (paymentsMode() !== 'lemon') throw new HttpError(404, 'Introuvable.');
    const raw = req.body.toString('utf8');
    verifyLemonSignature(raw, req.headers['x-signature']);
    handleLemonEvent(JSON.parse(raw));
    res.json({ received: true });
  }));

  // Webhook d'Instagram (réponses automatiques) : Meta vérifie l'adresse une fois (GET), puis signe chaque envoi.
  // Répondu tout de suite (Meta renvoie un événement qui tarde) ; la réponse et le message privé partent ensuite.
  app.get('/api/social/instagram/webhook', (req, res) => {
    const token = social.verifyToken();
    if (req.query['hub.mode'] !== 'subscribe' || !token || req.query['hub.verify_token'] !== token) throw new HttpError(403, 'Refusé.');
    res.type('text/plain').send(String(req.query['hub.challenge'] || ''));
  });
  app.post('/api/social/instagram/webhook', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
    if (!social.platformConfigured()) throw new HttpError(404, 'Introuvable.');
    const raw = req.body.toString('utf8');
    social.verifyInstagramSignature(raw, req.headers['x-hub-signature-256']);
    res.json({ received: true });
    social.handleInstagramWebhook(JSON.parse(raw)).catch(console.error);
  });

  // Le PDF du presskit et le devis à signer (avec son logo) dépassent la limite habituelle : leur parseur passe avant.
  mountDocs(app, { requireUser, wrap });

  app.use('/api', express.json({ limit: '200kb' }));
  // La double authentification de l'équipe vaut pour tout /api/admin, y compris les routes montées hors du routeur admin.
  app.use('/api/admin', (req, _res, next) => {
    const user = optionalUser(req);
    try { if (user) requireTwoFactor(user); next(); } catch (error) { next(error); }
  });

  //============================================================================
  //  Public
  //============================================================================
  app.get('/api/health', (_req, res) => res.json({ ok: true, name: 'ONIRIQUE CENTRAL' }));

  // Page « Popularité » du site : le score Spotify d'un artiste ou d'un titre.
  app.get('/api/popularity', wrap(async (req, res) => {
    rateLimit(`popularity:${req.ip}`, 40);
    res.json(await popularity(req.query.q));
  }));

  // Outil « Comparer à une référence » : chercher un titre, puis son extrait officiel de 30 s (voir reference.js).
  app.get('/api/reference/search', wrap(async (req, res) => {
    rateLimit(`reference:${req.ip}`, 150);
    res.json(await searchReferences(req.query.q));
  }));
  app.get('/api/reference/preview/:id', wrap(async (req, res) => {
    rateLimit(`reference-audio:${req.ip}`, 60);
    const { audio } = await referencePreview(req.params.id);
    res.set({ 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, max-age=600', 'X-Content-Type-Options': 'nosniff' });
    res.send(audio);
  }));

  const catalogue = { etat: '', corps: '' };
  app.get('/api/catalog', (req, res) => {
    const platform = platformOf(req.get('X-Onirique-Platform'));
    const user = optionalUser(req); // l'application envoie le compte connecté : un fondateur voit aussi ses plugins réservés
    // Sans compte, tout le monde reçoit la même réponse : gardée tant que rien n'a été écrit dans la base (par ce serveur ou
    // par un autre programme), et cinq secondes au plus, pour les soldes qui commencent ou finissent à une heure donnée.
    const etat = !user && `${platform}|${get('SELECT total_changes() AS n').n}|${get('PRAGMA data_version').data_version}|${Math.floor(now() / 5000)}|${paymentsMode()}`;
    if (etat && catalogue.etat === etat) return res.type('json').send(catalogue.corps);
    // Les plugins réservés (fondateurs, beta-testeurs, ONIRIQUE) ont en plus la catégorie « Privé », montrée seulement à qui en voit un.
    const products = all(`SELECT * FROM products WHERE published = 1 ${RECENT_FIRST}`).filter((p) => !hiddenFrom(p, user)).map((p) => {
      const v = productView(p, platform, user?.role === 'founder');   // un fondateur reçoit aussi les versions réservées
      const videos = reservedVideos(p.slug);   // ses vidéos, si elles ne sont pas publiques
      if (videos) v.videos = videos;
      return v.foundersOnly || v.betaOnly || v.oniriqueOnly ? { ...v, categories: [...v.categories, 'prive'] } : v;
    });
    const reponse = {
      products,
      plans: all(`SELECT * FROM plans WHERE active = 1 AND kind = 'all' ORDER BY price_cents`).map((p) => ({ ...planView(p), sale: planSaleOf(p) })),
      packs: all('SELECT * FROM packs WHERE active = 1 ORDER BY price_cents').map(packView),
      // Abonnement à la carte : le prix du premier plugin et de chaque plugin ajouté, par mois.
      pick: pickPrices(),
      // L'abonnement Builder, pour la page Abonnement
      builder: ((b) => (b?.published && b.monthly_cents > 0 ? { id: b.id, monthlyCents: b.monthly_cents } : null))(get('SELECT id, published, monthly_cents FROM products WHERE slug = ?', BUILDER_SLUG)),
      categories: [...CATEGORIES, ...(products.some((p) => p.categories.includes('prive')) ? [['prive', 'Privé']] : [])].map(([id, label]) => ({ id, label })),
      // Les phrases des fiches traduites par le serveur (traductions.js) : l'application anglaise les ajoute à son dictionnaire.
      // Seulement celles des plugins que ce compte peut voir : un plugin réservé ne se devine pas par ses traductions.
      en: fichesEn(user?.role, products.map((p) => p.id)),
      // Ce qu'un ami invité gagne : affiché sur la page d'inscription quand il arrive par un lien de parrainage.
      referral: referralSettings().enabled ? { friendPercent: referralSettings().friendPercent } : null,
      paymentsMode: paymentsMode(),
      // Par Stripe, chaque créateur vend sur son propre compte : ceux qui n'en ont pas branché ne vendent pas encore.
      sellers: paymentsMode() === 'stripe' ? sellers(CREATORS) : undefined,
    };
    if (!etat) return res.json(reponse);
    catalogue.etat = etat; catalogue.corps = JSON.stringify(reponse);
    res.type('json').send(catalogue.corps);
  });

  // Ce que toutes les pages du site affichent : les réseaux d'ONIRIQUE (rubrique « Nos réseaux »), réglés dans le panel.
  // Avec l'annonce en cours et le mode maintenance, réglés en direct depuis le panel.
  app.get('/api/site', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      socials: SOCIALS.map(([id, label]) => ({ id, label, url: setting('socials', {})[id] || '' })).filter((s) => s.url),
      announcement: announcementView(),
      popup: popupView(),
      maintenance: maintenanceView(),
    });
  });

  // L'annonce en cours sous forme de script, chargé dans <head> juste après annonce.js : le bandeau est posé avant le
  // premier affichage même chez un nouveau visiteur, au lieu de faire descendre la page quand /api/site répond.
  app.get('/api/announce.js', (_req, res) => {
    res.set({ 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=60' });
    const js = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
    res.send(`window.OniriqueAnnounce&&OniriqueAnnounce(${js(announcementView())});window.OniriquePopup&&OniriquePopup(${js(popupView())});${fetesDuSite()}`);
  });

  app.get('/api/public-key', (_req, res) => res.json({ pem: publicKeyPem, raw: publicKeyRaw }));

  // Crédits : les titres réalisés avec les plugins, affichés sur la page d'accueil du site.
  // Les crédits : les épinglés d'abord (ceux de la page d'accueil), puis du plus connu au moins connu (popularité
  // Spotify), puis du plus récent au plus ancien.
  const creditRows = () => {
    const products = new Map(all('SELECT id, name, slug FROM products').map((p) => [p.id, p]));
    const rows = all('SELECT * FROM credits ORDER BY pinned DESC, popularity IS NULL, popularity DESC, created_at DESC');
    const engineerIds = (c) => parseProductIds(c.engineer_ids) || (c.engineer_id ? [c.engineer_id] : []);
    const wanted = [...new Set(rows.flatMap(engineerIds))];
    const people = new Map(wanted.length ? all(`SELECT id, engineer_name, name, instagram, engineer_avatar FROM users WHERE id IN (${wanted.map(() => '?').join(',')})`, ...wanted)
      .map((u) => [u.id, personView(u)]) : []);
    return rows.map((c) => {
      const engineers = engineerIds(c).map((id) => people.get(id)).filter(Boolean); // un compte supprimé disparaît de la liste
      const plugins = (parseProductIds(c.product_ids) || (c.product_id ? [c.product_id] : []))
        .map((id) => products.get(id)).filter(Boolean).map((p) => ({ id: p.id, name: p.name, slug: p.slug }));
      return {
        id: c.id, title: c.title, artist: c.artist, kind: c.kind, released: c.released, duration: c.duration,
        spotifyId: c.spotify_id, spotifyType: c.spotify_type || 'track', cover: c.cover ? `/api/media/${c.cover}` : null, usedOn: c.used_on,
        popularity: c.popularity ?? null, pinned: !!c.pinned, appleMusic: c.apple_music || null, plugins, plugin: plugins[0] || null,
        genre: c.genre || '', service: c.service || '',
        engineers, engineer: engineers[0] || null, // `engineer` : le premier, pour les pages qui n'en lisent qu'un
      };
    });
  };
  app.get('/api/credits', (_req, res) => res.json(creditRows()));

  // Un fichier de media/ ne change jamais de contenu (chaque envoi a un nouveau nom) : les navigateurs le gardent un an.
  // ?w= (une largeur de MEDIA_WIDTHS) : l'image en WebP à cette largeur au plus, calculée une fois puis gardée dans
  // media/reduites/. Les captures d'interface pèsent jusqu'à 700 Ko en PNG pour être affichées en petit.
  const MEDIA_WIDTHS = new Set([160, 320, 480, 640, 960, 1280, 1920]);
  app.get('/api/media/:file', wrap(async (req, res, next) => {
    const match = /^([a-f0-9]{32})\.(png|jpg|webp|json|gif|mp4|webm)$/.exec(req.params.file);
    if (!match) return next(new HttpError(404, 'Introuvable.'));
    res.set('X-Content-Type-Options', 'nosniff'); // des images viennent des utilisateurs : le type annoncé fait foi
    const original = path.join(config.mediaDir, req.params.file);
    const send = (file) => res.sendFile(file, { maxAge: '365d', immutable: true }, (error) => error && next(new HttpError(404, 'Introuvable.')));
    const width = Number(req.query.w);
    if (!MEDIA_WIDTHS.has(width) || ['json', 'gif', 'mp4', 'webm'].includes(match[2]) || !fs.existsSync(original)) return send(original);

    const reduced = path.join(config.mediaDir, 'reduites', `${match[1]}-${width}.webp`);
    if (!fs.existsSync(reduced)) {
      try {
        const sharp = (await import('sharp')).default;
        fs.mkdirSync(path.dirname(reduced), { recursive: true });
        const temporary = `${reduced}.${crypto.randomBytes(6).toString('hex')}.tmp`;   // deux visites à la fois : jamais de fichier à moitié écrit
        await sharp(original).resize({ width, withoutEnlargement: true }).webp({ quality: 82 }).toFile(temporary);
        fs.renameSync(temporary, reduced);
      } catch {
        return send(original);   // image illisible pour sharp : on sert l'originale
      }
    }
    send(reduced);
  }));

  for (const [route, text] of [['done', 'Paiement reçu. Vous pouvez revenir dans ONIRIQUE CENTRAL.'], ['cancelled', 'Paiement annulé.']]) {
    app.get(`/checkout/${route}`, (_req, res) => res.type('html').send(
      `<!doctype html><meta charset="utf-8"><title>ONIRIQUE CENTRAL</title>
       <body style="margin:0;height:100vh;display:grid;place-items:center;background:#0d0809;color:#f6eeee;font:16px system-ui">${text}</body>`));
  }

  //============================================================================
  //  Comptes
  //============================================================================
  app.post('/api/auth/register', (req, res) => {
    rateLimit(`register:${req.ip}`, 20);
    const email = str(req.body.email, 254).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (!validEmail(email)) throw new HttpError(400, 'Adresse e-mail invalide.');
    if (password.length < 8 || password.length > 200) throw new HttpError(400, 'Mot de passe : 8 caractères minimum.');
    if (get('SELECT id FROM users WHERE email = ?', email)) throw new HttpError(409, 'Un compte existe déjà avec cette adresse.');

    // Sans serveur de messagerie, aucun lien ne peut partir : le compte est validé d'office.
    const { lastInsertRowid: id } = run('INSERT INTO users (email, name, password_hash, email_verified, created_at) VALUES (?, ?, ?, ?, ?)',
      email, str(req.body.name, 80), hashPassword(password), mailEnabled ? 0 : 1, now());
    const user = get('SELECT * FROM users WHERE id = ?', id);
    // Arrivé par le lien d'un ami : un code de parrainage inconnu n'empêche pas l'inscription, il est juste ignoré.
    // Case « recevoir les nouveautés d'ONIRIQUE » : jamais cochée d'office.
    if (req.body.newsletter === true) setMarketing(user.id, true);
    let referred = false;
    if (str(req.body.ref, 40)) { try { attachReferrer(user, req.body.ref); referred = true; } catch { /* code inconnu */ } }
    // Les licences réservées à cette adresse ne sont rattachées qu'une fois l'adresse validée : sinon il
    // suffirait de s'inscrire avec l'adresse de quelqu'un pour prendre ses licences.
    if (mustVerify(user)) sendVerification(user);
    else claimReserved(user);
    res.status(201).json({ token: createSession(id), user: publicUser(user), verificationSent: mustVerify(user), referred });
  });

  app.post('/api/auth/verify', (req, res) => {
    rateLimit(`verify:${req.ip}`, 20);
    const user = transaction(() => {
      const id = consumeVerifyToken(req.body.token);
      if (!id) return null;
      run('UPDATE users SET email_verified = 1 WHERE id = ?', id);
      grantFounders();
      const verified = get('SELECT * FROM users WHERE id = ?', id);
      claimReserved(verified);
      return verified;
    });
    if (!user) throw new HttpError(400, 'Lien invalide ou expiré. Redemandez-en un depuis la page Compte.');
    res.json({ ok: true, email: user.email });
  });

  app.post('/api/auth/verify/resend', requireUser, (req, res) => {
    if (!mustVerify(req.user) && !shouldConfirm(req.user)) return res.json({ ok: true, alreadyVerified: true });
    const wait = Math.ceil((VERIFY_WAIT - (now() - (verifySentAt.get(req.user.id) ?? 0))) / 1000);
    if (wait > 0) throw new HttpError(429, `Un lien vient de partir : attendez encore ${wait} s avant d'en demander un nouveau.`);
    rateLimit(`verify-resend:${req.user.id}`, 3);
    sendVerification(req.user);
    res.json({ ok: true });
  });

  app.post('/api/auth/login', (req, res) => {
    const email = str(req.body.email, 254).toLowerCase();
    // Par adresse IP et compte ; puis toutes adresses confondues pour une IP (un compte après l'autre) et pour un
    // compte (essayé depuis beaucoup d'IP).
    rateLimit(`login:${req.ip}:${email}`);
    rateLimit(`login-ip:${req.ip}`, 50);
    rateLimit(`login-account:${email}`, 30);
    const user = get('SELECT * FROM users WHERE email = ?', email);
    const valid = verifyPassword(String(req.body.password ?? ''), user?.password_hash ?? DECOY_HASH);
    if (!user || !valid) {
      throw new HttpError(401, 'E-mail ou mot de passe incorrect.');
    }
    // A2F : le code n'est demandé qu'une fois le mot de passe juste. Les essais de code sont comptés par compte,
    // pour qu'en changeant d'adresse IP on ne puisse pas les enchaîner.
    if (user.totp_secret) {
      if (req.body.code) rateLimit(`2fa-login:${user.id}`);
      if (!passSecondFactor(user, req.body.code)) {
        throw Object.assign(new HttpError(401, req.body.code ? "Code incorrect ou expiré : entrez le code affiché en ce moment dans l'application."
          : "Entrez le code à 6 chiffres de votre application d'authentification."), { data: { twoFactor: true } });
      }
    }
    res.json({ token: createSession(user.id), user: publicUser(user) });
  });

  app.post('/api/auth/logout', requireUser, (req, res) => {
    destroySession(req.token);
    res.json({ ok: true });
  });

  app.get('/api/me', requireUser, (req, res) => {
    offrirNoel(undefined, req.user.id); // un compte créé pendant les fêtes reçoit son cadeau dès sa première ouverture
    const licenses = all(
      `SELECT l.*, p.name AS product_name FROM licenses l JOIN products p ON p.id = l.product_id
       WHERE l.user_id = ? ORDER BY l.created_at DESC`, req.user.id);
    const entitlements = {};
    for (const product of all('SELECT id FROM products')) {
      const right = entitlement(req.user.id, product.id);
      if (right) entitlements[product.id] = right;
    }
    const sub = activeSubscription(req.user.id);
    res.json({
      user: publicUser(req.user),
      subscription: sub && {
        planId: sub.plan_id, planName: sub.plan_name, interval: sub.interval, kind: sub.plan_kind,
        // À la carte : les plugins choisis et le prix qui en découle. Sinon tout le catalogue, au prix de la formule.
        productIds: sub.productIds,
        priceCents: sub.plan_kind === 'pick' && sub.productIds ? pickPriceCents(sub.productIds.length) : sub.price_cents,
        status: sub.valid ? 'active' : 'ended', currentPeriodEnd: sub.current_period_end, cancelAtPeriodEnd: !!sub.cancel_at_period_end,
      },
      licenses: licenses.map(licenseView),
      activations: userActivations(req.user.id),
      entitlements,
      // Plugins pour lesquels un essai a déjà été lancé (expiré ou non) : l'essai ne se reprend pas.
      trialsUsed: all(`SELECT DISTINCT product_id AS id FROM licenses WHERE user_id = ? AND source = 'trial'`, req.user.id).map((r) => r.id),
      referral: referralView(req.user),
      rights: rightsOf(req.user), // ce que ce compte peut ouvrir : ONIRIQUE CLOUD, page de liens, profil d'ingé…
      noel: noelView(req.user.id), // le cadeau de Noël, pour l'animation de l'application
      releve: releveView(), // RISER remplacé par SLIDE FX, pour l'annonce de l'application
    });
  });

  // Calendrier de l'Avent : la roue de la page d'accueil, un tour par jour (avent.js).
  app.get('/api/avent', (req, res) => { const user = optionalUser(req); res.json(aventView(user?.id, undefined, !!user && isStaff(user))); });
  app.post('/api/avent/tourner', requireVerified, (req, res) => res.json(tourner(req.user.id, undefined, undefined, isStaff(req.user))));

  // Parrainage choisi après l'inscription : avant le premier achat, dans les 30 jours.
  app.post('/api/me/referrer', requireUser, (req, res) => {
    rateLimit(`referrer:${req.user.id}`, 10);
    const sponsor = attachReferrer(req.user, req.body.code);
    res.json({ ok: true, sponsor: sponsor.name || sponsor.email.split('@')[0], referral: referralView(req.user) });
  });

  // L'équipe et les partenaires activent ou coupent, pour leur propre compte, l'accès offert à tous les plugins.
  app.post('/api/me/self-licenses', requireUser, (req, res) => {
    if (!canSelfLicense(req.user)) throw new HttpError(403, 'Réservé à l\'équipe et aux partenaires.');
    const enabled = req.body.enabled ? 1 : 0;
    transaction(() => {
      run('UPDATE users SET self_licenses = ? WHERE id = ?', enabled, req.user.id);
      // Coupé : les machines activées grâce à lui sont libérées, sauf pour les plugins que le compte possède vraiment.
      for (const { product_id: productId } of all('SELECT DISTINCT product_id FROM activations WHERE user_id = ?', req.user.id)) {
        if (!entitlement(req.user.id, productId)) run('DELETE FROM activations WHERE user_id = ? AND product_id = ?', req.user.id, productId);
      }
    });
    res.json({ ok: true, enabled: !!enabled });
  });

  // Photo de profil : une image PNG, JPEG ou WebP de 2 Mo au plus, en corps brut de la requête.
  /** Reçoit une image PNG, JPEG ou WebP (2 Mo par défaut), vérifiée sur son contenu ; rend le nom du fichier gardé. */
  // motion : un fond animé est aussi accepté (GIF, ou courte vidéo MP4 ou WebM).
  async function receiveImage(req, maxBytes = 2 * 1024 * 1024, { motion = false } = {}) {
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
      ...(motion ? { 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm' } : {}) }[req.headers['content-type']];
    if (!ext) throw new HttpError(400, motion ? 'Fond attendu : image PNG, JPEG, WebP ou GIF, ou vidéo MP4 ou WebM.' : 'Image attendue : PNG, JPEG ou WebP.');
    const file = await receiveFile(req, config.mediaDir, maxBytes);
    const stored = path.join(config.mediaDir, file.storedAs);
    const head = Buffer.alloc(12);
    const fd = fs.openSync(stored, 'r');
    fs.readSync(fd, head, 0, 12, 0);
    fs.closeSync(fd);
    const real = head.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'png'
      : head.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) ? 'jpg'
        : head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP' ? 'webp'
          : !motion ? null
            : head.toString('latin1', 0, 4) === 'GIF8' ? 'gif'
              : head.toString('latin1', 4, 8) === 'ftyp' ? 'mp4'
                : head.subarray(0, 4).equals(Buffer.from('1a45dfa3', 'hex')) ? 'webm' : null;
    if (real !== ext) {
      fs.rmSync(stored, { force: true });
      throw new HttpError(400, motion ? "Ce fichier n'est ni une image ni une vidéo lisible." : "Ce fichier n'est pas une image PNG, JPEG ou WebP valide.");
    }
    const name = `${file.storedAs}.${ext}`;
    fs.renameSync(stored, path.join(config.mediaDir, name));
    return name;
  }

  mountLinkPages(app, { requireUser, receiveImage, removeMedia, wrap });
  // Les routes du CLOUD ont leur routeur : les outils MCP (mcp.js) les appellent au nom du membre (mcpUser, que rien ne pose depuis le réseau).
  const cloud = express.Router();
  const cloudUser = (req, res, next) => {
    if (!req.mcpUser) return requireUser(req, res, next);
    req.user = req.mcpUser;
    next();
  };
  mountSounds(cloud, { requireUser: cloudUser, receiveFile, receiveImage, removeMedia, wrap });
  app.use(cloud);
  mountMcp(app, { cloud, requireUser, requireVerified });
  // Deezer dans les playlists d'ONIRIQUE CLOUD (profils liés, titres mêlés aux sons du CLOUD).
  mountPlatforms(app, { requireUser, wrap });
  mountTransfer(app, { wrap });
  mountShopPages(app, { wrap, optionalUser, hiddenFrom });
  // Notes, ups et top 3 de la semaine des playlists d'ONIRIQUE CLOUD.
  mountRatings(app, { requireUser });
  mountCut(app, { requireUser, receiveFile, wrap });
  mountCutBrain(app, { requireUser, libDir: path.join(config.dataDir, 'cut-library') });   // l'arborescence de CUT : ce qu'il apprend des TikToks, et AUTOMATIQUE
  mountCockpit(app, { requireUser });   // le Cockpit : journal des publications, chiffres à 48 h, banque de phrases, régularité
  mountCockpitAuto(app, { requireUser, wrap });   // le relevé automatique du Cockpit (TikTok, Spotify, Instagram, YouTube, radar des films)
  mountPilote(app, { requireUser });                // le pilote du Cockpit : accroches des paroles, atelier de montage, la journée prête à publier
  mountCampaigns(app, { requireUser });             // les recommandations de campagnes du Cockpit, et son agent (IA du VPS)
  backfill();                                       // les vidéos de l'atelier d'avant les campagnes rejoignent « Générées par Cockpit »
  mountMorceaux(app, { requireUser, wake });        // les morceaux en campagne : la sélection de l'artiste, leurs analyses et leurs recettes
  mountExperiences(app, { requireUser, wake });     // les expériences : une idée acceptée par l'artiste, testée sur une vidéo sur trois, mesurée
  mountSorties(app, { requireUser });               // le directeur de sortie : fiche, chronologie, préparation, Smartlink existant, bilan
  mountAudience(app, { requireUser });              // mon audience : imports datés, segments Spotify, constats sur le public
  mountVariantes(app, { requireUser, wake });       // le recyclage : variantes d'une vidéo du cloud CUT, montées par l'atelier, avec leur filiation
  mountReseau(app, { requireUser });                // le réseau professionnel (contacts étendus) et les créateurs & UGC
  mountConseilsMorceau(app, { requireUser, wake });  // les conseils d'un morceau, appliqués aux prochaines générations de l'atelier
  mountRotation(app, { requireUser, wake, onChange: noteChange, nextOf: (userId, tz) => planOf(userId, tz).toMount.slice(0, 6).map((i) => ({ day: i.day, format: i.format, title: i.title, text: i.text })) }); // 1 à 3 sons en rotation
  mountMaSemaine(app, { requireUser, wake });         // « Monter ma semaine » et la page « Ma semaine » : tout le programme des 7 prochains jours
  mountBilan(app, { requireUser, wake });             // le bilan de la semaine et ce qu'il transmet à l'atelier
  mountPitch(app, { requireUser });                   // le pitch éditorial d'un morceau (fiche du morceau et sorties)
  mountUgcGuide(app, { requireUser });             // la recherche UGC guidée : requêtes prêtes, liens collés, aperçus officiels, classements
  mountVisuels(app, { requireUser });               // Visual Finder : recherches guidées de visuels, références et droits
  mountTiktok(app, { requireUser, wrap });          // la publication officielle sur TikTok (Content Posting API, Direct Post)
  mountConseils(app, { requireUser });              // l'écran Aujourd'hui : actions du jour, alertes, synchronisations, plan de sortie
  // Envoi de fichiers : des fichiers lourds partagés par un lien qui expire.
  mountEnvoi(app, { requireVerified, receiveFile, wrap });
  // Les clips partagés depuis ONIRIQUE CENTRAL (page /clip, lue par Discord).
  mountClips(app, { receiveFile, wrap });
  mountTierList(app, { requireUser, receiveImage, removeMedia, wrap });
  mountVille(app);
  mountBuilder(app, { requireUser });
  mountHm(app, { requireUser });
  mountWatchparty(app);
  // Pages de profil des membres : abonnements, commentaires, messages privés.
  mountProfiles(app, { requireUser, receiveImage, receiveFile, removeMedia, wrap });
  mountMessages(app, { requireUser, receiveFile, wrap });
  // La vitrine des graphistes : visuels filigranés en public, original livré à l'achat.
  mountVitrine(app, { requireUser, receiveFile, wrap });
  // Les packs de pochettes de CLOUD : des visuels de la vitrine réunis, ouverts par un lien et envoyés par e-mail.
  mountCoverPacks(app, { requireUser, wrap });
  mountConcerts(app, { wrap });
  mountPush(app, { requireUser });
  // Pages des invités (onirique.store/invite/<nom>) : cookie d'accès pour le contenu servi par nginx.
  mountInvites(app, { requireUser, wrap });
  // Espace privé d'Art Solidaire (onirique.store/artsolidaire) : leur album caritatif, sous mot de passe.
  mountArtSolidaire(app, { requireUser, receiveFile, wrap });

  // La photo d'ingé d'un fondateur : celle des crédits, distincte de la photo du compte.
  const engineerOnly = (req) => { if (!can(req.user, 'engineer')) throw new HttpError(403, "Le profil d'ingé n'est pas ouvert à ce compte."); };
  app.put('/api/me/engineer-avatar', requireUser, wrap(async (req, res) => {
    engineerOnly(req);
    rateLimit(`avatar:${req.user.id}`, 20);
    const name = await receiveImage(req);
    if (req.user.engineer_avatar) removeMedia(req.user.engineer_avatar);
    run('UPDATE users SET engineer_avatar = ? WHERE id = ?', name, req.user.id);
    res.json({ engineerAvatar: `/api/media/${name}` });
  }));
  app.delete('/api/me/engineer-avatar', requireUser, (req, res) => {
    engineerOnly(req);
    if (req.user.engineer_avatar) removeMedia(req.user.engineer_avatar);
    run('UPDATE users SET engineer_avatar = NULL WHERE id = ?', req.user.id);
    res.json({ ok: true });
  });

  app.put('/api/me/avatar', requireUser, wrap(async (req, res) => {
    rateLimit(`avatar:${req.user.id}`, 20);
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[req.headers['content-type']];
    if (!ext) throw new HttpError(400, 'Image attendue : PNG, JPEG ou WebP.');
    const file = await receiveFile(req, config.mediaDir, 2 * 1024 * 1024);
    const stored = path.join(config.mediaDir, file.storedAs);
    // Le type annoncé ne suffit pas : le début du fichier doit être celui d'une image de ce type.
    const head = Buffer.alloc(12);
    const fd = fs.openSync(stored, 'r');
    fs.readSync(fd, head, 0, 12, 0);
    fs.closeSync(fd);
    const real = head.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'png'
      : head.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) ? 'jpg'
        : head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : null;
    if (real !== ext) {
      fs.rmSync(stored, { force: true });
      throw new HttpError(400, "Ce fichier n'est pas une image PNG, JPEG ou WebP valide.");
    }
    const name = `${file.storedAs}.${ext}`;
    fs.renameSync(stored, path.join(config.mediaDir, name));
    if (req.user.avatar) removeMedia(req.user.avatar);
    run('UPDATE users SET avatar = ? WHERE id = ?', name, req.user.id);
    res.json({ avatar: `/api/media/${name}` });
  }));

  app.delete('/api/me/avatar', requireUser, (req, res) => {
    if (req.user.avatar) removeMedia(req.user.avatar);
    run('UPDATE users SET avatar = NULL WHERE id = ?', req.user.id);
    res.json({ ok: true });
  });

  //============================================================================
  //  Shorts YouTube programmés (page compte) : les fondateurs seulement
  //============================================================================
  const allowed = (right) => (req, res, next) => requireUser(req, res, (error) => next(error
    || (can(req.user, right) ? undefined : new HttpError(403, "Cette fonction n'est pas ouverte à ce compte."))));
  mountDownloader(app, { optionalUser, wrap });
  // ROCKY lit les plugins en ligne à chaque question (ceux réservés aux fondateurs restent cachés, comme au catalogue).
  mountRocky(app, { wrap, plugins: () => all('SELECT * FROM products WHERE published = 1 ORDER BY position, created_at')
    .filter((p) => !hiddenFrom(p, null)).map((p) => {
      const v = productView(p, 'win');
      return { ...v, category: CATEGORIES.find(([id]) => id === v.categories[0])?.[1] };
    }),
    // Et les formules d'abonnement, avec leurs plugins et la remise des soldes.
    plans: () => all(`SELECT * FROM plans WHERE active = 1 AND kind = 'all' ORDER BY price_cents`).map((p) => ({ ...planView(p), sale: planSaleOf(p),
      plugins: (parseProductIds(p.product_ids) || []).map((id) => get('SELECT name FROM products WHERE id = ?', id)?.name).filter(Boolean) })) });
  mountTraductions(app);
  try { applyPluginFiches(); applyRetouches(); } catch (e) { console.error('fiches des plugins :', e.message); }   // les fiches réécrites (une seule fois)
  mountVocalBrain(app, { wrap, requireUser });   // le cerveau de VOCALBOX (apprentissage accepté par l'utilisateur)
  const team = allowed('youtube');
  // Brancher sa chaîne : pour les Shorts, ou pour publier ses prods depuis ONIRIQUE CLOUD.
  const channel = (req, res, next) => requireUser(req, res, (error) => next(error
    || (can(req.user, 'youtube') || can(req.user, 'sounds') ? undefined : new HttpError(403, "Cette fonction n'est pas ouverte à ce compte."))));
  const instagram = allowed('instagram');
  const ownVideo = (req) => {
    const video = get('SELECT * FROM youtube_videos WHERE id = ? AND user_id = ?', int(req.params.id, 0), req.user.id);
    if (!video) throw new HttpError(404, 'Vidéo introuvable.');
    if (video.status === 'uploading') throw new HttpError(409, 'Cette vidéo est en cours de publication.');
    return video;
  };

  app.get('/api/youtube', team, wrap(async (req, res) => res.json(await youtubeState(req.user.id))));

  app.post('/api/youtube/connect', channel, (req, res) => {
    if (!youtubeConfigured()) throw new HttpError(503, "La connexion à YouTube n'est pas encore réglée sur le serveur.");
    // Le retour : la page compte, ou un pack d'ONIRIQUE CLOUD (« mes-sons#/p/12 »), rien d'autre.
    const back = /^mes-sons#\/p\/\d+$/.test(str(req.body?.back, 40)) ? str(req.body.back, 40) : 'compte';
    res.json({ url: connectUrl(req.user.id, back) });
  });

  // Retour de Google, sans session : la demande en cours (state) dit de quel compte il s'agit.
  app.get('/api/youtube/callback', wrap(async (req, res) => {
    // La même adresse sert à « Se connecter avec Google » du panneau Mails des packs.
    if (ownsGoogleState(req.query.state)) return googleMailerCallback(req, res);
    let result = 'ok', back = connectBack(str(req.query.state));
    try { await finishConnect(str(req.query.state), str(req.query.code, 2000)); } catch (error) { result = error.message; }
    // La réponse passe dans l'adresse, avant le « # » d'un pack : « /mes-sons?youtube=ok#/p/12 ».
    const [page, hash = ''] = back.split('#');
    res.redirect(`${config.siteUrl}/${page}?youtube=${encodeURIComponent(result)}${hash ? '#' + hash : ''}`);
  }));

  app.delete('/api/youtube/account', channel, wrap(async (req, res) => {
    await disconnect(req.user.id);
    res.json({ ok: true });
  }));

  // Une vidéo en corps brut de la requête (MP4, MOV ou WebM, 512 Mo au plus) : elle attend ici, sans date.
  app.post('/api/youtube/videos', team, wrap(async (req, res) => {
    const mime = ['video/mp4', 'video/quicktime', 'video/webm'].find((type) => type === req.headers['content-type']);
    if (!mime) throw new HttpError(400, 'Vidéo attendue : MP4, MOV ou WebM.');
    const filename = safeFilename(req.query.filename);
    if (get(`SELECT COUNT(*) AS n FROM youtube_videos WHERE user_id = ? AND status != 'published'`, req.user.id).n >= 30) {
      throw new HttpError(400, "Trente vidéos attendent déjà : publiez-en ou retirez-en avant d'en ajouter.");
    }
    const file = await receiveFile(req, config.videosDir, 512 * 1024 * 1024);
    // Une vidéo exportée de ONIRIQUE CUT : son titre reprend la phrase de sa description (gardée dans le cloud CUT).
    const base = filename.replace(/\.[^.]+$/, '');
    const kept = get('SELECT caption FROM cut_videos WHERE user_id = ? AND name = ? ORDER BY created_at DESC LIMIT 1', req.user.id, base);
    const { lastInsertRowid } = run(
      'INSERT INTO youtube_videos (user_id, stored_as, filename, mime, size, title, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      req.user.id, file.storedAs, filename, mime, file.size, shortTitle(base, kept?.caption), now());
    res.status(201).json(videoView(get('SELECT * FROM youtube_videos WHERE id = ?', lastInsertRowid)));
  }));

  // Titre, description et heure de sortie. publishAt (millisecondes) programme la vidéo ; null la remet en attente.
  app.patch('/api/youtube/videos/:id', team, (req, res) => {
    const video = ownVideo(req);
    if (video.status === 'published') throw new HttpError(409, 'Cette vidéo est déjà publiée.');
    const title = str(req.body.title, 100);
    if (!title || /[<>]/.test(title)) throw new HttpError(400, 'Titre attendu, sans < ni >.');
    const description = typeof req.body.description === 'string' ? req.body.description.trim().slice(0, 5000) : '';
    if (/[<>]/.test(description)) throw new HttpError(400, 'YouTube refuse < et > dans une description.');
    const publishAt = req.body.publishAt === null ? null : int(req.body.publishAt);
    if (publishAt !== null && !(publishAt > now() - 60_000 && publishAt < now() + 366 * 86_400_000)) {
      throw new HttpError(400, "Choisissez une date à venir, dans l'année.");
    }
    run(`UPDATE youtube_videos SET title = ?, description = ?, publish_at = ?, status = ?, error = '' WHERE id = ?`,
      title, description, publishAt, publishAt === null ? 'draft' : 'scheduled', video.id);
    res.json(videoView(get('SELECT * FROM youtube_videos WHERE id = ?', video.id)));
  });

  // Retire la vidéo d'ici. Une vidéo déjà publiée reste sur YouTube : seule sa ligne disparaît.
  app.delete('/api/youtube/videos/:id', team, (req, res) => {
    const video = ownVideo(req);
    fs.rmSync(videoFile(video), { force: true });
    run('DELETE FROM youtube_videos WHERE id = ?', video.id);
    res.json({ ok: true });
  });

  //============================================================================
  //  Réponses automatiques aux commentaires Instagram (page compte) : les fondateurs seulement
  //============================================================================
  const ownAutomation = (req) => {
    const automation = get('SELECT * FROM social_automations WHERE id = ? AND user_id = ?', int(req.params.id, 0), req.user.id);
    if (!automation) throw new HttpError(404, 'Automation introuvable.');
    return automation;
  };

  app.get('/api/social', instagram, (req, res) => res.json(social.socialState(req.user.id)));

  app.post('/api/social/instagram/connect', instagram, (req, res) => {
    if (!social.platformConfigured()) throw new HttpError(503, "La connexion à Instagram n'est pas encore réglée sur le serveur.");
    res.json({ url: social.connectUrl(req.user.id, req.body?.purpose === 'reels' ? 'reels' : 'main') });
  });

  // Retour d'Instagram, sans session : la demande en cours (state) dit de quel compte il s'agit.
  app.get('/api/social/instagram/callback', wrap(async (req, res) => {
    let result = 'ok';
    try {
      if (req.query.error) throw new HttpError(400, 'Connexion refusée : recommencez si besoin.');
      await social.finishConnect(str(req.query.state), str(req.query.code, 2000));
    } catch (error) { result = error.message; }
    res.redirect(`${config.siteUrl}/compte?social=${encodeURIComponent(result)}`);
  }));

  app.delete('/api/social/instagram/account', instagram, (req, res) => {
    social.disconnect(req.user.id, req.query.purpose === 'reels' ? 'reels' : 'main');
    res.json({ ok: true });
  });

  app.get('/api/social/instagram/posts', instagram, wrap(async (req, res) => res.json(await social.recentPosts(req.user.id))));

  app.post('/api/social/automations', instagram, (req, res) => {
    const id = social.saveAutomation(req.user.id, req.body);
    res.status(201).json(social.automationView(get('SELECT * FROM social_automations WHERE id = ?', id)));
  });

  app.patch('/api/social/automations/:id', instagram, (req, res) => {
    const id = social.saveAutomation(req.user.id, req.body, ownAutomation(req));
    res.json(social.automationView(get('SELECT * FROM social_automations WHERE id = ?', id)));
  });

  app.delete('/api/social/automations/:id', instagram, (req, res) => {
    run('DELETE FROM social_automations WHERE id = ?', ownAutomation(req).id);
    res.json({ ok: true });
  });

  app.post('/api/me/profile', requireUser, (req, res) => {
    run('UPDATE users SET name = ? WHERE id = ?', req.body.name !== undefined ? str(req.body.name, 80) : req.user.name, req.user.id);
    if (req.body.engineerName !== undefined) {
      engineerOnly(req);
      run('UPDATE users SET engineer_name = ? WHERE id = ?', str(req.body.engineerName, 40), req.user.id);
    }
    // Instagram : un nom de compte (@nom) ou l'adresse de son profil, gardé sous forme d'adresse.
    if (req.body.instagram !== undefined) {
      const raw = str(req.body.instagram, 200);
      const handle = raw.match(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([A-Za-z0-9._]{1,30})\/?(?:\?.*)?$/)?.[1] ?? raw.match(/^@?([A-Za-z0-9._]{1,30})$/)?.[1];
      if (raw && !handle) throw new HttpError(400, 'Instagram : écrivez votre nom de compte (@nom) ou collez le lien de votre profil.');
      run('UPDATE users SET instagram = ? WHERE id = ?', handle ? `https://www.instagram.com/${handle}/` : '', req.user.id);
    }
    if (typeof req.body.rocky === 'boolean') run('UPDATE users SET rocky = ? WHERE id = ?', req.body.rocky ? 1 : 0, req.user.id);
    if (req.body.accent !== undefined) {
      const accent = String(req.body.accent).toLowerCase();
      if (accent && !/^#[0-9a-f]{6}$/.test(accent)) throw new HttpError(400, 'Couleur invalide.');
      run('UPDATE users SET accent = ? WHERE id = ?', accent, req.user.id);
    }
    res.json({ ok: true });
  });

  app.post('/api/me/password', requireUser, (req, res) => {
    rateLimit(`password:${req.user.id}`);
    const next = typeof req.body.next === 'string' ? req.body.next : '';
    if (!verifyPassword(String(req.body.current ?? ''), req.user.password_hash)) throw new HttpError(403, 'Mot de passe actuel incorrect.');
    if (next.length < 8 || next.length > 200) throw new HttpError(400, 'Nouveau mot de passe : 8 caractères minimum.');
    transaction(() => {
      run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(next), req.user.id);
      run('DELETE FROM sessions WHERE user_id = ?', req.user.id);
      dropMcp(req.user.id);
    });
    res.json({ token: createSession(req.user.id) });
  });

  // A2F facultative, avec Google Authenticator ou une application semblable. 1. La clé et son QR code, après le mot de passe.
  app.post('/api/me/2fa/setup', requireUser, (req, res) => {
    rateLimit(`2fa:${req.user.id}`);
    if (!verifyPassword(String(req.body.password ?? ''), req.user.password_hash)) throw new HttpError(403, 'Mot de passe incorrect.');
    if (req.user.totp_secret) throw new HttpError(409, 'La double authentification est déjà activée.');
    const secret = newSecret();
    run('UPDATE users SET totp_pending = ? WHERE id = ?', secret, req.user.id);
    res.json(enrollment(secret, req.user.email));
  });
  // 2. Un premier code juste prouve que l'application est prête : l'A2F est activée, et les codes de secours montrés une fois.
  app.post('/api/me/2fa/enable', requireUser, (req, res) => {
    rateLimit(`2fa:${req.user.id}`);
    if (!req.user.totp_pending) throw new HttpError(400, "Recommencez l'activation.");
    const step = matchStep(req.user.totp_pending, str(req.body.code, 20).replace(/\s/g, ''));
    if (!step) throw new HttpError(400, "Code incorrect : vérifiez que l'heure de votre téléphone est juste, puis entrez le code affiché en ce moment.");
    const recoveryCodes = newRecoveryCodes();
    run('UPDATE users SET totp_secret = totp_pending, totp_pending = NULL, totp_step = ?, totp_recovery = ? WHERE id = ?',
      step, JSON.stringify(recoveryCodes.map(recoveryHash)), req.user.id);
    res.json({ recoveryCodes });
  });
  // Désactiver : le mot de passe et un code (de l'application ou de secours).
  app.post('/api/me/2fa/disable', requireUser, (req, res) => {
    rateLimit(`2fa:${req.user.id}`);
    if (!verifyPassword(String(req.body.password ?? ''), req.user.password_hash)) throw new HttpError(403, 'Mot de passe incorrect.');
    if (req.user.totp_secret && !passSecondFactor(req.user, req.body.code)) throw new HttpError(403, 'Code incorrect ou expiré.');
    run('UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_step = NULL, totp_recovery = NULL WHERE id = ?', req.user.id);
    res.json({ ok: true });
  });

  // Suppression de son propre compte, depuis la page Compte : le mot de passe le confirme.
  app.post('/api/me/delete', requireUser, (req, res) => {
    rateLimit(`delete-account:${req.user.id}`);
    if (!verifyPassword(String(req.body.password ?? ''), req.user.password_hash)) throw new HttpError(403, 'Mot de passe incorrect.');
    if (req.user.role === 'founder') throw new HttpError(403, "Un compte fondateur ne se supprime pas depuis le site.");
    if (paidSubscription(req.user)) throw new HttpError(409, "Votre abonnement est encore reconduit : résiliez-le d'abord dans ONIRIQUE CENTRAL (onglet Abonnement), puis supprimez le compte.");
    deleteAccount(req.user);
    verifySentAt.delete(req.user.id);
    console.log(`Compte supprimé : #${req.user.id} par son titulaire`);
    res.json({ ok: true });
  });

  //============================================================================
  //  Licences, achats, téléchargements
  //============================================================================
  app.post('/api/licenses/redeem', requireVerified, (req, res) => {
    rateLimit(`redeem:${req.user.id}`, 15);
    const key = normalizeKey(req.body.key);
    const license = get('SELECT * FROM licenses WHERE key = ?', key);
    // Clé ALL LICENCE : elle porte une licence par plugin, toutes rattachées au compte d'un coup.
    const pack = license ? [] : all(`SELECT * FROM licenses WHERE bundle = ? AND status = 'active'`, key);
    if (pack.length) {
      if (pack.every((l) => l.user_id === req.user.id)) throw new HttpError(409, 'Cette clé est déjà sur votre compte.');
      if (pack.some((l) => l.user_id && l.user_id !== req.user.id)) throw new HttpError(409, 'Cette clé est déjà utilisée par un autre compte.');
      if (pack.some((l) => l.reserved_email && l.reserved_email.toLowerCase() !== req.user.email.toLowerCase())) {
        throw new HttpError(403, 'Cette clé est réservée à une autre adresse e-mail.');
      }
      run(`UPDATE licenses SET user_id = ?, reserved_email = NULL WHERE bundle = ? AND status = 'active' AND user_id IS NULL`, req.user.id, key);
      return res.json({ ok: true, productId: null, products: pack.length });
    }
    if (!license || license.status !== 'active') throw new HttpError(404, 'Clé de licence inconnue ou révoquée.');
    if (license.user_id === req.user.id) throw new HttpError(409, 'Cette clé est déjà sur votre compte.');
    if (license.user_id) throw new HttpError(409, 'Cette clé est déjà utilisée par un autre compte.');
    if (license.reserved_email && license.reserved_email.toLowerCase() !== req.user.email.toLowerCase()) {
      throw new HttpError(403, 'Cette clé est réservée à une autre adresse e-mail.');
    }
    run('UPDATE licenses SET user_id = ?, reserved_email = NULL WHERE id = ?', req.user.id, license.id);
    res.json({ ok: true, productId: license.product_id });
  });

  // Clé des empreintes d'adresses IP des essais : gardée à part, elle empêche de retrouver une adresse depuis la base.
  const trialSaltPath = path.join(config.keysDir, 'trial.key');
  if (!fs.existsSync(trialSaltPath)) fs.writeFileSync(trialSaltPath, crypto.randomBytes(32), { mode: 0o600 });
  const trialSalt = fs.readFileSync(trialSaltPath);

  const machineOf = (body) => {
    const machineId = str(body.machineId, 64);
    if (!/^[a-f0-9]{32,64}$/.test(machineId)) throw new HttpError(400, 'Identifiant de machine invalide.');
    return machineId;
  };

  app.post('/api/licenses/activate', requireVerified, (req, res) => {
    const product = findProduct(req.body.productId);
    const legacy = req.body.legacyMachineId ? machineOf({ machineId: req.body.legacyMachineId }) : null;
    res.json({ license: activate(req.user, product, machineOf(req.body), str(req.body.machineName, 60), legacy) });
  });

  app.post('/api/licenses/deactivate', requireUser, (req, res) => {
    const product = findProduct(req.body.productId);
    run('DELETE FROM activations WHERE user_id = ? AND product_id = ? AND machine_id = ?', req.user.id, product.id, machineOf(req.body));
    res.json({ ok: true });
  });

  // Essai gratuit : une seule fois par compte et par plugin, 7 jours. La licence créée est de type "trial" :
  // le plugin la lit comme les autres, mais passe en mode démo (bruit blanc à l'export) tant qu'elle court.
  // VPN d'ONIRIQUE Navigateur : le navigateur reçoit le jeton qu'il présentera au relais (vpn.js). Une version d'avant le
  // jeton (annonce sans « jeton: true ») fait encore ouvrir son adresse IP 12 heures, jusqu'à MODE_IP_JUSQUA.
  app.post('/api/vpn', requireVerified, (req, res) => {
    rateLimit(`vpn:${req.user.id}`, 30);
    if (req.body?.jeton === true) return res.json({ relais: VPN_RELAIS, ...jetonVpn(req.user.id) });
    const expire = autoriserVpn(req.ip, req.user.id);
    if (!expire) throw new HttpError(426, "Mets à jour ONIRIQUE Navigateur pour utiliser le VPN : relance-le, il se met à jour tout seul.");
    res.json({ relais: VPN_RELAIS, expire });
  });

  mountNavigateur(app, { requireUser });

  app.post('/api/licenses/trial', requireVerified, (req, res) => {
    rateLimit(`trial:${req.user.id}`, 10);
    const product = findProduct(req.body.productId);
    if (hiddenFrom(product, req.user)) throw new HttpError(404, 'Produit introuvable.');
    if (get('SELECT id FROM licenses WHERE user_id = ? AND product_id = ?', req.user.id, product.id)) {
      throw new HttpError(409, `Vous avez déjà utilisé votre essai de ${product.name}, ou vous possédez déjà ce plugin.`);
    }
    // Un essai par machine, quel que soit le compte, et deux au plus par connexion Internet (une box partagée) :
    // créer d'autres comptes ne rend pas l'essai. L'adresse IP n'est gardée que sous forme d'empreinte.
    if (!req.body.machineId) throw new HttpError(426, "Mettez à jour ONIRIQUE CENTRAL pour lancer un essai gratuit.");
    const machineId = machineOf(req.body);
    const ipHash = crypto.createHmac('sha256', trialSalt).update(String(req.ip || '')).digest('hex');
    const staffing = isStaff(req.user);
    if (!staffing && get('SELECT 1 AS yes FROM trial_claims WHERE product_id = ? AND machine_id = ?', product.id, machineId)) {
      throw new HttpError(409, `L'essai de ${product.name} a déjà été utilisé sur cet ordinateur.`);
    }
    const sameIp = get('SELECT COUNT(*) AS n FROM trial_claims WHERE product_id = ? AND ip_hash = ? AND created_at > ?', product.id, ipHash, now() - 180 * 86400_000).n;
    if (!staffing && sameIp >= config.trialsPerIp) {
      throw new HttpError(409, `L'essai de ${product.name} a déjà été utilisé depuis cette connexion Internet.`);
    }
    const expiresAt = now() + config.trialDays * 86400_000;
    transaction(() => {
      createLicense({ productId: product.id, userId: req.user.id, type: 'trial', expiresAt, source: 'trial', note: 'Essai gratuit 7 jours' });
      run('INSERT INTO trial_claims (product_id, user_id, machine_id, ip_hash, created_at) VALUES (?, ?, ?, ?, ?)', product.id, req.user.id, machineId, ipHash, now());
    });
    res.status(201).json({ ok: true, productId: product.id, expiresAt });
  });

  // Le prix d'un plugin pour ce compte, avec un code promo (facultatif) et la remise de parrainage s'il y a droit.
  app.post('/api/promo/quote', requireUser, (req, res) => {
    if (normalizeCode(req.body.code)) rateLimit(`promo:${req.user.id}`, 30);
    const product = findProduct(req.body.productId);
    if (hiddenFrom(product, req.user)) throw new HttpError(404, 'Produit introuvable.');
    const q = quote(req.user, product, req.body.code);
    res.json({ priceCents: q.priceCents, finalCents: q.finalCents, discountCents: q.discountCents, label: q.label, code: q.code,
      source: q.source, note: q.ignored, sale: q.sale });
  });

  app.post('/api/checkout', requireVerified, wrap(async (req, res) => {
    const kind = req.body.kind;
    if (kind === 'product') {
      const product = findProduct(req.body.id);
      if (hiddenFrom(product, req.user)) throw new HttpError(404, 'Produit introuvable.');
      if (product.slug === BUILDER_SLUG) throw new HttpError(400, 'ONIRIQUE BUILDER se prend au mois, sur onirique.store/abonnement.');
      const right = entitlement(req.user.id, product.id);
      // Un plugin pris au mois peut s'acheter à vie (l'abonnement se résilie à part, depuis le compte).
      const monthly = right?.licenseId && get(`SELECT 1 FROM licenses WHERE id = ? AND bundle LIKE 'sub:%'`, right.licenseId);
      if (right?.via === 'license' && !monthly) throw new HttpError(409, 'Vous possédez déjà ce plugin.');
      if (normalizeCode(req.body.promo)) rateLimit(`promo:${req.user.id}`, 30);
      // Le prix est recalculé ici, quoi qu'ait affiché la page : la remise n'est jamais celle qu'envoie le navigateur.
      const q = product.price_cents > 0 ? quote(req.user, product, req.body.promo) : null;
      const item = q?.discountCents
        ? { ...product, price_cents: q.finalCents, discount: { promoId: q.promoId, welcome: q.welcome, discountCents: q.discountCents } }
        : product;
      return res.json(await checkout(req.user, 'product', item));
    }
    // Un plugin au mois : une licence qui se prolonge à chaque mois payé, sur le compte de son créateur.
    if (kind === 'monthly') {
      const product = findProduct(req.body.id);
      // l'abonnement Builder se prend sans y avoir déjà droit (son produit reste réservé ailleurs)
      if ((product.slug === BUILDER_SLUG ? !product.published : hiddenFrom(product, req.user)) || !(product.monthly_cents > 0)) throw new HttpError(404, "Ce plugin ne se prend pas au mois.");
      const right = entitlement(req.user.id, product.id);
      if (right?.via === 'license' && right.type !== 'trial') throw new HttpError(409, 'Vous avez déjà ce plugin.');
      return res.json(await checkout(req.user, 'monthly', { ...product, price_cents: product.monthly_cents, interval: 'month', name: `${product.name} — abonnement mensuel` }));
    }
    // En plusieurs fois : un abonnement de 2 à 10 mois au choix (10 sans précision), et le plugin est à vous à la dernière mensualité.
    if (kind === 'lease') {
      const product = findProduct(req.body.id);
      const lease = !hiddenFrom(product, req.user) && leaseOf(product);
      if (!lease) throw new HttpError(404, 'Ce plugin ne se paie pas en plusieurs fois.');
      const months = req.body.months === undefined ? lease.months : int(req.body.months, 0);
      if (!(months >= lease.minMonths && months <= lease.months)) throw new HttpError(400, `Choisissez de ${lease.minMonths} à ${lease.months} mensualités.`);
      const right = entitlement(req.user.id, product.id);
      if (right?.via === 'license' && right.type !== 'trial') throw new HttpError(409, 'Vous avez déjà ce plugin.');
      return res.json(await checkout(req.user, 'lease', { ...product, price_cents: leaseMonthlyCents(lease.totalCents, months), leaseMonths: months,
        interval: 'month', name: `${product.name} — paiement en ${months} fois` }));
    }
    // Abonnement à la carte : une liste de plugins, au prix du premier plus un supplément par plugin ajouté.
    if (kind === 'pick') {
      const { ids, products } = pickProducts(req.user, req.body.productIds);
      if (activeSubscription(req.user.id)?.valid) throw new HttpError(409, 'Vous avez déjà un abonnement en cours : ajoutez-y vos plugins.');
      const plan = pickPlan();
      return res.json(await checkout(req.user, 'plan', {
        id: plan.id, interval: plan.interval, productIds: ids, price_cents: pickPriceCents(ids.length),
        name: `ONIRIQUE à la carte — ${products.map((p) => p.name.replace(/^ONIRIQUE\s+/i, '')).join(', ')}`.slice(0, 120),
      }));
    }
    // Pack : plusieurs plugins ONIRIQUE en un seul achat, chacun avec sa licence définitive.
    if (kind === 'pack') {
      const pack = get('SELECT * FROM packs WHERE id = ? AND active = 1', int(req.body.id, 0));
      if (!pack) throw new HttpError(404, 'Pack introuvable.');
      const ids = packView(pack).productIds;
      const owned = ids.filter((id) => { const right = entitlement(req.user.id, id); return right?.via === 'license' && right.type !== 'trial'; });
      if (owned.length === ids.length) throw new HttpError(409, 'Vous possédez déjà tous les plugins de ce pack.');
      return res.json(await checkout(req.user, 'pack', { id: pack.id, name: `Pack ${pack.name}`, price_cents: pack.price_cents, creator: 'onirique', productIds: ids }));
    }
    if (kind === 'plan') {
      const plan = get(`SELECT * FROM plans WHERE id = ? AND active = 1 AND kind = 'all'`, int(req.body.id, 0));
      if (!plan) throw new HttpError(404, 'Formule introuvable.');
      if (activeSubscription(req.user.id)?.valid) throw new HttpError(409, 'Vous avez déjà un abonnement en cours.');
      return res.json(await checkout(req.user, 'plan', { ...plan, sale: planSaleOf(plan) }));
    }
    throw new HttpError(400, 'Achat invalide.');
  }));

  // L'abonnement aux outils (ONIRIQUE CLOUD et page de liens) : son état pour la page /cloud, l'achat, la résiliation.
  app.get('/api/tools', (req, res) => {
    const user = optionalUser(req);
    res.json({ prices: TOOLS.prices, cockpitPrices: TOOLS.cockpit, cockpit: can(user, 'cockpit'), open: paymentsMode() !== 'off', subscription: user ? toolsSubscription(user.id) : null,
      // Un membre ONIRIQUE les a déjà par son rôle.
      included: !!user && rolesWith('sounds').includes(user.role) && rolesWith('links').includes(user.role) });
  });
  app.post('/api/tools/checkout', requireVerified, wrap(async (req, res) => {
    const interval = req.body.interval === 'year' ? 'year' : 'month', cockpit = req.body.cockpit === true;
    if (toolsSubscription(req.user.id)?.active) throw new HttpError(409, 'Ton abonnement est déjà en cours.');
    res.json(await checkout(req.user, 'tools', { id: 0, interval, cockpit, price_cents: TOOLS.prices[interval] + (cockpit ? TOOLS.cockpit[interval] : 0),
      name: `${TOOLS.name}${cockpit ? ' + Cockpit' : ''} — ${interval === 'year' ? 'annuel' : 'mensuel'}`,
      successUrl: `${config.siteUrl}/cloud?merci=1`, cancelUrl: `${config.siteUrl}/cloud` }));
  }));
  app.post('/api/tools/cockpit', requireVerified, wrap(async (req, res) => {
    await addCockpit(req.user.id);
    res.json({ subscription: toolsSubscription(req.user.id) });
  }));
  app.post('/api/tools/cancel', requireUser, wrap(async (req, res) => {
    await cancelToolsSubscription(req.user.id);
    res.json({ subscription: toolsSubscription(req.user.id) });
  }));

  app.post('/api/licenses/:id/cancel', requireUser, wrap(async (req, res) => {
    await cancelMonthly(req.user.id, int(req.params.id, 0));
    res.json({ ok: true });
  }));

  app.post('/api/subscription/cancel', requireUser, wrap(async (req, res) => {
    await cancelSubscription(req.user.id);
    res.json({ ok: true });
  }));
  // Page /abonnement : reprendre un abonnement résilié (tools : celui des outils), changer de formule, carte et factures.
  app.post('/api/subscription/resume', requireUser, wrap(async (req, res) => {
    await resumeSubscription(req.user.id, req.body?.tools === true);
    res.json({ ok: true });
  }));
  app.post('/api/subscription/change', requireVerified, wrap(async (req, res) => {
    const plan = get(`SELECT * FROM plans WHERE id = ? AND active = 1 AND kind = 'all'`, int(req.body?.id, 0));
    if (!plan) throw new HttpError(404, 'Formule introuvable.');
    await changeSubscription(req.user.id, plan);
    res.json({ ok: true });
  }));
  // Abonnement à la carte en cours : on y ajoute des plugins, la différence du mois est facturée au prorata.
  app.post('/api/subscription/add', requireVerified, wrap(async (req, res) => {
    const { products } = pickProducts(req.user, req.body?.productIds);
    const productIds = await addToPick(req.user.id, products);
    res.json({ ok: true, productIds, priceCents: pickPriceCents(productIds.length) });
  }));
  app.post('/api/billing-portal', requireUser, wrap(async (req, res) => res.json({ url: await billingPortal(req.user) })));

  // Installer un plugin, même gratuit, demande une adresse validée (comme l'essai et l'achat).
  app.get('/api/download/:versionId', requireVerified, (req, res, next) => {
    const version = get('SELECT * FROM versions WHERE id = ?', int(req.params.versionId, 0));
    if (!version || hiddenFrom({ ...findProduct(version.product_id), published: 1 }, req.user)
        || (version.founders_only && req.user.role !== 'founder')) throw new HttpError(404, 'Version introuvable.');
    // L'équipe télécharge tout, un partenaire ses propres plugins ; les autres, ce à quoi ils ont droit.
    const mine = partnerOf(req.user) && get('SELECT creator FROM products WHERE id = ?', version.product_id)?.creator === partnerOf(req.user);
    if (!isStaff(req.user) && !mine && !entitlement(req.user.id, version.product_id)) {
      throw new HttpError(403, 'Ce téléchargement demande une licence active.');
    }
    res.set({ 'Content-Type': 'application/octet-stream', 'Content-Length': version.size, 'X-Checksum-Sha256': version.sha256 });
    fs.createReadStream(path.join(config.filesDir, version.stored_as)).on('error', next).pipe(res);
  });

  //============================================================================
  //  Support : le message part par e-mail vers la boîte de support et reste consultable dans le panel admin
  //============================================================================
  const THREE_YEARS = 3 * 365 * 86400_000; // durée de conservation annoncée dans la politique de confidentialité

  app.post('/api/support', wrap(async (req, res) => {
    const user = optionalUser(req);
    rateLimit(`support:${user ? 'u' + user.id : req.ip}`, user ? 5 : 3);
    if (str(req.body.website, 100)) return res.json({ ok: true }); // champ piège rempli : un robot, on ne dit rien

    const email = user ? user.email : str(req.body.email, 254).toLowerCase();
    const name = user ? user.name : str(req.body.name, 80);
    const subject = str(req.body.subject, 120);
    const message = str(req.body.message, 3500);
    const context = str(req.body.context, 200);
    if (!validEmail(email)) throw new HttpError(400, 'Indiquez une adresse e-mail valide pour recevoir la réponse.');
    if (!subject || message.length < 10) throw new HttpError(400, 'Indiquez un sujet et un message (10 caractères minimum).');
    if (!mailEnabled || !config.supportEmail) throw new HttpError(503, "Le support n'est pas encore ouvert.");

    try {
      await sendMail(config.supportEmail, `[Support] ${subject}`,
        `De : ${name ? name + ' — ' : ''}${email}${user ? ` (compte n° ${user.id})` : ' (visiteur sans compte)'}\n`
        + (context ? `Contexte : ${context}\n` : '') + `\n${message}\n\n—\nRépondre à ce message écrit directement à ${email}.`, email);
    } catch (error) {
      console.error('Envoi du message de support :', error.message);
      throw new HttpError(502, "Le message n'a pas pu être transmis. Réessayez plus tard.");
    }
    run('DELETE FROM support_messages WHERE created_at < ?', now() - THREE_YEARS);
    run('INSERT INTO support_messages (user_id, email, name, subject, message, context, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      user?.id ?? null, email, name, subject, message, context, now());
    res.json({ ok: true });
  }));

  //============================================================================
  //  Devis mix et master : la demande part par e-mail aux fondateurs et reste dans le panel admin
  //============================================================================
  const DEVIS_SERVICES = ['Mix', 'Master', 'Mix + master'];
  app.post('/api/devis', wrap(async (req, res) => {
    const user = optionalUser(req);
    rateLimit(`devis:${user ? 'u' + user.id : req.ip}`, 6);
    if (str(req.body.website, 100)) return res.json({ ok: true }); // champ piège rempli : un robot
    const email = user ? user.email : str(req.body.email, 254).toLowerCase();
    const name = user ? user.name : str(req.body.name, 80);
    const service = DEVIS_SERVICES.includes(req.body.service) ? req.body.service : '';
    const tracks = Math.min(Math.max(int(req.body.tracks, 1), 1), 50);
    const budget = str(req.body.budget, 60), deadline = str(req.body.deadline, 60), link = str(req.body.link, 300), genre = str(req.body.genre, 40);
    const message = str(req.body.message, 3500);
    if (!validEmail(email)) throw new HttpError(400, 'Indique une adresse e-mail valide pour recevoir le devis.');
    if (!service) throw new HttpError(400, 'Choisis mix, master ou les deux.');
    if (message.length < 10) throw new HttpError(400, 'Décris ton projet en quelques mots (10 caractères au moins).');
    run('DELETE FROM devis_requests WHERE created_at < ?', now() - THREE_YEARS); // durée annoncée dans la politique de confidentialité
    const { lastInsertRowid } = run(`INSERT INTO devis_requests (user_id, email, name, service, tracks, genre, budget, deadline, link, message, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, user?.id ?? null, email, name, service, tracks, genre, budget, deadline, link, message, now());
    countDevisStep('envoi');
    if (mailEnabled) {
      const text = `Demande de devis n° ${lastInsertRowid} : ${service}, ${tracks} titre${tracks > 1 ? 's' : ''}${genre ? ` (${genre})` : ''}\n`
        + `De : ${name ? name + ' — ' : ''}${email}\n` + (budget ? `Budget : ${budget}\n` : '') + (deadline ? `Pour le : ${deadline}\n` : '')
        + (link ? `Lien : ${link}\n` : '') + `\n${message}\n\n—\nÀ retrouver dans l'administration, onglet « Devis mix/master ». Répondre écrit directement à ${email}.`;
      for (const to of config.founderEmails) sendMail(to, `[Devis] ${service} — ${name || email}`, text, email).catch((e) => console.error('Devis par e-mail :', e.message));
    }
    res.json({ ok: true });
  }));

  // Parcours de la page mix et master : chaque étape ajoute un au compteur du jour. Rien ne permet de relier deux
  // étapes à une même personne (pas d'identifiant, pas d'adresse IP gardée, pas de cookie) : pas de consentement à
  // demander. L'envoi réussi est compté par le serveur lui-même, au moment où la demande est enregistrée.
  const DEVIS_STEPS = ['visite', 'cta_hero', 'cta_ecouter', 'cta_prestation', 'cta_mobile', 'cta_fin', 'demo_lecture', 'demo_ab',
    'extrait', 'prestation', 'form_debut', 'etape_2', 'etape_3', 'etape_4', 'envoi'];
  const countDevisStep = (event) => run(`INSERT INTO devis_funnel (day, event, n) VALUES (?, ?, 1)
    ON CONFLICT (day, event) DO UPDATE SET n = n + 1`, new Date().toISOString().slice(0, 10), event);
  app.post('/api/devis/event', (req, res) => {
    const event = String(req.body?.event || '');
    if (!DEVIS_STEPS.includes(event) || event === 'envoi') return res.status(204).end();
    try { rateLimit(`devis-event:${req.ip}`, 200); } catch { return res.status(204).end(); } // au-delà, on ne compte plus, sans erreur
    countDevisStep(event);
    res.status(204).end();
  });

  //============================================================================
  //  Mot de passe oublié
  //============================================================================
  app.post('/api/auth/forgot', (req, res) => {
    const email = str(req.body.email, 254).toLowerCase();
    if (!validEmail(email)) throw new HttpError(400, 'Adresse e-mail invalide.');
    rateLimit(`forgot:${req.ip}`, 5);
    rateLimit(`forgot:${email}`, 3);
    if (!mailEnabled) throw new HttpError(503, 'Réinitialisation indisponible pour le moment. Contactez le support.');

    const user = get('SELECT * FROM users WHERE email = ?', email);
    if (user) {
      const link = `${config.siteUrl}/compte?reset=${createResetToken(user.id)}`;
      // Pas d'attente : la réponse ne doit ni tarder ni changer selon que le compte existe.
      sendMail(user.email, 'Réinitialiser votre mot de passe ONIRIQUE',
        `Bonjour,\n\nPour choisir un nouveau mot de passe, ouvrez ce lien (valable une heure) :\n\n${link}\n\n`
        + "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message : votre mot de passe ne change pas.\n\nONIRIQUE",
        undefined, { buttonLabel: 'Choisir un nouveau mot de passe', eyebrow: 'Sécurité du compte' })
        .catch((error) => console.error('Envoi du lien de réinitialisation :', error.message));
    }
    res.json({ ok: true });
  });

  app.post('/api/auth/reset', (req, res) => {
    rateLimit(`reset:${req.ip}`, 10);
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (password.length < 8 || password.length > 200) throw new HttpError(400, 'Mot de passe : 8 caractères minimum.');
    const userId = transaction(() => {
      const id = consumeResetToken(req.body.token);
      if (!id) return null;
      run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(password), id);
      run('DELETE FROM sessions WHERE user_id = ?', id);
      dropMcp(id);
      return id;
    });
    if (!userId) throw new HttpError(400, 'Lien invalide ou expiré. Refaites une demande.');
    res.json({ ok: true });
  });

  //============================================================================
  //  Administration
  //============================================================================
  const admin = express.Router();
  admin.use(requireAdmin);
  // Un partenaire n'a que ses plugins, leurs versions et leurs licences : le reste du panel lui est fermé.
  admin.use((req, _res, next) => next(req.creator && !/^\/(products|versions|licenses|payments|promos|orders)(\/|$)/.test(req.path)
    ? new HttpError(403, 'Réservé aux administrateurs.') : undefined));

  const CREATORS = ['onirique', ...PARTNERS];

  // Paiements : un compte Stripe par créateur. Un partenaire branche le sien ; seul un fondateur branche celui
  // d'ONIRIQUE ou d'un autre, et ouvre ou ferme la vente. Les clés ne ressortent jamais du serveur.
  const mayConnect = (req, creator) => req.user.role === 'founder' || req.user.role === creator;
  const paymentCreator = (req) => {
    const creator = String(req.params.creator);
    if (!CREATORS.includes(creator) || (req.creator && creator !== req.creator)) throw new HttpError(404, 'Créateur introuvable.');
    if (!mayConnect(req, creator)) throw new HttpError(403, 'Seul un fondateur ou le partenaire concerné peut régler ce compte.');
    return creator;
  };
  admin.get('/payments', (req, res) => {
    res.json({
      mode: paymentsMode(), open: !!setting('payments_open', true), fixed: config.paymentsMode !== 'off', founder: req.user.role === 'founder',
      accounts: CREATORS.filter((c) => !req.creator || c === req.creator).map((c) => ({ ...stripeAccountView(c), editable: mayConnect(req, c) })),
    });
  });
  admin.put('/payments/open', (req, res) => {
    if (req.user.role !== 'founder') throw new HttpError(403, 'Seul un fondateur ouvre ou ferme la vente.');
    setSetting('payments_open', req.body.open === true);
    res.json({ ok: true, mode: paymentsMode() });
  });
  admin.put('/payments/:creator', wrap(async (req, res) => {
    const creator = paymentCreator(req);
    await connectStripe(creator, str(req.body.secretKey, 300), req.body.managed !== false);
    res.json(stripeAccountView(creator));
  }));
  admin.delete('/payments/:creator', wrap(async (req, res) => {
    const creator = paymentCreator(req);
    await disconnectStripe(creator);
    res.json(stripeAccountView(creator));
  }));
  /** Le produit, s'il est du ressort de ce compte : un partenaire ne touche qu'aux plugins de son créateur. */
  function ownProduct(req, id) {
    const product = findProduct(id);
    if ((req.creator && product.creator !== req.creator) || hiddenFrom({ ...product, published: 1 }, req.user)) throw new HttpError(404, 'Produit introuvable.');
    return product;
  }
  /** La licence, si son plugin est du ressort de ce compte. */
  function ownLicense(req, id) {
    const license = get('SELECT * FROM licenses WHERE id = ?', int(id, 0));
    if (!license || (req.creator && findProduct(license.product_id).creator !== req.creator)) throw new HttpError(404, 'Licence introuvable.');
    return license;
  }

  // Crédits. À la création, le titre et la pochette sont demandés à Spotify (oEmbed) ; la pochette est copiée
  // sur le serveur, pour que la page d'accueil ne charge rien chez un tiers.
  /** Un lien Spotify de titre ou d'album : son type et son identifiant. */
  function spotifyRef(url) {
    const m = str(url, 300).match(/(track|album)[/:]([A-Za-z0-9]{22})/);
    if (!m) throw new HttpError(400, "Lien Spotify invalide : collez le lien d'un titre (open.spotify.com/track/…) ou d'un album (open.spotify.com/album/…).");
    return { type: m[1], id: m[2] };
  }

  /** La popularité Spotify (0 à 100) d'un titre ou d'un album, quand la source la donne. */
  async function creditPopularity(type, id) {
    try {
      const info = await popularity(`https://open.spotify.com/${type}/${id}`);
      return info.popularity ?? null;
    } catch {
      return null; // source muette : le crédit se range parmi les derniers, et sera réessayé
    }
  }
  const refreshPopularity = async (credit) => {
    const value = await creditPopularity(credit.spotify_type || 'track', credit.spotify_id);
    run('UPDATE credits SET popularity = COALESCE(?, popularity), popularity_at = ? WHERE id = ?', value, now(), credit.id);
  };
  // Une fois par jour, les scores sont relus, un crédit toutes les vingt secondes.
  setInterval(async () => {
    const stale = get('SELECT * FROM credits WHERE popularity_at IS NULL OR popularity_at < ? ORDER BY popularity_at LIMIT 1', now() - 86400_000);
    if (stale) await refreshPopularity(stale).catch(() => {});
  }, 20_000).unref();

  /** Un lien Apple Music (music.apple.com), ou rien. */
  const appleMusicOf = (value) => {
    const text = str(value, 400);
    if (!text) return '';
    try {
      const url = new URL(text);
      if (url.protocol === 'https:' && (url.hostname === 'music.apple.com' || url.hostname === 'geo.music.apple.com')) return url.href;
    } catch { /* plus bas */ }
    throw new HttpError(400, "Lien Apple Music invalide : collez le lien du titre ou de l'album (https://music.apple.com/…).");
  };

  const founderOf = (value) => {
    if (value === undefined || value === null || value === '') return null;
    const user = get(`SELECT id FROM users WHERE id = ? AND role = 'founder'`, int(value, 0));
    if (!user) throw new HttpError(400, "L'ingé doit être un compte fondateur d'ONIRIQUE.");
    return user.id;
  };
  // Les ingés d'un crédit : engineerIds (une liste), ou engineerId (un seul) ; six au plus, sans doublon.
  const engineerIdsOf = (body) => {
    const list = Array.isArray(body.engineerIds) ? body.engineerIds : [body.engineerId];
    const ids = [...new Set(list.map(founderOf).filter(Boolean))];
    if (ids.length > 6) throw new HttpError(400, 'Six ingés au plus par crédit.');
    return ids;
  };
  const productIdsOf = (body) => {
    const list = Array.isArray(body.productIds) ? body.productIds : body.productId ? [body.productId] : [];
    return [...new Set(list.filter(Boolean).map((id) => findProduct(id).id))];
  };

  async function spotifyInfo(trackId, type = 'track') {
    try {
      const response = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/${type}/${trackId}`)}`,
        { signal: AbortSignal.timeout(8000) });
      if (!response.ok) return {};
      const info = await response.json();
      let cover = null;
      const image = new URL(String(info.thumbnail_url || ''));
      // Seuls les serveurs d'images de Spotify sont contactés.
      if (image.protocol === 'https:' && /(^|\.)(scdn\.co|spotifycdn\.com)$/.test(image.hostname)) {
        const picture = await fetch(image, { signal: AbortSignal.timeout(8000) });
        const bytes = Buffer.from(await picture.arrayBuffer());
        if (picture.ok && bytes.length > 0 && bytes.length < 3 * 1024 * 1024) {
          cover = `${crypto.randomBytes(16).toString('hex')}.jpg`;
          fs.writeFileSync(path.join(config.mediaDir, cover), bytes);
        }
      }
      return { title: str(info.title, 120), cover };
    } catch {
      return {}; // Spotify injoignable : le crédit est créé sans pochette, avec le titre saisi
    }
  }

  admin.get('/credits', (_req, res) => res.json(creditRows()));

  // La prestation faite par l'équipe sur un crédit : l'une de celles de la page mix et master, ou rien (pas renseignée).
  const creditServiceOf = (value) => (['Mix', 'Master', 'Mix + master'].includes(value) ? value : '');
  admin.post('/credits', wrap(async (req, res) => {
    const ref = spotifyRef(req.body.spotifyUrl);
    const artist = str(req.body.artist, 120);
    if (!artist) throw new HttpError(400, "Indiquez l'artiste.");
    const productIds = productIdsOf(req.body);
    const engineerIds = engineerIdsOf(req.body);
    const appleMusic = appleMusicOf(req.body.appleMusic);

    const info = await spotifyInfo(ref.id, ref.type);
    const title = str(req.body.title, 120) || info.title;
    if (!title) {
      if (info.cover) removeMedia(info.cover);
      throw new HttpError(400, ref.type === 'album' ? "Indiquez le nom de l'album." : 'Indiquez le titre du morceau.');
    }
    const { lastInsertRowid } = run(`INSERT INTO credits (title, artist, kind, released, duration, spotify_id, spotify_type, cover, product_id, product_ids, engineer_id, engineer_ids, used_on, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      title, artist, str(req.body.kind, 30) || (ref.type === 'album' ? 'Album' : 'Single'), str(req.body.released, 40), str(req.body.duration, 10),
      ref.id, ref.type, info.cover ?? null, productIds[0] ?? null, productIds.length ? JSON.stringify(productIds) : null,
      engineerIds[0] ?? null, engineerIds.length ? JSON.stringify(engineerIds) : null, str(req.body.usedOn, 60), now());
    if (appleMusic) run('UPDATE credits SET apple_music = ? WHERE id = ?', appleMusic, lastInsertRowid);
    run('UPDATE credits SET genre = ?, service = ? WHERE id = ?', str(req.body.genre, 40), creditServiceOf(req.body.service), lastInsertRowid);
    await refreshPopularity(get('SELECT * FROM credits WHERE id = ?', lastInsertRowid));
    res.status(201).json(creditRows().find((c) => c.id === Number(lastInsertRowid)));
  }));

  // Modification d'un crédit : seuls les champs envoyés changent. Un nouveau lien Spotify fait reprendre la pochette.
  admin.patch('/credits/:id', wrap(async (req, res) => {
    const credit = get('SELECT * FROM credits WHERE id = ?', int(req.params.id, 0));
    if (!credit) throw new HttpError(404, 'Crédit introuvable.');
    const b = req.body;
    const next = {
      title: b.title === undefined ? credit.title : str(b.title, 120),
      artist: b.artist === undefined ? credit.artist : str(b.artist, 120),
      kind: b.kind === undefined ? credit.kind : str(b.kind, 30) || 'Single',
      released: b.released === undefined ? credit.released : str(b.released, 40),
      duration: b.duration === undefined ? credit.duration : str(b.duration, 10),
      usedOn: b.usedOn === undefined ? credit.used_on : str(b.usedOn, 60),
      productIds: b.productIds === undefined && b.productId === undefined
        ? parseProductIds(credit.product_ids) || (credit.product_id ? [credit.product_id] : []) : productIdsOf(b),
      engineerIds: b.engineerIds === undefined && b.engineerId === undefined
        ? parseProductIds(credit.engineer_ids) || (credit.engineer_id ? [credit.engineer_id] : []) : engineerIdsOf(b),
      spotifyId: credit.spotify_id,
      spotifyType: credit.spotify_type || 'track',
      cover: credit.cover,
    };
    if (!next.title) throw new HttpError(400, 'Indiquez le titre du morceau.');
    if (!next.artist) throw new HttpError(400, "Indiquez l'artiste.");
    if (b.appleMusic !== undefined) run('UPDATE credits SET apple_music = ? WHERE id = ?', appleMusicOf(b.appleMusic), credit.id);
    if (b.genre !== undefined) run('UPDATE credits SET genre = ? WHERE id = ?', str(b.genre, 40), credit.id);
    if (b.service !== undefined) run('UPDATE credits SET service = ? WHERE id = ?', creditServiceOf(b.service), credit.id);
    // Épingler : trois crédits au plus, ceux de la page d'accueil.
    if (b.pinned !== undefined) {
      if (b.pinned && !credit.pinned && get('SELECT COUNT(*) AS n FROM credits WHERE pinned = 1').n >= 3) {
        throw new HttpError(409, "Trois crédits sont déjà épinglés : désépinglez-en un d'abord.");
      }
      run('UPDATE credits SET pinned = ? WHERE id = ?', b.pinned ? 1 : 0, credit.id);
    }
    let moved = false;
    if (b.spotifyUrl !== undefined) {
      const ref = spotifyRef(b.spotifyUrl);
      if (ref.id !== credit.spotify_id) {
        moved = true;
        next.spotifyId = ref.id;
        next.spotifyType = ref.type;
        next.cover = (await spotifyInfo(ref.id, ref.type)).cover ?? null;
      }
    }
    run(`UPDATE credits SET title = ?, artist = ?, kind = ?, released = ?, duration = ?, used_on = ?, product_id = ?, product_ids = ?, engineer_id = ?,
           engineer_ids = ?, spotify_id = ?, spotify_type = ?, cover = ? WHERE id = ?`,
      next.title, next.artist, next.kind, next.released, next.duration, next.usedOn, next.productIds[0] ?? null,
      next.productIds.length ? JSON.stringify(next.productIds) : null, next.engineerIds[0] ?? null,
      next.engineerIds.length ? JSON.stringify(next.engineerIds) : null, next.spotifyId, next.spotifyType, next.cover, credit.id);
    if (moved) await refreshPopularity(get('SELECT * FROM credits WHERE id = ?', credit.id));
    if (credit.cover && credit.cover !== next.cover) removeMedia(credit.cover);
    res.json(creditRows().find((c) => c.id === credit.id));
  }));

  admin.delete('/credits/:id', (req, res) => {
    const credit = get('SELECT * FROM credits WHERE id = ?', int(req.params.id, 0));
    if (!credit) throw new HttpError(404, 'Crédit introuvable.');
    run('DELETE FROM credits WHERE id = ?', credit.id);
    if (credit.cover) removeMedia(credit.cover);
    res.json({ ok: true });
  });

  admin.get('/support', (req, res) => {
    res.json({
      mailbox: config.supportEmail,
      me: req.user.id,
      messages: all(`SELECT m.id, m.user_id AS userId, m.email, m.name, m.subject, m.message, m.context, m.created_at AS createdAt,
                            m.replied_at AS repliedAt, m.archived_at AS archivedAt, m.claimed_at AS claimedAt,
                            m.claimed_by AS claimedBy, COALESCE(NULLIF(u.name, ''), u.email) AS claimedByName
                     FROM support_messages m LEFT JOIN users u ON u.id = m.claimed_by
                     ORDER BY m.archived_at IS NOT NULL, m.created_at DESC LIMIT 300`),
    });
  });

  const supportMessage = (id) => {
    const m = get('SELECT * FROM support_messages WHERE id = ?', int(id, 0));
    if (!m) throw new HttpError(404, 'Message introuvable.');
    return m;
  };

  // « Je m'en occupe » : la demande porte le nom de l'admin qui la traite. Reprendre celle d'un autre demande force: true.
  admin.post('/support/:id/claim', (req, res) => {
    const m = supportMessage(req.params.id);
    if (req.body.take === false) {
      if (m.claimed_by && m.claimed_by !== req.user.id && !req.body.force) throw new HttpError(409, "Quelqu'un d'autre s'occupe de cette demande.");
      run('UPDATE support_messages SET claimed_by = NULL, claimed_at = NULL WHERE id = ?', m.id);
    } else {
      if (m.claimed_by && m.claimed_by !== req.user.id && !req.body.force) throw new HttpError(409, "Quelqu'un d'autre s'occupe déjà de cette demande.");
      run('UPDATE support_messages SET claimed_by = ?, claimed_at = ? WHERE id = ?', req.user.id, now(), m.id);
    }
    res.json({ ok: true });
  });

  // Archiver range une demande réglée sans la supprimer ; archived: false la remet dans la liste.
  admin.post('/support/:id/archive', (req, res) => {
    const m = supportMessage(req.params.id);
    run('UPDATE support_messages SET archived_at = ? WHERE id = ?', req.body.archived === false ? null : now(), m.id);
    res.json({ ok: true });
  });

  // Réponse écrite dans le panel : part de l'adresse d'ONIRIQUE, avec le message d'origine cité en dessous.
  admin.post('/support/:id/reply', wrap(async (req, res) => {
    const m = get('SELECT * FROM support_messages WHERE id = ?', int(req.params.id, 0));
    if (!m) throw new HttpError(404, 'Message introuvable.');
    if (!mailEnabled) throw new HttpError(503, "Aucun serveur de messagerie n'est relié au serveur.");
    const text = str(req.body.text, 20_000);
    if (!text) throw new HttpError(400, 'Écrivez une réponse.');
    const quoted = m.message.split('\n').map((line) => `> ${line}`).join('\n');
    await mailbox.send(req.user, {
      to: m.email,
      subject: /^re\s*:/i.test(m.subject) ? m.subject : `Re : ${m.subject}`,
      text: `${text}\n\n—\nVotre message du ${new Date(m.created_at).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })} :\n${quoted}`,
    });
    // Répondre à une demande libre la prend en charge.
    run(`UPDATE support_messages SET replied_at = ?, claimed_at = COALESCE(claimed_at, ?), claimed_by = COALESCE(claimed_by, ?) WHERE id = ?`,
      now(), now(), req.user.id, m.id);
    res.json({ ok: true });
  }));

  admin.delete('/support/:id', (req, res) => {
    const { changes } = run('DELETE FROM support_messages WHERE id = ?', int(req.params.id, 0));
    if (!changes) throw new HttpError(404, 'Message introuvable.');
    res.json({ ok: true });
  });

  admin.get('/devis', (_req, res) => res.json(all(`SELECT id, user_id AS userId, email, name, service, tracks, genre, budget, deadline, link, message,
    status, created_at AS createdAt FROM devis_requests ORDER BY status = 'nouveau' DESC, created_at DESC LIMIT 300`)));
  // Le parcours de la page mix et master : les compteurs des 7, 30 et 90 derniers jours, étape par étape.
  admin.get('/devis/funnel', (_req, res) => {
    const since = (days) => new Date(Date.now() - (days - 1) * 86400_000).toISOString().slice(0, 10);
    const sums = (days) => Object.fromEntries(all('SELECT event, SUM(n) AS n FROM devis_funnel WHERE day >= ? GROUP BY event', since(days)).map((r) => [r.event, r.n]));
    res.json({ d7: sums(7), d30: sums(30), d90: sums(90) });
  });
  admin.patch('/devis/:id', (req, res) => {
    const status = ['nouveau', 'devis envoyé', 'accepté', 'refusé'].includes(req.body.status) ? req.body.status : null;
    if (!status) throw new HttpError(400, 'Statut inconnu.');
    if (!run('UPDATE devis_requests SET status = ? WHERE id = ?', status, int(req.params.id, 0)).changes) throw new HttpError(404, 'Demande introuvable.');
    res.json({ ok: true });
  });
  admin.delete('/devis/:id', (req, res) => {
    if (!run('DELETE FROM devis_requests WHERE id = ?', int(req.params.id, 0)).changes) throw new HttpError(404, 'Demande introuvable.');
    res.json({ ok: true });
  });

  admin.get('/overview', (_req, res) => {
    const count = (sql, ...params) => get(sql, ...params).n;
    res.json({
      users: count('SELECT COUNT(*) AS n FROM users'),
      licenses: count(`SELECT COUNT(*) AS n FROM licenses WHERE status = 'active'`),
      unclaimed: count(`SELECT COUNT(*) AS n FROM licenses WHERE status = 'active' AND user_id IS NULL`),
      // Comptes abonnés à au moins une offre : plugins (All Access, à la carte) ou outils (ONIRIQUE CLOUD, page de liens).
      subscribers: count(`SELECT COUNT(*) AS n FROM (SELECT user_id FROM subscriptions WHERE status = 'active' AND current_period_end > ?
        UNION SELECT user_id FROM tool_subscriptions WHERE status = 'active' AND current_period_end > ?)`, now(), now()),
      activations: count('SELECT COUNT(*) AS n FROM activations'),
      revenueCents: count(`SELECT COALESCE(SUM(amount_cents), 0) AS n FROM orders WHERE provider IN ('stripe', 'lemon')`),
      supportMessages: count('SELECT COUNT(*) AS n FROM support_messages WHERE archived_at IS NULL'),
      devisNew: count("SELECT COUNT(*) AS n FROM devis_requests WHERE status = 'nouveau'"),
      paymentsMode: paymentsMode(),
      disk: diskSpace(),
    });
  });

  // Produits
  // Le panel admin voit en plus, pour chaque version et pour la version actuelle de chaque système, si le plugin
  // embarque le module de licence (licensed : true, false, ou null pour un installateur qu'on ne peut pas lire).
  admin.get('/products', (req, res) => res.json(all('SELECT * FROM products WHERE ? IS NULL OR creator = ? ORDER BY position, created_at', req.creator, req.creator)
    .filter((p) => !hiddenFrom({ ...p, published: 1 }, req.user)).map((p) => {
    const view = productView(p, undefined, true);
    const rows = productVersions(p.id, true);
    const current = (platform) => { const v = rows.find((row) => row.platform === platform); return v ? versionLicensed(v) : undefined; };
    return {
      ...view,
      versions: view.versions.map((v, i) => ({ ...v, licensed: versionLicensed(rows[i]) })),
      licensed: { win: current('win'), mac: current('mac') },
    };
  })));

  function productFields(body, existing = {}) {
    const name = body.name !== undefined ? str(body.name, 60) : existing.name;
    if (!name) throw new HttpError(400, 'Le nom est obligatoire.');
    const accent = body.accent !== undefined ? str(body.accent, 7) : existing.accent ?? '#e23444';
    if (!/^#[0-9a-fA-F]{6}$/.test(accent)) throw new HttpError(400, 'Couleur invalide (format #rrggbb).');
    const price = body.priceCents !== undefined ? int(body.priceCents) : existing.price_cents ?? 0;
    if (price === null || price < 0 || price > 10_000_00) throw new HttpError(400, 'Prix invalide.');
    const monthly = body.monthlyCents !== undefined ? int(body.monthlyCents) : existing.monthly_cents ?? 0;
    if (monthly === null || monthly < 0 || monthly > 1_000_00 || (monthly > 0 && monthly < 50)) throw new HttpError(400, 'Prix mensuel invalide (0 ou au moins 0,50 €).');
    if (body.creator !== undefined && !CREATORS.includes(body.creator)) throw new HttpError(400, 'Créateur invalide.');
    // Une seule catégorie par plugin ; vide : devinée (categoryOf).
    let category = existing.category ?? '';
    if (body.category !== undefined) {
      if (body.category !== '' && !CATEGORY_IDS.includes(body.category)) throw new HttpError(400, 'Catégorie invalide.');
      category = body.category;
    }
    return {
      category,
      name, accent, price, monthly,
      creator: body.creator ?? existing.creator ?? 'onirique',
      tagline: body.tagline !== undefined ? str(body.tagline, 140) : existing.tagline ?? '',
      description: body.description !== undefined ? str(body.description, 4000) : existing.description ?? '',
      published: body.published !== undefined ? (body.published ? 1 : 0) : existing.published ?? 1,
      foundersOnly: body.foundersOnly !== undefined ? (body.foundersOnly ? 1 : 0) : existing.founders_only ?? 0,
      betaOnly: body.betaOnly !== undefined ? (body.betaOnly ? 1 : 0) : existing.beta_only ?? 0,
      oniriqueOnly: body.oniriqueOnly !== undefined ? (body.oniriqueOnly ? 1 : 0) : existing.onirique_only ?? 0,
    };
  }

  admin.post('/products', (req, res) => {
    const f = productFields(req.body);
    if ((f.foundersOnly || f.betaOnly || f.oniriqueOnly) && req.user.role !== 'founder') throw new HttpError(403, 'Seul un fondateur réserve un plugin aux fondateurs, aux beta-testeurs ou aux ONIRIQUE.');
    const slug = (str(req.body.slug, 40) || f.name).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!slug) throw new HttpError(400, 'Identifiant invalide.');
    if (get('SELECT id FROM products WHERE slug = ?', slug)) throw new HttpError(409, 'Un produit porte déjà cet identifiant.');
    // Un partenaire ne crée que des plugins à son nom.
    const { lastInsertRowid } = run(
      `INSERT INTO products (slug, name, tagline, description, accent, price_cents, monthly_cents, published, created_at, creator, category, founders_only, beta_only, onirique_only, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM products))`, // un nouveau plugin se range à la fin
      slug, f.name, f.tagline, f.description, f.accent, f.price, f.monthly, f.published, now(), req.creator ?? f.creator, f.category, f.foundersOnly, f.betaOnly, f.oniriqueOnly);
    res.status(201).json(productView(findProduct(lastInsertRowid), undefined, true));
    translateMissing(); // sa fiche en anglais, sans attendre le prochain passage
  });

  // L'ordre de la boutique et de l'application : la liste des plugins, du premier au dernier. Réservé à l'équipe.
  admin.put('/products/order', (req, res) => {
    if (!isStaff(req.user)) throw new HttpError(403, "Réservé à l'équipe.");
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map((id) => int(id, 0)) : [];
    const known = new Set(all('SELECT id FROM products').map((p) => p.id));
    if (!ids.length || new Set(ids).size !== ids.length || ids.some((id) => !known.has(id))) throw new HttpError(400, 'Liste de plugins invalide.');
    transaction(() => ids.forEach((id, index) => run('UPDATE products SET position = ? WHERE id = ?', index + 1, id)));
    res.json({ ok: true });
  });

  admin.patch('/products/:id', (req, res) => {
    const product = ownProduct(req, req.params.id);
    const f = productFields(req.body, product);
    if ((f.foundersOnly !== product.founders_only || f.betaOnly !== product.beta_only || f.oniriqueOnly !== (product.onirique_only ?? 0)) && req.user.role !== 'founder') throw new HttpError(403, 'Seul un fondateur réserve un plugin aux fondateurs, aux beta-testeurs ou aux ONIRIQUE.');
    run('UPDATE products SET name = ?, tagline = ?, description = ?, accent = ?, price_cents = ?, monthly_cents = ?, published = ?, creator = ?, category = ?, founders_only = ?, beta_only = ?, onirique_only = ? WHERE id = ?',
      f.name, f.tagline, f.description, f.accent, f.price, f.monthly, f.published, req.creator ?? f.creator, f.category, f.foundersOnly, f.betaOnly, f.oniriqueOnly, product.id);
    res.json(productView(findProduct(product.id), undefined, true));
    translateMissing();
  });

  admin.put('/products/:id/image', wrap(async (req, res) => {
    const product = ownProduct(req, req.params.id);
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[req.headers['content-type']];
    if (!ext) throw new HttpError(400, 'Image attendue : PNG, JPEG ou WebP.');
    const file = await receiveFile(req, config.mediaDir, 8 * 1024 * 1024);
    // ?manual=1 : l'image est choisie par un admin, et reste. Sans lui, c'est l'aperçu automatique de l'application :
    // il ne remplace jamais une image choisie à la main.
    const manual = req.query.manual === '1';
    if (!manual && product.image_manual) {
      removeMedia(file.storedAs);
      return res.json(productView(findProduct(product.id), undefined, true));
    }
    const name = `${file.storedAs}.${ext}`;
    fs.renameSync(path.join(config.mediaDir, file.storedAs), path.join(config.mediaDir, name));
    if (product.image) removeMedia(product.image);
    run('UPDATE products SET image = ?, image_manual = ? WHERE id = ?', name, manual ? 1 : 0, product.id);
    res.json(productView(findProduct(product.id), undefined, true));
  }));

  // Retire l'image choisie à la main : l'aperçu automatique pourra de nouveau en fournir une.
  admin.delete('/products/:id/image', (req, res) => {
    const product = ownProduct(req, req.params.id);
    if (product.image) removeMedia(product.image);
    run('UPDATE products SET image = NULL, image_manual = 0 WHERE id = ?', product.id);
    res.json(productView(findProduct(product.id), undefined, true));
  });

  // Retire la démo interactive (un aperçu raté, par exemple) : la boutique montre alors l'image du plugin. Elle n'est
  // pas refabriquée toute seule ; « Actualiser la démo » la remet.
  admin.delete('/products/:id/demo', (req, res) => {
    const product = ownProduct(req, req.params.id);
    if (product.demo) removeMedia(product.demo);
    run('UPDATE products SET demo = NULL, demo_off = 1 WHERE id = ?', product.id);
    res.json(productView(findProduct(product.id), undefined, true));
  });

  // Démo interactive : le fichier demo.json produit par onirique-probe à partir du .vst3.
  admin.put('/products/:id/demo', wrap(async (req, res) => {
    const product = ownProduct(req, req.params.id);
    const file = await receiveFile(req, config.mediaDir, 80 * 1024 * 1024);
    const stored = path.join(config.mediaDir, file.storedAs);
    let valid = false;
    try {
      const demo = JSON.parse(fs.readFileSync(stored, 'utf8'));
      valid = demo.format === 'onirique-demo-v1' && Array.isArray(demo.controls) && typeof demo.base === 'string';
    } catch { /* pas du JSON */ }
    if (!valid) {
      fs.rmSync(stored, { force: true });
      throw new HttpError(400, 'Fichier de démo invalide.');
    }
    const name = `${file.storedAs}.json`;
    fs.renameSync(stored, path.join(config.mediaDir, name));
    if (product.demo) removeMedia(product.demo);
    run('UPDATE products SET demo = ?, demo_off = 0 WHERE id = ?', name, product.id);
    res.json(productView(findProduct(product.id), undefined, true));
  }));

  // Versions : le fichier est le corps brut de la requête.
  admin.post('/products/:id/versions', wrap(async (req, res) => {
    const product = ownProduct(req, req.params.id);
    const version = str(req.query.version, 30);
    if (!/^\d+(\.\d+){0,3}([\-+][0-9A-Za-z.]+)?$/.test(version)) throw new HttpError(400, 'Numéro de version invalide (ex. 1.2.0).');
    const filename = safeFilename(req.query.filename);
    const platform = platformOf(req.query.platform);
    // Sur Mac, un plugin est un dossier : il s'envoie en .zip (ou en installateur .pkg).
    const accepted = platform === 'mac' ? /\.(zip|pkg)$/i : /\.(vst3|zip|exe|msi)$/i;
    if (!accepted.test(filename)) throw new HttpError(400, platform === 'mac' ? 'Fichier attendu pour Mac : .zip ou .pkg.' : 'Fichier attendu : .vst3, .zip, .exe ou .msi.');
    // ?foundersOnly=1 : version réservée aux fondateurs (seul un fondateur en publie une)
    const foundersOnly = ['1', 'true'].includes(String(req.query.foundersOnly || ''));
    if (foundersOnly && req.user.role !== 'founder') throw new HttpError(403, 'Seul un fondateur publie une version réservée aux fondateurs.');
    if (get('SELECT id FROM versions WHERE product_id = ? AND version = ? AND platform = ?', product.id, version, platform)) {
      throw new HttpError(409, `La version ${version} existe déjà pour ${product.name} (${platform === 'mac' ? 'Mac' : 'Windows'}).`);
    }
    const file = await receiveFile(req, config.filesDir, 2 * 1024 ** 3);
    const stored = path.join(config.filesDir, file.storedAs);
    const scan = await scanJob(stored, filename, platform);
    if (product.price_cents > 0 && scan.licensed === false) {
      fs.rmSync(stored, { force: true });
      throw new HttpError(400, MISSING_LICENSE);
    }
    const { lastInsertRowid } = run(
      'INSERT INTO versions (product_id, version, notes, filename, stored_as, size, sha256, created_at, platform, founders_only, scan) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      product.id, version, str(req.query.notes, 4000), filename, file.storedAs, file.size, file.sha256, now(), platform, foundersOnly ? 1 : 0,
      JSON.stringify({ key: `${file.storedAs}:${file.size}`, ...scan }));
    res.status(201).json(versionView(get('SELECT * FROM versions WHERE id = ?', lastInsertRowid)));
  }));

  /** La version, si son plugin est du ressort de ce compte. */
  function ownVersion(req) {
    const version = get('SELECT * FROM versions WHERE id = ?', int(req.params.id, 0));
    if (!version || (req.creator && findProduct(version.product_id).creator !== req.creator)) throw new HttpError(404, 'Version introuvable.');
    return version;
  }

  // notes, et foundersOnly (fondateurs seulement) : false rend publique une version réservée, qui part alors chez tous.
  admin.patch('/versions/:id', (req, res) => {
    const version = ownVersion(req);
    if (req.body.notes !== undefined) run('UPDATE versions SET notes = ? WHERE id = ?', str(req.body.notes, 4000), version.id);
    if (req.body.foundersOnly !== undefined) {
      if (req.user.role !== 'founder') throw new HttpError(403, 'Seul un fondateur change la visibilité d\'une version.');
      run('UPDATE versions SET founders_only = ? WHERE id = ?', req.body.foundersOnly ? 1 : 0, version.id);
    }
    res.json({ ok: true });
  });

  admin.delete('/versions/:id', (req, res) => {
    const version = ownVersion(req);
    run('DELETE FROM versions WHERE id = ?', version.id);
    fs.rmSync(path.join(config.filesDir, version.stored_as), { force: true });
    res.json({ ok: true });
  });

  // Licences
  admin.get('/licenses', (req, res) => {
    const q = `%${str(req.query.q, 80)}%`;
    const rows = all(
      `SELECT l.*, p.name AS product_name, u.email,
         (SELECT COUNT(*) FROM activations a WHERE a.user_id = l.user_id AND a.product_id = l.product_id) AS activations
       FROM licenses l JOIN products p ON p.id = l.product_id LEFT JOIN users u ON u.id = l.user_id
       WHERE (? IS NULL OR p.creator = ?)
         AND (l.key LIKE ? OR u.email LIKE ? OR l.reserved_email LIKE ? OR l.note LIKE ? OR p.name LIKE ? OR l.bundle LIKE ?)
       ORDER BY l.created_at DESC, l.id DESC LIMIT 500`, req.creator, req.creator, q, q, q, q, q, q);
    res.json(rows.map(licenseView));
  });

  const LICENSE_TYPES = ['perpetual', 'timed', 'nfr'];
  function expiry(value) {
    if (value === null || value === undefined || value === '') return null;
    const time = int(value);
    if (time === null || time < 0) throw new HttpError(400, "Date d'expiration invalide.");
    return time;
  }
  function activationLimit(value) {
    const limit = int(value, config.defaultMaxActivations);
    if (limit < 1 || limit > 50) throw new HttpError(400, 'Nombre de machines : entre 1 et 50.');
    return limit;
  }
  /** Rattache à un compte existant, sinon réserve la clé pour cette adresse. */
  function owner(email) {
    if (!email) return { userId: null, reservedEmail: null };
    if (!validEmail(email)) throw new HttpError(400, 'Adresse e-mail invalide.');
    const user = get('SELECT id FROM users WHERE email = ?', email);
    return user ? { userId: user.id, reservedEmail: null } : { userId: null, reservedEmail: email };
  }

  admin.post('/licenses', (req, res) => {
    // "all" : ALL LICENCE, une seule clé qui donne une licence pour chaque plugin existant à cet instant
    // (pour un partenaire : chacun de ses plugins).
    const everything = req.body.productId === 'all';
    const products = everything
      ? all('SELECT * FROM products WHERE (? IS NULL OR creator = ?) AND founders_only = 0 AND beta_only = 0 AND onirique_only = 0 ORDER BY created_at', req.creator, req.creator)
      : [ownProduct(req, req.body.productId)];
    if (!products.length) throw new HttpError(400, 'Aucun plugin à mettre dans la licence.');
    const type = LICENSE_TYPES.includes(req.body.type) ? req.body.type : 'perpetual';
    const count = int(req.body.count, 1);
    if (count < 1 || count > 200) throw new HttpError(400, 'Entre 1 et 200 licences à la fois.');
    const expiresAt = expiry(req.body.expiresAt);
    if (type === 'timed' && !expiresAt) throw new HttpError(400, "Une licence à durée limitée demande une date d'expiration.");
    const target = owner(str(req.body.email, 254).toLowerCase());
    if (target.userId && count > 1) throw new HttpError(400, 'Une seule licence par compte et par génération.');

    const maxActivations = activationLimit(req.body.maxActivations);
    const note = str(req.body.note, 200);
    const created = transaction(() => Array.from({ length: count }, () => {
      const bundle = everything ? generateKey() : null;
      const made = products.map((product) => ({
        ...createLicense({ productId: product.id, ...target, type, expiresAt, maxActivations, source: 'admin', note, bundle }),
        product_name: product.name,
      }));
      // Pour un pack, c'est sa clé qui est rendue : elle seule est à transmettre.
      return everything ? { ...made[0], id: null, key: bundle, product_id: null, product_name: `ALL LICENCE · ${products.length} plugins` } : made[0];
    }));
    res.status(201).json(created.map(licenseView));
  });

  admin.patch('/licenses/:id', (req, res) => {
    const license = ownLicense(req, req.params.id);
    const b = req.body;
    const next = {
      status: b.status !== undefined ? b.status : license.status,
      type: b.type !== undefined ? b.type : license.type,
      expiresAt: b.expiresAt !== undefined ? expiry(b.expiresAt) : license.expires_at,
      maxActivations: b.maxActivations !== undefined ? activationLimit(b.maxActivations) : license.max_activations,
      note: b.note !== undefined ? str(b.note, 200) : license.note,
      userId: license.user_id,
      reservedEmail: license.reserved_email,
    };
    if (!['active', 'revoked'].includes(next.status)) throw new HttpError(400, 'Statut invalide.');
    if (!LICENSE_TYPES.includes(next.type)) throw new HttpError(400, 'Type invalide.');
    if (b.email !== undefined) Object.assign(next, owner(str(b.email, 254).toLowerCase()));

    transaction(() => {
      run(`UPDATE licenses SET status = ?, type = ?, expires_at = ?, max_activations = ?, note = ?, user_id = ?, reserved_email = ? WHERE id = ?`,
        next.status, next.type, next.expiresAt, next.maxActivations, next.note, next.userId, next.reservedEmail, license.id);
      // Une licence retirée à un compte emporte ses activations si plus rien ne les justifie.
      for (const userId of new Set([license.user_id, next.userId])) {
        if (userId && !entitlement(userId, license.product_id)) {
          run('DELETE FROM activations WHERE user_id = ? AND product_id = ?', userId, license.product_id);
        }
      }
    });
    res.json({ ok: true });
  });

  admin.post('/licenses/:id/reset', (req, res) => {
    const license = ownLicense(req, req.params.id);
    if (license.user_id) run('DELETE FROM activations WHERE user_id = ? AND product_id = ?', license.user_id, license.product_id);
    res.json({ ok: true });
  });

  admin.delete('/licenses/:id', (req, res) => {
    const license = ownLicense(req, req.params.id);
    if (license.user_id) throw new HttpError(409, 'Licence déjà rattachée à un compte : révoquez-la plutôt.');
    run('DELETE FROM licenses WHERE id = ?', license.id);
    res.json({ ok: true });
  });

  // Utilisateurs et formules
  // Triés (?sort=), par pages (?limit=&offset=) : le panel en montre quelques-uns et charge la suite à la demande.
  const USER_SORTS = {
    recent: 'u.created_at DESC', oldest: 'u.created_at ASC', spent: 'spent DESC, u.created_at DESC', licenses: 'licenses DESC, u.created_at DESC',
    name: "LOWER(COALESCE(NULLIF(u.name, ''), u.email)) ASC",
    role: `CASE u.role ${ROLES.map((r, i) => `WHEN '${r}' THEN ${i}`).join(' ')} ELSE -1 END DESC, u.created_at DESC`, // fondateurs d'abord
  };
  admin.get('/users', (req, res) => {
    const q = `%${str(req.query.q, 80)}%`;
    const order = USER_SORTS[req.query.sort] || USER_SORTS.recent;
    const limit = Math.min(Math.max(int(req.query.limit, 500) || 500, 1), 500), offset = Math.max(int(req.query.offset, 0) || 0, 0);
    res.json(all(
      `SELECT u.id, u.email, u.name, u.role, u.spotify, u.created_at AS createdAt, u.email_verified AS emailVerified, u.totp_secret IS NOT NULL AS twoFactor,
         CASE WHEN u.avatar IS NULL THEN NULL ELSE '/api/media/' || u.avatar END AS avatar,
         (SELECT COUNT(*) FROM licenses l WHERE l.user_id = u.id AND l.status = 'active') AS licenses,
         (SELECT COALESCE(SUM(o.amount_cents), 0) FROM orders o WHERE o.user_id = u.id AND o.provider != 'demo') AS spent,
         (SELECT COUNT(*) FROM licenses l WHERE l.user_id = u.id AND l.source = 'trial') AS trials,
         EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = u.id AND s.status = 'active' AND s.current_period_end > ?) AS subscribed,
         (SELECT ? || '/' || p.handle FROM link_pages p WHERE p.user_id = u.id) AS linkPage,
         (SELECT ts.current_period_end FROM tool_subscriptions ts WHERE ts.user_id = u.id AND ts.status = 'active' AND ts.current_period_end > ?) AS toolsUntil
       FROM users u WHERE u.email LIKE ? OR u.name LIKE ? ORDER BY ${order} LIMIT ? OFFSET ?`, now(), config.linksUrl, now(), q, q, limit, offset));
  });

  // Offre 7 jours d'outils (ONIRIQUE CLOUD, CUT, page de liens…) : un abonnement aux outils sans Stripe, qui s'arrête seul.
  admin.post('/users/:id/tools-week', (req, res) => {
    const user = get('SELECT * FROM users WHERE id = ?', int(req.params.id, 0));
    if (!user) throw new HttpError(404, 'Compte introuvable.');
    const paid = get(`SELECT 1 FROM tool_subscriptions WHERE user_id = ? AND status = 'active' AND stripe_subscription IS NOT NULL AND current_period_end > ?`, user.id, now());
    if (paid) throw new HttpError(409, 'Ce compte a déjà un abonnement payé aux outils.');
    const until = now() + 7 * 86400_000;
    setToolsSubscription(user.id, { interval: 'month', status: 'active', periodEnd: until, cancelAtPeriodEnd: 1 });
    res.json({ ok: true, until });
  });

  admin.patch('/users/:id', (req, res) => {
    const user = get('SELECT * FROM users WHERE id = ?', int(req.params.id, 0));
    if (!user) throw new HttpError(404, 'Compte introuvable.');
    // Seul un fondateur touche à un compte admin ou fondateur : son rôle comme son mot de passe.
    const founder = req.user.role === 'founder';
    if (req.body.role !== undefined && req.body.role !== user.role) {
      if (!ROLES.includes(req.body.role)) throw new HttpError(400, 'Rôle invalide.');
      if (user.id === req.user.id) throw new HttpError(400, 'Vous ne pouvez pas changer votre propre rôle.');
      if (!founder && (isStaff(user) || isStaff({ role: req.body.role }))) {
        throw new HttpError(403, 'Seul un fondateur peut donner ou retirer le rôle admin.');
      }
      run('UPDATE users SET role = ? WHERE id = ?', req.body.role, user.id);
    }
    // Les chiffres Spotify sur sa page : chaque lecture est facturée, donc seul un fondateur les ouvre.
    if (typeof req.body.spotify === 'boolean') {
      if (!founder) throw new HttpError(403, 'Seul un fondateur ouvre les chiffres Spotify à un compte.');
      run('UPDATE users SET spotify = ? WHERE id = ?', req.body.spotify ? 1 : 0, user.id);
    }
    // Valider une adresse à la main, pour un compte dont le lien n'arrive pas.
    if (req.body.emailVerified === true && !user.email_verified) {
      transaction(() => {
        run('UPDATE users SET email_verified = 1 WHERE id = ?', user.id);
        run('DELETE FROM email_verifications WHERE user_id = ?', user.id);
        claimReserved(user);
      });
    }
    // A2F retirée par le support, pour qui a perdu son téléphone et ses codes de secours.
    if (req.body.twoFactor === false) {
      if (!founder && isStaff(user) && user.id !== req.user.id) throw new HttpError(403, "Seul un fondateur peut retirer l'A2F d'un administrateur.");
      run('UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_step = NULL, totp_recovery = NULL WHERE id = ?', user.id);
    }
    if (req.body.password !== undefined) {
      if (!founder && isStaff(user) && user.id !== req.user.id) {
        throw new HttpError(403, "Seul un fondateur peut changer le mot de passe d'un administrateur.");
      }
      const password = String(req.body.password);
      if (password.length < 8 || password.length > 200) throw new HttpError(400, 'Mot de passe : 8 caractères minimum.');
      run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(password), user.id);
      run('DELETE FROM sessions WHERE user_id = ?', user.id);
      dropMcp(user.id);
    }
    res.json({ ok: true });
  });

  // Rend ses essais gratuits à un compte : les licences d'essai sont retirées, expirées ou non, et avec elles
  // les activations que plus rien ne justifie. Le compte peut alors relancer un essai de chaque plugin.
  admin.post('/users/:id/reset-trials', (req, res) => {
    const user = get('SELECT * FROM users WHERE id = ?', int(req.params.id, 0));
    if (!user) throw new HttpError(404, 'Compte introuvable.');
    const removed = transaction(() => {
      const trials = all(`SELECT id, product_id FROM licenses WHERE user_id = ? AND source = 'trial'`, user.id);
      run(`DELETE FROM licenses WHERE user_id = ? AND source = 'trial'`, user.id);
      run('DELETE FROM trial_claims WHERE user_id = ?', user.id); // et ses traces : machine et connexion
      for (const productId of new Set(trials.map((t) => t.product_id))) {
        if (!entitlement(user.id, productId)) run('DELETE FROM activations WHERE user_id = ? AND product_id = ?', user.id, productId);
      }
      return trials.length;
    });
    res.json({ ok: true, removed });
  });

  // Codes promo. Un partenaire ne voit et ne crée que des codes limités à ses propres plugins.
  // Les codes offerts aux parrains (kind "reward") se listent à part : ?kind=reward.
  function ownPromo(req) {
    const promo = get('SELECT * FROM promo_codes WHERE id = ?', int(req.params.id, 0));
    if (!promo || (req.creator && promo.creator !== req.creator)) throw new HttpError(404, 'Code introuvable.');
    return promo;
  }
  admin.get('/promos', (req, res) => {
    const kind = req.query.kind === 'reward' ? 'reward' : 'admin';
    res.json(all(`SELECT * FROM promo_codes WHERE kind = ? AND (? IS NULL OR creator = ?) ORDER BY created_at DESC LIMIT 500`,
      kind, req.creator, req.creator).map(promoView));
  });
  admin.post('/promos', (req, res) => {
    const f = promoFields(req.body, {}, req.creator);
    if (f.creator && !CREATORS.includes(f.creator)) throw new HttpError(400, 'Créateur invalide.');
    if (get('SELECT id FROM promo_codes WHERE code = ?', f.code)) throw new HttpError(409, `Le code ${f.code} existe déjà.`);
    const { lastInsertRowid } = run(`INSERT INTO promo_codes (code, percent, amount_cents, product_ids, creator, max_uses, expires_at, active, kind, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'admin', ?, ?)`, f.code, f.percent, f.amount, f.productIds, f.creator, f.maxUses, f.expiresAt, f.active, f.note, now());
    res.status(201).json(promoView(get('SELECT * FROM promo_codes WHERE id = ?', lastInsertRowid)));
  });
  admin.patch('/promos/:id', (req, res) => {
    const promo = ownPromo(req);
    const f = promoFields(req.body, promo, req.creator);
    if (f.creator && !CREATORS.includes(f.creator)) throw new HttpError(400, 'Créateur invalide.');
    if (f.code !== promo.code && get('SELECT id FROM promo_codes WHERE code = ?', f.code)) throw new HttpError(409, `Le code ${f.code} existe déjà.`);
    run(`UPDATE promo_codes SET code = ?, percent = ?, amount_cents = ?, product_ids = ?, creator = ?, max_uses = ?, expires_at = ?, active = ?, note = ? WHERE id = ?`,
      f.code, f.percent, f.amount, f.productIds, f.creator, f.maxUses, f.expiresAt, f.active, f.note, promo.id);
    res.json(promoView(get('SELECT * FROM promo_codes WHERE id = ?', promo.id)));
  });
  admin.delete('/promos/:id', (req, res) => {
    run('DELETE FROM promo_codes WHERE id = ?', ownPromo(req).id);
    res.json({ ok: true });
  });

  // Charte graphique (logos, couleurs, polices, modèles pour les réseaux) : un .zip déposé dans le dossier des données
  // (tools/brand-kit, deploy/upload-brand-kit.sh), téléchargeable par les fondateurs seulement.
  const brandKit = path.join(config.dataDir, 'brand', 'ONIRIQUE-charte-graphique.zip');
  admin.get('/brand-kit', (req, res, next) => {
    if (req.user.role !== 'founder') return next(new HttpError(403, 'Réservé aux fondateurs.'));
    if (!fs.existsSync(brandKit)) return next(new HttpError(404, "La charte graphique n'a pas encore été déposée sur le serveur."));
    res.download(brandKit, 'ONIRIQUE-charte-graphique.zip');
  });
  admin.get('/brand-kit/info', (req, res) => {
    if (req.user.role !== 'founder') throw new HttpError(403, 'Réservé aux fondateurs.');
    const stat = fs.existsSync(brandKit) ? fs.statSync(brandKit) : null;
    res.json({ available: !!stat, size: stat?.size ?? 0, updatedAt: stat?.mtimeMs ?? null });
  });

  // Les potards ONIRIQUE (onglet KNOB du panel) : la page n'est pas dans le site public, seul un fondateur la reçoit.
  admin.get('/knobs', (req, res, next) => {
    if (req.user.role !== 'founder') return next(new HttpError(403, 'Réservé aux fondateurs.'));
    res.set('Cache-Control', 'no-store');
    res.sendFile(fileURLToPath(new URL('potards.html', import.meta.url)));
  });

  // La charte de la nouvelle interface (onglet DA du panel), d'après VOCALBOX : réservée aux fondateurs, comme les potards.
  admin.get('/da', (req, res, next) => {
    if (req.user.role !== 'founder') return next(new HttpError(403, 'Réservé aux fondateurs.'));
    res.set('Cache-Control', 'no-store');
    res.sendFile(fileURLToPath(new URL('da-vocalbox.html', import.meta.url)));
  });

  // Les droits des rôles (« Droits des rôles » dans le panel) : quels rôles ont ONIRIQUE CLOUD, la page de liens, etc.
  admin.get('/rights', (req, res) => {
    if (req.user.role !== 'founder') throw new HttpError(403, 'Réservé aux fondateurs.');
    res.json({ roles: EDITABLE_ROLES, rights: Object.entries(RIGHTS).map(([id, r]) => ({ id, label: r.label, roles: rolesWith(id).filter((x) => EDITABLE_ROLES.includes(x)) })) });
  });
  admin.put('/rights', (req, res) => {
    if (req.user.role !== 'founder') throw new HttpError(403, 'Réservé aux fondateurs.');
    const next = {};
    for (const id of Object.keys(RIGHTS)) {
      const roles = req.body[id];
      next[id] = Array.isArray(roles) ? [...new Set(roles.filter((r) => EDITABLE_ROLES.includes(r)))] : rolesWith(id).filter((x) => EDITABLE_ROLES.includes(x));
    }
    setSetting('role_rights', next);
    res.json({ ok: true });
  });

  // La boîte mail d'ONIRIQUE (IONOS), pour les fondateurs : dossiers, messages, pièces jointes, réponses.
  const uidOf = (value) => { const uid = int(value, 0); if (uid < 1) throw new HttpError(400, 'Message invalide.'); return uid; };
  // Les mêmes demandes, sur la boîte d'ONIRIQUE (onglet Mail des fondateurs) ou sur celle qu'un membre a reliée à son
  // compte (page boite-mail) : chacun ne voit que la sienne.
  function mailRoutes(router, boxOf, info) {
    router.get('/', wrap(async (req, res) => res.json(await info(req))));
    router.get('/messages', wrap(async (req, res) => res.json(await boxOf(req).messages(str(req.query.folder, 200) || 'INBOX', Math.max(1, int(req.query.page, 1))))));
    router.get('/message', wrap(async (req, res) => res.json(await boxOf(req).message(str(req.query.folder, 200) || 'INBOX', uidOf(req.query.uid)))));
    router.get('/attachment', wrap(async (req, res) => {
      const file = await boxOf(req).attachment(str(req.query.folder, 200) || 'INBOX', uidOf(req.query.uid), int(req.query.index, 0));
      res.set('X-Content-Type-Options', 'nosniff');
      res.attachment(file.filename).type('application/octet-stream').send(file.content);
    }));
    router.post('/seen', wrap(async (req, res) => res.json(await boxOf(req).setSeen(str(req.body.folder, 200) || 'INBOX', uidOf(req.body.uid), req.body.seen !== false))));
    router.post('/trash', wrap(async (req, res) => res.json(await boxOf(req).trash(str(req.body.folder, 200) || 'INBOX', uidOf(req.body.uid)))));
    router.post('/send', wrap(async (req, res) => res.json(await boxOf(req).send(req.user, req.body))));
  }
  const shared = express.Router();
  shared.use((req, _res, next) => next(req.user.role === 'founder' ? undefined : new HttpError(403, 'Réservé aux fondateurs.')));
  shared.post('/send', (_req, _res, next) => next(mailEnabled ? undefined : new HttpError(503, "Aucun serveur de messagerie n'est relié au serveur.")));
  mailRoutes(shared, () => mailbox, async () => (mailbox.mailboxEnabled
    ? { enabled: true, address: config.imapUser, folders: await mailbox.folders() }
    : { enabled: false, address: config.imapUser || config.mailFrom }));
  admin.use('/mailbox', shared);

  // Sa boîte à soi : membres ONIRIQUE, beta-testeurs, admins et fondateurs. Le mot de passe est tapé par le membre, vérifié auprès
  // d'IONOS, gardé chiffré, et ne ressort jamais.
  const own = express.Router();
  own.use((req, _res, next) => next(['vip', 'beta', 'betaf', 'admin', 'founder'].includes(req.user.role) ? undefined : new HttpError(403, "Réservé à l'équipe ONIRIQUE.")));
  const ownRow = (req) => get('SELECT * FROM user_mailboxes WHERE user_id = ?', req.user.id);
  own.put('/account', wrap(async (req, res) => {
    rateLimit(`mailbox-login:${req.user.id}`, 10, 15 * 60_000);
    const address = str(req.body.address, 200).toLowerCase(), password = String(req.body.password || '');
    if (!validEmail(address) || !password || password.length > 200) throw new HttpError(400, 'Indiquez l\'adresse de la boîte et son mot de passe.');
    await mailbox.checkLogin(address, password);
    mailbox.forgetPersonal(req.user.id);
    run(`INSERT INTO user_mailboxes (user_id, address, password, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET address = excluded.address, password = excluded.password, created_at = excluded.created_at`,
      req.user.id, address, seal(password), now());
    res.json({ ok: true, address });
  }));
  own.delete('/account', (req, res) => {
    mailbox.forgetPersonal(req.user.id);
    run('DELETE FROM user_mailboxes WHERE user_id = ?', req.user.id);
    res.json({ ok: true });
  });
  mailRoutes(own, (req) => {
    const row = ownRow(req);
    if (!row) throw new HttpError(409, 'Reliez d\'abord votre boîte mail.');
    return mailbox.personal(req.user.id, row.address, unseal(row.password));
  }, async (req) => {
    const row = ownRow(req);
    if (!row) return { enabled: false, connected: false };
    return { enabled: true, connected: true, address: row.address, folders: await mailbox.personal(req.user.id, row.address, unseal(row.password)).folders() };
  });
  app.use('/api/mailbox', requireUser, own);

  // Nos réseaux : une adresse https par réseau, vide pour ne pas l'afficher (l'équipe seulement).
  admin.get('/site', (_req, res) => res.json({ socials: SOCIALS.map(([id, label]) => ({ id, label, url: setting('socials', {})[id] || '' })) }));
  admin.put('/site/socials', (req, res) => {
    const next = {};
    for (const [id, label] of SOCIALS) {
      const url = str(req.body?.[id], 300);
      if (url && !/^https:\/\/[^\s"'<>]+$/.test(url)) throw new HttpError(400, `Adresse ${label} invalide : elle doit commencer par https://.`);
      if (url) next[id] = url;
    }
    setSetting('socials', next);
    res.json({ socials: SOCIALS.map(([id, label]) => ({ id, label, url: next[id] || '' })) });
  });

  // Parrainage : ses réglages et ses chiffres (l'équipe seulement).
  admin.get('/referral', (_req, res) => res.json(referralStats()));
  admin.put('/referral', (req, res) => res.json({ ...referralStats(), settings: saveReferralSettings(req.body) }));

  admin.get('/plans', (_req, res) => res.json(all('SELECT * FROM plans ORDER BY price_cents').map(planView)));

  // Abonnement à la carte : le prix du premier plugin et de chaque plugin ajouté, par mois.
  admin.get('/pick', (_req, res) => res.json(pickPrices()));
  admin.patch('/pick', (req, res) => {
    const baseCents = int(req.body.baseCents), extraCents = int(req.body.extraCents);
    if (baseCents === null || extraCents === null || baseCents < 0 || extraCents < 0 || baseCents > 1_000_00 || extraCents > 1_000_00) {
      throw new HttpError(400, 'Prix invalide.');
    }
    transaction(() => {
      setSetting('pickBaseCents', baseCents);
      setSetting('pickExtraCents', extraCents);
      // La formule à la carte porte le prix du premier plugin.
      run(`UPDATE plans SET price_cents = ? WHERE kind = 'pick'`, baseCents);
    });
    res.json(pickPrices());
  });

  mountControl(admin);
  mountNewsletter(app, admin);
  app.use('/api/admin', admin);

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Introuvable.')));

  app.use((error, _req, res, _next) => {
    const status = error.status || (error.type === 'entity.parse.failed' ? 400 : 500);
    if (status >= 500 && !error.status) console.error(error);
    if (res.headersSent) return res.destroy();
    res.status(status).json({ error: status >= 500 && !error.status ? 'Erreur interne du serveur.' : error.message, ...(error.status && error.data) });
  });

  indexParMembre();
  return app;
}
