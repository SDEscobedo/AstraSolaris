import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import data from '../src/city-color-data.mjs';
import { cityGroundRGB, cityLampShares, cityMapRGB, cityRegionNames,
    CITY_REGION_WIDTH, CITY_REGION_HEIGHT, decodeCityRegions } from '../src/city-color.mjs';
import { lampsOn } from '../src/atmosphere.mjs';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} differs from ${b}`);
// CIE 015:2018 Table 11, HP1, integrated for the CIE 1931 2° observer.
const hp1Target = [0.533, 0.415];
assert.equal(data.spectra[0], 'CIE HP1');
hp1Target.forEach((value, i) => assert.ok(Math.abs(data.hp1Chromaticity[i] - value) <= 0.01));
// HP1's visible table ends at 780 nm. Measured LICA tails must contribute to DNB.
assert.equal(data.spectralUpperNm, 900);
assert.ok(data.infraredAbove780DnbFraction.every(fraction => fraction > 0 && fraction < 1));
for (const [index, minimum] of [[0, 0.25], [1, 0.16], [7, 0.40]]) {
    assert.ok(data.infraredAbove780DnbFraction[index] > minimum);
}
const sodium = cityGroundRGB([1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const sodiumY = sodium[0] * 0.2126 + sodium[1] * 0.7152 + sodium[2] * 0.0722;
assert.ok(sodiumY >= 0.0033817 && sodiumY <= 0.0045650);

for (const [region, points] of Object.entries(data.regions)) {
    const start = points[0], end = points[points.length - 1];
    assert.deepEqual(cityLampShares(region, start[0] - 5), cityLampShares(region, start[0]));
    assert.deepEqual(cityLampShares(region, end[0] + 5), cityLampShares(region, end[0]));
    for (const [i, [year, expected]] of points.entries()) {
        const shares = cityLampShares(region, year);
        shares.forEach((share, j) => {
            near(share, expected[j]);
            near(cityLampShares(region, year - 1e-8)[j], share);
            near(cityLampShares(region, year + 1e-8)[j], share);
        });
        near(shares.reduce((sum, share) => sum + share, 0), 1);
        assert.ok(shares.every(share => share >= 0));
        assert.ok(cityGroundRGB(shares).every(value => Number.isFinite(value) && value >= 0));
        if (i > 0) {
            const previous = points[i - 1];
            const middle = cityLampShares(region, (previous[0] + year) / 2);
            middle.forEach((share, j) => near(share, (previous[1][j] + expected[j]) / 2));
        }
    }
}
assert.ok(cityLampShares('ESP', 2001)[4] > 0);
assert.equal(cityLampShares('FRA', 2005)[2], 0);
const ledShare = (region, year) => {
    const shares = cityLampShares(region, year);
    return shares[2] + shares[3];
};
const earlyLed = ledShare('USA', 2010);
for (const region of cityRegionNames.filter(name => name !== 'USA')) {
    near(ledShare(region, 2010), earlyLed);
    for (const year of [1900, 2001, 2005, 2009.99]) {
        assert.ok(ledShare(region, year) <= earlyLed + 1e-8);
    }
    if (region !== 'default') {
        assert.ok(ledShare(region, 2015) > 0 && ledShare(region, 2015) < 0.06);
    }
}

assert.deepEqual(cityMapRGB('unknown', 2024), cityMapRGB('default', 2024));
assert.equal(lampsOn(0.1), 0);
assert.equal(lampsOn(0), 0);
assert.ok(lampsOn(-0.05) > 0 && lampsOn(-0.05) < 1);

const bytes = readFileSync(new URL('../app/textures/city-regions.bin', import.meta.url));
const grid = decodeCityRegions(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const index = (lon, lat) => Math.floor((lat + 90) * CITY_REGION_HEIGHT / 180) * CITY_REGION_WIDTH
    + Math.floor((lon + 180) * CITY_REGION_WIDTH / 360);
for (const [lon, lat, region] of [[-3.7, 40.4, 'ESP'], [-84.4, 33.6, 'USA'], [2.35, 48.86, 'FRA'], [13.4, 52.5, 'DEU'], [-0.12, 51.5, 'GBR'], [-45, 30, 'default'], [151, -34, 'default']]) {
    assert.equal(cityRegionNames[grid[index(lon, lat)]], region);
}
const row = grid.subarray(index(-180, 41), index(-180, 41) + CITY_REGION_WIDTH);
assert.ok(row.some((id, i) => cityRegionNames[id] === 'Europe' && cityRegionNames[row[i + 1]] === 'ESP'));
assert.ok(bytes.length < 300000);
console.log('City color shares, date interpolation, default regions, border and twilight passed.');
