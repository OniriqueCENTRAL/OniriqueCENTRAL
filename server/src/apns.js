// Les notifications de l'application iPhone : le serveur les remet à Apple (APNs), qui les porte jusqu'au téléphone.
// Réglé par onirique-notifs (deploy/) : la clé « Apple Push Notifications service » de l'équipe, dans
// keys/apple-push.p8, et son identifiant. Sans elle, l'iPhone ne reçoit rien et le reste marche comme avant.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http2 from 'node:http2';
import path from 'node:path';
import { config } from './config.js';
import { db, get, all, run, now } from './db.js';

db.exec(`
CREATE TABLE IF NOT EXISTS ios_devices (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  env        TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
`);

const keyPath = () => path.join(config.keysDir, 'apple-push.p8');
export const apnsReady = () => Boolean(config.appleTeamId && config.applePushKeyId && fs.existsSync(keyPath()));

// Un téléphone de plus pour ce membre. Le jeton change de compte si quelqu'un d'autre se connecte sur le même iPhone.
export function addIosDevice(userId, token, env) {
  if (get('SELECT COUNT(*) AS n FROM ios_devices WHERE user_id = ? AND token != ?', userId, token).n >= 10) {
    run('DELETE FROM ios_devices WHERE token = (SELECT token FROM ios_devices WHERE user_id = ? ORDER BY created_at LIMIT 1)', userId);
  }
  run(`INSERT INTO ios_devices (token, user_id, env, created_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (token) DO UPDATE SET user_id = excluded.user_id, env = excluded.env`, token, userId, env, now());
}
export const removeIosDevice = (userId, token) => run('DELETE FROM ios_devices WHERE token = ? AND user_id = ?', token, userId);

// Le jeton qui prouve à Apple que l'envoi vient de l'équipe. Apple le veut de moins d'une heure et refuse qu'on en
// signe un nouveau plus d'une fois toutes les vingt minutes : il sert quarante minutes.
let provider = null;
function providerToken() {
  if (provider && provider.at > now() - 40 * 60_000) return provider.token;
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = `${b64({ alg: 'ES256', kid: config.applePushKeyId })}.${b64({ iss: config.appleTeamId, iat: Math.floor(now() / 1000) })}`;
  const sig = crypto.sign('sha256', Buffer.from(head), { key: fs.readFileSync(keyPath(), 'utf8'), dsaEncoding: 'ieee-p1363' }).toString('base64url');
  provider = { token: `${head}.${sig}`, at: now() };
  return provider.token;
}

// Une connexion HTTP/2 par serveur d'Apple, gardée ouverte comme Apple le demande. « sandbox » : les versions installées
// depuis Xcode ; « production » : TestFlight et l'App Store.
const sessions = new Map();
function session(env) {
  const origin = config.apnsOrigin || (env === 'sandbox' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com');
  const open = sessions.get(origin);
  if (open && !open.closed && !open.destroyed) return open;
  const s = http2.connect(origin);
  s.on('error', (error) => console.error('Notification iPhone :', error.message));
  s.on('goaway', () => s.close());
  s.setTimeout(30 * 60_000, () => s.close());
  s.unref();
  sessions.set(origin, s);
  return s;
}

function send(device, payload) {
  return new Promise((resolve) => {
    let req;
    try {
      req = session(device.env).request({
        ':method': 'POST', ':path': `/3/device/${device.token}`, authorization: `bearer ${providerToken()}`,
        'apns-topic': config.apnsTopic, 'apns-push-type': 'alert', 'apns-priority': '10',
        'apns-expiration': String(Math.floor(now() / 1000) + 86400), 'content-type': 'application/json',
      });
    } catch (error) {
      console.error('Notification iPhone :', error.message);
      return resolve({ status: 0 });
    }
    let status = 0, text = '';
    req.setEncoding('utf8');
    req.on('response', (headers) => { status = headers[':status']; });
    req.on('data', (chunk) => { text += chunk; });
    req.on('end', () => {
      let reason = '';
      try { reason = JSON.parse(text).reason || ''; } catch { /* réponse vide quand tout va bien */ }
      resolve({ status, reason });
    });
    req.on('error', () => resolve({ status: 0 }));
    req.setTimeout(15_000, () => req.close());
    req.end(JSON.stringify(payload));
  });
}

// Envoie à tous les iPhone du membre ; un jeton qu'Apple ne reconnaît plus (application supprimée) est oublié.
export async function pushIos(userId, { title, body, url }) {
  if (!apnsReady()) return;
  const payload = { aps: { alert: { title, body }, sound: 'default', 'thread-id': 'onirique' }, url };
  for (const device of all('SELECT * FROM ios_devices WHERE user_id = ?', userId)) {
    const { status, reason } = await send(device, payload);
    if (status === 410 || (status === 400 && ['BadDeviceToken', 'DeviceTokenNotForTopic'].includes(reason))) {
      run('DELETE FROM ios_devices WHERE token = ?', device.token);
    } else if (status !== 200) {
      console.error('Notification iPhone :', status, reason || '');
    }
  }
}
