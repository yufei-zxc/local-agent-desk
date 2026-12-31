import { addAbortListener } from 'node:events';

// Only our timer can produce this reason, even if a probe throws a TimeoutError.
const TIMED_OUT = Symbol('probe timeout');
const SKIPPED = Symbol('queued probe aborted');
const EMPTY = Object.freeze({ hasValue: false, ageMs: null, fresh: false, value: undefined });

function checkOptions(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('Options must be an object');
  }
}

function checkTimeout(timeoutMs) {
  // Node replaces delays above the signed 32-bit limit with a 1 ms timer.
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
    throw new RangeError('timeoutMs must be an integer from 1 to 2147483647');
  }
}

function checkSignal(signal) {
  if (signal !== undefined && !(signal instanceof AbortSignal)) {
    throw new TypeError('signal must be an AbortSignal');
  }
}

function readOptions(options) {
  checkOptions(options);
  const { force = false, allowStale = true, signal } = options;
  if (typeof force !== 'boolean' || typeof allowStale !== 'boolean') {
    throw new TypeError('force and allowStale must be booleans');
  }
  checkSignal(signal);
  signal?.throwIfAborted();
  return { force, allowStale, signal };
}

async function waitForCaller(shared, signal) {
  const { promise: cancelled, reject } = Promise.withResolvers();
  const listener = addAbortListener(signal, () => reject(signal.reason));
  try {
    // Keep observing the shared probe even if the last waiter leaves.
    return await Promise.race([shared, cancelled]);
  } finally {
    listener[Symbol.dispose]();
  }
}

async function probeWithTimeout(probe, timeoutMs) {
  const { promise: deadline, reject } = Promise.withResolvers();
  const timer = setTimeout(reject, timeoutMs, TIMED_OUT);
  try {
    timer.unref?.();
    // Publish the in-flight promise before entering user code. The race also
    // observes late rejections after the timer wins.
    const work = Promise.resolve().then(() => probe());
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

function cacheSettings(options, defaultTimeoutMs) {
  const { ttlMs = 5000, staleTtlMs = 0, timeoutMs = defaultTimeoutMs, now = () => Date.now() } = options;
  if (typeof now !== 'function') throw new TypeError('now must be a function');
  for (const [name, duration] of Object.entries({ ttlMs, staleTtlMs })) {
    if (!Number.isFinite(duration) || duration < 0) {
      throw new RangeError(`${name} must be a finite non-negative number`);
    }
  }
  checkTimeout(timeoutMs);

  function timestamp() {
    const time = now();
    if (!Number.isFinite(time)) throw new TypeError('now must return a finite number');
    return time;
  }
  return { ttlMs, staleTtlMs, timeoutMs, timestamp };
}

function newCounts() {
  return { hits: 0, misses: 0, coalesced: 0, staleHits: 0, refreshes: 0, timeouts: 0, errors: 0 };
}

// Each slot owns its generation. Counters belong to the cache, surviving eviction.
function createSlot(probeFn, { ttlMs, staleTtlMs, timeoutMs, timestamp }, counts) {
  let entry;
  let generation = 0;
  let inFlight;

  function age() {
    return Math.max(0, timestamp() - entry.savedAt);
  }

  async function refresh(id) {
    counts.refreshes++;
    try {
      const value = await probeWithTimeout(probeFn, timeoutMs);
      if (id === generation) entry = { value, savedAt: timestamp() };
      return value;
    } catch (error) {
      if (error === TIMED_OUT) counts.timeouts++;
      else counts.errors++;
      throw error;
    } finally {
      // A superseded probe must not detach its successor either.
      if (id === generation) inFlight = undefined;
    }
  }

  async function get({ force, allowStale, signal }) {
    if (!force && entry) {
      const ageMs = age();
      if (ageMs < ttlMs) {
        counts.hits++;
        return entry.value;
      }
      if (allowStale && ageMs < ttlMs + staleTtlMs) {
        counts.staleHits++;
        if (!inFlight) {
          inFlight = refresh(++generation);
          inFlight.catch(() => {}); // Already counted; no foreground waiter required.
        }
        return entry.value;
      }
    }

    if (force || !inFlight) {
      counts.misses++;
      inFlight = refresh(++generation);
    } else {
      counts.coalesced++;
    }

    // Fallback is a per-caller decision, not a property of the shared probe.
    try {
      return await (signal ? waitForCaller(inFlight, signal) : inFlight);
    } catch (error) {
      if (error !== TIMED_OUT) throw error;
      if (allowStale && entry) {
        counts.staleHits++;
        return entry.value;
      }
      const timeout = new Error(`Probe timeout after ${timeoutMs} ms`);
      timeout.name = 'TimeoutError';
      timeout.code = 'ETIMEDOUT';
      throw timeout;
    }
  }

  function replace(next) {
    generation++;
    entry = next;
    inFlight = undefined;
  }

  function peek() {
    if (!entry) return EMPTY;
    const ageMs = age();
    return Object.freeze({ hasValue: true, ageMs, fresh: ageMs < ttlMs, value: entry.value });
  }

  return { get, replace, peek, get inFlight() { return !!inFlight; } };
}

export function createProbeTtlCache(options = {}) {
  checkOptions(options);
  if (typeof options.probeFn !== 'function') throw new TypeError('probeFn must be a function');
  const settings = cacheSettings(options, 4000);
  const counts = newCounts();
  const slot = createSlot(options.probeFn, settings, counts);
  return {
    async get(options = {}) { return slot.get(readOptions(options)); },
    warm(value) { slot.replace({ value, savedAt: settings.timestamp() }); },
    invalidate() { slot.replace(); },
    peek: slot.peek,
    stats() { return { ...counts, inFlight: slot.inFlight }; },
  };
}

function checkId(id) {
  if (!(typeof id === 'string' && id.trim()) && !Number.isSafeInteger(id)) {
    throw new TypeError('id must be a non-blank string or a safe integer');
  }
}

export function createKeyedProbeCache(options = {}) {
  checkOptions(options);
  const { probeOne, maxKeys = 200 } = options;
  if (typeof probeOne !== 'function') throw new TypeError('probeOne must be a function');
  if (!Number.isSafeInteger(maxKeys) || maxKeys < 1) {
    throw new RangeError('maxKeys must be a positive integer');
  }
  const settings = cacheSettings(options, 2500);
  const counts = newCounts();
  const slots = new Map();
  let evictions = 0;

  function remove(id) {
    slots.get(id)?.replace();
    slots.delete(id);
  }

  function acquire(id) {
    const existing = slots.get(id);
    if (existing) return existing;
    if (slots.size === maxKeys) {
      // Map preserves insertion order. Retire the old generation before reuse.
      remove(slots.keys().next().value);
      evictions++;
    }
    const slot = createSlot(() => probeOne(id), settings, counts);
    slots.set(id, slot);
    return slot;
  }

  return {
    async get(id, options = {}) {
      checkId(id);
      const request = readOptions(options);
      return acquire(id).get(request);
    },
    warm(id, value) {
      checkId(id);
      const savedAt = settings.timestamp();
      acquire(id).replace({ value, savedAt });
    },
    invalidate(id) {
      checkId(id);
      remove(id);
    },
    invalidateAll() {
      for (const slot of slots.values()) slot.replace();
      slots.clear();
    },
    peek(id) {
      checkId(id);
      return slots.get(id)?.peek() ?? EMPTY;
    },
    stats() {
      let inFlight = 0;
      for (const slot of slots.values()) if (slot.inFlight) inFlight++;
      return { ...counts, inFlight, size: slots.size, maxKeys, evictions };
    },
  };
}

export async function probeAllParallel(items, probeOne, options = {}) {
  checkOptions(options);
  const { timeoutMs = 2500, concurrency = 4, signal } = options;
  if (!Array.isArray(items)) throw new TypeError('items must be an array');
  if (typeof probeOne !== 'function') throw new TypeError('probeOne must be a function');
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw new RangeError('concurrency must be a positive integer');
  }
  checkTimeout(timeoutMs);
  checkSignal(signal);

  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < results.length) {
      const index = next++;
      const item = items[index];
      const start = performance.now();
      try {
        // Recheck at dispatch: another worker may abort between microtasks.
        const value = signal?.aborted ? SKIPPED : await probeWithTimeout(
          () => signal?.aborted ? SKIPPED : probeOne(item), timeoutMs,
        );
        results[index] = value === SKIPPED
          ? { item, ok: false, value: null, timedOut: false, error: 'Probe aborted', elapsedMs: 0 }
          : { item, ok: true, value, timedOut: false, error: null, elapsedMs: performance.now() - start };
      } catch (reason) {
        const timedOut = reason === TIMED_OUT;
        // Never inspect, stringify or forward a thrown object.
        const error = timedOut ? 'Probe timed out' : 'Probe failed';
        results[index] = { item, ok: false, value: null, timedOut, error, elapsedMs: performance.now() - start };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}
