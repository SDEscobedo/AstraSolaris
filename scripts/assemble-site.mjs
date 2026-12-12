// Assemble the Netlify publish directory (dist/) after `pnpm -r build`.
//
// Deployed URL tree (issue #29; site addresses in packages/shared/src/sites.mjs):
//   /                      public and educational site   (apps/website/dist, Vite)
//   /science/              scientific site               (apps/science/dist)
//   /app/, /build/, /css/, /data/, /docs/
//                          the one Solar System app and its Gallery (apps/solarsystem)
//   /site/, /img_as/       legacy site pages and images  (repository root), kept so old links work
//   /_redirects            legacy URL redirects          (repository root)
// The Gallery and the model link to each other with relative paths (../build/, ../../css/,
// ../data/), so these directories must stay siblings at the site root.
//
// A site whose url in sites.mjs is an absolute address (a subdomain) is not placed in dist/; it is
// deployed on its own and _redirects sends its old path there.
import { cp, mkdir, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SITES, siteOutputDir } from '../packages/shared/src/sites.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'dist');
const SOLARSYSTEM = join(ROOT, 'apps', 'solarsystem');

// The Solar System app owns these top-level paths; no site may be placed on them.
const APP_DIRS = ['app', 'build', 'css', 'data', 'docs'];
const LEGACY_DIRS = ['site', 'img_as'];

const exists = (p) => stat(p).then(() => true, () => false);
const fail = (message) => {
    console.error(message);
    process.exit(1);
};

const sites = [];
for (const site of Object.values(SITES)) {
    const dir = siteOutputDir(site.id);
    if (dir === null) {
        console.log(`Site "${site.id}" is served from ${site.url}; not placed in dist/.`);
        continue;
    }
    const top = dir.split('/')[0];
    if (APP_DIRS.includes(top) || LEGACY_DIRS.includes(top) || top === 'api') {
        fail(`Site "${site.id}" at ${site.url} collides with a path the deploy already uses (/${top}/).`);
    }
    sites.push([join(ROOT, site.workspacePackage, 'dist'), dir]);
}
// The site at the root first, so the others are copied into it rather than over it.
sites.sort((a, b) => a[1].length - b[1].length);

const sources = [
    ...sites,
    [join(ROOT, '_redirects'), '_redirects'],
    ...LEGACY_DIRS.map((d) => [join(ROOT, d), d]),
    ...APP_DIRS.map((d) => [join(SOLARSYSTEM, d), d]),
];

if (!(await exists(join(SOLARSYSTEM, 'build', 'astra.js')))) {
    fail('apps/solarsystem/build/astra.js is missing; run `pnpm -r build` (or `pnpm build`) first.');
}
for (const [from] of sites) {
    if (!(await exists(join(from, 'index.html')))) fail(`${from}/index.html is missing; run \`pnpm -r build\` first.`);
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
for (const [from, to] of sources) {
    if (!(await exists(from))) fail(`Missing ${from}`);
    await cp(from, to ? join(OUT, to) : OUT, { recursive: true });
}
console.log(`Assembled ${OUT} from ${sources.map(([, to]) => '/' + to).join(', ')}`);
