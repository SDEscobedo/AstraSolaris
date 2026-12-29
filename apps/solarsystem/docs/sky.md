# Celestial Sphere: sources, method and accuracy

The Celestial Sphere page (`app/gallery/sky.html`, issue #113) shows the sky from a chosen place on Earth at a chosen date and time. This page records where its stars come from, how their positions are computed, and how far they can be trusted.

## Star catalogue

- **Catalogue:** Hoffleit, D. and Warren, W. H., Jr., *The Bright Star Catalogue, 5th Revised Edition* (Yale University Observatory, 1991), CDS catalogue [V/50](https://cdsarc.cds.unistra.fr/viz-bin/cat/V/50).
- **Query:** `scripts/fetch-sky.mjs` asks VizieR for the columns HR, Name, HD, RAJ2000, DEJ2000, Vmag, pmRA, pmDE and SpType of every row. The CDS service sends catalogue requests to its mirror at `vizier.idia.ac.za`, and the query (`BSC_QUERY` in `scripts/bsc-catalogue.mjs`) goes there. The answer names CDS as publisher and the catalogue as "Bright Star Catalogue, 5th Revised Ed. (Hoffleit+, 1991)".
- **Stored answer:** the answer is kept unchanged, gzipped, as `test/fixtures/sky/bsc5-asu.tsv.gz`. `data/sky/bsc5.json` records its SHA-256, and `scripts/verify-sky.mjs` rebuilds the star list from it and compares.
- **Licence:** the answer gives `https://cds.unistra.fr/vizier-org/licences_vizier.html` as its licence. That page could not be read from the environment where the file was fetched, so its terms are not quoted here (see Open gaps).
- **Contents:** 9,110 rows, of which 14 have no position (the catalogue keeps their numbers for objects that are not stars). The other 9,096 are in `data/sky/bsc5.json`, with right ascension and declination in degrees (equinox J2000, epoch 2000.0, FK5), V magnitude, proper motion, the first letter of the spectral type, and the Flamsteed and Bayer designation.
- **Proper motion:** the column pmRA is applied as a motion along the sky (the RA rate times cos Dec). This is the reading this page assumes; a maintainer may want to confirm it against the catalogue's ReadMe, which could not be read here.
- **Names:** stars are named by their Bayer or Flamsteed designation from the catalogue (for example α CMa). Proper names such as Sirius are not shown, because the catalogue does not give them.

Update the file with `pnpm --filter @astra-solaris/solarsystem fetch:sky`, which also refreshes the Horizons reference below.

## From a catalogue position to the sky

`src/sky-coordinates.mjs` does the computation.

1. **Star direction.** The catalogue's right ascension and declination give a direction in the FK5 J2000 frame, used as the ICRF. Proper motion is added in a straight line from epoch 2000.0.
2. **Earth's orientation.** The page uses the IAU rotation model of Earth, of the kind that turns the other planets in the Solar System model (there the Earth itself has a more precise rotation, `earthToIcrfMatrix`): the pole's right ascension and declination and the prime meridian angle W in `data/orientation/iau-rotation.json` (IAU WGCCRE 2009 report, as compiled by NAIF in `pck00011.tpc`; see issue #116). The model's pole moves linearly with time, which carries the precession of Earth's axis, and W carries Earth's rotation. So the page needs no separate precession or sidereal-time formula.
3. **Time.** The UTC time is converted to TDB with the leap-second table and TDB − TT formula of the NAIF leapseconds kernel (`data/horizons/time-scale.json`), as everywhere else in the model. Before 1972 the table's first value is used.
4. **The place.** The place's geodetic latitude and east longitude give its east, north and up directions in Earth's frame. Azimuth is counted from north through east; altitude is the angle above the horizon.
5. **Local sidereal time.** The readout is the angle from the vernal equinox to the place's meridian, along the equator of date of the IAU model, with the equinox taken where that equator crosses the ecliptic of J2000.0. With no nutation in the model, this is a mean sidereal time.

## Accuracy

`scripts/verify-sky.mjs` compares the page's azimuth and altitude with JPL Horizons. For 5 places (Recife, Mauna Kea, Madrid, Tromsø and Sydney), 5 planets and 11 times from 1905 to 2099, it takes Horizons' astrometric ICRF direction of the planet, turns it into azimuth and altitude with the page's formulas, and measures the angle to Horizons' own apparent, airless azimuth and elevation (`test/fixtures/sky/horizons-altaz.json`, with each query).

| Dates | Largest difference from Horizons |
|---|---|
| 1905 to 2040 | 0.116° |
| 2075 to 2099 | 0.259° |
| Local sidereal time, all dates | 0.25° (1.0 minute of time) |

The differences come mostly from the IAU model of Earth, which has no nutation or polar motion and whose linear pole and rotation drift from Earth's true orientation. They grow with distance from the present. They also include the aberration of light, which Horizons' apparent positions contain and the page leaves out.

The page draws no atmospheric refraction. Near the horizon a real star appears higher than drawn.

Dates are limited to 1900–2100, the span over which this comparison was made.

## Display aids, not data

- Star colors only suggest the spectral class (first letter of the spectral type), and dot sizes only suggest the V magnitude.
- The ground hides what is below the horizon and can be switched off.
- The equatorial grid is drawn in the J2000 frame, not the frame of date.

## Open gaps

- The VizieR licence page (`https://cds.unistra.fr/vizier-org/licences_vizier.html`) and the catalogue's ReadMe could not be read from the environment where the data was fetched. A maintainer should read both and record the licence terms and the pmRA convention here.
- Constellation lines and proper star names are not drawn, because no cited source for them was used.
- The Sun, the Moon and the planets are not drawn.
