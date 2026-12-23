import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import facts from '../src/data/facts.json';
import tour from '../src/data/tour.json';
import features from '../src/data/features.json';
import gazetteer from './fixtures/gazetteer.json';
import naturalEarth from './fixtures/natural-earth.json';
import { lonLatToUv, lonLatToVector, uvToLonLat, wrapLon } from '../src/map/coords';

const lonGap = (a: number, b: number) => Math.abs(wrapLon(a - b));

describe('markers match the USGS Gazetteer', () => {
  for (const planet of ['mercury', 'venus', 'mars', 'ceres', 'vesta', 'pluto'] as const) {
    const markers = planet === 'ceres' || planet === 'vesta' ? features['asteroid-belt'].filter((f) => f.layer === planet) : planet === 'pluto' ? features['kuiper-belt'] : features[planet];
    const reference = gazetteer[planet] as Record<string, { lat: number; lon360: number; ptLon: number }>;
    it(`${planet} has a sensible number of markers`, () => {
      expect(markers.length).toBeGreaterThanOrEqual(planet === 'vesta' ? 4 : 5);
      expect(markers.length).toBeLessThanOrEqual(8);
    });
    for (const f of markers) {
      it(`${planet}: ${f.name}`, () => {
        const ref = reference[f.name];
        expect(f.lat).toBeCloseTo(ref.lat, 3);
        // The Gazetteer gives 0-360 east; the site uses -180 to 180 east.
        expect(lonGap(f.lon, ref.lon360)).toBeLessThan(0.001);
        // The Gazetteer's own map point is an independent check of direction and range.
        expect(lonGap(f.lon, ref.ptLon)).toBeLessThan(0.001);
        expect(f.lon).toBeGreaterThanOrEqual(-180);
        expect(f.lon).toBeLessThan(180);
      });
    }
  }
});

it('Earth markers match Natural Earth', () => {
  expect(features.earth.length).toBeLessThanOrEqual(8);
  for (const f of features.earth) {
    const ref = (naturalEarth as Record<string, { lat: number; lon: number }>)[f.name];
    expect(f.lat).toBeCloseTo(ref.lat, 3);
    expect(f.lon).toBeCloseTo(ref.lon, 3);
  }
});

describe('coordinate conversion', () => {
  it('uses east-positive longitude with 0 in the middle of the map', () => {
    expect(lonLatToUv(0, 0)).toEqual({ u: 0.5, v: 0.5 });
    expect(lonLatToUv(90, 90)).toEqual({ u: 0.75, v: 0 });
    // Olympus Mons is at 226.2 E, which is 133.8 W: left of centre.
    expect(lonLatToUv(226.1975, 18.6528).u).toBeCloseTo((180 - 133.8025) / 360, 6);
  });
  it('round-trips', () => {
    for (const [lon, lat] of [[-133.8, 18.65], [161.98, 31.65], [-179.9, -89], [3.3, 65.2]]) {
      const { u, v } = lonLatToUv(lon, lat);
      const back = uvToLonLat(u, v);
      expect(back.lon).toBeCloseTo(lon, 9);
      expect(back.lat).toBeCloseTo(lat, 9);
    }
  });
  it('puts globe markers on the same texture pixel as flat-map markers', () => {
    // Raycast the real sphere geometry and read the texture coordinate under each marker.
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96));
    for (const f of Object.values(features).flat() as { name: string; lat: number; lon: number }[]) {
      const n = new THREE.Vector3(...lonLatToVector(f.lon, f.lat));
      const hit = new THREE.Raycaster(n.clone().multiplyScalar(2), n.clone().negate()).intersectObject(mesh)[0];
      const flat = lonLatToUv(f.lon, f.lat);
      expect(Math.abs(hit.uv!.x - flat.u), f.name).toBeLessThan(0.002);
      expect(Math.abs(1 - hit.uv!.y - flat.v), f.name).toBeLessThan(0.002);
    }
  });
});

describe('content', () => {
  it('every fact, figure and marker has a source link', () => {
    for (const p of Object.values(facts)) {
      expect(p.facts).toHaveLength(3);
      for (const item of [...p.facts, ...p.figures, p.surprise, ...(p.physical ? [p.physical] : [])]) expect(item.source).toMatch(/^https:\/\//);
    }
    for (const f of Object.values(features).flat()) expect(f.source).toMatch(/^https:\/\//);
  });
  it('the tour visits every planet and belt in order, ending at the Oort Cloud', () => {
    expect(tour.stops).toHaveLength(11);
    expect(tour.stops.map((s) => s.planet)).toEqual(Object.keys(facts));
  });
});
