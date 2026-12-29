// Which parts of the International Space Station were in orbit at a date, and where (issue #224,
// docs/station.md). The parts are nodes of app/models/glTF/iss_igoal_nasa.glb with the names they have in
// NASA's file (scripts/build-station-model.mjs keeps them). Model axes: x forward, y down, z port; meters.
//
// Dates (UTC): NASA, "International Space Station Assembly Elements"
// (https://www.nasa.gov/international-space-station/international-space-station-assembly-elements/) and
// NASA's mission pages (https://www.nasa.gov/mission/sts-92/ and so on), read on 2026-12-25; moves, folded
// arrays and hours from the Wikipedia articles of the modules and missions. A date without an hour counts
// from noon. Zarya's arrays: https://www.space.com/4420-space-station-primed-unfold-radiators.html; outer
// radiators: https://spacefacts.de/iss/english/exp_16.htm (S1 by 30 October, P1 by 15 November 2007).
// Zvezda's workstation: https://suzymchale.com/ruspace/issvkd.html; Icarus: DLR, 2018-08-16.
// Experiments count from their launch unless their installation is known.
//
// Browser-bundled: no optional chaining or nullish coalescing, no globals at import time.

/** Launch of the first module, Zarya: 1998-11-20 06:40 UTC. */
export const FIRST_LAUNCH_MS = Date.UTC(1998, 10, 20, 6, 40);

// A place other than the one in the file: x' = axes . (x - from) + to, `axes` being the images of x, y and z.
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1], neg = (a) => a.map((v) => (v ? -v : 0));
const place = (axes, from, to) => ({ axes, from, to });
const shift = (to) => place([X, Y, Z], [0, 0, 0], to);
// Docking ports of the nodes: middle of the ring.
const UNITY_NADIR = [-4.4, 7.0, 0], UNITY_PORT = [-4.4, 4.9, 2.1], TRANQUILITY_PORT = [-4.4, 4.9, 8.8];
const PMA3 = [11.0, 2.8, 0];                 // its ring on the zenith side of Harmony
const PMA3_NADIR = place([X, neg(Y), neg(Z)], PMA3, UNITY_NADIR);
const PMA3_PORT = place([X, neg(Z), Y], PMA3, UNITY_PORT);
// Zarya's solar arrays: three inclined panels a side in the file, folded; laid here end to end in one plane,
// 3.35 m wide, to their span of 24.4 m.
const OPEN_ARRAY = (side) => place([[0.347, -0.0166, 0], [0.834, 0.0069, 0], [0, 0, 3.17]], [-15.05, 4.155, side * 2.2], [-15.05, 4.1, side * 2.2]);
const HARMONY_ON_UNITY = place([Z, Y, neg(X)], [6.4, 4.9, 0], UNITY_PORT);

/** Part: [date it was installed, its place then (none: that of the file), date of the next place, place, ...]; 'gone' takes it away. */
export const PARTS = {
  Zarya_FGB: ['1998-11-20T06:40'],
  Zarya_Array_Port: ['1998-11-20T06:40', OPEN_ARRAY(1), '2007-09-29', null], Zarya_Array_Stbd: ['1998-11-20T06:40', OPEN_ARRAY(-1), '2007-09-29', null],
  Node1: ['1998-12-06'], PMA1: ['1998-12-06'],
  PMA2: ['1998-12-06', shift([-15.2, 0, 0]), '2001-02-10', 'gone', '2001-02-12', shift([-6.7, 0, 0]), '2007-11-12', HARMONY_ON_UNITY, '2007-11-14', null],
  Zvezda_SM: ['2000-07-26T01:45'],
  SM_Details_RS35_Workstation: ['2013-08-22T17:32'], SM_Details_Ikarus: ['2018-08-15T22:18'],
  Z1: ['2000-10-14'],
  PMA3: ['2000-10-16', PMA3_NADIR, '2001-03-11', PMA3_PORT, '2007-08-30', PMA3_NADIR, '2009-08-07', PMA3_PORT, '2010-01-25', null,
    '2010-02-16', place([X, neg(Z), Y], PMA3, TRANQUILITY_PORT), '2017-03-26', null],
  Truss_P6: ['2000-12-03', place([neg(Z), X, neg(Y)], [-0.35, 0, 35.5], [-4.4, -3.6, 0]), '2007-10-30', null],
  USLab: ['2001-02-10'], ESP1: ['2001-03-13'],
  SSRMS_Base: ['2001-04-22', shift([-4.1, -0.4, 1]), '2007-11-14', null],
  Airlock: ['2001-07-15T07:40'],
  Pirs: ['2001-09-17T01:05', null, '2021-07-26T10:55', 'gone'],
  Truss_S0: ['2002-04-11'], MT: ['2002-04-11'], MBS: ['2002-06-10'], Truss_S1: ['2002-10-10'], Truss_P1: ['2002-11-26'],
  // The outer two of the three radiators on each side stayed folded until Zarya's arrays were out of their way.
  S1_Radiator_Outer: ['2007-10-30'], P1_Radiator_Outer: ['2007-11-15'],
  ESP2: ['2005-08-03'],
  Truss_P3: ['2006-09-12'], Truss_P4: ['2006-09-12'], Truss_P5: ['2006-12-12'],
  Truss_S3: ['2007-06-11'], Truss_S4: ['2007-06-11'], USLab_Details_Connectors: ['2007-06-11'], Truss_S5: ['2007-08-11'],
  ESP3: ['2007-08-14', place([X, neg(Y), neg(Z)], [0, 0, 0], [0, 0, 0]), '2010-01-12', null],
  Node2: ['2007-10-26T15:38', HARMONY_ON_UNITY, '2007-11-14', null],
  Columbus: ['2008-02-11'],
  JEM_PS: ['2008-03-14', shift([0, 0, -9.9]), '2008-06-06', null],
  SPDM_LEE_Base: ['2008-03-18'], JEM_PM: ['2008-06-03'],
  Truss_S6: ['2009-03-19'], JEM_EF: ['2009-07-18'], JEM_EF_MAXI: ['2009-07-23'],
  MRM2: ['2009-11-12T15:41'], ELC_1: ['2009-11-18'], ELC_2: ['2009-11-21'],
  Node3: ['2010-02-12'], Cupola: ['2010-02-12', place([X, Z, neg(Y)], [-4.4, 7.0, 6.6], TRANQUILITY_PORT), '2010-02-15', null],
  MRM1: ['2010-05-18T12:20'],
  ELC_4: ['2011-02-26'], PMM: ['2011-03-01', place([Y, neg(X), Z], [-2.3, 4.9, 6.6], UNITY_NADIR), '2015-05-27T13:08', null],
  ELC_3: ['2011-05-18'], AMS: ['2011-05-19'], Truss_S1_EIBA: ['2011-05-27'],
  JEM_EF_CALET: ['2015-08-25'], BEAM: ['2016-04-16T09:36'], IDA2: ['2016-08-19'],
  SAGE_NVP: ['2017-02-19'], Payload_NICER: ['2017-06-03'], Payload_MUSES: ['2017-06-03'], Payload_TSIS: ['2017-12-15'],
  Payload_MISSE_FF: ['2018-04-02'], Payload_ASIM: ['2018-04-13'], JEM_EF_ECOSTRESS: ['2018-07-03'], JEM_EF_GEDI: ['2018-12-05'],
  JEM_EF_OCO3: ['2019-05-04'], IDA3: ['2019-08-21'], JEM_EF_HISUI: ['2019-12-05'], Columbus_BARTOLOMEO: ['2020-03-09'],
  Bishop_Airlock: ['2020-12-19'], ColKa: ['2021-01-27'],     // ColKa: January 2021, day not checked
  IROSA_2B: ['2021-06-16'], IROSA_4B: ['2021-06-25'], MLM: ['2021-07-29T13:29'], Russian_RSNode_DockingModule: ['2021-11-26T15:20'],
  Payload_STP_H7: ['2021-12-21'], 'STP-H8_Body': ['2021-12-21'], Payload_EMIT: ['2022-07-15'],
  IROSA_3A: ['2022-12-03'], IROSA_4A: ['2022-12-22'], 'STP-H9': ['2023-03-15'], IROSA_1A: ['2023-06-09'], IROSA_1B: ['2023-06-15'],
  Payload_AWE: ['2023-11-10'], IROSA_2A: ['2026-10-29'], IROSA_3B: ['2026-11-05'],
  // Solar arrays unfolded; those of P6 were folded again before P4 and S4 could turn beside them.
  WING_2B: ['2000-12-03', null, '2007-06-13', 'gone', '2007-10-30', null],
  WING_4B: ['2000-12-03', null, '2006-12-13', 'gone', '2007-11-03', null],
  WING_2A: ['2006-09-14'], WING_4A: ['2006-09-14'], WING_1A: ['2007-06-12'], WING_3A: ['2007-06-12'], WING_1B: ['2009-03-20'], WING_3B: ['2009-03-20']
};

/** Names in NASA's file of the nodes that are called otherwise here. */
export const NODE_NAMES = {
  IROSA_Deployed_P44A: 'IROSA_4A', IROSA_Deployed_P62B: 'IROSA_2B', IROSA_Deployed_P64B: 'IROSA_4B',
  IROSA_Deployed_S41A: 'IROSA_1A', IROSA_Deployed_S43A: 'IROSA_3A', IROSA_Deployed_S61B: 'IROSA_1B', Columbus_BARTOLOMEO_Details: 'Columbus_BARTOLOMEO'
};

/**
 * Parts that NASA's file does not have, drawn as a turned copy of another one. Pirs, the docking module
 * below Zvezda until 2021, had the design of Poisk (MRM2), above it. The last two roll-out arrays are like
 * the ones on the opposite wings. `wing`: the copy hangs from that joint.
 */
export const COPIES = {
  Pirs: { of: 'MRM2', at: place([X, neg(Y), neg(Z)], [0, 4.1, 0], [0, 4.1, 0]) },
  IROSA_2A: { of: 'IROSA_4A', wing: 'WING_2A', at: place([neg(X), neg(Y), Z], [0, 0, 0], [0, 0, 0]) },
  IROSA_3B: { of: 'IROSA_1B', wing: 'WING_3B', at: place([neg(X), neg(Y), Z], [0, 0, 0], [0, 0, 0]) }
};

/** The outer trusses turn after the Sun from these dates on; before, the folded or old arrays were in the way. */
const TURNING = { PORT: Date.UTC(2006, 11, 13, 12), STBD: Date.UTC(2007, 5, 13, 12) };
// STS-116 brought the permanent cooling loops online on separate flight days.
const RADIATOR_TRACKING = { PORT: Date.UTC(2006, 11, 14, 12), STBD: Date.UTC(2006, 11, 16, 12) };
/** S0, the middle of the truss and the origin of the model. Before it the station is centered on its parts. */
const TRUSS_MS = Date.UTC(2002, 3, 11, 12);

const read = (date) => Date.parse(date.length > 10 ? date + 'Z' : date + 'T12:00Z');
const TABLE = Object.keys(PARTS).map((name) => {
  const p = PARTS[name], steps = [];
  for (let i = 0; i < p.length; i += 2) steps.push({ ms: read(p[i]), place: p[i + 1] === undefined ? null : p[i + 1] });
  return { name, steps };
});
const CHANGES = TABLE.reduce((a, p) => a.concat(p.steps.map((s) => s.ms)), []).concat(TURNING.PORT, TURNING.STBD, RADIATOR_TRACKING.PORT, RADIATOR_TRACKING.STBD).sort((a, b) => a - b);

/** Number of changes before a date: the station is the same while it does not change. */
export function assemblyStep(ms) {
  let n = 0;
  while (n < CHANGES.length && CHANGES[n] <= ms) n++;
  return n;
}

/** The station at a date: { parts: { name: null | place } (only those in orbit), turning: { PORT, STBD }, onZ1, truss }. */
export function stationAt(ms) {
  const parts = {};
  TABLE.forEach((p) => {
    let now = 'gone';
    p.steps.forEach((s) => { if (s.ms <= ms) now = s.place; });
    if (now !== 'gone') parts[p.name] = now;
  });
  return { parts, turning: { PORT: ms >= TURNING.PORT, STBD: ms >= TURNING.STBD }, radiators: { PORT: ms >= RADIATOR_TRACKING.PORT, STBD: ms >= RADIATOR_TRACKING.STBD }, onZ1: !!parts.Truss_P6, truss: ms >= TRUSS_MS };
}

/** Size of the station at a date, from 0 to 1 (now). */
export function stationScale(ms) {
  return ms < Date.UTC(2000, 6, 26) ? 0.25 : ms < Date.UTC(2000, 11, 3) ? 0.4 : ms < Date.UTC(2006, 8, 12) ? 0.75 : 1;
}

/** A place as the 16 numbers of a column-major matrix. */
export function placeMatrix(p) {
  const [x, y, z] = p.axes, f = p.from, t = [0, 1, 2].map((i) => p.to[i] - x[i] * f[0] - y[i] * f[1] - z[i] * f[2]);
  return [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, t[0], t[1], t[2], 1];
}
