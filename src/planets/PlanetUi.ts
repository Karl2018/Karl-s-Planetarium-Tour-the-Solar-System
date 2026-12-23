import { $, announce, h } from '../ui/dom';
import { formatLatLon } from '../map/coords';
import { isGasOrIce, LAYERS, planetFacts, planetFeatures, type Feature, type MapLayer, type PlanetId } from './config';

const link = (href: string, about: string) =>
  h('a', { href, target: '_blank', rel: 'noopener', class: 'source', 'aria-label': `Source for ${about} (opens in a new tab)` }, 'Source');

export interface PlanetUiEvents {
  layer(layer: MapLayer): void;
  view(view: 'globe' | 'map'): void;
  feature(f: Feature): void;
}

/** Facts panel, view switches and marker buttons for one planet. */
export class PlanetUi {
  planet: PlanetId = 'earth';
  layer: MapLayer = LAYERS.earth[0];
  view: 'globe' | 'map' = 'globe';
  selected: Feature | null = null;
  markers: { feature: Feature; el: HTMLButtonElement }[] = [];

  private featureBox = h('div', { class: 'feature-box', role: 'status' });
  private bar = $('planet-bar');

  constructor(private on: PlanetUiEvents) {}

  /** `caption` is the tour text, shown above the facts. */
  show(planet: PlanetId, layer: MapLayer, caption: string) {
    this.planet = planet;
    this.layer = layer;
    this.selected = null;
    const p = planetFacts(planet);
    const features = planetFeatures(planet);
    this.featureBox.replaceChildren();

    $('facts').replaceChildren(
      h('header', {},
        h('div', {}, h('h2', { id: 'planet-name', tabindex: '-1' }, p.name), h('p', { class: 'sub' }, p.position)),
        h('button', { class: 'plain fold', 'aria-expanded': 'true', 'aria-controls': 'facts-body', onclick: (e: Event) => this.fold(e.currentTarget as HTMLElement) }, 'Hide')),
      h('div', { id: 'facts-body' },
        h('p', { class: 'caption', id: 'caption' }, caption),
        h('h3', {}, 'Key facts'),
        h('ul', { class: 'fact-list' }, ...p.facts.map((f, i) => h('li', {}, f.text, ' ', link(f.source, `fact ${i + 1}`)))),
        h('h3', {}, 'You might not expect'),
        h('p', {}, p.surprise.text, ' ', link(p.surprise.source, 'this detail')),
        features.length ? h('h3', {}, isGasOrIce(planet) ? 'In the clouds' : 'Places to find') : null,
        this.featureBox,
        features.length ? h('ul', { class: 'chips' }, ...features.map((f) => h('li', {}, h('button', { 'data-feature': f.name, 'aria-pressed': 'false', onclick: () => this.on.feature(f) }, f.name)))) : null,
        h('h3', {}, 'In numbers'),
        h('dl', { class: 'facts' }, ...p.figures.flatMap((f) => [h('dt', {}, f.label), h('dd', {}, f.value)])),
        h('p', { class: 'note' }, 'Figures: ', ...(p.physical ? [h('a', { href: p.physical.source, target: '_blank', rel: 'noopener' }, 'NASA fact sheet'), ' and '] : []), h('a', { href: p.facts[0].source, target: '_blank', rel: 'noopener' }, 'NASA Science'), '.'),
        h('p', { class: 'note' }, h('a', { href: `./planets/${planet}/` }, `${p.name} guide page`)),
        h('h3', {}, 'About this map'),
        h('p', { class: 'note', id: 'map-note' })),
    );
    $('facts').scrollTop = 0;

    this.markers.forEach((m) => m.el.remove());
    this.markers = features.map((feature) => {
      const el = h('button', { class: 'marker', type: 'button', hidden: true, onclick: () => this.on.feature(feature) }, h('span', {}, feature.name));
      $('markers').append(el);
      return { feature, el };
    });
    this.renderBar();
  }

  private fold(button: HTMLElement) {
    const body = $('facts-body');
    body.hidden = !body.hidden;
    button.textContent = body.hidden ? 'Show facts' : 'Hide';
    button.setAttribute('aria-expanded', String(!body.hidden));
    dispatchEvent(new Event('layoutchange'));
  }

  renderBar() {
    const layers = LAYERS[this.planet];
    const pick = (label: string, active: boolean, fn: () => void) => h('button', { 'aria-pressed': String(active), onclick: fn }, label);
    // Keep keyboard focus on the same control when the bar is redrawn.
    const focused = this.bar.contains(document.activeElement) ? document.activeElement!.textContent : null;
    this.bar.querySelector('.views')!.replaceChildren(
      ...(this.layer.overview ? [] : [pick('Globe', this.view === 'globe', () => this.on.view('globe')), pick('Flat map', this.view === 'map', () => this.on.view('map'))]),
      ...(layers.length > 1 ? [...(this.layer.overview ? [] : [h('span', { class: 'gap' })]), ...layers.map((l) => pick(l.button!, l === this.layer, () => this.on.layer(l)))] : []),
    );
    if (focused) [...this.bar.querySelectorAll('button')].find((b) => b.textContent === focused)?.focus();
    $('map-label').textContent = this.layer.label;
    const note = $('map-note');
    if (note) note.replaceChildren(`${this.layer.note} Image: ${this.layer.credit}. `, h('a', { href: './credits/' }, 'All credits'));
  }

  select(f: Feature | null) {
    this.selected = f;
    for (const m of this.markers) m.el.classList.toggle('on', m.feature === f);
    for (const b of document.querySelectorAll<HTMLElement>('[data-feature]')) b.setAttribute('aria-pressed', String(b.dataset.feature === f?.name));
    if (!f) { this.featureBox.replaceChildren(); return; }
    this.featureBox.replaceChildren(
      h('strong', {}, f.name),
      h('p', {}, f.text, ' ', link(f.source, f.name)),
      f.placement ? h('p', { class: 'note' }, f.placement) : h('p', { class: 'note' }, formatLatLon(f.lat, f.lon)),
    );
    if ($('facts-body').hidden) this.fold(document.querySelector('#facts .fold')!);
    this.featureBox.scrollIntoView({ block: 'nearest' });
  }

  /** Marker buttons follow whichever view is showing. */
  placeMarkers(project: (f: Feature) => { x: number; y: number; visible: boolean }) {
    const taken: { x: number; y: number; w: number }[] = [];
    // The selected marker goes first so that its name always shows.
    const order = [...this.markers].sort((a, b) => Number(b.feature === this.selected) - Number(a.feature === this.selected));
    for (const { feature, el } of order) {
      const p = this.layer.markers && (!feature.layer || feature.layer === this.layer.id) ? project(feature) : { x: 0, y: 0, visible: false };
      if (el.hidden === p.visible) el.hidden = !p.visible;
      if (!p.visible) continue;
      el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`;
      // Where two names would overlap, keep the first; the other shows on hover or focus.
      const w = feature.name.length * 8 + 14;
      const clash = taken.some((t) => Math.abs(t.y - p.y) < 17 && p.x < t.x + t.w && t.x < p.x + w);
      el.classList.toggle('quiet', clash);
      if (!clash) taken.push({ x: p.x, y: p.y, w });
    }
  }

  progress(fraction: number | null) {
    const box = $('loading');
    box.hidden = fraction === null || fraction >= 1;
    if (fraction !== null) {
      ($('loading-bar') as HTMLProgressElement).value = fraction;
      $('loading-text').textContent = `Loading map of ${planetFacts(this.planet).name}: ${Math.round(fraction * 100)}%`;
    }
  }

  failed(retry: () => void) {
    this.progress(null);
    const n = $('notice');
    const text = `The map of ${planetFacts(this.planet).name} did not load. Check your connection and try again.`;
    n.dataset.kind = 'error';
    n.replaceChildren(h('span', {}, text), h('button', { class: 'primary', onclick: () => { n.hidden = true; retry(); } }, 'Try again'));
    n.hidden = false;
    announce(text);
  }
}
