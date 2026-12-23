# Belfast Night Sky Tour

An interactive planetarium. It shows the real sky above Belfast (54.597° N, 5.930° W) at any moment, then takes visitors on a guided 3D tour of the eight planets, the asteroid belt, the Kuiper Belt with Pluto, and the Oort Cloud, with globes and flat maps.

It is a static site built with Vite, TypeScript and Three.js. There is no backend, there are no API keys, and the running site makes no requests to other websites.

## Set up

You need Node.js 22 or later.

```bash
npm install
```

```bash
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Local server that reloads as you edit |
| `npm run build` | Type-checks and writes the finished site to `dist/` |
| `npm run preview` | Serves `dist/` at http://localhost:4173 |
| `npm test` | Checks sky positions, UK clock changes and map markers against published values |
| `npm run test:browser` | Clicks through the built site in Chromium, on desktop and phone sizes, with accessibility checks |

`npm run test:browser` needs `npm run preview` running in another terminal, and Playwright, which is not a project dependency:

```bash
npm install --no-save playwright && npx playwright install chromium
```

## Edit the tour text

All text lives in JSON files, and `npm run build` updates both the 3D view and the planet pages from them.

| File | Contents |
| --- | --- |
| `src/data/tour.json` | The tour: lift-off line, caption for each stop, order of stops, and `secondsPerStop` |
| `src/data/facts.json` | Key facts, surprising details and figures. **Every entry needs a `source` URL** |
| `src/data/features.json` | Map markers: name, latitude, longitude, description and source |
| `src/data/credits.json` | The credits page and `CREDITS.md` |

For example, to change the first caption and slow the tour down, edit `src/data/tour.json`:

```json
{
  "secondsPerStop": 35,
  "stops": [
    { "planet": "mercury", "caption": "Your new caption." }
  ]
}
```

Keep all eleven stops in the list. The two belt stops also have `halfway`, the world it moves on to, and `worlds`, a caption for each. `npm test` fails if a stop or a source is missing.

Markers in the belts also need `"layer"`: `"ceres"`, `"vesta"` or `"pluto"`.

The dots in the Oort Cloud are an illustration, because nothing has been seen there directly. Keep the wording that says so.

Marker longitudes run from -180 to 180 and are **positive to the east** on every planet. Many published maps use 0 to 360 east, or count west, so convert first: Olympus Mons is 226.2° E, which is -133.8 here. Markers from the USGS Gazetteer are checked against `tests/fixtures/gazetteer.json`.

Do not edit `CREDITS.md`, `public/planets/` or `public/credits/` by hand, because the build overwrites them.

## Deploy

1. Set your address in `site.config.json`. It is used for link previews, canonical links and the sitemap. It currently holds the likely GitHub Pages address for this repository, so change it if you host the site elsewhere.
2. Run `npm run build`.
3. Upload the contents of `dist/` to any static host.

The site uses relative paths, so it works at the root of a domain or in a subfolder. On Netlify, Cloudflare Pages or similar, use the build command `npm run build` and the output folder `dist`.

### GitHub Pages

`.github/workflows/pages.yml` tests, builds and publishes the site on every push to `main`. It needs one setting first: in the repository, open **Settings, Pages** and set **Source** to **GitHub Actions**. Then open **Actions, Deploy to GitHub Pages** and choose **Run workflow**.

## Accuracy

- Planet, Sun and Moon positions come from Astronomy Engine and are tested to within 0.02° of JPL Horizons. Positions leave out atmospheric refraction, which lifts objects near the horizon by up to about half a degree.
- Stars are those of magnitude 6.5 or brighter in the HYG catalogue.
- In the space view, sizes and distances are compressed, and the screen says so. Axial tilts are real.
- Terrain on Mercury, Venus, Earth, Mars, Ceres and Vesta comes from measured elevation models. Heights are exaggerated so they can be seen, by an amount shown on screen; Vesta is its true shape. Tests check that named craters and mountains are really low or high.
- The belt view places 9,591 real asteroids from JPL orbit data, treating each as undisturbed by the planets. For Ceres and Vesta that is within 0.01 AU of JPL Horizons. The rocks drifting around Ceres and Vesta are invented, and the site says so.
- The Sun's direction is chosen to light each planet well. It is not its real direction today.
- Maps of the giant planets show cloud tops, where storms move, so their markers are only a guide.
- The maps of Saturn, Uranus, Neptune and Venus's clouds are artist-made, based on NASA imagery, and are labelled that way.

## Rebuild the textures and data

The processed files are in the repository, so you only need this to change them.

```bash
npm run data:fetch && npm run data:relief && npm run data:build
```

If a download fails, the script names the file, where to get it and where to save it. It never substitutes another image. `npm run images` retakes the preview images from a running preview server.

## Code map

```
src/astro/     time zones and positions
src/sky/       Belfast sky and its controls
src/planets/   globes, asteroid belt, textures, facts panel, markers
src/map/       coordinate conversion and flat map
src/tour/      guided tour
src/data/      all text, facts, stars and credits
scripts/       data downloads, static pages, preview images
tests/         unit and browser tests
```

Sources and licences are in [CREDITS.md](CREDITS.md).
