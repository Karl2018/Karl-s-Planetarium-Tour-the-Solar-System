import facts from '../data/facts.json';
import features from '../data/features.json';
import relief from '../data/relief.json';

export type PlanetId = keyof typeof facts;
export const PLANETS = Object.keys(facts) as PlanetId[];
export const isPlanet = (s: string | null): s is PlanetId => !!s && s in facts;

export interface Feature { name: string; lat: number; lon: number; text: string; source: string; placement?: string; /** Which world in the belt it is on. */ layer?: string }
export const planetFacts = (id: PlanetId) => facts[id];
export const planetFeatures = (id: PlanetId): Feature[] => features[id];

export interface MapLayer {
  id: string;
  file: string;
  /** Uranus and Neptune are only published at 2K. */
  has4k: boolean;
  /** What the map shows, e.g. "Radar surface". */
  label: string;
  note: string;
  credit: string;
  /** Whether feature markers belong on this layer. */
  markers: boolean;
  /** Button text, where a planet has more than one map. */
  button?: string;
  /** Measured terrain, by its name in relief.json. */
  relief?: keyof typeof relief;
  /** The belt seen from outside: orbits instead of a globe or map. */
  overview?: boolean;
  /** Worlds in the belt have their own size and tilt. */
  body?: { name: string; radiusKm: number; flattening: number; tilt: number };
}
export const reliefOf = (l: MapLayer) => (l.relief ? relief[l.relief] : null);
/** Vesta's tilt is worked out from its pole and orbit as given by JPL Horizons (see tests/belt.test.ts). */
export const VESTA_TILT = 27.5;

const USGS = 'NASA / USGS Astrogeology Science Center';
const DAWN = 'NASA / JPL-Caltech / UCLA / MPS / DLR / IDA, served by USGS';
const SSS = 'Solar System Scope, CC BY 4.0, based on NASA imagery';
const CLOUD = 'Cloud tops, not a surface: this planet has no solid ground.';

export const LAYERS: Record<PlanetId, MapLayer[]> = {
  mercury: [{ id: 'surface', relief: 'mercury', file: 'mercury', has4k: true, markers: true, label: 'Surface', note: 'Mosaic of MESSENGER spacecraft images, brightened evenly to make it easier to see.', credit: `${USGS}, MESSENGER` }],
  venus: [
    { id: 'radar', button: 'Radar', relief: 'venus', file: 'venus-radar', has4k: true, markers: true, label: 'Radar surface', note: 'Radar map from the Magellan spacecraft. The orange is added: radar has no colour, and bright areas are rougher ground. A few unmapped strips are filled with lower-detail data.', credit: `${USGS}, Magellan` },
    { id: 'clouds', button: 'Clouds', file: 'venus-clouds', has4k: true, markers: false, label: 'Clouds', note: 'An illustration of the cloud tops based on spacecraft images. The clouds move constantly, and surface markers are hidden because clouds cover them.', credit: SSS },
  ],
  earth: [{ id: 'surface', relief: 'earth', file: 'earth', has4k: true, markers: true, label: 'Surface', note: 'Cloud-free mosaic of NASA MODIS satellite images.', credit: 'NASA MODIS, served by USGS Astrogeology' }],
  mars: [{ id: 'surface', relief: 'mars', file: 'mars', has4k: true, markers: true, label: 'Surface', note: 'Colourised mosaic of Viking orbiter images.', credit: `${USGS}, Viking MDIM 2.1` }],
  'asteroid-belt': [
    { id: 'belt', button: 'Belt', overview: true, file: '', has4k: false, markers: false, label: 'Orbits of real asteroids', note: '9,591 asteroids placed from JPL orbit data for today, then speeded up to 10 days a second. Distances and paths are to scale; the dots are not. These are belt members among the first 10,000 numbered asteroids. Many more are known.', credit: 'orbits from NASA / JPL Solar System Dynamics' },
    { id: 'ceres', button: 'Ceres', relief: 'ceres', file: 'ceres', has4k: true, markers: true, body: { name: 'Ceres', radiusKm: 482.1, flattening: 445.94 / 482.1, tilt: 4 }, label: 'Ceres, dwarf planet', note: 'Mosaic of Dawn spacecraft images. The rocks around it are invented shapes, drawn far closer together than real asteroids.', credit: DAWN },
    { id: 'vesta', button: 'Vesta', relief: 'vesta', file: 'vesta', has4k: true, markers: true, body: { name: 'Vesta', radiusKm: 262, flattening: 1, tilt: VESTA_TILT }, label: 'Vesta, asteroid', note: 'Mosaic of Dawn spacecraft images, brightened evenly. The far north was in darkness during the visit, so it is black or plain grey. The rocks around Vesta are invented shapes, drawn far closer together than real asteroids.', credit: DAWN },
  ],
  jupiter: [{ id: 'clouds', file: 'jupiter', has4k: true, markers: true, label: 'Cloud tops', note: `${CLOUD} Made from Cassini images taken on 11 and 12 December 2000. Storms move, so Jupiter looks different today.`, credit: 'NASA / JPL / Space Science Institute (PIA07782), served by USGS' }],
  saturn: [{ id: 'clouds', file: 'saturn', has4k: true, markers: true, label: 'Cloud tops', note: `${CLOUD} The bands are an artist's map based on spacecraft images, with colours slightly boosted.`, credit: SSS }],
  uranus: [{ id: 'clouds', file: 'uranus', has4k: false, markers: true, label: 'Cloud tops', note: `${CLOUD} No complete photographic map exists, so this is an artist's map based on spacecraft images.`, credit: SSS }],
  neptune: [{ id: 'clouds', file: 'neptune', has4k: false, markers: true, label: 'Cloud tops', note: `${CLOUD} No complete photographic map exists, so this is an artist's map based on 1989 Voyager 2 images. It is bluer than the real planet.`, credit: SSS }],
};

export const ATMOSPHERE: Partial<Record<PlanetId, string>> = {
  venus: '#ffdca0', earth: '#6fb0ff', mars: '#e6a27c', jupiter: '#e8d6bd', saturn: '#f0dcb0', uranus: '#a8e4ea', neptune: '#6f93ff',
};

export const isGasOrIce = (id: PlanetId) => ['jupiter', 'saturn', 'uranus', 'neptune'].includes(id);

/** What to say about scale while a layer is on show. */
export function scaleNote(l: MapLayer) {
  if (l.overview) return 'Real orbits to scale, 10 days pass each second';
  const r = reliefOf(l);
  const heights = !r ? '' : r.times > 1 ? `, heights \u00d7${r.times}` : ', true shape';
  return `Sizes and distances compressed${heights}`;
}
