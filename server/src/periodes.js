// LES CONVENTIONS COMMUNES DU COCKPIT : un seul découpage de la journée, une seule définition des chiffres. Les analyses (cockpit.js),
// l'apprentissage (apprentissage.js) et les morceaux (morceaux.js) les lisent ici, pour qu'un même TikTok tombe toujours dans le même moment.
// Heures locales de l'artiste (son fuseau), de 0 à 23.

/** Les moments de la journée : clé, nom affiché, heures (début inclus, fin exclue). La nuit passe minuit. */
export const MOMENTS = [
  { key: 'nuit', label: 'Nuit (23 h–6 h)', from: 23, to: 6 },
  { key: 'matin', label: 'Matin (6 h–12 h)', from: 6, to: 12 },
  { key: 'midi', label: 'Midi (12 h–15 h)', from: 12, to: 15 },
  { key: 'après-midi', label: 'Après-midi (15 h–19 h)', from: 15, to: 19 },
  { key: 'soir', label: 'Soir (19 h–23 h)', from: 19, to: 23 },
];
/** La clé du moment d'une heure locale ('nuit', 'matin', 'midi', 'après-midi', 'soir'). */
export const momentOf = (hour) => (hour < 6 || hour >= 23 ? 'nuit' : hour < 12 ? 'matin' : hour < 15 ? 'midi' : hour < 19 ? 'après-midi' : 'soir');
/** Le nom affiché du moment d'une heure locale. */
export const momentLabel = (hour) => MOMENTS.find((m) => m.key === momentOf(hour)).label;

/** Les définitions des chiffres, les mêmes partout (écran Résultats, fiches des morceaux, rapports). */
export const DEFINITIONS = {
  mesuree: 'Une vidéo est mesurée quand ses vues sont connues et qu’elle a au moins 48 h.',
  mediane: 'Vues médianes : celles de la vidéo du milieu, pour qu’un seul gros succès ne fausse rien.',
  enregistrements: 'Enregistrements pour 1 000 vues, sur les vidéos d’au moins 100 vues.',
  fiable: 'Fiable : au moins 5 vidéos dans le groupe et un écart net ; en dessous, c’est une piste.',
  correlation: 'Un écart entre deux groupes de vidéos est une corrélation : il dit ce qui va avec les vues, pas ce qui les cause.',
  plateformes: 'Chaque réseau est compté à part : un Reel ou un Short ne se compare jamais à un TikTok.',
  retention: 'Temps de visionnage et taux de complétion : TikTok ne les montre pas sur ses pages publiques, ils ne sont pas comptés.',
};
