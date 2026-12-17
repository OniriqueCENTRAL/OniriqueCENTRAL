// Le constructeur de serveur sur un faux Discord en mémoire (lancé par test.mjs).
import assert from 'node:assert/strict';
import { build, exportPlan } from './build.js';

const G = 'g', BOT = 'bot';
// Comme Discord : un salon texte s'écrit en minuscules, avec des tirets.
const named = (c) => { if (c.name && [0, 5, 15].includes(c.type)) c.name = c.name.toLowerCase().replace(/\s+/g, '-'); return c; };
function fakeGuild() {
  let n = 100;
  const s = {
    roles: [{ id: G, name: '@everyone', position: 0, permissions: '0', color: 0, hoist: false, mentionable: false },
      { id: 'r-bot', name: 'ONIRIQUE', position: 2, permissions: '8', color: 0, hoist: false, mentionable: false, managed: true },
      { id: 'r-boss', name: 'Patron', position: 3, permissions: '8', color: 0, hoist: false, mentionable: false },
      { id: 'r-vieux', name: 'Vieux', position: 1, permissions: '0', color: 0, hoist: false, mentionable: false }],
    channels: [{ id: 'c-gen', name: 'général', type: 0, position: 0, parent_id: null,
      permission_overwrites: [{ id: 'u1', type: 1, allow: '1024', deny: '0' }] }],
    calls: 0,
  };
  const api = {
    get: async (p) => {
      if (p === `/guilds/${G}/roles`) return structuredClone(s.roles);
      if (p === `/guilds/${G}/channels`) return structuredClone(s.channels);
      if (p === `/guilds/${G}/members/${BOT}`) return { roles: ['r-bot'] };
      throw new Error(p);
    },
    post: async (p, b) => {
      s.calls++;
      if (p === `/guilds/${G}/roles`) { s.roles.forEach((r) => { if (r.position >= 1) r.position++; }); const r = { id: `r${++n}`, position: 1, ...b }; s.roles.push(r); return r; }
      const c = { id: `c${++n}`, position: s.channels.filter((x) => x.parent_id === (b.parent_id || null)).length + 50, parent_id: b.parent_id || null, ...b };
      s.channels.push(named(c)); return c;
    },
    patch: async (p, b) => {
      s.calls++;
      if (p === `/guilds/${G}/roles`) { b.forEach(({ id, position }) => { s.roles.find((r) => r.id === id).position = position; }); return; }
      if (p === `/guilds/${G}/channels`) { b.forEach(({ id, position }) => { s.channels.find((c) => c.id === id).position = position; }); return; }
      const r = p.match(/roles\/(.+)$/), c = p.match(/channels\/(.+)$/);
      if (r) return Object.assign(s.roles.find((x) => x.id === r[1]), b);
      return named(Object.assign(s.channels.find((x) => x.id === c[1]), b));
    },
    del: async (p) => {
      s.calls++;
      const id = p.split('/').pop();
      s.roles = s.roles.filter((r) => r.id !== id); s.channels = s.channels.filter((c) => c.id !== id);
    },
  };
  return { s, api };
}

const plan = {
  roles: [
    { name: 'Modo', color: '#E5384A', hoist: true, perms: ['ManageMessages', 'MuteMembers', 'ModerateMembers'] },
    { name: 'Membre', perms: ['ViewChannel', 'SendMessages', 'Connect', 'Speak'] },
    { name: '@everyone', perms: [] },
  ],
  categories: [
    { name: 'ACCUEIL', perms: { '@everyone': { allow: ['ViewChannel'], deny: ['SendMessages'] }, Modo: { allow: ['SendMessages'] } },
      channels: [{ name: 'règles', topic: 'À lire avant tout' }, { name: 'annonces', perms: { Membre: { allow: ['AddReactions'] } } }] },
    { name: 'STUDIO', perms: { '@everyone': { deny: ['ViewChannel'] }, Membre: { allow: ['ViewChannel'] } },
      channels: [{ name: 'Général', type: 'text' }, { name: 'Cabine', type: 'voice', userLimit: 4 }, { name: 'modo-only', herite: false, perms: { '@everyone': { deny: ['ViewChannel'] } } }] },
  ],
  supprimer: { roles: ['Vieux', 'Patron'], salons: ['inexistant'] },
};
const opts = { guildId: G, botId: BOT };

// Un plan faux est refusé avant tout changement.
{
  const { s, api } = fakeGuild();
  await assert.rejects(build({ roles: [{ name: 'X', perms: ['VoirTout'] }], categories: [{ name: 'A', perms: { Fantome: {} }, channels: [{ name: 'a', type: 'tableau' }] }] }, api, opts),
    (e) => /VoirTout/.test(e.message) && /Fantome/.test(e.message) && /tableau/.test(e.message));
  assert.equal(s.calls, 0);
}

// L'essai décrit sans rien toucher ; l'application construit ; une seconde passe ne change rien.
{
  const { s, api } = fakeGuild();
  const dry = await build(plan, api, { ...opts, dry: true });
  assert.equal(s.calls, 0);
  assert.ok(dry.includes('rôle créé : Modo') && dry.includes('catégorie créé : ACCUEIL') && dry.includes('salon modifié : Général'), dry.join('\n'));
  const log = await build(plan, api, opts);
  assert.deepEqual(log.filter((l) => !l.startsWith('salons') && !l.startsWith('rôles')), dry.filter((l) => !l.startsWith('salons') && !l.startsWith('rôles')));

  const role = (name) => s.roles.find((r) => r.name === name);
  const ch = (name) => s.channels.find((c) => c.name === name);
  assert.ok(role('Modo').position > role('Membre').position && role('Modo').position < role('ONIRIQUE').position);
  assert.equal(role('Modo').color, 0xE5384A);
  assert.ok(role('Patron'), 'un rôle au-dessus du bot n’est pas supprimé');
  assert.equal(role('Vieux'), undefined);
  // Le salon existant « général » a été repris (pas recréé), rangé dans STUDIO, et l'accès du membre u1 est gardé.
  assert.equal(ch('général').id, 'c-gen');
  assert.equal(ch('général').parent_id, ch('STUDIO').id);
  assert.ok(ch('général').permission_overwrites.some((o) => o.type === 1 && o.id === 'u1'));
  // Permissions : catégorie + salon, et « herite: false » ne prend que les siennes.
  const ow = (c, r) => c.permission_overwrites.find((o) => o.id === role(r).id);
  assert.equal(ow(ch('annonces'), 'Membre').allow, String(1n << 6n));
  assert.ok(ow(ch('annonces'), 'Modo'));
  assert.equal(ch('modo-only').permission_overwrites.length, 1);
  assert.equal(ch('Cabine').user_limit, 4);

  assert.deepEqual(await build(plan, api, opts), ['(salon « inexistant » introuvable, rien à supprimer)', '(rôle « Vieux » introuvable ou au-dessus du bot, pas supprimé)', '(rôle « Patron » introuvable ou au-dessus du bot, pas supprimé)']);

  // Le serveur relu comme plan, réappliqué : rien ne bouge.
  const state = { guildId: G, roles: s.roles, channels: s.channels };
  const again = exportPlan(state);
  const before = s.calls;
  assert.deepEqual(await build(again, api, opts), []);
  assert.equal(s.calls, before);
  assert.equal(again.categories.find((c) => c.name === 'STUDIO').channels.find((c) => c.name === 'modo-only').herite, false);
}
console.log('Constructeur de serveur : ok');

// Captcha et vocaux à soi (welcome-rules.js).
{
  const { challenge, ICONS, roomOverwrites, OWNER } = await import('./welcome-rules.js');
  const { PermissionFlagsBits: P } = await import('./build.js');
  for (let n = 0; n < 200; n++) {
    const { choices, answer } = challenge();
    assert.equal(new Set(choices).size, 5);
    assert.ok(choices.includes(answer) && choices.every((c) => c >= 0 && c < ICONS.length));
  }
  // La catégorie ouvre aux membres : dans le salon créé, personne n'entre sauf la propriétaire ; ses droits à elle restent.
  const ow = roomOverwrites([{ id: 'membre', type: 0, allow: P.ViewChannel | P.Connect, deny: 0n }, { id: 'u9', type: 1, allow: P.Connect, deny: 0n }], 'g', 'moi');
  assert.deepEqual(ow, [
    { id: 'membre', type: 0, allow: P.ViewChannel, deny: P.Connect },
    { id: 'g', type: 0, allow: 0n, deny: P.Connect },
    { id: 'moi', type: 1, allow: OWNER, deny: 0n },
  ]);
  assert.ok(OWNER & P.ManageRoles && OWNER & P.MoveMembers);
}
console.log('Captcha et vocaux à soi : ok');

// Métiers : les rôles entre « ━━ MÉTIERS ━━ » et le séparateur suivant ; l'emoji devant sert d'icône.
{
  const { jobRoles, splitEmoji } = await import('./welcome-rules.js');
  const roles = [['@everyone', 0], ['Membre', 1], ['━━ MEMBRES ━━', 2], ['👂 Auditeur', 3], ['🥁 Beatmaker', 4], ['🎤 Artiste', 5], ['━━ MÉTIERS ━━', 6], ['💎 Pépite', 7]]
    .map(([name, position]) => ({ id: name, name, position }));
  roles.push({ id: 'bot', name: 'Bot', position: 4.5, managed: true });
  assert.deepEqual(jobRoles(roles).map((r) => r.name), ['🎤 Artiste', '🥁 Beatmaker', '👂 Auditeur']);
  assert.deepEqual(jobRoles(roles.filter((r) => !r.name.includes('MÉTIERS'))), []);
  assert.deepEqual(splitEmoji('🎚️ Ingé son'), { emoji: '🎚️', label: 'Ingé son' });
  assert.deepEqual(splitEmoji('Ingé son'), { emoji: null, label: 'Ingé son' });
  assert.deepEqual(splitEmoji('Label / A&R'), { emoji: null, label: 'Label / A&R' });
}
console.log('Métiers : ok');

// Rôles empilés à la position du bot (créés quand il était en bas) : tout est renuméroté, le bot en haut.
{
  const { s, api } = fakeGuild();
  s.roles.forEach((r) => { if (r.id !== G) r.position = 1; });
  await build(plan, api, opts);
  const at = (n) => s.roles.find((r) => r.name === n).position;
  assert.ok(at('ONIRIQUE') > at('Modo') && at('Modo') > at('Membre') && at('Membre') > 0, JSON.stringify(s.roles.map((r) => [r.name, r.position])));
}
// Membre et séparateurs aux présents ; rien en double, et ÉQUIPE seulement pour l'équipe.
{
  const { giveBase } = await import('./build.js');
  const roles = [['g', '@everyone', 0], ['m', 'Membre', 1], ['sm', '━━ MEMBRES ━━', 2], ['a', '🎤 Artiste', 3], ['sj', '━━ MÉTIERS ━━', 4], ['o', '🔥 ONIRIQUE', 5], ['se', '━━ ÉQUIPE ━━', 6]]
    .map(([id, name, position]) => ({ id, name, position }));
  const members = [{ user: { id: '1', username: 'nova' }, roles: [] }, { user: { id: '2', username: 'oni' }, roles: ['o', 'm'] },
    { user: { id: '3', username: 'bot', bot: true }, roles: [] }, { user: { id: '4', username: 'ok' }, roles: ['m', 'sm', 'sj'] }];
  const put = [];
  const api = { get: async (p) => (p.endsWith('/roles') ? roles : members), put: async (p) => put.push(p) };
  assert.deepEqual(await giveBase(api, 'g'), ['nova : Membre, ━━ MÉTIERS ━━, ━━ MEMBRES ━━', 'oni : ━━ MÉTIERS ━━, ━━ MEMBRES ━━, ━━ ÉQUIPE ━━']);
  assert.equal(put.length, 6);
  assert.ok(put.includes('/guilds/g/members/2/roles/se'));
}
console.log('Rôles de base : ok');
