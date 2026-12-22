import * as THREE from 'three';
import { starPoints, type Star } from '../sky/SkyView';
import { reducedMotion } from '../ui/dom';
import { lonLatToVector } from '../map/coords';
import { ATMOSPHERE, LAYERS, planetFacts, PLANETS, type MapLayer, type PlanetId } from './config';
import { asset, globeTexture, loadBlob, textureUrl } from './textures';

const RAD = Math.PI / 180;
const FOV = 40;
const ARRIVAL_AZ = 0.5;
/** Longitude facing the visitor on arrival. */
const OPENING_LON: Record<PlanetId, number> = { mercury: 175, venus: 5, earth: -10, mars: -95, jupiter: 118, saturn: -15, uranus: 0, neptune: 22 };
/** Distances covered by the ring texture, in km from Saturn's centre (checked against the Cassini Division). */
const RING_KM = [70280, 140730];

/** Radii are compressed (square root of true size) so every planet is visible. */
export const displayRadius = (id: PlanetId) => Math.sqrt(planetFacts(id).physical.equatorialRadiusKm / 6378.137);

/**
 * NASA lists tilts above 90 degrees for planets that spin backwards. The maps put
 * north at the top, so lean the north pole by the supplement and reverse the spin:
 * physically the same thing.
 */
export function poleAndSpin(tilt: number) {
  return tilt > 90 ? { lean: 180 - tilt, spin: -1 } : { lean: tilt, spin: 1 };
}

interface Planet {
  id: PlanetId;
  radius: number;
  root: THREE.Group;
  /** Rotates with the planet: markers and maps are fixed to it. */
  spinner: THREE.Group;
  globe: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  layer: MapLayer | null;
}
interface Orbit { target: THREE.Vector3; az: number; el: number; dist: number }

const ease = (t: number) => t * t * t * (t * (6 * t - 15) + 10);
const clamp = THREE.MathUtils.clamp;

export class SpaceView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.02, 1500);
  readonly planets = {} as Record<PlanetId, Planet>;
  focus: PlanetId = 'earth';
  spinning = true;

  private orbit: Orbit = { target: new THREE.Vector3(), az: 0.4, el: 0.2, dist: 6 };
  private flight: { from: Orbit; to: Orbit; t: number; seconds: number; hop: number; done?: () => void } | null = null;
  private stars: ReturnType<typeof starPoints>;
  private light = new THREE.DirectionalLight('#fff6ea', 3.1);
  private width = 1;
  private height = 1;
  /** Screen edges covered by panels, in pixels; the planet is centred in what is left. */
  private inset = { right: 0, bottom: 0 };
  private shown = { right: 0, bottom: 0 };
  private recent: PlanetId[] = [];

  constructor(private renderer: THREE.WebGLRenderer, stars: Star[]) {
    this.stars = starPoints(stars, false);
    // Drawn with the solid objects, before the planets, so that planets cover it.
    this.stars.material.transparent = false;
    this.stars.renderOrder = -1;
    this.scene.add(this.stars, this.light, this.light.target, new THREE.AmbientLight('#9fb4d8', 0.28));
    let x = 0;
    PLANETS.forEach((id, i) => {
      const radius = displayRadius(id);
      x += (i ? displayRadius(PLANETS[i - 1]) : 0) + radius + 16;
      this.planets[id] = this.makePlanet(id, radius, new THREE.Vector3(x, Math.sin(i * 1.7) * 2.5, Math.cos(i * 2.1) * 7));
    });
  }

  private makePlanet(id: PlanetId, radius: number, position: THREE.Vector3): Planet {
    const p = planetFacts(id).physical;
    const root = new THREE.Group();
    root.position.copy(position);
    const tilt = new THREE.Group();
    tilt.rotation.z = -poleAndSpin(p.axialTiltDeg).lean * RAD;
    const spinner = new THREE.Group();
    const oblate = p.polarRadiusKm / p.equatorialRadiusKm;
    spinner.scale.set(radius, radius * oblate, radius);
    const globe = new THREE.Mesh(
      new THREE.SphereGeometry(1, 128, 80),
      new THREE.MeshStandardMaterial({ color: '#2a3444', roughness: 1, metalness: 0 }),
    );
    spinner.add(globe);
    tilt.add(spinner);
    root.add(tilt);

    const glow = ATMOSPHERE[id];
    if (glow) {
      const air = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
        uniforms: { uColour: { value: new THREE.Color(glow) }, uLight: { value: this.light.position } },
        vertexShader: 'varying vec3 vN; varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vP = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: /* glsl */ `
          varying vec3 vN; varying vec3 vP; uniform vec3 uColour; uniform vec3 uLight;
          void main(){
            float rim = max(0.0, -dot(normalize(vN), normalize(cameraPosition - vP)));
            float sun = smoothstep(-0.35, 0.7, dot(normalize(vN), normalize(uLight - vP)));
            gl_FragColor = vec4(uColour, pow(rim, 3.0) * 6.0 * sun);
          }`,
      }));
      air.scale.set(radius * 1.05, radius * oblate * 1.05, radius * 1.05);
      tilt.add(air);
    }
    if (id === 'saturn') tilt.add(this.makeRings(radius, p.equatorialRadiusKm));
    this.scene.add(root);
    return { id, radius, root, spinner, globe, layer: null };
  }

  private makeRings(radius: number, planetKm: number) {
    const [inner, outer] = RING_KM.map((km) => (km / planetKm) * radius);
    const geo = new THREE.RingGeometry(inner, outer, 180, 1);
    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (Math.hypot(pos.getX(i), pos.getY(i)) - inner) / (outer - inner), 0.5);
    const mat = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false, opacity: 0 });
    new THREE.TextureLoader().loadAsync(asset('textures/2k/saturn-ring.webp')).then((t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      mat.map = t;
      mat.opacity = 1;
      mat.color.set('#ffffff').multiplyScalar(1.5);
      mat.needsUpdate = true;
    }, () => { this.ringsFailed = true; });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
  }
  ringsFailed = false;
  private leaving: PlanetId = 'earth';

  // --- textures -------------------------------------------------------------

  /** Put a map on a globe, loading it first if needed. */
  async setLayer(id: PlanetId, layer: MapLayer, onProgress: (f: number) => void) {
    const p = this.planets[id];
    this.recent = [id, ...this.recent.filter((x) => x !== id)];
    if (p.layer === layer) { onProgress(1); return; }
    const texture = await globeTexture(await loadBlob(textureUrl(layer), onProgress), this.renderer);
    p.globe.material.map?.dispose();
    p.globe.material.map = texture;
    p.globe.material.color.set('#ffffff');
    p.globe.material.needsUpdate = true;
    p.layer = layer;
    // Keep graphics memory in check: only the last three planets stay loaded.
    for (const old of this.recent.splice(3)) {
      const m = this.planets[old].globe.material;
      m.map?.dispose();
      m.map = null;
      m.color.set('#2a3444');
      m.needsUpdate = true;
      this.planets[old].layer = null;
    }
  }

  /** Quietly download the next planet's map while the visitor reads. */
  preload(id: PlanetId) { loadBlob(textureUrl(LAYERS[id][0])).catch(() => { /* retried on arrival */ }); }

  // --- camera ---------------------------------------------------------------

  resize(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.camera.aspect = width / height;
  }

  setInset(right: number, bottom: number) { this.inset = { right, bottom }; }

  private fitDistance(id: PlanetId, fill = 0.36) {
    const w = this.width - this.inset.right;
    const h = this.height - this.inset.bottom - 60;
    const px = Math.max(60, Math.min(w, h) * (id === 'saturn' ? fill * 0.56 : fill));
    return (this.planets[id].radius * this.height) / 2 / Math.tan((FOV / 2) * RAD) / px;
  }

  /** Jump straight to a planet, or fly there. */
  goTo(id: PlanetId, fly: boolean, done?: () => void) {
    const same = this.focus === id;
    this.leaving = this.focus;
    this.focus = id;
    // Arrive with a well-known feature facing the camera.
    if (!same || !fly) this.planets[id].spinner.rotation.y = ARRIVAL_AZ - (OPENING_LON[id] + 90) * RAD;
    const to: Orbit = { target: this.planets[id].root.position.clone(), az: ARRIVAL_AZ, el: id === 'saturn' ? 0.32 : 0.16, dist: this.fitDistance(id) };
    if (!fly || reducedMotion.matches) {
      this.flight = null;
      this.orbit = to;
      done?.();
      return;
    }
    const from = this.snapshot();
    to.az = from.az + Math.atan2(Math.sin(to.az - from.az), Math.cos(to.az - from.az));
    this.flight = { from, to, t: 0, seconds: same ? 1.4 : 4.2, hop: same ? 0 : from.target.distanceTo(to.target) * 0.18, done };
  }

  /** Start low over Belfast and rise until the whole Earth is in view. */
  liftOff(done: () => void) {
    this.focus = this.leaving = 'earth';
    const earth = this.planets.earth;
    const up = this.surfaceNormal('earth', -5.93, 54.597);
    const start: Orbit = { target: earth.root.position.clone(), az: Math.atan2(up.x, up.z), el: Math.asin(up.y), dist: earth.radius * 1.35 };
    const end: Orbit = { ...start, target: start.target.clone(), el: 0.5, dist: this.fitDistance('earth', 0.3) };
    if (reducedMotion.matches) { this.orbit = end; done(); return; }
    this.orbit = start;
    this.flight = { from: this.snapshot(), to: end, t: 0, seconds: 5, hop: 0, done };
  }

  private snapshot(): Orbit { return { ...this.orbit, target: this.orbit.target.clone() }; }

  /** World-space direction out of a planet's surface at a longitude and latitude. */
  private surfaceNormal(id: PlanetId, lon: number, lat: number) {
    const p = this.planets[id];
    p.root.updateWorldMatrix(true, true);
    return new THREE.Vector3(...lonLatToVector(lon, lat)).applyMatrix4(p.spinner.matrixWorld).sub(p.root.position).normalize();
  }

  /** Turn the camera to face a place on the planet in focus. */
  face(lon: number, lat: number) {
    const n = this.surfaceNormal(this.focus, lon, lat);
    const from = this.snapshot();
    const az = Math.atan2(n.x, n.z);
    const to = { ...this.snapshot(), az: from.az + Math.atan2(Math.sin(az - from.az), Math.cos(az - from.az)), el: clamp(Math.asin(n.y), -1.45, 1.45) };
    if (reducedMotion.matches) { this.orbit = to; return; }
    this.flight = { from, to, t: 0, seconds: 1.2, hop: 0 };
  }

  /** The visitor takes over: stop any flight, keeping the planet in focus centred. */
  private takeControl() {
    if (!this.flight) return;
    const done = this.flight.done;
    this.flight = null;
    this.orbit.target.copy(this.planets[this.focus].root.position);
    this.orbit.dist = Math.min(this.orbit.dist, this.fitDistance(this.focus) * 2);
    done?.();
  }

  drag(dx: number, dy: number) {
    this.takeControl();
    // Slower when close, so the surface tracks the finger.
    const r = this.planets[this.focus].radius;
    const k = 0.0052 * clamp((this.orbit.dist - r) / (r * 2.4), 0.12, 1);
    this.orbit.az -= dx * k;
    this.orbit.el = clamp(this.orbit.el + dy * k, -1.5, 1.5);
  }

  zoom(factor: number) {
    this.takeControl();
    const r = this.planets[this.focus].radius;
    const height = (this.orbit.dist - r) / factor;
    this.orbit.dist = r + clamp(height, r * 0.25, this.fitDistance(this.focus) * 2.2 - r);
  }

  get flying() { return !!this.flight; }

  update(dt: number, pixelRatio: number) {
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / f.seconds);
      const e = ease(f.t);
      this.orbit.target.lerpVectors(f.from.target, f.to.target, e);
      this.orbit.az = THREE.MathUtils.lerp(f.from.az, f.to.az, e);
      this.orbit.el = THREE.MathUtils.lerp(f.from.el, f.to.el, e);
      // Interpolate distance in log space so that pulling out feels even.
      this.orbit.dist = Math.exp(THREE.MathUtils.lerp(Math.log(f.from.dist), Math.log(f.to.dist), e)) + Math.sin(Math.PI * e) * f.hop;
      if (f.t >= 1) { this.flight = null; f.done?.(); }
    }
    if (this.spinning && !reducedMotion.matches) {
      const p = this.planets[this.focus];
      p.spinner.rotation.y += dt * 0.035 * poleAndSpin(planetFacts(this.focus).physical.axialTiltDeg).spin;
    }

    // Neighbours are only drawn in flight, so they never peek in behind the planet on show.
    for (const id of PLANETS) this.planets[id].root.visible = id === this.focus || (!!this.flight && id === this.leaving);

    const { target, az, el, dist } = this.orbit;
    const cam = this.camera;
    cam.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(dist).add(target);
    cam.lookAt(target);

    const k = reducedMotion.matches ? 1 : 1 - Math.exp(-dt * 5);
    this.shown.right += (this.inset.right - this.shown.right) * k;
    this.shown.bottom += (this.inset.bottom - this.shown.bottom) * k;
    cam.setViewOffset(this.width, this.height, this.shown.right / 2, this.shown.bottom / 2 - 14, this.width, this.height);
    cam.updateMatrixWorld();

    this.light.position.set(-1.5, 0.9, 1.5).applyQuaternion(cam.quaternion).multiplyScalar(60).add(target);
    this.light.target.position.copy(target);
    this.light.target.updateMatrixWorld();
    this.stars.position.copy(cam.position);
    this.stars.material.uniforms.uScale.value = pixelRatio * 0.8;
  }

  /** Where a surface point is on screen, and whether it faces the camera. */
  project(lon: number, lat: number) {
    const p = this.planets[this.focus];
    const v = new THREE.Vector3(...lonLatToVector(lon, lat)).applyMatrix4(p.spinner.matrixWorld);
    const n = v.clone().sub(p.root.position).normalize();
    const visible = n.dot(this.camera.position.clone().sub(v).normalize()) > 0.12;
    v.project(this.camera);
    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height, visible: visible && v.z < 1 };
  }
}
