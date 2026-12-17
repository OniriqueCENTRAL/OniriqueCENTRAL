// Construit le serveur Discord ONIRIQUE d'après un plan, avec le bot (server/discord-bot/build.js, sur le VPS) :
//
//   node deploy/discord-build.mjs etat > plan.json          le serveur tel qu'il est, au format du plan
//   node deploy/discord-build.mjs essai plan.json           ce qui changerait, sans rien toucher
//   node deploy/discord-build.mjs appliquer plan.json       applique le plan
//   node deploy/discord-build.mjs membres                   Membre et les séparateurs à tous ceux déjà sur le serveur
//
// Le jeton reste sur le VPS (/etc/onirique/discord-bot.env, posé par onirique-discord). Le bot doit avoir la
// permission Administrateur et son rôle tout en haut de la liste des rôles. Plusieurs serveurs : GUILD_ID=… devant.
// Un autre bot que le premier (onirique-discord <nom>) : BOT=<nom> devant.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const HOST = 'root@212.227.165.177';
const [mode, file] = process.argv.slice(2);
const alone = mode === 'etat' || mode === 'membres';
if (!['etat', 'essai', 'appliquer', 'membres'].includes(mode) || (!alone && !file)) {
  console.error('Usage : node deploy/discord-build.mjs etat | membres | essai plan.json | appliquer plan.json');
  process.exit(1);
}
let input = '';
if (!alone) {
  const plan = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  // L'icône du serveur : un fichier à côté du plan, envoyé en data:.
  const icon = plan.serveur?.icone;
  if (icon && !icon.startsWith('data:')) plan.serveur.icone = `data:image/png;base64,${fs.readFileSync(path.resolve(path.dirname(file), icon)).toString('base64')}`;
  input = JSON.stringify(plan);
}
const guild = /^\d+$/.test(process.env.GUILD_ID || '') ? `GUILD_ID=${process.env.GUILD_ID} ` : '';
const bot = /^[a-z0-9-]{1,20}$/.test(process.env.BOT || '') ? `-${process.env.BOT}` : '';
const env = `/etc/onirique/discord-bot${bot}.env`;
const command = `[ -f ${env} ] || { echo "Pas de jeton : lancer onirique-discord${bot.replace('-', ' ')} sur le VPS." >&2; exit 1; }
set -a; . ${env}; set +a; cd /opt/onirique-discord-bot && ${guild}node build.js ${mode}`;
try {
  process.stdout.write(execFileSync('ssh', ['-o', 'BatchMode=yes', HOST, command], { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'] }));
} catch (e) {
  process.stdout.write(e.stdout || '');
  process.exit(1);
}
