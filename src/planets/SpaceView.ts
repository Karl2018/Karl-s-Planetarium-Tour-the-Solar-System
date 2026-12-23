import * as THREE from 'three';
import { starPoints, type Star } from '../sky/SkyView';
import { reducedMotion } from '../ui/dom';
import { lonLatToVector } from '../map/coords';
import { ATMOSPHERE, LAYERS, planetFacts, PLANETS, reliefOf, type MapLayer, type PlanetId } from './config';
import { asset, globeTexture, heightAt, heightField, loadBlob, reliefUrl, small, textureUrl, type HeightField } from './textures';
import { ASTEROID_BELT, Belt, KUIPER_BELT, OVERVIEW_RADIUS, type Zone } from './Belt';
import { Oort } from './Oort';

const RAD = Math.PI / 180;
const FOV = 40;
const ARRIVAL_AZ = 0.5;
/** Longitude facing the visitor on arrival. */
const OPENING_LON: Record<PlanetId, number> = { mercury: 175, venus: 5, earth: -10, mars: -95, 'asteroid-belt': -100, jupiter: 118, saturn: -15, uranus: 0, neptune: 22, 'kuiper-belt': 176, 'oort-cloud': 0 };
/** Distances covered by the ring texture, in km from Saturn's centre (checked against the Cassini Division). */
const RING_KM = [70280, 140730];

/** Radii are compressed (square root of true size) so every planet is visible. */
export const displayRadius = (id: PlanetId) => squash(size(id).equatorialRadiusKm);
/** The Oort Cloud is not one body, so its globe is a stand-in that is never shown. */
const size = (id: PlanetId) => planetFacts(id).physical ?? { equatorialRadiusKm: 1, polarRadiusKm: 1, axialTiltDeg: 0 };
function squash(km: number) { return Math.sqrt(km / 6378.137); }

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
  tilt: THREE.Group;
  /** Rotates with the planet: markers and maps are fixed to it. */
  spinner: THREE.Group;
  globe: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  layer: MapLayer | null;
  heights: HeightField | null;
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
  private light = new THREE.DirectionalLight('#fff6ea', 3.9);
  /** Faint light from the camera, so that the night side can still be explored. */
  private fill = new THREE.DirectionalLight('#9fb8e8', 0.42);
  /** Direction of the Sun. It stays put while the visitor looks round a planet. */
  private sun = { az: -0.5, el: 0.42, toAz: -0.5 };
  private oort = new Oort();
  private zones: Partial<Record<PlanetId, Zone>> = { 'asteroid-belt': new Belt(ASTEROID_BELT), 'kuiper-belt': new Belt(KUIPER_BELT), 'oort-cloud': this.oort };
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
    this.scene.add(this.stars, this.light, this.light.target, this.fill, this.fill.target, new THREE.AmbientLight('#9fb4d8', 0.1));
    let x = 0;
    PLANETS.forEach((id, i) => {
      const radius = displayRadius(id);
      // Overviews are bigger than any planet, so they need more room.
      const room = (p: PlanetId) => (this.zones[p] ? 14 : displayRadius(p));
      x += (i ? room(PLANETS[i - 1]) : 0) + room(id) + 16;
      this.planets[id] = this.makePlanet(id, radius, new THREE.Vector3(x, Math.sin(i * 1.7) * 2.5, Math.cos(i * 2.1) * 7));
    });
    for (const [id, z] of Object.entries(this.zones)) this.planets[id as PlanetId].root.add(z.overview, z.rocks);
  }

  private makePlanet(id: PlanetId, radius: number, position: THREE.Vector3): Planet {
    const p = size(id);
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
    if (id === 'saturn') this.makeRings(tilt, globe, radius, p.equatorialRadiusKm, oblate);
    this.scene.add(root);
    return { id, radius, root, tilt, spinner, globe, layer: null, heights: null };
  }

  /** Rings, with the planet's shadow on them and their shadow on the planet. */
  private makeRings(tilt: THREE.Group, globe: Planet['globe'], radius: number, planetKm: number, oblate: number) {
    const [inner, outer] = RING_KM.map((km) => (km / planetKm) * radius);
    const geo = new THREE.RingGeometry(inner, outer, 180, 1);
    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (Math.hypot(pos.getX(i), pos.getY(i)) - inner) / (outer - inner), 0.5);
    const mat = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false, opacity: 0 });
    const shared = {
      uSun: this.sunDirection, uCentre: { value: new THREE.Vector3() }, uPole: { value: new THREE.Vector3(0, 1, 0) },
      uRing: { value: null as THREE.Texture | null }, uSize: { value: new THREE.Vector4(inner, outer, radius, oblate) },
    };
    const head = 'uniform vec3 uSun, uCentre, uPole; uniform sampler2D uRing; uniform vec4 uSize; varying vec3 vWorld;\n';
    const patch = (m: THREE.Material, code: string) => {
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, shared);
        s.vertexShader = 'varying vec3 vWorld;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        s.fragmentShader = head + s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>\n${code}`);
      };
    };
    patch(globe.material, `{
      vec3 q = vWorld - uCentre;
      float t = -dot(q, uPole) / dot(uSun, uPole);
      float r = (length(q + uSun * t) - uSize.x) / (uSize.y - uSize.x);
      if (t > 0.0 && r > 0.0 && r < 1.0) diffuseColor.rgb *= 1.0 - 0.8 * texture2D(uRing, vec2(r, 0.5)).a;
    }`);
    // Stretch space along the pole so that the flattened planet becomes a ball.
    patch(mat, `{
      vec3 q = vWorld - uCentre, s = uSun;
      q += uPole * dot(q, uPole) * (1.0 / uSize.w - 1.0);
      s = normalize(s + uPole * dot(s, uPole) * (1.0 / uSize.w - 1.0));
      float along = dot(q, s);
      if (along < 0.0) diffuseColor.rgb *= mix(0.06, 1.0, smoothstep(uSize.z * 0.985, uSize.z * 1.015, length(q - s * along)));
    }`);
    this.ringUniforms = shared;
    new THREE.TextureLoader().loadAsync(asset('textures/2k/saturn-ring.webp')).then((t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      mat.map = t;
      shared.uRing.value = t;
      mat.opacity = 1;
      mat.color.set('#ffffff').multiplyScalar(1.5);
      mat.needsUpdate = true;
    }, () => { this.ringsFailed = true; });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    tilt.add(mesh);
  }
  private sunDirection = { value: new THREE.Vector3(0, 0, 1) };
  private ringUniforms: { uCentre: { value: THREE.Vector3 }; uPole: { value: THREE.Vector3 } } | null = null;
  ringsFailed = false;
  private leaving: PlanetId = 'earth';

  // --- textures -------------------------------------------------------------

  /** Put a map on a globe, loading it first if needed. */
  async setLayer(id: PlanetId, layer: MapLayer, onProgress: (f: number) => void) {
    const p = this.planets[id];
    if (id === this.focus) this.wanted = layer;
    this.recent = [id, ...this.recent.filter((x) => x !== id)];
    if (p.layer === layer) { onProgress(1); this.showWorld(p, layer); return; }
    if (layer.overview) {
      await this.zones[id]!.load(onProgress);
      if (this.wanted === layer) this.showWorld(p, layer);
      return;
    }
    const [texture, relief] = await Promise.all([
      loadBlob(textureUrl(layer), onProgress).then((b) => globeTexture(b, this.renderer)),
      layer.relief ? Promise.all([
        loadBlob(reliefUrl(layer.relief, 'normal')).then((b) => globeTexture(b, this.renderer, false)),
        loadBlob(reliefUrl(layer.relief, 'height')).then(async (b) => ({ map: await globeTexture(b, this.renderer, false), field: await heightField(b) })),
      ]) : null,
    ]);
    // A later choice may have overtaken this one while it was loading.
    if (this.wanted !== layer && id === this.focus) {
      for (const t of [texture, relief?.[0], relief?.[1].map]) t?.dispose();
      return;
    }
    const m = p.globe.material;
    this.clear(p);
    m.map = texture;
    const r = reliefOf(layer);
    if (relief && r) {
      const [lo, hi] = [r.lowKm, r.highKm].map((km) => (km * r.times) / r.radiusKm);
      m.normalMap = relief[0];
      m.displacementMap = relief[1].map;
      m.displacementBias = lo;
      m.displacementScale = hi - lo;
      p.heights = { ...relief[1].field, lo, hi };
      p.globe.geometry = this.fineSphere ??= new THREE.SphereGeometry(1, small ? 256 : 512, small ? 128 : 256);
    }
    m.color.set('#ffffff');
    m.needsUpdate = true;
    p.layer = layer;
    this.showWorld(p, layer);
    // Keep graphics memory in check: only the last three planets stay loaded.
    for (const old of this.recent.splice(3)) {
      this.clear(this.planets[old]);
      this.planets[old].globe.material.color.set('#2a3444');
      this.planets[old].layer = null;
    }
  }
  private wanted: MapLayer | null = null;
  private fineSphere: THREE.SphereGeometry | null = null;

  private clear(p: Planet) {
    const m = p.globe.material;
    for (const k of ['map', 'normalMap', 'displacementMap'] as const) { m[k]?.dispose(); m[k] = null; }
    m.displacementBias = m.displacementScale = 0;
    m.needsUpdate = true;
    p.heights = null;
  }

  /** Choose which world a belt shows before flying there. */
  prepare(id: PlanetId, layer: MapLayer) {
    const p = this.planets[id];
    if (!this.zones[id]) return;
    if (id === 'oort-cloud') this.oort.restart();
    if (layer.body && p.layer !== layer) { this.clear(p); p.globe.material.color.set('#2a3444'); p.layer = null; }
    this.showWorld(p, layer);
  }

  /** In a belt, swap between the overview and the worlds inside it. */
  private showWorld(p: Planet, layer: MapLayer) {
    const zone = this.zones[p.id];
    if (!zone) return;
    zone.overview.visible = !!layer.overview;
    zone.rocks.visible = p.spinner.visible = !layer.overview;
    p.radius = layer.body ? squash(layer.body.radiusKm) : OVERVIEW_RADIUS;
    if (layer.body) {
      p.spinner.scale.set(p.radius, p.radius * layer.body.flattening, p.radius);
      p.tilt.rotation.z = -layer.body.tilt * RAD;
      zone.rocks.scale.setScalar(p.radius);
    }
  }
  private get overview() { return !!this.zones[this.focus]?.overview.visible; }
  /** How far from the Sun the view reaches, in AU, while the Oort Cloud is on show. */
  get reach() { return this.focus === 'oort-cloud' ? this.oort.span : null; }

  /** Fly in from further out, past the drifting rocks. */
  approach() {
    this.goTo(this.focus, false);
    if (reducedMotion.matches) return;
    const to = this.snapshot();
    this.orbit.dist *= this.overview ? 1.7 : 5;
    this.orbit.az -= 0.9;
    this.orbit.el += this.overview ? 0.5 : 0.15;
    this.flight = { from: this.snapshot(), to, t: 0, seconds: 3.6, hop: 0 };
  }

  /** Quietly download the next planet's map while the visitor reads. */
  preload(id: PlanetId) {
    const l = LAYERS[id][0];
    const urls = l.overview ? this.zones[id]!.files.map(asset) : [textureUrl(l), ...(l.relief ? [reliefUrl(l.relief, 'normal'), reliefUrl(l.relief, 'height')] : [])];
    for (const u of urls) loadBlob(u).catch(() => { /* retried on arrival */ });
  }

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
    this.drifting = true;
    // Arrive with a well-known feature facing the camera.
    if (!same || !fly) {
      // Pluto leans so far that the camera has to be allowed for in its own tilted frame.
      const c = new THREE.Vector3(Math.sin(ARRIVAL_AZ) * Math.cos(0.16), Math.sin(0.16), Math.cos(ARRIVAL_AZ) * Math.cos(0.16)).applyAxisAngle(new THREE.Vector3(0, 0, 1), -this.planets[id].tilt.rotation.z);
      const az = id === 'kuiper-belt' ? Math.atan2(c.x, c.z) : ARRIVAL_AZ;
      this.planets[id].spinner.rotation.y = az - (OPENING_LON[id] + 90) * RAD;
    }
    const to: Orbit = { target: this.planets[id].root.position.clone(), az: ARRIVAL_AZ, el: id === 'saturn' ? 0.32 : this.overview ? 0.55 : 0.16, dist: this.fitDistance(id) };
    this.sun.toAz = ARRIVAL_AZ - 1;
    if (!fly || reducedMotion.matches) {
      this.flight = null;
      this.orbit = to;
      this.sun.az = this.sun.toAz;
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
    this.sun.az = this.sun.toAz = start.az - 0.8;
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
    // Bring the light round too, low from one side so that the ground casts shape.
    this.sun.toAz = to.az - 1;
    if (reducedMotion.matches) { this.orbit = to; this.sun.az = this.sun.toAz; return; }
    this.flight = { from, to, t: 0, seconds: 1.2, hop: 0 };
  }

  /** The visitor takes over: stop any flight, keeping the planet in focus centred. */
  private takeControl() {
    this.oort.hold();
    this.drifting = false;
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
    if (this.reach) { this.oort.zoom(factor); return; }
    if (this.overview) { this.orbit.dist = clamp(this.orbit.dist / factor, 1.5, this.fitDistance(this.focus) * 1.8); return; }
    const height = (this.orbit.dist - r) / factor;
    this.orbit.dist = r + clamp(height, r * 0.25, this.fitDistance(this.focus) * 2.2 - r);
  }

  get flying() { return !!this.flight || (this.focus === 'oort-cloud' && this.oort.moving); }
  /** The view of the Oort Cloud turns slowly until the visitor moves it. */
  private drifting = true;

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
      // On the worlds in the belts, map north is the pole they spin around.
      p.spinner.rotation.y += dt * 0.035 * (this.zones[this.focus] ? 1 : poleAndSpin(size(this.focus).axialTiltDeg).spin);
      if (this.reach && this.drifting && !this.flight) this.orbit.az += dt * 0.03;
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

    this.sun.az += Math.atan2(Math.sin(this.sun.toAz - this.sun.az), Math.cos(this.sun.toAz - this.sun.az)) * (reducedMotion.matches ? 1 : 1 - Math.exp(-dt * 2.2));
    const s = this.sun;
    this.sunDirection.value.set(Math.sin(s.az) * Math.cos(s.el), Math.sin(s.el), Math.cos(s.az) * Math.cos(s.el));
    this.light.position.copy(this.sunDirection.value).multiplyScalar(60).add(target);
    this.fill.position.copy(cam.position);
    this.fill.target.position.copy(target);
    this.fill.target.updateMatrixWorld();
    if (this.ringUniforms) {
      const saturn = this.planets.saturn;
      this.ringUniforms.uCentre.value.copy(saturn.root.position);
      this.ringUniforms.uPole.value.set(0, 1, 0).applyQuaternion(saturn.tilt.quaternion);
    }
    for (const [id, zone] of Object.entries(this.zones)) {
      const home = this.planets[id as PlanetId].root;
      if (!home.visible) continue;
      zone.textScale = (2 * Math.tan((FOV / 2) * RAD)) / this.height;
      zone.update(dt, (this.height * pixelRatio) / 2 / Math.tan((FOV / 2) * RAD), cam.position.clone().sub(home.position), !this.flight);
    }
    this.light.target.position.copy(target);
    this.light.target.updateMatrixWorld();
    this.stars.position.copy(cam.position);
    this.stars.material.uniforms.uScale.value = pixelRatio * 0.8;
  }

  /** Where a surface point is on screen, and whether it faces the camera. */
  project(lon: number, lat: number) {
    const p = this.planets[this.focus];
    const v = new THREE.Vector3(...lonLatToVector(lon, lat)).multiplyScalar(1 + (p.heights ? heightAt(p.heights, lon, lat) : 0)).applyMatrix4(p.spinner.matrixWorld);
    const n = v.clone().sub(p.root.position).normalize();
    const visible = n.dot(this.camera.position.clone().sub(v).normalize()) > 0.12;
    v.project(this.camera);
    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height, visible: visible && v.z < 1 };
  }
}
