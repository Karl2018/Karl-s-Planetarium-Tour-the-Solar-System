import * as THREE from 'three';
import type { MapLayer } from './config';

export const asset = (path: string) => new URL(import.meta.env.BASE_URL + path, document.baseURI).href;

/** Phones and small screens get the 2K maps; other devices get 4K where one exists. */
const small = matchMedia('(max-width: 760px), (pointer: coarse) and (max-width: 1024px)').matches;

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

export async function globeTexture(blob: Blob, renderer: THREE.WebGLRenderer): Promise<THREE.Texture> {
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'flipY' });
  const t = new THREE.Texture(bitmap);
  t.flipY = false; // already flipped while decoding
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  t.needsUpdate = true;
  renderer.initTexture(t);
  bitmap.close();
  return t;
}
