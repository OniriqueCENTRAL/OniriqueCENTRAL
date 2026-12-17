// La boutique ONIRIQUE sur Discord, d'après le catalogue public du site (/api/catalog), relu toutes les 10 minutes :
// - forum « plugins » : un fil par plugin (fiche, prix, version, lien), créé s'il manque, refait quand la fiche change ;
//   une nouvelle version y est annoncée avec sa note ;
// - salon « boutique » : chaque changement (plugin ajouté ou retiré, prix, soldes, nouvelle version).
// Ce qui a déjà été vu est noté dans STATE_DIR/boutique.json : au tout premier passage, rien n'est annoncé.
// Un serveur sans ces salons n'a rien.
import fs from 'node:fs';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType } from 'discord.js';
import { card, note } from './look.js';

const API = (process.env.ONIRIQUE_API || 'http://127.0.0.1:4850').replace(/\/+$/, '');
const SITE = 'https://onirique.store';
const FILE = `${process.env.STATE_DIR || '/var/lib/onirique-discord-bot'}/boutique.json`;
const EVERY = 10 * 60_000;

const euros = (c) => (c / 100).toLocaleString('fr-FR', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }) + ' €';
const priceText = (p) => (!p.priceCents ? 'Gratuit'
  : p.sale ? `~~${euros(p.priceCents)}~~ **${euros(p.sale.priceCents)}** (${p.sale.label})` : euros(p.priceCents))
  + (p.monthlyCents ? ` · ou ${euros(p.monthlyCents)}/mois` : '');
const url = (p) => `${SITE}/boutique/${encodeURIComponent(p.slug)}`;
const abs = (u) => (u && u.startsWith('/') ? SITE + u : u);
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

// Ce qu'on retient d'un plugin pour voir ce qui a changé.
export const snapshot = (p) => ({ name: p.name, price: p.priceCents, monthly: p.monthlyCents, sale: p.sale?.label || null, version: p.latest?.version || null });

// Les changements entre deux passages, une ligne chacun.
export function changes(before, products) {
  const out = [], now = new Set();
  for (const p of products) {
    now.add(p.slug);
    const a = before[p.slug], b = snapshot(p), name = `[${p.name}](${url(p)})`;
    if (!a) { out.push({ slug: p.slug, kind: 'nouveau', text: `🆕 ${name} arrive dans la boutique : ${priceText(p)}` }); continue; }
    if (a.price !== b.price || a.monthly !== b.monthly) out.push({ slug: p.slug, kind: 'prix', text: `🏷️ ${name} : nouveau prix, ${priceText(p)}` });
    if (!a.sale && b.sale) out.push({ slug: p.slug, kind: 'promo', text: `🔥 ${name} en promo : ${priceText(p)}${p.sale.until ? `, jusqu’au ${p.sale.until}` : ''}` });
    if (a.sale && !b.sale) out.push({ slug: p.slug, kind: 'fin-promo', text: `⌛ ${name} : fin de la promo, ${priceText(p)}` });
    if (b.version && a.version !== b.version) out.push({ slug: p.slug, kind: 'version', text: `⬆️ ${name} passe en **${b.version}**` });
  }
  for (const [slug, a] of Object.entries(before)) if (!now.has(slug)) out.push({ slug, kind: 'retire', text: `🚫 ${a.name} n’est plus en vente` });
  return out;
}

// Le premier message d'un fil du forum : la fiche du plugin.
export function fiche(p) {
  const fields = [{ name: 'Prix', value: priceText(p), inline: true }];
  if (p.latest?.version) fields.push({ name: 'Version', value: p.latest.version, inline: true });
  if (p.platforms?.length) fields.push({ name: 'Systèmes', value: p.platforms.map((x) => (x === 'win' ? 'Windows' : x === 'mac' ? 'Mac' : x)).join(' · '), inline: true });
  const embed = card({ id: `plugin-${p.slug}`, title: p.name, text: clip(`*${p.tagline || ''}*\n\n${p.description || ''}`.trim(), 3500), fields });
  if (p.image) embed.setImage(abs(p.image));
  return {
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(p.priceCents ? 'Voir dans la boutique' : 'Télécharger').setEmoji('🛒').setURL(url(p)))],
  };
}

const load = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return null; } };
const save = (s) => { try { fs.writeFileSync(FILE, JSON.stringify(s)); } catch (e) { console.error('Boutique (état) :', e.message); } };
const find = (guild, type, word) => guild.channels.cache.find((c) => c.type === type && c.name.toLowerCase().includes(word));

// Les catégories du catalogue deviennent les étiquettes du forum (ajoutées si elles manquent).
async function tagsOf(forum, categories) {
  const missing = categories.filter((c) => !forum.availableTags.some((t) => t.name === c.label));
  if (missing.length) forum = await forum.setAvailableTags([...forum.availableTags, ...missing.map((c) => ({ name: c.label }))].slice(0, 20));
  return new Map(categories.map((c) => [c.id, forum.availableTags.find((t) => t.name === c.label)?.id]));
}

async function syncForum(client, forum, catalog, threads, changed) {
  const tags = await tagsOf(forum, catalog.categories);
  for (const p of catalog.products) {
    const content = fiche(p), hash = JSON.stringify(content);
    const appliedTags = p.categories.map((c) => tags.get(c)).filter(Boolean).slice(0, 5);
    const known = threads[p.slug];
    const thread = known && await client.channels.fetch(known.id).catch(() => null);
    if (!thread) {
      const made = await forum.threads.create({ name: clip(p.name, 100), message: content, appliedTags });
      threads[p.slug] = { id: made.id, hash };
      continue;
    }
    if (known.hash !== hash) {
      if (thread.archived) await thread.setArchived(false);
      await (await thread.fetchStarterMessage()).edit(content);
      if (thread.name !== clip(p.name, 100) || String(thread.appliedTags) !== String(appliedTags)) await thread.edit({ name: clip(p.name, 100), appliedTags });
      known.hash = hash;
    }
    if (changed.some((c) => c.slug === p.slug && c.kind === 'version')) {
      await thread.send({ embeds: [note(`⬆️ **Version ${p.latest.version}**${p.latest.notes ? `\n\n${clip(p.latest.notes, 3800)}` : ''}`)] });
    }
  }
}

async function post(channel, catalog, changed) {
  const bySlug = new Map(catalog.products.map((p) => [p.slug, p]));
  for (const c of changed.filter((x) => x.kind === 'nouveau')) await channel.send(fiche(bySlug.get(c.slug)));
  const lines = changed.filter((x) => x.kind !== 'nouveau').map((x) => x.text);
  for (let n = 0; n < lines.length;) {
    let text = '';
    while (n < lines.length && text.length + lines[n].length < 3900) text += (text ? '\n' : '') + lines[n++];
    if (!text) text = clip(lines[n++], 3900);
    await channel.send({ embeds: [card({ id: 'boutique', title: 'Du nouveau dans la boutique', text })] });
  }
}

export async function syncShop(client) {
  const res = await fetch(`${API}/api/catalog`);
  if (!res.ok) throw new Error(`catalogue : ${res.status}`);
  const catalog = await res.json();
  catalog.categories = (catalog.categories || []).filter((c) => c.id !== 'prive');
  const state = load() || { products: null, threads: {} };
  const changed = state.products ? changes(state.products, catalog.products) : [];
  for (const guild of client.guilds.cache.values()) {
    const threads = (state.threads[guild.id] ??= {});
    const forum = find(guild, ChannelType.GuildForum, 'plugins');
    const shop = find(guild, ChannelType.GuildText, 'boutique');
    try {
      if (forum) await syncForum(client, forum, catalog, threads, changed);
      if (shop && changed.length) await post(shop, catalog, changed);
    } catch (e) { console.error(`Boutique (${guild.name}) :`, e.message); }
  }
  state.products = Object.fromEntries(catalog.products.map((p) => [p.slug, snapshot(p)]));
  save(state);
}

export function watchShop(client) {
  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    try { await syncShop(client); } catch (e) { console.error('Boutique :', e.message); }
    busy = false;
  };
  run();
  setInterval(run, EVERY);
  return run;
}
