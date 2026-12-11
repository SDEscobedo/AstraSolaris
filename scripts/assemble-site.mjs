// Assemble the Netlify publish directory (dist/) after `pnpm -r build`.
//
// The deployed URL tree is the same as before the pnpm workspace move:
//   /                      index.html            (repository root)
//   /site/, /img_as/       site pages and images (repository root)
//   /app/, /build/, /css/, /data/, /docs/
//                          Solar System app and Gallery (apps/solarsystem)
//   /_redirects            legacy URL redirects  (repository root)
// The Gallery and the model link to each other with relative paths (../build/, ../../css/,
// ../data/), so these directories must stay siblings at the site root.
import { cp, mkdir, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'dist');
const SOLARSYSTEM = join(ROOT, 'apps', 'solarsystem');

const sources = [
    [join(ROOT, 'index.html'), 'index.html'],
    [join(ROOT, '_redirects'), '_redirects'],
    [join(ROOT, 'site'), 'site'],
    [join(ROOT, 'img_as'), 'img_as'],
    [join(SOLARSYSTEM, 'app'), 'app'],
    [join(SOLARSYSTEM, 'build'), 'build'],
    [join(SOLARSYSTEM, 'css'), 'css'],
    [join(SOLARSYSTEM, 'data'), 'data'],
    [join(SOLARSYSTEM, 'docs'), 'docs'],
];

const exists = (p) => stat(p).then(() => true, () => false);

if (!(await exists(join(SOLARSYSTEM, 'build', 'astra.js')))) {
    console.error('apps/solarsystem/build/astra.js is missing; run `pnpm -r build` (or `pnpm build`) first.');
    process.exit(1);
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
for (const [from, to] of sources) {
    if (!(await exists(from))) {
        console.error(`Missing ${from}`);
        process.exit(1);
    }
    await cp(from, join(OUT, to), { recursive: true });
}
console.log(`Assembled ${OUT} from ${sources.map(([, to]) => to).join(', ')}`);
