import { AsyncLocalStorage } from 'node:async_hooks';

const flushContext = new AsyncLocalStorage();

// 每组只分配一个槽位。覆盖时只替换内容，通道内和跨通道的顺序都不变。
function createBatch() {
  const positions = new Map();
  const slots = [];

  function add(event) {
    const { type, key = '' } = event;
    let byKey = positions.get(type);
    if (!byKey) {
      byKey = new Map();
      positions.set(type, byKey);
    }

    const existing = byKey.get(key);
    if (existing) {
      existing.event = event;
      return;
    }
    const slot = { event };
    byKey.set(key, slot);
    slots.push(slot);
    return slot;
  }

  return { slots, add };
}

export function coalesceEvents(events, { keyFn } = {}) {
  if (keyFn !== undefined) {
    const groups = new Map();
    for (const event of events) groups.set(keyFn(event), event);
    return [...groups.values()];
  }

  const batch = createBatch();
  for (const event of events) batch.add(event);
  return batch.slots.map(slot => slot.event);
}

function snapshotPayload(payload) {
  if (payload === null || typeof payload !== 'object') return payload;
  if (Buffer.isBuffer(payload)) return Buffer.from(payload);
  try {
    return structuredClone(payload);
  } catch (error) {
    // 兼容 R1 允许传入包含函数等不可结构化克隆的对象。
    if (error.name === 'DataCloneError') return payload;
    throw error;
  }
}

function createChannel({
  windowMs = 80,
  maxWaitMs = 400,
  maxPending = 256,
  immediateTypes = ['job.phase', 'approval.needed'],
  now = () => Date.now(),
}) {
  if (typeof now !== 'function') throw new TypeError('now must be a function');
  for (const [name, ms] of Object.entries({ windowMs, maxWaitMs })) {
    if (!Number.isInteger(ms) || ms < 0 || ms > 2_147_483_647) {
      throw new RangeError(`${name} must be an integer between 0 and 2147483647`);
    }
  }
  if (!Number.isSafeInteger(maxPending) || maxPending < 1) {
    throw new RangeError('maxPending must be a positive integer');
  }

  return {
    windowMs, maxWaitMs, maxPending, now, immediate: new Set(immediateTypes),
    batch: createBatch(), timer: undefined, timerAt: undefined, deadline: undefined,
  };
}

// 所有通道共用一个出口。Set 按插入顺序遍历，也能接住回调内追加的新批次。
function createDeliveryQueue(flush, counts) {
  const ready = new Set();
  let active;
  let completion;
  let waiting = 0;

  async function drain() {
    for (const events of ready) {
      ready.delete(events);
      const size = events.length;
      waiting -= size;
      active = {};
      try {
        const result = flushContext.run(active, flush, events);
        if (typeof result?.then === 'function') await result;
        counts.emitted += size;
      } catch {
        counts.flushErrors++;
      }
    }
    active = undefined;
  }

  return {
    send(events) {
      ready.add(events);
      waiting += events.length;
      if (!active) completion = drain();
    },
    get waiting() { return waiting; },
    get completion() {
      // 回调内 await 自己的冲刷会互相等待；重入时只排队，外部仍可等到队列清空。
      if (active && flushContext.getStore() !== active) return completion;
    },
    clear() {
      ready.clear();
      waiting = 0;
    },
  };
}

export function createEventCoalescer({ flush, ...defaultOptions } = {}) {
  return createChannelCoalescer({ flush, defaultOptions });
}

export function createChannelCoalescer({ flush, channels = {}, defaultOptions = {} } = {}) {
  if (typeof flush !== 'function') throw new TypeError('flush must be a function');
  const fallback = createChannel(defaultOptions);
  const routes = new Map(Object.entries(channels)
    .sort(([a], [b]) => b.length - a.length)
    .map(([prefix, options]) => [prefix, createChannel({ ...defaultOptions, ...options })]));
  const all = [fallback, ...routes.values()];
  const pending = new Set();
  const counts = {
    pushed: 0, emitted: 0, coalesced: 0, immediate: 0, urgentFlushes: 0, flushErrors: 0,
  };
  const delivery = createDeliveryQueue(flush, counts);
  let paused = false;
  let disposal;

  function route(event) {
    if (routes.has(event.channel)) return routes.get(event.channel);
    for (const [prefix, channel] of routes) {
      if (event.type.startsWith(prefix)) return channel;
    }
    return fallback;
  }

  function stats() {
    return { ...counts, pending: pending.size + delivery.waiting };
  }

  function cancelTimer(channel) {
    clearTimeout(channel.timer);
    channel.timer = undefined;
  }

  function reset(channel) {
    cancelTimer(channel);
    if (channel.batch.slots.length) channel.batch = createBatch();
  }

  function flushChannel(channel) {
    const { slots } = channel.batch;
    if (!slots.length) return;
    reset(channel);
    for (const slot of slots) pending.delete(slot);
    delivery.send(slots.map(slot => slot.event));
  }

  function flushNow() {
    if (pending.size) {
      // 一次摘下所有通道，避免回调重入改写尚未冲刷的通道。
      const events = Array.from(pending, slot => slot.event);
      pending.clear();
      all.forEach(reset);
      delivery.send(events);
    }
    return delivery.completion;
  }

  function schedule(channel) {
    const time = channel.now();
    if (channel.timer === undefined) channel.deadline = time + channel.maxWaitMs;
    // 只有静默窗口向后滑动，首条事件确定的截止点保持不变。
    const due = Math.min(time + channel.windowMs, channel.deadline);
    if (due <= time) {
      flushChannel(channel);
      return;
    }
    if (channel.timer !== undefined && channel.timerAt === due) return;
    clearTimeout(channel.timer);
    channel.timerAt = due;
    channel.timer = setTimeout(() => flushChannel(channel), due - time);
    channel.timer.unref?.();
  }

  function push(event) {
    if (disposal) return;
    const { type, key = '', payload = null } = event;
    if (typeof type !== 'string' || !type) throw new TypeError('event.type must be a non-empty string');
    const entry = { ...event, type, key, payload: snapshotPayload(payload) };
    const channel = route(entry);
    counts.pushed++;
    if (channel.immediate.has(type)) {
      counts.immediate++;
      delivery.send([entry]);
      return;
    }

    const slot = channel.batch.add(entry);
    if (slot) pending.add(slot);
    else counts.coalesced++;
    if (channel.batch.slots.length >= channel.maxPending) {
      counts.urgentFlushes++;
      flushChannel(channel);
    } else if (!paused) {
      schedule(channel);
    }
  }

  function pause() {
    if (disposal || paused) return;
    paused = true;
    all.forEach(cancelTimer);
  }

  function resume() {
    if (disposal || !paused) return;
    paused = false;
    return flushNow();
  }

  function dispose() {
    if (!disposal) {
      const size = stats().pending;
      disposal = Object.freeze({ hadPending: size > 0, pending: size });
      all.forEach(reset);
      pending.clear();
      delivery.clear();
    }
    return disposal;
  }

  return { push, pause, resume, flushNow, dispose, stats };
}

export function formatCoalesceStats(statsObj) {
  const count = value => Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0;
  const pushed = count(statsObj?.pushed);
  const emitted = count(statsObj?.emitted);
  const coalesced = count(statsObj?.coalesced);
  const errors = count(statsObj?.flushErrors);
  const rate = pushed ? Math.round(Math.min(1, coalesced / pushed) * 10_000) / 100 : 0;
  return `投递 ${emitted} 条，合并 ${coalesced} 条，合并率 ${rate}%，错误 ${errors} 次`;
}
