// End-to-end checks in a real browser. Run `npm run build && npm run preview`, then `npm run test:browser`.
// Needs Playwright: npm i --no-save playwright && npx playwright install chromium
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE ?? 'http://localhost:4173/';
const GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const axe = readFileSync('node_modules/axe-core/axe.min.js', 'utf8');
const browser = await chromium.launch({ args: GL });
const DESK = { viewport: { width: 1280, height: 800 } };
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

async function open(options, path = '', before) {
  const context = await browser.newContext({ locale: 'en-GB', timezoneId: 'America/New_York', ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.problems = [];
  page.on('pageerror', (e) => page.problems.push(e.message));
  page.on('request', (r) => { if (!r.url().startsWith(BASE) && !/^(blob|data):/.test(r.url())) page.problems.push(`outside request: ${r.url()}`); });
  await before?.(page);
  await page.goto(BASE + path);
  return page;
}
const button = (page, name) => page.getByRole('button', { name, exact: true });
const mode = (page) => page.evaluate(() => document.body.dataset.mode);
const noOverflow = async (page) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'page scrolls sideways');
async function audit(page, label) {
  await page.evaluate(axe);
  const bad = await page.evaluate(async () => (await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] })).violations
    .map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`));
  assert.deepEqual(bad, [], `accessibility problems (${label})`);
}

const tests = {
  async 'the tour lifts off, visits Mercury and moves on to Venus by itself'() {
    const page = await open(PHONE);
    await button(page, 'Start tour').click();
    await page.locator('#lift-caption', { hasText: 'Leaving Belfast' }).waitFor();
    await page.locator('#planet-name', { hasText: 'Mercury' }).waitFor({ timeout: 25000 });
    await page.locator('#planet-name', { hasText: 'Venus' }).waitFor({ timeout: 60000 });
    await button(page, 'Pause').click();
    await button(page, 'Resume tour').waitFor();
    await noOverflow(page);
    await button(page, 'Exit').click();
    await page.waitForFunction(() => document.body.dataset.mode === 'sky');
    return page;
  },
  async 'clock changes are handled whatever the visitor\'s own time zone'() {
    const page = await open(DESK);
    await page.fill('#time-input', '2026-03-29T01:30');
    await page.locator('#notice', { hasText: 'that time does not exist' }).waitFor();
    assert.match(await page.textContent('#status'), /02:30 BST/);
    await page.fill('#time-input', '2026-10-25T01:30');
    await button(page, 'Second (GMT)').click();
    assert.match(await page.textContent('#status'), /01:30 GMT/);
    await button(page, 'Now').click();
    assert.equal(await button(page, 'Now').getAttribute('aria-pressed'), 'true');
    return page;
  },
  async 'daytime offers tonight\'s sky'() {
    const page = await open(DESK);
    await page.fill('#time-input', '2026-12-22T12:00');
    await button(page, "Show tonight's sky").click();
    assert.match(await page.textContent('#status'), /22 Dec 2026, 17:\d\d GMT/);
    await page.fill('#time-input', '2026-06-21T12:00');
    await button(page, "Show tonight's sky").click();
    await page.locator('#notice', { hasText: 'never gets fully dark' }).waitFor();
    return page;
  },
  async 'clicking the Moon in the sky shows its details'() {
    const page = await open({ ...DESK, reducedMotion: 'reduce' });
    await page.fill('#time-input', '2026-12-22T20:00');
    await button(page, 'Find').click();
    await page.locator('#panel').getByRole('button', { name: /^Moon/ }).click();
    await button(page, 'Close details').click();
    await page.waitForTimeout(300);
    await page.mouse.click(640, 400);
    await page.getByRole('heading', { name: 'Moon' }).waitFor();
    assert.match(await page.textContent('#panel'), /Waxing gibbous/);
    await audit(page, 'sky with panel');
    return page;
  },
  async 'the Moon stays round at the edge of the sky'() {
    const page = await open({ ...DESK, reducedMotion: 'reduce' });
    await page.fill('#time-input', '2026-12-22T20:00');
    await button(page, 'Find').click();
    await page.locator('#panel').getByRole('button', { name: /^Moon/ }).click();
    await button(page, 'Close details').click();
    await button(page, 'Constellations').click();
    await button(page, 'Labels').click();
    const measure = async () => {
      await page.waitForTimeout(300);
      // The header and the bottom bar are left out of the picture.
      const { data, info } = await sharp(await page.screenshot({ clip: { x: 0, y: 90, width: 1280, height: 600 } })).greyscale().raw().toBuffer({ resolveWithObject: true });
      const soft = await sharp(data, { raw: info }).blur(6).greyscale().raw().toBuffer();
      let best = 0;
      for (let i = 0; i < soft.length; i++) if (soft[i] > soft[best]) best = i;
      const cx = best % 1280, cy = Math.floor(best / 1280);
      // Second moments of the bright pixels: equal in every direction for a disc.
      let n = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0;
      for (let b = -26; b <= 26; b++) for (let a = -26; a <= 26; a++) if (a * a + b * b < 26 * 26 && data[(cy + b) * 1280 + cx + a] > 70) { n++; sx += a; sy += b; xx += a * a; yy += b * b; xy += a * b; }
      const [p, q, r] = [xx / n - (sx / n) ** 2, yy / n - (sy / n) ** 2, xy / n - (sx / n) * (sy / n)];
      const d = Math.hypot((p - q) / 2, r);
      return { x: cx, y: cy + 90, n, ratio: Math.sqrt(((p + q) / 2 + d) / ((p + q) / 2 - d)) };
    };
    const middle = await measure();
    await page.mouse.move(640, 400);
    await page.mouse.down();
    await page.mouse.move(1130, 340, { steps: 5 });
    await page.mouse.up();
    const edge = await measure();
    console.log(`      Moon length to width: ${middle.ratio.toFixed(3)} in the middle, ${edge.ratio.toFixed(3)} at x ${edge.x}, y ${edge.y}`);
    assert.ok(middle.n > 300 && middle.ratio < 1.08 && edge.x > 1000 && edge.n > 300 && edge.ratio < 1.08, JSON.stringify({ middle, edge }));
    return page;
  },
  async 'works by keyboard alone'() {
    const page = await open({ ...DESK, reducedMotion: 'reduce' });
    await button(page, 'Planets').waitFor(); // the app has loaded
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.className), 'skip');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'view');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.getByRole('heading', { name: 'Mars', exact: true }).waitFor();
    await page.locator('#facts').getByRole('button', { name: 'Olympus Mons' }).focus();
    await page.keyboard.press('Enter');
    await page.locator('.marker.on:not([hidden])').waitFor();
    assert.match(await page.textContent('.feature-box'), /largest volcano/);
    await audit(page, 'planet globe');
    return page;
  },
  async 'flat map shows the right coordinates under the pointer'() {
    const page = await open({ ...DESK, reducedMotion: 'reduce' }, '?planet=mars&view=map');
    await page.locator('.marker:not([hidden])').first().waitFor();
    const marker = page.locator('.marker', { hasText: 'Olympus Mons' });
    const box = await marker.boundingBox();
    // Hover beside the marker (it covers the exact point), at the same height.
    await page.mouse.move(box.x + 22, box.y - 6);
    const text = await page.textContent('#readout');
    const [, lat, lon] = text.match(/Pointer: ([\d.]+)° N, ([\d.]+)° W/);
    assert.ok(Math.abs(lon - 133.8) < 0.6, text);
    assert.ok(lat > 18.6 && lat < 34, text);
    const before = box.x;
    await page.mouse.move(400, 300);
    await page.mouse.wheel(0, -400);
    await page.waitForTimeout(300);
    assert.notEqual((await marker.boundingBox())?.x, before, 'wheel zoom moves markers');
    await marker.evaluate((e) => e.click());
    await page.waitForTimeout(300);
    assert.match(await page.textContent('#readout'), /Centre: 18\.7° N, 133\.8° W \(226\.2° E\)/);
    await audit(page, 'flat map');
    return page;
  },
  async 'the asteroid belt opens on real orbits, then shows Ceres and Vesta'() {
    const page = await open({ ...DESK, reducedMotion: 'reduce' }, '?planet=asteroid-belt');
    await page.locator('#status', { hasText: 'Real orbits to scale' }).waitFor();
    assert.equal(await button(page, 'Flat map').count(), 0);
    await audit(page, 'belt overview');
    await button(page, 'Ceres').click();
    await page.locator('.marker:not([hidden])', { hasText: 'Ahuna Mons' }).waitFor();
    // Choosing a place on the other world goes there.
    await button(page, 'Planets').click();
    assert.equal(await page.locator('#planet-menu [aria-current]').textContent(), 'Ceres');
    await page.locator('#planet-menu').getByRole('button', { name: 'Vesta' }).click();
    await page.locator('.marker:not([hidden])', { hasText: 'Divalia Fossae' }).waitFor();
    await button(page, 'Ceres').click();
    await page.locator('.marker:not([hidden])', { hasText: 'Occator' }).waitFor();
    await page.locator('#facts').getByRole('button', { name: 'Marcia' }).click();
    await page.locator('.marker.on:not([hidden])', { hasText: 'Marcia' }).waitFor();
    assert.equal(await page.textContent('#map-label'), 'Vesta, asteroid');
    await button(page, 'Flat map').click();
    await page.locator('#readout', { hasText: 'Centre' }).waitFor();
    await button(page, 'Belt').click();
    await page.locator('#status', { hasText: 'Real orbits to scale' }).waitFor();
    return page;
  },
  async 'the Kuiper Belt leads to Pluto'() {
    const page = await open({ ...DESK, reducedMotion: 'reduce' }, '?planet=kuiper-belt');
    await page.locator('#status', { hasText: '1 year passes each second' }).waitFor();
    await audit(page, 'Kuiper Belt');
    await button(page, 'Planets').click();
    await page.locator('#planet-menu').getByRole('button', { name: 'Pluto' }).click();
    await page.locator('.marker:not([hidden])', { hasText: 'Tombaugh Regio' }).waitFor();
    await button(page, 'Flat map').click();
    await page.locator('#readout', { hasText: 'Centre' }).waitFor();
    // The Oort Cloud has no map, so going there from a flat map returns to 3D.
    await button(page, 'Planets').click();
    await page.locator('#planet-menu').getByRole('button', { name: 'Oort Cloud' }).click();
    await page.locator('#reach', { hasText: 'AU' }).waitFor();
    assert.equal(await page.evaluate(() => document.body.dataset.view), 'globe');
    assert.equal(await button(page, 'Flat map').count(), 0);
    return page;
  },
  async 'the view pulls back to the Oort Cloud and says it is a prediction'() {
    const page = await open(PHONE, '?planet=oort-cloud');
    const reach = async () => Number((await page.locator('#reach strong').textContent()).replace(/[^0-9]/g, ''));
    await page.locator('#reach strong').waitFor();
    assert.ok(await reach() < 1000);
    await page.waitForFunction(() => Number(document.querySelector('#reach strong').textContent.replace(/[^0-9]/g, '')) >= 110000, null, { timeout: 60000 });
    assert.equal(await page.textContent('#map-label'), 'Predicted, not yet seen');
    assert.match(await page.textContent('#map-note'), /dots in the cloud are an illustration/);
    await noOverflow(page);
    await audit(page, 'Oort Cloud');
    // Zooming in brings the planets back.
    await page.locator('canvas').first().focus();
    for (let i = 0; i < 6; i++) await page.keyboard.press('+');
    await page.waitForTimeout(300);
    assert.ok(await reach() < 100000);
    return page;
  },
  async 'Venus switches between radar and clouds'() {
    const page = await open({ ...PHONE, reducedMotion: 'reduce' }, '?planet=venus');
    await page.locator('.marker:not([hidden])').first().waitFor();
    await button(page, 'Clouds').click();
    await page.waitForFunction(() => !document.querySelector('.marker:not([hidden])'));
    assert.equal(await page.textContent('#map-label'), 'Clouds');
    await noOverflow(page);
    return page;
  },
  async 'a failed texture download is explained and can be retried'() {
    let block = true;
    const page = await open(DESK, '?planet=jupiter', (p) => p.route('**/jupiter.webp', (r) => (block ? r.abort() : r.continue())));
    await page.locator('#notice', { hasText: 'The map of Jupiter did not load' }).waitFor();
    block = false;
    await button(page, 'Try again').click();
    await page.locator('.marker:not([hidden])').first().waitFor();
    return page;
  },
  async 'without WebGL a message and links to the planet pages appear'() {
    const page = await open(DESK, '', (p) => p.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; }));
    await page.getByText('This page needs WebGL').waitFor();
    await page.locator('#fallback').getByRole('link', { name: 'Mars' }).click();
    await page.getByRole('heading', { name: 'Mars', exact: true }).waitFor();
    page.problems = page.problems.filter((p) => !/WebGL/.test(p));
    return page;
  },
  async 'static pages are accessible and link to the 3D view'() {
    const page = await open(PHONE, 'planets/saturn/');
    await audit(page, 'planet page');
    await noOverflow(page);
    await page.getByRole('link', { name: 'Explore Saturn in 3D' }).click();
    await page.locator('#facts').getByRole('heading', { name: 'Saturn', exact: true }).waitFor();
    assert.equal(await mode(page), 'planet');
    await page.goto(`${BASE}credits/`);
    await audit(page, 'credits');
    return page;
  },
};

let failed = 0;
const queue = Object.entries(tests).filter(([name]) => name.includes(process.env.ONLY ?? '')).reverse();
await Promise.all([1, 2, 3].map(async () => {
  for (let t; (t = queue.pop());) {
    const [name, run] = t;
    const start = Date.now();
    try {
      const page = await run();
      assert.deepEqual(page.problems, []);
      console.log(`pass  ${name} (${((Date.now() - start) / 1000).toFixed(0)}s)`);
      await page.context().close();
    } catch (e) {
      failed++;
      console.log(`FAIL  ${name}\n      ${e.message.split('\n').slice(0, 14).join('\n      ')}`);
    }
  }
}));
await browser.close();
process.exit(failed ? 1 : 0);
