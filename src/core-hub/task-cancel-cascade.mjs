import { AsyncLocalStorage } from 'node:async_hooks';

const terminal = new Set(['completed', 'failed', 'cancelled']);
const cleanupScope = new AsyncLocalStorage();

function checkNewId(tasks, id, parentId) {
  const validString = typeof id === 'string' && id.trim().length > 0;
  if (!validString && !Number.isFinite(id)) {
    throw new TypeError('Task ID must be a non-empty string or a finite number');
  }
  if (id === parentId) throw new Error(`Cycle detected: self-reference at task ${id}`);
  if (tasks.has(id)) throw new Error(`Duplicate task ID: ${id}`);
}

function getParent(tasks, parentId) {
  if (parentId === null) return null;
  const parent = tasks.get(parentId);
  if (!parent) throw new Error(`Missing parent task: ${parentId}`);
  return parent;
}

// 从右向左做前序遍历，再整体反转，得到同级顺序稳定的后序序列。
function postOrder(roots) {
  const stack = [...roots];
  const ordered = [];
  while (stack.length) {
    const task = stack.pop();
    ordered.push(task);
    for (const child of task.children) stack.push(child);
  }
  return ordered.reverse();
}

export function orderPostOrder(nodes) {
  const tasks = new Map();
  for (const { id, parentId = null } of nodes) {
    checkNewId(tasks, id, parentId);
    tasks.set(id, { id, parentId, children: [] });
  }

  const roots = [];
  for (const task of tasks.values()) {
    const parent = getParent(tasks, task.parentId);
    if (parent) parent.children.push(task);
    else roots.push(task);
  }

  const ordered = postOrder(roots);
  // 每个节点最多有一个父节点。排除缺失父节点后，只有含环的分量无法从根到达。
  if (ordered.length !== tasks.size) throw new Error('Cycle detected in task parent links');
  return ordered.map(task => task.id);
}

function publicTask({ id, parentId, label, status, depth }) {
  return Object.freeze({ id, parentId, label, status, depth });
}

// 路径可包含空格。命中时隐藏整个字段，避免仅替换前半段而泄露文件名。
const localPath = /[a-z]:[\\/]|\\\\[^\s\\]|(?:^|[^\w<])(?:~|\.{1,2})?\/[^\s/]|(?:~|\.{1,2})\\/i;
const sensitive = /(?:authorization|password|passwd|secret|token|(?:api|access|private)[-_ ]?key)["']?\s*[:=]|\bbearer\s+|@[\w.-]+\.|\d{11,}/i;
const link = /(?:\b[a-z][\w+.-]{0,31}:\/\/|\bwww\.|\b(?:javascript|data):)[^\s<>()\[\]|]*/gi;

function cleanText(value) {
  const text = String(value).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ');
  if (sensitive.test(text) || /\bfile:\/\//i.test(text)) return '【已脱敏】';
  const masked = text.replace(link, '【链接已隐藏】');
  return localPath.test(masked) ? '【已脱敏】' : masked;
}

function markdown(value) {
  return cleanText(value)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replace(/[\\|`*_~#!\[\]()]/g, '\\$&');
}

export function formatCancelReportMarkdown(report, { title = '级联取消报告' } = {}) {
  const { cancelled, failedCleanups, durationMs } = report;
  const lines = [`## ${markdown(title)}`, '', '| 指标 | 结果 |', '| --- | --- |'];
  if ('foundCount' in report) {
    lines.push(`| 发现孤儿 | ${markdown(report.foundCount)} |`);
  } else {
    lines.push(`| 根任务 | ${markdown(report.rootId)} |`, `| 访问任务 | ${report.visited.length} |`,
      `| 已结束 | ${report.alreadyDone.length} |`);
  }
  lines.push(`| 本次取消 | ${cancelled.length} |`, `| 清理失败 | ${failedCleanups.length} |`,
    `| 耗时 | ${markdown(durationMs)} ms |`, '');
  if (!failedCleanups.length) {
    lines.push('无清理失败。');
  } else {
    lines.push('### 失败明细', '', '| 任务 ID | 阶段 | 类型 | 错误 |', '| --- | --- | --- | --- |');
    for (const { id, stage, error, timedOut } of failedCleanups) {
      lines.push(`| ${markdown(id)} | ${markdown(stage)} | ${timedOut ? '超时' : '异常'} | ${markdown(error)} |`);
    }
  }
  return lines.join('\n');
}

function checkTimeout(timeoutMs) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > 2_147_483_647) {
    throw new RangeError('timeoutMs must be an integer between 0 and 2147483647');
  }
}

// 普通并发应等待同一次清理；只有从 cleanup 回调内形成的循环等待需要短路。
function wouldWaitOnSelf(caller, target) {
  const seen = new Set([target]);
  for (const operation of seen) {
    if (operation === caller) return true;
    for (const dependency of operation.waiting) seen.add(dependency);
  }
  return false;
}

class CleanupTimeout extends Error {}

async function runCleanup(cleanup, context, timeoutMs) {
  const result = cleanup(context);
  if (typeof result?.then !== 'function') return;

  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new CleanupTimeout(`Cleanup timeout after ${timeoutMs} ms`));
    }, timeoutMs);
  });
  try {
    await Promise.race([result, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function failure(id, stage, cause) {
  try {
    const error = cleanText(cause?.message ?? cause);
    return { id, stage, error, timedOut: cause instanceof CleanupTimeout };
  } catch {
    // 回调也可能抛出无法转换为字符串的对象。
    return { id, stage, error: 'Unknown error', timedOut: false };
  }
}

export function createTaskCancelRegistry({ now = () => Date.now() } = {}) {
  const tasks = new Map();

  function finish(task, status) {
    task.endedAt = now();
    task.status = status;
    task.abortController = null;
    task.cleanup = null;
    task.pending = null;
  }

  function registerTask({ id, parentId = null, label = '', abortController = null, cleanup = null }) {
    checkNewId(tasks, id, parentId);
    const parent = getParent(tasks, parentId);
    if (typeof label !== 'string') throw new TypeError('Task label must be a string');
    if (abortController !== null && typeof abortController.abort !== 'function') {
      throw new TypeError('Expected an AbortController');
    }
    if (cleanup !== null && typeof cleanup !== 'function') {
      throw new TypeError('Task cleanup must be a function');
    }

    // 只能将新 ID 挂到已有节点下，父链接不可改写，因此不会引入回边。
    const task = {
      id, parentId, label, abortController, cleanup,
      depth: parent ? parent.depth + 1 : 0,
      status: 'running', children: [], pending: null, endedAt: null,
    };
    tasks.set(id, task);
    parent?.children.push(task);
    return { ok: true, id };
  }

  function completeTask(id, status = 'completed') {
    if (!terminal.has(status)) throw new TypeError(`Expected a terminal status, got ${status}`);
    const task = tasks.get(id);
    if (task?.status !== 'running') return false;
    finish(task, status);
    return true;
  }

  function pruneCompleted(options = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options)) {
      throw new TypeError('Expected prune options');
    }
    const { maxAgeMs = 3_600_000, keepReferenced = true } = options;
    if (!Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0) {
      throw new RangeError('maxAgeMs must be a non-negative safe integer');
    }
    if (typeof keepReferenced !== 'boolean') throw new TypeError('keepReferenced must be a boolean');

    // 逆注册顺序保证先处理子节点。默认仅移除后代也都已过期的终态节点。
    const cutoff = now() - maxAgeMs;
    const expired = new Set();
    for (const task of [...tasks.values()].reverse()) {
      if (!terminal.has(task.status) || !(task.endedAt <= cutoff)) continue;
      if (keepReferenced && !task.children.every(child => expired.has(child))) continue;
      expired.add(task);
    }
    for (const task of expired) tasks.delete(task.id);

    if (expired.size) {
      // 一次重建解除旧引用；强制回收后，失去直接父节点的幸存者成为新根。
      for (const task of tasks.values()) {
        const parent = tasks.get(task.parentId);
        if (!parent) task.parentId = null;
        task.depth = parent ? parent.depth + 1 : 0;
        task.children.length = 0;
        parent?.children.push(task);
      }
    }
    return { prunedCount: expired.size, remainingCount: tasks.size };
  }

  async function cancelOne(task, operation, reason, timeoutMs, failedCleanups) {
    const { id, parentId, label } = task;
    // 在 abort 监听器同步重入之前发布等待句柄。
    task.pending = operation;
    task.status = 'cancelling';
    try {
      task.abortController?.abort(reason);
    } catch (error) {
      failedCleanups.push(failure(id, 'abort', error));
    }
    try {
      if (task.cleanup) {
        const context = { id, parentId, label, reason };
        await cleanupScope.run(operation, runCleanup, task.cleanup, context, timeoutMs);
      }
    } catch (error) {
      failedCleanups.push(failure(id, 'cleanup', error));
    } finally {
      finish(task, 'cancelled');
      operation.resolve();
    }
  }

  async function cancelTasks(ordered, reason, timeoutMs) {
    const caller = cleanupScope.getStore();
    if (typeof reason === 'string') reason = cleanText(reason);
    const visited = [];
    const cancelled = [];
    const alreadyDone = [];
    const failedCleanups = [];

    // 保留任务对象而非重新查找 ID，防止异步等待期间回收、复用 ID 后误取消新任务。
    for (const task of ordered) {
      const { id } = task;
      visited.push(id);
      if (terminal.has(task.status)) {
        alreadyDone.push(id);
        continue;
      }

      const operation = task.pending ?? { ...Promise.withResolvers(), waiting: new Set() };
      if (caller && task.pending && wouldWaitOnSelf(caller, operation)) {
        // 不越过尚未完成的子任务去取消其父任务，原调用会继续自己的遍历。
        alreadyDone.push(id);
        break;
      }
      caller?.waiting.add(operation);
      try {
        if (task.pending) {
          await operation.promise;
          alreadyDone.push(id);
        } else {
          await cancelOne(task, operation, reason, timeoutMs, failedCleanups);
          cancelled.push(id);
        }
      } finally {
        caller?.waiting.delete(operation);
      }
    }
    return { visited, cancelled, alreadyDone, failedCleanups };
  }

  async function cancelCascade(rootId, { reason = '用户取消', timeoutMs = 5000 } = {}) {
    checkTimeout(timeoutMs);
    const start = now();
    const root = tasks.get(rootId);
    const result = await cancelTasks(root ? postOrder([root]) : [], reason, timeoutMs);
    return { rootId, ...result, durationMs: Math.max(0, now() - start) };
  }

  function scanTasks(visit) {
    // Map 注册顺序保证父先子后，传递祖先终态标记无需为每个任务回溯整条链。
    const endedBranches = new Set();
    for (const task of tasks.values()) {
      const ended = terminal.has(task.status);
      const ancestorEnded = endedBranches.has(task.parentId);
      if (ended || ancestorEnded) endedBranches.add(task.id);
      visit(task, ancestorEnded && !ended);
    }
  }

  function orphanTasks() {
    const orphans = [];
    scanTasks((task, orphan) => {
      if (orphan) orphans.push(task);
    });
    return orphans.sort((a, b) => b.depth - a.depth);
  }

  function findOrphanTasks() {
    return orphanTasks().map(publicTask);
  }

  async function cancelOrphans({ reason = '孤儿任务清理', timeoutMs = 5000 } = {}) {
    checkTimeout(timeoutMs);
    const start = now();
    const orphans = orphanTasks();
    const { cancelled, failedCleanups } = await cancelTasks(orphans, reason, timeoutMs);
    return { foundCount: orphans.length, cancelled, failedCleanups, durationMs: Math.max(0, now() - start) };
  }

  function snapshot() {
    const summary = {
      total: tasks.size, running: 0, cancelling: 0, cancelled: 0,
      completed: 0, failed: 0, orphans: 0, tasks: [],
    };
    scanTasks((task, orphan) => {
      summary[task.status]++;
      if (orphan) summary.orphans++;
      summary.tasks.push(publicTask(task));
    });
    Object.freeze(summary.tasks);
    return Object.freeze(summary);
  }

  return { registerTask, completeTask, cancelCascade, findOrphanTasks, cancelOrphans, pruneCompleted, snapshot };
}
