// Une vraie adresse par plugin (onirique.store/boutique/<slug>) : la page de la boutique, servie avec le titre, la
// description, l'aperçu et les données produit de ce plugin, pour que chaque plugin existe dans les moteurs de recherche.
// Et le sitemap : les pages du site plus une ligne par plugin en vente.
import fs from 'node:fs';
import { saleOf } from './soldes.js';
import path from 'node:path';
import sharp from 'sharp';
import { config } from './config.js';
import { all, get, RECENT_FIRST } from './db.js';

const esc = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c]);
const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length <= n ? t : t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…'; };
const readSite = (name) => fs.readFileSync(path.join(config.siteDir, name), 'utf8');
const visible = () => all(`SELECT * FROM products WHERE published = 1 AND founders_only = 0 AND beta_only = 0 AND onirique_only = 0 ${RECENT_FIRST}`);

const euros = (cents) => (cents === 0 ? 'Gratuit' : new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100));

/** Les vidéos de la fiche (assets/videos/videos.json), relues seulement quand le fichier change. */
let videos = { at: 0, all: {} };
function videosOf(slug) {
  try {
    const file = path.join(config.siteDir, 'assets/videos/videos.json');
    const at = fs.statSync(file).mtimeMs;
    if (at !== videos.at) videos = { at, all: JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch { return null; }
  const entry = Object.hasOwn(videos.all, slug) ? videos.all[slug] : null;
  const items = Array.isArray(entry) ? entry : entry?.items;
  return items?.length ? { items, foot: entry.foot?.fr, replace: !!entry.replace } : null;
}

/** Largeur et hauteur de l'image d'un plugin, pour lui garder sa place ; une image ne change jamais de nom sans changer de contenu. */
const sizes = new Map();
export async function imageSize(name) {
  if (!name) return null;
  if (!sizes.has(name)) sizes.set(name, await sharp(path.join(config.mediaDir, path.basename(name))).metadata().then((m) => ({ w: m.width, h: m.height }), () => null));
  return sizes.get(name);
}

/** Le contenu de la fiche, déjà dans la page : lisible sans attendre le catalogue, et rien ne saute quand le script reprend la main. */
function fillDetail(html, p, size) {
  const v = videosOf(p.slug);
  const sale = saleOf(p);
  const put = (id, inner) => { html = html.replace(new RegExp(`(<(\\w+)[^>]* id="${id}"[^>]*>)(</\\2>)`), (_all, open, _tag, close) => open + inner + close); };
  const show = (id) => { html = html.replace(new RegExp(`(<\\w+[^>]* id="${id}"[^>]*?) hidden>`), '$1>'); };
  html = html.replace('<section id="list">', '<section id="list" hidden>');
  show('detail');
  put('name', esc(p.name));
  put('tagline', esc(p.tagline));
  put('side-name', esc(p.name));
  put('price', sale ? `<s>${esc(euros(p.price_cents))}</s>${esc(euros(sale.priceCents))}` : esc(euros(p.price_cents ?? 0)));
  put('desc', String(p.description || p.tagline || '').split(/\n{2,}/).map((t) => `<p>${esc(t)}</p>`).join(''));
  if (new RegExp(`"${String(p.slug).replace(/[^\w-]/g, '')}": \\d`).test(html)) show('tabs'); // un onglet Documentation (DOCS, dans la page)
  if (v) {
    put('features', v.items.map((f, i) => `<div class="feature"><div class="media"${f.w && f.h ? ` style="aspect-ratio:${Number(f.w)}/${Number(f.h)}"` : ''}>${f.poster ? `<img src="/assets/videos/${esc(f.poster)}" width="${Number(f.w)}" height="${Number(f.h)}" alt="${esc(f.fr.title)}"${i ? ' loading="lazy"' : ' fetchpriority="high"'}>` : ''}</div><div class="text"><div class="kicker">${esc(f.fr.kicker)}</div><h2>${esc(f.fr.title)}</h2>${f.fr.text.map((t) => `<p>${esc(t)}</p>`).join('')}</div></div>`).join('')
      + (v.foot ? `<p class="foot-note">${esc(v.foot)}</p>` : ''));
    show('features');
    if (v.replace) html = html.replace('<p class="block-title">Le plugin</p>', '<p class="block-title" hidden>Le plugin</p>').replace('<div class="desc" id="desc">', '<div class="desc" id="desc" hidden>');
  } else if (p.image && size) {
    const url = `/api/media/${p.image}`;
    put('demo', `<img class="whole" src="${url}?w=1920" srcset="${[960, 1280, 1920].map((w) => `${url}?w=${w} ${w}w`).join(', ')}" sizes="(max-width: 1120px) 100vw, 760px" width="${size.w}" height="${size.h}" fetchpriority="high" alt="Interface du plugin ${esc(p.name)}">`);
    show('demo');
  }
  return html;
}

/** La page d'un plugin : boutique.html avec sa propre tête (titre, description, canonique, aperçu, JSON-LD) et son contenu. */
export function productPage(p, html = readSite('boutique.html'), size = null) {
  const url = `${config.siteUrl}/boutique/${encodeURIComponent(p.slug)}`;
  const title = `${p.name} — plugin audio · ONIRIQUE`;
  const desc = clip(`${p.tagline || ''} ${p.description || ''}`, 158);
  const image = p.image ? `${config.siteUrl}/api/media/${p.image}` : `${config.siteUrl}/assets/og-image.png`;
  const mac = !!get(`SELECT 1 FROM versions WHERE product_id = ? AND platform = 'mac' AND founders_only = 0`, p.id);
  const ld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'SoftwareApplication', name: p.name, url, image, description: clip(p.description || p.tagline, 500),
      applicationCategory: 'MultimediaApplication', applicationSubCategory: 'Plugin audio VST3',
      operatingSystem: mac ? 'Windows 10, Windows 11, macOS 10.15+' : 'Windows 10, Windows 11 (64 bits)',
      offers: { '@type': 'Offer', price: ((saleOf(p)?.priceCents ?? p.price_cents ?? 0) / 100).toFixed(2), priceCurrency: 'EUR', availability: 'https://schema.org/InStock', url },
      publisher: { '@id': `${config.siteUrl}/#org` } },
    { '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Accueil', item: `${config.siteUrl}/` },
      { '@type': 'ListItem', position: 2, name: 'Boutique', item: `${config.siteUrl}/boutique` },
      { '@type': 'ListItem', position: 3, name: p.name, item: url }] },
  ] };
  const head = `<title>${esc(title)}</title>`;
  return fillDetail(html, p, size)
    // Avant tout script ou feuille de style : les adresses relatives (assets/…) partent de la racine.
    .replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<base href="/">')
    .replace(/<title>[^<]*<\/title>/, head)
    .replace(/(<meta name="description" content=")[^"]*"/, `$1${esc(desc)}"`)
    .replace(/(<link rel="canonical" href=")[^"]*"/, `$1${esc(url)}"`)
    .replace(/(<meta property="og:title" content=")[^"]*"/, `$1${esc(title)}"`)
    .replace(/(<meta property="og:description" content=")[^"]*"/, `$1${esc(desc)}"`)
    .replace(/(<meta property="og:url" content=")[^"]*"/, `$1${esc(url)}"`)
    .replace(/(<meta property="og:image" content=")[^"]*"/, `$1${esc(image)}"`)
    .replace(/\n<meta property="og:image:(width|height)"[^>]*>/g, '')
    // Avec <base href="/">, un lien « #ancre » partirait vers l'accueil : il garde la page du plugin.
    .replace(/href="#/g, `href="/boutique/${esc(encodeURIComponent(p.slug))}#`)
    .replace(/(<link rel="canonical"[^>]*>)/, `$1\n<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`);
}

export function sitemap(base = readSite('sitemap.xml')) {
  // lastmod : la dernière version publiée du plugin, sinon sa mise en vente.
  const day = (p) => new Date(get('SELECT MAX(created_at) AS t FROM versions WHERE product_id = ? AND founders_only = 0', p.id)?.t || p.created_at).toISOString().slice(0, 10);
  const rows = visible().map((p) => `  <url><loc>${config.siteUrl}/boutique/${encodeURIComponent(p.slug)}</loc><lastmod>${day(p)}</lastmod></url>`).join('\n');
  return base.replace('</urlset>', `${rows}\n</urlset>`);
}

export function mountShopPages(app, { wrap }) {
  app.get('/boutique/:slug', wrap(async (req, res) => {
    const p = get('SELECT * FROM products WHERE slug = ? AND published = 1 AND founders_only = 0 AND beta_only = 0 AND onirique_only = 0', String(req.params.slug));
    if (!p) return res.status(404).type('html').send(`<!doctype html><meta charset="utf-8"><title>Plugin introuvable — ONIRIQUE</title><p>Ce plugin n'existe pas ou n'est plus en vente. <a href="/boutique">Voir tous les plugins</a></p>`);
    res.set('Cache-Control', 'no-cache').type('html').send(productPage(p, undefined, videosOf(p.slug) ? null : await imageSize(p.image)));
  }));
  app.get('/sitemap.xml', (_req, res) => res.set('Cache-Control', 'public, max-age=3600').type('application/xml').send(sitemap()));
}
