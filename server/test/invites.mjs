// Pages des invités : cookie d'accès réservé aux rôles ONIRIQUE, vérifié par nginx : node test/invites.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-invites-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '',
  SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test' });

const { createApp } = await import('../src/app.js');
const { run } = await import('../src/db.js');
const { jetonValide, cheminTmdb, lireRssLetterboxd } = await import('../src/invites.js');
const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;

try {
  const reg = await (await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'inv@test.local', password: 'motdepasse1', name: 'Inv' }) })).json();
  const acces = () => fetch(base + '/api/invites/acces', { method: 'POST', headers: { Authorization: `Bearer ${reg.token}` } });
  const verifier = (cookie) => fetch(base + '/api/invites/verifier', { headers: cookie ? { Cookie: cookie } : {} }).then((r) => r.status);

  assert.equal((await fetch(base + '/api/invites/acces', { method: 'POST' })).status, 401, 'sans session, rien');
  assert.equal((await acces()).status, 403, 'un compte ordinaire est refusé');
  run("UPDATE users SET role = 'beta' WHERE email = 'inv@test.local'");
  const r = await acces();
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  assert.match(r.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=None/);
  assert.equal(await verifier(cookie), 204);
  assert.equal(await verifier(), 403, 'sans cookie, refusé');
  assert.equal(await verifier(cookie.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))), 403, 'signature fausse');
  assert.equal(jetonValide(cookie.split('=')[1], Number.MAX_SAFE_INTEGER), false, 'expiré');

  // Scores et données de la page, appelés depuis le cadre isolé avec le cookie.
  const cookies = r.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  assert.match(cookies[1], /Path=\/api\/invites\//);
  const api = (chemin, opts = {}, avec = true) => fetch(base + '/api/invites/morgane' + chemin, { ...opts,
    headers: { 'Content-Type': 'application/json', Origin: 'null', ...(avec ? { Cookie: cookie } : {}) } });
  const pre = await fetch(base + '/api/invites/morgane/scores', { method: 'OPTIONS', headers: { Origin: 'null' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), 'null');
  assert.equal(pre.headers.get('access-control-allow-credentials'), 'true');
  assert.equal((await api('/scores', {}, false)).status, 200, 'lecture libre');
  const poste = (corps, avec) => api('/scores', { method: 'POST', body: JSON.stringify(corps) }, avec);
  assert.equal((await poste({ cle: 'serpent', n: 'MOR', s: 1 }, false)).status, 401, 'écriture : cookie exigé');
  for (const faux of [{ cle: 'te tris', n: 'MOR', s: 1 }, { cle: 'serpent', n: 'mo', s: 1 }, { cle: 'serpent', n: 'MOR', s: '1' },
    { cle: 'serpent', n: 'MOR', s: 1, c: 'x'.repeat(41) }, { cle: 'neuf', n: 'MOR', s: 1, ordre: 'haut' }]) assert.equal((await poste(faux)).status, 400, JSON.stringify(faux));
  let liste = await (await poste({ cle: 'serpent', n: 'MOR', s: 420, c: '#D83C1C' })).json();
  assert.deepEqual(liste.map((x) => [x.n, x.s, x.c]), [['MOR', 420, '#D83C1C']]);
  await poste({ cle: 'serpent', n: 'ABC', s: 900 });
  liste = await (await poste({ cle: 'mines.facile', n: 'AAA', s: 50 })).json();
  liste = await (await poste({ cle: 'mines.facile', n: 'BBB', s: 30 })).json();
  assert.deepEqual(liste.map((x) => x.n), ['BBB', 'AAA'], 'mines : le plus petit gagne');
  await poste({ cle: 'route', n: 'ZZZ', s: 1 });
  await poste({ cle: 'route', n: 'ZZZ', s: 2 });
  assert.equal((await poste({ cle: 'route', n: 'ZZZ', s: 3 })).status, 429, '6 envois par minute au plus');
  // Relais TMDB : chemins listés seulement, cookie exigé, et 503 tant que le serveur n'a pas de clé.
  for (const ok of ['/discover/movie', '/tv/1399', '/movie/27205/watch/providers', '/tv/1399/keywords', '/watch/providers/regions', '/trending/all/week']) assert.equal(cheminTmdb(ok), ok);
  for (const non of ['/account', '/movie/abc', '/movie/1/../../account', '/authentication/token/new', '/discover/movie/x']) assert.equal(cheminTmdb(non), null, non);
  assert.equal((await api('/tmdb/discover/movie', {}, false)).status, 401);
  assert.equal((await api('/tmdb/account')).status, 404);
  assert.equal((await api('/tmdb/discover/movie')).status, 503);
  // Letterboxd : lecture du flux RSS, pseudo vérifié, cookie exigé.
  assert.deepEqual(lireRssLetterboxd('<item><letterboxd:filmTitle>Tom &amp; Jerry</letterboxd:filmTitle><letterboxd:filmYear>2021</letterboxd:filmYear><letterboxd:memberRating>4.5</letterboxd:memberRating><letterboxd:memberLike>Yes</letterboxd:memberLike><letterboxd:watchedDate>2026-12-09</letterboxd:watchedDate><tmdb:movieId>587807</tmdb:movieId></item><item><title>Une liste</title></item><item><letterboxd:filmTitle>X</letterboxd:filmTitle><tmdb:movieId>12</tmdb:movieId></item>'),
    [{ tmdb: 587807, titre: 'Tom & Jerry', annee: '2021', note: 4.5, like: true, vu: '2026-12-09' }, { tmdb: 12, titre: 'X', annee: '', note: null, like: false, vu: '' }]);
  assert.equal((await api('/letterboxd/tom', {}, false)).status, 401);
  assert.equal((await api('/letterboxd/a%20b')).status, 400);
  const tout = await (await api('/scores')).json();
  assert.deepEqual(tout.serpent.map((x) => x.n), ['ABC', 'MOR']);
  assert.deepEqual(tout.flipper, []);
  assert.deepEqual(tout.golf, [], 'golf existe déjà');

  // Nouvelle forme : POST /scores/<tableau>, tableau créé au premier score, un score par initiales.
  // Un deuxième membre, sur une autre IP, pour ne pas buter sur la limite de 6 envois par minute.
  const reg2 = await (await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'inv2@test.local', password: 'motdepasse1', name: 'Inv2' }) })).json();
  run("UPDATE users SET role = 'vip' WHERE email = 'inv2@test.local'");
  const cookie2 = (await fetch(base + '/api/invites/acces', { method: 'POST', headers: { Authorization: `Bearer ${reg2.token}` } }))
    .headers.get('set-cookie').split(';')[0];
  const posteT = (t, corps) => fetch(base + '/api/invites/morgane/scores/' + t, { method: 'POST', body: JSON.stringify(corps),
    headers: { 'Content-Type': 'application/json', Origin: 'null', Cookie: cookie2, 'X-Forwarded-For': '10.0.0.2' } }).then((x) => x.json());
  assert.deepEqual((await posteT('golf', { n: 'MOR', s: 72 })).map((x) => x.s), [72]);
  assert.deepEqual((await posteT('golf', { n: 'MOR', s: 80 })).map((x) => x.s), [72], 'golf : 80 coups ne battent pas 72');
  assert.deepEqual((await posteT('golf', { n: 'MOR', s: 68, c: 'trou en un' })).map((x) => [x.s, x.c]), [[68, 'trou en un']], 'un score par initiales');
  assert.deepEqual((await posteT('labyrinthe', { n: 'AAA', s: 9.5, ordre: 'asc' })).map((x) => x.s), [9.5], 'tableau créé');
  assert.deepEqual((await posteT('labyrinthe', { n: 'BBB', s: 7, ordre: 'desc' })).map((x) => x.n), ['BBB', 'AAA'], 'ordre fixé au premier score');
  assert.ok('labyrinthe' in await (await api('/scores')).json(), 'le nouveau tableau est listé');
  // Top 10 seulement.
  const { db } = await import('../src/db.js');
  for (let i = 0; i < 12; i++) run("INSERT INTO invite_scores (page, cle, n, s, c, d) VALUES ('morgane', 'briques', 'XXX', ?, '', ?)", i, i);
  run("DELETE FROM invite_scores WHERE page = 'morgane' AND cle = 'briques' AND s < 2");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM invite_scores WHERE cle = 'briques'").get().n, 10);

  assert.equal((await api('/donnees/iceberg', {}, false)).status, 401);
  assert.deepEqual(await (await api('/donnees/iceberg')).json(), {}, 'clé inconnue : objet vide');
  assert.equal((await api('/donnees/iceberg', { method: 'PUT', body: JSON.stringify({ notes: ['a', 'b'] }) })).status, 200);
  assert.deepEqual(await (await api('/donnees/iceberg')).json(), { notes: ['a', 'b'] });
  assert.equal((await api('/donnees/' + 'x'.repeat(65))).status, 400);
  assert.equal((await api('/donnees/gros', { method: 'PUT', body: JSON.stringify({ t: 'x'.repeat(70000) }) })).status, 200, '70 Ko passent');
  assert.equal((await api('/donnees/gros', { method: 'PUT', body: JSON.stringify({ t: 'x'.repeat(210000) }) })).status, 413);
  assert.equal((await api('/donnees/liste', { method: 'PUT', body: '[1]' })).status, 400, 'un objet, pas un tableau');
  assert.match((await (await api('/aide')).json()).scores.envoyer, /POST \/api\/invites\/morgane\/scores\/<tableau>/);
  assert.match((await fetch(base + '/api/invites/morgane/scores', { method: 'OPTIONS' })).headers.get('access-control-allow-methods'), /OPTIONS/);
  assert.equal((await fetch(base + '/api/invites/inconnu/scores')).status, 404);
  // Amis : codes, lien dans les deux sens, lecture des seules données « public.* » d'un ami.
  const regAmi = await (await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'ami@test.local', password: 'motdepasse2', name: 'Ami' }) })).json();
  run("UPDATE users SET role = 'vip' WHERE email = 'ami@test.local'");
  const cookieAmi = (await fetch(base + '/api/invites/acces', { method: 'POST', headers: { Authorization: `Bearer ${regAmi.token}` } })).headers.get('set-cookie').split(';')[0];
  const apiAmi = (chemin, opts = {}) => fetch(base + '/api/invites/morgane' + chemin, { ...opts, headers: { 'Content-Type': 'application/json', Origin: 'null', Cookie: cookieAmi } });
  assert.equal((await api('/amis', {}, false)).status, 401);
  const moi = await (await api('/amis')).json();
  assert.match(moi.code, /^[A-Z2-9]{8}$/);
  assert.equal((await (await api('/amis')).json()).code, moi.code, 'le code ne change pas');
  assert.deepEqual(moi.amis, []);
  const lui = await (await apiAmi('/amis')).json();
  assert.equal((await api('/amis', { method: 'POST', body: JSON.stringify({ code: moi.code }) })).status, 400, 'pas son propre code');
  assert.equal((await api('/amis', { method: 'POST', body: JSON.stringify({ code: 'ZZZZZZZZ' }) })).status, 404);
  assert.deepEqual(await (await api('/amis', { method: 'POST', body: JSON.stringify({ code: lui.code.toLowerCase().replace(/(....)/, '$1-') }) })).json(), { id: lui.moi.id, nom: 'Ami' });
  assert.deepEqual((await (await apiAmi('/amis')).json()).amis, [{ id: moi.moi.id, nom: 'Inv' }], 'lien dans les deux sens');
  await apiAmi('/donnees/public.watchlist', { method: 'PUT', body: JSON.stringify({ w: [['movie:1', 'Dune']] }) });
  await apiAmi('/donnees/watchlister', { method: 'PUT', body: JSON.stringify({ secret: 1 }) });
  assert.deepEqual(await (await api(`/amis/${lui.moi.id}/donnees/public.watchlist`)).json(), { w: [['movie:1', 'Dune']] });
  assert.equal((await api(`/amis/${lui.moi.id}/donnees/watchlister`)).status, 403, 'données privées');
  assert.equal((await fetch(base + '/api/invites/morgane/amis/' + lui.moi.id, { method: 'OPTIONS', headers: { Origin: 'null' } })).headers.get('access-control-allow-methods').includes('DELETE'), true);
  assert.equal((await apiAmi(`/amis/${moi.moi.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await api(`/amis/${lui.moi.id}/donnees/public.watchlist`)).status, 403, 'plus amis');
  assert.deepEqual((await (await api('/amis')).json()).amis, []);
  console.log('invites : ok');
} finally {
  server.close();
}
