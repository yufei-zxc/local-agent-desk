import { createHash } from 'node:crypto';
import { isDate } from 'node:util/types';
import { gzipSync } from 'node:zlib';

export const DEFAULT_VOLATILE_KEYS = Object.freeze([
  'at', 'now', 'generatedAt', 'timestamp', 'serverTime', 'snapshotAt', 'checkedAt',
]);

const MIN_GZIP_BYTES = 1024;

function checkLimit(name, value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative safe integer`);
  }
}

// 直接生成规范 JSON 文本，避免数值形式的键被 JS 再次按数值排序。
export function canonicalizeForHash(value, {
  volatileKeys = DEFAULT_VOLATILE_KEYS, maxDepth = 20,
} = {}) {
  checkLimit('maxDepth', maxDepth);
  const skip = volatileKeys instanceof Set ? volatileKeys : new Set(volatileKeys);
  const ancestors = new WeakSet();

  function visit(node, key, depth) {
    if (depth > maxDepth) throw new RangeError(`Exceeded maxDepth (${maxDepth})`);
    if (node !== null && typeof node === 'object') {
      // 只读取自有转换方法；日期单独处理，避免触发普通对象原型上的访问器。
      if (Object.hasOwn(node, 'toJSON')) {
        const convert = node.toJSON;
        if (typeof convert === 'function') node = convert.call(node, key);
      } else if (isDate(node)) {
        node = Date.prototype.toJSON.call(node);
      }
    }
    if (node === null || typeof node !== 'object') return JSON.stringify(node);
    if (ancestors.has(node)) throw new TypeError('Circular reference in JSON payload');
    ancestors.add(node);

    const parts = [];
    const array = Array.isArray(node);
    if (array) {
      for (let i = 0; i < node.length; i++) {
        const item = Object.hasOwn(node, i) ? node[i] : undefined;
        parts.push(visit(item, String(i), depth + 1) ?? 'null');
      }
    } else {
      for (const name of Object.keys(node).sort()) {
        if (skip.has(name)) continue;
        const part = visit(node[name], name, depth + 1);
        if (part !== undefined) parts.push(`${JSON.stringify(name)}:${part}`);
      }
    }

    ancestors.delete(node);
    return array ? `[${parts.join(',')}]` : `{${parts.join(',')}}`;
  }

  return visit(value, '', 0) ?? 'null';
}

export function computeStableEtag(value, { weak = true, volatileKeys, maxDepth } = {}) {
  const text = canonicalizeForHash(value, { volatileKeys, maxDepth });
  const digest = createHash('sha256').update(text).digest('hex').slice(0, 16);
  return `${weak ? 'W/' : ''}"${Buffer.byteLength(text)}-${digest}"`;
}

export function matchesIfNoneMatch(headerValue, etag) {
  if (typeof headerValue !== 'string' || typeof etag !== 'string') return false;

  // RFC 9110：引号内的逗号属于标签，W/ 区分大小写，OWS 仅含空格与制表符。
  const tag = /[ \t]*(?:W\/)?("[\x21\x23-\x7e\x80-\xff]*")[ \t]*/y;
  const target = tag.exec(etag);
  if (!target || tag.lastIndex !== etag.length) return false;
  if (/^[ \t]*\*[ \t]*$/.test(headerValue)) return true;

  let found = false;
  let i = 0;
  while (i < headerValue.length) {
    // HTTP 列表允许接收方忽略空元素，但非空元素必须全部合法。
    if (headerValue[i] === ',' || headerValue[i] === ' ' || headerValue[i] === '\t') {
      i++;
      continue;
    }
    tag.lastIndex = i;
    const item = tag.exec(headerValue);
    if (!item) return false;
    if (item[1] === target[1]) found = true;
    i = tag.lastIndex;
    if (i < headerValue.length && headerValue[i] !== ',') return false;
  }
  return found;
}

function acceptsGzip(header) {
  if (!header || typeof header !== 'string') return false;
  const weights = new Map();
  const qvalue = /^;[ \t]*q[ \t]*=[ \t]*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)[ \t]*$/;
  for (const item of header.toLowerCase().split(',')) {
    const token = /^[ \t]*(gzip|x-gzip|identity|\*)[ \t]*(;.*)?$/.exec(item);
    if (!token) continue;
    const coding = token[1] === 'x-gzip' ? 'gzip' : token[1];
    // 显式但不合法的权重按 0 处理，不能由通配符重新启用。
    const q = token[2] ? Number(qvalue.exec(token[2])?.[1] ?? 0) : 1;
    weights.set(coding, Math.max(weights.get(coding) ?? 0, q));
  }
  const quality = weights.get('gzip') ?? weights.get('*') ?? 0;
  return quality > 0 && quality >= (weights.get('identity') ?? 0);
}

function entryBytes(entry) {
  return entry.raw.length + (entry.gzip?.length ?? 0);
}

export function createStableJsonResponder({
  maxEntries = 64, maxBytes = 2097152, volatileKeys = DEFAULT_VOLATILE_KEYS,
} = {}) {
  checkLimit('maxEntries', maxEntries);
  checkLimit('maxBytes', maxBytes);
  const keys = new Set(volatileKeys);
  const cache = new Map();
  let bytes = 0, hits304 = 0, hits200 = 0, misses = 0, evictions = 0;

  function remove(key) {
    bytes -= entryBytes(cache.get(key));
    cache.delete(key);
  }

  // Map 首项是最久未用的快照。更新压缩版本时也要重新核算总字节数。
  function remember(key, entry) {
    if (cache.has(key)) remove(key);
    const size = entryBytes(entry);
    if (maxEntries === 0 || size > maxBytes) return;
    while (cache.size >= maxEntries || bytes + size > maxBytes) {
      remove(cache.keys().next().value);
      evictions++;
    }
    cache.set(key, entry);
    bytes += size;
  }

  function prepare(payload, { acceptEncoding = '', ifNoneMatch = '', cacheKey = '' } = {}) {
    const etag = computeStableEtag(payload, { volatileKeys: keys });
    const key = cacheKey === '' ? etag : `key:${cacheKey}`;
    const cached = cache.get(key);
    const hit = cached?.etag === etag;

    if (matchesIfNoneMatch(ifNoneMatch, etag)) {
      if (hit) remember(key, cached);
      hits304++;
      return { status: 304, etag, encoding: null, body: null, rawBytes: 0, wireBytes: 0, hit: true };
    }

    let entry = hit ? cached : { etag, raw: Buffer.from(JSON.stringify(payload) ?? 'null') };
    const rawBytes = entry.raw.length;
    let compressed;
    if (rawBytes >= MIN_GZIP_BYTES && acceptsGzip(acceptEncoding)) {
      compressed = entry.gzip;
      if (compressed === undefined) {
        const candidate = gzipSync(entry.raw);
        // null 表示压缩无收益；若双版本放不下，仍可保留原文。
        compressed = candidate.length < rawBytes ? candidate : null;
        if (!compressed || rawBytes + compressed.length <= maxBytes) {
          entry = { ...entry, gzip: compressed };
        }
      }
    }

    remember(key, entry);
    if (hit) hits200++;
    else misses++;
    const wire = compressed ?? entry.raw;
    return {
      status: 200, etag, encoding: compressed ? 'gzip' : 'identity',
      body: Buffer.from(wire), rawBytes, wireBytes: wire.length, hit,
    };
  }

  function clear() {
    cache.clear();
    bytes = hits304 = hits200 = misses = evictions = 0;
  }

  function stats() {
    return { entries: cache.size, bytes, hits304, hits200, misses, evictions };
  }

  function hitRate() {
    const hits = hits200 + hits304;
    const total = hits + misses;
    return total === 0 ? 0 : hits / total;
  }

  return { prepare, clear, stats, hitRate };
}

const defaultResponder = createStableJsonResponder();

export function sendStableJson(req, res, payload, {
  status = 200, responder = defaultResponder, cacheKey = '', cacheControl = 'no-cache',
} = {}) {
  const result = responder.prepare(payload, {
    cacheKey,
    acceptEncoding: req.headers['accept-encoding'],
    ifNoneMatch: status === 200 ? req.headers['if-none-match'] : '',
  });
  res.statusCode = result.status === 304 ? 304 : status;
  res.setHeader('ETag', result.etag);
  res.setHeader('Cache-Control', cacheControl);

  const vary = String(res.getHeader?.('Vary') ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (!vary.some(name => name === '*' || name.toLowerCase() === 'accept-encoding')) {
    vary.push('Accept-Encoding');
  }
  res.setHeader('Vary', vary.join(', '));

  if (res.statusCode === 304 || res.statusCode === 204 || res.statusCode === 205) {
    res.removeHeader?.('Content-Type');
    res.removeHeader?.('Content-Length');
    res.removeHeader?.('Content-Encoding');
    return res.end();
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', result.wireBytes);
  if (result.encoding === 'gzip') res.setHeader('Content-Encoding', 'gzip');
  else res.removeHeader?.('Content-Encoding');
  return req.method === 'HEAD' ? res.end() : res.end(result.body);
}
