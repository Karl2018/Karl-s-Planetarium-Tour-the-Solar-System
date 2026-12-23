// Re-creates public/og-image.jpg and public/images/*.jpg from the running site.
// Needs Playwright (npm i --no-save playwright) and `npm run preview` in another terminal.
import { createRequire } from 'node:module';
import { mkdir, readFile } from 'node:fs/promises';
import sharp from 'sharp';

const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.env.BASE ?? 'http://localhost:4173/';
const ids = Object.keys(JSON.parse(await readFile('src/data/facts.json', 'utf8')));
await mkdir('public/images', { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const open = () => browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' });
const save = async (page, file) => sharp(await page.screenshot()).jpeg({ quality: 84, mozjpeg: true }).toFile(file);

async function planets(list) {
  const page = await open();
  for (const id of list) {
    await page.goto(`${base}?planet=${id}`);
    await page.click('#facts .fold');
    await page.addStyleTag({ content: '.top, main, #markers { visibility: hidden !important }' });
    const overview = ['asteroid-belt', 'kuiper-belt', 'oort-cloud'].includes(id);
    if (!overview) await page.waitForSelector('.marker:not([hidden])', { state: 'attached' });
    await page.waitForTimeout(overview ? 2500 : 500);
    await save(page, `public/images/${id}.jpg`);
  }
}
async function cover() {
  const page = await open();
  await page.goto(base);
  await page.fill('#time-input', '2026-12-22T20:00');
  await page.getByRole('button', { name: 'Find' }).click();
  await page.locator('#panel').getByRole('button', { name: /^Moon/ }).click();
  await page.addStyleTag({ content: `.top-actions, main, .reticle, #status { visibility: hidden !important }
    .top { background: none !important; } .title { margin: 30px 0 0 34px; } h1 { font-size: 64px !important; text-shadow: 0 0 30px #02050a, 0 0 12px #02050a; }` });
  await page.evaluate(() => { document.querySelector('h1').textContent = 'Belfast Night Sky Tour'; });
  await page.waitForTimeout(1200);
  await save(page, 'public/og-image.jpg');
}
await Promise.all([planets(ids.slice(0, 5)), planets(ids.slice(5)), cover()]);
await browser.close();
