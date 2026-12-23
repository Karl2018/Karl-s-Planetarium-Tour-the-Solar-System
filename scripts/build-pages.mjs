// Writes the crawlable planet pages, credits page, sitemap and CREDITS.md from
// src/data, so their text always matches the 3D view. Runs before dev and build.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const json = async (f) => JSON.parse(await readFile(f, 'utf8'));
const facts = await json('src/data/facts.json');
const features = await json('src/data/features.json');
const tour = await json('src/data/tour.json');
const credits = await json('src/data/credits.json');
const site = (await json('site.config.json')).siteUrl.replace(/\/$/, '');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const src = (url) => `<a class="source" href="${esc(url)}">Source</a>`;
const coords = (f) => `${Math.abs(f.lat).toFixed(1)}° ${f.lat >= 0 ? 'N' : 'S'}, ${Math.abs(f.lon).toFixed(1)}° ${f.lon >= 0 ? 'E' : 'W'}`;

function page({ path, title, description, image, body }) {
  const up = '../'.repeat(path.split('/').filter(Boolean).length);
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#060a12">
<link rel="canonical" href="${site}/${path}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Belfast Night Sky Tour">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${site}/${path}">
<meta property="og:image" content="${site}/${image}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${up}favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${up}fonts/fonts.css">
<link rel="stylesheet" href="${up}page.css">
</head>
<body>
<header class="site"><a href="${up}">Belfast Night Sky Tour</a><nav aria-label="Site"><a href="${up}planets/">Planets</a><a href="${up}credits/">Credits</a></nav></header>
<main>
${body(up)}
</main>
</body>
</html>
`;
}

const ids = Object.keys(facts);
const out = async (path, html) => { await mkdir(`public/${path}`, { recursive: true }); await writeFile(`public/${path}index.html`, html); };

for (const [i, id] of ids.entries()) {
  const p = facts[id];
  const gas = ['jupiter', 'saturn', 'uranus', 'neptune'].includes(id);
  const zone = { 'asteroid-belt': 'the asteroid belt', 'kuiper-belt': 'the Kuiper Belt', 'oort-cloud': 'the Oort Cloud' }[id];
  const the = zone ?? p.name;
  const map = id !== 'oort-cloud'; // there is nothing there to map
  const caption = tour.stops.find((s) => s.planet === id).caption;
  const near = [ids[i - 1], ids[i + 1]].map((n, k) => (n ? `<a href="../${n}/">${k ? 'Next' : 'Previous'}: ${facts[n].name}</a>` : '<span></span>'));
  await out(`planets/${id}/`, page({
    path: `planets/${id}/`,
    title: `${p.name}: facts${map ? ', map and 3D globe' : ' and 3D view'} | Belfast Night Sky Tour`,
    description: `${zone ? `${p.name}: ${p.position[0].toLowerCase()}${p.position.slice(1)}` : `${p.name}, the ${p.position.toLowerCase()}`}. ${p.facts[0].text}`,
    image: `images/${id}.jpg`,
    body: () => `<article>
<p class="lead-in">${p.position}</p>
<h1>${p.name}</h1>
<p class="lead">${esc(caption)}</p>
<img src="../../images/${id}.jpg" width="1200" height="630" alt="${the} as shown in the 3D view${gas ? ', with its cloud tops' : ''}">
<p><a class="button" href="../../?planet=${id}">Explore ${the} in 3D</a>${map ? ` <a class="button quiet" href="../../?planet=${id}&amp;view=map">Open the flat map</a>` : ''}</p>
<h2>Key facts</h2>
<ul>${p.facts.map((f) => `<li>${esc(f.text)} ${src(f.source)}</li>`).join('\n')}</ul>
<h2>You might not expect</h2>
<p>${esc(p.surprise.text)} ${src(p.surprise.source)}</p>
<h2>${p.name} in numbers</h2>
<table><tbody>${p.figures.map((f) => `<tr><th scope="row">${esc(f.label)}</th><td>${esc(f.value)}</td><td>${src(f.source)}</td></tr>`).join('\n')}</tbody></table>
${map ? `<h2>${gas ? 'Features in the clouds' : 'Places to find on the map'}</h2>` : '<p>The cloud has not been seen directly, so the dots in the 3D view are an illustration. The comet paths and planet orbits in it are real.</p>'}
${gas ? `<p>${p.name} has no solid surface, so its map shows the cloud tops. Storms and clouds move, so positions are only a guide.</p>` : ''}
${map ? `<dl>${features[id].map((f) => `<dt>${esc(f.name)}${f.layer ? `, on ${f.layer[0].toUpperCase()}${f.layer.slice(1)}` : ''}</dt><dd>${esc(f.text)} ${f.placement ? esc(f.placement) : `<span class="soft">${coords(f)}</span>`} ${src(f.source)}</dd>`).join('\n')}</dl>` : ''}
</article>
<nav class="near" aria-label="Neighbouring planets">${near.join('')}</nav>`,
  }));
}

await out('planets/', page({
  path: 'planets/',
  title: 'Planets, belts and the Oort Cloud | Belfast Night Sky Tour',
  description: 'Short, sourced guides to Mercury, Venus, Earth, Mars, Jupiter, Saturn, Uranus and Neptune, plus the asteroid belt, Pluto and the Oort Cloud, each with a 3D view to explore.',
  image: 'og-image.jpg',
  body: () => `<h1>Planets, belts and the Oort Cloud</h1>
<p class="lead">In order from the Sun. Each guide links to its 3D view.</p>
<ul class="cards">${ids.map((id) => `<li><a href="${id}/"><img src="../images/${id}.jpg" width="1200" height="630" alt="" loading="lazy"><strong>${facts[id].name}</strong></a><p>${esc(tour.stops.find((s) => s.planet === id).caption)}</p></li>`).join('\n')}</ul>`,
}));

await out('credits/', page({
  path: 'credits/',
  title: 'Credits and sources | Belfast Night Sky Tour',
  description: 'Every image, catalogue, data source and library used in the Belfast Night Sky Tour, with its licence.',
  image: 'og-image.jpg',
  body: () => `<h1>Credits and sources</h1>
<p class="lead">${esc(credits.intro)}</p>
${credits.groups.map((g) => `<h2>${esc(g.title)}</h2>
<dl>${g.items.map((c) => `<dt>${esc(c.name)}</dt><dd>${esc(c.use)} Credit: ${esc(c.credit)}. <a href="${esc(c.url)}">Source</a>. Licence: <a href="${esc(c.licenceUrl)}">${esc(c.licence)}</a>.${c.changes ? ` <span class="soft">Changes: ${esc(c.changes)}</span>` : ''}</dd>`).join('\n')}</dl>`).join('\n')}
<p><a href="../licences.txt">Full licence texts for the software, constellation data and typeface</a></p>`,
}));

await writeFile('CREDITS.md', `# Credits and sources

${credits.intro}

Generated from \`src/data/credits.json\` by \`scripts/build-pages.mjs\`. Edit that file, not this one.

${credits.groups.map((g) => `## ${g.title}

${g.items.map((c) => `- **${c.name}**. ${c.use}\n  - Credit: ${c.credit}\n  - Source: <${c.url}>\n  - Licence: [${c.licence}](${c.licenceUrl})${c.changes ? `\n  - Changes: ${c.changes}` : ''}`).join('\n')}`).join('\n\n')}
`);

const urls = ['', 'planets/', ...ids.map((id) => `planets/${id}/`), 'credits/'];
await writeFile('public/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${site}/${u}</loc></url>`).join('\n')}
</urlset>
`);
await writeFile('public/robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n`);

// Licence texts that must travel with the code and data they cover.
const licences = [
  ['three.js', 'node_modules/three/LICENSE'],
  ['Astronomy Engine', 'licences/astronomy-engine.txt'],
  ['d3-celestial (constellation data)', 'licences/d3-celestial.txt'],
  ['Hanken Grotesk', 'public/fonts/OFL.txt'],
];
const texts = await Promise.all(licences.map(async ([name, file]) => `${name}\n${'='.repeat(name.length)}\n\n${(await readFile(file, 'utf8')).trim()}\n`));
await writeFile('public/licences.txt', texts.join('\n\n'));
console.log(`Wrote ${urls.length - 1} pages for ${site}`);
