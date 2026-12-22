import { $, h } from './dom';

let returnFocus: HTMLElement | null = null;
let onClose: (() => void) | null = null;

/** Show content in the shared details panel. Escape or the close button dismisses it. */
export function openPanel(title: string, sub: string | null, body: (Node | false | null)[], closed?: () => void) {
  const panel = $('panel');
  if (panel.hidden) returnFocus = document.activeElement as HTMLElement;
  onClose = closed ?? null;
  panel.replaceChildren(
    h('header', {},
      h('div', {}, h('h2', {}, title), sub && h('p', { class: 'sub' }, sub)),
      h('button', { class: 'icon plain close', 'aria-label': 'Close details', onclick: () => closePanel() }, '\u00d7')),
    ...body.filter((n): n is Node => !!n),
  );
  panel.hidden = false;
  panel.scrollTop = 0;
  panel.focus({ preventScroll: true });
}

export function closePanel() {
  const panel = $('panel');
  if (panel.hidden) return;
  panel.hidden = true;
  const cb = onClose;
  onClose = null;
  cb?.();
  if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
}

addEventListener('keydown', (e) => { if (e.key === 'Escape') closePanel(); });

export const factList = (rows: [string, string][]) =>
  h('dl', { class: 'facts' }, ...rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
