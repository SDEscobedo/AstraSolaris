#!/usr/bin/env node
// Fetch the metadata of every curated paper from Crossref (issue #30).
//
//   node scripts/fetch-bibliography.mjs     (npm run fetch:bibliography)
//
// Reads the curated DOIs from data/bibliography/curation.json, requests each one from the Crossref
// REST API (https://api.crossref.org/works/<DOI>) and writes data/bibliography/papers.json with the
// title, authors, year and venue exactly as Crossref returns them, plus the request URL and the
// retrieval time. Nothing is typed in by hand. Crossref metadata is CC0
// (https://www.crossref.org/documentation/retrieve-metadata/rest-api/).
//
// After a refresh, generate a new seed migration (see data/bibliography/README.md).

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { normalizeDoi } from '../src/bibliography.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'data', 'bibliography');
// A generic client name; Crossref asks automated clients to identify themselves.
const USER_AGENT = 'AstraSolaris-bibliography/1.0 (https://github.com/SDEscobedo/AstraSolaris)';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Plain text from a Crossref string field: strips JATS/HTML tags and decodes basic entities. */
export function plainText(value) {
    if (value == null) return null;
    const text = String(value)
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')
        .trim();
    return text === '' ? null : text;
}

function authorName(a) {
    if (a.name) return plainText(a.name);
    return plainText([a.given, a.family].filter(Boolean).join(' '));
}

function first(list) {
    return Array.isArray(list) && list.length ? plainText(list[0]) : null;
}

async function fetchWork(doi) {
    const url = 'https://api.crossref.org/works/' + encodeURIComponent(doi);
    for (let attempt = 1; ; attempt++) {
        const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
        if (res.ok) return { url, message: (await res.json()).message };
        if ((res.status === 429 || res.status >= 500) && attempt < 5) {
            await sleep(5000 * attempt);
            continue;
        }
        throw new Error(`Crossref ${res.status} for ${doi} (${url})`);
    }
}

async function main() {
    const curation = JSON.parse(await readFile(path.join(dir, 'curation.json'), 'utf8'));
    const papers = [];
    for (const entry of curation.papers) {
        const doi = normalizeDoi(entry.doi);
        if (!doi) throw new Error('Not a DOI: ' + entry.doi);
        const { url, message: m } = await fetchWork(doi);
        if (normalizeDoi(m.DOI) !== doi) throw new Error(`Crossref returned ${m.DOI} for ${doi}`);
        const issued = m.issued && m.issued['date-parts'] && m.issued['date-parts'][0];
        const paper = {
            doi,
            title: first(m.title),
            authors: (m.author || []).map(authorName).filter(Boolean),
            year: issued && issued[0] ? issued[0] : null,
            issued: issued && issued[0] ? issued : null,
            containerTitle: first(m['container-title']),
            volume: plainText(m.volume),
            issue: plainText(m.issue),
            pages: plainText(m.page) || plainText(m['article-number']),
            publisher: plainText(m.publisher),
            workType: m.type || null,
            metadataSource: url,
            retrievedAt: new Date().toISOString(),
        };
        if (!paper.title) throw new Error('No title in Crossref record for ' + doi);
        papers.push(paper);
        console.log(`  ${doi}  ${paper.year}  ${paper.title.slice(0, 70)}`);
        await sleep(1500); // stay well under Crossref's public rate limit
    }
    const out = {
        source: 'Crossref REST API, https://api.crossref.org/works/<DOI> (metadata CC0)',
        generatedBy: 'scripts/fetch-bibliography.mjs',
        retrieved: new Date().toISOString(),
        papers,
    };
    await writeFile(path.join(dir, 'papers.json'), JSON.stringify(out, null, 2) + '\n');
    console.log(`Wrote ${papers.length} papers to data/bibliography/papers.json`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => { console.error(e.message); process.exit(1); });
}
