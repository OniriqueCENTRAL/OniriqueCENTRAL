// L'appli dans le navigateur de ce PC, branchée sur le vrai serveur onirique.store : on s'y connecte avec son compte.
// Rien n'est mis en ligne : la page n'existe que sur ce PC (et sur le Wi-Fi de la maison, à l'adresse que donne Expo).
import { spawn } from 'node:child_process';

spawn('npx', ['expo', 'start', '--web', '--port', '8081'], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, ONIRIQUE_API: 'https://central.onirique.store' },
}).on('exit', (code) => process.exit(code ?? 0));
