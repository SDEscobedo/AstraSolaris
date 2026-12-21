# Bundled trajectory examples

Files in the [astra-trajectory/1 format](../../docs/trajectory-import.md), loaded by **Load example** in the Solar System model's simulation panel or with `?trajectory=/data/trajectories/<file>`, and orbital elements in the [astra-elements/1 format](../../docs/elements-import.md), propagated with the two-body model and loaded by **Example elements** or with `?elements=/data/trajectories/<file>`.

| File | Contents | Source |
| --- | --- | --- |
| `juno-earth-flyby-2013.csv` | Juno (NAIF −61), Earth flyby, 2013-10-09 18:20 to 20:20 TDB, 13 samples every 10 minutes, position and velocity, ecliptic J2000, Earth center (399), km and km/s, geometric | JPL Horizons API, target ephemeris `Juno_merged`, retrieved 2026-12-12. The exact query URL is in the file's `SOURCE_URL`. |
| `bennu-2021-01-01.elements` | 101955 Bennu (1999 RQ36), osculating heliocentric elements at 2021-01-01 00:00 TDB (JD 2459215.5), ecliptic J2000, Sun center (10), au and degrees, GM in au³/d². The model propagates them over 2020-09-23 to 2021-04-11 TDB, labeled propagated (two-body). | JPL Horizons API, `ORX_merged_DE424`, retrieved 2026-12-14; query in `SOURCE_URL`. |
| `juno-earth-flyby-2013-1min.csv` | The same flyby and interval, 121 samples every minute, otherwise identical metadata. The validated closest-approach event (#72): `closest Earth` on this file is checked against Horizons and the published NASA values. | JPL Horizons API, `Juno_merged`, retrieved 2026-12-12; query in `SOURCE_URL`. |

`juno-earth-flyby-2013.csv` is an exact copy of [test/fixtures/trajectory/juno-earth-flyby-2013.csv](../../test/fixtures/trajectory/juno-earth-flyby-2013.csv), the #69 parser fixture. `scripts/verify-commands.mjs` checks that the two are identical. Update both together.

`juno-earth-flyby-2013-1min.csv` is an exact copy of [test/fixtures/trajectory/juno-earth-flyby-2013-1min.csv](../../test/fixtures/trajectory/juno-earth-flyby-2013-1min.csv), checked by `scripts/verify-closest-approach.mjs`. Open it with `?trajectory=/data/trajectories/juno-earth-flyby-2013-1min.csv`.

`bennu-2021-01-01.elements` is an exact copy of [test/fixtures/elements/bennu-2021-01-01.elements](../../test/fixtures/elements/bennu-2021-01-01.elements), the #84 parser fixture and the #85 propagation input; `scripts/verify-commands.mjs` checks that the two are identical. Open it with `?mode=scientific&date=2021-01-01T00:00:00Z&elements=/data/trajectories/bennu-2021-01-01.elements`.
