/**
 * 任务共享 —— 各 agent 向工作台报「我开始了、预计多久、我做完了」，
 * 工作台据此在任务实况里显示真实进度，并对超时未报完成的任务标异常（防断链）。
 *
 * 为什么要有：在此之前每个 agent 干什么只有它自己知道，断链了没人发现，
 * 只能靠人盯着窗口猜。共享一张表之后，谁在跑、跑了多久、谁超时了，一屏看清。
 *
 * 设计取舍：
 *  - 最小版只认三件事：start（开始+预计时长）、finish（完成/失败）、list（只读列表）；
 *  - 时间戳由服务端记，不信调用方传的时间；预计时长只收分钟数并夹在合理区间；
 *  - 超时判定是读时计算（elapsed > eta * 1.5 且未 finish → overdue），不写回状态，
 *    这样改阈值不用迁移数据，任务晚报完成也能自动从异常里出来；
 *  - 原子写 + .bak，与 agentTasks 一致；只保留最近 maxTasks 条，防文件无限长。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

export const OVERDUE_FACTOR = 1.5;
const MAX_ETA_MINUTES = 24 * 60;

export class TaskShareError extends Error {
  constructor(message, field) {
    super(message);
    this.name = 'TaskShareError';
    this.field = field ?? 'root';
    this.status = 400;
  }
}

const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const nowIso = () => new Date().toISOString();

const toMsOrNull = (v) => {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Date.parse(v);
  return Number.isFinite(n) ? n : null;
};

/** 读时装饰：算已耗时、是否超时。不改原始记录；补齐统一账本时间戳（ISO 原文 + epoch ms）。 */
export function decorateTask(task, at = Date.now()) {
  const started = Date.parse(task.startedAt);
  const ended = task.finishedAt ? Date.parse(task.finishedAt) : null;
  const elapsedMs = Number.isNaN(started) ? null : Math.max(0, (ended ?? at) - started);
  const etaMs = task.etaMinutes * 60000;
  const overdue = !task.finishedAt && elapsedMs != null && elapsedMs > etaMs * OVERDUE_FACTOR;
  const createdAt = task.createdAt || task.startedAt || null;
  const updatedAt = task.updatedAt || task.finishedAt || task.startedAt || null;
  return {
    ...task,
    createdAt,
    updatedAt,
    createdAtMs: toMsOrNull(createdAt),
    startedAtMs: toMsOrNull(task.startedAt),
    finishedAtMs: toMsOrNull(task.finishedAt),
    updatedAtMs: toMsOrNull(updatedAt),
    elapsedMs,
    etaMs,
    overdue,
    overdueByMs: overdue ? elapsedMs - Math.round(etaMs * OVERDUE_FACTOR) : 0,
    state: task.finishedAt ? task.status : overdue ? 'overdue' : 'running',
  };
}

export class TaskShareStore {
  /**
   * @param {string} path 落盘路径
   * @param {{log?: Function, onChange?: Function, maxTasks?: number}} [opts]
   */
  constructor(path, opts = {}) {
    this.path = path;
    this.log = opts.log ?? (() => {});
    this.onChange = opts.onChange ?? (() => {});
    this.maxTasks = opts.maxTasks ?? 200;
    this.data = { version: 1, tasks: [] };
    this.load();
  }

  load() {
    if (!existsSync(this.path)) return this.data;
    try {
      const raw = JSON.parse(readFileSync(this.path, 'utf8'));
      this.data = { version: 1, tasks: Array.isArray(raw.tasks) ? raw.tasks : [] };
    } catch (error) {
      try { copyFileSync(this.path, `${this.path}.corrupt-${Date.now()}`); } catch { /* 备份失败不阻断 */ }
      this.log({ at: nowIso(), action: 'task-share-load-failed', error: error.message });
      this.data = { version: 1, tasks: [] };
    }
    return this.data;
  }

  save() {
    mkdirSync(dirname(this.path), { recursive: true });
    if (existsSync(this.path)) {
      try { copyFileSync(this.path, `${this.path}.bak`); } catch { /* 不阻断 */ }
    }
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    renameSync(tmp, this.path);
  }

  #emit(task) {
    this.save();
    try { this.onChange(decorateTask(task)); } catch (e) { this.log({ at: nowIso(), action: 'task-share-notify-failed', error: e.message }); }
  }

  /** 报开始：agentId + 标题 + 预计分钟数。返回带 id 的任务，finish 时凭 id 报完成。 */
  start({ agentId, title, etaMinutes, note } = {}) {
    const agent = str(agentId, 80);
    if (!agent) throw new TaskShareError('缺少 agentId', 'agentId');
    const t = str(title, 200);
    if (!t) throw new TaskShareError('缺少任务标题', 'title');
    const eta = Number(etaMinutes);
    if (!Number.isFinite(eta) || eta <= 0 || eta > MAX_ETA_MINUTES) {
      throw new TaskShareError(`etaMinutes 必须是 1~${MAX_ETA_MINUTES} 的分钟数`, 'etaMinutes');
    }
    const ts = nowIso();
    const task = {
      id: randomUUID(),
      agentId: agent,
      title: t,
      note: str(note, 1000),
      etaMinutes: eta,
      status: 'running',
      createdAt: ts,
      updatedAt: ts,
      startedAt: ts,
      finishedAt: null,
      finishNote: '',
    };
    this.data.tasks.unshift(task);
    if (this.data.tasks.length > this.maxTasks) this.data.tasks.length = this.maxTasks;
    this.#emit(task);
    return decorateTask(task);
  }

  /** 报完成：status 只认 done/failed。重复 finish 视为幂等，不改第一次的时间。 */
  finish({ id, status = 'done', note } = {}) {
    const tid = str(id, 80);
    const task = this.data.tasks.find((x) => x.id === tid);
    if (!task) throw new TaskShareError(`任务不存在：${tid}`, 'id');
    const s = str(status, 20);
    if (s !== 'done' && s !== 'failed') throw new TaskShareError(`未知状态：${s}（可用：done/failed）`, 'status');
    if (!task.finishedAt) {
      const ts = nowIso();
      task.status = s;
      task.finishedAt = ts;
      task.updatedAt = ts;
      task.finishNote = str(note, 1000);
      this.#emit(task);
    }
    return decorateTask(task);
  }

  /** 只读列表：最新在前，带读时算出的 state/elapsedMs/overdue。 */
  list({ limit = 50 } = {}) {
    const n = Math.max(1, Math.min(200, Number(limit) || 50));
    const at = Date.now();
    const tasks = this.data.tasks.slice(0, n).map((t) => decorateTask(t, at));
    const counts = { running: 0, overdue: 0, done: 0, failed: 0 };
    for (const t of tasks) counts[t.state] = (counts[t.state] ?? 0) + 1;
    return { tasks, counts, overdueFactor: OVERDUE_FACTOR };
  }
}
