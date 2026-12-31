import { createHash } from 'node:crypto';
import { basename, extname } from 'node:path/posix';

const preview = (mode, mime) => Object.freeze({ mode, mime });
const download = preview('download', 'application/octet-stream');
const markdown = preview('markdown', 'text/markdown');
const text = preview('text', 'text/plain');
const jpeg = preview('image', 'image/jpeg');
const modeLabels = { markdown: 'Markdown', text: '文本', image: '图片', pdf: 'PDF', download: '下载' };
const formats = new Map([
  ['.md', markdown],
  ['.markdown', markdown],
  ['.txt', text],
  ['.log', text],
  ['.yaml', text],
  ['.yml', text],
  ['.jsonl', text],
  ['.json', preview('text', 'application/json')],
  ['.csv', preview('text', 'text/csv')],
  ['.tsv', preview('text', 'text/tab-separated-values')],
  ['.png', preview('image', 'image/png')],
  ['.jpg', jpeg],
  ['.jpeg', jpeg],
  ['.gif', preview('image', 'image/gif')],
  ['.webp', preview('image', 'image/webp')],
  ['.pdf', preview('pdf', 'application/pdf')],
]);

// Validate each original segment before any path resolution can erase traversal.
const unsafeChars = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>:"|?*#]|%[0-9a-f]{2}/iu;
const activeSuffix = /\.\s*(?:svgz?|x?html?|xml|[cm]?js|mdx)\s*\./i;

function relativeName(value) {
  if (typeof value !== 'string' || unsafeChars.test(value)) return null;
  const name = value.replaceAll('\\', '/');
  for (const part of name.split('/')) {
    if (!part || part.startsWith('.') || part.endsWith('.') || part.trim() !== part) {
      return null;
    }
  }
  return name;
}

function previewFor(name) {
  const leaf = basename(name);
  const ext = extname(leaf);
  // Check ASCII before case folding (e.g. the Kelvin sign folds to "k").
  if (!/^\.[A-Za-z]+$/.test(ext) || /\s\.[^.]+$/.test(leaf) || activeSuffix.test(leaf)) {
    return download;
  }
  return formats.get(ext.toLowerCase()) ?? download;
}

export function classifyArtifactPreview(fileName) {
  const name = relativeName(fileName);
  if (name === null) throw new TypeError('Expected a safe relative artifact name');
  return previewFor(name);
}

function validSize(size) {
  return Number.isSafeInteger(size) && size >= 0;
}

// Project every public view from the same safe fields, never from host paths or supplied MIME.
function manifestFiles(entries) {
  if (!Array.isArray(entries)) throw new TypeError('Expected an array of artifacts');
  const files = [];
  for (const entry of entries) {
    if (entry === null || typeof entry !== 'object') continue;
    const name = relativeName(entry.relativePath ?? entry.name ?? entry.fileName ?? entry.path);
    const size = entry.size ?? entry.bytes;
    const { mtimeMs } = entry;
    if (name !== null && validSize(size) && Number.isFinite(mtimeMs)) {
      files.push({ name, size, mtimeMs });
    }
  }
  return files;
}

function compareNameAndSize(a, b) {
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  return a.size - b.size;
}

function sortedFiles(entries) {
  const files = manifestFiles(entries);
  return files.sort((a, b) => compareNameAndSize(a, b) || a.mtimeMs - b.mtimeMs);
}

function fingerprint(files) {
  return createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 16);
}

export function buildArtifactFingerprint(entries) {
  return fingerprint(sortedFiles(entries));
}

function indexManifest(entries) {
  const files = sortedFiles(entries);
  const byName = new Map();
  for (const file of files) {
    const previous = byName.get(file.name);
    // Sorted sizes are ascending, so a timestamp tie keeps the larger file.
    if (!previous || file.mtimeMs >= previous.mtimeMs) byName.set(file.name, file);
  }
  // R1 fingerprints include duplicate records, even though each path is listed once.
  return { byName, fingerprint: fingerprint(files) };
}

export function diffArtifactManifests(prevEntries, currEntries) {
  const prev = indexManifest(prevEntries);
  const curr = indexManifest(currEntries);
  const added = [];
  const modified = [];
  const removed = [];
  const unchanged = [];

  for (const [name, file] of curr.byName) {
    const old = prev.byName.get(name);
    if (!old) added.push(name);
    else if (old.size !== file.size || old.mtimeMs !== file.mtimeMs) modified.push(name);
    else unchanged.push(name);
  }
  for (const name of prev.byName.keys()) {
    if (!curr.byName.has(name)) removed.push(name);
  }
  return Object.freeze({
    added: Object.freeze(added),
    modified: Object.freeze(modified),
    removed: Object.freeze(removed),
    unchanged: Object.freeze(unchanged),
    fingerprintChanged: prev.fingerprint !== curr.fingerprint,
  });
}

export function filterArtifacts(entries, options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('Expected filter options');
  }
  const { preview = null, query = '', minBytes = 0, maxBytes = Infinity } = options;
  if (preview !== null && (typeof preview !== 'string' || !Object.hasOwn(modeLabels, preview))) {
    throw new TypeError('Unknown preview mode');
  }
  if (typeof query !== 'string') throw new TypeError('query must be a string');
  if (!validSize(minBytes) || (maxBytes !== Infinity && !validSize(maxBytes)) || minBytes > maxBytes) {
    throw new RangeError('Invalid byte range');
  }

  const needle = query.replaceAll('\\', '/').toLowerCase();
  const matches = [];
  for (const file of manifestFiles(entries)) {
    if (file.size < minBytes || file.size > maxBytes) continue;
    if (needle && !file.name.toLowerCase().includes(needle)) continue;
    const format = previewFor(file.name);
    if (preview === null || format.mode === preview) {
      matches.push(Object.freeze({ ...file, ...format }));
    }
  }
  return Object.freeze(matches);
}

export function summarizeArtifacts(entries, { maxItems = 200 } = {}) {
  if (!validSize(maxItems)) throw new RangeError('maxItems must be a non-negative safe integer');

  const files = manifestFiles(entries);
  const byMode = { markdown: 0, text: 0, image: 0, pdf: 0, download: 0 };
  let totalBytes = 0;
  for (const file of files) {
    if (file.size > Number.MAX_SAFE_INTEGER - totalBytes) {
      throw new RangeError('Total artifact size exceeds safe integer range');
    }
    Object.assign(file, previewFor(file.name));
    byMode[file.mode]++;
    totalBytes += file.size;
  }

  files.sort((a, b) => b.mtimeMs - a.mtimeMs || compareNameAndSize(a, b));
  const items = files.slice(0, maxItems).map(Object.freeze);
  return Object.freeze({
    totalFiles: files.length,
    totalBytes,
    byMode: Object.freeze(byMode),
    items: Object.freeze(items),
    truncated: files.length > items.length,
  });
}

function escapeMarkdown(text) {
  return text
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
    .replace(/[\\|`*_~!\[\]()]/g, '\\$&')
    .replaceAll(':', '&#58;').replaceAll('@', '&#64;')
    .replace(/\bwww\./gi, match => `${match.slice(0, 3)}&#46;`);
}

// Titles are free text, not directory names. Fall back rather than printing a host path.
const absoluteTitlePath = /(?:^|[\s"'`(\[=：|（【]|:(?!\/\/))(?:[A-Za-z]:)?[\\/](?=\S)|\\\\/;

export function formatArtifactsMarkdown(summary, { title = '产物清单' } = {}) {
  const { totalFiles, totalBytes, items, truncated } = summary ?? {};
  if (!validSize(totalFiles) || !validSize(totalBytes) || !Array.isArray(items) || items.length > totalFiles) {
    throw new TypeError('Expected an artifact summary');
  }
  if (typeof title !== 'string') throw new TypeError('title must be a string');
  const heading = title.trim() && !absoluteTitlePath.test(title) ? escapeMarkdown(title.trim()) : '产物清单';
  const lines = [`# ${heading}`, ''];
  if (!totalFiles) return [...lines, '暂无产物。'].join('\n');

  // Revalidate deserialized summaries instead of trusting arbitrary item fields.
  const files = manifestFiles(items);
  lines.push(`共 ${totalFiles} 个文件，合计 ${totalBytes} 字节。`);
  if (files.length) {
    lines.push('', '| 文件名 | 预览类型 | 字节数 | 修改时间（毫秒） |', '| --- | --- | ---: | ---: |');
    for (const { name, size, mtimeMs } of files) {
      const label = modeLabels[previewFor(name).mode];
      lines.push(`| ${escapeMarkdown(name)} | ${label} | ${size} | ${mtimeMs} |`);
    }
  }
  if (truncated || files.length < totalFiles) {
    lines.push('', `清单已截断，仅显示 ${files.length} / ${totalFiles} 项。`);
  }
  return lines.join('\n');
}

function directorySignature(dirStamp) {
  const { mtimeMs, mtime, size } = dirStamp ?? {};
  const time = mtimeMs ?? (mtime instanceof Date ? mtime.getTime() : mtime);
  if (!Number.isFinite(time) || !validSize(size)) {
    throw new TypeError('Expected a directory stamp with mtimeMs and size');
  }
  // Snapshot the values, even when the caller reuses a mutable Stats object.
  return `${time}:${size}`;
}

export function createArtifactManifestCache({
  maxSessions = 64,
  ttlMs = 15000,
  now = () => Date.now(),
} = {}) {
  if (!Number.isSafeInteger(maxSessions) || maxSessions < 1) {
    throw new RangeError('maxSessions must be a positive safe integer');
  }
  if (!Number.isFinite(ttlMs) || ttlMs < 0) throw new RangeError('ttlMs must be finite and non-negative');
  if (typeof now !== 'function') throw new TypeError('now must be a function');

  const ready = new Map(); // Insertion order: least to most recently used.
  const pending = new Map();
  let hits = 0;
  let misses = 0;
  let coalesced = 0;
  let evictions = 0;

  function remember(key, stamp, value) {
    ready.set(key, { stamp, value, loadedAt: now() });
    if (ready.size > maxSessions) {
      ready.delete(ready.keys().next().value);
      evictions++;
    }
  }

  function getOrCompute(sessionKey, dirStamp, loader) {
    if (typeof sessionKey !== 'string' || !sessionKey.trim()) {
      throw new TypeError('Expected a non-empty session key');
    }
    if (typeof loader !== 'function') throw new TypeError('loader must be a function');
    const stamp = directorySignature(dirStamp);
    const cached = ready.get(sessionKey);
    if (cached) {
      const age = now() - cached.loadedAt;
      ready.delete(sessionKey);
      if (cached.stamp === stamp && age >= 0 && age < ttlMs) {
        hits++;
        ready.set(sessionKey, cached);
        return Promise.resolve(cached.value);
      }
    }

    const active = pending.get(sessionKey);
    if (active?.stamp === stamp) {
      coalesced++;
      return active.promise;
    }

    misses++;
    // Publish the flight before invoking even a synchronous or reentrant loader.
    const flight = { stamp };
    flight.promise = Promise.resolve().then(async () => {
      try {
        const value = await loader();
        // A newer stamp, invalidate() or clear() can revoke this flight while it runs.
        if (pending.get(sessionKey) === flight && ttlMs > 0) {
          remember(sessionKey, stamp, value);
        }
        return value;
      } finally {
        if (pending.get(sessionKey) === flight) pending.delete(sessionKey);
      }
    });
    pending.set(sessionKey, flight);
    return flight.promise;
  }

  function invalidate(sessionKey) {
    const removed = ready.delete(sessionKey);
    return pending.delete(sessionKey) || removed;
  }

  function clear() {
    ready.clear();
    pending.clear();
  }

  function stats() {
    const requests = hits + misses + coalesced;
    return Object.freeze({
      hits, misses, coalesced, evictions, size: ready.size,
      hitRate: requests === 0 ? 0 : hits / requests,
    });
  }

  return { getOrCompute, invalidate, clear, stats };
}
