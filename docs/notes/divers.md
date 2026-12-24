# Divers

## ROCKY (mascotte 3D)
- `tools/rocky/rocky3d.py` (Blender, Cycles CPU) rend les animations ; `tools/rocky/pack.py` produit
  `site/assets/rocky/` (7 humeurs, planches CLOUD, portrait). Rendu complet : environ 20 min.
- Inspiré d'un film protégé : garder l'esprit, pas le personnage (visage et braise ONIRIQUE).
- Après un rendu : augmenter `?v=` dans `rocky.js` et `rocky-builder.js` (et `site-nav.js?v=` sur toutes les
  pages si `rocky.js` change). Si la pose HOLD change, recaler `SPRITE` et `CARD` avec le `hands.json` de pack.py.

## Trailer et Instagram (`trailer/`, non suivi par git)
- Rendu par `app/node_modules/electron/dist/electron.exe trailer/render.js` (sans ffmpeg). Ne pas commiter le MP4.
- Pièges : une fenêtre Electron plus grande que l'écran est réduite (`setBounds` après création) ; l'encodeur AAC
  n'accepte que 96, 128, 160 ou 192 kbit/s. Les données plugins et outils y sont écrites en dur.
- Tuto Builder (`trailer/tuto-builder.js`) : filmé sur la vraie page Builder, servie par un serveur local jetable
  (`trailer/tuto-builder-serveur.mjs`, compte ONIRIQUE de test), jamais la production ; `--still` pour des images fixes.
  Pièges : avec `zoomFactor`, `sendInputEvent` compte en pixels de fenêtre (CSS × zoom) ; un `<select>` natif ne se
  dessine pas hors écran ; la capture prend ~70 ms par image, la page vit donc deux fois plus vite que la vidéo.

## Scan des prods volées (ACRCloud)
- 4 extraits de 12 s par prod ; un titre n'est retenu que s'il est reconnu sur au moins 2 extraits au même
  décalage (±3 s). Clés posées par `onirique-acrcloud`. En cas d'échec, lire l'erreur dans `sound_scans`.

## Espace privé Art Solidaire (`site/artsolidaire.html`, `server/src/artsolidaire.js`)
- Bureau interne de leur album caritatif (D.A de leur Instagram : fenêtres années 2000, cœur « A » violet), non
  référencé. Le mot de passe du projet est posé par un admin ONIRIQUE connecté, depuis la page même (menu Démarrer,
  ou l'écran d'accueil tant que l'espace est fermé). Puis chacun entre à son nom avec son propre mot de passe, choisi
  en s'inscrivant (ou à la première entrée, pour quelqu'un ajouté par l'admin). Le compte « Art Solidaire » administre
  l'espace : lui seul (et les admins ONIRIQUE) publie les annonces, tient tracklist, calendrier, charte et pochette,
  range les icônes du bureau pour tout le monde et efface le mot de passe d'un membre qui l'a oublié. Son premier mot
  de passe est posé par un admin ONIRIQUE connecté, en choisissant « Art Solidaire » dans « Qui es-tu ? ». Fichiers dans `data/artsolidaire` (50 Go au plus, hors de la sauvegarde de la nuit), seul l'audio s'ouvre dans la page.
- Le fond est une scène Blender (`tools/artsolidaire/scene.py`, Cycles sur la carte graphique) : un toit à l'aube, une
  personne en tenue sombre et écharpe rose au vent (la tenue de la pochette « Là où fleurissent les pierres »). Deux
  calques, `fond` et `devant` (guirlande, transparent), puis `tools/artsolidaire/post.mjs` (halo des lumières, WebP 2560 et
  1280 dans `site/assets/artsolidaire/`). Le 6e argument choisit l'angle (`contre-plongee`, retenu : vu d'en bas, de dos,
  la tête devant une lune géante ; aussi `profil`, `large`, `face`, `dos`), la lune et le vent suivent ; le mode
  `apercu` rend tout dans une seule image. Le mode `film` rend le fond en boucle de 8 s (192 images : écharpe au vent,
  nuages et fils devant la lune qui glissent, étoiles qui scintillent ; la première image est le `fond`), puis
  `tools/artsolidaire/film.mjs` y met le même halo et encode `ciel.mp4` et `ciel-1280.mp4` avec le FFmpeg de Blender
  (`encode.py`), un ffmpeg quelconque ne faisant que mettre l'index en tête sans réencoder ; la page la fond par-dessus
  l'image fixe après l'arrivée. Piège : l'encodeur `h264_mf` (ffmpeg de CapCut) plante au-delà d'une dizaine d'images. Les vues `perso-a` à `perso-d` montrent le personnage sous quatre angles :
  les regarder avant de publier (vêtements qui dépassent, mains, semelles). Pas de texte, de casque ni de cœur dans
  l'image, à leur demande ; vêtements en métaballes avec des plis, jamais en blocs.
  Piège : des milliers d'objets créés un par un rendent Blender très lent ; la ville est faite en un maillage par matière.
  Piège : une métaballe de raideur 2 gonfle ses voisines (le torse faisait enfler les bras) ; raideur 8, rayon / 0,76.
  Piège : des articulations posées à l'œil ont donné des bras impossibles (avant-bras de 39 cm, manches de 16 cm de
  rayon, main qui pend dans le vide) ; mesurer bras 0,28, avant-bras 0,27, main 0,19, et poser le coude sur un appui.
  L'intro est un film de 5 s sur la scène même (`intro()` et `lumieres()`), une fois par session, `?intro` la rejoue :
  lune, étoiles, lanterne et bougie sont lues dans `fond-1280.webp` par zones en fractions de l'image. Nouveau décor :
  refaire ces zones et le point de départ de la caméra, sinon le film allume des lumières au mauvais endroit.
- Prods en .zip (`/api/artsolidaire/prods.zip`, avec `zipstream.js` d'ENVOI), BPM et tonalité trouvés dans le navigateur
  au dépôt (`bpm-key-worker.js`), « Écouter l'album » (dernière version de chaque titre), pastilles des nouveautés par
  fenêtre (heure du serveur gardée par membre dans le navigateur) et rafraîchissement toutes les 30 s, sans redessiner
  une fenêtre où l'on écrit.
- Pochette : un fichier de genre `pochette` (gérant seul, JPEG, PNG ou WebP vérifié par ses premiers octets, 20 Mo au
  plus, une seule à la fois), seule image affichée dans la page. Le lecteur flottant de l'album se ferme en arrêtant l'album.

## Chiffres Spotify des profils (CaptAPI)
- Ce sont des chiffres **publics** (auditeurs mensuels, abonnés, écoutes des titres du top, villes), pas ceux de
  Spotify for Artists, qui n'a pas d'API. Réservé aux fondateurs (rôle `founder`) : chaque lecture coûte un crédit
  CaptAPI, une par jour au plus par artiste (`server/src/spotifystats.js`). Clé posée par `onirique-captapi`.

## IA des paroles (CUT, CLOUD : `site/assets/ai-lyrics.js`)
- Demucs isole la voix ; des paroles écrites sont calées lettre par lettre sur cette voix (wav2vec2 français,
  `ctc-worker.js` + `ctc-align.js`, 632 Mo, WebGPU avec demi-précision) ; sans texte, Whisper écrit puis chaque mot est
  recalé de la même façon. Sans carte graphique adaptée, l'ancien calage par les mots de Whisper prend le relais.
- Mesuré sur les titres du CLOUD calés à la main (8 titres mot par mot, 42 ligne par ligne) : erreur médiane 50 ms,
  73 % des mots à moins de 100 ms (contre 160 ms et 26 % avant). Réglages dans `SETTINGS` de `ctc-align.js`.
- Références : les titres calés à la main ont ~50 % de centièmes pairs et des écarts irréguliers ; ceux calés par l'IA
  ont surtout des centièmes pairs, et des écarts réguliers trahissent des temps interpolés (pas une référence).
- Pièges : les modèles MMS de Meta (forced-aligner) sont sous licence CC-BY-NC, interdite ici ; vérifier la licence de
  tout modèle avant de l'essayer. Deux titres du CLOUD ont des temps faits sur une autre version du son (décalage
  constant d'une minute) : les écarter d'une mesure.
- Voix (CUT, `voices.js` + `voices-worker.js`) : une empreinte WeSpeaker ResNet34 (26 Mo, CC BY 4.0 : le crédit reste
  dans l'aide de CUT) par phrase, puis regroupement. Seuils mesurés : dialogue de film ~0,5 même voix, ~0,3 entre deux
  (seuil 0,4) ; voix d'un son plus proches (seuil 0,36, et lissage par parties). Isoler la voix d'un film n'aide pas.
  Limites : une phrase de moins d'une seconde (« Quoi ? ») et deux rappeurs au timbre proche peuvent tomber dans la
  mauvaise voix : un clic sur la phrase corrige. WavLM-sv écarté (pas de licence indiquée).

## Arborescence de CUT et AUTOMATIQUE (`server/src/cutbrain.js`, `cut-brain.json`)
- L'arbre part de la recette de `cut-brain.json` (une feuille = un réglage de `prefs` dans `site/cut.html`, mêmes clés et
  mêmes valeurs) : une feuille ajoutée là doit exister dans CUT. Menu « Arborescence » de CUT, réservé aux fondateurs.
- Nourri par les exports (case « Aider CUT à apprendre », cochée au départ) : réglages, 3 images réduites, mesures du
  passage (tempo, place, énergie, drop ; jamais le son), noms des fonds, textes ; et le rôle du compte, jamais qui. Aussi par
  les corrections faites après AUTOMATIQUE (comptent triple) et les leçons des fondateurs. Les TikToks d'AUTOMATIQUE ne votent
  pas. Proposition à valider : 5 TikToks et 60 % d'accord ; un refus tient 30 jours. Images et textes gardés un an.
- Cadre légal : article 19 des CGU (licence limitée à l'amélioration de CUT) et paragraphe « cut » de la confidentialité
  (intérêt légitime, opposition par la case). Changer ce qui part = changer ces deux textes.
- AUTOMATIQUE : durée de l'arbre et meilleur passage, paroles par l'IA, style de l'arbre, fonds tirés au hasard dans la
  banque si aucun clip (3 films essayés), réplique qui reprend des mots du passage et finit sur une question, image froide
  retirée sur un film sombre, export sans Shorts ni Reels automatiques, gardé dans le cloud CUT.
- Avant de monter un TikTok soi-même pour un fondateur : lire l'arbre (`/api/cut/brain`, session fondateur).
- Canvas Spotify (`site/assets/canvas-spotify.js`, bouton dans CUT, `cut#canvas`) : un shader WebGL 2 par style (`canvas-styles.js`), chaque mouvement
  revient à son départ (boucle sans raccord) ; 237 images pour « 8 s » (Spotify refuse ce qui dépasse 8 s).
- Cockpit, plusieurs comptes TikTok (table `cockpit_tiktok`, les autres que le principal) : le compte d'une publication se lit dans son
  lien ; objectifs, paliers, plan, usure et courbe d'abonnés = compte principal seul ; une analyse par autre compte, une médiane par compte
  dans Campagnes. Un compte retiré garde sa ligne (active = 0), sinon ses vidéos passeraient pour celles du principal.
- Appweb du Cockpit : carte « Mets le Cockpit sur ton écran d’accueil » en haut de la page (cachée une fois installée, puis elle propose les
  notifications). `site/cockpit-sw.js` (portée `/cockpit` seulement) garde la page et ses fichiers ; `sw.js` ne fait que les notifications.
  La dernière journée lue est gardée sur l'appareil (`onirique.cockpit.last`) : ouverture immédiate, lecture hors connexion. Pas de
  `prompt`/`confirm` : `ask()` (feuille du bas). Pièges : une page atteinte par `compte?next=…` doit être dans la liste de `compte.html`,
  sinon on reste bloqué sur le compte dans l'application ; un lien vers « / » n'a pas de retour sur iPhone.
- L'atelier du Cockpit apprend : `extraits.js` (film ou univers, d'après le nom, le dossier, puis une image regardée par l'IA ; moments déjà
  montrés, table `cut_bg_uses`, gardée même si la vidéo part), `descriptions.js` (recettes mesurées sur les comptes de l'arborescence et les
  vidéos du membre, lues aussi par CUT via `/api/cut/captions`), `apprentissage.js` (réglages tirés de l'arborescence, corrigés par les
  résultats, essais de la semaine par l'IA puis contre-lecture). Les mesures sont calculées, jamais écrites par l'IA. Option « sans extraits
  de films » : `cockpit_settings.pilot_films`. Export de l'atelier : 60 i/s, crf 11, 50 Mb/s au plus.
  Piège : comparer des habitudes entre comptes ou entre types de vidéo donne de faux effets (l'émoji paraissait mauvais parce que les vidéos
  sans film en ont moins) : toujours à l'intérieur du même compte et du même type.
- Campagnes du Cockpit (`server/src/campaigns.js`, `cockpitsongs.js`) : le moteur décide (verdicts, budgets, conditions lues
  sur l'aide de Spotify en novembre 2026, à relire de temps en temps), l'IA du VPS (même file que le superviseur) ne fait que
  conseiller, son par son. Catalogue : page Spotify réglée, puis API publique de Deezer (jamais les pages internes de Spotify).
- Morceaux en campagne (`server/src/selection.js`, léger ; analyses et routes `/api/cockpit/morceaux` dans `morceaux.js`) : la sélection de
  l'artiste (`cockpit_campaign_songs`, active / pause / off, historique dans `cockpit_campaign_log`) est la seule source : plan, journée,
  atelier (`make` refuse), juge et agent des campagnes ne servent que les morceaux actifs. Au premier passage, un membre qui se servait déjà du
  pilote retrouve ses sons « repris » en campagne ; un nouveau part de zéro. Chaque vidéo montée par le Cockpit a une génération
  (`cockpit_generations` : morceau, recette, sources, statut), gardée quand la vidéo part du cloud. `cut_videos.origin = 'cockpit'` range une
  vidéo dans « Générées par Cockpit » (cloud CUT, `mes-videos`, CUT) ; un import ou un montage à la main ne l'est jamais, une retouche
  (`?from_video=`) garde l'origine et la génération. Recettes et réglages de l'atelier : seulement les vidéos prouvées du morceau (sa phrase,
  sa vidéo CUT, la musique TikTok, le son TikTok d'une vidéo prouvée, ou choisi par l'artiste), jamais sur moins de 3 vidéos. Qualité d'une
  vidéo : rendement de vues (45 %) corrigé par enregistrements, partages, commentaires et j'aime pour 1 000 vues ; beaucoup de vues sans
  engagement = vidéo faible. Bilans 24 h, 72 h, 7 jours : `cockpit_post_snaps`, relevés des 10 premiers jours. Temps de visionnage et
  complétion : absents des pages publiques de TikTok, donc jamais affichés. Essais : `server/test/morceaux.mjs` (plusieurs artistes).
- Monter la semaine (`cut#plan`, `site/assets/plan-cut.js`) : le plan du Cockpit (7 jours glissants, `toMount`) passe en file dans AUTOMATIQUE
  (fondateurs), chaque vidéo partant de sa phrase ; gardée avec phrase, format et jour (`cut_videos`), elle prend sa place dans le
  plan et les donne à sa publication. Formats montés : réplique → drop, univers visuel en série, clip + paroles.
- Pilote du Cockpit (`server/src/pilote.js`, règles sans base dans `pilotregles.js`) : aucune saisie. `accroches.js` remplit la banque avec les
  paroles du CLOUD (sons sortis seulement : un inédit n'est jamais proposé), les formats viennent des montages CUT et des hashtags, les TikToks
  arrivés seuls se relient à leur vidéo. Rendement d'une vidéo = ses vues / médiane de ses 10 voisines dans le temps (jamais une moyenne globale).
- Atelier (`server/src/atelier.js`) : ffmpeg + ASS sur le VPS (nice 19, un montage à la fois, ~75 s), deux jours d'avance, dans le style des derniers
  montages CUT. « Réplique → drop » reprend les répliques choisies dans CUT et celles trouvées dans les films de la banque de fonds (3 fois en 14 jours
  au plus), sinon le film passe seul. Contrôle avant d'entrer au cloud CUT (durée, son, noir, texte) ; vidéos jamais publiées effacées à 30 jours, sauf celles que l'artiste garde (« Garder », `detail.keep`).
- Répliques (`server/src/repliques.js`, `ecoute.py`) : faster-whisper large-v3-turbo (MIT), installé par `onirique-repliques` dans
  `/opt/onirique-repliques`. Les vidéos d'au moins 60 s de la banque du membre (jamais celle d'un autre) sont écoutées une fois, par morceaux de
  5 minutes, quand le serveur est calme ; 3 fois la durée du film, 2,2 Go de mémoire. Passages de 8 à 20 s notés par des règles, puis par le juge.
  whisper.cpp du paquet Ubuntu écarté : 10 fois la durée. Pour rechoisir après un changement de règles : effacer le film de `cut_replicas` et de `cut_bg_words` (il est réécouté).
- Piège : `/tmp` du VPS est en mémoire vive, y poser un modèle la remplit ; essayer dans `/opt`.
- Piège : faster-whisper 1.2.1 ne lit plus un fichier avec PyAV 19 (`metadata_errors`) : lui donner les échantillons (WAV 16 kHz).
- Piège : `prlimit --data` compte la mémoire réservée (4,7 Go pour 2,1 Go utilisés) : un plafond essayé à la main sans lui ne prouve rien, essayer la commande exacte du serveur.
- Piège : `cut_videos.detail` est vide pour une vidéo faite à la main dans CUT ; `JSON.parse(null)` rend `null`, d'où la valeur par défaut dans `json()`.
- Juge : l'IA du VPS note les accroches entre 1 h et 6 h (elle ne choisit que parmi elles). « L'avis franc » n'est que des règles chiffrées.
- Superviseur (`server/src/cutagent.js`) : une IA gratuite sur le VPS (Ollama + `gemma3:4b`, licence Gemma ; Qwen écarté,
  licence non indiquée), installée par `onirique-superviseur`. Seulement sur le bouton « Demander son avis » ; bridée par
  systemd (3 cœurs, Nice 19, disque en idle, 6 Go, modèle déchargé après chaque réponse, 127.0.0.1 seulement). Une relecture
  prend quelques minutes. Une panne n'est qu'un état gardé (« sans-ia », « erreur ») : le site n'en dépend pas.
- Les liens TikTok des leçons sont lus par le serveur (yt-dlp en priorité basse, sinon la page d'intégration de TikTok) :
  description, auteur, vues, j'aime, musique, couverture réduite ; montrés dans l'arbre et donnés au superviseur.
- « Analyser un compte TikTok » (`server/src/cutaccount.js`) : yt-dlp liste les 40 dernières vidéos d'un profil public
  (`--flat-playlist -J` donne vues, j'aime, partages, enregistrements, durée, musique, couverture), télécharge en 480p les 3
  plus vues et la moins vue pour 3 images ffmpeg et leurs sous-titres, puis l'IA du VPS compare (forme de réponse imposée).
  Une analyse à la fois, file commune avec le superviseur, tout en priorité basse ; gardée un an.
- Piège : les polices de l’atelier (woff2) passent par libass, dont la taille compte la hauteur de ligne : facteur `line` de chaque police.
- Piège : un `ALTER TABLE` en tête d'un module importé par `cockpit.js` s'exécute avant la création de `cockpit_posts` (imports ESM d'abord) : toutes les bases neuves cassent ; garder ces modules légers (`selection.js`) et les analyses à part.
- Refonte du Cockpit (déc. 2026) : cinq destinations (Aujourd'hui, Contenus, Musique, Résultats, Plus) ; les anciennes adresses (`#jour`,
  `#semaine`, `#stats`, `#campagnes/…`, `#contenu/…`, `#plus/sorties`) sont redirigées par `readHash` (notifications déjà parties, favoris,
  raccourcis de l'icône). « Aujourd'hui » lit `/api/cockpit/guide` (`conseils.js`) : vue d'ensemble, 3 actions au plus (pourquoi, sur quoi,
  morceau, but, comment ; source `regle` ou `ia`), alertes, états de synchronisation, plan de sortie. Les définitions (moments de la journée,
  médiane, fiabilité, corrélation) sont dans `periodes.js`, pas recopiées ailleurs. L'analyse « ce qui marche » ne compte que les TikTok ;
  Reels et Shorts n'entrent que dans le tableau par réseau. Les points ne comptent plus les vidéos montées par l'atelier.
- Expériences (`experiences.js`, `cockpit_experiments`) : proposées depuis les pistes d'un morceau et les idées de l'IA, acceptées ou refusées par
  l'artiste, une seule en cours par morceau ; l'atelier applique le réglage à une génération sur trois (`detail.experiment`), le bilan compare aux
  autres vidéos du même morceau (« net » : 5 vidéos de chaque côté et 15 %). Réglages possibles : gènes de montage, format, accroche
  (phrase jamais publiée) et passage du morceau ; `appliedTest` ne marque une vidéo comme essai que si le réglage a vraiment été appliqué.
- Six systèmes de carrière (déc. 2026, interface `site/assets/cockpit-carriere.js`, test `server/test/carriere.mjs`) ; la destination
  « Résultats » s'appelle « Croissance » (la clé d'adresse reste `resultats`) :
  - Laboratoire IA (Contenus → Laboratoire IA) : modes manuel / assisté / automatique et plafond de vidéos d'essai sur 7 jours
    (`cockpit_settings.lab_mode`, `lab_cap`) ; hypothèses de l'artiste ; historique relu par l'IA (`testedOf`) pour ne pas refaire un essai conclu.
  - Directeur de sortie (`sorties.js`, même table `cockpit_releases` étendue) : fiche, chronologie calculée (étapes déplaçables, cochables),
    préparation (ce qui est « déclaré » ne peut pas être vérifié), lien ONIRIQUE existant comme Smartlink (clics ≠ écoutes), bilan, rappels à 11 h.
  - Mon audience (`audience.js`, `cockpit_audience_metrics`) : exports CSV de Spotify for Artists ou saisie datée, chaque plateforme à part,
    constats seulement quand les chiffres les justifient. Adresses `/api/cockpit/mon-audience…`.
  - Variantes (`variantes.js`, `cut_videos.parent_id`) : générations `via = 'variante'` dans la même file que l'atelier ; supprimer une
    variante ne touche jamais la vidéo d'origine.
  - Créateurs & UGC et Réseau (`reseau.js`, `cockpit_ugc`, `cockpit_contact_log`, `cockpit_contacts` étendue : une seule liste de contacts) :
    adresses collées à la main ou recherche YouTube officielle ; « officiel » seulement par l'identifiant du son, sinon confirmé par l'artiste ;
    jamais de téléchargement ni d'envoi de message par le Cockpit. L'ancienne adresse `#plus/contacts` mène à `#resultats/reseau`.
  - Pièges : `PUT /api/cockpit/audience/:day` existait déjà et avalait `/audience/metric` : d'où le préfixe `mon-audience`. Un sous-titre long
    dans `headOf` ne se coupe pas et élargit la page sur téléphone : `.view, .sub` ont une colonne `minmax(0, 1fr)`.
- Rotation, conseils par morceau, UGC guidée, Visual Finder (déc. 2026, test `server/test/rotation.mjs`) :
  - Sons en rotation (`rotation.js`, `cockpit_rotation`, `cockpit_settings.rotation_on/rotation_mode`) : 1 à 3 sons sur Aujourd'hui ; allumée,
    elle remplace les campagnes dans `activeSongs` (plan, journée, atelier, labo) ; tout son de la discographie peut être choisi, mais seuls
    les sons synchronisés (son CLOUD, fichier présent, paroles calées, phrases) sont montés (statuts `SYNC` : Synchronisé, Non synchronisé,
    Erreur) ; un son en attente ne cède pas sa place à un autre. Poids par priorité dans `orderPhrases` (`weights`).
- « Monter ma semaine » (déc. 2026, `masemaine.js`, test `server/test/masemaine.mjs`) : ouvert à tous les membres du Cockpit ; pas de
  second moteur : `cockpit_settings.mount_until` étend l'horizon de l'atelier du serveur à J+6, le plan reste `cockpitOf().toMount`.
  Programme versionné (`cockpit_programs`, `_program_versions`, `_program_actions`), page `cockpit#masemaine` relue en direct (avancement
  réel, jamais 100 % tant qu'une vidéo est en préparation). Une vidéo « validée » (`detail.validated`) n'est plus jamais remplacée
  automatiquement. Les points « vidéos montées » ne comptent pas les vidéos générées (`stockOf(…, true)`).
- Consignes à l'IA, par compte (`consignes.js`, `cockpit_consignes`, test `server/test/consignes.mjs`) : texte libre dans « Ma semaine » ;
  la citation entre guillemets est retrouvée dans `cockpit_phrases` sans IA et `make()` la prend pour chaque vidéo du morceau sur ce compte
  (avant les conseils, après une expérience d'accroche ou une variante) ; l'IA du VPS rend ensuite « ce que j'ai compris » et des réglages
  (gènes, format) filtrés par `cleanRules`. IA injoignable : `ai_state = 'echec'`, l'accroche reste appliquée. « Forcer cette accroche » (`forced`) : ligne cherchée dans les paroles de `promotable`, gardée en phrase cachée (`hidden = 1`, `auto = 0`) pour que seule la consigne la prenne ; effacée avec la consigne si aucune vidéo ne s'en sert.
- « Trier mes vidéos » (Mes vidéos CUT, catégorie Cockpit) : `cut_video_trash`, 7 jours pour restaurer ; ne touche que `origin = 'cockpit'`
  sans `edited_from` créées avant le décompte affiché ; les générations passent à « supprimee » (historique gardé).
  - Conseils par morceau (`conseilsmorceau.js`, `cockpit_song_rules`, `cockpit_song_rule_uses`) : tirés des recettes du seul morceau ; une règle
    par réglage, pour 1, 3, 5 générations ou jusqu'à désactivation ; `make()` les applique (gènes, format, phrase) et ne compte une génération
    que si la vidéo finale les respecte ; la recette de la génération les nomme.
  - UGC guidée (`ugcguide.js`, `cockpit_ugc_searches`, `cockpit_song_sounds`) : recherches prêtes ouvertes par l'artiste, adresse collée,
    aperçu oEmbed public sans clé, classements séparés récentes / anciennes ; aucune lecture de page ni surveillance.
  - Visual Finder (`visuels.js`, `cockpit_visual_refs`, `_collections`, `_searches`) : requêtes FR/EN par règles (et IA locale à la demande),
    liens vers les sources publiques ; une référence n'est utilisable dans CUT qu'avec preuve + usage commercial + modification confirmés, et
    toujours avec le fichier de l'artiste ; un fond relié à une référence sans droits confirmés est écarté par `backgroundsOf`.
  - Pièges : `planWeek` retriait les phrases (sortie, gagnantes, jamais testées) et écrasait l'ordre pondéré de la rotation : un seul son prenait
    toute la semaine. Les créneaux sont maintenant attribués par son (`rotation`), en déduisant les vidéos prêtes, car le plan est refait à chaque montage.
  - Pièges : un « aujourd'hui » en UTC (`toISOString().slice(0, 10)`) se trompe d'un jour entre minuit et 1-2 h à Paris : prendre le jour à Paris.
  - Pièges : `get()` de node:sqlite rend `undefined` (pas `null`) quand rien ne correspond : écrire `x ? {…} : null` pour une réponse JSON.
  - Pièges : la recette CUT d'une vidéo de l'atelier (`cutEditOf`) n'avait pas ses coupes (`manual: null`) : « Modifier » rouvrait CUT avec d'autres extraits. Les coupes (`shots`) sont gardées ; pour les vidéos d'avant, `/api/cut/library/:id/edit` les retrouve dans `cut_bg_uses`. Un univers en série listait tout son dossier : CUT retéléchargeait chaque fond et, s'il en manquait un, abandonnait les coupes ; `cutsOnly` ne garde que les fonds des coupes. Le style de l'atelier (texte, accroche, réplique, effets) part aussi dans la recette (`atelierPrefs`), et CUT repart de ses réglages de base pour une vidéo de l'atelier ; sans `introFor: ""`, CUT effaçait le moment et le texte de la réplique en recevant les fonds.
  - Pièges : `crDraw` gardait l'ancien rendu quand le conteneur était recréé vide (fiche du morceau) : il redessine désormais tout conteneur vide.
  - Bilan de la semaine (`bilan.js`, `cockpit_week_reviews`, `cockpit_review_recos`, réglage `cockpit_settings.learn_mode`) : calculé à la
    clôture du programme (ou à la main, provisoire), avec les qualités et recettes existantes (aucun second calcul) ; une vidéo générée non
    publiée n'entre dans aucun classement. Les recommandations passent à l'atelier comme règles de `cockpit_song_rules` (source `bilan`,
    `review_id`, `old_value`, 5 générations), par morceau seulement ; mode automatique : le « fiable » seul ; désactivé : règles du bilan
    arrêtées. Le bilan lance aussi `propose()` (les essais de la relecture IA ne restaient plus en attente jusqu'à l'ouverture de l'application).
  - Pitch éditorial (`pitch.js`, `cockpit_pitches`, `cockpit_pitch_history`) : un seul enregistrement par morceau, montré dans la fiche du
    morceau et dans la sortie (`releaseId`) ; son et version pris par identifiant dans ONIRIQUE CLOUD (aucune copie), paroles du CLOUD
    (sans repères de temps) ou collées, à confirmer. L'IA du VPS travaille en tâche de fond (`job`) ; une version qui affirme une
    production, un instrument, une collaboration ou un chiffre absents des faits est écartée. Sans IA : brouillon par règles.
    Spotify ne publie pas de limite de caractères : l'artiste la recopie du formulaire. Le guide (aide Spotify relue le 4/12/2026) est
    statique : le serveur ne fait aucune recherche sur Internet. « Copié » n'est jamais « soumis » ; un pitch validé n'est jamais remplacé
    sans confirmation ; « soumis » (déclaré par l'artiste) coche le pitch dans la préparation de la sortie.
  - Son relié (`cockpit_song_links`, `linkedTracks` et `linkSong` dans `accroches.js`) : un titre du CLOUD par morceau, choisi dans la fiche
    du morceau ou de sa sortie (même lien) ; il remplace celui trouvé par le titre et compte tout de suite pour l'atelier (`promotable`),
    sans attendre la date (sinon : 21 jours avant). Relier remplit la banque de phrases. L'ancienne colonne `cockpit_releases.cloud_track`
    est reprise une fois au démarrage puis vidée.
  - Retirer un morceau (`DELETE /api/cockpit/morceaux/:key`, `cockpit_hidden_songs`) : masqué dans `songsOf`, hors rotation et campagnes,
    ses sorties supprimées ; CLOUD, vidéos, phrases et chiffres restent. Une nouvelle sortie au même titre le fait revenir.
  - Pièges : après 22 h 30 (`LATE`, pilote.js), plus rien ne se monte pour le jour même ; « Ma semaine » ne compte plus ces vidéos « en préparation »,
    et `test/masemaine.mjs` attend six jours à cette heure-là (il échouait le soir et bloquait `deploy.sh`).
  - Pièges : `crDo` redessine la vue par `career()`, qui ne relance pas la fiche du morceau (`renderSong`) : une carte de cette fiche se
    redessine elle-même après son action.
  - Pièges : dans `directorCard`, une variable locale `head` masquait l'aide `head()` : la fiche d'une sortie plantait en production dès
    qu'une sortie existait. Ne pas réutiliser le nom d'une aide commune pour une variable.
  - Pièges : un commentaire `//` ajouté au milieu d'une ligne de cockpit.html avale la fin de la ligne (et tout le script) : jamais de
    commentaire de ligne dans une instruction écrite sur une seule ligne.
- Envoi TikTok officiel (`tiktok.js`) : Login Kit + Content Posting API en mode Upload (brouillon dans la boîte de réception, portée
  `video.upload`), pas de Direct Post (interdit aux comptes publics avant l'audit, et l'artiste ne veut pas de compte privé). Jetons scellés
  côté serveur, accord explicite avant l'envoi, un seul envoi par vidéo et par compte ; états envoi → traitement → boite (SEND_TO_USER_INBOX)
  → publiee, suivis par `followDue` (boîte : 7 jours, toutes les 10 min) ; la vidéo n'entre au journal qu'à PUBLISH_COMPLETE.
  Clés posées par `onirique-tiktok` (d'abord celles de la Sandbox « Cockpit » pour filmer la démo de l'audit, puis celles de la Production).
  Domaine onirique.store vérifié chez TikTok par `site/tiktokFOCG….txt` : ne pas le supprimer.
  Pièges : un morceau plus grand que le fichier est refusé (« chunk size is invalid ») : jusqu'à 64 Mo, un seul morceau de la taille du fichier.
  Le collage dans une saisie masquée par `ssh -t` coupe le secret : `'secret' | ssh root@… onirique-tiktok presse-papiers <clé>`.
  Adresse de retour à déclarer chez TikTok : `https://central.onirique.store/api/cockpit/tiktok/callback` (`PUBLIC_URL`).
- Piège : `cockpit_generations.id` est un TEXT sans valeur par défaut ; une ligne insérée sans id a un id NULL et toutes se confondent.
- Piège : dans la page, `.view` sert aussi à des listes (`#b-list`, `#r-list`) : viser `section.view` pour l'écran affiché.
- Piège : `clips.length = 0` sans vider `segments` fait planter l'aperçu de CUT ; passer par `dropClips()`.
- Pièges : le `fetch` de Node abandonne une requête sans réponse au bout de 5 minutes (délai d'en-têtes d'undici), or
  Ollama ne répond qu'une fois tout calculé : appeler l'IA par `node:http`. Sur le VPS (3 cœurs bridés : à 5, mesuré le 30/11/2026, l’IA écrit deux à trois fois moins vite, le VPS n’a que 4 vrais cœurs), gemma3:4b lit
  ~12 jetons de texte par seconde, ~2 minutes par image, écrit ~2 jetons par seconde : peu d'images, réponses courtes.

## BPM et tonalité (`site/assets/bpm-key-worker.js`), blanc du Downloader
- Le même worker sert à BPM et tonalité, PROD du Downloader, CUT, Mes sons, Stems et Transposition : après une
  modification, augmenter son `?v=` dans ces six pages. ONIRIQUE SESSION (dépôt OniriqueSession) en garde une copie
  identique dans `ui/assets/` : les modifier ensemble.
- Mesuré sur 95 prods dont le nom donne le BPM (60 avec la tonalité), les 240 s du milieu : BPM juste 87 %, tonalité
  juste 60 %. Profils de Krumhansl : 27 % (quinte ou majeur lus à cause des harmoniques des 808). Les noms se trompent
  parfois (même prod nommée 114 et 127 BPM).
- Tonalité depuis le 26 nov. 2026 : saillance des notes (harmoniques rendues à leur note), basse et aigu à part, profils
  appris sur 105 prods rap. En validation croisée sur ces prods : 64 % justes, contre 58 % avec Temperley et 29 % avec
  Krumhansl ; 9 sessions sur 12 justes quand tous les stems jouent ensemble (8 avec Temperley). Appris sur la chroma
  simple, un profil ne gagnait rien : c'est la saillance qui le rend utile. Le jeu d'essai (prods nommées d'un PC de
  studio, décodées en 22 050 Hz mono) n'est pas dans le dépôt.
- Pièges (export de CUT) : une grosse vidéo reçue en `blob` dans la page est coupée au bout de 6 Mo au plus quand le navigateur
  manque de place (journal nginx : 200 mais taille tronquée) ; l'export passe par un lien signé (`?link=1`).
- Pièges : compter 3 temps pour choisir le battement fait lire un tempo aux deux tiers (164 → 109) ; un MP3 garde
  25 ms de blanc (retard de l'encodeur) dans les logiciels qui ignorent son en-tête LAME : le WAV est exact partout.
  Les MP3 exportés par FL Studio n'ont pas cet en-tête (~29 ms de blanc au début).

## Page mix et master (`site/mix-master.html`, `assets/mix-master.js` et `.css`)
- Prestations : Mix, Master, Mix + master, les trois de `/api/devis` (`DEVIS_SERVICES`). Une nouvelle prestation s'ajoute
  aux deux endroits (`SERVICES` du script, liste du serveur). Pas de prix affiché : tout est sur devis.
- Réalisations : les crédits de l'administration où un ingé de l'équipe est coché. Ceux sans ingé sont nommés à part
  (« Faits avec nos plugins »), jamais comme des clients. Genre et prestation faite : champs du crédit dans l'admin ; le
  filtre par genre n'apparaît qu'à partir de deux genres renseignés.
- Avant / après : `site/assets/mix-demos.json`, vide tant qu'aucun artiste n'a donné son accord (la section reste cachée).
  Une démo : `{ "titre", "artiste", "genre", "prestation", "lien", "accord", "versions": { "original", "mix", "master" } }`,
  deux versions au moins, des extraits de 30 à 45 s calés au même départ (MP3 192 kbit/s ou WAV), dans
  `site/assets/mix-demos/`. Sans `accord` (qui, quand : « accord écrit de X, 2026-12-03 »), la démo n'est pas montrée.
  Le volume de chaque version est mesuré dans le navigateur et la plus forte est baissée au niveau de la plus faible.
  Monter le `?v=` de `mix-demos.json` dans `mix-master.js` après un changement.
- Mesure : `POST /api/devis/event`, un compteur par jour et par étape (table `devis_funnel`), sans cookie ni IP ; l'envoi
  réussi est compté par le serveur. Tableau dans l'admin, onglet Devis, « Parcours de la page ».
- Délais, retouches, livraison : la page et la FAQ renvoient au devis. Si l'équipe fixe une règle, la mettre dans la FAQ.

## CLOUD : la nouvelle interface (`site/assets/cloud/`)
- Choisie par appareil dans les Réglages du CLOUD (« Nouvelle interface », `localStorage "cloud.nouveau"`) ; l'ancienne reste celle par
  défaut. `<html data-monde="orage">` est posé avant le premier dessin ; sans lui, rien d'`assets/cloud/` n'est chargé.
- Les sons, envois, liens, ventes restent dans `mes-sons.html` : les modules appellent ses fonctions par leur nom (`data`, `player`, `api`,
  `render`…) et se redessinent à l'événement `cloud:rendu`. Renommer une de ces fonctions casse la nouvelle interface.
- `gl.js` et `orage.js` : la mer de nuages, les pochettes, le disque et les lettres (WebGL 2, sans bibliothèque) ; `monde.js` : la boucle, la
  souris ; `cloud.js` : la barre du haut, le Nuage, le mode scène ; `vues.js` : Sons, Retours, Pouls ; `chercher.js` et `recherche.js` : la
  recherche ; `ecoute.js` : comparaison de versions, enchaînements, lecteur flottant.
- Sans WebGL 2 ou en mode léger : la grille, sans 3D.
- Pièges :
  - un fichier modifié = un nouveau `?v=` partout, le même (page et imports) : nginx les garde un an. `server/test/cloud.mjs` le vérifie.
  - la traduction automatique ne lit pas ce dossier : ajouter l'anglais dans `tools/i18n/en/52-cloud-nouvelle-interface.json` (clés
    « cloud:: »), puis `node tools/i18n/build.mjs`.
  - dans l'application, `tool-skin.css` est tout en « !important » : `habillage.js` recopie `cloud.css` dans une couche pour repasser devant.
    Le CLOUD garé sous le mini lecteur (`onirique-parked`) doit garder un fond transparent, et rien ne s'y dessine.
  - sur iPhone et iPad, analyser le son en direct le coupe quand l'écran se verrouille : le décor y suit la forme d'onde du fichier.

## Application CENTRAL et navigateur
- L'application reste sur Electron ; son coût vient de l'application elle-même, pas du moteur.
- Navigateur : ~20 % de RAM en moins que Chrome, même CPU sur la page active. Ne pas promettre plus.
- Menu de l'application : `render` refait tout le menu à chaque dessin. `renderer/lumiere.js` (`eclairer`, appelé à la fin de `render`) anime le changement de rubrique et reprend où il en était. Pièges : en entrant dans un outil le menu se replie, l'ancienne case n'existe plus (la lumière part du point cliqué) ; faire tourner un bouton carré le change en losange (tourner l'icône, pas le bouton).
  - Pièges : le PC de Nov a les animations de Windows coupées (`prefers-reduced-motion`) et `essai.cjs` les force : une animation vue à l'essai manquait dans l'application. Depuis, `main.js` les force aussi, quel que soit le réglage de Windows (demande de Nov) ; le site, lui, le suit.
