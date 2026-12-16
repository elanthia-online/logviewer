import { expect, test } from '@playwright/test';

test('the page states its link preview, and its pictures are served', async ({ page, request }) => {
  await page.goto('/');
  const meta = (prop) => page.locator(`meta[property="${prop}"], meta[name="${prop}"]`).getAttribute('content');
  expect(await meta('og:title')).toContain('Lich Log Viewer');
  expect(await meta('og:description')).toContain('never uploaded');
  expect(await meta('theme-color')).toBe('#1f3550');
  for (const path of ['/img/og.png', '/favicon-32.png', '/apple-touch-icon.png', '/favicon.ico', '/favicon.svg', '/robots.txt', '/sitemap.xml']) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
  }
  expect((await request.get('/robots.txt').then((r) => r.text()))).toContain('Sitemap: https://logviewer.elanthia.online/sitemap.xml');
});

test('try the sample log', async ({ page }) => {
  await page.goto('/');
  await page.locator('#w-sample').click();
  await expect(page.locator('#notice')).toContainText('A made-up sample log');
  await expect(page.locator('#viewer')).toContainText('[Lantern Square, Fountain] (u7120)');
  await expect(page.locator('#viewer .b', { hasText: 'plague rat' }).first()).toBeVisible();
  await page.locator('#show-preset').selectOption('speech');
  await expect(page.locator('#viewer .row')).toHaveCount(1);
});

test('a missing page gets the 404 page, linking home', async ({ page }) => {
  const res = await page.goto('/no/such/page');
  expect(res.status()).toBe(404);
  await expect(page.locator('h2')).toHaveText('That page is not here');
  await page.locator('main a').click();
  await expect(page.locator('#welcome')).toBeVisible();
});

test('the saved theme applies before the app script runs', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('logviewer.prefs', JSON.stringify({ theme: 'light' })));
  await page.route('**/js/app.js', (route) => route.abort());
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('a stylesheet that failed to load is requested again, and the page gets its layout', async ({ page }) => {
  let blocked = 0;
  await page.route(/\/css\/app\.css$/, (route) => {
    blocked++;
    return route.abort();
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).display)).toBe('flex');
  // Firefox asks twice (a preload, then the link); every try without ?retry was refused.
  expect(blocked).toBeGreaterThanOrEqual(1);
  await expect(page.locator('#notice')).toBeHidden();
});

test('a stylesheet that stays blocked gets a notice saying so', async ({ page }) => {
  await page.route(/\/css\/app\.css/, (route) => route.abort('blockedbyclient'));
  await page.goto('/');
  await expect(page.locator('#notice')).toContainText('stylesheet (css/app.css) did not load');
  await expect(page.locator('#notice')).toBeVisible();
});
