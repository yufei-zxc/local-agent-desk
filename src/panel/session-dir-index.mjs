import { types } from 'node:util';

const INDEX_VERSION = 1;
const LOAD_BATCH_SIZE = 16;

// Each dot must separate two non-empty, portable name segments.
export function isValidSessionEntryName(name) {
  return typeof name === 'string' && name.length <= 255 &&
    /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/.test(name);
}

function validTime(time) {
  return Number.isFinite(time) && time >= 0 && time <= Number.MAX_SAFE_INTEGER;
}

function snapshotTimes(entries) {
  if (!Array.isArray(entries)) throw new TypeError('entries must be an array');
  const times = new Map();
  for (const entry of entries) {
    if (!entry || !Object.hasOwn(entry, 'id') || !Object.hasOwn(entry, 'mtimeMs')) continue;
    const { id, mtimeMs } = entry;
    if (!isValidSessionEntryName(id) || !validTime(mtimeMs)) continue;
    // Duplicate observations are independent of the order of the directory scan.
    if (!times.has(id) || times.get(id) < mtimeMs) times.set(id, mtimeMs);
  }
  return times;
}

export function diffSessionSnapshots(prevEntries, currEntries) {
  const prev = snapshotTimes(prevEntries);
  const curr = snapshotTimes(currEntries);
  const diff = { added: [], updated: [], unchanged: [], removed: [] };
  for (const [id, time] of curr) {
    if (!prev.has(id)) diff.added.push(id);
    else if (prev.get(id) !== time) diff.updated.push(id);
    else diff.unchanged.push(id);
  }
  for (const id of prev.keys()) {
    if (!curr.has(id)) diff.removed.push(id);
  }
  for (const ids of Object.values(diff)) Object.freeze(ids.sort());
  return Object.freeze(diff);
}

function newestFirst([a, aTime], [b, bTime]) {
  return bTime - aTime || (a < b ? -1 : a > b ? 1 : 0);
}

// Heapify once, then extract only the prefix needed to fill the cache. Failed
// loads can consume another candidate without re-scanning the directory.
function* rankedEntries(times, capacity) {
  const heap = [...times];
  if (heap.length <= capacity) {
    yield* heap.sort(newestFirst);
    return;
  }

  function siftDown(i) {
    while (2 * i + 1 < heap.length) {
      let child = 2 * i + 1;
      if (child + 1 < heap.length && newestFirst(heap[child + 1], heap[child]) < 0) child++;
      if (newestFirst(heap[i], heap[child]) <= 0) break;
      [heap[i], heap[child]] = [heap[child], heap[i]];
      i = child;
    }
  }

  for (let i = Math.floor(heap.length / 2) - 1; i >= 0; i--) siftDown(i);
  while (heap.length) {
    yield heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      siftDown(0);
    }
  }
}

const PATH_FIELD = /(?:paths?|pathname|cwd|dir|directory|directories|root|worktree)$/i;
const DRIVE_OR_FILE_URI = /(?:\b[a-z]:[\\/]|file:[\\/]|\\\\)/i;
const PATH_TOKEN = /:\/(?![\/\s])|(?:^|[\s"'`([{=,;：])(?:~[\\/]|[\\/](?!\s))/;

function containsLocalPath(text) {
  return DRIVE_OR_FILE_URI.test(text) || PATH_TOKEN.test(text);
}

function publicField(key, value) {
  if (PATH_FIELD.test(key) || containsLocalPath(key)) return undefined;
  return typeof value === 'string' && containsLocalPath(value) ? '[本地路径]' : value;
}

function makeRecord(id, mtimeMs, raw, loadedAt = Date.now()) {
  const terms = [id.toLowerCase()];
  // Redact before indexing: even children of omitted fields must not be searchable.
  const summary = JSON.parse(JSON.stringify(raw, publicField), (_, value) => {
    if (typeof value === 'string') terms.push(value.toLowerCase());
    if (value && typeof value === 'object') Object.freeze(value);
    return value;
  });
  const item = Object.freeze({ id, mtimeMs, summary, loadedAt });
  return { item, terms };
}

// Imports accept plain JSON data only. Inspect descriptors before reading fields
// so validation never invokes a getter or a custom serializer on the snapshot.
function checkContainer(value, fields) {
  if (!value || typeof value !== 'object' || types.isProxy(value)) {
    throw new TypeError('Expected plain snapshot data');
  }
  const array = Array.isArray(value);
  const proto = Object.getPrototypeOf(value);
  if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) {
    throw new TypeError('Invalid snapshot prototype');
  }
  const keys = Reflect.ownKeys(value);
  if (fields && (array || keys.length !== fields.length || fields.some(k => !Object.hasOwn(value, k)))) {
    throw new TypeError('Invalid snapshot fields');
  }
  if (array && keys.length !== value.length + 1) throw new TypeError('Expected a dense array');
  for (const [i, key] of keys.entries()) {
    if (array && key === 'length') continue;
    const desc = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || (array && key !== String(i)) ||
        !desc.enumerable || !Object.hasOwn(desc, 'value')) {
      throw new TypeError('Invalid snapshot property');
    }
  }
}

function checkSummary(value, seen = new WeakSet()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return;
  checkContainer(value);
  if (seen.has(value)) throw new TypeError('Expected a JSON tree');
  seen.add(value);
  for (const child of Object.values(value)) checkSummary(child, seen);
}

function restoreCache(snapshot, capacity) {
  checkContainer(snapshot, ['version', 'entries']);
  const { version, entries } = snapshot;
  if (version !== INDEX_VERSION) throw new TypeError('Unsupported index version');
  if (types.isProxy(entries) || !Array.isArray(entries)) throw new TypeError('Expected an entries array');
  if (entries.length > capacity) throw new RangeError('Snapshot exceeds maxEntries');
  checkContainer(entries);

  const records = new Map();
  for (const entry of entries) {
    checkContainer(entry, ['id', 'mtimeMs', 'summary', 'loadedAt']);
    const { id, mtimeMs, summary, loadedAt } = entry;
    if (!isValidSessionEntryName(id) || records.has(id)) throw new TypeError('Invalid or duplicate session ID');
    if (!validTime(mtimeMs) || !Number.isSafeInteger(loadedAt) || loadedAt < 0) {
      throw new TypeError('Invalid session timestamp');
    }
    checkSummary(summary);
    records.set(id, makeRecord(id, mtimeMs, summary, loadedAt));
  }
  // Never rely on disk order for pagination or the fast-path cutoff.
  const ranked = entries.map(({ id, mtimeMs }) => [id, mtimeMs]).sort(newestFirst);
  return new Map(ranked.map(([id]) => [id, records.get(id)]));
}

export function formatSessionIndexSummary(statsObj) {
  const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
  const { size, hits, loads, evictions, errors } = statsObj ?? {};
  const hitCount = count(hits);
  const loadCount = count(loads);
  const attempts = hitCount + loadCount;
  const rate = attempts ? Math.round(hitCount / attempts * 1000) / 10 : 0;
  return `缓存 ${count(size)} 个会话，命中 ${hitCount} 次，加载 ${loadCount} 次，` +
    `命中率 ${rate}%，淘汰 ${count(evictions)} 次，异常 ${count(errors)} 次`;
}

export function createSessionDirIndex({ maxEntries = 500, loader } = {}) {
  if (typeof loader !== 'function') throw new TypeError('loader must be a function');
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) {
    throw new RangeError('maxEntries must be a positive safe integer');
  }

  let cache = new Map();
  const counts = { hits: 0, loads: 0, evictions: 0, removed: 0, errors: 0 };
  const pending = new Set();
  let tail = Promise.resolve();

  function stats() {
    return Object.freeze({ size: cache.size, maxEntries, ...counts });
  }

  function get(id) {
    return isValidSessionEntryName(id) ? cache.get(id)?.item ?? null : null;
  }

  function has(id) {
    return isValidSessionEntryName(id) && cache.has(id);
  }

  function exportIndex() {
    const entries = Array.from(cache.values(), record => record.item);
    return Object.freeze({ version: INDEX_VERSION, entries: Object.freeze(entries) });
  }

  function importIndex(snapshot) {
    if (pending.size) throw new Error('Cannot import during sync');
    cache = restoreCache(snapshot, maxEntries);
    return stats();
  }

  function canReuseWindow(times) {
    if (cache.size !== Math.min(maxEntries, times.size)) return false;
    let last;
    for (const { item } of cache.values()) {
      if (times.get(item.id) !== item.mtimeMs) return false;
      last = item;
    }
    if (cache.size === times.size) return true;

    // With a full cache, only an uncached ID ahead of the cutoff needs a refresh.
    const cutoff = [last.id, last.mtimeMs];
    for (const pair of times) {
      if (!cache.has(pair[0]) && newestFirst(pair, cutoff) < 0) return false;
    }
    return true;
  }

  async function resolveRecord([id, mtimeMs]) {
    const cached = cache.get(id);
    if (cached?.item.mtimeMs === mtimeMs) {
      counts.hits++;
      return cached;
    }
    counts.loads++;
    try {
      return makeRecord(id, mtimeMs, await loader(id));
    } catch {
      counts.errors++;
      return null;
    }
  }

  async function refresh({ times, next }) {
    if (canReuseWindow(times)) {
      counts.hits += cache.size;
      return stats();
    }

    const ranked = rankedEntries(times, maxEntries);
    const unvisited = new Set(cache.keys());
    // Fill in rank order, including replacements for failed loads. Entries past
    // the capacity boundary never cause a read on an unchanged directory.
    while (next.size < maxEntries && times.size) {
      const take = Math.min(LOAD_BATCH_SIZE, maxEntries - next.size);
      const batch = [];
      while (batch.length < take) {
        const { value, done } = ranked.next();
        if (done) break;
        if (!times.has(value[0])) continue;
        unvisited.delete(value[0]);
        batch.push(value);
      }
      if (!batch.length) break;
      for (const record of await Promise.all(batch.map(resolveRecord))) {
        if (record && times.has(record.item.id)) next.set(record.item.id, record);
      }
    }

    for (const id of unvisited) {
      if (!cache.has(id)) continue; // manually invalidated during I/O
      if (times.has(id)) counts.evictions++;
      else counts.removed++;
    }
    cache = next;
    return stats();
  }

  async function sync(entries) {
    const work = { times: snapshotTimes(entries), next: new Map() };
    pending.add(work);
    // Serialize overlapping snapshots; list() sees only committed batches.
    const job = tail.then(() => refresh(work)).finally(() => pending.delete(work));
    tail = job.catch(() => {});
    return job;
  }

  function list({ limit = 100, offset = 0, query = '' } = {}) {
    if (!Number.isSafeInteger(limit) || limit < 0 || !Number.isSafeInteger(offset) || offset < 0) {
      throw new RangeError('limit and offset must be non-negative safe integers');
    }
    const needle = query.trim().toLowerCase();
    const items = [];
    let total = 0;
    for (const { item, terms } of cache.values()) {
      if (needle && !terms.some(term => term.includes(needle))) continue;
      if (total >= offset && items.length < limit) items.push(item);
      total++;
    }
    return Object.freeze({
      items: Object.freeze(items), total, limit, offset, hasMore: offset + items.length < total,
    });
  }

  function invalidate(id) {
    const removed = cache.delete(id);
    for (const { times, next } of pending) {
      times.delete(id);
      next.delete(id);
    }
    return removed;
  }

  function clear() {
    for (const { times, next } of pending) {
      times.clear();
      next.clear();
    }
    cache.clear();
  }

  return Object.freeze({ sync, list, get, has, exportIndex, importIndex, invalidate, clear, stats });
}
