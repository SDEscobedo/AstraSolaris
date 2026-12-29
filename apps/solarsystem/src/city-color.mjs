import data from './city-color-data.mjs';
import { WHITE_CD } from './photometry.mjs';

export const CITY_REGION_WIDTH = 1024;
export const CITY_REGION_HEIGHT = 512;
export const cityRegionNames = Object.keys(data.regions);

export function cityLampShares(region, year) {
    const points = data.regions[region] || data.regions.default;
    for (let i = 1; i < points.length; i++) {
        const early = points[i - 1], late = points[i];
        if (year < late[0]) {
            const t = Math.max(0, (year - early[0]) / (late[0] - early[0]));
            return early[1].map((share, j) => share + t * (late[1][j] - share));
        }
    }
    return points[points.length - 1][1].slice();
}

/** Combine photopic shares before dividing by the DNB signal. */
export function cityGroundRGB(shares) {
    let signal = 0;
    const rgb = [0, 0, 0];
    for (let i = 0; i < shares.length; i++) {
        const [dnb, ground] = data.coefficients[i];
        signal += shares[i] * dnb;
        for (let c = 0; c < 3; c++) rgb[c] += shares[i] * ground[c];
    }
    const y = [0.2126, 0.7152, 0.0722];
    const luminance = rgb.reduce((sum, value, i) => sum + value * y[i], 0);
    const positive = rgb.map(value => Math.max(0, value));
    const clippedY = positive.reduce((sum, value, i) => sum + value * y[i], 0);
    return positive.map(value => value * luminance / clippedY * 0.00683 / signal);
}

export function cityMapRGB(region, year) {
    return cityGroundRGB(cityLampShares(region, year)).map(value => value * 400 / WHITE_CD);
}

export function decodeCityRegions(buffer) {
    const runs = new DataView(buffer);
    const regions = new Uint8Array(CITY_REGION_WIDTH * CITY_REGION_HEIGHT);
    let offset = 0;
    for (let i = 0; i < runs.byteLength; i += 3) {
        const length = runs.getUint16(i, true);
        const region = runs.getUint8(i + 2);
        if (!length || region >= cityRegionNames.length || offset + length > regions.length) {
            throw new Error('Invalid city region run');
        }
        regions.fill(region, offset, offset + length);
        offset += length;
    }
    if (offset !== regions.length) throw new Error('Incomplete city region map');
    return regions;
}
