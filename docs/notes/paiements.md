# Paiements

## Plugins et abonnements
- Stripe, un compte par créateur (table `stripe_accounts`, clés chiffrées par `keys/secrets.key`, onglet
  « Paiements » du panel admin, routes `/api/admin/payments`). Un partenaire branche sa marque ; seul un fondateur
  branche ONIRIQUE ou ouvre / ferme la vente (`payments_open`, vrai par défaut).
- Un webhook par créateur : `/api/stripe/webhook/<créateur>`.
- Les abonnements (All Access, à la carte) sont encaissés par ONIRIQUE et ne couvrent que les plugins ONIRIQUE ;
  ceux des partenaires s'achètent à l'unité. Aucun argent ne circule entre marques.
- Prix du 16 nov. 2026 (table `plans`) : ESSENTIAL 14,99 €/mois ou 129 €/an, ALL ACCESS 29,99 €/mois ou 249 €/an,
  tous deux avec ONIRIQUE CLOUD inclus (`TOOLS_ACTIVE`, `auth.js`) ; CLOUD seul 1,99 €/mois ou 19,99 €/an (`TOOLS`).
- Option Cockpit (2 déc. 2026) : +2 €/mois ou +24 €/an sur l'abonnement CLOUD (`TOOLS.cockpit`, colonne
  `tool_subscriptions.cockpit`, métadonnée Stripe `cockpit: '1'`), à l'achat ou ajoutée ensuite (`addCockpit`, au prorata).
  Elle ouvre le droit `cockpit` (Cockpit et cloud CUT), que les membres ONIRIQUE ont par leur rôle ; ESSENTIAL et ALL ACCESS ne le donnent pas.
- Ajout à un abonnement à la carte en cours (5 déc. 2026) : `POST /api/subscription/add` (`addToPick`, `payments.js`),
  depuis l'onglet Abonnement de l'application et la boutique du site. Le prix passe à `pickPriceCents` de la nouvelle
  liste, la différence est facturée tout de suite au prorata ; la liste (`metadata.product_ids`) ne change qu'une fois
  ce paiement passé. ESSENTIAL et ALL ACCESS n'en prennent pas (409) : on change de formule.
- Paiement en 10 fois (`LEASE`, `payments.js`) : prix du plugin (soldé s'il l'est, 30 € au moins) en 10 mensualités,
  licence `lease:<abonnement>` au mois puis définitive à la dixième ; les mensualités sont comptées chez Stripe
  (`invoice.paid`, ajouté aux webhooks au démarrage par `syncStripeHooks`).
- Onglet « GAINS » du panel admin (route `/api/admin/gains`, règle et charges dans `server/src/control.js`) : chaque vente
  encaissée par ONIRIQUE se partage en 20 % charges, 50 % au fondateur créateur du plugin (`products.founder_id`),
  15 % à chacun des deux autres. Calcul à l'affichage, aucun virement automatique.
- Restent à faire côté légal : identité de l'éditeur dans les mentions légales, médiateur, achat réel d'essai.
- Calendrier de l'Avent (`server/src/avent.js`, roue de la page d'accueil, 1er-24 déc.) : un tour par compte et par
  jour de Paris ; les remises sont des codes personnels `kind = 'avent'` (plugins ONIRIQUE, 30 jours, une fois),
  « 1 mois offert » une licence `trial` de 30 jours (`source = 'avent'`, ne consomme pas l'essai). Chances dans `GAINS`.

## Packs de prods (ONIRIQUE CLOUD, `sound_projects.kind = 'pack'`)
- Vente dans `server/src/beatstore.js` : licences par compte (MP3, WAV, stems, Exclusive…), prix par prod
  (`sound_tracks.license_prices`), contrat PDF personnalisable (`site/assets/licence-pdf.js`), livraison par
  `site/achat.html` et mail.
- Depuis le 9 nov. 2026, ONIRIQUE encaisse toutes les ventes avec son propre Stripe ; solde et « Demander
  versement » dans Ventes, virements notés par les fondateurs (`sound_payouts`). Pas de commission déduite.
- Les fondateurs peuvent simuler un paiement (provider `simulation` : ni argent, ni mail, l'exclusive reste).
- Envois de mails des packs : `server/src/packsend.js` (SMTP du membre ou API Gmail), 300 par envoi / 500 par jour.
- Stripe Connect (comptes des beatmakers) : réglé et essayé en test ; en réel, l'ID client `ca_` était encore
  indisponible fin octobre. Réglages par `onirique-stripe-connect` sur le VPS.

## Pièges
- Un code promo compté seulement au paiement servait plusieurs fois (plusieurs pages Stripe ouvertes avant d'en payer
  une) : il est retenu (`order_ref = 'attente'`) dès l'ouverture de la page, qui expire au bout de 32 min (`holdPromo`).
- Stripe n'envoie pas les événements d'abonnement dans l'ordre : pour un abonnement à la carte, le webhook relit
  l'abonnement chez Stripe au lieu d'appliquer l'objet de l'événement, sinon un événement en retard remet l'ancienne liste.
- Offrir un plugin : exclure `founders_only`, `beta_only` et `onirique_only` (ONIRIQUE, beta-testeurs et fondateurs) ; `entitlement()` refuse ces plugins à tout autre rôle, licence ou pas (roue de l'Avent, 2 déc. 2026).
- Stripe Connect : une clé restreinte `rk_` est refusée par OAuth ; une clé d'un autre environnement que le `ca_`
  donne « Authorization code provided does not belong to you » ; un collage dans le terminal peut ajouter des
  caractères invisibles.
- Jamais essayé avec un vrai compte Stripe de test pour les packs : seul `server/test/beatstore.mjs` (Stripe simulé).
