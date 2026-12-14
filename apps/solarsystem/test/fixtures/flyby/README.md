# Apophis Earth flyby of 2029 (issue #133)

`apophis-geocentric-2029.txt` is a JPL Horizons response retrieved on 2026-12-14: geometric states
of `99942;` (Apophis, solution JPL#220) relative to Earth's center (`500@399`, DE441), ecliptic of
J2000.0, km and km/s, TDB, every minute from 2029-04-13 21:16 to 22:16. The query is on the
file's first line. The closest approach in it is at 21:46 TDB, 38,011 km from Earth's center.

`node scripts/verify-ephemeris.mjs` (check 5) compares the closest approach of the model's
Apophis and Earth tables with it.
