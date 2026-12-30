// Build first. Open the same file a developer can use without a web server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';

const example = new URL('./dist/index.html', import.meta.url).href;

async function expectFeed(page, names) {
  const rows = page.locator('#feed article:visible');
  await rows.nth(names.length - 1).waitFor();
  await rows.nth(names.length).waitFor({ state: 'hidden' });
  const contents = await rows.allInnerTexts();
  assert.equal(contents.length, names.length);
  for (const name of names) {
    assert(contents.some(text => text.includes(name)), `Expected ${name} in ${contents.join(', ')}`);
  }
  await checkWidth(page);
}

async function checkWidth(page) {
  const widths = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  assert(widths.viewport <= page.viewportSize().width, 'Browser is scaling a larger layout down to the viewport');
  assert(widths.content <= widths.viewport, `Content exceeds viewport: ${JSON.stringify(widths)}`);
}

for (const [width, height, mobile] of [[360, 800, true], [1440, 900, false]]) {
  test(`offline trust feed at ${width}×${height}`, async t => {
    const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless: true });
    t.after(() => browser.close());
    const page = await browser.newPage({
      viewport: { width, height }, isMobile: mobile, hasTouch: mobile, offline: true,
    });
    page.setDefaultTimeout(5_000);
    const failures = [];
    page.on('pageerror', error => failures.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error') failures.push(message.text());
    });
    page.on('requestfailed', request => failures.push(request.url()));
    await page.route(/^https?:/, route => {
      failures.push(route.request().url());
      return route.abort();
    });
    await page.routeWebSocket(/.*/, socket => {
      failures.push(socket.url());
      return socket.close();
    });

    await page.goto(example);
    assert.equal(await page.title(), 'Follow distance playground | Nostr WoT SDK');
    await page.getByRole('heading', { level: 1, name: 'How far does a follow go?', exact: true }).waitFor();

    const one = page.getByRole('radio', { name: '1 hop', exact: true });
    const two = page.getByRole('radio', { name: '2 hops', exact: true });
    const outage = page.getByRole('checkbox', { name: 'Simulate an outage', exact: true });
    assert(await two.isChecked());
    assert(!(await outage.isChecked()));
    await expectFeed(page, ['Bob', 'Carol']);

    const inspect = page.getByText('Inspect the SDK response', { exact: true });
    const payload = page.locator('details pre');
    const response = async () => JSON.parse(await payload.innerText());
    assert(!(await payload.isVisible()));
    await inspect.click();
    assert.deepEqual((await response()).map(row => row.hops), [1, 2]);
    await checkWidth(page);

    await one.check();
    await expectFeed(page, ['Bob']);
    assert.deepEqual((await response()).map(row => row.status), ['found', 'unreached']);
    await outage.check();
    await page.getByText('Unavailable', { exact: true }).first().waitFor();
    await expectFeed(page, ['Bob', 'Carol']);

    assert.deepEqual((await response()).map(row => row.status), ['unavailable', 'unavailable']);
    await inspect.click();
    assert(!(await payload.isVisible()));

    await outage.uncheck();
    await expectFeed(page, ['Bob']);
    await two.check();
    await expectFeed(page, ['Bob', 'Carol']);
    assert.deepEqual(failures, []);
  });
}
