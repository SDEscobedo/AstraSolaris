# Trajectory import: input format

Issue #69, the first of four trajectory-import steps. Requirements: [Imported trajectories](../../../SOLAR-SYSTEM-MODEL.md#imported-trajectories). This page specifies version 1 of the `astra-trajectory` input format and what the importer does with each problem it finds. The parser is [src/trajectory.mjs](../src/trajectory.mjs) (`parseTrajectory`). It is pure JavaScript, with no Node, DOM or Three.js dependency, so the app and the Node checks use the same code. The checks are in [scripts/verify-trajectory.mjs](../scripts/verify-trajectory.mjs), part of `pnpm test`.

**Status: proposal, pending maintainer review.** Nothing is drawn yet. Frame and origin transforms into the model frame come in #70, the interface in #71. The terminal's `load xyz` command is unchanged and still answers "not implemented".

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
| `POSITION_UNITS` | `km`, `au` | Unit of `x`, `y`, `z`. The parser does not convert them. For conversion, #70 uses 1 au = 149 597 870.700 km, as stated in the Horizons output (`Symbol meaning [1 au= 149597870.700 km, 1 day= 86400.0 s]` in the fixture responses). |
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

[test/fixtures/trajectory/horizons/](../test/fixtures/trajectory/horizons/) holds five verbatim Horizons API responses for Juno (NAIF ID −61) over its Earth flyby, 2013-10-09 18:20 to 20:20, every 10 minutes. They were retrieved with `curl` on 2026-12-12. Their exact query URLs are in [queries.json](../test/fixtures/trajectory/horizons/queries.json):

| File | Frame | Origin | Units | Time scale | Columns |
| --- | --- | --- | --- | --- | --- |
| `juno-ecliptic-earth-km-tdb.txt` | ecliptic J2000 | Earth (399) | km, km/s | TDB | position and velocity |
| `juno-ecliptic-earth-au-tdb.txt` | ecliptic J2000 | Earth (399) | au, au/d | TDB | position and velocity |
| `juno-ecliptic-earth-km-utc.txt` | ecliptic J2000 | Earth (399) | km, km/s | UTC (`TIME_TYPE=UT`) | position and velocity |
| `juno-icrf-sun-au-tdb.txt` | ICRF | Sun (10) | au, au/d | TDB | position and velocity |
| `juno-ecliptic-ssb-km-tdb-positions.txt` | ecliptic J2000 | barycenter (0) | km | TDB | position only (`VEC_TABLE=1`) |

The checks confirm the following:

- [juno-earth-flyby-2013.csv](../test/fixtures/trajectory/juno-earth-flyby-2013.csv) is exactly the converter output for the first response, and every parsed value equals its Horizons number.
- The JD and ISO 8601 forms of the same Horizons table agree within 0.1 ms, in TDB and in UTC. Horizons prints Julian Dates to 10⁻⁹ d, about 86 µs.
- The km and au tables agree within 1 mm and 1 µm/s after conversion with the au and day stated in the Horizons output.
- Layout variants (line endings, byte-order mark, case, spacing, field and column order) give identical samples.
- Every error and warning code above is produced by at least one check.

The flyby's event geometry is not validated here. That is the goal of the later milestone in [PROJECT.md](../../../PROJECT.md#scientific-workflows).
