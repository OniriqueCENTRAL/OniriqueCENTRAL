// Le catalogue des moteurs d'ONIRIQUE BUILDER (site/assets/builder-engines.js) en JSON, pour le banc d'essai du
// plugin (OniriqueBUILDER/Tools/ChainTest.cpp) : node tools/builder-catalog.mjs > catalogue.json
import fs from 'node:fs';
import vm from 'node:vm';

const window = {};
vm.runInNewContext(fs.readFileSync(new URL('../site/assets/builder-engines.js', import.meta.url), 'utf8'), { window });
const list = window.BuilderEngines.list.map((e) => ({
  id: e.id, real: !!e.real,
  params: e.params.map((p) => (p.choices ? { id: p.id, def: p.def, min: 0, max: p.choices.length - 1 } : { id: p.id, def: p.def, min: p.min, max: p.max })),
}));
process.stdout.write(JSON.stringify(list, null, 1));
