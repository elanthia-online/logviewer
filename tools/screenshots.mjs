#!/usr/bin/env node
// Makes the site's pictures from the site itself:
// - site/img/og.png: the preview chat apps and social sites show for a link
//   (og:image in site/index.html): the viewer at 1200x630, dark, with the
//   made-up sample log open;
// - site/favicon-32.png, site/apple-touch-icon.png and site/favicon.ico,
//   rendered from site/favicon.svg.
//
//   npm run screenshots
//
// Needs Playwright's Chromium (npx playwright install chromium), or set
// CHROMIUM_PATH to a Chromium already on the machine. favicon.ico needs
// ImageMagick (magick).

import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const site = fileURLToPath(new URL('../site/', import.meta.url));
const PORT = 8777;
mkdirSync(join(site, 'img'), { recursive: true });

const server = spawn(process.execPath, [fileURLToPath(new URL('./serve.mjs', import.meta.url))], {
  env: { ...process.env, PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise((resolve, reject) => {
  server.stdout.once('data', resolve);
  server.once('exit', (code) => reject(new Error(`the dev server exited (${code}) before it started`)));
});

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const problems = [];
try {
  // The link preview.
  const context = await browser.newContext({ viewport: { width: 1200, height: 630 }, colorScheme: 'dark', deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await page.goto(`http://localhost:${PORT}/`);
  await page.locator('#w-sample').click();
  await page.locator('#viewer .row').first().waitFor();
  await page.locator('#notice').evaluate((el) => { el.hidden = true; });
  await page.screenshot({ path: join(site, 'img', 'og.png') });
  console.log('site/img/og.png');
  await context.close();

  // The icons, from favicon.svg. The Apple icon gets a square background:
  // iOS rounds the corners itself and shows transparency as black.
  const svg = readFileSync(join(site, 'favicon.svg'), 'utf8');
  const icon = async (size, file, background = null) => {
    const ctx = await browser.newContext({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    await p.setContent(`<html><body style="margin:0;background:${background ?? 'transparent'}">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
    await p.screenshot({ path: file, omitBackground: background === null });
    await ctx.close();
  };
  await icon(32, join(site, 'favicon-32.png'));
  await icon(180, join(site, 'apple-touch-icon.png'), '#1f3550');
  console.log('site/favicon-32.png, site/apple-touch-icon.png');
  const tmp = mkdtempSync(join(tmpdir(), 'logviewer-icons-'));
  try {
    const sizes = [16, 32, 48];
    for (const n of sizes) await icon(n, join(tmp, `${n}.png`));
    execFileSync('magick', [...sizes.map((n) => join(tmp, `${n}.png`)), join(site, 'favicon.ico')]);
    console.log('site/favicon.ico');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
} finally {
  await browser.close();
  server.kill();
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
