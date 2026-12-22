import { describe, expect, it } from 'vitest';
import horizons from './fixtures/horizons.json';
import stars from '../src/data/stars.json';
import {
  altAzToView, applyM3, bodyPosition, equatorialToView, equatorialVector, isDaytime, tonight, viewToAltAz, type SkyBody,
} from '../src/astro/ephemeris';

const sexagesimal = (s: string) => {
  const [a, b, c] = s.replace(/^[+-]/, '').split(' ').map(Number);
  return (s.startsWith('-') ? -1 : 1) * (a + b / 60 + c / 3600);
};
const separation = (a: number[], b: number[]) =>
  (Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180) / Math.PI;

describe('Sun, Moon and planets match JPL Horizons', () => {
  for (const p of horizons.positions) {
    it(`${p.body} at ${p.utc}`, () => {
      const got = bodyPosition(p.body as SkyBody, new Date(p.utc));
      expect(separation(altAzToView(got.altitude, got.azimuth), altAzToView(p.alt, p.az))).toBeLessThan(0.02);
      expect(Math.abs(got.ra - sexagesimal(p.ra)) * 15).toBeLessThan(0.02);
      expect(Math.abs(got.dec - sexagesimal(p.dec))).toBeLessThan(0.02);
    });
  }
});

describe('star field', () => {
  const find = (name: string) => (stars as unknown as [number, number, number, number, string][]).find((s) => s[4] === name)!;
  it('has the published J2000 coordinates of bright stars', () => {
    // SIMBAD: Vega 18h36m56.336s +38d47m01.28s; Sirius 06h45m08.917s -16d42m58.02s
    expect(find('Vega')[0]).toBeCloseTo((18 + 36 / 60 + 56.336 / 3600) * 15, 2);
    expect(find('Vega')[1]).toBeCloseTo(38 + 47 / 60 + 1.28 / 3600, 2);
    expect(find('Sirius')[0]).toBeCloseTo((6 + 45 / 60 + 8.917 / 3600) * 15, 1);
    expect(find('Sirius')[1]).toBeCloseTo(-(16 + 42 / 60 + 58.02 / 3600), 1);
  });
  it('puts Polaris due north at about the latitude of Belfast, all year', () => {
    const polaris = find('Polaris');
    for (const utc of ['2026-01-01T00:00:00Z', '2026-07-01T12:00:00Z']) {
      const hor = viewToAltAz(applyM3(equatorialToView(new Date(utc)), equatorialVector(polaris[0], polaris[1])));
      expect(Math.abs(hor.altitude - 54.597)).toBeLessThan(0.8);
      expect(Math.min(hor.azimuth, 360 - hor.azimuth)).toBeLessThan(1.4);
    }
  });
  it('agrees with the planet pipeline: a point at the J2000 place of Saturn lands on Saturn', () => {
    // The two code paths (rotation matrix and Equator+Horizon) must share one frame.
    const date = new Date('2026-12-22T20:00:00Z');
    const p = horizons.positions.find((q) => q.body === 'Saturn' && q.utc === '2026-12-22T20:00:00Z')!;
    // Precess J2000 -> 2026.97 is about 0.35 degrees; staying under 0.5 catches axis or sign errors.
    const v = applyM3(equatorialToView(date), equatorialVector(sexagesimal(p.ra) * 15, sexagesimal(p.dec)));
    expect(separation(v, altAzToView(p.alt, p.az))).toBeLessThan(0.5);
  });
});

describe('daytime and tonight', () => {
  it('knows day from night', () => {
    expect(isDaytime(new Date('2026-12-22T12:00:00Z'))).toBe(true);
    expect(isDaytime(new Date('2026-12-22T20:00:00Z'))).toBe(false);
  });
  it('jumps to 12 degrees of darkness the same evening', () => {
    const t = tonight(new Date('2026-12-22T12:00:00Z'));
    expect(t.fullyDark).toBe(true);
    expect(t.date.toISOString().slice(0, 10)).toBe('2026-12-22');
    expect(bodyPosition('Sun', t.date).altitude).toBeCloseTo(-12, 1);
  });
  it('falls back to solar midnight at midsummer', () => {
    const t = tonight(new Date('2026-06-21T12:00:00Z'));
    expect(t.fullyDark).toBe(false);
    expect(bodyPosition('Sun', t.date).altitude).toBeCloseTo(-(90 - 54.597 - 23.44), 1);
  });
});
