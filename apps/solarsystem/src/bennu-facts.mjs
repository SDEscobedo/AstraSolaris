// Sourced facts and shape-model measurements for the Gallery page Bennu Asteroid (issue #114).
//
// Physical parameters: the JPL Horizons record of 101955 Bennu (1999 RQ36), retrieved with curl on
// 2026-12-14 from BENNU_QUERY. The verbatim response is in
// test/fixtures/gallery/horizons-101955-bennu.txt, and scripts/verify-bennu.mjs checks every value
// below against it.
//
// Shape model: "Asteroid 101955 Bennu.stl" from NASA 3D Resources (GitHub nasa/NASA-3D-Resources,
// folder "3D Printing/Asteroid 101955 Bennu", commit 11ebb4ee043715aefbba6aeec8a61746fad67fa7). Its
// coordinates are in kilometers. The page measures the file when it loads (meshStats) and scales it
// so that its volume-equivalent radius equals the Horizons radius (BENNU.radiusKm), because the file
// itself is about 6% larger than that radius and the page is about size.
//
// Pure data and arithmetic: no imports, shared by the page and the Node checks.

export const BENNU_RETRIEVED = '2026-12-14';
export const BENNU_QUERY = 'https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND=%27101955%3B%27&OBJ_DATA=%27YES%27&MAKE_EPHEM=%27NO%27';

export const BENNU_SHAPE_SOURCE = {
  url: 'https://github.com/nasa/NASA-3D-Resources/tree/11ebb4ee043715aefbba6aeec8a61746fad67fa7/3D%20Printing/Asteroid%20101955%20Bennu',
  file: 'Asteroid 101955 Bennu.stl',
  commit: '11ebb4ee043715aefbba6aeec8a61746fad67fa7',
  facets: 49152,
  bytes: 2457684,
};

/**
 * Values from the Horizons record, each with the text it is read from, verbatim.
 *   radiusKm        RAD, the radius Horizons lists for the asteroid, in km
 *   rotationHours   ROTPER, the rotation period in hours
 *   albedo          ALBEDO, the geometric albedo
 *   spectralType    STYP, the spectral type
 */
export const BENNU = {
  name: '101955 Bennu (1999 RQ36)',
  radiusKm: 0.241, radiusPrinted: 'RAD= .241',
  rotationHours: 4.2960610, rotationPrinted: 'ROTPER= 4.2960610',
  albedo: 0.044, albedoPrinted: 'ALBEDO= .044',
  spectralType: 'B', spectralPrinted: 'STYP= B',
};

/** Length of the scale bar on the page, in meters. */
export const SCALE_BAR_M = 100;

/**
 * Bounds, enclosed volume and volume-equivalent radius of a closed triangle mesh.
 * positions: flat array of vertex coordinates, three vertices (nine numbers) per triangle, as
 * three.js STLLoader returns them. Units are those of the file.
 */
export function meshStats(positions) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let volume = 0;
  for (let i = 0; i + 8 < positions.length; i += 9) {
    for (let k = 0; k < 9; k++) {
      const axis = k % 3, v = positions[i + k];
      if (v < min[axis]) min[axis] = v;
      if (v > max[axis]) max[axis] = v;
    }
    const ax = positions[i], ay = positions[i + 1], az = positions[i + 2];
    const bx = positions[i + 3], by = positions[i + 4], bz = positions[i + 5];
    const cx = positions[i + 6], cy = positions[i + 7], cz = positions[i + 8];
    // Signed volume of the tetrahedron from the origin to the triangle.
    volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  volume = Math.abs(volume);
  return {
    min: min, max: max,
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    volume: volume,
    equivalentRadius: Math.cbrt(3 * volume / (4 * Math.PI)),
  };
}

/** Factor that scales a mesh so its volume-equivalent radius becomes radius. */
export function scaleToRadius(stats, radius) {
  return radius / stats.equivalentRadius;
}

/** Facts shown on the page, in the page language. sizeKm: the scaled model's extents in km. */
export function bennuFacts(lang, sizeKm) {
  const es = lang === 'es';
  const meters = function (km) {
    return Math.round(km * 1000).toLocaleString(es ? 'es' : 'en') + ' m';
  };
  const hours = BENNU.rotationHours.toFixed(2).replace('.', es ? ',' : '.');
  const rows = [
    [es ? 'Radio medio (JPL Horizons)' : 'Mean radius (JPL Horizons)', meters(BENNU.radiusKm)],
    [es ? 'Periodo de rotación' : 'Rotation period', hours + ' h'],
    [es ? 'Albedo geométrico' : 'Geometric albedo', String(BENNU.albedo).replace('.', es ? ',' : '.')],
  ];
  if (sizeKm) {
    const sorted = sizeKm.slice().sort(function (a, b) { return b - a; });
    rows.push([es ? 'Medidas del modelo' : 'Model extents', sorted.map(meters).join(' × ')]);
  }
  return {
    title: es ? 'Datos de Bennu' : 'Bennu facts',
    rows: rows,
    scaleBar: SCALE_BAR_M + ' m',
  };
}
