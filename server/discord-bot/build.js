// Construit le serveur Discord d'après un plan (rôles, catégories, salons, permissions), avec le jeton du bot.
// Lancé depuis un PC par deploy/discord-build.mjs, qui passe le plan par l'entrée standard :
//   node build.js etat       le serveur tel qu'il est, écrit comme un plan (point de départ pour le modifier)
//   node build.js essai      ce que le plan changerait, sans rien toucher
//   node build.js appliquer  applique le plan
//
// Plan (JSON) :
// { "serveur": { "nom": "ONIRIQUE", "icone": "icone.png" },   (icône : chemin à côté du plan, lue par discord-build.mjs)
//   "roles": [ { "name": "Fondateur", "color": "#E5384A", "hoist": true, "mentionable": false, "perms": ["Administrator"] }, … ],
//   "categories": [ { "name": "ACCUEIL", "perms": { "@everyone": { "deny": ["SendMessages"] } },
//                     "channels": [ { "name": "annonces", "type": "text", "topic": "…", "slowmode": 0, "perms": { … } }, … ] } ],
// Un salon avec « "herite": false » ne prend pas les permissions de sa catégorie.
//   "supprimer": { "roles": ["Ancien rôle"], "salons": ["vieux-salon"] } }
// - Les rôles sont rangés dans l'ordre du plan, du plus haut au plus bas, sous le rôle du bot. « @everyone » règle
//   les permissions de base. Un rôle ou un salon déjà là (même nom) est modifié, jamais recréé.
// - Les permissions d'un salon = celles de sa catégorie, puis les siennes par-dessus (rôle par rôle).
// - Noms des permissions : ceux de discord.js (PermissionFlagsBits : ViewChannel, SendMessages, ManageRoles…).
// - Rien n'est supprimé sauf ce que « supprimer » nomme. Ce qui n'est pas dans le plan reste tel quel.
// Les permissions de Discord (mêmes noms que PermissionFlagsBits de discord.js), recopiées pour tourner sans dépendance.
export const PermissionFlagsBits = {
  CreateInstantInvite: 1n, KickMembers: 2n, BanMembers: 4n, Administrator: 8n, ManageChannels: 16n, ManageGuild: 32n,
  AddReactions: 64n, ViewAuditLog: 128n, PrioritySpeaker: 256n, Stream: 512n, ViewChannel: 1024n,
  SendMessages: 2048n, SendTTSMessages: 4096n, ManageMessages: 8192n, EmbedLinks: 16384n, AttachFiles: 32768n,
  ReadMessageHistory: 65536n, MentionEveryone: 131072n, UseExternalEmojis: 262144n, ViewGuildInsights: 524288n,
  Connect: 1048576n, Speak: 2097152n, MuteMembers: 4194304n, DeafenMembers: 8388608n, MoveMembers: 16777216n,
  UseVAD: 33554432n, ChangeNickname: 67108864n, ManageNicknames: 134217728n, ManageRoles: 268435456n,
  ManageWebhooks: 536870912n, ManageEmojisAndStickers: 1073741824n, ManageGuildExpressions: 1073741824n,
  UseApplicationCommands: 2147483648n, RequestToSpeak: 4294967296n, ManageEvents: 8589934592n,
  ManageThreads: 17179869184n, CreatePublicThreads: 34359738368n, CreatePrivateThreads: 68719476736n,
  UseExternalStickers: 137438953472n, SendMessagesInThreads: 274877906944n, UseEmbeddedActivities: 549755813888n,
  ModerateMembers: 1099511627776n, ViewCreatorMonetizationAnalytics: 2199023255552n, UseSoundboard: 4398046511104n,
  CreateGuildExpressions: 8796093022208n, CreateEvents: 17592186044416n, UseExternalSounds: 35184372088832n,
  SendVoiceMessages: 70368744177664n, SetVoiceChannelStatus: 281474976710656n, SendPolls: 562949953421312n,
  UseExternalApps: 1125899906842624n, PinMessages: 2251799813685248n, BypassSlowmode: 4503599627370496n,
};

const TYPES = { text: 0, voice: 2, category: 4, announcement: 5, stage: 13, forum: 15 };
const TYPE_NAMES = Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [v, k]));
const ALL = Object.keys(PermissionFlagsBits);

// Discord écrit les noms de salons texte en minuscules avec des tirets : on compare de la même façon.
const key = (name) => String(name).trim().toLowerCase().replace(/\s+/g, '-');
const bits = (names = []) => names.reduce((b, n) => b | PermissionFlagsBits[n], 0n).toString();
const namesOf = (b) => ALL.filter((n) => (BigInt(b) & PermissionFlagsBits[n]) === PermissionFlagsBits[n] && PermissionFlagsBits[n] !== 0n);
const colorOf = (c) => (c ? parseInt(String(c).replace('#', ''), 16) : 0);
const hex = (n) => (n ? '#' + n.toString(16).padStart(6, '0').toUpperCase() : undefined);

// Tout ce qui cloche dans le plan, avant de toucher à quoi que ce soit.
export function check(plan, roleNames) {
  const errors = [];
  const known = new Set(['@everyone', ...roleNames.map(key), ...(plan.roles || []).map((r) => key(r.name))]);
  const perms = (where, list) => (list || []).forEach((p) => { if (!(p in PermissionFlagsBits)) errors.push(`${where} : permission inconnue « ${p} »`); });
  const over = (where, o) => Object.entries(o || {}).forEach(([role, v]) => {
    if (!known.has(key(role))) errors.push(`${where} : rôle « ${role} » ni dans le plan ni sur le serveur`);
    perms(`${where} / ${role}`, v.allow); perms(`${where} / ${role}`, v.deny);
  });
  const seen = new Set();
  for (const r of plan.roles || []) {
    if (seen.has(key(r.name))) errors.push(`rôle « ${r.name} » en double`);
    seen.add(key(r.name));
    perms(`rôle ${r.name}`, r.perms);
  }
  for (const c of plan.categories || []) {
    over(`catégorie ${c.name}`, c.perms);
    for (const ch of c.channels || []) {
      if (!((ch.type || 'text') in TYPES) || ch.type === 'category') errors.push(`salon ${ch.name} : type inconnu « ${ch.type} »`);
      over(`salon ${ch.name}`, ch.perms);
    }
  }
  return errors;
}

// Le serveur tel qu'il est, au format du plan.
export function exportPlan(state) {
  const roleName = (id) => (id === state.guildId ? '@everyone' : state.roles.find((r) => r.id === id)?.name);
  const perms = (ows) => Object.fromEntries(ows.filter((o) => o.type === 0 && roleName(o.id)).map((o) => {
    const v = {}; const a = namesOf(o.allow), d = namesOf(o.deny);
    if (a.length) v.allow = a; if (d.length) v.deny = d;
    return [roleName(o.id), v];
  }));
  const roles = [...state.roles].filter((r) => !r.managed).sort((a, b) => b.position - a.position).map((r) => {
    const out = { name: r.id === state.guildId ? '@everyone' : r.name };
    if (r.color) out.color = hex(r.color);
    if (r.hoist) out.hoist = true;
    if (r.mentionable) out.mentionable = true;
    out.perms = namesOf(r.permissions);
    return out;
  });
  const byPos = (a, b) => a.position - b.position;
  const channel = (ch, parent) => {
    const out = { name: ch.name, type: TYPE_NAMES[ch.type] || 'text' };
    if (ch.topic) out.topic = ch.topic;
    if (ch.rate_limit_per_user) out.slowmode = ch.rate_limit_per_user;
    if (ch.user_limit) out.userLimit = ch.user_limit;
    // Seulement ce qui diffère de la catégorie.
    const own = perms(ch.permission_overwrites || []), base = parent ? perms(parent.permission_overwrites || []) : {};
    const inherits = Object.entries(base).every(([r, v]) => JSON.stringify(v) === JSON.stringify(own[r]));
    const diff = inherits ? Object.fromEntries(Object.entries(own).filter(([r, v]) => JSON.stringify(v) !== JSON.stringify(base[r]))) : own;
    if (!inherits) out.herite = false;
    if (Object.keys(diff).length) out.perms = diff;
    return out;
  };
  const cats = state.channels.filter((c) => c.type === 4).sort(byPos);
  const loose = state.channels.filter((c) => c.type !== 4 && !c.parent_id).sort(byPos);
  const categories = cats.map((c) => {
    const out = { name: c.name };
    const p = perms(c.permission_overwrites || []);
    if (Object.keys(p).length) out.perms = p;
    out.channels = state.channels.filter((ch) => ch.parent_id === c.id).sort(byPos).map((ch) => channel(ch, c));
    return out;
  });
  if (loose.length) categories.unshift({ name: null, channels: loose.map((ch) => channel(ch, null)) });
  return { roles, categories };
}

// api : { get(path), post(path, body), patch(path, body), del(path) } sur https://discord.com/api/v10.
// dry : rien n'est envoyé, chaque changement est seulement décrit. Rend la liste des changements.
export async function build(plan, api, { guildId, botId, dry = false }) {
  const log = [];
  const roles = await api.get(`/guilds/${guildId}/roles`);
  const channels = await api.get(`/guilds/${guildId}/channels`);
  const errors = check(plan, roles.map((r) => r.name));
  if (errors.length) throw new Error('Plan refusé :\n- ' + errors.join('\n- '));

  // Nom et icône du serveur (l'icône, une image en data:, est renvoyée à chaque passage).
  if (plan.serveur) {
    const g = await api.get(`/guilds/${guildId}`), body = {};
    if (plan.serveur.nom && plan.serveur.nom !== g.name) body.name = plan.serveur.nom;
    if (plan.serveur.icone) body.icon = plan.serveur.icone;
    if (Object.keys(body).length) await (dry ? log.push(`serveur : ${Object.keys(body).join(', ')}`) : api.patch(`/guilds/${guildId}`, body).then(() => log.push(`serveur : ${Object.keys(body).join(', ')}`)));
  }

  const me = await api.get(`/guilds/${guildId}/members/${botId}`);
  const top = Math.max(0, ...roles.filter((r) => me.roles.includes(r.id)).map((r) => r.position));
  // Le bot ne range et ne donne que les rôles strictement sous le sien : à égalité (rôles empilés à la même position),
  // rien ne marche. Un rôle humain au-dessus du bot est normal : il est laissé tel quel.
  const level = roles.filter((r) => !r.managed && r.id !== guildId && r.position === top).map((r) => r.name);
  if (level.length) throw new Error(`Le rôle du bot n'est pas tout en haut (à égalité avec : ${level.slice(0, 5).join(', ')}${level.length > 5 ? '…' : ''}). Sur Discord : Paramètres du serveur › Rôles, glisse le rôle du bot tout en haut, puis relance.`);
  let fake = 0;
  const send = async (what, fn) => { log.push(what); return dry ? { id: `nouveau-${++fake}` } : fn(); };

  // Rôles
  const roleId = new Map([['@everyone', guildId]]);
  for (const r of roles) if (!roleId.has(key(r.name))) roleId.set(key(r.name), r.id);
  const order = [];
  for (const r of plan.roles || []) {
    const body = { name: r.name, permissions: bits(r.perms), color: colorOf(r.color), hoist: !!r.hoist, mentionable: !!r.mentionable };
    const everyone = key(r.name) === '@everyone';
    const cur = everyone ? roles.find((x) => x.id === guildId) : roles.find((x) => key(x.name) === key(r.name) && !x.managed);
    if (everyone) {
      if (cur.permissions !== body.permissions) await send('@everyone : permissions de base', () => api.patch(`/guilds/${guildId}/roles/${guildId}`, { permissions: body.permissions }));
      continue;
    }
    const differs = cur && (cur.permissions !== body.permissions || cur.color !== body.color || cur.hoist !== body.hoist || cur.mentionable !== body.mentionable || cur.name !== body.name);
    if (cur && cur.position >= top) { if (differs) log.push(`⚠️ rôle « ${r.name} » au-dessus du bot : laissé tel quel (monte le rôle du bot tout en haut)`); continue; }
    if (!cur) {
      const made = await send(`rôle créé : ${r.name}`, () => api.post(`/guilds/${guildId}/roles`, body));
      roleId.set(key(r.name), made.id); order.push(made.id);
      continue;
    }
    if (differs) {
      await send(`rôle modifié : ${r.name}`, () => api.patch(`/guilds/${guildId}/roles/${cur.id}`, body));
    }
    order.push(cur.id);
  }
  // Ordre du plan, juste sous le rôle du bot.
  // Les rôles créés ont poussé celui du bot vers le haut : positions relues.
  const now = dry ? roles : await api.get(`/guilds/${guildId}/roles`);
  const topNow = Math.max(0, ...now.filter((r) => me.roles.includes(r.id)).map((r) => r.position));
  const wanted = order.map((id, n) => ({ id, position: topNow - 1 - n })).filter((p) => p.position > 0);
  const pos = (id) => now.find((r) => r.id === id)?.position;
  const misplaced = order.some((id, n) => pos(id) === undefined || (n > 0 && !(pos(order[n - 1]) > pos(id))));
  if (wanted.length && misplaced) await send('rôles rangés dans l’ordre du plan', () => api.patch(`/guilds/${guildId}/roles`, wanted));
  // Discord pose parfois les rôles neufs à la même position que celui du bot : il faut alors le remonter à la main.
  if (!dry && order.length) {
    const after = await api.get(`/guilds/${guildId}/roles`);
    const botTop = Math.max(0, ...after.filter((r) => me.roles.includes(r.id)).map((r) => r.position));
    if (after.some((r) => order.includes(r.id) && r.position >= botTop)) log.push('⚠️ des rôles sont à égalité avec celui du bot : glisse le rôle du bot tout en haut (Paramètres › Rôles), puis relance « appliquer » pour les ranger.');
  }

  // Catégories et salons
  const overwrites = (...layers) => {
    const merged = Object.assign({}, ...layers.map((l) => Object.fromEntries(Object.entries(l || {}).map(([k, v]) => [key(k), v]))));
    return Object.entries(merged).map(([role, v]) => ({ id: roleId.get(role), type: 0, allow: bits(v.allow), deny: bits(v.deny) }))
      .sort((a, b) => a.id.localeCompare(b.id));
  };
  const sameOw = (a = [], b) => JSON.stringify(a.filter((o) => o.type === 0).map(({ id, type, allow, deny }) => ({ id, type, allow, deny })).sort((x, y) => x.id.localeCompare(y.id))) === JSON.stringify(b);
  const used = new Set();
  const find = (name, type) => channels.find((c) => !used.has(c.id) && c.type === type && key(c.name) === key(name));
  const groups = new Map(); // catégories ensemble, puis les salons de chaque catégorie
  const place = (group, id) => { if (!groups.has(group)) groups.set(group, []); groups.get(group).push(id); };
  const upsert = async (spec, type, parentId, ow, label) => {
    const body = { name: spec.name, type, permission_overwrites: ow };
    if (type !== 4) body.parent_id = parentId;
    if (spec.topic !== undefined) body.topic = spec.topic;
    if (spec.slowmode !== undefined) body.rate_limit_per_user = spec.slowmode;
    if (spec.userLimit !== undefined) body.user_limit = spec.userLimit;
    const cur = find(spec.name, type);
    if (!cur) return (await send(`${label} créé : ${spec.name}`, () => api.post(`/guilds/${guildId}/channels`, body))).id;
    used.add(cur.id);
    const sameName = [0, 5, 15].includes(type) ? key(cur.name) === key(body.name) : cur.name === body.name;
    const changed = !sameName
      || (type !== 4 && (cur.parent_id || null) !== (parentId || null))
      || (spec.topic !== undefined && (cur.topic || '') !== spec.topic)
      || (spec.slowmode !== undefined && (cur.rate_limit_per_user || 0) !== spec.slowmode)
      || (spec.userLimit !== undefined && (cur.user_limit || 0) !== spec.userLimit)
      || !sameOw(cur.permission_overwrites, ow);
    const { type: _t, ...patch } = body;
    patch.permission_overwrites = [...ow, ...(cur.permission_overwrites || []).filter((o) => o.type === 1)]; // les réglages d'un membre restent
    if (changed) await send(`${label} modifié : ${spec.name}`, () => api.patch(`/channels/${cur.id}`, patch));
    return cur.id;
  };
  for (const c of plan.categories || []) {
    const parentId = c.name ? await upsert(c, 4, null, overwrites(c.perms), 'catégorie') : null;
    if (parentId) place('catégories', parentId);
    for (const ch of c.channels || []) {
      const type = TYPES[ch.type || 'text'];
      place(parentId || 'sans catégorie', await upsert(ch, type, parentId, ch.herite === false ? overwrites(ch.perms) : overwrites(c.perms, ch.perms), 'salon'));
    }
  }
  // Ordre des salons : celui du plan (Discord range chaque salon dans sa catégorie).
  const current = (id) => channels.find((c) => c.id === id)?.position;
  const ids = [...groups.values()];
  if (ids.some((g) => g.some((id, n) => current(id) === undefined || (n > 0 && !(current(id) > current(g[n - 1])))))) {
    const wantedCh = ids.flatMap((g) => g.map((id, position) => ({ id, position }))).filter((p) => !p.id.startsWith('nouveau-'));
    await send('salons rangés dans l’ordre du plan', () => api.patch(`/guilds/${guildId}/channels`, wantedCh));
  }

  // Suppressions : seulement ce qui est nommé.
  for (const name of plan.supprimer?.salons || []) {
    const cur = channels.find((c) => key(c.name) === key(name) && !used.has(c.id));
    if (cur) { used.add(cur.id); await send(`salon supprimé : ${cur.name}`, () => api.del(`/channels/${cur.id}`)); }
    else log.push(`(salon « ${name} » introuvable, rien à supprimer)`);
  }
  for (const name of plan.supprimer?.roles || []) {
    const cur = roles.find((r) => key(r.name) === key(name) && !r.managed && r.id !== guildId);
    if (cur && cur.position < top) await send(`rôle supprimé : ${cur.name}`, () => api.del(`/guilds/${guildId}/roles/${cur.id}`));
    else log.push(`(rôle « ${name} » introuvable ou au-dessus du bot, pas supprimé)`);
  }
  return log;
}

// Membre et les séparateurs (welcome-rules.js) à toutes les personnes déjà sur le serveur. Il faut l'option
// « Server Members Intent » du bot (portail des développeurs Discord, onglet Bot) pour lire la liste des membres.
export async function giveBase(api, guildId, { dry = false } = {}) {
  const { baseRoles } = await import('./welcome-rules.js');
  const roles = await api.get(`/guilds/${guildId}/roles`);
  const log = [];
  let after = '0';
  for (;;) {
    const page = await api.get(`/guilds/${guildId}/members?limit=1000&after=${after}`);
    for (const m of page) {
      if (m.user.bot) continue;
      const give = baseRoles(roles, m.roles);
      if (!give.length) continue;
      log.push(`${m.user.username} : ${give.map((id) => roles.find((r) => r.id === id).name).join(', ')}`);
      if (!dry) for (const id of give) await api.put(`/guilds/${guildId}/members/${m.user.id}/roles/${id}`);
    }
    if (page.length < 1000) break;
    after = page.at(-1).user.id;
  }
  return log;
}

// Ligne de commande (sur le VPS, jeton dans l'environnement).
if (process.argv[1]?.endsWith('build.js')) {
  const mode = process.argv[2];
  if (!['etat', 'essai', 'appliquer', 'membres'].includes(mode)) { console.error('Usage : node build.js etat|essai|appliquer < plan.json, ou membres'); process.exit(1); }
  const call = (method) => async (path, body) => {
    for (;;) {
      const res = await fetch(`https://discord.com/api/v10${path}`, { method, headers: { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json', 'X-Audit-Log-Reason': 'Construction du serveur (plan ONIRIQUE)' }, body: body && JSON.stringify(body) });
      if (res.status === 429) { const wait = ((await res.json()).retry_after || 1) * 1000; await new Promise((r) => setTimeout(r, wait)); continue; }
      if (!res.ok) throw new Error(`${method} ${path} : ${res.status} ${await res.text()}`);
      return res.status === 204 ? null : res.json();
    }
  };
  const api = { get: call('GET'), post: call('POST'), patch: call('PATCH'), put: call('PUT'), del: call('DELETE') };
  const bot = await api.get('/users/@me');
  const guilds = await api.get('/users/@me/guilds');
  const guildId = process.env.GUILD_ID || (guilds.length === 1 ? guilds[0].id : null);
  if (!guildId) { console.error(`Le bot est sur ${guilds.length} serveur(s) : ${guilds.map((g) => `${g.name} (${g.id})`).join(', ') || 'aucun'}. Précise GUILD_ID.`); process.exit(1); }
  if (mode === 'membres') {
    try {
      const log = await giveBase(api, guildId);
      console.log(log.length ? log.join('\n') : 'Tout le monde a déjà Membre et les séparateurs.');
    } catch (e) {
      console.error(/403|50001/.test(e.message) ? 'Discord refuse la liste des membres : active « Server Members Intent » dans l’onglet Bot du portail des développeurs.' : e.message);
      process.exit(1);
    }
  } else if (mode === 'etat') {
    const state = { guildId, roles: await api.get(`/guilds/${guildId}/roles`), channels: await api.get(`/guilds/${guildId}/channels`) };
    console.log(JSON.stringify(exportPlan(state), null, 2));
  } else {
    const chunks = []; for await (const c of process.stdin) chunks.push(c);
    const plan = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const log = await build(plan, api, { guildId, botId: bot.id, dry: mode === 'essai' });
    console.log(log.length ? log.join('\n') : 'Rien à changer : le serveur suit déjà le plan.');
    if (mode === 'essai' && log.length) console.log('\n(essai : rien n’a été modifié)');
  }
}
