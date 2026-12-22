import { bodyPosition, compassName, constellationAt, isDaytime, riseSet, SKY_BODIES, tonight, bodyMagnitude, type SkyBody } from '../astro/ephemeris';
import { Body, MoonPhase, Illumination } from 'astronomy-engine';
import { formatClock, formatLondon, fromLondon, parseInputValue, toInputValue } from '../astro/time';
import { $, announce, h } from '../ui/dom';
import { closePanel, factList, openPanel } from '../ui/panel';
import type { SkyObject, SkyView } from './SkyView';

const signed = (n: number) => `${n < 0 ? '\u2212' : ''}${Math.abs(n).toFixed(1)}`;
const where = (altitude: number, azimuth: number) =>
  altitude < 0 ? 'Below the horizon' : `${Math.round(altitude)}\u00b0 up in the ${compassName(azimuth)}`;

function moonPhaseName(date: Date): string {
  const a = MoonPhase(date);
  if (a < 6 || a > 354) return 'New Moon';
  if (a < 84) return 'Waxing crescent';
  if (a < 96) return 'First quarter';
  if (a < 174) return 'Waxing gibbous';
  if (a < 186) return 'Full Moon';
  if (a < 264) return 'Waning gibbous';
  if (a < 276) return 'Last quarter';
  return 'Waning crescent';
}

/** Date/time control, toggles, object list and details for the Belfast sky. */
export class SkyUi {
  live = true;
  /** False while a planet is on screen: the clock then stops updating the page. */
  active = true;
  private input = h('input', { type: 'datetime-local', id: 'time-input', 'aria-label': 'Date and time in Belfast', min: '1900-01-01T00:00', max: '2100-12-31T23:59' });
  private nowButton = h('button', { onclick: () => this.goLive(), 'aria-pressed': 'true' }, 'Now');
  private dismissedDay = false;

  constructor(private sky: SkyView, private explore: ((body: SkyBody) => void) | null) {
    const toggle = (label: string, get: () => boolean, set: (v: boolean) => void) => {
      const b = h('button', { 'aria-pressed': String(get()), onclick: () => { set(!get()); b.setAttribute('aria-pressed', String(get())); } }, label);
      return b;
    };
    $('sky-bar').append(
      h('div', { class: 'group' },
        h('button', { class: 'icon', 'aria-label': 'Back one hour', onclick: () => this.step(-1) }, '\u2212'),
        this.input,
        h('button', { class: 'icon', 'aria-label': 'Forward one hour', onclick: () => this.step(1) }, '+'),
        this.nowButton),
      h('div', { class: 'group' },
        toggle('Constellations', () => sky.showLines, (v) => { sky.showLines = v; }),
        toggle('Labels', () => sky.showLabels, (v) => { sky.showLabels = v; }),
        h('button', { onclick: () => this.showList() }, 'Find')),
    );
    this.input.addEventListener('change', () => this.readInput());
    this.setTime(new Date(), true);
    setInterval(() => { if (this.live && this.active && !document.hidden) this.setTime(new Date(), true); }, 1000);
  }

  private step(hours: number) { this.setTime(new Date(this.sky.date.getTime() + hours * 3600000), false); }

  goLive() {
    this.setTime(new Date(), true);
    announce(`Showing the sky now, ${formatLondon(this.sky.date)}`);
  }

  private readInput() {
    const wall = parseInputValue(this.input.value);
    if (!wall || wall.year < 1900 || wall.year > 2100) { this.input.value = toInputValue(this.sky.date); return; }
    const r = fromLondon(wall);
    this.setTime(r.date, false);
    if (r.kind === 'gap') {
      this.notify(`The clocks go forward that night, so that time does not exist. Showing ${formatLondon(r.date)}.`, []);
    } else if (r.kind === 'repeated') {
      this.notify('The clocks go back that night, so this time happens twice.', [
        ['First (BST)', () => this.setTime(r.date, false, true)],
        ['Second (GMT)', () => this.setTime(r.second!, false, true)],
      ]);
    }
  }

  setTime(date: Date, live: boolean, keepNotice = false) {
    this.live = live;
    this.sky.setDate(date);
    this.nowButton.setAttribute('aria-pressed', String(live));
    if (document.activeElement !== this.input || !live) this.input.value = toInputValue(date);
    const alt = this.sky.positions.Sun.altitude;
    const light = alt > -0.833 ? 'daytime' : alt > -6 ? 'civil twilight' : alt > -12 ? 'nautical twilight' : alt > -18 ? 'astronomical twilight' : 'dark sky';
    const text = `${formatLondon(date)}, ${light}`;
    if ($('status').textContent !== text) $('status').textContent = text;
    if (!keepNotice) this.offerTonight();
  }

  private offerTonight() {
    const notice = $('notice');
    if (!isDaytime(this.sky.date)) { this.dismissedDay = false; notice.hidden = true; return; }
    if (this.dismissedDay || (!notice.hidden && notice.dataset.kind === 'day')) return;
    this.notify("It's daytime in Belfast, so the stars are hidden.", [["Show tonight's sky", () => this.goTonight()]], 'day');
  }

  goTonight() {
    const t = tonight(this.sky.date);
    this.setTime(t.date, false);
    if (!t.fullyDark) {
      this.notify(`Around midsummer Belfast never gets fully dark. This is the darkest moment, ${formatLondon(t.date)}.`, []);
    }
    announce(`Showing tonight's sky, ${formatLondon(t.date)}`);
  }

  private notify(text: string, actions: [string, () => void][], kind = 'info') {
    const n = $('notice');
    n.dataset.kind = kind;
    n.replaceChildren(
      h('span', {}, text),
      ...actions.map(([label, fn]) => h('button', { class: actions.length === 1 ? 'primary' : '', onclick: fn }, label)),
      h('button', { class: 'icon plain', 'aria-label': 'Dismiss message', onclick: () => { n.hidden = true; if (kind === 'day') this.dismissedDay = true; } }, '\u00d7'),
    );
    n.hidden = false;
    announce(text);
  }

  select(o: SkyObject | null, turn = false) {
    this.sky.selected = o;
    if (!o) { closePanel(); return; }
    if (turn) this.sky.lookAt(o);
    const deselect = () => { this.sky.selected = null; };
    if (o.kind === 'body') this.bodyDetails(o.body, deselect);
    else this.starDetails(o.index, deselect);
  }

  private bodyDetails(body: SkyBody, closed: () => void) {
    const date = this.sky.date;
    const p = bodyPosition(body, date);
    const { rise, set } = riseSet(body, date);
    const km = p.distanceAu * 149597870.7;
    const rows: [string, string][] = [
      ['Altitude', `${signed(p.altitude)}\u00b0`],
      ['Direction', `${p.azimuth.toFixed(1)}\u00b0, ${compassName(p.azimuth)}`],
      ['Next rise', rise ? formatClock(rise) : 'Not in the next 24 hours'],
      ['Next set', set ? formatClock(set) : 'Not in the next 24 hours'],
      ['Magnitude', signed(bodyMagnitude(body, date).mag)],
      ['Distance', body === 'Moon' ? `${Math.round(km).toLocaleString('en-GB')} km` : `${(km / 1e6).toFixed(1)} million km`],
      ['Constellation', constellationAt(p.ra, p.dec)],
    ];
    if (body === 'Moon') {
      rows.unshift(['Phase', moonPhaseName(date)], ['Lit', `${Math.round(Illumination(Body.Moon, date).phase_fraction * 100)}%`]);
    }
    const canExplore = this.explore && body !== 'Sun' && body !== 'Moon';
    openPanel(body, where(p.altitude, p.azimuth), [
      factList(rows),
      body === 'Sun' && h('p', { class: 'note', style: 'margin-top:12px' }, 'Never look at the real Sun through binoculars or a telescope.'),
      body === 'Moon' && h('p', { class: 'note', style: 'margin-top:12px' }, 'The Moon is drawn larger than life when you are zoomed out.'),
      canExplore && h('button', { class: 'primary', style: 'margin-top:16px;width:100%', onclick: () => this.explore!(body) }, `Explore ${body} in 3D`),
    ], closed);
  }

  private starDetails(index: number, closed: () => void) {
    const s = this.sky.starInfo(index);
    const { altitude, azimuth } = this.sky.objectAltAz({ kind: 'star', index });
    openPanel(s.name || `Star in ${s.constellation}`, where(altitude, azimuth), [
      factList([
        ['Constellation', s.constellation],
        ['Magnitude', signed(s.magnitude)],
        ...(s.lightYears ? [['Distance', `${s.lightYears.toLocaleString('en-GB')} light years`] as [string, string]] : []),
        ['Altitude', `${signed(altitude)}\u00b0`],
        ['Direction', `${azimuth.toFixed(1)}\u00b0, ${compassName(azimuth)}`],
      ]),
    ], closed);
  }

  /** A keyboard-friendly list of everything worth looking at. */
  private showList() {
    const row = (name: string, o: SkyObject) => {
      const { altitude, azimuth } = this.sky.objectAltAz(o);
      return h('li', {}, h('button', { onclick: () => this.select(o, true) }, h('span', {}, name), h('span', {}, where(altitude, azimuth))));
    };
    const bodies = SKY_BODIES.map((b) => ({ b, alt: this.sky.positions[b].altitude })).sort((x, y) => Number(y.alt > 0) - Number(x.alt > 0));
    const stars = this.sky.stars
      .map((s, index) => ({ s, index }))
      .filter(({ s, index }) => s[4] && s[2] < 2.2 && this.sky.starVector(index)[1] > 0.05)
      .slice(0, 14);
    openPanel('Find an object', formatLondon(this.sky.date), [
      h('h3', {}, 'Sun, Moon and planets'),
      h('ul', { class: 'rows' }, ...bodies.map(({ b }) => row(b, { kind: 'body', body: b }))),
      h('h3', {}, 'Bright stars up now'),
      h('ul', { class: 'rows' }, ...stars.map(({ s, index }) => row(s[4], { kind: 'star', index }))),
      h('p', { class: 'note', style: 'margin-top:14px' }, h('a', { href: './planets/' }, 'Planet guides'), ' \u00b7 ', h('a', { href: './credits/' }, 'Credits')),
    ]);
  }
}
