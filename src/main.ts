import * as THREE from 'three';
import { SkyView, type Star } from './sky/SkyView';
import { SkyUi } from './sky/SkyUi';
import { attachGestures } from './ui/gestures';
import { $ } from './ui/dom';

const asset = (path: string) => new URL(import.meta.env.BASE_URL + path, document.baseURI).href;

function createRenderer(): THREE.WebGLRenderer | null {
  try {
    return new THREE.WebGLRenderer({ canvas: $<HTMLCanvasElement>('view'), antialias: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
}

async function start() {
  const renderer = createRenderer();
  if (!renderer) {
    $('fallback').hidden = false;
    document.body.classList.add('no-webgl');
    return;
  }
  const canvas = renderer.domElement;
  const stars = (await import('./data/stars.json')).default as unknown as Star[];
  const moonTexture = new THREE.TextureLoader().loadAsync(asset('textures/2k/moon.webp')).then((t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
  const sky = new SkyView(stars, $('sky-labels'), moonTexture);
  const ui = new SkyUi(sky, null);

  attachGestures(canvas, {
    drag: (dx, dy) => sky.drag(dx, dy),
    zoom: (f) => sky.zoom(f),
    tap: (x, y) => ui.select(sky.pick(x, y)),
  });

  const resize = () => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight, false);
    sky.resize(innerWidth, innerHeight);
  };
  addEventListener('resize', resize);
  resize();

  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    sky.update(dt, now / 1000, renderer.getPixelRatio());
    renderer.render(sky.scene, sky.camera);
  });
}

start();
