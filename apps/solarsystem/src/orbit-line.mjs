// Orbit-line vertices with a local origin (issue #168).
//
// WebGL stores vertex positions in single precision (float32, 24-bit significand). A heliocentric
// orbit line drawn from the scene origin has vertices millions of scene units from the Sun (1 au is
// UA = 117,274 units in the Solar System model), so near the body each vertex lands on a grid of a
// few hundred km, and the GPU's float32 sum of that vertex and the camera translation moves on that
// grid as the camera moves: the line jitters by a large part of a small body's radius. three.js
// builds each object's model-view matrix in double precision on the CPU, so a line whose object
// position is the body's position and whose vertices are relative to it is precise near the body;
// the error grows with the distance from that origin, where it is too far from the camera to see.
// Pure functions; checked by scripts/verify-orbit-precision.mjs.

import { toScene, orbitPolyline } from './ephemeris.mjs';

/**
 * Vertices of the osculating ellipse `el` (au, ephemeris frame) for a THREE.Line, relative to a
 * local origin at its first vertex: the body's position at eccentric anomaly E0.
 * @returns {{origin: number[], vertices: Float32Array, focus: number[]}} origin (scene units, double
 *   precision) for the line's position, vertices relative to it, and the focus (the parent's
 *   center) relative to it.
 */
export function localOrbitLine(el, segments, E0, unitsPerAu) {
  const pts = orbitPolyline(el, segments, E0);
  const o = toScene([pts[0], pts[1], pts[2]]);
  const origin = [o[0] * unitsPerAu, o[1] * unitsPerAu, o[2] * unitsPerAu];
  const vertices = new Float32Array(pts.length);
  for (let k = 0; k < pts.length; k += 3) {
    const v = toScene([pts[k], pts[k + 1], pts[k + 2]]);
    vertices[k] = v[0] * unitsPerAu - origin[0];
    vertices[k + 1] = v[1] * unitsPerAu - origin[1];
    vertices[k + 2] = v[2] * unitsPerAu - origin[2];
  }
  return { origin, vertices, focus: [-origin[0], -origin[1], -origin[2]] };
}

/**
 * Position of a vertex relative to the camera as the GPU computes it: the model-view translation
 * (object position minus camera position, computed in double precision and uploaded as float32)
 * plus the float32 vertex, added in float32. Rotation is left out: it does not change the size of
 * the rounding. Used by the check to compare drawing methods.
 */
export function gpuEyeOffset(objectPosition, vertex32, camera) {
  const f = Math.fround;
  return [0, 1, 2].map((i) => f(f(objectPosition[i] - camera[i]) + f(vertex32[i])));
}
