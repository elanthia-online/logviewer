// The page: opening logs, the file list, the viewer, find, and search
// across files.

import { describePath, entriesFromDrop, entriesFromFileList, entriesFromHandle, formatBytes, groupSessions, readLogText } from './files.js';
import { CH, KIND, SPELLS_STREAM, SUPPRESSED_STREAMS, parseLog } from './parse.js';
import { ELEMENTS, SCHEMES, compileHighlights, loadSettings, matchRanges, sanitizeSettings, saveSettings, schemeOf, settingsCss, withScheme } from './colors.js';
import { unwrap, wrapRanges } from './marks.js';
import { escapeHtml, lineHtml } from './render.js';
import { VirtualList } from './virtual-list.js';

const $ = (id) => document.getElementById(id);

// The stylesheet can fail to load or be blocked (a browser extension, a
// shield, a dropped connection), and then the page shows as plain text with
// no sign of why. Once the page has loaded, check that it applied (it sets
// --lv-css on :root); if not, request it once more under a fresh URL, which
// gets past a failed or bad cached load; and if that fails too, say so.
function stylesheetApplied() {
  return getComputedStyle(document.documentElement).getPropertyValue('--lv-css').trim() === '1';
}
function checkStylesheet() {
  if (stylesheetApplied()) return;
  const retry = document.createElement('link');
  retry.rel = 'stylesheet';
  retry.href = `css/app.css?retry=${Date.now()}`;
  const failed = () => setNotice('The page\'s stylesheet (css/app.css) did not load, so the page shows without its layout. A browser extension or shield may be blocking it: in Brave, turn Shields down for this site and reload.', true);
  retry.addEventListener('load', () => stylesheetApplied() || failed());
  retry.addEventListener('error', failed);
  document.head.appendChild(retry);
}
if (document.readyState === 'complete') checkStylesheet();
else window.addEventListener('load', checkStylesheet, { once: true });

// A word on what a stream holds, where its name does not say.
const STREAM_NOTES = {
  speech: 'talking', talk: 'talking', ooc: 'out of character', thoughts: 'ESP, LNet',
  inv: 'inventory', room: 'room window', loot: 'search results', spellfront: 'active spells',
  reserve: 'combat reserve', percWindow: 'active spells', moonWindow: 'moons',
  atmospherics: 'atmosphere', familiar: 'familiar view', death: 'deaths', logons: 'arrivals',
  Spells: 'spell list',
};

const PREF_KEY = 'logviewer.prefs';
const prefs = Object.assign(
  { colors: true, wrap: true, stamps: true, lines: false, theme: '', mode: 'text' },
  safeJson(localStorage.getItem(PREF_KEY)),
);
function safeJson(s) {
  try {
    return JSON.parse(s) ?? {};
  } catch {
    return {};
  }
}
function savePrefs() {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
  } catch {
    // Private windows may refuse storage; the page works without it.
  }
}

const state = {
  entries: [],
  sessions: new Map(),
  session: null,
  entry: null,
  doc: null,
  mode: prefs.mode === 'raw' ? 'raw' : 'text',
  preset: 'window',
  mask: 0,
  rows: new Int32Array(0),
  find: { test: null, highlight: null, matches: [], matchSet: new Set(), cur: -1 },
  dirHandle: null,
  openDetails: new Set(),
  loadToken: 0,
};

const viewer = $('viewer');
// Colors and highlights (colors.js): one generated stylesheet, adopted
// through the CSSOM, and the compiled highlights the list applies to each
// block it builds.
const colors = { settings: loadSettings(localStorage), compiled: { rules: [], errors: new Map() }, sheet: null };
try {
  colors.sheet = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, colors.sheet];
} catch {
  colors.sheet = null;
}

const list = new VirtualList(viewer, {
  renderRow,
  onBlockRendered: (el) => {
    applyHighlights(el);
    highlightBlock(el);
  },
});

// ---- Opening -------------------------------------------------------------

$('open-folder').addEventListener('click', () => $('folder-input').click());
$('w-open-folder').addEventListener('click', () => $('folder-input').click());
$('open-files').addEventListener('click', () => $('files-input').click());
$('w-open-files').addEventListener('click', () => $('files-input').click());
$('folder-input').addEventListener('change', (e) => {
  setEntries(entriesFromFileList(e.target.files), null);
  e.target.value = '';
});
$('w-sample').addEventListener('click', () => openSample());

// The made-up sample log, a module so no request leaves the page.
async function openSample() {
  const { SAMPLE_PATH, SAMPLE_LOG } = await import('./sample.js');
  const file = new File([SAMPLE_LOG], SAMPLE_PATH.split('/').pop(), { type: 'text/xml' });
  setEntries([{ file, info: describePath(SAMPLE_PATH), size: file.size, sample: true }], null);
}

$('files-input').addEventListener('change', (e) => {
  setEntries(entriesFromFileList(e.target.files), null);
  e.target.value = '';
});

if ('showDirectoryPicker' in window) {
  $('open-live').hidden = false;
  $('open-live').addEventListener('click', async () => {
    try {
      const handle = await window.showDirectoryPicker({ id: 'lich-logs', mode: 'read' });
      setNotice('Reading the folder…');
      setEntries(await entriesFromHandle(handle), handle);
    } catch (err) {
      if (err?.name !== 'AbortError') setNotice(`Could not read the folder: ${err.message}`, true);
    }
  });
}
$('reload').addEventListener('click', () => reloadLive(false));
$('follow').addEventListener('change', (e) => setFollow(e.target.checked));

let dragDepth = 0;
document.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  dragDepth++;
  $('drop-overlay').hidden = false;
});
document.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) $('drop-overlay').hidden = true;
});
document.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
});
document.addEventListener('drop', async (e) => {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
  dragDepth = 0;
  $('drop-overlay').hidden = true;
  const roots = [...e.dataTransfer.items].map((it) => it.webkitGetAsEntry?.()).filter(Boolean);
  const files = [...e.dataTransfer.files];
  setNotice('Reading what you dropped…');
  // Walk dropped folders when the browser offers entries; when it does not,
  // or walking them fails, the dropped files themselves still open.
  let entries = [];
  if (roots.length) {
    try {
      entries = await entriesFromDrop(roots);
    } catch {
      entries = [];
    }
  }
  if (!entries.length) entries = entriesFromFileList(files);
  setEntries(entries, null);
});

function setEntries(entries, dirHandle) {
  state.entries = entries;
  state.dirHandle = dirHandle;
  state.sessions = groupSessions(entries);
  $('reload').hidden = !dirHandle;
  $('follow-wrap').hidden = !dirHandle;
  if (!dirHandle) setFollow(false);
  if (!entries.length) {
    setNotice('No log files found there. Logs end in .xml, .log or .txt (or .gz).', true);
    return;
  }
  setNotice('');
  $('welcome').hidden = true;
  state.openDetails.clear();
  const owners = [...state.sessions.keys()];
  if (owners.length) state.openDetails.add(`o:${owners[0]}`);
  renderTree();
  fillSearchOwners();
  const all = [...state.sessions.values()].flat();
  if (all.length === 1) openSession(all[0]);
  else if (!state.doc) $('pick-hint').hidden = false;
}

// ---- File list -----------------------------------------------------------

$('file-filter').addEventListener('input', () => renderTree());

function sessionSize(s) {
  return (s.xml?.size ?? 0) + (s.text?.size ?? 0);
}

function monthKey(s) {
  if (!s.start) return 'Undated';
  return `${s.start.getFullYear()}-${String(s.start.getMonth() + 1).padStart(2, '0')}`;
}

function dayLabel(d) {
  return d.toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
}

function timeLabel(d) {
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function renderTree() {
  const tree = $('tree');
  const filter = $('file-filter').value.trim().toLowerCase();
  const frag = document.createDocumentFragment();
  let shown = 0;
  for (const [owner, sessions] of state.sessions) {
    const matching = filter
      ? sessions.filter((s) => `${owner} ${s.xml?.info.path ?? ''} ${s.text?.info.path ?? ''}`.toLowerCase().includes(filter))
      : sessions;
    if (!matching.length) continue;
    shown += matching.length;
    const od = details(`o:${owner}`, `${owner}`, `${matching.length}`, 'owner', filter !== '');
    const months = new Map();
    for (const s of matching) {
      const k = monthKey(s);
      if (!months.has(k)) months.set(k, []);
      months.get(k).push(s);
    }
    let firstMonth = true;
    for (const [mk, ms] of months) {
      const md = details(`m:${owner}:${mk}`, mk, `${ms.length}`, 'month', filter !== '' || (firstMonth && !hasOpenMonth(owner)));
      firstMonth = false;
      const body = md.querySelector('.det-body');
      // Months are filled when opened, so a big folder lists quickly.
      const fill = () => {
        if (body.childElementCount) return;
        let lastDay = '';
        for (const s of ms) {
          const day = s.start ? dayLabel(s.start) : '';
          if (day && day !== lastDay) {
            const h = document.createElement('div');
            h.className = 'day';
            h.textContent = day;
            body.appendChild(h);
            lastDay = day;
          }
          body.appendChild(sessionButton(s));
        }
      };
      if (md.open) fill();
      md.addEventListener('toggle', () => md.open && fill());
      od.querySelector('.det-body').appendChild(md);
    }
    frag.appendChild(od);
  }
  if (!shown) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = state.entries.length ? 'Nothing matches the filter.' : 'No logs open yet.';
    frag.appendChild(p);
  }
  tree.replaceChildren(frag);
}

function hasOpenMonth(owner) {
  for (const k of state.openDetails) if (k.startsWith(`m:${owner}:`)) return true;
  return false;
}

function details(key, label, count, cls, forceOpen) {
  const d = document.createElement('details');
  d.className = cls;
  d.open = forceOpen || state.openDetails.has(key);
  if (d.open && !forceOpen) state.openDetails.add(key);
  if (forceOpen && !state.openDetails.has(key) && cls === 'month') state.openDetails.add(key);
  const s = document.createElement('summary');
  const l = document.createElement('span');
  l.textContent = label;
  const c = document.createElement('span');
  c.className = 'count';
  c.textContent = count;
  s.append(l, c);
  const body = document.createElement('div');
  body.className = 'det-body';
  d.append(s, body);
  d.addEventListener('toggle', () => {
    if (d.open) state.openDetails.add(key);
    else state.openDetails.delete(key);
  });
  return d;
}

function sessionButton(s) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'sess';
  if (state.session === s) b.classList.add('active');
  const t = document.createElement('span');
  t.className = 'sess-time';
  t.textContent = s.start ? `${timeLabel(s.start)}${s.part ? ` (${s.part})` : ''}` : s.label;
  b.appendChild(t);
  for (const fmt of ['xml', 'text']) {
    if (!s[fmt]) continue;
    const f = document.createElement('span');
    f.className = `badge ${fmt}`;
    f.textContent = fmt === 'xml' ? 'xml' : s.text.info.name.match(/\.(log|txt)/i)?.[1]?.toLowerCase() ?? 'log';
    if (s[fmt].info.gz) f.title = 'gzipped';
    b.appendChild(f);
  }
  const z = document.createElement('span');
  z.className = 'size';
  z.textContent = formatBytes(sessionSize(s));
  b.appendChild(z);
  b.title = [s.xml?.info.path, s.text?.info.path].filter(Boolean).join('\n');
  b.addEventListener('click', () => openSession(s));
  b.sessionRef = s;
  return b;
}

function markActive() {
  for (const b of document.querySelectorAll('.sess')) b.classList.toggle('active', b.sessionRef === state.session);
}

// ---- Loading a log --------------------------------------------------------

async function openSession(session, fmt = null, then = null) {
  const entry = fmt ? session[fmt] : session.xml ?? session.text;
  state.session = session;
  markActive();
  await loadEntry(entry, { then });
  if (window.matchMedia('(max-width: 800px)').matches) setSide(false);
}

async function loadEntry(entry, { keepPosition = false, then = null } = {}) {
  const token = ++state.loadToken;
  const top = keepPosition ? currentTopLine() : null;
  const atBottom = keepPosition && viewer.scrollTop + viewer.clientHeight >= viewer.scrollHeight - 4;
  if (!keepPosition) setNotice(`Reading ${entry.info.name}…`);
  $('pick-hint').hidden = true;
  // Let the notice paint before the parse holds the thread.
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  let read;
  let doc;
  try {
    const file = entry.handle ? await entry.handle.getFile() : entry.file;
    entry.size = file.size;
    read = await readLogText(file);
    doc = parseLog(read.text, { format: entry.info.format ?? undefined, game: entry.info.game });
  } catch (err) {
    if (token === state.loadToken) setNotice(`Could not read ${entry.info.name}: ${err.message}`, true);
    return;
  }
  if (token !== state.loadToken) return;
  state.entry = entry;
  state.doc = doc;
  if (doc.format !== 'xml') state.mode = 'text';
  else state.mode = prefs.mode === 'raw' ? 'raw' : 'text';
  if (state.preset === 'custom' && !keepPosition) state.preset = 'window';
  if (!keepPosition || state.preset !== 'custom') state.mask = presetMask(state.preset);
  buildChannels();
  updateToolbar();
  if (read.truncated) setNotice('This gzip file ends early (still being written, or damaged): showing what could be read.', true);
  else if (entry.sample) setNotice('A made-up sample log. Open your own with Open folder or Open files, or drop them here.');
  else setNotice('');
  $('welcome').hidden = true;
  $('toolbar').hidden = false;
  viewer.hidden = false;
  computeRows(top);
  if (atBottom) list.scrollToRow(state.rows.length - 1, 'end');
  runFind(false);
  if (then) then();
}

function presetMask(preset) {
  const d = state.doc;
  switch (preset) {
    case 'speech': return d.speechMask();
    case 'thoughts': return d.thoughtsMask();
    case 'commands': return d.commandsMask();
    case 'all': return d.allMask();
    default: return d.windowMask();
  }
}

function currentTopLine() {
  const r = list.topRow();
  return r === null ? null : state.rows[r];
}

function computeRows(keepLine = null) {
  const { doc, mode, mask } = state;
  const m = mode === 'raw' ? doc.rawMask : doc.textMask;
  const rows = new Int32Array(doc.length);
  let n = 0;
  for (let i = 0; i < doc.length; i++) if (m[i] & mask) rows[n++] = i;
  state.rows = rows.subarray(0, n);
  applyViewClasses();
  list.setCount(n, { keepRow: keepLine === null ? null : rowAtOrAfter(keepLine) });
  $('show-custom').textContent = `Streams ▾`;
  updateEmptyNote();
}

function updateEmptyNote() {
  if (state.rows.length) {
    if ($('notice').dataset.kind === 'empty') setNotice('');
    return;
  }
  let msg = 'Nothing in this log matches what is selected under Show.';
  if (state.preset === 'speech' && state.doc.format === 'text') msg = 'No lines here look like speech.';
  else if (state.preset === 'speech') msg = 'No speech in this log. With ;log --xml --streams the speech stream is kept too.';
  setNotice(msg, false, 'empty');
}

function rowAtOrAfter(line) {
  const rows = state.rows;
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid] < line) lo = mid + 1;
    else hi = mid;
  }
  return Math.min(lo, Math.max(0, rows.length - 1));
}

function renderRow(r) {
  const i = state.rows[r];
  const doc = state.doc;
  const out = lineHtml(doc, i, state.mask, state.mode) ?? { html: '', cls: '' };
  let cls = 'row';
  if (out.cls) cls += ` ${out.cls}`;
  if (state.find.matchSet.has(r)) cls += r === state.find.matches[state.find.cur] ? ' match cur' : ' match';
  return `<div class="${cls}" data-r="${r}"><span class="ln">${i + 1}</span><span class="ts">${escapeHtml(doc.stamp[i])}</span><span class="tx">${out.html}</span></div>`;
}

function rowText(r) {
  const i = state.rows[r];
  const s = state.mode === 'raw' ? state.doc.raw(i, state.mask) : state.doc.text(i, state.mask) ?? state.doc.plainText(i);
  return s ?? '';
}

// ---- Toolbar --------------------------------------------------------------

function updateToolbar() {
  const { entry, doc, session } = state;
  const info = entry.info;
  const when = info.start ? `${dayLabel(info.start)} ${timeLabel(info.start)}` : info.name;
  $('doc-title').textContent = `${info.owner} · ${when} · ${doc.length.toLocaleString()} lines · ${formatBytes(entry.size ?? entry.file.size)}`;
  $('doc-title').title = info.path;
  const formats = $('doc-formats');
  formats.replaceChildren();
  if (session?.xml && session?.text) {
    for (const fmt of ['xml', 'text']) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = fmt === 'xml' ? 'XML log' : 'Text log';
      b.setAttribute('aria-pressed', String(session[fmt] === entry));
      b.addEventListener('click', () => session[fmt] !== state.entry && openSession(session, fmt));
      formats.appendChild(b);
    }
  }
  const xml = doc.format === 'xml';
  $('mode-raw').disabled = !xml;
  $('mode-raw').title = xml ? 'The XML as the game sent it' : 'A text log has no XML';
  $('mode-text').setAttribute('aria-pressed', String(state.mode === 'text'));
  $('mode-raw').setAttribute('aria-pressed', String(state.mode === 'raw'));
  $('show-preset').value = state.preset;
  $('show-preset').querySelector('[value=custom]').hidden = state.preset !== 'custom';
}

function setMode(mode) {
  if (!state.doc || mode === state.mode || (mode === 'raw' && state.doc.format !== 'xml')) return;
  const top = currentTopLine();
  state.mode = mode;
  prefs.mode = mode;
  savePrefs();
  updateToolbar();
  computeRows(top);
  runFind(false);
}
$('mode-text').addEventListener('click', () => setMode('text'));
$('mode-raw').addEventListener('click', () => setMode('raw'));

$('show-preset').addEventListener('change', (e) => {
  if (!state.doc) return;
  const top = currentTopLine();
  state.preset = e.target.value;
  state.mask = presetMask(state.preset);
  updateToolbar();
  syncChannelBoxes();
  computeRows(top);
  runFind(false);
});

function buildChannels() {
  const doc = state.doc;
  const box = $('channels');
  box.replaceChildren();
  const groups = [
    ['Lines', (c) => c.group === 'window' || c.group === 'kind'],
    ['Streams', (c) => c.group === 'stream'],
    [doc.format === 'xml' ? 'Game-window lines that are' : 'Lines that look like (guessed)', (c) => c.group === 'tag'],
  ];
  for (const [title, pick] of groups) {
    const chans = doc.channels.filter((c) => pick(c) && (doc.counts[c.bit] > 0 || c.bit === CH.MAIN));
    if (!chans.length) continue;
    const h = document.createElement('div');
    h.className = 'pop-h';
    h.textContent = title;
    box.appendChild(h);
    for (const c of chans) {
      const label = document.createElement('label');
      label.className = 'chan';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.dataset.bit = String(c.bit);
      cb.addEventListener('change', onChannelBox);
      const name = document.createElement('span');
      name.textContent = c.label;
      label.append(cb, name);
      const note = c.stream ? STREAM_NOTES[c.stream] : null;
      if (note) {
        const n = document.createElement('span');
        n.className = 'note';
        n.textContent = note;
        label.appendChild(n);
      }
      if (c.stream && (SUPPRESSED_STREAMS.has(c.stream) || c.stream === SPELLS_STREAM)) {
        label.title = 'Lich keeps this stream out of the game window';
        const n = document.createElement('span');
        n.className = 'note off';
        n.textContent = 'own window';
        label.appendChild(n);
      }
      const count = document.createElement('span');
      count.className = 'count';
      count.textContent = doc.counts[c.bit].toLocaleString();
      label.appendChild(count);
      box.appendChild(label);
    }
  }
  if (doc.format !== 'xml') {
    const p = document.createElement('p');
    p.className = 'pop-note';
    p.textContent = 'A text log has no streams. Log with ;log --xml (or --both) to get them.';
    box.appendChild(p);
  } else if (!doc.streamBits.size) {
    const p = document.createElement('p');
    p.className = 'pop-note';
    p.textContent = 'No streams in this log.';
    box.appendChild(p);
  }
  syncChannelBoxes();
}

function syncChannelBoxes() {
  for (const cb of $('channels').querySelectorAll('input[data-bit]')) {
    cb.checked = (state.mask & (1 << Number(cb.dataset.bit))) !== 0;
  }
}

function onChannelBox() {
  let mask = 0;
  for (const cb of $('channels').querySelectorAll('input[data-bit]')) {
    if (cb.checked) mask |= 1 << Number(cb.dataset.bit);
  }
  const top = currentTopLine();
  state.mask = mask >>> 0;
  state.preset = 'custom';
  for (const p of ['window', 'speech', 'thoughts', 'commands']) {
    if (presetMask(p) === state.mask) state.preset = p;
  }
  updateToolbar();
  computeRows(top);
  runFind(false);
}

function popover(btnId, boxId) {
  const btn = $(btnId);
  const box = $(boxId);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = box.hidden;
    closePopovers();
    box.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
  });
  box.addEventListener('click', (e) => e.stopPropagation());
}
function closePopovers() {
  for (const [b, p] of [['show-custom', 'channels'], ['opts-btn', 'opts']]) {
    $(p).hidden = true;
    $(b).setAttribute('aria-expanded', 'false');
  }
}
popover('show-custom', 'channels');
popover('opts-btn', 'opts');
document.addEventListener('click', closePopovers);

for (const [id, key] of [['opt-colors', 'colors'], ['opt-wrap', 'wrap'], ['opt-stamps', 'stamps'], ['opt-lines', 'lines']]) {
  const cb = $(id);
  cb.checked = prefs[key];
  cb.addEventListener('change', () => {
    prefs[key] = cb.checked;
    savePrefs();
    applyViewClasses();
    if (key !== 'colors') list.refresh();
  });
}

function applyViewClasses() {
  viewer.classList.toggle('plain', !prefs.colors);
  viewer.classList.toggle('nowrap', !prefs.wrap);
  viewer.classList.toggle('no-stamps', !prefs.stamps || !state.doc?.stamped);
  viewer.classList.toggle('no-lines', !prefs.lines);
  viewer.classList.toggle('raw', state.mode === 'raw');
}

$('download').addEventListener('click', () => {
  if (!state.doc) return;
  const stamps = prefs.stamps && state.doc.stamped;
  const out = [];
  for (let r = 0; r < state.rows.length; r++) {
    const i = state.rows[r];
    const s = rowText(r);
    out.push(stamps && state.doc.stamp[i] ? `${state.doc.stamp[i]}: ${s}` : s);
  }
  const blob = new Blob([`${out.join('\n')}\n`], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  const base = state.entry.info.name.replace(/\.gz$/i, '').replace(/\.(xml|log|txt)$/i, '');
  const what = state.mode === 'raw' ? 'xml' : state.preset;
  a.href = URL.createObjectURL(blob);
  a.download = `${base}-${what}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
});

// ---- Find in the open log -------------------------------------------------

let findTimer = 0;
$('find').addEventListener('input', () => {
  clearTimeout(findTimer);
  findTimer = setTimeout(() => runFind(true), 200);
});
$('find').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    clearTimeout(findTimer);
    if (!state.find.test || state.find.query !== $('find').value) runFind(true);
    else stepFind(e.shiftKey ? -1 : 1);
  } else if (e.key === 'Escape') {
    $('find').value = '';
    runFind(false);
    viewer.focus();
  }
});
$('find-next').addEventListener('click', () => stepFind(1));
$('find-prev').addEventListener('click', () => stepFind(-1));
$('find-regex').addEventListener('change', () => runFind(true));
$('find-case').addEventListener('change', () => runFind(true));
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && state.doc) {
    e.preventDefault();
    $('find').focus();
    $('find').select();
  } else if (e.key === 'F3' && state.doc) {
    e.preventDefault();
    stepFind(e.shiftKey ? -1 : 1);
  }
});

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

function buildMatchers(query, regex, caseSensitive) {
  const src = regex ? query : escapeRe(query);
  const flags = caseSensitive ? '' : 'i';
  const re = new RegExp(src, flags);
  return { test: (s) => re.test(s), highlight: new RegExp(src, `${flags}g`) };
}

function runFind(jump) {
  const f = state.find;
  const query = $('find').value;
  f.query = query;
  f.matches = [];
  f.matchSet = new Set();
  f.cur = -1;
  f.test = null;
  f.highlight = null;
  $('find').classList.remove('bad');
  if (!query || !state.doc) {
    $('find-count').textContent = '';
    repaintMatches();
    return;
  }
  try {
    Object.assign(f, buildMatchers(query, $('find-regex').checked, $('find-case').checked));
  } catch {
    $('find').classList.add('bad');
    $('find-count').textContent = 'bad regex';
    repaintMatches();
    return;
  }
  for (let r = 0; r < state.rows.length; r++) if (f.test(rowText(r))) f.matches.push(r);
  f.matchSet = new Set(f.matches);
  if (f.matches.length) {
    const top = list.topRow() ?? 0;
    f.cur = Math.max(0, f.matches.findIndex((r) => r >= top));
  }
  updateFindCount();
  repaintMatches();
  if (jump && f.cur >= 0) list.scrollToRow(f.matches[f.cur]);
}

function stepFind(dir) {
  const f = state.find;
  if (!f.matches.length) return;
  f.cur = (f.cur + dir + f.matches.length) % f.matches.length;
  updateFindCount();
  repaintMatches();
  list.scrollToRow(f.matches[f.cur]);
}

function updateFindCount() {
  const f = state.find;
  $('find-count').textContent = f.matches.length ? `${f.cur + 1} / ${f.matches.length.toLocaleString()}` : 'none';
}

function repaintMatches() {
  list.eachRendered((el) => {
    for (const row of el.children) {
      const r = Number(row.dataset.r);
      const isMatch = state.find.matchSet.has(r);
      row.classList.toggle('match', isMatch);
      row.classList.toggle('cur', isMatch && r === state.find.matches[state.find.cur]);
    }
    highlightBlock(el);
  });
}

function highlightBlock(el) {
  unwrap(el, 'mark');
  const re = state.find.highlight;
  if (!re) return;
  for (const tx of el.querySelectorAll('.row.match .tx')) markText(tx, re);
}

function markText(root, re) {
  wrapRanges(root, matchRanges(root.textContent, re), () => document.createElement('mark'));
}

// The person's highlights, on each row of a block, in the text view.
function applyHighlights(el) {
  const rules = colors.compiled.rules;
  if (!rules.length || state.mode !== 'text') return;
  for (const row of el.children) {
    const tx = row.querySelector('.tx');
    if (!tx) continue;
    const text = tx.textContent;
    for (const h of rules) {
      if (h.line) {
        h.re.lastIndex = 0;
        if (h.re.test(text)) row.classList.add(`hll-${h.i}`);
        continue;
      }
      const ranges = matchRanges(text, h.re);
      if (!ranges.length) continue;
      wrapRanges(tx, ranges, () => {
        const span = document.createElement('span');
        span.className = `hl-${h.i}`;
        return span;
      });
    }
  }
}

// ---- Search across files --------------------------------------------------

let workers = [];

function fillSearchOwners() {
  const sel = $('s-owner');
  sel.replaceChildren(new Option('All characters', ''));
  for (const owner of state.sessions.keys()) sel.appendChild(new Option(owner, owner));
  const dates = [...state.sessions.values()].flat().map((s) => s.start).filter(Boolean);
  if (dates.length) {
    const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const min = new Date(Math.min(...dates));
    const max = new Date(Math.max(...dates));
    for (const id of ['s-from', 's-to']) {
      $(id).min = iso(min);
      $(id).max = iso(max);
    }
  }
}

$('search-form').addEventListener('submit', (e) => {
  e.preventDefault();
  startSearch();
});
$('s-stop').addEventListener('click', () => stopSearch('Stopped.'));

function stopSearch(message) {
  for (const w of workers) w.terminate();
  workers = [];
  $('s-stop').hidden = true;
  $('s-go').disabled = false;
  if (message) $('s-status').textContent = `${$('s-status').textContent} ${message}`;
}

const SEARCH_LIMIT = 5000;

function startSearch() {
  stopSearch('');
  const pattern = $('s-pattern').value;
  if (!pattern) return;
  const owner = $('s-owner').value;
  const from = $('s-from').value ? new Date(`${$('s-from').value}T00:00:00`) : null;
  const to = $('s-to').value ? new Date(`${$('s-to').value}T23:59:59.999`) : null;
  const mode = $('s-mode').value;
  // Newest first; one file per session (the XML one of a --both pair).
  const targets = [];
  for (const [o, sessions] of state.sessions) {
    if (owner && o !== owner) continue;
    for (const s of sessions) {
      if (s.start && ((from && s.start < from) || (to && s.start > to))) continue;
      targets.push({ id: targets.length, session: s, entry: s.xml ?? s.text });
    }
  }
  const results = $('s-results');
  results.replaceChildren();
  if (!targets.length) {
    $('s-status').textContent = 'No logs in that range.';
    return;
  }
  let highlight;
  try {
    highlight = buildMatchers(pattern, $('s-regex').checked, $('s-case').checked).highlight;
  } catch (err) {
    $('s-status').textContent = `Bad regex: ${err.message}`;
    return;
  }
  $('s-stop').hidden = false;
  $('s-go').disabled = true;
  $('s-status').textContent = `Searching ${targets.length} logs…`;

  // A few workers, each given the next file when it finishes one.
  const count = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1, targets.length));
  let next = 0;
  let done = 0;
  let hits = 0;
  let files = 0;
  const finish = (capped) => {
    $('s-status').textContent = `${hits.toLocaleString()} matches in ${files} of ${done} logs${capped ? ` (stopped at the first ${SEARCH_LIMIT.toLocaleString()})` : ''}.`;
    stopSearch('');
  };
  const feed = (w) => {
    if (next >= targets.length || hits >= SEARCH_LIMIT) return false;
    const t = targets[next++];
    w.postMessage({ type: 'file', id: t.id, file: t.entry.file, format: t.entry.info.format, game: t.entry.info.game, limit: SEARCH_LIMIT - hits });
    return true;
  };
  let busy = 0;
  for (let k = 0; k < count; k++) {
    const w = new Worker(new URL('./search-worker.js', import.meta.url), { type: 'module' });
    workers.push(w);
    w.onmessage = ({ data }) => {
      if (data.type === 'hits') {
        files++;
        const group = hitGroup(targets[data.id], data.hits, highlight, pattern);
        group.dataset.id = String(data.id);
        const after = [...results.children].find((el) => Number(el.dataset.id) > data.id);
        results.insertBefore(group, after ?? null);
      } else if (data.type === 'error') {
        const p = document.createElement('p');
        p.className = 'hint bad';
        p.dataset.id = String(data.id);
        p.textContent = `${targets[data.id].entry.info.name}: ${data.message}`;
        results.appendChild(p);
      } else if (data.type === 'file-done') {
        done++;
        hits += data.count;
        $('s-status').textContent = `Searched ${done} of ${targets.length} logs · ${hits.toLocaleString()} matches`;
        if (hits >= SEARCH_LIMIT) finish(true);
        else if (!feed(w) && --busy === 0) finish(false);
      }
    };
    w.onerror = (e) => {
      $('s-status').textContent = `Search failed: ${e.message}`;
      stopSearch('');
    };
    w.postMessage({ type: 'init', pattern, regex: $('s-regex').checked, caseSensitive: $('s-case').checked, mode });
    if (feed(w)) busy++;
  }
}

function hitGroup(target, hits, highlight, pattern) {
  const wrap = document.createElement('details');
  wrap.className = 'hit-group';
  wrap.open = true;
  const sum = document.createElement('summary');
  const info = target.entry.info;
  sum.textContent = `${info.owner} · ${info.start ? `${dayLabel(info.start)} ${timeLabel(info.start)}` : info.name}`;
  const c = document.createElement('span');
  c.className = 'count';
  c.textContent = String(hits.length);
  sum.appendChild(c);
  wrap.appendChild(sum);
  for (const h of hits) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'hit';
    const ln = document.createElement('span');
    ln.className = 'hit-ln';
    ln.textContent = h.stamp || `L${h.line + 1}`;
    const tx = document.createElement('span');
    tx.className = 'hit-tx';
    tx.textContent = h.text;
    markText(tx, highlight);
    b.append(ln, tx);
    b.addEventListener('click', () => openHit(target, h.line, pattern));
    wrap.appendChild(b);
  }
  return wrap;
}

function openHit(target, line, pattern) {
  const go = () => {
    const mode = $('s-mode').value;
    if (mode === 'raw' && state.doc.format === 'xml') setMode('raw');
    // A hit the current Show choice hides: show everything instead.
    if (!((state.mode === 'raw' ? state.doc.rawMask : state.doc.textMask)[line] & state.mask)) {
      state.preset = 'all';
      state.mask = presetMask('all');
      updateToolbar();
      syncChannelBoxes();
      computeRows();
    }
    $('find').value = pattern;
    $('find-regex').checked = $('s-regex').checked;
    $('find-case').checked = $('s-case').checked;
    runFind(false);
    const r = rowAtOrAfter(line);
    const f = state.find;
    const idx = f.matches.indexOf(r);
    if (idx >= 0) {
      f.cur = idx;
      updateFindCount();
      repaintMatches();
    }
    list.scrollToRow(r);
  };
  const fmt = target.session.xml === target.entry ? 'xml' : 'text';
  if (state.entry === target.entry) go();
  else openSession(target.session, fmt, go);
}

// ---- Live folders (Chrome, Edge) -------------------------------------------

let followTimer = 0;
let followSize = -1;

async function reloadLive(quiet) {
  if (!state.dirHandle) return;
  const current = state.entry?.info.path;
  try {
    const entries = await entriesFromHandle(state.dirHandle);
    const keepFilter = $('file-filter').value;
    state.entries = entries;
    state.sessions = groupSessions(entries);
    renderTree();
    $('file-filter').value = keepFilter;
    fillSearchOwners();
    if (current) {
      for (const sessions of state.sessions.values()) {
        for (const s of sessions) {
          for (const fmt of ['xml', 'text']) {
            if (s[fmt]?.info.path === current) {
              state.session = s;
              markActive();
              await loadEntry(s[fmt], { keepPosition: true });
              return;
            }
          }
        }
      }
    }
  } catch (err) {
    if (!quiet) setNotice(`Could not read the folder again: ${err.message}`, true);
  }
}

function setFollow(on) {
  clearInterval(followTimer);
  $('follow').checked = on;
  followSize = -1;
  if (!on) return;
  followTimer = setInterval(async () => {
    const entry = state.entry;
    if (!entry?.handle || document.hidden) return;
    try {
      const file = await entry.handle.getFile();
      if (followSize === -1) followSize = file.size;
      if (file.size !== followSize) {
        followSize = file.size;
        await loadEntry(entry, { keepPosition: true });
      }
    } catch {
      // The file may be mid-rename by log.lic's compression; try next tick.
    }
  }, 2000);
}

// ---- Colors and highlights dialog ------------------------------------------

/** Applies the color settings: stylesheet, compiled highlights, storage. */
function applyColors({ rerender = false } = {}) {
  colors.compiled = compileHighlights(colors.settings.highlights);
  if (colors.sheet) colors.sheet.replaceSync(settingsCss(colors.settings));
  saveSettings(localStorage, colors.settings);
  if (rerender && state.doc) list.refresh();
}
applyColors();

const csDialog = $('colors-dialog');

function openColors() {
  closePopovers();
  buildElementsTable();
  buildHighlights();
  syncScheme();
  $('cs-msg').textContent = '';
  csDialog.showModal();
}
$('colors-btn').addEventListener('click', openColors);
$('opts-colors').addEventListener('click', openColors);
$('cs-done').addEventListener('click', () => csDialog.close());
$('cs-close').addEventListener('click', () => csDialog.close());
csDialog.addEventListener('close', () => flushHighlights());

function syncScheme() {
  const name = schemeOf(colors.settings);
  $('cs-scheme').value = name;
  $('cs-scheme').querySelector('[value=custom]').hidden = name !== 'custom';
}

$('cs-scheme').addEventListener('change', (e) => {
  const name = e.target.value;
  if (!SCHEMES[name]) return;
  colors.settings = withScheme(colors.settings, name);
  const theme = SCHEMES[name].theme;
  if (theme) {
    prefs.theme = theme;
    savePrefs();
    setTheme(theme);
  }
  applyColors();
  buildElementsTable();
  syncScheme();
});

$('cs-reset').addEventListener('click', () => {
  colors.settings = { ...colors.settings, elements: {} };
  applyColors();
  buildElementsTable();
  syncScheme();
});

/** "rgb(1, 2, 3)" as "#010203"; null for a transparent color. */
function toHex(css) {
  const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+%?))?/.exec(css);
  if (!m) return null;
  if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;
  return `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
}

function input(type, attrs = {}) {
  const el = document.createElement('input');
  el.type = type;
  Object.assign(el, attrs);
  return el;
}

function cell(...children) {
  const td = document.createElement('td');
  td.append(...children);
  return td;
}

function buildElementsTable() {
  const body = $('cs-elements');
  body.replaceChildren(...ELEMENTS.map(elementRow));
  for (const tr of body.children) readElementRow(tr);
}

function elementRow(el) {
  const tr = document.createElement('tr');
  tr.dataset.key = el.key;
  const on = input('checkbox', { className: 'cs-on', title: 'Color it (off: plain text)' });
  on.setAttribute('aria-label', `Color ${el.label}`);
  const name = document.createElement('span');
  name.textContent = el.label;
  const fg = input('color', { className: 'cs-fg', title: 'Text color' });
  fg.setAttribute('aria-label', `${el.label} text color`);
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'cs-reset-row';
  reset.textContent = '↺';
  reset.title = 'Back to the scheme\'s color';
  reset.setAttribute('aria-label', `Reset ${el.label}`);
  const bgOn = input('checkbox', { className: 'cs-bg-on', title: 'Background' });
  bgOn.setAttribute('aria-label', `${el.label} background on`);
  const bg = input('color', { className: 'cs-bg', title: 'Background color' });
  bg.setAttribute('aria-label', `${el.label} background color`);
  const bold = input('checkbox', { className: 'cs-bold', title: 'Bold' });
  bold.setAttribute('aria-label', `${el.label} bold`);
  const preview = document.createElement('span');
  preview.className = 'cs-preview';
  preview.innerHTML = el.sample; // a constant from colors.js, not log text
  tr.append(cell(on), cell(name), cell(fg, reset), cell(bgOn, bg), cell(bold), cell(preview));

  const update = (patch) => {
    const cur = { ...(colors.settings.elements[el.key] ?? {}), ...patch };
    if (cur.on !== false) delete cur.on;
    if (Object.keys(cur).length) colors.settings.elements[el.key] = cur;
    else delete colors.settings.elements[el.key];
    applyColors();
    syncScheme();
    readElementRow(tr);
  };
  on.addEventListener('change', () => update({ on: on.checked }));
  fg.addEventListener('input', () => update({ fg: fg.value }));
  bgOn.addEventListener('change', () => update({ bg: bgOn.checked ? bg.value : '' }));
  bg.addEventListener('input', () => update({ bg: bg.value }));
  bold.addEventListener('change', () => update({ bold: bold.checked }));
  reset.addEventListener('click', () => {
    const scheme = SCHEMES[schemeOf(colors.settings)] ?? SCHEMES.builtin;
    const base = scheme.elements[el.key];
    if (base) colors.settings.elements[el.key] = structuredClone(base);
    else delete colors.settings.elements[el.key];
    applyColors();
    syncScheme();
    readElementRow(tr);
  });
  return tr;
}

/** Shows an element row's current colors, read from its sample. */
function readElementRow(tr) {
  const o = colors.settings.elements[tr.dataset.key] ?? {};
  const target = tr.querySelector('.cs-preview [data-t]') ?? tr.querySelector('.cs-preview');
  const cs = getComputedStyle(target);
  const on = o.on !== false;
  tr.querySelector('.cs-on').checked = on;
  tr.querySelector('.cs-fg').value = toHex(cs.color) ?? '#000000';
  const bg = toHex(cs.backgroundColor);
  tr.querySelector('.cs-bg-on').checked = bg !== null;
  if (bg) tr.querySelector('.cs-bg').value = bg;
  tr.querySelector('.cs-bold').checked = Number.parseInt(cs.fontWeight, 10) >= 600;
  tr.querySelector('.cs-reset-row').disabled = !colors.settings.elements[tr.dataset.key];
  for (const sel of ['.cs-fg', '.cs-bg-on', '.cs-bg', '.cs-bold']) tr.querySelector(sel).disabled = !on;
  tr.classList.toggle('off', !on);
}

let highlightTimer = 0;
function scheduleHighlights() {
  clearTimeout(highlightTimer);
  highlightTimer = setTimeout(flushHighlights, 300);
}
function flushHighlights() {
  if (!highlightTimer) return;
  clearTimeout(highlightTimer);
  highlightTimer = 0;
  applyColors({ rerender: true });
  for (const row of $('cs-highlights').querySelectorAll('.cs-hl')) markHighlightError(row);
}

function markHighlightError(row) {
  const err = colors.compiled.errors.get(Number(row.dataset.i));
  const pat = row.querySelector('.cs-pattern');
  pat.classList.toggle('bad', Boolean(err));
  pat.title = err ? `Not a valid regex: ${err}` : '';
}

function buildHighlights() {
  const box = $('cs-highlights');
  box.replaceChildren();
  colors.settings.highlights.forEach((h, i) => box.appendChild(highlightRow(h, i)));
  if (!colors.settings.highlights.length) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'No highlights yet.';
    box.appendChild(p);
  }
}

function labeled(text, control) {
  const l = document.createElement('label');
  l.append(control, ` ${text}`);
  return l;
}

function highlightRow(h, i) {
  const row = document.createElement('div');
  row.className = 'cs-hl';
  row.dataset.i = String(i);
  const pattern = input('text', { className: 'cs-pattern', value: h.pattern, placeholder: 'A word, a phrase or a regex' });
  pattern.setAttribute('aria-label', `Highlight ${i + 1} pattern`);
  const regex = input('checkbox', { checked: h.regex });
  const cased = input('checkbox', { checked: h.caseSensitive });
  const line = input('checkbox', { checked: h.line });
  const fgOn = input('checkbox', { checked: h.fg !== '' });
  const fg = input('color', { value: h.fg || '#ffcc00' });
  fg.setAttribute('aria-label', `Highlight ${i + 1} text color`);
  const bgOn = input('checkbox', { checked: h.bg !== '' });
  const bg = input('color', { value: h.bg || '#3a3000' });
  bg.setAttribute('aria-label', `Highlight ${i + 1} background`);
  const sample = document.createElement('span');
  sample.className = 'cs-preview';
  const inner = document.createElement('span');
  inner.className = `hl-${i}`;
  inner.textContent = 'Sample';
  sample.appendChild(inner);
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = '✕';
  remove.title = 'Remove this highlight';
  remove.setAttribute('aria-label', `Remove highlight ${i + 1}`);

  const opts = document.createElement('div');
  opts.className = 'cs-hl-opts';
  opts.append(
    labeled('Regex', regex),
    labeled('Match case', cased),
    labeled('Whole line', line),
    labeled('Text', fgOn), fg,
    labeled('Background', bgOn), bg,
    sample, remove,
  );
  row.append(pattern, opts);

  const sync = () => {
    Object.assign(h, {
      pattern: pattern.value,
      regex: regex.checked,
      caseSensitive: cased.checked,
      line: line.checked,
      fg: fgOn.checked ? fg.value : '',
      bg: bgOn.checked ? bg.value : '',
    });
    if (colors.sheet) colors.sheet.replaceSync(settingsCss(colors.settings));
    scheduleHighlights();
  };
  for (const el of [pattern, regex, cased, line, fgOn, bgOn]) el.addEventListener(el === pattern ? 'input' : 'change', sync);
  fg.addEventListener('input', () => {
    fgOn.checked = true;
    sync();
  });
  bg.addEventListener('input', () => {
    bgOn.checked = true;
    sync();
  });
  remove.addEventListener('click', () => {
    colors.settings.highlights.splice(i, 1);
    clearTimeout(highlightTimer);
    highlightTimer = 0;
    applyColors({ rerender: true });
    buildHighlights();
  });
  markHighlightError(row);
  return row;
}

$('cs-add').addEventListener('click', () => {
  colors.settings.highlights.push({ pattern: '', regex: false, caseSensitive: false, line: false, fg: '#ffcc00', bg: '' });
  saveSettings(localStorage, colors.settings);
  buildHighlights();
  const rows = $('cs-highlights').querySelectorAll('.cs-pattern');
  rows[rows.length - 1].focus();
});

$('cs-export').addEventListener('click', () => {
  flushHighlights();
  const blob = new Blob([`${JSON.stringify(colors.settings, null, 2)}\n`], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'logviewer-colors.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
});

$('cs-import').addEventListener('click', () => $('cs-import-file').click());
$('cs-import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const raw = JSON.parse(await file.text());
    if (!raw || typeof raw !== 'object' || (!raw.elements && !raw.highlights)) throw new Error('it has no colors or highlights');
    colors.settings = sanitizeSettings(raw);
    applyColors({ rerender: true });
    buildElementsTable();
    buildHighlights();
    syncScheme();
    $('cs-msg').textContent = `Imported ${colors.settings.highlights.length} highlights.`;
  } catch (err) {
    $('cs-msg').textContent = `Could not import ${file.name}: ${err.message}`;
  }
});

// ---- Bits -------------------------------------------------------------------

function setNotice(text, bad = false, kind = '') {
  const n = $('notice');
  n.textContent = text;
  n.hidden = !text;
  n.classList.toggle('bad', bad);
  n.dataset.kind = kind;
}

function setTheme(theme) {
  if (theme) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}
setTheme(prefs.theme);
$('theme').addEventListener('click', () => {
  const dark = prefs.theme ? prefs.theme === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  prefs.theme = dark ? 'light' : 'dark';
  savePrefs();
  setTheme(prefs.theme);
});

function setSide(open) {
  document.body.classList.toggle('side-closed', !open);
  $('side-toggle').setAttribute('aria-expanded', String(open));
}
$('side-toggle').addEventListener('click', () => setSide(document.body.classList.contains('side-closed')));

for (const [tab, pane] of [['tab-files', 'pane-files'], ['tab-search', 'pane-search']]) {
  $(tab).addEventListener('click', () => {
    for (const [t, p] of [['tab-files', 'pane-files'], ['tab-search', 'pane-search']]) {
      $(t).setAttribute('aria-selected', String(t === tab));
      $(p).hidden = p !== pane;
    }
    if (pane === 'pane-search') $('s-pattern').focus();
  });
}

applyViewClasses();

// For the end-to-end tests: the open document and the kinds.
window.__logviewer = { state, KIND };
