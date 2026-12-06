const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
// Les créations d'ONIRIQUE BUILDER écrites sur la machine, sans Electron : node app/test/builder.test.cjs
const { syncBuilder } = require(path.join(__dirname, '..', 'main', 'builder.js'));
const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'builder-')), 'Builder');
const read = (id) => JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`), 'utf8'));

syncBuilder([], dir);
assert(!fs.existsSync(dir), 'sans création, pas de dossier');
syncBuilder([{ id: 3, name: 'SAT', version: 1, data: { modules: [] } }, { id: 7, name: 'VERB', version: 2, data: {} }, { id: '../x', name: 'X' }], dir);
assert.deepEqual(fs.readdirSync(dir).sort(), ['3.json', '7.json']);
assert.equal(read(3).name, 'SAT');
syncBuilder([{ id: 3, name: 'SAT', version: 2, data: { modules: [1] } }], dir);
assert.equal(read(3).version, 2);
assert.deepEqual(fs.readdirSync(dir), ['3.json'], 'une création retirée s’efface');
fs.writeFileSync(path.join(dir, 'autre.txt'), 'x');
syncBuilder([], dir); // abonnement arrêté
assert.deepEqual(fs.readdirSync(dir), ['autre.txt'], 'tout s’efface, sauf ce qui n’est pas une création');
console.log('builder : ok');
