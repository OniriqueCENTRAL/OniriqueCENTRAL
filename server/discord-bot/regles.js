// Le panneau des règles (salon « règles »). Changer une règle : modifier RULES et mettre en ligne, le bot refait le
// panneau au redémarrage.
import { card } from './look.js';

export const RULES = [
  ['Respect', 'Pas d’insulte, de harcèlement, de propos racistes, sexistes ou homophobes. On critique un son, jamais une personne.'],
  ['Retours', 'Quand tu demandes un avis, donnes-en un aussi. Un retour honnête et précis vaut mieux que « lourd frérot ».'],
  ['Partage', 'Un son par message, dans le bon salon. Pas de spam de liens, pas de pub en message privé.'],
  ['Droits', 'Ne poste que ce qui t’appartient. Pas de prods volées, pas de leaks, pas de sons d’autres artistes sans accord.'],
  ['Collabs', 'Dis clairement ce que tu proposes et ce que tu attends (crédits, partage, prix) avant de commencer.'],
  ['Arnaques', 'Personne de l’équipe ONIRIQUE ne te demandera ton mot de passe ou un paiement en privé.'],
  ['Staff', 'Les décisions des modérateurs s’appliquent. Un désaccord se règle en privé avec l’équipe, pas en public.'],
];

export const rulesPanel = () => ({
  embeds: [card({
    id: 'regles', image: 'regles', title: 'Les règles du studio',
    text: 'Un serveur de musique, fait pour créer ensemble. Pour que ça reste agréable :',
    fields: RULES.map(([name, value], n) => ({ name: `${String(n + 1).padStart(2, '0')} · ${name}`, value })),
  })],
});
