// Construit le serveur Discord ONIRIQUE d'après un plan, avec le bot (server/discord-bot/build.js, sur le VPS) :
//
//   node deploy/discord-build.mjs etat > plan.json          le serveur tel qu'il est, au format du plan
//   node deploy/discord-build.mjs essai plan.json           ce qui changerait, sans rien toucher
//   node deploy/discord-build.mjs appliquer plan.json       applique le plan
//
// Le jeton reste sur le VPS (/etc/onirique/discord-bot.env, posé par onirique-discord). Le bot doit avoir la
// permission Administrateur et son rôle tout en haut de la liste des rôles. Plusieurs serveurs : GUILD_ID=… devant.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const HOST = 'root@212.227.165.177';
const [mode, file] = process.argv.slice(2);
if (!['etat', 'essai', 'appliquer'].includes(mode) || (mode !== 'etat' && !file)) {
  console.error('Usage : node deploy/discord-build.mjs etat | essai plan.json | appliquer plan.json');
  process.exit(1);
}
const input = mode === 'etat' ? '' : JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8')));
const guild = /^\d+$/.test(process.env.GUILD_ID || '') ? `GUILD_ID=${process.env.GUILD_ID} ` : '';
const command = `[ -f /etc/onirique/discord-bot.env ] || { echo "Pas de jeton : lancer onirique-discord sur le VPS." >&2; exit 1; }
set -a; . /etc/onirique/discord-bot.env; set +a; cd /opt/onirique-discord-bot && ${guild}node build.js ${mode}`;
try {
  process.stdout.write(execFileSync('ssh', ['-o', 'BatchMode=yes', HOST, command], { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'] }));
} catch (e) {
  process.stdout.write(e.stdout || '');
  process.exit(1);
}
