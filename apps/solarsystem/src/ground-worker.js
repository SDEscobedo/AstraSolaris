// Loads and decodes ground tiles away from the page's own thread (issue #241, docs/ground-tiles.md).
// In: { id, url, group: { level, y }, manifest, spare } ; out: { id, color, heights } or { id, error }.
// color holds, for each of the four tiles, three sizes of its picture (264, 132 and 66 pixels), RGBA in sRGB
// codes with water in the alpha channel. spare: buffers already used, to fill again.
import { readGroup, decodeHeights, waterOf } from './ground-tiles.mjs';

const LINEAR = new Float32Array(256), CODE = new Uint8Array(4096);
for (let i = 0; i < 256; i++) { const c = i / 255; LINEAR[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
for (let i = 0; i < 4096; i++) { const c = i / 4095; CODE[i] = Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); }
let canvas = null, context = null;

/** Halves a picture: the mean of the light, not of the codes. */
function halve(from, n, to) {
    const m = n / 2;
    for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
        const a = 4 * (2 * y * n + 2 * x), b = a + 4, c = a + 4 * n, d = c + 4, o = 4 * (y * m + x);
        for (let k = 0; k < 3; k++) to[o + k] = CODE[Math.round(4095 / 4 * (LINEAR[from[a + k]] + LINEAR[from[b + k]] + LINEAR[from[c + k]] + LINEAR[from[d + k]]))];
        to[o + 3] = (from[a + 3] + from[b + 3] + from[c + 3] + from[d + 3] + 2) >> 2;
    }
}

function fillWater(sea, n, to) {
    const m = n / 2;
    for (let y = 0; y < n; y++) {
        const v = Math.min(m - 1, Math.max(0, (y - 0.5) / 2)), j = Math.min(m - 2, Math.floor(v)), b = v - j;
        for (let x = 0; x < n; x++) {
            const u = Math.min(m - 1, Math.max(0, (x - 0.5) / 2)), i = Math.min(m - 2, Math.floor(u)), a = u - i, p = j * m + i;
            to[4 * (y * n + x) + 3] = Math.round((1 - b) * ((1 - a) * sea[p] + a * sea[p + 1]) + b * ((1 - a) * sea[p + m] + a * sea[p + m + 1]));
        }
    }
}

async function load(job) {
    const response = await fetch(job.url);
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const manifest = job.manifest, parts = readGroup(await response.arrayBuffer());
    const stream = new Blob([parts.packed]).stream().pipeThrough(new DecompressionStream('gzip'));
    const [unpacked, images] = await Promise.all([new Response(stream).arrayBuffer(),
        Promise.all(parts.pictures.map(function (p) { return createImageBitmap(new Blob([p], { type: 'image/webp' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); }))]);
    const n = manifest.size + 2 * manifest.gutter, all = new Uint8Array(unpacked), one = 4 * (n * n + n * n / 4 + n * n / 16), corners = manifest.cells + 3;
    const spare = job.spare || {};
    const color = new Uint8Array(spare.color || 4 * one), heights = new Float32Array(spare.heights || 16 * corners * corners);
    if (!canvas) { canvas = new OffscreenCanvas(n, n); context = canvas.getContext('2d', { willReadFrequently: true }); }
    decodeHeights(all, manifest, job.group.level, job.group.y, heights);
    for (let q = 0; q < 4; q++) {
        context.drawImage(images[q], 0, 0);
        images[q].close();
        const big = color.subarray(q * one, q * one + 4 * n * n), half = color.subarray(q * one + 4 * n * n, q * one + 5 * n * n), quarter = color.subarray(q * one + 5 * n * n, (q + 1) * one);
        big.set(context.getImageData(0, 0, n, n).data);
        fillWater(waterOf(all, manifest, q), n, big);
        halve(big, n, half);
        halve(half, n / 2, quarter);
    }
    self.postMessage({ id: job.id, color: color.buffer, heights: heights.buffer }, [color.buffer, heights.buffer]);
}

self.onmessage = function (event) {
    load(event.data).catch(function (error) { self.postMessage({ id: event.data.id, error: String(error.message || error) }); });
};
