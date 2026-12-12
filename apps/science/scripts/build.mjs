#!/usr/bin/env node
// Build the scientific site (issue #29) into apps/science/dist/.
//
//   node scripts/build.mjs            (pnpm --filter @astra-solaris/science build)
//   node scripts/build.mjs --out DIR  (write somewhere else, used by scripts/verify-sites.mjs)
//
// Plain static HTML: no client-side JavaScript is needed to read or navigate the site.
// scripts/assemble-site.mjs copies dist/ to the science site's path inside the deployed dist/.
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { REPOSITORY, SITES, modelUrl, siteUrl } from '../../../packages/shared/src/sites.mjs';
import { pages } from '../src/pages.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, '..');
const outArg = process.argv.indexOf('--out');
const OUT = outArg > 0 ? resolve(process.argv[outArg + 1]) : join(APP, 'dist');

const site = SITES.science;
const escapeAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function layout(page) {
    const nav = pages
        .map((p) => {
            const current = p.page === page.page ? ' aria-current="page"' : '';
            return `<a href="${siteUrl('science', p.page)}"${current}>${p.nav}</a>`;
        })
        .join('\n        ');
    const title = page.page === '' ? page.title : `${page.title} · ${site.name}`;
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <meta name="description" content="${escapeAttr(page.description)}">
  <meta name="color-scheme" content="light dark">
  <link rel="icon" href="${SITES.public.url}favicon.ico">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:ital,wght@0,400;0,500;0,600;1,400&display=swap">
  <link rel="stylesheet" href="${siteUrl('science', 'style.css')}">
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <div class="frame">
    <header class="masthead">
      <a class="wordmark" href="${siteUrl('science')}">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="3.2" fill="currentColor"/><ellipse cx="12" cy="12" rx="10" ry="4.2" fill="none" stroke="currentColor" stroke-width="1.2" transform="rotate(-24 12 12)"/></svg>
        <span>Astra Solaris <em>Science</em></span>
      </a>
      <nav class="sitenav" aria-label="Scientific site">
        ${nav}
      </nav>
      <p class="mast-actions">
        <a class="button button-small" href="${modelUrl(site.mode)}">Open model</a>
      </p>
    </header>
    <main id="main">
${page.body().trim()}
    </main>
    <footer class="colophon">
      <p>Part of <a href="${siteUrl('public')}">Astra Solaris</a>, the public and educational site. Open source under the MIT License · <a href="${REPOSITORY.url}" rel="noopener">source on GitHub</a>.</p>
    </footer>
  </div>
</body>
</html>
`;
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
for (const page of pages) {
    const dir = join(OUT, page.page);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'index.html'), layout(page));
}
await copyFile(join(APP, 'src', 'style.css'), join(OUT, 'style.css'));
console.log(`Built the scientific site (${pages.length} pages) in ${OUT}`);
