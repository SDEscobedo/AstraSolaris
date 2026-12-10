// Interface skins for the Solar System model (issue #25, PROJECT.md "One model, two skins").
//
// A mode only selects which interface elements are shown. It never touches the scene, the
// camera or the simulation clock, so switching keeps the selected body, the camera and the
// simulation time unchanged.
//
//   ?mode=normal       simple exploration controls (default)
//   ?mode=scientific   simulation time scale, frame, units, provenance and approximations

export const MODES = ['normal', 'scientific'];
export const DEFAULT_MODE = 'normal';

/** Normalize a mode name; returns null when it is not a known mode. */
export function normalizeMode(value) {
    if (value == null) return null;
    const m = String(value).trim().toLowerCase();
    return MODES.includes(m) ? m : null;
}

/** Opening mode from a URL query string ("?mode=scientific&date=..."); Normal by default. */
export function modeFromSearch(search) {
    const value = new URLSearchParams(search || '').get('mode');
    return normalizeMode(value) || DEFAULT_MODE;
}

/**
 * The same URL with its mode parameter set, keeping every other parameter and the hash.
 * Used to keep the address bar shareable after a switch.
 */
export function urlWithMode(href, mode) {
    const url = new URL(href);
    url.searchParams.set('mode', normalizeMode(mode) || DEFAULT_MODE);
    return url.toString();
}
