import { addAbortListener } from 'node:events';

// Node 会将超过这个上限的 setTimeout 延迟改为 1 ms。
const MAX_DELAY = 2 ** 31 - 1;
const RETRY_DEFAULTS = { maxRetries: 1, retryDelayMs: 200, shouldRetry: null };
const BUDGET_DEFAULTS = { totalBudgetMs: 180000, maxTurns: 30, now: () => Date.now() };

function isRecord(value) {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function readOptions(input, defaults) {
  if (!isRecord(input)) throw new TypeError('选项必须是普通对象');
  for (const key of Reflect.ownKeys(input)) {
    const field = Object.getOwnPropertyDescriptor(input, key);
    if (!Object.hasOwn(defaults, key) || !Object.hasOwn(field, 'value')) {
      throw new TypeError('选项包含未知字段或访问器');
    }
    if (field.value !== undefined) defaults[key] = field.value;
  }
  return defaults;
}

function checkInteger(name, value, min, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} 必须是 ${min} 到 ${max} 之间的整数`);
  }
}

function createElapsedClock(now) {
  if (typeof now !== 'function') throw new TypeError('now 必须是函数');
  function read() {
    const time = now();
    if (!Number.isFinite(time) || time < 0 || time > Number.MAX_SAFE_INTEGER) {
      throw new RangeError('now() 必须返回有效的非负毫秒数');
    }
    return time;
  }

  let previous = read();
  let elapsed = 0;
  // 回拨后从新读数继续计时，不能等墙钟追上旧峰值才恢复扣费。
  return (minimum = 0) => {
    const current = read();
    const delta = Math.max(0, current - previous);
    previous = current;
    elapsed = Math.min(Number.MAX_SAFE_INTEGER, Math.max(minimum, elapsed + delta));
    return Math.floor(elapsed);
  };
}

// 只读自有数据，避免把原型上的 retryable 或访问器当成调用方的决定。
function ownData(object, key) {
  if (object == null) return undefined;
  try {
    const field = Object.getOwnPropertyDescriptor(object, key);
    return field && Object.hasOwn(field, 'value') ? field.value : undefined;
  } catch {
    return undefined; // 例如任务拒绝时返回了已撤销的代理对象。
  }
}

function defaultRetry({ status, error }) {
  if (status === 'timeout') return true;
  const retryable = ownData(error, 'retryable');
  if (retryable !== undefined) return retryable === true;
  if (ownData(error, 'code') === 'ETIMEDOUT' || ownData(error, 'name') === 'TimeoutError') return true;
  try {
    return error instanceof DOMException && Reflect.get(DOMException.prototype, 'name', error) === 'TimeoutError';
  } catch {
    return false; // 仅继承 DOMException 原型的对象没有原生异常的内部状态。
  }
}

// 在发起调用时就接住拒绝，即使竞争已结束，迟到的异常也有消费者。
async function invoke(task, signal) {
  try {
    return { status: 'ok', value: await task(signal) };
  } catch (error) {
    return { status: 'error', error };
  }
}

// 尝试、异步重试判断和退避共用同一条取消及资源清理路径。无 task 表示退避。
async function runStage({ signal, elapsed }, start, ms, task) {
  const controller = new AbortController();
  let timer;
  let listener;
  try {
    const interrupt = new Promise(resolve => {
      timer = setTimeout(() => resolve(null), ms);
      timer.unref?.();
      if (signal) {
        listener = addAbortListener(signal, () => {
          resolve(null);
          controller.abort(signal.reason);
        });
      }
    });
    const result = task
      ? await Promise.race([interrupt, invoke(task, controller.signal)])
      : await interrupt;

    if (signal?.aborted) return { status: 'aborted' };
    const deadline = start + ms;
    const end = elapsed(result === null ? deadline : 0);
    if (!task) return;
    // 同步工作可能占住事件循环，导致结果比超时回调更早进入微任务队列。
    if (end >= deadline) {
      const error = new DOMException('回合超时', 'TimeoutError');
      controller.abort(error);
      return { status: 'timeout', error };
    }
    return result;
  } finally {
    clearTimeout(timer);
    listener?.[Symbol.dispose]();
  }
}

// 仅保留简短的普通文本。整段舍弃可疑内容，避免截断后仍带出路径、堆栈或凭据片段。
function publicText(value, limit, fallback) {
  if (typeof value !== 'string' || value.length > limit) return fallback;
  const text = value.trim();
  if (!/^[\p{L}\p{M}\p{N} ,.!?，。！？、·_-]+$/u.test(text)) return fallback;
  if (/\bat\s|bearer|token|password|secret|authorization|(?:api|access)[ _-]?key|密钥|密码|令牌|凭据|\d{7}|[a-z0-9_-]{24}/iu.test(text)) {
    return fallback;
  }
  return text;
}

function finish(outcome, attempts, durationMs) {
  const { status, value, error } = outcome;
  if (status === 'ok') return Object.freeze({ ok: true, status, attempts, durationMs, value });

  let errorMessage;
  if (status === 'aborted') errorMessage = '回合已取消';
  else if (status === 'skipped') errorMessage = '会议预算已耗尽';
  else if (status === 'timeout') errorMessage = '回合超时';
  else {
    const message = typeof error === 'string' ? error : ownData(error, 'message');
    errorMessage = publicText(message, 120, '回合执行失败');
  }
  return Object.freeze({ ok: false, status, attempts, durationMs, errorMessage });
}

function checkStep(fn, { maxRetries, retryDelayMs, shouldRetry }) {
  if (typeof fn !== 'function') throw new TypeError('fn 必须是函数');
  checkInteger('maxRetries', maxRetries, 0);
  checkInteger('retryDelayMs', retryDelayMs, 0, MAX_DELAY);
  if (shouldRetry !== null && typeof shouldRetry !== 'function') {
    throw new TypeError('shouldRetry 必须是函数或 null');
  }
}

function checkTurnOptions({ turnTimeoutMs, signal }) {
  checkInteger('turnTimeoutMs', turnTimeoutMs, 1, MAX_DELAY);
  if (signal !== null && !(signal instanceof AbortSignal)) {
    throw new TypeError('signal 必须是 AbortSignal 或 null');
  }
}

export async function runRoomTurnWithBudget(fn, options = {}) {
  const config = readOptions(options, {
    turnTimeoutMs: 15000, remainingBudgetMs: 60000, ...RETRY_DEFAULTS,
    signal: null, now: () => Date.now(),
  });
  checkStep(fn, config);
  checkTurnOptions(config);
  checkInteger('remainingBudgetMs', config.remainingBudgetMs, 0, MAX_DELAY);
  return runTurn(fn, config, createElapsedClock(config.now), config.remainingBudgetMs, 0);
}

// deadline 和 startedAt 均相对同一时钟原点，序列换轮时不重置计时器下界。
async function runTurn(fn, config, elapsed, deadline, startedAt) {
  const { turnTimeoutMs, maxRetries, retryDelayMs, shouldRetry, signal } = config;
  const clock = { signal, elapsed };
  let attempts = 0;
  let outcome = { status: 'skipped' };
  while (!signal?.aborted) {
    const start = elapsed();
    const remaining = deadline - start;
    if (remaining <= 0 || signal?.aborted) break;

    const timeoutMs = Math.min(turnTimeoutMs, remaining);
    const attempt = ++attempts;
    outcome = await runStage(clock, start, timeoutMs, childSignal => fn({
      signal: childSignal, attempt, timeoutMs, remainingBudgetMs: remaining,
    }));
    if (outcome.status === 'ok' || signal?.aborted || attempts > maxRetries) break;

    const beforePolicy = elapsed();
    const left = deadline - beforePolicy;
    if (left <= retryDelayMs || signal?.aborted) break;
    if (shouldRetry === null) {
      if (!defaultRetry(outcome)) break;
    } else {
      const decision = await runStage(clock, beforePolicy, left, childSignal =>
        shouldRetry(outcome.error, {
          signal: childSignal, attempt, status: outcome.status, remainingBudgetMs: left,
        }));
      if (decision.status === 'timeout') outcome = decision;
      if (decision.status !== 'ok' || decision.value !== true || signal?.aborted) break;
    }

    if (retryDelayMs > 0) {
      const beforeDelay = elapsed();
      if (deadline - beforeDelay <= retryDelayMs || signal?.aborted) break;
      await runStage(clock, beforeDelay, retryDelayMs);
    }
  }
  const durationMs = elapsed() - startedAt;
  return finish(signal?.aborted ? { status: 'aborted' } : outcome, attempts, durationMs);
}

export function createRoomBudgetTracker(options = {}) {
  return createBudget(readOptions(options, { ...BUDGET_DEFAULTS })).tracker;
}

function createBudget({ totalBudgetMs, maxTurns, now }) {
  checkInteger('totalBudgetMs', totalBudgetMs, 0, MAX_DELAY);
  checkInteger('maxTurns', maxTurns, 1);
  const elapsed = createElapsedClock(now);
  const counts = { completed: 0, failed: 0, timedOut: 0, skipped: 0 };
  let turns = 0;

  function remainingMs() {
    return Math.max(0, totalBudgetMs - elapsed());
  }

  function recordTurn(result) {
    if (!isRecord(result)) throw new TypeError('回合结果必须是普通对象');
    if (turns >= maxTurns) throw new RangeError('超过会议轮数上限');
    const status = ownData(result, 'status');
    if (Object.hasOwn(result, 'ok') && ownData(result, 'ok') !== (status === 'ok')) {
      throw new TypeError('回合结果的 ok 与 status 不一致');
    }
    switch (status) {
      case 'ok': counts.completed++; break;
      case 'error': counts.failed++; break;
      case 'timeout': counts.timedOut++; break;
      case 'aborted':
      case 'skipped': counts.skipped++; break;
      default: throw new TypeError('无效的回合状态');
    }
    turns++;
  }

  function snapshot() {
    const elapsedMs = elapsed();
    return Object.freeze({
      totalBudgetMs, elapsedMs, remainingMs: Math.max(0, totalBudgetMs - elapsedMs),
      maxTurns, turns, ...counts,
    });
  }

  const tracker = Object.freeze({
    remainingMs, canStartTurn: () => turns < maxTurns && remainingMs() > 0, recordTurn, snapshot,
  });
  return { tracker, elapsed };
}

function budgetNumber(snapshot, key) {
  const value = ownData(snapshot, key);
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

export function formatRoomBudgetSummary(snapshot) {
  const number = key => budgetNumber(snapshot, key);
  return `预算 ${number('totalBudgetMs')}ms，已用 ${number('elapsedMs')}ms，剩余 ${number('remainingMs')}ms；`
    + `轮次 ${number('turns')}/${number('maxTurns')}，完成 ${number('completed')}，失败 ${number('failed')}，`
    + `超时 ${number('timedOut')}，跳过 ${number('skipped')}`;
}

function singleLine(value, limit, fallback) {
  if (typeof value !== 'string' || value.length > limit) return fallback;
  return value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/gu, ' ').trim() || fallback;
}

export function buildTurnFallbackPlaceholder(result, options = {}) {
  const { actorName } = readOptions(options, { actorName: '席位' });
  const actor = publicText(singleLine(actorName, 40, '席位'), 40, '席位');
  const status = ownData(result, 'status');
  switch (status) {
    case 'ok':
    case 'success': return '';
    case 'timeout': return `${actor}发言超时，已跳过本轮。`;
    case 'aborted': return `${actor}本轮发言已取消。`;
    case 'budget_exhausted': return `会议预算已耗尽，已跳过${actor}的发言。`;
    case 'error':
    case 'failed': return `${actor}发言失败，已跳过本轮。`;
    case 'skipped': {
      const reason = ownData(result, 'reason');
      if (reason === 'budget_exhausted') return `会议预算已耗尽，已跳过${actor}的发言。`;
      if (reason === 'aborted') return `会议已取消，已跳过${actor}的发言。`;
      if (reason === 'max_turns') return `已达轮数上限，已跳过${actor}的发言。`;
      return `${actor}已跳过本轮发言。`;
    }
    default: return `${actor}本轮未发言。`;
  }
}

function prepareSteps(steps) {
  if (!Array.isArray(steps)) throw new TypeError('steps 必须是数组');
  // 先校验并复制全部步骤，避免会议中途才发现配置错误，或受调用方修改数组影响。
  const plan = [];
  for (let index = 0; index < steps.length; index++) {
    const input = ownData(steps, index);
    const step = typeof input === 'function'
      ? { fn: input, ...RETRY_DEFAULTS }
      : readOptions(input, { fn: null, ...RETRY_DEFAULTS });
    checkStep(step.fn, step);
    plan.push(step);
  }
  return plan;
}

function skippedTurn(reason) {
  const messages = {
    aborted: '会议已取消', budget_exhausted: '会议预算已耗尽', max_turns: '已达到会议轮数上限',
  };
  return Object.freeze({
    ok: false, status: 'skipped', attempts: 0, durationMs: 0, reason, errorMessage: messages[reason],
  });
}

export async function runRoomSequence(steps, options = {}) {
  const config = readOptions(options, { ...BUDGET_DEFAULTS, turnTimeoutMs: 15000, signal: null });
  checkTurnOptions(config);
  const { totalBudgetMs, maxTurns, turnTimeoutMs, signal } = config;
  const plan = prepareSteps(steps);
  const { tracker, elapsed } = createBudget(config);
  const results = [];
  let stoppedReason = null;

  for (const step of plan) {
    let result;
    if (!stoppedReason) {
      const start = elapsed();
      if (signal?.aborted) stoppedReason = 'aborted';
      else if (start >= totalBudgetMs) stoppedReason = 'budget_exhausted';
      else if (results.length >= maxTurns) stoppedReason = 'max_turns';
      else {
        result = await runTurn(step.fn, { ...step, turnTimeoutMs, signal }, elapsed, totalBudgetMs, start);
        if (result.status === 'aborted') stoppedReason = 'aborted';
        else if (result.status === 'skipped') stoppedReason = 'budget_exhausted';
      }
    }
    result ??= skippedTurn(stoppedReason);
    // 结果与输入一一对应；轮数上限外的占位不占用跟踪器的席位。
    if (results.length < maxTurns) tracker.recordTurn(result);
    results.push(result);
  }
  const snapshot = tracker.snapshot();
  return Object.freeze({
    results: Object.freeze(results), snapshot, summary: formatRoomBudgetSummary(snapshot), stoppedReason,
  });
}

function markdownTitle(title) {
  return singleLine(title, 96, '会议预算报告')
    .replace(/[\\`*_{}\[\]()#+.!|~$:@^-]/gu, '\\$&')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function formatRoomBudgetMarkdown(snapshot, options = {}) {
  const { title } = readOptions(options, { title: '会议预算报告' });
  const number = key => budgetNumber(snapshot, key);
  const total = number('totalBudgetMs');
  const elapsed = number('elapsedMs');
  const percent = total === 0 ? 0 : Math.round(Math.min(1, elapsed / total) * 1000) / 10;
  return [
    `### ${markdownTitle(title)}`, '', '| 指标 | 数值 |', '| :--- | ---: |',
    `| 总预算 | ${total} ms |`,
    `| 已用预算 | ${elapsed} ms |`,
    `| 剩余预算 | ${number('remainingMs')} ms |`,
    `| 预算利用率 | ${percent}% |`,
    `| 轮次 | ${number('turns')} / ${number('maxTurns')} |`,
    `| 完成 | ${number('completed')} |`,
    `| 失败 | ${number('failed')} |`,
    `| 超时 | ${number('timedOut')} |`,
    `| 跳过 | ${number('skipped')} |`,
  ].join('\n');
}
