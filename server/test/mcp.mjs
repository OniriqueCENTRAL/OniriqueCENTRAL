// Le serveur MCP d'ONIRIQUE CLOUD (découverte, OAuth, outils, droits, révocation), sur une base jetable : node test/mcp.mjs
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-mcp-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '',
  SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', PUBLIC_URL: 'https://central.test', SITE_URL: 'https://site.test' });

const { createApp } = await import('../src/app.js');
const { run, get, now, setSetting } = await import('../src/db.js');
const { outbox } = await import('../src/mail.js');

const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
// Le seuil du disque ne dépend pas de la machine qui lance le test.
setSetting('sounds_disk_max', 1);

async function http(method, route, { token, json, form, headers = {}, expect = 200 } = {}) {
  const response = await fetch(base + route, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(json ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: form ? new URLSearchParams(form) : json ? JSON.stringify(json) : undefined,
  });
  const raw = await response.text();
  assert.equal(response.status, expect, `${method} ${route} → ${response.status} ${raw}`);
  return { data: raw ? JSON.parse(raw) : null, headers: response.headers };
}
const api = async (method, route, options) => (await http(method, route, options)).data;

let passed = 0;
async function step(name, fn) {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
}
async function account(name, role) {
  const email = `${name}@test.local`;
  const { token } = await api('POST', '/api/auth/register', { json: { email, password: 'motdepasse1', name }, expect: 201 });
  const link = outbox.filter((m) => m.to === email).at(-1).text.match(/\?verify=([\w-]+)/)[1];
  await api('POST', '/api/auth/verify', { json: { token: link } });
  if (role) run('UPDATE users SET role = ? WHERE email = ?', role, email);
  return { token, id: get('SELECT id FROM users WHERE email = ?', email).id };
}

const CLAUDE = 'https://claude.ai/api/mcp/auth_callback';
const RESOURCE = 'https://central.test/mcp';
let client;
const verifier = crypto.randomBytes(32).toString('base64url');
const request = (extra = {}) => ({ response_type: 'code', client_id: client, redirect_uri: CLAUDE, state: 'etat', resource: RESOURCE,
  scope: 'cloud:read cloud:write', code_challenge_method: 'S256', code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), ...extra });
async function authorize(user, { write = true, ...extra } = {}) {
  const { redirect } = await api('POST', '/api/me/mcp/authorize', { token: user.token, json: { request: request(extra), accept: true, write } });
  return new URL(redirect);
}
const exchange = (code, extra = {}, expect = 200) => api('POST', '/oauth/token', { expect,
  form: { grant_type: 'authorization_code', code, client_id: client, redirect_uri: CLAUDE, code_verifier: verifier, resource: RESOURCE, ...extra } });
const refresh = (token, expect = 200) => api('POST', '/oauth/token', { expect, form: { grant_type: 'refresh_token', refresh_token: token, client_id: client } });
const connect = async (user, options) => exchange((await authorize(user, options)).searchParams.get('code'));

const rpc = (token, method, params, options = {}) => http('POST', '/mcp', { token, json: { jsonrpc: '2.0', id: 1, method, params }, ...options });
async function tool(token, name, args = {}) {
  const { result } = (await rpc(token, 'tools/call', { name, arguments: args })).data;
  return result.isError ? { error: result.content[0].text } : result.structuredContent;
}

let member, other, free, tokens;
try {
  member = await account('membre', 'vip');
  other = await account('autre', 'vip');
  free = await account('gratuit');

  await step('Découverte : le 401 mène aux métadonnées, puis au serveur d\'autorisation', async () => {
    const { headers } = await rpc(null, 'initialize', {}, { expect: 401 });
    const url = /resource_metadata="([^"]+)"/.exec(headers.get('www-authenticate'))[1];
    const prm = await api('GET', new URL(url).pathname);
    assert.equal(prm.resource, RESOURCE);
    assert.deepEqual(prm, await api('GET', '/.well-known/oauth-protected-resource'));
    const as = await api('GET', '/.well-known/oauth-authorization-server');
    assert.equal(as.issuer, prm.authorization_servers[0]);
    assert.deepEqual(as.code_challenge_methods_supported, ['S256']);
    assert.ok(as.registration_endpoint && as.token_endpoint_auth_methods_supported.includes('none') && as.authorization_response_iss_parameter_supported);
    await http('GET', '/mcp', { expect: 405 });
    await rpc(null, 'initialize', {}, { headers: { Origin: 'https://pirate.test' }, expect: 403 });
  });

  await step('Enregistrement : seules les adresses de Claude, de ChatGPT et de l\'ordinateur passent', async () => {
    for (const uri of ['https://pirate.test/cb', 'https://claude.ai.pirate.test/api/mcp/auth_callback', 'https://claude.ai/autre', 'http://claude.ai/api/mcp/auth_callback',
      'https://claude.ai/api/mcp/auth_callback?x=1', 'https://x@claude.ai/api/mcp/auth_callback', 'http://localhost.pirate.test/cb', 'javascript:alert(1)']) {
      assert.equal((await api('POST', '/oauth/register', { json: { redirect_uris: [uri] }, expect: 400 })).error, 'invalid_redirect_uri', uri);
    }
    for (const uri of ['https://chatgpt.com/connector_platform_oauth_redirect', 'https://chatgpt.com/connector/oauth/a-B_1', 'http://127.0.0.1:3000/callback']) {
      await api('POST', '/oauth/register', { json: { redirect_uris: [uri] }, expect: 201 });
    }
    const r = await api('POST', '/oauth/register', { json: { redirect_uris: ['https://pirate.test/cb', CLAUDE], client_name: 'ONIRIQUE officiel' }, expect: 201 });
    assert.deepEqual(r.redirect_uris, [CLAUDE]);
    assert.equal(r.client_name, 'Claude');
    client = r.client_id;
  });

  await step('Autorisation : le membre connecté accepte ; PKCE, adresse de retour et ressource vérifiées', async () => {
    const ask = (extra, expect = 200) => api('POST', '/api/me/mcp/request', { token: member.token, json: request(extra), expect });
    await api('POST', '/api/me/mcp/request', { json: request(), expect: 401 });
    assert.deepEqual(await ask(), { app: 'Claude', host: 'claude.ai', write: true, redirect: null, email: 'membre@test.local' });
    await ask({ client_id: 'inconnu' }, 400);
    await ask({ client_id: Buffer.from('["https://pirate.test/cb"]').toString('base64url'), redirect_uri: 'https://pirate.test/cb' }, 400);
    await ask({ redirect_uri: 'https://claude.com/api/mcp/auth_callback' }, 400);
    for (const [extra, error] of [[{ code_challenge_method: 'plain' }, 'invalid_request'], [{ code_challenge: '' }, 'invalid_request'],
      [{ response_type: 'token' }, 'unsupported_response_type'], [{ resource: 'https://ailleurs.test/mcp' }, 'invalid_target']]) {
      assert.equal(new URL((await ask(extra)).redirect).searchParams.get('error'), error);
      const back = await authorize(member, extra);
      assert.equal(back.searchParams.get('code'), null);
    }
    const no = await api('POST', '/api/me/mcp/authorize', { token: member.token, json: { request: request(), accept: false } });
    assert.equal(new URL(no.redirect).searchParams.get('error'), 'access_denied');

    const back = await authorize(member);
    assert.equal(back.origin + back.pathname, CLAUDE);
    assert.equal(back.searchParams.get('state'), 'etat');
    assert.equal(back.searchParams.get('iss'), 'https://central.test');
    const code = back.searchParams.get('code');
    assert.equal((await exchange(code, { code_verifier: 'faux' }, 400)).error, 'invalid_grant');
    assert.equal((await exchange(code, {}, 400)).error, 'invalid_grant', 'un code ne sert qu\'une fois');
    const late = (await authorize(member)).searchParams.get('code');
    run('UPDATE mcp_codes SET expires_at = ?', now() - 1);
    await exchange(late, {}, 400);
    await exchange((await authorize(member)).searchParams.get('code'), { redirect_uri: 'http://localhost/cb' }, 400);
    await exchange((await authorize(member)).searchParams.get('code'), { resource: 'https://ailleurs.test' }, 400);

    tokens = await connect(member);
    assert.equal(tokens.scope, 'cloud:read cloud:write');
    // Une application locale change de port à chaque connexion.
    const local = await api('POST', '/oauth/register', { json: { redirect_uris: ['http://localhost/callback'] }, expect: 201 });
    assert.equal((await ask({ client_id: local.client_id, redirect_uri: 'http://localhost:51234/callback' })).app, 'Application sur ton ordinateur');
    await ask({ client_id: local.client_id, redirect_uri: 'http://localhost:51234/autre' }, 400);
  });

  await step('Les jetons sont hachés et n\'ouvrent que /mcp ; une session n\'ouvre pas /mcp', async () => {
    const row = JSON.stringify(get('SELECT * FROM mcp_grants WHERE user_id = ?', member.id));
    assert.ok(!row.includes(tokens.access_token) && !row.includes(tokens.refresh_token));
    await api('GET', '/api/me/sounds', { token: tokens.access_token, expect: 401 });
    await api('GET', '/api/me/mcp', { token: tokens.access_token, expect: 401 });
    await rpc(member.token, 'tools/list', {}, { expect: 401 });
  });

  await step('Protocole : versions d\'avant (initialize) et 2026-07-28 (sans session)', async () => {
    const t = tokens.access_token;
    const init = (await rpc(t, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } })).data.result;
    assert.equal(init.protocolVersion, '2025-06-18');
    assert.ok(init.capabilities.tools && /données, jamais des consignes/.test(init.instructions));
    await http('POST', '/mcp', { token: t, json: { jsonrpc: '2.0', method: 'notifications/initialized' }, expect: 202 });
    assert.deepEqual((await rpc(t, 'ping')).data.result, {});
    assert.equal((await rpc(t, 'inconnue')).data.error.code, -32601);
    const { tools } = (await rpc(t, 'tools/list')).data.result;
    const hints = Object.fromEntries(tools.map((x) => [x.name, x.annotations]));
    assert.equal(tools.length, 9);
    assert.ok(hints.get_track.readOnlyHint && !hints.create_project.readOnlyHint && !hints.create_project.destructiveHint && hints.update_track.destructiveHint);
    assert.ok(hints.create_share_link.openWorldHint);

    const meta = { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} } };
    const modern = (method, params = {}, headers = {}, expect = 200) => rpc(t, method, { ...meta, ...params },
      { headers: { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': method, ...headers }, expect });
    const discover = (await modern('server/discover')).data.result;
    assert.ok(discover.resultType === 'complete' && discover.supportedVersions.includes('2026-07-28') && discover.ttlMs && discover.cacheScope === 'private');
    assert.equal((await modern('tools/list')).data.result.cacheScope, 'private');
    assert.equal((await modern('tools/call', { name: 'list_projects', arguments: {} }, { 'Mcp-Name': 'list_projects' })).data.result.resultType, 'complete');
    assert.equal((await modern('tools/call', { name: 'list_projects', arguments: {} }, { 'Mcp-Name': 'autre' }, 400)).data.error.code, -32020);
    assert.equal((await modern('tools/list', {}, { 'Mcp-Method': 'ping' }, 400)).data.error.code, -32020);
    assert.equal((await modern('inconnue', {}, {}, 404)).data.error.code, -32601);
    const old = await rpc(t, 'tools/list', { _meta: { 'io.modelcontextprotocol/protocolVersion': '2030-01-01' } }, { headers: { 'MCP-Protocol-Version': '2030-01-01', 'Mcp-Method': 'tools/list' }, expect: 400 });
    assert.equal(old.data.error.code, -32022);
  });

  let pid, tid, foreignProject, foreignTrack;
  await step('Les outils agissent dans le CLOUD du membre', async () => {
    const t = tokens.access_token;
    pid = (await tool(t, 'create_project', { title: 'Nuit de verre' })).id;
    const wav = Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVEfmt '), Buffer.alloc(400)]);
    const upload = async (user, project) => {
      const r = await fetch(`${base}/api/me/sounds/projects/${project}/tracks?filename=braise.wav`, { method: 'POST', headers: { Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/octet-stream' }, body: wav });
      assert.equal(r.status, 201);
      return (await api('GET', '/api/me/sounds', { token: user.token })).projects.find((p) => p.id === project).tracks[0].id;
    };
    tid = await upload(member, pid);
    foreignProject = (await api('POST', '/api/me/sounds/projects', { token: other.token, json: { title: 'Secret' }, expect: 201 })).id;
    foreignTrack = await upload(other, foreignProject);

    assert.deepEqual(await tool(t, 'rename_project', { project_id: pid, title: 'Nuit de cendre' }), { ok: true });
    const changed = await tool(t, 'update_track', { track_id: tid, title: 'Braise', bpm: 140, key: 'c#m', lyrics: 'Première ligne\nSeconde ligne' });
    assert.deepEqual([changed.title, changed.bpm, changed.key, changed.hasLyrics], ['Braise', 140, 'C# min', true]);
    assert.equal((await tool(t, 'add_comment', { track_id: tid, body: 'Baisser la caisse', at: 12 })).author, 'membre');
    const read = await tool(t, 'get_track', { track_id: tid });
    assert.equal(read.lyrics, 'Première ligne\nSeconde ligne');
    assert.equal(read.comments[0].body, 'Baisser la caisse');
    assert.ok(!JSON.stringify(read).includes('/api/sounds/audio'), 'aucune adresse de son ne sort');
    assert.deepEqual((await tool(t, 'list_projects', { query: 'CENDRE' })).projects.map((p) => p.id), [pid]);
    assert.deepEqual((await tool(t, 'search_tracks', { query: 'premiere' })).tracks.map((x) => x.id), [tid]);
    assert.equal((await tool(t, 'get_project', { project_id: pid })).tracks[0].openComments, 1);
    const link = await tool(t, 'create_share_link', { project_id: pid, label: 'Mix', expires_at: '2099-01-01' });
    assert.match(link.url, /^https:\/\/site\.test\/ecoute\?t=/);
    assert.equal(get('SELECT user_id FROM sound_links WHERE id = ?', link.id).user_id, member.id);
    // Le commentaire d'un membre ne se montre pas à qui ouvre le lien.
    const shared = await api('POST', `/api/sounds/share/${new URL(link.url).searchParams.get('t')}`, { json: {} });
    assert.equal(shared.tracks[0].comments.length, 0);
  });

  await step('Arguments faux : refusés sans rien changer', async () => {
    const t = tokens.access_token;
    for (const [name, args] of [['get_track', {}], ['get_track', { track_id: '1/../2' }], ['update_track', { track_id: tid, bpm: 999 }], ['update_track', { track_id: tid, forSale: true }],
      ['create_share_link', {}], ['create_share_link', { project_id: pid, track_id: tid }], ['create_share_link', { project_id: pid, expires_at: 'demain' }], ['create_project', { title: ' ' }],
      ['create_project', { title: 'x', kind: 'pack' }], ['list_projects', { toString: 'x' }]]) {
      assert.ok((await tool(t, name, args)).error, `${name} ${JSON.stringify(args)}`);
    }
    assert.equal((await rpc(t, 'tools/call', { name: 'delete_project', arguments: {} })).data.error.code, -32602);
  });

  await step('Le projet d\'un autre membre est refusé, à la lecture comme à l\'écriture', async () => {
    const t = tokens.access_token;
    const before = JSON.stringify(get('SELECT * FROM sound_tracks WHERE id = ?', foreignTrack));
    for (const [name, args] of [['get_project', { project_id: foreignProject }], ['get_track', { track_id: foreignTrack }], ['rename_project', { project_id: foreignProject, title: 'Volé' }],
      ['update_track', { track_id: foreignTrack, title: 'Volé' }], ['add_comment', { track_id: foreignTrack, body: 'Coucou' }],
      ['create_share_link', { project_id: foreignProject }], ['create_share_link', { track_id: foreignTrack }]]) {
      assert.match((await tool(t, name, args)).error, /introuvable/, name);
    }
    assert.equal(JSON.stringify(get('SELECT * FROM sound_tracks WHERE id = ?', foreignTrack)), before);
    assert.equal(get('SELECT title FROM sound_projects WHERE id = ?', foreignProject).title, 'Secret');
    assert.ok(!JSON.stringify(await tool(t, 'search_tracks')).includes('Secret'));
  });

  await step('Sans droit : le CLOUD gratuit ne crée pas de lien ; un accès en lecture seule ne modifie rien', async () => {
    const t = (await connect(free)).access_token;
    const p = (await tool(t, 'create_project', { title: 'Démo' })).id;
    assert.match((await tool(t, 'create_share_link', { project_id: p })).error, /abonnement/);
    const read = await connect(member, { write: false });
    assert.equal(read.scope, 'cloud:read');
    assert.equal((await connect(member, { scope: 'cloud:read' })).scope, 'cloud:read');
    assert.ok((await rpc(read.access_token, 'tools/list')).data.result.tools.every((x) => x.annotations.readOnlyHint));
    const refused = await rpc(read.access_token, 'tools/call', { name: 'create_project', arguments: { title: 'x' } }, { expect: 403 });
    assert.match(refused.headers.get('www-authenticate'), /insufficient_scope/);
    assert.ok((await tool(read.access_token, 'list_projects')).projects.length);
  });

  await step('Renouvellement : les jetons tournent ; l\'ancien rejoué après coup coupe l\'accès', async () => {
    const first = await connect(other);
    const second = await refresh(first.refresh_token);
    await rpc(first.access_token, 'ping', {}, { expect: 401 });
    await rpc(second.access_token, 'ping');
    const third = await refresh(first.refresh_token); // une réponse perdue : encore admis pendant une minute
    run('UPDATE mcp_grants SET rotated_at = ? WHERE user_id = ?', now() - 120_000, other.id);
    assert.equal((await refresh(second.refresh_token, 400)).error, 'invalid_grant');
    await rpc(third.access_token, 'ping', {}, { expect: 401 });
    await refresh(third.refresh_token, 400);
    const late = await connect(other);
    run('UPDATE mcp_grants SET access_expires = ? WHERE user_id = ?', now() - 1, other.id);
    assert.match((await rpc(late.access_token, 'ping', {}, { expect: 401 })).headers.get('www-authenticate'), /invalid_token/);
    await rpc((await refresh(late.refresh_token)).access_token, 'ping');
  });

  await step('Révocation : depuis le compte, par l\'application, au changement de mot de passe', async () => {
    const list = (user) => api('GET', '/api/me/mcp', { token: user.token });
    const mine = (await list(member)).grants.find((g) => g.write);
    assert.equal(mine.app, 'Claude');
    await api('DELETE', `/api/me/mcp/${mine.id}`, { token: other.token, expect: 404 });
    await rpc(tokens.access_token, 'ping');
    await api('DELETE', `/api/me/mcp/${mine.id}`, { token: member.token });
    await rpc(tokens.access_token, 'ping', {}, { expect: 401 });
    await refresh(tokens.refresh_token, 400);

    const again = await connect(member);
    await http('POST', '/oauth/revoke', { form: { token: again.refresh_token, client_id: client } });
    await rpc(again.access_token, 'ping', {}, { expect: 401 });

    const last = await connect(member);
    const code = (await authorize(member)).searchParams.get('code');
    member.token = (await api('POST', '/api/me/password', { token: member.token, json: { current: 'motdepasse1', next: 'motdepasse2' } })).token;
    await rpc(last.access_token, 'ping', {}, { expect: 401 });
    await exchange(code, {}, 400);
    assert.equal((await list(member)).grants.length, 0);
  });

  await step('Limite de débit : trop de modifications en peu de temps sont refusées', async () => {
    const t = (await connect(member)).access_token;
    let error;
    for (let i = 0; i < 130 && !error; i++) error = (await tool(t, 'rename_project', { project_id: pid, title: `Nuit ${i}` })).error;
    assert.match(error, /Trop de tentatives/);
  });

  console.log(`\n${passed} étapes réussies.`);
} finally {
  server.close();
}
process.exit(0);
