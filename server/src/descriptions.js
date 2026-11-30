// CE QUE LES DESCRIPTIONS APPRENNENT : les descriptions des comptes TikTok analysés dans l'arborescence de CUT (et celles du membre) sont
// comparées, chaque vidéo à ses voisines dans le temps, par type de vidéo (extrait de film, univers visuel). Il en sort une recette par type :
// guillemets, « Le son : », émojis, nombre de hashtags et lesquels. Cockpit et CUT écrivent leurs descriptions avec. Que des mesures : rien n'est
// inventé, et une recette sans assez de vidéos se replie sur celle de toutes les vidéos.
import { all, get } from './db.js';
import { plain } from './accroches.js';
import { detectFormat, lifts, shrunk, MOUNTED, EMOJIS, emojiFor, tagOf } from './pilotregles.js';

const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : null; };
const parse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
const EMOJI = /\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}])*/gu;
const SON = /\b(?:(?:le|nv|nouveau)\s+)?(?:son|titre)\s*(?:[:«"]|c['’]est)|\ble son\b/i;
const BANNED = /^#(fyp\w*|foryou\w*|pourtoi\w*|viral\w*|tiktok\w*|onirique\w*|foryoupage)$/;

/** Une description découpée : { hook, quote, question, emojis, son, remark, tags, kind }. */
export function readCaption(text) {
  const raw = String(text || ''), tags = [...new Set((raw.toLowerCase().match(/#[\p{L}\p{N}_]+/gu) || []))];
  const body = raw.replace(/#[\p{L}\p{N}_]+/gu, ' ').trim(), m = /^\s*«\s*([^»]+?)\s*»/.exec(body);
  const before = body.split(SON)[0], hook = (m ? m[1] : before.split(/\s{2,}|\n/)[0].replace(EMOJI, '')).trim(), son = SON.test(body);
  const rest = body.replace(m ? m[0] : hook, ' ').replace(EMOJI, ' ').replace(/(?:le\s+)?son\s*:?\s*(?:«[^»]*»|[^\n]{0,40}?(?=\s{2,}|\n|$)|[^\n]{0,32})/i, ' ').replace(/\s+/g, ' ').trim();
  const format = detectFormat({ caption: raw });
  return { hook, quote: !!m, question: /\?/.test(hook), emojis: [...new Set(body.match(EMOJI) || [])].slice(0, 4), son, remark: rest.length >= 14, tags,
    kind: format === MOUNTED[0] ? 'film' : format === MOUNTED[1] ? 'univers' : m ? 'film' : 'autre' };
}
/** Les vidéos de plusieurs comptes ({ handle, mine, videos: [{ text, views, date }] }), lues et comparées à leurs voisines. */
export function readAll(sources, at) {
  const posts = sources.flatMap((s) => [...s.videos].sort((a, b) => (b.date || 0) - (a.date || 0)).map((v, i) => ({ id: `${s.handle}|${i}`, network: 'tiktok', account: s.handle, mine: !!s.mine, views: v.views,
    posted_at: v.date || at - (i + 3) * 864e5, text: String(v.text || ''), ...readCaption(v.text) })));
  const lift = lifts(posts, at);
  return posts.filter((p) => lift.has(p.id) && p.text.trim()).map((p) => ({ ...p, lift: lift.get(p.id) }));
}
/** Ce que change une habitude : { on, effect, n, without }. effect : le rendement avec, divisé par celui sans, mesuré à l'intérieur de chaque compte et de
 *  chaque type (4 vidéos de chaque côté au moins) ; null si personne ne fait les deux. on : à faire ou non (sans mesure nette, ce que font la plupart des comptes). */
export function habit(posts, test) {
  const by = new Map();
  for (const p of posts) { const k = p.account + '|' + p.kind; if (!by.has(k)) by.set(k, [[], []]); by.get(k)[test(p) ? 0 : 1].push(p.lift); } // même compte, même type de vidéo : on compare ce qui se compare
  let sum = 0, weight = 0;
  for (const [a, b] of by.values()) if (a.length >= 4 && b.length >= 4) { const w = Math.min(a.length, b.length); sum += w * Math.log(shrunk(a) / shrunk(b)); weight += w; }
  const effect = weight ? Math.exp(sum / weight) : null, shares = [...by.values()].map(([a, b]) => a.length / (a.length + b.length)), share = shares.reduce((a, b) => a + b, 0) / Math.max(1, shares.length);
  return { on: effect != null && effect >= 1.08 ? true : effect != null && effect <= .92 ? false : share >= .5, effect, n: posts.filter(test).length, without: posts.filter((p) => !test(p)).length };
}
const GENRE = /rap|underground|musi|trap|drill|plug|hood|pop|rock|indie|jersey|rnb|cloud|electro|techno/, STYLE = /^#(film\w*|edit\w*|lowpoly|blender\w*|3d\w*|animation|ps2|stopmotion|claymation)$/;
/** Les hashtags qui servent à n'importe quelle vidéo du type : partagés par deux comptes au moins, ou de genre musical déjà employés par le membre. */
function generalTags(posts) {
  const by = new Map();
  for (const p of posts) for (const t of p.tags) { if (BANNED.test(t)) continue; if (!by.has(t)) by.set(t, { tag: t, xs: [], accounts: new Set(), mine: false }); const x = by.get(t); x.xs.push(p.lift); x.accounts.add(p.account); if (p.mine) x.mine = true; }
  return [...by.values()].filter((x) => x.xs.length >= 3 && (STYLE.test(x.tag) || (GENRE.test(x.tag) && (x.mine || x.accounts.size >= 2))))
    .map((x) => ({ tag: x.tag, n: x.xs.length, lift: shrunk(x.xs), accounts: x.accounts.size })).sort((a, b) => b.lift * (1 + .2 * b.accounts) * Math.min(1, b.n / 6) - a.lift * (1 + .2 * a.accounts) * Math.min(1, a.n / 6));
}
/** Les hashtags qui vont avec un autre (un film et ses acteurs) : « #lamourouf » → ['#adeleexarchopoulos', …]. */
function together(posts) {
  const out = new Map();
  for (const p of posts) for (const a of p.tags) for (const b of p.tags) if (a !== b && !GENRE.test(b) && !STYLE.test(b) && !BANNED.test(b)) { if (!out.has(a)) out.set(a, new Map()); out.get(a).set(b, (out.get(a).get(b) || 0) + 1); }
  return out;
}
const times = (x) => x.toFixed(1).replace('.', ',').replace(',0', '');
/** La recette d'un type de vidéo, et ce qui la justifie. */
function recipe(posts, whole) {
  const habits = { quote: habit(posts, (p) => p.quote), question: habit(posts, (p) => p.question), emoji: habit(posts, (p) => p.emojis.length > 0), son: habit(posts, (p) => p.son), remark: habit(posts, (p) => p.remark) };
  const top = [...posts].sort((a, b) => b.lift - a.lift).slice(0, Math.max(6, Math.ceil(posts.length / 3)));
  const rank = (list) => { const by = new Map(); for (const p of list) for (const e of p.emojis) { if (!by.has(e)) by.set(e, []); by.get(e).push(p.lift); } return [...by].filter(([, xs]) => xs.length >= 2).sort((a, b) => shrunk(b[1]) * Math.min(1, b[1].length / 4) - shrunk(a[1]) * Math.min(1, a[1].length / 4)).map(([e]) => e).slice(0, 6); };
  const names = { quote: 'La phrase entre « »', question: 'Une question', emoji: 'Un émoji', son: '« Le son : titre - artiste »', remark: 'Un mot personnel après (« J’adore ce film »)' };
  const facts = Object.entries(habits).filter(([, h]) => h.effect != null && (h.effect >= 1.08 || h.effect <= .92)).sort((a, b) => Math.abs(Math.log(b[1].effect)) - Math.abs(Math.log(a[1].effect)))
    .map(([k, h]) => `${names[k]} : ${times(h.effect)} fois les vues (${h.n} vidéos avec, ${h.without} sans).`);
  const tags = generalTags(posts), count = Math.max(3, Math.min(5, med(top.map((p) => p.tags.length)) || 4));
  if (tags.length) facts.push('Hashtags qui rendent le mieux : ' + tags.slice(0, 4).map((t) => `${t.tag} (${times(t.lift)} fois, ${t.n} vidéos)`).join(', ') + '.');
  return { n: posts.length, accounts: new Set(posts.map((p) => p.account)).size, quote: habits.quote.on, question: habits.question.on, emoji: habits.emoji.on, son: habits.son.on, remark: habits.remark.on, tagCount: count, length: med(top.map((p) => p.hook.length)),
    tags: (tags.length ? tags : generalTags(whole)).map((t) => t.tag).slice(0, 8), asking: rank(posts.filter((p) => p.question)), saying: rank(posts.filter((p) => !p.question)), facts,
    best: top.slice(0, 3).map((p) => ({ handle: p.account, text: p.text.slice(0, 160), lift: Math.round(p.lift * 10) / 10, views: p.views })) };
}
const ENOUGH = 12;
/** Toutes les recettes : { film, univers, tout, together }. */
export function learnCaptions(sources, at) {
  const posts = readAll(sources, at), of = (kind) => posts.filter((p) => p.kind === kind), tout = recipe(posts, posts);
  const pick = (kind) => { const list = of(kind); return list.length >= ENOUGH ? recipe(list, posts) : { ...tout, quote: kind === 'film', tags: generalTags(list).map((t) => t.tag).concat(tout.tags.filter((t) => !STYLE.test(t))).slice(0, 6), n: list.length, few: true, facts: [], best: [] }; };
  return { film: pick('film'), univers: pick('univers'), tout, together: together(posts) };
}

/** Les comptes analysés dans l'arborescence : la dernière lecture de chacun. */
export function accountSources() {
  const out = new Map();
  for (const r of all("SELECT handle, data FROM cut_accounts WHERE data LIKE '%\"videos\"%' ORDER BY id")) {
    for (const v of parse(r.data, {}).videos || []) {
      const handle = r.handle || (/@([\w.]+)/.exec(v.url || '') || [])[1];
      if (!handle) continue;
      if (!out.has(handle)) out.set(handle, new Map());
      out.get(handle).set(v.id, { text: v.text, views: v.views, date: v.date });
    }
  }
  return [...out].map(([handle, videos]) => ({ handle, videos: [...videos.values()] }));
}
const kept = new Map(); // membre → { key, at, recipes }
/** Les recettes d'un membre : les comptes analysés et ses propres vidéos. Refaites quand un compte est relu, et toutes les heures. */
export function recipesOf(userId, at = Date.now()) {
  const key = JSON.stringify(get('SELECT COUNT(*) AS n, MAX(updated_at) AS at FROM cut_accounts')), k = kept.get(userId);
  if (k && k.key === key && at - k.at < 3600_000 && at >= k.at) return k.recipes;
  const mine = new Map();
  for (const p of all("SELECT url, caption, views, posted_at FROM cockpit_posts WHERE user_id = ? AND network = 'tiktok' AND views IS NOT NULL ORDER BY posted_at DESC LIMIT 300", userId)) {
    const handle = (/@([\w.]+)/.exec(p.url || '') || [])[1] || 'moi';
    if (!mine.has(handle)) mine.set(handle, []);
    mine.get(handle).push({ text: p.caption, views: p.views, date: p.posted_at });
  }
  const recipes = learnCaptions([...accountSources().filter((s) => !mine.has(s.handle)), ...[...mine].map(([handle, videos]) => ({ handle, mine: true, videos }))], at);
  kept.set(userId, { key, at, recipes });
  return recipes;
}
/** Les hashtags d'une œuvre : son dossier, ceux que les autres comptes emploient pour elle (reconnus dans le nom du fichier), et ses acteurs. */
export function workTags(recipes, { folder = '', names = [] }) {
  const flat = names.map((n) => plain(n).replace(/[ *]+/g, '')).join(' '), first = folder ? [tagOf(folder)] : [];
  for (const t of recipes.together.keys()) if (t.length >= 7 && !GENRE.test(t) && !STYLE.test(t) && flat.includes(t.slice(1))) first.push(t);
  const list = [...new Set(first)].slice(0, 2);
  for (const t of list.slice(0, 1)) for (const [b, n] of [...(recipes.together.get(t) || [])].sort((a, b) => b[1] - a[1])) if (n >= 2 && !list.includes(b)) list.push(b);
  return list.slice(0, 3);
}
const pickOf = (list, seed) => { let h = 7; for (const c of String(seed)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return list[h % list.length]; };
/** La description d'une vidéo, écrite avec la recette de son type : la réplique ou la phrase, un émoji d'humeur, « Le son : », les hashtags. */
export function writeCaption({ text, quote = '', emoji = '', title = '', artist = '', kind = 'tout', folder = '', names = [], recipes }) {
  const r = recipes[kind] || recipes.tout, said = quote || text, learned = /\?\s*$/.test(said) ? r.asking : r.saying, mood = emojiFor(said);
  const face = !r.emoji ? '' : learned.includes(mood) ? mood : learned.includes(emoji) ? emoji : learned.length ? pickOf(learned.slice(0, 4), said) : EMOJIS.includes(emoji) ? emoji : mood;
  const work = kind === 'film' ? workTags(recipes, { folder, names }) : [], own = artist ? tagOf(artist) : '';
  // Un hashtag de style (#filmedit…), un de genre musical, puis les suivants.
  const free = r.tags.filter((t) => !work.includes(t)), genre = [...free, ...recipes.tout.tags].find((t) => GENRE.test(t)) || '#rapfr', style = free.find((t) => STYLE.test(t));
  const general = [...new Set([style, genre, ...free].filter(Boolean))], slots = Math.max(style ? 2 : 1, r.tagCount - Math.min(2, work.length) - (own ? 1 : 0));
  const tags = [...new Set([...work.slice(0, 2), ...general.slice(0, slots), ...work.slice(2), own].filter((t) => t && t.length > 2 && !BANNED.test(t)))].slice(0, 5);
  return [`${r.quote ? `« ${said} »` : said}${face ? ' ' + face : ''}`, r.son && title ? `Le son : ${title}${artist ? ' - ' + artist : ''}` : '', tags.join(' ')].filter(Boolean).join('\n');
}
/** Les recettes telles que CUT et le Cockpit les lisent. */
export function publicRecipes(recipes) {
  const trim = ({ n, accounts, few, quote, question, emoji, son, remark, tagCount, tags, asking, saying, facts, best, length }) => ({ n, accounts, few: !!few, quote, question, emoji, son, remark, tagCount, tags, asking, saying, facts, best, length });
  const near = Object.fromEntries([...recipes.together].filter(([t]) => t.length >= 7 && !GENRE.test(t) && !STYLE.test(t)).map(([t, m]) => [t, [...m].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([b]) => b)]).slice(0, 300));
  return { film: trim(recipes.film), univers: trim(recipes.univers), tout: trim(recipes.tout), works: near };
}
