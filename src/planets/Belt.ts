import * as THREE from 'three';
import * as Astronomy from 'astronomy-engine';
import belt from '../data/belt.json';
import kuiper from '../data/kuiper.json';
import { daysSince, keplerPosition, planetPosition, type Elements } from '../astro/orbits';
import { reducedMotion } from '../ui/dom';
import { asset, loadBlob } from './textures';

/** Size of every overview in the scene. */
export const OVERVIEW_RADIUS = 8.2;

/** A stop that opens on a view from outside instead of a globe. */
export interface Zone {
  readonly overview: THREE.Group;
  /** Drifting rocks round the worlds inside it, if it has any. */
  readonly rocks: THREE.Group;
  /** Files to download before it can be shown. */
  readonly files: string[];
  textScale: number;
  load(onProgress: (f: number) => void): Promise<void>;
  /** `eye` is the camera position in the zone's own coordinates; `arrived` is false in flight. */
  update(dt: number, pixels: number, eye: THREE.Vector3 | null, arrived: boolean): void;
}

interface BeltSettings {
  file: string;
  data: { epochMjd: number; count: number; range: number[][] };
  /** Scene units per astronomical unit. */
  au: number;
  /** Days of real motion shown each second. */
  daysPerSecond: number;
  /** Planets to draw: name, colour, dot size and whether to name them. */
  planets: [keyof typeof Astronomy.Body, string, number, boolean][];
  worlds: [string, Elements][];
  rocks: boolean;
  /** Dots grow from this magnitude to seven brighter. */
  faintest: number;
  dotSize: number;
  /** Colours for near and far, and the distances (AU) they apply to. */
  tint: [string, string, number, number];
}
export const ASTEROID_BELT: BeltSettings = {
  file: 'data/belt.bin', data: belt, au: OVERVIEW_RADIUS / 4.1, daysPerSecond: 10, rocks: true, faintest: 14, dotSize: 1,
  planets: [['Mercury', '#b9aea4', 0.013, false], ['Venus', '#ecd2a0', 0.013, false], ['Earth', '#7fb4ff', 0.013, true], ['Mars', '#e58b62', 0.013, true], ['Jupiter', '#e3c7a2', 0.022, true]],
  worlds: [['Ceres', belt.ceres], ['Vesta', belt.vesta]],
  tint: ['1.0, 0.86, 0.7', '0.74, 0.82, 0.95', 2.3, 3.1],
};
export const KUIPER_BELT: BeltSettings = {
  file: 'data/kuiper.bin', data: kuiper, au: OVERVIEW_RADIUS / 52, daysPerSecond: 365.25, rocks: false, faintest: 9, dotSize: 2.6,
  planets: [['Jupiter', '#e3c7a2', 0.013, false], ['Saturn', '#f2dba4', 0.013, false], ['Uranus', '#a8e4ea', 0.015, true], ['Neptune', '#7f9dff', 0.017, true]],
  worlds: [['Pluto', kuiper.pluto], ['Eris', kuiper.eris]],
  tint: ['0.72, 0.84, 1.0', '1.0, 0.8, 0.7', 44, 60],
};

export function label(text: string, colour: string) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.font = '600 34px "Hanken Grotesk Variable", "Hanken Grotesk", system-ui, sans-serif';
  g.textBaseline = 'middle';
  g.shadowColor = '#000'; g.shadowBlur = 8;
  g.fillStyle = colour;
  for (let i = 0; i < 2; i++) g.fillText(text, 26, 32);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, sizeAttenuation: false }));
  s.center.set(0, 0.5);
  return s;
}

export function disc(colour: string, soft: boolean) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const f = g.createRadialGradient(64, 64, 0, 64, 64, 62);
  f.addColorStop(0, '#fff');
  if (soft) { f.addColorStop(0.12, '#fff3d0'); f.addColorStop(0.2, 'rgba(255,205,120,0.45)'); f.addColorStop(1, 'rgba(255,170,80,0)'); }
  else { f.addColorStop(0.35, colour); f.addColorStop(0.8, colour); f.addColorStop(1, 'rgba(0,0,0,0)'); }
  g.fillStyle = f;
  g.fillRect(0, 0, 128, 128);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, sizeAttenuation: false }));
}

/** The asteroid belt or Kuiper Belt: an overview of real orbits and, for the first, invented rocks that drift around Ceres and Vesta. */
export class Belt implements Zone {
  readonly overview = new THREE.Group();
  readonly rocks = new THREE.Group();
  private days = 0;
  private start = new Date();
  private points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private movers: { at: (days: number) => [number, number, number]; parts: THREE.Sprite[] }[] = [];
  private pieces: { mesh: THREE.InstancedMesh; index: number; pos: THREE.Vector3; axis: THREE.Vector3; turn: number; size: number }[] = [];

  readonly files: string[];

  constructor(private set: BeltSettings) {
    this.files = [set.file];
    this.overview.visible = this.rocks.visible = false;
  }
  /** Ecliptic coordinates (z north) to scene coordinates (y up). */
  private place(v: THREE.Vector3, [x, y, z]: [number, number, number]) { const k = this.set.au; return v.set(x * k, z * k, -y * k); }

  /** Download the orbits and build the overview, once. */
  async load(onProgress: (f: number) => void) {
    const blob = await loadBlob(asset(this.set.file), onProgress);
    const { data: belt, au, faintest, dotSize, tint } = this.set;
    if (this.points) return;
    const data = new Uint16Array(await blob.arrayBuffer());
    if (data.length !== belt.count * 7) throw new Error('The asteroid file is incomplete');
    const interleaved = new THREE.InterleavedBuffer(data, 7);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.InterleavedBufferAttribute(interleaved, 3, 0, true)); // a, e, i
    geo.setAttribute('angles', new THREE.InterleavedBufferAttribute(interleaved, 3, 3, true)); // w, node, M
    geo.setAttribute('bright', new THREE.InterleavedBufferAttribute(interleaved, 1, 6, true)); // H
    const [lo, hi] = belt.range[0], [dim, bright] = [belt.range[6][0], belt.range[6][1]];
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uDays: { value: 0 }, uScale: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec3 angles; attribute float bright;
        uniform float uDays, uScale; varying float vGlow; varying vec3 vTint;
        void main(){
          float a = mix(${lo.toFixed(1)}, ${hi.toFixed(1)}, position.x), e = position.y, inc = position.z * ${((belt.range[2][1] * Math.PI) / 180).toFixed(7)};
          vec3 g = angles * 6.2831853;
          float M = mod(g.z + 0.01720209895 / (a * sqrt(a)) * uDays, 6.2831853), E = M;
          for (int k = 0; k < 5; k++) E -= (E - e * sin(E) - M) / (1.0 - e * cos(E));
          vec2 p = a * vec2(cos(E) - e, sqrt(1.0 - e * e) * sin(E));
          float cw = cos(g.x), sw = sin(g.x), cn = cos(g.y), sn = sin(g.y), ci = cos(inc);
          vec2 q = vec2(cw * p.x - sw * p.y, sw * p.x + cw * p.y);
          vec3 w = vec3(cn * q.x - sn * ci * q.y, sin(inc) * q.y, -(sn * q.x + cn * ci * q.y)) * ${au.toFixed(6)};
          vec4 v = modelViewMatrix * vec4(w, 1.0);
          gl_Position = projectionMatrix * v;
          float big = clamp((${faintest.toFixed(1)} - mix(${dim.toFixed(1)}, ${bright.toFixed(1)}, bright)) / 7.0, 0.0, 1.0);
          float size = (0.035 + 0.05 * big) * ${dotSize.toFixed(2)} * uScale / -v.z;
          gl_PointSize = clamp(size, 1.5, 14.0);
          // Dots smaller than a pixel get fainter instead.
          vGlow = clamp(size / 1.5, 0.25, 1.0) * (0.45 + 0.55 * big);
          vTint = mix(vec3(${tint[0]}), vec3(${tint[1]}), smoothstep(${tint[2].toFixed(1)}, ${tint[3].toFixed(1)}, a));
        }`,
      fragmentShader: `varying float vGlow; varying vec3 vTint;
        void main(){ float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vTint, smoothstep(0.5, 0.2, d) * vGlow); }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.overview.add(this.points);

    const sun = disc('#fff', true);
    sun.scale.setScalar(0.11);
    const sunName = label('Sun', '#ffe6b0');
    this.overview.add(sun, sunName);
    this.size(sunName);
    for (const [name, colour, size, named] of this.set.planets) {
      const body = Astronomy.Body[name];
      const at = (days: number) => planetPosition(body, new Date(this.start.getTime() + days * 864e5));
      const period = Astronomy.PlanetOrbitalPeriod(body);
      this.path(Array.from({ length: 160 }, (_, i) => at((i / 160) * period)), colour, 0.5);
      this.mover(name, colour, size, at, named);
    }
    for (const [name, o] of this.set.worlds) {
      const offset = daysSince(belt.epochMjd, this.start);
      const at = (days: number) => keplerPosition(o, offset + days);
      const period = 365.25 * o.a ** 1.5;
      this.path(Array.from({ length: 160 }, (_, i) => at((i / 160) * period)), '#7fd1b9', 0.75);
      this.mover(name, '#7fd1b9', 0.015, at, true);
    }
    this.update(0, 1000, null);
  }

  private path(points: [number, number, number][], colour: string, opacity: number) {
    const geo = new THREE.BufferGeometry().setFromPoints(points.map((p) => this.place(new THREE.Vector3(), p)));
    this.overview.add(new THREE.LineLoop(geo, new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity, depthWrite: false })));
  }
  private mover(name: string, colour: string, size: number, at: (days: number) => [number, number, number], named: boolean) {
    const dot = disc(colour, false);
    dot.scale.setScalar(size);
    const parts = [dot];
    if (named) { const t = label(name, colour); this.size(t); parts.push(t); }
    this.overview.add(...parts);
    this.movers.push({ at, parts });
  }
  private names: THREE.Sprite[] = [];
  private size(s: THREE.Sprite) { this.names.push(s); }

  /** Rocks are made only when first needed. Their shapes and positions are invented. */
  private makeRocks() {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const COUNT = 90;
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
    for (let kind = 0; kind < 4; kind++) {
      const geo = rockGeometry(rnd);
      const mesh = new THREE.InstancedMesh(geo, m, COUNT);
      mesh.frustumCulled = false;
      for (let i = 0; i < COUNT; i++) {
        // A thick disc of rocks around the globe, leaving space next to it.
        const r = 2.4 + 26 * rnd() ** 1.3, a = rnd() * 2 * Math.PI;
        const pos = new THREE.Vector3(Math.cos(a) * r, (rnd() - 0.5) * (3 + r * 0.55), Math.sin(a) * r);
        const axis = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
        this.pieces.push({ mesh, index: i, pos, axis, turn: (rnd() - 0.5) * 0.7, size: 0.018 + 0.16 * rnd() ** 4 });
      }
      this.rocks.add(mesh);
    }
  }
  private clock = 0;

  update(dt: number, pixels: number, eye: THREE.Vector3 | null) {
    if (this.overview.visible || !eye) {
      if (!reducedMotion.matches) this.days += dt * this.set.daysPerSecond;
      if (this.points) {
        this.points.material.uniforms.uDays.value = daysSince(this.set.data.epochMjd, this.start) + this.days;
        this.points.material.uniforms.uScale.value = pixels;
      }
      for (const m of this.movers) { const p = m.at(this.days); for (const s of m.parts) this.place(s.position, p); }
      // Keep names the same size on every screen: 128 x 32 pixels.
      const k = this.textScale;
      for (const n of this.names) n.scale.set(128 * k, 32 * k, 1);
    }
    if (this.set.rocks && this.rocks.visible && eye) {
      if (!this.pieces.length) this.makeRocks();
      if (!reducedMotion.matches) this.clock += dt;
      const at = eye.clone().divideScalar(this.rocks.scale.x);
      for (const p of this.pieces) {
        P.copy(p.pos).applyAxisAngle(UP, this.clock * 0.012);
        // Shrink away anything about to cover the view.
        const near = THREE.MathUtils.smoothstep(P.distanceTo(at), 0.5, 1.6);
        M.compose(P, Q.setFromAxisAngle(p.axis, 1 + this.clock * p.turn), S.setScalar(p.size * near));
        p.mesh.setMatrixAt(p.index, M);
      }
      for (const c of this.rocks.children) (c as THREE.InstancedMesh).instanceMatrix.needsUpdate = true;
    }
  }
  textScale = 0.001;
}
const UP = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), M = new THREE.Matrix4();

function rockGeometry(rnd: () => number) {
  // Detail 12 gives about 1,700 vertices after merging the shared ones.
  const ico = new THREE.IcosahedronGeometry(1, 12).getAttribute('position');
  const index: number[] = [], points: THREE.Vector3[] = [], seen = new Map<string, number>();
  for (let i = 0; i < ico.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(ico, i);
    const key = [v.x, v.y, v.z].map((n) => n.toFixed(4)).join();
    if (!seen.has(key)) { seen.set(key, points.length); points.push(v); }
    index.push(seen.get(key)!);
  }
  const waves = Array.from({ length: 22 }, (_, i) => ({
    dir: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize().multiplyScalar(1.2 + i * 0.55),
    phase: rnd() * 6.28, amp: 0.13 / (1 + i * 0.42),
  }));
  const pits = Array.from({ length: 13 }, () => ({ at: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), r: 0.15 + 0.4 * rnd() ** 2 }));
  const stretch = new THREE.Vector3(1.25 + rnd() * 0.5, 0.7 + rnd() * 0.25, 0.8 + rnd() * 0.3);
  const colours: number[] = [];
  const tint = new THREE.Color().setHSL(0.07 + rnd() * 0.03, 0.08 + rnd() * 0.12, 0.22 + rnd() * 0.1);
  const pos = points.flatMap((v) => {
    let r = 1, shade = 1;
    for (const w of waves) r += w.amp * Math.sin(v.dot(w.dir) + w.phase);
    for (const p of pits) {
      const d = v.distanceTo(p.at) / p.r;
      if (d < 1) { r -= p.r * 0.32 * (1 - d * d); shade *= 0.82 + 0.18 * d; } else if (d < 1.35) r += p.r * 0.09 * (1.35 - d) / 0.35;
    }
    colours.push(tint.r * shade, tint.g * shade, tint.b * shade);
    return v.clone().multiplyScalar(r).multiply(stretch).toArray();
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}
