// Step 4 of 4 (docs/launch-pad.md): writes app/models/glTF/sls_block1_nasa.glb.
//
//   node pack-model.mjs <work folder> <output.glb>
//
// Not part of the build or the tests: it needs packages that the site does not use. Copy it to an empty folder and
// install them there: npm i @gltf-transform/core@4 @gltf-transform/extensions@4 @gltf-transform/functions@4 meshoptimizer@1.2.0 sharp
import { readFileSync, writeFileSync } from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { weld, quantize, reorder, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const O = process.argv[2] + '/maps/', doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene('SLS Block 1');
doc.createExtension(EXTTextureWebP).setRequired(true);
const acc = (a, type) => doc.createAccessor().setType(type).setArray(a).setBuffer(buffer);
let sum = 0;
async function picture(name, options) { const b = await sharp(O + name + '.png').webp({ effort: 6, ...options }).toBuffer(); console.log(name, b.length); sum += b.length; return doc.createTexture(name).setMimeType('image/webp').setImage(new Uint8Array(b)); }
for (let s = 0; s < 3; s++) {
  const d = new Float32Array(new Uint8Array(readFileSync(O + `body${s}.f32`)).buffer), n = d.length / 8, take = (o, k) => { const r = new Float32Array(n * k); for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) r[k * i + j] = d[8 * i + o + j]; return r; };
  const orm = await picture('orm' + s, { quality: 80, smartSubsample: true });
  const look = doc.createMaterial('body' + s).setBaseColorTexture(await picture('color' + s, { quality: 92, smartSubsample: true })).setNormalTexture(await picture('normal' + s, { quality: 93, smartSubsample: true })).setMetallicRoughnessTexture(orm).setOcclusionTexture(orm).setMetallicFactor(1).setRoughnessFactor(1);
  const p = doc.createPrimitive().setAttribute('POSITION', acc(take(0, 3), 'VEC3')).setAttribute('NORMAL', acc(take(3, 3), 'VEC3')).setAttribute('TEXCOORD_0', acc(take(6, 2), 'VEC2')).setIndices(acc(Uint32Array.from({ length: n }, (_, i) => i), 'SCALAR')).setMaterial(look);
  scene.addChild(doc.createNode('body' + s).setMesh(doc.createMesh('body' + s).addPrimitive(p)));
}
// The parts that stand out: fewer triangles, smooth normals but for edges over 35 degrees.
const parts = JSON.parse(readFileSync(O + 'parts.json')), bin = readFileSync(O + 'parts.bin'), groups = [0, 1, 2].map(() => ({ position: [], normal: [], color: [] })), count = {};
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
for (const o of parts) {
  const raw = bin.buffer.slice(bin.byteOffset + o.at, bin.byteOffset + o.at + 12 * o.verts + 4 * o.index), P = new Float32Array(raw, 0, 3 * o.verts), idx = new Uint32Array(raw, 12 * o.verts, o.index), G = groups[o.group];
  let top = -Infinity; for (let i = 2; i < P.length; i += 3) top = Math.max(top, P[i]);
  const near = top < 4.4 ? 0.02 : 0.01, [small] = MeshoptSimplifier.simplify(idx, P, 3, 0, o.name === 'LAS' || o.name.startsWith('Feed_Line') || o.name.startsWith('RS_25_Nozzle') ? near * 0.6 : near, ['ErrorAbsolute', 'Prune']);
  const at = (i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]], faces = [], around = new Map(); count[o.name.replace(/\d+$/, '')] = (count[o.name.replace(/\d+$/, '')] || 0) + small.length / 3;
  for (let i = 0; i < small.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => at(small[i + k])), u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    faces.push({ n, d: unit(n) }); for (let k = 0; k < 3; k++) { if (!around.has(small[i + k])) around.set(small[i + k], []); around.get(small[i + k]).push(i / 3); }
  }
  for (let i = 0; i < small.length; i++) {
    const own = faces[Math.floor(i / 3)], n = [0, 0, 0];
    for (const f of around.get(small[i])) if (faces[f].d[0] * own.d[0] + faces[f].d[1] * own.d[1] + faces[f].d[2] * own.d[2] > 0.82) for (let k = 0; k < 3; k++) n[k] += faces[f].n[k];
    G.position.push(...at(small[i])); G.normal.push(...unit(n)); G.color.push(...o.color);
  }
}
// Closed from below: the end of the core stage and of the boosters' skirts.
for (const [x, r, z] of [[0, 3.79, 4.0], [-6.17, 2.0, 1.97], [6.21, 2.0, 2.1]]) for (let i = 0; i < 48; i++) for (const [j, q] of [[0, 0], [i + 1, r], [i, r]]) { const t = 2 * Math.PI * j / 48; groups[1].position.push(x + q * Math.cos(t), q * Math.sin(t), z); groups[1].normal.push(0, 0, -1); groups[1].color.push(0.2, 0.2, 0.2); }
[['parts foam', 0.95, 0], ['parts painted', 0.5, 0], ['parts metal', 0.45, 1]].forEach(([name, rough, metal], g) => {
  const l = groups[g], n = l.position.length / 3, look = doc.createMaterial(name).setRoughnessFactor(rough).setMetallicFactor(metal);
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(doc.createPrimitive().setAttribute('POSITION', acc(new Float32Array(l.position), 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(l.normal), 'VEC3')).setAttribute('COLOR_0', acc(new Float32Array(l.color), 'VEC3')).setIndices(acc(Uint32Array.from({ length: n }, (_, i) => i), 'SCALAR')).setMaterial(look))));
});
console.log(Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 14).map((e) => e.join(' ')).join(', '));
let total = 0; for (const m of doc.getRoot().listMeshes()) { const n = m.listPrimitives()[0].getIndices().getCount() / 3; total += n; console.log(m.getName(), n); }
await doc.transform(weld()); await doc.transform(reorder({ encoder: MeshoptEncoder }), quantize({ quantizePosition: 16, quantizeNormal: 10, quantizeColor: 12, quantizeTexcoord: 14 }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder }); const file = await io.writeBinary(doc); writeFileSync(process.argv[3], file);
console.log('triangles', total, 'pictures', sum, 'file', file.length);
