# Credits and sources

Everything here is stored with the site. NASA, USGS and the other sources listed do not endorse this site.

Generated from `src/data/credits.json` by `scripts/build-pages.mjs`. Edit that file, not this one.

## Planet and Moon maps

- **Mercury, MESSENGER global mosaic (BDR)**. Mercury globe and map.
  - Credit: NASA / Johns Hopkins University Applied Physics Laboratory / Carnegie Institution of Washington, served by USGS Astrogeology
  - Source: <https://planetarymaps.usgs.gov/cgi-bin/mapserv?map=/maps/mercury/mercury_simp_cyl.map&service=WMS&request=GetCapabilities&version=1.1.1>
  - Licence: [NASA media, generally not subject to copyright in the US](https://www.nasa.gov/nasa-brand-center/images-and-media/)
  - Changes: resized and converted to WebP, brightened evenly.
- **Venus, Magellan radar mosaic (C3-MDIR, colourised)**. Venus radar globe and map.
  - Credit: NASA / JPL / USGS Astrogeology
  - Source: <https://planetarymaps.usgs.gov/cgi-bin/mapserv?map=/maps/venus/venus_simp_cyl.map&service=WMS&request=GetCapabilities&version=1.1.1>
  - Licence: [Public domain (USGS lists the Magellan C3-MDIR data as public domain)](https://astrogeology.usgs.gov/search/map/venus_magellan_global_c3_mdir_colorized_topographic_mosaic_6600m)
  - Changes: resized and converted to WebP.
- **Earth, MODIS mosaic**. Earth globe and map.
  - Credit: NASA MODIS, served by USGS Astrogeology
  - Source: <https://planetarymaps.usgs.gov/cgi-bin/mapserv?map=/maps/earth/earth_simp_cyl.map&service=WMS&request=GetCapabilities&version=1.1.1>
  - Licence: [NASA media, generally not subject to copyright in the US](https://www.nasa.gov/nasa-brand-center/images-and-media/)
  - Changes: resized and converted to WebP.
- **Mars, Viking MDIM 2.1 colourised mosaic**. Mars globe and map.
  - Credit: NASA / USGS Astrogeology
  - Source: <https://astrogeology.usgs.gov/search/map/mars_viking_colorized_global_mosaic_232m>
  - Licence: [Public domain](https://astrogeology.usgs.gov/search/map/mars_viking_colorized_global_mosaic_232m)
  - Changes: resized and converted to WebP.
- **Jupiter, Cassini cylindrical map (PIA07782)**. Jupiter globe and map.
  - Credit: NASA / JPL / Space Science Institute, served by USGS Astrogeology
  - Source: <https://science.nasa.gov/photojournal/cassinis-best-maps-of-jupiter-cylindrical-map/>
  - Licence: [NASA media, generally not subject to copyright in the US](https://www.nasa.gov/nasa-brand-center/images-and-media/)
  - Changes: resized and converted to WebP.
- **Moon, LRO Wide Angle Camera mosaic**. The Moon in the Belfast sky.
  - Credit: NASA / GSFC / Arizona State University
  - Source: <https://astrogeology.usgs.gov/search/map/moon_lro_lroc_wac_global_morphology_mosaic_100m>
  - Licence: [Public domain, please cite authors](https://astrogeology.usgs.gov/search/map/moon_lro_lroc_wac_global_morphology_mosaic_100m)
  - Changes: resized and converted to WebP.
- **Venus atmosphere, Saturn, Saturn's rings, Uranus and Neptune textures**. Venus cloud view, Saturn and its rings, Uranus and Neptune. These are artist-made maps based on NASA imagery, not photographic mosaics, and the site labels them that way.
  - Credit: Solar System Scope (INOVE)
  - Source: <https://www.solarsystemscope.com/textures/>
  - Licence: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
  - Changes: resized and converted to WebP; the ring image was reduced to a strip.

## Sky data

- **HYG star database v4.1**. Star positions, brightness, colours, names and distances.
  - Credit: David Nash, The Astronomy Nexus
  - Source: <https://codeberg.org/astronexus/hyg>
  - Licence: [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
  - Changes: kept stars to magnitude 6.5 and selected columns. The adapted file, src/data/stars.json, is shared under the same licence.
- **d3-celestial**. Constellation lines, names and label positions.
  - Credit: Copyright 2015 Olaf Frohn
  - Source: <https://github.com/ofrohn/d3-celestial>
  - Licence: [BSD 3-Clause](https://github.com/ofrohn/d3-celestial/blob/master/LICENSE)
  - Changes: combined into one file.

## Places

- **Gazetteer of Planetary Nomenclature**. Names, coordinates and sizes of features on Mercury, Venus and Mars.
  - Credit: International Astronomical Union Working Group for Planetary System Nomenclature / USGS Astrogeology / NASA
  - Source: <https://planetarynames.wr.usgs.gov/>
  - Licence: [Public domain (from the data file's metadata)](https://planetarynames.wr.usgs.gov/GIS_Downloads)
  - Changes: longitudes converted from 0 to 360 east to -180 to 180 east.
- **Natural Earth**. Coordinates and heights of places on Earth.
  - Credit: Made with Natural Earth
  - Source: <https://www.naturalearthdata.com/>
  - Licence: [Public domain](https://github.com/nvkelso/natural-earth-vector/blob/master/LICENSE.md)

## Facts and reference values

- **NASA planetary fact sheets**. Sizes, distances, rotation and axial tilts.
  - Credit: Dr David R. Williams, NASA Goddard Space Flight Center
  - Source: <https://nssdc.gsfc.nasa.gov/planetary/factsheet/>
  - Licence: [Facts, cited as a source](https://www.nasa.gov/nasa-brand-center/images-and-media/)
- **NASA Science planet pages**. Key facts and surprising details. Each has its own source link.
  - Credit: NASA
  - Source: <https://science.nasa.gov/solar-system/>
  - Licence: [Facts, cited as a source](https://www.nasa.gov/nasa-brand-center/images-and-media/)
- **JPL Horizons**. Reference positions used to test the sky calculations.
  - Credit: NASA / JPL-Caltech
  - Source: <https://ssd.jpl.nasa.gov/horizons/>
  - Licence: [Reference values, cited as a source](https://www.nasa.gov/nasa-brand-center/images-and-media/)

## Software and type

- **Three.js**. 3D graphics.
  - Credit: Three.js authors
  - Source: <https://threejs.org/>
  - Licence: [MIT](https://github.com/mrdoob/three.js/blob/dev/LICENSE)
- **Astronomy Engine**. Positions of the Sun, Moon and planets.
  - Credit: Don Cross
  - Source: <https://github.com/cosinekitty/astronomy>
  - Licence: [MIT](https://github.com/cosinekitty/astronomy/blob/master/LICENSE)
- **Hanken Grotesk**. Typeface.
  - Credit: The Hanken Grotesk Project Authors
  - Source: <https://github.com/marcologous/hanken-grotesk>
  - Licence: [SIL Open Font License 1.1](https://openfontlicense.org/)
