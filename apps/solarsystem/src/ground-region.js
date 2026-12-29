// The part of Earth's globe that the ground tiles replace (issue #241): the globe draws nothing there while they do.
// Shared by the globe's shader (src/model_constructor.js) and the tiles (src/ground-layer.js).
import * as THREE from 'three';
import { PAD, frameAt } from './ground-tiles.mjs';

export const groundRegion = {
    on: { value: 0 },
    /** West, south, east and north edges in the globe's picture, 0 to 1. */
    edges: { value: new THREE.Vector4() },
    frame: frameAt(PAD.lat, PAD.lon)
};

export const GROUND_HOLE_PARS = '\n#ifndef GROUND_TILE\nuniform float groundOn;\nuniform vec4 groundEdges;\n#endif\n';
// The globe goes on a little under the edge of the tiles, where both have the same color and height.
export const GROUND_HOLE = `
#ifndef GROUND_TILE
    if ( groundOn > 0.5 && all( greaterThan( vUv, groundEdges.xy + 1e-4 ) ) && all( lessThan( vUv, groundEdges.zw - 1e-4 ) ) ) discard;
#endif
`;
