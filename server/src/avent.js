// Calendrier de l'Avent 2026 : du 1er au 24 décembre, chaque compte (adresse confirmée) tourne la roue de la page
// d'accueil une fois par jour (jour de Paris). Le tirage se fait ici, la page ne fait que l'animer. Les remises sont des
// codes promo personnels (kind « avent », un seul usage, plugins ONIRIQUE) que le paiement accepte comme les autres ;
// « un mois offert » est une licence de 30 jours sur un plugin ONIRIQUE que le compte n'a pas encore.
// Les admins et fondateurs relancent autant qu'ils veulent (pour essayer) : leurs tours ne sont pas comptés, et ils
// voient le compteur des joueurs.
import crypto from 'node:crypto';
import { all, get, run, now, transaction } from './db.js';
import { HttpError } from './auth.js';
import { createLicense, entitlement } from './licensing.js';

export const AVENT = { premier: '2026-12-01', dernier: '2026-12-24', joursCode: 30 };

// L'ordre est celui des cases de la roue. Les poids font 100 : ce sont les chances affichées sous la roue.
export const GAINS = [
  { id: 'p10', label: '-10 %', detail: '-10 % sur ton prochain plugin', percent: 10, poids: 30 },
  { id: 'mois', label: '1 mois offert', detail: 'Un plugin offert pendant 1 mois', poids: 12 },
  { id: 'p15', label: '-15 %', detail: '-15 % sur ton prochain plugin', percent: 15, poids: 22 },
  { id: 'p50', label: '-50 %', detail: '-50 % sur ton prochain plugin', percent: 50, poids: 5 },
  { id: 'p20', label: '-20 %', detail: '-20 % sur ton prochain plugin', percent: 20, poids: 20 },
  { id: 'offert', label: 'Plugin offert', detail: 'Un plugin ONIRIQUE offert, pour de bon', percent: 100, poids: 1 },
  { id: 'p30', label: '-30 %', detail: '-30 % sur ton prochain plugin', percent: 30, poids: 10 },
];

/** Le jour à Paris, « 2026-12-02 ». */
export const jourDeParis = (at = now()) => new Date(at).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
export const aventOuvert = (at = now()) => { const j = jourDeParis(at); return j >= AVENT.premier && j <= AVENT.dernier; };

function tirer(rand = crypto.randomInt(100)) {
  for (const g of GAINS) { if (rand < g.poids) return g; rand -= g.poids; }
  return GAINS[0];
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function nouveauCode() {
  for (;;) {
    const code = 'AVENT-' + Array.from(crypto.randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join('');
    if (!get('SELECT id FROM promo_codes WHERE code = ?', code)) return code;
  }
}

function donnerCode(userId, gain, at) {
  const code = nouveauCode();
  run(`INSERT INTO promo_codes (code, percent, creator, max_uses, expires_at, active, owner_id, kind, note, created_at)
       VALUES (?, ?, 'onirique', 1, ?, 1, ?, 'avent', ?, ?)`, code, gain.percent, at + AVENT.joursCode * 86400_000, userId,
    `Calendrier de l'Avent : ${gain.detail}`, at);
  return code;
}

/** Tourne la roue pour ce compte. Une fois par jour, sans limite pour l'équipe (admin) ; rand (0-99) seulement pour les tests. */
export function tourner(userId, at = now(), rand, admin = false) {
  if (!aventOuvert(at)) throw new HttpError(410, 'Le calendrier de l\'Avent est fermé : rendez-vous du 1er au 24 décembre.');
  const jour = jourDeParis(at);
  return transaction(() => {
    if (!admin && get('SELECT 1 AS yes FROM avent_tours WHERE user_id = ? AND jour = ?', userId, jour)) {
      throw new HttpError(409, 'Tu as déjà tourné la roue aujourd\'hui. Reviens demain !');
    }
    let gain = tirer(rand), code = null, licence = null;
    if (gain.id === 'mois') {
      // Un plugin ONIRIQUE payant, en vente pour tous (pas un plugin réservé aux fondateurs ou aux bêta-testeurs, que
      // personne d'autre ne peut ouvrir), que le compte n'a pas encore ; s'il les a tous, -20 % à la place.
      const libres = all(`SELECT id, name FROM products WHERE creator = 'onirique' AND published = 1 AND price_cents > 0
                          AND founders_only = 0 AND beta_only = 0 AND onirique_only = 0`)
        .filter((p) => !entitlement(userId, p.id));
      const plugin = libres[crypto.randomInt(libres.length || 1)];
      if (plugin) {
        createLicense({ productId: plugin.id, userId, type: 'trial', expiresAt: at + 30 * 86400_000, source: 'avent',
          note: 'Calendrier de l\'Avent : 1 mois offert' });
        licence = { productId: plugin.id, name: plugin.name, expiresAt: at + 30 * 86400_000 };
      } else gain = GAINS.find((g) => g.id === 'p20');
    }
    if (gain.percent) code = donnerCode(userId, gain, at);
    // Le premier tour du jour d'un admin est gardé comme les autres ; ses relances ne comptent pas.
    run('INSERT OR IGNORE INTO avent_tours (user_id, jour, gain, code, product_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      userId, jour, gain.id, code, licence?.productId ?? null, at);
    return { gain: gain.id, index: GAINS.indexOf(gain), label: gain.label, detail: gain.detail, code, licence };
  });
}

/** Ce que montre la page d'accueil : la roue, si ce compte a déjà joué aujourd'hui, et ses gains. */
export function aventView(userId, at = now(), admin = false) {
  const jour = jourDeParis(at);
  const tours = userId ? all(`SELECT t.*, p.name AS plugin, c.expires_at,
      EXISTS (SELECT 1 FROM promo_redemptions r WHERE r.promo_id = c.id) AS used
    FROM avent_tours t LEFT JOIN promo_codes c ON c.code = t.code LEFT JOIN products p ON p.id = t.product_id
    WHERE t.user_id = ? ORDER BY t.jour DESC`, userId) : [];
  return {
    ouvert: aventOuvert(at), jour, premier: AVENT.premier, dernier: AVENT.dernier,
    gains: GAINS.map(({ id, label, detail, poids }) => ({ id, label, detail, chances: poids })),
    dejaTourne: !admin && tours.some((t) => t.jour === jour),
    stats: admin ? aventStats(jour) : undefined,
    tours: tours.map((t) => {
      const g = GAINS.find((x) => x.id === t.gain);
      return { jour: t.jour, gain: t.gain, label: g.label, detail: t.plugin ? `${t.plugin} offert pendant 1 mois` : g.detail,
        code: t.code, used: !!t.used, expiresAt: t.expires_at ?? null };
    }),
  };
}

/** Pour l'équipe : combien de personnes ont tourné la roue (aujourd'hui, depuis le 1er), et ce qu'elles ont gagné. */
export function aventStats(jour = jourDeParis()) {
  const n = (sql, ...params) => get(sql, ...params).n;
  return {
    aujourdHui: n('SELECT COUNT(*) AS n FROM avent_tours WHERE jour = ?', jour),
    personnes: n('SELECT COUNT(DISTINCT user_id) AS n FROM avent_tours'),
    tours: n('SELECT COUNT(*) AS n FROM avent_tours'),
    codesUtilises: n(`SELECT COUNT(*) AS n FROM promo_codes c WHERE c.kind = 'avent' AND EXISTS (SELECT 1 FROM promo_redemptions r WHERE r.promo_id = c.id)`),
    parGain: Object.fromEntries(all('SELECT gain, COUNT(*) AS n FROM avent_tours GROUP BY gain').map((r) => [r.gain, r.n])),
  };
}
