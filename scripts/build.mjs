// Assembles template.tpl from src/. `node scripts/build.mjs --check` fails when template.tpl is out of date.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const json = (path) => JSON.stringify(JSON.parse(read(path)), null, 2);

const sections = [
  ['TERMS_OF_SERVICE', `By creating or modifying this file you agree to Google Tag Manager's Community
Template Gallery Developer Terms of Service available at
https://developers.google.com/tag-manager/gallery-tos (or such other URL as
Google may provide), as modified from time to time.`],
  ['INFO', json('src/info.json')],
  ['TEMPLATE_PARAMETERS', json('src/parameters.json')],
  ['SANDBOXED_JS_FOR_SERVER', read('src/tag.js').trimEnd()],
  ['SERVER_PERMISSIONS', json('src/permissions.json')],
  ['TESTS', read('src/tests.yaml').trimEnd()],
  ['NOTES', 'Maintained by Zernio: https://zernio.com'],
];

export const built = sections.map(([name, body]) => `___${name}___\n\n${body}\n`).join('\n\n\n') ;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const target = join(root, 'template.tpl');
  if (process.argv.includes('--check')) {
    if (readFileSync(target, 'utf8') !== built) {
      console.error('template.tpl is out of date: run node scripts/build.mjs');
      process.exit(1);
    }
    console.log('template.tpl is up to date');
  } else {
    writeFileSync(target, built);
    console.log('wrote template.tpl');
  }
}
