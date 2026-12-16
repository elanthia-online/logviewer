// Turns parsed log lines into HTML for the viewer. Every piece of log text
// is escaped; the only markup emitted is this module's own spans, whose
// class names are fixed or reduced to [a-z0-9-], so a crafted log cannot
// inject HTML or script.

import { KIND, decodeEntities } from './parse.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ESC[c]);
}

function cls(id) {
  return id.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40);
}

const DATA_ELEMENTS = /<(compDef|inv|component|right|left|spell|prompt)[^>]*>[\s\S]*?<\/\1>/g;
const TAG = /<[^>]*>/g;
const ID_ATTR = /\bid=(["'])(.*?)\1/;

/**
 * Styled HTML for one piece of XML, as the game window would color it:
 * bold (creatures), presets (speech, whispers, thoughts...), styles (room
 * name, room description) and links. Data elements are left out, as in the
 * text. +fmt+ carries bold and style across pieces and lines and is moved
 * on.
 *
 * @param {string} xml
 * @param {{bold: boolean, style: string}} fmt
 * @param {boolean} emit false to only move +fmt+ on (a piece not shown)
 */
export function styledHtml(xml, fmt, emit = true) {
  let s = xml.indexOf('<') === -1 ? xml : xml.replace(DATA_ELEMENTS, '');
  if (s.indexOf('<') === -1) {
    if (!emit || !s) return '';
    return wrap(escapeHtml(decodeEntities(s)), classesFor(fmt, [], 0, 0));
  }
  let out = '';
  const presets = [];
  let links = 0;
  let cmds = 0;
  let last = 0;
  TAG.lastIndex = 0;
  let m;
  const text = (piece) => {
    if (emit && piece) out += wrap(escapeHtml(decodeEntities(piece)), classesFor(fmt, presets, links, cmds));
  };
  while ((m = TAG.exec(s))) {
    text(s.slice(last, m.index));
    last = m.index + m[0].length;
    const tag = m[0];
    if (tag === '<pushBold/>' || tag === '<b>') fmt.bold = true;
    else if (tag === '<popBold/>' || tag === '</b>') fmt.bold = false;
    else if (tag.startsWith('<preset ')) presets.push(ID_ATTR.exec(tag)?.[2] ?? '');
    else if (tag === '</preset>') presets.pop();
    else if (tag.startsWith('<style ')) fmt.style = ID_ATTR.exec(tag)?.[2] ?? '';
    else if (tag.startsWith('<a ') || tag === '<a>') links++;
    else if (tag === '</a>') links = Math.max(0, links - 1);
    else if (tag.startsWith('<d ') || tag === '<d>') cmds++;
    else if (tag === '</d>') cmds = Math.max(0, cmds - 1);
  }
  text(s.slice(last));
  return out;
}

function classesFor(fmt, presets, links, cmds) {
  let c = '';
  if (fmt.bold) c += ' b';
  if (fmt.style) c += ` s-${cls(fmt.style)}`;
  for (const p of presets) if (p) c += ` p-${cls(p)}`;
  if (links) c += ' a';
  if (cmds) c += ' d';
  return c.trim();
}

function wrap(html, classes) {
  return classes ? `<span class="${classes}">${html}</span>` : html;
}

/** Raw XML, escaped, with tags and comments marked for coloring. */
export function rawHtml(xml) {
  if (xml.indexOf('<') === -1) return escapeHtml(xml);
  let out = '';
  let last = 0;
  TAG.lastIndex = 0;
  let m;
  while ((m = TAG.exec(xml))) {
    out += escapeHtml(xml.slice(last, m.index));
    const tag = m[0];
    out += `<span class="${tag.startsWith('<!--') ? 'xc' : 'xt'}">${escapeHtml(tag)}</span>`;
    last = m.index + tag.length;
  }
  return out + escapeHtml(xml.slice(last));
}

const KIND_CLASS = ['', 'k-typed', 'k-scmd', 'k-smsg', 'k-lich', 'k-meta'];

/** CSS class of a stream's text. */
export function streamClass(name) {
  return `st-${cls(name)}`;
}

/**
 * The HTML of line +i+ of +doc+ under channel +mask+ in +mode+ ('text' or
 * 'raw'), or null when the line shows nothing.
 */
export function lineHtml(doc, i, mask, mode) {
  const kind = doc.kind[i];
  if (mode === 'raw') {
    if ((doc.rawMask[i] & mask) === 0) return null;
    if ((doc.rawMask[i] & ~mask) === 0 || kind !== KIND.GAME || doc.format !== 'xml') {
      return { html: rawHtml(doc.body[i]), cls: KIND_CLASS[kind] };
    }
    let html = '';
    for (const seg of doc.segments(i)) {
      if (seg.mask & mask) html += seg.stream ? `<span class="${streamClass(seg.stream)}">${rawHtml(seg.xml)}</span>` : rawHtml(seg.xml);
    }
    return html ? { html, cls: '' } : null;
  }
  if ((doc.textMask[i] & mask) === 0) return null;
  if (kind !== KIND.GAME || doc.format !== 'xml') {
    const text = doc.plainText(i);
    if (/^\s*$/.test(text) && kind !== KIND.META) return null;
    let c = KIND_CLASS[kind];
    if (kind === KIND.GAME) {
      const tags = doc.textMask[i];
      if (tags & (1 << 6)) c = 'p-speech';
      else if (tags & (1 << 8)) c = 'p-thought';
    }
    return { html: escapeHtml(text), cls: c };
  }
  const st = doc.states[doc.start[i]];
  const fmt = { bold: st.bold, style: st.style };
  let html = '';
  let any = false;
  for (const seg of doc.segments(i)) {
    const show = (seg.mask & mask) !== 0;
    const piece = styledHtml(seg.xml, fmt, show);
    if (show) {
      if (/\S/.test(seg.text)) any = true;
      html += seg.stream ? `<span class="${streamClass(seg.stream)}">${piece}</span>` : piece;
    }
  }
  return any ? { html, cls: '' } : null;
}
