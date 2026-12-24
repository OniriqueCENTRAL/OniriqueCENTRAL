const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const store = require('./store');

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function send(method, route, init = {}) {
  if (typeof route !== 'string' || !route.startsWith('/api/')) throw new ApiError(400, 'Requête invalide.');
  const token = store.token;
  let response;
  try {
    response = await fetch(store.serverUrl + route, {
      method,
      ...init,
      // Le serveur répond avec les versions des plugins faites pour ce système.
      headers: { 'X-Onirique-Platform': process.platform === 'darwin' ? 'mac' : 'win', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
    });
  } catch {
    throw new ApiError(0, `Serveur injoignable (${store.serverUrl}).`);
  }
  if (!response.ok && !(response.status === 304 && init.headers?.['If-None-Match'])) {
    const data = await response.json().catch(() => ({}));
    // twoFactor : le compte a l'A2F, le code de l'application d'authentification est demandé.
    throw Object.assign(new ApiError(response.status, data.error || `Erreur ${response.status}.`), { twoFactor: data.twoFactor === true });
  }
  return response;
}

// Le catalogue est relu chaque minute et change rarement : le serveur répond « inchangé » (304, sans contenu) si son
// étiquette est toujours la bonne (sans le Cache-Control écrit ici, fetch met « no-cache » et le serveur renvoie tout).
let kept = { key: '', etag: '', text: '' };
async function catalog() {
  const key = `${store.serverUrl}|${store.token || ''}`, same = kept.key === key && kept.etag;
  const response = await send('GET', '/api/catalog', { signal: AbortSignal.timeout(30_000), ...(same ? { headers: { 'If-None-Match': kept.etag, 'Cache-Control': 'max-age=0' } } : {}) });
  if (response.status !== 304) kept = { key, etag: response.headers.get('etag') || '', text: await response.text() };
  return JSON.parse(kept.text); // un nouvel objet à chaque fois : l'appelant peut le modifier
}

async function request(method, route, body) {
  if (method === 'GET' && route === '/api/catalog') return catalog();
  // Une lecture sans réponse au bout de 30 s abandonne au lieu de laisser l'écran attendre pour toujours.
  if (method === 'GET') return (await send(method, route, { signal: AbortSignal.timeout(30_000) })).json();
  const response = await send(method, route, body === undefined ? {} : {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return response.json();
}

/** Compte les octets qui passent, pour les barres de progression. */
function meter(total, onProgress) {
  let done = 0, last = 0;
  return new Transform({
    transform(chunk, _encoding, callback) {
      done += chunk.length;
      const t = Date.now();
      if (t - last > 80 || done === total) {
        last = t;
        onProgress(total ? done / total : 0);
      }
      callback(null, chunk);
    },
  });
}

// range { start, end } (octets inclus) : un morceau du fichier seulement.
async function upload(method, route, filePath, contentType, onProgress, range) {
  const size = range ? range.end - range.start + 1 : fs.statSync(filePath).size;
  const body = fs.createReadStream(filePath, range).pipe(meter(size, onProgress));
  const response = await send(method, route, {
    headers: { 'Content-Type': contentType, 'Content-Length': String(size) },
    body: Readable.toWeb(body),
    duplex: 'half',
  });
  return response.json();
}

/** Télécharge vers un fichier et refuse tout contenu dont l'empreinte ne correspond pas. */
async function download(route, target, expected, onProgress) {
  const response = await send('GET', route);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const hash = crypto.createHash('sha256');
  const hashing = new Transform({
    transform(chunk, _encoding, callback) {
      hash.update(chunk);
      callback(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(response.body), meter(expected.size, onProgress), hashing, fs.createWriteStream(target));
    if (hash.digest('hex') !== expected.sha256) throw new ApiError(0, 'Téléchargement corrompu : empreinte incorrecte.');
  } catch (error) {
    fs.rmSync(target, { force: true });
    throw error instanceof ApiError ? error : new ApiError(0, 'Téléchargement interrompu.');
  }
}

module.exports = { ApiError, request, upload, download };
