import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import belt from '../src/data/belt.json';
import kuiper from '../src/data/kuiper.json';
import comets from '../src/data/comets.json';
import facts from '../src/data/facts.json';
import relief from '../src/data/relief.json';
import gazetteer from './fixtures/gazetteer.json';
import { axialTilt, daysSince, distanceWords, keplerPosition, orbitPoint } from '../src/astro/orbits';
import { PLUTO_LEAN, VESTA_TILT } from '../src/planets/config';

// JPL Horizons, heliocentric ecliptic J2000 vectors in AU, retrieved 22 December 2026.
const HORIZONS = {
  ceres: { '2026-12-22': [-0.5801300052, 2.5429392344, 0.1873643502], '2027-12-22': [-2.4781991664, -0.6254536993, 0.4363157845] },
  vesta: { '2026-12-22': [2.0097758383, 1.4914841718, -0.2889994301], '2027-12-22': [-1.2805146556, 2.1433639512, 0.0923137016] },
};

describe('asteroid orbits', () => {
  for (const name of ['ceres', 'vesta'] as const) for (const [day, want] of Object.entries(HORIZONS[name])) {
    it(`${name} is within 0.01 AU of JPL Horizons on ${day}`, () => {
      const p = keplerPosition(belt[name], daysSince(belt.epochMjd, new Date(`${day}T00:00:00Z`)));
      expect(Math.hypot(...p.map((v, i) => v - want[i]))).toBeLessThan(0.01);
    });
  }
  it('the packed file holds every asteroid, starting with Ceres', () => {
    const b = readFileSync('public/data/belt.bin');
    const v = new Uint16Array(b.buffer, b.byteOffset, b.length / 2);
    expect(v.length).toBe(belt.count * 7);
    const first = [...v.slice(0, 7)].map((n, i) => belt.range[i][0] + (n / 65535) * (belt.range[i][1] - belt.range[i][0]));
    const { a, e, i, w, node, M } = belt.ceres;
    [a, e, i, w, node, M].forEach((want, k) => expect(first[k]).toBeCloseTo(want, 1));
    // Real structure: a gap near 2.5 AU, where orbits keep time with Jupiter.
    const count = (lo: number, hi: number) => { let n = 0; for (let k = 0; k < v.length; k += 7) { const x = 1.9 + (v[k] / 65535) * 2.2; if (x >= lo && x < hi) n++; } return n; };
    expect(count(2.49, 2.51)).toBeLessThan(count(2.44, 2.46) / 3);
  });
  it('tilts match the poles given by JPL Horizons', () => {
    expect(axialTilt(309.0, 42.21778, belt.vesta)).toBeCloseTo(VESTA_TILT, 0);
    expect(axialTilt(291.42763, 66.76033, belt.ceres)).toBeCloseTo(facts['asteroid-belt'].physical.axialTiltDeg, 0);
  });
});

describe('beyond Neptune', () => {
  // JPL Horizons, as above, retrieved 23 December 2026.
  const FAR = {
    pluto: { '2026-12-22': [20.1835588619, -29.2824657521, -2.7042346140], '2027-12-22': [21.1496174197, -28.8779202231, -3.0275373019] },
    eris: { '2026-12-22': [85.0427015521, 39.7664891374, -17.1665429267], '2027-12-22': [84.8634949036, 40.0753226654, -16.8232429191] },
  };
  for (const name of ['pluto', 'eris'] as const) for (const [day, want] of Object.entries(FAR[name])) {
    it(`${name} is within 0.1 AU of JPL Horizons on ${day}`, () => {
      const p = keplerPosition(kuiper[name], daysSince(kuiper.epochMjd, new Date(`${day}T00:00:00Z`)));
      expect(Math.hypot(...p.map((v, i) => v - want[i]))).toBeLessThan(0.1);
    });
  }
  it('the packed file holds the objects, gathered in the main belt', () => {
    const b = readFileSync('public/data/kuiper.bin');
    const v = new Uint16Array(b.buffer, b.byteOffset, b.length / 2);
    expect(v.length).toBe(kuiper.count * 7);
    const a = Array.from({ length: kuiper.count }, (_, k) => 30 + (v[k * 7] / 65535) * 120);
    expect(Math.min(...a)).toBeGreaterThan(30);
    expect(a.filter((x) => x < 50).length / a.length).toBeGreaterThan(0.6);
    // Pluto's companions, which keep time with Neptune (two orbits to its three), cluster near 39.4 AU.
    const near = (lo: number, hi: number) => a.filter((x) => x >= lo && x < hi).length;
    expect(near(39, 40)).toBeGreaterThan(near(37, 38) * 3);
  });
  it('Pluto leans by the angle between its pole and orbit', () => {
    const tilt = axialTilt(132.993, -6.163, kuiper.pluto); // IAU pole
    expect(180 - tilt).toBeCloseTo(PLUTO_LEAN, 0);
    expect(Math.abs(tilt - facts['kuiper-belt'].physical.axialTiltDeg)).toBeLessThan(1);
  });
  it('every comet drawn reaches 5,000 to 100,000 AU, from all directions', () => {
    let retrograde = 0;
    for (const [a, e, i, w, node] of comets) {
      const far = Math.hypot(...orbitPoint({ a, e, i, w, node }, Math.PI));
      expect(far).toBeGreaterThan(4990);
      expect(far).toBeLessThan(100100);
      if (i > 90) retrograde++;
    }
    expect(retrograde / comets.length).toBeGreaterThan(0.4);
  });
  it('turns distances into light travel times that match NASA', () => {
    expect(distanceWords(1000)).toEqual({ au: '1,000 AU', light: '6 days' });
    // NASA: 10 to 28 days to the inner edge (2,000 to 5,000 AU), about a year and a half to the outer.
    expect(distanceWords(5000).light).toBe('29 days');
    expect(distanceWords(100000).light).toBe('1.6 years');
    expect(distanceWords(30).light).toBe('4 hours');
  });
});

describe('terrain lines up with the maps', () => {
  // Named basins must be lower than their surroundings, and mountains higher.
  const CASES = {
    mercury: [['Rachmaninoff', -1], ['Beethoven', -1], ['Rembrandt', -1]],
    venus: [['Maxwell Montes', 1], ['Maat Mons', 1], ['Beta Regio', 1]],
    mars: [['Olympus Mons', 1], ['Elysium Mons', 1], ['Hellas Planitia', -1]],
    ceres: [['Occator', -1], ['Kerwan', -1], ['Dantu', -1]],
    vesta: [['Marcia', -1], ['Rheasilvia', -1]],
    pluto: [['Sputnik Planitia', -1], ['Burney', -1]],
  } as const;
  for (const [body, list] of Object.entries(CASES)) it(body, async () => {
    const { data, info } = await sharp(`public/textures/relief/${body}-height.webp`).extractChannel(0).raw().toBuffer({ resolveWithObject: true });
    const r = relief[body as keyof typeof relief];
    for (const [name, sign] of list) {
      const g = (gazetteer as unknown as Record<string, Record<string, { lat: number; lon360: number; diameterKm: number }>>)[body][name];
      const size = ((g.diameterKm / 2 / r.radiusKm) * 180) / Math.PI;
      const inside: number[] = [], around: number[] = [];
      for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
        const lat = 90 - ((y + 0.5) / info.height) * 180, lon = ((x + 0.5) / info.width) * 360 - 180;
        const R = Math.PI / 180;
        const d = Math.acos(Math.min(1, Math.sin(lat * R) * Math.sin(g.lat * R) + Math.cos(lat * R) * Math.cos(g.lat * R) * Math.cos((lon - g.lon360) * R))) / R;
        if (d < size * 0.5) inside.push(data[y * info.width + x]); else if (d > size && d < size * 1.4) around.push(data[y * info.width + x]);
      }
      const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
      expect((mean(inside) - mean(around)) * sign, name).toBeGreaterThan(1);
    }
  });
});
