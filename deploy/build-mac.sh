#!/usr/bin/env bash
# Construit ONIRIQUE CENTRAL pour Mac (Apple Silicon), signé « Developer ID » et notarisé par Apple : l'application
# s'ouvre d'un double-clic, sans « développeur non identifié » ni passage par Réglages > Confidentialité.
# À lancer sur le Mac, depuis la racine du dépôt :
#
#   bash deploy/build-mac.sh
#
# Il faut, une fois pour toutes, sur ce Mac :
#   1. le certificat « Developer ID Application » dans le trousseau (Xcode > Réglages > Comptes > Gérer les
#      certificats > + > Developer ID Application) ;
#   2. l'accès à la notarisation, rangé dans le trousseau sous le nom « onirique-notary » :
#        xcrun notarytool store-credentials onirique-notary --apple-id <adresse du compte Apple> --team-id <équipe>
#      (la commande demande un mot de passe pour application, créé sur account.apple.com > Mots de passe pour app).
#
# Résultat dans app/dist : ONIRIQUE-CENTRAL.dmg (le site) et ONIRIQUE-CENTRAL-mac.zip (la mise à jour automatique).
# La livraison sur le serveur et la mise en ligne (deploy/publish-mac.sh) restent à faire ensuite : le script les
# rappelle à la fin.
set -euo pipefail

PROFIL=onirique-notary
cd "$(dirname "$0")/../app"

IDENTITE=$(security find-identity -v -p codesigning | sed -n 's/.*"Developer ID Application: \(.*\)"$/\1/p' | head -1)
if [ -z "$IDENTITE" ]; then
  echo "Aucun certificat « Developer ID Application » dans le trousseau : voir l'étape 1 en tête de ce script." >&2
  exit 1
fi
if ! xcrun notarytool history --keychain-profile "$PROFIL" >/dev/null 2>&1; then
  echo "Accès à la notarisation « $PROFIL » absent ou refusé : voir l'étape 2 en tête de ce script." >&2
  exit 1
fi
echo "Signature : Developer ID Application: $IDENTITE"

[ -x node_modules/.bin/electron-builder ] || npm ci
npm run sync-player
rm -rf dist/mac-arm64 dist/ONIRIQUE-CENTRAL.dmg dist/ONIRIQUE-CENTRAL-mac.zip dist/notarisation
mkdir -p dist/notarisation

# Mêmes réglages que la construction Windows, sauf : l'Electron de castlabs (Widevine) pour Mac, pris sur ses versions
# publiées (le dossier local electronDist ne sert qu'à Windows), sans signature VMP (voir app/build/mac-drop-sig.js),
# et signé avec le certificat de l'équipe. La notarisation est faite plus bas, à la main, pour en voir le rapport.
node -e "
  const p = require('./package.json').build;
  delete p.electronDist; delete p.afterSign;
  p.electronVersion += '+wvcus';
  p.electronDownload = { mirror: 'https://github.com/castlabs/electron-releases/releases/download/', customDir: 'v' + p.electronVersion };
  p.afterPack = 'build/mac-drop-sig.js';
  p.mac.identity = process.argv[1];
  p.mac.notarize = false;
  require('fs').writeFileSync('dist/notarisation/config.json', JSON.stringify(p, null, 2));
" "$IDENTITE"
npx electron-builder --mac dir --arm64 --config dist/notarisation/config.json

APP="dist/mac-arm64/ONIRIQUE CENTRAL.app"
codesign --verify --deep --strict --verbose=2 "$APP"

notariser() {
  echo "Notarisation de $(basename "$1") (quelques minutes)…"
  local sortie
  sortie=$(xcrun notarytool submit "$1" --keychain-profile "$PROFIL" --wait --output-format json)
  if ! printf '%s' "$sortie" | grep -q '"status" *: *"Accepted"'; then
    local id
    id=$(printf '%s' "$sortie" | sed -n 's/.*"id" *: *"\([^"]*\)".*/\1/p' | head -1)
    echo "Notarisation refusée par Apple :" >&2
    printf '%s\n' "$sortie" >&2
    [ -n "$id" ] && xcrun notarytool log "$id" --keychain-profile "$PROFIL" >&2
    exit 1
  fi
}

# L'application d'abord : Apple la vérifie, puis son ticket est agrafé dedans (elle s'ouvre même hors connexion).
ditto -c -k --keepParent "$APP" dist/notarisation/app.zip
notariser dist/notarisation/app.zip
xcrun stapler staple "$APP"

# La mise à jour automatique télécharge ce .zip : il contient l'application déjà agrafée.
ditto -c -k --keepParent "$APP" dist/ONIRIQUE-CENTRAL-mac.zip

# L'image disque du site, signée et notarisée elle aussi.
mkdir dist/notarisation/image
cp -R "$APP" dist/notarisation/image/
ln -s /Applications dist/notarisation/image/Applications
hdiutil create -volname "ONIRIQUE CENTRAL" -srcfolder dist/notarisation/image -ov -format UDZO dist/ONIRIQUE-CENTRAL.dmg
codesign --sign "Developer ID Application: $IDENTITE" --timestamp dist/ONIRIQUE-CENTRAL.dmg
notariser dist/ONIRIQUE-CENTRAL.dmg
xcrun stapler staple dist/ONIRIQUE-CENTRAL.dmg

# Ce que Gatekeeper dira sur le Mac d'un membre.
spctl --assess --type execute --verbose=2 "$APP"
spctl --assess --type open --context context:primary-signature --verbose=2 dist/ONIRIQUE-CENTRAL.dmg
xcrun stapler validate "$APP"
xcrun stapler validate dist/ONIRIQUE-CENTRAL.dmg

# La mise à jour automatique remplace l'application par le contenu du .zip (main/mac-swap.js) : le remplacement est
# essayé ici, comme dans .github/workflows/mac.yml. S'il échoue, rien n'est à livrer.
ESSAI=dist/notarisation/essai
mkdir -p "$ESSAI/Applications" "$ESSAI/nouveau"
cp -R "$APP" "$ESSAI/Applications/"
touch "$ESSAI/Applications/ONIRIQUE CENTRAL.app/Contents/ancienne-version"
ditto -x -k dist/ONIRIQUE-CENTRAL-mac.zip "$ESSAI/nouveau"
codesign --verify --deep --strict "$ESSAI/nouveau/ONIRIQUE CENTRAL.app"
test "$(defaults read "$PWD/$ESSAI/nouveau/ONIRIQUE CENTRAL.app/Contents/Info" CFBundleShortVersionString)" = "$(node -p "require('./package.json').version")"
node -e "process.stdout.write(require('./main/mac-swap.js'))" > dist/notarisation/remplacer.sh
sh -c 'exit 0' & FINI=$!; wait $FINI
sh -c "$(cat dist/notarisation/remplacer.sh)" sh $FINI "$PWD/$ESSAI/Applications/ONIRIQUE CENTRAL.app" "$PWD/$ESSAI/nouveau/ONIRIQUE CENTRAL.app" "$PWD/$ESSAI/nouveau" 0
test ! -e "$ESSAI/Applications/ONIRIQUE CENTRAL.app/Contents/ancienne-version"
codesign --verify --deep --strict "$ESSAI/Applications/ONIRIQUE CENTRAL.app"
test ! -e "$ESSAI/Applications/ONIRIQUE CENTRAL.app.old"
test ! -e "$ESSAI/Applications/ONIRIQUE CENTRAL.app.new"
test ! -e "$ESSAI/nouveau"
rm -rf dist/notarisation

cat <<FIN

Version $(node -p "require('./package.json').version") prête, signée et notarisée. Pour la livrer puis la mettre en ligne :
  ssh root@212.227.165.177 'SSH_ORIGINAL_COMMAND=central-dmg /usr/local/bin/onirique-livraison' < app/dist/ONIRIQUE-CENTRAL.dmg
  ssh root@212.227.165.177 'SSH_ORIGINAL_COMMAND=central-mac-zip /usr/local/bin/onirique-livraison' < app/dist/ONIRIQUE-CENTRAL-mac.zip
  bash deploy/publish-mac.sh
FIN
