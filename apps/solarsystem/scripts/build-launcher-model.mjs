// Builds app/models/glTF/mobile_launcher_nasa.glb from NASA's model of mobile launcher 1 (issue #241, docs/launch-pad.md).
//
//   node build-launcher-model.mjs "<Mobile Launcher (assembled).glb>" <output.glb>
//
// Not part of the build or the tests: it needs packages that the site does not use. Copy it to an empty folder and
// install them there: npm i @gltf-transform/core@4 @gltf-transform/extensions@4 @gltf-transform/functions@4 draco3dgltf
// meshoptimizer@1.2.0 sharp
// Source: https://github.com/nasa/NASA-3D-Resources ("3D Models/Mobile Launcher"), free and without copyright.
//
// The result is in meters: x east, y north, z up from the surface of the pad, with the axis of the rocket at 0. NASA's file
// has units of 0.5 m: its floors are 12.2 units apart and its tower is 24.4 units wide, and the real ones are 20 and 40 feet
// (https://www.nasa.gov/wp-content/uploads/2021/04/final_-_mobile_launcher_1_fact_sheet.pdf).
// Its picture only has five plain colors, far darker than the launcher in photographs; they become colors of the corners.
// Left out: the railings (324 triangles with a transparent picture), under a pixel wide from where the page shows them.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, quantize, reorder, meshopt } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import { MeshoptEncoder } from 'meshoptimizer';

const [, , source, output] = process.argv, UNIT = 0.5, DECK = 29.7;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule(), 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(source), root = doc.getRoot(), mesh = root.listMeshes()[0];
root.listExtensionsUsed().forEach((e) => e.dispose());
root.listAnimations().forEach((a) => a.dispose());
const [main, railings] = mesh.listPrimitives();
mesh.removePrimitive(railings);
// Reflectances estimated by eye from NASA's photographs of 2019-06-28 (KSC-20190628-PH_FWM01_0069 and _0237).
const BASE = [0.10, 0.105, 0.11], STEEL = [0.33, 0.35, 0.35], PANEL = [0.38, 0.40, 0.40], LIGHT = [0.50, 0.51, 0.50], BLACK = [0.03, 0.03, 0.03];
const colorAt = (u, v, high) => v < 0.62 ? (high < DECK ? BASE : STEEL) : u < 0.375 ? PANEL : u < 0.75 ? (high < DECK ? STEEL : LIGHT) : v < 0.87 || u < 0.87 ? LIGHT : BLACK;
const P = main.getAttribute('POSITION'), N = main.getAttribute('NORMAL'), T = main.getAttribute('TEXCOORD_0'), I = main.getIndices().getArray();
const n = I.length, position = new Float32Array(3 * n), normal = new Float32Array(3 * n), color = new Float32Array(3 * n);
for (let t = 0; t < n; t += 3) {
  const uv = [0, 0], high = [];
  for (let k = 0; k < 3; k++) {
    const p = P.getElement(I[t + k], []), q = N.getElement(I[t + k], []), w = T.getElement(I[t + k], []);
    // Their x is to the north (from the rocket to the tower), y up and z to the east.
    position.set([p[2] * UNIT, p[0] * UNIT, p[1] * UNIT], 3 * (t + k));
    normal.set([q[2], q[0], q[1]], 3 * (t + k));
    uv[0] += w[0] / 3; uv[1] += w[1] / 3;
    high.push(p[1]);
  }
  const c = colorAt(uv[0] - Math.floor(uv[0]), uv[1] - Math.floor(uv[1]), Math.max(...high));
  for (let k = 0; k < 3; k++) color.set(c, 3 * (t + k));
}
const buffer = root.listBuffers()[0], accessor = (array, type) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
const made = doc.createPrimitive().setAttribute('POSITION', accessor(position, 'VEC3')).setAttribute('NORMAL', accessor(normal, 'VEC3'))
  .setAttribute('COLOR_0', accessor(color, 'VEC3')).setIndices(accessor(Uint32Array.from({ length: n }, (_, i) => i), 'SCALAR')).setMaterial(doc.createMaterial('launcher'));
mesh.removePrimitive(main);
mesh.addPrimitive(made);
root.listNodes()[0].setScale([1, 1, 1]).setName('Mobile launcher 1');
await doc.transform(dedup(), weld(), prune());
await doc.transform(reorder({ encoder: MeshoptEncoder }), quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeColor: 8 }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(output, doc);
const p = root.listMeshes()[0].listPrimitives()[0];
console.log(p.getIndices().getCount() / 3, 'triangles', p.getAttribute('POSITION').getCount(), 'corners');
