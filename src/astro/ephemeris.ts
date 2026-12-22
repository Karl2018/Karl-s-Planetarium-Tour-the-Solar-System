import {
  Body, Constellation, Equator, GeoVector, Horizon, Illumination, MakeTime, Observer,
  Rotation_EQJ_HOR, RotationAxis, SearchAltitude, SearchHourAngle, SearchRiseSet,
} from 'astronomy-engine';

export const BELFAST = new Observer(54.597, -5.93, 0);

export type SkyBody = 'Sun' | 'Moon' | 'Mercury' | 'Venus' | 'Mars' | 'Jupiter' | 'Saturn' | 'Uranus' | 'Neptune';
export const SKY_BODIES: SkyBody[] = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];

export interface Position {
  /** Degrees above the horizon, without atmospheric refraction. */
  altitude: number;
  /** Degrees clockwise from true north. */
  azimuth: number;
  /** Equatorial coordinates of date: hours and degrees. */
  ra: number;
  dec: number;
  distanceAu: number;
}

export function bodyPosition(body: SkyBody, date: Date): Position {
  const eq = Equator(Body[body], date, BELFAST, true, true);
  const hor = Horizon(date, BELFAST, eq.ra, eq.dec);
  return { altitude: hor.altitude, azimuth: hor.azimuth, ra: eq.ra, dec: eq.dec, distanceAu: eq.dist };
}

export const bodyMagnitude = (body: SkyBody, date: Date) => Illumination(Body[body], date);

type M3 = number[];

/**
 * Row-major 3x3 matrix taking J2000 equatorial vectors to view space, where
 * +x is east, +y is up and -z is north. Includes precession and nutation.
 */
export function equatorialToView(date: Date): M3 {
  const { rot } = Rotation_EQJ_HOR(date, BELFAST); // horizontal axes: north, west, up
  return [
    -rot[0][1], -rot[1][1], -rot[2][1],
    rot[0][2], rot[1][2], rot[2][2],
    -rot[0][0], -rot[1][0], -rot[2][0],
  ];
}

export const applyM3 = (m: M3, [x, y, z]: number[]): [number, number, number] => [
  m[0] * x + m[1] * y + m[2] * z,
  m[3] * x + m[4] * y + m[5] * z,
  m[6] * x + m[7] * y + m[8] * z,
];

export function equatorialVector(raDeg: number, decDeg: number): [number, number, number] {
  const a = (raDeg * Math.PI) / 180;
  const d = (decDeg * Math.PI) / 180;
  return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
}

export function altAzToView(altitude: number, azimuth: number): [number, number, number] {
  const a = (altitude * Math.PI) / 180;
  const z = (azimuth * Math.PI) / 180;
  return [Math.cos(a) * Math.sin(z), Math.sin(a), -Math.cos(a) * Math.cos(z)];
}

export function viewToAltAz([x, y, z]: number[]): { altitude: number; azimuth: number } {
  const len = Math.hypot(x, y, z);
  return {
    altitude: (Math.asin(y / len) * 180) / Math.PI,
    azimuth: ((Math.atan2(x, -z) * 180) / Math.PI + 360) % 360,
  };
}

/** The Moon's pole, prime meridian and sunward direction as J2000 unit vectors. */
export function moonFrame(date: Date) {
  const axis = RotationAxis(Body.Moon, date);
  const pole = [axis.north.x, axis.north.y, axis.north.z];
  const h = Math.hypot(pole[0], pole[1]);
  const node = [-pole[1] / h, pole[0] / h, 0];
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const side = cross(pole, node);
  const w = (axis.spin * Math.PI) / 180;
  const meridian = node.map((n, i) => n * Math.cos(w) + side[i] * Math.sin(w));
  const sun = GeoVector(Body.Sun, date, true);
  const moon = GeoVector(Body.Moon, date, true);
  const s = [sun.x - moon.x, sun.y - moon.y, sun.z - moon.z];
  const len = Math.hypot(...s);
  return { pole, meridian, sun: s.map((v) => v / len) };
}

export const isDaytime = (date: Date) => bodyPosition('Sun', date).altitude > -0.833;

/**
 * When to look tonight: the next time the Sun drops 12 degrees below the
 * horizon. Around midsummer Belfast never gets that dark, so use the darkest
 * moment (solar midnight) instead.
 */
export function tonight(date: Date): { date: Date; fullyDark: boolean } {
  const midnight = SearchHourAngle(Body.Sun, BELFAST, 12, date, +1).time;
  const days = midnight.ut - MakeTime(date).ut;
  const dusk = SearchAltitude(Body.Sun, BELFAST, -1, date, days, -12);
  return dusk ? { date: dusk.date, fullyDark: true } : { date: midnight.date, fullyDark: false };
}

export function riseSet(body: SkyBody, date: Date) {
  const find = (direction: number) => SearchRiseSet(Body[body], BELFAST, direction, date, 1)?.date ?? null;
  return { rise: find(+1), set: find(-1) };
}

export const constellationAt = (raHours: number, dec: number) => Constellation(raHours, dec).name;

const POINTS = ['north', 'north-north-east', 'north-east', 'east-north-east', 'east', 'east-south-east', 'south-east', 'south-south-east',
  'south', 'south-south-west', 'south-west', 'west-south-west', 'west', 'west-north-west', 'north-west', 'north-north-west'];
export const compassName = (azimuth: number) => POINTS[Math.round(azimuth / 22.5) % 16];
