import fs from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { embedsLicenseKey } from './plugincheck.js';

//==============================================================================
//  Ce que contient le fichier d'une version : les formats d'un .zip Mac (VST3, AAX, Audio Unit) et la présence du
//  module de licence. Lu dans un fil à part : relire et décompresser des plugins de plusieurs centaines de Mo
//  figeait toute l'API (connexion comprise) le temps du calcul.
//==============================================================================

const MARKS = [['VST3', '.vst3/'], ['AAX', '.aaxplugin/'], ['AU', '.component/']];

/** formats : null hors .zip Mac ; licensed : true, false, ou null (installateur, fichier absent). */
function scan({ file, filename, platform, publicKeyPem }) {
  let data = null;
  try { data = fs.readFileSync(file); } catch { /* fichier absent */ }
  let licensed = null;
  try { if (data) licensed = embedsLicenseKey(data, filename, publicKeyPem); } catch { /* illisible */ }
  const formats = platform === 'mac' && /\.zip$/i.test(filename) ? MARKS.filter(([, mark]) => data?.includes(mark)).map(([name]) => name) : null;
  return { formats, licensed };
}

if (!isMainThread) parentPort.postMessage(scan(workerData));

/** Le même calcul, dans un fil à part : { file, filename, platform, publicKeyPem } → { formats, licensed }. */
export const scanFile = (job) => new Promise((resolve, reject) => {
  const worker = new Worker(new URL(import.meta.url), { workerData: job });
  worker.once('message', resolve);
  worker.once('error', reject);
  worker.once('exit', (code) => { if (code) reject(new Error(`analyse de version arrêtée (${code})`)); });
});
