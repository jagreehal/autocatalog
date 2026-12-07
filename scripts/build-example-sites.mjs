// Builds the static examples into the docs site, so each one is live at
// /autocatalog/examples/<name>/ beside the docs that describe it.
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'packages/events/cli/dist/bin.js');
const out = path.join(root, 'apps/docs/dist/examples');

// help-centre and site-extension render per request, so a static host cannot serve them.
const EXAMPLES = ['storefront', 'public-api', 'event-storming'];

for (const name of EXAMPLES) {
  execFileSync(
    process.execPath,
    [
      cli,
      'site',
      path.join(root, 'examples', name),
      '--base',
      `/autocatalog/examples/${name}/`,
      '--site',
      'https://jagreehal.github.io',
      '--out',
      path.join(out, name),
    ],
    { stdio: 'inherit' },
  );
}
