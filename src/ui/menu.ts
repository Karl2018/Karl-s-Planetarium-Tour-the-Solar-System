import { planetFacts, PLANETS, type PlanetId } from '../planets/config';
import { h } from './dom';

/** Button that opens a list of the planets and the asteroid belt. */
export function planetMenu(current: () => PlanetId | null, choose: (id: PlanetId) => void) {
  const list = h('ul', { hidden: true, id: 'planet-menu' });
  const button = h('button', { 'aria-expanded': 'false', 'aria-controls': 'planet-menu', onclick: () => toggle(!!list.hidden) }, 'Planets');
  const box = h('div', { class: 'menu' }, button, list);
  const toggle = (open: boolean) => {
    if (open) {
      const now = current();
      list.replaceChildren(...PLANETS.map((id) => h('li', {}, h('button', {
        'aria-current': id === now ? 'true' : undefined,
        onclick: () => { toggle(false); button.focus(); choose(id); },
      }, planetFacts(id).name))));
    }
    list.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) list.querySelector('button')!.focus();
  };
  document.addEventListener('pointerdown', (e) => { if (!list.hidden && !box.contains(e.target as Node)) toggle(false); });
  box.addEventListener('keydown', (e) => {
    if (list.hidden) return;
    const items = [...list.querySelectorAll('button')];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') { e.stopPropagation(); toggle(false); button.focus(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); items[(i + items.length - 1) % items.length].focus(); }
  });
  return box;
}
