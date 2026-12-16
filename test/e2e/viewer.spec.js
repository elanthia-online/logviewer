import { expect, test } from '@playwright/test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const fixtures = fileURLToPath(new URL('../fixtures/', import.meta.url));

// A logs folder shaped as log.lic writes it: two characters, a --both
// session, a gzipped log and a 50,000 line one.
function makeLogs() {
  const root = mkdtempSync(join(tmpdir(), 'logviewer-e2e-'));
  const logs = join(root, 'logs');
  const gs = join(logs, 'GSIV-Aldric', '2026', '11');
  const dr = join(logs, 'DR-Yrsa', '2026', '11');
  mkdirSync(gs, { recursive: true });
  mkdirSync(dr, { recursive: true });
  copyFileSync(join(fixtures, 'gs-streams.xml'), join(gs, '2026-11-12_21-14-02.xml'));
  copyFileSync(join(fixtures, 'gs.log'), join(gs, '2026-11-12_21-14-01.log'));
  writeFileSync(join(gs, '2026-11-10_09-00-00.xml.gz'), gzipSync(readFileSync(join(fixtures, 'gs-window.xml'))));
  copyFileSync(join(fixtures, 'dr.xml'), join(dr, '2026-11-21_08-05-49.xml'));
  const big = ['12:00:00.000'];
  for (let i = 0; i < 50_000; i++) {
    big.push(`12:${String(Math.floor(i / 1000) % 60).padStart(2, '0')}:00.000: You swing at a <pushBold/><a exist="${i}" noun="kobold">kobold</a><popBold/>! (swing ${i})`);
  }
  big.push('12:00:01.000: <pushStream id="speech"/><preset id=\'speech\'>Brennet says</preset>, "needle in a haystack"');
  big.push('<popStream/>');
  big.push('13:00:00.000');
  writeFileSync(join(gs, '2026-11-11_12-00-00.xml'), big.join('\n'));
  return logs;
}

let logs;
test.beforeAll(() => {
  logs = makeLogs();
});

// Opens the logs folder; the first character (DR-Yrsa, A to Z) starts
// expanded, so this expands GSIV-Aldric too.
async function openFolder(page) {
  await page.goto('/');
  await page.locator('#folder-input').setInputFiles(logs);
  await expect(page.locator('.tree .owner')).toHaveCount(2);
  await expect(page.locator('.tree .owner', { hasText: 'DR-Yrsa' })).toHaveAttribute('open', '');
  await page.locator('.tree .owner summary', { hasText: 'GSIV-Aldric' }).click();
}

test('the welcome page states logs stay local and the page cannot reach the network', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  await expect(page.locator('#welcome')).toContainText('Your logs stay on your computer');
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("connect-src 'none'");
  expect(errors).toEqual([]);
});

test('open a folder, read a session as text and as XML, and filter speech', async ({ page }) => {
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  await openFolder(page);
  // GSIV-Aldric is first: its newest month is open, with the --both pair as one session.
  const pair = page.locator('.sess', { hasText: 'xml' }).filter({ hasText: 'log' });
  await expect(pair).toHaveCount(1);
  await pair.click();
  await expect(page.locator('#doc-formats button')).toHaveText(['XML log', 'Text log']);
  const viewer = page.locator('#viewer');
  await expect(viewer).toContainText('>look');
  await expect(viewer).toContainText('[Town Square - 228] (u7199)');
  await expect(viewer.locator('.s-roomname')).toHaveText('[Town Square - 228] (u7199)');
  await expect(viewer).not.toContainText('grey cloak');
  await expect(viewer.locator('.row', { hasText: 'Fish & chips!' })).toHaveCount(1);

  await page.locator('#show-preset').selectOption('speech');
  await expect(viewer.locator('.row')).toHaveCount(2);
  await expect(viewer.locator('.row').first()).toContainText('Brennet says, "Welcome back."');

  await page.locator('#mode-raw').click();
  await expect(viewer.locator('.row .tx').first()).toContainText('<pushStream id="speech"/>');
  await expect(viewer.locator('.row .tx').nth(1)).toHaveText('<popStream/>');
  await expect(viewer.locator('.row .xt').first()).toBeVisible();

  // The inventory stream on its own, from the Streams panel.
  await page.locator('#mode-text').click();
  await page.locator('#show-custom').click();
  for (const cb of await page.locator('#channels input[type=checkbox]').all()) await cb.uncheck();
  await page.locator('#channels label', { hasText: 'inv' }).locator('input').check();
  await expect(page.locator('#show-preset')).toHaveValue('custom');
  await expect(viewer.locator('.row .tx')).toHaveText(['Your worn items are:', '  a grey cloak']);

  // The text log of the same session.
  await page.locator('#doc-formats button', { hasText: 'Text log' }).click();
  await expect(page.locator('#mode-raw')).toBeDisabled();
  await expect(viewer).toContainText('[custom/bigshot]>attack #555');

  // Nothing but the page's own files was requested.
  expect(requests.every((u) => u.startsWith('http://localhost:8099/'))).toBe(true);
});

test('a gzipped log opens, and a DragonRealms log has its streams', async ({ page }) => {
  await openFolder(page);
  const gz = page.locator('.tree .owner', { hasText: 'GSIV-Aldric' }).locator('.sess').last();
  await expect(gz.locator('.badge.xml')).toHaveAttribute('title', 'gzipped');
  await gz.click();
  await expect(page.locator('#viewer')).toContainText('You say, "Hello."');
  await page.locator('.tree .owner', { hasText: 'DR-Yrsa' }).locator('.sess').click();
  await page.locator('#show-custom').click();
  await expect(page.locator('#channels')).toContainText('percWindow');
  await expect(page.locator('#channels')).toContainText('talk');
});

test('a 50,000 line log scrolls, finds and jumps', async ({ page }) => {
  await openFolder(page);
  const t0 = Date.now();
  await page.locator('.sess', { hasText: 'MB' }).click();
  await expect(page.locator('#doc-title')).toContainText('50,004 lines');
  const loadMs = Date.now() - t0;
  // Only the rows near the screen are built.
  expect(await page.locator('#viewer .row').count()).toBeLessThan(2000);
  await page.locator('#find').fill('swing 49990');
  await expect(page.locator('#find-count')).toHaveText('1 / 1');
  await expect(page.locator('#viewer .row.cur')).toContainText('(swing 49990)');
  await expect(page.locator('#viewer .row.cur mark')).toHaveText('swing 49990');
  await page.locator('#find').fill('');
  await page.keyboard.press('Control+f');
  await expect(page.locator('#find')).toBeFocused();
  // Speech from the very end.
  await page.locator('#show-preset').selectOption('speech');
  await expect(page.locator('#viewer .row')).toHaveCount(1);
  await expect(page.locator('#viewer .row')).toContainText('needle in a haystack');
  test.info().annotations.push({ type: 'load', description: `${loadMs} ms` });
});

test('search all finds a line in another log and opens it there', async ({ page }) => {
  await openFolder(page);
  await page.locator('#tab-search').click();
  await page.locator('#s-pattern').fill('needle in a');
  await page.locator('#s-go').click();
  await expect(page.locator('#s-status')).toContainText('1 matches in 1 of');
  await page.locator('.hit').first().click();
  await expect(page.locator('#viewer .row.cur')).toContainText('needle in a haystack');
  await expect(page.locator('#find')).toHaveValue('needle in a');
});

test('search all counts speech once, though a --streams log holds it twice', async ({ page }) => {
  await openFolder(page);
  await page.locator('#tab-search').click();
  await page.locator('#s-pattern').fill('fish & chips');
  await page.locator('#s-go').click();
  await expect(page.locator('#s-status')).toContainText('1 matches in 1 of 4 logs');
  await expect(page.locator('.hit mark')).toHaveText('Fish & chips');
});

test('save the view as a text file', async ({ page }) => {
  await openFolder(page);
  await page.locator('.sess', { hasText: 'xml' }).filter({ hasText: 'log' }).click();
  await page.locator('#show-preset').selectOption('speech');
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#download').click()]);
  expect(download.suggestedFilename()).toBe('2026-11-12_21-14-02-speech.txt');
  const text = readFileSync(await download.path(), 'utf8');
  // The reget line has no stamp of its own.
  expect(text).toBe('Brennet says, "Welcome back."\n21:14:05.001: Speaking to you, Brennet exclaims, "Fish & chips!"\n');
});

test('dropping a file opens it', async ({ page }) => {
  await page.goto('/');
  const text = readFileSync(join(fixtures, 'gs-window.xml'), 'utf8');
  await page.evaluate((content) => {
    const dt = new DataTransfer();
    dt.items.add(new File([content], '2026-04-23_21-05-00.xml'));
    for (const type of ['dragenter', 'dragover', 'drop']) {
      document.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    }
  }, text);
  await expect(page.locator('#viewer')).toContainText('You say, "Hello."');
  await expect(page.locator('#drop-overlay')).toBeHidden();
});
