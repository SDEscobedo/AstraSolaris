#!/usr/bin/env node
// Issue #113. Checks of the Celestial Sphere: the star file against the stored VizieR answer, and
// the page's azimuth, altitude and sidereal time against JPL Horizons.
//
//   pnpm test   (node scripts/verify-sky.mjs)
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BSC_QUERY, parseAsuTsv, buildStars, hmsToDeg, dmsToDeg, parseName } from './bsc-catalogue.mjs';
import { createTimeScale } from '../src/ephemeris.mjs';
import {
  localAxes, altAz, altAzToVector, raDecToVector, vectorToRaDec, starDirection, yearsSinceJ2000, localSiderealTime,
} from '../src/sky-coordinates.mjs';
import { designation, formatHours, PRESETS, SKY_TEXT } from '../src/sky-text.mjs';
import { GALLERY_INFO } from '../src/gallery-info.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async (p) => JSON.parse(await readFile(join(ROOT, p), 'utf8'));
let failures = 0;
async function check(name, fn) {
  try { await fn(); console.log('  ok   ' + name); } catch (err) { failures++; console.error('  FAIL ' + name + '\n       ' + err.message); }
}
const DEG = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const angleDeg = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b))))) / DEG;

const bsc = await readJson('data/sky/bsc5.json');
const raw = gunzipSync(await readFile(join(ROOT, 'test', 'fixtures', 'sky', 'bsc5-asu.tsv.gz'))).toString('utf8');
const rotation = await readJson('data/orientation/iau-rotation.json');
const timeScale = createTimeScale(await readJson('data/horizons/time-scale.json'));
const horizons = await readJson('test/fixtures/sky/horizons-altaz.json');
const tdbOf = (utc) => timeScale.fromUnixMs(Date.parse(utc.replace(' ', 'T') + ':00Z')).jdTdb;

console.log('Celestial Sphere (issue #113)');

await check('data/sky/bsc5.json is the stored VizieR answer for the Bright Star Catalogue (V/50), with its query, citation and licence', () => {
  assert.equal(createHash('sha256').update(raw).digest('hex'), bsc.sha256, 'stored answer differs from the one the JSON was built from');
  assert.equal(bsc.query, BSC_QUERY);
  assert.ok(/V\/50/.test(bsc.catalogue) && /Hoffleit/.test(bsc.citation), 'catalogue and citation');
  assert.ok(/^https:\/\//.test(bsc.licence), 'licence URI from the answer');
  const parsed = parseAsuTsv(raw);
  assert.ok(parsed.meta.some((l) => /Bright Star Catalogue, 5th Revised Ed/.test(l)), 'the answer names the catalogue');
  assert.ok(parsed.meta.some((l) => /eq_FK5 J2000/.test(l)), 'the answer gives FK5 J2000 positions');
  assert.equal(parsed.rows.length, 9110, 'rows in the answer');
  assert.deepEqual(bsc.stars, buildStars(parsed.rows));
  assert.equal(bsc.stars.length, 9096);
  assert.equal(bsc.rowsWithoutPosition, 14);
});

await check('positions and names are read as the catalogue writes them (sexagesimal RA and Dec, Name field bytes)', () => {
  assert.ok(Math.abs(hmsToDeg('06 45 08.9') - (6 + 45 / 60 + 8.9 / 3600) * 15) < 1e-12);
  assert.ok(Math.abs(dmsToDeg('-00 30 11') + (30 / 60 + 11 / 3600)) < 1e-12, 'a negative declination above -1 degree keeps its sign');
  assert.ok(Math.abs(dmsToDeg('+45 13 45') - (45 + 13 / 60 + 45 / 3600)) < 1e-12);
  assert.deepEqual(parseName('  9Alp CMa'), { flamsteed: '9', bayer: 'Alp', superscript: '', constellation: 'CMa' });
  assert.deepEqual(parseName(' 61    Cyg'), { flamsteed: '61', bayer: '', superscript: '', constellation: 'Cyg' });
  const sirius = bsc.stars.find((s) => s[0] === 2491);
  assert.equal(designation(sirius[7], sirius[8], sirius[9]), 'α CMa');
  assert.equal(designation('61', '', 'Cyg'), '61 Cyg');
  assert.equal(designation('', 'Alp1', 'Cen'), 'α¹ Cen');
  assert.equal(designation('', '', ''), '');
  // Every Greek-letter abbreviation that occurs in the catalogue is known.
  for (const s of bsc.stars) if (s[8]) assert.ok(/^[α-ω]/.test(designation(s[7], s[8], s[9])), `HR ${s[0]} ${s[8]}`);
  assert.equal(formatHours(23.999), '00:00');
  assert.equal(formatHours(2.25), '02:15');
});

await check('altitude and azimuth agree with JPL Horizons: within 0.12° from 1905 to 2040 and 0.3° up to 2099 (5 places, 5 planets, 11 times)', () => {
  let worstNear = 0, worstFar = 0, worstLst = 0, n = 0, where = '';
  for (const site of horizons.sites) {
    for (const name of Object.keys(site.targets)) {
      for (const s of site.targets[name].samples) {
        const axes = localAxes(rotation, tdbOf(s.utc), site.lat, site.lon);
        // Horizons' astrometric ICRF direction, turned into azimuth and altitude by the page.
        const mine = altAz(raDecToVector(s.raIcrfDeg, s.decIcrfDeg), axes);
        const theirs = altAzToVector(s.azimuthDeg, s.elevationDeg, axes);
        const sep = angleDeg(altAzToVector(mine.az, mine.alt, axes), theirs);
        const year = Number(s.utc.slice(0, 4));
        if (year <= 2040) { if (sep > worstNear) { worstNear = sep; where = `${site.name} ${s.utc} ${name}`; } } else worstFar = Math.max(worstFar, sep);
        const dl = Math.abs((((localSiderealTime(axes) - s.lastHours) % 24) + 36) % 24 - 12) * 15;
        worstLst = Math.max(worstLst, dl);
        n++;
      }
    }
  }
  assert.ok(n >= 55, `${n} samples`);
  assert.ok(worstNear <= 0.12, `1905-2040: ${worstNear.toFixed(3)}° at ${where}`);
  assert.ok(worstFar <= 0.3, `after 2040: ${worstFar.toFixed(3)}°`);
  assert.ok(worstLst <= 0.3, `local sidereal time: ${worstLst.toFixed(3)}°`);
  console.log(`       worst ${worstNear.toFixed(3)}° (1905-2040), ${worstFar.toFixed(3)}° (2075-2099); sidereal time within ${(worstLst * 4).toFixed(2)} min of Horizons' apparent sidereal time`);
});

await check('azimuth is measured from north through east, and a mirrored or swapped sky fails the Horizons check', () => {
  const site = horizons.sites[0];
  const s = site.targets.Jupiter.samples[0];
  const axes = localAxes(rotation, tdbOf(s.utc), site.lat, site.lon);
  const d = raDecToVector(s.raIcrfDeg, s.decIcrfDeg);
  const good = altAz(d, axes);
  const westward = (360 - good.az) % 360;
  assert.ok(Math.abs(good.az - s.azimuthDeg) < 0.3, 'azimuth agrees');
  assert.ok(Math.abs(westward - s.azimuthDeg) > 1, 'azimuth counted westward would disagree');
  const southUp = altAz(d, { east: axes.east, north: axes.north.map((x) => -x), up: axes.up, pole: axes.pole });
  assert.ok(Math.abs(southUp.az - s.azimuthDeg) > 1, 'azimuth from south would disagree');
  const noRotation = altAz(d, localAxes(rotation, tdbOf(s.utc) + 0.25, site.lat, site.lon));
  assert.ok(Math.abs(noRotation.alt - s.elevationDeg) > 1, 'a sky six hours off would disagree');
});

await check('the celestial pole stands at the place\'s latitude: Polaris (HR 424) is within 1° of it, and the axes are orthonormal', () => {
  const polaris = bsc.stars.find((s) => s[0] === 424);
  assert.ok(polaris && polaris[3] < 2.1, 'Polaris in the file');
  const jd = tdbOf('2026-12-14 00:00');
  for (const lat of [0, 19.43, 40.42, 51.48, 69.65, 89]) {
    const axes = localAxes(rotation, jd, lat, -45);
    const h = altAz(starDirection(polaris[1], polaris[2], polaris[4], polaris[5], yearsSinceJ2000(jd)), axes);
    assert.ok(Math.abs(h.alt - lat) < 1, `latitude ${lat}: Polaris at ${h.alt.toFixed(2)}°`);
    const pole = altAz(axes.pole, axes);
    assert.ok(Math.abs(pole.alt - lat) < 1e-9, 'pole altitude equals latitude');
    if (lat < 89) assert.ok(Math.abs(pole.az) < 1e-6 || Math.abs(pole.az - 360) < 1e-6, 'pole due north');
    for (const [a, b] of [['east', 'north'], ['north', 'up'], ['up', 'east']]) assert.ok(Math.abs(dot(axes[a], axes[b])) < 1e-12);
  }
  for (let az = 0; az < 360; az += 45) {
    for (const alt of [-30, 0, 45, 80]) {
      const axes = localAxes(rotation, jd, -8.05, -34.88);
      const back = altAz(altAzToVector(az, alt, axes), axes);
      assert.ok(Math.abs(back.alt - alt) < 1e-9 && Math.abs(((back.az - az + 540) % 360) - 180) < 1e-9, `round trip ${az} ${alt}`);
    }
  }
});

await check('proper motion moves a star by the catalogue rate along the sky, and not at all at epoch 2000.0', () => {
  const s = bsc.stars.reduce((m, x) => (Math.hypot(x[4], x[5]) > Math.hypot(m[4], m[5]) ? x : m));   // fastest-moving star
  const at0 = starDirection(s[1], s[2], s[4], s[5], 0);
  assert.ok(angleDeg(at0, raDecToVector(s[1], s[2])) < 1e-9);
  const at100 = starDirection(s[1], s[2], s[4], s[5], 100);
  const expected = Math.hypot(s[4], s[5]) * 100 / 3600;
  assert.ok(Math.abs(angleDeg(at0, at100) - expected) < expected * 0.01, `${angleDeg(at0, at100)} vs ${expected}`);
  const rd = vectorToRaDec(at100);
  assert.equal(Math.sign(rd.dec - s[2]), Math.sign(s[5]), 'pmDE moves the star north when positive');
  assert.ok(Math.abs(yearsSinceJ2000(2451545 + 365.25) - 1) < 1e-12);
});

await check('the page text is complete in English and Spanish, and the Gallery panel cites the catalogue and the check', () => {
  const en = Object.keys(SKY_TEXT.en).sort(), es = Object.keys(SKY_TEXT.es).sort();
  assert.deepEqual(en, es);
  for (const p of PRESETS) assert.ok(p.en && p.es && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180, p.id);
  const info = GALLERY_INFO.sky;
  assert.ok(info.sources.some((s) => /viz-bin\/cat\/V\/50/.test(s.url)), 'catalogue source');
  assert.ok(info.sources.some((s) => /pck00011\.tpc/.test(s.url)), 'rotation model source');
  assert.ok(!/random|prototype/i.test(JSON.stringify(info.en)), 'no prototype wording left');
  assert.equal(info.en.simplifications.length, info.es.simplifications.length);
});

if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
