# Physical data for drawn sizes (issue #127)

Stored JPL Horizons responses that give the radius at which the Solar System model draws each body
(`DRAWN_RADII` in [src/body-radii.mjs](../../../src/body-radii.mjs)). Retrieved with curl on
2026-12-14 from

    https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND='<id>'&OBJ_DATA='YES'&MAKE_EPHEM='NO'

with `<id>` 401 Phobos, 402 Deimos, 501 Io, 502 Europa, 503 Ganymede, 504 Callisto, 601 Mimas,
602 Enceladus, 603 Tethys, 604 Dione, 605 Rhea, 606 Titan, 607 Hyperion, 608 Iapetus, 701 to 705 (Ariel, Umbriel, Titania, Oberon, Miranda), 801 Triton, 505 Amalthea, 609 Phoebe, 808 Proteus, 802 Nereid, 514 Thebe, 506 Himalia, 610 Janus, 611 Epimetheus, 617 Pandora, 507 Elara, 508 Pasiphae, 509 Sinope, 510 Lysithea, 511 Carme, 512 Ananke, 513 Leda, 612 Helene, 613 Telesto, 614 Calypso, 805 Despina, 806 Galatea, 807 Larissa, 901 Charon, 999 Pluto, 920136199 (the primary-body record of Eris), and the
small-body records `1;` (Ceres, file physical-ceres.txt), `4;` (Vesta, physical-vesta.txt),
`2;` (Pallas), `10;` (Hygiea), `433;` (Eros), and `3;`, `16;`, `21;`, `243;`, `25143;`, `162173;`, `65803;` (Juno, Psyche, Lutetia, Ida, Itokawa, Ryugu, Didymos; files physical-<name>.txt). The comet nuclei come from `DES=1P;CAP;` (Halley), `DES=2P;CAP;` (Encke) and `DES=67P;CAP;` (67P), and `DES=9P;CAP;`, `DES=81P;CAP;`, `DES=19P;CAP;`, `DES=103P;CAP;`, `DES=46P;CAP;` and `DES=C/1995 O1;` (files physical-tempel1, -wild2, -borrelly, -hartley2, -wirtanen and -halebopp.txt).
Bennu's radius is read from
../gallery/horizons-101955-bennu.txt (issue #114).
On 2026-12-14 the records `136472;` (Makemake, physical-makemake.txt) and `136108;` (Haumea,
physical-haumea.txt), and `50000;` (Quaoar), `90482;` (Orcus), `90377;` (Sedna), `225088;` (Gonggong) and `486958;` (Arrokoth), files physical-<name>.txt, printed `RAD= n.a.`: the model draws them as markers, not to size. Varuna's radius comes from `20000;` (physical-varuna.txt). The Sun, planets and the Moon use the
responses in [../trajectory/closest-approach/](../trajectory/closest-approach/).
Issue #153: `951;` (Gaspra), `253;` (Mathilde), `2867;` (Steins), `5535;` (Annefrank), `152830;` (Dinkinesh), `15;` (Eunomia), `704;` (Interamnia), `511;` (Davida), `87;` (Sylvia), `65;` (Cybele) (files physical-<name>.txt).
Issue #154: `617;` (Patroclus), `624;` (Hektor), `3548;` (Eurybates), `15094;` (Polymele), `11351;` (Leucus), `21900;` (Orus), `2060;` (Chiron), `5145;` (Pholus), `10199;` (Chariklo) (files physical-<name>.txt).
Issue #155: `4179;` (Toutatis), `1620;` (Geographos), `1036;` (Ganymed), `1862;` (Apollo) (files physical-<name>.txt).
Issue #133: `99942;` (Apophis, physical-apophis.txt).
Issue #161: `DES=109P;CAP;` (physical-swifttuttle.txt), `DES=55P;CAP;` (physical-tempeltuttle.txt), `DES=21P;CAP;` (physical-giacobinizinner.txt).
`node scripts/verify-sizes.mjs` checks that each drawn radius is printed in its file.
Issue #141: Makemake and Haumea are drawn from published stellar-occultation results instead, stored as short excerpts
with the URL each was read from: `occultation-haumea.txt` (Ortiz et al. 2017, Nature 550, 219, read at
https://arxiv.org/pdf/2006.03113) and `occultation-makemake.txt` (Brown 2013, ApJL 767, L7, read at
https://arxiv.org/abs/1304.1041), retrieved on 2026-12-14.
