const { app } = require('electron');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const api = require('./api');
const store = require('./store');

const MAC = process.platform === 'darwin';
// Dossier commun à tous les comptes de la machine, lisible par les plugins dans n'importe quel DAW.
const LICENSE_DIR = MAC
  ? '/Users/Shared/Onirique/Licenses'
  : path.join(process.env.ProgramData || 'C:\\ProgramData', 'Onirique', 'Licenses');
// Où vont les applications autonomes (un .exe qui est le logiciel lui-même, pas un installateur) : dossier de l'utilisateur, sans droits admin.
const APPS_DIR = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs', 'Onirique');

// Sur Mac, le dossier des Audio Units de l'utilisateur (Logic Pro, GarageBand).
const AU_DIR = path.join(os.homedir(), 'Library', 'Audio', 'Plug-Ins', 'Components');
// Sur Mac, le dossier des plugins AAX (Pro Tools), commun à la machine : y écrire demande le mot de passe administrateur.
const AAX_DIR = '/Library/Application Support/Avid/Audio/Plug-Ins';

const exec = (command, args) => new Promise((resolve, reject) => {
  execFile(command, args, { windowsHide: true }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
});

/** Littéral PowerShell entre apostrophes : rien n'y est interprété. */
const quote = (value) => `'${String(value).replace(/'/g, "''")}'`;

function safeName(filename) {
  const name = path.basename(String(filename || '')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim();
  if (!name || name.startsWith('.')) throw new Error('Nom de fichier invalide.');
  return name;
}

//==============================================================================
//  Machine
//==============================================================================
let machineIdCache = null, legacyIdCache = null;

/** Sans espaces autour, en minuscules, sans accolades : comme tidy() dans le module de licence des plugins. */
const tidy = (text) => String(text || '').trim().replace(/^\{+|\}+$/g, '').trim().toLowerCase();

/**
 * Empreinte de cette machine, celle des licences : SHA-256 de "onirique2:" + plusieurs identifiants séparés par |,
 * 40 premiers caractères. Windows : MachineGuid | identifiant de la carte mère (HardwareConfig\LastConfig) | numéro
 * de série du disque système ; Mac : IOPlatformUUID | numéro de série. Calculée exactement comme dans les plugins
 * (plugin-license/LicenseCore.cpp, machineId) : une différence d'un caractère et aucune licence ne vaudrait plus.
 */
async function machineId() {
  if (machineIdCache) return machineIdCache;
  const parts = ['', '', ''];
  try {
    if (MAC) {
      const out = await exec('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice']);
      parts[0] = tidy(out.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/)?.[1]);
      parts[1] = tidy(out.match(/"IOPlatformSerialNumber"\s*=\s*"([^"]+)"/)?.[1]);
    } else {
      const guid = await exec('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid', '/reg:64']).catch(() => '');
      parts[0] = tidy(guid.match(/MachineGuid\s+REG_SZ\s+(\S+)/)?.[1]);
      const board = await exec('reg', ['query', 'HKLM\\SYSTEM\\HardwareConfig', '/v', 'LastConfig', '/reg:64']).catch(() => '');
      parts[1] = tidy(board.match(/LastConfig\s+REG_SZ\s+(\S+)/)?.[1]);
      // Le disque où est Windows : son numéro de série, en 8 chiffres hexadécimaux.
      const drive = (process.env.SystemRoot || process.env.windir || 'C:\\Windows').slice(0, 2);
      const vol = await exec('cmd', ['/d', '/c', 'vol', drive]).catch(() => '');
      const serial = vol.match(/([0-9A-F]{4})-([0-9A-F]{4})/i);
      parts[2] = serial ? (serial[1] + serial[2]).toLowerCase() : '';
    }
  } catch { /* plus bas */ }
  if (!parts.some(Boolean)) return legacyMachineId(); // une machine qui ne donne rien : l'ancienne empreinte
  machineIdCache = crypto.createHash('sha256').update(`onirique2:${parts.join('|')}`).digest('hex').slice(0, 40);
  return machineIdCache;
}

/** L'ancienne empreinte (MachineGuid ou IOPlatformUUID seul) : celle des activations faites avant le 15 octobre 2026. */
async function legacyMachineId() {
  if (legacyIdCache) return legacyIdCache;
  let guid;
  try {
    if (MAC) {
      guid = (await exec('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'])).match(/"IOPlatformUUID"\s*=\s*"([0-9a-fA-F-]+)"/)?.[1];
    } else {
      const out = await exec('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid', '/reg:64']);
      guid = out.match(/MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]+)/)?.[1];
    }
  } catch { /* repli ci-dessous */ }
  guid ||= `${os.hostname()}:${os.userInfo().username}`;
  legacyIdCache = crypto.createHash('sha256').update(`onirique:${guid.toLowerCase()}`).digest('hex').slice(0, 40);
  return legacyIdCache;
}

//==============================================================================
//  Fichiers de licence, lus par les plugins
//==============================================================================
const licensePath = (slug) => {
  if (!/^[a-z0-9-]+$/.test(slug)) throw new Error('Identifiant de produit invalide.');
  return path.join(LICENSE_DIR, `${slug}.lic`);
};

// Un fichier écrit par Central lancé en administrateur (ou par un autre compte Windows) n'est ensuite modifiable que
// par un administrateur : Central lancé normalement ne pourrait plus le renouveler ni l'effacer. Une fois par
// lancement, le dossier et ses fichiers sont ouverts en modification aux utilisateurs du PC (groupe Utilisateurs,
// S-1-5-32-545) ; cela ne réussit que si ce lancement en a le droit, et ne bloque rien sinon.
let shared = false;
function shareLicenseDir() {
  if (shared || process.platform !== 'win32') return;
  shared = true;
  exec('icacls', [LICENSE_DIR, '/grant', '*S-1-5-32-545:(OI)(CI)M', '/T', '/C', '/Q']).catch(() => {});
}

function writeLicense(slug, license) {
  fs.mkdirSync(LICENSE_DIR, { recursive: true });
  shareLicenseDir();
  fs.writeFileSync(licensePath(slug), JSON.stringify(license));
}

/** Retire le fichier de licence. S'il ne peut pas être effacé (voir plus haut), il est vidé ; sinon il reste, sans bloquer. */
function removeLicense(slug) {
  const file = licensePath(slug);
  try {
    fs.rmSync(file, { force: true });
  } catch (error) {
    if (!needsElevation(error)) throw error;
    shareLicenseDir();
    try { fs.writeFileSync(file, ''); } catch { console.error(`Licence ${slug} : fichier protégé, laissé en place (${error.code}).`); }
  }
}
// Un fichier vidé (impossible à effacer) ne compte pas comme une licence.
const hasLicense = (slug) => { try { return fs.statSync(licensePath(slug)).size > 0; } catch { return false; } };

//==============================================================================
//  Installation
//==============================================================================
/** Lance un script PowerShell, avec demande d'élévation (UAC) si nécessaire. */
async function powershell(script, elevated) {
  if (!elevated) return exec('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script]);
  const file = path.join(app.getPath('temp'), `onirique-central-${crypto.randomBytes(6).toString('hex')}.ps1`);
  fs.writeFileSync(file, `\ufeff$ErrorActionPreference = 'Stop'\ntry { ${script} } catch { exit 1 }\n`);
  try {
    await exec('powershell', ['-NoProfile', '-Command',
      `$p = Start-Process powershell -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList ` +
      `@('-NoProfile','-ExecutionPolicy','Bypass','-File',${quote(`"${file}"`)}); exit $p.ExitCode`]);
  } catch {
    throw new Error("L'opération n'a pas abouti : acceptez la demande de droits administrateur, ou fermez votre DAW si le plugin y est ouvert, puis réessayez.");
  } finally {
    fs.rmSync(file, { force: true });
  }
}

const needsElevation = (error) => ['EPERM', 'EACCES'].includes(error.code);
const busy = (error) => error.code === 'EBUSY';

/**
 * Windows refuse de supprimer un plugin qu'un DAW a chargé, même à un administrateur, mais accepte de le renommer :
 * l'ancien fichier est écarté sous un nom que les DAW ne lisent pas, et supprimé plus tard, une fois libéré.
 */
const ASIDE = '.ancien-';
const asideName = (file) => `${path.basename(file)}${ASIDE}${crypto.randomBytes(4).toString('hex')}`;

function sweepAside(directory) {
  let entries = [];
  try { entries = fs.readdirSync(directory); } catch { return; }
  for (const entry of entries) {
    if (!entry.includes(ASIDE)) continue;
    try { fs.rmSync(path.join(directory, entry), { recursive: true, force: true }); } catch { /* encore chargé : au prochain passage */ }
  }
}

/** Retire un fichier ; s'il est en cours d'utilisation, l'écarte. */
function clear(file) {
  try {
    fs.rmSync(file, { recursive: true, force: true });
  } catch (error) {
    if (MAC || !fs.existsSync(file)) throw error;
    fs.renameSync(file, path.join(path.dirname(file), asideName(file)));
  }
}

/** La même chose avec les droits administrateur, pour un dossier où l'utilisateur ne peut pas écrire. */
const clearElevated = (file) =>
  `if (Test-Path -LiteralPath ${quote(file)}) { try { Remove-Item -LiteralPath ${quote(file)} -Recurse -Force } ` +
  `catch { Rename-Item -LiteralPath ${quote(file)} -NewName ${quote(asideName(file))} -Force } }`;

async function place(source, destination) {
  try {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    sweepAside(path.dirname(destination));
    clear(destination);
    fs.copyFileSync(source, destination);
  } catch (error) {
    if (MAC || !(needsElevation(error) || busy(error))) throw error;
    await powershell(
      `New-Item -ItemType Directory -Force -Path ${quote(path.dirname(destination))} | Out-Null; ` +
      `${clearElevated(destination)}; ` +
      `Copy-Item -LiteralPath ${quote(source)} -Destination ${quote(destination)} -Force`, true);
  }
  if (!fs.existsSync(destination)) throw new Error("Le fichier n'a pas pu être copié.");
}

async function unzip(source, directory) {
  if (MAC) {
    fs.mkdirSync(directory, { recursive: true });
    return exec('ditto', ['-x', '-k', source, directory]); // garde les droits et les liens d'un plugin Mac
  }
  const script = `New-Item -ItemType Directory -Force -Path ${quote(directory)} | Out-Null; ` +
    `Expand-Archive -LiteralPath ${quote(source)} -DestinationPath ${quote(directory)} -Force`;
  try {
    await powershell(`$ErrorActionPreference = 'Stop'; ${script}`, false);
  } catch {
    await powershell(script, true);
  }
}

/**
 * Sur Mac, un plugin n'est chargé par le DAW que si sa signature correspond exactement à son contenu et qu'il ne
 * porte pas la marque de quarantaine (posée sur ce qui vient d'Internet). La marque est retirée et la signature
 * locale refaite sur ce Mac : un plugin dont la signature ne colle plus est refusé sans un mot, ni VST3 ni AU.
 */
async function sealMac(bundle) {
  await exec('xattr', ['-dr', 'com.apple.quarantine', bundle]).catch(() => {});
  await exec('codesign', ['--force', '--deep', '--sign', '-', bundle]).catch((error) => console.error(`Signature de ${bundle} :`, error.message));
}

/** Chemin entre apostrophes pour le shell : rien n'y est interprété. */
const shellQuote = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;

/**
 * Lance des commandes shell avec les droits administrateur : macOS demande le mot de passe dans sa propre fenêtre
 * (l'application ne le voit jamais). Refusé ou annulé : une erreur.
 */
async function runAsAdmin(commands) {
  const script = commands.join(' && ').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  try {
    await exec('osascript', ['-e', `do shell script "${script}" with administrator privileges`]);
  } catch {
    throw new Error("L'installation de la version AAX (Pro Tools) a été annulée : elle demande le mot de passe administrateur du Mac.");
  }
}

/**
 * Les plugins AAX vont dans le dossier d'Avid, commun à la machine. Ils sont posés tels quels : leur signature (PACE
 * et Apple, notarisée) est celle que Pro Tools vérifie ; la refaire sur place, comme pour un VST3, la détruirait.
 * D'abord sans mot de passe : ce dossier est d'ordinaire ouvert aux administrateurs du Mac. Le mot de passe n'est demandé
 * (une fois pour tous les plugins refusés) que si macOS refuse ; le plugin posé est alors rendu à ce compte, pour que
 * ses mises à jour suivantes n'en redemandent pas.
 */
async function placeAax(staging, entries) {
  const targets = entries.map((entry) => path.join(AAX_DIR, entry));
  const refused = [];
  for (const [i, entry] of entries.entries()) {
    try {
      fs.mkdirSync(AAX_DIR, { recursive: true });
      fs.rmSync(targets[i], { recursive: true, force: true });
      await exec('ditto', [path.join(staging, entry), targets[i]]);
      await exec('xattr', ['-dr', 'com.apple.quarantine', targets[i]]);
    } catch {
      refused.push(i);
    }
  }
  if (refused.length) {
    const owner = `${process.getuid()}:${process.getgid()}`;
    await runAsAdmin([
      `mkdir -p ${shellQuote(AAX_DIR)}`,
      ...refused.flatMap((i) => [
        `rm -rf ${shellQuote(targets[i])}`,
        `ditto ${shellQuote(path.join(staging, entries[i]))} ${shellQuote(targets[i])}`,
        `xattr -dr com.apple.quarantine ${shellQuote(targets[i])}`,
        `chown -R ${owner} ${shellQuote(targets[i])}`,
      ]),
    ]);
  }
  return targets;
}

/** Retire des plugins AAX : sans mot de passe si possible, sinon une seule demande pour tous. */
async function removeAax(targets) {
  const refused = targets.filter((t) => {
    try { fs.rmSync(t, { recursive: true, force: true }); } catch { /* repris avec le mot de passe */ }
    return fs.existsSync(t);
  });
  if (refused.length) await runAsAdmin(refused.map((t) => `rm -rf ${shellQuote(t)}`));
}

const isAax = (file) => /\.aaxplugin$/i.test(file);

/**
 * Le .zip d'un plugin Mac : « NOM.vst3 », souvent « NOM.component » (Audio Unit, pour Logic Pro et GarageBand), et
 * parfois « NOM.aaxplugin » (Pro Tools).
 * Il est ouvert dans un dossier vide, puis chaque plugin remplace entièrement l'ancien : ouvert par-dessus, il gardait
 * des fichiers de la version précédente, ce qui cassait sa signature (et le DAW ne le voyait plus).
 */
async function installMacZip(zip) {
  const staging = path.join(app.getPath('temp'), 'onirique-central', `ouverture-${crypto.randomBytes(6).toString('hex')}`);
  const placed = { vst3: null, units: [], aax: [] };
  try {
    await unzip(zip, staging);
    // L'AAX d'abord : si le mot de passe est refusé, rien n'a encore changé.
    const aax = fs.readdirSync(staging).filter(isAax);
    if (aax.length) placed.aax = await placeAax(staging, aax);
    for (const entry of fs.readdirSync(staging)) {
      const unit = /\.component$/i.test(entry);
      if (!unit && !/\.vst3$/i.test(entry)) continue;
      const target = path.join(unit ? AU_DIR : store.vst3Dir, entry);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.rmSync(target, { recursive: true, force: true });
      await exec('ditto', [path.join(staging, entry), target]);
      await sealMac(target);
      if (unit) placed.units.push(target);
      else placed.vst3 = target;
    }
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
  // macOS relit la liste des Audio Units, sans attendre la prochaine ouverture de session.
  if (placed.units.length) await exec('killall', ['-9', 'AudioComponentRegistrar']).catch(() => {});
  return placed;
}

/** Sur Mac, une fois par version de Central : les plugins déjà installés perdent leur quarantaine et retrouvent une signature valide. */
async function repairMac() {
  if (!MAC) return;
  const bundles = Object.values(store.installed).flatMap((r) => [r?.path, ...(r?.extra ?? [])])
    .filter((b) => b && /\.(vst3|component)$/i.test(b) && fs.existsSync(b));
  for (const bundle of bundles) await sealMac(bundle);
  if (bundles.some((b) => /\.component$/i.test(b))) await exec('killall', ['-9', 'AudioComponentRegistrar']).catch(() => {});
}

async function runSetup(source) {
  const start = /\.msi$/i.test(source)
    ? `Start-Process msiexec -ArgumentList @('/i', ${quote(`"${source}"`)}) -Wait -PassThru`
    : `Start-Process -FilePath ${quote(source)} -Wait -PassThru`;
  try {
    await powershell(`$ErrorActionPreference = 'Stop'; $p = ${start}; exit $p.ExitCode`, false);
  } catch {
    throw new Error("L'installateur a été annulé ou a échoué.");
  }
}

/** Vrai si ce .exe est un installateur (NSIS, Inno Setup, InstallShield, WiX, Squirrel), faux si c'est l'application elle-même. */
function isSetup(file) {
  const data = fs.readFileSync(file);
  return ['Nullsoft', 'Inno Setup', 'InstallShield', 'WixBurn', 'Squirrel'].some((mark) => data.includes(mark));
}

async function install(product, onProgress) {
  const version = product.latest;
  if (!version) throw new Error('Aucune version disponible pour ce plugin.');
  const name = safeName(version.filename);
  const temp = path.join(app.getPath('temp'), 'onirique-central', `${version.id}-${name}`);

  await api.download(`/api/download/${version.id}`, temp, version, (ratio) => onProgress('download', ratio));
  onProgress('install', 1);

  const ext = path.extname(name).toLowerCase();
  const record = { version: version.version, versionId: version.id, installedAt: Date.now(), path: null };
  try {
    if (ext === '.vst3') {
      record.path = path.join(store.vst3Dir, name);
      await place(temp, record.path);
    } else if (ext === '.zip' && MAC) {
      const placed = await installMacZip(temp);
      if (!placed.vst3 && !placed.units.length && !placed.aax.length) throw new Error("Cette archive ne contient pas de plugin Mac (.vst3, .component ou .aaxplugin).");
      const all = [placed.vst3, ...placed.units, ...placed.aax].filter(Boolean);
      Object.assign(record, { path: all[0], kind: 'vst3', extra: all.slice(1) });
    } else if (ext === '.zip') {
      await unzip(temp, store.vst3Dir);
      // « NOM.vst3.zip » contient « NOM.vst3 » : il pourra être retrouvé et désinstallé.
      const inside = path.join(store.vst3Dir, name.slice(0, -4));
      if (/\.vst3\.zip$/i.test(name) && fs.existsSync(inside)) Object.assign(record, { path: inside, kind: 'vst3' });
    } else if (ext === '.pkg' && MAC) {
      record.kind = 'setup';
      await exec('open', ['-W', temp]).catch(() => { throw new Error("L'installateur a été annulé ou a échoué."); });
    } else if (ext === '.exe' && !isSetup(temp)) {
      // Application autonome : elle est rangée dans le dossier des applications Onirique, d'où elle se lance.
      record.path = path.join(APPS_DIR, name);
      record.kind = 'app';
      await place(temp, record.path);
    } else if (ext === '.exe' || ext === '.msi') {
      record.kind = 'setup';
      await runSetup(temp);
    } else {
      throw new Error(`Type de fichier non pris en charge : ${ext}`);
    }
  } finally {
    fs.rmSync(temp, { force: true });
  }
  // L'ancienne copie, si elle était ailleurs (avant le dossier ONIRIQUE sur Mac) : sinon le DAW verrait le plugin deux fois.
  const before = store.installed[product.id]?.path;
  if (before && record.path && before !== record.path && fs.existsSync(before)) {
    try { clear(before); } catch { /* elle reste ; la nouvelle est bien installée */ }
  }
  store.setInstalled(product.id, record);
  return record;
}

async function uninstall(product) {
  const record = store.installed[product.id];
  if (record && !record.path) throw new Error('Ce logiciel a son propre désinstallateur : retirez-le depuis « Applications installées » de Windows.');
  if (MAC) await removeAax([record?.path, ...(record?.extra ?? [])].filter((f) => f && isAax(f)));
  if (record?.path && fs.existsSync(record.path)) {
    try {
      clear(record.path);
    } catch (error) {
      if (MAC || !(needsElevation(error) || busy(error))) throw error;
      await powershell(clearElevated(record.path), true);
    }
    if (fs.existsSync(record.path)) throw new Error("Le plugin n'a pas pu être supprimé.");
  }
  for (const extra of record?.extra ?? []) fs.rmSync(extra, { recursive: true, force: true }); // Audio Unit (l'AAX est déjà retiré)
  store.setInstalled(product.id, null);
}

/** La même version, lue directement dans les ressources du fichier (1 ms, sans ouvrir PowerShell), ou null si elle n'y est pas. */
async function readVersion(file) {
  const handle = await fs.promises.open(file, 'r');
  try {
    const read = async (length, position) => { const part = Buffer.alloc(length); const { bytesRead } = await handle.read(part, 0, length, position); return part.subarray(0, bytesRead); };
    const head = await read(4096, 0);
    const pe = head.readUInt32LE(0x3c);
    if (head.toString('latin1', 0, 2) !== 'MZ' || head.toString('latin1', pe, pe + 4) !== 'PE\0\0') return null;
    const sections = pe + 24 + head.readUInt16LE(pe + 20);
    for (let i = 0, at = sections; i < head.readUInt16LE(pe + 6); i++, at += 40) {
      if (head.toString('latin1', at, at + 8).replace(/\0+$/, '') !== '.rsrc') continue;
      const size = head.readUInt32LE(at + 16);
      if (size > 32 * 1024 * 1024) return null;
      const data = await read(size, head.readUInt32LE(at + 20)), key = Buffer.from('ProductVersion\0', 'utf16le');
      const found = data.indexOf(key);
      if (found < 6) return null;
      const start = (found + key.length + 3) & ~3, text = data.toString('utf16le', start, start + data.readUInt16LE(found - 4) * 2);
      return text.replace(/\0[^]*$/, '').trim() || null;
    }
    return null;
  } finally { await handle.close(); }
}

/** Version inscrite dans un fichier .exe (celle que Windows affiche dans ses propriétés), ou null. */
async function fileVersion(file) {
  try {
    // Sur Mac, la version d'un plugin (un dossier) est dans son Info.plist.
    if (MAC) return (await exec('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', path.join(file, 'Contents', 'Info.plist')])).trim() || null;
    const direct = await readVersion(file).catch(() => null);
    if (direct) return direct;
    const out = await exec('powershell', ['-NoProfile', '-Command', `(Get-Item -LiteralPath ${quote(file)}).VersionInfo.ProductVersion`]);
    return out.trim() || null;
  } catch {
    return null;
  }
}

/** Les programmes installés d'après Windows (ceux de « Applications installées ») : nom, version, exécutable. */
async function installedPrograms() {
  const keys = ['HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
    'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'].map(quote).join(',');
  try {
    const out = await exec('powershell', ['-NoProfile', '-Command',
      `[Console]::OutputEncoding = [Text.Encoding]::UTF8; @(Get-ItemProperty ${keys} -ErrorAction SilentlyContinue | Where-Object DisplayName | `
      + 'Select-Object DisplayName, DisplayVersion, InstallLocation, DisplayIcon) | ConvertTo-Json -Compress']);
    return [].concat(JSON.parse(out || '[]')).map((entry) => {
      const icon = String(entry.DisplayIcon || '').replace(/,-?\d+$/, '').replace(/^"|"$/g, '');
      return { name: String(entry.DisplayName), version: entry.DisplayVersion ? String(entry.DisplayVersion) : null,
        dir: entry.InstallLocation ? String(entry.InstallLocation).replace(/^"|"$/g, '') : '', icon };
    });
  } catch {
    return [];
  }
}

const sameName = (a, b) => a.toLowerCase().replace(/[^a-z0-9]/g, '') === b.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Retrouve un programme installé par son installateur, où qu'il ait été mis : nom du produit, avec ou sans numéro de version. */
function findProgram(programs, product) {
  const hit = programs.find((p) => sameName(p.name, product.name) || sameName(p.name.replace(/\s+v?\d[\d.]*$/, ''), product.name));
  if (!hit) return null;
  const candidates = [/\.exe$/i.test(hit.icon) && !/unins/i.test(hit.icon) ? hit.icon : null,
    hit.dir && path.join(hit.dir, `${product.name}.exe`), hit.dir && product.latest && path.join(hit.dir, path.basename(product.latest.filename))];
  return { version: hit.version, exe: candidates.find((c) => c && fs.existsSync(c)) || null };
}

/** État d'installation de chaque produit sur ce PC, y compris ce qui a été installé sans passer par l'application. */
async function status(products) {
  const out = {};
  let programs = null; // la liste de Windows n'est lue que si un produit en a besoin
  for (const product of products) {
    let record = store.installed[product.id];
    if (record?.path && !fs.existsSync(record.path)) {
      store.setInstalled(product.id, null);
      record = null;
    }
    // Un plugin envoyé en « NOM.vst3.zip » est installé sous le nom « NOM.vst3 ».
    const file = product.latest ? path.basename(product.latest.filename).replace(/\.vst3\.zip$/i, '.vst3') : '';
    const ext = path.extname(file).toLowerCase();
    let version = record?.version ?? null, location = record?.path ?? null, present = !!record;

    // Sur Mac, un plugin peut aussi être resté à la racine du dossier VST3 (versions d'avant le dossier ONIRIQUE).
    const found = ext === '.vst3' && [store.vst3Dir, store.LEGACY_VST3_DIR].filter(Boolean).map((dir) => path.join(dir, file)).find((f) => fs.existsSync(f));
    if (!record && found) {
      // Plugin déjà dans le dossier VST3 (posé à la main, ou installé avant ONIRIQUE CENTRAL) : il est repris tel quel,
      // avec la version inscrite dans son fichier, pour pouvoir être mis à jour ou désinstallé d'ici.
      location = found;
      const inner = path.join(location, 'Contents', 'x86_64-win', file); // un .vst3 peut être un dossier
      version = (await fileVersion(!MAC && fs.existsSync(inner) ? inner : location)) || '0.0.0';
      present = true;
      store.setInstalled(product.id, { version, versionId: null, installedAt: Date.now(), path: location, kind: 'vst3' });
    } else if (!record && ext === '.exe' && fs.existsSync(path.join(APPS_DIR, file))) {
      // Application déjà dans le dossier Onirique (ONIRIQUE CENTRAL réinstallé, par exemple) : elle est reprise telle quelle.
      location = path.join(APPS_DIR, file);
      version = await fileVersion(location);
      present = true;
      if (version) store.setInstalled(product.id, { version, versionId: null, installedAt: Date.now(), path: location, kind: 'app' });
    } else if (!location && (ext === '.exe' || ext === '.msi')) {
      // Passé par un installateur : Windows sait où il a été mis.
      programs ??= await installedPrograms();
      const program = findProgram(programs, product);
      if (program) {
        present = true;
        version ??= program.version;
        location = program.exe;
      } else if (record) {
        // Désinstallé depuis Windows, ou ancien enregistrement d'un .exe qui n'avait été que lancé une fois.
        store.setInstalled(product.id, null);
        present = false;
        version = null;
      }
    }

    out[product.id] = {
      version, present,
      path: location,
      launch: location && /\.exe$/i.test(location) ? location : null, // ce que le bouton « Ouvrir » lance
      removable: !!(record?.path || (location && (location.startsWith(APPS_DIR) || ext === '.vst3'))),
      licensed: hasLicense(product.slug),
    };
  }
  return out;
}

module.exports = { machineId, legacyMachineId, writeLicense, removeLicense, hasLicense, install, uninstall, status, repairMac, LICENSE_DIR };
