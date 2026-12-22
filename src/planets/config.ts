import facts from '../data/facts.json';
import features from '../data/features.json';

export type PlanetId = keyof typeof facts;
export const PLANETS = Object.keys(facts) as PlanetId[];
export const isPlanet = (s: string | null): s is PlanetId => !!s && s in facts;

export interface Feature { name: string; lat: number; lon: number; text: string; source: string; placement?: string }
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
}

const USGS = 'NASA / USGS Astrogeology Science Center';
const SSS = 'Solar System Scope, CC BY 4.0, based on NASA imagery';
const CLOUD = 'Cloud tops, not a surface: this planet has no solid ground.';

export const LAYERS: Record<PlanetId, MapLayer[]> = {
  mercury: [{ id: 'surface', file: 'mercury', has4k: true, markers: true, label: 'Surface', note: 'Mosaic of MESSENGER spacecraft images, brightened evenly to make it easier to see.', credit: `${USGS}, MESSENGER` }],
  venus: [
    { id: 'radar', file: 'venus-radar', has4k: true, markers: true, label: 'Radar surface', note: 'Radar map from the Magellan spacecraft. The orange is added: radar has no colour, and bright areas are rougher ground. A few unmapped strips are filled with lower-detail data.', credit: `${USGS}, Magellan` },
    { id: 'clouds', file: 'venus-clouds', has4k: true, markers: false, label: 'Clouds', note: 'An illustration of the cloud tops based on spacecraft images. The clouds move constantly, and surface markers are hidden because clouds cover them.', credit: SSS },
  ],
  earth: [{ id: 'surface', file: 'earth', has4k: true, markers: true, label: 'Surface', note: 'Cloud-free mosaic of NASA MODIS satellite images.', credit: 'NASA MODIS, served by USGS Astrogeology' }],
  mars: [{ id: 'surface', file: 'mars', has4k: true, markers: true, label: 'Surface', note: 'Colourised mosaic of Viking orbiter images.', credit: `${USGS}, Viking MDIM 2.1` }],
  jupiter: [{ id: 'clouds', file: 'jupiter', has4k: true, markers: true, label: 'Cloud tops', note: `${CLOUD} Made from Cassini images taken on 11 and 12 December 2000. Storms move, so Jupiter looks different today.`, credit: 'NASA / JPL / Space Science Institute (PIA07782), served by USGS' }],
  saturn: [{ id: 'clouds', file: 'saturn', has4k: true, markers: true, label: 'Cloud tops', note: `${CLOUD} The bands are an artist's map based on spacecraft images, with colours slightly boosted.`, credit: SSS }],
  uranus: [{ id: 'clouds', file: 'uranus', has4k: false, markers: true, label: 'Cloud tops', note: `${CLOUD} No complete photographic map exists, so this is an artist's map based on spacecraft images.`, credit: SSS }],
  neptune: [{ id: 'clouds', file: 'neptune', has4k: false, markers: true, label: 'Cloud tops', note: `${CLOUD} No complete photographic map exists, so this is an artist's map based on 1989 Voyager 2 images. It is bluer than the real planet.`, credit: SSS }],
};

export const ATMOSPHERE: Partial<Record<PlanetId, string>> = {
  venus: '#ffdca0', earth: '#6fb0ff', mars: '#e6a27c', jupiter: '#e8d6bd', saturn: '#f0dcb0', uranus: '#a8e4ea', neptune: '#6f93ff',
};

export const isGasOrIce = (id: PlanetId) => ['jupiter', 'saturn', 'uranus', 'neptune'].includes(id);
