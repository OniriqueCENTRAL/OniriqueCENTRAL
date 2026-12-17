// Ce que /play comprend : node test.mjs
import assert from 'node:assert/strict';
import { tracksOf } from './tracks.js';

const API = 'http://127.0.0.1:4850';
const reply = (status, body) => async () => ({ ok: status < 400, json: async () => body });
const noYt = () => assert.fail('pas de YouTube ici');

const share = { pass: null, owner: 'Nay', cover: '/api/media/c.png', tracks: [
  { title: 'Un', version: { url: '/api/sounds/audio/1?s=a' } },
  { title: 'Deux', version: { url: '/api/sounds/audio/2?s=b' } },
] };
const pack = await tracksOf('https://onirique.store/ecoute?t=abcdefgh1234', API, { fetch: reply(200, share), ytdlp: noYt });
assert.deepEqual(pack.map((t) => t.url), [`${API}/api/sounds/audio/1?s=a`, `${API}/api/sounds/audio/2?s=b`]);
assert.equal(pack[0].cover, 'https://onirique.store/api/media/c.png');
assert.equal(pack[1].artist, 'Nay');

const file = await tracksOf('https://exemple.fr/sons/mon%20son.mp3', API, { fetch: () => assert.fail('pas d’API'), ytdlp: noYt });
assert.equal(file[0].title, 'mon son.mp3');

// Un nom de son : cherché sur YouTube ; un lien YouTube : passé tel quel à yt-dlp.
let asked;
const yt = async (target) => { asked = target; return [{ id: 'abc', title: 'Jefe', channel: 'Ninho', webpage_url: 'https://www.youtube.com/watch?v=abc' }, { id: 'x', title: '[Deleted video]' }]; };
const search = await tracksOf('  ninho jefe ', API, { ytdlp: yt });
assert.equal(asked, 'ytsearch1:ninho jefe');
assert.deepEqual(search, [{ title: 'Jefe', artist: 'Ninho', cover: 'https://i.ytimg.com/vi/abc/hqdefault.jpg', url: 'https://www.youtube.com/watch?v=abc', yt: true }]);
await tracksOf('https://youtu.be/abc', API, { ytdlp: yt });
assert.equal(asked, 'https://youtu.be/abc');
await tracksOf('https://soundcloud.com/artiste/son', API, { ytdlp: yt });
assert.equal(asked, 'https://soundcloud.com/artiste/son');
await assert.rejects(tracksOf('https://open.spotify.com/track/xyz', API, { ytdlp: noYt }), /nom du son/);
await assert.rejects(tracksOf('introuvable', API, { ytdlp: async () => [] }), /Aucun son trouvé/);

await assert.rejects(tracksOf('   ', API), /nom d’un son/);
await assert.rejects(tracksOf('file:///etc/passwd', API), /https/);
await assert.rejects(tracksOf('https://onirique.store/ecoute?t=abcdefgh1234', API, { fetch: reply(401, { error: 'Ce lien est protégé par un mot de passe.' }) }), /mot de passe/);
await assert.rejects(tracksOf('https://onirique.store/ecoute?t=abcdefgh1234', API, { fetch: reply(200, { tracks: [] }) }), /Aucun titre/);
// Les sorties Spotify : lecture des pages publiques et message d'annonce.
const { releaseFrom, announcement, duration, albumIdsOf } = await import('./releases.js');
const albumHtml = `<meta property="og:description" content="euhZ · single · 2026 · 1 songs"/><meta property="og:image" content="https://i.scdn.co/image/abc"/>
<meta name="music:musician" content="https://open.spotify.com/artist/ART"/><meta name="music:release_date" content="2026-10-16"/>`;
const embedHtml = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: {
  name: 'PARTISANS', subtitle: 'euhZ', trackList: [{ title: 'PARTISANS', subtitle: 'euhZ, BES', duration: 103259 }] } } } } } })}</script>`;
const single = releaseFrom('ALB', 'ART', albumHtml, embedHtml);
assert.deepEqual([single.title, single.type, single.date, single.cover], ['PARTISANS', 'Single', '2026-10-16', 'https://i.scdn.co/image/abc']);
assert.equal(releaseFrom('ALB', 'AUTRE', albumHtml, embedHtml), null); // simple invité : pas annoncé
const msg = announcement(single, { id: 'ART', name: 'euhZ' });
assert.equal(msg.embeds[0].fields.find((f) => f.name === 'Durée').value, '1:43');
assert.equal(msg.embeds[0].fields.find((f) => f.name === 'Sortie').value, '16 octobre 2026');
assert.equal(msg.embeds[0].fields.find((f) => f.name === 'Avec').value, 'euhZ, BES');
assert.equal(msg.components[0].components[0].url, 'https://open.spotify.com/album/ALB');
assert.equal(duration(3_725_000), '1 h 02');
assert.deepEqual(albumIdsOf('<a href="/album/2QFhpFWnxp6hIMHowmb8VG">x</a><a href="/album/2QFhpFWnxp6hIMHowmb8VG">'), ['2QFhpFWnxp6hIMHowmb8VG']);

// Votes /mute et /ban : durées, décompte, liste des mutes.
const { parseDuration, formatDuration, tally, loadMutes, saveMutes, VOTE_COMMANDS } = await import('./vote-rules.js');
assert.equal(parseDuration('10m'), 600_000);
assert.equal(parseDuration(' 1j 30min '), 86_400_000 + 1_800_000);
assert.equal(parseDuration('90'), 5_400_000);
assert.throws(() => parseDuration('30s'), /minimale/);
assert.throws(() => parseDuration('29j'), /maximale/);
assert.throws(() => parseDuration('10x'), /illisible/);
assert.throws(() => parseDuration('10m abc'), /illisible/);
assert.equal(formatDuration(86_400_000 + 3_600_000 + 600_000), '1 j 1 h 10 min');
assert.deepEqual(tally(new Map([['a', true], ['b', true], ['c', true]]), 3), { yes: 3, no: 0, passed: true });
assert.equal(tally(new Map([['a', true], ['b', true]]), 3).passed, false); // pas assez de voix
assert.equal(tally(new Map([['a', true], ['b', true], ['c', true], ['d', false], ['e', false], ['f', false]]), 3).passed, false); // égalité
assert.deepEqual(VOTE_COMMANDS.map((c) => c.name), ['mute', 'ban']);
const { mkdtempSync } = await import('node:fs');
const mutesFile = `${mkdtempSync(`${(await import('node:os')).tmpdir()}/mutes-`)}/mutes.json`;
assert.deepEqual(loadMutes(mutesFile), []);
saveMutes([{ guildId: 'g', userId: 'u', until: 1000 }], mutesFile);
assert.deepEqual(loadMutes(mutesFile), [{ guildId: 'g', userId: 'u', until: 1000 }]);

await import('./build-test.mjs');
console.log('discord-bot : ok');

// Boutique : ce qui change d'un passage à l'autre (boutique.js).
const { changes, snapshot } = await import('./boutique-rules.js');
const plug = (o) => ({ slug: 'eq', name: 'ONIRIQUE EQ', priceCents: 4999, monthlyCents: 999, sale: null, latest: { version: '1.0.0' }, categories: ['mix'], ...o });
const before = { eq: snapshot(plug()), vieux: { name: 'VIEUX' } };
const kinds = (list) => list.map((c) => `${c.slug}:${c.kind}`).sort();
assert.deepEqual(kinds(changes(before, [plug()])), ['vieux:retire']);
assert.deepEqual(kinds(changes(before, [plug({ latest: { version: '1.0.1' }, sale: { label: '-30 %', priceCents: 3499 } }), plug({ slug: 'neuf', name: 'NEUF', priceCents: 0 })])),
  ['eq:promo', 'eq:version', 'neuf:nouveau', 'vieux:retire']);
assert.match(changes({ eq: snapshot(plug()) }, [plug({ priceCents: 5999 })])[0].text, /59,99 €/);
console.log('Boutique : OK');

// /sortie : la plus récente des sorties de l'artiste, présentée comme la dernière (sorties.js).
process.env.STATE_DIR = mkdtempSync(`${(await import('node:os')).tmpdir()}/sorties-`);
const { latestOf, latestMessage, SORTIE_COMMANDS } = await import('./sorties.js');
const vieux = { ...single, id: 'V', date: '2024-01-01' }, neuf = { ...single, id: 'N', date: '2026-12-01' };
assert.equal(latestOf([vieux, null, neuf]).id, 'N');
assert.equal(latestOf([null]), null);
const last = latestMessage(neuf, { id: 'ART', name: 'euhZ' }).embeds[0];
assert.equal(last.author.name, 'Dernière sortie · euhZ');
assert.ok(SORTIE_COMMANDS[0].options[0].choices.some((c) => c.name === 'euhZ'));
console.log('Sorties : OK');

// /ville : le bot inscrit la personne (rôle le plus haut, pas @everyone) et lui montre son code en privé.
const { onVille } = await import('./ville.js');
let sent;
globalThis.fetch = async (url, o) => { sent = { url, body: JSON.parse(o.body) }; return { ok: true, json: async () => ({ code: 'ABC234', slot: [1, 0] }) }; };
let villeReply;
const fakeVille = (role) => ({ guildId: 'G', user: { id: '42', username: 'u', displayAvatarURL: () => 'https://cdn/a.png' },
  member: { displayName: 'Orion', roles: { highest: role } }, reply: async (r) => { villeReply = r; } });
await onVille(fakeVille({ id: 'R', name: 'Admin', color: 0xff5470, hexColor: '#ff5470', position: 5 }), 'http://api');
assert.equal(sent.url, 'http://api/api/ville/code');
assert.deepEqual(sent.body, { id: '42', name: 'Orion', avatar: 'https://cdn/a.png', role: 'Admin', color: '#ff5470', rank: -5 });
assert.ok(villeReply.flags && villeReply.embeds[0].data.description.includes('ABC234'));
await onVille(fakeVille({ id: 'G', name: '@everyone', color: 0, hexColor: '#000000', position: 0 }), 'http://api');
assert.equal(sent.body.role, undefined);
assert.equal(sent.body.rank, 9);
console.log('Ville : OK');
