import * as THREE from 'three';
import tourData from './data/tour.json';
import { SkyView, type Star } from './sky/SkyView';
import { SkyUi } from './sky/SkyUi';
import { SpaceView } from './planets/SpaceView';
import { PlanetUi } from './planets/PlanetUi';
import { isPlanet, isGasOrIce, LAYERS, planetFacts, type Feature, type MapLayer, type PlanetId } from './planets/config';
import { asset, loadBlob, textureUrl } from './planets/textures';
import { MapView } from './map/MapView';
import { attachGestures } from './ui/gestures';
import { closePanel } from './ui/panel';
import { planetMenu } from './ui/menu';
import { $, announce, h, reducedMotion } from './ui/dom';

const SCALE_NOTE = 'Sizes and distances are compressed, not to scale';
const MAP_NOTE = 'Flat maps stretch the areas near the poles';
const caption = (id: PlanetId) => tourData.stops.find((s) => s.planet === id)!.caption;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class App {
  private mode: 'sky' | 'planet' = 'sky';
  private sky: SkyView;
  private skyUi: SkyUi;
  private space: SpaceView;
  private ui: PlanetUi;
  private request = 0;
  private map = new MapView($('map-holder'), () => this.userTouched());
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
      layer: (l) => { this.userTouched(); this.setLayer(l); },
      view: (v) => { this.userTouched(); this.setView(v); },
      feature: (f) => { this.userTouched(); this.openFeature(f); },
    });

    $('top-actions').append(planetMenu(() => (this.mode === 'sky' ? null : this.ui.planet), (id) => this.jump(id)), this.skyButton);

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
    this.skyButton.hidden = mode === 'sky';
    this.renderer.domElement.setAttribute('aria-label', mode === 'sky'
      ? 'Night sky above Belfast. Use the arrow keys to look around, plus and minus to zoom, and Enter to select what is in the centre.'
      : '3D planet. Use the arrow keys to turn it, and plus and minus to zoom.');
    if (mode === 'planet') {
      closePanel();
      $('status').textContent = this.ui.view === 'map' ? MAP_NOTE : SCALE_NOTE;
    }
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
    this.ui.progress(null);
    this.setUrl(null);
    this.fade(() => { this.setMode('sky'); this.skyUi.setTime(this.skyUi.live ? new Date() : this.sky.date, this.skyUi.live); });
  }

  /** Leave the sky, or move between planets, outside the tour. */
  private explore(id: PlanetId, animate = true) {
    if (this.mode === 'planet') { this.arrive(id, true); return; }
    if (animate) this.fade(() => { this.setMode('planet'); this.arrive(id, false); });
    else { this.setMode('planet'); this.arrive(id, false); }
  }

  private jump(id: PlanetId) { this.explore(id); }

  private userTouched() { /* the tour hooks in here */ }

  // --- planets --------------------------------------------------------------

  private arrive(id: PlanetId, fly: boolean) {
    this.ui.show(id, LAYERS[id][0], caption(id));
    this.space.spinning = true;
    this.map.cloudMap = isGasOrIce(id);
    this.measure();
    this.space.goTo(id, fly);
    if (this.ui.view === 'map') this.map.reset();
    this.setUrl(id);
    announce(`${planetFacts(id).name}. ${caption(id)}`);
    return this.setLayer(LAYERS[id][0]);
  }

  private async setLayer(layer: MapLayer) {
    const id = this.ui.planet;
    const ticket = ++this.request;
    this.ui.layer = layer;
    this.ui.renderBar();
    if (!layer.markers) this.ui.select(null);
    const current = () => ticket === this.request;
    // Only show the progress box if loading takes long enough to notice.
    let fraction = 0;
    const timer = setTimeout(() => current() && this.ui.progress(fraction), 180);
    try {
      const progress = (f: number) => { fraction = f; if (current() && !$('loading').hidden) this.ui.progress(f); };
      if (this.ui.view === 'map') {
        const blob = await loadBlob(textureUrl(layer), progress);
        if (current()) await this.map.setImage(blob);
      } else {
        await this.space.setLayer(id, layer, progress);
      }
    } catch (e) {
      console.error(e);
      if (current()) this.ui.failed(() => this.setLayer(layer));
    } finally {
      clearTimeout(timer);
      if (current()) this.ui.progress(null);
    }
  }

  private setView(view: 'globe' | 'map') {
    if (this.ui.view === view) return;
    this.ui.view = view;
    document.body.dataset.view = view;
    this.measure();
    $('status').textContent = view === 'map' ? MAP_NOTE : SCALE_NOTE;
    if (view === 'map') this.map.reset();
    else this.map.setImage(null); // free the memory
    this.setUrl(this.ui.planet);
    announce(view === 'map' ? 'Flat map' : 'Globe');
    this.setLayer(this.ui.layer);
  }

  private openFeature(f: Feature) {
    if (!this.ui.layer.markers) this.setLayer(LAYERS[this.ui.planet][0]);
    this.ui.select(f);
    this.space.spinning = false;
    this.space.face(f.lon, f.lat);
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
    if (this.mode !== 'planet') return;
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
    this.renderer.render(this.space.scene, this.space.camera);
    const ready = !this.space.flying || this.ui.selected;
    this.ui.placeMarkers((f) => {
      const p = this.space.project(f.lon, f.lat);
      return { ...p, visible: p.visible && !!ready };
    });
  }

}
