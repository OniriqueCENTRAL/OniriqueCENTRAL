// Pages des invités (onirique.store/invite/<nom>) : leur contenu, déposé par SFTP sur le VPS, est servi par nginx sous
// /invite-contenu/ à la seule condition d'un cookie d'accès. Ce cookie n'est donné qu'aux membres ONIRIQUE (vip, beta),
// admins et fondateurs ; nginx le fait vérifier par /api/invites/verifier (auth_request).
import crypto from 'node:crypto';
import { HttpError } from './auth.js';

export const INVITE_ROLES = ['vip', 'beta', 'betaf', 'admin', 'founder'];
const COOKIE = 'onirique_invite';
const DUREE = 12 * 3600; // secondes
// Clé tirée au démarrage : un redémarrage du serveur oblige seulement à rouvrir la page.
const cle = crypto.randomBytes(32);
const signe = (expire) => crypto.createHmac('sha256', cle).update(String(expire)).digest('base64url');

export function jetonValide(valeur, maintenant = Math.floor(Date.now() / 1000)) {
  const [expire, sig] = String(valeur || '').split('.');
  if (!expire || !sig || Number(expire) < maintenant) return false;
  const attendu = Buffer.from(signe(expire));
  const recu = Buffer.from(sig);
  return recu.length === attendu.length && crypto.timingSafeEqual(recu, attendu);
}

const lireCookie = (req) => (String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`)) || [])[1];

export function mountInvites(app, { requireUser }) {
  app.post('/api/invites/acces', requireUser, (req, res, next) => {
    if (!INVITE_ROLES.includes(req.user.role)) return next(new HttpError(403, 'Page réservée aux membres ONIRIQUE, aux bêta-testeurs et aux admins.'));
    const expire = Math.floor(Date.now() / 1000) + DUREE;
    // SameSite=None : le contenu tourne dans un cadre isolé (origine opaque), dont les requêtes comptent comme tierces.
    res.setHeader('Set-Cookie', `${COOKIE}=${expire}.${signe(expire)}; Path=/invite-contenu/; Max-Age=${DUREE}; HttpOnly; Secure; SameSite=None`);
    res.json({ ok: true });
  });
  app.get('/api/invites/verifier', (req, res) => res.sendStatus(jetonValide(lireCookie(req)) ? 204 : 403));
}
