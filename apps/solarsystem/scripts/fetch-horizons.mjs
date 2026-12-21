#!/usr/bin/env node
// Retrieve the Solar System model's ephemeris data from JPL Horizons and the NAIF
// leap-seconds kernel, and write it to data/horizons/ together with its provenance.
//
//   node scripts/fetch-horizons.mjs              # ephemerides, moon elements, time scale, PROVENANCE.md
//   node scripts/fetch-horizons.mjs --validation # reference states used by scripts/verify-ephemeris.mjs
//   node scripts/fetch-horizons.mjs --accuracy   # reference positions used by scripts/verify-accuracy.mjs
//   node scripts/fetch-horizons.mjs --barycenter # origin tables only (Sun from the Solar System
//                                                # barycenter), their reference states, the manifest
//                                                # entry and PROVENANCE.md; other files are not refetched
//   node scripts/fetch-horizons.mjs --poles      # parent pole orientation for the element moons
//                                                # (poles.json), moon reference vectors for
//                                                # scripts/verify-moons.mjs, the manifest entry and
//                                                # PROVENANCE.md; other files are not refetched
//   node scripts/fetch-horizons.mjs --bodies=Eris,Makemake,Haumea
//                                                # the named tabulated bodies only (issue #128): their
//                                                # tables, their validation states in the reference
//                                                # fixture, the manifest and PROVENANCE.md; other files
//                                                # are not refetched
//   node scripts/fetch-horizons.mjs --moons=Titan,Rhea
//                                                # elements of the named element moons only (issue
//                                                # #136), merged into moons.json, and PROVENANCE.md;
//                                                # then run --poles and scripts/verify-moons.mjs --write
//
// Every value written by this script comes from the HTTP responses it receives; nothing is
// typed in by hand. The exact query URL and the verbatim Horizons header are stored with each
// file so that the retrieval can be repeated and compared. Requires Node.js 18+ (global fetch).

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { moonProvenanceLines } from './moon-provenance.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'data', 'horizons');
const API = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const LSK_URL = 'https://naif.jpl.nasa.gov/pub/naif/generic_kernels/lsk/naif0012.tls';

// Declared coverage of the tabulated data (TDB), which includes all of 2030. Each table starts
// at START_JD and ends on the first sample at or after STOP_JD.
const START_JD = 2451544.5; // 2000-01-01 00:00 TDB
const STOP_JD = 2462867.5; // 2031-01-01 00:00 TDB

// Bodies whose positions are tabulated. `name` is the name used in data/*_run.csv and in the
// scene; `expect` must appear in the "Target body name" line Horizons returns, which confirms
// that the ID refers to the intended body. Steps (days) keep the cubic Hermite interpolation
// error below the tolerance in scripts/verify-ephemeris.mjs.
//
// The giant planets use their system barycenters: their body centers wobble around the
// barycenter with their moons' periods of days, which a coarse table cannot resolve. The scene
// places the body at that barycenter; `bodyCenter` is fetched only for validation, which reports
// the center-to-barycenter offset. Pluto is drawn at its own center (issue #140, below).
export const TABULATED = [
  { name: 'Mercury', command: '199', center: '500@10', step: 1, expect: 'Mercury', point: 'body center' },
  { name: 'Venus', command: '299', center: '500@10', step: 4, expect: 'Venus', point: 'body center' },
  { name: 'Earth', command: '399', center: '500@10', step: 4, expect: 'Earth', point: 'body center' },
  { name: 'Moon', command: '301', center: '500@399', step: 2, expect: 'Moon', point: 'body center' },
  { name: 'Mars', command: '499', center: '500@10', step: 8, expect: 'Mars', point: 'body center' },
  { name: 'Jupiter', command: '5', center: '500@10', step: 30, expect: 'Jupiter', point: 'system barycenter', bodyCenter: '599' },
  { name: 'Saturn', command: '6', center: '500@10', step: 40, expect: 'Saturn', point: 'system barycenter', bodyCenter: '699' },
  { name: 'Uranus', command: '7', center: '500@10', step: 60, expect: 'Uranus', point: 'system barycenter', bodyCenter: '799' },
  { name: 'Neptune', command: '8', center: '500@10', step: 60, expect: 'Neptune', point: 'system barycenter', bodyCenter: '899' },
  { name: 'Ceres', command: '1;', center: '500@10', step: 10, expect: 'Ceres', point: 'body center' },
  { name: 'Vesta', command: '4;', center: '500@10', step: 10, expect: 'Vesta', point: 'body center' },
  // Issue #140. Pluto at its own body center (999), not the Pluto system barycenter (9): the
  // barycenter lies about 2,100 km from Pluto's center, outside Pluto, and Charon's elements are
  // relative to Pluto's center. The 1-day step resolves Pluto's 6.39-day motion about the
  // barycenter: against hourly states, 1 d: 5.1 km, 2 d: 78.0 km, 4 d: 1021.4 km.
  { name: 'Pluto', command: '999', center: '500@10', step: 1, expect: 'Pluto', point: 'body center' },
  // Issue #166. The Pluto system barycenter, about which Pluto and Charon are drawn: the Pluto group
  // and its orbit line around the Sun sit here, and Pluto is offset from it by the difference of the
  // two tables. Step 60 d, as used for this barycenter before issue #140.
  { name: 'PlutoBarycenter', command: '9', center: '500@10', step: 60, expect: 'Pluto', point: 'system barycenter' },
  // Issue #128. The small-body records of these dwarf planets are their orbit solutions; for Eris,
  // Horizons notes that '136199;' is the system barycenter (Eris and Dysnomia).
  { name: 'Eris', command: '136199;', center: '500@10', step: 60, expect: 'Eris', point: 'system barycenter (small-body orbit solution)' },
  { name: 'Makemake', command: '136472;', center: '500@10', step: 60, expect: 'Makemake', point: 'small-body orbit solution' },
  { name: 'Haumea', command: '136108;', center: '500@10', step: 60, expect: 'Haumea', point: 'small-body orbit solution' },
  // Issue #129. Steps measured against 1-day Horizons states over the whole coverage (cubic Hermite
  // at the samples between table nodes): Pallas 10 d: 13.2 km (20 d: 210.5 km); Hygiea 10 d: 2.9 km;
  // Eros 4 d: 7.8 km (8 d: 124.7 km); Bennu 4 d: 24.3 km (5 d: 54.6 km, 8 d: 387.9 km). Tolerance 100 km.
  // Apophis is left out: its 2029 Earth encounter needs a denser table (issue #133).
  { name: 'Pallas', command: '2;', center: '500@10', step: 10, expect: 'Pallas', point: 'body center' },
  { name: 'Hygiea', command: '10;', center: '500@10', step: 10, expect: 'Hygiea', point: 'body center' },
  { name: 'Eros', command: '433;', center: '500@10', step: 4, expect: 'Eros', point: 'body center' },
  { name: 'Bennu', command: '101955;', center: '500@10', step: 4, expect: 'Bennu', point: 'body center' },
  // Issue #130. Comets: the orbit solution of the apparition closest to the retrieval date (CAP),
  // used by Horizons over the whole coverage. Steps measured as above: Halley 20 d: 0.5 km (60 d:
  // 15.6 km); 67P 4 d: 9.9 km (8 d: 157.5 km); Encke 1 d: 28.2 km against 1-hour states at its
  // 2010 perihelion (0.5 d: 1.8 km, 2 d: 447.4 km). Tolerance 100 km.
  { name: 'Halley', command: 'DES=1P;CAP;', center: '500@10', step: 20, expect: 'Halley', point: 'body center' },
  { name: 'Encke', command: 'DES=2P;CAP;', center: '500@10', step: 1, expect: 'Encke', point: 'body center' },
  { name: '67P', command: 'DES=67P;CAP;', center: '500@10', step: 4, expect: '67P', point: 'body center' },
  // Issue #144. Asteroids visited by spacecraft. Steps measured as above against 1-day states:
  // Juno 10 d: 20.0 km (20 d: 320.1 km); Psyche 10 d: 4.8 km; Lutetia 10 d: 14.7 km (20 d: 234.6 km);
  // Ida 10 d: 2.6 km; Itokawa 4 d: 74.4 km (10 d: 796.3 km); Ryugu 4 d: 16.6 km (10 d: 646.1 km);
  // Didymos 4 d: 17.6 km (10 d: 686.0 km). Tolerance 100 km.
  { name: 'Juno', command: '3;', center: '500@10', step: 10, expect: 'Juno', point: 'body center' },
  { name: 'Psyche', command: '16;', center: '500@10', step: 10, expect: 'Psyche', point: 'body center' },
  { name: 'Lutetia', command: '21;', center: '500@10', step: 10, expect: 'Lutetia', point: 'body center' },
  { name: 'Ida', command: '243;', center: '500@10', step: 10, expect: 'Ida', point: 'body center' },
  { name: 'Itokawa', command: '25143;', center: '500@10', step: 4, expect: 'Itokawa', point: 'body center' },
  { name: 'Ryugu', command: '162173;', center: '500@10', step: 4, expect: 'Ryugu', point: 'body center' },
  { name: 'Didymos', command: '65803;', center: '500@10', step: 4, expect: 'Didymos', point: 'small-body orbit solution' },
  // Issue #145. Trans-Neptunian objects, small-body orbit solutions. 60 d: 15.6 km against 1-day
  // states (the same for Varuna, Sedna and Arrokoth: at these distances the error is the Sun's own
  // wobble about the solar-system barycenter, which a 60-day table interpolates). Tolerance 100 km.
  { name: 'Varuna', command: '20000;', center: '500@10', step: 60, expect: 'Varuna', point: 'small-body orbit solution' },
  { name: 'Quaoar', command: '50000;', center: '500@10', step: 60, expect: 'Quaoar', point: 'small-body orbit solution' },
  { name: 'Orcus', command: '90482;', center: '500@10', step: 60, expect: 'Orcus', point: 'small-body orbit solution' },
  { name: 'Sedna', command: '90377;', center: '500@10', step: 60, expect: 'Sedna', point: 'small-body orbit solution' },
  { name: 'Gonggong', command: '225088;', center: '500@10', step: 60, expect: 'Gonggong', point: 'small-body orbit solution' },
  { name: 'Arrokoth', command: '486958;', center: '500@10', step: 60, expect: 'Arrokoth', point: 'small-body orbit solution' },
  // Issue #148. Comets visited by spacecraft (orbit solution of the apparition closest to the
  // retrieval date, CAP) and Hale-Bopp. Steps measured against 1-day states: 9P/Tempel 1 4 d: 2.9 km
  // (10 d: 114.5 km); 81P/Wild 2 4 d: 2.2 km; 19P/Borrelly 4 d: 6.7 km (10 d: 260.1 km);
  // 103P/Hartley 2 4 d: 22.6 km (10 d: 873.4 km); 46P/Wirtanen 4 d: 20.2 km (10 d: 780.4 km);
  // Hale-Bopp 20 d: 0.6 km (60 d: 47.1 km). Tolerance 100 km.
  { name: '9P', command: 'DES=9P;CAP;', center: '500@10', step: 4, expect: '9P', point: 'body center' },
  { name: '81P', command: 'DES=81P;CAP;', center: '500@10', step: 4, expect: '81P', point: 'body center' },
  { name: '19P', command: 'DES=19P;CAP;', center: '500@10', step: 4, expect: '19P', point: 'body center' },
  { name: '103P', command: 'DES=103P;CAP;', center: '500@10', step: 4, expect: '103P', point: 'body center' },
  { name: '46P', command: 'DES=46P;CAP;', center: '500@10', step: 4, expect: '46P', point: 'body center' },
  { name: 'Hale-Bopp', command: 'DES=C/1995 O1;', center: '500@10', step: 20, expect: 'Hale-Bopp', point: 'body center' },
  // Issue #153. More asteroids: spacecraft targets and large main-belt bodies. Steps measured against 1-day states (tolerance 100 km): Gaspra 10 d: 25.6 km (20 d: 409.4); Mathilde 10 d: 22.4; Steins 10 d: 14.8; Annefrank 10 d: 10.7; Dinkinesh 10 d: 16.5; Eunomia 10 d: 11.7 (20 d: 187.8); Interamnia 20 d: 69.8; Davida 20 d: 77.1; Sylvia 20 d: 23.5; Cybele 20 d: 32.7. 52 Europa is left out: its name is that of Jupiter's moon.
  { name: 'Gaspra', command: '951;', center: '500@10', step: 10, expect: 'Gaspra', point: 'body center' },
  { name: 'Mathilde', command: '253;', center: '500@10', step: 10, expect: 'Mathilde', point: 'body center' },
  { name: 'Steins', command: '2867;', center: '500@10', step: 10, expect: 'Steins', point: 'body center' },
  { name: 'Annefrank', command: '5535;', center: '500@10', step: 10, expect: 'Annefrank', point: 'body center' },
  { name: 'Dinkinesh', command: '152830;', center: '500@10', step: 10, expect: 'Dinkinesh', point: 'body center' },
  { name: 'Eunomia', command: '15;', center: '500@10', step: 10, expect: 'Eunomia', point: 'body center' },
  { name: 'Interamnia', command: '704;', center: '500@10', step: 20, expect: 'Interamnia', point: 'body center' },
  { name: 'Davida', command: '511;', center: '500@10', step: 20, expect: 'Davida', point: 'body center' },
  { name: 'Sylvia', command: '87;', center: '500@10', step: 20, expect: 'Sylvia', point: 'body center' },
  { name: 'Cybele', command: '65;', center: '500@10', step: 20, expect: 'Cybele', point: 'body center' },
  // Issue #154. Jupiter trojans and centaurs. Steps measured against 1-day states (tolerance 100 km): Patroclus 20 d: 4.6 km (60 d: 355.3); Hektor 20 d: 2.1; Eurybates 20 d: 3.4; Polymele 20 d: 3.6; Leucus 20 d: 2.6; Orus 20 d: 2.5; Chiron 60 d: 18.1; Pholus 60 d: 15.6; Chariklo 60 d: 16.4. Patroclus is a binary, and Horizons's small-body solution follows the pair's orbit, not the body's center.
  { name: 'Patroclus', command: '617;', center: '500@10', step: 20, expect: 'Patroclus', point: 'small-body orbit solution' },
  { name: 'Hektor', command: '624;', center: '500@10', step: 20, expect: 'Hektor', point: 'body center' },
  { name: 'Eurybates', command: '3548;', center: '500@10', step: 20, expect: 'Eurybates', point: 'body center' },
  { name: 'Polymele', command: '15094;', center: '500@10', step: 20, expect: 'Polymele', point: 'body center' },
  { name: 'Leucus', command: '11351;', center: '500@10', step: 20, expect: 'Leucus', point: 'body center' },
  { name: 'Orus', command: '21900;', center: '500@10', step: 20, expect: 'Orus', point: 'body center' },
  { name: 'Chiron', command: '2060;', center: '500@10', step: 60, expect: 'Chiron', point: 'body center' },
  { name: 'Pholus', command: '5145;', center: '500@10', step: 60, expect: 'Pholus', point: 'body center' },
  { name: 'Chariklo', command: '10199;', center: '500@10', step: 60, expect: 'Chariklo', point: 'body center' },
  // Issue #155. Near-Earth asteroids. Steps measured against 1-day states (tolerance 100 km): Toutatis 2 d: 35.4 km (4 d: 323.2; checked against hourly states around its 2004 Earth flyby: 35.5); Geographos 4 d: 45.1; Ganymed 4 d: 8.1 (10 d: 316.1); Apollo 2 d: 12.9 (4 d: 206.3). Apollo has a small moon, so its Horizons small-body solution follows the pair's orbit. Phaethon is left out: 2 d gives 33,696 km near its perihelion.
  { name: 'Toutatis', command: '4179;', center: '500@10', step: 2, expect: 'Toutatis', point: 'body center' },
  { name: 'Geographos', command: '1620;', center: '500@10', step: 4, expect: 'Geographos', point: 'body center' },
  { name: 'Ganymed', command: '1036;', center: '500@10', step: 4, expect: 'Ganymed', point: 'body center' },
  { name: 'Apollo', command: '1862;', center: '500@10', step: 2, expect: 'Apollo', point: 'small-body orbit solution' },
  // Issue #133. Apophis and its Earth flyby of 2029-04-13 (closest at 21:46 TDB, 38,011 km from
  // Earth's center in Horizons 1-minute states, CENTER 500@399). Steps measured against Horizons
  // states (tolerance 100 km). Away from the flyby, against 1-day states over the coverage (more
  // than 30 days from the flyby): 2 d: 3.7 km, 4 d: 59.5, 5 d: 133.9; against hourly states
  // around the approaches of 2013-01 and 2021-03: 8.8 and 3.6 km at 4 d. At the flyby, 4 d errs by
  // up to 120,300 km between 2029-04-10 and 2029-04-14, 35,096 km to 2029-04-18 and 132.3 km to
  // 2029-04-22, so the table has a 1-hour segment from 2029-04-10 00:00 to 2029-04-22 00:00 TDB,
  // on the 4-day grid. Against 1-minute states around the closest approach the segment step errs
  // by 2 h: 95.3 km, 1 h: 10.2, 30 min: 0.7. `validation` adds instants within a day of the
  // closest approach and one in the last 4-day interval that the segment replaces.
  { name: 'Apophis', command: '99942;', center: '500@10', step: 4, expect: 'Apophis', point: 'body center',
    segments: [{ start: 2462236.5, stop: 2462248.5, step: 1 / 24, stepSize: '1 h' }],
    validation: [2462239.93, 2462240.2, 2462240.406944, 2462240.65, 2462241.07, 2462246.37] },
  // Issue #161. Parent comets of the Perseids (109P/Swift-Tuttle), Leonids (55P/Tempel-Tuttle) and Draconids (21P/Giacobini-Zinner), each with the orbit solution for its current apparition (CAP). Steps measured against 1-day states: 109P 60 d: 15.6 km; 55P 10 d: 36.1 km (20 d: 519.6 km); 21P 4 d: 26.1 km (10 d: 1015.7 km). Tolerance 100 km. 12P/Pons-Brooks is left out: Horizons gives no radius for it.
  { name: '109P', command: 'DES=109P;CAP;', center: '500@10', step: 60, expect: '109P', point: 'body center' },
  { name: '55P', command: 'DES=55P;CAP;', center: '500@10', step: 10, expect: '55P', point: 'body center' },
  { name: '21P', command: 'DES=21P;CAP;', center: '500@10', step: 4, expect: '21P', point: 'body center' },
];

// Origin tables (issue #82): states of the scene origin (the Sun's center) about another origin.
// They are used only to shift imported trajectory samples into the Sun-centered scene; they add no
// scene body and move nothing in the scene. Nothing is extrapolated outside their coverage.
// The step was chosen by measurement (docs/trajectory-import.md, "Origin"): cubic Hermite between
// 10-day samples stayed within 36.1 m of the 1-day Horizons states over the whole coverage
// (8 d: 15.2 m, 20 d: 479 m), against a tolerance of 100 m.
export const ORIGIN_TABLES = [
  {
    origin: 0, name: 'Sun from SSB', file: 'sun-ssb.json', command: '10', center: '500@0', step: 10, expect: 'Sun', point: 'body center',
    use: 'Shifts trajectory samples given relative to the Solar System barycenter (ORIGIN: 0) to the Sun-centered scene: scene position = sample - (Sun from SSB). Not a scene body.',
  },
];
// Reference instants for the origin-table interpolation check (scripts/verify-trajectory-transform.mjs):
// both ends of the coverage and off-grid instants across it.
const ORIGIN_REFERENCE_JD = [START_JD, START_JD + 3.7, 2453371.25, 2455000.25, 2456574.8, 2457760.8, 2459217.4, 2460000.77, 2461410.9, STOP_JD - 2.6, STOP_JD];

// Moons that are not tabulated: osculating elements relative to the parent's body equator,
// sampled at the epoch and at four further instants to fit a mean-longitude rate.
const MOON_EPOCH_JD = 2461406.5; // 2027-01-01 00:00 TDB
const MOON_FIT = [-182.5, -15, 15, 182.5]; // days from the epoch
export const ELEMENT_MOONS = [
  { name: 'Phobos', command: '401', center: '500@499', expect: 'Phobos' },
  { name: 'Deimos', command: '402', center: '500@499', expect: 'Deimos' },
  { name: 'Io', command: '501', center: '500@599', expect: 'Io' },
  { name: 'Europa', command: '502', center: '500@599', expect: 'Europa' },
  { name: 'Ganymede', command: '503', center: '500@599', expect: 'Ganymede' },
  { name: 'Callisto', command: '504', center: '500@599', expect: 'Callisto' },
  { name: 'Mimas', command: '601', center: '500@699', expect: 'Mimas' },
  { name: 'Enceladus', command: '602', center: '500@699', expect: 'Enceladus' },
  { name: 'Tethys', command: '603', center: '500@699', expect: 'Tethys' },
  // Issue #136.
  { name: 'Dione', command: '604', center: '500@699', expect: 'Dione' },
  { name: 'Rhea', command: '605', center: '500@699', expect: 'Rhea' },
  { name: 'Titan', command: '606', center: '500@699', expect: 'Titan' },
  { name: 'Hyperion', command: '607', center: '500@699', expect: 'Hyperion' },
  { name: 'Iapetus', command: '608', center: '500@699', expect: 'Iapetus' },
  // Issue #137.
  { name: 'Miranda', command: '705', center: '500@799', expect: 'Miranda' },
  { name: 'Ariel', command: '701', center: '500@799', expect: 'Ariel' },
  { name: 'Umbriel', command: '702', center: '500@799', expect: 'Umbriel' },
  { name: 'Titania', command: '703', center: '500@799', expect: 'Titania' },
  { name: 'Oberon', command: '704', center: '500@799', expect: 'Oberon' },
  { name: 'Triton', command: '801', center: '500@899', expect: 'Triton' },
  // Issue #142.
  { name: 'Amalthea', command: '505', center: '500@599', expect: 'Amalthea' },
  { name: 'Phoebe', command: '609', center: '500@699', expect: 'Phoebe' },
  { name: 'Proteus', command: '808', center: '500@899', expect: 'Proteus' },
  { name: 'Nereid', command: '802', center: '500@899', expect: 'Nereid' },
  // Issue #150. Metis, Adrastea, Prometheus and Puck were tried and left out: their two-body orbits
  // stay within 1 % of Horizons for 3 days or less (none for Metis and Adrastea), since the
  // planet's oblateness turns their orbits faster than a fixed ellipse can follow (issue #151).
  { name: 'Thebe', command: '514', center: '500@599', expect: 'Thebe' },
  { name: 'Himalia', command: '506', center: '500@599', expect: 'Himalia' },
  { name: 'Janus', command: '610', center: '500@699', expect: 'Janus' },
  { name: 'Epimetheus', command: '611', center: '500@699', expect: 'Epimetheus' },
  { name: 'Pandora', command: '617', center: '500@699', expect: 'Pandora' },
  // Issue #159. Jupiter's outer moons. The Sun pulls them off a fixed ellipse, so their validation windows are short (about 18 days for Pasiphae, 165 for Carme).
  { name: 'Elara', command: '507', center: '500@599', expect: 'Elara' },
  { name: 'Pasiphae', command: '508', center: '500@599', expect: 'Pasiphae' },
  { name: 'Sinope', command: '509', center: '500@599', expect: 'Sinope' },
  { name: 'Lysithea', command: '510', center: '500@599', expect: 'Lysithea' },
  { name: 'Carme', command: '511', center: '500@599', expect: 'Carme' },
  { name: 'Ananke', command: '512', center: '500@599', expect: 'Ananke' },
  { name: 'Leda', command: '513', center: '500@599', expect: 'Leda' },
  // Issue #160. Saturn's trojan moons (Helene shares Dione's orbit, Telesto and Calypso share Tethys's) and Neptune's inner moons.
  { name: 'Helene', command: '612', center: '500@699', expect: 'Helene' },
  { name: 'Telesto', command: '613', center: '500@699', expect: 'Telesto' },
  { name: 'Calypso', command: '614', center: '500@699', expect: 'Calypso' },
  { name: 'Despina', command: '805', center: '500@899', expect: 'Despina' },
  { name: 'Galatea', command: '806', center: '500@899', expect: 'Galatea' },
  { name: 'Larissa', command: '807', center: '500@899', expect: 'Larissa' },
  // Issue #140. Charon, relative to Pluto's body center, which the scene now uses for Pluto.
  { name: 'Charon', command: '901', center: '500@999', expect: 'Charon' },
];

// Validation instants (TDB, JD): off-grid times inside coverage, and times outside it that
// measure the labelled approximate model.
const VALIDATION_IN = [
  ...Array.from({ length: 40 }, (_, k) => Number((START_JD + 7.3 + (k * (STOP_JD - START_JD - 14.6)) / 39).toFixed(6))),
  2461385.0, // 2026-12-10 12:00 TDB
  2462866.875,
];
const VALIDATION_OUT = [START_JD - 365, START_JD - 30, STOP_JD + 30, STOP_JD + 365, STOP_JD + 3652.5];

// Accuracy reference (scripts/verify-accuracy.mjs, issue #24): Horizons positions of the planets
// and the Moon at UTC instants inside coverage. The instants are given to Horizons as UT calendar
// dates (TIME_TYPE=UT), so the test also exercises the model's own UTC -> TDB conversion, as the
// app does when it places bodies at the simulation time. The list includes both ends of coverage,
// both sides of the 2006-01-01 leap second (data/horizons/time-scale.json) and the retrieval date.
const ACCURACY_UTC = [
  '2000-01-01T00:00:00Z',
  '2002-05-17T06:45:00Z',
  '2005-12-31T23:59:30Z',
  '2006-01-01T00:00:30Z',
  '2010-09-09T13:13:00Z',
  '2015-03-20T09:46:00Z',
  '2019-07-02T19:24:00Z',
  '2023-04-20T04:17:00Z',
  '2026-12-11T00:00:00Z',
  '2028-02-29T12:00:00Z',
  '2030-12-31T23:58:00Z',
];
// One entry per comparison. `body` is the model body; `heliocentric` compares the Moon's
// heliocentric position (Earth + Moon, as used for its sunlight) instead of its stored geocentric
// state. The giant planets are compared twice: with the point the model places (system
// barycenter) and with the planet's body center, which the scene does not resolve.
const ACCURACY = [
  { id: 'Mercury', body: 'Mercury', command: '199', center: '500@10', expect: 'Mercury', point: 'body center' },
  { id: 'Venus', body: 'Venus', command: '299', center: '500@10', expect: 'Venus', point: 'body center' },
  { id: 'Earth', body: 'Earth', command: '399', center: '500@10', expect: 'Earth', point: 'body center' },
  { id: 'Moon', body: 'Moon', command: '301', center: '500@399', expect: 'Moon', point: 'body center' },
  { id: 'Moon (heliocentric)', body: 'Moon', heliocentric: true, command: '301', center: '500@10', expect: 'Moon', point: 'body center' },
  { id: 'Mars', body: 'Mars', command: '499', center: '500@10', expect: 'Mars', point: 'body center' },
  { id: 'Jupiter barycenter', body: 'Jupiter', command: '5', center: '500@10', expect: 'Jupiter', point: 'system barycenter' },
  { id: 'Jupiter center', body: 'Jupiter', command: '599', center: '500@10', expect: 'Jupiter', point: 'body center' },
  { id: 'Saturn barycenter', body: 'Saturn', command: '6', center: '500@10', expect: 'Saturn', point: 'system barycenter' },
  { id: 'Saturn center', body: 'Saturn', command: '699', center: '500@10', expect: 'Saturn', point: 'body center' },
  { id: 'Uranus barycenter', body: 'Uranus', command: '7', center: '500@10', expect: 'Uranus', point: 'system barycenter' },
  { id: 'Uranus center', body: 'Uranus', command: '799', center: '500@10', expect: 'Uranus', point: 'body center' },
  { id: 'Neptune barycenter', body: 'Neptune', command: '8', center: '500@10', expect: 'Neptune', point: 'system barycenter' },
  { id: 'Neptune center', body: 'Neptune', command: '899', center: '500@10', expect: 'Neptune', point: 'body center' },
];
// Center relative to the system barycenter, from the planet's satellite ephemeris alone. It
// separates the physical offset from the difference between that ephemeris and DE441, which
// both enter the "center" comparisons above (reported, not tested).
const ACCURACY_OFFSETS = [
  { body: 'Jupiter', command: '599', center: '500@5', expect: 'Jupiter' },
  { body: 'Saturn', command: '699', center: '500@6', expect: 'Saturn' },
  { body: 'Uranus', command: '799', center: '500@7', expect: 'Uranus' },
  { body: 'Neptune', command: '899', center: '500@8', expect: 'Neptune' },
];

const COMMON_VECTORS = {
  format: 'text', OBJ_DATA: 'NO', MAKE_EPHEM: 'YES', EPHEM_TYPE: 'VECTORS',
  REF_PLANE: 'ECLIPTIC', REF_SYSTEM: 'ICRF', VEC_TABLE: '2', VEC_CORR: 'NONE',
  OUT_UNITS: 'AU-D', CSV_FORMAT: 'YES', TIME_TYPE: 'TDB', VEC_LABELS: 'NO',
};
const COMMON_ELEMENTS = {
  format: 'text', OBJ_DATA: 'NO', MAKE_EPHEM: 'YES', EPHEM_TYPE: 'ELEMENTS',
  REF_SYSTEM: 'ICRF', OUT_UNITS: 'AU-D', CSV_FORMAT: 'YES', TIME_TYPE: 'TDB',
};

function horizonsUrl(params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) q.set(k, k === 'format' ? v : `'${v}'`);
  return `${API}?${q.toString()}`;
}

async function get(url, attempts = 3) {
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'astra-solaris-ephemeris-fetch' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
  throw new Error(`Request failed after ${attempts} attempts: ${url}\n${last}`);
}

// Split a Horizons text response into header, data rows and API version.
function parseHorizons(text, expect) {
  const soe = text.indexOf('$$SOE');
  const eoe = text.indexOf('$$EOE');
  if (soe < 0 || eoe < 0) throw new Error(`No ephemeris in Horizons response:\n${text.slice(0, 2000)}`);
  const apiVersion = (text.match(/API VERSION:\s*(\S+)/) || [])[1] || null;
  const headerStart = text.indexOf('*******');
  const header = text.slice(headerStart, soe).trimEnd();
  // The name ends at two spaces or at its {source: ...} note (one space for some special SPK records).
  const target = (header.match(/Target body name:\s*(.+?)(?:\s{2,}|\s*\{source:)/) || [])[1];
  if (!target || !target.includes(expect)) throw new Error(`Unexpected target "${target}" (expected ${expect})`);
  const line = (label) => {
    const m = header.match(new RegExp(`${label}\\s*:\\s*(.+)`));
    return m ? m[1].trim() : null;
  };
  const rows = text.slice(soe + 5, eoe).trim().split('\n').map((l) => l.split(',').map((s) => s.trim()));
  return {
    apiVersion, header, target,
    center: (header.match(/Center body name:\s*(.+?)\s{2,}/) || [])[1],
    targetSource: (header.match(/Target body name:.*\{source:\s*([^}]+)\}/) || [])[1] || null,
    centerSource: (header.match(/Center body name:.*\{source:\s*([^}]+)\}/) || [])[1] || null,
    frame: line('Reference frame'), outputType: line('Output type'), units: line('Output units'),
    gm: (() => { const m = header.match(/Keplerian GM\s*:\s*([-+0-9.Ee]+)\s*(\S+)/); return m ? { value: Number(m[1]), units: m[2] } : null; })(),
    rows,
  };
}

const sig = (x, n) => Number(Number(x).toPrecision(n));

// ---------------------------------------------------------------------------------------------
// Parent pole orientation (issue #87). Horizons gives the element moons relative to the parent's
// "body equator and node of date": the IAU spin pole in ICRF, with the x axis along the node of
// that equator on the ICRF equator (Horizons manual, "Body equator and node of date"). The pole
// Horizons uses is recovered from the API itself: one moon's state in REF_PLANE=BODY and in
// REF_PLANE=FRAME (ICRF) at the same instant gives the rotation between the two frames, whose z
// axis is the pole. The pole is sampled over the coverage and fitted with a linear RA/Dec model.
export const POLE_PARENTS = [
  { parent: 'Mars', naif: 499, via: '401', center: '500@499', expect: 'Phobos' },
  { parent: 'Jupiter', naif: 599, via: '501', center: '500@599', expect: 'Io' },
  { parent: 'Saturn', naif: 699, via: '601', center: '500@699', expect: 'Mimas' },
  { parent: 'Uranus', naif: 799, via: '701', center: '500@799', expect: 'Ariel' },
  { parent: 'Neptune', naif: 899, via: '801', center: '500@899', expect: 'Triton' },
  { parent: 'Pluto', naif: 999, via: '901', center: '500@999', expect: 'Charon' },
];
const POLE_STEP = '30 d';
export const POLE_EPOCH_JD = 2451545.0; // J2000.0 TDB, origin of the fitted rates
// Moon reference instants (TDB): the elements' epoch, inside the rate-fit window, one year and
// several years away, and the ends of the coverage.
export const MOON_REFERENCE_JD = [2451544.5, 2455197.5, 2458849.5, 2460310.5, 2461041.5, 2461224.0, 2461396.5, 2461406.5, 2461407.25, 2461416.5, 2461589.0, 2461771.5, 2462502.5, 2462867.5];
const MANUAL_URL = 'https://ssd.jpl.nasa.gov/horizons/manual.html';
// Dense moon positions for the validation windows (scripts/verify-moons.mjs): every 33 hours
// (not a multiple of any of these moons' periods) within 400 days of the elements' epoch.
export const MOON_DENSE = { halfSpanDays: 400, step: '33 h' };

function triad(r, v) {
  const n = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };
  const c = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const e1 = n(r), e2 = n(c(r, v)), e3 = c(e2, e1);
  return [e1, e2, e3];
}

/** Columns of the rotation from frame B to frame F, from one state given in both. */
function rotationBetween(stateB, stateF) {
  const B = triad(stateB.slice(0, 3), stateB.slice(3, 6)), F = triad(stateF.slice(0, 3), stateF.slice(3, 6));
  const R = [0, 1, 2].map((i) => [0, 1, 2].map((j) => F[0][i] * B[0][j] + F[1][i] * B[1][j] + F[2][i] * B[2][j]));
  return R; // R[i][j]: row i, column j
}

function linearFit(t, y) {
  const n = t.length, mt = t.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0;
  for (let k = 0; k < n; k++) { sxy += (t[k] - mt) * (y[k] - my); sxx += (t[k] - mt) ** 2; }
  const slope = sxy / sxx, at0 = my - slope * mt;
  return { at0, slope, residual: Math.max(...t.map((x, k) => Math.abs(at0 + slope * x - y[k]))) };
}

async function fetchPole(p, retrieved) {
  const base = { ...COMMON_VECTORS, OUT_UNITS: 'KM-S', COMMAND: p.via, CENTER: p.center, START_TIME: 'JD ' + START_JD, STOP_TIME: 'JD ' + STOP_JD, STEP_SIZE: POLE_STEP };
  const bodyUrl = horizonsUrl({ ...base, REF_PLANE: 'BODY' });
  const frameUrl = horizonsUrl({ ...base, REF_PLANE: 'FRAME' });
  const body = parseHorizons(await get(bodyUrl), p.expect);
  const frame = parseHorizons(await get(frameUrl), p.expect);
  if (body.rows.length !== frame.rows.length) throw new Error(`${p.parent}: ${body.rows.length} body rows, ${frame.rows.length} ICRF rows`);
  if (!/body equator and node of date/.test(body.frame || '')) throw new Error(`${p.parent}: unexpected body frame "${body.frame}"`);
  if (frame.frame !== 'ICRF') throw new Error(`${p.parent}: unexpected frame "${frame.frame}"`);
  const samples = [];
  let maxNodeZ = 0;
  for (let k = 0; k < body.rows.length; k++) {
    const jd = Number(body.rows[k][0]);
    if (Math.abs(jd - Number(frame.rows[k][0])) > 1e-9) throw new Error(`${p.parent}: rows ${k} at different times`);
    const R = rotationBetween(body.rows[k].slice(2, 8).map(Number), frame.rows[k].slice(2, 8).map(Number));
    const z = [R[0][2], R[1][2], R[2][2]];
    // The body x axis must lie in the ICRF equator (the node): check it, do not assume it.
    maxNodeZ = Math.max(maxNodeZ, Math.abs(R[2][0]));
    const ra = ((Math.atan2(z[1], z[0]) * 180 / Math.PI) + 360) % 360;
    const dec = Math.asin(z[2]) * 180 / Math.PI;
    samples.push([jd, sig(ra, 12), sig(dec, 12)]);
  }
  const t = samples.map((s) => s[0] - POLE_EPOCH_JD);
  const ra = linearFit(t, samples.map((s) => s[1])), dec = linearFit(t, samples.map((s) => s[2]));
  return {
    parent: p.parent, naif: p.naif,
    poleFrame: body.header.match(/Center pole\/equ\s*:\s*(\S+)/)[1],
    via: { command: p.via, name: body.target, source: body.targetSource },
    queries: { body: bodyUrl, icrf: frameUrl },
    frames: { body: body.frame, icrf: frame.frame },
    retrieved,
    step: POLE_STEP,
    maxNodeOffIcrfEquator: sig(maxNodeZ, 3),
    fit: {
      epochJdTdb: POLE_EPOCH_JD,
      ra0Deg: sig(ra.at0, 12), raRateDegPerDay: sig(ra.slope, 12), raMaxResidualDeg: sig(ra.residual, 3),
      dec0Deg: sig(dec.at0, 12), decRateDegPerDay: sig(dec.slope, 12), decMaxResidualDeg: sig(dec.residual, 3),
    },
    samples,
  };
}

async function fetchMoonDense() {
  const out = [];
  for (const m of ELEMENT_MOONS) {
    const url = horizonsUrl({ ...COMMON_VECTORS, VEC_TABLE: '1', OUT_UNITS: 'KM-S', COMMAND: m.command, CENTER: m.center,
      START_TIME: 'JD ' + (MOON_EPOCH_JD - MOON_DENSE.halfSpanDays), STOP_TIME: 'JD ' + (MOON_EPOCH_JD + MOON_DENSE.halfSpanDays), STEP_SIZE: MOON_DENSE.step });
    const r = parseHorizons(await get(url), m.expect);
    const rows = r.rows.map((row) => [Number(row[0]), ...row.slice(2, 5).map((x) => sig(x, 11))]);
    out.push({ name: m.name, query: url, target: { command: m.command, name: r.target, source: r.targetSource }, center: { command: m.center, name: r.center, source: r.centerSource }, frame: r.frame, units: r.units, rows });
    console.log(`dense ${m.name}: ${rows.length} positions`);
  }
  return out;
}

async function fetchMoonReferences(retrieved) {
  const refs = [];
  for (const m of ELEMENT_MOONS) {
    const url = horizonsUrl({ ...COMMON_VECTORS, OUT_UNITS: 'KM-S', COMMAND: m.command, CENTER: m.center, TLIST: MOON_REFERENCE_JD.join(' '), TLIST_TYPE: 'JD' });
    const r = parseHorizons(await get(url), m.expect);
    const states = r.rows.map((row) => ({ jdTdb: Number(row[0]), state: row.slice(2, 8).map(Number) }));
    if (states.length !== MOON_REFERENCE_JD.length) throw new Error(`${m.name}: ${states.length} reference states`);
    refs.push({ name: m.name, query: url, target: { command: m.command, name: r.target, source: r.targetSource }, center: { command: m.center, name: r.center, source: r.centerSource }, frame: r.frame, units: r.units, states });
    console.log(`reference ${m.name}: ${states.length} states (${r.targetSource})`);
  }
  return refs;
}


async function fetchTabulated(body, retrieved, { gm = true } = {}) {
  const stopJd = START_JD + Math.ceil((STOP_JD - START_JD) / body.step) * body.step;
  const url = horizonsUrl({ ...COMMON_VECTORS, COMMAND: body.command, CENTER: body.center, START_TIME: `JD ${START_JD}`, STOP_TIME: `JD ${stopJd}`, STEP_SIZE: `${body.step} d` });
  const r = parseHorizons(await get(url), body.expect);
  const jd0 = Number(r.rows[0][0]);
  const states = r.rows.map((row, i) => {
    const jd = Number(row[0]);
    if (Math.abs(jd - (jd0 + i * body.step)) > 1e-6) throw new Error(`${body.name}: irregular sample at row ${i}`);
    const v = row.slice(2, 8).map(Number);
    if (v.length !== 6 || v.some((x) => !Number.isFinite(x))) throw new Error(`${body.name}: bad row ${i}`);
    return [...v.slice(0, 3).map((x) => sig(x, 11)), ...v.slice(3).map((x) => sig(x, 9))];
  });

  const segments = [];
  for (const seg of body.segments || []) segments.push(await fetchSegment(body, seg, jd0));

  const common = {
    source: 'JPL Horizons API',
    apiVersion: r.apiVersion,
    retrieved,
    query: url,
    target: { command: body.command, name: r.target, source: r.targetSource },
    center: { command: body.center, name: r.center, source: r.centerSource },
    frame: r.frame,
    referenceSystem: 'ICRF',
    outputType: r.outputType,
    aberration: 'none (geometric states)',
    timeScale: 'TDB',
    units: { position: 'au', velocity: 'au/d', time: 'Julian Date (TDB)' },
    point: body.point,
    precision: 'positions rounded to 11 and velocities to 9 significant digits',
    start: jd0,
    step: body.step,
    count: states.length,
    stop: jd0 + (states.length - 1) * body.step,
    interpolation: 'cubic Hermite on position and velocity between adjacent samples',
  };
  if (!gm) {
    // Origin tables: no GM and no extrapolation outside the coverage.
    return { name: body.name, kind: 'tabulated-state-vectors', ...common, gm: null, header: r.header, columns: ['X', 'Y', 'Z', 'VX', 'VY', 'VZ'], states };
  }

  // GM used by Horizons for this target/center pair, read from a one-row ELEMENTS query.
  // The same row is kept as a fixture for the state-to-elements conversion.
  const gmUrl = horizonsUrl({ ...COMMON_ELEMENTS, COMMAND: body.command, CENTER: body.center, REF_PLANE: 'ECLIPTIC', TLIST: String(jd0), TLIST_TYPE: 'JD' });
  const g = parseHorizons(await get(gmUrl), body.expect);
  if (!g.gm) throw new Error(`${body.name}: no Keplerian GM in header`);
  const el = g.rows[0];

  return {
    name: body.name,
    kind: 'tabulated-state-vectors',
    source: 'JPL Horizons API',
    apiVersion: r.apiVersion,
    retrieved,
    query: url,
    target: { command: body.command, name: r.target, source: r.targetSource },
    center: { command: body.center, name: r.center, source: r.centerSource },
    frame: r.frame,
    referenceSystem: 'ICRF',
    outputType: r.outputType,
    aberration: 'none (geometric states)',
    timeScale: 'TDB',
    units: { position: 'au', velocity: 'au/d', time: 'Julian Date (TDB)' },
    point: body.point,
    precision: 'positions rounded to 11 and velocities to 9 significant digits',
    start: jd0,
    step: body.step,
    count: states.length,
    stop: jd0 + (states.length - 1) * body.step,
    interpolation: 'cubic Hermite on position and velocity between adjacent samples',
    gm: { ...g.gm, query: gmUrl, note: 'Keplerian GM reported by Horizons for this target and center; used for osculating orbit lines and for the labelled two-body extrapolation outside coverage' },
    elementsCheck: {
      jdTdb: Number(el[0]), EC: Number(el[2]), QR: Number(el[3]), IN: Number(el[4]), OM: Number(el[5]), W: Number(el[6]),
      MA: Number(el[9]), TA: Number(el[10]), A: Number(el[11]), units: g.units,
    },
    header: r.header,
    columns: ['X', 'Y', 'Z', 'VX', 'VY', 'VZ'],
    states,
    ...(segments.length ? { segments } : {}),
  };
}

// Issue #133. A segment with a finer step inside a table, for a stretch where the table's step is
// too coarse (Apophis at its 2029 Earth flyby). Its ends lie on the table's grid, so the table's
// own samples there are the segment's first and last; between them the segment's samples are used.
async function fetchSegment(body, seg, jd0) {
  for (const end of [seg.start, seg.stop]) {
    const k = (end - jd0) / body.step;
    if (Math.abs(k - Math.round(k)) > 1e-9) throw new Error(`${body.name}: segment end JD ${end} is not on the ${body.step}-day grid`);
  }
  const url = horizonsUrl({ ...COMMON_VECTORS, COMMAND: body.command, CENTER: body.center, START_TIME: `JD ${seg.start}`, STOP_TIME: `JD ${seg.stop}`, STEP_SIZE: seg.stepSize });
  const r = parseHorizons(await get(url), body.expect);
  const states = r.rows.map((row, i) => {
    const jd = Number(row[0]);
    if (Math.abs(jd - (seg.start + i * seg.step)) > 1e-6) throw new Error(`${body.name}: irregular segment sample at row ${i}`);
    const v = row.slice(2, 8).map(Number);
    if (v.length !== 6 || v.some((x) => !Number.isFinite(x))) throw new Error(`${body.name}: bad segment row ${i}`);
    return [...v.slice(0, 3).map((x) => sig(x, 11)), ...v.slice(3).map((x) => sig(x, 9))];
  });
  const expected = Math.round((seg.stop - seg.start) / seg.step) + 1;
  if (states.length !== expected) throw new Error(`${body.name}: segment has ${states.length} samples, expected ${expected}`);
  return { start: seg.start, stop: seg.stop, step: seg.step, stepSize: seg.stepSize, count: states.length, query: url, target: { name: r.target, source: r.targetSource }, states };
}

const wrap = (deg) => ((deg % 360) + 360) % 360;

async function fetchMoonElements(moon) {
  const tlist = [MOON_EPOCH_JD, ...MOON_FIT.map((d) => MOON_EPOCH_JD + d)].sort((a, b) => a - b);
  const url = horizonsUrl({ ...COMMON_ELEMENTS, COMMAND: moon.command, CENTER: moon.center, REF_PLANE: 'BODY', TLIST: tlist.join(' '), TLIST_TYPE: 'JD' });
  const r = parseHorizons(await get(url), moon.expect);
  const rows = r.rows.map((row) => ({
    jd: Number(row[0]), EC: Number(row[2]), IN: Number(row[4]), OM: Number(row[5]), W: Number(row[6]),
    N: Number(row[8]), MA: Number(row[9]), A: Number(row[11]),
  }));
  const at = (jd) => rows.find((x) => Math.abs(x.jd - jd) < 1e-6);
  const e0 = at(MOON_EPOCH_JD);
  const lambda = (x) => x.OM + x.W + x.MA;
  // Fit the mean-longitude rate: the short baseline resolves whole revolutions using the
  // osculating mean motion, the long baseline then refines the rate.
  const rate = (a, b, nGuess) => {
    const dt = b.jd - a.jd;
    const raw = lambda(b) - lambda(a);
    const k = Math.round((nGuess * dt - raw) / 360);
    return (raw + 360 * k) / dt;
  };
  const nShort = rate(at(MOON_EPOCH_JD + MOON_FIT[1]), at(MOON_EPOCH_JD + MOON_FIT[2]), e0.N);
  const nLong = rate(at(MOON_EPOCH_JD + MOON_FIT[0]), at(MOON_EPOCH_JD + MOON_FIT[3]), nShort);
  return {
    name: moon.name,
    query: url,
    target: { command: moon.command, name: r.target, source: r.targetSource },
    center: { command: moon.center, name: r.center, source: r.centerSource },
    frame: r.frame,
    outputType: r.outputType,
    units: r.units,
    gm: r.gm,
    epochJdTdb: MOON_EPOCH_JD,
    elements: { EC: e0.EC, IN: e0.IN, OM: e0.OM, W: e0.W, MA: e0.MA, A: e0.A, N_osculating: e0.N },
    meanLongitudeRate: { value: nLong, units: 'deg/d', method: `fitted to Horizons mean longitude (OM+W+MA) between epoch${MOON_FIT[0]} d and epoch+${MOON_FIT[3]} d` },
    samples: rows,
    header: r.header,
  };
}

async function fetchTimeScale(retrieved) {
  const text = await get(LSK_URL);
  const data = text.slice(text.indexOf('\\begindata'));
  const num = (key) => {
    const m = data.match(new RegExp(`${key.replace('/', '\\/')}\\s*=\\s*\\(?\\s*([-+0-9.D]+)(?:\\s+([-+0-9.D]+))?`));
    if (!m) throw new Error(`LSK: ${key} not found`);
    return m.slice(1).filter(Boolean).map((s) => Number(s.replace('D', 'E')));
  };
  const months = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
  const block = data.match(/DELTET\/DELTA_AT\s*=\s*\(([\s\S]*?)\)/)[1];
  const leapSeconds = [...block.matchAll(/(\d+),\s*@(\d{4})-([A-Z]{3})-(\d+)/g)].map((m) => ({
    utc: `${m[2]}-${String(months[m[3]]).padStart(2, '0')}-${String(m[4]).padStart(2, '0')}T00:00:00Z`,
    taiMinusUtc: Number(m[1]),
  }));
  const [M0, M1] = num('DELTET/M');
  return {
    source: 'NAIF generic leapseconds kernel',
    url: LSK_URL,
    retrieved,
    ttMinusTai: num('DELTET/DELTA_T_A')[0],
    tdbMinusTt: { K: num('DELTET/K')[0], EB: num('DELTET/EB')[0], M0, M1, formula: 'TDB - TT = K sin(E), E = M + EB sin(M), M = M0 + M1 t, t = seconds past J2000 TDB (SPICE DELTET)' },
    leapSeconds,
    note: 'UTC instants are converted to TDB as UTC + (TAI-UTC) + (TT-TAI) + (TDB-TT). Leap seconds after the kernel was published are not known; future dates assume the last TAI-UTC value.',
  };
}

async function writeJson(file, obj, rowsKey) {
  let text;
  if (rowsKey && Array.isArray(obj[rowsKey])) {
    const rows = obj[rowsKey];
    const head = JSON.stringify({ ...obj, [rowsKey]: '__ROWS__' }, null, 2);
    text = head.replace('"__ROWS__"', `[\n${rows.map((r) => '    ' + JSON.stringify(r)).join(',\n')}\n  ]`);
  } else {
    text = JSON.stringify(obj, null, 2);
  }
  await writeFile(file, text + '\n');
}

const jdToIso = (jd) => new Date((jd - 2440587.5) * 86400000).toISOString().replace('.000Z', '').replace('T00:00:00', '');

function provenanceMarkdown(manifest, bodies, moons, ts, origins = [], extras = {}) {
  const lines = [];
  lines.push('# Ephemeris data provenance', '');
  lines.push('This file is generated by `node scripts/fetch-horizons.mjs` from the responses it received. Do not edit by hand; rerun the script to refresh the data.', '');
  lines.push(`- Retrieved: ${manifest.retrieved}`);
  lines.push(`- Source: [JPL Horizons API](https://ssd-api.jpl.nasa.gov/doc/horizons.html), API version ${bodies[0].apiVersion}; manual: <https://ssd.jpl.nasa.gov/horizons/manual.html>`);
  lines.push(`- Declared coverage: JD ${manifest.coverage.startJdTdb} to ${manifest.coverage.stopJdTdb} TDB (${manifest.coverage.start} to ${manifest.coverage.stop} TDB). Tables with longer steps end on the first sample after the stop date; the model treats only the declared range as covered.`);
  lines.push('- Output: geometric Cartesian states (no light-time or aberration), position in au and velocity in au/d, sampled at a fixed step in TDB.');
  lines.push(`- Frame: ${bodies[0].frame} with REF_SYSTEM=ICRF, as reported by Horizons. The Horizons footer defines it as the ecliptic at J2000.0 with the IAU76 obliquity relative to the ICRF X-Y plane and the X axis along ICRF X.`);
  lines.push('- Origin: Sun body center (500@10) for the planets, dwarf planets and asteroids; Earth body center (500@399) for the Moon. The target point is the body center, except for the system barycenters and small-body orbit solutions listed below.');
  lines.push(`- Interpolation: ${bodies[0].interpolation}. Interpolation errors measured against off-grid Horizons states are listed by \`pnpm test\` (scripts/verify-ephemeris.mjs).`);
  lines.push('');
  lines.push('## Tabulated bodies', '');
  lines.push('| Body | Horizons target | Point used | Center | Ephemeris source | Step (d) | Samples | Keplerian GM (au³/d²) | Retrieved | File |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const b of bodies) {
    lines.push(`| ${b.name} | ${b.target.name} (\`${b.target.command}\`) | ${b.point} | ${b.center.name} (\`${b.center.command}\`) | ${b.target.source || 'see header in file'} | ${b.step}${segmentNote(b)} | ${b.count} | ${b.gm.value} | ${b.retrieved} | [${b.name.toLowerCase()}.json](${b.name.toLowerCase()}.json) |`);
  }
  lines.push('', 'Jupiter, Saturn, Uranus and Neptune are placed at their system barycenters, not their body centers. Their centers move around the barycenter with their moons\' periods of a few days, which these steps cannot resolve. `pnpm test` reports the measured center-to-barycenter offset; the interface lists it as an approximation. Pluto is placed at its own center (999), sampled daily, because the Pluto-Charon barycenter lies outside Pluto (issue #140); its group and its orbit line around the Sun sit at that barycenter (PlutoBarycenter, 9), and Pluto is offset from it by the difference of the two tables (issue #166). Eris, Makemake, Haumea, Didymos and the trans-Neptunian objects (Varuna, Quaoar, Orcus, Sedna, Gonggong, Arrokoth) are placed with the orbit solution of their Horizons small-body record; for Eris, Horizons states that this is the barycenter of Eris and Dysnomia.');
  lines.push('', 'Each JSON file stores its exact query URL (`query`), the GM query (`gm.query`) and the verbatim Horizons header (`header`).', '');
  lines.push('## Outside coverage', '');
  lines.push('Before the first or after the last sample, the model propagates the nearest boundary state as a two-body Kepler orbit with the Horizons GM listed above. The interface labels these positions as approximate. This is a display fallback, not a validated ephemeris; `pnpm test` reports its deviation from Horizons at several dates outside coverage.', '');
  if (origins.length) {
    lines.push('## Origin tables (trajectory import only)', '');
    lines.push('These tables are not scene bodies and do not change any position in the scene. They are used only to place imported trajectory samples given relative to another origin (docs/trajectory-import.md, "Origin"). They have the same frame, units, time scale and interpolation as the tables above, and nothing is extrapolated outside their coverage: samples outside it are refused.', '');
    lines.push('| Table | Horizons target | Center | Ephemeris source | Step (d) | Samples | Coverage (TDB) | Retrieved | Use | File |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const o of origins) {
      lines.push(`| ${o.name} | ${o.target.name} (\`${o.target.command}\`) | ${o.center.name} (\`${o.center.command}\`) | ${o.target.source || 'see header in file'} | ${o.step} | ${o.count} | JD ${o.start} to ${o.stop} | ${o.retrieved} | ${o.use} | [${o.file}](${o.file}) |`);
    }
    lines.push('', 'Each origin file stores its exact query URL (`query`) and the verbatim Horizons header (`header`). The step was chosen by comparing the off-grid cubic Hermite interpolation of coarser tables with the 1-day Horizons table over the whole coverage; the measurements are in docs/trajectory-import.md.', '');
  }
  // Issue #87: the moon section, with the parent poles and validation windows when present.
  lines.push(...moonProvenanceLines({ moons, poles: extras.poles, validation: extras.validation, epochJd: MOON_EPOCH_JD, fitHalfSpanDays: -MOON_FIT[0] }));
  lines.push('## Time scale', '');
  lines.push(`The simulation clock is kept in UTC (JavaScript time). The model converts it to TDB with the NAIF leapseconds kernel <${ts.url}>: TT − TAI = ${ts.ttMinusTai} s, TAI − UTC from the kernel's table (last entry ${ts.leapSeconds.at(-1).taiMinusUtc} s from ${ts.leapSeconds.at(-1).utc}), and TDB − TT from the kernel's periodic term (K = ${ts.tdbMinusTt.K} s). Values are stored in [time-scale.json](time-scale.json).`, '');
  lines.push('## Model frame', '');
  lines.push('Scene coordinates are a fixed rotation of the ecliptic J2000 frame: scene X = −X, scene Y = Z (ecliptic north), scene Z = Y. One astronomical unit equals the model constant `UA` in scene units. Positions are computed in au and scaled only when applied to the scene.', '');
  return lines.join('\n');
}

async function fetchOrigins(retrieved) {
  const origins = [];
  for (const t of ORIGIN_TABLES) {
    const data = await fetchTabulated(t, retrieved, { gm: false });
    data.name = t.name;
    data.origin = t.origin;
    data.use = t.use;
    await writeJson(join(OUT, t.file), data, 'states');
    console.log(`${t.name}: ${data.count} samples, step ${t.step} d, ${data.target.source || data.target.name} from ${data.center.name}`);
    origins.push({ ...data, file: t.file });
  }
  return origins;
}

const originManifestEntry = (o) => ({ origin: o.origin, name: o.name, file: o.file, center: o.center.command, step: o.step, use: o.use });

// Validation states for one tabulated body (scripts/verify-ephemeris.mjs): Horizons geometric states
// at the off-grid instants inside coverage and at the instants outside it.
async function validationStates(b) {
  const all = [...VALIDATION_IN, ...(b.validation || []), ...VALIDATION_OUT];
  const url = horizonsUrl({ ...COMMON_VECTORS, COMMAND: b.command, CENTER: b.center, TLIST: all.join(' '), TLIST_TYPE: 'JD' });
  const r = parseHorizons(await get(url), b.expect);
  const states = r.rows.map((row) => ({ jdTdb: Number(row[0]), state: row.slice(2, 8).map(Number) }));
  if (states.length !== all.length) throw new Error(`${b.name}: ${states.length} validation states`);
  return {
    query: url,
    point: b.point,
    inside: states.filter((s) => VALIDATION_IN.concat(b.validation || []).some((t) => Math.abs(t - s.jdTdb) < 1e-6)),
    outside: states.filter((s) => VALIDATION_OUT.some((t) => Math.abs(t - s.jdTdb) < 1e-6)),
  };
}

// Finer segments of a table (issue #133), for the step column of PROVENANCE.md.
const segmentNote = (b) => (b.segments || []).map((g) => `; ${g.stepSize} from JD ${g.start} to ${g.stop} (${g.count} samples)`).join('');

// PROVENANCE.md from the files on disk (partial modes, which refetch only some files).
async function rewriteProvenance(manifest) {
  const bodies = [];
  for (const t of manifest.tabulated) bodies.push(JSON.parse(await readFile(join(OUT, t.file), 'utf8')));
  const moons = JSON.parse(await readFile(join(OUT, manifest.moons), 'utf8')).moons;
  const ts = JSON.parse(await readFile(join(OUT, manifest.timeScaleFile), 'utf8'));
  const origins = [];
  for (const o of manifest.origins || []) origins.push({ ...JSON.parse(await readFile(join(OUT, o.file), 'utf8')), file: o.file });
  const readOptional = async (f) => { try { return JSON.parse(await readFile(join(OUT, f), 'utf8')); } catch { return null; } };
  const extras = { poles: await readOptional('poles.json'), validation: await readOptional('moon-validation.json') };
  await writeFile(join(OUT, 'PROVENANCE.md'), provenanceMarkdown(manifest, bodies, moons, ts, origins, extras));
}

async function main() {
  const validation = process.argv.includes('--validation');
  await mkdir(OUT, { recursive: true });
  const retrieved = new Date().toISOString();

  if (process.argv.includes('--barycenter')) {
    // Origin tables only; the body tables, moons and time scale are read back from disk unchanged.
    const origins = await fetchOrigins(retrieved);
    const refs = [];
    for (const t of ORIGIN_TABLES) {
      const url = horizonsUrl({ ...COMMON_VECTORS, COMMAND: t.command, CENTER: t.center, TLIST: ORIGIN_REFERENCE_JD.join(' '), TLIST_TYPE: 'JD' });
      const r = parseHorizons(await get(url), t.expect);
      const states = r.rows.map((row) => ({ jdTdb: Number(row[0]), state: row.slice(2, 8).map(Number) }));
      if (states.length !== ORIGIN_REFERENCE_JD.length) throw new Error(`${t.name}: ${states.length} reference states`);
      refs.push({ origin: t.origin, name: t.name, query: url, target: { command: t.command, name: r.target, source: r.targetSource }, center: { command: t.center, name: r.center, source: r.centerSource }, frame: r.frame, units: r.units, states });
      console.log(`reference ${t.name}: ${states.length} states`);
    }
    await mkdir(join(ROOT, 'test', 'fixtures'), { recursive: true });
    await writeJson(join(ROOT, 'test', 'fixtures', 'horizons-origin-reference.json'), {
      retrieved,
      generator: 'node scripts/fetch-horizons.mjs --barycenter',
      source: 'JPL Horizons API',
      note: 'Geometric states (VEC_TABLE=2, VEC_CORR=NONE) at both ends of the coverage and at off-grid TDB instants, in the frame and units of data/horizons/ (ecliptic of J2000.0, au, au/d). Used by scripts/verify-trajectory-transform.mjs to check the origin tables and their interpolation.',
      references: refs,
    });
    const manifest = JSON.parse(await readFile(join(OUT, 'manifest.json'), 'utf8'));
    manifest.origins = origins.map(originManifestEntry);
    await writeJson(join(OUT, 'manifest.json'), manifest);
    const bodies = [];
    for (const t of manifest.tabulated) bodies.push(JSON.parse(await readFile(join(OUT, t.file), 'utf8')));
    const moons = JSON.parse(await readFile(join(OUT, manifest.moons), 'utf8')).moons;
    const ts = JSON.parse(await readFile(join(OUT, manifest.timeScaleFile), 'utf8'));
    const readOptional = async (f) => { try { return JSON.parse(await readFile(join(OUT, f), 'utf8')); } catch { return null; } };
  const extras = { poles: await readOptional('poles.json'), validation: await readOptional('moon-validation.json') };
  await writeFile(join(OUT, 'PROVENANCE.md'), provenanceMarkdown(manifest, bodies, moons, ts, origins, extras));
    console.log('done');
    return;
  }

  if (process.argv.includes('--poles')) {
    // Parent poles and moon reference vectors only; every other file is read back unchanged.
    const parents = [];
    for (const p of POLE_PARENTS) {
      const d = await fetchPole(p, retrieved);
      console.log(`${p.parent}: ${d.samples.length} pole samples via ${d.via.name}; RA ${d.fit.ra0Deg} + ${d.fit.raRateDegPerDay}/d (max residual ${d.fit.raMaxResidualDeg} deg), Dec ${d.fit.dec0Deg} + ${d.fit.decRateDegPerDay}/d (max residual ${d.fit.decMaxResidualDeg} deg); node off ICRF equator ${d.maxNodeOffIcrfEquator}`);
      parents.push(d);
    }
    const manual = await get(MANUAL_URL);
    const text = manual.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ');
    const quote = (from, len) => { const i = text.indexOf(from); if (i < 0) throw new Error(`Manual text not found: ${from}`); return text.slice(i, i + len).trim(); };
    const obl = text.match(/rotating around the ICRF x-axis by a standard fixed obliquity angle \(epsilon\) of ([0-9.]+) arcseconds/);
    if (!obl) throw new Error('Obliquity statement not found in the Horizons manual');
    await writeJson(join(OUT, 'poles.json'), {
      kind: 'parent pole orientation for the element moons (issue #87)',
      generator: 'node scripts/fetch-horizons.mjs --poles',
      source: 'JPL Horizons API',
      retrieved,
      method: 'At each sample, one moon state in REF_PLANE=BODY and in REF_PLANE=FRAME (ICRF) at the same TDB instant gives the rotation between the frames (orthonormal triads of position, angular momentum and their cross product). Its z axis is the pole Horizons uses (RA, Dec in ICRF); its x axis is checked to lie in the ICRF equator (maxNodeOffIcrfEquator). RA and Dec are fitted with a straight line in days from J2000.0 TDB.',
      frameDefinition: { url: MANUAL_URL, retrieved, text: quote('Body equator and node of date Rotational models', 560) },
      ecliptic: { url: MANUAL_URL, retrieved, obliquityArcsec: Number(obl[1]), text: quote('Ecliptic of Standard Epoch (J2000 or B1950) This fixed reference frame', 330) },
      parents,
    });
    const refs = await fetchMoonReferences(retrieved);
    await mkdir(join(ROOT, 'test', 'fixtures'), { recursive: true });
    await writeJson(join(ROOT, 'test', 'fixtures', 'horizons-moon-reference.json'), {
      retrieved,
      generator: 'node scripts/fetch-horizons.mjs --poles',
      source: 'JPL Horizons API',
      note: 'Geometric states (VEC_TABLE=2, VEC_CORR=NONE) of each element moon relative to its parent body center, ecliptic of J2000.0 (REF_PLANE=ECLIPTIC, REF_SYSTEM=ICRF), km and km/s, at TDB instants from 2000 to 2031 including the elements epoch. Used by scripts/verify-moons.mjs.',
      references: refs,
    });
    const dense = await fetchMoonDense();
    const denseFile = join(ROOT, 'test', 'fixtures', 'horizons-moon-dense.json');
    const head = JSON.stringify({ retrieved, generator: 'node scripts/fetch-horizons.mjs --poles', source: 'JPL Horizons API',
      note: `Geometric positions (VEC_TABLE=1, VEC_CORR=NONE) of each element moon relative to its parent body center, ecliptic of J2000.0, km, every ${MOON_DENSE.step} within ${MOON_DENSE.halfSpanDays} days of the elements epoch (JD ${MOON_EPOCH_JD} TDB). Rows: [JD TDB, X, Y, Z]. Used by scripts/verify-moons.mjs for the validation windows.`,
      moons: '__MOONS__' }, null, 2);
    const body = dense.map((d) => {
      const { rows, ...meta } = d;
      return '    ' + JSON.stringify(meta).replace(/}$/, ', "rows": [\n') + rows.map((r) => '      ' + JSON.stringify(r)).join(',\n') + '\n    ]}';
    }).join(',\n');
    await writeFile(denseFile, head.replace('"__MOONS__"', '[\n' + body + '\n  ]') + '\n');
    const manifest = JSON.parse(await readFile(join(OUT, 'manifest.json'), 'utf8'));
    manifest.poles = 'poles.json';
    manifest.moonValidation = 'moon-validation.json';
    await writeJson(join(OUT, 'manifest.json'), manifest);
    console.log('done');
    return;
  }

  const namedMoons = (process.argv.find((a) => a.startsWith('--moons=')) || '').slice('--moons='.length);
  if (namedMoons) {
    // Elements of the named element moons only (issue #136), merged into moons.json in
    // ELEMENT_MOONS order; the other moons keep their entries unchanged.
    const list = namedMoons.split(',').map((n) => ELEMENT_MOONS.find((m) => m.name === n.trim()));
    if (list.some((m) => !m)) throw new Error(`--moons: names must be in ELEMENT_MOONS (${ELEMENT_MOONS.map((m) => m.name).join(', ')})`);
    const manifest = JSON.parse(await readFile(join(OUT, 'manifest.json'), 'utf8'));
    const file = join(OUT, manifest.moons);
    const doc = JSON.parse(await readFile(file, 'utf8'));
    const kept = new Map(doc.moons.map((m) => [m.name, m]));
    for (const m of list) {
      kept.set(m.name, { ...await fetchMoonElements(m), retrieved });
      console.log(`${m.name}: elements at JD ${MOON_EPOCH_JD}`);
    }
    doc.moons = ELEMENT_MOONS.filter((m) => kept.has(m.name)).map((m) => kept.get(m.name));
    await writeJson(file, doc);
    await rewriteProvenance(manifest);
    console.log('done; now run --poles and node scripts/verify-moons.mjs --write');
    return;
  }

  const named = (process.argv.find((a) => a.startsWith('--bodies=')) || '').slice('--bodies='.length);
  if (named) {
    // Named tabulated bodies only (issue #128); everything else is read back from disk unchanged.
    const list = named.split(',').map((n) => TABULATED.find((b) => b.name === n.trim()));
    if (list.some((b) => !b)) throw new Error(`--bodies: names must be in TABULATED (${TABULATED.map((b) => b.name).join(', ')})`);
    const manifest = JSON.parse(await readFile(join(OUT, 'manifest.json'), 'utf8'));
    const refFile = join(ROOT, 'test', 'fixtures', 'horizons-reference-states.json');
    const ref = JSON.parse(await readFile(refFile, 'utf8'));
    for (const b of list) {
      const data = await fetchTabulated(b, retrieved);
      if (data.start > START_JD || data.stop < STOP_JD) throw new Error(`${b.name} does not span the declared coverage`);
      await writeJson(join(OUT, `${b.name.toLowerCase()}.json`), data, 'states');
      console.log(`${b.name}: ${data.count} samples, step ${b.step} d, ${data.target.source || data.target.name}`);
      ref.bodies[b.name] = { ...await validationStates(b), retrieved };
      console.log(`validation ${b.name}: ${ref.bodies[b.name].inside.length + ref.bodies[b.name].outside.length} states`);
    }
    // Manifest entries in TABULATED order; other entries are kept as they are.
    const entry = (b) => ({ name: b.name, file: `${b.name.toLowerCase()}.json`, center: b.center, step: b.step });
    const kept = new Map(manifest.tabulated.map((t) => [t.name, t]));
    for (const b of list) kept.set(b.name, entry(b));
    manifest.tabulated = TABULATED.filter((b) => kept.has(b.name)).map((b) => kept.get(b.name));
    await writeJson(join(OUT, 'manifest.json'), manifest);
    await writeJson(refFile, ref);
    const bodies = [];
    for (const t of manifest.tabulated) bodies.push(JSON.parse(await readFile(join(OUT, t.file), 'utf8')));
    const moons = JSON.parse(await readFile(join(OUT, manifest.moons), 'utf8')).moons;
    const ts = JSON.parse(await readFile(join(OUT, manifest.timeScaleFile), 'utf8'));
    const origins = [];
    for (const o of manifest.origins || []) origins.push({ ...JSON.parse(await readFile(join(OUT, o.file), 'utf8')), file: o.file });
    const readOptional = async (f) => { try { return JSON.parse(await readFile(join(OUT, f), 'utf8')); } catch { return null; } };
    const extras = { poles: await readOptional('poles.json'), validation: await readOptional('moon-validation.json') };
    await writeFile(join(OUT, 'PROVENANCE.md'), provenanceMarkdown(manifest, bodies, moons, ts, origins, extras));
    console.log('done');
    return;
  }

  if (validation) {
    const ref = { retrieved, note: 'Horizons geometric states at off-grid instants inside coverage (inside) and outside coverage (outside). Same frame, origin and units as the tabulated files.', bodies: {} };
    for (const b of TABULATED) {
      const all = [...VALIDATION_IN, ...(b.validation || []), ...VALIDATION_OUT];
      const url = horizonsUrl({ ...COMMON_VECTORS, COMMAND: b.command, CENTER: b.center, TLIST: all.join(' '), TLIST_TYPE: 'JD' });
      const r = parseHorizons(await get(url), b.expect);
      const states = r.rows.map((row) => ({ jdTdb: Number(row[0]), state: row.slice(2, 8).map(Number) }));
      ref.bodies[b.name] = {
        query: url,
        point: b.point,
        inside: states.filter((s) => VALIDATION_IN.concat(b.validation || []).some((t) => Math.abs(t - s.jdTdb) < 1e-6)),
        outside: states.filter((s) => VALIDATION_OUT.some((t) => Math.abs(t - s.jdTdb) < 1e-6)),
      };
      if (b.bodyCenter) {
        const cUrl = horizonsUrl({ ...COMMON_VECTORS, COMMAND: b.bodyCenter, CENTER: b.center, TLIST: VALIDATION_IN.join(' '), TLIST_TYPE: 'JD' });
        const c = parseHorizons(await get(cUrl), b.expect);
        ref.bodies[b.name].bodyCenter = { command: b.bodyCenter, name: c.target, query: cUrl, states: c.rows.map((row) => ({ jdTdb: Number(row[0]), state: row.slice(2, 8).map(Number) })) };
      }
      console.log(`validation ${b.name}: ${states.length} states`);
    }
    // Reference TDB - UT from Horizons (observer quantity 30) for checking the UTC -> TDB conversion.
    const utJds = [2451970.5, 2455000.25, 2457754.5, 2461384.5, 2462682.5];
    const tsUrl = horizonsUrl({ format: 'text', COMMAND: '10', OBJ_DATA: 'NO', MAKE_EPHEM: 'YES', EPHEM_TYPE: 'OBSERVER', CENTER: '500@399', TLIST: utJds.join(' '), TLIST_TYPE: 'JD', TIME_TYPE: 'UT', QUANTITIES: '30', CSV_FORMAT: 'YES' });
    const tsText = await get(tsUrl);
    const tsRows = tsText.slice(tsText.indexOf('$$SOE') + 5, tsText.indexOf('$$EOE')).trim().split('\n').map((l) => l.split(',').map((x) => x.trim()));
    const mon = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
    ref.tdbMinusUt = {
      query: tsUrl,
      note: 'Horizons observer quantity 30 (TDB-UT, seconds) at UT instants; UT is UTC for these dates',
      samples: tsRows.map((r) => {
        const m = r[0].match(/(\d{4})-(\w{3})-(\d{2}) (\d{2}:\d{2}:\d{2}\.\d+)/);
        return { utc: `${m[1]}-${mon[m[2]]}-${m[3]}T${m[4]}Z`, tdbMinusUtSeconds: Number(r[r.length - 2] || r[r.length - 1]) };
      }),
    };
    await mkdir(join(ROOT, 'test', 'fixtures'), { recursive: true });
    await writeJson(join(ROOT, 'test', 'fixtures', 'horizons-reference-states.json'), ref);
    return;
  }

  if (process.argv.includes('--accuracy')) {
    const MON = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
    // horizonsUrl() quotes each value, so joining with "' '" yields TLIST='date 1' 'date 2' ...
    const tlist = ACCURACY_UTC.map((u) => u.replace('T', ' ').replace('Z', '')).join("' '");
    const query = async (c) => {
      const url = horizonsUrl({ ...COMMON_VECTORS, VEC_TABLE: '1', TIME_TYPE: 'UT', COMMAND: c.command, CENTER: c.center, TLIST: tlist });
      const r = parseHorizons(await get(url), c.expect);
      const samples = r.rows.map((row) => {
        const m = row[1].match(/(\d{4})-(\w{3})-(\d{2}) (\d{2}:\d{2}:\d{2})\.(\d+)/);
        if (!m || Number(m[5]) !== 0) throw new Error(`${c.command}: unexpected time tag ${row[1]}`);
        const position = row.slice(2, 5).map(Number);
        if (position.length !== 3 || position.some((x) => !Number.isFinite(x))) throw new Error(`${c.command}: bad row ${row}`);
        return { utc: `${m[1]}-${MON[m[2]]}-${m[3]}T${m[4]}Z`, jdUt: Number(row[0]), position };
      });
      const got = samples.map((x) => x.utc).sort().join();
      if (got !== [...ACCURACY_UTC].sort().join()) throw new Error(`${c.command}: Horizons returned instants ${got}`);
      return { url, r, samples };
    };
    const refs = [];
    let apiVersion = null;
    for (const c of ACCURACY) {
      const { url, r, samples } = await query(c);
      apiVersion = apiVersion || r.apiVersion;
      refs.push({
        id: c.id, body: c.body, heliocentric: Boolean(c.heliocentric), point: c.point, query: url,
        target: { command: c.command, name: r.target, source: r.targetSource },
        center: { command: c.center, name: r.center, source: r.centerSource },
        frame: r.frame, outputType: r.outputType, units: r.units, samples,
      });
      console.log(`accuracy ${c.id}: ${samples.length} positions (${r.target}, ${r.targetSource})`);
    }
    const offsets = [];
    for (const c of ACCURACY_OFFSETS) {
      const { url, r, samples } = await query(c);
      offsets.push({ body: c.body, query: url, target: { command: c.command, name: r.target, source: r.targetSource }, center: { command: c.center, name: r.center, source: r.centerSource }, samples });
      console.log(`offset ${c.body}: ${r.target} from ${r.center}`);
    }
    // TDB - UT at the same instants (observer quantity 30), to check the model's UTC -> TDB step.
    const tdbUrl = horizonsUrl({ format: 'text', COMMAND: '10', OBJ_DATA: 'NO', MAKE_EPHEM: 'YES', EPHEM_TYPE: 'OBSERVER', CENTER: '500@399', TIME_TYPE: 'UT', QUANTITIES: '30', CSV_FORMAT: 'YES', TLIST: tlist });
    const tdbText = await get(tdbUrl);
    const tdbRows = tdbText.slice(tdbText.indexOf('$$SOE') + 5, tdbText.indexOf('$$EOE')).trim().split('\n').map((l) => l.split(',').map((x) => x.trim()));
    const tdbMinusUt = {
      query: tdbUrl,
      note: 'Horizons observer quantity 30 (TDB-UT, seconds) at the same UT instants; UT is UTC for these dates',
      samples: tdbRows.map((row) => {
        const m = row[0].match(/(\d{4})-(\w{3})-(\d{2}) (\d{2}:\d{2}:\d{2})\.(\d+)/);
        const value = Number(row.filter(Boolean).at(-1));
        if (!m || !Number.isFinite(value)) throw new Error(`TDB-UT: bad row ${row}`);
        return { utc: `${m[1]}-${MON[m[2]]}-${m[3]}T${m[4]}Z`, tdbMinusUtSeconds: value };
      }),
    };
    if (tdbMinusUt.samples.length !== ACCURACY_UTC.length) throw new Error('TDB-UT: wrong number of rows');
    await mkdir(join(ROOT, 'test', 'fixtures'), { recursive: true });
    await writeJson(join(ROOT, 'test', 'fixtures', 'horizons-accuracy-reference.json'), {
      retrieved,
      generator: 'node scripts/fetch-horizons.mjs --accuracy',
      source: 'JPL Horizons API',
      apiVersion,
      note: 'Geometric positions (VEC_TABLE=1, VEC_CORR=NONE) at UTC instants given as UT calendar dates (TIME_TYPE=UT); ecliptic of J2000.0 (REF_PLANE=ECLIPTIC, REF_SYSTEM=ICRF); au. Each reference stores its exact query URL. Used by scripts/verify-accuracy.mjs.',
      instantsUtc: ACCURACY_UTC,
      timeScale: 'UTC (Horizons UT for these dates); Horizons converts to TDB internally, the model with data/horizons/time-scale.json',
      units: { position: 'au' },
      tdbMinusUt,
      references: refs,
      centerFromBarycenter: offsets,
    });
    return;
  }

  const bodies = [];
  for (const b of TABULATED) {
    const data = await fetchTabulated(b, retrieved);
    await writeJson(join(OUT, `${b.name.toLowerCase()}.json`), data, 'states');
    console.log(`${b.name}: ${data.count} samples, step ${b.step} d, ${data.target.source || data.target.name}`);
    bodies.push(data);
  }
  const moons = [];
  for (const m of ELEMENT_MOONS) {
    moons.push(await fetchMoonElements(m));
    console.log(`${m.name}: elements at JD ${MOON_EPOCH_JD}`);
  }
  await writeJson(join(OUT, 'moons.json'), {
    kind: 'osculating-elements-two-body', source: 'JPL Horizons API', retrieved,
    validity: 'approximate at all dates; not validated', moons,
  });
  const ts = await fetchTimeScale(retrieved);
  await writeJson(join(OUT, 'time-scale.json'), ts);
  const origins = await fetchOrigins(retrieved);

  if (bodies.some((b) => b.start > START_JD || b.stop < STOP_JD)) throw new Error('A table does not span the declared coverage');
  const startJd = START_JD;
  const stopJd = STOP_JD;
  const manifest = {
    dataset: 'Astra Solaris Horizons ephemerides',
    generator: 'node scripts/fetch-horizons.mjs',
    retrieved,
    coverage: { startJdTdb: startJd, stopJdTdb: stopJd, start: jdToIso(startJd), stop: jdToIso(stopJd), timeScale: 'TDB' },
    frame: bodies[0].frame,
    units: bodies[0].units,
    sceneFrame: 'scene X = -X_ecl, scene Y = Z_ecl, scene Z = Y_ecl (proper rotation; Y is ecliptic north)',
    tabulated: bodies.map((b) => ({ name: b.name, file: `${b.name.toLowerCase()}.json`, center: b.center.command, step: b.step })),
    moons: 'moons.json',
    timeScaleFile: 'time-scale.json',
    provenance: 'PROVENANCE.md',
    origins: origins.map(originManifestEntry),
    // Written by --poles and by scripts/verify-moons.mjs --write (issue #87); kept here.
    poles: 'poles.json',
    moonValidation: 'moon-validation.json',
  };
  await writeJson(join(OUT, 'manifest.json'), manifest);
  const readOptional = async (f) => { try { return JSON.parse(await readFile(join(OUT, f), 'utf8')); } catch { return null; } };
  const extras = { poles: await readOptional('poles.json'), validation: await readOptional('moon-validation.json') };
  await writeFile(join(OUT, 'PROVENANCE.md'), provenanceMarkdown(manifest, bodies, moons, ts, origins, extras));
  console.log('done');
}

main().catch((e) => { console.error(e); process.exit(1); });
