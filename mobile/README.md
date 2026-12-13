# Application mobile ONIRIQUE (iPhone et Android)

Application Expo (React Native) : un seul code pour iOS et Android. Elle parle à l'API du serveur
(`central.onirique.store`) avec le même jeton que l'application Windows.

## Ce qu'elle contient

À l'ouverture, la connexion (avec le code à 6 chiffres si la double authentification est active), puis trois portes :

- **CLOUD** (`screens/Cloud.js`) : projets et titres, recherche, mini-lecteur (continue écran verrouillé, passe au
  titre suivant) et lecteur plein écran comme sur le site : la vidéo ou l'image de fond du projet en boucle, la forme
  d'onde qu'on touche ou fait glisser pour se déplacer (retours marqués dessus), les paroles synchronisées ligne par
  ligne et mot à mot (toucher une ligne y saute), les retours horodatés et les versions en panneaux. Lien d'écoute à
  partager, nouveau projet, envoi d'un son ou d'une version depuis le téléphone.
- **COCKPIT** (`screens/Cockpit.js`) : l'anneau de la journée, la vidéo à publier en lecture (description copiée,
  vidéo envoyée à TikTok par le menu Partager, « c'est publié », « pas celle-là »), les suivantes en carrousel, les
  commentaires à cocher ; la semaine en colonnes ; les vues sur 7 jours.
- **CUT** (`screens/Cut.js`) : « Créer une vidéo » en quatre étapes (un son en campagne, la phrase qui ouvre, un
  dossier de la banque de fonds, l'aperçu) ; l'atelier du serveur la monte (`POST /api/cut/commande`, il faut le
  pilote du Cockpit allumé) et l'appli suit la commande jusqu'à « Prête ». Les vidéos montées (à publier, publiées, par
  son), envoi vers TikTok ou Instagram, description, suppression ; la banque de fonds, nourrie depuis la galerie.
- **Réglages** : la couleur de l'appli, la même que celle du compte sur onirique.store (`accent` de `/api/me`) ;
  la changer d'un côté la change de l'autre.

Restent sur le site, volontairement : le montage CUT plan par plan, les réglages et campagnes du Cockpit, l'édition
fine du Cloud (paroles, crédits, splits, packs, dossiers, pages de liens), l'abonnement.

D.A : `ui.js` (couleurs « Nuit & Braise » et couleur du compte via `useA()`, Unbounded, Hanken Grotesk,
JetBrains Mono, composants animés). Effets : `fx.js` (anneau, halo, reflet, forme d'onde, et les pièces en 3D : vinyle,
sphère, plan qui oscille, poussière, colonnes en relief, orbite). Lecteur : `player.js`.

## Essayer avec son vrai compte, sur ce PC

Depuis `mobile/` :

```
npm run vrai
```

L'appli s'ouvre sur http://localhost:8081, branchée sur le vrai serveur onirique.store : on s'y connecte avec son
compte, comme sur le site. Rien n'est mis en ligne : la page n'existe que sur ce PC (et sur le Wi-Fi de la maison, à
l'adresse que donne Expo). Tout ce qu'on y fait est réel : publier, commander une vidéo, changer la couleur du compte.

## Essayer sur ce PC, sans téléphone ni vrai compte

Deux terminaux, depuis `mobile/` :

```
npm run essai
```
```
$env:ONIRIQUE_API='http://localhost:4851'; npm run web
```

Le premier lance un serveur ONIRIQUE jetable (port 4851, compte et données d'essai dans `serveur-essai.mjs` : titres
avec forme d'onde, paroles calées, vidéo de fond, banque de fonds en deux dossiers ; rien ne touche la production). Le second ouvre l'appli sur http://localhost:8081 : mettre la fenêtre au format téléphone.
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
