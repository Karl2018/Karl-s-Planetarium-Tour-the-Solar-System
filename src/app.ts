import * as THREE from 'three';
import tourData from './data/tour.json';
import { SkyView, type Star } from './sky/SkyView';
import { SkyUi } from './sky/SkyUi';
import { SpaceView } from './planets/SpaceView';
import { PlanetUi } from './planets/PlanetUi';
import { hasMap, isPlanet, isGasOrIce, LAYERS, planetFacts, scaleNote, type Feature, type MapLayer, type PlanetId } from './planets/config';
import { asset, loadBlob, textureUrl } from './planets/textures';
import { distanceWords } from './astro/orbits';
import { MapView } from './map/MapView';
import { STOPS, Tour } from './tour/Tour';
import { attachGestures } from './ui/gestures';
import { closePanel } from './ui/panel';
import { planetMenu } from './ui/menu';
import { $, announce, h, reducedMotion } from './ui/dom';

const MAP_NOTE = 'Flat maps stretch the areas near the poles';
const caption = (id: PlanetId, layer?: MapLayer) => {
  const stop = STOPS.find((s) => s.planet === id)!;
  return stop.worlds?.[layer?.id ?? ''] ?? stop.caption;
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class App {
  private mode: 'sky' | 'planet' = 'sky';
  private sky: SkyView;
  private skyUi: SkyUi;
  private space: SpaceView;
  private ui: PlanetUi;
  private request = 0;
  private map = new MapView($('map-holder'), () => this.userTouched());
  private tour: Tour;
  /** Changes whenever the visitor starts, leaves or redirects, to cancel a lift-off in progress. */
  private journey = 0;
  private loading = false;
  private startButton = h('button', { class: 'primary', onclick: () => this.startTour() }, 'Start tour');
  private skyButton = h('button', { onclick: () => this.showSky() }, 'Belfast sky');

  constructor(private renderer: THREE.WebGLRenderer, stars: Star[]) {
    const moon = new THREE.TextureLoader().loadAsync(asset('textures/2k/moon.webp')).then((t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    });
    this.sky = new SkyView(stars, $('sky-labels'), moon);
    this.skyUi = new SkyUi(this.sky, (body) => this.explore(body.toLowerCase() as PlanetId));
    this.space = new SpaceView(renderer, stars);
    this.ui = new PlanetUi({
      layer: (l) => {
        this.userTouched();
        if (l.overview) this.setView('globe'); // the overview has no flat map
        this.setLayer(l);
      },
      view: (v) => { this.userTouched(); this.setView(v); },
      feature: (f) => { this.userTouched(); this.openFeature(f); },
    });

    this.tour = new Tour({
      visit: (id, world) => { this.setView('globe'); this.arrive(id, true, LAYERS[id].find((l) => l.id === world)); },
      recentre: () => {
        this.setView('globe');
        this.ui.select(null);
        this.space.spinning = true;
        this.space.goTo(this.ui.planet, true);
      },
      halfway: (layer) => { const l = LAYERS[this.ui.planet].find((x) => x.id === layer); if (l) this.setLayer(l); },
      settled: () => !this.space.flying && !this.loading,
      exit: () => this.showSky(),
    });

    $('top-actions').append(planetMenu(() => (this.mode === 'sky' ? null : { id: this.ui.planet, layer: this.ui.layer }), (id, layer) => this.jump(id, layer)), this.skyButton, this.startButton);

    attachGestures(renderer.domElement, {
      drag: (dx, dy) => {
        if (this.mode === 'sky') return this.sky.drag(dx, dy);
        this.userTouched();
        this.space.drag(dx, dy);
      },
      zoom: (f) => {
        if (this.mode === 'sky') return this.sky.zoom(f);
        this.userTouched();
        this.space.zoom(f);
      },
      tap: (x, y) => { if (this.mode === 'sky') this.skyUi.select(this.sky.pick(x, y)); },
    });
    // Someone scrolling the facts is still reading, so do not move on.
    for (const type of ['wheel', 'touchmove']) $('facts').addEventListener(type, () => this.tour.pause(), { passive: true });
    addEventListener('resize', () => this.resize());
    addEventListener('layoutchange', () => this.measure());
    this.resize();
    this.setMode('sky');
    this.skyUi.goLive();

    const query = new URLSearchParams(location.search);
    const planet = query.get('planet');
    if (isPlanet(planet)) {
      this.explore(planet, false);
      if (query.get('view') === 'map') this.setView('map');
    }

    let last = performance.now();
    renderer.setAnimationLoop((now) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      this.frame(dt, now / 1000);
    });
  }

  // --- modes ----------------------------------------------------------------

  private setMode(mode: 'sky' | 'planet') {
    this.mode = mode;
    document.body.dataset.mode = mode;
    this.skyUi.active = mode === 'sky';
    $('notice').hidden = true;
    $('notice').dataset.kind = '';
    this.refreshHeader();
    this.renderer.domElement.setAttribute('aria-label', mode === 'sky'
      ? 'Night sky above Belfast. Use the arrow keys to look around, plus and minus to zoom, and Enter to select what is in the centre.'
      : '3D planet. Use the arrow keys to turn it, and plus and minus to zoom.');
    if (mode === 'planet') {
      closePanel();
      this.setStatus();
    }
  }

  private setStatus() { $('status').textContent = this.ui.view === 'map' ? MAP_NOTE : scaleNote(this.ui.layer); }

  private refreshHeader() {
    this.skyButton.hidden = this.mode === 'sky' || this.tour.active;
    this.startButton.hidden = this.tour.active;
  }

  // --- tour -----------------------------------------------------------------

  private async startTour() {
    const journey = ++this.journey;
    const cancelled = () => journey !== this.journey;
    this.startButton.disabled = true;
    try {
      if (this.mode === 'sky') {
        closePanel();
        if (!reducedMotion.matches) { this.sky.lookUp(); await wait(900); }
      }
      if (cancelled()) return;
      await this.fade(() => {
        if (cancelled()) return;
        document.body.dataset.lift = '';
        this.ui.view = 'globe';
        document.body.dataset.view = 'globe';
        this.ui.show('earth', LAYERS.earth[0], caption('earth'));
        this.setMode('planet');
        this.space.setInset(0, 0);
        this.space.goTo('earth', false);
      });
      if (cancelled()) return;
      $('lift-caption').textContent = tourData.liftOff;
      announce(tourData.liftOff);
      await this.setLayer(LAYERS.earth[0]);
      if (cancelled()) return;
      this.space.liftOff(() => {
        if (cancelled()) return;
        delete document.body.dataset.lift;
        this.tour.begin();
        this.refreshHeader();
        this.measure();
      });
    } finally {
      this.startButton.disabled = false;
    }
  }

  private endTour() {
    this.journey++;
    delete document.body.dataset.lift;
    this.tour.stop();
    this.refreshHeader();
  }

  private async fade(change: () => void) {
    if (reducedMotion.matches) return change();
    $('fade').classList.add('on');
    await wait(700);
    change();
    $('fade').classList.remove('on');
  }

  private showSky() {
    this.request++;
    this.endTour();
    this.ui.progress(null);
    this.setUrl(null);
    this.fade(() => { this.setMode('sky'); this.skyUi.setTime(this.skyUi.live ? new Date() : this.sky.date, this.skyUi.live); });
  }

  /** Leave the sky, or move between planets, outside the tour. */
  private explore(id: PlanetId, animate = true, layer?: MapLayer) {
    if (this.mode === 'planet') { this.arrive(id, true, layer); return; }
    if (animate) this.fade(() => { this.setMode('planet'); this.arrive(id, false, layer); });
    else { this.setMode('planet'); this.arrive(id, false, layer); }
  }

  /** From the planet menu: moves the tour if one is running. */
  private jump(id: PlanetId, layer?: MapLayer) {
    if (this.tour.active) return this.tour.go(STOPS.findIndex((s) => s.planet === id), layer?.id);
    this.endTour();
    // Already in the belt: fly straight from one world to the other.
    if (layer && this.mode === 'planet' && this.ui.planet === id) this.setLayer(layer);
    else this.explore(id, true, layer);
  }

  private userTouched() { this.tour.takeOver(); }

  // --- planets --------------------------------------------------------------

  private arrive(id: PlanetId, fly: boolean, wanted?: MapLayer) {
    if (!hasMap(id)) this.setView('globe');
    const layer = wanted ?? this.firstLayer(id);
    this.ui.show(id, layer, caption(id, layer));
    this.space.spinning = true;
    this.map.cloudMap = isGasOrIce(id);
    this.measure();
    this.space.prepare(id, layer);
    this.space.goTo(id, fly);
    if (this.ui.view === 'map') this.openMap();
    this.setUrl(id);
    announce(`${planetFacts(id).name}. ${caption(id, layer)}`);
    const next = STOPS[STOPS.findIndex((s) => s.planet === id) + 1];
    return this.setLayer(layer).then(() => { if (this.tour.active && next) this.space.preload(next.planet); });
  }

  /** Overviews have no flat map, so the map view opens on Ceres or Pluto. */
  private firstLayer(id: PlanetId) { return LAYERS[id].find((l) => !(l.overview && this.ui.view === 'map'))!; }

  private async setLayer(layer: MapLayer) {
    const id = this.ui.planet;
    const changed = this.ui.layer !== layer;
    const ticket = ++this.request;
    this.ui.layer = layer;
    this.ui.renderBar();
    this.setStatus();
    if (changed) { $('caption').textContent = caption(id, layer); if (layer.body) announce(caption(id, layer)); }
    this.measure();
    if (!layer.markers || (this.ui.selected?.layer && this.ui.selected.layer !== layer.id)) this.ui.select(null);
    const current = () => ticket === this.request;
    this.loading = true;
    // Only show the progress box if loading takes long enough to notice.
    let fraction = 0;
    const timer = setTimeout(() => current() && this.ui.progress(fraction), 180);
    try {
      const progress = (f: number) => { fraction = f; if (current() && !$('loading').hidden) this.ui.progress(f); };
      if (this.ui.view === 'map') {
        const blob = await loadBlob(textureUrl(layer), progress);
        if (current()) await this.map.setImage(blob);
      } else {
        const before = this.space.planets[id].radius;
        await this.space.setLayer(id, layer, progress);
        // Moving between worlds in the belt: fly in, then turn to any place that was asked for.
        if (current() && this.mode === 'planet' && this.space.planets[id].radius !== before) {
          if (this.ui.selected) { this.space.goTo(id, false); this.space.face(this.ui.selected.lon, this.ui.selected.lat); }
          else if (changed) this.space.approach();
        }
      }
    } catch (e) {
      console.error(e);
      if (current()) this.ui.failed(() => this.setLayer(layer));
    } finally {
      clearTimeout(timer);
      if (current()) { this.ui.progress(null); this.loading = false; }
    }
  }

  private setView(view: 'globe' | 'map') {
    if (this.ui.view === view || (view === 'map' && !hasMap(this.ui.planet))) return;
    this.ui.view = view;
    document.body.dataset.view = view;
    this.measure();
    if (view === 'map') this.openMap();
    else this.map.setImage(null); // free the memory
    this.setUrl(this.ui.planet);
    announce(view === 'map' ? 'Flat map' : 'Globe');
    this.setLayer(view === 'map' && this.ui.layer.overview ? this.firstLayer(this.ui.planet) : this.ui.layer);
  }

  /** Pluto's heart lies across the edge of its map, so open that one half way round. */
  private openMap() { this.map.reset(this.ui.planet === 'kuiper-belt' ? 180 : 0); }

  private openFeature(f: Feature) {
    const home = f.layer ? LAYERS[this.ui.planet].find((l) => l.id === f.layer)! : this.ui.layer.markers ? this.ui.layer : LAYERS[this.ui.planet][0];
    const moving = home !== this.ui.layer;
    if (moving) this.setLayer(home);
    this.ui.select(f);
    this.space.spinning = false;
    // Another world in the belt has to load first: setLayer turns to the place when it is ready.
    if (!(moving && f.layer)) this.space.face(f.lon, f.lat);
    if (this.ui.view === 'map') this.map.face(f.lon, f.lat);
  }

  // --- layout and drawing ---------------------------------------------------

  private setUrl(planet: PlanetId | null) {
    const url = new URL(location.href);
    url.search = planet ? `?planet=${planet}${this.ui.view === 'map' ? '&view=map' : ''}` : '';
    history.replaceState(null, '', url);
  }

  private resize() {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.sky.resize(innerWidth, innerHeight);
    this.space.resize(innerWidth, innerHeight);
    this.measure();
  }

  /** Tell the 3D view which part of the screen the panel covers. */
  private measure() {
    if (this.mode !== 'planet' || 'lift' in document.body.dataset) return;
    document.body.style.setProperty('--bar', `${$('planet-bar').offsetHeight}px`);
    const r = $('facts').getBoundingClientRect();
    document.body.style.setProperty('--covered', `${Math.round(innerHeight - r.top)}px`);
    const folded = document.querySelector('#facts .fold')?.getAttribute('aria-expanded') === 'false';
    const inset = innerWidth <= 760
      ? { right: 0, bottom: innerHeight - r.top }
      : { right: folded ? 0 : innerWidth - r.left, bottom: 60 };
    this.space.setInset(inset.right, inset.bottom);
    if (this.ui.view === 'map') this.map.resize(innerWidth, innerHeight, inset);
  }

  /** The distance counter that runs while the view pulls back to the Oort Cloud. */
  private showReach() {
    const reach = this.space.reach, box = $('reach');
    box.hidden = !reach || this.ui.planet !== 'oort-cloud';
    if (box.hidden) return;
    const w = distanceWords(reach!);
    if (box.dataset.now === w.au) return;
    box.dataset.now = w.au;
    box.replaceChildren(h('strong', {}, w.au), h('span', {}, `Sunlight takes ${w.light} to get this far`));
  }

  private frame(dt: number, time: number) {
    if (this.mode === 'sky') {
      this.sky.update(dt, time, this.renderer.getPixelRatio());
      this.renderer.render(this.sky.scene, this.sky.camera);
      return;
    }
    if (this.ui.view === 'map') {
      this.map.update(dt);
      this.ui.placeMarkers((f) => this.map.project(f.lon, f.lat));
      return;
    }
    this.space.update(dt, this.renderer.getPixelRatio());
    this.showReach();
    this.tour.update(dt);
    this.renderer.render(this.space.scene, this.space.camera);
    const ready = !('lift' in document.body.dataset) && (!this.space.flying || this.ui.selected);
    this.ui.placeMarkers((f) => {
      const p = this.space.project(f.lon, f.lat);
      return { ...p, visible: p.visible && !!ready };
    });
  }

}
