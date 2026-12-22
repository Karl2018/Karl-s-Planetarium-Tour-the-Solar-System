// Turns raw/ downloads into the small files the site ships:
//   public/textures/{4k,2k}/*.webp, src/data/stars.json, src/data/constellations.json
//   and tests/fixtures/gazetteer.json (untouched reference coordinates for the marker tests).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';

const json = async (f) => JSON.parse(await readFile(f, 'utf8'));
const round = (n, d) => Math.round(n * 10 ** d) / 10 ** d;

// --- textures ---------------------------------------------------------------
await mkdir('public/textures/4k', { recursive: true });
await mkdir('public/textures/2k', { recursive: true });
const FULL = ['mercury', 'venus-radar', 'venus-clouds', 'earth', 'mars', 'jupiter', 'saturn'];
const SMALL = ['uranus', 'neptune', 'moon'];
const load = (name) => {
  const img = sharp(`raw/${name}.jpg`);
  // The MESSENGER mosaic is calibrated reflectance and very dark: brighten evenly.
  return name === 'mercury' ? img.linear(1.9, 0) : img;
};
await Promise.all([
  ...FULL.map((n) => load(n).resize(4096, 2048).webp({ quality: 74 }).toFile(`public/textures/4k/${n}.webp`)),
  ...[...FULL, ...SMALL].map((n) => load(n).resize(2048, 1024).webp({ quality: 74 }).toFile(`public/textures/2k/${n}.webp`)),
  sharp('raw/saturn-ring.png').resize(2048, 4, { fit: 'fill' }).webp({ quality: 90 }).toFile('public/textures/2k/saturn-ring.webp'),
]);

// --- stars (HYG v4.1, CC BY-SA 4.0) -----------------------------------------
const lines = (await readFile('raw/hyg.csv', 'utf8')).split('\n');
const cells = (l) => l.split(',').map((c) => c.replace(/^"|"$/g, ''));
const head = cells(lines[0].trim());
const col = Object.fromEntries(head.map((h, i) => [h, i]));
const stars = [];
for (const line of lines.slice(2)) {
  if (!line) continue;
  const c = cells(line);
  const mag = Number(c[col.mag]);
  if (!(mag <= 6.5)) continue;
  const dist = Number(c[col.dist]);
  const star = [round(Number(c[col.ra]) * 15, 4), round(Number(c[col.dec]), 4), round(mag, 2), round(Number(c[col.ci]) || 0, 2)];
  // Extra detail only where it exists: name, Bayer letter, constellation, light years.
  const ly = dist > 0 && dist < 100000 ? round(dist * 3.26156, 1) : 0;
  star.push(c[col.proper] || '', c[col.bayer] || '', c[col.con] || '', ly);
  stars.push(star);
}
stars.sort((a, b) => a[2] - b[2]);
await writeFile('src/data/stars.json', JSON.stringify(stars));

// --- constellations (d3-celestial, BSD-3-Clause) ----------------------------
const shapes = await json('raw/constellations.lines.json');
const names = await json('raw/constellations.json');
const byId = {};
for (const f of names.features) {
  byId[f.id] ??= { id: f.id, name: f.properties.name, english: f.properties.en, label: f.geometry.coordinates, lines: [] };
}
for (const f of shapes.features) byId[f.id]?.lines.push(...f.geometry.coordinates);
await writeFile('src/data/constellations.json', JSON.stringify(Object.values(byId)));

// --- gazetteer reference values for tests -----------------------------------
const wanted = await json('scripts/gazetteer-names.json');
const out = {};
for (const [planet, list] of Object.entries(wanted)) {
  const P = planet.toUpperCase();
  const kml = execFileSync('unzip', ['-p', `raw/${P}.kmz`, '*.kml'], { maxBuffer: 1 << 26 }).toString();
  out[planet] = {};
  for (const name of list) {
    const mark = kml.split('<Placemark').find((p) => p.includes(`<name>${name}</name>`));
    if (!mark) throw new Error(`${name} is not in the ${planet} gazetteer`);
    const get = (k) => mark.match(new RegExp(`<SimpleData name="${k}">([^<]*)`, 'i'))?.[1];
    const [ptLon, ptLat] = mark.match(/<coordinates>([^<]+)/)[1].split(',').map(Number);
    out[planet][name] = {
      lat: Number(get('center_lat')), lon360: Number(get('center_lon')), ptLon, ptLat,
      diameterKm: Number(get('diameter')), type: get('type'), origin: get('origin'), link: get('link'),
    };
  }
}
await writeFile('tests/fixtures/gazetteer.json', JSON.stringify(out, null, 2) + '\n');
console.log(`${stars.length} stars, ${Object.keys(byId).length} constellations`);
