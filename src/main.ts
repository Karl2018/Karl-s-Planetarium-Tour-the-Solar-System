import * as THREE from 'three';
import { App } from './app';
import type { Star } from './sky/SkyView';
import { $ } from './ui/dom';

function createRenderer(): THREE.WebGLRenderer | null {
  try {
    return new THREE.WebGLRenderer({ canvas: $<HTMLCanvasElement>('view'), antialias: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
}

const renderer = createRenderer();
if (renderer) {
  import('./data/stars.json').then((m) => new App(renderer, m.default as unknown as Star[]));
} else {
  $('fallback').hidden = false;
}
