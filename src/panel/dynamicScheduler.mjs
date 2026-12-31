/**
 * 动态调度规则（Muse 助理调度台）—— 规则与状态都收在这个模块里，路由只做转发。
 *
 * 规则：
 *  1. 席位空闲 5 分钟领待办：心跳为 idle 且无在途任务的席位，空闲满 5 分钟后
 *     由 tick 自动领一条最老的 todo（或由席位自己通过 bridge claim 主动领）；
 *  2. 任务锁 + 文件锁：领取时同时占 task:<id> 与 file:<path>；预计时长 150% 未完成
 *     自动标 stuck、释放全部锁、置 helpSuggested（互助）并生成判断卡片；
 *  3. 待办超过 6 条：生成 split 判断卡片，提示拆分或请示；
 *  4. 按工牌记分牌路由：成功率 / 成本 / 速度综合打分，缺数据用默认值，不把新席位当零分；
 *  5. 冲突排队 + 会议裁决：文件锁被占时任务进入 queued 队列按 FIFO 排队，
 *     生成 conflict 判断卡片，可开会议裁决（卡片处理完即 resolved，不再返回给页面）。
 *
 * 时间戳全部由服务端时钟生成（可注入 now() 供测试），不信调用方传的时间。
 * 状态落盘 sessions/.dynamic-scheduler.json：原子写 + .bak，与 taskShare/pluginCatalog 一致。
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const IDLE_CLAIM_MS = 5 * 60 * 1000;
export const STUCK_FACTOR = 1.5;
export const SPLIT_PENDING_THRESHOLD = 6;
export const HEARTBEAT_TTL_MS = 2 * 60 * 1000;
export const DEFAULT_SCOREBOARD = Object.freeze({
  samples: 0,
  successRate: 0.5,
  avgCost: 1,
  avgSpeedMs: 60 * 1000,
});

export const TASK_STATES = Object.freeze({
  TODO: 'todo',
  QUEUED: 'queued',
  CLAIMED: 'claimed',
  RUNNING: 'running',
  STUCK: 'stuck',
  DONE: 'done',
  FAILED: 'failed',
  BLOCKED: 'blocked',
  CANCELLED: 'cancelled',
});
export const ACTIVE_STATES = new Set([TASK_STATES.CLAIMED, TASK_STATES.RUNNING]);
export const TERMINAL_STATES = new Set([
  TASK_STATES.DONE, TASK_STATES.FAILED, TASK_STATES.BLOCKED, TASK_STATES.STUCK, TASK_STATES.CANCELLED,
]);
export const REPORT_STATES = new Set([
  TASK_STATES.RUNNING, TASK_STATES.DONE, TASK_STATES.FAILED, TASK_STATES.BLOCKED, TASK_STATES.STUCK,
]);
const OUTCOME_LABEL = {
  done: '完成', failed: '失败', blocked: '受阻', stuck: '卡住', cancelled: '取消', meeting: '会议',
};
const MAX_TASKS = 200;
const MAX_EXPERIENCES = 100;
const MAX_DECISIONS = 120;
const MAX_ETA_MINUTES = 24 * 60;

const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const iso = (ms) => new Date(ms).toISOString();
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

export class SchedulerError extends Error {
  constructor(message, field = 'root', status = 400, code = 'scheduler-bad-request', details = null) {
    super(message);
    this.name = 'SchedulerError';
    this.field = field;
    this.status = status;
    this.code = code;
    if (details) this.details = details;
  }
}

export function normalizeFiles(files) {
  if (!Array.isArray(files)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of files) {
    const f = str(typeof raw === 'string' ? raw : '', 300).replace(/\\/g, '/');
    if (!f || seen.has(f)) continue;
    seen.add(f);
    out.push(f);
    if (out.length >= 20) break;
  }
  return out;
}

export const fileLockKey = (file) => `file:${file}`;
export const taskLockKey = (taskId) => `task:${taskId}`;

export function taskLockKeys(task) {
  return [taskLockKey(task.id), ...normalizeFiles(task.files).map(fileLockKey)];
}

export function findLockConflicts(state, keys, taskId) {
  const conflicts = [];
  for (const key of keys) {
    const lock = state.locks[key];
    if (lock && lock.taskId !== taskId) {
      conflicts.push({
        key,
        ownerTaskId: lock.taskId,
        ownerSeatId: lock.seatId,
        acquiredAt: lock.acquiredAt,
      });
    }
  }
  return conflicts;
}

function acquireLocks(state, task, now) {
  const keys = taskLockKeys(task);
  const conflicts = findLockConflicts(state, keys, task.id);
  if (conflicts.length) return { ok: false, conflicts, keys };
  const at = iso(now);
  for (const key of keys) {
    state.locks[key] = {
      key,
      kind: key.startsWith('task:') ? 'task' : 'file',
      taskId: task.id,
      seatId: task.seatId ?? null,
      acquiredAt: at,
    };
  }
  return { ok: true, conflicts: [], keys };
}

function releaseLocksForTask(state, taskId) {
  const released = [];
  for (const [key, lock] of Object.entries(state.locks)) {
    if (lock?.taskId === taskId) {
      delete state.locks[key];
      released.push(key);
    }
  }
  return released;
}

export function effectiveStats(raw) {
  const attempts = Number(raw?.attempts) || 0;
  const success = Number(raw?.success) || 0;
  const failed = Number(raw?.failed) || 0;
  const stuck = Number(raw?.stuck) || 0;
  const costSamples = Number(raw?.costSamples) || 0;
  const timeSamples = Number(raw?.timeSamples) || 0;
  return {
    samples: attempts,
    attempts,
    success,
    failed,
    stuck,
    successRate: attempts > 0 ? success / attempts : DEFAULT_SCOREBOARD.successRate,
    avgCost: costSamples > 0 ? (Number(raw.totalCost) || 0) / costSamples : DEFAULT_SCOREBOARD.avgCost,
    avgSpeedMs: timeSamples > 0 ? (Number(raw.totalMs) || 0) / timeSamples : DEFAULT_SCOREBOARD.avgSpeedMs,
  };
}

export function scoreOfStats(raw) {
  const s = effectiveStats(raw);
  const costScore = Math.min(1, DEFAULT_SCOREBOARD.avgCost / Math.max(s.avgCost, 0.0001));
  const speedScore = Math.min(1, DEFAULT_SCOREBOARD.avgSpeedMs / Math.max(s.avgSpeedMs, 1000));
  return Number((0.5 * s.successRate + 0.25 * costScore + 0.25 * speedScore).toFixed(4));
}

export function seatIsOnline(state, seatId, now = Date.now()) {
  const seat = state.seats?.[seatId];
  if (!seat) return false;
  const at = Date.parse(seat.at);
  return Number.isFinite(at) && now - at <= HEARTBEAT_TTL_MS;
}

function activeTaskOfSeat(state, seatId) {
  return (state.tasks ?? []).find((t) => t.seatId === seatId && ACTIVE_STATES.has(t.status)) || null;
}

export function idleMsOfSeat(state, seatId, now = Date.now()) {
  const seat = state.seats?.[seatId];
  if (!seat || !seatIsOnline(state, seatId, now)) return 0;
  if (activeTaskOfSeat(state, seatId)) return 0;
  const since = Date.parse(seat.idleSince || seat.at);
  return Number.isFinite(since) ? Math.max(0, now - since) : 0;
}

export function idleSeats(state, now = Date.now()) {
  const out = [];
  for (const seat of Object.values(state.seats ?? {})) {
    const idleMs = idleMsOfSeat(state, seat.seatId, now);
    if (idleMs >= IDLE_CLAIM_MS) {
      out.push({
        seatId: seat.seatId,
        idleMs,
        idleSince: seat.idleSince || seat.at,
        at: seat.at,
        status: seat.status,
      });
    }
  }
  return out.sort((a, b) => b.idleMs - a.idleMs || a.seatId.localeCompare(b.seatId));
}

/** 按记分牌给在线席位打分排序；缺数据的席位用默认值，不是零分。 */
export function rankSeats(state, now = Date.now(), { idleOnly = false } = {}) {
  const rows = [];
  for (const seatId of Object.keys(state.seats ?? {})) {
    if (!seatIsOnline(state, seatId, now)) continue;
    const idleMs = idleMsOfSeat(state, seatId, now);
    if (idleOnly && idleMs < IDLE_CLAIM_MS) continue;
    rows.push({
      seatId,
      score: scoreOfStats(state.scoreboard?.[seatId]),
      stats: effectiveStats(state.scoreboard?.[seatId]),
      idleMs,
    });
  }
  return rows.sort((a, b) => b.score - a.score || b.idleMs - a.idleMs || a.seatId.localeCompare(b.seatId));
}

export function suggestSeat(state, now = Date.now()) {
  const idle = rankSeats(state, now, { idleOnly: true });
  if (idle.length) return idle[0];
  const online = rankSeats(state, now);
  return online[0] ?? null;
}

export function taskView(task, now = Date.now()) {
  const started = Date.parse(task.claimedAt || task.startedAt || '');
  const ended = task.finishedAt ? Date.parse(task.finishedAt) : now;
  const elapsedMs = Number.isFinite(started) ? Math.max(0, ended - started) : null;
  const etaMs = (Number(task.etaMinutes) || 0) * 60000;
  return {
    ...clone(task),
    files: normalizeFiles(task.files),
    elapsedMs,
    overdueRatio: elapsedMs != null && etaMs > 0 ? Number((elapsedMs / etaMs).toFixed(2)) : null,
  };
}

/** 四栏有序队列的展示名与排序规则（FIFO：先进入队列的排前面，第 1 位最先被处理）。 */
const QUEUE_LABELS = Object.freeze({
  todo: '待办',
  doing: '进行中',
  stuck: '卡住',
  conflicts: '冲突排队',
});
const QUEUE_COLUMN_STATUSES = Object.freeze({
  todo: [TASK_STATES.TODO],
  doing: [TASK_STATES.CLAIMED, TASK_STATES.RUNNING],
  stuck: [TASK_STATES.STUCK, TASK_STATES.BLOCKED, TASK_STATES.FAILED],
  conflicts: [TASK_STATES.QUEUED],
});
const QUEUE_SORTERS = Object.freeze({
  todo: (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
  doing: (a, b) => Date.parse(a.claimedAt || a.startedAt || a.createdAt) - Date.parse(b.claimedAt || b.startedAt || b.createdAt),
  stuck: (a, b) => Date.parse(a.stuckAt || a.finishedAt || a.updatedAt || '') - Date.parse(b.stuckAt || b.finishedAt || b.updatedAt || ''),
  conflicts: (a, b) => Date.parse(a.queuedAt || a.createdAt) - Date.parse(b.queuedAt || b.createdAt),
});

/** 队列槽位：第几位、前面几条，文案带位置。 */
export function queueSlot(column, position, ahead, total) {
  const label = QUEUE_LABELS[column] || column;
  return {
    column,
    label,
    position,
    ahead,
    total,
    text: `${label}第 ${position} 位，前面 ${ahead} 条`,
  };
}

function queuedTasks(state, column) {
  const statuses = QUEUE_COLUMN_STATUSES[column] || [];
  const sorter = QUEUE_SORTERS[column] || (() => 0);
  return (state.tasks ?? []).filter((t) => statuses.includes(t.status)).sort(sorter);
}

function slotOfTask(state, task, column) {
  const list = queuedTasks(state, column);
  const idx = list.findIndex((t) => t.id === task.id);
  if (idx < 0) return null;
  return queueSlot(column, idx + 1, idx, list.length);
}

function withQueue(view, slot) {
  if (!slot) return view;
  return {
    ...view,
    queueColumn: slot.column,
    queuePosition: slot.position,
    queueAhead: slot.ahead,
    queueTotal: slot.total,
    queueText: slot.text,
  };
}

const LEFT_QUEUE = Object.freeze({ column: null, label: '', position: null, ahead: null, total: 0, left: true, text: '已离队，不在四栏队列中' });

function emptyState() {
  return {
    version: 1,
    seq: 0,
    seats: {},
    tasks: [],
    locks: {},
    scoreboard: {},
    decisions: [],
    experiences: [],
    lastTick: null,
  };
}

const parseTimeOr = (v, fallback) => {
  const ms = Date.parse(String(v ?? ''));
  return Number.isFinite(ms) ? ms : fallback;
};

function addDecision(state, { kind, title, detail, taskId = null, suggestedAction = 'meeting' }, now, maxDecisions = MAX_DECISIONS) {
  const dup = state.decisions.find((d) => d.status === 'open' && d.kind === kind && (taskId ? d.taskId === taskId : true));
  if (dup) {
    dup.detail = detail;
    dup.updatedAt = iso(now);
    return { decision: dup, created: false };
  }
  const decision = {
    id: `d-${++state.seq}`,
    kind,
    title: str(title, 240),
    detail: str(detail, 1000),
    taskId,
    suggestedAction,
    createdAt: iso(now),
    updatedAt: iso(now),
    status: 'open',
    resolvedAt: null,
    resolution: null,
  };
  state.decisions.unshift(decision);
  if (state.decisions.length > maxDecisions) {
    const resolved = state.decisions.filter((d) => d.status !== 'open');
    while (state.decisions.length > maxDecisions && resolved.length) {
      const victim = resolved.pop();
      const idx = state.decisions.indexOf(victim);
      if (idx >= 0) state.decisions.splice(idx, 1);
    }
  }
  return { decision, created: true };
}

function resolveDecisionsForTask(state, taskId, resolution, now) {
  const resolved = [];
  for (const d of state.decisions) {
    if (d.status === 'open' && d.taskId === taskId) {
      d.status = 'resolved';
      d.resolvedAt = iso(now);
      d.resolution = resolution;
      resolved.push(d);
    }
  }
  return resolved;
}

function updateScoreboard(state, task, now) {
  const sid = task.seatId;
  if (!sid) return null;
  const sb = state.scoreboard[sid] ??= {
    attempts: 0, success: 0, failed: 0, stuck: 0,
    costSamples: 0, totalCost: 0, timeSamples: 0, totalMs: 0,
  };
  if (task.scoredOutcome === task.status) return sb;
  const prev = task.scoredOutcome || null;
  if (prev) {
    // 卡住后迟到补报完成/失败：只调整结果分类，不重复计次数
    if (prev === 'stuck') sb.stuck = Math.max(0, sb.stuck - 1);
    else if (prev === 'done') sb.success = Math.max(0, sb.success - 1);
    else sb.failed = Math.max(0, sb.failed - 1);
  } else {
    sb.attempts += 1;
  }
  if (task.status === 'done') sb.success += 1;
  else if (task.status === 'stuck') sb.stuck += 1;
  else if (task.status === 'failed' || task.status === 'blocked' || task.status === 'cancelled') sb.failed += 1;
  task.scoredOutcome = task.status;
  const cost = Number(task.cost);
  if (!task.costScored && Number.isFinite(cost) && cost >= 0) {
    task.costScored = true;
    sb.costSamples += 1;
    sb.totalCost += cost;
  }
  const start = Date.parse(task.claimedAt || task.startedAt || task.createdAt || '');
  const end = Date.parse(task.finishedAt || iso(now));
  if (!task.timeScored && Number.isFinite(start) && Number.isFinite(end) && end >= start) {
    task.timeScored = true;
    sb.timeSamples += 1;
    sb.totalMs += end - start;
  }
  return sb;
}

function addExperience(state, task, now, maxExperiences = MAX_EXPERIENCES) {
  const outcome = task.status;
  const exp = {
    id: `e-${++state.seq}`,
    taskId: task.id,
    seatId: task.seatId || null,
    outcome,
    title: `${OUTCOME_LABEL[outcome] || outcome}：${task.title}`,
    detail: task.conclusion || task.note || (outcome === 'done' ? '任务完成，未填写结论' : '任务未完成，未填写原因'),
    at: iso(now),
  };
  state.experiences.unshift(exp);
  if (state.experiences.length > maxExperiences) state.experiences.length = maxExperiences;
  return exp;
}

function promoteQueued(state, now) {
  const queued = state.tasks
    .filter((t) => t.status === TASK_STATES.QUEUED)
    .sort((a, b) => Date.parse(a.queuedAt || a.createdAt) - Date.parse(b.queuedAt || b.createdAt));
  const promoted = [];
  for (const task of queued) {
    const conflicts = findLockConflicts(state, taskLockKeys(task), task.id);
    if (conflicts.length) {
      task.waitingFor = conflicts[0];
      continue;
    }
    task.status = TASK_STATES.TODO;
    task.queuedAt = null;
    task.waitingFor = null;
    task.updatedAt = iso(now);
    resolveDecisionsForTask(state, task.id, '冲突解除，任务自动出队', now);
    promoted.push(task.id);
  }
  return promoted;
}

function evaluateSplit(state, now) {
  const pending = state.tasks.filter((t) => t.status === TASK_STATES.TODO || t.status === TASK_STATES.QUEUED).length;
  const open = state.decisions.find((d) => d.status === 'open' && d.kind === 'split');
  if (pending > SPLIT_PENDING_THRESHOLD) {
    const res = addDecision(state, {
      kind: 'split',
      title: `待办 ${pending} 条超过 ${SPLIT_PENDING_THRESHOLD} 条，请拆分或请示`,
      detail: `当前待办（含冲突排队）${pending} 条，超过 ${SPLIT_PENDING_THRESHOLD} 条阈值；建议拆分子任务、分批派发，或向上请示优先级。`,
      suggestedAction: 'dispatch',
    }, now);
    return { changed: res.created, decision: res.decision, pending };
  }
  if (open) {
    open.status = 'resolved';
    open.resolvedAt = iso(now);
    open.resolution = `待办回落到 ${pending} 条，无需拆分`;
    return { changed: true, decision: open, pending };
  }
  return { changed: false, decision: null, pending };
}

export class DynamicScheduler {
  /**
   * @param {{path?: string|null, log?: Function, maxTasks?: number, maxExperiences?: number, maxDecisions?: number, now?: () => number}} [opts]
   */
  constructor(opts = {}) {
    this.path = opts.path || null;
    this.log = opts.log ?? (() => {});
    this.maxTasks = Number.isFinite(opts.maxTasks) ? opts.maxTasks : MAX_TASKS;
    this.maxExperiences = Number.isFinite(opts.maxExperiences) ? opts.maxExperiences : MAX_EXPERIENCES;
    this.maxDecisions = Number.isFinite(opts.maxDecisions) ? opts.maxDecisions : MAX_DECISIONS;
    this.now = typeof opts.now === 'function' ? opts.now : () => Date.now();
    this.state = emptyState();
    this.load();
  }

  load() {
    if (!this.path || !existsSync(this.path)) return this.state;
    try {
      const raw = JSON.parse(readFileSync(this.path, 'utf8'));
      const base = emptyState();
      if (raw && typeof raw === 'object') {
        base.seq = Number.isFinite(raw.seq) ? raw.seq : 0;
        base.seats = raw.seats && typeof raw.seats === 'object' ? raw.seats : {};
        base.tasks = Array.isArray(raw.tasks) ? raw.tasks : [];
        base.locks = raw.locks && typeof raw.locks === 'object' ? raw.locks : {};
        base.scoreboard = raw.scoreboard && typeof raw.scoreboard === 'object' ? raw.scoreboard : {};
        base.decisions = Array.isArray(raw.decisions) ? raw.decisions : [];
        base.experiences = Array.isArray(raw.experiences) ? raw.experiences : [];
        base.lastTick = raw.lastTick && typeof raw.lastTick === 'object' ? raw.lastTick : null;
      }
      this.state = base;
    } catch (error) {
      try { copyFileSync(this.path, `${this.path}.corrupt-${Date.now()}`); } catch { /* 不阻断 */ }
      this.log({ at: iso(this.now()), action: 'dynamic-scheduler-load-failed', error: error.message });
      this.state = emptyState();
    }
    return this.state;
  }

  save() {
    if (!this.path) return;
    mkdirSync(dirname(this.path), { recursive: true });
    if (existsSync(this.path)) {
      try { copyFileSync(this.path, `${this.path}.bak`); } catch { /* 不阻断 */ }
    }
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    renameSync(tmp, this.path);
  }

  #trimTasks() {
    if (this.state.tasks.length <= this.maxTasks) return;
    const terminal = this.state.tasks.filter((t) => TERMINAL_STATES.has(t.status));
    while (this.state.tasks.length > this.maxTasks && terminal.length) {
      const victim = terminal.shift();
      const idx = this.state.tasks.indexOf(victim);
      if (idx >= 0) this.state.tasks.splice(idx, 1);
    }
  }

  heartbeat(input = {}, now = this.now()) {
    const seatId = str(input.seatId, 80);
    if (!seatId) throw new SchedulerError('缺少 seatId', 'seatId', 400, 'seat-required');
    const rawStatus = str(input.status || 'idle', 20);
    if (!['idle', 'busy', 'online'].includes(rawStatus)) {
      throw new SchedulerError(`不支持的心跳状态：${rawStatus}（可用：idle/busy/online）`, 'status', 400, 'bad-seat-status');
    }
    const status = rawStatus === 'online' ? 'idle' : rawStatus;
    const prev = this.state.seats[seatId] || null;
    const idleSince = status === 'idle'
      ? (prev && prev.status === 'idle' && prev.idleSince ? prev.idleSince : iso(now))
      : null;
    const seat = {
      seatId,
      at: iso(now),
      status,
      idleSince,
      currentTaskId: str(input.currentTaskId, 80) || null,
      note: str(input.note, 300),
    };
    this.state.seats[seatId] = seat;
    const idleMs = idleMsOfSeat(this.state, seatId, now);
    this.save();
    return { seat: clone(seat), idleMs, canClaim: idleMs >= IDLE_CLAIM_MS, idleAfterMs: IDLE_CLAIM_MS };
  }

  dispatch(input = {}, now = this.now()) {
    const title = str(input.title, 200);
    if (!title) throw new SchedulerError('缺少任务标题', 'title', 400, 'title-required');
    const etaRaw = input.etaMinutes === undefined || input.etaMinutes === null || input.etaMinutes === ''
      ? 10
      : Number(input.etaMinutes);
    if (!Number.isFinite(etaRaw) || etaRaw <= 0 || etaRaw > MAX_ETA_MINUTES) {
      throw new SchedulerError(`etaMinutes 必须是 1~${MAX_ETA_MINUTES} 的分钟数`, 'etaMinutes', 400, 'bad-eta');
    }
    const task = {
      id: `t-${++this.state.seq}`,
      title,
      brief: str(input.brief, 4000),
      etaMinutes: etaRaw,
      files: normalizeFiles(input.files),
      source: str(input.source, 40) || 'console',
      requestedSeatId: str(input.seatId, 80) || null,
      seatId: null,
      status: TASK_STATES.TODO,
      createdAt: iso(now),
      updatedAt: iso(now),
      queuedAt: null,
      claimedAt: null,
      startedAt: null,
      finishedAt: null,
      waitingFor: null,
      queuedBy: null,
      conclusion: '',
      note: '',
      progress: '',
      cost: null,
      helpSuggested: false,
      stuckAt: null,
    };
    this.state.tasks.unshift(task);
    this.#trimTasks();
    const suggestion = suggestSeat(this.state, now);
    evaluateSplit(this.state, now);
    this.save();
    const todoList = queuedTasks(this.state, 'todo');
    const idx = todoList.findIndex((t) => t.id === task.id);
    const queue = queueSlot('todo', idx + 1, idx, todoList.length);
    return {
      task: withQueue(taskView(task, now), queue),
      suggestedSeat: suggestion?.seatId ?? null,
      routing: suggestion,
      queue,
      queueText: queue.text,
      message: `已派单 ${task.id}（${queue.text}）`,
    };
  }

  /**
   * 从任务共享/实况数据迁入真实条目（幂等：同 externalRef 只建一次）。
   * 只带原始记录里的真实字段，不补造锁、不伪造进度；status 支持 todo/doing/running/stuck/overdue/blocked/failed/queued。
   */
  importItems(items, now = this.now()) {
    if (!Array.isArray(items)) throw new SchedulerError('items 必须是数组', 'items', 400, 'import-bad-request');
    if (items.length > 100) throw new SchedulerError('单次最多导入 100 条', 'items', 400, 'import-too-many');
    const STATUS_MAP = {
      todo: TASK_STATES.TODO,
      doing: TASK_STATES.CLAIMED,
      claimed: TASK_STATES.CLAIMED,
      running: TASK_STATES.RUNNING,
      stuck: TASK_STATES.STUCK,
      overdue: TASK_STATES.STUCK,
      blocked: TASK_STATES.BLOCKED,
      failed: TASK_STATES.FAILED,
      queued: TASK_STATES.QUEUED,
    };
    const created = [];
    const existing = [];
    const skipped = [];
    for (const raw of items) {
      const externalRef = str(raw?.externalRef, 200);
      const title = str(raw?.title, 200);
      if (!externalRef || !title) {
        skipped.push({ externalRef: externalRef || null, reason: '缺少 externalRef 或 title' });
        continue;
      }
      const prev = this.state.tasks.find((t) => t.externalRef === externalRef);
      if (prev) {
        existing.push({ id: prev.id, externalRef, status: prev.status });
        continue;
      }
      const statusKey = str(raw?.status, 20) || 'todo';
      const status = STATUS_MAP[statusKey];
      if (!status) {
        skipped.push({ externalRef, reason: `不支持的导入状态：${statusKey}` });
        continue;
      }
      const etaRaw = raw?.etaMinutes === undefined || raw?.etaMinutes === null || raw?.etaMinutes === ''
        ? 10
        : Number(raw.etaMinutes);
      const etaMinutes = Number.isFinite(etaRaw) && etaRaw > 0 && etaRaw <= MAX_ETA_MINUTES ? etaRaw : 10;
      const startedMs = parseTimeOr(raw?.startedAt, now);
      const finishedMs = parseTimeOr(raw?.finishedAt, now);
      const task = {
        id: `t-${++this.state.seq}`,
        title,
        brief: str(raw?.brief, 4000),
        etaMinutes,
        files: normalizeFiles(raw?.files),
        source: str(raw?.source, 40) || 'migrated',
        externalRef,
        requestedSeatId: null,
        seatId: str(raw?.seatId, 80) || null,
        status,
        createdAt: iso(startedMs),
        updatedAt: iso(now),
        queuedAt: status === TASK_STATES.QUEUED ? iso(now) : null,
        claimedAt: status === TASK_STATES.CLAIMED || status === TASK_STATES.RUNNING ? iso(startedMs) : null,
        startedAt: status === TASK_STATES.CLAIMED || status === TASK_STATES.RUNNING ? iso(startedMs) : null,
        finishedAt: [TASK_STATES.STUCK, TASK_STATES.BLOCKED, TASK_STATES.FAILED].includes(status) ? iso(finishedMs) : null,
        waitingFor: null,
        queuedBy: null,
        conclusion: str(raw?.conclusion, 4000),
        note: str(raw?.note, 2000),
        progress: '',
        cost: null,
        helpSuggested: status === TASK_STATES.BLOCKED || status === TASK_STATES.STUCK,
        stuckAt: status === TASK_STATES.STUCK ? iso(parseTimeOr(raw?.stuckAt, finishedMs)) : null,
      };
      this.state.tasks.push(task);
      created.push({ id: task.id, externalRef, status: task.status, title: task.title });
    }
    this.#trimTasks();
    evaluateSplit(this.state, now);
    if (created.length) this.save();
    return { created, existing, skipped, migrated: created.length };
  }

  #assignToSeat(task, seatId, now) {
    task.seatId = seatId;
    task.status = TASK_STATES.CLAIMED;
    task.claimedAt = iso(now);
    task.startedAt = iso(now);
    task.updatedAt = iso(now);
    task.queuedAt = null;
    task.waitingFor = null;
    const lockRes = acquireLocks(this.state, task, now);
    if (!lockRes.ok) {
      // 理论上不会发生：调用前已查过冲突
      task.seatId = null;
      task.status = TASK_STATES.TODO;
      task.claimedAt = null;
      task.startedAt = null;
      return null;
    }
    const seat = this.state.seats[seatId];
    if (seat) {
      seat.status = 'busy';
      seat.currentTaskId = task.id;
      seat.idleSince = null;
    }
    resolveDecisionsForTask(this.state, task.id, '任务已领取，冲突解除', now);
    return lockRes.keys;
  }

  claim(taskIdInput, seatIdInput, now = this.now()) {
    const taskId = str(taskIdInput, 100);
    const seatId = str(seatIdInput, 80);
    if (!taskId) throw new SchedulerError('缺少 taskId', 'taskId', 400, 'task-required');
    if (!seatId) throw new SchedulerError('缺少 seatId', 'seatId', 400, 'seat-required');
    this.tick(now);
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) throw new SchedulerError(`任务不存在：${taskId}`, 'taskId', 404, 'task-not-found');
    if (ACTIVE_STATES.has(task.status)) {
      if (task.seatId === seatId) {
        const slot = slotOfTask(this.state, task, 'doing');
        return {
          ok: true,
          task: withQueue(taskView(task, now), slot),
          locks: taskLockKeys(task),
          idempotent: true,
          queue: slot,
          queueText: slot?.text ?? null,
        };
      }
      throw new SchedulerError(`任务已被 ${task.seatId} 领取`, 'taskId', 409, 'task-claimed');
    }
    if (task.status !== TASK_STATES.TODO && task.status !== TASK_STATES.QUEUED) {
      throw new SchedulerError(`任务当前状态不可领取：${task.status}`, 'status', 409, 'task-not-available');
    }
    if (!seatIsOnline(this.state, seatId, now)) {
      throw new SchedulerError('席位未心跳或已离线，请先上报心跳', 'seatId', 409, 'seat-offline');
    }
    const conflicts = findLockConflicts(this.state, taskLockKeys(task), task.id);
    if (conflicts.length) {
      if (task.status !== TASK_STATES.QUEUED) {
        task.status = TASK_STATES.QUEUED;
        task.queuedAt = iso(now);
      }
      task.waitingFor = conflicts[0];
      task.queuedBy = seatId;
      task.updatedAt = iso(now);
      addDecision(this.state, {
        kind: 'conflict',
        title: `文件锁冲突：${task.title}`,
        detail: `${task.id} 需要 ${conflicts.map((c) => c.key).join('、')}，当前被 ${conflicts[0].ownerSeatId || '未知席位'} 的任务 ${conflicts[0].ownerTaskId} 占用；已按 FIFO 排队，可开会议裁决。`,
        taskId: task.id,
        suggestedAction: 'meeting',
      }, now, this.maxDecisions);
      this.save();
      const queued = this.state.tasks
        .filter((t) => t.status === TASK_STATES.QUEUED)
        .sort((a, b) => Date.parse(a.queuedAt || a.createdAt) - Date.parse(b.queuedAt || b.createdAt));
      const queuePosition = queued.findIndex((t) => t.id === task.id) + 1;
      const slot = queueSlot('conflicts', queuePosition, queuePosition - 1, queued.length);
      const nextClaimable = queuedTasks(this.state, 'todo')
        .find((t) => t.id !== task.id && !findLockConflicts(this.state, taskLockKeys(t), t.id).length) || null;
      throw new SchedulerError(`文件锁冲突，任务已排队（${slot.text}）；可跳过改领下一条${nextClaimable ? ` ${nextClaimable.id}` : '（当前无）'}`, 'files', 409, 'lock-conflict', {
        conflicts,
        queuePosition,
        waitingFor: conflicts[0],
        task: withQueue(taskView(task, now), slot),
        queue: slot,
        queueText: slot.text,
        nextClaimableTaskId: nextClaimable?.id ?? null,
      });
    }
    const locks = this.#assignToSeat(task, seatId, now);
    if (!locks) throw new SchedulerError('领取失败：锁冲突', 'files', 409, 'lock-conflict');
    evaluateSplit(this.state, now);
    this.save();
    const slot = slotOfTask(this.state, task, 'doing');
    return {
      ok: true,
      task: withQueue(taskView(task, now), slot),
      locks,
      idempotent: false,
      queue: slot,
      queueText: slot?.text ?? null,
    };
  }

  report(input = {}, now = this.now()) {
    const taskId = str(input.taskId, 100);
    const seatId = str(input.seatId, 80);
    const status = str(input.status, 20);
    if (!taskId) throw new SchedulerError('缺少 taskId', 'taskId', 400, 'task-required');
    if (!seatId) throw new SchedulerError('缺少 seatId', 'seatId', 400, 'seat-required');
    if (!REPORT_STATES.has(status)) {
      throw new SchedulerError(`不支持的上报状态：${status}（可用：running/done/failed/blocked/stuck）`, 'status', 400, 'bad-report-status');
    }
    this.tick(now);
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) throw new SchedulerError(`任务不存在：${taskId}`, 'taskId', 404, 'task-not-found');
    if (!task.seatId) throw new SchedulerError('任务尚未领取，不能上报', 'taskId', 409, 'task-not-claimed');
    if (task.seatId !== seatId) throw new SchedulerError(`任务由 ${task.seatId} 领取，不能由 ${seatId} 上报`, 'seatId', 409, 'seat-mismatch');
    if (TERMINAL_STATES.has(task.status)) {
      if (task.status === status) {
        return {
          ok: true,
          task: taskView(task, now),
          releasedLocks: [],
          experience: null,
          idempotent: true,
          queue: null,
          queueText: '已结束，不在四栏队列中',
          message: `已回报 ${status}：${task.id}（已结束，不在四栏队列中）`,
        };
      }
      const late = task.status === 'stuck' && (status === 'done' || status === 'failed');
      if (!late) {
        throw new SchedulerError(`任务已结束（${task.status}），不能再报 ${status}`, 'status', 409, 'task-already-finished');
      }
    }
    const beforeColumn = ['todo', 'doing', 'stuck', 'conflicts'].find((c) => QUEUE_COLUMN_STATUSES[c].includes(task.status)) || null;
    const beforeSlot = beforeColumn ? slotOfTask(this.state, task, beforeColumn) : null;
    const applyText = () => {
      if (input.conclusion !== undefined) task.conclusion = str(input.conclusion, 4000);
      if (input.note !== undefined) task.note = str(input.note, 2000);
      if (input.progress !== undefined) task.progress = str(input.progress, 500);
      if (input.cost !== undefined && input.cost !== null && input.cost !== '') {
        const c = Number(input.cost);
        if (Number.isFinite(c) && c >= 0) task.cost = c;
      }
      task.updatedAt = iso(now);
    };
    if (status === 'running') {
      task.status = TASK_STATES.RUNNING;
      applyText();
      this.save();
      const slot = slotOfTask(this.state, task, 'doing');
      return {
        ok: true,
        task: withQueue(taskView(task, now), slot),
        releasedLocks: [],
        experience: null,
        queue: slot,
        queueText: slot?.text ?? null,
        message: `已回报 running：${task.id}（${slot?.text ?? '进行中'}）`,
      };
    }
    const wasStuck = task.status === 'stuck';
    task.status = status;
    task.finishedAt = iso(now);
    applyText();
    if (status === 'stuck' || status === 'blocked') task.helpSuggested = true;
    const releasedLocks = releaseLocksForTask(this.state, task.id);
    const seat = this.state.seats[seatId];
    if (seat && seat.currentTaskId === task.id) {
      seat.status = 'idle';
      seat.currentTaskId = null;
      seat.idleSince = iso(now);
    }
    updateScoreboard(this.state, task, now);
    const experience = addExperience(this.state, task, now, this.maxExperiences);
    if (status === 'stuck' || status === 'blocked') {
      addDecision(this.state, {
        kind: 'stuck',
        title: `任务卡住：${task.title}`,
        detail: `${seatId} 上报 ${status}${task.conclusion ? `：${task.conclusion}` : ''}；锁已释放，建议开会议互助。`,
        taskId: task.id,
        suggestedAction: 'meeting',
      }, now, this.maxDecisions);
    }
    if (wasStuck) resolveDecisionsForTask(this.state, task.id, `迟到补报 ${status}`, now);
    promoteQueued(this.state, now);
    evaluateSplit(this.state, now);
    this.save();
    const afterColumn = status === 'running'
      ? 'doing'
      : (['stuck', 'blocked', 'failed'].includes(status) ? 'stuck' : null);
    const afterSlot = afterColumn ? slotOfTask(this.state, task, afterColumn) : null;
    let queue;
    if (afterSlot) queue = { ...afterSlot, left: false };
    else if (beforeSlot) queue = { ...beforeSlot, left: true, text: `原${beforeSlot.text}，已离队` };
    else queue = LEFT_QUEUE;
    return {
      ok: true,
      task: withQueue(taskView(task, now), afterSlot || undefined),
      releasedLocks,
      experience,
      queue,
      queueText: queue.text,
      message: `已回报 ${status}：${task.id}（${queue.text}）`,
    };
  }

  /** 周期推进：150% 超时标卡住并释放锁、空闲 5 分钟席位自动领待办（锁冲突跳过下一条）、冲突队列出队、待办超 6 提示拆分。 */
  tick(now = this.now()) {
    const state = this.state;
    const result = { changed: false, stuck: [], autoClaimed: [], promoted: [], split: null, skipped: [] };
    // 1) 150% 超时 → stuck + 释放锁 + 互助判断卡片
    for (const task of state.tasks) {
      if (!ACTIVE_STATES.has(task.status)) continue;
      const ref = Date.parse(task.claimedAt || task.startedAt || task.createdAt || '');
      const etaMs = (Number(task.etaMinutes) || 0) * 60000;
      if (!Number.isFinite(ref) || etaMs <= 0) continue;
      if (now - ref <= etaMs * STUCK_FACTOR) continue;
      const released = releaseLocksForTask(state, task.id);
      const sid = task.seatId;
      task.status = TASK_STATES.STUCK;
      task.finishedAt = iso(now);
      task.updatedAt = iso(now);
      task.stuckAt = iso(now);
      task.helpSuggested = true;
      if (!task.conclusion) {
        task.conclusion = `超过预计时长 ${Math.round(STUCK_FACTOR * 100)}% 未完成，自动标卡住并释放锁`;
      }
      const seat = sid ? state.seats[sid] : null;
      if (seat && seat.currentTaskId === task.id) {
        seat.status = 'idle';
        seat.currentTaskId = null;
        seat.idleSince = iso(now);
      }
      updateScoreboard(state, task, now);
      addExperience(state, task, now, this.maxExperiences);
      addDecision(state, {
        kind: 'stuck',
        title: `任务卡住：${task.title}`,
        detail: `${sid || '席位'} 超过预计 ${Math.round(STUCK_FACTOR * 100)}% 未完成，已标卡住并释放锁（${released.join('、') || '无锁'}），可开会议互助。`,
        taskId: task.id,
        suggestedAction: 'meeting',
      }, now, this.maxDecisions);
      result.stuck.push(task.id);
      result.changed = true;
    }
    // 2) 冲突队列：锁释放后按 FIFO 出队
    const promoted = promoteQueued(state, now);
    if (promoted.length) {
      result.promoted.push(...promoted);
      result.changed = true;
    }
    // 3) 空闲 5 分钟席位自动匹配待办（每个空闲席位一次只领一条；第一条锁冲突就跳过试下一条）
    const idle = idleSeats(state, now);
    for (const seatRow of idle) {
      if (activeTaskOfSeat(state, seatRow.seatId)) continue;
      const todo = queuedTasks(state, 'todo');
      let next = null;
      for (const candidate of todo) {
        const conflicts = findLockConflicts(state, taskLockKeys(candidate), candidate.id);
        if (conflicts.length) {
          result.skipped.push({
            seatId: seatRow.seatId,
            taskId: candidate.id,
            title: candidate.title,
            waitingFor: conflicts[0],
            keys: conflicts.map((c) => c.key),
            reason: 'lock-conflict-skip-next',
          });
          continue;
        }
        next = candidate;
        break;
      }
      if (!next) continue;
      const locks = this.#assignToSeat(next, seatRow.seatId, now);
      if (!locks) continue;
      result.autoClaimed.push({ taskId: next.id, seatId: seatRow.seatId, locks });
      result.changed = true;
    }
    // 4) 待办超 6 提示拆分请示（回落后自动关闭旧卡片）
    const split = evaluateSplit(state, now);
    result.split = split.decision;
    if (split.changed) result.changed = true;
    if (result.skipped.length || result.autoClaimed.length || result.stuck.length || result.promoted.length) {
      state.lastTick = {
        at: iso(now),
        skipped: result.skipped,
        autoClaimed: result.autoClaimed,
        stuck: result.stuck,
        promoted: result.promoted,
      };
      result.changed = true;
    }
    if (result.changed) this.save();
    return result;
  }

  listTasksForSeat(seatIdInput, limitInput, now = this.now()) {
    this.tick(now);
    const seatId = str(seatIdInput, 80);
    const limit = Math.max(1, Math.min(50, Number(limitInput) || 20));
    const pendingCount = this.state.tasks.filter((t) => t.status === TASK_STATES.TODO).length;
    const queuedCount = this.state.tasks.filter((t) => t.status === TASK_STATES.QUEUED).length;
    const todoAll = queuedTasks(this.state, 'todo');
    const annotated = todoAll.map((t, i) => {
      const queue = queueSlot('todo', i + 1, i, todoAll.length);
      const conflicts = findLockConflicts(this.state, taskLockKeys(t), t.id);
      return {
        ...withQueue(taskView(t, now), queue),
        claimable: conflicts.length === 0,
        lockConflict: conflicts[0] ?? null,
      };
    });
    const tasks = annotated.slice(0, limit);
    const skippedByLock = annotated
      .filter((t) => !t.claimable)
      .map((t) => ({ taskId: t.id, title: t.title, waitingFor: t.lockConflict }));
    const nextClaimableTaskId = annotated.find((t) => t.claimable)?.id ?? null;
    const mine = seatId
      ? this.state.tasks
        .filter((t) => t.seatId === seatId && ACTIVE_STATES.has(t.status))
        .map((t) => taskView(t, now))
      : [];
    const seat = seatId ? this.state.seats[seatId] : null;
    const idleMs = seatId ? idleMsOfSeat(this.state, seatId, now) : 0;
    const splitHint = pendingCount + queuedCount > SPLIT_PENDING_THRESHOLD
      ? `待办 ${pendingCount + queuedCount} 条超过 ${SPLIT_PENDING_THRESHOLD} 条，请拆分或请示`
      : null;
    return {
      seatId: seatId || null,
      seat: seat ? clone(seat) : null,
      online: seatId ? seatIsOnline(this.state, seatId, now) : null,
      idleMs,
      canClaim: idleMs >= IDLE_CLAIM_MS,
      tasks,
      mine,
      pendingCount,
      queuedCount,
      splitHint,
      nextClaimableTaskId,
      skippedByLock,
    };
  }

  getDecision(idInput) {
    const id = str(idInput, 60);
    return this.state.decisions.find((d) => d.id === id) || null;
  }

  resolveDecision(idInput, resolution, now = this.now()) {
    const id = str(idInput, 60);
    if (!id) throw new SchedulerError('缺少 decisionId', 'decisionId', 400, 'decision-required');
    const decision = this.state.decisions.find((d) => d.id === id);
    if (!decision) throw new SchedulerError(`判断卡片不存在：${id}`, 'decisionId', 404, 'decision-not-found');
    if (decision.status !== 'open') return clone(decision);
    decision.status = 'resolved';
    decision.resolvedAt = iso(now);
    decision.resolution = str(resolution, 500) || '已处理';
    this.save();
    return clone(decision);
  }

  recordMeeting({ topic, roomId, decisionId = null, resolution = '', now = this.now() } = {}) {
    let decision = null;
    if (decisionId) decision = this.resolveDecision(decisionId, resolution || `已开会议 ${roomId || ''}`.trim(), now);
    const exp = {
      id: `e-${++this.state.seq}`,
      taskId: decision?.taskId ?? null,
      seatId: null,
      outcome: 'meeting',
      title: `会议裁决：${str(topic, 200) || '未命名会议'}`,
      detail: `已开会议${roomId ? ` ${roomId}` : ''}${resolution ? `（${resolution}）` : ''}`,
      at: iso(now),
    };
    this.state.experiences.unshift(exp);
    if (this.state.experiences.length > this.maxExperiences) this.state.experiences.length = this.maxExperiences;
    this.save();
    return { decision, experience: exp };
  }

  listExperiences(limitInput) {
    const limit = Math.max(1, Math.min(100, Number(limitInput) || 30));
    return this.state.experiences.slice(0, limit).map(clone);
  }

  consoleView(now = this.now()) {
    this.tick(now);
    const state = this.state;
    const tasks = state.tasks;
    const columnViews = (column) => {
      const list = queuedTasks(state, column);
      return list.map((t, i) => withQueue(taskView(t, now), queueSlot(column, i + 1, i, list.length)));
    };
    const columns = {
      todo: columnViews('todo').map((t) => {
        const conflicts = findLockConflicts(state, taskLockKeys(t), t.id);
        return { ...t, claimable: conflicts.length === 0, lockConflict: conflicts[0] ?? null };
      }),
      doing: columnViews('doing'),
      stuck: columnViews('stuck'),
      conflicts: columnViews('conflicts'),
    };
    const onlineSeats = Object.values(state.seats).filter((s) => seatIsOnline(state, s.seatId, now));
    const idle = idleSeats(state, now);
    const lockEntries = Object.values(state.locks).map(clone);
    const lastHeartbeatAt = onlineSeats
      .map((s) => s.at)
      .sort()
      .at(-1) ?? null;
    const decisions = state.decisions
      .filter((d) => d.status === 'open')
      .map(clone);
    const seatIds = [...new Set([...Object.keys(state.seats), ...Object.keys(state.scoreboard)])].sort();
    const scoreboard = seatIds.map((seatId) => ({
      seatId,
      online: seatIsOnline(state, seatId, now),
      idleMs: idleMsOfSeat(state, seatId, now),
      ...effectiveStats(state.scoreboard[seatId]),
      score: scoreOfStats(state.scoreboard[seatId]),
    }));
    return {
      at: iso(now),
      status: {
        bridge: {
          onlineSeats: onlineSeats.map((s) => s.seatId),
          onlineCount: onlineSeats.length,
          lastHeartbeatAt,
          heartbeatTtlMs: HEARTBEAT_TTL_MS,
        },
        idleSeats: idle,
        locks: {
          total: lockEntries.length,
          taskLocks: lockEntries.filter((l) => l.kind === 'task').length,
          fileLocks: lockEntries.filter((l) => l.kind === 'file').length,
          entries: lockEntries,
        },
        stuckCount: tasks.filter((t) => t.status === TASK_STATES.STUCK).length,
      },
      columns,
      decisions,
      lastTick: state.lastTick ? clone(state.lastTick) : null,
      experiences: this.listExperiences(30),
      scoreboard,
      counts: {
        todo: columns.todo.length,
        doing: columns.doing.length,
        stuck: columns.stuck.length,
        conflicts: columns.conflicts.length,
        locks: lockEntries.length,
        idleSeats: idle.length,
        onlineSeats: onlineSeats.length,
        stuckCount: tasks.filter((t) => t.status === TASK_STATES.STUCK).length,
        decisions: decisions.length,
      },
      rules: {
        idleClaimMs: IDLE_CLAIM_MS,
        stuckFactor: STUCK_FACTOR,
        splitPendingThreshold: SPLIT_PENDING_THRESHOLD,
        heartbeatTtlMs: HEARTBEAT_TTL_MS,
        defaults: DEFAULT_SCOREBOARD,
      },
    };
  }
}
