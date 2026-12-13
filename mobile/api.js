import { Platform, Share } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { uploadAsync, FileSystemUploadType } from 'expo-file-system/legacy';

const web = Platform.OS === 'web';
// Sur téléphone : le vrai serveur (ou EXPO_PUBLIC_API). Dans le navigateur : la même adresse, relayée par Metro.
export const BASE = web ? '' : process.env.EXPO_PUBLIC_API || 'https://central.onirique.store';
export const full = (path) => (path && path.startsWith('/') ? BASE + path : path);
export const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris';

const KEY = 'onirique-token';
// SecureStore n'existe pas dans le navigateur : l'aperçu garde le jeton dans le localStorage.
export const token = {
  get: () => (web ? Promise.resolve(localStorage.getItem(KEY)) : SecureStore.getItemAsync(KEY)),
  set: (v) => (web ? Promise.resolve(localStorage.setItem(KEY, v)) : SecureStore.setItemAsync(KEY, v)),
  clear: () => (web ? Promise.resolve(localStorage.removeItem(KEY)) : SecureStore.deleteItemAsync(KEY)),
};

// Une session expirée renvoie à la connexion (App.js s'y abonne).
let onExpired = () => {};
export const whenExpired = (fn) => { onExpired = fn; };

async function answer(res) {
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !data.twoFactor) onExpired();
  if (!res.ok) throw Object.assign(new Error(data.error || `Erreur ${res.status}`), { status: res.status, data });
  return data;
}

/** GET sans corps, sinon la méthode donnée (POST par défaut) avec un corps JSON. */
export async function call(path, body, method) {
  const t = await token.get();
  const res = await fetch(BASE + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(t ? { Authorization: `Bearer ${t}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => { throw new Error('Serveur injoignable. Vérifie ta connexion.'); });
  return answer(res);
}

/** Envoie un fichier choisi sur le téléphone (asset d'expo-image-picker ou expo-document-picker) tel quel. */
export async function upload(path, asset) {
  const t = await token.get();
  if (web) {
    const res = await fetch(BASE + path, { method: 'POST', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/octet-stream' }, body: asset.file });
    return answer(res);
  }
  const res = await uploadAsync(BASE + path, asset.uri, { httpMethod: 'POST', uploadType: FileSystemUploadType.BINARY_CONTENT,
    headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/octet-stream' } });
  const data = JSON.parse(res.body || '{}');
  if (res.status === 401) onExpired();
  if (res.status >= 400) throw new Error(data.error || `Erreur ${res.status}`);
  return data;
}

export const copy = (text) => Clipboard.setStringAsync(text);
// Dans un navigateur sans menu Partager, le lien déjà copié suffit.
export const shareLink = (url, title) => (web ? (navigator.share ? navigator.share({ url, title }).catch(() => {}) : Promise.resolve()) : Share.share({ message: url, url, title }));

/** Une vidéo du serveur vers le menu Partager du téléphone (TikTok, Instagram, Enregistrer). Dans le navigateur : téléchargée. */
export async function shareVideo(url, name) {
  if (web) { const a = document.createElement('a'); a.href = full(url); a.download = name; a.click(); return; }
  const file = new File(Paths.cache, name.replace(/[^\w.-]+/g, '_'));
  if (file.exists) file.delete();
  await File.downloadFileAsync(full(url), file);
  await Sharing.shareAsync(file.uri, { mimeType: 'video/mp4', UTI: 'public.mpeg-4' });
}
