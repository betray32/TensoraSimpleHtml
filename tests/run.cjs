// Node runner for tests/tests.js: `node tests/run.cjs` (exit code 1 on failure).
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const Core = require(path.join(root, 'js', 'core.js'));
const DATA = require(path.join(root, 'js', 'catalog-data.js'));
const I18N = require(path.join(root, 'js', 'i18n.js'));
const { run } = require('./tests.js');

const results = run(Core, DATA, I18N);

// The embedded catalog must match the JSON sources (regenerate with `node tools/embed-data.mjs`).
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, 'data', f), 'utf8'));
const same = JSON.stringify(DATA) === JSON.stringify({ sets: read('sets.json'), tunings: read('tunings.json'), packColors: read('pack-colors.json') });
results.push(same ? { name: 'js/catalog-data.js matches data/*.json', ok: true }
  : { name: 'js/catalog-data.js matches data/*.json', ok: false, error: 'run node tools/embed-data.mjs' });

let failed = 0;
for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : '\n      ' + r.error}`);
  if (!r.ok) failed++;
}
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
