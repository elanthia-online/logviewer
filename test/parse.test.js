import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CH, KIND, detectStamp, parseLog, splitLines, splitStreams, stampShape, xmlText } from '../site/js/parse.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

// Every line shown under +mask+, as [line number, text].
function shown(doc, mask) {
  const out = [];
  for (let i = 0; i < doc.length; i++) {
    const t = doc.text(i, mask);
    if (t !== null) out.push([i + 1, t]);
  }
  return out;
}
const texts = (doc, mask) => shown(doc, mask).map(([, t]) => t);

test('stampShape turns a stamp into a pattern for its shape', () => {
  assert.equal(stampShape('07:50:50.014'), '\\d+:\\d+:\\d+\\.\\d+');
  assert.equal(stampShape('2026-11-21 08:05:49 NZDT'), '\\d+-\\d+-\\d+\\s+\\d+:\\d+:\\d+\\s+[A-Za-z]+');
});

test('detectStamp learns the stamp from the first line', () => {
  const s = detectStamp(splitLines(fixture('gs-streams.xml')));
  assert.ok(s);
  assert.equal(s.prefix.exec('21:14:03.500: <!-- CLIENT -->look')[1], '21:14:03.500');
  assert.ok(s.only.test('21:15:00.000'));
});

test('detectStamp finds no stamp in an unstamped log', () => {
  assert.equal(detectStamp(splitLines(fixture('gs-window.xml'))), null);
});

test('detectStamp ignores the unstamped reget block at the top of a short log', () => {
  const reget = Array.from({ length: 60 }, (_, i) => `<a exist="${i}" noun="x">x</a> reget line`);
  const live = Array.from({ length: 12 }, (_, i) => `10:00:${String(i).padStart(2, '0')}.000: live line`);
  const lines = ['10:00:00.000', ...reget, '<!-- Above contents from reget; full logging now active -->', ...live, '10:05:00.000'];
  assert.ok(detectStamp(lines));
});

test('a stamped XML log: stamps, kinds and streams', () => {
  const doc = parseLog(fixture('gs-streams.xml'), { game: 'GSIV' });
  assert.equal(doc.format, 'xml');
  assert.ok(doc.stamped);
  assert.equal(doc.kind[0], KIND.META);
  assert.equal(doc.kind[doc.length - 1], KIND.META);
  const kindOf = (needle) => doc.kind[doc.body.findIndex((b) => b.includes(needle))];
  assert.equal(kindOf('<!-- Above contents'), KIND.META);
  assert.equal(kindOf('<!-- CLIENT -->look'), KIND.TYPED);
  assert.equal(kindOf('[custom/bigshot]>attack'), KIND.SCRIPT_CMD);
  assert.equal(kindOf('[go2: travel'), KIND.SCRIPT_MSG);
  assert.equal(kindOf('--- Lich: go2'), KIND.LICH);
  assert.equal(kindOf('[log: XML Logging'), KIND.SCRIPT_MSG);
  assert.deepEqual([...doc.streamBits.keys()].sort(), ['Spells', 'death', 'inv', 'room', 'speech', 'thoughts']);
  assert.equal(doc.stamp[doc.body.findIndex((b) => b.includes('CLIENT'))], '21:14:03.500');
});

test('the game window text follows lich-5: suppressed streams, data elements and tags go', () => {
  const doc = parseLog(fixture('gs-streams.xml'), { game: 'GSIV' });
  const lines = texts(doc, doc.windowMask());
  // Speech shows once: the game-window copy, not the speech stream's.
  assert.equal(lines.filter((l) => l.includes('Fish & chips!')).length, 1);
  assert.ok(lines.includes('Speaking to you, Brennet exclaims, "Fish & chips!"'));
  assert.ok(lines.includes('>look'));
  assert.ok(lines.includes('[Town Square - 228] (u7199)'));
  assert.ok(lines.includes('A wide square paved in "old" stone.  You also see a fountain.'));
  // Thoughts are not suppressed, so they stay in the window.
  assert.ok(lines.includes('[Merchant] Corwyn: "Selling a cloak."'));
  // The inventory stream and the Spells element are left out; text around them stays.
  assert.ok(!lines.some((l) => l.includes('grey cloak') || l.includes('Your worn items')));
  assert.ok(lines.includes('You feel ready.'));
  assert.ok(lines.includes('You hum.'));
  assert.ok(!lines.some((l) => l.includes('Spirit Warding')));
  // Prompts, compass, room window data: nothing left, so no line.
  assert.ok(!lines.some((l) => l === '>' || l.includes('Obvious paths: north, south') && l.includes('<d>')));
  assert.ok(!lines.some((l) => /^\s*$/.test(l)));
});

test('speech in a --streams log comes from the speech stream, once each', () => {
  const doc = parseLog(fixture('gs-streams.xml'), { game: 'GSIV' });
  const lines = texts(doc, doc.speechMask());
  assert.deepEqual(lines, [
    'Brennet says, "Welcome back."',
    'Speaking to you, Brennet exclaims, "Fish & chips!"',
  ]);
});

test('speech in a plain --xml log comes from the game window speech preset', () => {
  const doc = parseLog(fixture('gs-window.xml'), { game: 'GSIV' });
  assert.equal(doc.stamped, false);
  assert.equal(doc.kind[0], KIND.META);
  assert.equal(doc.kind[doc.length - 1], KIND.META);
  assert.deepEqual(texts(doc, doc.speechMask()), ['You say, "Hello."']);
  assert.deepEqual(texts(doc, doc.commandsMask()), ['>say Hello']);
});

test('thoughts span two physical lines and keep their stream', () => {
  const doc = parseLog(fixture('gs-streams.xml'), { game: 'GSIV' });
  assert.deepEqual(texts(doc, doc.thoughtsMask()), ['[Merchant] Corwyn: "Selling a cloak."']);
});

test('one stream on its own: the inventory', () => {
  const doc = parseLog(fixture('gs-streams.xml'), { game: 'GSIV' });
  const inv = 1 << doc.streamBits.get('inv');
  assert.deepEqual(texts(doc, inv), ['Your worn items are:', '  a grey cloak']);
});

test('raw shows the whole line when every piece is selected, and only the selected pieces otherwise', () => {
  const doc = parseLog(fixture('gs-streams.xml'), { game: 'GSIV' });
  const i = doc.body.findIndex((b) => b.startsWith('<popStream/>You feel ready.'));
  assert.equal(doc.raw(i, doc.allMask()), '<popStream/>You feel ready.');
  assert.equal(doc.raw(i, 1 << CH.MAIN), 'You feel ready.');
  assert.equal(doc.raw(i, 1 << doc.streamBits.get('inv')), '<popStream/>');
});

test('a text log: kinds, stamps and guessed speech and thoughts', () => {
  const doc = parseLog(fixture('gs.log'), { game: 'GSIV' });
  assert.equal(doc.format, 'text');
  assert.ok(doc.stamped);
  const kinds = Object.fromEntries(doc.body.map((b, i) => [b, doc.kind[i]]));
  assert.equal(kinds['>look'], KIND.TYPED);
  assert.equal(kinds['[custom/bigshot]>attack #555'], KIND.SCRIPT_CMD);
  assert.equal(kinds['[go2: travel time: 0:00:01.000]'], KIND.SCRIPT_MSG);
  assert.equal(kinds['--- Lich: go2 has exited.'], KIND.LICH);
  assert.equal(kinds['<!-- Above contents from reget; full logging now active -->'], KIND.META);
  // A room title is not a thought.
  assert.equal(kinds['[Town Square - 228] (u7199)'], KIND.GAME);
  assert.deepEqual(texts(doc, doc.speechMask()), ['Speaking to you, Brennet exclaims, "Fish & chips!"']);
  assert.deepEqual(texts(doc, doc.thoughtsMask()), ['[Merchant] Corwyn: "Selling a cloak."']);
  // A text log's "<" is game text, never markup.
  const t = parseLog('10:00:00\n10:00:01: You see <nothing>.\n10:00:02\n', { format: 'text' });
  assert.equal(t.text(1, t.allMask()), 'You see <nothing>.');
});

test('DragonRealms: the talk stream is speech, the whisper preset is not', () => {
  const doc = parseLog(fixture('dr.xml'), { game: 'DR' });
  assert.ok(doc.stamped);
  assert.deepEqual(texts(doc, doc.speechMask()), ['Yrsa says, "Ready?"']);
  // percWindow is main-window text to lich-5; experience is too.
  const win = texts(doc, doc.windowMask());
  assert.ok(win.includes('Shadowling  (13 roisaen)'));
  assert.ok(!doc.counts[CH.WHISPER]);
});

test('splitStreams closes a span at any popStream and carries it across lines', () => {
  const st = { stream: null, inline: null, bold: false, style: '' };
  assert.deepEqual(splitStreams("<pushStream id='inv'/>a", st).map((s) => s.stream), ['inv']);
  assert.equal(st.stream, 'inv');
  assert.deepEqual(splitStreams('b<popStream id="room"/>c', st).map((s) => [s.stream, s.xml]), [['inv', 'b<popStream id="room"/>'], [null, 'c']]);
  assert.equal(st.stream, null);
});

test('xmlText decodes the five entities once', () => {
  assert.equal(xmlText('&lt;a&gt; &amp;lt; &quot;q&quot; &apos;s&apos;'), '<a> &lt; "q" \'s\'');
  assert.equal(xmlText('<prompt time="1">&gt;</prompt>'), '');
});

test('parses a 50,000 line log quickly', () => {
  const line = '12:00:00.000: <pushBold/><a exist="555" noun="kobold">kobold</a><popBold/> attacks you! <d cmd="look">look</d>';
  const text = ['12:00:00.000', ...Array.from({ length: 50_000 }, () => line), '13:00:00.000'].join('\n');
  const t0 = performance.now();
  const doc = parseLog(text);
  const ms = performance.now() - t0;
  assert.equal(doc.length, 50_002);
  assert.ok(ms < 3000, `took ${ms.toFixed(0)} ms`);
});
