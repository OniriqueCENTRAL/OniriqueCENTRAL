# Application mobile ONIRIQUE (iPhone et Android)

Application Expo (React Native) : un seul code pour iOS et Android. Elle parle à l'API du serveur
(`central.onirique.store`) avec le même jeton que l'application Windows.

## Ce qu'elle contient

À l'ouverture, la connexion (avec le code à 6 chiffres si la double authentification est active), puis trois portes :

- **CLOUD** (`screens/Cloud.js`) : projets et titres, recherche, lecture avec mini-lecteur (continue écran verrouillé,
  passe au titre suivant), page d'un titre (versions, retours horodatés, paroles), lien d'écoute à partager, nouveau
  projet, envoi d'un son ou d'une version depuis le téléphone.
- **COCKPIT** (`screens/Cockpit.js`) : la journée (la vidéo à publier : description copiée, vidéo envoyée à TikTok par
  le menu Partager, « c'est publié », « pas celle-là », commentaires à cocher), la semaine, les chiffres.
- **CUT** (`screens/Cut.js`) : les vidéos montées (à publier, publiées, par son), envoi vers TikTok ou Instagram,
  description, suppression ; la banque de fonds, nourrie depuis la galerie du téléphone.

Restent sur le site, volontairement : le montage CUT, les réglages et campagnes du Cockpit, l'édition fine du Cloud
(crédits, splits, packs, dossiers, pages de liens), l'abonnement.

D.A : `ui.js` (couleurs « Nuit & Braise », Unbounded, Hanken Grotesk, JetBrains Mono, composants). Lecteur : `player.js`.

## Essayer sur ce PC, sans téléphone

Deux terminaux, depuis `mobile/` :

```
npm run essai
```
```
$env:ONIRIQUE_API='http://localhost:4851'; npm run web
```

Le premier lance un serveur ONIRIQUE jetable (port 4851, compte et données d'essai dans `serveur-essai.mjs`, rien ne
touche la production). Le second ouvre l'appli sur http://localhost:8081 : mettre la fenêtre au format téléphone.
Seuls le son écran verrouillé, le menu Partager et le trousseau iOS ne s'essaient que sur un vrai appareil.

Vérifier que l'appli se compile pour les deux systèmes : `npx expo export --platform ios --platform android`.

## Mettre sur l'App Store (une fois le compte Apple Developer accepté)

- `npx eas-cli build -p ios` fabrique l'appli chez Expo (pas besoin de Mac), puis `npx eas-cli submit -p ios`
  l'envoie sur App Store Connect (TestFlight, puis l'App Store). La connexion aux comptes Expo et Apple se fait par la
  personne elle-même, dans son terminal.
- Android : `npx eas-cli build -p android`, puis Google Play Console.
- Identifiant de l'appli : `store.onirique.app` (dans `app.json`, à garder identique sur App Store Connect).
- Règle Apple : aucun bouton ni lien d'achat ou d'abonnement vers le site dans l'appli. Un compte sans le droit
  affiche seulement « Pas inclus ».
