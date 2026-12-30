import { createHash } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import zlib from 'node:zlib';

function copySummary(session) {
  const copy = { ...session };
  if (session.counts != null) copy.counts = { ...session.counts };
  return copy;
}

function sameRoot(a, b) {
  return a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs &&
    a.dev === b.dev && a.ino === b.ino && a.nlink === b.nlink && a.size === b.size;
}

function markRecent(cache, key, value) {
  if (cache.size <= 1) return;
  cache.delete(key);
  cache.set(key, value);
}

function createListCache({ readDir, ttlMs = 2000, maxRoots = 16 }, copyList) {
  if (typeof readDir !== 'function') throw new TypeError('readDir must be a function');
  if (!Number.isFinite(ttlMs) || ttlMs < 0) throw new RangeError('ttlMs must be finite and non-negative');
  if (!Number.isSafeInteger(maxRoots) || maxRoots < 1) throw new RangeError('maxRoots must be a positive integer');

  const roots = new Map(); // Insertion order: least recently used first.
  let hits = 0, misses = 0, invalidations = 0, lastBuildMs = 0;

  function list(rootPath, opts = {}) {
    const root = resolve(rootPath);
    const start = performance.now();
    const current = statSync(root, { throwIfNoEntry: false });
    const cached = roots.get(root);
    if (!opts.forceFresh && cached && current?.isDirectory() &&
        start - cached.builtAt < ttlMs && sameRoot(current, cached.rootStat)) {
      hits++;
      markRecent(roots, root, cached);
      return copyList(cached.items);
    }

    misses++;
    roots.delete(root);
    if (!current?.isDirectory()) return [];

    const items = readDir(root, opts);
    if (!Array.isArray(items)) throw new TypeError('readDir must return an array');

    // Keep the pre-scan stamp: changes during the scan invalidate the next read.
    const builtAt = performance.now();
    const result = copyList(items);
    lastBuildMs = builtAt - start;
    roots.set(root, { rootStat: current, builtAt, items });
    if (roots.size > maxRoots) roots.delete(roots.keys().next().value);
    return result;
  }

  function invalidate(rootPath) {
    if (rootPath === undefined) roots.clear();
    else roots.delete(resolve(rootPath));
    invalidations++;
  }

  function stats() {
    return { hits, misses, invalidations, lastBuildMs, entryCount: roots.size };
  }

  return { list, invalidate, stats };
}

/** readDir(root) synchronously builds an array of structured-cloneable records. */
export function createDirListCache(options) {
  return createListCache(options, structuredClone);
}

/** summarizeSession(dir, id) returns a synchronous summary, or null to skip it. */
export function createSessionIndexCache({ summarizeSession, idPattern = /.+/, ttlMs, maxRoots }) {
  if (typeof summarizeSession !== 'function') throw new TypeError('summarizeSession must be a function');
  if (!(idPattern instanceof RegExp)) throw new TypeError('idPattern must be a RegExp');
  const pattern = new RegExp(idPattern);

  function readDir(root, { onInspect }) {
    const sessions = [];
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      pattern.lastIndex = 0;
      const id = entry.name;
      if (!pattern.test(id)) continue;
      const dir = join(root, id);
      onInspect?.(dir, id);
      const summary = summarizeSession(dir, id);
      if (summary != null) sessions.push(summary);
    }
    return sessions;
  }

  return createListCache({ readDir, ttlMs, maxRoots }, sessions => sessions.map(copySummary));
}

function requestedTime({ requestedAt }) {
  const ms = Number(requestedAt);
  if (Number.isFinite(ms)) return ms;
  const parsed = Date.parse(requestedAt);
  return Number.isNaN(parsed) ? Infinity : parsed;
}

export function listPendingApprovalsFast(sessions, readPendingForSession) {
  const pending = [];
  let readStores = 0;
  for (const s of sessions) {
    if (!(Number(s?.pendingApprovals) > 0)) continue;
    readStores++;
    for (const item of readPendingForSession(s) ?? []) {
      pending.push({ sessionId: s.id, sessionDir: s.dir, objective: s.objective, ...item });
    }
  }
  pending.sort((a, b) => requestedTime(a) - requestedTime(b));
  return { pending, stats: { scannedSessions: sessions.length, readStores } };
}

function queryParams(input) {
  if (input instanceof URL) return input.searchParams;
  if (input instanceof URLSearchParams) return input;
  if (typeof input === 'string') {
    const path = input.split('#', 1)[0];
    return new URLSearchParams(path.slice(path.indexOf('?') + 1));
  }
  return new URLSearchParams(input);
}

function readInteger(params, key) {
  const values = params.getAll(key);
  if (values.length !== 1 || !/^\d+$/.test(values[0])) return null;
  const n = Number(values[0]);
  return Number.isSafeInteger(n) ? n : null;
}

export function parsePagination(urlOrParams, { defaultLimit = null, maxLimit = 500 } = {}) {
  const params = queryParams(urlOrParams);
  const full = { paginated: false, offset: 0, limit: null };
  if (!params.has('limit')) return full;
  const valid = n => Number.isSafeInteger(n) && n > 0 && n <= maxLimit;
  const requested = readInteger(params, 'limit');
  const limit = valid(requested) ? requested : defaultLimit;
  if (!valid(limit)) return full;
  return { paginated: true, offset: readInteger(params, 'offset') ?? 0, limit };
}

export function applyPagination(items, page) {
  const total = items.length;
  if (!page?.paginated) return { items, total, offset: 0, limit: null, hasMore: false };
  const { offset, limit } = page;
  const end = offset + limit;
  return { items: items.slice(offset, end), total, offset, limit, hasMore: end < total };
}

export function computeWeakEtag(bufOrString) {
  const bytes = Buffer.isBuffer(bufOrString) ? bufOrString : Buffer.from(bufOrString);
  const hash = createHash('sha1').update(bytes).digest('hex').slice(0, 16);
  return `W/"${bytes.length}-${hash}"`;
}

function matchesEtag(header, etag) {
  if (!header) return false;
  if (header === etag || header === '*') return true;
  // Commas inside an opaque tag (e.g. "a,*,b") are not list separators.
  const value = String(header);
  let start = 0, quoted = false;
  for (let i = 0; i <= value.length; i++) {
    if (value[i] === '"') quoted = !quoted;
    if (i !== value.length && (quoted || value[i] !== ',')) continue;
    const token = value.slice(start, i).trim();
    if (token === '*' || token === etag) return true;
    start = i + 1;
  }
  return false;
}

function acceptsGzip(header) {
  return String(header ?? '').split(',').some(value => {
    const match = /^\s*gzip\s*(?:;\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/i.exec(value);
    return match != null && (match[1] === undefined || Number(match[1]) > 0);
  });
}

const GZIP_MAX_ENTRIES = 32;
const GZIP_MAX_ENTRY_BYTES = 2 * 1024 * 1024;
const gzipCache = new Map();
let gzipHits = 0, gzipMisses = 0, gzipEvictions = 0, gzipOversized = 0;

export function clearGzipCache() {
  gzipCache.clear();
  gzipHits = gzipMisses = gzipEvictions = gzipOversized = 0;
}

export function getGzipCacheStats() {
  let cachedBytes = 0;
  for (const body of gzipCache.values()) cachedBytes += body.length;
  return {
    hits: gzipHits, misses: gzipMisses, evictions: gzipEvictions, oversized: gzipOversized,
    entryCount: gzipCache.size, cachedBytes,
    maxEntries: GZIP_MAX_ENTRIES, maxEntryBytes: GZIP_MAX_ENTRY_BYTES,
  };
}

function gzipBody(raw, tag) {
  if (tag) {
    const cached = gzipCache.get(tag);
    if (cached) {
      gzipHits++;
      markRecent(gzipCache, tag, cached);
      return cached;
    }
    gzipMisses++;
  }

  const compressed = zlib.gzipSync(raw, { level: 6 });
  if (!tag) return compressed;
  // Skip both large JSON documents and gzip output that expands past the cap.
  if (raw.length > GZIP_MAX_ENTRY_BYTES || compressed.length > GZIP_MAX_ENTRY_BYTES) {
    gzipOversized++;
    return compressed;
  }
  gzipCache.set(tag, compressed);
  if (gzipCache.size > GZIP_MAX_ENTRIES) {
    gzipCache.delete(gzipCache.keys().next().value);
    gzipEvictions++;
  }
  return compressed;
}

function unavailable(req, res) {
  return !res || res.headersSent || res.destroyed || res.closed || res.writableEnded ||
    res.writableFinished || res.socket?.destroyed || req?.socket?.destroyed;
}

const closedWriteErrors = new Set([
  'ERR_HTTP_HEADERS_SENT', 'ERR_STREAM_WRITE_AFTER_END', 'ERR_STREAM_DESTROYED', 'ECONNRESET', 'EPIPE',
]);

/** Returns false when the response cannot be written, true after calling end(). */
export function sendJsonOptimized(req, res, status, payload, {
  cacheControl = 'no-store', etag = false, gzipMinBytes = 1024, extraHeaders = {},
} = {}) {
  if (unavailable(req, res)) return false;
  const raw = Buffer.from(JSON.stringify(payload));
  const headers = { 'cache-control': cacheControl, 'content-type': 'application/json; charset=utf-8' };
  for (const [name, value] of Object.entries(extraHeaders)) {
    const key = name.toLowerCase();
    if (!['content-length', 'content-encoding', 'transfer-encoding', 'etag'].includes(key)) {
      headers[key] = value;
    }
  }

  const compressible = raw.length >= gzipMinBytes;
  if (compressible) {
    // Identity and 304 responses must vary on the same request header as gzip.
    const vary = [res.getHeader?.('vary'), headers.vary].filter(Boolean).join(', ');
    const fields = vary.split(',').map(s => s.trim()).filter(Boolean);
    if (!fields.some(s => s === '*' || s.toLowerCase() === 'accept-encoding')) {
      fields.push('Accept-Encoding');
    }
    headers.vary = fields.join(', ');
  }

  let body = raw;
  if (etag === true) {
    headers.etag = computeWeakEtag(raw);
    if (matchesEtag(req?.headers?.['if-none-match'], headers.etag)) status = 304;
  }
  if (status === 304 || status === 204) {
    body = undefined;
  } else {
    if (compressible && acceptsGzip(req?.headers?.['accept-encoding'])) {
      body = gzipBody(raw, headers.etag);
      headers['content-encoding'] = 'gzip';
    }
    headers['content-length'] = body.length;
    if (req?.method === 'HEAD') body = undefined;
  }

  if (unavailable(req, res)) return false;
  try {
    res.writeHead(status, headers);
    res.end(body);
    return true;
  } catch (error) {
    if (res.destroyed || res.socket?.destroyed || closedWriteErrors.has(error.code)) return false;
    throw error;
  }
}
