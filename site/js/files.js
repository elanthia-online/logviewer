// Finding, naming and reading log files: from a folder picker, a file
// picker, a drag and drop, or a folder handle (Chromium's File System Access
// API). Nothing here sends a byte anywhere: files are read in the browser.

// log.lic writes to <logs>/<game>-<character>/<year>/<month>/<start>.<ext>,
// where <start> is %Y-%m-%d_%H-%M-%S, maybe with a _NN rotation suffix, and
// <ext> is log or xml, gzipped to .gz by --compress-after.
const OWNER_DIR = /^(GS(?:IV|F|X|T|Plat|3|4|[A-Z0-9]{0,4})|DR[A-Z]?)-([A-Z][A-Za-z'-]*)$/;
const LOG_NAME = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})(?:_(\d+))?\.(log|xml|txt)(\.gz)?$/i;
const LOG_LIKE = /\.(?:log|xml|txt)(?:\.gz)?$|\.gz$/i;

/**
 * What a path says about a log file, or null when it is not one.
 *
 * @param {string} path the path relative to what was picked or dropped
 * @returns {null | {path: string, name: string, game: string, character: string,
 *   owner: string, format: 'xml'|'text'|null, gz: boolean, start: Date|null,
 *   part: number, sortKey: string}}
 */
export function describePath(path) {
  const parts = path.split(/[\\/]/).filter(Boolean);
  const name = parts[parts.length - 1] ?? '';
  if (name.startsWith('.') || !LOG_LIKE.test(name)) return null;
  let game = '';
  let character = '';
  for (let i = parts.length - 2; i >= 0; i--) {
    const m = OWNER_DIR.exec(parts[i]);
    if (m) {
      game = m[1];
      character = m[2];
      break;
    }
  }
  const owner = game ? `${game}-${character}` : parts.length > 1 ? parts[parts.length - 2] : 'Files';
  const m = LOG_NAME.exec(name);
  let start = null;
  let part = 0;
  let ext = (/\.(log|xml|txt)(?:\.gz)?$/i.exec(name)?.[1] ?? '').toLowerCase();
  if (m) {
    start = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    part = m[7] ? +m[7] : 0;
    ext = m[8].toLowerCase();
  }
  const format = ext === 'xml' ? 'xml' : ext === 'log' || ext === 'txt' ? 'text' : null;
  const gz = /\.gz$/i.test(name);
  const sortKey = start ? `${start.getTime().toString().padStart(15, '0')}_${String(part).padStart(3, '0')}` : name;
  return { path, name, game, character, owner, format, gz, start, part, sortKey };
}

/**
 * Groups described files into sessions: an XML log and a text log of the
 * same character that started within a few seconds of each other are one
 * session logged with ;log --both (the XML twin starts a moment later).
 *
 * @param {Array<{file: File, info: object}>} entries
 * @returns {Map<string, Array<{key: string, owner: string, start: Date|null,
 *   part: number, xml?: object, text?: object, label: string}>>} sessions by
 *   owner, newest first
 */
export function groupSessions(entries) {
  const byOwner = new Map();
  for (const e of entries) {
    if (!byOwner.has(e.info.owner)) byOwner.set(e.info.owner, []);
    byOwner.get(e.info.owner).push(e);
  }
  const out = new Map();
  for (const [owner, list] of [...byOwner].sort((a, b) => a[0].localeCompare(b[0]))) {
    list.sort((a, b) => (a.info.sortKey < b.info.sortKey ? -1 : a.info.sortKey > b.info.sortKey ? 1 : 0));
    const sessions = [];
    for (const e of list) {
      const fmt = e.info.format === 'xml' ? 'xml' : 'text';
      const prev = sessions[sessions.length - 1];
      if (
        prev && !prev[fmt] && prev.start && e.info.start &&
        prev.part === e.info.part &&
        Math.abs(e.info.start - prev.start) <= 5000
      ) {
        prev[fmt] = e;
        continue;
      }
      sessions.push({ key: e.info.path, owner, start: e.info.start, part: e.info.part, [fmt]: e, label: e.info.name });
    }
    sessions.reverse();
    out.set(owner, sessions);
  }
  return out;
}

/** Turns picked File objects (from an <input type=file>) into entries. */
export function entriesFromFileList(fileList) {
  const out = [];
  for (const file of fileList) {
    const info = describePath(file.webkitRelativePath || file.name);
    if (info) out.push({ file, info, size: file.size });
  }
  return out;
}

/**
 * Collects the files of a drop, walking dropped folders. The entries must be
 * taken from the DataTransfer before the drop handler awaits anything, so
 * the caller passes them in.
 *
 * @param {Array<FileSystemEntry>} roots from item.webkitGetAsEntry()
 */
export async function entriesFromDrop(roots) {
  const out = [];
  const readAll = (reader) => new Promise((resolve, reject) => reader.readEntries(resolve, reject));
  async function walk(entry, prefix) {
    if (entry.isFile) {
      const info = describePath(prefix + entry.name);
      if (!info) return;
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
      out.push({ file, info, size: file.size });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) {
        const batch = await readAll(reader);
        if (!batch.length) break;
        for (const child of batch) await walk(child, `${prefix}${entry.name}/`);
      }
    }
  }
  for (const root of roots) await walk(root, '');
  return out;
}

/**
 * Collects the files under a folder handle (showDirectoryPicker). Each
 * entry keeps its handle so the file can be read again as it grows.
 */
export async function entriesFromHandle(dirHandle) {
  const out = [];
  async function walk(handle, prefix) {
    for await (const child of handle.values()) {
      if (child.kind === 'directory') {
        if (!child.name.startsWith('.')) await walk(child, `${prefix}${child.name}/`);
      } else {
        const info = describePath(`${prefix}${child.name}`);
        if (!info) continue;
        const file = await child.getFile();
        out.push({ file, info, size: file.size, handle: child });
      }
    }
  }
  await walk(dirHandle, `${dirHandle.name}/`);
  return out;
}

/**
 * Reads a log file to text: gunzips it when it starts with the gzip magic
 * bytes (whatever its name), and decodes UTF-8, or Windows-1252 when the
 * bytes are not valid UTF-8. A gzip file cut short (still being written, or
 * damaged) gives what could be read, with truncated set.
 *
 * @param {Blob} file
 * @returns {Promise<{text: string, truncated: boolean, bytes: number}>}
 */
export async function readLogText(file) {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  let bytes;
  let truncated = false;
  if (head[0] === 0x1f && head[1] === 0x8b) {
    const reader = file.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const chunks = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.length;
      }
    } catch (err) {
      if (!chunks.length) throw err;
      truncated = true;
    }
    bytes = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) {
      bytes.set(c, at);
      at += c.length;
    }
  } else {
    bytes = new Uint8Array(await file.arrayBuffer());
  }
  return { text: decodeBytes(bytes), truncated, bytes: bytes.length };
}

/** Decodes bytes as UTF-8, or Windows-1252 when they are not valid UTF-8. */
export function decodeBytes(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** A byte count for people: 1.2 MB, 340 KB. */
export function formatBytes(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} MB`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} KB`;
  return `${n} B`;
}
