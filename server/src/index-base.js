// Les index « par membre » : une table lue par user_id sans index est relue en entier pour chaque compte (le panneau admin
// relisait toutes les commandes pour chacun des comptes affichés). Une fois les tables créées, chaque table qui a une
// colonne user_id et aucun index qui commence par elle en reçoit un ; une table ajoutée plus tard est couverte d'office.
import { all, db } from './db.js';

export function indexParMembre() {
  const manquent = all(`SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c ON c.name = 'user_id'
    WHERE m.type = 'table' AND m.sql NOT LIKE 'CREATE VIRTUAL%' AND NOT (c.pk = 1 AND c.type LIKE 'INTEGER%')
      AND NOT EXISTS (SELECT 1 FROM pragma_index_list(m.name) i JOIN pragma_index_info(i.name) x ON x.seqno = 0 AND x.name = 'user_id' WHERE i.partial = 0)`);
  for (const { name } of manquent) db.exec(`CREATE INDEX IF NOT EXISTS "${name}_par_membre" ON "${name}" (user_id)`);
  return manquent.map((t) => t.name);
}
