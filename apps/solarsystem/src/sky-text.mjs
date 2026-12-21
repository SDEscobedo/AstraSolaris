// Text and presets of the Celestial Sphere page (issue #113), in English and Spanish.
// Browser-bundled: no optional chaining or nullish coalescing, no globals at import time.

export const SKY_TEXT = {
  en: {
    place: 'Place',
    preset: 'Preset',
    custom: 'Custom',
    latitude: 'Latitude (°, north +)',
    longitude: 'Longitude (°, east +)',
    myLocation: 'Use my location',
    locating: 'Finding your location…',
    noLocation: 'Your location is not available.',
    time: 'Date and time (UTC)',
    now: 'Now',
    hourBack: '−1 h',
    hourForward: '+1 h',
    dayBack: '−1 day',
    dayForward: '+1 day',
    magnitude: 'Faintest magnitude',
    altAzGrid: 'Altitude and azimuth grid',
    equatorialGrid: 'Equatorial grid (J2000)',
    labels: 'Names of the brightest stars',
    ground: 'Ground',
    lst: 'Local sidereal time',
    visible: 'Stars above the horizon',
    loading: 'Loading the star catalogue…',
    loadError: 'The star catalogue could not be loaded.',
    outOfRange: 'Choose a date between 1900 and 2100.',
    badPlace: 'Latitude must be between −90 and 90 and longitude between −180 and 180.',
    star: 'Star',
    magnitudeShort: 'Magnitude',
    altitude: 'Altitude',
    azimuth: 'Azimuth',
    catalogue: 'Bright Star Catalogue number',
    cardinals: { N: 'N', E: 'E', S: 'S', W: 'W' },
    controls: 'Sky controls',
  },
  es: {
    place: 'Lugar',
    preset: 'Lugar predefinido',
    custom: 'Personalizado',
    latitude: 'Latitud (°, norte +)',
    longitude: 'Longitud (°, este +)',
    myLocation: 'Usar mi ubicación',
    locating: 'Buscando tu ubicación…',
    noLocation: 'Tu ubicación no está disponible.',
    time: 'Fecha y hora (UTC)',
    now: 'Ahora',
    hourBack: '−1 h',
    hourForward: '+1 h',
    dayBack: '−1 día',
    dayForward: '+1 día',
    magnitude: 'Magnitud más débil',
    altAzGrid: 'Cuadrícula de altura y acimut',
    equatorialGrid: 'Cuadrícula ecuatorial (J2000)',
    labels: 'Nombres de las estrellas más brillantes',
    ground: 'Suelo',
    lst: 'Tiempo sidéreo local',
    visible: 'Estrellas sobre el horizonte',
    loading: 'Cargando el catálogo de estrellas…',
    loadError: 'No se pudo cargar el catálogo de estrellas.',
    outOfRange: 'Elige una fecha entre 1900 y 2100.',
    badPlace: 'La latitud debe estar entre −90 y 90 y la longitud entre −180 y 180.',
    star: 'Estrella',
    magnitudeShort: 'Magnitud',
    altitude: 'Altura',
    azimuth: 'Acimut',
    catalogue: 'Número en el Catálogo de Estrellas Brillantes',
    cardinals: { N: 'N', E: 'E', S: 'S', W: 'O' },
    controls: 'Controles del cielo',
  },
};

/** Places to choose from. Coordinates are geodetic, in degrees, longitude east-positive. */
export const PRESETS = [
  { id: 'greenwich', lat: 51.4769, lon: -0.0005, en: 'Greenwich, United Kingdom', es: 'Greenwich, Reino Unido' },
  { id: 'recife', lat: -8.054, lon: -34.877, en: 'Recife, Brazil', es: 'Recife, Brasil' },
  { id: 'mexico', lat: 19.4326, lon: -99.1332, en: 'Mexico City, Mexico', es: 'Ciudad de México, México' },
  { id: 'madrid', lat: 40.4168, lon: -3.7038, en: 'Madrid, Spain', es: 'Madrid, España' },
  { id: 'quito', lat: -0.1807, lon: -78.4678, en: 'Quito, Ecuador (on the equator)', es: 'Quito, Ecuador (en el ecuador)' },
  { id: 'paranal', lat: -24.6272, lon: -70.4042, en: 'Paranal Observatory, Chile', es: 'Observatorio Paranal, Chile' },
  { id: 'sydney', lat: -33.8688, lon: 151.2093, en: 'Sydney, Australia', es: 'Sídney, Australia' },
  { id: 'tromso', lat: 69.6492, lon: 18.9553, en: 'Tromsø, Norway (Arctic)', es: 'Tromsø, Noruega (Ártico)' },
  { id: 'northpole', lat: 90, lon: 0, en: 'North Pole', es: 'Polo Norte' },
  { id: 'southpole', lat: -90, lon: 0, en: 'South Pole', es: 'Polo Sur' },
];

/** The catalogue's three-letter Greek letter abbreviations. */
const GREEK = {
  Alp: 'α', Bet: 'β', Gam: 'γ', Del: 'δ', Eps: 'ε', Zet: 'ζ', Eta: 'η', The: 'θ', Iot: 'ι', Kap: 'κ',
  Lam: 'λ', Mu: 'μ', Nu: 'ν', Xi: 'ξ', Omi: 'ο', Pi: 'π', Rho: 'ρ', Sig: 'σ', Tau: 'τ', Ups: 'υ',
  Phi: 'φ', Chi: 'χ', Psi: 'ψ', Ome: 'ω',
};

/**
 * Bayer or Flamsteed designation of a catalogue star ("α CMa", "61 Cyg"), or "" if it has none.
 * `bayer` is the catalogue's letter abbreviation with an optional superscript digit ("Alp", "Alp2").
 */
export function designation(flamsteed, bayer, constellation) {
  if (!constellation) return '';
  if (bayer) {
    const m = /^([A-Za-z]+)(\d?)$/.exec(bayer);
    if (m && GREEK[m[1]]) return GREEK[m[1]] + (m[2] ? superscriptDigit(m[2]) : '') + ' ' + constellation;
  }
  if (flamsteed) return flamsteed + ' ' + constellation;
  return '';
}

function superscriptDigit(d) {
  return '⁰¹²³⁴⁵⁶⁷⁸⁹'.charAt(Number(d));
}

/** Display tint of a spectral class (first letter of the spectral type). A display aid, not data. */
export function spectralTint(cls) {
  const t = {
    O: [0.62, 0.71, 1.0], B: [0.68, 0.78, 1.0], A: [0.86, 0.9, 1.0], F: [1.0, 1.0, 0.96],
    G: [1.0, 0.95, 0.82], K: [1.0, 0.82, 0.62], M: [1.0, 0.7, 0.5],
  };
  return t[cls] || [1, 1, 1];
}

/** Format decimal hours as "hh:mm". */
export function formatHours(h) {
  let total = Math.round(h * 60);
  total = ((total % 1440) + 1440) % 1440;
  const hh = Math.floor(total / 60), mm = total % 60;
  return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
}
