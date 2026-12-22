import tourData from '../data/tour.json';
import type { PlanetId } from '../planets/config';
import { $, announce, h } from '../ui/dom';

export const STOPS = tourData.stops as { planet: PlanetId; caption: string; halfway?: string; worlds?: Record<string, string> }[];

export interface TourHost {
  /** Fly to a stop and show its facts. */
  visit(planet: PlanetId, world?: string): void;
  /** Switch to another map partway through a stop. */
  halfway(layer: string): void;
  /** Put the camera back on the current stop after the visitor has moved it. */
  recentre(): void;
  /** True once the planet is in place and its map is ready. */
  settled(): boolean;
  exit(): void;
}

/** Order, timing and controls of the guided tour. The host does the moving. */
export class Tour {
  active = false;
  playing = false;
  index = 0;
  private elapsed = 0;
  private finished = false;
  private moved = false;
  private switched = false;
  private play = h('button', { class: 'primary', onclick: () => (this.playing ? this.pause() : this.resume()) });
  private prev = h('button', { class: 'icon', 'aria-label': 'Previous stop', onclick: () => this.step(-1) }, '\u2039');
  private next = h('button', { class: 'icon', 'aria-label': 'Next stop', onclick: () => this.step(1) }, '\u203a');
  private count = h('span', { class: 'count' });
  private meter = h('span', { class: 'meter', 'aria-hidden': 'true' });
  private box = h('div', { class: 'group tour', role: 'group', 'aria-label': 'Tour controls', hidden: true },
    this.prev, this.play, this.next, this.count, h('button', { onclick: () => this.host.exit() }, 'Exit'), this.meter);

  constructor(readonly host: TourHost) {
    $('planet-bar').prepend(this.box);
  }

  begin(index = 0) {
    this.active = this.playing = true;
    this.box.hidden = false;
    this.go(index);
  }

  /** Move to a stop, or to one world within it. Playing or paused carries over. */
  go(index: number, world?: string) {
    this.index = index;
    this.elapsed = 0;
    this.finished = this.moved = false;
    this.switched = !!world;
    this.render();
    this.host.visit(STOPS[index].planet, world);
  }

  private step(by: number) {
    const to = this.index + by;
    if (to >= 0 && to < STOPS.length) this.go(to);
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.render();
    announce('Tour paused');
  }

  /** The visitor moved the camera or changed the view. */
  takeOver() {
    if (!this.active) return;
    this.moved = true;
    this.pause();
  }

  resume() {
    if (this.finished) { this.playing = true; this.go(0); return; }
    this.playing = true;
    if (this.moved) this.host.recentre();
    this.moved = false;
    this.render();
    announce('Tour playing');
  }

  stop() {
    this.active = this.playing = false;
    this.box.hidden = true;
  }

  update(dt: number) {
    if (!this.active || !this.playing || !this.host.settled()) return;
    this.elapsed += dt;
    this.meter.style.transform = `scaleX(${Math.min(1, this.elapsed / tourData.secondsPerStop)})`;
    const later = STOPS[this.index].halfway;
    if (later && !this.switched && this.elapsed > tourData.secondsPerStop / 2) { this.switched = true; this.host.halfway(later); }
    if (this.elapsed < tourData.secondsPerStop) return;
    if (this.index < STOPS.length - 1) this.go(this.index + 1);
    else {
      this.playing = false;
      this.finished = true;
      this.render();
      announce('That is the end of the tour.');
    }
  }

  private render() {
    this.play.textContent = this.playing ? 'Pause' : this.finished ? 'Replay tour' : 'Resume tour';
    this.play.classList.toggle('primary', !this.playing);
    this.prev.disabled = this.index === 0;
    this.next.disabled = this.index === STOPS.length - 1;
    this.count.textContent = `${this.index + 1} of ${STOPS.length}`;
    this.meter.style.transform = `scaleX(${this.elapsed / tourData.secondsPerStop})`;
  }
}

