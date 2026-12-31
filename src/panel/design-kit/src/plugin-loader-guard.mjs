import { types } from 'node:util';

const segment = /^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u;

function validId(id) {
  return typeof id === 'string' && segment.test(id) && !id.includes('..');
}

function validText(value) {
  return typeof value === 'string' && value.length > 0 &&
    value === value.trim() && !/\p{Cc}/u.test(value);
}

function validEntry(entry) {
  if (typeof entry !== 'string') return false;
  const path = entry.startsWith('./') ? entry.slice(2) : entry;
  return path.split('/').every(validId);
}

const fields = {
  id: validId,
  name: validText,
  category: validText,
  entry: validEntry,
  order: value => Number.isSafeInteger(value) && value >= 0,
};

export function validatePluginManifest(manifest) {
  if (manifest === null || typeof manifest !== 'object' || types.isProxy(manifest) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(manifest))) {
    return { ok: false, errors: ['清单必须是普通对象'] };
  }

  const errors = [];
  // 仅允许白名单内的自有数据字段，拒绝污染键、隐藏字段和访问器。
  if (Reflect.ownKeys(manifest).some(key => !Object.hasOwn(fields, key))) {
    errors.push('清单含有未允许的字段');
  }
  for (const [key, check] of Object.entries(fields)) {
    const field = Object.getOwnPropertyDescriptor(manifest, key);
    if (!field?.enumerable || !Object.hasOwn(field, 'value') || !check(field.value)) {
      errors.push(`${key} 缺失或无效`);
    }
  }
  return { ok: errors.length === 0, errors };
}

// 数组空位和访问器按非法项处理，不读取继承属性，也不执行调用方的 getter。
function arrayItem(items, index) {
  const field = Object.getOwnPropertyDescriptor(items, index);
  return field && Object.hasOwn(field, 'value') ? field.value : undefined;
}

export function auditPluginRegistry(manifests) {
  if (types.isProxy(manifests) || !Array.isArray(manifests)) {
    return {
      ok: false, total: 0, validCount: 0,
      invalidItems: [{ index: -1, errors: ['插件注册表必须是数组'] }],
      duplicateIds: [], duplicateOrders: [],
    };
  }

  const total = manifests.length;
  const invalidItems = [];
  const ids = new Set();
  const orders = new Set();
  const duplicateIds = new Set();
  const duplicateOrders = new Set();
  for (let index = 0; index < total; index++) {
    const manifest = arrayItem(manifests, index);
    const { ok, errors } = validatePluginManifest(manifest);
    if (!ok) {
      invalidItems.push({ index, errors });
      continue;
    }
    const { id, order } = manifest;
    if (ids.has(id)) duplicateIds.add(id);
    if (orders.has(order)) duplicateOrders.add(order);
    ids.add(id);
    orders.add(order);
  }
  return {
    ok: invalidItems.length === 0 && duplicateIds.size === 0,
    total, validCount: total - invalidItems.length, invalidItems,
    duplicateIds: [...duplicateIds], duplicateOrders: [...duplicateOrders],
  };
}

export function createPluginLoadGuard({
  loadModule,
  timeoutMs = 5000,
  failCooldownMs = 15000,
  maxCache = 128,
  now = () => Date.now(),
} = {}) {
  if (typeof loadModule !== 'function') throw new TypeError('loadModule 必须是函数');
  if (typeof now !== 'function') throw new TypeError('now 必须是函数');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
    throw new RangeError('timeoutMs 必须是 Node 定时器支持的正整数');
  }
  if (!Number.isSafeInteger(failCooldownMs) || failCooldownMs < 0) {
    throw new RangeError('failCooldownMs 必须是非负安全整数');
  }
  if (!Number.isSafeInteger(maxCache) || maxCache < 1) {
    throw new RangeError('maxCache 必须是正安全整数');
  }

  const cache = new Map();
  const inFlight = new Map();
  const failedAt = new Map();
  const counts = {
    hits: 0, misses: 0, coalesced: 0, cooldownHits: 0,
    timeouts: 0, failures: 0, evictions: 0,
  };

  function clockMs() {
    try {
      const time = now();
      if (Number.isFinite(time)) return time;
    } catch {
      // 注入时钟异常时退回系统时钟，避免覆盖加载结果或泄露异常。
    }
    return Date.now();
  }

  function cooldownRemaining(id) {
    const start = failedAt.get(id);
    if (start === undefined) return 0;
    const elapsed = Math.max(0, clockMs() - start);
    return Math.max(0, failCooldownMs - elapsed);
  }

  function peekStatus(id) {
    if (cache.has(id)) return 'cached';
    if (inFlight.has(id)) return 'loading';
    return cooldownRemaining(id) > 0 ? 'cooldown' : 'idle';
  }

  function load(id, { force = false } = {}) {
    if (!validId(id)) {
      return Promise.resolve({ ok: false, code: 'INVALID_ID', message: '无效的插件 ID' });
    }
    if (cache.has(id)) {
      counts.hits++;
      const module = cache.get(id);
      cache.delete(id);
      cache.set(id, module);
      return Promise.resolve({ ok: true, module, cached: true });
    }
    if (inFlight.has(id)) {
      counts.coalesced++;
      return inFlight.get(id);
    }
    const retryAfterMs = force === true ? 0 : cooldownRemaining(id);
    if (retryAfterMs > 0) {
      counts.cooldownHits++;
      return Promise.resolve({ ok: false, code: 'COOLDOWN', retryAfterMs });
    }
    failedAt.delete(id);

    counts.misses++;
    // 延迟到微任务才调用加载器，使同步抛错和重入也走同一个请求。
    const work = Promise.resolve().then(() => loadModule(id)).then(
      module => ({ ok: true, module, cached: false }),
      () => ({ ok: false, code: 'LOAD_FAILED', message: '插件加载失败' }),
    );
    let timer;
    const deadline = new Promise(resolve => {
      timer = setTimeout(() => {
        resolve({ ok: false, code: 'TIMEOUT', message: '插件加载超时' });
      }, timeoutMs);
      timer.unref();
    });

    // 只有竞速胜者可以提交状态；手动失效的旧请求不能覆盖新请求。
    const request = Promise.race([work, deadline]).then(result => {
      clearTimeout(timer);
      if (inFlight.get(id) !== request) return result;
      inFlight.delete(id);
      if (result.ok) {
        cache.set(id, result.module);
        if (cache.size > maxCache) {
          cache.delete(cache.keys().next().value);
          counts.evictions++;
        }
      } else {
        if (result.code === 'TIMEOUT') counts.timeouts++;
        else counts.failures++;
        if (failCooldownMs > 0) failedAt.set(id, clockMs());
      }
      return result;
    });
    inFlight.set(id, request);
    return request;
  }

  async function preloadBatch(ids, { concurrency = 4, signal } = {}) {
    if (types.isProxy(ids) || !Array.isArray(ids)) throw new TypeError('ids 必须是数组');
    if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
      throw new RangeError('concurrency 必须是正安全整数');
    }
    if (signal !== undefined && (types.isProxy(signal) || !(signal instanceof AbortSignal))) {
      throw new TypeError('signal 必须是 AbortSignal');
    }

    const summary = { loaded: 0, failed: 0, cooldown: 0, aborted: 0 };
    const queue = Array.from({ length: ids.length }, (_, index) => arrayItem(ids, index));
    let next = 0;
    async function worker() {
      // 领取任务和递增游标之间没有 await；取消只影响还未领取的项。
      while (next < queue.length && !signal?.aborted) {
        const result = await load(queue[next++]);
        if (result.ok) summary.loaded++;
        else if (result.code === 'COOLDOWN') summary.cooldown++;
        else summary.failed++;
      }
    }

    const workers = Math.min(concurrency, queue.length);
    await Promise.all(Array.from({ length: workers }, worker));
    summary.aborted = queue.length - next;
    return summary;
  }

  function evict(id) {
    if (!validId(id)) return false;
    if (failedAt.delete(id)) return true;
    if (!cache.delete(id) && !inFlight.delete(id)) return false;
    counts.evictions++;
    return true;
  }

  function clear() {
    counts.evictions += cache.size + inFlight.size;
    cache.clear();
    inFlight.clear();
    failedAt.clear();
  }

  function stats() {
    return { loaded: cache.size, ...counts, inFlight: inFlight.size };
  }

  return { load, preloadBatch, peekStatus, evict, clear, stats };
}
