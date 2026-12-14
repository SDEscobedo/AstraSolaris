// Layout of the Gallery page Planet Sizes (issue #111). Pure data and arithmetic, shared by the
// page (src/planet_size_comp.js) and its check (scripts/verify-planet-sizes.mjs).
//
// Every sphere has the body's volumetric mean radius from JPL Horizons (src/body-radii.mjs), on one
// scale for all bodies. The bodies stand in a row with the same gap between neighboring surfaces,
// so their distances are not to scale.

import { MEAN_RADII, GIANT_RADII, meanRadiusKm, radiusQuery } from './body-radii.mjs';

export const PLANET_SIZE_BODIES = ['Mercury', 'Venus', 'Earth', 'Moon', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];

/**
 * Bodies in a row along +z, starting at z = 0.
 *   unitsPerEarthRadius  scene units for one Earth mean radius
 *   gap                  scene units between neighboring surfaces
 * Returns [{ name, km, radius, z, naifId, query }].
 */
export function planetSizeLayout(unitsPerEarthRadius, gap) {
  const earth = MEAN_RADII.Earth.km;
  let z = 0;
  return PLANET_SIZE_BODIES.map(function (name, i) {
    const entry = MEAN_RADII[name] || GIANT_RADII[name];
    const km = meanRadiusKm(name);
    const radius = km / earth * unitsPerEarthRadius;
    if (i > 0) z += radius;
    const item = { name: name, km: km, radius: radius, z: z, naifId: entry.naifId, query: radiusQuery(entry.naifId) };
    z += radius + gap;
    return item;
  });
}

/** "69,911" / "69 911": km with a thousands separator for the language. */
export function formatKm(km, lang) {
  const parts = String(km).split('.');
  const sep = lang === 'es' ? ' ' : ',';
  const whole = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  return parts.length > 1 ? whole + (lang === 'es' ? ',' : '.') + parts[1] : whole;
}
