// Les requêtes préparées gardées (db.js) et les adresses signées stables une heure (auth.js) : node test/vitesse.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onirique-central-vitesse-'));
Object.assign(process.env, { DATA_DIR: dataDir, PAYMENTS_MODE: 'demo', PORT: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', SMTP_HOST: 'test', MAIL_FROM: 'support@test.local', SITE_URL: 'https://site.test' });
const { db, all, get, run, transaction } = await import('../src/db.js');
const { signedUntil } = await import('../src/auth.js');

db.exec('CREATE TABLE essai (id INTEGER PRIMARY KEY, a TEXT)');
for (const a of ['x', 'y', 'z']) run('INSERT INTO essai (a) VALUES (?)', a);
assert.deepEqual(all('SELECT a FROM essai WHERE id > ? ORDER BY id', 1).map((r) => r.a), ['y', 'z']);
assert.deepEqual(all('SELECT a FROM essai WHERE id > ? ORDER BY id', 0).map((r) => r.a), ['x', 'y', 'z'], 'la même requête, d’autres valeurs');
// Une requête appelée pendant qu'on parcourt son propre résultat.
assert.deepEqual(all('SELECT id FROM essai ORDER BY id').map((r) => all('SELECT id FROM essai ORDER BY id').length + r.id), [4, 5, 6]);
// La forme de la table change : la requête gardée voit la nouvelle colonne.
assert.deepEqual(Object.keys(get('SELECT * FROM essai')), ['id', 'a']);
db.exec('ALTER TABLE essai ADD COLUMN b TEXT');
assert.deepEqual(Object.keys(get('SELECT * FROM essai')), ['id', 'a', 'b']);
run('ALTER TABLE essai ADD COLUMN c TEXT');
assert.deepEqual(Object.keys(get('SELECT * FROM essai')), ['id', 'a', 'b', 'c']);
// Une erreur au milieu d'une transaction la défait, et les requêtes gardées marchent encore.
assert.throws(() => transaction(() => { run('INSERT INTO essai (a) VALUES (?)', 'w'); throw new Error('non'); }), /non/);
assert.throws(() => run('INSERT INTO essai (id, a) VALUES (?, ?)', 1, 'double'));
assert.equal(get('SELECT COUNT(*) AS n FROM essai').n, 3);
for (let k = 0; k < 2000; k++) get(`SELECT ${k} AS n`); // des requêtes composées à la volée
assert.equal(get('SELECT a FROM essai WHERE id = ?', 3).a, 'z');

// Le texte d'un e-mail seulement en HTML (mailbox.js), tiré sans la conversion de mailparser, qui figeait le serveur.
const { plainText } = await import('../src/mailbox.js');
assert.equal(plainText('<html><head><style>p{}</style></head><p>Salut&nbsp;toi</p><div>A &amp; B<br>fin</div></html>'), 'Salut toi\nA & B\nfin');
assert.equal(plainText(undefined), '');

assert.equal(signedUntil(), signedUntil());
assert.ok(signedUntil() - Date.now() > 6 * 3600_000 && signedUntil() - Date.now() <= 7 * 3600_000);
console.log('Vitesse : tout va bien.');
process.exit(0);
