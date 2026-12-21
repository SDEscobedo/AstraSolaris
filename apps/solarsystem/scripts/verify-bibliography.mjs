#!/usr/bin/env node
// Check the object-linked bibliography (issues #30 and #88): the curated list, the Crossref metadata,
// the seed migration generated from them, and the helpers used by the page and the API.
//
//   node scripts/verify-bibliography.mjs   (part of pnpm test; no network or database needed)

import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
    normalizeDoi, doiUrl, objectSlug, bodyFromSearch, bibliographyLink, formatAuthors, formatVenue,
    shapeBibliography, API_BASE,
} from '../src/bibliography.mjs';
import { loadBibliography, seedSql } from './bibliography-sql.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Netlify Database migrations live at the repository root, next to netlify/functions.
const migrationsDir = path.join(root, '..', '..', 'netlify', 'database', 'migrations');
const { curation, metadata } = loadBibliography();
const readJson = (p) => JSON.parse(readFileSync(path.join(root, p), 'utf8'));

function migrations() {
    return readdirSync(migrationsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && existsSync(path.join(migrationsDir, d.name, 'migration.sql')))
        .map((d) => d.name)
        .sort();
}

const checks = [
    ['curated DOIs are valid, normalized and unique', () => {
        const dois = curation.papers.map((p) => p.doi);
        for (const doi of dois) assert.equal(normalizeDoi(doi), doi, 'not a normalized DOI: ' + doi);
        assert.equal(new Set(dois).size, dois.length, 'duplicate DOI in curation.json');
    }],
    ['every paper is linked to a known body with a relevance note', () => {
        const slugs = new Set(curation.objects.map((o) => o.slug));
        for (const p of curation.papers) {
            assert.ok(p.objects.length > 0, p.doi + ' is not linked to any body');
            assert.match(p.found, /^https:\/\/api\.crossref\.org\/works\?/, p.doi + ' has no Crossref search recorded');
            const linked = new Set();
            for (const link of p.objects) {
                assert.ok(slugs.has(link.slug), p.doi + ' links unknown body ' + link.slug);
                assert.ok(!linked.has(link.slug), p.doi + ' links ' + link.slug + ' twice');
                linked.add(link.slug);
                assert.ok(link.relevance && link.relevance.trim().length >= 20, p.doi + ' needs a relevance note for ' + link.slug);
            }
        }
    }],
    ['Mars, Phobos, Jupiter and Europa each have papers, and some papers are shared', () => {
        const count = (slug) => curation.papers.filter((p) => p.objects.some((o) => o.slug === slug)).length;
        assert.ok(count('mars') >= 3, 'Mars has ' + count('mars'));
        assert.ok(count('phobos') >= 3, 'Phobos has ' + count('phobos'));
        // Issue #88: a list of about six to ten papers for each of Jupiter and Europa.
        for (const slug of ['jupiter', 'europa']) {
            assert.ok(count(slug) >= 6 && count(slug) <= 10, slug + ' has ' + count(slug) + ' papers');
        }
        const both = (a, b) => curation.papers.some((p) => p.objects.some((o) => o.slug === a) && p.objects.some((o) => o.slug === b));
        assert.ok(both('mars', 'phobos'), 'no paper is linked to both Mars and Phobos');
        assert.ok(both('jupiter', 'europa'), 'no paper is linked to both Jupiter and Europa');
    }],
    ['object NAIF IDs match the model\'s Horizons files', () => {
        const object = (slug) => {
            const o = curation.objects.find((x) => x.slug === slug);
            assert.ok(o, 'no object ' + slug);
            return o;
        };
        const moons = readJson('data/horizons/moons.json').moons;
        const moon = (name) => moons.find((m) => m.name === name);
        assert.equal(String(object('mars').naifId), readJson('data/horizons/mars.json').target.command);
        assert.equal(String(object('phobos').naifId), moon('Phobos').target.command);
        assert.equal(object('phobos').parentSlug, 'mars');
        // jupiter.json follows the Jupiter system barycenter (5); the planet's own ID is the moons' center.
        assert.equal(readJson('data/horizons/jupiter.json').target.command, '5');
        assert.equal('500@' + object('jupiter').naifId, moon('Europa').center.command);
        assert.match(moon('Europa').center.name, new RegExp('\\(' + object('jupiter').naifId + '\\)'));
        assert.equal(String(object('europa').naifId), moon('Europa').target.command);
        assert.equal(object('europa').parentSlug, 'jupiter');
        const slugs = new Set(curation.objects.map((o) => o.slug));
        for (const o of curation.objects) {
            assert.equal(objectSlug(o.name), o.slug, 'slug must be the scene name in lower case');
            assert.ok(o.parentSlug === null || slugs.has(o.parentSlug), o.slug + ' has an unknown parent');
            assert.ok(o.naifIdSource && o.naifIdSource.includes('data/horizons/'), o.slug + ' does not cite its Horizons file');
        }
    }],
    ['every curated DOI has cited Crossref metadata', () => {
        assert.match(metadata.source, /Crossref/);
        assert.ok(!isNaN(Date.parse(metadata.retrieved)));
        const byDoi = new Map(metadata.papers.map((p) => [p.doi, p]));
        assert.equal(byDoi.size, metadata.papers.length, 'duplicate DOI in papers.json');
        for (const { doi } of curation.papers) {
            const p = byDoi.get(doi);
            assert.ok(p, 'no metadata for ' + doi + ' (run pnpm fetch:bibliography)');
            assert.equal(p.metadataSource, 'https://api.crossref.org/works/' + encodeURIComponent(doi));
            assert.ok(!isNaN(Date.parse(p.retrievedAt)), doi + ' has no retrieval time');
            assert.ok(p.title && p.title.length > 3, doi + ' has no title');
            assert.ok(Array.isArray(p.authors) && p.authors.length > 0, doi + ' has no authors');
            assert.ok(Number.isInteger(p.year), doi + ' has no year');
            assert.deepEqual(p.issued.slice(0, 1), [p.year]);
            assert.ok(!/<|&amp;/.test(p.title + (p.containerTitle || '')), doi + ' has markup left in its title or venue');
        }
        assert.equal(metadata.papers.length, curation.papers.length, 'papers.json has papers that are not curated');
    }],
    ['schema migration creates the three tables', () => {
        const sql = migrations().map((m) => readFileSync(path.join(migrationsDir, m, 'migration.sql'), 'utf8')).join('\n');
        assert.match(sql, /CREATE TABLE "papers"[\s\S]*"doi" text NOT NULL UNIQUE/);
        assert.match(sql, /CREATE TABLE "objects"[\s\S]*"slug" text NOT NULL UNIQUE/);
        assert.match(sql, /CREATE TABLE "paper_objects"[\s\S]*"relevance" text NOT NULL/);
        assert.match(sql, /PRIMARY KEY\("paper_id","object_id"\)/);
    }],
    ['latest seed migration matches the data files', () => {
        const seeds = migrations().filter((m) => /seed/.test(m) && /bibliography/.test(m));
        assert.ok(seeds.length > 0, 'no bibliography seed migration');
        const latest = seeds[seeds.length - 1];
        const onDisk = readFileSync(path.join(migrationsDir, latest, 'migration.sql'), 'utf8');
        assert.equal(onDisk, seedSql({ curation, metadata }),
            latest + ' differs from the data files; generate a new seed migration (data/bibliography/README.md)');
        for (const { doi } of curation.papers) assert.ok(onDisk.includes("'" + doi + "'"), doi + ' missing from the seed');
    }],
    ['seed SQL quotes text safely', () => {
        const sql = seedSql({
            curation: { objects: [{ slug: 'x', name: "O'Brien", kind: 'moon', naifId: 1, parentSlug: null }],
                papers: [{ doi: '10.1234/x', objects: [{ slug: 'x', relevance: "it's relevant" }] }] },
            metadata: { retrieved: '2026-01-01T00:00:00Z', papers: [{ doi: '10.1234/x', title: "A 'quoted' title", authors: ["D'Arcy"], year: 2020,
                containerTitle: null, volume: null, issue: null, pages: null, publisher: null, workType: null,
                metadataSource: 'https://api.crossref.org/works/10.1234%2Fx', retrievedAt: '2026-01-01T00:00:00Z' }] },
        });
        assert.ok(sql.includes("'O''Brien'") && sql.includes("'it''s relevant'") && sql.includes("ARRAY['D''Arcy']::text[]"));
    }],
    ['DOI helpers', () => {
        assert.equal(normalizeDoi('https://doi.org/10.1029/2000JE001364'), '10.1029/2000je001364');
        assert.equal(normalizeDoi('doi: 10.1038/NGEO2583 '), '10.1038/ngeo2583');
        assert.equal(normalizeDoi('not a doi'), null);
        assert.equal(doiUrl('10.1088/0004-6256/139/2/668'), 'https://doi.org/10.1088/0004-6256/139/2/668');
        assert.equal(doiUrl('10.1000/a#b'), 'https://doi.org/10.1000/a%23b');
    }],
    ['shareable link and body parameter', () => {
        assert.equal(bodyFromSearch('?mode=scientific&body=Phobos'), 'Phobos');
        assert.equal(bodyFromSearch('?body=<script>'), null);
        assert.equal(bodyFromSearch(''), null);
        assert.equal(bibliographyLink('https://example.org/app/solarsystem?date=2030-01-01&mode=normal#x', 'Phobos'),
            'https://example.org/app/solarsystem?mode=scientific&body=Phobos#bibliography');
        assert.equal(objectSlug('Phobos'), 'phobos');
        assert.equal(objectSlug('../etc'), null);
        assert.equal(API_BASE + objectSlug('Mars'), '/api/bibliography/mars');
    }],
    ['author and venue formatting', () => {
        assert.equal(formatAuthors(['A', 'B']), 'A, B');
        assert.equal(formatAuthors(['A', 'B', 'C', 'D']), 'A, B, C et al.');
        assert.equal(formatAuthors([]), 'Unknown authors');
        assert.equal(formatVenue({ containerTitle: 'Icarus', volume: '274', pages: '253-260' }), 'Icarus 274, 253-260');
        assert.equal(formatVenue({ containerTitle: 'Science', volume: '373', issue: '6553', pages: '443-448' }), 'Science 373(6553), 443-448');
    }],
    ['API response shape and order', () => {
        const paper = (doi, year) => ({ doi, title: 't' + doi, authors: ['X'], year, containerTitle: null, volume: null, issue: null,
            pages: null, publisher: null, workType: 'journal-article', metadataSource: 'm', retrievedAt: new Date('2026-12-10T00:00:00Z') });
        const out = shapeBibliography({ slug: 'phobos', name: 'Phobos', kind: 'moon', naifId: 401, parentSlug: 'mars', id: 7 }, [
            { paper: paper('10.1/b', 2010), relevance: 'second', position: 1 },
            { paper: paper('10.1/a', 2020), relevance: 'first', position: 0 },
        ]);
        assert.equal(out.count, 2);
        assert.deepEqual(out.papers.map((p) => p.relevance), ['first', 'second']);
        assert.equal(out.papers[0].url, 'https://doi.org/10.1/a');
        assert.equal(out.papers[0].retrievedAt, '2026-12-10T00:00:00.000Z');
        assert.equal(out.link, '/app/solarsystem?mode=scientific&body=Phobos#bibliography');
        assert.equal(out.object.id, undefined, 'internal ids are not exposed');
    }],
];

let failures = 0;
for (const [name, fn] of checks) {
    try { fn(); console.log(`  ok   ${name}`); }
    catch (e) { failures++; console.log(`  FAIL ${name}: ${e.message}`); }
}
console.log(failures ? `${failures} bibliography check(s) failed` : 'Bibliography checks passed');
process.exit(failures ? 1 : 0);
