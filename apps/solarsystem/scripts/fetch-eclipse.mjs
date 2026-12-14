#!/usr/bin/env node
// Retrieve reference geometry for the eclipse shadows (issue #117) and write it to
// test/fixtures/eclipse-reference.json. Used by scripts/verify-eclipse.mjs.
//
//   node scripts/fetch-eclipse.mjs
//
// Source: JPL Horizons API observer tables seen from Earth's center (500@399), at the instants
// listed below (UT Julian Dates):
//   - the Sun (10), quantity 13: apparent angular diameter;
//   - the Moon (301), quantities 13 and 23: angular diameter and S-O-T, the Sun-observer-target
//     angle, i.e. the Moon's angular distance from the Sun seen from Earth's center.
// https://ssd-api.jpl.nasa.gov/doc/horizons.html, https://ssd.jpl.nasa.gov/horizons/manual.html
// Horizons observer quantities are apparent (light time and aberration); the model is geometric.
//
// The instants are where the model's geocentric Moon-Sun separation (solar) or Moon-antisolar-point
// separation (lunar) is smallest near six new or full moons of 2024-2027 in which the model finds
// the Moon's shadow on Earth or Earth's shadow on the Moon. They were found with the model, not
// typed from an eclipse catalogue.

import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://ssd.jpl.nasa.gov/api/horizons.api';

// Chronological: Horizons returns TLIST rows in time order.
export const EVENTS = [
  { kind: 'solar', jdUt: 2460409.2626, near: '2024-04-08T18:18:05Z' },
  { kind: 'lunar', jdUt: 2460748.7914, near: '2025-03-14T06:59:32Z' },
  { kind: 'solar', jdUt: 2461089.0087, near: '2026-02-17T12:12:26Z' },
  { kind: 'lunar', jdUt: 2461102.9823, near: '2026-03-03T11:34:31Z' },
  { kind: 'solar', jdUt: 2461265.2408, near: '2026-08-12T17:46:48Z' },
  { kind: 'solar', jdUt: 2461619.9216, near: '2027-08-02T10:07:08Z' },
];

function query(command, quantities) {
  const p = new URLSearchParams({
    format: 'text', COMMAND: `'${command}'`, OBJ_DATA: "'NO'", MAKE_EPHEM: "'YES'", EPHEM_TYPE: "'OBSERVER'",
    CENTER: "'500@399'", QUANTITIES: `'${quantities}'`, TLIST_TYPE: "'JD'", TIME_TYPE: "'UT'",
    TLIST: EVENTS.map((e) => `'${e.jdUt}'`).join(' '), ANG_FORMAT: "'DEG'", EXTRA_PREC: "'YES'", CSV_FORMAT: "'YES'",
  });
  return `${API}?${p.toString()}`;
}

async function table(command, quantities) {
  const url = query(command, quantities);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  const text = await res.text();
  const start = text.indexOf('$$SOE'), end = text.indexOf('$$EOE');
  if (start < 0 || end < 0) throw new Error('No ephemeris in the response:\n' + text.slice(0, 2000));
  const header = text.slice(0, start).split('\n').filter((l) => /Date__\(UT\)|Target body name|Center body name|Ephemeris \/|Time/.test(l)).map((l) => l.trim());
  const rows = text.slice(start + 5, end).trim().split('\n').map((l) => l.trim());
  return { query: url, header: header, rows: rows };
}

const sun = await table('10', '13');
if (sun.rows.length !== EVENTS.length) throw new Error('Unexpected row count');
const moon = await table('301', '13,23');
const parse = (row) => row.split(',').map((c) => c.trim());
const events = EVENTS.map(function (e, i) {
  const s = parse(sun.rows[i]), m = parse(moon.rows[i]);
  // CSV columns: date, solar presence, lunar presence, then the quantities in order.
  return {
    kind: e.kind, jdUt: e.jdUt, utRow: s[0],
    sunAngDiamArcsec: Number(s[3]), moonAngDiamArcsec: Number(m[3]), sotDeg: Number(m[4]),
    sunRow: sun.rows[i], moonRow: moon.rows[i],
  };
});

const out = {
  retrieved: new Date().toISOString().slice(0, 10),
  note: 'JPL Horizons observer tables from Earth center (500@399). sunAngDiamArcsec and moonAngDiamArcsec: quantity 13; sotDeg: quantity 23 (S-O-T). Apparent values; the model is geometric.',
  sun: { query: sun.query, header: sun.header },
  moon: { query: moon.query, header: moon.header },
  events: events,
};
await writeFile(join(ROOT, 'test', 'fixtures', 'eclipse-reference.json'), JSON.stringify(out, null, 2) + '\n');
console.log(`Wrote ${events.length} instants to test/fixtures/eclipse-reference.json`);
