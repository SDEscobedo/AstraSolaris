#!/usr/bin/env node
// Checks for the two sites and their links into the shared Solar System model (issue #29).
//
//   node scripts/verify-sites.mjs   (part of pnpm test)
//
// - site addresses: each site opens the model in its mode, and the helpers build the expected URLs;
// - every internal link of the scientific site resolves to a page or file that the deploy serves;
// - the public site has no placeholder links left and a thumbnail for every Gallery item;
// - every _redirects target is served.
// Builds the scientific site into a temporary directory; nothing is written to the repository.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    APP_PATHS, EXTERNAL_LINKS, GALLERY, SITES, UNLISTED_GALLERY_PAGES, galleryUrl, modelUrl, siteForMode, siteOutputDir, siteUrl,
} from '../packages/shared/src/sites.mjs';
import { MODES, modeFromSearch } from '../apps/solarsystem/src/mode.mjs';
import { bodyFromSearch } from '../apps/solarsystem/src/bibliography.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOLARSYSTEM = join(ROOT, 'apps', 'solarsystem');
const WEBSITE = join(ROOT, 'apps', 'website');
const exists = (p) => stat(p).then((s) => s.isFile(), () => false);

const checks = [];
const check = (name, fn) => checks.push([name, fn]);

check('each site opens the model in its own mode', () => {
    assert.equal(SITES.public.mode, 'normal');
    assert.equal(SITES.science.mode, 'scientific');
    for (const site of Object.values(SITES)) {
        assert.ok(MODES.includes(site.mode), `${site.id}: ${site.mode} is not a model mode`);
        const url = new URL(modelUrl(site.mode), 'https://example.org');
        assert.equal(url.pathname, APP_PATHS.model);
        assert.equal(modeFromSearch(url.search), site.mode, 'the model reads the mode from the link');
        assert.equal(siteForMode(site.mode).id, site.id);
    }
});

check('model links carry body, date and hash as the model reads them', () => {
    const href = modelUrl('scientific', { body: 'Phobos', hash: 'bibliography' });
    assert.equal(href, '/app/solarsystem?mode=scientific&body=Phobos#bibliography');
    const url = new URL(href, 'https://example.org');
    assert.equal(bodyFromSearch(url.search), 'Phobos');
    assert.equal(modelUrl('normal', { date: '2030-06-01' }), '/app/solarsystem?mode=normal&date=2030-06-01');
    assert.equal(modelUrl('scientific', { script: '/data/scripts/moon-phase.astra' }), '/app/solarsystem?mode=scientific&script=%2Fdata%2Fscripts%2Fmoon-phase.astra');
    assert.throws(() => modelUrl('expert'));
});

check('site paths: public at /, scientific at /science/', () => {
    assert.equal(siteUrl('public'), '/');
    assert.equal(siteUrl('science'), '/science/');
    assert.equal(siteUrl('science', 'astra/'), '/science/astra/');
    assert.equal(siteOutputDir('public'), '');
    assert.equal(siteOutputDir('science'), 'science');
});

// Map a URL path to the file the deploy serves for it, or null when nothing would.
async function served(path, scienceDir) {
    const p = decodeURIComponent(path.split(/[?#]/)[0]);
    if (p.startsWith(APP_PATHS.bibliographyApi)) {
        const fn = await readFile(join(ROOT, 'netlify', 'functions', 'bibliography.mts'), 'utf8');
        return fn.includes(`path: "${APP_PATHS.bibliographyApi}:object"`) ? 'function' : null;
    }
    const candidates = [];
    if (p === SITES.public.url) candidates.push(join(WEBSITE, 'index.html'));
    else if (p.startsWith(SITES.science.url)) {
        const rest = p.slice(SITES.science.url.length);
        candidates.push(join(scienceDir, rest), join(scienceDir, rest, 'index.html'));
    } else if (p.startsWith('/site/') || p.startsWith('/img_as/')) {
        candidates.push(join(ROOT, p), join(ROOT, p + '.html'));
    } else if (/^\/(app|data|docs|css|build)\//.test(p)) {
        candidates.push(join(SOLARSYSTEM, p), join(SOLARSYSTEM, p + '.html'));
    } else {
        candidates.push(join(WEBSITE, 'public', p));
    }
    for (const c of candidates) if (await exists(c)) return c;
    return null;
}

const internalLinks = (html) =>
    [...html.matchAll(/\b(?:href|src)="([^"]+)"/g)].map((m) => m[1]).filter((u) => u.startsWith('/') && !u.startsWith('//'));

const tmp = await mkdtemp(join(tmpdir(), 'astra-science-'));
execFileSync(process.execPath, [join(ROOT, 'apps', 'science', 'scripts', 'build.mjs'), '--out', tmp], { stdio: 'pipe' });

    check('scientific site: pages built, model opened in Scientific mode', async () => {
        for (const page of ['', 'astra/', 'terminal/', 'compiler/', 'docs/']) {
            const html = await readFile(join(tmp, page, 'index.html'), 'utf8');
            assert.ok(html.includes(`href="${modelUrl('scientific')}"`), `${page || 'overview'}: no Scientific-mode model link`);
            assert.ok(!/<script\b/.test(html), `${page || 'overview'}: should need no JavaScript`);
        }
    });

    check('scientific site: every internal link is served', async () => {
        const missing = [];
        for (const dir of ['', 'astra', 'terminal', 'compiler', 'docs']) {
            const html = await readFile(join(tmp, dir, 'index.html'), 'utf8');
            for (const link of internalLinks(html)) {
                if (!(await served(link, tmp))) missing.push(`/science/${dir}${dir ? '/' : ''} -> ${link}`);
            }
        }
        assert.deepEqual(missing, []);
    });

    check('scientific site: the compiler page shows the terminal script compiler as it is', async () => {
        // Release, Astra version and targets come from packages/compiler (issues #90, #103). It is the
        // terminal's script compiler, not the Astra compiler, and promises no other targets.
        const html = await readFile(join(tmp, 'compiler', 'index.html'), 'utf8');
        const pkg = JSON.parse(await readFile(join(ROOT, 'packages', 'compiler', 'package.json'), 'utf8'));
        assert.match(html, new RegExp(`<h1>Terminal script compiler <span class="status status-available">`));
        assert.ok(html.includes(`href="${EXTERNAL_LINKS.astraCompiler}"`), 'no link to the Astra compiler');
        assert.match(html, /It is not the Astra compiler\./);
        assert.ok(html.includes(`<td>${pkg.version} (`), 'release version');
        assert.match(html, /<tr><td>JavaScript<\/td><td><span class="status status-available">/);
        const targets = html.slice(html.indexOf('id="targets-title"'), html.indexOf('id="usage-title"'));
        assert.doesNotMatch(targets, /Python|LaTeX|status-planned/, 'no planned targets');
        for (const p of [APP_PATHS.scriptExample, APP_PATHS.scriptCompiledExample]) {
            assert.ok(html.includes(`href="${modelUrl('scientific', { script: p })}"`), `no model link running ${p}`);
            assert.ok(await served(p, tmp), `${p} is not served`);
        }
        const overview = await readFile(join(tmp, 'index.html'), 'utf8');
        assert.match(overview, new RegExp(`Terminal script compiler</a></h3><span class="status status-available">Available</span></div>\\s*<p>Terminal script compiler ${pkg.version.replace(/\./g, '\\.')}`));
    });

check('Gallery items exist in the app and have thumbnails on the public site', async () => {
    for (const item of GALLERY) {
        assert.ok(await exists(join(SOLARSYSTEM, galleryUrl(item.id) + '.html')), `${item.id}: no ${galleryUrl(item.id)}.html`);
    }
    const gallery = await readFile(join(WEBSITE, 'src', 'pages', 'gallery.ts'), 'utf8');
    for (const [, file] of gallery.matchAll(/'([a-z_]+\.jpg)'/g)) {
        assert.ok(await exists(join(WEBSITE, 'public', 'gallery', file)), `missing public/gallery/${file}`);
    }
});

check('unlisted Gallery pages stay reachable but are not public', async () => {
    assert.ok(!GALLERY.some((item) => item.file === '3d_periodictable'), 'the Periodic Table is listed in GALLERY');
    const linkSources = [
        join(WEBSITE, 'src', 'pages', 'gallery.ts'), join(WEBSITE, 'index.html'), join(ROOT, 'site', 'projects.html'),
        join(ROOT, 'site', 'index.html'), join(ROOT, 'README.md'),
    ];
    for (const page of UNLISTED_GALLERY_PAGES) {
        const file = join(SOLARSYSTEM, APP_PATHS.gallery, page.file + '.html');
        assert.ok(await exists(file), `${page.file}.html is missing (keep the page, only unlist it)`);
        assert.match(await readFile(file, 'utf8'), /<meta name="robots" content="noindex">/i, `${page.file}.html lacks noindex`);
        for (const source of linkSources) {
            if (!(await exists(source))) continue;
            assert.ok(!(await readFile(source, 'utf8')).includes(page.file + '.html'), `${source} links ${page.file}.html`);
        }
    }
});

check('public site: no placeholder links or hard-coded site paths', async () => {
    const files = [];
    const walk = async (d) => {
        for (const e of await readdir(d, { withFileTypes: true })) {
            if (e.isDirectory()) await walk(join(d, e.name));
            else if (e.name.endsWith('.ts')) files.push(join(d, e.name));
        }
    };
    await walk(join(WEBSITE, 'src'));
    const bad = /astra-solaris\/astra-solaris|\/playground\/|discord\.gg|twitter\.com|youtube\.com|['"`]\/(docs|science|app)\//;
    const offenders = [];
    for (const f of files) {
        (await readFile(f, 'utf8')).split('\n').forEach((line, i) => {
            if (bad.test(line)) offenders.push(`${f.slice(ROOT.length + 1)}:${i + 1}: ${line.trim()}`);
        });
    }
    assert.deepEqual(offenders, []);
});

check('site copy discloses the approximate moon positions where it cites Horizons', async () => {
    // The model labels the moons of Mars, Jupiter and Saturn validated only inside their windows
    // and approximate elsewhere (issue #87; data/horizons/PROVENANCE.md, "Data, frame and
    // approximations" in app/solarsystem.html).
    const provenance = await readFile(join(SOLARSYSTEM, 'data', 'horizons', 'PROVENANCE.md'), 'utf8');
    assert.match(provenance, /Inside its window a moon is labeled validated; at every other date it is labeled approximate\./);
    const html = await readFile(join(SOLARSYSTEM, 'app', 'solarsystem.html'), 'utf8');
    assert.match(html, /Each is validated \(within 1&nbsp;% of Horizons positions\) only in a window around that date/);
    const science = await readFile(join(tmp, 'index.html'), 'utf8');
    assert.match(science, /Moons of Mars, Jupiter and Saturn outside their validation windows/);
    const gallery = await readFile(join(WEBSITE, 'src', 'pages', 'gallery.ts'), 'utf8');
    assert.doesNotMatch(gallery, /moons, placed from JPL Horizons/);
    assert.match(gallery, /moons of Mars, Jupiter and Saturn follow simplified orbits/);
});

check('public site presents Astra as in development, not as a usable language', async () => {
    // Astra is specified in its own repository (Astra 1.1, EXTERNAL_LINKS.astraSpecification). The
    // Solar System terminal is a partial implementation of it (docs/astra-terminal.md, issue #102) and
    // the full compiler is being designed in EXTERNAL_LINKS.astraCompiler. Nothing here may call the
    // terminal's commands "Astra 1.0" or present the full language as usable today.
    const sources = [join(WEBSITE, 'index.html'), ...['components/hero.ts', 'components/code-preview.ts', 'components/feature-cards.ts', 'pages/about.ts']
        .map((f) => join(WEBSITE, 'src', f))];
    const stale = /specification is (in progress|being written)|is being specified/;
    for (const f of sources) {
        const text = await readFile(f, 'utf8');
        assert.doesNotMatch(text, stale, `${f.slice(ROOT.length + 1)}: the Astra specification is available`);
        assert.doesNotMatch(text, /Astra 1\.0/, `${f.slice(ROOT.length + 1)}: the specification is Astra 1.1`);
        // "specified" may only be said of Astra 1.1, the language of the specification repository.
        for (const m of text.matchAll(/\bis specified\b/g)) {
            const before = text.slice(Math.max(0, m.index - 90), m.index);
            assert.match(before, /Astra 1\.1/, `${f.slice(ROOT.length + 1)}: "…${before}is specified"`);
        }
    }
    // The compiler is no longer described as planned.
    for (const f of sources) assert.doesNotMatch(await readFile(f, 'utf8'), /compiler is planned/, f.slice(ROOT.length + 1));
    const preview = await readFile(join(WEBSITE, 'src', 'components', 'code-preview.ts'), 'utf8');
    assert.match(preview, /These examples follow Astra 1\.1, which is specified in its own repository/);
    const current = /Describe space scenarios in|Write space scenarios in|produce (stunning )?interactive 3D visualizations with the Astra|lets anyone describe space scenarios|reads like natural English|Astra speaks your language/;
    const offenders = [];
    for (const f of sources) if (current.test(await readFile(f, 'utf8'))) offenders.push(f.slice(ROOT.length + 1));
    assert.deepEqual(offenders, []);
    const html = await readFile(join(WEBSITE, 'index.html'), 'utf8');
    for (const tag of ['name="description"', 'property="og:description"', 'name="twitter:description"']) {
        const m = html.match(new RegExp(`<meta\\s+${tag}\\s+content="([^"]+)"`));
        assert.ok(m, `missing ${tag}`);
        assert.match(m[1], /in development/, `${tag} should say Astra is in development`);
    }
});

check('project documents separate the Astra language, its compiler and the terminal', async () => {
    // Issue #102: the language is defined only in its own repository; the terminal here is a partial
    // implementation of Astra 1.1. The Backlog-manager agent reads these files first.
    for (const f of ['PROJECT.md', 'AGENTS.md']) {
        const text = await readFile(join(ROOT, f), 'utf8');
        assert.ok(text.includes(EXTERNAL_LINKS.astraSpecification), `${f}: no link to the specification repository`);
        assert.ok(text.includes(EXTERNAL_LINKS.astraCompiler), `${f}: no link to the compiler repository`);
        assert.match(text, /partial implementation/, `${f}: should call the terminal a partial implementation`);
    }
    for (const f of ['PROJECT.md', 'AGENTS.md', 'README.md', join('apps', 'solarsystem', 'data', 'scripts', 'README.md')]) {
        const text = await readFile(join(ROOT, f), 'utf8');
        assert.doesNotMatch(text, /Astra 1\.0|astra-1\.0\.md/, `${f}: the terminal is not "Astra 1.0"`);
    }
    const help = await readFile(join(SOLARSYSTEM, 'app', 'astra_commands_reference.html'), 'utf8');
    assert.doesNotMatch(help, /Astra 1\.0/);
    assert.ok(help.includes(EXTERNAL_LINKS.astraSpecification), 'command reference: no link to the specification');
});

check('model: title link follows the mode to its site', async () => {
    const html = await readFile(join(SOLARSYSTEM, 'app', 'solarsystem.html'), 'utf8');
    assert.match(html, /<a id="site_link" href="\/"/);
    const js = await readFile(join(SOLARSYSTEM, 'src', 'astra.js'), 'utf8');
    assert.match(js, /siteForMode\(m\)\.url/);
});

check('_redirects targets are served', async () => {
    const lines = (await readFile(join(ROOT, '_redirects'), 'utf8')).split('\n').filter((l) => l.trim() && !l.startsWith('#'));
    const missing = [];
    for (const line of lines) {
        const [, to] = line.trim().split(/\s+/);
        if (!/^https?:/.test(to) && !(await served(to, tmp))) missing.push(line.trim());
    }
    assert.deepEqual(missing, []);
});

let failures = 0;
for (const [name, fn] of checks) {
    try { await fn(); console.log(`  ok   ${name}`); }
    catch (e) { failures++; console.log(`  FAIL ${name}: ${e.message}`); }
}
await rm(tmp, { recursive: true, force: true });
console.log(failures ? `${failures} site check(s) failed` : 'Site checks passed');
process.exit(failures ? 1 : 0);
