// Serveur ONIRIQUE jetable pour essayer l'appli sur ce PC : base vide dans un dossier temporaire, un compte d'essai
// (droits Cloud, Cockpit et CUT), deux projets, des vidéos CUT dont deux à publier aujourd'hui, et des publications
// passées. Rien ne touche la production.   node serveur-essai.mjs  (port 4851)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const COMPTE = { email: 'essai@test.local', password: 'essai-mobile-1' };
const PORT = Number(process.env.PORT_ESSAI || 4851);
const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-mobile-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '',
  SMTP_HOST: 'test', MAIL_FROM: 'a@test.local', SITE_URL: `http://localhost:${PORT}` });

const { createApp } = await import('../server/src/app.js');
const { run, now, setSetting } = await import('../server/src/db.js');
const { createSession, hashPassword } = await import('../server/src/auth.js');
setSetting('sounds_disk_max', 1); // laisse passer les envois d'essai même si le disque du PC est presque plein
const uid = run(`INSERT INTO users (email, password_hash, name, role, email_verified, created_at) VALUES (?, ?, 'Alex Essai', 'vip', 1, ?)`,
  COMPTE.email, hashPassword(COMPTE.password), now()).lastInsertRowid;
const token = createSession(uid);

// 24 secondes de musique par titre (un arpège sur quatre accords, des temps marqués), et sa forme d'onde.
const SECONDS = 24, RATE = 16000;
const song = (root) => {
  const n = RATE * SECONDS, pcm = new Float32Array(n), chords = [[0, 3, 7], [-4, 0, 3], [-7, -3, 0], [-2, 2, 5]];
  for (let i = 0; i < n; i++) {
    const t = i / RATE, beat = t * 2, chord = chords[Math.floor(t / 3) % 4], note = chord[Math.floor(beat * 2) % 3];
    const f = root * 2 ** (note / 12), env = Math.exp(-((beat * 2) % 1) * 3.2), kick = Math.exp(-(beat % 1) * 18);
    pcm[i] = 0.32 * env * Math.sin(2 * Math.PI * f * t) + 0.12 * Math.sin(2 * Math.PI * (f / 2) * t) + 0.35 * kick * Math.sin(2 * Math.PI * 55 * t * (1 + kick));
    pcm[i] *= Math.min(1, t / 0.5, (SECONDS - t) / 1.5);
  }
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, pcm[i])) * 26000), 44 + i * 2);
  const peaks = Array.from({ length: 300 }, (_, k) => { let m = 0; for (let i = Math.floor((k * n) / 300); i < Math.floor(((k + 1) * n) / 300); i++) m = Math.max(m, Math.abs(pcm[i])); return Math.round(m * 1000) / 1000; });
  return { wav: buf, peaks };
};
// Des paroles calées mot à mot (au format LRC du Cloud).
const stamp = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}`;
const lrc = (lines) => lines.map(([at, text]) => { const words = text.split(' '); return `[${stamp(at)}]` + words.map((w, i) => `<${stamp(at + i * 0.42)}>${w}`).join(' '); }).join('\n');
const asset = (p) => fs.readFileSync(path.join(here, '../site/assets', p));
// Des vidéos du site (dans le dépôt) servent de vidéos CUT.
const clips = ['aether-amount-60s.mp4', 'aether-delta-60s.mp4', 'aether-tons-60s.mp4', 'based-chaine.mp4']
  .map((f) => path.join(here, '../site/assets/videos', f)).filter((f) => fs.existsSync(f));

createApp().listen(PORT, async () => {
  const api = (method, p, body, raw, type = 'application/octet-stream') => fetch(`http://localhost:${PORT}/api${p}`, { method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': raw ? type : 'application/json' }, body: raw || (body && JSON.stringify(body)) })
    .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) console.error(method, p, r.status, d.error); return d; });
  const day = new Date().toLocaleDateString('sv-SE'), roots = [220, 196, 247, 262, 233];

  for (const [title, tracks] of [['Nuit blanche', ['Intro', 'Braise', 'Dernier métro']], ['Sessions de décembre', ['Idée piano', 'Topline v2']]]) {
    const { id } = await api('POST', '/me/sounds/projects', { title });
    for (const t of tracks) {
      const { wav, peaks } = song(roots.shift() || 220);
      const track = await api('POST', `/me/sounds/projects/${id}/tracks?filename=${encodeURIComponent(`${t}.wav`)}`, null, wav);
      const vid = track.versions?.at(-1)?.id ?? track.track?.versions?.at(-1)?.id;
      if (vid) await api('PATCH', `/me/sounds/versions/${vid}`, { peaks, duration: SECONDS });
    }
    if (title === 'Nuit blanche') {
      await api('PUT', `/me/sounds/projects/${id}/cover`, null, asset('cover-cinema.jpg'), 'image/jpeg');
      await api('PUT', `/me/sounds/projects/${id}/background`, null, asset('videos/bloom-mots.mp4'), 'video/mp4');
    }
  }
  let sounds = await api('GET', '/me/sounds');
  for (const v of sounds.projects.flatMap((p) => p.tracks).flatMap((t) => t.versions)) if (!v.peaks?.length) await api('PATCH', `/me/sounds/versions/${v.id}`, { peaks: song(220).peaks });
  const braise = sounds.projects.flatMap((p) => p.tracks).find((t) => t.title === 'Braise');
  await api('PATCH', `/me/sounds/tracks/${braise.id}`, { lyrics: lrc([[0.8, 'La braise sous la cendre'], [3.6, 'J’attends que la nuit tombe'], [6.6, 'Tout ce qu’on a pas dit'],
    [9.6, 'Reste coincé dans ma gorge'], [12.6, 'Je cours après les ombres'], [15.6, 'Le métro gronde sous mes pieds'], [18.6, 'Et la ville me répond'], [21.2, 'Encore une nuit blanche']]) });
  await api('POST', `/me/sounds/tracks/${braise.id}/comments`, { body: 'La caisse claire est trop forte ici', at: 1 });

  const phrases = await api('POST', '/cockpit/phrases', { title: 'Braise', texts: ['La braise sous la cendre', 'J’attends que la nuit tombe', 'Tout ce qu’on a pas dit'] });
  for (const [k, file] of clips.entries()) {
    const ph = phrases[k], q = ph ? `&phrase=${ph.id}&format=${encodeURIComponent('Univers visuel en série')}&day=${day}` : '';
    await api('POST', `/cut/library?name=${encodeURIComponent(ph ? ph.text : 'Clip de la chaîne')}&duration=15&caption=${encodeURIComponent('braise 🔥 #rapfr')}${q}`, null, fs.readFileSync(file));
  }
  // « Braise » en campagne : ses vidéos du jour deviennent celles à publier.
  const songs = (await api('GET', '/cockpit?tz=Europe/Paris')).songs;
  await api('PUT', `/cockpit/morceaux/${encodeURIComponent(songs.find((s) => s.title === 'Braise').key)}?tz=Europe/Paris`, { status: 'active' });
  for (let i = 1; i <= 9; i++) {
    await api('POST', '/cockpit/posts', { network: 'tiktok', postedAt: now() - i * 864e5 + 3600e3, views: [1200, 860, 4300, 650, 2100, 980, 15400, 720, 1300][i - 1],
      hook: ['Personne m’a vu venir', 'Le soir je repense', 'La braise sous la cendre'][i % 3], format: 'Univers visuel en série' });
  }
  // La banque de fonds de CUT, rangée en deux dossiers, et l'atelier allumé (la première visite du pilote crée ses réglages).
  const folders = {};
  for (const name of ['Nuit', 'Studio']) folders[name] = (await api('POST', '/cut/background-folders', { name })).id;
  for (const [name, file, folder] of [['Ville la nuit', 'cover-cinema.jpg', 'Nuit'], ['Néons', 'mail/black-friday-2026.jpg', 'Nuit'], ['Carte', 'mail/carte-onirique.jpg', 'Nuit'],
    ['Fleurs', 'videos/bloom-enhance.mp4', 'Studio'], ['Console', 'videos/enhancer-console.mp4', 'Studio'], ['Vertige', 'videos/vertige-jouer-60.mp4', 'Studio']])
    await api('POST', `/cut/backgrounds?name=${encodeURIComponent(name)}&folder=${folders[folder]}`, null, asset(file));
  await api('GET', '/cockpit/pilot?tz=Europe/Paris');
  console.log(`Serveur d'essai prêt sur http://localhost:${PORT} (compte : ${COMPTE.email})`);
});
