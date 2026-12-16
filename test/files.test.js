import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { decodeBytes, describePath, groupSessions, readLogText } from '../site/js/files.js';

test('describePath reads log.lic paths', () => {
  const d = describePath('logs/GSIV-Aldric/2026/11/2026-11-12_21-14-02.xml.gz');
  assert.equal(d.game, 'GSIV');
  assert.equal(d.character, 'Aldric');
  assert.equal(d.owner, 'GSIV-Aldric');
  assert.equal(d.format, 'xml');
  assert.equal(d.gz, true);
  assert.equal(d.start.getHours(), 21);
  assert.equal(d.part, 0);
  assert.equal(describePath('DR-Yrsa/2026/11/2026-11-21_08-05-49_02.log').part, 2);
  assert.equal(describePath('DRF-Yrsa/x.txt').format, 'text');
  assert.equal(describePath('GSF-Aldric\\2026\\12\\2026-12-01_03-17-00.log').owner, 'GSF-Aldric');
});

test('describePath skips what is not a log', () => {
  assert.equal(describePath('GSIV-Aldric/2026/._2026-11-12_21-14-02.xml'), null);
  assert.equal(describePath('logs/analytics.db'), null);
  assert.equal(describePath('logs/.hidden.log'), null);
  assert.equal(describePath('Archive-Logs/odd name.log').owner, 'Archive-Logs');
});

test('groupSessions pairs the two files of ;log --both, a second apart', () => {
  const entry = (path) => ({ file: null, info: describePath(path), size: 1 });
  const groups = groupSessions([
    entry('GSIV-Aldric/2026/11/2026-11-09_20-42-25.log.gz'),
    entry('GSIV-Aldric/2026/11/2026-11-09_20-42-26.xml.gz'),
    entry('GSIV-Aldric/2026/11/2026-11-09_20-43-43.log.gz'),
    entry('GSIV-Aldric/2026/11/2026-11-12_08-58-27.xml.gz'),
    entry('DR-Yrsa/2026/11/2026-11-21_08-05-49.xml'),
  ]);
  assert.deepEqual([...groups.keys()], ['DR-Yrsa', 'GSIV-Aldric']);
  const gs = groups.get('GSIV-Aldric');
  assert.equal(gs.length, 3);
  // Newest first.
  assert.ok(gs[0].xml && !gs[0].text);
  assert.ok(gs[1].text && !gs[1].xml);
  assert.ok(gs[2].xml && gs[2].text);
});

test('readLogText gunzips by content and reads plain files', async () => {
  const text = '10:00:00\n10:00:01: Hello\n10:00:02\n';
  const plain = await readLogText(new Blob([text]));
  assert.equal(plain.text, text);
  assert.equal(plain.truncated, false);
  const gz = await readLogText(new Blob([gzipSync(text)]));
  assert.equal(gz.text, text);
});

test('readLogText gives what it can of a cut-off gzip file', async () => {
  const text = 'x'.repeat(200_000) + Array.from({ length: 5000 }, (_, i) => `line ${i}`).join('\n');
  const gz = gzipSync(text);
  const cut = await readLogText(new Blob([gz.subarray(0, Math.floor(gz.length * 0.8))]));
  assert.equal(cut.truncated, true);
  assert.ok(cut.text.length > 0 && text.startsWith(cut.text));
});

test('decodeBytes falls back to Windows-1252', () => {
  assert.equal(decodeBytes(new Uint8Array([0x63, 0x61, 0x66, 0xe9])), 'café');
  assert.equal(decodeBytes(new TextEncoder().encode('café')), 'café');
});
