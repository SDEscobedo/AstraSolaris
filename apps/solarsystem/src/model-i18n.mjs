// Languages of the Solar System model's interface (issue #108, PROJECT.md "Languages").
//
// The page (app/solarsystem.html) is written in English. STATIC_ES gives the Spanish of each of
// its text nodes and attributes, keyed by the English text; localizeStatic() switches the page
// and back without a reload. Text the model sets while it runs comes from MESSAGES, keyed by id.
// Terminal commands and replies, and the generated scientific readouts (data source and frame
// of a body, lighting, trajectory and closest-approach details, script results, paper metadata)
// stay in English. scripts/verify-i18n.mjs checks that every string of the page has a Spanish
// entry and that MESSAGES has the same keys in both languages.
// Browser-safe: no optional chaining or nullish coalescing.

import { translate } from '../../../packages/shared/src/i18n.mjs';

export const STATIC_ES = {
  "Jupiter is flattened to its equatorial and polar radii. The Great Red Spot follows interpolated measurements from December 2000 to December 2025. Later positions are forecasts through June 2027. Outside those dates the spot follows System II at a fixed longitude. The clouds are a fixed image from 2000 shifted with the spot.": "Júpiter se representa achatado según sus radios ecuatorial y polar. La Gran Mancha Roja sigue mediciones interpoladas de diciembre de 2000 a diciembre de 2025. Las posiciones posteriores son pronósticos hasta junio de 2027. Fuera de esas fechas, la mancha sigue el Sistema II a una longitud fija. Las nubes son una imagen fija de 2000 que se desplaza con la mancha.",
  'Automatic': 'Automática',
  'Camera exposure': 'Exposición de la cámara',
  'Automatic is set for the day side of the body in view. For city lights, auroras, stars or an eclipsed Moon, move the slider to the right (EV about -3). A higher exposure value (EV) is a darker picture.': 'La automática se ajusta al lado diurno del cuerpo a la vista. Para ver luces de ciudades, auroras, estrellas o la Luna eclipsada, mueve el control a la derecha (EV de unos -3). Un valor de exposición (EV) más alto es una imagen más oscura.',
  'Camera exposure: brighter to the right': 'Exposición de la cámara: más clara a la derecha',
  '-Moon-': '-Luna-',
  '1 d': '1 d',
  '1 h': '1 h',
  '1 min': '1 min',
  '1 ms': '1 ms',
  '1 s': '1 s',
  '1 yr (365.25 d)': '1 año (365,25 d)',
  '30 d': '30 d',
  '; relevance notes by the Astra Solaris curators.': '; notas de relevancia de los curadores de Astra Solaris.',
  'Bibliography of the selected body': 'Bibliografía del cuerpo seleccionado',
  'Bibliography ·': 'Bibliografía ·',
  'Body for the closest approach': 'Cuerpo para el máximo acercamiento',
  'Clock:': 'Reloj:',
  "Closest approach of the imported trajectory to the body's center over its samples. Same as the terminal command: closest <body>": 'Máximo acercamiento de la trayectoria importada al centro del cuerpo dentro de sus muestras. Igual que el comando de terminal: closest <body>',
  'Closest approach to': 'Máximo acercamiento a',
  'Command terminal': 'Terminal de comandos',
  'Compute': 'Calcular',
  'Copies a link that opens this mode, the simulation time (UTC), the selected body and the language. The camera position is not included.': 'Copia un enlace que abre este modo, el tiempo de simulación (UTC), el cuerpo seleccionado y el idioma. La posición de la cámara no se incluye.',
  'Copy link': 'Copiar enlace',
  'Copy scene link': 'Copiar enlace de la escena',
  'Crossref': 'Crossref',
  'Curated so far:': 'Curados hasta ahora:',
  'Data provenance (queries, origins, retrieval date)': 'Procedencia de los datos (consultas, orígenes, fecha de obtención)',
  'Data, frame and approximations': 'Datos, marco de referencia y aproximaciones',
  'Date and time, YYYY-MM-DD hh:mm:ss.sss': 'Fecha y hora, AAAA-MM-DD hh:mm:ss.sss',
  'Galilean moons: JPL Horizons geometric states interpolated with four-node Hermite polynomials from 2000-01-01 to 2031-01-01 TDB. Off-grid position checks were within 6 km of Horizons. Outside coverage, positions are approximate two-body extrapolations.': 'Lunas galileanas: estados geométricos de JPL Horizons interpolados con polinomios de Hermite de cuatro nodos del 2000-01-01 al 2031-01-01 TDB. Las posiciones comprobadas entre muestras difirieron menos de 6 km de Horizons. Fuera de la cobertura, las posiciones se extrapolan con un modelo aproximado de dos cuerpos.',
  "Display approximations: none applied to size or distance (one scale factor for both; the model code has no enlargement or compression). Display only: orientation of bodies without an IAU rotation model (drawn unrotated), orbit lines (osculating ellipses), surface relief, Earth cloud layer, Sun glow. Lighting: every light at its real brightness (sunlight by the square of the distance, published albedos; 0.043 for comets without one), times one camera exposure, automatic or set by hand; what is too bright for it is white, as in a photograph. Lambertian shading (the Moon: the lunar-Lambert law), Saturn's rings shaded by a single-scattering model from the drawn image's opacity; shadows only for eclipses of Earth and the Moon (spheres; Earth's shadow on the Moon enlarged and reddened by its air), for Saturn and its rings (Saturn flattened, as drawn), of Titan, Rhea, Dione and Tethys on Saturn (spheres), and between Jupiter and its four Galilean moons. Earth's atmosphere: clear air computed at true scale, no weather or refraction.": 'Aproximaciones de visualización: ninguna en tamaños ni distancias (un mismo factor de escala para ambos; el código del modelo no amplía ni comprime). Solo visuales: orientación de los cuerpos sin modelo de rotación de la IAU (se dibujan sin girar), líneas de órbita (elipses osculadoras), relieve, capa de nubes de la Tierra y brillo del Sol. Iluminación: cada luz con su brillo real (la del Sol según el cuadrado de la distancia, albedos publicados; 0,043 para los cometas sin uno), por una sola exposición de la cámara, automática o fijada a mano; lo que es demasiado brillante para ella sale blanco, como en una fotografía. Sombreado lambertiano (la Luna: ley lunar-Lambert), anillos de Saturno sombreados con un modelo de dispersión simple a partir de la opacidad de la imagen dibujada; sombras solo en los eclipses de la Tierra y la Luna (esferas; la sombra de la Tierra sobre la Luna, ampliada y enrojecida por su aire), en Saturno y sus anillos (Saturno achatado, como se dibuja) y de Titán, Rea, Dione y Tetis sobre Saturno (esferas), y entre Júpiter y sus cuatro lunas galileanas. Atmósfera de la Tierra: aire limpio calculado a escala real, sin clima ni refracción.',
  'Earth': 'Tierra',
  'Europa': 'Europa',
  'Example elements': 'Elementos de ejemplo',
  'Format and method': 'Formato y método',
  'Surface maps: Ceres, Tethys, Pluto and the surface of Venus are spacecraft mosaics from USGS Astrogeology (black areas: no data; Venus: radar). Io, Europa, Ganymede and Callisto are in natural color, made here from calibrated Galileo and Voyager images, USGS mosaics and measured spectra (Madden and Kaltenegger 2018, CC BY 4.0); where there is no image they show the average of the surroundings. Mercury, Mars and the cloud bands of Venus and the giant planets are from Solar System Scope (CC BY 4.0, based on NASA data). The Moon is NASA\'s CGI Moon Kit color map of 2025 (Scientific Visualization Studio), from Lunar Reconnaissance Orbiter images with the effects of lighting removed; its exposure and white balance are adjusted. Phobos and Deimos are published shape models (DLR, Mars Express; P. Thomas, Viking) with USGS maps. Earth\'s day map is NASA\'s Blue Marble Next Generation (December 2004). The Sun under the solar filter is a STEREO and SDO synchronic map of 30 December 2011 (304 Å, SECCHI team, JHUAPL, NRL and JPL; CC BY 3.0). The sunspot filter draws the sunspot groups of the daily Solar Region Summary of NOAA and the U.S. Air Force for the simulation date (public domain): their positions and areas are data, the look of the spots is not. Earth\'s city lights are the mean brightness measured by the Suomi NPP satellite in 2024 (VIIRS, Annual VNL V2, Earth Observation Group, Payne Institute; CC BY 4.0), for every date, at their real brightness: far too faint to be seen beside the day side. Color and visible brightness use regional estimates of lamp spectra and historical lighting data. The stars are those of the Yale Bright Star Catalogue (CDS V/50), at their places and magnitudes. The magnetic activity that sets the auroras is the Kp index of GFZ Potsdam (CC BY 4.0). No source is recorded yet for Saturn\'s ring image or the Sun glow. Display aids, not data: Earth\'s clouds (one fixed pattern), Saturn\'s ring image, the Sun glow, lens flares and post-processing.': 'Mapas de superficie: Ceres, Tetis, Plutón y la superficie de Venus son mosaicos de naves espaciales de USGS Astrogeology (zonas negras: sin datos; Venus: radar). Ío, Europa, Ganímedes y Calisto están en color natural, hechos aquí con imágenes calibradas de Galileo y Voyager, mosaicos de USGS y espectros medidos (Madden y Kaltenegger 2018, CC BY 4.0); donde no hay imagen muestran el promedio de los alrededores. Mercurio, Marte y las bandas de nubes de Venus y de los planetas gigantes son de Solar System Scope (CC BY 4.0, basados en datos de la NASA). La Luna es el mapa de color de 2025 del CGI Moon Kit de la NASA (Scientific Visualization Studio), hecho con imágenes del Lunar Reconnaissance Orbiter sin los efectos de la iluminación; su exposición y su balance de blancos están ajustados. Fobos y Deimos son modelos de forma publicados (DLR, Mars Express; P. Thomas, Viking) con mapas de USGS. El mapa diurno de la Tierra es Blue Marble Next Generation de la NASA (diciembre de 2004). El Sol con el filtro solar es un mapa sincrónico de STEREO y SDO del 30 de diciembre de 2011 (304 Å, equipo SECCHI, JHUAPL, NRL y JPL; CC BY 3.0). El filtro de manchas solares dibuja los grupos de manchas del resumen diario de regiones solares de la NOAA y la Fuerza Aérea de EE. UU. para la fecha de la simulación (dominio público): sus posiciones y áreas son datos; el aspecto de las manchas, no. Las luces de las ciudades de la Tierra son el brillo medio medido por el satélite Suomi NPP en 2024 (VIIRS, Annual VNL V2, Earth Observation Group, Payne Institute; CC BY 4.0), para cualquier fecha, con su brillo real: demasiado tenue para verse junto al lado diurno. El color y el brillo visible usan estimaciones regionales de los espectros de las lámparas y datos históricos de iluminación. Las estrellas son las del Yale Bright Star Catalogue (CDS V/50), en sus posiciones y con sus magnitudes. La actividad magnética que determina las auroras es el índice Kp del GFZ de Potsdam (CC BY 4.0). Aún no consta la fuente de la imagen de los anillos de Saturno ni del brillo del Sol. Ayudas visuales, no datos: las nubes de la Tierra (un patrón fijo), la imagen de los anillos de Saturno, el brillo del Sol, los destellos de lente y el posprocesado.',
  'Sources and licences': 'Fuentes y licencias',
  'Frame: ecliptic of J2000.0 · origin: Sun center (Moon: Earth center) · units: au, au/day · time scale: TDB': 'Marco: eclíptica de J2000.0 · origen: centro del Sol (Luna: centro de la Tierra) · unidades: au, au/día · escala de tiempo: TDB',
  'Go to event': 'Ir al evento',
  'Help': 'Ayuda',
  'Hold': 'Detener',
  'Turn sound on': 'Activar el sonido',
  'Turn sound off': 'Quitar el sonido',
  "Sound of the launch, recorded by NASA's microphones, as loud and as late as it arrives at the camera": 'Sonido del lanzamiento, grabado por los micrófonos de la NASA, con la intensidad y el retraso con que llega a la cámara',
  "Imported trajectories are the user's data, labeled imported. They are placed with the documented transform into this frame and interpolated only between their samples; outside them the marker is hidden. Paths normally use the Sun-centered frame. Earth-relative paths follow Earth at the simulation time. Path, sample dots and marker are unlit display aids of fixed screen size. The closest approach is that of the interpolated trajectory to the body's model center (1 ms search tolerance); its accuracy depends on the file's sampling. It is validated only for the Juno Earth flyby of 2013-10-09 with 1-minute samples.": 'Las trayectorias importadas son datos del usuario, etiquetados como imported. Se colocan con la transformación documentada a este marco y se interpolan solo entre sus muestras; fuera de ellas el marcador se oculta. Las trayectorias normalmente usan el marco centrado en el Sol. Las trayectorias relativas a la Tierra siguen a la Tierra en el tiempo de simulación. Trayectoria, muestras y marcador son ayudas visuales sin iluminación y de tamaño fijo en pantalla. El máximo acercamiento es el de la trayectoria interpolada al centro del cuerpo en el modelo (tolerancia de búsqueda de 1 ms); su precisión depende del muestreo del archivo. Solo está validado para el sobrevuelo de la Tierra de Juno del 2013-10-09 con muestras de 1 minuto.',
  'Interface mode': 'Modo de interfaz',
  'JSON': 'JSON',
  'Jupiter': 'Júpiter',
  'More asteroids: Gaspra, Mathilde, Steins, Annefrank, Dinkinesh, Eunomia, Interamnia, Davida, Sylvia and Cybele. They are drawn as plain gray spheres with the radius Horizons gives; most of them are far from round.': 'Más asteroides: Gaspra, Matilde, Steins, Annefrank, Dinkinesh, Eunomia, Interamnia, Davida, Silvia y Cibeles. Se dibujan como esferas grises lisas con el radio que da Horizons; la mayoría están lejos de ser esféricos.',
  'Jupiter trojans, which share the orbit of Jupiter, 60 degrees ahead of it or behind it: Patroclus, Hektor, Eurybates, Polymele, Leucus and Orus. Centaurs, which cross the orbits of the giant planets: Chiron, Pholus and Chariklo. They are drawn the same way; Patroclus is a pair of bodies drawn at the orbit of the pair.': 'Troyanos de Júpiter, que comparten la órbita de Júpiter, 60 grados por delante o por detrás de él: Patroclo, Héctor, Euríbates, Polimela, Leuco y Orus. Centauros, que cruzan las órbitas de los planetas gigantes: Quirón, Folo y Cariclo. Se dibujan del mismo modo; Patroclo es un par de cuerpos y se dibuja en la órbita del par.',
  'Near-Earth asteroids, whose orbits come close to the orbit of Earth: Toutatis, Geographos, Ganymed and Apollo, with Eros, Itokawa, Ryugu, Didymos and Bennu above. They are drawn the same way; Apollo has a small moon and is drawn at the orbit of the pair.': 'Asteroides cercanos a la Tierra, cuyas órbitas se acercan a la órbita de la Tierra: Toutatis, Geographos, Ganymed y Apolo, además de Eros, Itokawa, Ryugu, Dídimo y Bennu, mencionados arriba. Se dibujan del mismo modo; Apolo tiene una pequeña luna y se dibuja en la órbita del par.',
  'Apophis, a near-Earth asteroid about 340 m across, passes 38,011 km from the center of Earth, about 31,600 km above its surface, on 13 April 2029 at 21:46 TDB. Its table has a point every 4 days, and a point every hour from 10 to 22 April 2029, so the model follows its path past Earth closely.': 'Apofis, un asteroide cercano a la Tierra de unos 340 m de diámetro, pasa a 38 011 km del centro de la Tierra, unos 31 600 km sobre su superficie, el 13 de abril de 2029 a las 21:46 TDB. Su tabla tiene un punto cada 4 días, y un punto cada hora del 10 al 22 de abril de 2029, de modo que el modelo sigue de cerca su paso junto a la Tierra.',
  'Vesta, Pallas, Hygiea, Juno, Psyche, Lutetia, Ida, Eros, Itokawa, Ryugu, Didymos and Bennu are drawn as plain gray spheres with the radius Horizons gives; most of them are far from round (the Gallery shows Bennu’s shape). Bodies this small are too small to see from the default goto distance.': 'Vesta, Palas, Higía, Juno, Psique, Lutecia, Ida, Eros, Itokawa, Ryugu, Dídimo y Bennu se dibujan como esferas grises lisas con el radio que da Horizons; la mayoría están lejos de ser esféricos (la Galería muestra la forma de Bennu). Cuerpos tan pequeños no se ven desde la distancia por defecto de goto.',
  'Comets Halley, Encke, 67P/Churyumov-Gerasimenko, 9P/Tempel 1, 81P/Wild 2, 19P/Borrelly, 103P/Hartley 2, 46P/Wirtanen, Hale-Bopp (C/1995 O1), and the parents of three meteor showers in the JPL list of meteor streams, 109P/Swift-Tuttle (Perseids), 55P/Tempel-Tuttle (Leonids) and 21P/Giacobini-Zinner (October Draconids): only the nucleus is drawn, as a plain gray sphere with the radius Horizons gives; comas and tails are not drawn. Horizons places each comet with one orbit solution at all dates, so its position is less certain far from the apparitions that solution was fitted to.': 'Cometas Halley, Encke, 67P/Churyumov-Gerasimenko, 9P/Tempel 1, 81P/Wild 2, 19P/Borrelly, 103P/Hartley 2, 46P/Wirtanen, Hale-Bopp (C/1995 O1) y los cometas de origen de tres lluvias de meteoros de la lista de corrientes de meteoros de JPL, 109P/Swift-Tuttle (Perseidas), 55P/Tempel-Tuttle (Leónidas) y 21P/Giacobini-Zinner (Dracónidas de octubre): solo se dibuja el núcleo, como una esfera gris lisa con el radio que da Horizons; no se dibujan comas ni colas. Horizons coloca cada cometa con una sola solución orbital en todas las fechas, así que su posición es menos segura lejos de los pasos para los que se ajustó esa solución.',
  'Eris is placed at the barycenter of Eris and Dysnomia and drawn as a plain gray sphere, since no map of its surface exists; Varuna is drawn the same way. Makemake and Haumea are drawn the same way, at sizes from published stellar occultations: Makemake at a radius of 715 km, and the elongated Haumea at 798 km, the radius of a sphere of the same volume. Quaoar, Orcus, Sedna, Gonggong and Arrokoth are drawn as gray wireframe markers: Horizons gives no radius for them, so a marker is not their size.': 'Eris se coloca en el baricentro de Eris y Disnomia y se dibuja como una esfera gris lisa, porque no existe un mapa de su superficie; Varuna se dibuja igual. Makemake y Haumea se dibujan igual, con tamaños de ocultaciones estelares publicadas: Makemake con un radio de 715 km, y Haumea, que es alargado, con 798 km, el radio de una esfera del mismo volumen. Quaoar, Orco, Sedna, Gonggong y Arrokoth se dibujan como marcadores grises de alambre: Horizons no da su radio, así que el marcador no es su tamaño.',
  'Jupiter, Saturn, Uranus and Neptune are placed at their system barycenters. Their body centers differ by up to about 1,700 km (Uranus). The moons of Jupiter, Saturn, Uranus and Neptune are placed about these barycenters, although their elements are relative to the planet’s center. Pluto and Charon are drawn about their common barycenter, which lies about 2,130 km from the center of Pluto, outside Pluto: the orbit line around the Sun is the barycenter’s, and Pluto and Charon each have their own orbit line about it.': 'Júpiter, Saturno, Urano y Neptuno se colocan en el baricentro de su sistema. El centro del cuerpo difiere hasta unos 1700 km (Urano). Las lunas de Júpiter, Saturno, Urano y Neptuno se colocan respecto a esos baricentros, aunque sus elementos son relativos al centro del planeta. Plutón y Caronte se dibujan alrededor de su baricentro común, que está a unos 2130 km del centro de Plutón, fuera de Plutón: la línea de la órbita alrededor del Sol es la del baricentro, y Plutón y Caronte tienen cada uno su propia línea de órbita alrededor de él.',
  'Language': 'Idioma',
  "Lighting: one point light at the Sun's center; no ambient or fill light.": 'Iluminación: una luz puntual en el centro del Sol; sin luz ambiental ni de relleno.',
  "Lighting: the Sun is the only light, a point light at its center. Day sides, terminators and phases follow the model positions at the simulation time and do not depend on the camera, zoom or mode. There is no ambient or fill light, so night sides are black, except for city lights, moonlight, auroras and airglow on Earth. Every light has its real brightness: sunlight weakens with the square of the distance, bodies have their published albedos, and the stars are those of a catalogue. One camera exposure is applied to the whole picture, as in a photograph. The automatic one suits the day side of the body in view; city lights, auroras, stars and the red Moon of an eclipse are far fainter and show when the exposure is raised by hand. Surfaces are shaded as matte (Lambertian), which is not the real photometry of the planets. The Moon follows a published law for its own surface (lunar-Lambert), so a full Moon is as bright at its edge as at its center; its brightness changes with its phase as measured. Saturn's rings are shaded with a single-scattering model: the lit face dims as the Sun gets lower, thick parts look dark from the unlit face and thin parts glow, and the rings go dark when the Sun is in the ring plane. Sunlight reflected by Saturn's lit side also lights the rings, so they stay faintly visible at the equinox. Their optical depth is read from the opacity of the drawn ring image, not measured. Eclipse shadows on Earth and the Moon are drawn from the bodies' positions and mean radii, with the Sun's finite size (umbra and penumbra), as spheres; eclipse times are not claimed. Earth's shadow on the Moon is slightly enlarged by its air, as in NASA's eclipse catalogues, and in a total lunar eclipse the Moon glows red with the sunlight that the air bends into the shadow (clear air, from a published model). Saturn's shadow on its rings is drawn the same way from the Sun's direction at the simulation time, with Saturn flattened as it is drawn, from its equatorial and polar radii. The planets other than Jupiter and Saturn are drawn as spheres of their mean radii. The rings' shadow on Saturn uses the rings' optical depth measured by Voyager 2 as a star passed behind them. The shadows of Titan, Rhea, Dione and Tethys on Saturn are drawn like the eclipse shadows, as spheres; Titan's includes its haze, which makes it about 14 % wider than its solid body (estimated from Cassini data); these moons follow approximate two-body orbits, so a shadow can be displaced by up to a few thousand kilometers and its times are not claimed. Io, Europa, Ganymede and Callisto cast shadows on Jupiter and pass through its shadow, with a penumbra. Mutual shadows between moons, other shadows and other transits are outside the model. The Sun's glow, corona and optional lens flares and post-processing are decorative. Earth's atmosphere is drawn at true scale: sunlight scattered by clear air, aerosols and ozone, computed for three colors with published coefficients. It has no weather or refraction, and the clouds are a fixed picture. Auroras form a ring around each magnetic pole, by day and by night, at their real brightness: far too faint to be seen with the exposure used for sunlit surfaces. The position, width and strength of the ovals come from a published model and the magnetic activity (Kp) measured at that time, and a typical quiet oval is drawn for times without a measurement. The shape and movement of the curtains are invented. Airglow: measured spectra with upper red emissions varying by local solar time and month. Airglow lights the ground and clouds. City lights also scatter in clear air. Twilight enhancements, dayglow, waves, starlight and zodiacal illumination of the surface are omitted.": 'Iluminación: el Sol es la única luz, una luz puntual en su centro. Los lados diurnos, los terminadores y las fases siguen las posiciones del modelo en el tiempo de simulación y no dependen de la cámara, el zoom ni el modo. No hay luz ambiental ni de relleno, así que los lados nocturnos son negros, salvo por las luces de las ciudades, la luz de la Luna, las auroras y la luminiscencia atmosférica en la Tierra. Cada luz tiene su brillo real: la luz del Sol disminuye con el cuadrado de la distancia, los cuerpos tienen sus albedos publicados y las estrellas son las de un catálogo. Una sola exposición de la cámara se aplica a toda la imagen, como en una fotografía. La automática se ajusta al lado diurno del cuerpo a la vista; las luces de las ciudades, las auroras, las estrellas y la Luna roja de un eclipse son mucho más tenues y se ven al subir la exposición a mano. Las superficies se sombrean como mates (lambertianas), lo que no es la fotometría real de los planetas. La Luna sigue una ley publicada para su propia superficie (lunar-Lambert), así que la Luna llena es tan brillante en el borde como en el centro; su brillo cambia con la fase como se ha medido. Los anillos de Saturno se sombrean con un modelo de dispersión simple: la cara iluminada se oscurece a medida que baja el Sol, las partes gruesas se ven oscuras desde la cara no iluminada y las delgadas brillan, y los anillos se oscurecen cuando el Sol está en su plano. La luz del Sol que refleja el lado iluminado de Saturno también ilumina los anillos, así que siguen débilmente visibles en el equinoccio. Su profundidad óptica se toma de la opacidad de la imagen dibujada de los anillos, no está medida. Las sombras de los eclipses en la Tierra y la Luna se dibujan con las posiciones y los radios medios de los cuerpos y el tamaño finito del Sol (umbra y penumbra), como esferas; no se dan horas de eclipse. La sombra de la Tierra sobre la Luna es un poco mayor por su aire, como en los catálogos de eclipses de la NASA, y en un eclipse lunar total la Luna brilla roja con la luz del Sol que el aire desvía hacia la sombra (aire limpio, según un modelo publicado). La sombra de Saturno sobre sus anillos se dibuja del mismo modo, según la dirección del Sol en el tiempo de simulación, con Saturno achatado como se dibuja, según sus radios ecuatorial y polar. Los planetas salvo Júpiter y Saturno se dibujan como esferas de su radio medio. La sombra de los anillos sobre Saturno usa la profundidad óptica de los anillos medida por la Voyager 2 cuando una estrella pasó detrás de ellos. Las sombras de Titán, Rea, Dione y Tetis sobre Saturno se dibujan como las de los eclipses, con esferas; la de Titán incluye su neblina, que la hace un 14 % más ancha que su cuerpo sólido (estimado con datos de Cassini); estas lunas siguen órbitas aproximadas de dos cuerpos, así que una sombra puede estar desplazada hasta unos miles de kilómetros y no se dan sus horas. Ío, Europa, Ganímedes y Calisto proyectan sombras sobre Júpiter y atraviesan su sombra, con penumbra. El modelo excluye las sombras mutuas entre lunas, otras sombras y otros tránsitos. El resplandor y la corona del Sol, y los reflejos de lente y el posprocesado opcionales, son decorativos. La atmósfera de la Tierra se dibuja a escala real: la luz del Sol dispersada por aire limpio, aerosoles y ozono, calculada para tres colores con coeficientes publicados. No tiene clima ni refracción, y las nubes son una imagen fija. Las auroras forman un anillo alrededor de cada polo magnético, de día y de noche, con su brillo real: demasiado tenues para verse con la exposición usada para las superficies iluminadas por el Sol. La posición, el ancho y la intensidad de los óvalos vienen de un modelo publicado y de la actividad magnética (Kp) medida en ese momento, y cuando no hay medición se dibuja un óvalo tranquilo típico. La forma y el movimiento de las cortinas son inventados. Luminiscencia atmosférica: espectros medidos con emisiones rojas altas que varían según la hora solar local y el mes. Esta luz ilumina el suelo y las nubes. El aire limpio también dispersa la luz urbana. Se omiten los aumentos crepusculares, la luminiscencia diurna, las ondas y la iluminación de la superficie por luz estelar y zodiacal.',
  'Load an astra-trajectory/1 file (CSV with metadata header) or an astra-elements/1 file of orbital elements, propagated with a two-body model. Same as the terminal command: load xyz': 'Carga un archivo astra-trajectory/1 (CSV con encabezado de metadatos) o un archivo astra-elements/1 de elementos orbitales, propagado con un modelo de dos cuerpos. Igual que el comando de terminal: load xyz',
  'Go to Artemis II launch': 'Ir al lanzamiento de Artemis II',
  'View early Earth orbit': 'Ver la órbita terrestre inicial',
  'View Orion trajectory': 'Ver la trayectoria de Orion',
  'Loading Artemis II ascent…': 'Cargando el ascenso de Artemis II…',
  'NASA AROW position and attitude samples. Estimated tower departure. Booster paths after separation use a ballistic estimate.': 'Muestras de posición y orientación de NASA AROW. Salida de la torre estimada. Las trayectorias de los propulsores después de separarse se estiman con un modelo balístico.',
  'Artemis II ascent could not be loaded.': 'No se pudo cargar el ascenso de Artemis II.',
  'Load example': 'Cargar ejemplo',
  'Load file…': 'Cargar archivo…',
  'Loading JPL Horizons ephemeris…': 'Cargando efemérides de JPL Horizons…',
  'Loading position data…': 'Cargando datos de posición…',
  'Mars': 'Marte',
  'Mercury': 'Mercurio',
  'Mode': 'Modo',
  'Amalthea, Thebe, Himalia, Janus, Epimetheus, Pandora, Dione, Rhea, Titan, Hyperion, Iapetus, Phoebe, Miranda, Ariel, Umbriel, Titania, Oberon, Triton, Proteus, Nereid and Charon are drawn as plain spheres with the radius Horizons gives (for Janus, Epimetheus, Pandora, Miranda and Ariel, the sphere of the same volume). Amalthea, Hyperion and Proteus are irregular, and Hyperion’s rotation is chaotic; its two-body orbit is validated for about 67 days.': 'Amaltea, Tebe, Himalia, Jano, Epimeteo, Pandora, Dione, Rea, Titán, Hiperión, Jápeto, Febe, Miranda, Ariel, Umbriel, Titania, Oberón, Tritón, Proteo, Nereida y Caronte se dibujan como esferas lisas con el radio que da Horizons (para Jano, Epimeteo, Pandora, Miranda y Ariel, la esfera del mismo volumen). Amaltea, Hiperión y Proteo son irregulares, y la rotación de Hiperión es caótica; su órbita de dos cuerpos está validada durante unos 67 días.',
  'Jupiter’s outer moons Elara, Lysithea, Leda, Pasiphae, Sinope, Carme and Ananke are drawn the same way. The Sun bends these distant orbits, so their two-body orbits are validated only for about 18 days (Pasiphae) to 165 days (Carme). Pasiphae, Sinope, Carme and Ananke orbit Jupiter backwards: Horizons gives them inclinations of 147 to 163 degrees.': 'Las lunas exteriores de Júpiter Elara, Lisitea, Leda, Pasífae, Sinope, Carmé y Ananké se dibujan del mismo modo. El Sol curva estas órbitas lejanas, por lo que sus órbitas de dos cuerpos solo están validadas durante unos 18 días (Pasífae) a 165 días (Carmé). Pasífae, Sinope, Carmé y Ananké giran alrededor de Júpiter en sentido contrario: Horizons les da inclinaciones de 147 a 163 grados.',
  'Saturn’s small moons Helene, Telesto and Calypso travel in the orbits of larger moons: Helene in the orbit of Dione, Telesto and Calypso in the orbit of Tethys (Horizons gives them the same distance from Saturn). Neptune’s inner moons Despina, Galatea and Larissa are drawn the same way. Telesto and Calypso are drawn as the sphere of the same volume.': 'Las pequeñas lunas de Saturno Helena, Telesto y Calipso viajan en las órbitas de lunas mayores: Helena en la órbita de Dione, Telesto y Calipso en la órbita de Tetis (Horizons les da la misma distancia a Saturno). Las lunas interiores de Neptuno Despina, Galatea y Larisa se dibujan del mismo modo. Telesto y Calipso se dibujan como la esfera del mismo volumen.',
  "Moons of Mars, Jupiter, Saturn, Uranus, Neptune and Pluto: two-body orbits from Horizons elements at 2027-01-01 TDB, rotated to the ecliptic with the parent's pole as Horizons uses it. Each is validated (within 1 % of Horizons positions) only in a window around that date, from about 8 days for Pandora to at least 800 days for Deimos, Ganymede, Callisto, Dione, Rhea, Titan, Iapetus, Proteus, Nereid, Despina, Galatea, Larissa and Charon, and approximate at other dates; the status above says which applies now. The windows are listed in data/horizons/PROVENANCE.md.": 'Lunas de Marte, Júpiter, Saturno, Urano, Neptuno y Plutón: órbitas de dos cuerpos con elementos de Horizons en 2027-01-01 TDB, giradas a la eclíptica con el polo del planeta que usa Horizons. Cada una está validada (dentro del 1 % de las posiciones de Horizons) solo en una ventana alrededor de esa fecha, desde unos 8 días para Pandora hasta al menos 800 días para Deimos, Ganímedes, Calisto, Dione, Rea, Titán, Jápeto, Proteo, Nereida, Despina, Galatea, Larisa y Caronte, y es aproximada en otras fechas; el estado de arriba indica cuál aplica ahora. Las ventanas están en data/horizons/PROVENANCE.md.',
  'Neptune': 'Neptuno',
  'No imported trajectory.': 'Ninguna trayectoria importada.',
  'Normal': 'Normal',
  'Now': 'Ahora',
  "Opened with ?script=<path on this site>: a terminal script (.astra) or a module compiled by the terminal script compiler (.js). Each line runs through the terminal's commands, in order.": 'Abierto con ?script=<ruta en este sitio>: un script de terminal (.astra) o un módulo compilado por el compilador de scripts de la terminal (.js). Cada línea se ejecuta con los comandos de la terminal, en orden.',
  'The International Space Station is placed with the SGP4 orbit model and the current orbital elements that CelesTrak distributes, which the page downloads from celestrak.org. Near the date of the elements it agrees with JPL Horizons within 1 km, and after a week within about 7 km; an engine burn can add more. For past dates since its launch on 20 November 1998 it follows JPL Horizons, within about 3 km (20 km in its first days), and only the modules, trusses and solar arrays that were in orbit on the date are shown. Its 3D model is by NASA (IGOAL), reduced for the web, at true size, with the same side always to Earth; the solar arrays turn to face the Sun, though the real ones are sometimes parked or offset, and visiting ships are not shown.': 'La Estación Espacial Internacional se sitúa con el modelo orbital SGP4 y los elementos orbitales actuales que distribuye CelesTrak, que la página descarga de celestrak.org. Cerca de la fecha de los elementos coincide con JPL Horizons dentro de 1 km y, tras una semana, dentro de unos 7 km; un encendido de motores puede añadir más. En fechas pasadas, desde su lanzamiento el 20 de noviembre de 1998, sigue a JPL Horizons, dentro de unos 3 km (20 km en sus primeros días), y solo se muestran los módulos, vigas y paneles solares que estaban en órbita en esa fecha. Su modelo 3D es de la NASA (IGOAL), reducido para la web, a tamaño real y siempre con la misma cara hacia la Tierra; los paneles solares giran para mirar al Sol, aunque los reales a veces se dejan fijos o desviados, y no se muestran las naves visitantes.',
  '-ISS-': '-EEI-',
  'Orbit lines are osculating two-body ellipses drawn through each body (display aid).': 'Las líneas de órbita son elipses osculadoras de dos cuerpos que pasan por cada cuerpo (ayuda visual).',
  'Outside the covered dates, positions are an approximate two-body extrapolation and are labeled above.': 'Fuera de las fechas cubiertas, las posiciones son una extrapolación aproximada de dos cuerpos y se indican arriba.',
  'Phobos': 'Fobos',
  "Planets, dwarf planets, asteroids and comets: JPL Horizons geometric states relative to the Sun's center; the Moon relative to Earth's center. Ecliptic of J2000.0 frame, au and au/day, TDB. Cubic Hermite interpolation between samples.": 'Planetas, planetas enanos, asteroides y cometas: estados geométricos de JPL Horizons relativos al centro del Sol; la Luna, relativa al centro de la Tierra. Marco de la eclíptica de J2000.0, au y au/día, TDB. Interpolación cúbica de Hermite entre muestras.',
  'Remove': 'Quitar',
  'Remove the imported trajectory. Same as the terminal command: unload': 'Quita la trayectoria importada. Igual que el comando de terminal: unload',
  'Saturn': 'Saturno',
  'Scientific': 'Científico',
  'Script': 'Script',
  'Select Mars, Phobos, Jupiter or Europa to see papers linked to it.': 'Selecciona Marte, Fobos, Júpiter o Europa para ver los artículos relacionados.',
  'Select a body to see its data source and coverage.': 'Selecciona un cuerpo para ver la fuente y la cobertura de sus datos.',
  'Selected': 'Seleccionado',
  'Set': 'Fijar',
  'Set (UTC)': 'Fijar (UTC)',
  'Set the simulation time to the closest approach': 'Pone el tiempo de simulación en el máximo acercamiento',
  'Shareable link to this bibliography': 'Enlace para compartir esta bibliografía',
  'Simple exploration controls': 'Controles sencillos de exploración',
  'Simulation time': 'Tiempo de simulación',
  'Solar System [true scale]': 'Sistema Solar [escala real]',
  'Source query': 'Consulta de origen',
  "Spin axes and rotation come from the IAU rotation models (Archinal et al. 2018, compiled by NAIF in pck00011.tpc) for the Sun, the planets, the Moon, Pluto, Charon and 45 other moons, asteroids and comets: pole and prime meridian at the simulation time. Earth turns by its sidereal time about its pole of date (IAU 1976 precession, main nutation terms). The 16 checked against JPL Horizons agree within 0.01°. Earth is drawn as a spheroid with its equatorial and polar radii (6,378.137 and 6,356.752 km). Surface maps are placed with longitude 0 at their centre; that each map follows this is not yet checked. Bodies without an IAU model, such as most small moons and the objects beyond Neptune, are drawn unrotated. Time runs at the real-time rate; Hold stops every time-dependent part of the scene.": 'Los ejes y la rotación salen de los modelos de rotación de la IAU (Archinal et al. 2018, recopilados por NAIF en pck00011.tpc) para el Sol, los planetas, la Luna, Plutón, Caronte y otras 45 lunas, asteroides y cometas: polo y meridiano cero en el instante de la simulación. La Tierra gira según su tiempo sidéreo en torno a su polo de la fecha (precesión IAU 1976 y términos principales de la nutación). Los 16 comparados con JPL Horizons coinciden a menos de 0,01°. La Tierra se dibuja como un esferoide con sus radios ecuatorial y polar (6378,137 y 6356,752 km). Los mapas de superficie se colocan con la longitud 0 en su centro; aún no se ha comprobado que cada mapa siga esa convención. Los cuerpos sin modelo de la IAU, como la mayoría de las lunas pequeñas y los objetos más allá de Neptuno, se dibujan sin girar. El tiempo avanza a ritmo real; Detener para todo lo que depende del tiempo en la escena.',
  'Step': 'Paso',
  'Step back': 'Paso atrás',
  'Step forward': 'Paso adelante',
  'Sun': 'Sol',
  'TDB': 'TDB',
  'Time scale of the entered date': 'Escala de tiempo de la fecha introducida',
  'Time scale, frame, units, data provenance and approximations': 'Escala de tiempo, marco, unidades, procedencia de datos y aproximaciones',
  'Titles, authors, years and venues from': 'Títulos, autores, años y publicaciones de',
  'Trajectories loaded from a file are labeled imported; paths computed from orbital elements are labeled propagated (two-body)': 'Las trayectorias cargadas de un archivo se etiquetan imported; las calculadas a partir de elementos orbitales, propagated (two-body)',
  'Trajectory': 'Trayectoria',
  'UTC': 'UTC',
  'Uranus': 'Urano',
  'Venus': 'Venus',
  'imported': 'importada',
  'no body selected': 'ningún cuerpo seleccionado',
  'none': 'ninguno',
  'running at 1 s per s': 'avanza 1 s por s',
  '· scene: 1 au = 117,274 scene units (Earth mean radius = 4.99); sizes and distances share this scale': '· escena: 1 au = 117 274 unidades de escena (radio medio de la Tierra = 4,99); tamaños y distancias comparten esta escala',
};

/** Text the model sets while it runs. {list} values are arrays of body names. */
export const MESSAGES = {
  en: {
    airglow: "Airglow: measured spectra with upper red emissions varying by local solar time and month. Airglow lights the ground and clouds. City lights also scatter in clear air. Twilight enhancements, dayglow, waves, starlight and zodiacal illumination of the surface are omitted.",
    jupiterMoonShadows: 'Moon shadows on Jupiter: {transits}. Moons in Jupiter’s shadow: {eclipses}.',
    jupiterMoonShadowsUnavailable: 'Jupiter shadow positions unavailable.',
    none: 'none',
    noBodySelected: 'no body selected',
    hold: 'Hold',
    run: 'Run',
    clockHeld: 'held',
    clockRunning: 'running at 1 s per s',
    dateInvalid: 'Invalid date. Use YYYY-MM-DD hh:mm:ss.sss',
    tdbNeedsData: 'TDB entry needs the ephemeris data (not loaded).',
    loadingStatus: 'Loading JPL Horizons ephemeris…',
    loadingBrief: 'Loading position data…',
    unavailableBrief: 'Position data unavailable: bodies are hidden.',
    briefOutside: 'Approximate positions: this date is outside the data ({start} to {stop}).',
    briefHorizons: 'Positions from NASA JPL Horizons data.',
    briefApproxOnly: 'Approximate positions: {list}.',
    briefHorizonsApprox: 'Positions from NASA JPL Horizons data. Approximate: {list}.',
    briefApproxAtDate: 'Approximate at this date: {list}.',
    briefMissing: 'No position data for: {list} (hidden).',
    stationName: 'International Space Station',
    groundName: 'Launch Complex 39B, Kennedy Space Center',
    stationLoading: 'Loading its orbit…',
    stationOffline: 'No position: its orbit data could not be downloaded.',
    stationDate: 'No position at this date: its orbit is known from its launch to the last update of this page, and within a week of today.',
    stationBefore: 'Not in orbit yet: its first module was launched on 20 November 1998.',
    noTrajectory: 'No imported trajectory.',
    noTrajectoryScientific: 'No imported trajectory. Load an astra-trajectory/1 file (format: docs/trajectory-import.md) or astra-elements/1 orbital elements, propagated with a two-body model (docs/elements-import.md).',
    tagImported: 'imported',
    tagPropagated: 'propagated (two-body)',
    copyLink: 'Copy link',
    copySceneLink: 'Copy scene link',
    copied: 'Copied',
    copyFailed: 'Copy failed',
    saveImage: 'Save image',
    biblioSelect: 'Select {list} to see papers linked to it.',
    biblioLoading: 'Loading papers linked to {name}…',
    biblioCountOne: '1 paper linked to {name}.',
    biblioCount: '{count} papers linked to {name}.',
    biblioNone: 'No curated papers for {name} yet. Curated so far: {list}.',
    biblioUnavailable: 'Bibliography unavailable ({detail}). It needs the site\'s Netlify Function and database.',
    biblioNoConnection: 'no connection to /api/bibliography',
  },
  es: {
    airglow: "Luminiscencia atmosférica: espectros medidos con emisiones rojas altas que varían según la hora solar local y el mes. Esta luz ilumina el suelo y las nubes. El aire limpio también dispersa la luz urbana. Se omiten los aumentos crepusculares, la luminiscencia diurna, las ondas y la iluminación de la superficie por luz estelar y zodiacal.",
    jupiterMoonShadows: 'Sombras de lunas sobre Júpiter: {transits}. Lunas en la sombra de Júpiter: {eclipses}.',
    jupiterMoonShadowsUnavailable: 'Posiciones de las sombras de Júpiter no disponibles.',
    none: 'ninguno',
    noBodySelected: 'ningún cuerpo seleccionado',
    hold: 'Detener',
    run: 'Reanudar',
    clockHeld: 'detenido',
    clockRunning: 'avanza 1 s por s',
    dateInvalid: 'Fecha no válida. Usa AAAA-MM-DD hh:mm:ss.sss',
    tdbNeedsData: 'Para fijar en TDB hacen falta las efemérides (no cargadas).',
    loadingStatus: 'Cargando efemérides de JPL Horizons…',
    loadingBrief: 'Cargando datos de posición…',
    unavailableBrief: 'Datos de posición no disponibles: los cuerpos están ocultos.',
    briefOutside: 'Posiciones aproximadas: esta fecha está fuera de los datos ({start} a {stop}).',
    briefHorizons: 'Posiciones de los datos de JPL Horizons de la NASA.',
    briefApproxOnly: 'Posiciones aproximadas: {list}.',
    briefHorizonsApprox: 'Posiciones de los datos de JPL Horizons de la NASA. Aproximadas: {list}.',
    briefApproxAtDate: 'Aproximadas en esta fecha: {list}.',
    briefMissing: 'Sin datos de posición: {list} (ocultos).',
    stationName: 'Estación Espacial Internacional',
    groundName: 'Complejo de lanzamiento 39B, Centro Espacial Kennedy',
    stationLoading: 'Cargando su órbita…',
    stationOffline: 'Sin posición: no se pudieron descargar los datos de su órbita.',
    stationDate: 'Sin posición en esta fecha: su órbita se conoce desde su lanzamiento hasta la última actualización de esta página, y a menos de una semana de hoy.',
    stationBefore: 'Aún no está en órbita: su primer módulo se lanzó el 20 de noviembre de 1998.',
    noTrajectory: 'Ninguna trayectoria importada.',
    noTrajectoryScientific: 'Ninguna trayectoria importada. Carga un archivo astra-trajectory/1 (formato: docs/trajectory-import.md) o elementos orbitales astra-elements/1, propagados con un modelo de dos cuerpos (docs/elements-import.md).',
    tagImported: 'importada',
    tagPropagated: 'propagada (dos cuerpos)',
    copyLink: 'Copiar enlace',
    copySceneLink: 'Copiar enlace de la escena',
    copied: 'Copiado',
    copyFailed: 'No se pudo copiar',
    saveImage: 'Guardar imagen',
    biblioSelect: 'Selecciona {list} para ver los artículos relacionados.',
    biblioLoading: 'Cargando artículos relacionados con {name}…',
    biblioCountOne: '1 artículo relacionado con {name}.',
    biblioCount: '{count} artículos relacionados con {name}.',
    biblioNone: 'Aún no hay artículos curados para {name}. Curados hasta ahora: {list}.',
    biblioUnavailable: 'Bibliografía no disponible ({detail}). Necesita la función de Netlify y la base de datos del sitio.',
    biblioNoConnection: 'sin conexión con /api/bibliography',
  },
};

/** Spanish names of the bodies the model draws; other names stay as they are. */
export const BODY_NAMES_ES = {
  Sun: 'Sol', Mercury: 'Mercurio', Venus: 'Venus', Earth: 'Tierra', Moon: 'Luna', Mars: 'Marte',
  Jupiter: 'Júpiter', Saturn: 'Saturno', Uranus: 'Urano', Neptune: 'Neptuno', Pluto: 'Plutón',
  Ceres: 'Ceres', Vesta: 'Vesta', Phobos: 'Fobos', Deimos: 'Deimos', Io: 'Ío', Europa: 'Europa',
  Ganymede: 'Ganímedes', Callisto: 'Calisto', Mimas: 'Mimas', Enceladus: 'Encélado', Tethys: 'Tetis',
  Eris: 'Eris', Makemake: 'Makemake', Haumea: 'Haumea', Pallas: 'Palas', Hygiea: 'Higía', Eros: 'Eros', Bennu: 'Bennu',
  Halley: 'Halley', Encke: 'Encke', '67P': '67P',
  Dione: 'Dione', Rhea: 'Rea', Titan: 'Titán', Hyperion: 'Hiperión', Iapetus: 'Jápeto',
  Miranda: 'Miranda', Ariel: 'Ariel', Umbriel: 'Umbriel', Titania: 'Titania', Oberon: 'Oberón', Triton: 'Tritón',
  Amalthea: 'Amaltea', Phoebe: 'Febe', Proteus: 'Proteo', Nereid: 'Nereida',
  Thebe: 'Tebe', Himalia: 'Himalia', Janus: 'Jano', Epimetheus: 'Epimeteo', Pandora: 'Pandora',
  Juno: 'Juno', Psyche: 'Psique', Lutetia: 'Lutecia', Ida: 'Ida', Itokawa: 'Itokawa', Ryugu: 'Ryugu', Didymos: 'Dídimo',
  Varuna: 'Varuna', Quaoar: 'Quaoar', Orcus: 'Orco', Sedna: 'Sedna', Gonggong: 'Gonggong', Arrokoth: 'Arrokoth',
  '9P': '9P', '81P': '81P', '19P': '19P', '103P': '103P', '46P': '46P', 'Hale-Bopp': 'Hale-Bopp',
  Gaspra: 'Gaspra', Mathilde: 'Matilde', Steins: 'Steins', Annefrank: 'Annefrank', Dinkinesh: 'Dinkinesh', Eunomia: 'Eunomia', Interamnia: 'Interamnia', Davida: 'Davida', Sylvia: 'Silvia', Cybele: 'Cibeles',
  Patroclus: 'Patroclo', Hektor: 'Héctor', Eurybates: 'Euríbates', Polymele: 'Polimela', Leucus: 'Leuco', Orus: 'Orus', Chiron: 'Quirón', Pholus: 'Folo', Chariklo: 'Cariclo',
  Toutatis: 'Toutatis', Geographos: 'Geographos', Ganymed: 'Ganymed', Apollo: 'Apolo', Apophis: 'Apofis',
  Elara: 'Elara', Pasiphae: 'Pasífae', Sinope: 'Sinope', Lysithea: 'Lisitea', Carme: 'Carmé', Ananke: 'Ananké', Leda: 'Leda',
  Helene: 'Helena', Telesto: 'Telesto', Calypso: 'Calipso', Despina: 'Despina', Galatea: 'Galatea', Larissa: 'Larisa',
  '109P': '109P', '55P': '55P', '21P': '21P',
  Charon: 'Caronte', ISS: 'EEI',
};

export function bodyName(name, lang) {
  if (lang === 'es' && Object.prototype.hasOwnProperty.call(BODY_NAMES_ES, name)) return BODY_NAMES_ES[name];
  return name;
}

/** "a, b and c" / "a, b y c" (or "or" / "o") with body names in the language. */
export function joinNames(names, lang, conjunction) {
  const words = names.map(function (n) { return bodyName(n, lang); });
  const word = lang === 'es' ? (conjunction === 'or' ? 'o' : 'y') : (conjunction === 'or' ? 'or' : 'and');
  if (words.length <= 1) return words.join('');
  return words.slice(0, -1).join(', ') + ' ' + word + ' ' + words[words.length - 1];
}

/** Message id in the language, with {name} placeholders; array values are joined as body lists. */
export function message(lang, id, vars) {
  const filled = {};
  const source = vars || {};
  Object.keys(source).forEach(function (key) {
    const value = source[key];
    filled[key] = Array.isArray(value) ? joinNames(value, lang, 'and') : value;
  });
  return translate(MESSAGES, lang, id, filled);
}

/** Normal-panel status from describePositionSources().briefParts. */
export function briefText(lang, parts) {
  return parts.map(function (part) { return message(lang, part.id, part.vars); }).join(' ');
}

export function normalizeText(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}

function translatable(text) {
  return /[A-Za-z]/.test(text);
}

const TRANSLATED_ATTRIBUTES = ['title', 'aria-label', 'placeholder'];
const SKIP = 'script, style, [translate="no"], .xterm';
const originals = typeof WeakMap === 'function' ? new WeakMap() : null;

/**
 * Switches the page's static text between English and Spanish. The English of each node is kept,
 * so switching back restores it. Nodes the model rewrites later are set again by the model.
 */
export function localizeStatic(root, lang) {
  if (!root || !originals) return;
  const doc = root.ownerDocument || root;
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const nodes = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node);
  nodes.forEach(function (node) {
    const parent = node.parentElement;
    if (!parent || parent.closest(SKIP)) return;
    let english = originals.get(node);
    if (english === undefined) {
      english = node.nodeValue;
      originals.set(node, english);
    } else if (node.nodeValue !== english && normalizeText(node.nodeValue) !== STATIC_ES[normalizeText(english)]) {
      // The model rewrote this node since it was recorded: its current text is the English one.
      english = node.nodeValue;
      originals.set(node, english);
    }
    const key = normalizeText(english);
    if (!key || !translatable(key)) return;
    const spanish = STATIC_ES[key];
    if (spanish === undefined) return;
    const lead = /^\s/.test(english) ? ' ' : '';
    const tail = /\s$/.test(english) ? ' ' : '';
    node.nodeValue = lang === 'es' ? lead + spanish + tail : english;
  });
  const elements = root.querySelectorAll('*');
  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];
    if (element.closest('[translate="no"]')) continue;
    TRANSLATED_ATTRIBUTES.forEach(function (name) {
      const value = element.getAttribute(name);
      if (value === null) return;
      const keep = 'data-en-' + name;
      let english = element.getAttribute(keep);
      if (english === null) {
        english = value;
        element.setAttribute(keep, english);
      }
      const spanish = STATIC_ES[normalizeText(english)];
      element.setAttribute(name, lang === 'es' && spanish !== undefined ? spanish : english);
    });
  }
}

/**
 * English strings of the page's body, as localizeStatic() sees them: text between tags and the
 * translated attributes, without scripts, styles and elements marked translate="no". Used by the
 * check, which reads the HTML file without a browser.
 */
export function staticStrings(html) {
  const decode = function (text) {
    return text.replace(/&nbsp;/g, ' ').replace(/&rsquo;/g, '’').replace(/&minus;/g, '−')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  };
  let body = html.slice(html.indexOf('<body'));
  body = body.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<(\w+)[^>]*translate="no"[^>]*>[\s\S]*?<\/\1>/g, '');
  const found = {};
  let m;
  const text = />([^<]+)</g;
  while ((m = text.exec(body))) {
    const t = normalizeText(decode(m[1]));
    if (t && translatable(t)) found[t] = true;
  }
  const attr = /\s(?:title|aria-label|placeholder)="([^"]*)"/g;
  while ((m = attr.exec(body))) {
    const t = normalizeText(decode(m[1]));
    if (t && translatable(t)) found[t] = true;
  }
  return Object.keys(found).sort();
}
