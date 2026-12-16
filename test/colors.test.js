import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SCHEMES, compileHighlights, defaultSettings, matchRanges, sanitizeSettings, schemeOf, settingsCss, withScheme } from '../site/js/colors.js';

test('sanitizeSettings keeps known elements and #rrggbb colors only', () => {
  const s = sanitizeSettings({
    elements: {
      monsterbold: { fg: '#D2BC2A', bold: false },
      links: { on: false },
      speech: { fg: 'red; } body { display: none', bg: 'url(x)' },
      roomName: { bg: '' },
      notAThing: { fg: '#ffffff' },
    },
    highlights: [
      { pattern: 'kobold', fg: '#ff0000', regex: 'yes' },
      { pattern: 42 },
      { pattern: 'x'.repeat(900), bg: '#00ff00' },
    ],
  });
  assert.deepEqual(s.elements, { monsterbold: { fg: '#d2bc2a', bold: false }, links: { on: false }, roomName: { bg: '' } });
  assert.equal(s.highlights.length, 2);
  assert.deepEqual(s.highlights[0], { pattern: 'kobold', regex: false, caseSensitive: false, line: false, fg: '#ff0000', bg: '' });
  assert.equal(s.highlights[1].pattern.length, 500);
  assert.deepEqual(sanitizeSettings(null), defaultSettings());
  assert.deepEqual(sanitizeSettings('nope'), defaultSettings());
});

test('settingsCss writes only checked colors, scoped to the log and the dialog samples', () => {
  const css = settingsCss({
    elements: { monsterbold: { fg: '#d2bc2a', bold: false }, links: { on: false }, roomName: { fg: '', bg: '' } },
    highlights: [{ pattern: 'kobold', fg: '#ff0000', bg: '' }, { pattern: 'x', fg: '', bg: '#003300', line: true }],
  });
  assert.match(css, /\.viewer:not\(\.plain\) \.b, \.cs-preview \.b \{ color: #d2bc2a; font-weight: normal; \}/);
  assert.match(css, /\.viewer:not\(\.plain\) \.a, \.cs-preview \.a \{ color: inherit; background: none;/);
  assert.match(css, /\.s-roomname[^{]*\{ color: inherit; background: none; \}/);
  assert.match(css, /\.viewer:not\(\.plain\) \.hl-0, \.cs-preview \.hl-0 \{ color: #ff0000;\s+\}/);
  assert.match(css, /\.row\.hll-1 \.tx \{ background: #003300; \}/);
  // A crafted value never reaches the stylesheet, even past sanitizeSettings.
  const evil = settingsCss({ elements: { speech: { fg: 'red} body{display:none' } }, highlights: [{ pattern: 'a', fg: 'x}', bg: '' }] });
  assert.equal(evil, '');
});

test('compileHighlights escapes plain text, honors case, and reports bad regexes', () => {
  const { rules, errors } = compileHighlights([
    { pattern: 'a.b (c)', regex: false, caseSensitive: false, line: false, fg: '#ff0000', bg: '' },
    { pattern: '^You (swing|thrust)', regex: true, caseSensitive: true, line: true, fg: '', bg: '#003300' },
    { pattern: '(unclosed', regex: true, fg: '#ff0000', bg: '' },
    { pattern: '', fg: '#ff0000', bg: '' },
    { pattern: 'no color', fg: '', bg: '' },
  ]);
  assert.deepEqual(rules.map((r) => r.i), [0, 1]);
  assert.deepEqual(matchRanges('A.B (C) and axb (c)', rules[0].re), [[0, 7]]);
  assert.equal(rules[1].line, true);
  assert.ok(rules[1].re.test('You swing'));
  rules[1].re.lastIndex = 0;
  assert.ok(!rules[1].re.test('you swing'));
  assert.deepEqual([...errors.keys()], [2]);
});

test('matchRanges skips empty matches', () => {
  assert.deepEqual(matchRanges('kobold kobold', /kobold/g), [[0, 6], [7, 13]]);
  assert.deepEqual(matchRanges('abc', /x*/g), []);
});

test('schemes: applying one keeps highlights, and schemeOf tells which applies', () => {
  const s = { elements: {}, highlights: [{ pattern: 'kobold', regex: false, caseSensitive: false, line: false, fg: '#ff0000', bg: '' }] };
  assert.equal(schemeOf(s), 'builtin');
  const p = withScheme(s, 'profanity');
  assert.equal(p.highlights, s.highlights);
  assert.equal(schemeOf(p), 'profanity');
  assert.deepEqual(p.elements.monsterbold, SCHEMES.profanity.elements.monsterbold);
  p.elements.monsterbold.fg = '#ffffff';
  assert.equal(schemeOf(p), 'custom');
  // The scheme itself is not changed by edits to settings made from it.
  assert.equal(SCHEMES.profanity.elements.monsterbold.fg, '#d2bc2a');
});

test('the Saga scheme sets the log\'s own text and background, and settingsCss scopes them to the log', () => {
  const s = withScheme(defaultSettings(), 'saga');
  assert.equal(schemeOf(s), 'saga');
  const css = settingsCss(s);
  assert.match(css, /^\.viewer:not\(\.plain\) , \.cs-preview  \{ color: #d8dde6; background: #232a37; \}$/m);
  assert.match(css, /\.viewer:not\(\.plain\) \.ts, \.cs-preview \.ts \{ color: #b5bcc7; \}/);
  assert.match(css, /\.b, \.cs-preview \.b \{ color: #ff5252; font-weight: normal; \}/);
});
