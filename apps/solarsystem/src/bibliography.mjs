// Object-linked bibliography helpers (issue #30), shared by the Solar System page, the
// /api/bibliography function and the verification scripts. No browser or database needed.
//
// Shareable link to a body's bibliography in the model:
//   /app/solarsystem?mode=scientific&body=Phobos#bibliography
// The API returns the same list as JSON:
//   /api/bibliography/phobos

export const BODY_PARAM = 'body';
export const BIBLIOGRAPHY_HASH = '#bibliography';
export const API_BASE = '/api/bibliography/';

const DOI_PATTERN = /^10\.\d{4,9}\/\S+$/;

/** Lower-case DOI without resolver prefix, or null when the value is not a DOI. */
export function normalizeDoi(value) {
    if (value == null) return null;
    const doi = String(value).trim()
        .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
        .replace(/^doi:\s*/i, '')
        .toLowerCase();
    return DOI_PATTERN.test(doi) ? doi : null;
}

/** https://doi.org/ link for a DOI (each path segment percent-encoded). */
export function doiUrl(doi) {
    return 'https://doi.org/' + String(doi).split('/').map(encodeURIComponent).join('/');
}

/** API and database key of a body: its scene name in lower case ("Phobos" -> "phobos"). */
export function objectSlug(name) {
    if (name == null) return null;
    const slug = String(name).trim().toLowerCase();
    return /^[a-z0-9-]+$/.test(slug) ? slug : null;
}

/** Body named by ?body=<name> in a query string, or null. */
export function bodyFromSearch(search) {
    const value = new URLSearchParams(search || '').get(BODY_PARAM);
    if (value == null) return null;
    const name = value.trim();
    return /^[A-Za-z0-9 -]{1,40}$/.test(name) ? name : null;
}

/**
 * Shareable link that opens the model in Scientific mode with a body selected and its
 * bibliography shown. Built on the page's own path so it works on any deploy.
 */
export function bibliographyLink(href, bodyName) {
    const url = new URL(href);
    const params = new URLSearchParams();
    params.set('mode', 'scientific');
    params.set(BODY_PARAM, bodyName);
    return url.origin + url.pathname + '?' + params.toString() + BIBLIOGRAPHY_HASH;
}

/** "A. One, B. Two, C. Three et al." (at most `max` names). */
export function formatAuthors(authors, max = 3) {
    const list = Array.isArray(authors) ? authors.filter(Boolean) : [];
    if (list.length === 0) return 'Unknown authors';
    if (list.length <= max) return list.join(', ');
    return list.slice(0, max).join(', ') + ' et al.';
}

/** Venue line: "Icarus 274, 253-260" style, from whatever fields are present. */
export function formatVenue(paper) {
    let text = paper.containerTitle || '';
    if (paper.volume) text += (text ? ' ' : '') + paper.volume;
    if (paper.issue) text += '(' + paper.issue + ')';
    if (paper.pages) text += (text ? ', ' : '') + paper.pages;
    return text;
}

/**
 * JSON body of /api/bibliography/<slug> from an object row and its joined paper rows
 * ({ paper, relevance, position } with camelCase paper fields as returned by Drizzle).
 */
export function shapeBibliography(object, rows) {
    const papers = rows
        .slice()
        .sort((a, b) => (a.position - b.position) || ((b.paper.year || 0) - (a.paper.year || 0)) || a.paper.doi.localeCompare(b.paper.doi))
        .map((r) => ({
            doi: r.paper.doi,
            url: doiUrl(r.paper.doi),
            title: r.paper.title,
            authors: r.paper.authors,
            year: r.paper.year,
            containerTitle: r.paper.containerTitle,
            volume: r.paper.volume,
            issue: r.paper.issue,
            pages: r.paper.pages,
            publisher: r.paper.publisher,
            workType: r.paper.workType,
            relevance: r.relevance,
            metadataSource: r.paper.metadataSource,
            retrievedAt: r.paper.retrievedAt instanceof Date ? r.paper.retrievedAt.toISOString() : r.paper.retrievedAt,
        }));
    return {
        object: {
            slug: object.slug,
            name: object.name,
            kind: object.kind,
            naifId: object.naifId,
            parentSlug: object.parentSlug,
        },
        count: papers.length,
        papers,
        link: '/app/solarsystem?mode=scientific&' + BODY_PARAM + '=' + encodeURIComponent(object.name) + BIBLIOGRAPHY_HASH,
        metadata: 'Titles, authors, years and venues from the Crossref REST API (CC0). Relevance notes by the Astra Solaris curators.',
    };
}
