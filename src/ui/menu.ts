import { LAYERS, planetFacts, PLANETS, type MapLayer, type PlanetId } from '../planets/config';
import { h } from './dom';

/** Button that opens a list of the planets and the asteroid belt. */
export function planetMenu(current: () => { id: PlanetId; layer: MapLayer } | null, choose: (id: PlanetId, layer?: MapLayer) => void) {
  const list = h('ul', { hidden: true, id: 'planet-menu' });
  const button = h('button', { 'aria-expanded': 'false', 'aria-controls': 'planet-menu', onclick: () => toggle(!!list.hidden) }, 'Planets');
  const box = h('div', { class: 'menu' }, button, list);
  const toggle = (open: boolean) => {
    if (open) {
      const now = current();
      const item = (name: string, here: boolean, id: PlanetId, layer?: MapLayer) => h('li', { class: layer && 'inner' }, h('button', {
        'aria-current': here ? 'true' : undefined,
        onclick: () => { toggle(false); button.focus(); choose(id, layer); },
      }, name));
      // Ceres and Vesta are listed under the belt they belong to.
      list.replaceChildren(...PLANETS.flatMap((id) => {
        const worlds = LAYERS[id].filter((l) => l.body);
        return [
          item(planetFacts(id).name, now?.id === id && !worlds.includes(now.layer), id),
          ...worlds.map((l) => item(l.body!.name, now?.layer === l, id, l)),
        ];
      }));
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
