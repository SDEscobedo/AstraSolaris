// Works out the launch cloud's grids (src/launch-cloud.mjs) and the picture of its detail away from the page's own thread.
import { cloudGrid } from './launch-cloud.mjs';

const SIZE = 64;
/** Two pictures of touching round lumps, 1 in their middle, that repeat: 4 and 8 lumps to a side. */
function lumps() {
    const data = new Uint8Array(2 * SIZE ** 3);
    [4, 8].forEach((cells, channel) => {
        let state = 4021 + channel;
        const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
        const points = Float32Array.from({ length: 3 * cells ** 3 }, random), wide = SIZE / cells, wrap = (i) => (i + cells) % cells;
        for (let z = 0, at = channel; z < SIZE; z++) for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++, at += 2) {
            const px = (x + 0.5) / wide, py = (y + 0.5) / wide, pz = (z + 0.5) / wide, cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
            let least = 9;
            for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
                const n = 3 * (wrap(cx + i) + cells * (wrap(cy + j) + cells * wrap(cz + k)));
                const dx = cx + i + points[n] - px, dy = cy + j + points[n + 1] - py, dz = cz + k + points[n + 2] - pz;
                least = Math.min(least, dx * dx + dy * dy + dz * dz);
            }
            data[at] = 255 * Math.max(0, 1 - least);
        }
    });
    return data;
}

self.onmessage = function (event) {
    const { key, seconds, sun } = event.data;
    if (key === 'lumps') {
        const data = lumps();
        self.postMessage({ key, size: SIZE, data }, [data.buffer]);
        return;
    }
    const grid = cloudGrid(seconds, sun);
    self.postMessage({ key, grid }, grid ? [grid.data.buffer, grid.dust.buffer, grid.shade.buffer] : []);
};
