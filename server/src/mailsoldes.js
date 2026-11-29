// Le mail des soldes : le VU-mètre, les prix remisés de toute la boutique (soldes.js) et les abonnements. Choisi dans le
// panel (« Mise en page : soldes »), envoyé comme les autres messages (newsletter.js). Les prix sont ceux du moment.
import { config } from './config.js';
import { all } from './db.js';
import { escapeHtml } from './mailtemplate.js';
import { planSaleOf, salePlugins, SOLDES } from './soldes.js';

const C = { night: '#0D0809', line: '#3A1C20', mist: '#F6EEEE', haze: '#B39A9D', ember: '#D32438', cream: '#F3E2B8', creamLine: '#CDB27C', ink: '#231A14', inkSoft: '#5B4634' };
const FONT = "'Hanken Grotesk','Segoe UI',Helvetica,Arial,sans-serif";
const DISPLAY = "Unbounded,'Arial Black','Segoe UI',Helvetica,Arial,sans-serif";
const euros = (cents) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
const site = config.siteUrl;
const img = (name) => `${site}/assets/mail/bf50/${name}`;
const short = (name) => escapeHtml(name.replace(/^ONIRIQUE\s+/, ''));
const fiche = (p) => `${site}/boutique/${encodeURIComponent(p.slug)}`;

// Mis en avant, avec une image préparée dans site/assets/mail/bf50 : le plus gros, deux rangées de deux, et le rack.
const GRAND = 'vocalbox';
const GRILLE = [['onirique-eclipse', 'onirique-vision'], ['onirique-halo', 'onirique-onecomp']];
const RACK = ['onirique-massif', 'onirique-optobox', 'onirique-weight'];

const prix = (p, size) => `<span style="font:400 15px/1.2 ${FONT};color:${C.haze};text-decoration:line-through;white-space:nowrap">${euros(p.priceCents)}</span>&nbsp; <span style="font:800 ${size}px/1.2 ${DISPLAY};color:${C.mist};white-space:nowrap">${euros(p.sale.priceCents)}</span>`;
const bouton = (label, url, bg = C.ember, color = '#ffffff') => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${bg}" style="border-radius:10px"><a href="${url}" style="display:block;padding:20px 24px;font:800 18px/1.2 ${DISPLAY};color:${color};text-decoration:none;border-radius:10px">${label}</a></td></tr></table>`;
const titre = (t, color = C.mist) => `<h2 style="margin:0;font:800 24px/1.25 ${DISPLAY};color:${color}">${t}</h2>`;
const rangee = (inner, top) => `<tr><td class="px" style="padding:${top}px 28px 0">${inner}</td></tr>`;
const photo = (p, width) => `<a href="${fiche(p)}" style="text-decoration:none"><img src="${img(`${p.slug}.jpg`)}" width="${width}" alt="${escapeHtml(p.name)}" style="display:block;width:100%;height:auto;border:0;border-radius:8px;font:400 15px/1.4 ${FONT};color:${C.haze}"></a>`;
const nom = (p, size) => `<a href="${fiche(p)}" style="font:800 ${size}px/1.2 ${DISPLAY};color:${C.mist};text-decoration:none">${short(p.name)}</a>`;

const carte = (p) => `${photo(p, 260)}<div style="padding:14px 0 0">${nom(p, 18)}</div><div style="padding:8px 0 0">${prix(p, 18)}</div>`;
const grille = (a, b) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td class="col" width="260" valign="top" style="width:260px">${carte(a)}</td><td class="gap" width="24" style="width:24px;font-size:0">&nbsp;</td><td class="col" width="260" valign="top" style="width:260px">${carte(b)}</td></tr></table>`;
const large = (p, size) => `${photo(p, 544)}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:14px 8px 0 0">${nom(p, size)}</td><td align="right" style="padding:14px 0 0">${prix(p, size)}</td></tr></table>`;
const ligne = (p) => `<tr><td style="padding:13px 0;border-bottom:1px solid ${C.line}"><a href="${fiche(p)}" style="font:700 16px/1.2 ${FONT};color:${C.mist};text-decoration:none">${short(p.name)}</a></td>
<td align="right" style="padding:13px 0;border-bottom:1px solid ${C.line};white-space:nowrap"><span style="font:400 14px/1 ${FONT};color:${C.haze};text-decoration:line-through">${euros(p.priceCents)}</span>&nbsp;&nbsp;<span style="font:700 17px/1 ${FONT};color:${C.mist}">${euros(p.sale.priceCents)}</span></td></tr>`;

function formule(p) {
  const sale = planSaleOf(p);
  const par = p.interval === 'year' ? 'an' : 'mois';
  const name = escapeHtml(p.name.replace(/\s*[—-]\s*(annuel|mensuel)\s*$/i, '').replace(/ ONIRIQUE$/, ''));
  return `<tr><td style="padding:14px 8px 14px 0;border-top:1px solid ${C.creamLine};font:700 16px/1.4 ${FONT};color:${C.ink}">${name}<br><span style="font-weight:400;font-size:14px;color:${C.inkSoft}">${sale.periodText}, puis ${euros(p.price_cents)} par ${par}</span></td>
<td align="right" style="padding:14px 0;border-top:1px solid ${C.creamLine};white-space:nowrap;font:400 14px/1.4 ${FONT};color:${C.inkSoft}"><span style="text-decoration:line-through">${euros(p.price_cents)}</span><br><span style="font:800 19px/1.3 ${DISPLAY};color:${C.ink}">${euros(sale.priceCents)}</span> par ${par}</td></tr>`;
}

/** { html, text } du mail des soldes ; null si les soldes sont finies (rien ne part avec des prix périmés). */
export function mailSoldes({ preheader = '', footer = [] }) {
  const plugins = salePlugins();
  if (!plugins.length) return null;
  const par = Object.fromEntries(plugins.map((p) => [p.slug, p]));
  const plans = all(`SELECT * FROM plans WHERE active = 1 AND kind = 'all' ORDER BY interval = 'year' DESC, price_cents DESC`).filter((p) => planSaleOf(p));
  const montres = new Set([GRAND, ...GRILLE.flat(), ...RACK]);
  const reste = plugins.filter((p) => !montres.has(p.slug));
  const rack = RACK.map((slug) => par[slug]).filter(Boolean);
  const grand = par[GRAND];
  const boutique = `${site}/boutique`;
  const remise = `-${SOLDES.remise}\u00a0%`;
  const condition = `Offre valable ${SOLDES.finTexte} (heure de Paris) sur les plugins ONIRIQUE payants et sur le début des abonnements ALL ACCESS et ESSENTIAL. Hors plugins partenaires, abonnement à la carte et plugins au mois. Non cumulable avec un code promo.`;

  const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>Dernier jour : ${remise} sur toute la boutique</title>
<link href="https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;700&family=Unbounded:wght@800&display=swap" rel="stylesheet">
<style>
  body { margin:0; padding:0; background:${C.night}; }
  @media (max-width: 620px) {
    .shell { width:100% !important; }
    .px { padding-left:18px !important; padding-right:18px !important; }
    .col { display:block !important; width:100% !important; padding-bottom:30px !important; }
    .gap { display:none !important; }
    h1 { font-size:28px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${C.night}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.night}">${escapeHtml(preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.night}" style="background:${C.night}">
<tr><td align="center" style="padding:22px 0 44px">
<table role="presentation" class="shell" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px">
<tr><td align="center" style="padding:0 0 16px"><a href="${site}" style="text-decoration:none"><img src="${site}/assets/logo-small.png" width="52" alt="ONIRIQUE" style="display:block;width:52px;height:auto;border:0"></a></td></tr>
<tr><td><a href="${boutique}" style="text-decoration:none"><img src="${img('hero.gif')}" width="600" alt="Black Friday : ${remise}" style="display:block;width:100%;height:auto;border:0;font:800 60px/1.2 ${DISPLAY};color:${C.mist}"></a></td></tr>
${rangee(`<h1 style="margin:0;font:800 34px/1.2 ${DISPLAY};color:${C.mist}">Dernier jour. Toute la boutique à moitié prix.</h1>
<p style="margin:18px 0 26px;font:400 18px/1.55 ${FONT};color:#d9c7c9">Tous les plugins ONIRIQUE et les abonnements sont à ${remise} <strong style="color:${C.mist}">${SOLDES.finTexte}</strong>. À midi pile, les prix remontent.</p>
${bouton(`Tout voir à ${remise}`, boutique)}
<p style="margin:14px 0 0;text-align:center;font:400 15px/1.5 ${FONT};color:${C.haze}">Sans code : la remise s'applique toute seule au paiement.</p>`, 10)}
${grand ? rangee(`${large(grand, 24)}<p style="margin:12px 0 0;font:400 16px/1.5 ${FONT};color:${C.haze}">${escapeHtml(grand.tagline || '')}</p>`, 56) : ''}
${GRILLE.filter(([a, b]) => par[a] && par[b]).map(([a, b]) => rangee(grille(par[a], par[b]), 40)).join('\n')}
${rack.length ? rangee(titre('Le rack rouge'), 52) + rack.map((p) => rangee(large(p, 18), 22)).join('\n') : ''}
${reste.length ? rangee(titre('Et tout le reste aussi'), 56) + rangee(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${reste.map(ligne).join('')}</table>`, 12) : ''}
${plans.length ? rangee(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.cream}" style="background:${C.cream};border-radius:12px"><tr><td style="padding:32px 26px 30px">
${titre(`Les abonnements aussi, à ${remise}`, C.ink)}
<p style="margin:12px 0 20px;font:400 16px/1.5 ${FONT};color:${C.inkSoft}">Avec ALL ACCESS, tu as tous les plugins ONIRIQUE, et les prochains dès leur sortie.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${plans.map(formule).join('')}</table>
<div style="height:16px;line-height:16px;font-size:0">&nbsp;</div>
${bouton('Choisir mon abonnement', `${boutique}#plans`, C.ink, C.cream)}
</td></tr></table>`, 56) : ''}
${rangee(`${titre(`C'est ouvert ${SOLDES.finTexte}. Pas une minute de plus.`)}<div style="height:20px;line-height:20px;font-size:0">&nbsp;</div>${bouton(`Profiter des ${remise}`, boutique)}`, 56)}
<tr><td class="px" align="center" style="padding:44px 28px 0;font:400 13px/1.7 ${FONT};color:${C.haze}">${condition}<br><br>
<a href="${boutique}" style="color:${C.mist}">Boutique</a> &nbsp; <a href="${site}/compte" style="color:${C.mist}">Mon compte</a> &nbsp; <a href="${site}/support" style="color:${C.mist}">Support</a><br>
${footer.map((line) => `<br>${line}`).join('')}</td></tr>
</table>
</td></tr></table>
</body>
</html>`;
  const text = [`Dernier jour : toute la boutique à ${remise}, ${SOLDES.finTexte}.`, "Sans code, la remise s'applique toute seule au paiement.",
    plugins.map((p) => `${p.name} : ${euros(p.sale.priceCents)} au lieu de ${euros(p.priceCents)}`).join('\n'),
    plans.map((p) => `${p.name} : ${euros(planSaleOf(p).priceCents)} ${planSaleOf(p).periodText}, puis ${euros(p.price_cents)}`).join('\n'), boutique, condition].join('\n\n');
  return { html, text };
}
