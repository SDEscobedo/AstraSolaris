# Orbital elements import

Issue #84, the first step of the propagated-trajectories milestone (v1.2). Requirements: [Imported trajectories](../../../SOLAR-SYSTEM-MODEL.md#imported-trajectories) and PROJECT.md ("generation from orbital parameters can follow, with a documented propagation model"). Related: [Trajectory import](trajectory-import.md), the sampled-state format that these elements complement.

**Status: proposal, pending maintainer review.** This page specifies version 1 of the `astra-elements` format: one set of osculating orbital elements at an epoch, with everything needed to interpret it. The parser is [src/elements.mjs](../src/elements.mjs) (`parseElements`), pure JavaScript with no Node, DOM or Three.js dependency. The checks are [scripts/verify-elements.mjs](../scripts/verify-elements.mjs), part of `pnpm test`.

**Scope of version 1.** Elliptic orbits (eccentricity below 1) about the Sun's center, referred to the ecliptic and mean equinox of J2000.0, with times in TDB. The parser reads and validates; it does not propagate or draw anything. Two-body propagation of these elements, validated against JPL Horizons, is the next issue (#85), and loading a propagated trajectory in the model follows (#86).

## Design

- Same conventions as `astra-trajectory/1`: `# KEY: value` metadata lines, then a comma-separated header line and one row.
- Element names are the column names of the Horizons `ELEMENTS` table (`EC`, `QR`, `IN`, `OM`, `W`, `TP`, `MA`, `A`), so a Horizons table converts directly ([Converting a Horizons elements table](#converting-a-jpl-horizons-elements-table)).
- Nothing is guessed. The time scale, frame, center, distance and angle units, and the gravitational parameter (with its units and source) are all stated. Anything the parser cannot interpret exactly is an error, and a file with any error returns no elements.

## File layout

```
# FORMAT: astra-elements/1
# OBJECT_NAME: 101955 Bennu (1999 RQ36)
# OBJECT_ID: 2101955
# EPOCH: 2459215.500000000
# TIME_SCALE: TDB
# TIME_FORMAT: JD
# REFERENCE_FRAME: ECLIPJ2000
# CENTER: 10
# GM: 2.9591220828411951E-04
# GM_UNITS: au^3/d^2
# GM_SOURCE: JPL Horizons "Keplerian GM" of the center used for these elements (ORX_merged_DE424)
# DISTANCE_UNITS: au
# ANGLE_UNITS: deg
# SOURCE: JPL Horizons API, osculating elements from ORX_merged_DE424
# SOURCE_URL: https://ssd.jpl.nasa.gov/api/horizons.api?...
# RETRIEVED: 2026-12-14
EC,QR,A,IN,OM,W,MA,TP
2.036282217851199E-01,8.966574132163959E-01,1.125928162881805E+00,6.034166510422692E+00,2.004237848309234E+00,6.632808939940169E+01,2.349908765840486E+02,2.459367031757179E+06
```

This is [test/fixtures/elements/bennu-2021-01-01.elements](../test/fixtures/elements/bennu-2021-01-01.elements), converted from a Horizons response (the full `SOURCE_URL` is in the file). Blank lines and a lone `#` are ignored. Keys are case-insensitive; values keep their case. A byte-order mark and any line ending are accepted.

## Metadata fields

### Required

| Field | Accepted values | Meaning |
| --- | --- | --- |
| `FORMAT` | `astra-elements/1` | Format and version. |
| `EPOCH` | a time in `TIME_FORMAT` | The instant at which the elements are osculating, and at which `MA` is given. |
| `TIME_SCALE` | `TDB` | Time scale of `EPOCH`, `TP`, `VALID_FROM` and `VALID_TO`. Version 1 takes TDB only, the time argument of the JPL ephemerides. |
| `TIME_FORMAT` | `JD`, `ISO8601` | Julian Date, or `YYYY-MM-DDThh:mm:ss[.fff]` without a zone (read as a proleptic Gregorian date in `TIME_SCALE`). |
| `REFERENCE_FRAME` | `ECLIPJ2000` | Ecliptic and mean equinox of J2000.0 (Horizons `REF_PLANE=ECLIPTIC`, `REF_SYSTEM=ICRF`), the model's frame. |
| `CENTER` | `10` | NAIF ID of the central body: `10`, the Sun's center (Horizons `500@10`). Write the NAIF ID, not the Horizons `500@` form. |
| `GM` | a positive number | Gravitational parameter of the center used with these elements. For osculating elements this should be the value the source used to compute them; Horizons prints it as "Keplerian GM". |
| `GM_UNITS` | `km^3/s^2`, `au^3/d^2` | Units of `GM`. |
| `GM_SOURCE` | free text | Where `GM` comes from. |
| `DISTANCE_UNITS` | `km`, `au` | Units of `QR` and `A`. 1 au = 149 597 870.7 km (IAU 2012 B2). |
| `ANGLE_UNITS` | `deg` | Units of `IN`, `OM`, `W` and `MA`. |

### Optional

| Field | Meaning |
| --- | --- |
| `OBJECT_NAME`, `OBJECT_ID` | Name and integer NAIF ID of the object. A warning (`missing-object`) is given when both are missing. |
| `SOURCE`, `SOURCE_URL`, `RETRIEVED` | Provenance. A warning (`missing-provenance`) is given when both `SOURCE` and `SOURCE_URL` are missing; `RETRIEVED` must be an ISO 8601 date or date-time (`invalid-provenance` otherwise). |
| `VALID_FROM`, `VALID_TO` | The interval over which the source considers the elements usable, in `TIME_SCALE` and `TIME_FORMAT`. Version 1 records them; the propagator (#85) will state how they are used. |
| `COMMENT` | Free text; may repeat. |
| `X_*` | Extension fields, kept and not interpreted (`extension-metadata` warning). |

## Elements

One header line names the columns, in any order, and one row holds the values.

| Column | Element | Units | Range |
| --- | --- | --- | --- |
| `EC` | eccentricity e | — | 0 ≤ e < 1 |
| `QR` | perihelion distance q | `DISTANCE_UNITS` | > 0 |
| `A` | semi-major axis a | `DISTANCE_UNITS` | > 0 |
| `IN` | inclination i to the ecliptic | deg | 0 to 180 |
| `OM` | longitude of the ascending node Ω | deg | 0 to 360 (360 excluded) |
| `W` | argument of perihelion ω | deg | 0 to 360 (360 excluded) |
| `MA` | mean anomaly M at `EPOCH` | deg | 0 to 360 (360 excluded) |
| `TP` | time of perihelion | `TIME_SCALE`, `TIME_FORMAT` | — |

`EC`, `IN`, `OM` and `W` are required, with at least one of `QR` and `A` (the size of the orbit) and at least one of `MA` and `TP` (the position on it). The missing one of each pair is derived and listed in `elements.derived`: a = q / (1 − e), q = a (1 − e), M = n (t_epoch − t_p) wrapped to [0°, 360°), t_p = t_epoch − M / n, with the mean motion n = √(GM / a³).

When both of a pair are given they must agree:

| Pair | Check | Tolerance | Why |
| --- | --- | --- | --- |
| `QR` and `A` | \|q − a (1 − e)\| / q | 1 × 10⁻⁹ | 0.15 m at 1 au. Horizons' 16-digit values agree to 8 × 10⁻¹⁶ (Bennu, 2026-12-14 data). |
| `MA` and `TP` | angle between M and n (t_epoch − t_p) | 1 × 10⁻⁶ deg | 2.6 m along an orbit of 1 au. Horizons' values agree to 4.7 × 10⁻¹⁰ deg, the effect of printing TP to 10⁻⁹ d. |

A file whose values were rounded more than this should give one of each pair, not both. The values are in `CONSISTENCY` in the parser, and the checks confirm they match this table.

Horizons' derived columns `N`, `TA`, `AD` and `PR`, and its `JDTDB` and calendar-date columns, are not read: the parser refuses them with a message to leave them out (the epoch is `EPOCH`).

## Parser result

`parseElements(text)` returns `{ ok, elements, metadata, warnings, errors }`. `ok` is true, and `elements` is set, only when `errors` is empty. Errors and warnings are `{ code, message, line?, field? }`, with the 1-based line number where one applies.

`elements` holds `epochJdTdb`, `ec`, `qr`, `a`, `inc`, `om`, `w`, `ma`, `tpJdTdb` (JD in TDB), `distanceUnit`, `angleUnit`, `center`, `frame`, `gm` (`{ value, unit, kmS, auD, source }`, the value in the file's units and in both km³/s² and au³/d²), `given` (the element columns in the file) and `derived`.

## Errors

| Code | Cause |
| --- | --- |
| `not-text` | The input is not a string. |
| `missing-format` | No `FORMAT` line. |
| `unsupported-version` | `FORMAT` names another version of `astra-elements`. |
| `missing-metadata` | A required field is missing or empty. |
| `unknown-metadata` | A field that is not in the tables above (an element written as metadata gets a hint). |
| `malformed-metadata-line` | A `#` line that is not `# KEY: value`. |
| `metadata-after-data` | A metadata line after the element header. |
| `conflicting-metadata` | A field repeated with a different value. |
| `unsupported-value` | A value outside the accepted list: another time scale, time format, frame, center (with the version 1 scope in the message), distance, angle or GM units, or `FORMAT`. |
| `invalid-value` | `GM` not positive, or `OBJECT_ID` not an integer. |
| `invalid-number` | A value that is not a decimal number. |
| `non-finite-value` | A number that is not finite. |
| `invalid-time` | `EPOCH`, `TP`, `VALID_FROM` or `VALID_TO` not readable in `TIME_FORMAT`. |
| `time-zone-offset` | An ISO 8601 time with a UTC offset. |
| `time-scale-conflict` | An ISO 8601 time ending in `Z` (UTC) while `TIME_SCALE` is TDB. |
| `invalid-validity` | `VALID_FROM` not earlier than `VALID_TO`. |
| `gm-without-units` | `GM` without `GM_UNITS`. |
| `gm-without-source` | `GM` without `GM_SOURCE`. |
| `missing-column-header` | No element header line. |
| `unknown-column` | A column that is not an element above, including Horizons' derived columns. |
| `duplicate-column` | A column named twice. |
| `missing-element` | `EC`, `IN`, `OM` or `W` missing, or neither `QR` nor `A`, or neither `MA` nor `TP`. |
| `no-elements` | A header with no row. |
| `multiple-element-sets` | More than one row; version 1 holds one set. |
| `wrong-field-count` | The row and the header have different numbers of fields. |
| `invalid-element` | `EC` negative, `A` or `QR` not positive. |
| `unsupported-orbit` | `EC` 1 or more: parabolic and hyperbolic orbits are outside version 1. |
| `angle-out-of-range` | `IN`, `OM`, `W` or `MA` outside its range. |
| `inconsistent-elements` | `QR` and `A`, or `MA` and `TP`, disagree by more than the tolerance above. |

## Warnings

| Code | Cause |
| --- | --- |
| `missing-object` | Neither `OBJECT_NAME` nor `OBJECT_ID`. |
| `missing-provenance` | Neither `SOURCE` nor `SOURCE_URL`. |
| `invalid-provenance` | `RETRIEVED` is not an ISO 8601 date or date-time. |
| `duplicate-metadata` | A field repeated with the same value. |
| `extension-metadata` | An `X_` field. |
| `epoch-outside-validity` | `EPOCH` outside `VALID_FROM` to `VALID_TO`. |

## Converting a JPL Horizons elements table

[scripts/horizons-to-elements.mjs](../scripts/horizons-to-elements.mjs) converts a verbatim Horizons API response:

```
node scripts/horizons-to-elements.mjs <response.txt> --query <url> --retrieved <YYYY-MM-DD> > object.elements
```

Request it with `format=text`, `EPHEM_TYPE=ELEMENTS`, `CENTER=500@10`, `REF_PLANE=ECLIPTIC`, `REF_SYSTEM=ICRF`, `TP_TYPE=ABSOLUTE`, `TIME_TYPE=TDB`, `CSV_FORMAT=YES` and a single epoch (`TLIST=<JD>`, `TLIST_TYPE=JD`). The converter reads the object, center, frame, units and "Keplerian GM" from the response header and copies every number verbatim. It keeps `EC`, `QR`, `A`, `IN`, `OM`, `W`, `MA` and `Tp` (as `TP`) and leaves out the derived `N`, `TA`, `AD` and `PR`. Because it copies both `QR` and `A` and both `MA` and `TP`, the parser checks that Horizons' values agree. Any other center, frame, output type, unit or column layout stops the conversion.

With `TIME_TYPE=TDB`, Horizons prints `Tp` as a Julian Date in TDB. The checks support this: the mean anomaly computed from `Tp` in TDB matches `MA` to 4.7 × 10⁻¹⁰ deg; reading `Tp` as UT would differ by about 6 × 10⁻⁴ deg (69 s of TDB − UT in 2021).

## Test fixtures

[test/fixtures/elements/](../test/fixtures/elements/) holds two verbatim Horizons responses for asteroid 101955 Bennu at 2021-01-01 00:00 TDB (JD 2459215.5), heliocentric, ecliptic J2000, retrieved with `curl` on 2026-12-14; the exact query URLs are in [queries.json](../test/fixtures/elements/queries.json):

| Response | Units | Converted file |
| --- | --- | --- |
| `bennu-ecliptic-sun-au-tdb.txt` | au, days (`OUT_UNITS=AU-D`) | `bennu-2021-01-01.elements` |
| `bennu-ecliptic-sun-km-tdb.txt` | km, seconds (`OUT_UNITS=KM-S`) | `bennu-2021-01-01-km.elements` |

Horizons' source for these elements is `ORX_merged_DE424` (the OSIRIS-REx reconstructed trajectory of Bennu with the DE424 planets), as printed in the response header.

## Validation

`scripts/verify-elements.mjs` checks:

- Each converted file is exactly the converter's output for its response, parses without errors or warnings, and every element, the epoch and GM equal the numbers in the Horizons response.
- The au and km files describe the same orbit: equal angles and eccentricity, distances and GM equal after conversion with the au printed in the Horizons response, within 1 × 10⁻¹⁵ relative.
- Horizons' derived columns agree with the parsed elements: `AD` = a (1 + e), `N` and `PR` from GM and a, and `TA` from `MA` through Kepler's equation.
- Removing `A`, `QR`, `MA` or `TP` from the file derives the same value within the tolerances above.
- The ISO 8601 form of the epoch gives the same Julian Date.
- Every error and warning code listed above is produced by at least one case, with its line number where it has one, and every code the parser can emit is listed here.
- The documented tolerances are the ones in the parser, and the parser runs in a browser (no imports other than the trajectory parser's helpers, no Node or DOM globals, no ES2020 syntax).
