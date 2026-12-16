import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseLog } from '../site/js/parse.js';
import { escapeHtml, lineHtml, rawHtml, styledHtml } from '../site/js/render.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

test('styledHtml colors bold, presets, room styles and links', () => {
  const fmt = { bold: false, style: '' };
  assert.equal(
    styledHtml('You swing at a <pushBold/><a exist="5" noun="kobold">kobold</a><popBold/>!', fmt),
    'You swing at a <span class="b a">kobold</span>!',
  );
  assert.equal(
    styledHtml("<preset id='speech'>Bob says</preset>, \"hi &amp; bye\"", fmt),
    '<span class="p-speech">Bob says</span>, &quot;hi &amp; bye&quot;',
  );
  assert.equal(styledHtml('<style id="roomName" />[Square]', fmt), '<span class="s-roomname">[Square]</span>');
  // The style carries to the next line until reset.
  assert.equal(fmt.style, 'roomName');
  assert.equal(styledHtml('<style id=""/>plain', fmt), 'plain');
});

test('styledHtml drops data elements and keeps class names safe', () => {
  const fmt = { bold: false, style: '' };
  assert.equal(styledHtml('<prompt time="1">&gt;</prompt>', fmt), '');
  assert.equal(styledHtml('<preset id=\'x" onmouseover="alert(1)\'>t</preset>', fmt), '<span class="p-x--onmouseover--alert-1-">t</span>');
});

test('escaping: log text can never become markup', () => {
  assert.equal(escapeHtml('<script>"x"&\'</script>'), '&lt;script&gt;&quot;x&quot;&amp;&#39;&lt;/script&gt;');
  // Encoded markup in game text stays text in every view.
  const fmt = { bold: false, style: '' };
  assert.equal(styledHtml('&lt;img src=x onerror=alert(1)&gt;', fmt), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(rawHtml('<img src=x onerror=alert(1)>'), '<span class="xt">&lt;img src=x onerror=alert(1)&gt;</span>');
  const doc = parseLog('10:00:00\n10:00:01: <img src=x onerror=alert(1)>\n10:00:02\n', { format: 'text' });
  assert.equal(lineHtml(doc, 1, doc.allMask(), 'text').html, '&lt;img src=x onerror=alert(1)&gt;');
});

test('lineHtml: typed commands, hidden lines, raw XML', () => {
  const doc = parseLog(fixture('gs-streams.xml'), { game: 'GSIV' });
  const at = (needle) => doc.body.findIndex((b) => b.includes(needle));
  assert.deepEqual(lineHtml(doc, at('CLIENT'), doc.windowMask(), 'text'), { html: '&gt;look', cls: 'k-typed' });
  // A prompt-only line shows nothing as text but is there as XML.
  const prompt = doc.body.findIndex((b) => b.startsWith('<prompt'));
  assert.equal(lineHtml(doc, prompt, doc.windowMask(), 'text'), null);
  assert.match(lineHtml(doc, prompt, doc.windowMask(), 'raw').html, /<span class="xt">&lt;prompt/);
  // A stream piece is marked with its stream.
  const thought = at('[Merchant]');
  assert.match(lineHtml(doc, thought, doc.allMask(), 'text').html, /^<span class="st-thoughts">\[Merchant\] <span class="a">Corwyn<\/span>: &quot;Selling a cloak.&quot;<\/span>$/);
});
