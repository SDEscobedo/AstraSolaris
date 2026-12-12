# Bundled trajectory examples

Files in the [astra-trajectory/1 format](../../docs/trajectory-import.md), loaded by **Load example** in the Solar System model's simulation panel or with `?trajectory=/data/trajectories/<file>`.

| File | Contents | Source |
| --- | --- | --- |
| `juno-earth-flyby-2013.csv` | Juno (NAIF −61), Earth flyby, 2013-10-09 18:20 to 20:20 TDB, 13 samples every 10 minutes, position and velocity, ecliptic J2000, Earth center (399), km and km/s, geometric | JPL Horizons API, target ephemeris `Juno_merged`, retrieved 2026-12-12. The exact query URL is in the file's `SOURCE_URL`. |
| `juno-earth-flyby-2013-1min.csv` | The same flyby and interval, 121 samples every minute, otherwise identical metadata. The validated closest-approach event (#72): `closest Earth` on this file is checked against Horizons and the published NASA values. | JPL Horizons API, `Juno_merged`, retrieved 2026-12-12; query in `SOURCE_URL`. |

`juno-earth-flyby-2013.csv` is an exact copy of [test/fixtures/trajectory/juno-earth-flyby-2013.csv](../../test/fixtures/trajectory/juno-earth-flyby-2013.csv), the #69 parser fixture. `scripts/verify-commands.mjs` checks that the two are identical. Update both together.

`juno-earth-flyby-2013-1min.csv` is an exact copy of [test/fixtures/trajectory/juno-earth-flyby-2013-1min.csv](../../test/fixtures/trajectory/juno-earth-flyby-2013-1min.csv), checked by `scripts/verify-closest-approach.mjs`. Open it with `?trajectory=/data/trajectories/juno-earth-flyby-2013-1min.csv`.
