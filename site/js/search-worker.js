// Searches log files off the page's thread; the page runs a few of these
// and hands each one file at a time. Messages in:
//   {type: 'init', pattern, regex, caseSensitive, mode: 'text'|'raw'}
//   {type: 'file', id, file, format, game, limit}
// Messages out, for each file:
//   {type: 'hits', id, hits: [{line, stamp, text}]}   (when it has any)
//   {type: 'error', id, message}                      (when it could not be read)
//   {type: 'file-done', id, count}
// The page stops a search by terminating the workers.

import { readLogText } from './files.js';
import { KIND, parseLog } from './parse.js';

let test = null;
let mode = 'text';

function matcher(pattern, regex, caseSensitive) {
  if (regex) {
    const re = new RegExp(pattern, caseSensitive ? '' : 'i');
    return (s) => re.test(s);
  }
  if (caseSensitive) return (s) => s.includes(pattern);
  const p = pattern.toLowerCase();
  return (s) => s.toLowerCase().includes(p);
}

async function searchFile({ id, file, format, game, limit }) {
  let count = 0;
  try {
    const { text } = await readLogText(file);
    const doc = parseLog(text, { format: format ?? undefined, game, keepText: mode !== 'raw' });
    const found = [];
    // GemStone sends speech twice, in the speech stream and in the game
    // window, a line or two apart; a --streams log has both. A match whose
    // text was matched within the last few lines is that copy.
    const recent = new Map();
    for (let i = 0; i < doc.length && count < limit; i++) {
      let s;
      if (mode === 'raw') s = doc.body[i];
      else if (doc.kind[i] === KIND.META) continue;
      else s = doc.allText[i];
      if (s === null || !test(s)) continue;
      if (mode !== 'raw') {
        const key = s.trim();
        const seen = recent.get(key);
        recent.set(key, i);
        if (seen !== undefined && i - seen <= 4) continue;
        if (recent.size > 64) recent.delete(recent.keys().next().value);
      }
      found.push({ line: i, stamp: doc.stamp[i], text: s.length > 400 ? `${s.slice(0, 400)}…` : s });
      count++;
    }
    if (found.length) self.postMessage({ type: 'hits', id, hits: found });
  } catch (err) {
    self.postMessage({ type: 'error', id, message: String(err?.message ?? err) });
  }
  self.postMessage({ type: 'file-done', id, count });
}

self.onmessage = ({ data }) => {
  if (data.type === 'init') {
    test = matcher(data.pattern, data.regex, data.caseSensitive);
    mode = data.mode;
  } else if (data.type === 'file') {
    searchFile(data);
  }
};
