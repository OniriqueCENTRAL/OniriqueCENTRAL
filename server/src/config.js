import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const env = process.env;
const paymentsMode = (env.PAYMENTS_MODE || 'off').toLowerCase();
if (!['demo', 'stripe', 'lemon', 'off'].includes(paymentsMode)) {
  throw new Error(`PAYMENTS_MODE invalide : ${paymentsMode}`);
}

if (paymentsMode === 'lemon' && !(env.LEMON_API_KEY && env.LEMON_STORE_ID && env.LEMON_WEBHOOK_SECRET && env.LEMON_VARIANT_ONCE && env.LEMON_VARIANT_MONTH)) {
  throw new Error('PAYMENTS_MODE=lemon demande LEMON_API_KEY, LEMON_STORE_ID, LEMON_WEBHOOK_SECRET, LEMON_VARIANT_ONCE et LEMON_VARIANT_MONTH.');
}

const dataDir = path.resolve(root, env.DATA_DIR || './data');

export const config = {
  root,
  port: Number(env.PORT || 4850),
  publicUrl: (env.PUBLIC_URL || `http://localhost:${env.PORT || 4850}`).replace(/\/+$/, ''),
  dataDir,
  // Les pages du site (servies par nginx) : le serveur en reprend quelques-unes, comme la fiche d'un plugin.
  siteDir: env.SITE_DIR || (fs.existsSync('/var/www/site') ? '/var/www/site' : path.resolve(root, '../site')),
  filesDir: path.join(dataDir, 'files'),
  mediaDir: path.join(dataDir, 'media'),
  keysDir: path.join(dataDir, 'keys'),
  // Les vidéos qui attendent leur heure de publication sur YouTube.
  videosDir: path.join(dataDir, 'videos'),
  // Connexion des chaînes YouTube (page compte) : l'identifiant OAuth du projet Google, réglé par onirique-youtube.
  googleClientId: env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: env.GOOGLE_CLIENT_SECRET || '',
  // « Se connecter avec Pinterest » (images des vidéos de prods) : l'application créée sur developers.pinterest.com.
  pinterestAppId: env.PINTEREST_APP_ID || '',
  pinterestAppSecret: env.PINTEREST_APP_SECRET || '',
  // Réponses automatiques aux commentaires Instagram (page compte, social.js) : l'application Meta, réglée par onirique-social.
  instagramAppId: env.INSTAGRAM_APP_ID || '',
  instagramAppSecret: env.INSTAGRAM_APP_SECRET || '',
  instagramVerifyToken: env.INSTAGRAM_VERIFY_TOKEN || '',
  adminEmail: env.ADMIN_EMAIL || '',
  // Les fondateurs : ces adresses, une fois validées, portent toujours le rôle le plus élevé.
  founderEmails: (env.FOUNDER_EMAILS ?? 'contacteuhz@gmail.com,nueveprocontact@gmail.com').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
  adminPassword: env.ADMIN_PASSWORD || '',
  paymentsMode,
  stripeSecretKey: env.STRIPE_SECRET_KEY || '',
  // Stripe Connect, pour « Se connecter avec Stripe » des beatmakers : l'identifiant de la plateforme (ca_…), sa clé
  // secrète et le secret du webhook des comptes connectés. À part de la vente des plugins (deploy/onirique-stripe-connect).
  stripeConnectClientId: env.STRIPE_CONNECT_CLIENT_ID || '',
  stripeConnectSecretKey: env.STRIPE_CONNECT_SECRET_KEY || '',
  stripeConnectWebhookSecret: env.STRIPE_CONNECT_WEBHOOK_SECRET || '',
  stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET || '',
  // Managed Payments : Stripe est le vendeur officiel (il facture, gère la TVA et les litiges). STRIPE_MANAGED=0
  // revient à l'encaissement classique, où le vendeur est l'éditeur.
  stripeManaged: env.STRIPE_MANAGED !== '0',
  // Lemon Squeezy : la boutique, et une « variante » par façon de payer. Le nom et le prix de chaque vente sont
  // fixés par ce serveur au moment de la commande : il n'y a pas un produit à créer là-bas par plugin.
  lemonApiKey: env.LEMON_API_KEY || '',
  lemonStoreId: env.LEMON_STORE_ID || '',
  lemonWebhookSecret: env.LEMON_WEBHOOK_SECRET || '',
  lemonVariants: { once: env.LEMON_VARIANT_ONCE || '', month: env.LEMON_VARIANT_MONTH || '', year: env.LEMON_VARIANT_YEAR || '' },
  // Adresse du site où se trouve la page compte (lien de réinitialisation du mot de passe).
  siteUrl: (env.SITE_URL || env.PUBLIC_URL || `http://localhost:${env.PORT || 4850}`).replace(/\/+$/, ''),
  // Adresse des pages de liens, suivie du pseudo : un domaine à elles (LINKS_URL=https://onirique.online), sinon <site>/l.
  linksUrl: (env.LINKS_URL || `${(env.SITE_URL || env.PUBLIC_URL || `http://localhost:${env.PORT || 4850}`).replace(/\/+$/, '')}/l`).replace(/\/+$/, ''),
  smtpHost: env.SMTP_HOST || '',
  smtpPort: Number(env.SMTP_PORT || 587),
  smtpUser: env.SMTP_USER || '',
  smtpPassword: env.SMTP_PASSWORD || '',
  mailFrom: env.MAIL_FROM || env.SMTP_USER || '',
  // Boîte qui reçoit les demandes de support (par défaut, celle qui envoie).
  // La boîte de l'adresse d'ONIRIQUE, lue par IMAP pour le panel des fondateurs. Par défaut, le même compte que l'envoi
  // (SMTP_USER, SMTP_PASSWORD), sur le serveur IMAP du même hébergeur (smtp.ionos.fr → imap.ionos.fr).
  imapHost: env.IMAP_HOST || (/(^|\.)smtp\./.test(env.SMTP_HOST || '') ? env.SMTP_HOST.replace(/(^|\.)smtp\./, '$1imap.') : ''),
  imapPort: Number(env.IMAP_PORT || 993),
  imapUser: env.IMAP_USER || env.SMTP_USER || '',
  imapPassword: env.IMAP_PASSWORD || env.SMTP_PASSWORD || '',
  supportEmail: env.SUPPORT_EMAIL || env.MAIL_FROM || env.SMTP_USER || '',
  // D'où vient le score de popularité Spotify de la page « Popularité » du site (voir popularity.js).
  popularitySource: env.POPULARITY_SOURCE || 'https://groover.co/core/distantapi/spotify/popularity/',
  // Le scan des prods volées (beatscan.js) : un projet ACRCloud de reconnaissance musicale, réglé par onirique-acrcloud.
  acrHost: (env.ACRCLOUD_HOST || '').replace(/^https?:\/\//, '').replace(/\/+$/, ''),
  acrKey: env.ACRCLOUD_KEY || '',
  acrSecret: env.ACRCLOUD_SECRET || '',
  // Recherche de titres et extraits de 30 s (outil « Comparer à une référence ») : l'API publique de Deezer.
  deezerApi: (env.DEEZER_API || 'https://api.deezer.com').replace(/\/+$/, ''),
  // Liens « Musique » des pages de liens (src/music.js) : recherche iTunes et pages publiques de Spotify.
  itunesApi: (env.ITUNES_API || 'https://itunes.apple.com').replace(/\/+$/, ''),
  spotifyWeb: (env.SPOTIFY_WEB || 'https://open.spotify.com').replace(/\/+$/, ''),
  // Comptes Spotify et Apple Music dans ONIRIQUE CLOUD (platforms.js), réglés par onirique-musique : l'application
  // déclarée sur developer.spotify.com (son Client ID, sans secret : connexion PKCE) et la clé MusicKit d'Apple
  // (identifiant d'équipe, identifiant de clé, et la clé elle-même dans keys/apple-music.p8).
  spotifyClientId: env.SPOTIFY_CLIENT_ID || '',
  // KLIPY (la recherche de GIF qui a remplacé Tenor chez Discord) : clé gratuite sur partner.klipy.com. Sans elle, pas
  // de bouton « Chercher un GIF » sur la page de profil.
  klipyKey: env.KLIPY_API_KEY || '',
  klipyApi: (env.KLIPY_API || 'https://api.klipy.com').replace(/\/+$/, ''),
  // CaptAPI : les chiffres Spotify d'un artiste sur sa page de profil et la carte (spotifystats.js). Clé sur captapi.com.
  captapiKey: env.CAPTAPI_KEY || '',
  captapiApi: (env.CAPTAPI_API || 'https://api.captapi.com').replace(/\/+$/, ''),
  spotifyAccounts: (env.SPOTIFY_ACCOUNTS || 'https://accounts.spotify.com').replace(/\/+$/, ''),
  spotifyApi: (env.SPOTIFY_API || 'https://api.spotify.com').replace(/\/+$/, ''),
  // ROCKY, le chatbot du site (rocky.js) : la clé de l'API Claude (console.anthropic.com) et le modèle.
  anthropicApiKey: env.ANTHROPIC_API_KEY || '',
  anthropicApi: (env.ANTHROPIC_API || 'https://api.anthropic.com').replace(/\/+$/, ''),
  rockyModel: env.ROCKY_MODEL || 'claude-haiku-5-5',
  // Ou Gemini, l'offre gratuite de Google (clé sur aistudio.google.com, réglée par onirique-rocky) : utilisé en priorité.
  geminiApiKey: env.GEMINI_API_KEY || '',
  // Les concerts de rap sur la carte des membres (concerts.js) : clé de l'API Discovery de Ticketmaster.
  ticketmasterKey: env.TICKETMASTER_API_KEY || '',
  // Les communes de France pour la carte des membres (cities.js) : l'API officielle, gratuite et sans clé.
  ticketmasterApi: (env.TICKETMASTER_API || 'https://app.ticketmaster.com').replace(/\/+$/, ''),
  // Le radar des films du Cockpit (cockpitauto.js) : clé de l'API de TMDB (gratuite), posée par onirique-tmdb. Sans elle,
  // le radar reste à remplir à la main.
  tmdbToken: env.TMDB_TOKEN || '',
  // Envoi officiel sur TikTok, en brouillon (Content Posting API, Upload) : posées par onirique-tiktok. TIKTOK_AUDITED=1 une fois l'application
  // validée par TikTok.
  tiktokClientKey: env.TIKTOK_CLIENT_KEY || '',
  tiktokClientSecret: env.TIKTOK_CLIENT_SECRET || '',
  tiktokAudited: env.TIKTOK_AUDITED === '1',
  tmdbApi: (env.TMDB_API || 'https://api.themoviedb.org').replace(/\/+$/, ''),
  // Les pages publiques lues par le relevé du Cockpit (remplacées pendant les tests).
  tiktokBase: (env.TIKTOK_BASE || 'https://www.tiktok.com').replace(/\/+$/, ''),
  geminiApi: (env.GEMINI_API || 'https://generativelanguage.googleapis.com').replace(/\/+$/, ''),
  geminiModel: env.GEMINI_MODEL || 'gemini-flash-lite-latest', // rapide ; le Flash complet saturait (503, 30 s et plus)
  // Les paroles des titres Spotify (platforms.js) : LRCLIB, base de paroles ouverte, synchronisées quand elle les a.
  lrclibApi: (env.LRCLIB_API || 'https://lrclib.net/api').replace(/\/+$/, ''),
  appleTeamId: env.APPLE_TEAM_ID || '',
  appleMusicKeyId: env.APPLE_MUSIC_KEY_ID || '',
  // Les notifications de l'application iPhone (apns.js), réglées par onirique-notifs : l'identifiant de la clé
  // « Apple Push Notifications service » (la clé elle-même dans keys/apple-push.p8) et l'identifiant de l'application.
  applePushKeyId: env.APPLE_PUSH_KEY_ID || '',
  apnsTopic: env.APNS_TOPIC || 'store.onirique.app',
  apnsOrigin: (env.APNS_ORIGIN || '').replace(/\/+$/, ''), // seulement pour les essais : un faux serveur d'Apple
  // Activations simultanées par défaut, et marge laissée hors ligne aux abonnés.
  defaultMaxActivations: 2,
  subscriptionGraceDays: 3,
  trialDays: 7,
  trialsPerIp: Number(process.env.TRIALS_PER_IP || 2),
  leaseDays: Number(process.env.LEASE_DAYS || 90), // validité hors ligne d'un fichier de licence, renouvelé par ONIRIQUE CENTRAL
  extraActivationsPerMonth: Number(process.env.EXTRA_ACTIVATIONS || 3), // nouveaux ordinateurs par mois, au-delà de la limite // essais d'un même plugin depuis une même connexion, sur six mois
  // Durée de la licence écrite sur la machine d'un VIP, renouvelée à chaque lancement d'ONIRIQUE CENTRAL.
  vipLicenseDays: 30,
  // Abonnement à la carte : le premier plugin, puis chaque plugin ajouté, par mois.
  pickBaseCents: 999,
  pickExtraCents: 500,
  // Durée de validité du lien de validation de l'adresse e-mail.
  verifyHours: 48,
  sessionDays: 60,
};

for (const dir of [config.dataDir, config.filesDir, config.mediaDir, config.keysDir, config.videosDir]) {
  fs.mkdirSync(dir, { recursive: true });
}
