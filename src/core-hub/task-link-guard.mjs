function checkCapacity(maxEntries) {
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) {
    throw new RangeError('maxEntries 必须为正整数');
  }
}

export function createSequenceGuard() {
  const channels = new Map();
  let issued = 0;
  let applied = 0;
  let droppedStale = 0;

  function begin(channel = 'default') {
    const seq = (channels.get(channel)?.seq ?? 0) + 1;
    channels.set(channel, { seq, active: true });
    issued++;
    return Object.freeze({ channel, seq });
  }

  function isLatest(ticket) {
    const current = channels.get(ticket?.channel);
    return current?.active === true && current.seq === ticket.seq;
  }

  function accept(ticket, applyFn) {
    if (!isLatest(ticket)) {
      droppedStale++;
      return { applied: false, reason: 'stale' };
    }
    const value = applyFn();
    applied++;
    return { applied: true, value };
  }

  function reset(channel = 'default') {
    // 保留高水位，避免下一张票据再次使用旧序号。
    const current = channels.get(channel);
    if (current) current.active = false;
  }

  return { begin, isLatest, accept, reset, stats: () => ({ issued, applied, droppedStale }) };
}

export function createIdempotencyCache({
  ttlMs = 30_000,
  maxEntries = 500,
  now = () => Date.now(),
} = {}) {
  checkCapacity(maxEntries);
  if (!Number.isFinite(ttlMs) || ttlMs < 0) throw new RangeError('ttlMs 必须为非负有限数');

  const entries = new Map();
  let hits = 0;
  let misses = 0;
  let inflightHits = 0;
  let evictions = 0;
  let failures = 0;

  function lookup(key, time) {
    const entry = entries.get(key);
    if (entry && entry.expiresAt !== null && entry.expiresAt <= time) {
      entries.delete(key);
      return undefined;
    }
    return entry;
  }

  function prune(time) {
    for (const key of entries.keys()) lookup(key, time);
  }

  // 保持同步返回，确保并发调用拿到同一个 Promise 对象。
  function run(key, fn) {
    const time = now();
    const cached = lookup(key, time);
    if (cached) {
      hits++;
      if (cached.expiresAt === null) inflightHits++;
      return cached.promise;
    }

    misses++;
    if (entries.size >= maxEntries) prune(time);
    if (entries.size >= maxEntries) {
      entries.delete(entries.keys().next().value);
      evictions++;
    }

    const pending = Promise.withResolvers();
    const entry = { promise: pending.promise, expiresAt: null };
    entries.set(key, entry);
    entry.promise.then(
      () => { entry.expiresAt = now() + ttlMs; },
      () => {
        failures++;
        // 删除或淘汰后，同键可能已经有了新任务。
        if (entries.get(key) === entry) entries.delete(key);
      },
    );
    try {
      pending.resolve(fn());
    } catch (error) {
      pending.reject(error);
    }
    return entry.promise;
  }

  function stats() {
    prune(now());
    return { size: entries.size, hits, misses, inflightHits, evictions, failures };
  }

  return {
    run,
    has: key => lookup(key, now()) !== undefined,
    delete: key => entries.delete(key),
    clear: () => entries.clear(),
    stats,
  };
}

const permanentStatuses = new Set([400, 401, 403, 404, 409]);
const transientCodes = new Set([
  'ECONNRESET', 'ECONNREFUSED', 'ECONNABORTED', 'ETIMEDOUT', 'EPIPE', 'EAI_AGAIN',
  'ENETUNREACH', 'ENETDOWN', 'EHOSTUNREACH', 'ERR_NETWORK', 'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'UND_ERR_SOCKET',
]);

function statusOf(error) {
  const value = error?.status ?? error?.statusCode ?? error?.response?.status ?? error?.code;
  if (typeof value !== 'number' && typeof value !== 'string') return undefined;
  const status = Number(value);
  return Number.isInteger(status) && status >= 100 ? status : undefined;
}

function isPermanent(error) {
  return error?.name === 'AbortError' || error?.code === 'ABORT_ERR' ||
    error?.name === 'ValidationError' || error?.name === 'ZodError' ||
    /^(?:ERR_)?VALIDATION(?:_ERROR|_FAILED)?$/i.test(error?.code) ||
    /\bvalidation (?:failed|error)\b/i.test(error?.message);
}

function isTransient(error, status) {
  if (status !== undefined) return status === 429 || (status >= 500 && status < 600);
  // fetch 的外层消息可能相同，优先采信底层的具体错误码。
  const code = error?.cause?.code ?? error?.code;
  if (typeof code === 'string') return transientCodes.has(code);
  return [error, error?.cause].some(reason =>
    reason?.name === 'NetworkError' || reason?.name === 'TimeoutError' ||
    /^(?:fetch failed|failed to fetch|network ?error|network request failed|socket hang up|timeout|request timed out)\b/i.test(reason?.message),
  );
}

function abortError(signal) {
  return signal.reason?.name === 'AbortError'
    ? signal.reason
    : new DOMException('操作已取消', 'AbortError');
}

async function abortable(signal, start) {
  if (!signal) return start();
  if (signal.aborted) throw abortError(signal);

  let onAbort;
  try {
    return await new Promise((resolve, reject) => {
      onAbort = () => reject(abortError(signal));
      signal.addEventListener('abort', onAbort, { once: true });
      Promise.resolve(start()).then(resolve, reject);
    });
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

async function wait(ms, signal) {
  let timer;
  try {
    await abortable(signal, () => new Promise(resolve => {
      timer = setTimeout(resolve, ms);
      timer?.unref?.();
    }));
  } finally {
    clearTimeout(timer);
  }
}

export async function retryWithBackoff(fn, {
  retries = 2,
  baseMs = 80,
  maxMs = 1500,
  jitter = 0.25,
  signal,
  shouldRetry,
  random = Math.random,
} = {}) {
  if (!Number.isSafeInteger(retries) || retries < 0) throw new RangeError('retries 必须为非负整数');
  if (![baseMs, maxMs].every(ms => Number.isFinite(ms) && ms >= 0) || maxMs > 2_147_483_647) {
    throw new RangeError('退避时间超出有效范围');
  }
  if (!Number.isFinite(jitter) || jitter < 0 || jitter > 1) throw new RangeError('jitter 必须在 0 到 1 之间');

  let delay = Math.min(baseMs, maxMs);
  for (let attempt = 0; ; attempt++) {
    try {
      const value = await abortable(signal, () => fn(attempt, signal));
      if (signal?.aborted) throw abortError(signal);
      return value;
    } catch (error) {
      if (signal?.aborted) throw abortError(signal);
      if (attempt >= retries || isPermanent(error) || isPermanent(error?.cause)) throw error;
      const status = statusOf(error);
      const causeStatus = statusOf(error?.cause);
      if (permanentStatuses.has(status) || permanentStatuses.has(causeStatus)) throw error;
      const retry = shouldRetry
        ? await abortable(signal, () => shouldRetry(error, attempt))
        : isTransient(error, status ?? causeStatus);
      if (signal?.aborted) throw abortError(signal);
      if (!retry) throw error;

      const factor = jitter === 0 ? 1 : 1 + (2 * random() - 1) * jitter;
      await wait(Math.min(maxMs, Math.round(delay * factor)), signal);
      delay = Math.min(maxMs, delay * 2);
    }
  }
}

const invisible = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;

function cleanText(value) {
  if (typeof value !== 'string') return '';
  let text = '';
  for (const char of value) {
    if (invisible.test(char)) continue;
    if (text.length + char.length > 200) break;
    text += char;
  }
  return text;
}

export function createLinkDiagnostics({ maxEntries = 200 } = {}) {
  checkCapacity(maxEntries);
  const buffer = [];
  let cursor = 0;
  let totalRecorded = 0;
  let errorCount = 0;

  function record({ at, stage, code, elapsedMs, ok = true, summary }) {
    const event = {
      at: Number.isFinite(at) ? at : Date.now(),
      stage: cleanText(stage),
      code: Number.isFinite(code) ? code : cleanText(code),
      elapsedMs: Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0,
      ok: Boolean(ok),
      summary: cleanText(summary),
    };
    buffer[cursor] = event;
    cursor = (cursor + 1) % maxEntries;
    totalRecorded++;
    if (!event.ok) errorCount++;
  }

  function list({ limit = buffer.length, onlyErrors = false } = {}) {
    const result = [];
    for (let i = 1; i <= buffer.length && result.length < limit; i++) {
      const event = buffer[(cursor - i + maxEntries) % maxEntries];
      if (!onlyErrors || !event.ok) result.push({ ...event });
    }
    return result.reverse();
  }

  function summaryByStage() {
    // 只遍历仍在环中的事件，覆盖后不再保留旧阶段或旧峰值。
    const stages = new Map();
    for (const { stage, elapsedMs, ok } of buffer) {
      if (!stages.has(stage)) {
        stages.set(stage, { count: 0, errorCount: 0, avgMs: 0, maxMs: 0 });
      }
      const group = stages.get(stage);
      group.count++;
      if (!ok) group.errorCount++;
      group.avgMs += elapsedMs;
      group.maxMs = Math.max(group.maxMs, elapsedMs);
    }
    for (const group of stages.values()) group.avgMs /= group.count;
    return Object.fromEntries(stages);
  }

  function clear() {
    buffer.length = 0;
    cursor = totalRecorded = errorCount = 0;
  }

  function stats() {
    const stored = buffer.length;
    return { totalRecorded, stored, dropped: totalRecorded - stored, errorCount };
  }

  return { record, list, summaryByStage, clear, stats };
}

export function createGuardedInvoker({
  retries = 2,
  baseMs = 60,
  maxMs = 1000,
  ttlMs = 15_000,
  maxEntries = 300,
  maxDiagnostics = 200,
} = {}) {
  function createState() {
    return {
      sequence: createSequenceGuard(),
      cache: createIdempotencyCache({ ttlMs, maxEntries }),
      retry: { attempts: 0, retries: 0 },
      diagnostics: createLinkDiagnostics({ maxEntries: maxDiagnostics }),
      pending: new Map(),
      lifetime: new AbortController(),
    };
  }

  let state = createState();

  function execute(current, fn, signal) {
    const signals = [current.lifetime.signal];
    if (signal) signals.push(signal);
    return retryWithBackoff((attempt, activeSignal) => {
      current.retry.attempts++;
      if (attempt > 0) current.retry.retries++;
      return fn(attempt, activeSignal);
    }, { retries, baseMs, maxMs, signal: AbortSignal.any(signals) });
  }

  async function runShared(current, key, fn, signal) {
    if (key == null) return execute(current, fn, signal);

    const { cache, pending } = current;
    let job;
    let work;
    try {
      return await abortable(signal, () => {
        work = cache.run(key, () => {
          const started = { controller: new AbortController(), users: 0 };
          pending.set(key, started);
          return execute(current, fn, started.controller.signal).finally(() => {
            if (pending.get(key) === started) pending.delete(key);
          });
        });
        job = pending.get(key);
        if (job) job.users++;
        return work;
      });
    } finally {
      // 共享的是底层操作，单个等待者取消不能中断其他频道。
      if (job && --job.users === 0 && signal?.aborted) {
        if (pending.get(key) === job) cache.delete(key);
        job.controller.abort();
        // 等待底层清理退避定时器，向调用者保留其原始取消原因。
        await work.catch(() => {});
      }
    }
  }

  async function call({ channel, idempotencyKey, stage = 'invoke', signal, fn, onApply }) {
    const current = state;
    const start = Date.now();
    function record(code, ok, summary) {
      const at = Date.now();
      current.diagnostics.record({ at, stage, code, elapsedMs: at - start, ok, summary });
    }

    try {
      if (signal?.aborted) throw abortError(signal);
      const ticket = current.sequence.begin(channel);
      const value = await runShared(current, idempotencyKey, fn, signal);
      if (current !== state) return { applied: false, reason: 'stale' };
      if (signal?.aborted) throw abortError(signal);

      const result = current.sequence.accept(ticket, () => onApply?.(value));
      if (!result.applied) {
        record('STALE', true, '已丢弃旧响应');
        return result;
      }
      await result.value;
      record('OK', true, '调用完成');
      return { applied: true, value };
    } catch (error) {
      if (current !== state) return { applied: false, reason: 'stale' };
      if (error?.name === 'AbortError') {
        record('ABORTED', false, '调用已取消');
      } else {
        const status = statusOf(error) ?? statusOf(error?.cause);
        record(status >= 400 && status < 600 ? status : 'ERROR', false, '调用失败');
      }
      throw error;
    }
  }

  function snapshot() {
    const { sequence, cache, retry, diagnostics } = state;
    return {
      sequence: sequence.stats(),
      cache: cache.stats(),
      retry: { ...retry },
      diagnostics: diagnostics.stats(),
      byStage: diagnostics.summaryByStage(),
      events: diagnostics.list(),
    };
  }

  function reset() {
    // 先切换代际，再取消旧任务；迟到的回调只持有旧组件。
    const previous = state;
    state = createState();
    previous.lifetime.abort();
  }

  return { call, snapshot, reset };
}
