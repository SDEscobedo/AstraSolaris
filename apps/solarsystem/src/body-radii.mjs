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

/** Mean radius in km of a body in either table, or null. */
export function meanRadiusKm(name) {
  const r = MEAN_RADII[name] || GIANT_RADII[name];
  return r ? r.km : null;
}
