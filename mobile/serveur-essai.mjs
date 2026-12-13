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

// Une seconde de son (une note par titre), pour entendre que la lecture marche.
const wav = (hz) => {
  const rate = 8000, n = rate * 3, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * hz * i) / rate) * Math.min(1, (n - i) / 2000)), 44 + i * 2);
  return b;
};
// Des vidéos du site (dans le dépôt) servent de vidéos CUT.
const clips = ['aether-amount-60s.mp4', 'aether-delta-60s.mp4', 'aether-tons-60s.mp4', 'based-chaine.mp4']
  .map((f) => path.join(here, '../site/assets/videos', f)).filter((f) => fs.existsSync(f));

createApp().listen(PORT, async () => {
  const api = (method, p, body, raw) => fetch(`http://localhost:${PORT}/api${p}`, { method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': raw ? 'application/octet-stream' : 'application/json' }, body: raw || (body && JSON.stringify(body)) })
    .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) console.error(method, p, r.status, d.error); return d; });
  const day = new Date().toLocaleDateString('sv-SE'), hz = [330, 392, 440, 494, 523];

  for (const [title, tracks] of [['Nuit blanche', ['Intro', 'Braise', 'Dernier métro']], ['Sessions de décembre', ['Idée piano', 'Topline v2']]]) {
    const { id } = await api('POST', '/me/sounds/projects', { title });
    for (const t of tracks) await api('POST', `/me/sounds/projects/${id}/tracks?filename=${encodeURIComponent(`${t}.wav`)}`, null, wav(hz.shift() || 440));
  }
  const sounds = await api('GET', '/me/sounds');
  const braise = sounds.projects.flatMap((p) => p.tracks).find((t) => t.title === 'Braise');
  await api('PATCH', `/me/sounds/tracks/${braise.id}`, { lyrics: 'La braise sous la cendre\nJ’attends que la nuit tombe\nTout ce qu’on a pas dit' });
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
  console.log(`Serveur d'essai prêt sur http://localhost:${PORT} (compte : ${COMPTE.email})`);
});
