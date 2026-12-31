function requireRecord(value, label) {
  if (value === null || typeof value !== 'object' ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new TypeError(`${label} 必须是普通对象`);
  }
  return value;
}

function isName(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function checkId(value, label) {
  if (!isName(value) && !Number.isFinite(value)) {
    throw new TypeError(`${label} 必须是非空字符串或有限数值`);
  }
}

function checkDuration(value, label) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} 必须是有限正数`);
  }
}

function clock(now) {
  if (typeof now !== 'function') throw new TypeError('now 必须是函数');
  return () => {
    const time = now();
    if (!Number.isFinite(time)) throw new TypeError('now 必须返回有限数值');
    return time;
  };
}

function buildGraph(input) {
  const graph = new Map();
  const edges = Array.isArray(input);
  const record = !edges && !(input instanceof Map);
  const entries = record ? Object.entries(requireRecord(input, '邻接表')) : input;

  for (const entry of entries) {
    const [holder, waitsFor] = edges ? [entry.holder, entry.waitsFor] : entry;
    checkId(holder, 'holder');
    const targets = edges && !Array.isArray(waitsFor) ? [waitsFor] : waitsFor;
    if (!Array.isArray(targets) && !(targets instanceof Set)) {
      throw new TypeError('邻接表的值必须是数组或 Set');
    }
    if (!graph.has(holder)) graph.set(holder, []);
    const neighbors = graph.get(holder);
    for (const target of targets) {
      checkId(target, 'waitsFor');
      // 普通对象的键都是字符串，数值目标也按同一规则匹配。
      neighbors.push(record ? String(target) : target);
    }
  }
  return graph;
}

export function detectLockCycle(waitForEdges) {
  const graph = buildGraph(waitForEdges);
  const finished = new Set();
  const active = new Map();
  const stack = [];

  // 用显式栈保存 DFS 路径，长等待链也不占用递归调用栈。
  function enter(node) {
    active.set(node, stack.length);
    stack.push({ node, neighbors: (graph.get(node) ?? []).values() });
  }

  for (const root of graph.keys()) {
    if (finished.has(root)) continue;
    enter(root);
    while (stack.length) {
      const frame = stack.at(-1);
      const { value: next, done } = frame.neighbors.next();
      if (done) {
        active.delete(frame.node);
        finished.add(frame.node);
        stack.pop();
      } else if (active.has(next)) {
        const cycle = stack.slice(active.get(next)).map(({ node }) => node);
        cycle.push(next);
        return { hasCycle: true, cycle };
      } else if (!finished.has(next)) {
        enter(next);
      }
    }
  }
  return { hasCycle: false, cycle: [] };
}

// 普通队列与调度器共用同一套老化、FIFO 和出队统计逻辑。
function createQueueState(options, activeIds) {
  const { agingStepMs = 10_000, maxBoost = 5, now = () => Date.now() } =
    requireRecord(options, '队列选项');
  checkDuration(agingStepMs, 'agingStepMs');
  if (!Number.isSafeInteger(maxBoost) || maxBoost < 0) {
    throw new RangeError('maxBoost 必须是非负安全整数');
  }
  const readTime = clock(now);
  const pending = new Map();
  const counters = { enqueued: 0, dequeued: 0, maxWaitMs: 0, boostedDequeue: 0 };
  let sequence = 0;

  function inUse(id) {
    return pending.has(id) || activeIds?.has(id);
  }

  function enqueue(item, options = {}) {
    const { priority = 0, id } = requireRecord(options, '入队选项');
    if (!Number.isFinite(priority)) throw new TypeError('priority 必须是有限数值');
    let key = id;
    if (key === undefined) {
      do { key = `item-${++sequence}`; } while (inUse(key));
    } else {
      checkId(key, 'id');
      if (inUse(key)) throw new RangeError('id 已在使用中');
    }
    pending.set(key, { id: key, item, priority, enqueuedAt: readTime() });
    counters.enqueued++;
    return key;
  }

  function pick(eligible) {
    if (!pending.size) return undefined;
    const time = readTime();
    let best;
    // Map 按入队顺序遍历，仅严格高分才能替换当前候选。
    for (const entry of pending.values()) {
      if (eligible && !eligible(entry.item)) continue;
      const waitMs = Math.max(0, time - entry.enqueuedAt);
      const boost = Math.min(maxBoost, Math.floor(waitMs / agingStepMs));
      const score = entry.priority + boost;
      if (!best || score > best.score) best = { entry, waitMs, boost, score };
    }
    return best;
  }

  function consume(best) {
    if (!best) return undefined;
    pending.delete(best.entry.id);
    counters.dequeued++;
    counters.maxWaitMs = Math.max(counters.maxWaitMs, best.waitMs);
    if (best.boost > 0) counters.boostedDequeue++;
    return best.entry.item;
  }

  return { enqueue, pending, pick, consume, stats: () => ({ ...counters }) };
}

export function createAgingQueue(options = {}) {
  const { enqueue, pending, pick, consume, stats } = createQueueState(options);
  return {
    enqueue,
    dequeue: () => consume(pick()),
    remove(id) {
      checkId(id, 'id');
      return pending.delete(id);
    },
    peek: () => pick()?.entry.item,
    size: () => pending.size,
    stats,
  };
}

function orderedKeys(resourceKeys) {
  if (!Array.isArray(resourceKeys)) throw new TypeError('资源列表必须是数组');
  const resources = [...new Set(resourceKeys)];
  if (!resources.every(isName)) throw new TypeError('资源名必须是非空字符串');
  return Object.freeze(resources.sort());
}

function deadline(start, duration) {
  const end = start + duration;
  if (!Number.isFinite(end) || end <= start) {
    throw new RangeError('租约到期时间超出可用范围');
  }
  return end;
}

export function createOrderedResourceLocker(options = {}) {
  const { leaseMs = 60_000, now = () => Date.now() } = requireRecord(options, '锁选项');
  checkDuration(leaseMs, 'leaseMs');
  const readTime = clock(now);
  const locks = new Map();
  let sequence = 0;

  function reapAt(time) {
    let count = 0;
    for (const [key, lease] of locks) {
      if (lease.expiresAt <= time) {
        locks.delete(key);
        count++;
      }
    }
    return count;
  }

  function acquire(resourceKeys, ownerId) {
    checkId(ownerId, 'ownerId');
    const resources = orderedKeys(resourceKeys);
    if (!resources.length) throw new TypeError('resourceKeys 必须是非空数组');

    const acquiredAt = readTime();
    const expiresAt = deadline(acquiredAt, leaseMs);
    reapAt(acquiredAt);
    // 同步预检全部资源后才写入，冲突时没有需要回滚的部分持有。
    const conflicts = resources.filter(key => locks.has(key));
    if (conflicts.length) return { ok: false, code: 'LOCKED', conflicts };

    const leaseId = `lease-${++sequence}`;
    const lease = Object.freeze({ leaseId, ownerId, acquiredAt, expiresAt });
    for (const key of resources) locks.set(key, lease);

    function release() {
      let released = false;
      for (const key of resources) {
        if (locks.get(key)?.leaseId === leaseId) {
          locks.delete(key);
          released = true;
        }
      }
      return released;
    }

    return { ok: true, leaseId, resources, release };
  }

  function renew(leaseId, extraMs) {
    checkDuration(extraMs, 'extraMs');
    reapAt(readTime());
    let renewed;
    for (const [key, lease] of locks) {
      if (lease.leaseId !== leaseId) continue;
      // 整组资源共享新的不可变记录，已交出的快照保持原样。
      renewed ??= Object.freeze({ ...lease, expiresAt: deadline(lease.expiresAt, extraMs) });
      locks.set(key, renewed);
    }
    return renewed !== undefined;
  }

  return {
    acquire,
    renew,
    reapExpired: () => reapAt(readTime()),
    snapshot() {
      reapAt(readTime());
      return Object.freeze(Object.fromEntries(locks));
    },
  };
}

export function createFairTaskDispatcher(options = {}) {
  const { agingStepMs, maxBoost, leaseMs, maxConcurrent = 4, now } =
    requireRecord(options, '调度器选项');
  if (!Number.isSafeInteger(maxConcurrent) || maxConcurrent < 1) {
    throw new RangeError('maxConcurrent 必须是正安全整数');
  }
  const active = new Set();
  const queue = createQueueState({ agingStepMs, maxBoost, now }, active);
  const locker = createOrderedResourceLocker({ leaseMs, now });
  let completed = 0;
  let failed = 0;
  let batch;
  let dispatching = false;

  function submit(task, options = {}) {
    const { id, priority = 0, resources = [] } = requireRecord(options, '提交选项');
    const key = queue.enqueue({ task, resources: orderedKeys(resources) }, { id, priority });
    dispatch();
    return key;
  }

  function claim() {
    if (active.size >= maxConcurrent || !queue.pending.size) return;
    const locks = locker.snapshot();
    const best = queue.pick(({ resources }) => resources.every(key => !Object.hasOwn(locks, key)));
    if (!best) return;

    // 选中、拿锁、出队和占用并发槽之间没有异步切换点。
    const { id, priority, item: { task, resources } } = best.entry;
    const lease = resources.length ? locker.acquire(resources, id) : undefined;
    if (lease && !lease.ok) return;
    queue.consume(best);
    active.add(id);
    return { id, priority, task, resources, lease };
  }

  async function execute(job, executorFn, report) {
    const { id, task, priority, resources, lease } = job;
    try {
      const result = await executorFn(task, {
        id, priority, resources, leaseId: lease?.leaseId,
        renew: extraMs => lease ? locker.renew(lease.leaseId, extraMs) : false,
      });
      completed++;
      if (report) report.completed++;
      return result;
    } catch (error) {
      failed++;
      if (!report) throw error;
      report.failed++;
      report.errors.push({ id, error });
    } finally {
      lease?.release();
      active.delete(id);
      dispatch();
    }
  }

  async function runNext(executorFn) {
    if (typeof executorFn !== 'function') throw new TypeError('executorFn 必须是函数');
    const job = claim();
    if (job) return execute(job, executorFn);
  }

  // 只有 drain 提供持续执行器。提交和释放都会唤醒它，避免轮询和整批等待。
  function dispatch() {
    if (!batch || dispatching) return;
    dispatching = true;
    try {
      // 执行器可能同步提交新任务或抛错，此时由本轮循环继续补位。
      let job;
      while ((job = claim())) {
        void execute(job, batch.executorFn, batch.report);
      }
      if (!active.size && !queue.pending.size) {
        batch.resolve(batch.report);
        batch = undefined;
      }
    } catch (error) {
      batch.reject(error);
      batch = undefined;
    } finally {
      dispatching = false;
    }
  }

  async function drain(options) {
    const { executorFn } = requireRecord(options, '排空选项');
    if (typeof executorFn !== 'function') throw new TypeError('executorFn 必须是函数');
    if (batch) {
      if (batch.executorFn !== executorFn) throw new Error('已有其他执行器正在排空队列');
      return batch.promise;
    }
    const pending = Promise.withResolvers();
    batch = { ...pending, executorFn, report: { completed: 0, failed: 0, errors: [] } };
    dispatch();
    return pending.promise;
  }

  function edgesFor(locks) {
    const edges = [];
    for (const { id, item } of queue.pending.values()) {
      const owners = new Set();
      for (const key of item.resources) {
        if (Object.hasOwn(locks, key)) owners.add(locks[key].ownerId);
      }
      for (const owner of owners) edges.push({ holder: id, waitsFor: owner });
    }
    return edges;
  }

  function stats() {
    const locks = locker.snapshot();
    return {
      queued: queue.pending.size, active: active.size, locks: Object.keys(locks).length,
      completed, failed, queue: queue.stats(), deadlock: detectLockCycle(edgesFor(locks)),
    };
  }

  return { submit, runNext, drain, waitGraph: () => edgesFor(locker.snapshot()), stats };
}
