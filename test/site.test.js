import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseLog } from '../site/js/parse.js';
import { SAMPLE_LOG, SAMPLE_PATH } from '../site/js/sample.js';
import { describePath } from '../site/js/files.js';

const site = (p) => new URL(`../site/${p}`, import.meta.url);

// A PNG's width and height, from its IHDR chunk.
function pngSize(path) {
  const b = readFileSync(path);
  assert.equal(b.toString('latin1', 1, 4), 'PNG');
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

test('the link preview image and icons have the sizes the page states', () => {
  const html = readFileSync(site('index.html'), 'utf8');
  const meta = (prop) => new RegExp(`<meta (?:property|name)="${prop}" content="([^"]*)"`).exec(html)?.[1];
  assert.equal(meta('og:image'), 'https://logviewer.elanthia.online/img/og.png');
  assert.deepEqual(pngSize(site('img/og.png')), [Number(meta('og:image:width')), Number(meta('og:image:height'))]);
  assert.deepEqual(pngSize(site('img/og.png')), [1200, 630]);
  assert.deepEqual(pngSize(site('favicon-32.png')), [32, 32]);
  assert.deepEqual(pngSize(site('apple-touch-icon.png')), [180, 180]);
  assert.equal(meta('og:url'), 'https://logviewer.elanthia.online/');
  assert.equal(meta('twitter:card'), 'summary_large_image');
  assert.match(html, /<link rel="canonical" href="https:\/\/logviewer\.elanthia\.online\/">/);
});

test('the sample log parses as a --streams XML log with every kind of line', () => {
  const info = describePath(SAMPLE_PATH);
  assert.equal(info.owner, 'GSIV-Aldric');
  assert.equal(info.format, 'xml');
  const doc = parseLog(SAMPLE_LOG, { format: info.format, game: info.game });
  assert.ok(doc.stamped);
  for (const stream of ['room', 'speech', 'thoughts', 'loot', 'death', 'logons']) assert.ok(doc.hasStream(stream), stream);
  const speech = [];
  for (let i = 0; i < doc.length; i++) {
    const t = doc.text(i, doc.speechMask());
    if (t) speech.push(t);
  }
  assert.deepEqual(speech, ['Brennet says, "Careful, that rat looks feverish."']);
  // No backtick or ${ to end the template literal early.
  assert.ok(!SAMPLE_LOG.includes('${'));
});
