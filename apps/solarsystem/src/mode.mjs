// Interface skins for the Solar System model (issue #25, PROJECT.md "One model, two skins").
//
// A mode only selects which interface elements are shown. It never touches the scene, the
// camera or the simulation clock, so switching keeps the selected body, the camera and the
// simulation time unchanged.
//
//   ?mode=normal       simple exploration controls (default)
//   ?mode=scientific   simulation time scale, frame, units, provenance and approximations

import { languageFromSearch, LANG_PARAM } from '../../../packages/shared/src/i18n.mjs';
import { bodyFromSearch } from './bibliography.mjs';

export const MODES = ['normal', 'scientific'];
/** ?trajectory=<path on this site>: an astra-trajectory/1 file to load at startup (issue #71). */
export const TRAJECTORY_PARAM = 'trajectory';
/** ?elements=<path on this site>: an astra-elements/1 file to propagate and load at startup (issue #86). */
export const ELEMENTS_PARAM = 'elements';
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

/**
 * Link that reopens the current scene: mode, simulation time (UTC, to the second, with
 * milliseconds only when not zero), selected body and, when one was loaded from a path on this
 * site, the imported trajectory (?trajectory=, issue #71) or the orbital elements propagated from it
 * (?elements=, issue #86), and the interface language when the page has one (?lang=, issue #108).
 * Built from the page's own origin and
 * path; other parameters and the hash are dropped. The camera pose is not part of the link.
 * Round-trips through modeFromSearch, parseUtc and bodyFromSearch.
 */
export function sceneLink(href, { mode, simTimeMs, body, trajectory, elements } = {}) {
    const url = new URL(href);
    const params = new URLSearchParams();
    params.set('mode', normalizeMode(mode) || DEFAULT_MODE);
    if (Number.isFinite(simTimeMs)) {
        params.set('date', new Date(simTimeMs).toISOString().replace(/\.000Z$/, 'Z'));
    }
    if (body != null && bodyFromSearch('?' + new URLSearchParams({ body })) != null) params.set('body', String(body).trim());
    if (trajectory) params.set(TRAJECTORY_PARAM, String(trajectory));
    if (elements) params.set(ELEMENTS_PARAM, String(elements));
    const lang = languageFromSearch(url.search);
    if (lang) params.set(LANG_PARAM, lang);
    return url.origin + url.pathname + '?' + params.toString();
}
