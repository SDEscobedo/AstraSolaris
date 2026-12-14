#!/usr/bin/env node
// Fetch the sources of the orbit categories (issue: orbit categories in the terminal).
//
//   node scripts/fetch-orbit-categories.mjs          (writes test/fixtures/orbit-categories/jpl-sources.json)
//
// 1. JPL Solar System Dynamics, "Planetary Physical Parameters": the bodies of its dwarf planet
//    table are the model's "dwarf planet" category.
// 2. JPL SSD glossary, "minor planet": JPL uses "asteroid" for every minor planet (asteroids and
//    trans-Neptunian objects), so the model's "asteroid" category holds every small body that is
//    not a comet or a dwarf planet.
// The fixture keeps the table rows and the glossary sentence with the SHA-256 of each page as
// fetched, so scripts/verify-orbit-categories.mjs can check the categories offline.

import { createHash } from 'node:crypto';
import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'test', 'fixtures', 'orbit-categories', 'jpl-sources.json');
export const PHYS_PAR_URL = 'https://ssd.jpl.nasa.gov/planets/phys_par.html';
export const GLOSSARY_URL = 'https://ssd.jpl.nasa.gov/glossary/mp.html';

async function get(url) {
  let last;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(url + ': HTTP ' + res.status);
      return await res.text();
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
  throw last;
}

const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

/** First cells of the rows of the table whose header has "Dwarf<br>Planet". */
export function dwarfPlanetRows(html) {
  const at = html.indexOf('Dwarf<br>Planet');
  if (at < 0) throw new Error('no dwarf planet table');
  const start = html.lastIndexOf('<table', at);
  const end = html.indexOf('</table>', at);
  const rows = [...html.slice(start, end).matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)];
  return rows.map((r) => (r[1].match(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/) || [])[1])
    .filter((c) => c !== undefined && !/Dwarf<br>Planet/.test(c))
    .map(text).filter((c) => /^[A-Z][a-z]+$/.test(c));
}

/** The glossary's sentences on minor planets and asteroids. */
export function minorPlanetSentences(html) {
  const t = text(html);
  return [/A minor planet is [^.]*\./, /Asteroids and trans-Neptunian objects [^.]*\./, /We use the term .asteroid. [^.]*\./]
    .map((re) => (t.match(re) || [])[0]).filter(Boolean);
}

const sha = (s) => createHash('sha256').update(s).digest('hex');

if (import.meta.url === 'file://' + process.argv[1]) {
  const phys = await get(PHYS_PAR_URL);
  const gloss = await get(GLOSSARY_URL);
  const fixture = {
    retrieved: new Date().toISOString().slice(0, 10),
    dwarfPlanets: { source: PHYS_PAR_URL, sha256: sha(phys), table: 'Dwarf Planet', bodies: dwarfPlanetRows(phys) },
    minorPlanet: { source: GLOSSARY_URL, sha256: sha(gloss), sentences: minorPlanetSentences(gloss) }
  };
  if (fixture.dwarfPlanets.bodies.length === 0) throw new Error('dwarf planet table is empty');
  if (fixture.minorPlanet.sentences.length < 3) throw new Error('glossary sentences not found: ' + JSON.stringify(fixture.minorPlanet.sentences));
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(fixture, null, 2) + '\n');
  console.log('wrote ' + OUT + ': ' + fixture.dwarfPlanets.bodies.join(', '));
}
