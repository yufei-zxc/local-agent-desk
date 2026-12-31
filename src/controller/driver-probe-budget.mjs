const TIMED_OUT = Symbol('timed_out');

function read(object, key) {
  try {
    return object?.[key];
  } catch {
    return undefined;
  }
}

function listenForAbort(signal, cancel) {
  if (!signal) return () => {};
  if (signal.aborted) {
    cancel();
    return () => {};
  }
  signal.addEventListener('abort', cancel, { once: true });
  return () => signal.removeEventListener('abort', cancel);
}

function callSync(fn, input) {
  const value = fn(input);
  if (typeof value?.then === 'function') {
    // 即使误传了异步回调，也必须消费其迟到的拒绝。
    Promise.resolve(value).catch(() => {});
    throw new TypeError('回调必须同步返回');
  }
  return value;
}

function normalize(value) {
  if (typeof value === 'boolean') return { ok: value };
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const data = { ...value };
    // 防止动态访问器在复制后将结果变成新的 thenable。
    if (typeof data.then === 'function') delete data.then;
    if (typeof data.ok === 'boolean') return data;
  }
  return { ok: false, reason: 'invalid_result' };
}

function skipped(driver, reason, durationMs = 0) {
  return Object.freeze({ driver, ok: false, skipped: true, timeout: false, reason, durationMs });
}

async function probeOnce(driver, probeFn, startedAt, limitMs, now, active) {
  const controller = new AbortController();
  const stop = Promise.withResolvers();
  const cancel = () => {
    stop.resolve();
    controller.abort();
  };
  active.add(cancel);
  let timer;
  let data;
  try {
    timer = setTimeout(() => stop.resolve(TIMED_OUT), limitMs);
    timer.unref?.();
    // race 为探活本身注册拒绝处理器，超时或取消后仍会接住迟到的拒绝。
    const value = await Promise.race([probeFn(driver, { signal: controller.signal }), stop.promise]);
    data = value === TIMED_OUT ? TIMED_OUT : normalize(value);
  } catch {
    data = { ok: false, reason: 'probe_error' };
  } finally {
    clearTimeout(timer);
    active.delete(cancel);
  }

  // 同步阻塞可能让探活先于已到期的定时器返回，结算时再核对一次时钟。
  const durationMs = Math.max(0, now() - startedAt);
  if (controller.signal.aborted) return skipped(driver, 'aborted', durationMs);
  const timeout = data === TIMED_OUT || durationMs >= limitMs;
  if (timeout) {
    controller.abort();
    data = { ok: false, reason: 'timeout' };
  }
  return Object.freeze({ ...data, driver, skipped: false, timeout, durationMs });
}

function validateLimits(concurrency, perDriverTimeoutMs, totalBudgetMs) {
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError('concurrency 必须是正整数');
  }
  if (!Number.isFinite(perDriverTimeoutMs) || perDriverTimeoutMs <= 0 || perDriverTimeoutMs > 2_147_483_647) {
    throw new RangeError('perDriverTimeoutMs 必须在 Node.js 定时器支持的正数范围内');
  }
  if (!Number.isFinite(totalBudgetMs) || totalBudgetMs < 0) {
    throw new RangeError('totalBudgetMs 必须是非负有限数');
  }
}

export async function runBoundedProbes(drivers, probeFn, {
  concurrency = 4,
  perDriverTimeoutMs = 2000,
  totalBudgetMs = 4000,
  isSkipped = null,
  now = () => Date.now(),
  signal = null,
} = {}) {
  validateLimits(concurrency, perDriverTimeoutMs, totalBudgetMs);
  const start = now();
  const deadline = start + totalBudgetMs;
  const queue = Array.from(drivers);
  const results = new Array(queue.length);
  const active = new Set();
  let next = 0;
  let exhausted = false;

  async function worker() {
    while (next < queue.length) {
      const index = next++;
      const driver = queue[index];
      let startedAt = now();
      if (isSkipped && !signal?.aborted && !exhausted && startedAt < deadline) {
        try {
          if (callSync(isSkipped, driver)) {
            results[index] = skipped(driver, 'circuit_open');
            continue;
          }
        } catch {
          results[index] = Object.freeze({
            driver, ok: false, skipped: false, timeout: false, reason: 'skip_check_error', durationMs: 0,
          });
          continue;
        }
        startedAt = now();
      }

      if (signal?.aborted) {
        results[index] = skipped(driver, 'aborted');
        continue;
      }
      const remaining = deadline - startedAt;
      if (exhausted || remaining <= 0) {
        exhausted = true;
        results[index] = skipped(driver, 'budget_exhausted');
        continue;
      }

      const limitMs = Math.min(perDriverTimeoutMs, remaining);
      const result = await probeOnce(driver, probeFn, startedAt, limitMs, now, active);
      results[index] = result;
      // 即使时钟有取整误差，整批截止定时器到期后也不能再启动探活。
      if (result.timeout && limitMs === remaining) exhausted = true;
    }
  }

  // 每批只绑定一个外部监听器，与并发数无关。
  const unbind = listenForAbort(signal, () => {
    for (const cancel of active) cancel();
  });
  try {
    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  } finally {
    unbind();
  }
  let okCount = 0, failCount = 0, timeoutCount = 0, skippedCount = 0;
  for (const result of results) {
    if (result.skipped) skippedCount++;
    else if (result.timeout) timeoutCount++;
    else if (result.ok) okCount++;
    else failCount++;
  }
  return Object.freeze({
    results: Object.freeze(results), okCount, failCount, timeoutCount, skippedCount,
    durationMs: Math.max(0, now() - start),
  });
}

export function createGenerationProbeGate() {
  let generation = 0;
  let latest = null;
  const isCurrent = token => generation > 0 && token === generation;
  return Object.freeze({
    begin: () => ++generation,
    isCurrent,
    commit(token, value) {
      if (!isCurrent(token)) return false;
      latest = value;
      return true;
    },
    latest: () => latest,
  });
}

function count(n) {
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

export function summarizeProbeWave(wave) {
  return `在线 ${count(read(wave, 'okCount'))}，离线 ${count(read(wave, 'failCount'))}，` +
    `超时 ${count(read(wave, 'timeoutCount'))}，跳过 ${count(read(wave, 'skippedCount'))}，` +
    `总耗时 ${count(read(wave, 'durationMs'))}ms`;
}

function* rowsOf(wave) {
  const rows = read(wave, 'results');
  if (!Array.isArray(rows)) return;
  const length = read(rows, 'length');
  for (let i = 0; i < length; i++) yield read(rows, i);
}

function validId(id) {
  return (typeof id === 'string' && id.length > 0) || Number.isFinite(id);
}

function defaultIdOf(row) {
  const id = read(row, 'driverId') ?? read(row, 'id');
  if (validId(id)) return id;
  // R1 的布尔返回、超时和跳过项只在 driver 上带有身份信息。
  const driver = read(row, 'driver');
  if (validId(driver)) return driver;
  const fallback = read(driver, 'driverId') ?? read(driver, 'id');
  return validId(fallback) ? fallback : null;
}

function statusOf(row) {
  if (read(row, 'skipped') === true) return '跳过';
  if (read(row, 'timeout') === true) return '超时';
  return read(row, 'ok') === true ? '在线' : '离线';
}

function* statesOf(wave, idOf) {
  for (const row of rowsOf(wave)) {
    let id;
    try {
      id = callSync(idOf, row);
    } catch {
      continue;
    }
    if (validId(id)) yield { id, ok: statusOf(row) === '在线' };
  }
}

export function diffProbeWaves(prevWave, currWave, { idOf = defaultIdOf } = {}) {
  const diff = { recovered: [], degraded: [], stableOk: [], stableDown: [], added: [], removed: [] };
  const previous = [...statesOf(prevWave, idOf)];
  const indices = new Map();
  // 逆序入栈，同 ID 按出现次序一对一匹配，避免覆盖或反复 shift。
  for (let i = previous.length - 1; i >= 0; i--) {
    const { id } = previous[i];
    if (!indices.has(id)) indices.set(id, []);
    indices.get(id).push(i);
  }
  for (const { id, ok } of statesOf(currWave, idOf)) {
    const index = indices.get(id)?.pop();
    if (index === undefined) {
      diff.added.push(id);
      continue;
    }
    const wasOk = previous[index].ok;
    previous[index] = null;
    if (ok) (wasOk ? diff.stableOk : diff.recovered).push(id);
    else (wasOk ? diff.degraded : diff.stableDown).push(id);
  }
  for (const row of previous) {
    if (row) diff.removed.push(row.id);
  }
  for (const ids of Object.values(diff)) Object.freeze(ids);
  return Object.freeze(diff);
}

const SKIP_REASONS = new Set(['circuit_open', 'budget_exhausted', 'aborted']);
const FAILURE_REASONS = new Set(['probe_error', 'invalid_result', 'skip_check_error']);

function reasonOf(row, status) {
  if (status === '在线') return null;
  if (status === '超时') return 'timeout';
  const reason = read(row, 'reason');
  if (status === '跳过') return SKIP_REASONS.has(reason) ? reason : 'skipped';
  return FAILURE_REASONS.has(reason) ? reason : 'offline';
}

// 只缓存标量，避免把可变的驱动、返回对象或异常详情带进工作台快照。
function snapshotOf(wave, generation, aborted) {
  const results = wave.results.map(row => Object.freeze({
    driverId: defaultIdOf(row), ok: row.ok, skipped: row.skipped, timeout: row.timeout,
    durationMs: row.durationMs, reason: reasonOf(row, statusOf(row)),
  }));
  return Object.freeze({ ...wave, generation, aborted, results: Object.freeze(results) });
}

export function createProbeScheduler({
  probeFn,
  concurrency = 4,
  perDriverTimeoutMs = 2000,
  totalBudgetMs = 4000,
  minIntervalMs = 500,
  now = () => Date.now(),
} = {}) {
  if (typeof probeFn !== 'function') throw new TypeError('probeFn 必须是函数');
  validateLimits(concurrency, perDriverTimeoutMs, totalBudgetMs);
  if (!Number.isFinite(minIntervalMs) || minIntervalMs < 0) {
    throw new RangeError('minIntervalMs 必须是非负有限数');
  }
  const gate = createGenerationProbeGate();
  const pending = new Map();
  const counters = {
    requests: 0, totalWaves: 0, skippedCount: 0, mergedCount: 0,
    committedCount: 0, staleCount: 0, abortedCount: 0, errorCount: 0,
  };
  let lastStart = -Infinity;

  async function execute(job, drivers, { signal, isSkipped, cancelPrevious }) {
    const { generation, controller } = job;
    let unbind;
    try {
      unbind = listenForAbort(signal, () => controller.abort());
      if (cancelPrevious) {
        for (const old of pending.values()) {
          if (old.generation < generation) old.controller.abort();
        }
      }
      const wave = await runBoundedProbes(drivers, probeFn, {
        concurrency, perDriverTimeoutMs, totalBudgetMs, now, isSkipped, signal: controller.signal,
      });
      const snapshot = snapshotOf(wave, generation, controller.signal.aborted);
      if (snapshot.aborted) counters.abortedCount++;
      else if (gate.commit(generation, snapshot)) counters.committedCount++;
      else counters.staleCount++;
      return snapshot;
    } catch (error) {
      counters.errorCount++;
      throw error;
    } finally {
      unbind?.();
      pending.delete(generation);
    }
  }

  function run(drivers, { force = false, cancelPrevious = false, merge = true, signal, isSkipped } = {}) {
    const startedAt = now();
    counters.requests++;
    const latest = gate.latest();
    if (signal?.aborted) {
      counters.skippedCount++;
      return Promise.resolve(latest);
    }
    if (!force && !cancelPrevious) {
      const current = pending.get(counters.totalWaves);
      const tooSoon = startedAt - lastStart < minIntervalMs;
      if (current && !current.controller.signal.aborted && (merge || tooSoon)) {
        counters.mergedCount++;
        return current.promise;
      }
      if (tooSoon && gate.isCurrent(latest?.generation)) {
        counters.skippedCount++;
        return Promise.resolve(latest);
      }
    }

    const generation = gate.begin();
    counters.totalWaves = generation;
    lastStart = startedAt;
    // 在调用驱动或触发旧波次的 abort 回调前登记，允许同步重入时合并。
    const { promise, resolve, reject } = Promise.withResolvers();
    const job = { generation, controller: new AbortController(), promise };
    pending.set(generation, job);
    execute(job, drivers, { signal, isSkipped, cancelPrevious }).then(resolve, reject);
    return promise;
  }

  function stats() {
    const latest = gate.latest();
    return Object.freeze({
      ...counters, inFlight: pending.size, lastDurationMs: latest?.durationMs ?? 0,
      lastSummary: latest ? summarizeProbeWave(latest) : '',
    });
  }
  return Object.freeze({ run, latest: gate.latest, stats });
}

const PRIVATE_LABEL = /\b(?:bearer|authorization|password|secret|(?:access[_-]?|refresh[_-]?)?token|api[_-]?key)\b|:\/\/|@|\w*Error:|(?:^|[\r\n])\s*at\s/i;

function markdownLabel(value, fallback) {
  if (!validId(value)) return fallback;
  const text = String(value);
  // 标题和 ID 应为公开标签；疑似凭据、地址、异常栈整段替换。
  if (text.length > 256 || PRIVATE_LABEL.test(text)) return fallback;
  return text.replace(/[\r\n\u2028\u2029]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
    .replace(/[\\|`\[\]*_~!]/g, '\\$&');
}

export function formatProbeWaveMarkdown(wave, { title = '成员探活摘要' } = {}) {
  const lines = [`## ${markdownLabel(title, '成员探活摘要')}`, ''];
  const groups = new Map(['在线', '离线', '超时', '跳过'].map(status => [status, []]));
  let index = 0;
  for (const row of rowsOf(wave)) {
    const id = markdownLabel(defaultIdOf(row), `成员 ${++index}`);
    const status = statusOf(row);
    const duration = count(read(row, 'durationMs'));
    const reason = reasonOf(row, status);
    groups.get(status).push(`| ${status} | ${id} | ${duration}ms | ${reason ?? '—'} |`);
  }
  if (!index) return [...lines, '暂无探活结果。'].join('\n');
  lines.push('| 状态 | 成员 ID | 耗时 | 原因 |', '| --- | --- | ---: | --- |');
  for (const rows of groups.values()) {
    for (const row of rows) lines.push(row);
  }
  return lines.join('\n');
}
