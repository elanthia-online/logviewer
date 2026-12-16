// Parses a log written by log.lic (scripts repo, scripts/log.lic) into
// per-line records the viewer filters and renders.
//
// Two formats:
// - text (".log", ".txt"): the game text as Lich hands it to scripts, one
//   line per line; typed commands as ">command".
// - XML (".xml"): the raw XML the game sends, with typed commands as
//   "<!-- CLIENT -->command<!-- ENDCLIENT -->". With ;log --xml the content
//   of the spellfront, inv, bounty, society, reserve, speech and talk
//   streams is left out (as Lich leaves it out of the main window); with
//   ;log --xml --streams every stream is kept.
//
// Either format may carry a timestamp on each line ("<stamp>: <line>", in
// the strftime format given to --timestamp). The file's first line is the
// time it was opened, in that same format, so the stamp's shape is learned
// from it. The last line is the time it was closed.
//
// The "text" rendering of an XML line follows lich-5's own rules
// (lib/common/markup.rb, Markup.strip_xml): drop the suppressed streams and
// the Spells stream, drop the status-bar data elements with their content,
// drop every other tag, decode the five XML entities, and drop a line left
// blank. So the text view of an XML log is what the .log of the same
// session holds.

/** Kinds of line. */
export const KIND = Object.freeze({ GAME: 0, TYPED: 1, SCRIPT_CMD: 2, SCRIPT_MSG: 3, LICH: 4, META: 5 });

/**
 * Fixed channel bits. A channel is what the viewer filters on: the game
 * window (main), each stream, each kind of non-game line, and three tags
 * that mark game-window lines of speech, whispers and thoughts.
 */
export const CH = Object.freeze({
  MAIN: 0, TYPED: 1, SCRIPT_CMD: 2, SCRIPT_MSG: 3, LICH: 4, META: 5,
  SPEECH: 6, WHISPER: 7, THOUGHT: 8,
});
const FIRST_STREAM_BIT = 9;
const OTHER_STREAMS_BIT = 31;

const KIND_BIT = [CH.MAIN, CH.TYPED, CH.SCRIPT_CMD, CH.SCRIPT_MSG, CH.LICH, CH.META];

/** Streams lich-5 keeps out of the main window (Markup::SUPPRESSED_STREAMS). */
export const SUPPRESSED_STREAMS = new Set(['spellfront', 'inv', 'bounty', 'society', 'reserve', 'speech', 'talk']);
/** The Spells stream element lich-5 also keeps out (Markup::SPELLS_STREAM). */
export const SPELLS_STREAM = 'Spells';

// lich-5 Markup::DATA_ELEMENTS and ANY_TAG, as written there.
const DATA_ELEMENTS = /<(compDef|inv|component|right|left|spell|prompt)[^>]*>[\s\S]*?<\/\1>/g;
const ANY_TAG = /<[^>]+>/g;
const TAG = /<[^>]*>/g;
const ID_ATTR = /\bid=(["'])(.*?)\1/;
const PRESET_TAG = /<preset id=["'](speech|whisper|thought)["']/;

const CLIENT_LINE = /^<!-- CLIENT -->([\s\S]*?)<!-- ENDCLIENT -->\s*$/;
const LOGGER_NOTE = /^<!-- (?:Above contents from reget|\S+: typed commands are not logged after this line; )/;
const SCRIPT_CMD = /^\[[^\]]+\]>/;
const SCRIPT_MSG = /^\[[^\]: ]+: /;
const LICH_MSG = /^--- Lich:/;

// Text logs have no stream markup, so their speech and thoughts are guessed
// from the words.
const SPEECH_GUESS = /^(?:\(?Speaking [^,]{1,60}, )?[A-Z][^,"]{0,60}? (?:says?|asks?|exclaims?|yells?|whispers?|shouts?|mutters?|declares?|states?|remarks?|growls?|hisses?|murmurs?|sings?|recites?|replies|reply)\b[^",]{0,40}, "/;
const THOUGHT_GUESS = /^(?:\[[^\]]{1,40}\] ?[A-Z][A-Za-z'-]+: "|Your mind hears |You hear the faint thoughts of )/;

// A stamp in one of the common formats, for logs whose first line does not
// give the shape (log.lic before 1.2.0 wrote a fixed header even with
// --timestamp). The same forms the ClickHouse game-log ingester accepts.
const COMMON_STAMP = /(?:\d{4}-\d{2}-\d{2}[ T])?\d{1,2}:\d{2}:\d{2}(?:\.\d{1,6})?(?: ?[+-]\d{2}:?\d{2}| [A-Z]{2,5}| [A-Z][A-Za-z.]*(?: [A-Z][A-Za-z.]*)* Time)?/;

const XML_HINT = /<(?:prompt|pushStream|popStream|pushBold|popBold|a exist|preset|style id|compDef|component|dialogData|nav|roundTime|indicator|!-- CLIENT)\b/;

/** Splits text into lines, CRLF or LF, without a trailing empty line. */
export function splitLines(text) {
  const lines = text.split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** Guesses "xml" or "text" from the lines themselves. */
export function sniffFormat(lines) {
  let hits = 0;
  const n = Math.min(lines.length, 600);
  for (let i = 0; i < n; i++) if (XML_HINT.test(lines[i])) hits++;
  return hits >= Math.max(3, n * 0.05) ? 'xml' : 'text';
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

/**
 * The regex source of a stamp shaped like +sample+: digit runs match any
 * digits, letter runs any letters, space runs any spaces, other characters
 * themselves. "07:50:50.014" gives \d+:\d+:\d+\.\d+.
 */
export function stampShape(sample) {
  let src = '';
  for (const m of sample.trim().matchAll(/(\d+)|([A-Za-z]+)|(\s+)|([\s\S])/g)) {
    if (m[1]) src += '\\d+';
    else if (m[2]) src += '[A-Za-z]+';
    else if (m[3]) src += '\\s+';
    else src += escapeRe(m[4]);
  }
  return src;
}

/**
 * Works out whether the lines carry a timestamp prefix and its shape.
 *
 * @returns {{prefix: RegExp, only: RegExp} | null} prefix matches
 *   "<stamp>: " at the start of a line (group 1 the stamp), only matches a
 *   line that is nothing but a stamp; null when the lines are unstamped
 */
export function detectStamp(lines) {
  if (lines.length < 2) return null;
  // A shape learned from the file's own first line is specific enough that a
  // few stamped lines settle it; the common forms need a quarter of them.
  const candidates = [];
  const header = lines[0].trim();
  if (header && header.length < 80 && /\d/.test(header) && !header.startsWith('<')) {
    candidates.push({ src: stampShape(header), share: 0.1 });
  }
  candidates.push({ src: COMMON_STAMP.source, share: 0.25 });
  // The reget block at the top of a log is unstamped in XML logs, so sample
  // after it, across the rest of the file.
  let first = 1;
  const scan = Math.min(lines.length, 3000);
  for (let i = 1; i < scan; i++) {
    if (lines[i].includes('<!-- Above contents from reget')) {
      first = i + 1;
      break;
    }
  }
  const last = lines.length - 1;
  const step = Math.max(1, Math.floor((last - first) / 400));
  for (const { src, share } of candidates) {
    const prefix = new RegExp(`^\\s*(${src}): `);
    let seen = 0;
    let hit = 0;
    for (let i = first; i < last; i += step) {
      if (lines[i] === '') continue;
      seen++;
      if (prefix.test(lines[i])) hit++;
    }
    if (hit > 0 && hit / seen >= share) {
      return { prefix, only: new RegExp(`^\\s*(?:${src})\\s*$`) };
    }
  }
  return null;
}

/** Decodes the five XML entities, as lich-5's XmlEntities.decode does. */
export function decodeEntities(s) {
  if (s.indexOf('&') === -1) return s;
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

/** The text lich-5 makes of one piece of XML (its strip, less the stream spans). */
export function xmlText(xml) {
  let s = xml;
  if (s.indexOf('<') !== -1) s = s.replace(DATA_ELEMENTS, '').replace(ANY_TAG, '');
  return decodeEntities(s);
}

const BLANK = /^\s*$/;

function idOf(tag) {
  const m = ID_ATTR.exec(tag);
  return m ? m[2] : '';
}

/**
 * Splits one XML line into the pieces that belong to one stream each,
 * starting in +state+ and moving it on. A pushStream opens a stream and the
 * next popStream (of any stream) closes it, as lich-5 reads them; a
 * <stream id="..."> element is a stream for its content.
 *
 * @param {string} body the line, without its stamp
 * @param {{stream: string|null, inline: string|null, bold: boolean, style: string}} state
 *   moved to the state at the end of the line
 * @returns {Array<{stream: string|null, xml: string}>} stream null is the
 *   game window
 */
export function splitStreams(body, state) {
  const segs = [];
  let cur = state.inline ?? state.stream;
  let buf = '';
  let last = 0;
  const flush = () => {
    if (buf) segs.push({ stream: cur, xml: buf });
    buf = '';
  };
  if (body.indexOf('<') === -1) {
    if (body) segs.push({ stream: cur, xml: body });
    return segs;
  }
  TAG.lastIndex = 0;
  let m;
  while ((m = TAG.exec(body))) {
    const tag = m[0];
    buf += body.slice(last, m.index);
    last = m.index + tag.length;
    if (tag.startsWith('<pushStream')) {
      flush();
      state.stream = idOf(tag);
      cur = state.inline ?? state.stream;
      buf = tag;
    } else if (tag.startsWith('<popStream')) {
      buf += tag;
      flush();
      state.stream = null;
      cur = state.inline;
    } else if (tag.startsWith('<stream ') || tag === '<stream>') {
      flush();
      state.inline = idOf(tag);
      cur = state.inline;
      buf = tag;
    } else if (tag === '</stream>') {
      buf += tag;
      flush();
      state.inline = null;
      cur = state.stream;
    } else {
      if (tag === '<pushBold/>' || tag === '<b>') state.bold = true;
      else if (tag === '<popBold/>' || tag === '</b>') state.bold = false;
      else if (tag.startsWith('<style ')) state.style = idOf(tag);
      buf += tag;
    }
  }
  buf += body.slice(last);
  flush();
  return segs;
}

function classifyText(text) {
  if (text.startsWith('>')) return KIND.TYPED;
  if (SCRIPT_CMD.test(text)) return KIND.SCRIPT_CMD;
  if (LICH_MSG.test(text)) return KIND.LICH;
  if (SCRIPT_MSG.test(text)) return KIND.SCRIPT_MSG;
  return KIND.GAME;
}

const CHANNEL_LABELS = [
  ['Game window', 'window'],
  ['Typed commands', 'kind'],
  ['Script commands', 'kind'],
  ['Script messages', 'kind'],
  ['Lich messages', 'kind'],
  ['Log notes', 'kind'],
  ['Speech', 'tag'],
  ['Whispers', 'tag'],
  ['Thoughts', 'tag'],
];

/** One parsed log. */
export class LogDoc {
  constructor(format, game) {
    this.format = format;
    this.game = game || '';
    this.body = [];
    this.stamp = [];
    this.stamped = false;
    this.channels = CHANNEL_LABELS.map(([label, group], bit) => ({ bit, key: `k${bit}`, label, group, stream: null }));
    this.streamBits = new Map();
    this.states = [];
    this.stateIndex = new Map();
    this.counts = new Uint32Array(32);
  }

  get length() {
    return this.body.length;
  }

  /** The channel bit of a stream (null: the game window). */
  streamBit(name) {
    if (name === null) return CH.MAIN;
    let bit = this.streamBits.get(name);
    if (bit !== undefined) return bit;
    const used = this.streamBits.size;
    bit = FIRST_STREAM_BIT + used < OTHER_STREAMS_BIT ? FIRST_STREAM_BIT + used : OTHER_STREAMS_BIT;
    this.streamBits.set(name, bit);
    if (bit !== OTHER_STREAMS_BIT || !this.channels.some((c) => c.bit === OTHER_STREAMS_BIT)) {
      const label = bit === OTHER_STREAMS_BIT ? 'Other streams' : name;
      this.channels.push({ bit, key: `s:${name}`, label, group: 'stream', stream: bit === OTHER_STREAMS_BIT ? null : name });
    }
    return bit;
  }

  hasStream(name) {
    return this.streamBits.has(name);
  }

  internState(st) {
    const key = `${st.stream ?? '\u0000'}|${st.inline ?? '\u0000'}|${st.bold ? 1 : 0}|${st.style}`;
    let idx = this.stateIndex.get(key);
    if (idx === undefined) {
      idx = this.states.length;
      this.states.push({ stream: st.stream, inline: st.inline, bold: st.bold, style: st.style });
      this.stateIndex.set(key, idx);
    }
    return idx;
  }

  /**
   * The pieces of line +i+, each with the channel mask it shows under:
   * {mask, xml, text}. A game-window piece with a speech, whisper or
   * thought preset carries that tag's bit too.
   */
  segments(i) {
    const kind = this.kind[i];
    const body = this.body[i];
    if (kind !== KIND.GAME || this.format !== 'xml') {
      return [{ mask: this.lineMask(i), xml: body, text: this.plainText(i) }];
    }
    const st = { ...this.states[this.start[i]] };
    return splitStreams(body, st).map((seg) => {
      let mask = 1 << this.streamBit(seg.stream);
      if (seg.stream === null) mask |= presetMask(seg.xml);
      return { mask: mask >>> 0, xml: seg.xml, text: xmlText(seg.xml), stream: seg.stream };
    });
  }

  lineMask(i) {
    return this.textMask[i] || (1 << KIND_BIT[this.kind[i]]) >>> 0;
  }

  /** The text of a line that is not split into streams. */
  plainText(i) {
    const kind = this.kind[i];
    const body = this.body[i];
    if (this.format !== 'xml' || kind === KIND.META) return body;
    if (kind === KIND.TYPED) {
      const m = CLIENT_LINE.exec(body);
      return m ? `>${m[1].replace(/^<c>/, '')}` : body;
    }
    return xmlText(body);
  }

  /** The text line +i+ shows under +mask+, or null when it shows nothing. */
  text(i, mask) {
    if ((this.textMask[i] & mask) === 0) return null;
    let out = '';
    for (const seg of this.segments(i)) if (seg.mask & mask) out += seg.text;
    return BLANK.test(out) ? null : out;
  }

  /** The raw XML of line +i+ under +mask+ (all of it when every piece shows). */
  raw(i, mask) {
    if ((this.rawMask[i] & mask) === 0) return null;
    if ((this.rawMask[i] & ~mask) === 0) return this.body[i];
    let out = '';
    for (const seg of this.segments(i)) if (seg.mask & mask) out += seg.xml;
    return out || null;
  }

  /**
   * The mask of the game window as lich-5 shows it: the window, every kind
   * of line, and every stream but the suppressed ones and Spells.
   */
  windowMask() {
    let mask = (1 << CH.MAIN) | (1 << CH.TYPED) | (1 << CH.SCRIPT_CMD) | (1 << CH.SCRIPT_MSG) | (1 << CH.LICH) | (1 << CH.META);
    for (const [name, bit] of this.streamBits) {
      if (!SUPPRESSED_STREAMS.has(name) && name !== SPELLS_STREAM) mask |= 1 << bit;
    }
    return mask >>> 0;
  }

  /** Every channel. */
  allMask() {
    return 0xffffffff >>> 0;
  }

  /**
   * Speech: the speech, talk, whispers and ooc streams when the log has
   * them (;log --xml --streams), else the game window's speech lines (and
   * whispers in GemStone: DragonRealms uses the whisper preset for its
   * experience window).
   */
  speechMask() {
    let mask = 0;
    for (const name of ['speech', 'talk', 'whispers', 'ooc']) {
      if (this.streamBits.has(name)) mask |= 1 << this.streamBits.get(name);
    }
    if (!this.streamBits.has('speech') && !this.streamBits.has('talk')) {
      mask |= 1 << CH.SPEECH;
      if (!this.game.startsWith('DR')) mask |= 1 << CH.WHISPER;
    }
    return mask >>> 0;
  }

  thoughtsMask() {
    let mask = 1 << CH.THOUGHT;
    if (this.streamBits.has('thoughts')) mask = 1 << this.streamBits.get('thoughts');
    return mask >>> 0;
  }

  commandsMask() {
    return ((1 << CH.TYPED) | (1 << CH.SCRIPT_CMD)) >>> 0;
  }
}

function presetMask(xml) {
  if (xml.indexOf('<preset') === -1) return 0;
  const m = PRESET_TAG.exec(xml);
  if (!m) return 0;
  return m[1] === 'speech' ? 1 << CH.SPEECH : m[1] === 'whisper' ? 1 << CH.WHISPER : 1 << CH.THOUGHT;
}

/**
 * Parses a log.
 *
 * @param {string} text the whole file
 * @param {{format?: 'xml'|'text', game?: string, keepText?: boolean}} [opts]
 *   format overrides the guess from the content; game is the folder's game
 *   code (GSIV, DR...); keepText keeps each line's text with every channel
 *   shown in doc.allText (null for a line that shows none), for searching
 * @returns {LogDoc}
 */
export function parseLog(text, opts = {}) {
  const lines = splitLines(text);
  const format = opts.format ?? sniffFormat(lines);
  const doc = new LogDoc(format, opts.game);
  const n = lines.length;
  doc.kind = new Uint8Array(n);
  doc.textMask = new Uint32Array(n);
  doc.rawMask = new Uint32Array(n);
  doc.start = format === 'xml' ? new Uint16Array(n) : null;
  doc.allText = opts.keepText ? new Array(n) : null;
  const stamp = detectStamp(lines);
  doc.stamped = stamp !== null;

  const state = { stream: null, inline: null, bold: false, style: '' };
  for (let i = 0; i < n; i++) {
    const line = lines[i];
    let body = line;
    let st = '';
    let kind = KIND.GAME;
    if (stamp) {
      const m = stamp.prefix.exec(line);
      if (m) {
        st = m[1];
        body = line.slice(m[0].length);
      } else if (stamp.only.test(line)) {
        kind = KIND.META;
      }
    } else if ((i === 0 || i === n - 1) && line.length < 80 && /^\d{4}-\d{2}-\d{2}[ T]/.test(line) && !line.includes('<')) {
      // An unstamped log's opening and closing time lines.
      kind = KIND.META;
    }
    doc.body.push(body);
    doc.stamp.push(st);

    if (kind === KIND.GAME) {
      if (format === 'xml') {
        if (body.startsWith('<!-- ')) {
          if (CLIENT_LINE.test(body)) kind = KIND.TYPED;
          else if (LOGGER_NOTE.test(body)) kind = KIND.META;
        }
        if (kind === KIND.GAME && body.indexOf('Stream') === -1 && body.indexOf('<stream') === -1) {
          const k = classifyText(xmlText(body));
          if (k !== KIND.GAME && k !== KIND.TYPED) kind = k;
        }
      } else if (LOGGER_NOTE.test(body)) {
        kind = KIND.META;
      } else {
        kind = classifyText(body);
      }
    }
    doc.kind[i] = kind;

    if (format === 'xml') doc.start[i] = doc.internState(state);

    if (kind === KIND.GAME && format === 'xml') {
      let textMask = 0;
      let rawMask = 0;
      let all = '';
      for (const seg of splitStreams(body, state)) {
        let bits = 1 << doc.streamBit(seg.stream);
        if (seg.stream === null) bits |= presetMask(seg.xml);
        rawMask |= bits;
        const t = xmlText(seg.xml);
        if (!BLANK.test(t)) textMask |= bits;
        all += t;
      }
      doc.textMask[i] = textMask;
      doc.rawMask[i] = rawMask;
      if (doc.allText) doc.allText[i] = textMask ? all : null;
    } else {
      let bits = 1 << KIND_BIT[kind];
      if (kind === KIND.GAME) {
        if (SPEECH_GUESS.test(body)) bits |= 1 << CH.SPEECH;
        else if (THOUGHT_GUESS.test(body)) bits |= 1 << CH.THOUGHT;
      }
      doc.rawMask[i] = bits;
      doc.textMask[i] = format === 'xml' && kind !== KIND.META && BLANK.test(doc.plainText(i)) ? 0 : bits;
      if (doc.allText) doc.allText[i] = doc.textMask[i] ? doc.plainText(i) : null;
    }
    let tm = doc.textMask[i] | doc.rawMask[i];
    while (tm) {
      const bit = 31 - Math.clz32(tm);
      doc.counts[bit]++;
      tm &= ~(1 << bit);
    }
  }
  return doc;
}
