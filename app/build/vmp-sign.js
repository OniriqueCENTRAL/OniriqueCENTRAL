// Signature VMP de castlabs, à chaque construction : Widevine (Spotify, Apple Music) exige une application signée par
// castlabs pour lire en entier. Sans l'outil castlabs-evs et son compte, la construction continue et le signale :
//   pip install castlabs-evs
//   python -m castlabs_evs.account signup     (une fois, compte gratuit ; ensuite : python -m castlabs_evs.account reauth)
// Elle se fait en tout dernier (afterSign) : electron-builder modifie encore l'exécutable après l'empaquetage (icône,
// informations de version), ce qui casserait une signature posée plus tôt.
// -n : jamais de question. Session castlabs expirée, l'outil demandait le mot de passe dans une sortie cachée par
// release-app.sh, et la construction attendait sans fin. Pour une sortie (ONIRIQUE_RELEASE=1), l'échec arrête tout.
const { execFileSync } = require('node:child_process');

exports.default = async function vmpSign(context) {
  // ONIRIQUE_SANS_VMP=1 : sortie volontaire sans castlabs (Spotify et Apple Music en extraits de 30 s jusqu'à la suivante)
  if (process.env.ONIRIQUE_SANS_VMP) { console.error('  • signature VMP de castlabs sautée (ONIRIQUE_SANS_VMP)'); return; }
  try {
    execFileSync('python', ['-m', 'castlabs_evs.vmp', '-n', 'sign-pkg', context.appOutDir], { stdio: ['ignore', 'inherit', 'inherit'] });
  } catch {
    if (process.env.ONIRIQUE_RELEASE) {
      console.error('\nSignature VMP de castlabs impossible : la session castlabs a sans doute expiré. Lancez\n'
        + '  python -m castlabs_evs.account reauth\n(mot de passe du compte castlabs), puis relancez la sortie.\n');
      throw new Error('signature VMP de castlabs non faite');
    }
    console.warn('  • signature VMP de castlabs non faite : Spotify et Apple Music joueront les extraits de 30 s. '
      + 'Voir app/build/vmp-sign.js (pip install castlabs-evs, puis python -m castlabs_evs.account reauth).');
  }
};
