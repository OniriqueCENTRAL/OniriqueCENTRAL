# Plugins

## Propriétaires (chacun décide de la D.A des siens)
- ONIRIQUE (compte git « ONIRIQUE ») : TUNER, CHANNEL STRIP, VERB, ENHANCER, PRISME.
- Tom (tomgurdian) : RESOBOX, ECHOBOX, MODBOX, METERBOX, DOUBLEBOX, PITCHBOX, WISP.
- Nov : VOCALBOX, VOCAL SPACER, THE CHOIR, EQ, RISER, PLAYER, BROADCAST, STREAM.
- RELIC : BLOOM. ABRASION : MIMIC, RAW, TAMA VOX.
- Un changement de `plugin-ui/` passe par `node tools/plugin-ui.mjs` (`--mes` / `--tous`) ; versions
  personnelles dans `plugin-ui/<propriétaire>/`. VERB et TUNER ont leur propre potard.

## Sources
- Dépôts privés `https://github.com/OniriqueCENTRAL/Onirique<NOM>.git` (RAW et TAMA-VOX sans préfixe).
  THE CHOIR est archivé (lecture seule).
- VOCALBOX, VOCAL SPACER, CHANNEL STRIP, EQ, WISP : un push sur `main` compile et publie tout seul ; le message du
  dernier commit devient la note de version. WISP (en bêta seulement) ne publie qu'une fois le secret
  `ONIRIQUE_PUBLISH_KEY` posé sur son dépôt ; d'ici là, ses binaires sont dans les artefacts de la compilation.
- PITCHBOX, RESOBOX, DOUBLEBOX, METERBOX, MODBOX, MIMIC : binaires sur les branches `ci-build-Windows` /
  `ci-build-macOS`, puis `deploy/publish-plugin.mjs` sur le serveur (dossiers `win/`, `mac/`, `notes.txt`).
- Les autres : compilés sur un PC Windows, publiés avec `deploy/add-version.mjs` (aussi pour le Mac : `… mac`).
- Mise à jour réservée aux fondateurs : `add-version.mjs … <notes> <win|mac> fondateurs` (ou `?foundersOnly=1` sur
  `POST /api/admin/products/:id/versions`, par un fondateur). Seuls les fondateurs la voient et l'installent ; les
  clients restent sur la version d'avant, sans mail ni remontée en boutique. `PATCH /api/admin/versions/:id`
  `{ foundersOnly: false }` (fondateur) la rend publique : le mail des nouvelles versions part alors.
- ONIRIQUE SESSION (dépôt `OniriqueSession`, application Python + pywebview, de Tom) : Windows en un seul .exe
  (PyInstaller `--onefile`) compilé sur un PC ; Mac à chaque envoi sur `master` par GitHub Actions (`mac.yml`), une
  .app Apple Silicon et une Intel, ouvertes une fois sur la machine de compilation (capture jointe aux artefacts). Une
  version n'a qu'un fichier Mac dans CENTRAL : celui d'Apple Silicon. L'interface tourne dans le Safari du Mac : pas
  de `(?<!`, de `color-mix` ni de propriétés CSS récentes, qui laissent la fenêtre vide ou sans couleurs.
- SESSION est aussi dans l'application CENTRAL (rubrique SESSION, mêmes droits que CUT) : la page `site/session.html`
  (fichiers dans `site/assets/session/`, copiés de `ui/` du dépôt OniriqueSession : les modifier ensemble) et
  `app/main/session/`, le portage en Node de la partie Python (lecture des stems, .flp octet pour octet identique,
  Pro Tools par PTSL en http2). Sa page ne reçoit pas l'habillage de la CENTRAL ; seule elle peut appeler
  `session:*`. LUNA (AAF, pyaaf2) et le Mac restent dans l'application à part.
- « Leveler les voix » (étape 01 de SESSION dans CENTRAL, pour tous ceux qui ont SESSION) :
  `site/assets/session/leveling.js`, sans changer l'application (tout dans la page, sortie en .zip téléchargé). Clip gain
  par mot ou syllabe (un gain par mot, changé dans les blancs), niveau mesuré sur les trames voisées (100 Hz-5 kHz) vers la
  médiane de la piste, ±0,5 dB laissés, -12/+9 dB au plus, souffles et silences jamais remontés. Réglé sur 6 voix d'ATARI
  et de « Briller » (écart-type entre mots 4,0 → 1,25 dB ; forme des mots moins abîmée qu'un leveling continu). Test :
  `server/test/leveling.mjs`. Pas dans l'application ONIRIQUE Session à part (à reporter dans son dépôt si demandé).

## Licences
- Kit commun : `plugin-license/` (source de vérité, notice dans son README), copié sous `License/` dans chaque
  plugin payant. Sans achat, l'écoute reste intacte et seul l'export devient du bruit blanc.
- Contrôle : `node tools/license-test.mjs <OniriqueLicenseTest.exe>` ; mode démo forcé : `ONIRIQUE_DEMO=1`.
  Ne pas toucher aux vraies licences de `ProgramData/Onirique/Licenses`.
- Le serveur refuse un plugin payant sans clé publique dans le binaire (`server/src/plugincheck.js`).
- Démos de la boutique : `tools/probe` sur le vrai `.vst3` (Windows), puis `deploy/attach-demo.mjs`.

## ONIRIQUE BUILDER (onirique.store/builder)
- Réservé aux ONIRIQUE (vip), beta-testeurs et fondateurs (menu du compte, `server/src/builder.js`) : on dessine un plugin dans le navigateur, on
  relie ses commandes aux moteurs ONIRIQUE (`site/assets/builder-engines.js`), puis « Envoyer dans ma Centrale »
  fige une version, lue par la Centrale sur `/api/builder/centrale` (les créations de ce compte seulement).
- Accès : ces rôles, ou une licence du produit `onirique-builder` : l'abonnement Builder (15,99 €/mois, posé une
  fois au démarrage, réglage `builder_abonnement` ; le prix se change ensuite dans le panel admin), pris sur la page
  Abonnement (`catalog.builder`). Chaque mois payé prolonge la licence ; résilié ou impayé, elle s'éteint : page,
  envoi, IA, `/api/builder/centrale` et le plugin connecté répondent 403, la Centrale retire licence et créations.
  Ni ALL ACCESS / à la carte, ni ALL LICENCE, ni un essai, ni les licences d'équipe (admin) ne l'ouvrent.
- Le produit reste « ONIRIQUE seulement » (0 € à l'achat : boutique, pages, soldes, calendrier le montreraient
  gratuit) ; `hiddenFrom` (app.js) et `entitlement` (licensing.js) l'ouvrent à qui a l'abonnement, et
  `kind: 'monthly'` se prend sans y avoir déjà droit.
- L'écoute du site est une version Web Audio des moteurs ; les 8 « moteurs d'origine » (`real: true`) portent les
  réglages des vrais plugins, joués en C++ par le plugin ONIRIQUE BUILDER (dépôt privé
  `OniriqueCENTRAL/OniriqueBUILDER`, moteurs copiés dans `Engines/`). Identifiants et bornes des réglages :
  les mêmes des deux côtés ; banc d'essai du plugin nourri par `node tools/builder-catalog.mjs`.
- La Centrale écrit les créations envoyées dans `ProgramData/Onirique/Builder/<id>.json` (`app/main/builder.js`)
  et les efface quand elles ne sont plus sur le serveur. Une cible de commande porte `log`, `step`, `choice`,
  `labels` : le plugin s'en sert tel quel, la page les remet à jour à l'ouverture d'une création.
- « Se connecter depuis le navigateur » dans le plugin : `POST /api/builder/link` donne un code (10 min), le plugin
  ouvre `/builder?connexion=CODE` (sans session, la page passe par `/compte?next=builder`), « Autoriser » crée un
  jeton à part (`builder_tokens`, en-tête `X-Builder-Token`), que le plugin reçoit une fois par `/api/builder/link/poll`.
  `/api/builder/plugin` rend alors toutes les créations du compte (dernier état enregistré, pas seulement les
  envoyées) ; accès perdu : 403. Le plugin garde jeton et liste dans `%APPDATA%/Onirique/Builder/` pour rouvrir hors
  ligne ; la licence, elle, vient toujours de la Centrale.
- Façade du plugin (0.1.2) : le code même du site, dans WebView2. `Face/sync.mjs` (dépôt du plugin) reprend de ce
  dépôt, par git, les styles et le rendu de `site/builder.html` (repères « Rendu des commandes », « Chaîne de moteurs »,
  « Souris »), `potards-dessins.js`, `builder-engines.js`, `:root` de `da.css` et les polices : après un changement du
  dessin du Builder, relancer `node Face/sync.mjs "<ONIRIQUE CENTRAL>"`, recompiler, publier. Ne pas renommer ces repères.
- Vue Routing (`#routing`, `site/assets/builder-plus.js`) : jusqu'à 4 voies parallèles (`module.lane` 0 à 3), la Sortie
  après leur mélange (`lane` -1), `data.routing` = { lanes: [{ gain, pan, on }], mix, out } ; une commande pilote aussi le
  routing (cible `{ m: "routing", p: "mix" | "out" | "laneN.gain" | "laneN.pan" | "laneN.on" }`). La vue est un schéma
  Entrée → voies → mélange → Sortie (moteurs en pavés qu'on glisse d'une voie à l'autre), puis « Branchements » :
  une commande à gauche, les réglages à droite, un câble par lien (dessiné par `draw()` d'après la mise en page).
- Façade : `face.shape` (rect, arrondi, capsule, biseau, rack, pedale, hublot), `face.shadow` et `control.shadow` (aucune,
  douce, forte, contour, lueur) ; « Habillages » = formes et couleurs toutes prêtes ; « Voir plus » = galerie des potards à tourner.
- IA (bouton « ✦ IA ») : `POST /api/builder/ai` lance un job sur l'IA du VPS (`askLocal` de `cutagent.js`, file d'attente
  partagée avec CUT) qui rend une fiche courte (type, couleurs, forme, potards, noms) ; la page la pose et corrige le contraste.
- Menus déroulants du site (`ui.js`) : fond et liserés tirés de la couleur du compte (`--acc-lo`, `--acc-hi`).
- Les potards ONIRIQUE (onglet KNOB de l'admin et styles du Builder) sont dessinés dans un seul fichier,
  `site/assets/potards-dessins.js` : un nouveau potard s'ajoute là (dessin + ligne de `MODELES`), pas dans les pages.

## Notes de version
- N'écrire que ce qui est nouveau par rapport à la version précédente du même plugin (la relire avant).
- Une note propre à un système ne va pas sur la version de l'autre. `publish-plugin.mjs` met la même note
  sur Windows et Mac.

## Interfaces
- Partir d'un objet réel (métal, sérigraphie, potards usinés, verre) ; la lueur seulement pour ce qui émet de la
  lumière. Pas de halos partout, de capitales espacées en monospace, de cartes arrondies en dégradé.
- Vérifier par captures à l'échelle 1 et 2 ; mesurer le son avant / après plutôt que régler à l'aveugle.
- Charte de Nov « Nuit & Braise » : `server/src/da-vocalbox.html` (pas le plugin VOCAL MINI).

## Documentation (onglet de la boutique)
- Une page par plugin dans `site/assets/docs/<slug>.html` (fragment HTML, schémas en SVG, styles dans
  `site/assets/plugin-doc.css`). L'onglet n'apparaît que pour les slugs de `DOCS` dans `site/boutique.html` ;
  augmenter leur numéro à chaque modification (les fichiers d'`assets/` sont gardés en cache un an avec `?v=`).
- Liens du sommaire en `#ancre` : la fiche a un `<base href="/">`, c'est `setupDoc` qui les fait défiler.

## Pièges
- ONIRIQUE BUILDER : sans création choisie, sa chaîne vide lisait hors de ses tableaux au premier bloc de son et FL Studio se figeait (0.1.0). Tout code audio doit tenir sans création ; essai sans DAW : `OniriqueBuilderHost` (dépôt du plugin), qui fait passer le son dès l'ouverture.
- WebView2 dans un plugin : un dossier de données par programme hôte (`WebView2/<FL64…>`) ; un deuxième programme ne peut pas ouvrir celui d'un autre déjà lancé et la vue reste vide (Builder 0.1.2, corrigé en 0.1.3).
- Une capture d'écran d'une fenêtre WebView2 (CopyFromScreen, PrintWindow) a des pixels transparents dans les zones
  sombres, qu'une visionneuse montre en blanc : faux défaut, l'écran est juste. Enregistrer la capture sans alpha (24 bits).
- Un produit vendu seulement au mois a `price_cents` à 0 : rendu public (`onirique_only = 0`), il passe pour gratuit partout (accueil, boutique, sitemap, soldes, calendrier de l'Avent, newsletter). Le garder réservé et ouvrir l'accès au cas par cas (fait pour le Builder).
- Un plugin neuf sans licence affiche « Activation requise » et `tools/probe` ne trouve qu'une partie des
  boutons : faire la démo sur la version d'essai.
- `publish-plugin.mjs` incrémente la version : pour publier le Mac d'une version existante, `add-version.mjs … mac`.
- Le serveur crée le produit `onirique-builder` au démarrage : un test qui compte les droits d’un ONIRIQUE (vip) doit l’écarter.
