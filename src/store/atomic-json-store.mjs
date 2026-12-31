import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import timers from 'node:timers/promises';

export const ERROR_CODES = Object.freeze({
  CORRUPT_JSON: 'CORRUPT_JSON',
  IO_ERROR: 'IO_ERROR',
  INVALID_PATH: 'INVALID_PATH',
  INVALID_VALUE: 'INVALID_VALUE',
  LOCK_TIMEOUT: 'LOCK_TIMEOUT',
});

const busyCodes = new Set(['EPERM', 'EBUSY', 'EACCES']);
const unsafeKeys = new Set(['__proto__', 'constructor', 'prototype']);
const utf8 = new TextDecoder('utf-8', { fatal: true });
const queues = new Map();

function failure(code, message, cause) {
  return Object.assign(new Error(message, { cause }), { code });
}

function check(condition, message) {
  if (!condition) throw failure(ERROR_CODES.INVALID_VALUE, message);
}

function targetPath(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim() || filePath.includes('\0') ||
      filePath.endsWith(sep) || filePath.endsWith('/') || ['.', '..'].includes(basename(filePath))) {
    throw failure(ERROR_CODES.INVALID_PATH, 'Expected a non-empty file path');
  }
  return resolve(filePath);
}

function pathKey(path) {
  return process.platform === 'win32' ? path.toLowerCase() : path;
}

function configure(filePath, options) {
  const path = targetPath(filePath);
  check(options && typeof options === 'object' && !Array.isArray(options), 'Invalid options');
  const { spaces = 2, maxRetries = 4, retryBaseMs = 20, fsOps = {} } = options;
  check(Number.isInteger(spaces) && spaces >= 0 && spaces <= 10, 'Invalid spaces');
  check(Number.isSafeInteger(maxRetries) && maxRetries >= 0, 'Invalid maxRetries');
  check(Number.isInteger(retryBaseMs) && retryBaseMs >= 0 && retryBaseMs <= 2_147_483_647,
    'Invalid retryBaseMs');
  check(fsOps && typeof fsOps === 'object' && !Array.isArray(fsOps), 'Invalid fsOps');

  const { open = fs.open, readFile = fs.readFile, unlink = fs.unlink,
    rename = fsOps.renameSync ?? fs.rename } = fsOps;
  const io = { open, readFile, unlink, rename };
  check(Object.values(io).every(fn => typeof fn === 'function'), 'Invalid file operation');
  return { path, spaces, maxRetries, retryBaseMs, io };
}

// The queue tail always fulfils, but each caller sees its own operation's rejection.
function enqueue(path, operation) {
  const key = pathKey(path);
  const previous = queues.get(key) ?? Promise.resolve();
  const result = previous.then(operation);
  const release = () => {
    if (queues.get(key) === tail) queues.delete(key);
  };
  const tail = result.then(release, release);
  queues.set(key, tail);
  return result;
}

function jsonMember(key, value) {
  if (unsafeKeys.has(key)) throw new TypeError('Unsafe JSON key');
  const type = typeof value;
  if (type === 'undefined' || type === 'function' || type === 'symbol' ||
      type === 'bigint' || (type === 'number' && !Number.isFinite(value))) {
    throw new TypeError('Invalid JSON member');
  }
  return value;
}

function encode(value, spaces) {
  try {
    return JSON.stringify(value, jsonMember, spaces);
  } catch (cause) {
    throw failure(ERROR_CODES.INVALID_VALUE, 'Value is not safe JSON', cause);
  }
}

async function retryBusy(config, stats, operation) {
  let wait = config.retryBaseMs;
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation();
    } catch (cause) {
      if (!busyCodes.has(cause?.code)) throw cause;
      if (attempt >= config.maxRetries) {
        throw failure(ERROR_CODES.LOCK_TIMEOUT, 'File remained busy', cause);
      }
      if (wait) await timers.setTimeout(wait);
      wait = Math.min(wait * 2, 2_147_483_647);
      stats.retries++;
    }
  }
}

function ioFailure(cause) {
  if (cause?.code === ERROR_CODES.LOCK_TIMEOUT || cause?.code === ERROR_CODES.IO_ERROR) return cause;
  return failure(ERROR_CODES.IO_ERROR, 'File operation failed', cause);
}

async function removeFile(config, path, stats) {
  try {
    await retryBusy(config, stats, () => config.io.unlink(path));
  } catch (cause) {
    if (cause?.code !== 'ENOENT') throw cause;
  }
}

async function commit(config, text, stats = { retries: 0 }) {
  const { path, io } = config;
  const temp = `${path}.${process.pid}.${randomUUID()}.tmp`;
  const start = stats.retries;
  let owned = false;
  try {
    const file = await retryBusy(config, stats, () => io.open(temp, 'wx', 0o600));
    owned = true;
    try {
      await file.writeFile(text, 'utf8');
      await file.sync();
    } finally {
      await file.close();
    }
    await retryBusy(config, stats, () => io.rename(temp, path));
    return { ok: true, retries: stats.retries - start };
  } catch (cause) {
    const error = ioFailure(cause);
    // A failed exclusive open does not give us ownership of an existing file.
    if (owned) {
      try {
        await removeFile(config, temp, stats);
      } catch (cleanupError) {
        error.cleanupError = cleanupError;
      }
    }
    error.retries = stats.retries - start;
    throw error;
  }
}

async function load(config, fallback, backupCorrupt, stats = { retries: 0 }) {
  const { path, io } = config;
  let data;
  try {
    data = await io.readFile(path);
  } catch (cause) {
    if (cause?.code === 'ENOENT') return { ok: true, value: fallback, source: 'missing' };
    return { ok: false, code: ERROR_CODES.IO_ERROR, value: fallback, error: ioFailure(cause) };
  }

  try {
    const text = typeof data === 'string' ? data : utf8.decode(data);
    return { ok: true, value: JSON.parse(text, jsonMember), source: 'file' };
  } catch {
    const result = { ok: false, code: ERROR_CODES.CORRUPT_JSON, value: fallback, backupPath: null };
    if (backupCorrupt) {
      const backup = `${path}.${Date.now()}.${randomUUID()}.corrupt`;
      try {
        await retryBusy(config, stats, () => io.rename(path, backup));
        result.backupPath = backup;
      } catch (cause) {
        result.error = ioFailure(cause);
      }
    }
    return result;
  }
}

export async function writeJsonAtomic(filePath, value, options = {}) {
  const config = configure(filePath, options);
  const text = encode(value, config.spaces);
  return enqueue(config.path, () => commit(config, text));
}

// Only consider regular files with names produced by this module, newest first.
async function versions(dir, prefix, extension) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (cause) {
    if (cause?.code === 'ENOENT') return [];
    throw ioFailure(cause);
  }
  const key = pathKey(prefix);
  return entries.filter(({ name }) => pathKey(name).startsWith(key) && name.endsWith(extension))
    .filter(entry => entry.isFile() && /^\d{13}\.[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(
      entry.name.slice(prefix.length, -extension.length)))
    .map(entry => join(dir, entry.name)).sort().reverse();
}

async function savePrevious(config, dir, stats) {
  let bytes;
  try {
    bytes = await config.io.readFile(config.path);
  } catch (cause) {
    if (cause?.code === 'ENOENT') return { backupPath: null, previous: [] };
    throw cause;
  }
  await fs.mkdir(dir, { recursive: true });
  // Distinct source directories can share a backup directory and a basename.
  const tag = createHash('sha256').update(pathKey(config.path)).digest('hex').slice(0, 16);
  const prefix = `${basename(config.path)}.${tag}.`;
  const previous = await versions(dir, prefix, '.bak');
  const latest = previous.length ? Number(basename(previous[0]).slice(prefix.length, prefix.length + 13)) : 0;
  const timestamp = Math.max(Date.now(), latest + 1);
  const backupPath = join(dir, `${prefix}${timestamp}.${randomUUID()}.bak`);
  await commit({ ...config, path: backupPath }, bytes, stats);
  return { backupPath, previous };
}

export async function writeJsonWithBackup(filePath, value, options = {}) {
  const config = configure(filePath, options);
  const { maxBackups = 5, backupDir = dirname(config.path) } = options;
  check(Number.isSafeInteger(maxBackups) && maxBackups > 0, 'Invalid maxBackups');
  if (typeof backupDir !== 'string' || !backupDir.trim() || backupDir.includes('\0')) {
    throw failure(ERROR_CODES.INVALID_PATH, 'Invalid backup directory');
  }
  const dir = resolve(backupDir);
  const text = encode(value, config.spaces);
  return enqueue(config.path, async () => {
    const stats = { retries: 0 };
    let snapshot;
    try {
      snapshot = await savePrevious(config, dir, stats);
      // Use writeJsonAtomic's commit inside this queue entry; re-enqueueing would deadlock.
      await commit(config, text, stats);
    } catch (cause) {
      const error = ioFailure(cause);
      if (snapshot?.backupPath) {
        try {
          await removeFile(config, snapshot.backupPath, stats);
        } catch (cleanupError) {
          error.cleanupError = cleanupError;
        }
      }
      error.retries = stats.retries;
      throw error;
    }

    // Once the target is committed, a pruning failure must not invite a second write.
    const rotationErrors = [];
    for (const path of snapshot.previous.slice(maxBackups - 1)) {
      try {
        await removeFile(config, path, stats);
      } catch (cause) {
        rotationErrors.push({ path, error: ioFailure(cause) });
      }
    }
    return { ok: true, backupPath: snapshot.backupPath, retries: stats.retries, rotationErrors };
  });
}

export async function readJsonSafe(filePath, options = {}) {
  const config = configure(filePath, options);
  const { fallback = null, backupCorrupt = true } = options;
  check(typeof backupCorrupt === 'boolean', 'Invalid backupCorrupt');
  return enqueue(config.path, () => load(config, fallback, backupCorrupt));
}

async function claimLock(path, owner) {
  try {
    await fs.writeFile(path, owner, { flag: 'wx', mode: 0o600 });
    return true;
  } catch (cause) {
    if (cause?.code === 'EEXIST') return false;
    throw cause;
  }
}

async function staleLock(path, staleMs) {
  let contents;
  try {
    const info = await fs.lstat(path);
    if (!info.isFile() || Date.now() - info.mtimeMs < staleMs) return false;
    contents = await fs.readFile(path, 'utf8');
  } catch (cause) {
    if (cause?.code === 'ENOENT') return false;
    throw cause;
  }

  // Do not evict a long-running local task just because it exceeded staleMs.
  let owner;
  try {
    owner = JSON.parse(contents);
  } catch {
    return true;
  }
  if (!Number.isInteger(owner?.pid) || owner.pid <= 0 || !owner.token) return true;
  try {
    process.kill(owner.pid, 0);
    return false;
  } catch (cause) {
    return cause?.code !== 'EPERM';
  }
}

async function releaseLock(path, owner) {
  try {
    await retryBusy({ maxRetries: 4, retryBaseMs: 20 }, { retries: 0 }, async () => {
      // Recheck the token on every attempt, including after a Windows sharing error.
      if (await fs.readFile(path, 'utf8') === owner) await fs.unlink(path);
    });
  } catch (cause) {
    if (cause?.code !== 'ENOENT') throw ioFailure(cause);
  }
}

async function tryLock(path, owner, staleMs) {
  if (await claimLock(path, owner)) return true;
  if (!await staleLock(path, staleMs)) return false;

  // Serialize competing reapers and recheck after winning. A crashed reaper's
  // short-lived guard is itself recoverable by the same exclusive-create rule.
  const guard = `${path}.reap`;
  if (!await tryLock(guard, owner, staleMs)) return false;
  try {
    if (await staleLock(path, staleMs)) await fs.unlink(path);
  } finally {
    await releaseLock(guard, owner);
  }
  return claimLock(path, owner);
}

export async function withFileLock(filePath, fn, options = {}) {
  const path = `${targetPath(filePath)}.lock`;
  check(typeof fn === 'function', 'Expected a lock callback');
  check(options && typeof options === 'object' && !Array.isArray(options), 'Invalid options');
  const { timeoutMs = 5000, staleMs = 30000, pollMs = 20 } = options;
  check(Number.isSafeInteger(timeoutMs) && timeoutMs >= 0, 'Invalid timeoutMs');
  check(Number.isSafeInteger(staleMs) && staleMs > 0, 'Invalid staleMs');
  check(Number.isInteger(pollMs) && pollMs > 0 && pollMs <= 2_147_483_647, 'Invalid pollMs');

  const owner = JSON.stringify({ pid: process.pid, token: randomUUID() });
  const deadline = performance.now() + timeoutMs;
  do {
    try {
      if (await tryLock(path, owner, staleMs)) break;
    } catch (cause) {
      if (!busyCodes.has(cause?.code)) throw ioFailure(cause);
    }
    const remaining = deadline - performance.now();
    if (remaining <= 0) throw failure(ERROR_CODES.LOCK_TIMEOUT, 'Timed out acquiring file lock');
    await timers.setTimeout(Math.min(pollMs, remaining));
    if (performance.now() >= deadline) throw failure(ERROR_CODES.LOCK_TIMEOUT, 'Timed out acquiring file lock');
  } while (true);

  try {
    return await fn();
  } finally {
    await releaseLock(path, owner);
  }
}

function emptyStats() {
  return { reads: 0, writes: 0, retries: 0, corruptRecoveries: 0 };
}

export function createSerializedJsonStore(filePath, options = {}) {
  const config = configure(filePath, options);
  const { defaultValue = {} } = options;
  const initial = encode(defaultValue, 0);
  let stats = emptyStats();

  async function read(counters = stats) {
    const result = await load(config, null, true, counters);
    // An unreadable file or a failed backup must never become a writable default.
    if (result.error) throw result.error;
    counters.reads++;
    if (!result.ok) counters.corruptRecoveries++;
    return result.source === 'file' ? result.value : JSON.parse(initial);
  }

  async function write(text, counters = stats) {
    const result = await commit(config, text, counters);
    counters.writes++;
    return result;
  }

  return {
    read: () => enqueue(config.path, read),
    async write(value) {
      const text = encode(value, config.spaces);
      return enqueue(config.path, () => write(text));
    },
    async update(mutator) {
      check(typeof mutator === 'function', 'Expected a mutator function');
      return enqueue(config.path, async () => {
        const counters = stats;
        const next = await mutator(await read(counters));
        await write(encode(next, config.spaces), counters);
        return next;
      });
    },
    stats: () => ({ ...stats }),
    clearStats() { stats = emptyStats(); },
    listCorruptBackups: () => enqueue(config.path, () =>
      versions(dirname(config.path), `${basename(config.path)}.`, '.corrupt')),
  };
}
