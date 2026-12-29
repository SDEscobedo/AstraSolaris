// Checks the light of the SLS plumes (src/plume-light.mjs) against Planck's law and its sources.
import assert from 'node:assert/strict';
import { ALUMINA_COLOR, ALUMINA_K, BOOSTER, blackbodyLight, expansionAt, plumeLamps, plumeRadius } from '../src/plume-light.mjs';
import { WHITE_CD } from '../src/photometry.mjs';

// CIE 1931 observer: the fits of Wyman, Sloan and Shirley, JCGT 2(2), 2013.
const lobe = (x, m, a, b) => Math.exp(-0.5 * ((x - m) * (x < m ? a : b)) ** 2);
const observer = [
  (l) => 1.056 * lobe(l, 599.8, 0.0264, 0.0323) + 0.362 * lobe(l, 442, 0.0624, 0.0374) - 0.065 * lobe(l, 501.1, 0.049, 0.0382),
  (l) => 0.821 * lobe(l, 568.8, 0.0213, 0.0247) + 0.286 * lobe(l, 530.9, 0.0613, 0.0322),
  (l) => 1.217 * lobe(l, 437, 0.0845, 0.0278) + 0.681 * lobe(l, 459, 0.0385, 0.0725)
];
function planck(kelvin) {
  const sum = [0, 0, 0], h = 6.62607015e-34, c = 299792458, k = 1.380649e-23;
  for (let nm = 380; nm <= 780; nm++) {
    const w = nm * 1e-9, b = 2 * h * c * c / w ** 5 / (Math.exp(h * c / (w * k * kelvin)) - 1) * 1e-9;
    observer.forEach((f, i) => { sum[i] += b * f(nm); });
  }
  const [x, y, z] = sum.map((v) => v / sum[1]);
  return { light: 683 * sum[1] / WHITE_CD, color: [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.204 * y + 1.057 * z] };
}
for (const kelvin of [1600, 1800, 2000, 2200, ALUMINA_K]) {
  const wanted = planck(kelvin).light;
  assert.ok(Math.abs(blackbodyLight(kelvin) / wanted - 1) < 0.05, `light at ${kelvin} K: ${blackbodyLight(kelvin)}, Planck ${wanted}`);
}
planck(ALUMINA_K).color.forEach((v, i) => assert.ok(Math.abs(v - ALUMINA_COLOR[i]) < 0.01, 'color ' + i));

// AIAA 95-2590, p. 3: about 90 ft wide 285 ft behind the nozzle, near sea level.
assert.ok(Math.abs(2 * plumeRadius(285 * 0.3048, 1) / (90 * 0.3048) - 1) < 0.05);
assert.equal(expansionAt(0), 1);
assert.equal(plumeRadius(0, 4), BOOSTER.exit);

const total = (reach, height, parts = 4) => plumeLamps(reach, expansionAt(height), parts).reduce((sum, lamp) => sum + lamp.strength, 0);
assert.ok(Math.abs(total(Infinity, 0, 4) / total(Infinity, 0, 40) - 1) < 0.01, 'number of lamps');
for (let reach = 1; reach < 150; reach += 5) assert.ok(total(reach, 0) < total(reach + 5, 0), 'light grows as the plume clears the deck');
for (let height = 0; height < 45000; height += 5000) assert.ok(total(Infinity, height) > total(Infinity, height + 5000), 'light falls with height');
plumeLamps(Infinity, 1, 4).forEach(({ z }, i, all) => assert.ok(z > (i ? all[i - 1].z : 0) && z < BOOSTER.length));
console.log('Plume light: Planck, width and lamps agree; one plume at sea level lights a white surface like the Sun from ' + Math.sqrt(total(Infinity, 0)).toFixed(0) + ' m.');
