// Colors and highlights for the text view, as a front end has them:
// - elements (presets, in FE terms): creatures, links, speech, whispers,
//   thoughts, room names... each with a text color, a background and bold,
//   or turned off (plain text);
// - highlights: a word or a regex, colored wherever it appears, in XML and
//   text logs alike.
// Saved in localStorage. Applied as one generated stylesheet, through the
// CSSOM (which the page's content security policy allows, where it blocks
// <style> text), and as spans the viewer wraps around highlight matches.
// Every value that reaches the stylesheet is checked: colors must be
// #rrggbb, and selectors and class names come from this module only.

/**
 * The elements a person can color. sel: the classes render.js and app.js
 * put on that kind of text. sample: how it looks, for the settings dialog
 * (static HTML; data-t marks the node whose computed style is read).
 *
 * The first two are the log itself (its text color and background) and
 * its times; a sample without data-t reads the sample box itself.
 *
 * The order is the order of precedence, last wins: one span can carry
 * several of these classes (a link in a room description is
 * "s-roomdesc a"), so room styles come first, then links, then creatures'
 * bold and the presets, as a front end layers them.
 */
export const ELEMENTS = [
  { key: 'text', label: 'Text and background', sel: [''], sample: 'You feel ready.' },
  { key: 'times', label: 'Times', sel: ['.ts'], sample: '<span class="ts" data-t>03:30:15</span> You feel ready.' },
  { key: 'roomName', label: 'Room name', sel: ['.s-roomname', '.p-roomname'], sample: '<span class="s-roomname" data-t>[Town Square]</span>' },
  { key: 'roomDesc', label: 'Room description', sel: ['.s-roomdesc', '.p-roomdesc'], sample: '<span class="s-roomdesc" data-t>A wide square paved in old stone.</span>' },
  { key: 'links', label: 'Object links', sel: ['.a'], sample: 'You also see a <span class="a" data-t>wooden fountain</span>.' },
  { key: 'commands', label: 'Command links', sel: ['.d'], sample: 'Obvious paths: <span class="d" data-t>north</span>, <span class="d">south</span>' },
  { key: 'monsterbold', label: 'Creatures (monsterbold)', sel: ['.b'], sample: 'You swing at <span class="b" data-t>a kobold</span>!' },
  { key: 'speech', label: 'Speech', sel: ['.p-speech', '.st-speech', '.st-talk', '.row.p-speech .tx'], sample: '<span class="p-speech" data-t>Bob says</span>, "Hello."' },
  { key: 'whisper', label: 'Whispers', sel: ['.p-whisper', '.st-whispers'], sample: '<span class="p-whisper" data-t>Bob whispers</span>, "Psst."' },
  { key: 'thought', label: 'Thoughts (ESP, LNet)', sel: ['.p-thought', '.st-thoughts', '.st-voln', '.row.p-thought .tx'], sample: '<span class="st-thoughts" data-t>[General] Bob: "Anyone selling?"</span>' },
  { key: 'familiar', label: 'Familiar', sel: ['.st-familiar'], sample: '<span class="st-familiar" data-t>Your familiar sees a rat.</span>' },
  { key: 'death', label: 'Deaths', sel: ['.st-death'], sample: '<span class="st-death" data-t> * Bob just bit the dust!</span>' },
  { key: 'logons', label: 'Arrivals and departures', sel: ['.st-logons', '.st-logoffs', '.st-disconnects'], sample: '<span class="st-logons" data-t> * Bob joins the adventure.</span>' },
  { key: 'loot', label: 'Search results', sel: ['.st-loot'], sample: '<span class="st-loot" data-t>You search the kobold.</span>' },
  { key: 'typed', label: 'Typed commands', sel: ['.k-typed .tx'], sample: '<span class="k-typed"><span class="tx" data-t>&gt;look</span></span>' },
  { key: 'scriptCmd', label: 'Script commands', sel: ['.k-scmd .tx'], sample: '<span class="k-scmd"><span class="tx" data-t>[bigshot]&gt;attack</span></span>' },
  { key: 'scriptMsg', label: 'Script messages', sel: ['.k-smsg .tx', '.p-debug'], sample: '<span class="k-smsg"><span class="tx" data-t>[go2: travel time: 0:00:05]</span></span>' },
  { key: 'lich', label: 'Lich messages', sel: ['.k-lich .tx'], sample: '<span class="k-lich"><span class="tx" data-t>--- Lich: go2 has exited.</span></span>' },
];
const ELEMENT_KEYS = new Set(ELEMENTS.map((e) => e.key));

/**
 * Ready-made colorings. An element's override: on (false: plain text), fg
 * and bg (#rrggbb; '' for none: plain text color, no background), bold.
 * A value left out keeps the page's own color for the theme in use.
 */
export const SCHEMES = {
  builtin: { label: 'Built-in', theme: null, elements: {} },
  // ProfanityFE's templates/original.xml presets (and its grey highlight for
  // script commands), made for a black background.
  profanity: {
    label: 'ProfanityFE',
    theme: 'dark',
    elements: {
      links: { fg: '#5555ff' },
      commands: { fg: '#5555ff' },
      monsterbold: { fg: '#d2bc2a', bold: false },
      speech: { fg: '#66ff66' },
      whisper: { fg: '#66ff66' },
      thought: { fg: '', bg: '#001a00' },
      roomName: { fg: '#ffffff', bg: '', bold: false },
      roomDesc: { fg: '' },
      familiar: { fg: '', bg: '#00001a' },
      scriptCmd: { fg: '#555555' },
    },
  },
  // Saga 0.11.6's defaults: its settings' panel background (panelBg),
  // story text (propColor) and Lich and timestamp colors, and the --hl-*
  // colors of its stylesheet's :root (not its optional ambient skins).
  // Saga's creatures are not bold; its room names are (weight 600).
  saga: {
    label: 'Saga',
    theme: 'dark',
    elements: {
      text: { fg: '#d8dde6', bg: '#232a37' },
      times: { fg: '#b5bcc7' },
      roomName: { fg: '#7ab6fe', bg: '', bold: true },
      roomDesc: { fg: '#b5c3d9' },
      links: { fg: '#7ab6fe' },
      commands: { fg: '#b5b5b5' },
      monsterbold: { fg: '#ff5252', bold: false },
      speech: { fg: '#00b529' },
      whisper: { fg: '#65f9e9' },
      thought: { fg: '#887df2' },
      lich: { fg: '#b5bcc7' },
    },
  },
};

const HEX = /^#[0-9a-f]{6}$/i;
const MAX_HIGHLIGHTS = 200;
const MAX_PATTERN = 500;

export function defaultSettings() {
  return { elements: {}, highlights: [] };
}

function color(v, allowNone) {
  if (typeof v !== 'string') return undefined;
  if (allowNone && v === '') return '';
  return HEX.test(v) ? v.toLowerCase() : undefined;
}

/**
 * Checks settings from storage or an imported file and keeps only what is
 * valid: known elements, #rrggbb colors, highlights with a string pattern.
 */
export function sanitizeSettings(raw) {
  const out = defaultSettings();
  if (!raw || typeof raw !== 'object') return out;
  if (raw.elements && typeof raw.elements === 'object') {
    for (const [key, o] of Object.entries(raw.elements)) {
      if (!ELEMENT_KEYS.has(key) || !o || typeof o !== 'object') continue;
      const e = {};
      if (o.on === false) e.on = false;
      const fg = color(o.fg, true);
      if (fg !== undefined) e.fg = fg;
      const bg = color(o.bg, true);
      if (bg !== undefined) e.bg = bg;
      if (typeof o.bold === 'boolean') e.bold = o.bold;
      if (Object.keys(e).length) out.elements[key] = e;
    }
  }
  if (Array.isArray(raw.highlights)) {
    for (const h of raw.highlights.slice(0, MAX_HIGHLIGHTS)) {
      if (!h || typeof h.pattern !== 'string') continue;
      out.highlights.push({
        pattern: h.pattern.slice(0, MAX_PATTERN),
        regex: h.regex === true,
        caseSensitive: h.caseSensitive === true,
        line: h.line === true,
        fg: color(h.fg, true) ?? '',
        bg: color(h.bg, true) ?? '',
      });
    }
  }
  return out;
}

export function loadSettings(storage) {
  try {
    return sanitizeSettings(JSON.parse(storage.getItem('logviewer.colors')));
  } catch {
    return defaultSettings();
  }
}

export function saveSettings(storage, settings) {
  try {
    storage.setItem('logviewer.colors', JSON.stringify(settings));
  } catch {
    // Storage may be refused (private windows); the colors still apply now.
  }
}

/** Settings with a scheme's elements (highlights kept). */
export function withScheme(settings, name) {
  const scheme = SCHEMES[name] ?? SCHEMES.builtin;
  return { elements: structuredClone(scheme.elements), highlights: settings.highlights };
}

/** The scheme the elements match, or 'custom'. */
export function schemeOf(settings) {
  const key = (els) => JSON.stringify(Object.keys(els).sort().map((k) => [k, Object.entries(els[k]).sort()]));
  const mine = key(settings.elements);
  for (const [name, s] of Object.entries(SCHEMES)) if (key(s.elements) === mine) return name;
  return 'custom';
}

// Where overrides apply: the log (unless Colors is off) and the dialog's
// samples.
const SCOPES = ['.viewer:not(.plain) ', '.cs-preview '];

function scoped(selectors) {
  return SCOPES.flatMap((scope) => selectors.map((s) => scope + s)).join(', ');
}

/** The stylesheet for +settings+. */
export function settingsCss(settings) {
  let css = '';
  for (const el of ELEMENTS) {
    const o = settings.elements[el.key];
    if (!o) continue;
    const decl = [];
    if (o.on === false) {
      decl.push('color: inherit', 'background: none', 'font-weight: inherit', 'font-style: inherit', 'text-decoration: none');
    } else {
      if (o.fg === '') decl.push('color: inherit');
      else if (HEX.test(o.fg ?? '')) decl.push(`color: ${o.fg}`);
      if (o.bg === '') decl.push('background: none');
      else if (HEX.test(o.bg ?? '')) decl.push(`background: ${o.bg}`);
      if (o.bold === true) decl.push('font-weight: 700');
      else if (o.bold === false) decl.push('font-weight: normal');
    }
    if (decl.length) css += `${scoped(el.sel)} { ${decl.join('; ')}; }\n`;
  }
  settings.highlights.forEach((h, i) => {
    const fg = HEX.test(h.fg) ? h.fg : null;
    const bg = HEX.test(h.bg) ? h.bg : null;
    if (fg || bg) css += `${scoped([`.hl-${i}`])} { ${fg ? `color: ${fg};` : ''} ${bg ? `background: ${bg};` : ''} }\n`;
    if (fg) css += `${scoped([`.row.hll-${i} .tx`, `.row.hll-${i} .tx *`])} { color: ${fg}; }\n`;
    if (bg) css += `${scoped([`.row.hll-${i} .tx`])} { background: ${bg}; }\n`;
  });
  return css;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

/**
 * Compiled highlights: {i, re (global), line}. A highlight with no pattern,
 * no color or a bad regex is left out; errors lists the bad regexes by index.
 */
export function compileHighlights(list) {
  const rules = [];
  const errors = new Map();
  list.forEach((h, i) => {
    if (!h.pattern || (!HEX.test(h.fg) && !HEX.test(h.bg))) return;
    try {
      const re = new RegExp(h.regex ? h.pattern : escapeRe(h.pattern), h.caseSensitive ? 'g' : 'gi');
      rules.push({ i, re, line: h.line });
    } catch (err) {
      errors.set(i, err.message);
    }
  });
  return { rules, errors };
}

/** The [start, end) ranges where +re+ (global) matches +text+, empty ones skipped. */
export function matchRanges(text, re) {
  const out = [];
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(text))) {
    if (!m[0].length) {
      re.lastIndex++;
      continue;
    }
    out.push([m.index, m.index + m[0].length]);
  }
  return out;
}
