import * as THREE from 'three';
import type { MapLayer } from './config';
import { lonLatToUv } from '../map/coords';

export const asset = (path: string) => new URL(import.meta.env.BASE_URL + path, document.baseURI).href;

/** Phones and small screens get the 2K maps; other devices get 4K where one exists. */
export const small = matchMedia('(max-width: 760px), (pointer: coarse) and (max-width: 1024px)').matches;

export const reliefUrl = (name: string, kind: 'normal' | 'height') => asset(`textures/relief/${name}-${kind}.webp`);
export const textureUrl = (l: MapLayer) => asset(`textures/${l.has4k && !small ? '4k' : '2k'}/${l.file}.webp`);

const cache = new Map<string, Promise<Blob>>();

/** Download once, reporting progress from 0 to 1. A failed download can be retried. */
export function loadBlob(url: string, onProgress?: (fraction: number) => void): Promise<Blob> {
  const known = cache.get(url);
  if (known) return known.then((b) => { onProgress?.(1); return b; });
  const job = (async () => {
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`);
    const total = Number(res.headers.get('content-length')) || 0;
    const chunks: BlobPart[] = [];
    let got = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      if (total) onProgress?.(Math.min(1, got / total));
    }
    onProgress?.(1);
    return new Blob(chunks, { type: 'image/webp' });
  })();
  cache.set(url, job);
  job.catch(() => cache.delete(url));
  return job;
}

export async function globeTexture(blob: Blob, renderer: THREE.WebGLRenderer, colour = true): Promise<THREE.Texture> {
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'flipY', ...(colour ? {} : { colorSpaceConversion: 'none' as const }) });
  const t = new THREE.Texture(bitmap);
  t.flipY = false; // already flipped while decoding
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  t.needsUpdate = true;
  renderer.initTexture(t);
  bitmap.close();
  return t;
}

/** Terrain heights kept in memory so that markers sit on the ground, as fractions of the radius. */
export interface HeightField { width: number; height: number; data: Uint8Array; lo: number; hi: number }

export async function heightField(blob: Blob): Promise<HeightField> {
  const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none' });
  const { width, height } = bitmap;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bitmap, 0, 0);
  bitmap.close();
  const rgba = g.getImageData(0, 0, width, height).data;
  return { width, height, data: Uint8Array.from({ length: width * height }, (_, i) => rgba[i * 4]), lo: 0, hi: 0 };
}

export function heightAt(f: HeightField, lon: number, lat: number) {
  const { u, v } = lonLatToUv(lon, lat);
  const x = Math.floor(u * f.width) % f.width, y = Math.min(f.height - 1, Math.floor(v * f.height));
  return f.lo + (f.data[y * f.width + x] / 255) * (f.hi - f.lo);
}
