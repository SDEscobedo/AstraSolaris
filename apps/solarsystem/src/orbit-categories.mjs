// Categories of the orbit lines in the Solar System model, for the terminal's
// `show|hide <category> orbits` commands and for the lines shown when the page opens.
//
// Every body whose orbit line the scene draws (OrbitOf + name, src/model_constructor.js) is in
// exactly one category. scripts/verify-orbit-categories.mjs checks the lists against their sources:
//
// - planet: the rows of data/planets_run.csv.
// - moon: the rows of data/moons_run.csv that the scene draws (a positive radius), Charon included.
// - dwarf planet: the bodies of the dwarf planet table of JPL's "Planetary Physical Parameters"
//   (https://ssd.jpl.nasa.gov/planets/phys_par.html), and the orbit of the Pluto-Charon barycenter
//   around the Sun (src/barycentric.mjs), which is the Pluto system's heliocentric orbit.
// - comet: the small bodies whose stored Horizons answer (data/horizons/) prints a comet's physical
//   data block.
// - asteroid: every other small body. JPL calls every minor planet an asteroid, trans-Neptunian
//   objects included (https://ssd.jpl.nasa.gov/glossary/mp.html), and the model follows that.
//
// Browser-safe: no Node or DOM globals, no optional chaining or nullish coalescing.

/** Category key -> names of the bodies whose orbit lines it holds, in the order of the data tables. */
export const ORBIT_CATEGORIES = {
    'planet': ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'],
    'moon': [
        'Moon', 'Phobos', 'Deimos', 'Io', 'Europa', 'Ganymede', 'Callisto', 'Amalthea', 'Ananke',
        'Carme', 'Elara', 'Mimas', 'Enceladus', 'Tethys', 'Dione', 'Rhea', 'Titan', 'Hyperion',
        'Iapetus', 'Miranda', 'Ariel', 'Umbriel', 'Titania', 'Oberon', 'Triton', 'Phoebe', 'Proteus',
        'Nereid', 'Thebe', 'Himalia', 'Janus', 'Epimetheus', 'Pandora', 'Pasiphae', 'Sinope',
        'Lysithea', 'Leda', 'Helene', 'Telesto', 'Calypso', 'Despina', 'Galatea', 'Larissa', 'Charon'
    ],
    'dwarf planet': ['Ceres', 'Pluto', 'Pluto-Charon barycenter', 'Eris', 'Makemake', 'Haumea'],
    'asteroid': [
        'Vesta', 'Pallas', 'Hygiea', 'Eros', 'Bennu', 'Juno', 'Psyche', 'Lutetia', 'Ida', 'Itokawa',
        'Ryugu', 'Didymos', 'Varuna', 'Quaoar', 'Orcus', 'Sedna', 'Gonggong', 'Arrokoth', 'Gaspra',
        'Mathilde', 'Steins', 'Annefrank', 'Dinkinesh', 'Eunomia', 'Interamnia', 'Davida', 'Sylvia',
        'Cybele', 'Patroclus', 'Hektor', 'Eurybates', 'Polymele', 'Leucus', 'Orus', 'Chiron', 'Pholus',
        'Chariklo', 'Toutatis', 'Geographos', 'Ganymed', 'Apollo', 'Apophis'
    ],
    'comet': ['Halley', 'Encke', '67P', '9P', '81P', '19P', '103P', '46P', 'Hale-Bopp', '109P', '55P', '21P']
};

/** Category keys in the order the terminal's help lists them. */
export const ORBIT_CATEGORY_KEYS = Object.keys(ORBIT_CATEGORIES);

/** Categories whose orbit lines are visible when the page opens. */
export const DEFAULT_VISIBLE_CATEGORIES = ['planet', 'moon'];

/** Every body with an orbit line, category by category. */
export const ORBIT_BODIES = ORBIT_CATEGORY_KEYS.reduce(function (all, key) {
    return all.concat(ORBIT_CATEGORIES[key]);
}, []);

const CATEGORY_OF = {};
ORBIT_CATEGORY_KEYS.forEach(function (key) {
    ORBIT_CATEGORIES[key].forEach(function (body) { CATEGORY_OF[body] = key; });
});

/** Category key of a body's orbit line, or null if the body has none. */
export function orbitCategory(body) {
    return Object.prototype.hasOwnProperty.call(CATEGORY_OF, body) ? CATEGORY_OF[body] : null;
}

/** Whether the orbit line of a body is visible when the page opens (true for an unknown body). */
export function orbitVisibleByDefault(body) {
    const key = orbitCategory(body);
    return key === null || DEFAULT_VISIBLE_CATEGORIES.indexOf(key) >= 0;
}

/**
 * Category key named in a terminal command word: the key itself or its plural
 * ("planets", "moons", "dwarf planets", "asteroids", "comets"), or null.
 */
export function categoryFromWord(word) {
    for (let i = 0; i < ORBIT_CATEGORY_KEYS.length; i++) {
        const key = ORBIT_CATEGORY_KEYS[i];
        if (word === key || word === key + 's') return key;
    }
    return null;
}
