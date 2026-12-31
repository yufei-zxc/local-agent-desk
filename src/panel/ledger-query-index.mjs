import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const dimensions = ['status', 'kind', 'actor', 'tags'];
const emptyBucket = new Set();
const queryFields = new Set(['status', 'kind', 'actor', 'tag', 'keyword', 'fromTs', 'toTs', 'order', 'limit']);
const snapshotVersion = 1;

// 批量写入只跳过输入错误，其他异常仍交给调用方处理。
class LedgerInputError extends TypeError {}

function checkRecord(value, field) {
  if (!value || typeof value !== 'object'
    || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    throw new LedgerInputError(`${field} must be a plain object`);
  }
}

function own(input, key, fallback) {
  const value = Object.hasOwn(input, key) ? input[key] : undefined;
  return value === undefined ? fallback : value;
}

function label(value, field) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new LedgerInputError(`${field} must be a non-empty string`);
  }
  return value.trim();
}

function timestamp(value, field) {
  if (!Number.isFinite(value)) {
    throw new LedgerInputError(`${field} must be a finite number`);
  }
  return value;
}

export function normalizeLedgerEntry(entry) {
  checkRecord(entry, 'entry');
  const id = own(entry, 'id');
  const tags = own(entry, 'tags', []);
  const text = own(entry, 'text', '');
  if (!Array.isArray(tags)) throw new LedgerInputError('tags must be an array');
  if (typeof text !== 'string') throw new LedgerInputError('text must be a string');

  const uniqueTags = new Set();
  for (const tag of tags) uniqueTags.add(label(tag, 'tag'));

  return Object.freeze({
    id: Number.isSafeInteger(id) ? id : label(id, 'id'),
    ts: timestamp(own(entry, 'ts'), 'ts'),
    status: label(own(entry, 'status'), 'status'),
    kind: label(own(entry, 'kind'), 'kind'),
    actor: label(own(entry, 'actor'), 'actor'),
    tags: Object.freeze([...uniqueTags]),
    text,
  });
}

function addSlot(index, key, slot) {
  let bucket = index.get(key);
  if (!bucket) {
    bucket = new Set();
    index.set(key, bucket);
  }
  bucket.add(slot);
}

function removeSlot(index, key, slot) {
  const bucket = index.get(key);
  bucket.delete(slot);
  if (bucket.size === 0) index.delete(key);
}

function newWindow() {
  return {
    slots: [], byId: new Map(), head: 0, evictedTotal: 0, clock: 0,
    indexes: Object.fromEntries(dimensions.map(name => [name, new Map()])),
    cursorKey: randomBytes(32),
  };
}

function updateIndexes(indexes, entry, slot, update) {
  update(indexes.status, entry.status, slot);
  update(indexes.kind, entry.kind, slot);
  update(indexes.actor, entry.actor, slot);
  for (const tag of entry.tags) update(indexes.tags, tag, slot);
}

function parseQuery(options, cursorMode) {
  checkRecord(options, 'query');
  for (const field of Object.keys(options)) {
    if (!queryFields.has(field) && field !== (cursorMode ? 'cursor' : 'offset')) {
      throw new TypeError(`Invalid query field: ${field}`);
    }
  }
  const {
    status, kind, actor, tag, keyword = '', fromTs, toTs,
    order = 'desc', limit = 50, offset = 0, cursor = null,
  } = { __proto__: null, ...options };
  if (order !== 'desc' && order !== 'asc') throw new TypeError('order must be desc or asc');
  if (!Number.isSafeInteger(limit) || limit < (cursorMode ? 1 : 0)) throw new RangeError('Invalid limit');
  if (!Number.isSafeInteger(offset) || offset < 0) throw new RangeError('Invalid offset');
  if (typeof keyword !== 'string') throw new TypeError('keyword must be a string');
  const needle = keyword.trim().toLowerCase();
  const start = fromTs === undefined ? -Infinity : timestamp(fromTs, 'fromTs');
  const end = toTs === undefined ? Infinity : timestamp(toTs, 'toTs');
  const filters = { status, kind, actor, tags: tag };
  for (const name of dimensions) {
    if (filters[name] !== undefined) filters[name] = label(filters[name], name);
  }
  return { filters, needle, start, end, order, limit, offset, cursor };
}

// 只保存实例密钥。游标绑定筛选条件及方向，不需要缓存每次翻页的结果。
function signCursor(key, context, body) {
  return createHmac('sha256', key).update(body).update('.').update(context).digest('base64url');
}

function encodeCursor(key, context, last, fence) {
  const body = Buffer.from(JSON.stringify([last.entry.ts, last.seq, fence])).toString('base64url');
  return `${body}.${signCursor(key, context, body)}`;
}

function decodeCursor(key, context, token) {
  const parts = typeof token === 'string' && /^([\w-]{1,128})\.([\w-]{43})$/.exec(token);
  if (!parts || !timingSafeEqual(Buffer.from(parts[2]), Buffer.from(signCursor(key, context, parts[1])))) {
    throw new TypeError('Invalid cursor: malformed, modified, expired or mismatched query');
  }
  const [ts, seq, fence] = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
  return { ts, seq, fence };
}

function makeSnapshot(maxEntries, evictedTotal, entries) {
  const data = { version: snapshotVersion, maxEntries, evictedTotal, entries: Object.freeze(entries) };
  const checksum = createHash('sha256').update(JSON.stringify(data)).digest('hex');
  return Object.freeze({ ...data, checksum });
}

// 按码点追加，既不截断代理对，也不把控制字符的转义序列截成两半。
function titleText(text, limit) {
  let result = '';
  for (const char of text) {
    let part = char;
    if (/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(char)) {
      const hex = char.codePointAt(0).toString(16);
      part = hex.length > 4 ? `\\u{${hex}}` : `\\u${hex.padStart(4, '0')}`;
    }
    if (result.length + part.length > limit) return `${result}…`;
    result += part;
  }
  return result;
}

export function formatLedgerQuerySummary(result) {
  checkRecord(result, 'result');
  const items = own(result, 'items');
  if (Array.isArray(items)) {
    const total = own(result, 'total');
    if (!Number.isSafeInteger(total) || total < items.length) throw new TypeError('Invalid query total');
    const text = items.length ? own(items[0], 'text', '') : '';
    if (typeof text !== 'string') throw new TypeError('Invalid query text');
    const summary = `共 ${total} 条 · 本页 ${items.length} 条`;
    return text ? `${summary} · ${titleText(text, 48)}` : summary;
  }

  const sizes = {};
  let total = 0;
  let topStatus = '';
  let topCount = 0;
  for (const name of dimensions) {
    const counts = own(result, name);
    checkRecord(counts, name);
    const keys = Object.keys(counts);
    sizes[name] = keys.length;
    for (const key of keys) {
      const count = counts[key];
      if (!Number.isSafeInteger(count) || count < 1) throw new TypeError('Invalid facet count');
      if (name === 'status') {
        total += count;
        if (count > topCount) {
          topCount = count;
          topStatus = key;
        }
      }
    }
  }
  const example = topStatus ? `（最多：${titleText(topStatus, 20)}）` : '';
  return `共 ${total} 条 · 状态 ${sizes.status} 种${example} · 类型 ${sizes.kind} 种`
    + ` · 操作者 ${sizes.actor} 位 · 标签 ${sizes.tags} 个`;
}

export function createLedgerQueryIndex(options = {}) {
  checkRecord(options, 'options');
  const maxEntries = own(options, 'maxEntries', 5000);
  const onDuplicate = own(options, 'onDuplicate', 'reject');
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) {
    throw new RangeError('maxEntries must be a positive safe integer');
  }
  if (onDuplicate !== 'reject' && onDuplicate !== 'overwrite') {
    throw new TypeError('onDuplicate must be reject or overwrite');
  }

  // 填满前顺序扩展，填满后 head 指向下一次复用的最旧槽位。
  let state = newWindow();

  function write(target, entry, policy) {
    const { slots, byId, indexes } = target;
    let slot = byId.get(entry.id);
    const overwrite = slot !== undefined;
    if (overwrite && policy === 'reject') throw new LedgerInputError('Duplicate ledger id');
    const searchText = entry.text.toLowerCase();
    if (!overwrite) {
      if (slots.length < maxEntries) {
        slot = slots.length;
      } else {
        slot = target.head;
        target.head = (target.head + 1) % maxEntries;
        target.evictedTotal++;
      }
    }

    const previous = slots[slot];
    if (previous) {
      updateIndexes(indexes, previous.entry, slot, removeSlot);
      byId.delete(previous.entry.id);
    }
    // seq 只取决于初次写入，覆盖不移动 FIFO。时间戳变动则产生新的排序键版本。
    const now = ++target.clock;
    const seq = overwrite ? previous.seq : now;
    const keySince = overwrite && previous.entry.ts === entry.ts ? previous.keySince : now;
    slots[slot] = { entry, searchText, seq, keySince };
    byId.set(entry.id, slot);
    updateIndexes(indexes, entry, slot, addSlot);
    return entry;
  }

  function append(input) {
    const entry = normalizeLedgerEntry(input);
    return write(state, entry, onDuplicate);
  }

  function appendBatch(entries) {
    if (!Array.isArray(entries)) throw new TypeError('entries must be an array');
    const before = state.evictedTotal;
    let added = 0;
    let skipped = 0;
    for (const input of entries) {
      try {
        append(input);
        added++;
      } catch (error) {
        if (!(error instanceof LedgerInputError)) throw error;
        skipped++;
      }
    }
    return { added, evicted: state.evictedTotal - before, skipped };
  }

  function select(options, cursorMode) {
    const { filters, needle, start, end, order, limit, offset, cursor } = parseQuery(options, cursorMode);
    const { slots, indexes, cursorKey, clock } = state;
    const direction = order === 'asc' ? 1 : -1;
    const context = cursorMode && JSON.stringify([filters, needle, start, end, order]);
    const after = cursor === null ? null : decodeCursor(cursorKey, context, cursor);
    const fence = after?.fence ?? clock;
    const buckets = [];
    for (const name of dimensions) {
      if (filters[name] !== undefined) {
        buckets.push(indexes[name].get(filters[name]) ?? emptyBucket);
      }
    }
    // 从最小集合出发，逐个检查其他集合，无需复制或物化中间交集。
    buckets.sort((a, b) => a.size - b.size);
    const matches = [];
    candidates: for (const slot of buckets[0] ?? slots.keys()) {
      for (let i = 1; i < buckets.length; i++) {
        if (!buckets[i].has(slot)) continue candidates;
      }
      const record = slots[slot];
      const ts = record.entry.ts;
      if (ts < start || ts > end || record.keySince > fence) continue;
      if (after && direction * (ts - after.ts || record.seq - after.seq) <= 0) continue;
      if (needle && !record.searchText.includes(needle)) continue;
      matches.push(record);
    }

    const total = matches.length;
    if (limit > 0 && offset < total) {
      matches.sort((a, b) => direction * (a.entry.ts - b.entry.ts || a.seq - b.seq));
    }
    const items = Object.freeze(matches.slice(offset, offset + limit).map(record => record.entry));
    const hasMore = offset + items.length < total;
    if (cursorMode) {
      const nextCursor = hasMore ? encodeCursor(cursorKey, context, matches[limit - 1], fence) : null;
      return Object.freeze({ items, nextCursor, hasMore, limit });
    }
    return Object.freeze({ items, total, limit, offset, hasMore });
  }

  function query(options = {}) {
    return select(options, false);
  }

  function queryCursor(options = {}) {
    return select(options, true);
  }

  function facets() {
    const result = {};
    for (const name of dimensions) {
      const counts = Object.create(null);
      for (const [key, bucket] of state.indexes[name]) counts[key] = bucket.size;
      result[name] = Object.freeze(counts);
    }
    return Object.freeze(result);
  }

  function stats() {
    const { slots, indexes, evictedTotal } = state;
    const indexKeys = Object.fromEntries(dimensions.map(name => [name, indexes[name].size]));
    return Object.freeze({
      size: slots.length, maxEntries, evictedTotal, indexKeys: Object.freeze(indexKeys),
    });
  }

  function clear() {
    state = newWindow();
  }

  function exportSnapshot() {
    const { slots, head, evictedTotal } = state;
    const entries = [];
    for (let i = 0; i < slots.length; i++) {
      entries.push(normalizeLedgerEntry(slots[(head + i) % slots.length].entry));
    }
    return makeSnapshot(maxEntries, evictedTotal, entries);
  }

  function importSnapshot(snap) {
    checkRecord(snap, 'snapshot');
    if (own(snap, 'version') !== snapshotVersion) throw new TypeError('Unsupported snapshot version');
    const capacity = own(snap, 'maxEntries');
    const evicted = own(snap, 'evictedTotal');
    const entries = own(snap, 'entries');
    if (!Number.isSafeInteger(capacity) || capacity < 1 || !Number.isSafeInteger(evicted)
      || evicted < 0 || !Array.isArray(entries)) throw new TypeError('Invalid snapshot metadata');
    if (entries.length > capacity || entries.length > maxEntries) {
      throw new RangeError('Snapshot exceeds maxEntries');
    }

    // 在独立窗口中重建。任何校验失败都不会清空原数据或使原游标失效。
    const next = newWindow();
    next.evictedTotal = evicted;
    const normalized = [];
    for (let i = 0; i < entries.length; i++) {
      try {
        const entry = normalizeLedgerEntry(own(entries, i));
        normalized.push(write(next, entry, 'reject'));
      } catch (error) {
        if (!(error instanceof LedgerInputError)) throw error;
        throw new TypeError(`Invalid snapshot entry ${i}: ${error.message}`, { cause: error });
      }
    }
    // 同时校验完整字段、规范化形式、FIFO 顺序和内容校验和。
    if (!isDeepStrictEqual(snap, makeSnapshot(capacity, evicted, normalized))) {
      throw new TypeError('Invalid snapshot structure or checksum');
    }
    state = next;
  }

  return { append, appendBatch, query, queryCursor, facets, clear, stats, exportSnapshot, importSnapshot };
}
