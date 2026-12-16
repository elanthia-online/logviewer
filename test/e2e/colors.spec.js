import { expect, test } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const fixtures = fileURLToPath(new URL('../fixtures/', import.meta.url));
const color = (locator) => locator.evaluate((el) => getComputedStyle(el).color);
const weight = (locator) => locator.evaluate((el) => getComputedStyle(el).fontWeight);

async function openFixture(page, name = 'gs-streams.xml') {
  await page.goto('/');
  await page.locator('#files-input').setInputFiles(join(fixtures, name));
  await expect(page.locator('#viewer .row').first()).toBeVisible();
}

async function openDialog(page) {
  await page.locator('#colors-btn').click();
  await expect(page.locator('#colors-dialog')).toBeVisible();
}

const elementRow = (page, key) => page.locator(`#cs-elements tr[data-key="${key}"]`);

test('the text view colors creatures, links, commands and speech as a front end does', async ({ page }) => {
  await openFixture(page);
  const viewer = page.locator('#viewer');
  const creature = viewer.locator('.b', { hasText: 'kobold' });
  const link = viewer.locator('.a', { hasText: 'fountain' });
  const speech = viewer.locator('.p-speech').first();
  const plain = viewer.locator('.row .tx', { hasText: 'You feel ready.' });
  const text = await color(plain);
  // Each has its own color, and a creature's bold wins over its link color.
  expect(new Set([await color(creature), await color(link), await color(speech), text]).size).toBe(4);
  expect(Number(await weight(creature))).toBeGreaterThanOrEqual(600);
  await expect(viewer.locator('.b.a', { hasText: 'kobold' })).toHaveCount(1);
  // A link in the room description shows as a link.
  const descLink = viewer.locator('.s-roomdesc.a', { hasText: 'fountain' });
  expect(await color(descLink)).toBe(await color(viewer.locator('[class="a"]').first()));
  expect(await color(descLink)).not.toBe(await color(viewer.locator('.s-roomdesc:not(.a)').first()));
});

test('change a color, turn links off, and pick the ProfanityFE scheme', async ({ page }) => {
  await openFixture(page);
  const viewer = page.locator('#viewer');
  await openDialog(page);
  await elementRow(page, 'monsterbold').locator('.cs-fg').fill('#ff0000');
  await expect.poll(() => color(viewer.locator('.b').first())).toBe('rgb(255, 0, 0)');
  await expect(page.locator('#cs-scheme')).toHaveValue('custom');
  // Off: links take the color of the text around them.
  await elementRow(page, 'links').locator('.cs-on').uncheck();
  const link = viewer.locator('.a', { hasText: 'fountain' });
  expect(await color(link)).toBe(await link.evaluate((el) => getComputedStyle(el.parentElement).color));
  await expect(elementRow(page, 'links').locator('.cs-fg')).toBeDisabled();

  await page.locator('#cs-scheme').selectOption('profanity');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(() => color(viewer.locator('.a', { hasText: 'fountain' }))).toBe('rgb(85, 85, 255)');
  expect(await color(viewer.locator('.b').first())).toBe('rgb(210, 188, 42)');
  expect(await weight(viewer.locator('.b').first())).toBe('400');
  await expect(elementRow(page, 'monsterbold').locator('.cs-fg')).toHaveValue('#d2bc2a');
  await page.locator('#cs-reset').click();
  await expect(page.locator('#cs-scheme')).toHaveValue('builtin');
});

test('highlights color their matches across formatting, whole lines, and survive a reload', async ({ page }) => {
  await openFixture(page);
  const viewer = page.locator('#viewer');
  await openDialog(page);
  await page.locator('#cs-add').click();
  const first = page.locator('.cs-hl').nth(0);
  await first.locator('.cs-pattern').fill('at a kobold');
  await first.locator('input[type=color]').first().fill('#ff00ff');
  // "at a " is plain text and "kobold" is inside the creature's bold span.
  await expect(viewer.locator('.hl-0')).toHaveCount(2);
  expect((await viewer.locator('.hl-0').allTextContents()).join('')).toBe('at a kobold');
  expect(await color(viewer.locator('.hl-0').last())).toBe('rgb(255, 0, 255)');

  await page.locator('#cs-add').click();
  const second = page.locator('.cs-hl').nth(1);
  await second.locator('.cs-pattern').fill('^You feel');
  await second.getByLabel('Regex').check();
  await second.getByLabel('Whole line').check();
  await second.getByLabel('Background', { exact: true }).check();
  await expect(viewer.locator('.row.hll-1')).toHaveCount(1);
  await expect(viewer.locator('.row.hll-1')).toContainText('You feel ready.');

  await page.locator('#cs-add').click();
  const third = page.locator('.cs-hl').nth(2);
  await third.getByLabel('Regex').check();
  await third.locator('.cs-pattern').fill('(unclosed');
  await expect(third.locator('.cs-pattern')).toHaveClass(/bad/);
  await page.locator('#cs-done').click();

  // Colors off: highlights show as plain text too.
  await page.locator('#opts-btn').click();
  await page.locator('#opt-colors').uncheck();
  expect(await color(viewer.locator('.hl-0').last())).not.toBe('rgb(255, 0, 255)');
  await page.locator('#opt-colors').check();

  await page.reload();
  await page.locator('#files-input').setInputFiles(join(fixtures, 'gs-streams.xml'));
  await expect(viewer.locator('.hl-0')).toHaveCount(2);
  await expect(viewer.locator('.row.hll-1')).toHaveCount(1);
});

test('highlights color a plain text log too', async ({ page }) => {
  await openFixture(page, 'gs.log');
  await openDialog(page);
  await page.locator('#cs-add').click();
  await page.locator('.cs-hl .cs-pattern').fill('corwyn');
  await page.locator('#cs-done').click();
  await expect(page.locator('#viewer .hl-0')).toHaveText('Corwyn');
});

test('find marks a match that crosses formatting', async ({ page }) => {
  await openFixture(page);
  await page.locator('#find').fill('at a kobold');
  await expect(page.locator('#find-count')).toHaveText('1 / 1');
  expect((await page.locator('#viewer mark').allTextContents()).join('')).toBe('at a kobold');
});

test('export, then import a file with bad values: only the good ones are kept', async ({ page }) => {
  await openFixture(page);
  await openDialog(page);
  await elementRow(page, 'speech').locator('.cs-fg').fill('#00ffaa');
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#cs-export').click()]);
  expect(download.suggestedFilename()).toBe('logviewer-colors.json');
  const exported = JSON.parse(readFileSync(await download.path(), 'utf8'));
  expect(exported.elements.speech).toEqual({ fg: '#00ffaa' });

  const dir = mkdtempSync(join(tmpdir(), 'logviewer-colors-'));
  const file = join(dir, 'shared.json');
  writeFileSync(file, JSON.stringify({
    elements: { speech: { fg: 'red} body{display:none' }, monsterbold: { fg: '#123456' } },
    highlights: [{ pattern: 'Brennet', fg: '#ff8800' }],
  }));
  await page.locator('#cs-import-file').setInputFiles(file);
  await expect(page.locator('#cs-msg')).toHaveText('Imported 1 highlights.');
  await expect(elementRow(page, 'monsterbold').locator('.cs-fg')).toHaveValue('#123456');
  await expect(page.locator('#viewer .hl-0').first()).toHaveText('Brennet');
  expect(await color(page.locator('#viewer .hl-0').first())).toBe('rgb(255, 136, 0)');
  await expect(page.locator('body')).toBeVisible();

  const bad = join(dir, 'bad.json');
  writeFileSync(bad, 'not json');
  await page.locator('#cs-import-file').setInputFiles(bad);
  await expect(page.locator('#cs-msg')).toContainText('Could not import bad.json');
});

test('the Saga scheme: its background, text, creature and room colors', async ({ page }) => {
  await openFixture(page);
  const viewer = page.locator('#viewer');
  await openDialog(page);
  await page.locator('#cs-scheme').selectOption('saga');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(() => viewer.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(35, 42, 55)');
  expect(await color(viewer)).toBe('rgb(216, 221, 230)');
  expect(await color(viewer.locator('.b').first())).toBe('rgb(255, 82, 82)');
  expect(await weight(viewer.locator('.b').first())).toBe('400');
  expect(await color(viewer.locator('.s-roomname'))).toBe('rgb(122, 182, 254)');
  expect(Number(await weight(viewer.locator('.s-roomname')))).toBeGreaterThanOrEqual(600);
  expect(await color(viewer.locator('.ts').nth(1))).toBe('rgb(181, 188, 199)');
  await expect(elementRow(page, 'text').locator('.cs-bg-on')).toBeChecked();
  await expect(elementRow(page, 'text').locator('.cs-bg')).toHaveValue('#232a37');
});
