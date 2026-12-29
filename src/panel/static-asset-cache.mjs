import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import zlib from 'node:zlib';

const BINARY = 'application/octet-stream';
const TEXT = 'text/plain; charset=utf-8';
const JS = 'text/javascript; charset=utf-8';
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': JS,
  '.mjs': JS,
  '.cjs': JS,
  '.json': 'application/json',
  '.map': 'application/json',
  '.txt': TEXT,
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.pdf': 'application/pdf',
};

// Keep explicit zeroes: gzip;q=0 takes precedence over a wildcard.
export function parseAcceptEncoding(header) {
  const weights = new Map();
  for (const item of String(header ?? '').split(',')) {
    const [name, ...params] = item.split(';');
    const coding = name.trim().toLowerCase();
    if (!coding) continue;

    let q = 1;
    for (const param of params) {
      const match = /^\s*q\s*=\s*(.*?)\s*$/i.exec(param);
      if (!match) continue;
      q = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?|\.\d{1,3})$/.test(match[1])
        ? Number(match[1]) : 0;
      break;
    }
    weights.set(coding, q);
  }
  return weights;
}

function prefersGzip(header) {
  const weights = parseAcceptEncoding(header);
  const q = weights.get('gzip') ?? weights.get('*') ?? 0;
  return q > 0 && q >= (weights.get('identity') ?? 0);
}

export function matchesIfNoneMatch(header, etag) {
  if (!header) return false;
  const expected = etag.replace(/^W\//, '');
  // A comma inside an opaque tag belongs to the tag, not the list syntax.
  const tags = String(header).matchAll(/(?:^|,)\s*(\*|(?:W\/)?"[^"]*")\s*(?=,|$)/g);
  for (const [, tag] of tags) {
    if (tag === '*' || tag.replace(/^W\//, '') === expected) return true;
  }
  return false;
}

export function isCompressibleType(contentType) {
  const type = (contentType ?? '').split(';', 1)[0].trim().toLowerCase();
  return type.startsWith('text/') || type === 'application/json'
    || type === 'application/javascript' || type === 'image/svg+xml';
}

export function computeEtag(buffer) {
  const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 32);
  return `W/"${buffer.length.toString(16)}-${hash}"`;
}

function varyByEncoding(res) {
  const vary = String(res.getHeader('Vary') ?? '');
  if (!vary.split(',').some(value => /^(?:\*|accept-encoding)$/i.test(value.trim()))) {
    res.setHeader('Vary', vary ? `${vary}, Accept-Encoding` : 'Accept-Encoding');
  }
}

function sameVersion(a, b) {
  return a.mtimeMs === b.mtimeMs && a.size === b.size;
}

async function statFile(key) {
  const info = await fs.stat(key);
  if (!info.isFile()) {
    throw Object.assign(new Error(`Not a regular file: ${key}`), {
      code: info.isDirectory() ? 'EISDIR' : 'ENOTFILE', path: key,
    });
  }
  return info;
}

function makeEntry(raw, contentType, mtimeMs, compressed) {
  const gzip = compressed && compressed.length < raw.length ? compressed : null;
  return {
    raw, gzip, etag: computeEtag(raw), contentType, mtimeMs, size: raw.length,
    cacheBytes: raw.length + (gzip?.length ?? 0),
    lastModified: mtimeMs === null ? null : new Date(mtimeMs).toUTCString(),
  };
}

function notModified(req, entry) {
  const tags = req.headers['if-none-match'];
  // Even an empty or non-matching If-None-Match precludes the date fallback.
  if (tags !== undefined) return matchesIfNoneMatch(tags, entry.etag);
  const since = req.headers['if-modified-since'];
  if (!since || entry.mtimeMs === null || (req.method !== 'GET' && req.method !== 'HEAD')) return false;
  return Math.floor(entry.mtimeMs / 1000) * 1000 <= Date.parse(since);
}

export function createStaticAssetCache({
  maxEntries = 64,
  maxBytes = 16 * 1024 * 1024,
  minGzipBytes = 1024,
  gzipLevel = 6,
  cacheControl: defaultCacheControl = 'no-cache',
} = {}) {
  for (const [name, value] of Object.entries({ maxEntries, maxBytes, minGzipBytes })) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new RangeError(`${name} must be a non-negative safe integer`);
    }
  }
  if (!Number.isInteger(gzipLevel) || gzipLevel < -1 || gzipLevel > 9) {
    throw new RangeError('gzipLevel must be an integer from -1 to 9');
  }

  const cache = new Map();
  const inFlight = new Map();
  let cachedBytes = 0;
  const stats = {
    hits: 0, misses: 0, coalesced: 0, revalidations304: 0,
    gzipServed: 0, identityServed: 0, bytesSaved: 0,
  };

  function remove(key) {
    const entry = cache.get(key);
    if (entry) {
      cachedBytes -= entry.cacheBytes;
      cache.delete(key);
    }
  }

  function lookup(key, isFresh) {
    const entry = cache.get(key);
    if (!entry) return;
    if (!isFresh(entry)) {
      remove(key);
      return;
    }
    // Map iteration order is least to most recently used.
    cache.delete(key);
    cache.set(key, entry);
    return entry;
  }

  function store(key, entry) {
    remove(key);
    if (maxEntries > 0 && entry.cacheBytes <= maxBytes) {
      cache.set(key, entry);
      cachedBytes += entry.cacheBytes;
      while (cache.size > maxEntries || cachedBytes > maxBytes) {
        remove(cache.keys().next().value);
      }
    }
  }

  function canCompress(raw, contentType) {
    return raw.length >= minGzipBytes && isCompressibleType(contentType);
  }

  function send(req, res, entry, cacheHit, cacheControl, contentType = entry.contentType) {
    const useGzip = entry.gzip !== null && isCompressibleType(contentType)
      && prefersGzip(req.headers['accept-encoding']);
    const body = useGzip ? entry.gzip : entry.raw;
    const result = {
      status: 200, encoding: useGzip ? 'gzip' : 'identity',
      bytesSent: 0, rawBytes: entry.size, cacheHit,
    };
    stats[cacheHit ? 'hits' : 'misses']++;
    res.setHeader('ETag', entry.etag);
    if (entry.lastModified !== null) res.setHeader('Last-Modified', entry.lastModified);
    res.setHeader('Cache-Control', cacheControl);
    varyByEncoding(res);

    if (notModified(req, entry)) {
      stats.revalidations304++;
      result.status = res.statusCode = 304;
      res.end();
      return result;
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(body.length));
    if (useGzip) res.setHeader('Content-Encoding', 'gzip');
    if (req.method === 'HEAD') {
      res.end();
    } else {
      stats[useGzip ? 'gzipServed' : 'identityServed']++;
      stats.bytesSaved += entry.size - body.length;
      result.bytesSent = body.length;
      res.end(body);
    }
    return result;
  }

  async function loadFile(key, flight) {
    try {
      const raw = await fs.readFile(key);
      // A write between stat and read must not associate new bytes with an old validator.
      if (raw.length !== flight.size || !sameVersion(flight, await statFile(key))) return null;
      let compressed;
      if (canCompress(raw, flight.contentType)) {
        compressed = await new Promise((resolve, reject) => {
          zlib.gzip(raw, { level: gzipLevel }, (error, data) => error ? reject(error) : resolve(data));
        });
      }
      const entry = makeEntry(raw, flight.contentType, flight.mtimeMs, compressed);
      // A later version or clear() can revoke this load's right to publish.
      if (inFlight.get(key) === flight) store(key, entry);
      return entry;
    } finally {
      if (inFlight.get(key) === flight) inFlight.delete(key);
    }
  }

  async function sendFile(req, res, filePath, {
    contentType = MIME_TYPES[extname(filePath).toLowerCase()] ?? BINARY,
    cacheControl = defaultCacheControl,
  } = {}) {
    if (filePath.includes('\0')) {
      throw Object.assign(new TypeError('File path contains a NUL byte'), { code: 'ERR_INVALID_PATH' });
    }
    const key = resolve(filePath);
    // Bound retries if a writer keeps changing the file underneath us.
    for (let attempt = 0; attempt < 3; attempt++) {
      const before = inFlight.get(key) ?? cache.get(key);
      let info;
      try {
        info = await statFile(key);
      } catch (error) {
        if (before === (inFlight.get(key) ?? cache.get(key))) {
          inFlight.delete(key);
          remove(key);
        }
        throw error;
      }
      let flight = inFlight.get(key);
      const current = flight ?? cache.get(key);
      // Concurrent stat calls can finish out of order. Recheck conflicting observations.
      if (current && current !== before && !sameVersion(current, info)) continue;

      const hit = lookup(key, entry => sameVersion(entry, info)
        && (!canCompress(entry.raw, contentType) || isCompressibleType(entry.contentType)));
      if (hit) return send(req, res, hit, true, cacheControl, contentType);

      if (flight && sameVersion(flight, info)) {
        stats.coalesced++;
        // Share preparation across MIME overrides, but negotiate each response separately.
        if (isCompressibleType(contentType)) flight.contentType = contentType;
      } else {
        flight = { mtimeMs: info.mtimeMs, size: info.size, contentType };
        inFlight.set(key, flight);
        flight.promise = loadFile(key, flight);
      }
      const entry = await flight.promise;
      if (entry) return send(req, res, entry, false, cacheControl, contentType);
    }
    throw Object.assign(new Error(`File changed repeatedly during loading: ${key}`), {
      code: 'EAGAIN', path: key,
    });
  }

  function sendBuffer(req, res, cacheKey, bufferOrString, {
    contentType = typeof bufferOrString === 'string' ? TEXT : BINARY,
    cacheControl = defaultCacheControl,
  } = {}) {
    const key = `buffer:${cacheKey}`;
    const isBuffer = Buffer.isBuffer(bufferOrString);
    const input = isBuffer ? bufferOrString : Buffer.from(bufferOrString);
    const hit = lookup(key, entry => entry.contentType === contentType && entry.raw.equals(input));
    if (hit) return send(req, res, hit, true, cacheControl);

    // Snapshot a caller-owned Buffer only on a miss, so later edits cannot stale the ETag.
    const raw = isBuffer ? Buffer.from(input) : input;
    const compressed = canCompress(raw, contentType) ? zlib.gzipSync(raw, { level: gzipLevel }) : null;
    const entry = makeEntry(raw, contentType, null, compressed);
    store(key, entry);
    return send(req, res, entry, false, cacheControl);
  }

  function getStats() {
    return { ...stats, entries: cache.size, cachedBytes };
  }

  function clear() {
    inFlight.clear();
    cache.clear();
    cachedBytes = 0;
  }

  return { sendFile, sendBuffer, getStats, clear };
}
