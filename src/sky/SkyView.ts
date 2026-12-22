import * as THREE from 'three';
import constellations from '../data/constellations.json';
import {
  altAzToView, applyM3, bodyMagnitude, bodyPosition, constellationAt, equatorialToView, equatorialVector,
  moonFrame, SKY_BODIES, viewToAltAz, type Position, type SkyBody,
} from '../astro/ephemeris';
import { h, reducedMotion } from '../ui/dom';

/** [ra deg, dec deg, magnitude, B-V, proper name, Bayer, constellation, light years] */
export type Star = [number, number, number, number, string, string, string, number];
export type SkyObject = { kind: 'body'; body: SkyBody } | { kind: 'star'; index: number };

const R = 100;
const RAD = Math.PI / 180;

const BODY_COLOUR: Record<SkyBody, string> = {
  Sun: '#fff3d6', Moon: '#f3f1ea', Mercury: '#d9d2c5', Venus: '#fffbe8', Mars: '#ff9a6b',
  Jupiter: '#ffe9c9', Saturn: '#f2dba4', Uranus: '#b8e8ee', Neptune: '#9db8ff',
};

/** Approximate colour of a star from its B-V index. */
function starColour(bv: number): THREE.Color {
  const stops: [number, string][] = [[-0.3, '#a6c0ff'], [0, '#d2deff'], [0.4, '#fbf8ff'], [0.65, '#fff1dc'], [1, '#ffd9a8'], [1.5, '#ffbe85'], [2, '#ff9f66']];
  for (let i = 1; i < stops.length; i++) {
    if (bv <= stops[i][0]) {
      const t = Math.max(0, (bv - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]));
      return new THREE.Color(stops[i - 1][1]).lerp(new THREE.Color(stops[i][1]), t);
    }
  }
  return new THREE.Color(stops[stops.length - 1][1]);
}

const pointVertex = /* glsl */ `
  attribute float mag; attribute vec3 tint; attribute float phase;
  uniform float uScale, uLimit, uTime, uTwinkle, uHorizon;
  varying vec3 vTint; varying float vAlpha;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewMatrix * world;
    float bright = pow(10.0, -0.16 * mag);
    gl_PointSize = clamp(13.0 * bright, 2.6, 30.0) * uScale;
    float up = uHorizon > 0.5 ? smoothstep(-0.002, 0.05, normalize(world.xyz).y) : 1.0;
    float shimmer = 1.0 - uTwinkle * 0.28 * (0.5 + 0.5 * sin(uTime * (2.0 + phase * 3.0) + phase * 40.0));
    vAlpha = up * shimmer * smoothstep(0.0, 1.2, uLimit - mag) * clamp(1.3 - 0.12 * mag, 0.45, 1.0);
    vTint = tint;
    if (vAlpha < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const pointFragment = /* glsl */ `
  varying vec3 vTint; varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float core = smoothstep(0.5, 0.12, d);
    float halo = pow(max(0.0, 1.0 - d), 2.5) * 0.55;
    gl_FragColor = vec4(mix(vTint, vec3(1.0), core * 0.35), (core + halo) * vAlpha);
    #include <colorspace_fragment>
  }`;

export function starPoints(stars: Star[], horizon: boolean): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(stars.length * 3);
  const tint = new Float32Array(stars.length * 3);
  stars.forEach((s, i) => {
    pos.set(equatorialVector(s[0], s[1]).map((v) => v * R), i * 3);
    starColour(s[3]).toArray(tint, i * 3);
  });
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
  geo.setAttribute('mag', new THREE.BufferAttribute(new Float32Array(stars.map((s) => s[2])), 1));
  geo.setAttribute('phase', new THREE.BufferAttribute(new Float32Array(stars.map((_, i) => (i * 0.618) % 1)), 1));
  const points = new THREE.Points(geo, pointMaterial(horizon));
  points.frustumCulled = false;
  return points;
}

function pointMaterial(horizon: boolean) {
  return new THREE.ShaderMaterial({
    vertexShader: pointVertex, fragmentShader: pointFragment,
    uniforms: { uScale: { value: 1 }, uLimit: { value: 6.5 }, uTime: { value: 0 }, uTwinkle: { value: 0 }, uHorizon: { value: horizon ? 1 : 0 } },
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

interface Label { el: HTMLElement; at: () => [number, number, number]; show: () => boolean; dy: number }

export class SkyView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  date = new Date();
  azimuth = 180;
  altitude = 28;
  fov = 65;
  showLines = true;
  showLabels = true;
  selected: SkyObject | null = null;
  positions = {} as Record<SkyBody, Position & { magnitude: number }>;

  private matrix = equatorialToView(this.date);
  private starfield: ReturnType<typeof starPoints>;
  private lines: THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private planets: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private moon: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private labels: Label[] = [];
  private reticle = h('div', { class: 'reticle', hidden: true });
  private flight: { from: number[]; to: number[]; t: number } | null = null;
  private width = 1;
  private height = 1;

  constructor(readonly stars: Star[], private layer: HTMLElement, moonTexture: Promise<THREE.Texture>) {
    this.dome = this.makeDome();
    this.starfield = starPoints(stars, true);
    this.starfield.matrixAutoUpdate = false;
    this.lines = this.makeLines();
    this.planets = this.makePlanets();
    this.moon = this.makeMoon();
    moonTexture.then((t) => { this.moon.material.uniforms.map.value = t; this.moon.visible = true; }, () => { /* the label still marks the Moon */ });
    [this.dome, this.lines, this.starfield, this.planets, this.moon].forEach((o, i) => { o.renderOrder = i; this.scene.add(o); });
    this.makeLabels();
    layer.append(this.reticle);
    this.setDate(this.date);
  }

  // --- construction ---------------------------------------------------------

  private makeDome() {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthTest: false, depthWrite: false,
      uniforms: { uSun: { value: new THREE.Vector3() }, uAlt: { value: -30 } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vDir; uniform vec3 uSun; uniform float uAlt;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
        void main() {
          vec3 d = normalize(vDir);
          float up = max(d.y, 0.0);
          float night = smoothstep(-6.0, -17.0, uAlt);
          float day = smoothstep(-5.0, 6.0, uAlt);
          float near = max(dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), normalize(vec3(uSun.x, 0.0, uSun.z) + 1e-5)), 0.0);
          vec3 zenith = mix(mix(vec3(0.018,0.045,0.12), vec3(0.055,0.16,0.40), day), vec3(0.003,0.006,0.016), night);
          vec3 low = mix(mix(vec3(0.07,0.13,0.24), vec3(0.32,0.50,0.70), day), vec3(0.013,0.022,0.042), night);
          float dusk = (1.0 - night) * (1.0 - day * 0.92);
          low += dusk * pow(near, 2.5) * vec3(0.62, 0.25, 0.07);
          vec3 c = mix(low, zenith, 1.0 - pow(1.0 - up, 4.0 + 3.0 * night));
          float s = max(dot(d, uSun), 0.0);
          // Measured on the screen, so that the Sun's disc stays round near the edges too.
          vec3 dv = mat3(viewMatrix) * d, sv = mat3(viewMatrix) * uSun;
          float gap = length(dv.xy / dv.z - sv.xy / sv.z);
          float disc = sv.z < -0.05 ? 1.0 / sqrt(1.0 + gap * gap) : 0.0;
          c += step(-1.0, uAlt) * (pow(disc, 6000.0) * 3.0 + pow(disc, 300.0) * 0.6 + pow(s, 14.0) * 0.12) * vec3(1.0,0.93,0.78);
          // The ground: a plain dark plane, not a model of the real skyline.
          vec3 ground = mix(vec3(0.022,0.034,0.038), vec3(0.003,0.006,0.009), night) * (1.0 - 0.6 * smoothstep(0.0, -0.5, d.y));
          c = mix(ground, c, smoothstep(-0.003, 0.001, d.y));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
          gl_FragColor.rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0; // hide banding
        }`,
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(200, 48, 32), mat);
    mesh.frustumCulled = false;
    return mesh;
  }

  private makeLines() {
    const pts: number[] = [];
    for (const c of constellations) {
      for (const line of c.lines as number[][][]) {
        for (let i = 1; i < line.length; i++) {
          for (const [ra, dec] of [line[i - 1], line[i]]) pts.push(...equatorialVector(ra, dec).map((v) => v * R));
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false,
      uniforms: { uAlpha: { value: 0.4 } },
      vertexShader: 'varying float vY; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'varying float vY; uniform float uAlpha; void main(){ if (vY < 0.0) discard; gl_FragColor = vec4(0.42,0.68,0.72,uAlpha); }',
    });
    const mesh = new THREE.LineSegments(geo, mat);
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Mercury to Neptune as points; the Sun is drawn by the dome and the Moon is a mesh. */
  private makePlanets() {
    const list = SKY_BODIES.slice(2);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(list.length * 3), 3));
    geo.setAttribute('mag', new THREE.BufferAttribute(new Float32Array(list.length), 1));
    geo.setAttribute('phase', new THREE.BufferAttribute(new Float32Array(list.length), 1));
    geo.setAttribute('tint', new THREE.Float32BufferAttribute(list.flatMap((b) => new THREE.Color(BODY_COLOUR[b]).toArray()), 3));
    const p = new THREE.Points(geo, pointMaterial(true));
    p.frustumCulled = false;
    return p;
  }

  private makeMoon() {
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { map: { value: null }, uSun: { value: new THREE.Vector3(1, 0, 0) } },
      // A wide view stretches anything near its edges. Draw the Moon as it looks in the
      // middle of the view, then slide it into place, so that it is round everywhere.
      vertexShader: /* glsl */ `
        varying vec3 vN; varying vec2 vUv;
        void main(){
          vUv = uv;
          vN = normalize(mat3(modelMatrix) * normal);
          vec3 c = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          vec3 o = mat3(modelViewMatrix) * position;
          float away = length(c);
          vec3 a = c / away; // turn this direction on to (0, 0, -1)
          vec3 k = vec3(-a.y, a.x, 0.0);
          vec3 turned = o * -a.z + cross(k, o) + k * dot(k, o) / max(1.0 - a.z, 1e-4);
          gl_Position = projectionMatrix * vec4(c, 1.0);
          gl_Position.xy += vec2(projectionMatrix[0][0], projectionMatrix[1][1]) * turned.xy / away * gl_Position.w;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vN; varying vec2 vUv; uniform sampler2D map; uniform vec3 uSun;
        void main(){
          float lit = smoothstep(-0.02, 0.25, dot(normalize(vN), uSun));
          vec3 c = pow(texture2D(map, vUv).rgb, vec3(0.8)) * 2.3;
          gl_FragColor = vec4(c * (lit + 0.012), 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat);
    m.visible = false;
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    return m;
  }

  private makeLabels() {
    const add = (text: string, cls: string, at: Label['at'], show: Label['show'], dy = 0) => {
      const el = h('span', { class: `sky-label ${cls}` }, text);
      this.layer.append(el);
      this.labels.push({ el, at, show, dy });
    };
    for (const [text, az] of [['N', 0], ['NE', 45], ['E', 90], ['SE', 135], ['S', 180], ['SW', 225], ['W', 270], ['NW', 315]] as const) {
      add(text, text.length === 1 ? 'compass major' : 'compass', () => altAzToView(0, az), () => true, -14);
    }
    for (const c of constellations) {
      const v = equatorialVector(c.label[0], c.label[1]);
      add(c.name, 'constellation', () => applyM3(this.matrix, v), () => this.showLabels && this.starLimit > 2);
    }
    for (const b of SKY_BODIES) {
      add(b, 'body', () => this.bodyVector(b), () => this.showLabels && this.bodyVisible(b), b === 'Sun' || b === 'Moon' ? 28 : 16);
    }
    this.stars.forEach((s, i) => {
      if (s[4] && s[2] < 1.7) add(s[4], 'star', () => this.starVector(i), () => this.showLabels && this.starLimit > s[2] + 1, 12);
    });
  }

  // --- state ----------------------------------------------------------------

  setDate(date: Date) {
    this.date = date;
    this.matrix = equatorialToView(date);
    const m = this.matrix;
    const m4 = new THREE.Matrix4().set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1);
    for (const o of [this.starfield, this.lines]) { o.matrix.copy(m4); o.matrixWorldNeedsUpdate = true; }

    for (const b of SKY_BODIES) this.positions[b] = { ...bodyPosition(b, date), magnitude: bodyMagnitude(b, date).mag };
    const pos = this.planets.geometry.getAttribute('position') as THREE.BufferAttribute;
    const mag = this.planets.geometry.getAttribute('mag') as THREE.BufferAttribute;
    SKY_BODIES.slice(2).forEach((b, i) => {
      pos.setXYZ(i, ...(this.bodyVector(b).map((v) => v * R) as [number, number, number]));
      mag.setX(i, this.positions[b].magnitude);
    });
    pos.needsUpdate = mag.needsUpdate = true;

    const f = moonFrame(date);
    const [x, y, s] = [f.meridian, f.pole, f.sun].map((v) => new THREE.Vector3(...applyM3(m, v)));
    this.moonBasis.makeBasis(x, y, new THREE.Vector3().crossVectors(x, y));
    this.moon.material.uniforms.uSun.value.copy(s);

    const alt = this.positions.Sun.altitude;
    this.dome.material.uniforms.uAlt.value = alt;
    this.dome.material.uniforms.uSun.value.set(...this.bodyVector('Sun'));
    this.starfield.material.uniforms.uLimit.value = this.starLimit;
    this.planets.material.uniforms.uLimit.value = this.starLimit + 3; // keep faint planets findable at night
    this.lines.material.uniforms.uAlpha.value = 0.42 * THREE.MathUtils.smoothstep(this.starLimit, 1, 5);
  }
  private moonBasis = new THREE.Matrix4();

  /** Faintest magnitude shown, from full daylight to astronomical darkness. */
  get starLimit() {
    return THREE.MathUtils.mapLinear(THREE.MathUtils.clamp(this.positions.Sun.altitude, -16, 0), 0, -16, -4, 7.7);
  }

  bodyVector(b: SkyBody) { return altAzToView(this.positions[b].altitude, this.positions[b].azimuth); }
  starVector(i: number) { return applyM3(this.matrix, equatorialVector(this.stars[i][0], this.stars[i][1])); }
  objectVector(o: SkyObject) { return o.kind === 'body' ? this.bodyVector(o.body) : this.starVector(o.index); }
  objectAltAz(o: SkyObject) { return viewToAltAz(this.objectVector(o)); }

  private bodyVisible(b: SkyBody) {
    if (this.positions[b].altitude < 0) return false;
    return b === 'Sun' || b === 'Moon' || this.starLimit + 3 > this.positions[b].magnitude;
  }

  starInfo(i: number) {
    const s = this.stars[i];
    return { name: s[4], bayer: s[5], constellation: constellationAt(s[0] / 15, s[1]), magnitude: s[2], lightYears: s[7], ra: s[0] / 15, dec: s[1] };
  }

  // --- camera and picking ---------------------------------------------------

  resize(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.camera.aspect = width / height;
  }

  drag(dx: number, dy: number) {
    this.flight = null;
    const perPx = this.fov / this.height;
    this.azimuth = (this.azimuth - (dx * perPx) / Math.max(0.25, Math.cos(this.altitude * RAD)) + 360) % 360;
    this.altitude = THREE.MathUtils.clamp(this.altitude + dy * perPx, -25, 89.5);
  }

  zoom(factor: number) {
    this.fov = THREE.MathUtils.clamp(this.fov / factor, 6, 95);
  }

  /** Turn towards an object. On narrow screens it sits high up, clear of the bottom sheet. */
  lookAt(o: SkyObject) {
    const { altitude, azimuth } = this.objectAltAz(o);
    const alt = THREE.MathUtils.clamp(altitude - (this.width <= 760 ? this.fov * 0.24 : 0), -25, 89);
    const turn = ((azimuth - this.azimuth + 540) % 360) - 180;
    this.flight = { from: [this.azimuth, this.altitude], to: [this.azimuth + turn, alt], t: reducedMotion.matches ? 1 : 0 };
  }

  /** Tip the view straight up, as the tour leaves the ground. */
  lookUp() { this.flight = { from: [this.azimuth, this.altitude], to: [this.azimuth, 89], t: 0 }; }

  private toScreen(v: [number, number, number]) {
    this.tmp.set(...v).multiplyScalar(R).project(this.camera);
    return { x: ((this.tmp.x + 1) / 2) * this.width, y: ((1 - this.tmp.y) / 2) * this.height, front: this.tmp.z < 1 };
  }
  private tmp = new THREE.Vector3();

  pick(x: number, y: number): SkyObject | null {
    let best: SkyObject | null = null;
    let score = 30;
    const consider = (o: SkyObject, v: [number, number, number], bonus: number) => {
      if (v[1] < -0.005) return;
      const p = this.toScreen(v);
      const d = Math.hypot(p.x - x, p.y - y);
      if (p.front && d < 26 && d - bonus < score) { score = d - bonus; best = o; }
    };
    for (const b of SKY_BODIES) if (this.bodyVisible(b)) consider({ kind: 'body', body: b }, this.bodyVector(b), 14);
    const limit = Math.min(6.5, this.starLimit);
    for (let i = 0; i < this.stars.length && this.stars[i][2] < limit; i++) {
      consider({ kind: 'star', index: i }, this.starVector(i), Math.max(0, 9 - 2 * this.stars[i][2]));
    }
    return best;
  }

  update(dt: number, time: number, pixelRatio: number) {
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / 1.3);
      const e = f.t * f.t * (3 - 2 * f.t);
      this.azimuth = (f.from[0] + (f.to[0] - f.from[0]) * e + 360) % 360;
      this.altitude = f.from[1] + (f.to[1] - f.from[1]) * e;
      if (f.t >= 1) this.flight = null;
    }
    this.camera.fov = this.fov;
    this.camera.lookAt(...altAzToView(this.altitude, this.azimuth));
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();

    const scale = pixelRatio * Math.min(1.7, Math.pow(65 / this.fov, 0.3));
    for (const p of [this.starfield, this.planets]) {
      p.material.uniforms.uScale.value = p === this.planets ? scale * 1.15 : scale;
      p.material.uniforms.uTime.value = time;
    }
    this.starfield.material.uniforms.uTwinkle.value = reducedMotion.matches ? 0 : 1;
    this.lines.visible = this.showLines;

    // The real Moon is only half a degree wide, so draw it at least 30 px across.
    const real = Math.asin(1737.4 / (this.positions.Moon.distanceAu * 149597870.7));
    const pxPerRad = this.height / (this.fov * RAD);
    const radius = 90 * Math.max(real, 15 / pxPerRad);
    const [mx, my, mz] = this.bodyVector('Moon').map((v) => v * 90);
    this.moon.matrix.copy(this.moonBasis).scale(new THREE.Vector3(radius, radius, radius)).setPosition(mx, my, mz);
    this.moon.matrixWorldNeedsUpdate = true;
    if (this.moon.material.uniforms.map.value) this.moon.visible = this.positions.Moon.altitude > -0.3;

    this.placeLabels();
  }

  private placeLabels() {
    const place = (el: HTMLElement, v: [number, number, number], visible: boolean, dy: number) => {
      const p = visible ? this.toScreen(v) : null;
      const on = !!p && p.front && p.x > -60 && p.x < this.width + 60 && p.y > -20 && p.y < this.height + 20 && !(p.y < 78 && p.x < 330);
      if (el.hidden === on) el.hidden = !on;
      if (on) el.style.transform = `translate(${p.x.toFixed(1)}px,${(p.y + dy).toFixed(1)}px) translate(-50%,-50%)`;
    };
    for (const l of this.labels) {
      const v = l.at();
      place(l.el, v, l.show() && (v[1] > 0.02 || l.el.classList.contains('compass')), l.dy);
    }
    const s = this.selected;
    place(this.reticle, s ? this.objectVector(s) : [0, 0, 0], !!s, 0);
  }
}
