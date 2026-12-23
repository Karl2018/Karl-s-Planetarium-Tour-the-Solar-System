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

// Dawn and New Horizons maps. Pluto's far south was in darkness too. Parts of Vesta's far north were never lit during the mission: no image there, so plain grey.
await Promise.all(['ceres', 'vesta', 'pluto'].flatMap((n) => [[4096, '4k'], [2048, '2k']].map(([w, dir]) =>
  sharp(`raw/${n}.png`).flatten({ background: n === 'pluto' ? '#555555' : '#3a3a3a' }).linear(n === 'vesta' ? 1.35 : 1, 0).resize(w, w / 2).webp({ quality: 74 }).toFile(`public/textures/${dir}/${n}.webp`))));

// --- relief: normal maps for shading and height maps for shape ---------------
// `times` is how much heights are exaggerated; the site shows it on screen.
const W = 2048, H = 1024;
const BODIES = {
  // Mercury's, Ceres's and Pluto's files start at 0 E, not 180 W, so turn them half way round (tests/belt.test.ts checks).
  mercury: { km: 2439.7, times: 8, turn: true }, venus: { km: 6051.8, times: 12 }, earth: { km: 6371, times: 15 }, mars: { km: 3389.5, times: 6 },
  // Ceres: heights are from a 470 km sphere, so take off its flattening.
  ceres: { km: 470, times: 2, ellipsoid: [482.1, 445.94], turn: true },
  // Vesta: distances from the centre, so this is its true lumpy shape, not exaggerated.
  vesta: { km: 262, times: 1, fromCentre: true },
  // Pluto: only one side was measured. The rest is left smooth, and the edge between them is eased.
  pluto: { km: 1188.3, times: 5, turn: true, smoothGaps: true },
};
/** Set unmeasured ground to the average height, easing measured ground down to it over about 5 degrees. */
function easeGaps(h) {
  const R = 28, gap = Uint8Array.from(h, (v) => Number(Number.isNaN(v)));
  let sum = 0, n = 0;
  for (const v of h) if (!Number.isNaN(v)) { sum += v; n++; }
  // Distance to the nearest gap, in map pixels, by two passes in each direction.
  const d = Float32Array.from(gap, (g) => (g ? 0 : R));
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      d[i] = Math.min(d[i], d[y * W + ((x + W - 1) % W)] + 1, y ? d[i - W] + 1 : R);
    }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      d[i] = Math.min(d[i], d[y * W + ((x + 1) % W)] + 1, y < H - 1 ? d[i + W] + 1 : R);
    }
  }
  for (let i = 0; i < h.length; i++) { const t = d[i] / R; h[i] = gap[i] ? 0 : (h[i] - sum / n) * t * t * (3 - 2 * t); }
}
await mkdir('public/textures/relief', { recursive: true });
const relief = {};
await Promise.all(Object.entries(BODIES).map(async ([name, b]) => {
  const buf = await readFile(`raw/relief-${name}.f32`);
  const raw = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
  const h = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const lat = Math.PI / 2 - ((y + 0.5) / H) * Math.PI;
    const [a, c] = b.ellipsoid ?? [];
    const base = b.fromCentre ? b.km : a ? (a * c) / Math.hypot(c * Math.cos(lat), a * Math.sin(lat)) - b.km : 0;
    for (let x = 0; x < W; x++) h[y * W + x] = raw[y * W + ((x + (b.turn ? W / 2 : 0)) % W)] - base;
    if (b.smoothGaps) continue;
    // Unmeasured strips (8% of Venus) join the heights either side with a straight line.
    const known = [];
    for (let x = 0; x < W; x++) if (!Number.isNaN(h[y * W + x])) known.push(x);
    known.forEach((x, i) => {
      const next = i + 1 < known.length ? known[i + 1] : known[0] + W;
      for (let g = x + 1; g < next; g++) h[y * W + (g % W)] = h[y * W + x] + ((h[y * W + (next % W)] - h[y * W + x]) * (g - x)) / (next - x);
    });
    if (!known.length) for (let x = 0; x < W; x++) h[y * W + x] = y ? h[(y - 1) * W + x] : 0;
  }
  if (b.smoothGaps) easeGaps(h);
  const normal = Buffer.alloc(W * H * 3);
  const stepN = (Math.PI * b.km) / H;
  for (let y = 0; y < H; y++) {
    const lat = Math.PI / 2 - ((y + 0.5) / H) * Math.PI;
    const stepE = ((2 * Math.PI * b.km) / W) * Math.max(0.12, Math.cos(lat));
    for (let x = 0; x < W; x++) {
      const east = (h[y * W + ((x + 1) % W)] - h[y * W + ((x + W - 1) % W)]) / (2 * stepE);
      const north = (h[Math.max(0, y - 1) * W + x] - h[Math.min(H - 1, y + 1) * W + x]) / (2 * stepN);
      const n = [-east * b.times, -north * b.times, 1];
      const len = Math.hypot(...n);
      for (let k = 0; k < 3; k++) normal[(y * W + x) * 3 + k] = Math.round((n[k] / len) * 127.5 + 127.5);
    }
  }
  // Heights at half size. Each pole is one point, so its row is levelled.
  const w2 = W / 2, h2 = H / 2, small = new Float32Array(w2 * h2);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
    const i = y * 2 * W + x * 2;
    small[y * w2 + x] = (h[i] + h[i + 1] + h[i + W] + h[i + W + 1]) / 4;
  }
  for (const y of [0, h2 - 1]) small.fill(small.subarray(y * w2, (y + 1) * w2).reduce((s, v) => s + v) / w2, y * w2, (y + 1) * w2);
  let lo = Infinity, hi = -Infinity;
  for (const v of small) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  relief[name] = { lowKm: round(lo, 3), highKm: round(hi, 3), times: b.times, radiusKm: b.km };
  await sharp(normal, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 86, smartSubsample: true }).toFile(`public/textures/relief/${name}-normal.webp`);
  await sharp(Buffer.from(small.map((v) => ((v - lo) / (hi - lo)) * 255)), { raw: { width: w2, height: h2, channels: 1 } }).webp({ quality: 92 }).toFile(`public/textures/relief/${name}-height.webp`);
}));
await writeFile('src/data/relief.json', JSON.stringify(Object.fromEntries(Object.keys(BODIES).map((k) => [k, relief[k]])), null, 2) + '\n');

// --- asteroids (JPL): orbits of the belt members among the first 10,000 numbered -----
await mkdir('public/data', { recursive: true });
const RANGE = [[1.9, 4.1], [0, 1], [0, 90], [0, 360], [0, 360], [0, 360], [0, 25]]; // a, e, i, w, node, M, H
const rows = (await readFile('raw/asteroids.txt', 'latin1')).slice(0, 1_400_000).split('\n').slice(2, 10002);
const orbits = [];
let epoch;
for (const line of rows) {
  const num = line.slice(24).trim().split(/\s+/).map(Number); // epoch a e i w node M H G
  epoch ??= num[0];
  if (num[0] !== epoch) throw new Error(`mixed epochs in the asteroid list: ${line}`);
  const v = num.slice(1, 8);
  if (v[0] < 2 || v[0] > 4) continue;
  orbits.push(...v.map((n, i) => Math.round(((n - RANGE[i][0]) / (RANGE[i][1] - RANGE[i][0])) * 65535)));
}
await writeFile('public/data/belt.bin', Buffer.from(Uint16Array.from(orbits).buffer));
const kept = (n) => { const c = rows[n - 1].slice(24).trim().split(/\s+/).map(Number); return { a: c[1], e: c[2], i: c[3], w: c[4], node: c[5], M: c[6] }; };
await writeFile('src/data/belt.json', JSON.stringify({ epochMjd: epoch, count: orbits.length / 7, range: RANGE, ceres: kept(1), vesta: kept(4) }, null, 2) + '\n');
console.log(`${orbits.length / 7} asteroids`);

// --- beyond Neptune (JPL): every numbered object whose average distance is past Neptune's ---
const FAR = [[30, 150], [0, 1], [0, 180], [0, 360], [0, 360], [0, 360], [-2, 14]];
const far = [], worlds = {};
for (const line of (await readFile('raw/asteroids.txt', 'latin1')).split('\n').slice(2)) {
  const [ep, ...v] = line.slice(24).trim().split(/\s+/).slice(0, 8).map(Number);
  if (!(v[0] > 30.07 && v[0] < 150)) continue;
  // Bring every object to the same date (only Pluto is listed for another).
  v[5] = (((v[5] + (0.9856076686 / v[0] ** 1.5) * (epoch - ep)) % 360) + 360) % 360;
  const name = line.slice(7, 24).trim();
  if (name === 'Pluto' || name === 'Eris') worlds[name.toLowerCase()] = { a: v[0], e: v[1], i: v[2], w: v[3], node: v[4], M: round(v[5], 6) };
  far.push(...v.map((n, i) => Math.round(Math.min(1, Math.max(0, (n - FAR[i][0]) / (FAR[i][1] - FAR[i][0]))) * 65535)));
}
await writeFile('public/data/kuiper.bin', Buffer.from(Uint16Array.from(far).buffer));
await writeFile('src/data/kuiper.json', JSON.stringify({ epochMjd: epoch, count: far.length / 7, range: FAR, ...worlds }, null, 2) + '\n');

// --- comets (JPL) whose far point is 5,000 to 100,000 AU out: visitors from the Oort Cloud ---
const comets = [];
for (const line of (await readFile('raw/comets.txt', 'latin1')).split('\n').slice(2)) {
  const [, q, e, i, w, node] = line.slice(43).trim().split(/\s+/).map(Number);
  if (!(e < 1)) continue;
  const a = q / (1 - e), out = a * (1 + e);
  if (out >= 5000 && out <= 100000) comets.push([round(a, 1), e, round(i, 2), round(w, 2), round(node, 2)]);
}
await writeFile('src/data/comets.json', JSON.stringify(comets) + '\n');
console.log(`${far.length / 7} objects beyond Neptune, ${comets.length} comets`);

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
