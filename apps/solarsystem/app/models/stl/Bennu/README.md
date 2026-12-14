# Bennu shape model

`Asteroid_101955_Bennu.stl` is the file "Asteroid 101955 Bennu.stl" from NASA 3D Resources:

- Repository: https://github.com/nasa/NASA-3D-Resources
- Folder: `3D Printing/Asteroid 101955 Bennu`
- Commit: `11ebb4ee043715aefbba6aeec8a61746fad67fa7` (git blob `ff4aab9bcf602ed1c2423c1c2aaa6c333fa918dd`)
- Binary STL, 49,152 facets, 2,457,684 bytes, coordinates in kilometers.

The repository's README says these assets are "free and without copyright"; NASA's media usage
guidelines are at https://www.nasa.gov/nasa-brand-center/images-and-media.

This file replaces `Bogus_Bennu_Shape.STL`, an ASCII copy of the same geometry (same facet count and
bounds) that carried no credit. The Gallery page `app/gallery/bennu.html` scales the model so that
its volume-equivalent radius equals the radius JPL Horizons lists for Bennu; see
`src/bennu-facts.mjs` and `scripts/verify-bennu.mjs`.
