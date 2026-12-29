// Mean radii of the bodies that the closest-approach readout (issue #72, src/closest-approach.mjs)
// measures altitude above.
//
// Source: the JPL Horizons physical-data block of each body, "Vol. mean radius" (the radius of the
// sphere with the body's volume). Retrieved with curl on 2026-12-12 from
//   https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND=%27<id>%27&OBJ_DATA=%27YES%27&MAKE_EPHEM=%27NO%27
// The verbatim responses are in test/fixtures/trajectory/closest-approach/physical-<id>.txt, and
// scripts/verify-closest-approach.mjs checks every value below against them.
//
// Only bodies whose model position is a tabulated body center (not a system barycenter or an
// approximate two-body orbit) are listed: altitude is measured from the point the model places.
// Pure data: no imports, shared by the app and the Node checks.

export const RADII_RETRIEVED = '2026-12-12';

/** Horizons physical-data query for a NAIF ID (the URL that reproduces each value). */
export function radiusQuery(naifId) {
  return `https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND=%27${naifId}%27&OBJ_DATA=%27YES%27&MAKE_EPHEM=%27NO%27`;
}

/**
 * name -> { naifId, km, uncertaintyKm, printed }
 *   km             volumetric mean radius in km
 *   uncertaintyKm  the "+-" value Horizons prints, or null when none is printed
 *   printed        the Horizons text the value is read from, verbatim
 */
export const MEAN_RADII = {
  Sun: { naifId: 10, km: 695700, uncertaintyKm: null, printed: 'Vol. mean radius, km  = 695700' },
  Mercury: { naifId: 199, km: 2439.4, uncertaintyKm: 0.1, printed: 'Vol. Mean Radius (km) =  2439.4+-0.1' },
  Venus: { naifId: 299, km: 6051.84, uncertaintyKm: 0.01, printed: 'Vol. Mean Radius (km) =  6051.84+-0.01' },
  Earth: { naifId: 399, km: 6371.01, uncertaintyKm: 0.02, printed: 'Vol. Mean Radius (km)    = 6371.01+-0.02' },
  Moon: { naifId: 301, km: 1737.53, uncertaintyKm: 0.03, printed: 'Vol. mean radius, km  = 1737.53+-0.03' },
  Mars: { naifId: 499, km: 3389.92, uncertaintyKm: 0.04, printed: 'Vol. mean radius (km) = 3389.92+-0.04' },
};

/**
 * Mean radii of the giant planets, from the same Horizons physical-data block, for size comparisons
 * only (Gallery Planet Sizes, issue #111). They are kept apart from MEAN_RADII because the model
 * places these planets at their system barycenters, so the closest-approach readout does not
 * measure altitude above them. Retrieved with curl on 2026-12-14 with radiusQuery(); verbatim
 * responses in test/fixtures/trajectory/closest-approach/physical-<id>.txt.
 */
export const GIANT_RADII_RETRIEVED = '2026-12-14';
export const GIANT_RADII = {
  Jupiter: { naifId: 599, km: 69911, uncertaintyKm: 6, printed: 'Vol. Mean Radius (km) = 69911+-6' },
  Saturn: { naifId: 699, km: 58232, uncertaintyKm: 6, printed: 'Vol. Mean Radius (km) = 58232+-6' },
  Uranus: { naifId: 799, km: 25362, uncertaintyKm: 12, printed: 'Vol. Mean Radius (km) = 25362+-12' },
  Neptune: { naifId: 899, km: 24624, uncertaintyKm: 21, printed: 'Vol. mean radius (km) = 24624+-21' },
};

/**
 * Equatorial (1 bar) and polar radius of Saturn, from the same Horizons response (issue #204). The model
 * draws Saturn as this spheroid; its volume is that of the sphere of the mean radius above.
 */
export const SATURN_AXES = {
  equatorialKm: 60268, polarKm: 54364,
  printed: ['Equat. radius (1 bar) = 60268+-4 km', 'Polar radius (km)      = 54364+-10'],
  fixture: 'test/fixtures/trajectory/closest-approach/physical-699.txt',
};

/** Equatorial and polar radius of the Earth, from the same Horizons response. The model draws the Earth as this spheroid. */
export const EARTH_AXES = {
  equatorialKm: 6378.137, polarKm: 6356.752,
  printed: ['Equ. radius, km          = 6378.137', 'Polar axis, km           = 6356.752'],
  fixture: 'test/fixtures/trajectory/closest-approach/physical-399.txt',
};

// Horizons radiusQuery(599), confirmed 2026-12-25 against the live physical-data response.
export const JUPITER_AXES = {
  equatorialKm: 71492, polarKm: 66854,
  printed: ['Equat. radius (1 bar) = 71492+-4 km', 'Polar radius (km)     = 66854+-10'],
  fixture: 'test/fixtures/trajectory/closest-approach/physical-599.txt',
};

/**
 * Semi-axes in km of the moons drawn as measured ellipsoids (issue #244): toward Jupiter (local +x), along the orbit
 * (local z) and along the pole (local +y). BODY501_RADII and BODY502_RADII of NAIF's pck00011.tpc (IAU 2015), read from
 * test/fixtures/orientation/pck00011.tpc. Io: +-0.6, 0.5 and 0.4 km (Thomas et al. 1998). Europa: a - c = 3.0 +- 0.9 km
 * (Nimmo et al. 2007). Ganymede and Callisto have three equal radii there, so they stay spheres.
 */
export const MOON_AXES = { Io: [1829.4, 1819.4, 1815.7], Europa: [1562.6, 1560.3, 1559.5] };

/**
 * Turns the points of a sphere into the ellipsoid's, in place. Every point moves along its own direction from the center
 * and not along the axes: the maps give directions from the center (planetocentric), and scaling the sphere would move
 * Io's map by up to 0.22 degrees. positions, normals: x, y, z in body axes; radius: the sphere's.
 */
export function shapeEllipsoid(positions, normals, radius, [toward, along, pole], meanKm) {
  for (let i = 0; i < positions.length; i += 3) {
    const r = Math.hypot(positions[i], positions[i + 1], positions[i + 2]);
    const x = positions[i] / r, y = positions[i + 1] / r, z = positions[i + 2] / r;
    const s = radius / (meanKm * Math.sqrt((x / toward) ** 2 + (y / pole) ** 2 + (z / along) ** 2));
    const nx = x / toward ** 2, ny = y / pole ** 2, nz = z / along ** 2, n = Math.hypot(nx, ny, nz);
    positions[i] = x * s; positions[i + 1] = y * s; positions[i + 2] = z * s;
    normals[i] = nx / n; normals[i + 1] = ny / n; normals[i + 2] = nz / n;
  }
}

/** Mean radius in km of a body in either table, or null. */
export function meanRadiusKm(name) {
  const r = MEAN_RADII[name] || GIANT_RADII[name];
  return r ? r.km : null;
}

/**
 * Radius at which the Solar System model draws each body (issue #127), on the model's single scale
 * (scene units per km = UA / AU_KM). Every value is read from a JPL Horizons response stored under
 * test/fixtures/; `printed` is the Horizons text, verbatim, and scripts/verify-sizes.mjs checks both.
 *   source    'mean' (the body's mean radius as Horizons prints it), 'rad' (RAD of a small-body
 *             record), or 'triaxial' (Horizons prints three semi-axes; the drawn radius is the
 *             radius of the sphere of equal volume, (a b c)^(1/3), rounded to 0.01 km), or
 *             'occultation' (issue #141: Horizons prints no radius, so the semi-axes come from a
 *             published stellar-occultation result, stored as an excerpt with the URL it was read
 *             from; the drawn radius is again the radius of the sphere of equal volume)
 *   url       for 'occultation', where the excerpt was read
 *   fixture   the stored response, relative to apps/solarsystem/
 *   command   the Horizons COMMAND of the query (radiusQuery for numeric IDs; small bodies use
 *             the record number with a semicolon)
 * Retrieved with curl on 2026-12-12 (Sun, Mercury to Mars, Moon), 2026-12-14 (the others).
 */
export const DRAWN_RADII_RETRIEVED = '2026-12-14';
const CA = 'test/fixtures/trajectory/closest-approach/', RD = 'test/fixtures/radii/';
export const DRAWN_RADII = {
  Sun: { command: '10', km: 695700, source: 'mean', printed: MEAN_RADII.Sun.printed, fixture: CA + 'physical-10.txt' },
  Mercury: { command: '199', km: 2439.4, source: 'mean', printed: MEAN_RADII.Mercury.printed, fixture: CA + 'physical-199.txt' },
  Venus: { command: '299', km: 6051.84, source: 'mean', printed: MEAN_RADII.Venus.printed, fixture: CA + 'physical-299.txt' },
  Earth: { command: '399', km: 6371.01, source: 'mean', printed: MEAN_RADII.Earth.printed, fixture: CA + 'physical-399.txt' },
  Moon: { command: '301', km: 1737.53, source: 'mean', printed: MEAN_RADII.Moon.printed, fixture: CA + 'physical-301.txt' },
  Mars: { command: '499', km: 3389.92, source: 'mean', printed: MEAN_RADII.Mars.printed, fixture: CA + 'physical-499.txt' },
  Jupiter: { command: '599', km: 69911, source: 'mean', printed: GIANT_RADII.Jupiter.printed, fixture: CA + 'physical-599.txt' },
  Saturn: { command: '699', km: 58232, source: 'mean', printed: GIANT_RADII.Saturn.printed, fixture: CA + 'physical-699.txt' },
  Uranus: { command: '799', km: 25362, source: 'mean', printed: GIANT_RADII.Uranus.printed, fixture: CA + 'physical-799.txt' },
  Neptune: { command: '899', km: 24624, source: 'mean', printed: GIANT_RADII.Neptune.printed, fixture: CA + 'physical-899.txt' },
  Phobos: { command: '401', km: 11.06, source: 'triaxial', axes: [13.1, 11.1, 9.3], printed: 'Radius (km)             = 13.1 x11.1 x9.3', fixture: RD + 'physical-401.txt' },
  Deimos: { command: '402', km: 6.2, source: 'triaxial', axes: [7.8, 6.0, 5.1], printed: 'Radius (km)             = 7.8 x 6.0 x 5.1', fixture: RD + 'physical-402.txt' },
  Io: { command: '501', km: 1821.49, source: 'mean', printed: 'Mean radius (km)       = 1821.49', fixture: RD + 'physical-501.txt' },
  Europa: { command: '502', km: 1560.8, source: 'mean', printed: 'Mean radius (km)       = 1560.8   +- 0.3', fixture: RD + 'physical-502.txt' },
  Ganymede: { command: '503', km: 2631.2, source: 'mean', printed: 'Mean radius (km)       = 2631.2   +- 1.7', fixture: RD + 'physical-503.txt' },
  Callisto: { command: '504', km: 2410.3, source: 'mean', printed: 'Mean radius (km)      = 2410.3 +- 1.5', fixture: RD + 'physical-504.txt' },
  Mimas: { command: '601', km: 198.8, source: 'mean', printed: 'Mean Radius (km)        = 198.8   +- 1.5', fixture: RD + 'physical-601.txt' },
  Enceladus: { command: '602', km: 252.3, source: 'mean', printed: 'Mean Radius (km)        = 252.3   +- 0.6', fixture: RD + 'physical-602.txt' },
  Tethys: { command: '603', km: 536.3, source: 'mean', printed: 'Mean Radius (km)       = 536.3  +- 1.5', fixture: RD + 'physical-603.txt' },
  Dione: { command: '604', km: 562.5, source: 'mean', printed: 'Mean Radius (km)        = 562.5   +- 5', fixture: RD + 'physical-604.txt' },
  Rhea: { command: '605', km: 764.5, source: 'mean', printed: 'Mean Radius (km)        = 764.5  +- 2', fixture: RD + 'physical-605.txt' },
  Titan: { command: '606', km: 2575.5, source: 'mean', printed: 'Mean Radius (km)       = 2575.5   +-  2.0', fixture: RD + 'physical-606.txt' },
  Hyperion: { command: '607', km: 133, source: 'mean', printed: 'Mean Radius (km)        = 133    +- 8', fixture: RD + 'physical-607.txt' },
  Iapetus: { command: '608', km: 734.5, source: 'mean', printed: 'Radius (km)            = 734.5    +- 4.0', fixture: RD + 'physical-608.txt' },
  Miranda: { command: '705', km: 235.68, source: 'triaxial', axes: [240, 234.2, 232.9], printed: 'Radius (km)           = 240x234.2x232.9', fixture: RD + 'physical-705.txt' },
  Ariel: { command: '701', km: 578.9, source: 'triaxial', axes: [581.1, 577.9, 577.7], printed: 'Radius (km)           = 581.1x577.9x577.7', fixture: RD + 'physical-701.txt' },
  Umbriel: { command: '702', km: 584.7, source: 'mean', printed: 'Radius (km)           = 584.7  +- 2.8', fixture: RD + 'physical-702.txt' },
  Titania: { command: '703', km: 788.9, source: 'mean', printed: 'Radius (km)           = 788.9  +- 1.8', fixture: RD + 'physical-703.txt' },
  Oberon: { command: '704', km: 761.4, source: 'mean', printed: 'Radius (km)           = 761.4  +- 2.6', fixture: RD + 'physical-704.txt' },
  Amalthea: { command: '505', km: 83.5, source: 'mean', printed: 'Mean radius (km)        = 83.5    +- 3', fixture: RD + 'physical-505.txt' },
  Phoebe: { command: '609', km: 106.6, source: 'mean', printed: 'Radius (km)            = 106.6    +- 1.1', fixture: RD + 'physical-609.txt' },
  Proteus: { command: '808', km: 208, source: 'mean', printed: 'Mean radius (km)       = 208 +- 8', fixture: RD + 'physical-808.txt' },
  Nereid: { command: '802', km: 170, source: 'mean', printed: 'Mean radius (km)        =  170 +- 25', fixture: RD + 'physical-802.txt' },
  Thebe: { command: '514', km: 49.3, source: 'mean', printed: 'Mean radius (km)      = 49.3 +- 4', fixture: RD + 'physical-514.txt' },
  Himalia: { command: '506', km: 85, source: 'mean', printed: 'Radius (km)             = 85 +- 10', fixture: RD + 'physical-506.txt' },
  Janus: { command: '610', km: 89.7, source: 'triaxial', axes: [101.7, 93, 76.3], printed: 'Radius (km)             = 101.7x93.0x76.3', fixture: RD + 'physical-610.txt' },
  Epimetheus: { command: '611', km: 58.2, source: 'triaxial', axes: [64.9, 57.3, 53], printed: 'Radius (km)             = 64.9x57.3x53', fixture: RD + 'physical-611.txt' },
  Pandora: { command: '617', km: 40.63, source: 'triaxial', axes: [52.2, 40.8, 31.5], printed: 'Radius (km)           = 52.2x40.8x31.5', fixture: RD + 'physical-617.txt' },
  Elara: { command: '507', km: 40, source: 'mean', printed: 'Radius (km)             = 40 +- 10', fixture: RD + 'physical-507.txt' },
  Pasiphae: { command: '508', km: 18, source: 'mean', printed: 'Radius (km)             = 18', fixture: RD + 'physical-508.txt' },
  Sinope: { command: '509', km: 14, source: 'mean', printed: 'Radius (km)             = 14', fixture: RD + 'physical-509.txt' },
  Lysithea: { command: '510', km: 12, source: 'mean', printed: 'Radius (km)             = 12', fixture: RD + 'physical-510.txt' },
  Carme: { command: '511', km: 15, source: 'mean', printed: 'Radius (km)             = 15', fixture: RD + 'physical-511.txt' },
  Ananke: { command: '512', km: 10, source: 'mean', printed: 'Radius (km)             = 10', fixture: RD + 'physical-512.txt' },
  Leda: { command: '513', km: 5, source: 'mean', printed: 'Radius (km)             =  5', fixture: RD + 'physical-513.txt' },
  Helene: { command: '612', km: 16, source: 'mean', printed: 'Radius (km),mean        = 16 +- 4', fixture: RD + 'physical-612.txt' },
  Telesto: { command: '613', km: 12.35, source: 'triaxial', axes: [16.3, 11.8, 9.8], printed: 'Radius (km)             = 16.3x11.8x9.8', fixture: RD + 'physical-613.txt' },
  Calypso: { command: '614', km: 9.64, source: 'triaxial', axes: [15.3, 9.3, 6.3], printed: 'Radius (km)            = 15.3 x 9.3 x 6.3', fixture: RD + 'physical-614.txt' },
  Despina: { command: '805', km: 74, source: 'mean', printed: 'Mean radius (km)        = 74 +- 10', fixture: RD + 'physical-805.txt' },
  Galatea: { command: '806', km: 79, source: 'mean', printed: 'Mean radius (km)        = 79 +- 12', fixture: RD + 'physical-806.txt' },
  Larissa: { command: '807', km: 96, source: 'mean', printed: 'Mean radius (km)        =  96 +- 7', fixture: RD + 'physical-807.txt' },
  Charon: { command: '901', km: 606, source: 'mean', printed: 'Radius (km, IAU2015)    = 606 +- 0.5', fixture: RD + 'physical-901.txt' },
  Triton: { command: '801', km: 1352.6, source: 'mean', printed: 'Mean radius (km)        = 1352.6 +- 2.4', fixture: RD + 'physical-801.txt' },
  Ceres: { command: '1;', km: 469.7, source: 'rad', printed: 'RAD= 469.7', fixture: RD + 'physical-ceres.txt' },
  Vesta: { command: '4;', km: 261.385, source: 'rad', printed: 'RAD= 261.385', fixture: RD + 'physical-vesta.txt' },
  // Issue #141. Haumea: semi-axes a=1,161, b=852, c=513 km (Ortiz et al. 2017, Nature 550, 219);
  // equal volume 797.62 km, the paper's volume-equivalent diameter of 1,595 km. Makemake: equatorial
  // diameter 1434 km and projected polar diameter 1422 km (Brown 2013, ApJL 767, L7, reanalysing the
  // occultation of Ortiz et al. 2012), drawn as the spheroid 717 x 717 x 711 km.
  Haumea: { command: '136108;', km: 797.62, source: 'occultation', axes: [1161, 852, 513], printed: 'a=1,161 ± 30 km, b=852\n± 4 km and c= 513 ± 16 km', url: 'https://arxiv.org/pdf/2006.03113', fixture: RD + 'occultation-haumea.txt', note: 'triaxial ellipsoid, drawn as the sphere of equal volume' },
  Makemake: { command: '136472;', km: 714.99, source: 'occultation', axes: [717, 717, 711], printed: 'measured equatorial diameter of 1434 +/- 14 km and a projected polar diameter of 1422 +/- 14 km', url: 'https://arxiv.org/abs/1304.1041', fixture: RD + 'occultation-makemake.txt', note: 'oblate spheroid from the equatorial and polar diameters, drawn as the sphere of equal volume' },
  Eris: { command: '920136199', km: 1163, source: 'rad', printed: 'RAD= 1163 +/- 6 km', fixture: RD + 'physical-920136199.txt', note: 'Horizons primary-body record of Eris (the model places the Eris-Dysnomia barycenter)' },
  Pallas: { command: '2;', km: 256.5, source: 'rad', printed: 'RAD= 256.5', fixture: RD + 'physical-pallas.txt' },
  Hygiea: { command: '10;', km: 203.56, source: 'rad', printed: 'RAD= 203.56', fixture: RD + 'physical-hygiea.txt' },
  Eros: { command: '433;', km: 8.42, source: 'rad', printed: 'RAD= 8.42', fixture: RD + 'physical-eros.txt' },
  Juno: { command: '3;', km: 123.298, source: 'rad', printed: 'RAD= 123.298', fixture: RD + 'physical-juno.txt' },
  Psyche: { command: '16;', km: 111, source: 'rad', printed: 'RAD= 111.', fixture: RD + 'physical-psyche.txt' },
  Lutetia: { command: '21;', km: 49, source: 'rad', printed: 'RAD= 49.', fixture: RD + 'physical-lutetia.txt' },
  Ida: { command: '243;', km: 16, source: 'rad', printed: 'RAD= 16.', fixture: RD + 'physical-ida.txt' },
  Itokawa: { command: '25143;', km: 0.165, source: 'rad', printed: 'RAD= .165', fixture: RD + 'physical-itokawa.txt' },
  Ryugu: { command: '162173;', km: 0.448, source: 'rad', printed: 'RAD= .448', fixture: RD + 'physical-ryugu.txt' },
  Didymos: { command: '65803;', km: 0.39, source: 'rad', printed: 'RAD= .390', fixture: RD + 'physical-didymos.txt' },
  Varuna: { command: '20000;', km: 450, source: 'rad', printed: 'RAD= 450.', fixture: RD + 'physical-varuna.txt' },
  Bennu: { command: '101955;', km: 0.241, source: 'rad', printed: 'RAD= .241', fixture: 'test/fixtures/gallery/horizons-101955-bennu.txt' },
  Halley: { command: 'DES=1P;CAP;', km: 5.5, source: 'rad', printed: 'RAD= 5.5', fixture: RD + 'physical-halley.txt', note: 'nucleus' },
  Encke: { command: 'DES=2P;CAP;', km: 2.4, source: 'rad', printed: 'RAD= 2.4', fixture: RD + 'physical-encke.txt', note: 'nucleus' },
  '67P': { command: 'DES=67P;CAP;', km: 1.7, source: 'rad', printed: 'RAD= 1.7', fixture: RD + 'physical-67p.txt', note: 'nucleus' },
  '9P': { command: 'DES=9P;CAP;', km: 3, source: 'rad', printed: 'RAD= 3.', fixture: RD + 'physical-tempel1.txt', note: 'nucleus' },
  '81P': { command: 'DES=81P;CAP;', km: 2, source: 'rad', printed: 'RAD= 2.', fixture: RD + 'physical-wild2.txt', note: 'nucleus' },
  '19P': { command: 'DES=19P;CAP;', km: 2.4, source: 'rad', printed: 'RAD= 2.4', fixture: RD + 'physical-borrelly.txt', note: 'nucleus' },
  '103P': { command: 'DES=103P;CAP;', km: 0.8, source: 'rad', printed: 'RAD= .800', fixture: RD + 'physical-hartley2.txt', note: 'nucleus' },
  '46P': { command: 'DES=46P;CAP;', km: 0.6, source: 'rad', printed: 'RAD= .600', fixture: RD + 'physical-wirtanen.txt', note: 'nucleus' },
  'Hale-Bopp': { command: 'DES=C/1995 O1;', km: 30, source: 'rad', printed: 'RAD= 30.', fixture: RD + 'physical-halebopp.txt', note: 'nucleus' },
  Pluto: { command: '999', km: 1188.3, source: 'mean', printed: 'Vol. mean radius (km) = 1188.3+-1.6', fixture: RD + 'physical-999.txt' },
  Gaspra: { command: '951;', km: 6.1, source: 'rad', printed: 'RAD= 6.1', fixture: RD + 'physical-gaspra.txt' },
  Mathilde: { command: '253;', km: 26.4, source: 'rad', printed: 'RAD= 26.4', fixture: RD + 'physical-mathilde.txt' },
  Steins: { command: '2867;', km: 2.58, source: 'rad', printed: 'RAD= 2.58', fixture: RD + 'physical-steins.txt' },
  Annefrank: { command: '5535;', km: 2.4, source: 'rad', printed: 'RAD= 2.4', fixture: RD + 'physical-annefrank.txt' },
  Dinkinesh: { command: '152830;', km: 0.3595, source: 'rad', printed: 'RAD= .3595', fixture: RD + 'physical-dinkinesh.txt' },
  Eunomia: { command: '15;', km: 115.8445, source: 'rad', printed: 'RAD= 115.8445', fixture: RD + 'physical-eunomia.txt' },
  Interamnia: { command: '704;', km: 153.1565, source: 'rad', printed: 'RAD= 153.1565', fixture: RD + 'physical-interamnia.txt' },
  Davida: { command: '511;', km: 135.1635, source: 'rad', printed: 'RAD= 135.1635', fixture: RD + 'physical-davida.txt' },
  Sylvia: { command: '87;', km: 126.5255, source: 'rad', printed: 'RAD= 126.5255', fixture: RD + 'physical-sylvia.txt' },
  Cybele: { command: '65;', km: 118.63, source: 'rad', printed: 'RAD= 118.63', fixture: RD + 'physical-cybele.txt' },
  Patroclus: { command: '617;', km: 70.181, source: 'rad', printed: 'RAD= 70.181', fixture: RD + 'physical-patroclus.txt' },
  Hektor: { command: '624;', km: 112.5, source: 'rad', printed: 'RAD= 112.5', fixture: RD + 'physical-hektor.txt' },
  Eurybates: { command: '3548;', km: 31.9425, source: 'rad', printed: 'RAD= 31.9425', fixture: RD + 'physical-eurybates.txt' },
  Polymele: { command: '15094;', km: 10.5375, source: 'rad', printed: 'RAD= 10.5375', fixture: RD + 'physical-polymele.txt' },
  Leucus: { command: '11351;', km: 17.0775, source: 'rad', printed: 'RAD= 17.0775', fixture: RD + 'physical-leucus.txt' },
  Orus: { command: '21900;', km: 25.405, source: 'rad', printed: 'RAD= 25.405', fixture: RD + 'physical-orus.txt' },
  Chiron: { command: '2060;', km: 83, source: 'rad', printed: 'RAD= 83.', fixture: RD + 'physical-chiron.txt' },
  Pholus: { command: '5145;', km: 95, source: 'rad', printed: 'RAD= 95.', fixture: RD + 'physical-pholus.txt' },
  Chariklo: { command: '10199;', km: 151, source: 'rad', printed: 'RAD= 151.', fixture: RD + 'physical-chariklo.txt' },
  Toutatis: { command: '4179;', km: 2.7, source: 'rad', printed: 'RAD= 2.7', fixture: RD + 'physical-toutatis.txt' },
  Geographos: { command: '1620;', km: 1.28, source: 'rad', printed: 'RAD= 1.28', fixture: RD + 'physical-geographos.txt' },
  Ganymed: { command: '1036;', km: 18.8375, source: 'rad', printed: 'RAD= 18.8375', fixture: RD + 'physical-ganymed.txt' },
  Apollo: { command: '1862;', km: 0.750, source: 'rad', printed: 'RAD= .750', fixture: RD + 'physical-apollo.txt' },
  Apophis: { command: '99942;', km: 0.170, source: 'rad', printed: 'RAD= .170', fixture: RD + 'physical-apophis.txt' },
  '109P': { command: 'DES=109P;CAP;', km: 13, source: 'rad', printed: 'RAD= 13.', fixture: RD + 'physical-swifttuttle.txt', note: 'nucleus' },
  '55P': { command: 'DES=55P;CAP;', km: 1.8, source: 'rad', printed: 'RAD= 1.8', fixture: RD + 'physical-tempeltuttle.txt', note: 'nucleus' },
  '21P': { command: 'DES=21P;CAP;', km: 1, source: 'rad', printed: 'RAD= 1.', fixture: RD + 'physical-giacobinizinner.txt', note: 'nucleus' },
};

/** Radius in km at which the model draws a body, or null when none is cited. */
export function drawnRadiusKm(name) {
  const r = DRAWN_RADII[name];
  return r ? r.km : null;
}

/** Horizons physical-data query for an entry of DRAWN_RADII (any COMMAND, quoted and encoded). */
export function drawnRadiusQuery(name) {
  if (DRAWN_RADII[name].source === 'occultation') return DRAWN_RADII[name].url;
  return `https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND=${encodeURIComponent("'" + DRAWN_RADII[name].command + "'")}&OBJ_DATA=%27YES%27&MAKE_EPHEM=%27NO%27`;
}

/** Kilometres in one astronomical unit (IAU 2012 Resolution B2), as in src/eclipse.mjs. */
const AU_KM_EXACT = 149597870.7;

/**
 * Radius in scene units at which the Solar System model draws a body (issue #127): its cited
 * radius in km on the scale of the distances (unitsPerAu scene units per au). A body with no
 * cited radius keeps the table's relative radius times the Earth scale; scripts/verify-sizes.mjs
 * fails if a body the model draws has none.
 */
export function sceneRadius(name, relativeRadius, earthScale, unitsPerAu) {
  const km = drawnRadiusKm(name);
  return km === null ? relativeRadius * earthScale : km * unitsPerAu / AU_KM_EXACT;
}

/**
 * Bodies the model places from Horizons but for which Horizons gives no radius (issue #128): their
 * small-body records print "RAD= n.a.". They are drawn as a marker of fixed size, a display symbol
 * and not a size, and the panel says so. scripts/verify-sizes.mjs checks the stored responses.
 */
export const MARKER_BODIES = {
  Quaoar: { command: '50000;', printed: 'RAD= n.a.', fixture: RD + 'physical-quaoar.txt' },
  Orcus: { command: '90482;', printed: 'RAD= n.a.', fixture: RD + 'physical-orcus.txt' },
  Sedna: { command: '90377;', printed: 'RAD= n.a.', fixture: RD + 'physical-sedna.txt' },
  Gonggong: { command: '225088;', printed: 'RAD= n.a.', fixture: RD + 'physical-gonggong.txt' },
  Arrokoth: { command: '486958;', printed: 'RAD= n.a.', fixture: RD + 'physical-arrokoth.txt' },
};
/** Scene radius of the marker (scene units); the same for every marker body. */
export const MARKER_SCENE_RADIUS = 1;
export function isMarkerBody(name) { return Object.prototype.hasOwnProperty.call(MARKER_BODIES, name); }
