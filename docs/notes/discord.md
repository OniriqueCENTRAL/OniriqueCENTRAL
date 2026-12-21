# Discord

- Bot : `server/discord-bot`, copié dans `/opt/onirique-discord-bot` par `onirique-deploy`, service
  `onirique-discord-bot` (jeton dans `/etc/onirique/discord-bot.env`, posé par `onirique-discord`).
- Votes de modération (`votes.js`) : `/mute @membre 10m` (muet en vocal) et `/ban @membre 2h` (« Exclure
  temporairement » de Discord, pas un vrai ban), vote de 60 s, au moins 3 « Pour » (`VOTE_MIN`) et plus de « Pour »
  que de « Contre ». Le rôle du bot doit avoir « Rendre les membres muets », « Déplacer des membres » (pour sortir du vocal un membre exclu) et « Exclure temporairement des membres »,
  et être placé au-dessus des rôles visés. Mutes en cours : `/var/lib/onirique-discord-bot/mutes.json`.
- Musique : `/play` (yt-dlp dans `/opt/yt-dlp`, mis à jour chaque nuit par `/etc/cron.daily/onirique-yt-dlp`),
  avec les cookies du compte YouTube de secours du Downloader (`onirique-youtube-cookies`).
- SIMCICOUILLE (jeu Godot, dépôt `mtheo54/SIMCICOUILLE`) : `/ville` donne un code à usage unique (`discord-bot/ville.js`),
  le jeu l'échange contre un jeton ; la ville partagée vit dans `server/src/ville.js` (`/api/ville`).
- Annonces des sorties : `releases.js` + `artists.json` (ajouter un artiste = une ligne, puis `deploy.sh`),
  minuteur `onirique-releases.timer` le jeudi à 23 h 59, par le bot « nouveau » dans 💿・sorties du nouveau serveur
  (son jeton passe devant celui du premier bot dans `onirique-releases.service`).
- `/sortie` (`sorties.js`) : la dernière sortie de chaque artiste d'`artists.json` (option « artiste » pour un seul), postée
  en embeds dans le salon ; 1 fois par minute et par serveur. Albums déjà lus gardés dans `STATE_DIR/sorties.json`, rempli au démarrage.
- Patch notes : chaque soir à 23 h 59, tous les commits de tout le monde, sauf ce qui est réservé aux fondateurs
  (VANISH, onglet KNOB, simulation d'achat, administration, mises à jour réservées aux fondateurs comme ONIRIQUE
  TUNER 1.4.0 et son algorithme NEW tant qu'elles ne sont pas rendues publiques). Envoi : `node deploy/patchnote.mjs <fichier>`
  (fichier hors du dépôt) ; `--last` donne le dernier commit annoncé. Vignettes : `tools/patchnotes/render.js`.
- Construire le serveur (rôles, catégories, salons, permissions) : un plan JSON, puis
  `node deploy/discord-build.mjs etat|essai|appliquer plan.json` (format en tête de `server/discord-bot/build.js`).
  Toujours `etat` puis `essai` avant `appliquer` ; rien n'est supprimé sauf ce que le plan nomme dans « supprimer ».
  Le bot doit être Administrateur avec son rôle tout en haut. Un salon recréé change d'id : revoir `ANNOUNCE_CHANNEL_ID`
  (`releases.js`) et `/etc/onirique/patchnote-channel`.
- Second bot (autre application, autre jeton, même code) : `ssh -t root@212.227.165.177 onirique-discord nouveau`,
  puis `BOT=nouveau node deploy/discord-build.mjs …` ; plan du nouveau serveur : `deploy/discord/nouveau-serveur.json`.
- Arrivée : salon « vérification » → bouton « Entrer » → captcha (instrument à cliquer) → rôle « Membre » (`verify.js`).
  Garde par le bot (`garde.js`, règles dans `garde-rules.js`) : liens d'arnaque retirés, slowmode de 5 min quand un salon
  s'emballe, « retour contre retour » dans partage-tes-sons (un avis de 40 caractères en réponse = un son, le premier offert ;
  compte dans `STATE_DIR/retours.json`). Lire les messages demande « Message Content » (ONIPEAK l'a, l'ancien bot non :
  le bot ne demande l'option que si l'application l'a). Après le captcha, accueil guidé en 3 étapes (ici et en privé).
  Vocaux à soi : rejoindre « ➕ Créer ton salon » crée un vocal ouvert à tous où seule la personne a des droits, `/fermer` et
  `/ouvrir` pour le fermer (invités seulement, `/inviter`) ou le rouvrir, `/expulser` pour sortir quelqu'un et lui fermer l'entrée, supprimé une fois vide (`rooms.js`). Sur le nouveau
  serveur, aucun rôle n'a de droit de modération (expulser, rendre muet, déplacer, gérer…) : seuls la personne dans son
  vocal à soi et les votes /mute et /ban en ont. Ne pas en remettre dans le plan. Un serveur sans ces salons n'est pas concerné.
- Métiers : les rôles rangés sous le séparateur « ━━ MÉTIERS ━━ » forment le menu du salon « tes-rôles » (`metiers.js`) ;
  ajouter un métier = créer le rôle à cet endroit. Le bouton ouvre un menu privé déjà coché avec les métiers de la personne.
- La vérification donne Membre et les séparateurs MÉTIERS et MEMBRES (ÉQUIPE en plus pour l'équipe). Aux personnes déjà
  là : `BOT=nouveau node deploy/discord-build.mjs membres` (option « Server Members Intent » du bot à activer avant).
- Tous les messages du bot sont des embeds construits par `look.js` ; panneaux fixes (vérification, règles, métiers,
  vocaux) dans `panneaux.js`, refaits au démarrage. Images dans `site/assets/discord/` : `logo.png` 256², `pied.png`
  64², `bandeau-{verification,bienvenue,regles,metiers,vocaux,musique}.png` 1200 × 400 ; remplacer une image = monter
  `V` dans `look.js` (cache de Discord).
- Ces images et leurs variantes (bandeaux d'annonces, filets de fin d'embed, icônes, bannière du serveur et du bot,
  fond d'invitation) sortent de `tools/discord-embeds/images.html`, à partir du glyphe des logos Discord : modifier la
  page puis `app/node_modules/electron/dist/electron.exe tools/patchnotes/render.js tools/discord-embeds/images.html site/assets/discord`.
- Aucune mention d'outil dans les notes ; apostrophes françaises.
- Catégorie ONIRIQUE du nouveau serveur : panneaux à boutons-liens dans « site », « application » et « aide »
  (`liens.js`, posés par `panneaux.js`) ; forum « plugins » (un fil par plugin) et annonces du salon « boutique » tirés de
  `/api/catalog` toutes les 10 minutes (`boutique.js`, état dans `STATE_DIR/boutique.json`). « bugs » et « idées » restent
  des salons libres. Patch notes : `/etc/onirique/patchnote-channel` = 📝・patch-notes du nouveau serveur, envoyées par le
  bot « nouveau » ; la tâche du soir lance le `patchnote.mjs` d'origin/main (le dossier partagé peut être en retard).

## Pièges
- Appliquer tout le plan recrée ce qui a été retiré à la main sur Discord : pour ne changer qu'une catégorie, partir de
  `etat` et n'y remplacer que cette catégorie.
- Un « allow SendMessages » ou « MentionEveryone » sur le rôle ONIRIQUE (porté par toute l'équipe) passe par-dessus le
  « deny » de Membre : tous pouvaient écrire dans ACCUEIL et ONIRIQUE et faire @everyone. Aucun rôle n'y écrit, sauf
  dans aide, bugs et idées ; le bot (administrateur) et le compte propriétaire du serveur écrivent partout. Nouveau serveur : `BOT=nouveau`.
- Des rôles créés quand le rôle du bot est encore en bas restent tous à la même position que lui : le bot ne peut
  plus ni les ranger ni les donner, et le glisser sur Discord ne change rien (il y paraît déjà en haut). « appliquer » les
  renumérote alors tous, bot compris.
- Un panneau posé avant que ses images existent garde l'image cassée (cache de Discord) : monter `V` dans `look.js`.
- discord.js refuse un embed au texte vide (« Received one or more errors ») : ne jamais en construire un avec ''.
- Poser les panneaux à chaque création de salon, en parallèle, les a postés en double : une seule pose à la fois (`panneaux.js`).
- yt-dlp : le client `android_vr` répond 403.
- Pages publiques Spotify : seul l'en-tête `User-Agent: Mozilla/5.0` reçoit la page complète.
- `/play` : « YouTube bloque le bot » = l'adresse du VPS est bloquée et les cookies du compte de secours sont absents
  ou périmés : relancer `onirique-youtube-cookies` (voir google.md).
- Votes /mute : ne pas se fier à `member.voice.channelId` (cache du bot, parfois faux) ; demander le mute à Discord et lire l'erreur 40032 (« pas en vocal »).
