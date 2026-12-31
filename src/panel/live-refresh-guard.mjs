const MAX_SAFE_INT = Number.MAX_SAFE_INTEGER;
const MAX_SCHEDULE_COUNT = 10000;
const MAX_META_DEPTH = 8;
const MAX_META_NODES = 256;
const MAX_KEY_LENGTH = 1024;
const MAX_TOKEN_PREFIX_LENGTH = 64;

export const REJECTION_REASONS = Object.freeze({
  IN_FLIGHT: 'in_flight',
  OFFLINE: 'offline',
  HIDDEN: 'hidden',
  BACKOFF: 'backoff',
  MIN_INTERVAL: 'min_interval',
});

export const DEFAULT_CONFIG = Object.freeze({
  minIntervalMs: 5000,
  baseBackoffMs: 1000,
  maxBackoffMs: 60000,
  backoffFactor: 2,
  jitterRatio: 0,
});

function normalizeZero(value) {
  return value === 0 ? 0 : value;
}

function isExoticObject(value) {
  return (
    value instanceof Date
    || value instanceof RegExp
    || value instanceof Map
    || value instanceof Set
    || value instanceof WeakMap
    || value instanceof WeakSet
    || value instanceof Error
    || value instanceof Promise
    || value instanceof ArrayBuffer
    || ArrayBuffer.isView(value)
  );
}

function isPlainObject(value) {
  return (
    typeof value === 'object'
    && value !== null
    && !Array.isArray(value)
    && !isExoticObject(value)
  );
}

function assertPlainObject(name, value) {
  if (!isPlainObject(value)) {
    throw new TypeError(`${name} must be a plain object`);
  }
}

function assertBoolean(name, value) {
  if (typeof value !== 'boolean') {
    throw new TypeError(`${name} must be a boolean`);
  }
}

function assertFunction(name, value) {
  if (typeof value !== 'function') {
    throw new TypeError(`${name} must be a function`);
  }
}

function assertNonNegativeFinite(name, value) {
  if (typeof value !== 'number') {
    throw new TypeError(`${name} must be a number`);
  }
  if (!Number.isFinite(value) || value < 0 || value > MAX_SAFE_INT) {
    throw new RangeError(`${name} must be a finite number between 0 and ${MAX_SAFE_INT}`);
  }
}

function assertBackoffFactor(value) {
  if (typeof value !== 'number') {
    throw new TypeError('backoffFactor must be a number');
  }
  if (!Number.isFinite(value) || value < 1 || value > MAX_SAFE_INT) {
    throw new RangeError(`backoffFactor must be a finite number between 1 and ${MAX_SAFE_INT}`);
  }
}

function assertJitterRatio(value) {
  if (typeof value !== 'number') {
    throw new TypeError('jitterRatio must be a number');
  }
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError('jitterRatio must be a finite number between 0 and 1');
  }
}

function assertPositiveSafeInteger(name, value) {
  if (typeof value !== 'number') {
    throw new TypeError(`${name} must be a number`);
  }
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive safe integer`);
  }
}

function assertKey(key) {
  if (typeof key !== 'string') {
    throw new TypeError('key must be a string');
  }
  if (key.length === 0 || key.length > MAX_KEY_LENGTH) {
    throw new RangeError(`key length must be between 1 and ${MAX_KEY_LENGTH}`);
  }
}

function assertTokenPrefix(prefix) {
  if (typeof prefix !== 'string') {
    throw new TypeError('tokenPrefix must be a string');
  }
  if (prefix.length === 0 || prefix.length > MAX_TOKEN_PREFIX_LENGTH) {
    throw new RangeError(`tokenPrefix length must be between 1 and ${MAX_TOKEN_PREFIX_LENGTH}`);
  }
}

function safeIncrement(value) {
  return value < MAX_SAFE_INT ? value + 1 : MAX_SAFE_INT;
}

function safeAdd(a, b) {
  const sum = a + b;
  if (!Number.isFinite(sum) || sum > MAX_SAFE_INT) {
    return MAX_SAFE_INT;
  }
  if (sum < -MAX_SAFE_INT) {
    return -MAX_SAFE_INT;
  }
  return normalizeZero(sum);
}

function safeRemaining(target, now) {
  if (target === null || now >= target) {
    return 0;
  }
  const diff = target - now;
  if (!Number.isFinite(diff) || diff > MAX_SAFE_INT) {
    return MAX_SAFE_INT;
  }
  return normalizeZero(diff);
}

function readClock(clock) {
  const now = clock();
  if (typeof now !== 'number' || !Number.isFinite(now)) {
    throw new RangeError('clock must return a finite number');
  }
  if (now > MAX_SAFE_INT || now < -MAX_SAFE_INT) {
    throw new RangeError(`clock timestamp must be within [-${MAX_SAFE_INT}, ${MAX_SAFE_INT}]`);
  }
  return normalizeZero(now);
}

function readRandom(random) {
  const value = random();
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError('random must return a finite number');
  }
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

function defineFrozenProp(target, key, value) {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: false,
    configurable: false,
  });
}

function cloneAndFreezeMeta(input) {
  if (input === undefined || input === null) {
    return null;
  }

  let visitedNodes = 0;
  const activePath = new WeakSet();

  function visit(value, depth) {
    if (value === null || value === undefined) {
      return value ?? null;
    }

    const type = typeof value;
    if (type === 'string' || type === 'boolean') {
      return value;
    }
    if (type === 'number') {
      if (!Number.isFinite(value)) {
        throw new RangeError('meta numbers must be finite');
      }
      return normalizeZero(value);
    }
    if (type !== 'object' || isExoticObject(value)) {
      throw new TypeError(`unsupported meta value type: ${type === 'object' ? Object.prototype.toString.call(value) : type}`);
    }

    if (depth >= MAX_META_DEPTH) {
      throw new RangeError(`meta nesting depth exceeds maximum of ${MAX_META_DEPTH}`);
    }
    if (activePath.has(value)) {
      throw new TypeError('meta cannot contain circular references');
    }

    visitedNodes += 1;
    if (visitedNodes > MAX_META_NODES) {
      throw new RangeError(`meta node count exceeds maximum of ${MAX_META_NODES}`);
    }

    activePath.add(value);
    try {
      if (Array.isArray(value)) {
        if (value.length > MAX_META_NODES) {
          throw new RangeError(`meta array length exceeds maximum of ${MAX_META_NODES}`);
        }
        const out = new Array(value.length);
        for (let i = 0; i < value.length; i += 1) {
          visitedNodes += 1;
          if (visitedNodes > MAX_META_NODES) {
            throw new RangeError(`meta node count exceeds maximum of ${MAX_META_NODES}`);
          }
          out[i] = visit(value[i], depth + 1);
        }
        return Object.freeze(out);
      }

      const keys = Object.keys(value);
      if (keys.length > MAX_META_NODES) {
        throw new RangeError(`meta object key count exceeds maximum of ${MAX_META_NODES}`);
      }
      const out = Object.create(null);
      for (let i = 0; i < keys.length; i += 1) {
        const key = keys[i];
        visitedNodes += 1;
        if (visitedNodes > MAX_META_NODES) {
          throw new RangeError(`meta node count exceeds maximum of ${MAX_META_NODES}`);
        }
        defineFrozenProp(out, key, visit(value[key], depth + 1));
      }
      return Object.freeze(out);
    } finally {
      activePath.delete(value);
    }
  }

  return visit(input, 0);
}

function normalizeConfig(source, base = DEFAULT_CONFIG) {
  if (source !== undefined) {
    assertPlainObject('config', source);
  }
  const src = source ?? DEFAULT_CONFIG;

  const minIntervalMs = Object.hasOwn(src, 'minIntervalMs') && src.minIntervalMs !== undefined
    ? src.minIntervalMs
    : base.minIntervalMs;
  const baseBackoffMs = Object.hasOwn(src, 'baseBackoffMs') && src.baseBackoffMs !== undefined
    ? src.baseBackoffMs
    : base.baseBackoffMs;
  const maxBackoffMs = Object.hasOwn(src, 'maxBackoffMs') && src.maxBackoffMs !== undefined
    ? src.maxBackoffMs
    : base.maxBackoffMs;
  const backoffFactor = Object.hasOwn(src, 'backoffFactor') && src.backoffFactor !== undefined
    ? src.backoffFactor
    : base.backoffFactor;
  const jitterRatio = Object.hasOwn(src, 'jitterRatio') && src.jitterRatio !== undefined
    ? src.jitterRatio
    : base.jitterRatio;

  assertNonNegativeFinite('minIntervalMs', minIntervalMs);
  assertNonNegativeFinite('baseBackoffMs', baseBackoffMs);
  assertNonNegativeFinite('maxBackoffMs', maxBackoffMs);
  assertBackoffFactor(backoffFactor);
  assertJitterRatio(jitterRatio);

  return Object.freeze({
    minIntervalMs: normalizeZero(minIntervalMs),
    baseBackoffMs: normalizeZero(baseBackoffMs),
    maxBackoffMs: normalizeZero(maxBackoffMs),
    backoffFactor,
    jitterRatio: normalizeZero(jitterRatio),
  });
}

function computeCappedBackoff(consecutiveFailures, cfg) {
  if (consecutiveFailures === 0 || cfg.baseBackoffMs === 0 || cfg.maxBackoffMs === 0) {
    return 0;
  }
  const exponent = consecutiveFailures - 1;
  if (exponent === 0 || cfg.backoffFactor === 1) {
    return normalizeZero(Math.min(cfg.maxBackoffMs, cfg.baseBackoffMs));
  }
  const raw = cfg.baseBackoffMs * (cfg.backoffFactor ** exponent);
  if (!Number.isFinite(raw) || raw > cfg.maxBackoffMs) {
    return cfg.maxBackoffMs;
  }
  return normalizeZero(raw);
}

function applyJitter(cappedMs, cfg, random) {
  if (cappedMs === 0 || cfg.jitterRatio === 0) {
    return normalizeZero(cappedMs);
  }
  const r = readRandom(random);
  const floor = cappedMs * (1 - cfg.jitterRatio);
  const jittered = floor + (cappedMs - floor) * r;
  if (!Number.isFinite(jittered) || jittered > cfg.maxBackoffMs) {
    return cfg.maxBackoffMs;
  }
  return jittered <= 0 ? 0 : jittered;
}

export function computeBackoffDelay(consecutiveFailures, config = DEFAULT_CONFIG, random = Math.random) {
  if (typeof consecutiveFailures !== 'number') {
    throw new TypeError('consecutiveFailures must be a number');
  }
  if (!Number.isFinite(consecutiveFailures) || !Number.isInteger(consecutiveFailures) || consecutiveFailures < 0) {
    throw new RangeError('consecutiveFailures must be a non-negative finite integer');
  }
  assertFunction('random', random);
  const cfg = normalizeConfig(config);
  const cappedMs = computeCappedBackoff(consecutiveFailures, cfg);
  return applyJitter(cappedMs, cfg, random);
}

export function simulateBackoffSchedule(count, config = DEFAULT_CONFIG, random = Math.random) {
  if (typeof count !== 'number') {
    throw new TypeError('count must be a number');
  }
  if (!Number.isSafeInteger(count) || count < 0 || count > MAX_SCHEDULE_COUNT) {
    throw new RangeError(`count must be an integer between 0 and ${MAX_SCHEDULE_COUNT}`);
  }
  assertFunction('random', random);
  const cfg = normalizeConfig(config);

  const schedule = new Array(count);
  for (let i = 1; i <= count; i += 1) {
    const cappedMs = computeCappedBackoff(i, cfg);
    const jitteredMs = applyJitter(cappedMs, cfg, random);
    const effectiveDelayMs = Math.max(cfg.minIntervalMs, jitteredMs);
    schedule[i - 1] = Object.freeze({
      failureCount: i,
      cappedMs,
      jitteredMs,
      effectiveDelayMs,
    });
  }
  return Object.freeze(schedule);
}

function createRefreshGuardInternal(options = {}, externalNextTokenSeq = null) {
  assertPlainObject('options', options);

  let config = normalizeConfig(options);

  const clock = Object.hasOwn(options, 'clock') && options.clock !== undefined
    ? options.clock
    : () => Date.now();
  assertFunction('clock', clock);

  const random = Object.hasOwn(options, 'random') && options.random !== undefined
    ? options.random
    : Math.random;
  assertFunction('random', random);

  const tokenPrefix = Object.hasOwn(options, 'tokenPrefix') && options.tokenPrefix !== undefined
    ? options.tokenPrefix
    : 'rf';
  assertTokenPrefix(tokenPrefix);

  let hidden = Object.hasOwn(options, 'hidden') && options.hidden !== undefined
    ? options.hidden
    : false;
  assertBoolean('hidden', hidden);

  let offline = Object.hasOwn(options, 'offline') && options.offline !== undefined
    ? options.offline
    : false;
  assertBoolean('offline', offline);

  let manualPaused = false;
  let disposed = false;

  let inFlight = false;
  let activeToken = null;
  let activeStartedAt = null;
  let localTokenSeq = 0;

  let consecutiveFailures = 0;
  let currentBackoffMs = 0;

  let lastStartedAt = null;
  let lastCompletedAt = null;
  let lastSuccessAt = null;
  let lastFailureAt = null;
  let lastDurationMs = null;
  let nextAllowedAt = null;

  let attempts = 0;
  let started = 0;
  let succeeded = 0;
  let failed = 0;
  let cancelled = 0;
  let rejected = 0;

  let rejInFlight = 0;
  let rejOffline = 0;
  let rejHidden = 0;
  let rejBackoff = 0;
  let rejMinInterval = 0;

  function nextSeq() {
    if (externalNextTokenSeq !== null) {
      return externalNextTokenSeq();
    }
    localTokenSeq = safeIncrement(localTokenSeq);
    return localTokenSeq;
  }

  function assertNotDisposed() {
    if (disposed) {
      throw new Error('refresh guard is disposed');
    }
  }

  function evaluate(now) {
    if (disposed) {
      return Object.freeze({
        allowed: false,
        reason: 'disposed',
        waitMs: 0,
        nextAllowedAt: null,
        now,
        paused: true,
        inFlight: false,
      });
    }

    const paused = hidden || offline || manualPaused;
    const waitMs = safeRemaining(nextAllowedAt, now);

    if (inFlight) {
      return Object.freeze({
        allowed: false,
        reason: REJECTION_REASONS.IN_FLIGHT,
        waitMs,
        nextAllowedAt,
        now,
        paused,
        inFlight: true,
      });
    }
    if (offline) {
      return Object.freeze({
        allowed: false,
        reason: REJECTION_REASONS.OFFLINE,
        waitMs,
        nextAllowedAt,
        now,
        paused: true,
        inFlight: false,
      });
    }
    if (hidden) {
      return Object.freeze({
        allowed: false,
        reason: REJECTION_REASONS.HIDDEN,
        waitMs,
        nextAllowedAt,
        now,
        paused: true,
        inFlight: false,
      });
    }
    if (manualPaused) {
      return Object.freeze({
        allowed: false,
        reason: 'paused',
        waitMs,
        nextAllowedAt,
        now,
        paused: true,
        inFlight: false,
      });
    }
    if (nextAllowedAt !== null && now < nextAllowedAt) {
      const reason = consecutiveFailures > 0
        ? REJECTION_REASONS.BACKOFF
        : REJECTION_REASONS.MIN_INTERVAL;
      return Object.freeze({
        allowed: false,
        reason,
        waitMs,
        nextAllowedAt,
        now,
        paused: false,
        inFlight: false,
      });
    }

    return Object.freeze({
      allowed: true,
      reason: 'ok',
      waitMs: 0,
      nextAllowedAt: now,
      now,
      paused: false,
      inFlight: false,
    });
  }

  function recordRejection(reason) {
    rejected = safeIncrement(rejected);
    switch (reason) {
      case REJECTION_REASONS.IN_FLIGHT:
        rejInFlight = safeIncrement(rejInFlight);
        break;
      case REJECTION_REASONS.OFFLINE:
        rejOffline = safeIncrement(rejOffline);
        break;
      case REJECTION_REASONS.HIDDEN:
        rejHidden = safeIncrement(rejHidden);
        break;
      case REJECTION_REASONS.BACKOFF:
        rejBackoff = safeIncrement(rejBackoff);
        break;
      case REJECTION_REASONS.MIN_INTERVAL:
        rejMinInterval = safeIncrement(rejMinInterval);
        break;
      default:
        break;
    }
  }

  function canRefresh() {
    const now = readClock(clock);
    return evaluate(now);
  }

  function begin(meta) {
    const now = readClock(clock);
    const frozenMeta = cloneAndFreezeMeta(meta);
    attempts = safeIncrement(attempts);

    const decision = evaluate(now);
    if (!decision.allowed) {
      recordRejection(decision.reason);
      return Object.freeze({
        allowed: false,
        token: null,
        reason: decision.reason,
        waitMs: decision.waitMs,
        nextAllowedAt: decision.nextAllowedAt,
        startedAt: null,
        attempt: attempts,
        meta: frozenMeta,
      });
    }

    const token = `${tokenPrefix}_${nextSeq()}`;
    inFlight = true;
    activeToken = token;
    activeStartedAt = now;
    lastStartedAt = now;
    started = safeIncrement(started);

    return Object.freeze({
      allowed: true,
      token,
      reason: 'ok',
      waitMs: 0,
      nextAllowedAt: now,
      startedAt: now,
      attempt: attempts,
      meta: frozenMeta,
    });
  }

  function complete(token, meta) {
    const now = readClock(clock);
    const frozenMeta = cloneAndFreezeMeta(meta);
    const safeToken = typeof token === 'string' ? token : null;

    if (disposed) {
      return Object.freeze({
        ok: false,
        reason: 'disposed',
        token: safeToken,
        completedAt: now,
        durationMs: null,
        nextAllowedAt: null,
        waitMs: 0,
        consecutiveFailures,
        meta: frozenMeta,
      });
    }
    if (!inFlight) {
      return Object.freeze({
        ok: false,
        reason: 'no_active_refresh',
        token: safeToken,
        completedAt: now,
        durationMs: null,
        nextAllowedAt,
        waitMs: safeRemaining(nextAllowedAt, now),
        consecutiveFailures,
        meta: frozenMeta,
      });
    }
    if (token !== activeToken) {
      return Object.freeze({
        ok: false,
        reason: 'token_mismatch',
        token: safeToken,
        completedAt: now,
        durationMs: null,
        nextAllowedAt,
        waitMs: safeRemaining(nextAllowedAt, now),
        consecutiveFailures,
        meta: frozenMeta,
      });
    }

    const durationMs = safeRemaining(now, activeStartedAt);
    inFlight = false;
    activeToken = null;
    activeStartedAt = null;

    consecutiveFailures = 0;
    currentBackoffMs = 0;
    lastCompletedAt = now;
    lastSuccessAt = now;
    lastDurationMs = durationMs;
    nextAllowedAt = safeAdd(now, config.minIntervalMs);
    succeeded = safeIncrement(succeeded);

    return Object.freeze({
      ok: true,
      reason: 'ok',
      token,
      completedAt: now,
      durationMs,
      nextAllowedAt,
      waitMs: safeRemaining(nextAllowedAt, now),
      consecutiveFailures: 0,
      meta: frozenMeta,
    });
  }

  function fail(token, meta) {
    const now = readClock(clock);
    const frozenMeta = cloneAndFreezeMeta(meta);
    const safeToken = typeof token === 'string' ? token : null;

    if (disposed) {
      return Object.freeze({
        ok: false,
        reason: 'disposed',
        token: safeToken,
        failedAt: now,
        durationMs: null,
        backoffMs: currentBackoffMs,
        delayMs: null,
        nextAllowedAt: null,
        consecutiveFailures,
        meta: frozenMeta,
      });
    }
    if (!inFlight) {
      return Object.freeze({
        ok: false,
        reason: 'no_active_refresh',
        token: safeToken,
        failedAt: now,
        durationMs: null,
        backoffMs: currentBackoffMs,
        delayMs: null,
        nextAllowedAt,
        consecutiveFailures,
        meta: frozenMeta,
      });
    }
    if (token !== activeToken) {
      return Object.freeze({
        ok: false,
        reason: 'token_mismatch',
        token: safeToken,
        failedAt: now,
        durationMs: null,
        backoffMs: currentBackoffMs,
        delayMs: null,
        nextAllowedAt,
        consecutiveFailures,
        meta: frozenMeta,
      });
    }

    const nextFailures = safeIncrement(consecutiveFailures);
    const cappedMs = computeCappedBackoff(nextFailures, config);
    const backoffMs = applyJitter(cappedMs, config, random);
    const delayMs = Math.max(config.minIntervalMs, backoffMs);

    const durationMs = safeRemaining(now, activeStartedAt);
    inFlight = false;
    activeToken = null;
    activeStartedAt = null;

    consecutiveFailures = nextFailures;
    currentBackoffMs = backoffMs;
    lastCompletedAt = now;
    lastFailureAt = now;
    lastDurationMs = durationMs;
    nextAllowedAt = safeAdd(now, delayMs);
    failed = safeIncrement(failed);

    return Object.freeze({
      ok: true,
      reason: 'ok',
      token,
      failedAt: now,
      durationMs,
      backoffMs,
      delayMs,
      nextAllowedAt,
      consecutiveFailures,
      meta: frozenMeta,
    });
  }

  function cancel(token, meta) {
    const now = readClock(clock);
    const frozenMeta = cloneAndFreezeMeta(meta);
    const safeToken = typeof token === 'string' ? token : null;

    if (disposed) {
      return Object.freeze({
        ok: false,
        reason: 'disposed',
        token: safeToken,
        cancelledAt: now,
        durationMs: null,
        nextAllowedAt: null,
        meta: frozenMeta,
      });
    }
    if (!inFlight) {
      return Object.freeze({
        ok: false,
        reason: 'no_active_refresh',
        token: safeToken,
        cancelledAt: now,
        durationMs: null,
        nextAllowedAt,
        meta: frozenMeta,
      });
    }
    if (token !== activeToken) {
      return Object.freeze({
        ok: false,
        reason: 'token_mismatch',
        token: safeToken,
        cancelledAt: now,
        durationMs: null,
        nextAllowedAt,
        meta: frozenMeta,
      });
    }

    const durationMs = safeRemaining(now, activeStartedAt);
    inFlight = false;
    activeToken = null;
    activeStartedAt = null;
    lastDurationMs = durationMs;
    cancelled = safeIncrement(cancelled);

    return Object.freeze({
      ok: true,
      reason: 'ok',
      token,
      cancelledAt: now,
      durationMs,
      nextAllowedAt,
      meta: frozenMeta,
    });
  }

  async function run(task, meta) {
    assertFunction('task', task);
    const start = begin(meta);
    if (!start.allowed) {
      return Object.freeze({
        executed: false,
        ok: false,
        start,
        settlement: null,
        value: undefined,
        error: undefined,
      });
    }

    try {
      const value = await task(start.token);
      const settlement = complete(start.token);
      return Object.freeze({
        executed: true,
        ok: settlement.ok,
        start,
        settlement,
        value,
        error: undefined,
      });
    } catch (error) {
      const settlement = fail(start.token);
      return Object.freeze({
        executed: true,
        ok: false,
        start,
        settlement,
        value: undefined,
        error,
      });
    }
  }

  function setHidden(value) {
    assertNotDisposed();
    assertBoolean('hidden', value);
    hidden = value;
    return Object.freeze({
      hidden,
      offline,
      paused: hidden || offline || manualPaused,
    });
  }

  function setOffline(value) {
    assertNotDisposed();
    assertBoolean('offline', value);
    offline = value;
    return Object.freeze({
      hidden,
      offline,
      paused: hidden || offline || manualPaused,
    });
  }

  function setFlags(flags) {
    assertNotDisposed();
    assertPlainObject('flags', flags);
    const hasHidden = Object.hasOwn(flags, 'hidden') && flags.hidden !== undefined;
    const hasOffline = Object.hasOwn(flags, 'offline') && flags.offline !== undefined;

    if (hasHidden) {
      assertBoolean('hidden', flags.hidden);
    }
    if (hasOffline) {
      assertBoolean('offline', flags.offline);
    }

    if (hasHidden) {
      hidden = flags.hidden;
    }
    if (hasOffline) {
      offline = flags.offline;
    }

    return Object.freeze({
      hidden,
      offline,
      paused: hidden || offline || manualPaused,
    });
  }

  function pause() {
    assertNotDisposed();
    manualPaused = true;
    return Object.freeze({
      paused: true,
      manualPaused: true,
      hidden,
      offline,
    });
  }

  function resume() {
    assertNotDisposed();
    manualPaused = false;
    return Object.freeze({
      paused: hidden || offline,
      manualPaused: false,
      hidden,
      offline,
    });
  }

  function dispose() {
    const wasInFlight = inFlight;
    const releasedToken = activeToken;
    disposed = true;
    inFlight = false;
    activeToken = null;
    activeStartedAt = null;
    nextAllowedAt = null;
    return Object.freeze({
      disposed: true,
      wasInFlight,
      releasedToken,
    });
  }

  function isDisposed() {
    return disposed;
  }

  function updateConfig(patch) {
    assertNotDisposed();
    assertPlainObject('patch', patch);
    config = normalizeConfig(patch, config);
    return config;
  }

  function planNextRefresh() {
    const now = readClock(clock);
    const decision = evaluate(now);

    if (decision.inFlight || decision.paused) {
      return Object.freeze({
        shouldSchedule: false,
        readyNow: false,
        delayMs: null,
        targetAt: null,
        reason: decision.reason,
        paused: decision.paused,
        inFlight: decision.inFlight,
        now,
      });
    }

    if (!decision.allowed) {
      return Object.freeze({
        shouldSchedule: true,
        readyNow: false,
        delayMs: decision.waitMs,
        targetAt: decision.nextAllowedAt,
        reason: decision.reason,
        paused: false,
        inFlight: false,
        now,
      });
    }

    return Object.freeze({
      shouldSchedule: true,
      readyNow: true,
      delayMs: 0,
      targetAt: now,
      reason: 'ok',
      paused: false,
      inFlight: false,
      now,
    });
  }

  function getConfig() {
    return config;
  }

  function getStats() {
    const now = readClock(clock);
    const decision = evaluate(now);

    return Object.freeze({
      inFlight,
      activeToken,
      hidden,
      offline,
      manualPaused,
      disposed,
      paused: disposed || hidden || offline || manualPaused,
      consecutiveFailures,
      currentBackoffMs,
      lastStartedAt,
      lastCompletedAt,
      lastSuccessAt,
      lastFailureAt,
      lastDurationMs,
      nextAllowedAt,
      waitMs: decision.waitMs,
      canRefresh: decision.allowed,
      blockReason: decision.allowed ? null : decision.reason,
      totals: Object.freeze({
        attempts,
        started,
        succeeded,
        failed,
        cancelled,
        rejected,
      }),
      rejectionsByReason: Object.freeze({
        in_flight: rejInFlight,
        offline: rejOffline,
        hidden: rejHidden,
        backoff: rejBackoff,
        min_interval: rejMinInterval,
      }),
      config,
    });
  }

  function reset(resetOptions = {}) {
    assertNotDisposed();
    assertPlainObject('resetOptions', resetOptions);
    const keepFlags = Object.hasOwn(resetOptions, 'keepFlags') && resetOptions.keepFlags !== undefined
      ? resetOptions.keepFlags
      : true;
    const keepStats = Object.hasOwn(resetOptions, 'keepStats') && resetOptions.keepStats !== undefined
      ? resetOptions.keepStats
      : false;
    assertBoolean('keepFlags', keepFlags);
    assertBoolean('keepStats', keepStats);

    inFlight = false;
    activeToken = null;
    activeStartedAt = null;
    consecutiveFailures = 0;
    currentBackoffMs = 0;
    lastStartedAt = null;
    lastCompletedAt = null;
    lastSuccessAt = null;
    lastFailureAt = null;
    lastDurationMs = null;
    nextAllowedAt = null;

    if (!keepFlags) {
      hidden = false;
      offline = false;
      manualPaused = false;
    }

    if (!keepStats) {
      attempts = 0;
      started = 0;
      succeeded = 0;
      failed = 0;
      cancelled = 0;
      rejected = 0;
      rejInFlight = 0;
      rejOffline = 0;
      rejHidden = 0;
      rejBackoff = 0;
      rejMinInterval = 0;
    }

    return getStats();
  }

  return Object.freeze({
    canRefresh,
    begin,
    complete,
    fail,
    cancel,
    run,
    setHidden,
    setOffline,
    setFlags,
    pause,
    resume,
    dispose,
    isDisposed,
    updateConfig,
    planNextRefresh,
    reset,
    getConfig,
    getStats,
    getSnapshot: getStats,
  });
}

export function createRefreshGuard(options = {}) {
  return createRefreshGuardInternal(options, null);
}

export function createRefreshGuardRegistry(defaults = {}) {
  assertPlainObject('defaults', defaults);

  const defaultConfig = normalizeConfig(defaults);
  const defaultClock = Object.hasOwn(defaults, 'clock') && defaults.clock !== undefined
    ? defaults.clock
    : () => Date.now();
  assertFunction('clock', defaultClock);

  const defaultRandom = Object.hasOwn(defaults, 'random') && defaults.random !== undefined
    ? defaults.random
    : Math.random;
  assertFunction('random', defaultRandom);

  const defaultTokenPrefix = Object.hasOwn(defaults, 'tokenPrefix') && defaults.tokenPrefix !== undefined
    ? defaults.tokenPrefix
    : 'rf';
  assertTokenPrefix(defaultTokenPrefix);

  let maxKeys = null;
  if (Object.hasOwn(defaults, 'maxKeys') && defaults.maxKeys !== undefined) {
    assertPositiveSafeInteger('maxKeys', defaults.maxKeys);
    maxKeys = defaults.maxKeys;
  }

  let globalHidden = Object.hasOwn(defaults, 'hidden') && defaults.hidden !== undefined
    ? defaults.hidden
    : false;
  assertBoolean('hidden', globalHidden);

  let globalOffline = Object.hasOwn(defaults, 'offline') && defaults.offline !== undefined
    ? defaults.offline
    : false;
  assertBoolean('offline', globalOffline);

  let registryDisposed = false;
  let sharedTokenSeq = 0;
  const guards = new Map();

  function nextRegistryTokenSeq() {
    sharedTokenSeq = safeIncrement(sharedTokenSeq);
    return sharedTokenSeq;
  }

  function assertRegistryNotDisposed() {
    if (registryDisposed) {
      throw new Error('refresh guard registry is disposed');
    }
  }

  function requireGuard(key) {
    assertKey(key);
    const guard = guards.get(key);
    if (!guard) {
      throw new RangeError(`guard not registered for key: ${key}`);
    }
    return guard;
  }

  function register(key, options = {}) {
    assertRegistryNotDisposed();
    assertKey(key);
    assertPlainObject('options', options);
    if (guards.has(key)) {
      throw new RangeError(`guard already registered for key: ${key}`);
    }
    if (maxKeys !== null && guards.size >= maxKeys) {
      throw new RangeError(`registry key count exceeds maximum of ${maxKeys}`);
    }

    const merged = Object.create(null);
    merged.minIntervalMs = Object.hasOwn(options, 'minIntervalMs') && options.minIntervalMs !== undefined
      ? options.minIntervalMs
      : defaultConfig.minIntervalMs;
    merged.baseBackoffMs = Object.hasOwn(options, 'baseBackoffMs') && options.baseBackoffMs !== undefined
      ? options.baseBackoffMs
      : defaultConfig.baseBackoffMs;
    merged.maxBackoffMs = Object.hasOwn(options, 'maxBackoffMs') && options.maxBackoffMs !== undefined
      ? options.maxBackoffMs
      : defaultConfig.maxBackoffMs;
    merged.backoffFactor = Object.hasOwn(options, 'backoffFactor') && options.backoffFactor !== undefined
      ? options.backoffFactor
      : defaultConfig.backoffFactor;
    merged.jitterRatio = Object.hasOwn(options, 'jitterRatio') && options.jitterRatio !== undefined
      ? options.jitterRatio
      : defaultConfig.jitterRatio;
    merged.clock = Object.hasOwn(options, 'clock') && options.clock !== undefined
      ? options.clock
      : defaultClock;
    merged.random = Object.hasOwn(options, 'random') && options.random !== undefined
      ? options.random
      : defaultRandom;
    merged.tokenPrefix = Object.hasOwn(options, 'tokenPrefix') && options.tokenPrefix !== undefined
      ? options.tokenPrefix
      : defaultTokenPrefix;
    merged.hidden = Object.hasOwn(options, 'hidden') && options.hidden !== undefined
      ? options.hidden
      : globalHidden;
    merged.offline = Object.hasOwn(options, 'offline') && options.offline !== undefined
      ? options.offline
      : globalOffline;

    const guard = createRefreshGuardInternal(merged, nextRegistryTokenSeq);
    guards.set(key, guard);
    return guard;
  }

  function get(key) {
    assertKey(key);
    return guards.get(key);
  }

  function has(key) {
    assertKey(key);
    return guards.has(key);
  }

  function remove(key) {
    assertKey(key);
    return guards.delete(key);
  }

  function keys() {
    return Object.freeze(Array.from(guards.keys()));
  }

  function size() {
    return guards.size;
  }

  function setGlobalFlags(flags) {
    assertRegistryNotDisposed();
    assertPlainObject('flags', flags);
    const hasHidden = Object.hasOwn(flags, 'hidden') && flags.hidden !== undefined;
    const hasOffline = Object.hasOwn(flags, 'offline') && flags.offline !== undefined;

    if (hasHidden) {
      assertBoolean('hidden', flags.hidden);
    }
    if (hasOffline) {
      assertBoolean('offline', flags.offline);
    }

    if (!hasHidden && !hasOffline) {
      return Object.freeze({
        hidden: globalHidden,
        offline: globalOffline,
        paused: globalHidden || globalOffline,
        updatedCount: 0,
      });
    }

    if (hasHidden) {
      globalHidden = flags.hidden;
    }
    if (hasOffline) {
      globalOffline = flags.offline;
    }

    const patch = Object.create(null);
    if (hasHidden) {
      patch.hidden = globalHidden;
    }
    if (hasOffline) {
      patch.offline = globalOffline;
    }

    let updatedCount = 0;
    for (const guard of guards.values()) {
      if (!guard.isDisposed()) {
        guard.setFlags(patch);
        updatedCount += 1;
      }
    }

    return Object.freeze({
      hidden: globalHidden,
      offline: globalOffline,
      paused: globalHidden || globalOffline,
      updatedCount,
    });
  }

  function dispose() {
    if (registryDisposed) {
      return Object.freeze({
        disposed: true,
        disposedCount: 0,
      });
    }
    registryDisposed = true;
    const disposedCount = guards.size;
    for (const guard of guards.values()) {
      guard.dispose();
    }
    guards.clear();
    return Object.freeze({
      disposed: true,
      disposedCount,
    });
  }

  function isDisposed() {
    return registryDisposed;
  }

  function canRefresh(key) {
    return requireGuard(key).canRefresh();
  }

  function begin(key, meta) {
    return requireGuard(key).begin(meta);
  }

  function complete(key, token, meta) {
    return requireGuard(key).complete(token, meta);
  }

  function fail(key, token, meta) {
    return requireGuard(key).fail(token, meta);
  }

  function cancel(key, token, meta) {
    return requireGuard(key).cancel(token, meta);
  }

  function run(key, task, meta) {
    return requireGuard(key).run(task, meta);
  }

  function planNextRefresh(key) {
    return requireGuard(key).planNextRefresh();
  }

  function getAggregateStats(statsOptions = {}) {
    assertPlainObject('statsOptions', statsOptions);
    const includeByKey = Object.hasOwn(statsOptions, 'includeByKey') && statsOptions.includeByKey !== undefined
      ? statsOptions.includeByKey
      : true;
    assertBoolean('includeByKey', includeByKey);

    let inFlightCount = 0;
    let pausedCount = 0;
    let readyCount = 0;
    let backingOffCount = 0;

    let attempts = 0;
    let started = 0;
    let succeeded = 0;
    let failed = 0;
    let cancelled = 0;
    let rejected = 0;

    let rejInFlight = 0;
    let rejOffline = 0;
    let rejHidden = 0;
    let rejBackoff = 0;
    let rejMinInterval = 0;

    const byKey = includeByKey ? Object.create(null) : null;

    for (const [key, guard] of guards.entries()) {
      const snap = guard.getStats();
      if (byKey !== null) {
        defineFrozenProp(byKey, key, snap);
      }

      if (snap.inFlight) inFlightCount += 1;
      if (snap.paused) pausedCount += 1;
      if (snap.canRefresh) readyCount += 1;
      if (snap.consecutiveFailures > 0) backingOffCount += 1;

      attempts = safeAdd(attempts, snap.totals.attempts);
      started = safeAdd(started, snap.totals.started);
      succeeded = safeAdd(succeeded, snap.totals.succeeded);
      failed = safeAdd(failed, snap.totals.failed);
      cancelled = safeAdd(cancelled, snap.totals.cancelled);
      rejected = safeAdd(rejected, snap.totals.rejected);

      rejInFlight = safeAdd(rejInFlight, snap.rejectionsByReason.in_flight);
      rejOffline = safeAdd(rejOffline, snap.rejectionsByReason.offline);
      rejHidden = safeAdd(rejHidden, snap.rejectionsByReason.hidden);
      rejBackoff = safeAdd(rejBackoff, snap.rejectionsByReason.backoff);
      rejMinInterval = safeAdd(rejMinInterval, snap.rejectionsByReason.min_interval);
    }

    return Object.freeze({
      count: guards.size,
      inFlightCount,
      pausedCount,
      readyCount,
      backingOffCount,
      totals: Object.freeze({
        attempts,
        started,
        succeeded,
        failed,
        cancelled,
        rejected,
      }),
      rejectionsByReason: Object.freeze({
        in_flight: rejInFlight,
        offline: rejOffline,
        hidden: rejHidden,
        backoff: rejBackoff,
        min_interval: rejMinInterval,
      }),
      byKey: byKey === null ? null : Object.freeze(byKey),
    });
  }

  return Object.freeze({
    register,
    get,
    has,
    delete: remove,
    keys,
    size,
    setGlobalFlags,
    dispose,
    isDisposed,
    canRefresh,
    begin,
    complete,
    fail,
    cancel,
    run,
    planNextRefresh,
    getAggregateStats,
  });
}
