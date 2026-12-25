# Galilean moon ephemerides

## Source choice

Sources and terms checked on 2026-12-25.

| Candidate | Payload | Coverage | Comparison with Horizons |
| --- | --- | --- | --- |
| Lainey, Vienne and Duriez L1.2 | 84,384 bytes for the compact coefficient file and 24,999 bytes for the authors' Fortran evaluator | About 1140–2760 according to the evaluator. Observations used in the fit span 1891–2003. | At the three published test epochs in 2000–2031, differences were 58–104 km for Io, 19–137 km for Europa, 102–189 km for Ganymede and 144–181 km for Callisto. This spot check does not bound the intervening error. |
| JPL Horizons `jup365_merged` state tables | 2,903,423 bytes in base64 JSON, 2.16 MB with gzip | 2000-01-01 through 2031-01-01 TDB, inclusive | 4.48 km largest position difference in the off-grid fixture. |

The [authors' L1.2 distribution](https://ftp.imcce.fr/pub/ephem/satel/galilean/L1/L1.2/) has no explicit redistribution grant in the release materials reviewed. Use the numerical Horizons output with JPL attribution and the repository's MIT implementation. JPL describes the data as public domain in the [Solar System Dynamics FAQ](https://ssd.jpl.nasa.gov/faq.html). L1.2 code and coefficients are absent from the app.

The L1.2 spot check used the authors' [TestL1.2.res](https://ftp.imcce.fr/pub/ephem/satel/galilean/L1/L1.2/TestL1.2.res) at TT JD 2451545, 2456483 and 2461421. Rotate its J2000 equatorial XYZ about the x axis by the obliquity in `data/horizons/poles.json`. The comparison treats the same JD numbers as TDB. The TT–TDB difference at these dates is on the millisecond scale. The [Horizons query for Io](https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND=501&CENTER=500%40599&OBJ_DATA=NO&EPHEM_TYPE=VECTORS&REF_PLANE=ECLIPTIC&REF_SYSTEM=ICRF&VEC_TABLE=2&VEC_CORR=NONE&OUT_UNITS=AU-D&CSV_FORMAT=YES&TIME_TYPE=TDB&TLIST_TYPE=JD&TLIST=2451545.000+2456483.000+2461421.000) is repeated with target 502, 503 or 504 for the other moons.

## Model

The vectors are geometric, Jupiter-centered (`500@599`), in the ecliptic of J2000.0 (ICRF reference system), in au and au/day, at JD TDB epochs. The grid has steps of 6, 12, 24 and 24 hours for Io through Callisto, with padding at each coverage edge. Each sample stores XYZ followed by VX, VY and VZ as little-endian float32 values. The state evaluator interpolates position with a degree-seven Hermite polynomial through four nodes, constraining position and velocity at each. Velocity is its analytical derivative. Position and velocity match across the grid knots and at the transition to the approximate two-body extrapolation from the nearest coverage boundary. Keplerian GM comes from the recorded Horizons elements query for each moon.

Visible orbit lines are osculating ellipses refreshed as the moons move. The horizon for validated interpolation is the planetary table coverage. Jupiter's displayed center and the model's Sun direction use the Jupiter system barycenter.

## Checks

From this app, `node scripts/fetch-galilean.mjs` regenerates the tables and both fixtures. The flags `--reference` and `--contacts` refresh just the independent position/velocity fixture or the contact fixture, respectively. Exact queries, source identifiers and retrieval times are stored with the output. `node scripts/verify-galilean.mjs` checks 34 epochs per moon including both coverage boundaries. All epochs are off grid. The script also checks finite-difference velocities and continuity into extrapolation.

| Moon | Largest / median position error, km | Largest velocity error, km/s | Shadow transit Δ ingress / egress, s | Eclipse Δ ingress / egress, s |
| --- | ---: | ---: | ---: | ---: |
| Io | 1.610 / 0.777 | 0.000263 | −0.021 / +0.009 | +0.020 / +0.023 |
| Europa | 3.753 / 0.951 | 0.000287 | +0.013 / +0.006 | −0.042 / −0.092 |
| Ganymede | 4.475 / 1.853 | 0.000217 | +0.146 / +0.135 | −0.016 / −0.002 |
| Callisto | 2.103 / 1.115 | 0.000076 | −0.016 / −0.015 | +0.066 / +0.054 |

Contacts are first and last penumbral contact in the model's geometric convention. The reference uses a cubic Hermite interpolation of Horizons moon and Sun vectors bracketing each contact and the same geometry as the model. These are sampled differences, with no Earth observer light time applied. The geometry approximations are in [Lighting](lighting.md#shadows-between-jupiter-and-the-galilean-moons). The four state evaluations took approximately 0.5–0.9 µs per epoch in Node.js 22 after loading, excluding rendering.

Model UTC examples include Io and Europa shadow transits together on 2026-12-04 at 19:00, Io's half-sunlit center on 2026-12-05 at 18:20:24, and Io's shadow transit on 2004-01-01 at 14:30.
