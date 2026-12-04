// MON AUDIENCE : ce que deviennent les gens qui découvrent la musique d'un artiste. S'ajoute à « Audience » (cockpit_audience, cockpit.js) sans la
// remplacer : les chiffres déjà notés ou relevés (auditeurs, abonnés, popularité) sont relus tels quels.
//   - Chaque chiffre garde sa plateforme, sa source (relevé, import d'un export officiel, saisie) et sa date. Rien n'est estimé ni inventé : une
//     donnée absente reste absente, une période sans assez de points n'est pas affichée.
//   - Les segments Spotify (super auditeurs, programmés…) ne sont pas dans l'API publique de Spotify : ils viennent des exports ou de la saisie
//     depuis Spotify for Artists. Leurs définitions sont celles de Spotify ; le Cockpit en donne un résumé et renvoie à la page officielle.
//   - Les audiences de plusieurs plateformes ne s'additionnent jamais : rien ne permet de savoir qui est la même personne d'une plateforme à l'autre.
//   - « Ce qui se passe avec ton public » : des constats par règles, chacun avec ses chiffres, sa période, ses sources, et des actions reliées aux
//     campagnes, aux contenus et au laboratoire. Pas de constat sans les données qui le justifient.
import { db, get, all, run, now, transaction } from './db.js';
import { HttpError, can, rateLimit } from './auth.js';
import { localNow } from './cut.js';
import { songKey } from './cockpitsongs.js';

const DAY = 86_400_000;
db.exec(`CREATE TABLE IF NOT EXISTS cockpit_audience_metrics (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform    TEXT NOT NULL,           -- spotify, tiktok, instagram, youtube
  metric      TEXT NOT NULL,           -- clé de METRICS
  scope       TEXT NOT NULL DEFAULT '', -- '' (tout le compte), 'pays:FR', 'ville:Paris'
  day         TEXT NOT NULL,           -- jour que décrit le chiffre (fin de la période de 28 jours pour Spotify)
  value       REAL NOT NULL,
  source      TEXT NOT NULL,           -- import, saisie
  file        TEXT NOT NULL DEFAULT '', -- nom du fichier importé
  imported_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, platform, metric, scope, day)
)`);
db.exec('CREATE INDEX IF NOT EXISTS cockpit_audience_metrics_day ON cockpit_audience_metrics (user_id, platform, metric, day)');

const S4A = 'https://artists.spotify.com/fr/analytics';
/** Les chiffres connus. Pour Spotify, résumés des définitions de Spotify for Artists (la référence reste leur page). */
export const METRICS = {
  spotify: {
    listeners: { label: 'Auditeurs mensuels', def: 'Personnes différentes qui ont écouté au moins un titre sur 28 jours (Spotify for Artists).' },
    followers: { label: 'Abonnés Spotify', def: 'Personnes qui suivent ta page artiste.' },
    popularity: { label: 'Popularité Spotify', def: 'Indice de 0 à 100 calculé par Spotify, relevé chaque jour sur ta page publique.' },
    streams: { label: 'Écoutes', def: 'Écoutes de 30 secondes ou plus (Spotify for Artists).' },
    active: { label: 'Auditeurs actifs', def: 'Ont écouté ta musique d’eux-mêmes sur les 28 derniers jours : super auditeurs, modérés et occasionnels (Spotify for Artists).' },
    super: { label: 'Super auditeurs', def: 'Les auditeurs actifs les plus engagés : écoutes fréquentes, de leur propre initiative (Spotify for Artists).' },
    moderate: { label: 'Auditeurs modérés', def: 'Auditeurs actifs réguliers, sans être les plus engagés (Spotify for Artists).' },
    light: { label: 'Auditeurs occasionnels', def: 'Auditeurs actifs qui t’écoutent peu, de temps en temps (Spotify for Artists).' },
    programmed: { label: 'Auditeurs programmés', def: 'T’ont écouté seulement par des écoutes programmées (playlists éditoriales, algorithmes, radio) sur 28 jours (Spotify for Artists).' },
    previously: { label: 'Auditeurs précédemment actifs', def: 'Étaient actifs avant, mais pas sur les 28 derniers jours (Spotify for Artists).' },
    new: { label: 'Nouveaux auditeurs', def: 'Écoutent ta musique pour la première fois sur la période (Spotify for Artists).' },
    newActive: { label: 'Nouveaux auditeurs actifs', def: 'Sont devenus auditeurs actifs sur la période (Spotify for Artists).' },
  },
  tiktok: { followers: { label: 'Abonnés TikTok', def: 'Relevés sur ta page publique ou notés à la main.' }, likes: { label: 'J’aime du compte', def: 'Total des j’aime du profil, relevé sur la page publique.' }, soundUses: { label: 'Vidéos avec ton son', def: 'Nombre de vidéos affiché sur la page du son TikTok, noté à la main (aucune API ouverte ne le donne).' } },
  instagram: { followers: { label: 'Abonnés Instagram', def: 'Relevés par la connexion officielle de Meta, ou notés à la main.' } },
  youtube: { subscribers: { label: 'Abonnés YouTube', def: 'Relevés par la connexion officielle de Google, ou notés à la main.' } },
};
export const PERIODS = [7, 28, 90, 180, 365];
// Les en-têtes reconnus dans les exports (anglais et français) : colonne → chiffre.
const HEADERS = { listeners: 'listeners', auditeurs: 'listeners', 'auditeurs mensuels': 'listeners', 'monthly listeners': 'listeners', streams: 'streams', 'écoutes': 'streams', ecoutes: 'streams',
  followers: 'followers', 'abonnés': 'followers', abonnes: 'followers', 'super listeners': 'super', 'super auditeurs': 'super', 'moderate listeners': 'moderate', 'auditeurs modérés': 'moderate',
  'light listeners': 'light', 'auditeurs occasionnels': 'light', 'programmed listeners': 'programmed', 'auditeurs programmés': 'programmed', 'previously active listeners': 'previously',
  'auditeurs précédemment actifs': 'previously', 'active listeners': 'active', 'auditeurs actifs': 'active', 'new listeners': 'new', 'nouveaux auditeurs': 'new', 'new active listeners': 'newActive', 'nouveaux auditeurs actifs': 'newActive' };

const dayOf = (v) => { const t = String(v || '').trim(); let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t); if (m) return `${m[1]}-${m[2]}-${m[3]}`; m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(t); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null; };
const numOf = (v) => { const t = String(v ?? '').replace(/[\s  ]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.'); return t !== '' && Number.isFinite(Number(t)) ? Number(t) : null; };
/** Une ligne CSV (séparateur , ou ;), guillemets compris. */
const cells = (line, sep) => { const out = []; let cur = '', q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === sep && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map((c) => c.trim()); };
/** Lit un export : une colonne de date (ou une date donnée pour un instantané par pays/ville), des colonnes de chiffres reconnues. */
export function parseExport(text, { platform = 'spotify', day = null } = {}) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new HttpError(400, 'Fichier vide : il faut une ligne d’en-tête et au moins une ligne de chiffres.');
  const sep = (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ';' : ',', head = cells(lines[0], sep).map((h) => h.toLowerCase().replace(/^"|"$/g, ''));
  const dateCol = head.findIndex((h) => ['date', 'jour', 'day'].includes(h)), scopeCol = head.findIndex((h) => ['country', 'pays', 'city', 'ville'].includes(h));
  const scopeKind = scopeCol >= 0 ? (['city', 'ville'].includes(head[scopeCol]) ? 'ville' : 'pays') : null;
  const metrics = head.map((h) => (METRICS[platform]?.[HEADERS[h]] ? HEADERS[h] : null));
  if (!metrics.some(Boolean)) throw new HttpError(400, 'Aucune colonne reconnue (auditeurs, écoutes, abonnés, segments…).');
  if (dateCol < 0 && !dayOf(day)) throw new HttpError(400, 'Pas de colonne de date : indique le jour que décrit ce fichier.');
  const rows = [], skipped = [];
  for (const [i, line] of lines.slice(1).entries()) {
    const c = cells(line, sep), d = dateCol >= 0 ? dayOf(c[dateCol]) : dayOf(day);
    if (!d) { skipped.push(i + 2); continue; }
    const scope = scopeCol >= 0 ? `${scopeKind}:${String(c[scopeCol] || '').slice(0, 60)}` : '';
    metrics.forEach((m, k) => { const v = m && numOf(c[k]); if (m && v != null && v >= 0) rows.push({ metric: m, scope, day: d, value: v }); });
  }
  return { rows, ignored: head.filter((h, k) => !metrics[k] && k !== dateCol && k !== scopeCol), skipped };
}
export function saveRows(userId, platform, rows, source, file = '', at = now()) {
  const stmt = db.prepare(`INSERT INTO cockpit_audience_metrics (user_id, platform, metric, scope, day, value, source, file, imported_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, platform, metric, scope, day) DO UPDATE SET value = excluded.value, source = excluded.source, file = excluded.file, imported_at = excluded.imported_at`);
  transaction(() => { for (const r of rows) stmt.run(userId, platform, r.metric, r.scope || '', r.day, r.value, source, file.slice(0, 120), at); });
  return rows.length;
}

const shift = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * DAY).toISOString().slice(0, 10);
const gap = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / DAY);
/** L'évolution sur n jours : seulement s'il existe un point assez proche de « il y a n jours » (à 25 % près, 3 jours au moins). */
export function changeOver(points, n) {
  if (points.length < 2) return null;
  const last = points.at(-1), want = shift(last.day, -n), tol = Math.max(3, Math.round(n * .25));
  const first = points.filter((p) => Math.abs(gap(want, p.day)) <= tol && p.day < last.day).sort((a, b) => Math.abs(gap(want, a.day)) - Math.abs(gap(want, b.day)))[0];
  if (!first) return null;
  return { days: n, from: first.day, to: last.day, before: first.value, after: last.value, change: last.value - first.value, pct: first.value ? Math.round((last.value / first.value - 1) * 1000) / 10 : null };
}
const fr = (n) => Math.round(n).toLocaleString('fr-FR');
const pc = (x) => String(x).replace('.', ','); // « 3,3 % » à la française

/** Toutes les séries d'un membre : les imports et saisies, plus ce que le Cockpit relève déjà. */
export function seriesOf(userId) {
  const map = new Map(), add = (platform, metric, scope, day, value, source) => {
    const k = platform + '|' + metric + '|' + scope;
    if (!map.has(k)) map.set(k, { platform, metric, scope, points: new Map() });
    if (!map.get(k).points.has(day)) map.get(k).points.set(day, { day, value, source }); // un import ou une saisie passe avant le relevé du même jour
  };
  for (const r of all('SELECT * FROM cockpit_audience_metrics WHERE user_id = ? ORDER BY day', userId)) add(r.platform, r.metric, r.scope, r.day, r.value, r.source === 'import' ? `import (${r.file || 'export'})` : 'saisi à la main');
  for (const a of all('SELECT * FROM cockpit_audience WHERE user_id = ? ORDER BY day', userId)) {
    for (const [col, platform, metric, source] of [['spotify', 'spotify', 'listeners', 'noté dans le Cockpit'], ['spotify_followers', 'spotify', 'followers', 'page publique Spotify'], ['spotify_popularity', 'spotify', 'popularity', 'page publique Spotify'],
      ['tiktok', 'tiktok', 'followers', 'page publique TikTok ou saisie'], ['tiktok_likes', 'tiktok', 'likes', 'page publique TikTok'], ['instagram', 'instagram', 'followers', 'Meta ou saisie'], ['youtube', 'youtube', 'subscribers', 'Google ou saisie']])
      if (a[col] != null) add(platform, metric, '', a.day, a[col], source);
  }
  return [...map.values()].map((s) => {
    const points = [...s.points.values()].sort((a, b) => a.day.localeCompare(b.day)), m = METRICS[s.platform]?.[s.metric];
    return { platform: s.platform, metric: s.metric, scope: s.scope, label: m?.label || s.metric, def: m?.def || '', points, last: points.at(-1), sources: [...new Set(points.map((p) => p.source))],
      periods: Object.fromEntries(PERIODS.map((n) => [n, changeOver(points, n)]).filter(([, c]) => c)) };
  });
}

/** Ce que disent les publications et le lien ONIRIQUE sur les 28 derniers jours (pour les constats). */
function activityOf(userId, today) {
  const from = Date.parse(shift(today, -28) + 'T00:00:00Z'), posts = all("SELECT network, views, likes, comments, shares FROM cockpit_posts WHERE user_id = ? AND posted_at >= ? AND views IS NOT NULL", userId, from);
  const tiktok = posts.filter((p) => p.network === 'tiktok'), views = tiktok.reduce((s, p) => s + p.views, 0);
  const rates = tiktok.filter((p) => p.views >= 100 && p.likes != null).map((p) => ((p.likes || 0) + (p.comments || 0) + (p.shares || 0)) / p.views).sort((a, b) => a - b);
  const clicks = get("SELECT COALESCE(SUM(n), 0) AS n FROM link_stats WHERE user_id = ? AND link_id != '' AND day >= ?", userId, shift(today, -27)).n;
  return { videos: tiktok.length, views, engagement: rates.length >= 10 ? rates[rates.length >> 1] : null, engagementN: rates.length, clicks, hasLink: !!get('SELECT 1 FROM link_pages WHERE user_id = ?', userId) };
}

/** « Ce qui se passe avec ton public » : chaque constat n'apparaît que si ses chiffres sont là. */
export function insightsOf(userId, today, series = seriesOf(userId)) {
  const out = [], find = (p, m, scope = '') => series.find((s) => s.platform === p && s.metric === m && s.scope === scope), act = activityOf(userId, today);
  const say = (id, text, basis, actions) => out.push({ id, text, basis, actions });
  if (act.hasLink && act.views >= 5000 && act.clicks / act.views < .002)
    say('clics', `Tes vidéos attirent du monde (${fr(act.views)} vues TikTok sur 28 jours) mais peu de gens vont jusqu’à ton lien ONIRIQUE (${fr(act.clicks)} clics). Teste une accroche qui invite à écouter le morceau en entier.`,
      `${act.videos} vidéos TikTok relevées, clics de ta page de liens ; des clics ne sont pas des écoutes.`, [{ label: 'Tester une accroche', go: 'contenus/labo' }]);
  const nw = find('spotify', 'new')?.periods[28], act28 = (find('spotify', 'active') || find('spotify', 'super'))?.periods[28];
  if (nw && act28 && nw.pct != null && act28.pct != null && nw.pct >= 15 && act28.pct < 5)
    say('nouveaux', `Tu attires de nouveaux auditeurs (+${pc(nw.pct)} % en 28 jours) mais ton public actif reste stable (${act28.pct >= 0 ? '+' : ''}${pc(act28.pct)} %). Crée des contenus autour de ton univers et de ton catalogue pour qu’ils reviennent.`,
      `Spotify for Artists (${find('spotify', 'new').sources.join(', ')}), du ${nw.from} au ${nw.to}.`, [{ label: 'Pousser un ancien titre', go: 'musique/morceaux' }, { label: 'Raconter l’histoire d’un titre', go: 'contenus/phrases' }]);
  const light = find('spotify', 'light')?.periods[28];
  if (light && act28 && light.pct >= 15 && act28.pct != null && act28.pct < 5 && !out.some((o) => o.id === 'nouveaux'))
    say('occasionnels', `Tes auditeurs occasionnels progressent (+${pc(light.pct)} % en 28 jours), ton public actif beaucoup moins (${act28.pct >= 0 ? '+' : ''}${pc(act28.pct)} %). Plus de contenus sur ton univers et ton catalogue peuvent les faire revenir.`,
      `Spotify for Artists, du ${light.from} au ${light.to}.`, [{ label: 'Voir mes morceaux', go: 'musique/morceaux' }]);
  const prev = find('spotify', 'previously')?.periods[28];
  if (prev && prev.pct != null && prev.pct >= 15)
    say('anciens', `Tes auditeurs précédemment actifs augmentent (+${pc(prev.pct)} % en 28 jours) : des gens qui t’écoutaient décrochent. Une sortie, une relance d’un titre qu’ils aimaient ou un rappel de tes anciens morceaux peut les réactiver.`,
      `Spotify for Artists, du ${prev.from} au ${prev.to}.`, [{ label: 'Préparer une sortie', go: 'musique/sorties' }, { label: 'Relancer un ancien titre', go: 'musique/morceaux' }]);
  const lis = find('spotify', 'listeners')?.periods[28];
  if (lis && lis.pct != null && lis.pct <= -10) say('baisse', `Tes auditeurs mensuels baissent (${pc(lis.pct)} % en 28 jours, de ${fr(lis.before)} à ${fr(lis.after)}).`, `Auditeurs mensuels (${find('spotify', 'listeners').sources.join(', ')}).`, [{ label: 'Voir le plan de la semaine', go: 'contenus/calendrier' }]);
  if (lis && lis.pct != null && lis.pct >= 20) say('hausse', `Tes auditeurs mensuels montent (+${pc(lis.pct)} % en 28 jours, de ${fr(lis.before)} à ${fr(lis.after)}). Regarde quelles vidéos et quel titre portent la hausse pour les recycler.`, `Auditeurs mensuels (${find('spotify', 'listeners').sources.join(', ')}).`, [{ label: 'Recycler les gagnantes', go: 'contenus/variantes' }]);
  if (act.engagement != null && act.engagement >= .08 && act.hasLink && act.views >= 2000 && act.clicks / act.views < .003)
    say('interagit', `Ta communauté réagit beaucoup (${Math.round(act.engagement * 1000) / 10} % d’interactions par vue, médiane de ${act.engagementN} vidéos) mais clique peu vers ta musique (${fr(act.clicks)} clics). Donne-lui une raison d’écouter : la suite du morceau, l’histoire du titre.`,
      'Vidéos TikTok des 28 derniers jours et clics de ta page de liens.', [{ label: 'Préparer une accroche', go: 'contenus/labo' }]);
  // Un titre qui monte : la popularité Spotify relevée chaque jour.
  const tracks = all('SELECT day, name, popularity FROM cockpit_tracks WHERE user_id = ? AND day >= ? ORDER BY day', userId, shift(today, -30)), byTrack = new Map();
  for (const t of tracks) { const k = songKey(t.name); if (!byTrack.has(k)) byTrack.set(k, []); byTrack.get(k).push(t); }
  for (const l of byTrack.values()) if (l.length >= 2 && gap(l[0].day, l.at(-1).day) >= 14 && l.at(-1).popularity - l[0].popularity >= 5)
    say('titre-' + songKey(l[0].name), `« ${l[0].name} » gagne du terrain sur Spotify : popularité ${l[0].popularity} → ${l.at(-1).popularity} depuis le ${l[0].day}. C’est le titre qui attire en ce moment : garde-le en campagne.`,
      'Popularité Spotify relevée chaque jour (indice 0 à 100, pas un nombre d’écoutes).', [{ label: 'Ouvrir le morceau', go: 'musique/' + songKey(l[0].name) }]);
  // Un pays ou une ville qui progresse, quand des exports par lieu ont été importés.
  for (const s of series.filter((x) => x.scope && x.metric === 'listeners')) { const c = s.points.length >= 2 && { before: s.points.at(-2).value, after: s.last.value, from: s.points.at(-2).day, to: s.last.day };
    if (c && c.after >= 50 && c.before > 0 && c.after / c.before >= 1.2) say('lieu-' + s.scope, `${s.scope.replace(/^(pays|ville):/, '')} progresse : ${fr(c.before)} → ${fr(c.after)} auditeurs (du ${c.from} au ${c.to}).`, 'Exports par lieu de Spotify for Artists.', [{ label: 'Adapter une campagne', go: 'musique' }]); }
  return out.slice(0, 8);
}

/** Les idées de fidélisation : des actions, reliées aux modules, sans prétendre à un chiffre. */
export const LOYALTY = [
  { text: 'Faire revenir les auditeurs : une vidéo par semaine sur un titre déjà sorti.', go: 'musique/morceaux' },
  { text: 'Raconter l’histoire d’un titre : une phrase des paroles, son origine, en face caméra.', go: 'contenus/phrases' },
  { text: 'Faire découvrir les sorties précédentes : mettre un ancien titre en campagne une semaine.', go: 'musique/morceaux' },
  { text: 'Encourager les abonnements : finir les vidéos sur une raison de suivre (la suite arrive).', go: 'contenus/labo' },
  { text: 'Développer la communauté : répondre aux commentaires, reprendre les vidéos des fans (avec leur accord).', go: 'resultats/ugc' },
];

export function mountAudience(app, { requireUser }) {
  const member = (req, _res, next) => (can(req.user, 'cockpit') ? next() : next(new HttpError(403, 'Le Cockpit est réservé aux membres ONIRIQUE et aux abonnés CLOUD qui ont pris l’option Cockpit.')));
  app.get('/api/cockpit/mon-audience', requireUser, member, (req, res) => {
    const today = localNow(now(), req.query.tz || 'Europe/Paris').day, series = seriesOf(req.user.id);
    res.json({ today, series, insights: insightsOf(req.user.id, today, series), loyalty: LOYALTY, metrics: METRICS, periods: PERIODS, reference: S4A,
      rules: 'Chaque plateforme à part : leurs audiences ne s’additionnent pas (une même personne peut être sur plusieurs). Une période n’apparaît qu’avec des chiffres à ses deux bouts.' });
  });
  // Un export officiel (CSV de Spotify for Artists…) : les colonnes reconnues sont gardées, datées, avec le nom du fichier.
  app.post('/api/cockpit/mon-audience/import', requireUser, member, (req, res) => {
    rateLimit(`audience-import:${req.user.id}`, 60, DAY);
    const platform = String(req.body?.platform || 'spotify'), csv = String(req.body?.csv || '');
    if (!METRICS[platform]) throw new HttpError(400, 'Plateforme inconnue.');
    if (csv.length > 600_000) throw new HttpError(413, 'Fichier trop lourd (600 Ko au plus).');
    const p = parseExport(csv, { platform, day: req.body?.day });
    if (p.rows.length > 20_000) throw new HttpError(413, 'Trop de lignes (20 000 au plus).');
    const n = saveRows(req.user.id, platform, p.rows, 'import', String(req.body?.file || 'export.csv'));
    res.json({ saved: n, metrics: [...new Set(p.rows.map((r) => r.metric))].map((m) => METRICS[platform][m].label), ignored: p.ignored, skipped: p.skipped.slice(0, 20) });
  });
  // La saisie guidée : un chiffre, une date, une plateforme.
  app.put('/api/cockpit/mon-audience/metric', requireUser, member, (req, res) => {
    const platform = String(req.body?.platform || ''), metric = String(req.body?.metric || ''), day = dayOf(req.body?.day), value = numOf(req.body?.value);
    if (!METRICS[platform]?.[metric]) throw new HttpError(400, 'Chiffre inconnu.');
    if (!day) throw new HttpError(400, 'Date invalide.');
    if (value == null || value < 0 || value > 5e9) throw new HttpError(400, 'Valeur invalide.');
    saveRows(req.user.id, platform, [{ metric, scope: '', day, value }], 'saisie');
    res.json({ ok: true });
  });
  app.delete('/api/cockpit/mon-audience/metric', requireUser, member, (req, res) => {
    const r = run("DELETE FROM cockpit_audience_metrics WHERE user_id = ? AND platform = ? AND metric = ? AND scope = ? AND day = ?", req.user.id, String(req.query.platform || ''), String(req.query.metric || ''), String(req.query.scope || ''), String(req.query.day || ''));
    res.json({ deleted: r.changes });
  });
}
