/**
 * One coordinate system for everything: planetary latitude, and longitude
 * measured EAST from -180 to 180. Every texture is an equirectangular map with
 * longitude 0 in the middle and north at the top.
 */
const RAD = Math.PI / 180;

/** Fold any east longitude (such as the Gazetteer's 0-360) into [-180, 180). */
export const wrapLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;

/** Position on the texture, 0-1 from the left and from the top. */
export const lonLatToUv = (lon: number, lat: number) => ({ u: (wrapLon(lon) + 180) / 360, v: (90 - lat) / 180 });
export const uvToLonLat = (u: number, v: number) => ({ lon: wrapLon(u * 360 - 180), lat: 90 - v * 180 });

/** Unit vector on a three.js SphereGeometry that carries the same texture. */
export function lonLatToVector(lon: number, lat: number): [number, number, number] {
  return [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.sin(lat * RAD), -Math.cos(lat * RAD) * Math.sin(lon * RAD)];
}

export function formatLatLon(lat: number, lon: number): string {
  const l = wrapLon(lon);
  const ns = `${Math.abs(lat).toFixed(1)}\u00b0 ${lat >= 0 ? 'N' : 'S'}`;
  return `${ns}, ${Math.abs(l).toFixed(1)}\u00b0 ${l >= 0 ? 'E' : 'W'}`;
}
