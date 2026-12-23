import * as THREE from 'three';
import * as Astronomy from 'astronomy-engine';
import comets from '../data/comets.json';
import { orbitPoint, planetPosition } from '../astro/orbits';
import { reducedMotion } from '../ui/dom';
import { disc, label, OVERVIEW_RADIUS, type Zone } from './Belt';

/** Distances in AU: how far the view reaches at the start and end, and the limits for zooming. */
const START = 42, END = 110000, NEAREST = 36, FURTHEST = 160000;
/** NASA's figures for the cloud: https://science.nasa.gov/solar-system/oort-cloud/facts/ */
const INNER = 5000, OUTER = 100000;
const SECONDS = 13;
const PLANETS = [['Jupiter', '#e3c7a2'], ['Saturn', '#f2dba4'], ['Uranus', '#a8e4ea'], ['Neptune', '#7f9dff']] as const;
const smooth = THREE.MathUtils.smoothstep;

/**
 * The Oort Cloud, true to scale. The camera stays put while everything shrinks, because
 * the cloud is thousands of times wider than Neptune's orbit. The orbits are real; the dots
 * in the cloud are invented, because no object there has been seen.
 */
export class Oort implements Zone {
  readonly overview = new THREE.Group();
  readonly rocks = new THREE.Group();
  readonly files: string[] = [];
  textScale = 0.001;
  /** Distance from the Sun, in AU, that the view reaches. */
  span = END;
  /** Progress of the opening pull-back, or null when it is over. */
  private t: number | null = null;
  private space = new THREE.Group();
  private built = false;
  private fades: { material: THREE.Material & { opacity: number }; at: (span: number) => number }[] = [];
  private names: { sprite: THREE.Sprite; at: THREE.Vector3; show: (span: number) => number }[] = [];
  private dots: THREE.ShaderMaterial | null = null;

  constructor() {
    this.overview.visible = false;
    this.overview.add(this.space);
  }

  async load(onProgress: (f: number) => void) {
    this.build();
    onProgress(1);
  }

  private build() {
    if (this.built) return;
    this.built = true;
    const now = new Date();
    const v = ([x, y, z]: number[]) => new THREE.Vector3(x, z, -y);
    const line = (points: THREE.Vector3[], colour: string, at: (span: number) => number, pairs = false) => {
      const material = new THREE.LineBasicMaterial({ color: colour, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const geo = new THREE.BufferGeometry().setFromPoints(points);
      const o = pairs ? new THREE.LineSegments(geo, material) : new THREE.LineLoop(geo, material);
      o.frustumCulled = false;
      this.space.add(o);
      this.fades.push({ material, at });
    };
    const name = (text: string, colour: string, at: THREE.Vector3, show: (span: number) => number) => {
      const sprite = label(text, colour);
      this.overview.add(sprite);
      this.names.push({ sprite, at, show });
    };

    const sun = disc('#fff', true);
    sun.scale.setScalar(0.1);
    this.overview.add(sun);
    name('Sun', '#ffe6b0', new THREE.Vector3(), () => 1);
    for (const [planet, colour] of PLANETS) {
      const body = Astronomy.Body[planet], period = Astronomy.PlanetOrbitalPeriod(body);
      const at = (days: number) => v(planetPosition(body, new Date(now.getTime() + days * 864e5)));
      const far = at(0).length();
      line(Array.from({ length: 160 }, (_, i) => at((i / 160) * period)), colour, (s) => 0.85 * (1 - smooth(s, far * 60, far * 200)));
      name(planet, colour, at(0), (s) => 1 - smooth(s, far * 3, far * 7));
    }
    // Circles to judge distance by, level with Earth's orbit.
    for (const au of [100, 1000, 10000, 100000]) {
      const seen = (s: number) => smooth(s, au * 0.5, au * 0.95) * (1 - smooth(s, au * 14, au * 40));
      line(Array.from({ length: 180 }, (_, i) => new THREE.Vector3(Math.cos(i * Math.PI / 90) * au, 0, Math.sin(i * Math.PI / 90) * au)), '#7fd1b9', (s) => 0.55 * seen(s));
      name(`${au.toLocaleString('en-GB')} AU`, '#7fd1b9', new THREE.Vector3(Math.cos(1) * au, 0, Math.sin(1) * au), (s) => seen(s) * (1 - smooth(s, au * 5, au * 9)));
    }
    // Comets on their measured orbits: long, narrow loops from every direction.
    const loops: THREE.Vector3[] = [];
    for (const [a, e, i, w, node] of comets) {
      const at = (k: number) => v(orbitPoint({ a, e, i, w, node }, (k / 72) * 2 * Math.PI));
      for (let k = 0; k < 72; k++) loops.push(at(k), at(k + 1));
    }
    line(loops, '#8fb8ff', (s) => 0.26 * smooth(s, 500, 5000), true);

    // The cloud itself. Evenly spread over the logarithm of distance, so it thins out with distance.
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const COUNT = 14000, pos = new Float32Array(COUNT * 3), glow = new Float32Array(COUNT);
    for (let n = 0; n < COUNT; n++) {
      const r = INNER * (OUTER / INNER) ** rnd() ** 0.72, y = rnd() * 2 - 1, a = rnd() * 2 * Math.PI, c = Math.sqrt(1 - y * y);
      pos.set([r * c * Math.cos(a), r * y, r * c * Math.sin(a)], n * 3);
      glow[n] = 0.25 + 0.75 * rnd() ** 3;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
    this.dots = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uFade: { value: 0 }, uScale: { value: 1 } },
      vertexShader: `attribute float glow; uniform float uScale; varying float vGlow;
        void main(){ vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; vGlow = glow; gl_PointSize = clamp((0.016 + 0.022 * glow) * uScale / -p.z, 1.6, 7.0); }`,
      fragmentShader: `uniform float uFade; varying float vGlow;
        void main(){ float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(0.68, 0.82, 1.0, smoothstep(0.5, 0.15, d) * vGlow * uFade); }`,
    });
    const points = new THREE.Points(geo, this.dots);
    points.frustumCulled = false;
    this.space.add(points);
  }

  /** Start again among the planets, ready to pull back. */
  restart() {
    if (reducedMotion.matches) { this.t = null; this.span = END; return; }
    this.t = 0;
    this.span = START;
  }
  get moving() { return this.t !== null; }
  /** The visitor takes over: stop where it is. */
  hold() { this.t = null; }
  zoom(factor: number) { this.span = THREE.MathUtils.clamp(this.span / factor, NEAREST, FURTHEST); }

  update(dt: number, pixels: number, _eye: THREE.Vector3 | null, arrived: boolean) {
    if (!this.overview.visible) return;
    this.build();
    if (this.t !== null && arrived) {
      this.t = Math.min(1, this.t + dt / SECONDS);
      // Even steps in the logarithm: each second multiplies the distance by about the same amount.
      const e = this.t * this.t * (3 - 2 * this.t);
      this.span = START * (END / START) ** e;
      if (this.t >= 1) this.t = null;
    }
    const k = OVERVIEW_RADIUS / this.span;
    this.space.scale.setScalar(k);
    for (const f of this.fades) f.material.opacity = f.at(this.span);
    for (const n of this.names) {
      const o = n.show(this.span);
      n.sprite.visible = o > 0.01;
      n.sprite.material.opacity = o;
      n.sprite.position.copy(n.at).multiplyScalar(k);
      n.sprite.scale.set(128 * this.textScale, 32 * this.textScale, 1);
    }
    if (this.dots) {
      this.dots.uniforms.uFade.value = smooth(this.span, 2500, 14000);
      this.dots.uniforms.uScale.value = pixels;
    }
  }
}
