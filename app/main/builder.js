// Les créations d'ONIRIQUE BUILDER (onirique.store/builder) envoyées dans la Centrale de ce compte : un fichier
// <id>.json chacune, dans un dossier commun à la machine que le plugin ONIRIQUE BUILDER lit dans n'importe quel DAW.
// Le dossier suit le serveur : ce qui n'y est plus (création supprimée, abonnement Builder arrêté) s'efface.
const fs = require('node:fs');
const path = require('node:path');

const BUILDER_DIR = process.platform === 'darwin'
  ? '/Users/Shared/Onirique/Builder'
  : path.join(process.env.ProgramData || 'C:\\ProgramData', 'Onirique', 'Builder');

/** plugins : la réponse de /api/builder/centrale ; [] quand le compte n'a pas (ou plus) le Builder. */
function syncBuilder(plugins, dir = BUILDER_DIR) {
  const keep = new Set();
  for (const p of plugins) {
    const id = Number(p.id);
    if (!Number.isInteger(id) || id <= 0) continue;
    const file = path.join(dir, `${id}.json`), text = JSON.stringify({ id, name: p.name, version: p.version, data: p.data });
    keep.add(`${id}.json`);
    let old = null;
    try { old = fs.readFileSync(file, 'utf8'); } catch { /* nouvelle création */ }
    if (old !== text) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, text); }
  }
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const name of names) if (/^\d+\.json$/.test(name) && !keep.has(name)) fs.rmSync(path.join(dir, name), { force: true });
}

module.exports = { syncBuilder, BUILDER_DIR };
