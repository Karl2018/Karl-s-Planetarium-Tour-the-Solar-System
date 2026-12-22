export interface GestureHandlers {
  /** Drag in CSS pixels since the last event. */
  drag(dx: number, dy: number): void;
  /** Factor > 1 means zoom in. x/y are the focus point relative to the element. */
  zoom(factor: number, x: number, y: number): void;
  tap?(x: number, y: number): void;
  hover?(x: number, y: number): void;
  leave?(): void;
}

/** One pointer drags, two pinch, wheel zooms, arrow and +/- keys do the same. */
export function attachGestures(el: HTMLElement, h: GestureHandlers) {
  const pointers = new Map<number, { x: number; y: number }>();
  let moved = 0;
  const local = (e: { clientX: number; clientY: number }) => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    el.setPointerCapture(e.pointerId);
    if (pointers.size === 0) moved = 0;
    pointers.set(e.pointerId, local(e));
  });
  el.addEventListener('pointermove', (e) => {
    const p = local(e);
    const last = pointers.get(e.pointerId);
    if (!last) return h.hover?.(p.x, p.y);
    if (pointers.size === 1) {
      moved += Math.hypot(p.x - last.x, p.y - last.y);
      // Ignore the small jitter of a tap.
      if (moved > 5) h.drag(p.x - last.x, p.y - last.y);
    } else {
      moved = 99;
      const other = [...pointers].find(([id]) => id !== e.pointerId)![1];
      const before = Math.hypot(last.x - other.x, last.y - other.y);
      const after = Math.hypot(p.x - other.x, p.y - other.y);
      if (before > 0) h.zoom(after / before, (p.x + other.x) / 2, (p.y + other.y) / 2);
    }
    pointers.set(e.pointerId, p);
    h.hover?.(p.x, p.y);
  });
  const end = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return;
    if (e.type === 'pointerup' && pointers.size === 0 && moved <= 5) {
      const p = local(e);
      h.tap?.(p.x, p.y);
    }
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('pointerleave', () => h.leave?.());
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = local(e);
    const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    h.zoom(Math.exp(-Math.max(-150, Math.min(150, px)) * 0.0022), p.x, p.y);
  }, { passive: false });
  el.addEventListener('keydown', (e) => {
    const step = 40;
    const cx = el.clientWidth / 2;
    const cy = el.clientHeight / 2;
    const actions: Record<string, () => void> = {
      ArrowLeft: () => h.drag(step, 0), ArrowRight: () => h.drag(-step, 0),
      ArrowUp: () => h.drag(0, step), ArrowDown: () => h.drag(0, -step),
      '+': () => h.zoom(1.2, cx, cy), '=': () => h.zoom(1.2, cx, cy), '-': () => h.zoom(1 / 1.2, cx, cy),
      Enter: () => h.tap?.(cx, cy),
    };
    if (e.ctrlKey || e.metaKey || e.altKey || !actions[e.key]) return;
    e.preventDefault();
    actions[e.key]();
  });
}
