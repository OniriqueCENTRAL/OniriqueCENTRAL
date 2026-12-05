// Downloader (page downloader) : une vidéo YouTube ou TikTok en MP3, WAV ou MP4, par yt-dlp et FFmpeg sur le serveur.
// Ouvert à tous ; sans compte ou avec un compte gratuit, un téléchargement par minute ; les rôles ONIRIQUE et au-dessus,
// sans limite. Le fichier est fait dans un dossier jetable, envoyé, puis effacé.
// Comme l'outil BPM et tonalité, le blanc du début (sous -60 dB) est retiré, et aussi le bruit de fond qui précède la
// musique (leadIn) : le son démarre sur le premier échantillon.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { HttpError } from './auth.js';

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']);
const MAX_SECONDS = 20 * 60;
const SILENCE = 0.001; // -60 dB, le seuil de l'outil BPM et tonalité
const SCAN_SECONDS = 30; // le blanc se cherche dans les 30 premières secondes
const workDir = path.join(config.dataDir, 'downloader');
const MAX_RUNNING = 3; // un serveur modeste : trois extractions à la fois au plus
const WAIT_MS = 60_000; // sans compte ou compte gratuit : un téléchargement par minute
let running = 0;
const lastStart = new Map(); // compte (u12) ou IP → heure du dernier téléchargement

/** Millisecondes à attendre avant le prochain téléchargement de cette clé ; 0 si c'est permis tout de suite. */
export function waitFor(key, t = Date.now()) {
  const last = lastStart.get(key);
  return last && t - last < WAIT_MS ? WAIT_MS - (t - last) : 0;
}
setInterval(() => { const t = Date.now(); for (const [key, last] of lastStart) if (t - last >= WAIT_MS) lastStart.delete(key); }, WAIT_MS).unref();

/** L'identifiant de la vidéo d'un lien youtube.com / youtu.be ; '' sinon. */
export function youtubeId(raw) {
  let url;
  try { url = new URL(String(raw || '').trim()); } catch { return ''; }
  if (!['http:', 'https:'].includes(url.protocol) || !HOSTS.has(url.hostname.toLowerCase())) return '';
  const id = url.hostname.toLowerCase() === 'youtu.be' ? url.pathname.split('/')[1]
    : url.pathname === '/watch' ? url.searchParams.get('v')
    : (url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/) || [])[1];
  return VIDEO_ID.test(id || '') ? id : '';
}

const TIKTOK_HOSTS = new Set(['tiktok.com', 'www.tiktok.com', 'm.tiktok.com']);
const TIKTOK_SHORT = new Set(['vm.tiktok.com', 'vt.tiktok.com']);
/** L'adresse propre d'une vidéo TikTok (lien complet ou lien court de partage) ; '' sinon. Rebâtie à partir des
 *  seules parties vérifiées : rien d'autre du lien collé n'arrive à yt-dlp. */
export function tiktokUrl(raw) {
  let url;
  try { url = new URL(String(raw || '').trim()); } catch { return ''; }
  const host = url.hostname.toLowerCase();
  if (!['http:', 'https:'].includes(url.protocol)) return '';
  if (TIKTOK_SHORT.has(host)) {
    const code = url.pathname.split('/')[1] || '';
    return /^[A-Za-z0-9]{5,20}$/.test(code) ? `https://${host}/${code}/` : '';
  }
  if (!TIKTOK_HOSTS.has(host)) return '';
  const full = url.pathname.match(/^\/(@[A-Za-z0-9._-]{1,40})\/video\/(\d{5,25})\/?$/);
  if (full) return `https://www.tiktok.com/${full[1]}/video/${full[2]}`;
  const share = url.pathname.match(/^\/t\/([A-Za-z0-9]{5,20})\/?$/);
  return share ? `https://www.tiktok.com/t/${share[1]}/` : '';
}

/** Ce que yt-dlp doit lire pour ce lien : l'adresse et le site ; null si ce n'est ni YouTube ni TikTok. */
export function sourceOf(raw) {
  const id = youtubeId(raw);
  if (id) return { site: 'youtube', url: `https://www.youtube.com/watch?v=${id}` };
  const tiktok = tiktokUrl(raw);
  return tiktok ? { site: 'tiktok', url: tiktok } : null;
}

/** Le nombre d'images (échantillons par voie) avant le premier son, dans du f32le entrelacé à `rate` Hz. Le premier son
 *  est le premier échantillon au-dessus de -60 dB ; mais un bruit de fond (souffle, micro d'un téléphone) dépasse
 *  souvent ce seuil bien avant la musique. Il part aussi quand il est stable, 40 dB sous le plus fort du morceau, et que
 *  la musique en sort d'un coup (12 dB de plus en 10 ms) dans les 3 s : la coupe tombe au début de cette montée. Un
 *  son qui monte peu à peu (fondu, intro douce) est gardé entier. */
export function leadIn(pcm, channels, rate) {
  const x = new Float32Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 4));
  const frames = Math.floor(x.length / channels);
  const level = (i) => { let m = 0; for (let c = 0; c < channels; c++) m = Math.max(m, Math.abs(x[i * channels + c])); return m; };
  let start = 0;
  while (start < frames && level(start) <= SILENCE) start++;
  if (start === frames) return 0; // tout est muet au début : on ne coupe rien
  const step = Math.round(rate * 0.01), peak = (from) => { let m = 0; for (let i = from; i < Math.min(frames, from + step); i++) m = Math.max(m, level(i)); return m; };
  let loudest = 0;
  for (let i = start; i < frames; i++) loudest = Math.max(loudest, level(i));
  const noise = peak(start);
  if (noise > loudest / 100) return start;
  for (let from = start + step; from < Math.min(frames, start + 3 * rate); from += step) {
    const p = peak(from);
    if (p <= noise * 2) continue; // toujours le bruit
    if (p <= noise * 4) return start; // le son monte peu à peu : rien n'est du bruit
    let cut = from;
    while (level(cut) <= noise * 2) cut++;
    while (cut > from - step && level(cut - 1) > noise) cut--;
    return cut;
  }
  return start;
}

/** Un titre de vidéo utilisable comme nom de fichier sur Windows, Mac et dans un DAW. */
export const fileTitle = (title) => String(title || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'YouTube';

const run = (bin, args, options = {}) => new Promise((resolve, reject) => execFile(bin, args,
  { timeout: 8 * 60_000, maxBuffer: 64 * 1024 * 1024, ...options },
  (error, stdout, stderr) => (error ? reject(Object.assign(error, { stderr: String(stderr) })) : resolve(stdout))));

/** Comme run, mais la sortie se lit au fil de l'eau, ligne par ligne : onLine(ligne) rend true pour une ligne qu'il
 *  garde pour lui (la progression), les autres forment la sortie rendue (stdout) et l'erreur (stderr, les 64 derniers ko). */
const runLines = (bin, args, onLine, options = {}) => new Promise((resolve, reject) => {
  const child = spawn(bin, args, { env: options.env || process.env, windowsHide: true });
  let out = '', err = '', killed = false;
  const rest = { out: '', err: '' };
  const keep = (which, line) => {
    if (onLine(line)) return;
    if (which === 'out') out += line + '\n';
    else err = (err + line + '\n').slice(-64 * 1024);
  };
  const feed = (which, chunk) => {
    const lines = (rest[which] + chunk.toString('utf8')).split(/\r?\n|\r/);
    rest[which] = lines.pop();
    for (const line of lines) keep(which, line);
  };
  const timer = setTimeout(() => { killed = true; child.kill('SIGKILL'); }, options.timeout || 8 * 60_000);
  child.stdout.on('data', (chunk) => feed('out', chunk));
  child.stderr.on('data', (chunk) => feed('err', chunk));
  child.on('error', (error) => { clearTimeout(timer); reject(Object.assign(error, { stderr: err })); });
  child.on('close', (code) => {
    clearTimeout(timer);
    for (const which of ['out', 'err']) if (rest[which]) keep(which, rest[which]);
    if (code === 0 && !killed) resolve(out);
    else reject(Object.assign(new Error(`${bin} : code ${code}`), { stderr: err, killed }));
  });
});

// La progression de chaque téléchargement, pour la barre de la page : un numéro tiré au hasard par la page (rien
// d'autre ne le relie à quelqu'un), l'étape (download : la vidéo arrive sur le serveur ; convert : le fichier se
// fabrique ; ready : il part vers la page, qui mesure elle-même la réception) et le pourcentage de l'étape.
const JOB_ID = /^[A-Za-z0-9_-]{8,64}$/;
const jobs = new Map();
const setJob = (id, stage, percent) => {
  if (id) jobs.set(id, { stage, percent: Math.max(0, Math.min(100, Math.round(percent || 0))), t: Date.now() });
};
setInterval(() => { const t = Date.now(); for (const [id, job] of jobs) if (t - job.t > 10 * 60_000) jobs.delete(id); }, 60_000).unref();

// yt-dlp suit les changements de YouTube presque chaque semaine : celui du système (apt) est vite trop vieux. Le serveur
// garde donc la dernière version officielle (GitHub, en HTTPS) dans ses données, rafraîchie une fois par jour, et retombe
// sur celui du système si GitHub ne répond pas. Node sert de moteur JavaScript aux défis de YouTube.
const YTDLP = path.join(config.dataDir, 'yt-dlp');
const YTDLP_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp';
// YouTube refuse l'adresse du serveur (« Sign in to confirm you're not a bot ») : il passe donc par un compte YouTube
// de secours, jamais un compte personnel, dont les cookies (format Netscape) sont posés par onirique-youtube-cookies.
// yt-dlp les rafraîchit lui-même. Sans le fichier, rien ne change.
const YOUTUBE_COOKIES = path.join(config.dataDir, 'youtube-cookies.txt');
let updating = null;
export async function ytdlpCommand() {
  if (process.platform === 'win32') return ['yt-dlp', []]; // la version officielle se lance par python3 : serveur Linux seulement
  const age = (() => { try { return Date.now() - fs.statSync(YTDLP).mtimeMs; } catch { return Infinity; } })();
  if (age > 24 * 3600_000) {
    updating ||= (async () => {
      const response = await fetch(YTDLP_URL, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error('GitHub ' + response.status);
      fs.writeFileSync(YTDLP + '.new', Buffer.from(await response.arrayBuffer()), { mode: 0o755 });
      fs.renameSync(YTDLP + '.new', YTDLP);
    })().catch((error) => console.error('yt-dlp : mise à jour impossible,', error.message)).finally(() => { updating = null; });
    await updating;
  }
  return fs.existsSync(YTDLP) ? [YTDLP, ['--js-runtimes', 'node', '--remote-components', 'ejs:github']] : ['yt-dlp', []];
}

export function mountDownloader(app, { optionalUser, wrap }) {
  // Où en est un téléchargement (la page la demande deux ou trois fois par seconde tant qu'elle attend).
  app.get('/api/downloader/progress/:job', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(JOB_ID.test(req.params.job) && jobs.get(req.params.job) || { stage: null, percent: 0 });
  });

  app.post('/api/downloader/youtube', wrap(async (req, res) => {
    const job = JOB_ID.test(String(req.body?.job || '')) ? String(req.body.job) : null;
    const user = optionalUser(req);
    const free = !user || user.role === 'user'; // ONIRIQUE (vip), partenaires, admins, fondateurs : sans limite
    const key = user ? 'u' + user.id : 'ip:' + req.ip;
    const source = sourceOf(req.body?.url);
    if (!source) throw new HttpError(400, 'Colle un lien YouTube ou TikTok valide.');
    const site = source.site === 'tiktok' ? 'TikTok' : 'YouTube';
    const format = ['wav', 'mp4'].includes(req.body?.format) ? req.body.format : 'mp3';
    const kbps = ['128', '192', '320'].includes(String(req.body?.kbps)) ? String(req.body.kbps) : '320';
    const wait = free ? waitFor(key) : 0;
    if (wait) throw new HttpError(429, `Un téléchargement par minute sans le rôle ONIRIQUE : réessaie dans ${Math.ceil(wait / 1000)} s.`);
    if (running >= MAX_RUNNING) throw new HttpError(429, "Le serveur est occupé par d'autres téléchargements : réessaie dans une minute.");
    running++;
    if (free) lastStart.set(key, Date.now());
    fs.mkdirSync(workDir, { recursive: true });
    const dir = fs.mkdtempSync(path.join(workDir, 'job-'));
    const clean = () => { fs.rm(dir, { recursive: true, force: true }, () => {}); if (job) jobs.delete(job); };
    setJob(job, 'download', 0);
    try {
      // 1. Le flux audio d'origine, sans conversion (un seul encodage, à la fin). En MP4 : la vidéo HD (1080p au plus,
      //    H.264 d'abord, lisible partout) et le son AAC, réunis sans réencodage.
      let title;
      const [bin, extra] = await ytdlpCommand();
      const cookies = source.site === 'youtube' && fs.existsSync(YOUTUBE_COOKIES) ? ['--cookies', YOUTUBE_COOKIES] : [];
      //    TikTok : vidéo et son sont dans le même fichier (H.264 d'abord) ; sa piste « audio » à part est le son original
      //    de la musique, pas forcément celui de la vidéo : l'audio se tire donc de la vidéo elle-même.
      const pick = source.site === 'tiktok' ? ['-f', 'b[vcodec^=h264]/b', '--max-filesize', '1500M']
        : format === 'mp4'
          ? ['-f', 'bv*[height<=1080][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080][ext=mp4]/bv*[height<=1080]+ba',
            '--merge-output-format', 'mp4', '--max-filesize', '1500M']
          : ['-f', 'bestaudio/best'];
      // La progression de yt-dlp, une ligne « ONQP octets-reçus taille taille-estimée » par paquet ; en MP4 YouTube, deux
      // fichiers à la suite (l'image puis le son) : quand les octets repartent de zéro, c'est le second.
      const parts = source.site === 'youtube' && format === 'mp4' ? 2 : 1;
      let part = 0, lastBytes = 0, duration = 0;
      const progress = (line) => {
        const d = line.match(/^ONQD (\S+)/);
        if (d) { duration = parseFloat(d[1]) || 0; return true; }
        const m = line.match(/^ONQP (\S+) (\S+) (\S+)/);
        if (!m) return false;
        const done = Number(m[1]), total = Number(m[2]) || Number(m[3]);
        if (Number.isFinite(done) && total > 0) {
          if (done < lastBytes * 0.5 && part < parts - 1) part++;
          lastBytes = done;
          setJob(job, 'download', (part + Math.min(1, done / total)) / parts * 100);
        }
        return true;
      };
      try {
        title = String(await runLines(bin, [...extra, ...cookies, '--encoding', 'utf-8', '--no-playlist', '--progress', '--newline',
          '--progress-template', 'download:ONQP %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s',
          '--no-warnings', '--no-simulate', '-O', 'ONQD %(duration)s', '-O', '%(title)s',
          '--match-filter', `duration <= ${MAX_SECONDS}`, ...pick, '-o', path.join(dir, 'source.%(ext)s'),
          '--', source.url], progress, { env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })).trim();
      } catch (error) {
        const why = error.stderr || '';
        if (error.killed) throw new HttpError(504, 'Le téléchargement a pris trop de temps.');
        if (/Sign in to confirm|bot/i.test(why)) throw new HttpError(502, `${site} bloque le serveur pour le moment : réessaie plus tard.`);
        if (/Private|unavailable|removed/i.test(why)) throw new HttpError(404, 'Vidéo privée, supprimée ou indisponible.');
        // La raison donnée par yt-dlp (sa ligne ERROR), pour savoir quoi corriger.
        const reason = (why.match(/ERROR:[^\n]*/) || [''])[0].replace(/^ERROR:\s*(\[[^\]]*\]\s*)*/, '').slice(0, 200);
        console.error('yt-dlp :', why.slice(-800));
        throw new HttpError(502, `${site} n'a pas rendu cette vidéo.` + (reason ? ' Raison : ' + reason : ' Réessaie dans un moment.'));
      }
      const got = fs.readdirSync(dir).find((name) => name.startsWith('source.'));
      if (!got) throw new HttpError(422, 'Vidéo trop longue (20 minutes au plus) ou sans piste audio.');
      const input = path.join(dir, got);
      if (format === 'mp4') { // l'image et le son restent tels quels : couper le début décalerait la vidéo
        setJob(job, 'ready', 100);
        res.set({ 'Cache-Control': 'no-store', 'X-Title': encodeURIComponent(title), 'X-Lead-Ms': '0' });
        return res.download(input, `${fileTitle(title)}.mp4`, () => { clean(); running--; });
      }

      // 2. Le blanc du début, mesuré à la fréquence du fichier rendu (48 kHz en WAV, 44,1 kHz en MP3).
      setJob(job, 'convert', 0);
      const rate = format === 'wav' ? 48000 : 44100, channels = 2;
      const head = await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', input, '-t', String(SCAN_SECONDS), '-vn',
        '-ac', String(channels), '-ar', String(rate), '-f', 'f32le', 'pipe:1'], { encoding: 'buffer' });
      const lead = leadIn(head, channels, rate);

      // 3. Le fichier final, coupé à l'échantillon près. Le MP3 garde l'en-tête LAME qui dit aux logiciels d'ignorer
      //    le court silence que tout encodeur MP3 ajoute : il tombe sur la grille dans un DAW.
      const output = path.join(dir, 'out.' + format);
      //    ffmpeg dit où il en est (-progress) : le temps déjà écrit, rapporté à la durée de la vidéo.
      const length = Math.max(1, duration - lead / rate);
      await runLines('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', '-y', '-i', input, '-vn', '-ac', String(channels),
        '-af', `aresample=${rate},atrim=start_sample=${lead},asetpts=PTS-STARTPTS`, '-map_metadata', '-1',
        ...(format === 'mp3' ? ['-c:a', 'libmp3lame', '-b:a', kbps + 'k', '-id3v2_version', '3', '-metadata', `title=${title}`] : ['-c:a', 'pcm_s24le']),
        output], (line) => {
        const t = line.match(/^out_time_(?:us|ms)=(\d+)/);
        if (t && duration > 0) setJob(job, 'convert', Number(t[1]) / 1e6 / length * 100);
        return /^[a-z_]+=/.test(line);
      });
      setJob(job, 'ready', 100);

      res.set({ 'Cache-Control': 'no-store', 'X-Title': encodeURIComponent(title), 'X-Lead-Ms': String(Math.round(lead / rate * 1000)) });
      res.download(output, `${fileTitle(title)}.${format}`, () => { clean(); running--; });
    } catch (error) {
      clean(); running--;
      if (free) lastStart.delete(key); // un téléchargement raté ne compte pas
      throw error;
    }
  }));
}
