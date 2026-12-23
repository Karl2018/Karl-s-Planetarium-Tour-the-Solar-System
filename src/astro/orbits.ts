import * as Astronomy from 'astronomy-engine';

const RAD = Math.PI / 180;
export interface Elements { a: number; e: number; i: number; w: number; node: number; M: number }

/** Days from an epoch given as a Modified Julian Date (dynamical time). */
export const daysSince = (epochMjd: number, date: Date) => Astronomy.MakeTime(date).tt + 51544.5 - epochMjd;

/** A point on an orbit in the J2000 ecliptic, in AU, given its eccentric anomaly. */
export function orbitPoint(o: Omit<Elements, 'M'>, E: number): [number, number, number] {
  const px = o.a * (Math.cos(E) - o.e), py = o.a * Math.sqrt(1 - o.e * o.e) * Math.sin(E);
  const [cw, sw, cn, sn, ci, si] = [Math.cos(o.w * RAD), Math.sin(o.w * RAD), Math.cos(o.node * RAD), Math.sin(o.node * RAD), Math.cos(o.i * RAD), Math.sin(o.i * RAD)];
  const x = cw * px - sw * py, y = sw * px + cw * py;
  return [cn * x - sn * ci * y, sn * x + cn * ci * y, si * y];
}

/** Two-body position in the J2000 ecliptic, in AU. The belt shader does the same sum for every asteroid. */
export function keplerPosition(o: Elements, days: number): [number, number, number] {
  const M = (o.M * RAD + (0.01720209895 / o.a ** 1.5) * days) % (2 * Math.PI);
  let E = M;
  for (let k = 0; k < 8; k++) E -= (E - o.e * Math.sin(E) - M) / (1 - o.e * Math.cos(E));
  return orbitPoint(o, E);
}

const toEcliptic = Astronomy.Rotation_EQJ_ECL();
/** Planet position in the same frame. */
export function planetPosition(body: Astronomy.Body, date: Date): [number, number, number] {
  const v = Astronomy.RotateVector(toEcliptic, Astronomy.HelioVector(body, date));
  return [v.x, v.y, v.z];
}

/** Angle between a spin axis (J2000 right ascension and declination, degrees) and the orbit's own axis. */
export function axialTilt(poleRa: number, poleDec: number, orbit: Pick<Elements, 'i' | 'node'>) {
  const [ra, dec] = [poleRa * RAD, poleDec * RAD];
  const p = Astronomy.RotateVector(toEcliptic, new Astronomy.Vector(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec), Astronomy.MakeTime(new Date())));
  const [i, n] = [orbit.i * RAD, orbit.node * RAD];
  return Math.acos(p.x * Math.sin(n) * Math.sin(i) - p.y * Math.cos(n) * Math.sin(i) + p.z * Math.cos(i)) / RAD;
}

/** Words for a distance from the Sun: in AU, and as the time sunlight takes to cover it. */
export function distanceWords(au: number) {
  const step = 10 ** (Math.floor(Math.log10(au)) - 1);
  const hours = (au * 499.004784) / 3600; // light takes 499 seconds to cover 1 AU
  const [n, unit] = hours < 48 ? [hours, 'hours'] : hours < 24 * 365 ? [hours / 24, 'days'] : [hours / 24 / 365.25, 'years'];
  return { au: `${(Math.round(au / step) * step).toLocaleString('en-GB')} AU`, light: `${unit === 'years' ? n.toFixed(1) : Math.round(n)} ${unit}` };
}
