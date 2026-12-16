#!/usr/bin/env node
// Checks the text view against log.lic itself: give it the .xml and the
// .log of one session logged with ;log --both, and it prints a unified diff
// of the .log's lines against the text the viewer makes of the .xml (game
// window channels, stamps removed from both).
//
//   node tools/compare-both.mjs <session.xml[.gz]> <session.log[.gz]>
//
// The two files start a moment apart, so a few lines at either end can
// differ; everything between should match.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { KIND, parseLog } from '../site/js/parse.js';

function read(path) {
  let bytes = readFileSync(path);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes);
  return bytes.toString('utf8');
}

const [xmlPath, logPath] = process.argv.slice(2);
if (!xmlPath || !logPath) {
  console.error('usage: compare-both.mjs <session.xml[.gz]> <session.log[.gz]>');
  process.exit(2);
}

const xml = parseLog(read(xmlPath), { format: 'xml' });
const log = parseLog(read(logPath), { format: 'text' });
const mask = xml.windowMask();
const fromXml = [];
for (let i = 0; i < xml.length; i++) {
  if (xml.kind[i] === KIND.META) continue;
  const text = xml.text(i, mask);
  if (text !== null) fromXml.push(text);
}
const fromLog = [];
for (let i = 0; i < log.length; i++) if (log.kind[i] !== KIND.META) fromLog.push(log.body[i]);

const dir = mkdtempSync(join(tmpdir(), 'compare-both-'));
writeFileSync(join(dir, 'log.txt'), `${fromLog.join('\n')}\n`);
writeFileSync(join(dir, 'xml.txt'), `${fromXml.join('\n')}\n`);
let diff = '';
try {
  execFileSync('diff', ['-u', 'log.txt', 'xml.txt'], { cwd: dir, encoding: 'utf8' });
} catch (e) {
  diff = e.stdout;
}
const changed = diff.split('\n').filter((l) => /^[-+](?![-+])/.test(l)).length;
console.log(`.log lines: ${fromLog.length}  text from .xml: ${fromXml.length}  differing lines: ${changed}`);
if (diff) console.log(diff);
