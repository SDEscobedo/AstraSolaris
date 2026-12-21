// Site addresses for Astra Solaris (issue #29). Every link between the two sites and the
// Solar System model is built from this file, so the addresses can change in one place.
//
// Maintainer decision 2026-12-11: one domain for now.
//   /           public and educational site (apps/website), opens the model in Normal mode
//   /science/   scientific site (apps/science), opens the model in Scientific mode
//   /app/...    the one deployed Solar System app and its Gallery (apps/solarsystem)
//
// Moving a site to a subdomain later: set its `url` to the absolute address (for example
// 'https://science.astrasolaris.org/'), set APP_ORIGIN to the main domain if the app stays there,
// and add a redirect from the old path to the new address in _redirects. scripts/assemble-site.mjs
// only places a site inside dist/ while its url is a path on this domain.
//
// Plain JavaScript on purpose: the website (Vite), the scientific site build, the model bundle
// (Rollup) and scripts/assemble-site.mjs (Node) all import it without a build step.
// Types: sites.d.mts. Checks: scripts/verify-sites.mjs (part of `pnpm test`).

/** Origin of the Solar System app and Gallery; '' means the same domain as the page linking to them. */
export const APP_ORIGIN = '';

/** The two sites. `mode` is the model mode each site opens the Solar System in. */
export const SITES = {
    public: {
        id: 'public',
        name: 'Astra Solaris',
        url: '/',
        mode: 'normal',
        workspacePackage: 'apps/website',
    },
    science: {
        id: 'science',
        name: 'Astra Solaris Science',
        url: '/science/',
        mode: 'scientific',
        workspacePackage: 'apps/science',
    },
};

/** Paths served by the Solar System app (apps/solarsystem), relative to APP_ORIGIN. */
export const APP_PATHS = {
    model: '/app/solarsystem',
    gallery: '/app/gallery/',
    commandReference: '/app/astra_commands_reference.html',
    modelDocs: '/docs/',
    data: '/data/',
    ephemerisProvenance: '/data/horizons/PROVENANCE.md',
    bibliographyData: '/data/bibliography/',
    bibliographyApi: '/api/bibliography/',
    trajectoryDocs: '/docs/trajectory-import.md',
    trajectoryExample: '/data/trajectories/juno-earth-flyby-2013.csv',
    trajectoryFlybyValidation: '/data/trajectories/juno-earth-flyby-2013-1min.csv',
    scriptExample: '/data/scripts/moon-phase.astra',
    scriptCompiledExample: '/data/scripts/jupiter-system.js',
};

/** Source repository; documents that are not deployed (PROJECT.md, SOLAR-SYSTEM-MODEL.md) link here. */
export const REPOSITORY = {
    url: 'https://github.com/SDEscobedo/AstraSolaris',
    branch: 'master',
    issues: 'https://github.com/SDEscobedo/AstraSolaris/issues',
    discussions: 'https://github.com/SDEscobedo/AstraSolaris/discussions',
};

/** Other project links shown on the sites. */
export const EXTERNAL_LINKS = {
    facebook: 'https://www.facebook.com/AstraSolaris3d',
    artastra: 'https://www.npmjs.com/package/artastra',
    // The Astra language is defined in its own repository, and its full compiler is developed in
    // another (issue #102). The terminal of the model is a partial implementation of the language.
    astraSpecification: 'https://github.com/SDEscobedo/astra-language-specification',
    astraCompiler: 'https://github.com/SDEscobedo/astra-compiler',
};

/**
 * Standalone visualizations of the Gallery, shown on the public site.
 * `file` is the page name under APP_PATHS.gallery.
 */
export const GALLERY = [
    {
        id: 'orbital-elements',
        title: 'Orbital Elements',
        file: 'orbital_elements',
        description: 'Keplerian elements define an elliptical orbit. Change each element and watch the orbit respond in real time.',
    },
    {
        id: 'planet-sizes',
        title: 'Planet Sizes',
        file: 'planet_size_comp',
        description: 'The planets side by side, so you can compare their real sizes.',
    },
    {
        id: 'sky',
        title: 'Celestial Sphere',
        file: 'sky',
        description: 'The sky from any place on Earth at any date, with the stars of the Yale Bright Star Catalogue.',
    },
    {
        id: 'bennu',
        title: 'Bennu Asteroid',
        file: 'bennu',
        description: 'A 3D model of the near-Earth asteroid Bennu, also suited to 3D printing.',
    },
];

/**
 * Pages kept under APP_PATHS.gallery but not public (issue #109): they are not Solar System
 * visualizations or are development leftovers. Their code stays and each page still opens from
 * its own address; they carry `noindex` and are not linked from the sites or the Gallery.
 */
export const UNLISTED_GALLERY_PAGES = [
    { file: '3d_periodictable', title: 'Periodic Table', reason: 'Not a Solar System visualization.' },
    { file: 'texture_view', title: 'Texture viewer', reason: 'Development test page.' },
    { file: 'webgl_loader_gltf', title: 'glTF loader test', reason: 'Development test page.' },
];

const MODEL_MODES = ['normal', 'scientific'];

const isAbsolute = (url) => /^[a-z][a-z0-9+.-]*:\/\//i.test(url);

/** A path served by the Solar System app, with APP_ORIGIN applied. */
export function appUrl(path) {
    return APP_ORIGIN + path;
}

/**
 * Link to the Solar System model.
 *   modelUrl('scientific')                                        -> /app/solarsystem?mode=scientific
 *   modelUrl('scientific', { body: 'Phobos', hash: 'bibliography' }) -> /app/solarsystem?mode=scientific&body=Phobos#bibliography
 * The model reads `mode`, `body`, `date`, `trajectory` (a path on the same site to an
 * astra-trajectory/1 file) and `script` (a path on the same site to an Astra script, run when the
 * page opens; issue #90) (src/mode.mjs, src/bibliography.mjs, src/astra.js, src/script-runner.mjs).
 */
export function modelUrl(mode, { body, date, trajectory, script, hash } = {}) {
    if (!MODEL_MODES.includes(mode)) throw new Error(`Unknown model mode: ${mode}`);
    const params = new URLSearchParams({ mode });
    if (body) params.set('body', body);
    if (date) params.set('date', date);
    if (trajectory) params.set('trajectory', trajectory);
    if (script) params.set('script', script);
    return appUrl(APP_PATHS.model) + '?' + params.toString() + (hash ? '#' + hash : '');
}

/** Link to a Gallery visualization by its id in GALLERY. */
export function galleryUrl(id) {
    const item = GALLERY.find((entry) => entry.id === id);
    if (!item) throw new Error(`Unknown Gallery item: ${id}`);
    return appUrl(APP_PATHS.gallery + item.file);
}

/** Link to a page of a site: siteUrl('science', 'astra/') -> /science/astra/ */
export function siteUrl(siteId, page = '') {
    const site = SITES[siteId];
    if (!site) throw new Error(`Unknown site: ${siteId}`);
    return site.url + page.replace(/^\/+/, '');
}

/** The site that matches a model mode (the model's "home" link uses it). */
export function siteForMode(mode) {
    return Object.values(SITES).find((site) => site.mode === mode) || SITES.public;
}

/** Link to a file in the source repository. */
export function repositoryUrl(path = '') {
    return path ? `${REPOSITORY.url}/blob/${REPOSITORY.branch}/${path.replace(/^\/+/, '')}` : REPOSITORY.url;
}

/**
 * Where a site's build goes inside dist/ ('' for the root, 'science' for /science/), or null when
 * the site's url is on another domain and the site is deployed separately.
 */
export function siteOutputDir(siteId) {
    const site = SITES[siteId];
    if (!site) throw new Error(`Unknown site: ${siteId}`);
    if (isAbsolute(site.url)) return null;
    return site.url.replace(/^\/+|\/+$/g, '');
}
