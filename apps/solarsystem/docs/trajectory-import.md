# Trajectory import: input format, model frame, loading and closest approach

Issues #69, #70, #71 and #72, the four steps of the first trajectory-import milestone. Requirements: [Imported trajectories](../../../SOLAR-SYSTEM-MODEL.md#imported-trajectories). This page specifies version 1 of the `astra-trajectory` input format and what the importer does with each problem it finds, then how a parsed trajectory is placed in the model's frame, origin, unit and time scale ([Transformation into the model frame](#transformation-into-the-model-frame)), how to load a file in the model and what it shows ([Loading a trajectory in the model](#loading-a-trajectory-in-the-model)), and the closest approach to a body with its validation on a published flyby ([Closest approach](#closest-approach)). Osculating orbital elements, the input for propagated trajectories (#84 to #86), have their own format: [Orbital elements import](elements-import.md). An elements file loads through the same paths described below and is drawn labeled propagated (two-body): [Loading elements in the model](elements-import.md#loading-elements-in-the-model). The parser is [src/trajectory.mjs](../src/trajectory.mjs) (`parseTrajectory`). It is pure JavaScript, with no Node, DOM or Three.js dependency, so the app and the Node checks use the same code. The checks are in [scripts/verify-trajectory.mjs](../scripts/verify-trajectory.mjs), part of `pnpm test`.

**Status: proposal, pending maintainer review.** The format (#69) and the transformation (#70) are pure modules. Loading and display in the model (#71) are described [below](#loading-a-trajectory-in-the-model). The closest approach (#72) is validated for one event, the Juno Earth flyby of 2013-10-09, against JPL Horizons and the published NASA time and altitude ([Closest approach](#closest-approach)).

## Design

- **One text format: CSV with a metadata header block.** JPL Horizons vector tables (`CSV_FORMAT=YES`), mission-analysis tools and spreadsheets all write delimited text. A header block of `# KEY: value` lines keeps the metadata in the same file as the samples, so they cannot be separated. Each problem is reported with its line number. JSON is not part of version 1: it would add a second syntax to specify and test without adding any information. A later version can add it and map it to the same fields.
- **Close to Horizons.** The field values match Horizons settings (`REF_PLANE`, `CENTER`, `OUT_UNITS`, `TIME_TYPE`, `VEC_CORR`). The data columns are the Horizons `JDTDB, X, Y, Z, VX, VY, VZ` columns without the calendar column. A Horizons table converts with the [recipe below](#converting-a-jpl-horizons-vector-table).
- **Nothing is guessed.** Every field that determines how a number is interpreted is required, and only the values listed below are accepted. Version 1 has no defaults and no unit or frame detection. A file with any error returns no samples. A warning keeps the samples and is shown with them.
- **The stated units and scales are kept.** The parser does not convert units, frames, origins or time scales. Samples keep the stated unit and time scale. The transformation into the model's frame (#70) uses the metadata returned with them.

## File layout

```text
# FORMAT: astra-trajectory/1
# OBJECT_NAME: Juno (spacecraft)
# OBJECT_ID: -61
# TIME_SCALE: TDB
# TIME_FORMAT: JD
# REFERENCE_FRAME: ECLIPJ2000
# ORIGIN: 399
# CORRECTION: NONE
# POSITION_UNITS: km
# VELOCITY_UNITS: km/s
# SOURCE: JPL Horizons API, target ephemeris Juno_merged
# SOURCE_URL: https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND=%27-61%27&...
# RETRIEVED: 2026-12-12
time,x,y,z,vx,vy,vz
2456575.263888889,-2.914375512219569E+04,-3.345067377229382E+04,-4.316091471005984E+03,8.813688824531257E+00,6.937781369943968E+00,5.114441509776091E-02
2456575.270833333,-2.382965194246533E+04,-2.925763623187259E+04,-4.281311395351016E+03,8.904200055419700E+00,7.045212940791140E+00,6.595319922488319E-02
```

The full file, converted from a Horizons response, is [test/fixtures/trajectory/juno-earth-flyby-2013.csv](../test/fixtures/trajectory/juno-earth-flyby-2013.csv).

1. **Encoding.** UTF-8 text, with an optional byte-order mark. Lines end in LF, CRLF or CR. Blank lines are ignored anywhere.
2. **Header block.** Every line that starts with `#` before the column header is a metadata line `# KEY: value`. The key is a field name below; the value runs to the end of the line, with surrounding spaces removed. A line with only `#` is ignored. Free text goes in `# COMMENT: ...`. Field names and the enumerated values are case-insensitive, and the parser reports them in the canonical spelling shown here. Fields may appear in any order.
3. **Column header.** The first line that does not start with `#` names the columns, separated by commas: `time`, `x`, `y`, `z` and optionally `vx`, `vy`, `vz`, in any order.
4. **Rows.** One sample per line, with the same number of comma-separated fields as the header. Spaces around fields are ignored. There is no quoting. A `#` line after the column header is an error: two concatenated files cannot be read as one.
5. **Numbers** are decimal, with an optional sign, decimal point and exponent (`-2.914375512219569E+04`). `NaN`, `Inf`, `Infinity`, hexadecimal, empty fields and values that overflow are errors.
6. **Order.** Times must increase strictly from row to row.

## Metadata fields

### Required

| Field | Accepted values | Meaning |
| --- | --- | --- |
| `FORMAT` | `astra-trajectory/1` | Format name and version. Another version is refused, not read as version 1. |
| `TIME_SCALE` | `TDB`, `UTC` | Time scale of the `time` column. `TDB` is Barycentric Dynamical Time, the Horizons vector default and the scale of the model's ephemerides. `UTC` is Coordinated Universal Time (Horizons `TIME_TYPE=UT` for dates from 1962 on). TT, UT1, TAI, GPS and spacecraft clock times are not accepted. |
| `TIME_FORMAT` | `JD`, `ISO8601` | `JD`: Julian Date in the stated scale, a decimal number (Horizons `JDTDB` or `JDUT` column). Modified Julian Dates are not accepted. `ISO8601`: `YYYY-MM-DDThh:mm:ss` with optional decimal seconds, in the proleptic Gregorian calendar. The time is required. `Z` is allowed only when `TIME_SCALE` is `UTC`. UTC offsets such as `+02:00` are refused. |
| `POSITION_UNITS` | `km`, `au` | Unit of `x`, `y`, `z`. The parser does not convert them. For conversion, the transform (#70) uses 1 au = 149 597 870.700 km, as stated in the Horizons output (`Symbol meaning [1 au= 149597870.700 km, 1 day= 86400.0 s]` in the fixture responses). |
| `REFERENCE_FRAME` | `ECLIPJ2000`, `ICRF` | `ECLIPJ2000`: ecliptic and mean equinox of J2000.0, the model's frame (Horizons `REF_PLANE=ECLIPTIC`, `REF_SYSTEM=ICRF`, "Reference frame : Ecliptic of J2000.0"). `ICRF`: International Celestial Reference Frame, equatorial axes (Horizons `REF_PLANE=FRAME`, `REF_SYSTEM=ICRF`). `J2000` and `EME2000` are refused with an explanation. They differ from the ICRF by a small frame bias, so the file must state which frame it uses. |
| `ORIGIN` | `10`, `0`, `399` | NAIF ID of the origin: `10` the Sun's center (Horizons `500@10`), `0` the Solar System barycenter (`500@0`), `399` the Earth's center (`500@399`). Only body centers (or the barycenter) are accepted. Write the NAIF ID, not the Horizons `500@` form. |
| `CORRECTION` | `NONE` | Aberration correction of the states (Horizons `VEC_CORR`, SPICE `abcorr`). Only geometric states (`NONE`) are accepted. Light-time and stellar-aberration corrections (`LT`, `LT+S`, `CN`, `CN+S`, and the `X` forms) are recognized and refused. This field is not listed in issue #69. It is required because an apparent state otherwise looks the same as a geometric one. |

### Conditional and optional

| Field | Accepted values | Meaning |
| --- | --- | --- |
| `VELOCITY_UNITS` | `km/s`, `km/d`, `au/d` | Required when the file has velocity columns. Horizons `OUT_UNITS=KM-S`, `KM-D`, `AU-D` (write them in this spelling). The day is 86 400 s. Velocities are optional. When given, they are the time derivative of the position in the same frame, origin and time scale. |
| `OBJECT_NAME` | text | Name of the spacecraft or object. |
| `OBJECT_ID` | integer | NAIF ID of the object, for example `-61` for Juno (Horizons "Target body name"). |
| `SOURCE` | text | Where the data come from: tool, ephemeris or analysis, version. |
| `SOURCE_URL` | text | Exact query or URL that reproduces the data. |
| `RETRIEVED` | ISO 8601 date `YYYY-MM-DD`, or date-time `YYYY-MM-DDThh:mm[:ss[.fff]]` with an optional `Z` or `±hh:mm` offset | When the data were retrieved or generated. The whole value is checked: an impossible date or time, or any other text, gives the `invalid-provenance` warning. |
| `COMMENT` | text | Free text. It can be repeated, and every comment is kept. |
| `X_*` | text | Extension fields, for example `X_MISSION_PHASE`. They are kept verbatim and not interpreted. |

Every other field name is an error, because an unknown field could change how the numbers should be read.

## Parser result

`parseTrajectory(text, { maxErrors = 100 })` returns `{ metadata, samples, warnings, errors }`.

- `metadata`: `format`, `version`, `timeScale`, `timeFormat`, `positionUnit`, `velocityUnit` (null without velocity), `hasVelocity`, `frame` and `frameName`, `origin` (NAIF ID) and `originName`, `correction`, `object {name, id}`, `source {text, url, retrieved}`, `comments`, `extensions`, and `fields` (every field as written). A field that could not be read is `null`.
- `samples`: empty whenever `errors` is not empty. Otherwise one sample per row, in file order: `{ line, timeText, time, position, velocity }`.
  - `time` is `{ scale: 'TDB', jd }` (Julian Date in TDB) or `{ scale: 'UTC', unixMs }` (milliseconds since 1970-01-01T00:00 UTC, counting every day as 86 400 s, as JavaScript time does). A UTC Julian Date is converted to that instant as `(JD − 2440587.5) × 86 400 000`, the convention of [src/ephemeris.mjs](../src/ephemeris.mjs). The conversion from UTC to TDB, with leap seconds, is done in #70 with the model's time scale.
  - `position` is `[x, y, z]` in `metadata.positionUnit`, and `velocity` is `[vx, vy, vz]` in `metadata.velocityUnit` or `null`.
- `errors` and `warnings`: `{ code, message, line?, field? }`. `line` is the 1-based line number in the file. `message` is written for the user.

The importer (#71) must not draw or analyze a file with errors. It shows the errors with their line numbers. It shows the warnings next to a trajectory it does draw.

## Errors

Each error refuses the whole file.

| Code | Cause |
| --- | --- |
| `not-text` | The input is not a string. |
| `missing-format` | No `FORMAT` field. |
| `unsupported-version` | `FORMAT` names another version of `astra-trajectory`. |
| `missing-metadata` | A required field is missing or empty (`field` names it). |
| `unknown-metadata` | A field name that is not in this specification and does not start with `X_`. |
| `malformed-metadata-line` | A `#` line in the header block that is not `# KEY: value`. |
| `unsupported-value` | A field has a value that is not accepted, for example `TIME_SCALE: TT`, `REFERENCE_FRAME: J2000`, `ORIGIN: 499`, `ORIGIN: 500@399`, `CORRECTION: LT+S` or `VELOCITY_UNITS: KM-S`. The message lists the accepted values. |
| `invalid-value` | `OBJECT_ID` is not an integer. |
| `mixed-frames` | `REFERENCE_FRAME` is given twice with different values. |
| `mixed-origins` | `ORIGIN` is given twice with different values. |
| `conflicting-metadata` | Another field is given twice with different values. |
| `metadata-after-data` | A `#` line after the column header, for example two files joined together. |
| `missing-column-header` | No column header line. |
| `unknown-column` | A column that is not `time`, `x`, `y`, `z`, `vx`, `vy` or `vz`, including an unnamed column left by a trailing comma. |
| `duplicate-column` | A column appears twice. |
| `missing-column` | `time`, `x`, `y` or `z` is missing. |
| `incomplete-velocity` | Some, but not all, of `vx`, `vy`, `vz`. |
| `velocity-without-units` | Velocity columns without `VELOCITY_UNITS`. |
| `no-samples` | A column header and no rows. |
| `wrong-field-count` | A row with more or fewer fields than the header. |
| `invalid-number` | A field that is empty or not a decimal number. |
| `non-finite-value` | `NaN`, `Inf`, `Infinity` or a number that overflows, in any column. |
| `invalid-time` | A time that does not match `TIME_FORMAT`, an impossible date or time (February 30, seconds ≥ 60 in TDB), or a date without a time. |
| `time-zone-offset` | An ISO 8601 time with a UTC offset. |
| `time-scale-conflict` | An ISO 8601 time ending in `Z` when `TIME_SCALE` is `TDB`. |
| `leap-second` | A UTC time with seconds ≥ 60, which only a leap second has. Version 1 has no representation for it, so such samples must be given in TDB. |
| `duplicate-time` | A row has the same time as the row before it. |
| `non-monotonic-time` | A row is earlier than the row before it. |
| `error-limit` | More than `maxErrors` errors. The rest are not listed. |

## Warnings

The file is accepted. The importer shows each warning with the trajectory.

| Code | Cause | What the importer does |
| --- | --- | --- |
| `missing-provenance` | Neither `SOURCE` nor `SOURCE_URL`. | Labels the trajectory "source not stated". |
| `invalid-provenance` | `RETRIEVED` is not an ISO 8601 date or date-time in the form above, for example `last week` or `2026-12-12Tnot-a-time`. | Shows the value as written. |
| `missing-object` | Neither `OBJECT_NAME` nor `OBJECT_ID`. | Names the trajectory after the file. |
| `extension-metadata` | An `X_` field. | Keeps and displays it, but does not interpret it. |
| `duplicate-metadata` | A field is repeated with the same value. | Uses the value. |
| `unused-velocity-units` | `VELOCITY_UNITS` without velocity columns. | Ignores it. A dropped velocity column is the likely cause. |
| `single-sample` | Only one row. | Shows a point, not a path. |
| `implausible-julian-date` | Julian Dates outside the years 1600–2600, which usually means Modified Julian Dates. | Shows the warning. Times are not changed. |
| `pre-gregorian-date` | ISO 8601 dates before 1582-10-15. They are read in the proleptic Gregorian calendar, while Horizons uses the Julian calendar for them. | Shows the warning. Use `JD` for such dates. |

## Converting a JPL Horizons vector table

Request a vector table from the [Horizons API](https://ssd-api.jpl.nasa.gov/doc/horizons.html) with these settings:

| Horizons parameter | Value | Trajectory field |
| --- | --- | --- |
| `format` | `text` | — |
| `EPHEM_TYPE` | `VECTORS` | — |
| `VEC_TABLE` | `2` (position and velocity) or `1` (position only) | columns |
| `VEC_CORR` | `NONE` | `CORRECTION: NONE` |
| `CSV_FORMAT`, `VEC_LABELS`, `VEC_DELTA_T` | `YES`, `NO`, `NO` | — |
| `REF_SYSTEM` | `ICRF` | — |
| `REF_PLANE` | `ECLIPTIC` or `FRAME` | `REFERENCE_FRAME: ECLIPJ2000` or `ICRF` |
| `CENTER` | `500@10`, `500@0` or `500@399` | `ORIGIN: 10`, `0` or `399` |
| `OUT_UNITS` | `KM-S`, `KM-D` or `AU-D` | `POSITION_UNITS` `km`/`au`, `VELOCITY_UNITS` `km/s`, `km/d` or `au/d` |
| `TIME_TYPE` | `TDB` (default) or `UT` (dates from 1962) | `TIME_SCALE: TDB` or `UTC` |

Then run the converter, from `apps/solarsystem`:

```sh
curl -sS -o response.txt "<query URL>"
node scripts/horizons-to-trajectory.mjs response.txt --query "<query URL>" --retrieved YYYY-MM-DD > trajectory.csv
```

The converter reads every field from the Horizons header ("Target body name", "Center body name", "Center-site name", "Output units", "Output type", "Output format", "Reference frame", and the `JDTDB` or `JDUT` column). It copies the numbers from the `$$SOE … $$EOE` block verbatim. It stops if the center is not a body center, the states are not geometric, or the frame, units or columns are not in the table above. `--time iso` writes the Horizons calendar column as ISO 8601 instead of the Julian Date. It refuses Julian-calendar dates before 1582-10-15 and UT dates before 1962, which Horizons gives in UT1.

Without the script, you can convert by hand: keep the rows between `$$SOE` and `$$EOE`, delete the calendar-date column and the trailing comma of each row, add the column header `time,x,y,z,vx,vy,vz`, and write the header block from the Horizons header lines named above.

## Test fixtures

[test/fixtures/trajectory/horizons/](../test/fixtures/trajectory/horizons/) holds verbatim Horizons API responses for Juno (NAIF ID −61) over its Earth flyby, 2013-10-09 18:20 to 20:20, every 10 minutes unless stated. They were retrieved with `curl` on 2026-12-12. Their exact query URLs are in [queries.json](../test/fixtures/trajectory/horizons/queries.json):

| File | Frame | Origin | Units | Time scale | Columns |
| --- | --- | --- | --- | --- | --- |
| `juno-ecliptic-earth-km-tdb.txt` | ecliptic J2000 | Earth (399) | km, km/s | TDB | position and velocity |
| `juno-ecliptic-earth-au-tdb.txt` | ecliptic J2000 | Earth (399) | au, au/d | TDB | position and velocity |
| `juno-ecliptic-earth-km-utc.txt` | ecliptic J2000 | Earth (399) | km, km/s | UTC (`TIME_TYPE=UT`) | position and velocity |
| `juno-icrf-sun-au-tdb.txt` | ICRF | Sun (10) | au, au/d | TDB | position and velocity |
| `juno-ecliptic-ssb-km-tdb-positions.txt` | ecliptic J2000 | barycenter (0) | km | TDB | position only (`VEC_TABLE=1`) |
| `juno-ecliptic-sun-km-tdb.txt` (#70) | ecliptic J2000 | Sun (10) | km, km/s | TDB | position and velocity |
| `juno-icrf-earth-km-tdb.txt` (#70) | ICRF | Earth (399) | km, km/s | TDB | position and velocity |
| `juno-ecliptic-sun-km-utc.txt` (#70) | ecliptic J2000 | Sun (10) | km, km/s | UTC (`TIME_TYPE=UT`) | position and velocity |
| `juno-ecliptic-sun-km-tdb-1min.txt` (#70) | ecliptic J2000 | Sun (10) | km, km/s | TDB, every minute (121 samples) | position and velocity |
| `juno-ecliptic-ssb-km-tdb-1min.txt` (#82) | ecliptic J2000 | barycenter (0) | km, km/s | TDB, every minute (121 samples) | position and velocity |

One more response is not a Juno file: `sun-ecliptic-ssb-km-tdb.txt` (#82) is the Sun (10) from the barycenter (`500@0`, DE441) at the 13 flyby instants, listed under `references` in `queries.json`. The two #82 files were retrieved on 2026-12-14.

The first five are the #69 parser fixtures; the four marked #70 are the references for the [transformation checks](#validation). The parser checks confirm the following:

- [juno-earth-flyby-2013.csv](../test/fixtures/trajectory/juno-earth-flyby-2013.csv) is exactly the converter output for the first response, and every parsed value equals its Horizons number.
- The JD and ISO 8601 forms of the same Horizons table agree within 0.1 ms, in TDB and in UTC. Horizons prints Julian Dates to 10⁻⁹ d, about 86 µs.
- The km and au tables agree within 1 mm and 1 µm/s after conversion with the au and day stated in the Horizons output.
- Layout variants (line endings, byte-order mark, case, spacing, field and column order) give identical samples.
- Every error and warning code above is produced by at least one check.

The flyby's event geometry is validated in [Closest approach](#closest-approach) (#72).

## Transformation into the model frame

Issue #70. [src/trajectory-transform.mjs](../src/trajectory-transform.mjs) takes a parsed trajectory and gives its position in the model's frame at any instant inside its samples. It uses the same time-scale conversion and body ephemerides as the rest of the model. Like the parser, it is pure JavaScript with no imports and no rendering. The checks are in [scripts/verify-trajectory-transform.mjs](../scripts/verify-trajectory-transform.mjs), part of `pnpm test`.

**Status: pending maintainer review (scientific change).**

```js
import { prepareTrajectory } from './trajectory-transform.mjs';
const { trajectory, errors } = prepareTrajectory(parseTrajectory(text), eph); // eph: loadEphemerides()
const p = trajectory.at(jdTdb);          // or trajectory.atUnixMs(simulationMs)
// p = { r: [x, y, z] | null, mode: 'sample' | 'interpolated' | 'out-of-range', jdTdb, sample?, between? }
```

`prepareTrajectory(parsed, eph)` returns `{ trajectory, errors }`. When `errors` is not empty, `trajectory` is `null` and nothing may be drawn. The trajectory has `startJdTdb` and `stopJdTdb` (the first and last sample, in TDB), `samples` (each converted sample: `line`, `timeText`, `jdTdb`, and `r` and `v` in au and au/d on ecliptic axes, still relative to the stated origin), `interpolation` (the method below), `originSource` (where the origin's position comes from), and `frame`, `origin`, `unit` and `timeScale` of the output. The parsed input is not modified.

### Model frame

| Quantity | Model convention | Source |
| --- | --- | --- |
| Frame | Ecliptic of J2000.0 as Horizons defines it: X-Y plane at the IAU76 obliquity to the ICRF X-Y plane, X axis along ICRF X (`REF_PLANE=ECLIPTIC`, `REF_SYSTEM=ICRF`). The frame of every table in `data/horizons/`. | Horizons footer, below |
| Origin | The Sun's center (NAIF 10), the scene origin. The planets are tabulated from `500@10`. | [data/horizons/PROVENANCE.md](../data/horizons/PROVENANCE.md) |
| Unit | au | |
| Time scale | TDB, as a Julian Date. The UTC simulation clock is converted with `createTimeScale` in [src/ephemeris.mjs](../src/ephemeris.mjs). | |

`trajectory.at(jdTdb)` takes the same TDB Julian Date that the bodies' `stateAt(jdTdb)` takes, so the trajectory and the bodies are evaluated at the same instant. `trajectory.atUnixMs(ms)` converts a UTC simulation instant first, exactly as the app does for the bodies. Mapping to scene axes (`toScene`) and scene units stays with the renderer (#71).

### Time scale

- `TIME_SCALE: TDB`: sample times are used as given.
- `TIME_SCALE: UTC`: each sample's UTC instant is converted to TDB with the model's own conversion, `createTimeScale` in `src/ephemeris.mjs`. It uses the NAIF leapseconds kernel `naif0012.tls` (TAI − UTC table, TT − TAI = 32.184 s, and the kernel's TDB − TT periodic term). `scripts/verify-accuracy.mjs` checks that TDB − UTC matches Horizons within 1 ms. Interpolation then runs in TDB. UTC times before 1972-01-01, the start of the leap-second table, are refused.

### Units

Positions in km are divided by 1 au = 149 597 870.700 km. Velocities in km/s are multiplied by 86 400 s/d and divided by the same au. Velocities in km/d are divided by the au. These values are printed in the Horizons output, `Symbol meaning [1 au= 149597870.700 km, 1 day= 86400.0 s]` (for example in `juno-icrf-sun-au-tdb.txt`, retrieved 2026-12-12). [SOLAR-SYSTEM-MODEL.md](../../../SOLAR-SYSTEM-MODEL.md#verified-position-accuracy) uses the same value. The checks read both values from every stored au response and compare them with the constants.

### Frame

`ECLIPJ2000` samples are already in the model frame. `ICRF` samples are rotated about the ICRF X axis by the obliquity ε:

```text
x_ecl = x
y_ecl =  cos ε · y + sin ε · z
z_ecl = −sin ε · y + cos ε · z        ε = 84381.448″
```

The value and the definition of the axes come from the footer of every Horizons ecliptic vector table: "Ecliptic at the standard reference epoch … X-Y plane: adopted Earth orbital plane at the reference epoch. Note: IAU76 obliquity of 84381.448 arcseconds wrt ICRF X-Y plane. X-axis: ICRF". The source is `test/fixtures/trajectory/horizons/juno-ecliptic-sun-km-tdb.txt`, retrieved 2026-12-12 from `https://ssd.jpl.nasa.gov/api/horizons.api` (the exact query is in `queries.json`). The checks read the value from each stored ecliptic response. This is the Horizons ecliptic, defined from the ICRF. It is not the SPICE `ECLIPJ2000` frame, which is defined from J2000 (EME2000), a frame that differs from the ICRF by a small frame bias.

Velocities are rotated in the same way.

### Origin

Samples stay relative to the stated origin. When the trajectory is evaluated, the origin's position from the model, at the same TDB instant, is added. The scene's positions do not depend on where that sum is formed. But a file's motion relative to its own origin (the flyby hyperbola of a geocentric file) is what the samples describe, so it is interpolated before the origin's motion is added.

| `ORIGIN` | Handling |
| --- | --- |
| `10` Sun center | Nothing is added: this is the scene origin. Accepted at any date, because no model ephemeris is needed. Bodies outside their coverage are still labeled approximate by the model. |
| `399` Earth center | The model's Earth ephemeris is added (Horizons 399 from `500@10`, DE441, 4-day table with cubic Hermite interpolation). Accepted only when every sample is inside that table's coverage, 2000-01-01 to 2031-01-01 TDB. Outside it, the model's Earth is an unvalidated two-body extrapolation, so the file is refused (`origin-outside-coverage`). |
| `0` Solar System barycenter | The model's table of the Sun about the barycenter is subtracted: scene position = sample − (Sun from barycenter). The table is Horizons Sun (10) from `500@0`, DE441, ecliptic J2000, every 10 days, with cubic Hermite interpolation ([data/horizons/sun-ssb.json](../data/horizons/sun-ssb.json), listed under `origins` in the manifest and in [PROVENANCE.md](../data/horizons/PROVENANCE.md); issue #82). It is not a scene body. Accepted only when every sample is inside its coverage, 2000-01-01 to 2031-01-01 TDB; it is never extrapolated, so other dates are refused (`origin-outside-coverage`). |

The 10-day step of the Sun-from-barycenter table was chosen by measurement (2026-12-14). The 1-day Horizons table of the same quantity over the whole coverage (query in the header of [scripts/fetch-horizons.mjs](../scripts/fetch-horizons.mjs)) was compared with cubic Hermite interpolation of its every n-th row at the rows in between:

| Step | 2 d | 4 d | 5 d | 8 d | 10 d | 16 d | 20 d | 30 d |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Largest error, 2000–2031 | 0.06 m | 0.98 m | 2.2 m | 15.2 m | 36.1 m | 209 m | 479 m | 1.9 km |

The Sun moves at most 1 378 285 km from the barycenter and at most 15.9 m/s in this period, so a 10-day table (1 134 rows) keeps the error well below the other errors of an imported trajectory. The tolerance is 100 m, about 3 × the measured 36.1 m.

**Horizons' own barycenter for spacecraft.** Horizons gives a spacecraft relative to the Sun or the Earth with the planetary positions of the spacecraft's trajectory kernel (`{source: Juno_merged}` in the response header), but relative to the barycenter with DE441 (`{source: DE441}`). The two need not agree. For Juno at its 2013 Earth flyby, the Juno file from the barycenter, minus Horizons' DE441 Sun, differs from the Juno file from the Sun by a constant 116.9 km (107.1, 43.8, −17.0 km, ecliptic J2000; 2026-12-14 data). The model moves a barycentric file with its DE441 Sun correctly (within 1 m of Horizons, below), so this offset is in the input, and the file's closest approach to the model's Earth is then 75.3 km and 9.4 s from the reference. For a spacecraft, export the file relative to the Sun (`500@10`) or the body it encounters when possible.

Consequence: for a geocentric file, the position relative to the model's Earth equals the file's geocentric sample exactly (within 1 m in the checks), whatever the model's Earth error. For a heliocentric file, the position relative to the model's Earth differs from the true geocentric position by the model's Earth error (13.0 km at the Juno flyby). This matters for the flyby event geometry (#72).

### Interpolation

`at(jdTdb)` returns one of three modes:

| `mode` | When | `r` |
| --- | --- | --- |
| `sample` | `jdTdb` is within 10⁻⁹ d (86 µs) of a sample time. Horizons prints Julian Dates to 10⁻⁹ d. | The sample, transformed. `sample` is its index. |
| `interpolated` | Between two samples. | Interpolated in the stated origin, then shifted. `between` gives the indices of the two samples. |
| `out-of-range` | Before the first sample, after the last, or not a finite number. | `null`. Nothing is extrapolated. |

The method is fixed by the file and reported as `trajectory.interpolation`:

- **`cubic-hermite`** (the file has velocities): on each interval [t₀, t₁] with h = t₁ − t₀ and s = (t − t₀)/h, r(t) = h₀₀(s) r₀ + h₁₀(s) h v₀ + h₀₁(s) r₁ + h₁₁(s) h v₁. The Hermite basis is h₀₀ = 2s³ − 3s² + 1, h₁₀ = s³ − 2s² + s, h₀₁ = −2s³ + 3s², h₁₁ = s³ − s². Each interval has its own h, so the spacing may vary. The curve passes through every sample with the stated velocity there. This is the method the model uses for its body tables.
- **`cubic-lagrange`** (positions only): the cubic polynomial through four samples, the two on each side of the interval. Near the ends of the file, the four are taken inside the file instead, so nothing is extrapolated. Files with two or three samples use the line or parabola through them. The curve passes through every sample and is continuous, but its slope can jump at a sample.
- **`none`** (one sample): only that instant is available.

`at()` does not return a velocity. Velocities are used only as interpolation input, and a transformed velocity has not been validated.

The interpolation error depends on how the sample spacing compares with how fast the trajectory curves. The importer cannot know it for an arbitrary file. Its measured size for the Juno flyby is given below. For an encounter, give samples densely around closest approach, or with velocities.

### Refusals

`errors` holds one `{ code, message }`. The `message` is written for the user.

| Code | Cause |
| --- | --- |
| `invalid-trajectory` | The parse result has errors or no samples. |
| `unsupported-origin` | An origin the model cannot evaluate: a body without a heliocentric body-center ephemeris in the model, or the Solar System barycenter (`0`) when the loaded model data have no table of the Sun about it. |
| `origin-outside-coverage` | Earth-centered or barycentric samples outside the coverage of the model's Earth table or of its Sun-from-barycenter table (both 2000-01-01 to 2031-01-01 TDB). |
| `time-scale-unavailable` | A UTC sample before 1972-01-01, the start of the model's leap-second table. |
| `non-monotonic-tdb` | Two samples are not in increasing order after conversion to TDB. This is a safeguard; a parsed file cannot produce it. |
| `unsupported-frame` | A frame other than `ECLIPJ2000` or `ICRF`. This is a safeguard; the parser accepts only those. |
| `unsupported-unit` | A unit other than those in the format. This is a safeguard. |
| `unsupported-time-scale` | A time scale other than `TDB` or `UTC`. This is a safeguard. |

### Validation

The fixtures are the Juno (NAIF −61) Horizons responses listed in [Test fixtures](#test-fixtures), covering 2013-10-09 18:20 to 20:20 around the Earth flyby. They were retrieved with `curl` on 2026-12-12, and every query URL is in `queries.json`. All of them come from the Horizons `Juno_merged` source. The checks convert each response with `scripts/horizons-to-trajectory.mjs` and parse it with `parseTrajectory`, as a user's file would be handled. They then transform it and compare the result with the heliocentric ecliptic km Horizons table. That table is already in the model frame, so only the km → au scaling is applied to it.

| Comparison | Measured (2026-12-12 data) | Tolerance | Why this tolerance |
| --- | --- | --- | --- |
| Heliocentric ICRF (au) vs heliocentric ecliptic (km) Horizons, at the 13 samples | 0.07 mm | 1 m | The same Horizons state in another frame and unit, printed to 16 significant digits. 1 m catches an obliquity error of about 2 µas or a wrong au. |
| Geocentric ecliptic (km and au) and geocentric ICRF (km), plus the model's Earth, vs heliocentric Horizons, at the samples | 12.99 km | 30 km | The difference is the model's Earth ephemeris error at these instants. The checks show this directly: it equals model Earth − Horizons Earth within 1 m, with Horizons Earth taken as heliocentric Juno − geocentric Juno. 30 km is the Earth tolerance of `scripts/verify-accuracy.mjs`. |
| Geocentric ecliptic in UTC, plus the model's Earth, vs the heliocentric Horizons UTC table, at the same instants | 12.98 km | 30 km | As above. The UTC samples are converted with the model's time scale. |
| Combinations with the same origin vs each other | below 1 m | 1 m | Frame and unit conversions only. |
| Horizons UTC states vs the Horizons TDB trajectory (1-minute table) at the model's TDB for each UTC instant, 12 instants | 3.1 m (0.08 ms along the track) | 100 m | 1 ms of TDB − UTC error, the verify-accuracy bound, moves Juno about 40 m. The rest of the margin covers the 1-minute table's own interpolation error. |
| Off-sample: 10-minute samples with velocities (cubic Hermite) vs Horizons every minute, 108 instants | 21.2 km, at 19:25 TDB | 40 km | About 2 × the measured value. Heliocentric ecliptic and ICRF give the same result. |
| Off-sample: geocentric 10-minute samples (ecliptic and ICRF), plus the model's Earth | 32.6 km | 70 km | Interpolation tolerance plus Earth tolerance (40 km + 30 km). |
| Off-sample: 10-minute samples, positions only (cubic Lagrange) | 105 km | 200 km | About 2 × the measured value. |
| Off-sample: 2-minute samples with velocities (every other row of the 1-minute table) at the odd minutes, 60 instants | 0.052 km | 100 m | The error falls about 400 times for a step 5 times shorter, close to the h⁴ scaling of cubic Hermite (625). |
| Model Sun from the barycenter vs Horizons (`horizons-origin-reference.json`), 11 instants including both ends of the coverage (#82, 2026-12-14 data) | 13.2 m | 100 m | About 3 × the 36.1 m measured off-grid over 2000–2031 (table above). |
| Barycentric files (10-minute positions and 1-minute states) moved to the Sun vs Horizons Juno − Sun, both from the DE441 barycenter, at the 13 flyby instants (`sun-ecliptic-ssb-km-tdb.txt`) | 0.64 m; velocity 0.016 mm/s | 100 m; 1 mm/s | The Sun-from-barycenter table tolerance. |
| Barycentric 1-minute file moved to the Sun vs the heliocentric 1-minute file | 116.9 km, constant within 0.20 m | constant within 100 m | Reported, not an error: the offset between Horizons' two Suns described in [Origin](#origin). |
| Off-sample: barycentric 10-minute positions (cubic Lagrange) vs the barycentric 1-minute states | 105 km | 200 km | The same interpolation as the heliocentric positions-only file. |

The interpolation error is concentrated around the Earth encounter. The checks print it at the midpoint of each 10-minute interval, with Juno's distance from the model's Earth. Of the 1-minute instants, the one closest to Earth is 19:23 TDB, about 6 950 km from Earth's center. With Hermite interpolation, the error at the midpoints more than 30 minutes from that instant is below 0.3 km. It is 2.1 km and 10.7 km on the two intervals before it, and 21.2 km and 5.0 km on the two after it. The closest-approach time and distance themselves are computed and validated in [Closest approach](#closest-approach).

**Validated range.** Juno over 2013-10-09 18:20 to 20:20 TDB, at the sample spacings above, within the model's Earth coverage. The tolerances apply only to these data. They are interpolation and model-ephemeris bounds for visual placement and for the later event check (#72), not navigation accuracy. Barycentric and Earth-centered files outside 2000–2031 are refused rather than approximated. Barycentric files are validated for the transform only; the offset of Horizons' barycenter for spacecraft (see [Origin](#origin)) is a property of the input.

## Loading a trajectory in the model

Issue #71. A file in the format above is loaded in the Solar System model and shown against the moving bodies, in both skins. The loader is in [src/commands.mjs](../src/commands.mjs) (`loadTrajectory`, shared by every route below) and the scene objects and their text in [src/trajectory-layer.mjs](../src/trajectory-layer.mjs). The checks are in [scripts/verify-commands.mjs](../scripts/verify-commands.mjs), part of `pnpm test`.

**Status: pending maintainer review (visible model change).**

### How to load a file

All routes end in the same function, so they give the same result.

| Route | How |
| --- | --- |
| Terminal | Type `load xyz` and press Enter. A file picker opens; choose an `astra-trajectory/1` file (`.csv` or `.txt`). The answer is printed when the file has been read. |
| Simulation panel | **Load file…** under *Trajectory* (both skins). |
| Example | **Load example** in the panel loads [data/trajectories/juno-earth-flyby-2013.csv](../data/trajectories/juno-earth-flyby-2013.csv), an exact copy of the #69 fixture: Juno (NAIF −61) over its Earth flyby, 2013-10-09 18:20 to 20:20 TDB, every 10 minutes, Earth-centered, ecliptic J2000, km and km/s, from the JPL Horizons API (`Juno_merged`), retrieved 2026-12-12. The query URL is in the file. The checks confirm that the copy equals the fixture. |
| Link | `?trajectory=<path>` loads a file from the same site when the page opens, for tests and demos, for example `/app/solarsystem?mode=scientific&date=2013-10-09T19:20&body=Juno&trajectory=/data/trajectories/juno-earth-flyby-2013.csv`. The path is resolved against the page. Another origin is refused, and so is a redirect to one. `body=` selects the imported object once it is loaded. |

The file is read in the browser. Nothing is uploaded. Files over 20 million characters are refused. The ephemerides must have finished loading first; otherwise the loader says so and adds nothing.

One trajectory is loaded at a time. Loading another file replaces it, and if it was selected, the new one is selected. `unload` in the terminal, or **Remove** in the panel, removes it. A file with errors adds nothing and leaves an already loaded trajectory as it was.

### Terminal commands

| Command | With the imported object |
| --- | --- |
| `load xyz` | Opens the file picker and loads the file. The name is kept from the original terminal. |
| `unload` | Removes the imported trajectory and deselects it if it was selected. |
| `goto <name>`, `jump to <name>`, `target <name>` | Work as for a body. The answer says "(imported trajectory)", and adds "no data at this time" when the simulation time is outside the samples; the object then stays at the nearer end of its samples. |
| `hide <name>`, `show <name>` | Hide or show the path and the marker together. |
| `view <name> from <object>` | Refused: a trajectory point has no disk or phase. |
| `view <object> from <name>` | Puts the camera at the trajectory's position at the simulation time, aimed at the object, and reports the object's phase angle seen from there (issue #192). |
| `link`, **Copy scene link** | Include `trajectory=` and select it with `body=` when it was loaded from a path on this site. A file from the picker cannot be reopened from a link, so the link leaves it out. |

`<name>` is one word made from `OBJECT_NAME` without its parenthesized part (`Juno (spacecraft)` → `Juno`), with words joined by hyphens. If `OBJECT_NAME` and `OBJECT_ID` are both missing, the file name is used. If the name is already taken by a scene object, `-imported` is added. The load answer gives the name.

### What is shown

- **Path** (orange): the trajectory between its first and last sample, in the scene's Sun-centered frame and the scene's scale (1 au = 117 274 scene units, as for the bodies; axes mapped with `toScene` in [src/ephemeris.mjs](../src/ephemeris.mjs)). Each point is evaluated with `trajectory.at()` at its own instant, so an Earth-centered file includes the model's Earth at that instant. Between samples, the path follows the trajectory's interpolation at up to 32 points per interval. Bodies move meanwhile, so the path of a flyby does not curve around the Earth as it is drawn at one instant. The marker and the Earth meet at the time of the encounter.
- **Samples**: a dot at every sample. The first sample is green and the last red, each with a label.
- **Marker** (white, labeled "*name* · imported"): the position at the simulation time, from `trajectory.atUnixMs()` with the same UTC → TDB conversion as the bodies, updated every frame. It moves with the bodies when the clock runs or steps. Outside the sample range it is hidden, and the panel says the trajectory has no data at that time. Nothing is extrapolated.
- Path, dots and marker are unlit display aids with a fixed size on screen. Geometry is stored relative to the first sample, so vertex precision does not depend on the distance from the Sun.

The panel's *Trajectory* section, in both skins:

| Skin | Shows |
| --- | --- |
| Normal | One line: "*name* · imported: shown at the simulation time", or "no data at this time" with the sample range. |
| Scientific | Object name and NAIF ID, file name and terminal name; the file's frame, origin, time scale and time format, units and correction; source, retrieval date and a link to the source URL; the number of samples and their range in TDB and UTC; the interpolation method and the origin's model ephemeris; whether the current point is a sample (number and line) or interpolated (between which samples), or that there is no data; and the position in au (ecliptic J2000, from the Sun's center) with its TDB Julian Date. When the imported object is selected, the body data, frame and lighting lines describe it instead of a body. |
| Both | The errors of a refused file with their line numbers, and the warnings of the loaded file (up to 10 of each, then a count). |

The `date` command adds the trajectory's status at the new time. A selected trajectory stays selected when switching skins, and the camera and simulation time are kept.

### Checks

`scripts/verify-commands.mjs` loads the fixture through a stubbed file source and the real ephemerides in `data/horizons/`:

- Loading a valid fixture adds only the path and the object, and does not move the camera, the clock or the selection. It marks the first and last samples and draws 13 sample dots.
- At the first and last sample the marker is in `sample` mode. Between them it is interpolated, and one second outside it is hidden with "no data". Its scene position is `toScene(at(jd).r)` × the scene scale, and the reported frame, origin, units, sample range and interpolation match the file.
- A file with parser errors, and a file the transform refuses (barycentric samples after 2031), add nothing and report every error. An already loaded trajectory stays.
- Warnings are reported. Reloading replaces the object, `unload` removes it and deselects it, and a dismissed picker changes nothing.
- `goto`, `jump to`, `target`, `hide`, `show` and `view` behave as above. The panel control and `load xyz` give the same scene state. The bundled example equals the fixture. `?trajectory=` refuses another origin. Typing `load xyz` prints the answer and then the prompt. Switching skins keeps the selection, camera and time.
- Every existing command answers as before.

### Browser check

Run on 2026-12-12 in headless Chromium (SwiftShader WebGL), with the source modules served directly; Netlify builds the deployed bundle. These screenshots are in [docs/trajectory/](trajectory/):

- [example-scientific.jpg](trajectory/example-scientific.jpg) and [example-normal.jpg](trajectory/example-normal.jpg): the documented link (`?mode=scientific&date=2013-10-09T18:50&body=Juno&trajectory=/data/trajectories/juno-earth-flyby-2013.csv`), with the clock held. They show Earth, the path with its sample dots, the first sample in green and the labeled marker. Switching to Normal left the selected object, camera position and target, zoom and simulation time identical (compared through `SceneState()`).
- [no-data-normal-panel.jpg](trajectory/no-data-normal-panel.jpg): `date 2013-10-09T18:18:00`, before the first sample. The marker is hidden and the panel says there is no data at this time.
- [invalid-file-scientific-panel.jpg](trajectory/invalid-file-scientific-panel.jpg): a file with two errors loaded with **Load file…**. Its errors are listed with line numbers, and the loaded trajectory is unchanged.

Stepping the Scientific clock by 1 s from 18:18:50 UTC showed "no data" up to the first sample (18:18:52.817 UTC = 18:20:00 TDB), then "interpolated between sample 1 and sample 2". From 20:19:58 TDB it showed "interpolated between samples 12 and 13", "sample 13 of 13 (line 28)" at 20:20:00 TDB, and then "no data". At 19:23 TDB, seen from where `goto Juno` places the camera, Juno is behind Earth's unlit night side. The path and marker are then hidden by the planet, as expected, while their labels stay visible.

## Closest approach

Issue #72. [src/closest-approach.mjs](../src/closest-approach.mjs) finds the closest approach of an imported trajectory to a body over the trajectory's samples. It gives the time in TDB and UTC, the distance from the body's center, the altitude above the body's mean radius, and the relative speed when the file has velocities. It is pure JavaScript, like the parser and the transform. The checks are in [scripts/verify-closest-approach.mjs](../scripts/verify-closest-approach.mjs), part of `pnpm test`.

**Status: pending maintainer review (scientific claim).**

```js
import { closestApproach } from './closest-approach.mjs';
const c = closestApproach(trajectory, eph, 'Earth');   // trajectory: prepareTrajectory().trajectory
// c = { ok: true, result: { jdTdb, utcMs, distanceKm, altitudeKm, speedKmS, mode, between, interpolation, atBoundary, ... } }
//   or { ok: false, error: { code, message } }
```

### Method and numerical tolerance

1. **Search.** The distance between the trajectory (`trajectory.at()`, the [interpolation](#interpolation) of the file) and the body's center (the model ephemeris, at the same TDB instant) is evaluated at every sample and at 15 evenly spaced instants inside each sample interval. A file with more than about 6 000 samples gets fewer points per interval (100 000 evaluations at most).
2. **Refinement.** A golden-section search for the minimum runs on the interpolant, between the grid points on either side of the smallest distance, until the bracket is shorter than **1 ms**. That is the numerical tolerance in time. Near a minimum the distance changes with the square of the time offset, so its numerical error is below 1 mm at flyby speeds.
3. **Values.** Time: TDB Julian Date, and UTC with the model's time scale (`tdbJdToUtcMs` in [src/ephemeris.mjs](../src/ephemeris.mjs)). Distance: from the body's center, in km (1 au = 149 597 870.700 km). Altitude: distance minus the body's mean radius. Relative speed: the time derivative of the cubic Hermite interpolant plus the origin body's model velocity, minus the target body's model velocity. A positions-only file has no relative speed, because its Lagrange interpolant's slope can jump at a sample.

The result is the closest approach of the *interpolated* trajectory. The interpolation error relative to the real trajectory depends on the file's sampling and is not included in the 1 ms. It is measured below for the validated event. Nothing is extrapolated. If the smallest distance is at the first or last sample (`atBoundary`), the readout says that the real closest approach may be outside the file. If the distance has several local minima within the samples, the smallest is given and the count is reported.

### Bodies and radii

`closest` measures from the point the model places for the body. It accepts only bodies whose center the model tabulates: Sun, Mercury, Venus, Earth, Moon (tabulated from the Earth, plus the model's Earth), Mars, Ceres, Vesta, Pluto (drawn at its own center since issue #140) and the asteroids and comets tabulated at their centers (`closest` with no body lists them). The Sun is at the scene origin at every date. For the others, every sample must be inside the body's ephemeris coverage (2000-01-01 to 2031-01-01 TDB); otherwise the result is refused (`body-outside-coverage`). Jupiter, Saturn, Uranus and Neptune are refused (`barycenter-body`), because the model places them at their system barycenters. Moons with approximate two-body orbits are refused too (`approximate-body`).

Mean radii are in [src/body-radii.mjs](../src/body-radii.mjs). Each is the "Vol. mean radius" (the radius of the sphere with the body's volume) from the JPL Horizons physical-data block, `https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND=%27<id>%27&OBJ_DATA=%27YES%27&MAKE_EPHEM=%27NO%27`, retrieved with `curl` on 2026-12-12. The verbatim responses are in `test/fixtures/trajectory/closest-approach/physical-<id>.txt`, and the checks compare every value with them.

| Body | Mean radius (km) | Horizons text |
| --- | --- | --- |
| Sun (10) | 695 700 | `Vol. mean radius, km  = 695700` |
| Mercury (199) | 2 439.4 ± 0.1 | `Vol. Mean Radius (km) =  2439.4+-0.1` |
| Venus (299) | 6 051.84 ± 0.01 | `Vol. Mean Radius (km) =  6051.84+-0.01` |
| Earth (399) | 6 371.01 ± 0.02 | `Vol. Mean Radius (km)    = 6371.01+-0.02` |
| Moon (301) | 1 737.53 ± 0.03 | `Vol. mean radius, km  = 1737.53+-0.03` |
| Mars (499) | 3 389.92 ± 0.04 | `Vol. mean radius (km) = 3389.92+-0.04` |

Ceres and Vesta get a distance without an altitude, because the model has no cited mean radius for them.

### In the model

| Where | What |
| --- | --- |
| Terminal, both skins | `closest <body>`, for example `closest Earth` (body names are case-insensitive). The answer gives the values below and ends with the `date` command of the event, to the second. It does not change the scene. Without an imported trajectory, a body, or ephemerides, it says why. |
| Simulation panel, Scientific skin | Under *Trajectory*: **Closest approach to** a body (the file's origin body by default), **Compute**, and **Go to event**, which sets the simulation clock to the event, to the millisecond in UTC. The readout gives the same lines as the terminal. It stays until another body is computed or the trajectory is replaced or removed. |

The readout lists the object and the sample range; the time in TDB and UTC with TDB − UTC and the TDB Julian Date; the distance from the center and the altitude above the mean radius with its value and source; the relative speed and the range rate; the interpolation used and the samples it lies between; whether the relative position comes straight from the file's samples (a file centered on the same body, where the model's ephemeris of that body cancels) or includes the model's ephemeris errors; and the method.

### Validated event: Juno Earth flyby, 2013-10-09

**Why this event.** The checks need a flyby inside the model's ephemeris coverage, with closest-approach time and altitude published by the mission agency, and a spacecraft ephemeris in JPL Horizons. Juno's Earth gravity assist meets all three. NASA publishes its time and altitude, and Horizons has Juno (−61, `Juno_merged`). It is also the trajectory used by the #69–#71 checks, so the event check goes through parser and transform paths that are already validated. At about 14.9 km/s relative to Earth and 561 km up, it tests the search and the interpolation hard.

**Published values** (retrieved with `curl` on 2026-12-12; quotes, URLs and roles in [juno-earth-flyby-2013-event.json](../test/fixtures/trajectory/closest-approach/juno-earth-flyby-2013-event.json)):

| Source | Text | Use |
| --- | --- | --- |
| NASA Planetary Data System Imaging Node (JPL), [Juno mission page](https://pds-imaging.jpl.nasa.gov/portal/juno_mission.html), stored as `pds-imaging-juno-mission.html` | "Juno made one Earth flyby on 9 October 2013 with a closest approach of about 559 km at 19:21 UT (3:21 p.m. EST)." | Reference. "EST" should read EDT; the UT value is used. |
| JPL news release [2012-291](https://www.jpl.nasa.gov/news/news.php?release=2012-291) (read through the [Internet Archive](https://web.archive.org/web/20131215061512/http://www.jpl.nasa.gov/news/news.php?release=2012-291), because jpl.nasa.gov answered HTTP 403 to `curl`) | "The closest approach to Earth, on Oct. 9, 2013, will occur when Juno is at an altitude of about 348 miles (560 kilometers)." | Context: a prediction from a year before. |
| JPL Juno Jupiter Orbit Insertion [press kit](https://www.jpl.nasa.gov/news/press_kits/juno/overview/) ([archived copy](https://web.archive.org/web/20161216124719/http://www.jpl.nasa.gov/news/press_kits/juno/overview/)) | "Closest approach to Earth occurred on Oct. 9, 2013, at an altitude of 310 miles (500 kilometers)." | Not used. It is 61.5 km below Horizons and about 60 km below the other two agency figures. Reported as a disagreement between agency sources. |

**Horizons data.** Both tables are Juno relative to Earth's center (`500@399`), ecliptic J2000, geometric, km and km/s, TDB. The exact queries are in the event file.

- `juno-ecliptic-earth-km-tdb-1min.txt`: every minute, 2013-10-09 18:20 to 20:20 TDB. It is converted by `scripts/horizons-to-trajectory.mjs` to [test/fixtures/trajectory/juno-earth-flyby-2013-1min.csv](../test/fixtures/trajectory/juno-earth-flyby-2013-1min.csv), 121 samples in the format above. That is the fixture, and it is bundled as [data/trajectories/juno-earth-flyby-2013-1min.csv](../data/trajectories/juno-earth-flyby-2013-1min.csv) (an exact copy, checked).
- `juno-ecliptic-earth-km-tdb-1s.txt`: the dense reference, every second from 19:15 to 19:30 TDB (`STEP_SIZE='900'`, 900 equal intervals), with TDB − UT (`VEC_DELTA_T=YES`).

**Horizons closest approach** (computed directly from the 1-second table, without the app's code): the parabola through the smallest geocentric distance and its two neighbours. The zero of the range rate r·v/|r| agrees with it to better than 1 ms. The result is **2013-10-09 19:22:32.0353 TDB**. With Horizons' TDB − UT of 67.182377 s, that is **19:21:24.853 UTC**. Distance **6 932.4926 km**, altitude above the mean radius **561.4826 km**, speed relative to Earth **14.93083 km/s**. These values are stored in the event file, and the checks recompute them.

**The app's path.** The checks read the 1-minute file with `parseTrajectory`, then `prepareTrajectory` and `closestApproach(…, 'Earth')`, exactly as `closest Earth` does after `load xyz`. They compare the result with the Horizons closest approach and with the published values:

| Comparison | Model result | Deviation | Tolerance | Why this tolerance |
| --- | --- | --- | --- | --- |
| (a) Time vs Horizons 1 s, TDB | 19:22:32.034 TDB | −1.0 ms | 10 ms | Cubic Hermite with a 1-minute step has about 3 m of position error near the encounter. The #70 checks measured 52 m at a 2-minute step, and the error scales with h⁴. Along a 14.9 km/s track that is a fraction of a millisecond. The tolerance is about 10 × the measured value, so it still catches a sampling or time-scale error. |
| (a) Time vs Horizons 1 s, UTC | 19:21:24.852 UTC | −1.0 ms | 10 ms | As above. The model's TDB − UTC is 67.182348 s and Horizons' TDB − UT is 67.182377 s, a 0.03 ms difference, within the 1 ms bound of `verify-accuracy.mjs`. |
| (a) Distance (and altitude) | 6 932.489 km (561.479 km) | −3.2 m | 10 m | About 3 × the measured value, which matches the expected Hermite error. |
| (a) Relative speed | 14.93080 km/s | −33 mm/s | 100 mm/s | About 3 × the measured value. This is the derivative of the interpolant, which is less accurate than its value. |
| (b) Time vs published "19:21 UT" | 19:21:24.852 UTC | 24.9 s after 19:21:00 | from 19:20:30 to 19:22:00 UTC | The page gives a minute, not a second, and does not say whether it is rounded (19:20:30–19:21:30) or truncated (19:21:00–19:22:00). The check accepts either reading. The model time is inside both. UT1 − UTC (below 0.9 s) and the 23 ms light time to Earth are negligible here. |
| (b) Altitude vs published "about 559 km" | 561.479 km | +2.48 km | 7.6 km | 0.5 km for rounding to the kilometre, plus 7.127 km because the page does not say which surface the altitude is measured from. The model uses Earth's mean radius (6 371.01 km). Measured from the equatorial radius (6 378.137 km), the same distance gives 554.35 km. Measured from the WGS-84 ellipsoid at the sub-spacecraft geocentric latitude of −34.2° (equatorial radius and flattening from the same Horizons response; J2000 equator, precession neglected), it gives 561.14 km. The published value lies between these readings. |

**Deviations reported** (`pnpm test` prints them):

- The published altitude, 559 km, is 2.5 km below the Horizons and model value above the mean radius (561.5 km), and 2.1 km below it above the ellipsoid (561.1 km). The 2012 prediction (560 km) is 1.5 km below. The press kit's 500 km is 61.5 km below and is not used.
- The published time, 19:21 UT, is consistent with 19:21:24.9 UTC under both readings of the minute.
- The model's time, distance and speed reproduce Horizons within 1.0 ms, 3.2 m and 33 mm/s with 1-minute samples.

The same flyby with other samplings and origins, as a user might load it:

| File | Deviation from the Horizons 1 s closest approach | Tolerance | Notes |
| --- | --- | --- | --- |
| Bundled example [juno-earth-flyby-2013.csv](../data/trajectories/juno-earth-flyby-2013.csv), 10-minute samples (**Load example**) | +4.03 s, −10.81 km, −0.072 km/s (altitude 550.7 km) | 8 s, 22 km, 0.15 km/s | About 2 × the measured values. The 10-minute interpolation error at the encounter (10.7 km and 21.2 km on the intervals around it, #70) dominates. This file is **not** validated against the published altitude: 550.7 km is 8.3 km from 559 km, outside the 7.6 km tolerance. Use the 1-minute file for the event. |
| The 1-minute file without velocities (cubic Lagrange) | −5.7 ms, −28 m; no relative speed | 20 ms, 100 m | About 3 × the measured values. |
| Horizons 1-minute heliocentric table (`juno-ecliptic-sun-km-tdb-1min.txt`, #70 fixture) against the model's Earth | −1.07 s, +3.68 km | 2.5 s, 30 km | The model's Earth ephemeris error enters (13 km at this time, #70). 30 km is the Earth tolerance of `verify-accuracy.mjs`, which is 2 s along the track. |
| Horizons 1-minute barycentric table (`juno-ecliptic-ssb-km-tdb-1min.txt`, #82 fixture) against the same table built from the heliocentric one shifted by Horizons' own Sun offset (116.9 km, see [Origin](#origin)) | −0.84 ms, −0.43 m | 2 ms, 5 m | Only the model's Sun-from-barycenter table error (0.64 m at these instants) and the averaging of the offset remain. Against the reference the result is −9.43 s and +75.3 km, the source offset plus the model's Earth error; this is reported, not checked. |

The checks also run the method on synthetic straight-line trajectories past the Sun. Both interpolations reproduce linear motion exactly, so the closest approach is known exactly; it is found within 2 ms and 1 mm. They check that a minimum after the last sample is flagged at that sample and not extrapolated, that the refusals above happen, and that the readout carries the same values as the result.

**Validated range.** One event: Juno's Earth flyby, closest approach at 2013-10-09 19:22:32 TDB. The validated input is the Earth-centered, ecliptic J2000, TDB, km and km/s file with 1-minute samples (cubic Hermite), with the tolerances in the tables above. They are interpolation and model bounds for inspecting a published flyby, not navigation accuracy. Other bodies, events and samplings use the same code but are not validated. Their accuracy depends on the sample spacing relative to the encounter speed, and, for a file centered on a body other than the target, on the model's ephemeris errors for both bodies.

### Browser check

Run on 2026-12-12 in headless Chromium (SwiftShader WebGL, Playwright). The model bundle was built with the project's Rollup and terser configuration into a temporary directory and served with `app/`, `css/`, `data/` and `docs/`; Netlify builds the deployed bundle. The page was opened with `?mode=scientific&date=2013-10-09T19:20&body=Juno&trajectory=/data/trajectories/juno-earth-flyby-2013-1min.csv`, and the clock was held:

- Scientific skin: `closest Earth`, typed in the terminal, printed the values above (19:22:32.034 TDB = 19:21:24.852 UTC, 6 932.489 km, 561.479 km, 14.9308 km/s, between samples 63 and 64). **Compute** in the panel showed the same lines. **Go to event** set the clock to 2013-10-09 19:21:24.852 UTC (19:22:32.034 TDB in the time-scale line), and the marker was interpolated between samples 63 and 64.
- Normal skin: switching to **Normal** left the selected object, camera position and target, zoom and simulation time identical (compared through `SceneState()`). `closest Earth` printed exactly the same answer. The panel readout is hidden in this skin.
- **Load example** (the 10-minute file) and then `closest Earth` gave 19:22:36.068 TDB = 19:21:28.886 UTC and 6 921.686 km (altitude 550.676 km): the coarse-sampling deviation listed above.

Screenshots: [closest-scientific.jpg](trajectory/closest-scientific.jpg), with the panel scrolled to the readout after **Go to event** and `goto Juno`, and [closest-normal.jpg](trajectory/closest-normal.jpg). At this instant Juno is behind Earth's unlit night side as seen from where `goto Juno` places the camera, so Earth looks black and the path is partly hidden. The only failed request was `/api/bibliography/juno`, the Netlify Function, which the static server does not run.

For an Earth-centered file, the optional `X_DISPLAY_PATH: earth-relative` extension anchors the path geometry to Earth's position at the current simulation time. Path vertices retain their Earth-relative ECLIPJ2000 coordinates. The spacecraft marker at time and the scientific calculations still use the model's Sun-centered coordinates. The Earth-centered path depicts the orbit relative to Earth in an inertial frame, so the moving Moon only lines up with Orion at the encounter's own time.
