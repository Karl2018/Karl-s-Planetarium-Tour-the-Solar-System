// Downloads every third-party source file into raw/ (not committed).
// If anything fails it lists the file, the address to get it from and where to
// put it, then exits with an error. It never substitutes another texture.
import { mkdir, writeFile, access } from 'node:fs/promises';

const wms = (map, layer, w, format = 'jpeg') =>
  `https://planetarymaps.usgs.gov/cgi-bin/mapserv?map=/maps/${map}_simp_cyl.map&service=WMS&version=1.1.1&request=GetMap` +
  `&layers=${layer}&styles=&srs=EPSG:4326&bbox=-180,-90,180,90&width=${w}&height=${w / 2}&format=image/${format}${format === 'png' ? '&transparent=true' : ''}`;
const sss = (f) => `https://www.solarsystemscope.com/textures/download/${f}`;
const gaz = (p) => `https://asc-planetarynames-data.s3.us-west-2.amazonaws.com/${p}_nomenclature_center_pts.kmz`;
const d3c = (f) => `https://raw.githubusercontent.com/ofrohn/d3-celestial/master/data/${f}`;
const ne = (f) => `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/${f}`;

const FILES = {
  'mercury.jpg': wms('mercury/mercury', 'MESSENGER', 4096),
  'venus-radar.jpg': wms('venus/venus', 'MAGELLAN_color', 4096),
  'mars.jpg': wms('mars/mars', 'MDIM21_color', 4096),
  'earth.jpg': wms('earth/earth', 'MODIS', 4096),
  'moon.jpg': wms('earth/moon', 'LROC_WAC', 2048),
  'jupiter.jpg': wms('jupiter/jupiter', 'CASSINI', 4096),
  'ceres.png': wms('asteroid_belt/ceres', 'Ceres_FC_global', 4096, 'png'),
  'vesta.png': wms('asteroid_belt/vesta', 'Dawn_HAMO_global', 4096, 'png'),
  'pluto.png': wms('pluto/pluto', 'NEWHORIZONS_PLUTO_MOSAIC', 4096, 'png'),
  'venus-clouds.jpg': sss('4k_venus_atmosphere.jpg'),
  'saturn.jpg': sss('8k_saturn.jpg'),
  'saturn-ring.png': sss('8k_saturn_ring_alpha.png'),
  'uranus.jpg': sss('2k_uranus.jpg'),
  'neptune.jpg': sss('2k_neptune.jpg'),
  'hyg.csv': 'https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv',
  'constellations.lines.json': d3c('constellations.lines.json'),
  'constellations.json': d3c('constellations.json'),
  'MERCURY.kmz': gaz('MERCURY'),
  'VENUS.kmz': gaz('VENUS'),
  'MARS.kmz': gaz('MARS'),
  'CERES.kmz': gaz('CERES'),
  'VESTA.kmz': gaz('VESTA'),
  'PLUTO.kmz': gaz('PLUTO'),
  'comets.txt': 'https://ssd.jpl.nasa.gov/dat/ELEMENTS.COMET',
  // 102 MB: orbits of every numbered asteroid. The first 10,000 and those beyond Neptune are used.
  'asteroids.txt': 'https://ssd.jpl.nasa.gov/dat/ELEMENTS.NUMBR',
  'ne_elevation.json': ne('ne_10m_geography_regions_elevation_points.geojson'),
  'ne_points.json': ne('ne_10m_geography_regions_points.geojson'),
  'ne_places.json': ne('ne_50m_populated_places_simple.geojson'),
};

await mkdir('raw', { recursive: true });
const force = process.argv.includes('--force');
const failed = [];
await Promise.all(
  Object.entries(FILES).map(async ([name, url]) => {
    const path = `raw/${name}`;
    if (!force && (await access(path).then(() => true, () => false))) return;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(110_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const type = res.headers.get('content-type') ?? '';
      if (/\.(jpg|png)$/.test(name) && !type.startsWith('image/')) throw new Error(`expected an image, got ${type}`);
      await writeFile(path, Buffer.from(await res.arrayBuffer()));
      console.log('ok     ', name);
    } catch (e) {
      failed.push({ name, url, why: e.cause?.message ?? e.message });
    }
  }),
);
if (failed.length) {
  console.error('\nThese files could not be downloaded. Get each one by hand and save it as shown:');
  for (const f of failed) console.error(`\n  save as: raw/${f.name}\n  from:    ${f.url}\n  reason:  ${f.why}`);
  process.exit(1);
}
console.log('All source files are present in raw/.');
