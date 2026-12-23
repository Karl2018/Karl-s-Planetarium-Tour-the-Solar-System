// Samples the published elevation models into raw/relief-<body>.f32
// (2048 x 1024 float32, kilometres, north up, longitude -180 to 180).
// The originals are up to 2 GB, so only the rows needed are downloaded.
// As elsewhere: if a download fails it is reported, never replaced by invented terrain.
import { mkdir, writeFile, access } from 'node:fs/promises';
import sharp from 'sharp';

const W = 2048, H = 1024, ROWS = 3; // rows averaged for each output row
const USGS = 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/';
const MODELS = {
  mercury: { url: `${USGS}Mercury_Messenger_USGS_DEM_Global_665m_v2.tif`, km: 0.0005 },
  venus: { url: `${USGS}Venus_Magellan_Topography_Global_4641m_v02.tif`, km: 0.001 },
  mars: { url: `${USGS}Mars_MGS_MOLA_DEM_mosaic_global_463m.tif`, km: 0.001 },
  ceres: { url: `${USGS}Ceres_Dawn_FC_HAMO_DTM_DLR_Global_60ppd_Oct2016.tif`, km: 0.001 },
  vesta: { url: `${USGS}Vesta_Dawn_HAMO_DTM_DLR_Global_48ppd.tif`, km: 0.001 },
  // Only the side New Horizons flew past has measured heights.
  pluto: { url: `${USGS}Pluto_NewHorizons_Global_DEM_300m_Jul2017_16bit.tif`, km: 0.001 },
};
const TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';

async function get(url, from, to) {
  for (let tries = 0; ; tries++) {
    try {
      const res = await fetch(url, { headers: to ? { range: `bytes=${from}-${to}` } : {}, signal: AbortSignal.timeout(60_000) });
      if (!res.ok || (to && res.status !== 206)) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) { if (tries === 3) throw e; }
  }
}
async function pool(jobs, size) {
  const queue = jobs.entries();
  await Promise.all(Array.from({ length: size }, async () => { for (const [, job] of queue) await job(); }));
}

/** Just enough TIFF for these files: uncompressed, one band, one row per strip. */
async function openTiff(url) {
  const head = await get(url, 0, 65535);
  const le = head.toString('latin1', 0, 2) === 'II';
  const u16 = (b, o) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o));
  const u32 = (b, o) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
  if (u16(head, 2) !== 42) throw new Error('not a classic TIFF');
  const ifd = u32(head, 4);
  const dir = ifd + 4096 < head.length ? head.subarray(ifd) : await get(url, ifd, ifd + 4095);
  const tag = {};
  for (let i = 0; i < u16(dir, 0); i++) {
    const o = 2 + i * 12;
    tag[u16(dir, o)] = { type: u16(dir, o + 2), count: u32(dir, o + 4), value: u16(dir, o + 2) === 3 ? u16(dir, o + 8) : u32(dir, o + 8) };
  }
  if ((tag[259]?.value ?? 1) !== 1 || tag[278].value !== 1) throw new Error('unexpected TIFF layout');
  const [w, h, bits] = [tag[256].value, tag[257].value, tag[258].value];
  const table = await get(url, tag[273].value, tag[273].value + h * 4 - 1);
  return {
    w, h,
    async row(y) {
      const at = u32(table, y * 4);
      const b = await get(url, at, at + (w * bits) / 8 - 1);
      const out = new Float64Array(w);
      for (let x = 0; x < w; x++) {
        const v = bits === 32 ? (le ? b.readFloatLE(x * 4) : b.readFloatBE(x * 4)) : le ? b.readInt16LE(x * 2) : b.readInt16BE(x * 2);
        out[x] = v === -32768 || v < -1e30 ? NaN : v;
      }
      return out;
    },
  };
}

async function model(name, { url, km }) {
  const tif = await openTiff(url);
  const sum = new Float64Array(W * H), n = new Uint32Array(W * H);
  const jobs = [];
  for (let y = 0; y < H; y++) for (let k = 0; k < ROWS; k++) {
    jobs.push(async () => {
      const row = await tif.row(Math.floor(((y + (k + 0.5) / ROWS) / H) * tif.h));
      row.forEach((v, x) => {
        if (Number.isNaN(v)) return;
        const i = y * W + Math.floor((x / tif.w) * W);
        sum[i] += v; n[i]++;
      });
    });
  }
  await pool(jobs, 24);
  await save(name, Float32Array.from(sum, (s, i) => (n[i] ? (s / n[i]) * km : NaN)));
}

/** Earth: Terrain Tiles on AWS, in Web Mercator. Sea is set to zero, so only land has relief. */
async function earth() {
  const Z = 3, N = 2 ** Z, S = N * 256;
  const map = new Float32Array(S * S);
  await pool(Array.from({ length: N * N }, (_, i) => async () => {
    const tx = i % N, ty = Math.floor(i / N);
    const { data, info } = await sharp(await get(`${TILES}/${Z}/${tx}/${ty}.png`)).raw().toBuffer({ resolveWithObject: true });
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const o = (y * 256 + x) * info.channels;
      map[(ty * 256 + y) * S + tx * 256 + x] = Math.max(0, data[o] * 256 + data[o + 1] + data[o + 2] / 256 - 32768) / 1000;
    }
  }), 12);
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const lat = (90 - ((y + 0.5) / H) * 180) * (Math.PI / 180);
    // The tiles stop at 85 degrees, so rows nearer the poles repeat the last one.
    const my = (0.5 - Math.log(Math.tan(Math.PI / 4 + lat / 2)) / (2 * Math.PI)) * S;
    const sy = Math.max(0, Math.min(S - 1, Math.floor(my)));
    for (let x = 0; x < W; x++) out[y * W + x] = map[sy * S + Math.floor(((x + 0.5) / W) * S)];
  }
  await save('earth', out);
}

async function save(name, heights) {
  await writeFile(`raw/relief-${name}.f32`, Buffer.from(heights.buffer));
  let lo = Infinity, hi = -Infinity, gaps = 0;
  for (const v of heights) { if (Number.isNaN(v)) gaps++; else { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
  console.log(`ok      ${name}: ${lo.toFixed(2)} to ${hi.toFixed(2)} km, ${((gaps / heights.length) * 100).toFixed(2)}% without data`);
}

await mkdir('raw', { recursive: true });
const only = process.argv.slice(2);
const failed = [];
await Promise.all([...Object.keys(MODELS), 'earth'].map(async (name) => {
  if (only.length ? !only.includes(name) : await access(`raw/relief-${name}.f32`).then(() => true, () => false)) return;
  try { await (name === 'earth' ? earth() : model(name, MODELS[name])); }
  catch (e) { failed.push({ name, url: MODELS[name]?.url ?? TILES, why: e.cause?.message ?? e.message }); }
}));
for (const f of failed) console.error(`\nThe elevation model for ${f.name} could not be downloaded.\n  from:   ${f.url}\n  reason: ${f.why}\n  Run npm run data:relief again to retry.`);
if (failed.length) process.exit(1);
