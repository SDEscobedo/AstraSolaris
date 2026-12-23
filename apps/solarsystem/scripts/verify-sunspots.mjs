#!/usr/bin/env node
// Sunspot filter (src/sunspots.mjs, data/sunspots/, scripts/fetch-sunspots.mjs).
//
//  1. The SRS parser reads the raw reports kept in test/fixtures/sunspots/: issue time, the day the
//     locations are valid at 24:00 UTC, and every row of Section I (and nothing of Section IA or II).
//  2. data/sunspots/: the index lists every year file with its SHA-256, the lists of each fixture
//     report are stored as parsed, and every stored row is a plausible sunspot group.
//  3. Frame: the central meridian of each fixture report (Carrington longitude Lo of each group
//     minus its distance from the central meridian) agrees with the sub-Earth longitude of the IAU
//     rotation model of the Sun that turns the model's Sun mesh (data/orientation/iau-rotation.json),
//     within 1.5 degrees (the SRS gives whole degrees). So Carrington longitude is the longitude of
//     the drawn map, and the spots face Earth on the simulation date as they did on the Sun.
//  4. Picking a list for an instant, the cap radius from an area, the map layout and the drawing.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSrs, centralMeridian, packRegion, listFor, yearsFor, capRadiusDeg, carringtonToUv, drawSunspotMap,
  describeSunspots, PENUMBRA_COLOR, UMBRA_COLOR, PHOTOSPHERE_COLOR } from '../src/sunspots.mjs';
import { loadEphemerides } from '../src/ephemeris.mjs';
import { rotationAngles, subPointIcrf, ECLIPTIC_OBLIQUITY_ARCSEC } from '../src/orientation.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'data', 'sunspots');
const FIXTURES = join(ROOT, 'test', 'fixtures', 'sunspots');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const DAY = 86400000;
let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + ': ' + e.message); }
}

const fixtureFiles = readdirSync(FIXTURES).filter((f) => /^\d{8}SRS\.txt$/.test(f)).sort();
const fixtures = fixtureFiles.map((f) => ({ file: f, text: readFileSync(join(FIXTURES, f), 'utf8') }));
const index = readJson(join(DATA, 'index.json'));

await check('the parser reads Section I of each stored raw report', () => {
  assert.ok(fixtures.length >= 5, 'raw reports in test/fixtures/sunspots/');
  for (const { file, text } of fixtures) {
    const srs = parseSrs(text);
    const issueDay = `${file.slice(0, 4)}-${file.slice(4, 6)}-${file.slice(6, 8)}`;
    assert.equal(srs.issued.slice(0, 10), issueDay, file + ' issue date');
    assert.equal(srs.valid, new Date(Date.parse(issueDay) - DAY).toISOString().slice(0, 10), file + ' valid day');
    // Every line of Section I that starts with a region number is a row.
    const section = text.split(/\r?\n/);
    const start = section.findIndex((l) => /^I\.\s+Regions with Sunspots/i.test(l));
    const end = section.findIndex((l, i) => i > start && /^I[A-Z]+\.|^II\./.test(l));
    const numbered = section.slice(start + 1, end).filter((l) => /^\s*\d{4,5}\s/.test(l));
    assert.equal(srs.regions.length, numbered.length, file + ' rows');
    for (const r of srs.regions) {
      assert.ok(Math.abs(r.lat) <= 90 && r.lo >= 0 && r.lo < 360 && r.area >= 0 && Math.abs(r.offset) <= 120, `${file} ${r.n}`);
    }
  }
  assert.throws(() => parseSrs('hello'), /not a Solar Region Summary/);
});

await check('the index lists each year file with its SHA-256, and the lists of the raw reports are stored as parsed', () => {
  assert.match(index.source, /^https:\/\/www\.ngdc\.noaa\.gov\//);
  assert.ok(index.first <= '1996-12-31' && index.last >= '2026-01-01', `${index.first} to ${index.last}`);
  let lists = 0;
  const all = {};
  for (const [y, f] of Object.entries(index.years)) {
    const body = readFileSync(join(DATA, f.file));
    assert.equal(createHash('sha256').update(body).digest('hex'), f.sha256, f.file);
    const d = JSON.parse(body);
    assert.equal(String(d.year), y);
    assert.equal(Object.keys(d.days).length, f.days, f.file + ' days');
    for (const [day, rows] of Object.entries(d.days)) {
      assert.equal(day.slice(0, 4), y);
      for (const r of rows) {
        assert.ok(r.length === 4 && Math.abs(r[1]) <= 60 && r[2] >= 0 && r[2] < 360 && r[3] >= 0 && r[3] < 10000, `${day} ${r}`);
      }
      all[day] = rows;
      lists++;
    }
  }
  assert.equal(lists, index.counts.lists);
  for (const { file, text } of fixtures) {
    const srs = parseSrs(text);
    assert.deepEqual(all[srs.valid], srs.regions.filter((r) => Math.abs(r.lat) <= 60).map(packRegion), file + ' stored as parsed');
  }
});

await check('Carrington longitude is the longitude of the IAU Sun model that turns the Sun mesh (central meridian of each raw report)', async () => {
  const eph = await loadEphemerides((f) => readJson(join(ROOT, 'data', 'horizons', f)));
  const rot = readJson(join(ROOT, 'data', 'orientation', 'iau-rotation.json'));
  const e = (eph.poles ? eph.poles.ecliptic.obliquityArcsec : ECLIPTIC_OBLIQUITY_ARCSEC) / 3600 * Math.PI / 180;
  let compared = 0, worst = 0;
  for (const { file, text } of fixtures) {
    const srs = parseSrs(text);
    const l0 = centralMeridian(srs.regions);
    if (l0 === null) continue;
    const t = eph.timeScale.fromUnixMs(srs.validMs);
    if (!eph.bodies.Earth.covers || !eph.bodies.Earth.covers(t.jdTdb)) continue;
    const r = eph.bodies.Earth.stateAt(t.jdTdb).r;                       // Earth from the Sun, ecliptic J2000
    const icrf = [r[0], Math.cos(e) * r[1] - Math.sin(e) * r[2], Math.sin(e) * r[1] + Math.cos(e) * r[2]];
    const lightDays = Math.hypot(icrf[0], icrf[1], icrf[2]) / 299792.458 / 86400;
    const sub = subPointIcrf(rotationAngles(rot.bodies.Sun, rot.systems, t.jdTdb - lightDays), icrf);
    const d = Math.abs(((sub.lon - l0 + 540) % 360) - 180);
    assert.ok(d <= 1.5, `${file}: central meridian ${l0.toFixed(2)}, IAU sub-Earth longitude ${sub.lon.toFixed(2)}`);
    worst = Math.max(worst, d); compared++;
  }
  assert.ok(compared >= 3, `compared ${compared} reports`);
  console.log(`       ${compared} reports, largest difference ${worst.toFixed(2)} deg`);
});

await check('picking the list for an instant', () => {
  const days = { '2014-10-24': [[2192, -14, 247, 2410]], '2014-10-26': [] };
  const at = (iso) => listFor(days, Date.parse(iso));
  assert.equal(at('2014-10-25T00:00:00Z').day, '2014-10-24');
  assert.equal(at('2014-10-25T11:59:00Z').day, '2014-10-24');
  assert.equal(at('2014-10-24T13:00:00Z').day, '2014-10-24');            // nearest (Oct 23) missing
  assert.equal(at('2014-10-25T12:01:00Z').day, '2014-10-24');            // nearest (Oct 25) missing, falls back
  assert.equal(at('2014-10-27T00:00:00Z').day, '2014-10-26');
  assert.deepEqual(at('2014-10-27T00:00:00Z').regions, []);
  // No list for the nearest day or the next: the latest one up to 7 days before.
  assert.equal(at('2014-10-29T00:00:00Z').day, '2014-10-26');
  assert.equal(at('2014-10-29T00:00:00Z').offsetHours, 48);
  assert.equal(at('2014-11-02T11:00:00Z').day, '2014-10-26');
  assert.equal(at('2014-11-03T13:00:00Z'), null);
  assert.equal(at('2014-10-23T00:00:00Z'), null);                       // nothing older stored
  assert.equal(describeSunspots(index, at('2014-10-29T00:00:00Z'), 0),
    'NOAA/USAF Solar Region Summary for 2014-10-26 24:00 UTC (2.0 days before the simulation time: no newer list is stored): no numbered sunspot groups.');
  assert.deepEqual(at('2014-10-25T03:00:00Z').regions, [{ n: 2192, lat: -14, lo: 247, area: 2410 }]);
  assert.equal(at('2014-10-25T03:00:00Z').offsetHours, 3);
  assert.deepEqual(yearsFor(Date.parse('2014-12-31T20:00:00Z')), [2014, 2015]);
  assert.deepEqual(yearsFor(Date.parse('2015-01-07T06:00:00Z')), [2014, 2015]);
  assert.deepEqual(yearsFor(Date.parse('2015-06-01T06:00:00Z')), [2015]);
  assert.equal(describeSunspots(index, at('2014-10-25T00:00:00Z'), 0), 'NOAA/USAF Solar Region Summary for 2014-10-24 24:00 UTC: 1 sunspot group.');
  assert.equal(describeSunspots(index, at('2014-10-27T00:00:00Z'), 0), 'NOAA/USAF Solar Region Summary for 2014-10-26 24:00 UTC: no numbered sunspot groups.');
  assert.match(describeSunspots(index, null, Date.parse('1990-01-01T00:00:00Z')), /^No Solar Region Summary for 1990-01-01: the stored lists cover 199\d-/);
});

await check('a group of N millionths of the hemisphere is a cap of that area; the map puts Carrington 0 at the centre and east to the right', () => {
  assert.equal(capRadiusDeg(0), 0);
  assert.ok(Math.abs(capRadiusDeg(1e6) - 90) < 1e-9);
  // 1000 millionths: 1 - cos t = 1e-3.
  assert.ok(Math.abs(capRadiusDeg(1000) - Math.acos(0.999) * 180 / Math.PI) < 1e-12);
  assert.ok(Math.abs(capRadiusDeg(1000) - 2.563) < 1e-3);
  assert.deepEqual(carringtonToUv(0, 0), { u: 0.5, v: 0.5 });
  assert.deepEqual(carringtonToUv(90, 30), { u: 0.75, v: 2 / 3 });
  assert.deepEqual(carringtonToUv(270, -45), { u: 0.25, v: 0.25 });
  assert.equal(carringtonToUv(180, 0).u, 0);
});

await check('drawing: photosphere, then a penumbra and an umbra per group, wrapped at the map edge', () => {
  const ops = [];
  const g = { set fillStyle(c) { ops.push(['style', c]); }, fillRect: (...a) => ops.push(['rect', ...a]),
    beginPath() {}, ellipse: (...a) => ops.push(['ellipse', ...a]), fill() {} };
  const n = drawSunspotMap(g, 3600, 1800, [{ n: 1, lat: 0, lo: 90, area: 1000 }, { n: 2, lat: 60, lo: 179.9, area: 100 }], 1.5);
  assert.equal(n, 2);
  assert.deepEqual(ops.slice(0, 2), [['style', PHOTOSPHERE_COLOR], ['rect', 0, 0, 3600, 1800]]);
  const ellipses = ops.filter((o) => o[0] === 'ellipse');
  // Group 1: centre at u = 0.75, on the equator; radius 2.563 deg = 25.6 px; umbra inside.
  assert.ok(Math.abs(ellipses[0][1] - 2700) < 1e-9 && ellipses[0][2] === 900);
  assert.ok(Math.abs(ellipses[0][3] - 25.63) < 0.01 && Math.abs(ellipses[0][4] - 25.63) < 0.01);
  assert.ok(ellipses[1][3] < ellipses[0][3]);
  assert.deepEqual(ops.filter((o) => o[0] === 'style').map((o) => o[1]).slice(1, 3), [PENUMBRA_COLOR, UMBRA_COLOR]);
  // Group 2 at Carrington 179.9, latitude 60: at the right edge, drawn again at the left; twice as wide as tall.
  const g2 = ellipses.slice(2);
  assert.equal(g2.length, 4);
  assert.ok(g2.some((e) => e[1] > 3590) && g2.some((e) => e[1] < 0));
  assert.ok(Math.abs(g2[0][3] / g2[0][4] - 2) < 1e-6);
});

if (failed) { console.log(`${failed} sunspot check(s) failed`); process.exit(1); }
console.log('Sunspot checks passed');
