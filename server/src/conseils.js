// LE GUIDE DU JOUR (écran « Aujourd'hui » du Cockpit) : ce que l'artiste doit faire, pourquoi, et sur quelles données. Que des règles lisibles
// sur ses vraies données ; un conseil écrit par une IA (l'agent des campagnes) est toujours marqué comme tel, et n'est jamais une décision.
// Aussi : les alertes qui comptent (pas toutes), l'état de chaque synchronisation, la prochaine sortie et son plan, la vue d'ensemble.
// Aucun chiffre n'est inventé : un chiffre absent est dit absent, avec sa date quand il en a une.
import { get, all, now } from './db.js';
import { HttpError, can } from './auth.js';
import { cockpitOf } from './cockpit.js';
import { campaignsOverview } from './morceaux.js';
import { autoOf } from './cockpitauto.js';
import { experimentsOf, propose, settle } from './experiences.js';
import { stateOf as tiktokState } from './tiktok.js';
import { DEFINITIONS } from './periodes.js';

const DAY = 86_400_000;
const days = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / DAY);
const shiftDay = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * DAY).toISOString().slice(0, 10);
const fr = (n) => Math.round(n).toLocaleString('fr-FR');

/** Le plan d'une sortie, de 4 semaines avant à 4 semaines après : chaque étape avec sa date et son état (passée, cette semaine, à venir).
 *  Le pitch Spotify : l'aide de Spotify for Artists (relue en décembre 2026) demande d'envoyer le titre aux éditeurs au moins 7 jours avant la
 *  sortie ; c'est aussi ce qui le met dans le Radar des sorties des abonnés. Un pitch ne garantit aucune playlist. Le Cockpit ne sait pas si c'est
 *  fait : il le rappelle, il ne le coche pas. */
export function releasePlanOf(release, today) {
  const at = (n) => shiftDay(release.day, n);
  const steps = [
    { when: at(-28), phase: 'avant', title: 'Choisir le titre, la cover et la date', how: 'Tout doit être prêt chez ton distributeur avant de pitcher.' },
    { when: at(-14), phase: 'avant', title: 'Proposer le titre aux éditeurs Spotify', how: 'Dans Spotify for Artists. L’aide de Spotify demande au moins 7 jours avant la sortie : c’est aussi ce qui le met dans le Radar des sorties de tes abonnés. Aucune playlist n’est garantie, et le Cockpit ne voit pas si c’est fait.', link: 'https://support.spotify.com/artists/article/pitching-music-to-playlist-editors/' },
    { when: at(-21), phase: 'avant', title: 'Premiers extraits « ça sort ou pas ? »', how: 'Trois accroches différentes, pour voir laquelle accroche (S-3 du plan).' },
    { when: at(-14), phase: 'avant', title: 'Annonce de la date et lien de pré-sauvegarde', how: 'Crée le lien chez ton distributeur ou un service de liens ; le Cockpit ne peut pas savoir combien l’ont utilisé.' },
    { when: at(-7), phase: 'avant', title: 'Coulisses et prise de parole', how: 'Le studio, l’histoire d’une phrase. Dernier jour pour le pitch Spotify (7 jours avant).' },
    { when: at(0), phase: 'semaine', title: 'Sortie : « dispo partout »', how: 'Les 3 meilleures vidéos de l’avant-sortie reprises avec la mention, lien en bio.' },
    { when: at(3), phase: 'semaine', title: 'Relire les premiers chiffres', how: 'Quelles vidéos font écouter : enregistrements et partages, pas seulement les vues.' },
    { when: at(7), phase: 'apres', title: 'Recycler les gagnantes', how: 'Tant que leur médiane tient ; Reels et Shorts en plus.' },
    { when: at(28), phase: 'long', title: 'Le titre rejoint le catalogue', how: 'Il reste en campagne s’il progresse encore ; sinon en pause, sans rien effacer.' },
  ];
  return steps.map((s) => ({ ...s, state: s.when < today ? 'passee' : days(today, s.when) <= 6 ? 'proche' : 'avenir' }));
}

/** Les états de synchronisation de chaque source, en mots : connecté, jamais relevé, erreur, autorisation expirée, non branché. */
export function syncOf(auto, tiktok) {
  const report = auto?.report || {}, out = [];
  const one = (key, label, configured, how) => {
    const r = report[key];
    if (!configured) return out.push({ key, label, state: 'non branché', level: 'off', text: how });
    if (!r) return out.push({ key, label, state: 'en attente', level: 'wait', text: 'Pas encore relevé : le prochain relevé est à ' + (auto?.next || '5 h et 17 h') + '.' });
    out.push({ key, label, state: r.ok ? 'connecté' : 'erreur', level: r.ok ? 'ok' : 'bad', at: auto.lastRun, text: r.ok ? 'Dernier relevé réussi.' : 'Dernier relevé en échec : ' + r.error });
  };
  one('tiktok', 'TikTok (chiffres)', !!auto?.settings.tiktokHandle, 'Donne ton pseudo TikTok dans « Relevé automatique », plus bas : tes vidéos et leurs chiffres arrivent seuls.');
  for (const h of auto?.settings.tiktokOthers || []) one('tiktok @' + h, 'TikTok @' + h, true, '');
  one('spotify', 'Spotify (catalogue et popularité)', !!auto?.settings.spotifyArtist, 'Colle le lien de ta page artiste Spotify dans « Relevé automatique », plus bas.');
  one('instagram', 'Instagram', !!auto?.linked.instagram, 'Relie Instagram dans ton compte ONIRIQUE (connexion officielle de Meta).');
  one('youtube', 'YouTube', !!auto?.linked.youtube, 'Relie ta chaîne dans ton compte ONIRIQUE (connexion officielle de Google).');
  const fails = out.filter((s) => s.level === 'bad').length, oks = out.filter((s) => s.level === 'ok').length;
  if (fails && oks) for (const s of out) if (s.level === 'ok') s.partial = true; // relevé partiel : une source en échec, les autres passées
  if (tiktok?.configured) for (const a of tiktok.accounts) out.push({ key: 'publish ' + a.openId, label: 'Publication TikTok @' + (a.username || a.nickname || 'compte'), state: a.state, level: a.state === 'connecté' ? 'ok' : 'bad',
    text: a.state === 'connecté' ? 'Publication officielle possible depuis le Cockpit.' : 'Relie le compte à nouveau dans Connexions.' });
  return { sources: out, partial: !!(fails && oks), lastRun: auto?.lastRun || null };
}

/** Les actions du jour, 3 au plus, de la plus utile à la moins utile. Chacune : pourquoi, sur quoi elle se fonde, le morceau, le but, comment, un
 *  bouton qui mène au bon endroit. source : 'regle' (calcul sur tes données) ou 'ia' (texte d'une IA, à vérifier). */
export function actionsOf({ c, overview, experiments, sync, advice = [] }) {
  const list = [], today = c.today.day, active = overview.songs.filter((s) => s.status === 'active');
  const push = (a) => list.push({ source: 'regle', ...a });
  // 1. Rien ne marche sans morceau en campagne.
  if (!active.length) push({ id: 'choisir', title: 'Choisis les morceaux à pousser', why: 'Aucun morceau n’est en campagne : le Cockpit ne monte et ne propose rien.', basis: overview.songs.length ? overview.songs.length + ' morceaux dans ta discographie.' : 'Ta discographie est vide.',
    goal: 'Que l’atelier prépare des vidéos pour tes morceaux.', how: 'Musique & campagnes → mets « En campagne » un ou deux morceaux.', button: { label: 'Choisir mes morceaux', go: 'musique' } });
  // 2. Le relevé en panne fausse tout le reste.
  const broken = sync.sources.find((s) => s.level === 'bad' && s.key.startsWith('tiktok'));
  if (broken) push({ id: 'releve', title: 'Répare le relevé ' + broken.label, why: 'Sans relevé, les chiffres et les recettes s’arrêtent.', basis: broken.text, goal: 'Des chiffres à jour.', how: 'Plus → Connexions : vérifie le pseudo, puis « Actualiser maintenant ».', button: { label: 'Ouvrir les connexions', go: 'plus/connexions' } });
  // 3. Une expérience attend une décision.
  const idea = experiments.find((e) => e.status === 'proposee');
  if (idea) { const s = overview.songs.find((x) => x.key === idea.song); push({ id: 'exp' + idea.id, title: 'Décide : essayer « ' + idea.text.toLowerCase() + ' » sur ' + (s?.title || 'ce morceau'), why: idea.why, basis: idea.sourceText + (idea.source === 'ia' ? ' (texte d’IA, à vérifier)' : ''),
    song: s?.title, goal: 'Apprendre ce qui marche pour ce morceau sans changer toutes ses vidéos.', how: 'Si tu acceptes, une vidéo sur trois de ce morceau porte ce réglage ; le reste suit sa recette. Tu peux arrêter quand tu veux.', button: { label: 'Voir l’expérience', go: 'musique/' + encodeURIComponent(idea.song) } }); }
  // 4. Une sortie proche sans campagne.
  const next = c.releases.filter((r) => r.day >= today).sort((a, b) => a.day.localeCompare(b.day))[0];
  if (next && days(today, next.day) <= 21) {
    const song = overview.songs.find((s) => s.title.toLowerCase() === next.title.toLowerCase());
    if (song && song.status !== 'active') push({ id: 'sortie', title: 'Mets « ' + next.title + ' » en campagne', why: 'Il sort dans ' + days(today, next.day) + ' jours et l’atelier ne prépare rien pour lui.', basis: 'Date de sortie notée dans le Cockpit.', song: next.title,
      goal: 'Des extraits avant la sortie.', how: 'Musique & campagnes → « En campagne ».', button: { label: 'Ouvrir le morceau', go: 'musique/' + encodeURIComponent(song.key) } });
    else if (days(today, next.day) >= 7) push({ id: 'pitch', title: 'Propose « ' + next.title + ' » aux éditeurs Spotify', why: 'Sortie dans ' + days(today, next.day) + ' jours. L’aide de Spotify for Artists demande le pitch au moins 7 jours avant la sortie.', basis: 'Date de sortie notée dans le Cockpit. Le Cockpit ne sait pas si c’est déjà fait.', song: next.title,
      goal: 'Être dans le Radar des sorties de tes abonnés ; une playlist éditoriale n’est jamais garantie.', how: 'Dans Spotify for Artists, propose le titre à venir aux éditeurs.', button: { label: 'Voir le plan de sortie', go: 'musique/sorties' } });
  }
  // 5. Un morceau en campagne qui fléchit nettement (au moins 5 vidéos mesurées).
  const weak = active.filter((s) => s.quality != null && s.quality <= .8 && s.published >= 5).sort((a, b) => a.quality - b.quality)[0];
  if (weak) push({ id: 'angle', title: 'Change d’angle sur « ' + weak.title + ' »', why: 'Ses vidéos font ' + Math.round((1 - weak.quality) * 100) + ' % de moins que ta normale (vues, enregistrements, partages).', basis: weak.published + ' vidéos vérifiées de ce morceau.', song: weak.title,
    goal: 'Trouver une accroche qui accroche.', how: 'Ouvre sa fiche : ce qui marche, ce qui ne marche plus, et l’expérience proposée.', button: { label: 'Ouvrir sa fiche', go: 'musique/' + encodeURIComponent(weak.key) } });
  // 6. Des chiffres à noter à la main (vidéos que le relevé ne voit pas).
  if (c.toFill.length) push({ id: 'chiffres', title: 'Note les chiffres de ' + c.toFill.length + ' vidéo' + (c.toFill.length > 1 ? 's' : ''), why: 'Publiées il y a plus de 48 h et sans chiffres : elles ne comptent pas dans l’analyse.', basis: 'Publications notées à la main, sans lien relevé.',
    goal: 'Une analyse juste.', how: 'Vues et enregistrements, depuis l’application TikTok.', button: { label: 'Noter les chiffres', go: 'contenus/journal' } });
  // 7. Le conseil de l'agent IA d'un morceau en campagne (déjà demandé), marqué comme tel.
  for (const a of advice) if (a.step) list.push({ id: 'agent-' + a.key, source: 'ia', title: a.step, why: 'Conseil écrit par l’agent IA des campagnes le ' + new Date(a.at).toLocaleDateString('fr-FR') + ', à vérifier.', basis: 'Les chiffres de « ' + a.title + ' » relus par l’IA du serveur.', song: a.title,
    goal: 'Avancer la campagne de ce morceau.', how: 'Ce n’est ni une décision ni une dépense : à toi de juger.', button: { label: 'Ouvrir le morceau', go: 'musique/' + encodeURIComponent(a.key) } });
  return list.slice(0, 3);
}

/** Les alertes importantes seulement. */
export function alertsOf({ c, overview, sync, auto, tiktok, at }) {
  const out = [];
  for (const s of sync.sources) if (s.level === 'bad') out.push({ level: 'high', kind: 'sync', text: s.label + ' : ' + s.text, go: 'plus/connexions' });
  for (const p of tiktok.publishes.filter((x) => x.status === 'traitement' || x.status === 'envoi')) out.push({ level: 'mid', kind: 'publication', text: 'Publication TikTok en cours : ' + p.step + '.', go: 'aujourdhui' });
  for (const p of tiktok.publishes.filter((x) => x.status === 'echec' && at - x.updatedAt < 2 * DAY)) out.push({ level: 'high', kind: 'publication', text: 'Publication TikTok en échec : ' + p.error, go: 'aujourdhui' });
  const next = c.releases.filter((r) => r.day >= c.today.day).sort((a, b) => a.day.localeCompare(b.day))[0];
  if (next && days(c.today.day, next.day) <= 14) out.push({ level: 'mid', kind: 'sortie', text: '« ' + next.title + ' » sort ' + (days(c.today.day, next.day) ? 'dans ' + days(c.today.day, next.day) + ' jours' : 'aujourd’hui') + '.', go: 'musique/sorties' });
  for (const t of (auto?.tracks || []).filter((x) => x.change >= 5).slice(0, 2)) out.push({ level: 'low', kind: 'morceau', text: '« ' + t.name + ' » monte sur Spotify : popularité +' + t.change + ' depuis le ' + new Date(t.since + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + '.', go: 'resultats/audience' });
  const fresh = c.posts.filter((p) => p.network === 'tiktok' && p.views != null && at - p.postedAt < 3 * DAY && c.analysis.baseline.views && p.views >= 2 * c.analysis.baseline.views).slice(0, 1);
  for (const p of fresh) out.push({ level: 'low', kind: 'video', text: 'Une vidéo récente fait ' + fr(p.views) + ' vues, plus du double de ta médiane (' + fr(c.analysis.baseline.views) + ').', go: 'contenus/journal' });
  for (const s of overview.songs.filter((x) => x.status === 'active' && x.quality != null && x.quality <= .7 && x.published >= 5)) out.push({ level: 'mid', kind: 'campagne', text: '« ' + s.title + ' » en difficulté : ses vidéos font nettement moins que ta normale.', go: 'musique/' + encodeURIComponent(s.key) });
  return out.slice(0, 6);
}

/** Tout ce que montre l'écran « Aujourd'hui », en un appel. */
export function guideOf(userId, tz, at = now()) {
  const c = cockpitOf(userId, tz, at, 40), overview = campaignsOverview(userId, tz, at), auto = autoOf(userId, at), tiktok = tiktokState(userId, at);
  const experiments = experimentsOf(userId, tz, null, at).filter((e) => ['proposee', 'acceptee'].includes(e.status));
  const sync = syncOf(auto, tiktok);
  const advice = overview.songs.filter((s) => s.status === 'active').map((s) => {
    const a = JSON.parse(get('SELECT advice FROM cockpit_advice WHERE user_id = ? AND song = ?', userId, s.key)?.advice || '{}');
    return { key: s.key, title: s.title, at: a.at, step: a.status === 'ok' && Array.isArray(a.semaine) ? a.semaine[0] : null };
  }).filter((a) => a.step && at - a.at < 14 * DAY);
  const next = c.releases.filter((r) => r.day >= c.today.day).sort((a, b) => a.day.localeCompare(b.day))[0] || null;
  const spotify = [...c.audience].reverse().find((a) => a.spotify != null);
  const active = overview.songs.filter((s) => s.status === 'active');
  return {
    day: c.today.day,
    overview: {
      listeners: spotify ? { value: spotify.spotify, day: spotify.day, source: 'noté à la main (Spotify for Artists)' } : null,
      popularity: auto.tracks.length ? { tracks: auto.tracks.length } : null,
      followers: (() => { const t = [...c.audience].reverse().find((a) => a.tiktok != null); return t ? { value: t.tiktok, day: t.day } : null; })(),
      campaign: { active: active.length, songs: active.map((s) => ({ key: s.key, title: s.title, cover: s.cover, published: s.published, medianViews: s.medianViews, quality: s.quality })) },
      week: { points: c.week.points, kept: c.targets.weekKept, max: c.targets.weekMax, tiktoks: c.week.tiktoks, perWeek: c.week.perWeek, daysOk: c.week.daysOk, daysPast: c.week.daysPast, mode: c.mode.label },
      recent: { measured: c.analysis.baseline.n, medianViews: c.analysis.baseline.views, savesPer1000: c.analysis.baseline.rate },
      release: next ? { title: next.title, day: next.day, inDays: days(c.today.day, next.day) } : null,
    },
    actions: actionsOf({ c, overview, experiments, sync, advice }),
    alerts: alertsOf({ c, overview, sync, auto, tiktok, at }),
    sync, experiments, tiktok: { configured: tiktok.configured, audited: tiktok.audited, accounts: tiktok.accounts, publishes: tiktok.publishes.slice(0, 10), rules: tiktok.rules },
    releasePlan: next ? { title: next.title, day: next.day, steps: releasePlanOf(next, c.today.day) } : null,
    definitions: DEFINITIONS,
  };
}

export function mountConseils(app, { requireUser }) {
  const member = (req, _res, next) => (can(req.user, 'cockpit') ? next() : next(new HttpError(403, 'Le Cockpit est réservé aux membres ONIRIQUE et aux abonnés CLOUD qui ont pris l’option Cockpit.')));
  // L'écran du jour propose aussi les expériences du moment et range celles qui ont fini, comme la liste des expériences.
  app.get('/api/cockpit/guide', requireUser, member, (req, res) => { propose(req.user.id, req.query.tz); settle(req.user.id, req.query.tz); res.json(guideOf(req.user.id, req.query.tz)); });
}
