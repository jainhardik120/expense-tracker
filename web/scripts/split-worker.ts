import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUTPUT = join(import.meta.dirname, '../.open-next');
const SERVER = './server-functions/default/handler.mjs';
const INLINE_IMPORT = `import("${SERVER}")`;

const entry = join(OUTPUT, 'entry.mjs');
const bundled = join(OUTPUT, 'bundled');
const server = join(OUTPUT, 'server');
const worker = join(OUTPUT, 'worker.js');

const source = readFileSync(worker, 'utf8');
if (!source.includes(INLINE_IMPORT)) {
  throw new Error('The generated worker no longer loads the server the way this script expects');
}

writeFileSync(entry, `export { handler } from '${SERVER}';\n`);
execFileSync(
  join(import.meta.dirname, '../node_modules/.bin/wrangler'),
  ['deploy', entry, '--dry-run', '--minify', '--outdir', bundled],
  { stdio: ['ignore', 'ignore', 'inherit'] },
);
rmSync(server, { recursive: true, force: true });
mkdirSync(server);
renameSync(join(bundled, 'entry.js'), join(server, 'entry.js'));
rmSync(bundled, { recursive: true });
rmSync(entry);
writeFileSync(
  worker,
  `const serverModule = ['.', 'server', 'entry.js'].join('/');\n${source.replace(INLINE_IMPORT, 'import(serverModule)')}`,
);
