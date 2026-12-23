import { h, reducedMotion } from '../ui/dom';
import { attachGestures } from '../ui/gestures';
import { formatLatLon, lonLatToUv, uvToLonLat, wrapLon } from './coords';

/** Pan-and-zoom flat map. Longitude wraps round; latitude stops at the poles. */
export class MapView {
  readonly canvas = h('canvas', {
    id: 'map', tabindex: '0', role: 'application',
    'aria-label': 'Flat map. Use the arrow keys to move, and plus and minus to zoom. The coordinates of the centre are shown as you move.',
  });
  private readout = h('output', { id: 'readout', class: 'readout' });
  private ctx = this.canvas.getContext('2d', { alpha: false })!;
  private image: ImageBitmap | null = null;
  /** Map position (0-1) shown at the centre of the free area, and map width in CSS pixels. */
  private u = 0.5;
  private v = 0.5;
  private size = 1000;
  private inset = { right: 0, bottom: 0 };
  private width = 1;
  private height = 1;
  private dirty = true;
  private pointer: { x: number; y: number } | null = null;
  private flight: { from: number[]; to: number[]; t: number } | null = null;
  /** Clouds drift, so on gas giants only call it "map longitude". */
  cloudMap = false;

  constructor(parent: HTMLElement, private touched: () => void) {
    parent.append(this.canvas, this.readout);
    attachGestures(this.canvas, {
      drag: (dx, dy) => { this.touch(); this.u -= dx / this.size; this.v -= dy / (this.size / 2); this.settle(); },
      zoom: (f, x, y) => { this.touch(); this.zoomAt(f, x, y); },
      hover: (x, y) => { this.pointer = { x, y }; this.report(); },
      leave: () => { this.pointer = null; this.report(); },
    });
    this.canvas.addEventListener('keydown', () => { this.pointer = null; this.report(); });
  }

  private touch() { this.flight = null; this.touched(); }

  async setImage(blob: Blob | null) {
    const next = blob ? await createImageBitmap(blob) : null;
    this.image?.close();
    this.image = next;
    this.dirty = true;
  }

  resize(width: number, height: number, inset: { right: number; bottom: number }) {
    this.width = width;
    this.height = height;
    this.inset = inset;
    const ratio = Math.min(devicePixelRatio, 2);
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.ctx.imageSmoothingQuality = 'high';
    this.settle();
  }

  private get freeWidth() { return this.width - this.inset.right; }
  private get freeHeight() { return this.height - this.inset.bottom; }
  /** Middle of the space between the title and the controls. */
  private get midY() { return this.freeHeight / 2 + 30; }
  /** Zoomed right out, the map fits the free area. */
  private get minSize() { return Math.min(this.freeWidth, (this.freeHeight - 84) * 2); }

  /** Zoom right out, with this longitude in the middle. */
  reset(lon = 0) {
    this.u = 0.5 + lon / 360;
    this.v = 0.5;
    this.size = this.freeWidth < 760 ? this.minSize * 1.35 : this.minSize;
    this.settle();
    this.report();
  }

  private settle() {
    this.size = Math.max(this.minSize, Math.min(this.size, 4096 * 3));
    this.u = ((this.u % 1) + 1) % 1;
    // Stop at the poles, leaving them clear of the title and the controls.
    const top = (this.midY - 96) / (this.size / 2);
    const bottom = 1 - (this.freeHeight - 20 - this.midY) / (this.size / 2);
    this.v = top > bottom ? 0.5 : Math.max(top, Math.min(bottom, this.v));
    this.dirty = true;
    this.report();
  }

  private zoomAt(factor: number, x: number, y: number) {
    const before = this.toMap(x, y);
    this.size = Math.max(this.minSize, Math.min(this.size * factor, 4096 * 3));
    const after = this.toMap(x, y);
    this.u += before.u - after.u;
    this.v += before.v - after.v;
    this.settle();
  }

  private toMap(x: number, y: number) {
    return { u: this.u + (x - this.freeWidth / 2) / this.size, v: this.v + (y - this.midY) / (this.size / 2) };
  }

  /** Where a place is on screen, choosing the copy of the map nearest the centre. */
  project(lon: number, lat: number) {
    const p = lonLatToUv(lon, lat);
    let du = p.u - this.u;
    du -= Math.round(du);
    const x = this.freeWidth / 2 + du * this.size;
    const y = this.midY + (p.v - this.v) * (this.size / 2);
    return { x, y, visible: x > 0 && x < this.width && y > 0 && y < this.height };
  }

  face(lon: number, lat: number) {
    const p = lonLatToUv(lon, lat);
    let du = p.u - this.u;
    du -= Math.round(du);
    const size = Math.max(this.size, this.minSize * 2.2);
    this.flight = { from: [this.u, this.v, this.size], to: [this.u + du, p.v, size], t: reducedMotion.matches ? 1 : 0 };
    this.pointer = null;
  }

  update(dt: number) {
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / 1.1);
      const e = f.t * f.t * (3 - 2 * f.t);
      [this.u, this.v] = [0, 1].map((i) => f.from[i] + (f.to[i] - f.from[i]) * e);
      this.size = f.from[2] * Math.pow(f.to[2] / f.from[2], e);
      const [fromU, toU] = [f.from[0], f.to[0]];
      this.settle();
      if (f.t >= 1) this.flight = null;
      else this.flight = { ...f, from: [fromU, f.from[1], f.from[2]], to: [toU, f.to[1], f.to[2]] };
    }
    if (this.dirty) { this.dirty = false; this.draw(); }
  }

  private draw() {
    const { ctx, image } = this;
    ctx.fillStyle = '#04070d';
    ctx.fillRect(0, 0, this.width, this.height);
    if (!image) return;
    const h2 = this.size / 2;
    const top = this.midY - this.v * h2;
    let left = this.freeWidth / 2 - this.u * this.size;
    left -= Math.ceil(left / this.size) * this.size;
    for (let x = left; x < this.width; x += this.size) ctx.drawImage(image, x, top, this.size + 0.5, h2);

    // Graticule every 30 degrees, with the equator and 0 degrees a little brighter.
    const line = (x0: number, y0: number, x1: number, y1: number, strong: boolean) => {
      ctx.strokeStyle = strong ? 'rgba(235,245,255,0.38)' : 'rgba(235,245,255,0.14)';
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    };
    ctx.lineWidth = 1;
    for (let lat = -60; lat <= 60; lat += 30) {
      const y = Math.round(top + ((90 - lat) / 180) * h2) + 0.5;
      line(0, y, this.width, y, lat === 0);
    }
    for (let x = left; x < this.width; x += this.size) {
      for (let lon = -180; lon < 180; lon += 30) {
        const px = Math.round(x + ((lon + 180) / 360) * this.size) + 0.5;
        line(px, Math.max(0, top), px, Math.min(this.height, top + h2), lon === 0);
      }
    }
  }

  private report() {
    const at = this.pointer ?? { x: this.freeWidth / 2, y: this.midY };
    const { u, v } = this.toMap(at.x, at.y);
    const where = this.pointer ? 'Pointer' : 'Centre';
    if (v < 0 || v > 1) { this.readout.textContent = 'Off the map'; return; }
    const { lon, lat } = uvToLonLat(u, v);
    const east = (((wrapLon(lon) % 360) + 360) % 360).toFixed(1);
    this.readout.textContent = `${where}: ${formatLatLon(lat, lon)}${lon < 0 ? ` (${east}\u00b0 E)` : ''}${this.cloudMap ? ', map longitude only' : ''}`;
  }
}
