/**
 * V2 阶段 3a：任务引擎（队列 / 状态机 / 幂等 / 超时 / 取消 / 重试 / 持久化 / 审计）
 *
 * 面向「队长通过 MCP 向工作台求助」的后端执行层，不绑定任何具体驱动：
 *   dispatcher(task, { signal }) → Promise<{ text?|output?, artifacts?, summary?, meta? } | string>
 * 由面板 server 注入真实 dispatcher（driver.assign → waitForResult）。
 *
 * 状态机：
 *   queued ──▶ running ──▶ succeeded
 *     │          ├──▶ failed ──(retry)──▶ queued
 *     │          ├──▶ timeout ─(retry)──▶ queued
 *     │          └──▶ cancelled
 *     └──(cancel)──▶ cancelled
 *
 * 持久化：tasks.json（原子写）+ results/{taskId}.txt（大结果全文）+ formation-tasks.jsonl（审计）
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID, randomBytes, createHash } from 'node:crypto';

export const ENGINE_STATUS = Object.freeze({
  QUEUED: 'queued',
  WAITING_APPROVAL: 'waiting_approval',
  RUNNING: 'running',
  SUCCEEDED: 'succeeded',
  FAILED: 'failed',
  TIMEOUT: 'timeout',
  CANCELLED: 'cancelled',
});

export const TERMINAL_STATUSES = new Set([ENGINE_STATUS.SUCCEEDED, ENGINE_STATUS.FAILED, ENGINE_STATUS.TIMEOUT, ENGINE_STATUS.CANCELLED]);

const TRANSITIONS = {
  queued: ['running', 'cancelled'],
  waiting_approval: ['queued', 'cancelled'],
  running: ['succeeded', 'failed', 'timeout', 'cancelled'],
  succeeded: [],
  failed: ['queued'],
  timeout: ['queued'],
  cancelled: [],
};

const RETRYABLE = new Set([ENGINE_STATUS.FAILED, ENGINE_STATUS.TIMEOUT]);
const SUMMARY_CHARS = 500;
const PERMISSION_FLAGS = ['canWriteFiles', 'canRunCommands', 'canCallAgents', 'canReviewOthers', 'canApprove', 'hasVeto'];

/** V2.2：权限快照只收白名单字段，限制大小，不持久化任何凭据或任意对象。 */
function normalizePermissionSnapshot(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const permissions = raw.permissions && typeof raw.permissions === 'object' && !Array.isArray(raw.permissions)
    ? Object.fromEntries(PERMISSION_FLAGS.filter((k) => k in raw.permissions).map((k) => [k, Boolean(raw.permissions[k])]))
    : null;
  const capabilities = raw.capabilities && typeof raw.capabilities === 'object' && !Array.isArray(raw.capabilities)
    ? Object.fromEntries(Object.entries(raw.capabilities).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)).slice(0, 30)
      .map(([k, v]) => [String(k).slice(0, 60), Math.max(0, Math.min(1, v))]))
    : null;
  return {
    capturedAt: typeof raw.capturedAt === 'string' ? raw.capturedAt.slice(0, 40) : nowIso(),
    memberId: raw.memberId ? String(raw.memberId).slice(0, 80) : null,
    memberName: raw.memberName ? String(raw.memberName).slice(0, 120) : null,
    roleId: raw.roleId ? String(raw.roleId).slice(0, 80) : null,
    roleName: raw.roleName ? String(raw.roleName).slice(0, 120) : null,
    capabilities,
    allowedRoles: Array.isArray(raw.allowedRoles) ? raw.allowedRoles.slice(0, 30).map((x) => String(x).slice(0, 60)) : null,
    permissions,
    inheritedFromParentTaskId: raw.inheritedFromParentTaskId ? String(raw.inheritedFromParentTaskId).slice(0, 80) : null,
    parentRoleId: raw.parentRoleId ? String(raw.parentRoleId).slice(0, 80) : null,
  };
}

/** V2.2：子任务权限边界 = 父任务权限 ∩ 子任务自身职位权限；父任务无权限快照时沿用子任务自身快照。 */
function inheritPermissionSnapshot(parentSnap, childRaw, { targetMemberId, parentTaskId }) {
  const own = normalizePermissionSnapshot(childRaw);
  if (!parentSnap) return own;
  const base = own ?? {
    capturedAt: nowIso(), memberId: targetMemberId, memberName: null, roleId: null, roleName: null,
    capabilities: null, allowedRoles: null, permissions: null,
    inheritedFromParentTaskId: null, parentRoleId: null,
  };
  const parentPerms = parentSnap.permissions && typeof parentSnap.permissions === 'object' ? parentSnap.permissions : null;
  let permissions = base.permissions;
  if (parentPerms) {
    permissions = { ...parentPerms };
    if (base.permissions) {
      for (const k of PERMISSION_FLAGS) {
        if (k in base.permissions && k in permissions) permissions[k] = Boolean(base.permissions[k] && permissions[k]);
      }
    }
  }
  return {
    ...base,
    permissions,
    inheritedFromParentTaskId: parentTaskId,
    parentRoleId: parentSnap.roleId ?? null,
  };
}

/** V2.2：结果质量六项分项记录；null 表示缺少机器证据、未评估，不冒充通过。 */
function computeResultQuality(task, { fullReadable = false, fullLength = 0 } = {}) {
  const meta = task.result?.meta && typeof task.result.meta === 'object' && !Array.isArray(task.result.meta) ? task.result.meta : {};
  const artifacts = Array.isArray(task.result?.artifacts) ? task.result.artifacts : [];
  const checked = artifacts.map((a) => {
    const p = typeof a === 'string' ? a : (a && typeof a.path === 'string' ? a.path : null);
    return p ? { path: p, exists: existsSync(p) } : null;
  }).filter(Boolean);
  const boolOrNull = (v) => (typeof v === 'boolean' ? v : null);
  return {
    completed: task.status === ENGINE_STATUS.SUCCEEDED,
    artifactExists: checked.length ? checked.every((x) => x.exists) : null,
    formatValid: boolOrNull(meta.formatValid),
    contentMatchesGoal: boolOrNull(meta.contentMatchesGoal),
    reviewTrusted: boolOrNull(meta.reviewTrusted),
    returnedSuccess: task.status === ENGINE_STATUS.SUCCEEDED && Boolean(task.result) && fullReadable,
    evidence: {
      status: task.status,
      artifacts: checked,
      fullLength,
      sources: meta.qualityEvidence ?? null,
      note: 'null 表示未评估（缺少对应机器证据），不代表通过',
    },
  };
}

export class EngineError extends Error {
  constructor(message, { status = 400, code = 'engine-error', field = null } = {}) {
    super(message);
    this.name = 'EngineError';
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const nowIso = () => new Date().toISOString();
const asText = (v) => (typeof v === 'string' ? v : JSON.stringify(v ?? null));

export class TaskEngine {
  constructor(opts = {}) {
    if (!opts.path) throw new Error('TaskEngine 需要 path');
    this.path = opts.path;
    this.dir = dirname(opts.path);
    this.resultsDir = opts.resultsDir ?? join(this.dir, 'results');
    this.auditPath = opts.auditPath ?? join(this.dir, 'formation-tasks.jsonl');
    this.dispatcher = opts.dispatcher ?? null;
    this.concurrency = Math.max(1, Number(opts.concurrency) || 1);
    this.defaultTimeoutMs = Number(opts.defaultTimeoutMs) > 0 ? Number(opts.defaultTimeoutMs) : 120000;
    this.pollIntervalMs = Math.max(10, Number(opts.pollIntervalMs) || 40);
    this.defaultMaxAttempts = Math.max(1, Number(opts.defaultMaxAttempts) || 3);
    this.maxHelpDepth = Math.max(0, Number(opts.maxHelpDepth) === 0 ? 0 : (Number.isFinite(Number(opts.maxHelpDepth)) ? Number(opts.maxHelpDepth) : 2));
    this.maxHelpCount = Math.max(1, Number(opts.maxHelpCount) || 5);
    this.approvalTimeoutMs = Math.max(100, Number(opts.approvalTimeoutMs) || 10 * 60 * 1000);
    this.onEvent = typeof opts.onEvent === 'function' ? opts.onEvent : null;
    /** @type {Map<string, object>} */
    this.tasks = new Map();
    this.queue = [];
    this.running = new Map(); // taskId → { controller, cancel(), abort? }
    this.memberBusy = new Set();
    this.timers = new Set();
    this.#load();
    this.#recover();
  }

  /* ---------------- 持久化 ---------------- */
  #load() {
    try {
      if (!existsSync(this.path)) return;
      const raw = JSON.parse(readFileSync(this.path, 'utf8'));
      for (const t of raw.tasks ?? []) if (t && t.taskId) this.tasks.set(t.taskId, t);
      this.queue = Array.isArray(raw.queue) ? raw.queue.filter((id) => this.tasks.has(id)) : [];
    } catch { /* 损坏的存储不阻塞引擎启动，从空开始 */ }
  }

  #recover() {
    let changed = false;
    for (const t of this.tasks.values()) {
      if (t.status === ENGINE_STATUS.RUNNING) {
        t.version = (Number(t.version) || 1) + 1;
        t.status = ENGINE_STATUS.FAILED;
        t.finishedAt = nowIso();
        t.updatedAt = t.finishedAt;
        t.error = { code: 'ENGINE_RESTARTED', message: '工作台重启时该任务正在执行，已标记失败，可重试' };
        t.history = t.history ?? [];
        t.history.push({ at: t.updatedAt, from: ENGINE_STATUS.RUNNING, to: ENGINE_STATUS.FAILED, by: 'engine', note: 'recovered-after-restart', version: t.version });
        changed = true;
      }
    }
    if (changed) this.#persist();
  }

  #persist() {
    mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.path}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify({ version: 1, queue: this.queue, tasks: [...this.tasks.values()] }, null, 2), 'utf8');
    renameSync(tmp, this.path);
  }

  #audit(event) {
    try {
      mkdirSync(dirname(this.auditPath), { recursive: true });
      appendFileSync(this.auditPath, JSON.stringify({ at: nowIso(), ...event }) + '\n', 'utf8');
    } catch { /* 审计失败不影响主流程 */ }
  }

  /** 生成审批确认码：6 位大写字母数字（去掉易混淆的 0/O/1/I），当前待审批任务内不重复。 */
  #newApprovalNonce() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (;;) {
      const bytes = randomBytes(6);
      let code = '';
      for (let i = 0; i < 6; i++) code += alphabet[bytes[i] % alphabet.length];
      const clash = [...this.tasks.values()].some((t) => t.status === ENGINE_STATUS.WAITING_APPROVAL && t.approval?.nonce === code);
      if (!clash) return code;
    }
  }

  /* ---------------- 查询 ---------------- */
  get(taskId) {
    const t = this.tasks.get(String(taskId ?? ''));
    return t ? clone(t) : null;
  }

  getByIdempotencyKey(key) {
    for (const t of this.tasks.values()) if (t.idempotencyKey === key) return clone(t);
    return null;
  }

  list(filter = {}) {
    let arr = [...this.tasks.values()];
    if (filter.status) arr = arr.filter((t) => t.status === filter.status);
    if (filter.sessionId) arr = arr.filter((t) => t.sessionId === filter.sessionId);
    if (filter.memberId) arr = arr.filter((t) => t.targetMemberId === filter.memberId);
    if (filter.requesterId) arr = arr.filter((t) => t.requesterId === filter.requesterId);
    arr.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const limit = Math.max(1, Math.min(Number(filter.limit) || 50, 200));
    return clone(arr.slice(0, limit));
  }

  /* ---------------- 入队 ---------------- */
  ask(input = {}) {
    const idempotencyKey = String(input.idempotencyKey ?? '').trim();
    const targetMemberId = String(input.targetMemberId ?? '').trim();
    const prompt = String(input.prompt ?? input.brief ?? '').trim();
    const title = String(input.title ?? '').trim().slice(0, 200) || (prompt ? prompt.slice(0, 60) : '未命名任务');
    if (!idempotencyKey) throw new EngineError('idempotencyKey 必填（同一请求重复调用必须带同一个键）', { field: 'idempotencyKey', code: 'MISSING_IDEMPOTENCY_KEY' });
    if (idempotencyKey.length > 200) throw new EngineError('idempotencyKey 过长（≤200）', { field: 'idempotencyKey', code: 'BAD_IDEMPOTENCY_KEY' });
    if (!targetMemberId) throw new EngineError('targetMemberId 必填', { field: 'targetMemberId', code: 'MISSING_TARGET' });
    if (!prompt) throw new EngineError('prompt（任务内容）必填', { field: 'prompt', code: 'MISSING_PROMPT' });

    const existing = this.getByIdempotencyKey(idempotencyKey);
    if (existing) {
      this.#audit({ action: 'ask.deduplicated', taskId: existing.taskId, idempotencyKey, status: existing.status });
      return { task: this.get(existing.taskId), deduplicated: true };
    }

    // V2 阶段 4：受限二级求助 —— 亲子链、最大深度、同根最大求助次数、环路阻断
    const parentTaskId = input.parentTaskId ? String(input.parentTaskId).trim() : null;
    let parent = null;
    if (parentTaskId) {
      parent = this.tasks.get(parentTaskId);
      if (!parent) throw new EngineError(`父任务不存在：${parentTaskId}`, { status: 404, code: 'PARENT_NOT_FOUND', field: 'parentTaskId' });
      if (!TERMINAL_STATUSES.has(parent.status)) throw new EngineError('父任务尚未结束，不能再次求助', { status: 409, code: 'PARENT_NOT_FINISHED', field: 'parentTaskId' });
    }
    const helpDepth = parent ? (Number(parent.helpDepth) || 0) + 1 : 0;
    if (helpDepth > this.maxHelpDepth) {
      throw new EngineError(`求助层级超限：最多 ${this.maxHelpDepth} 级（当前请求第 ${helpDepth} 级）`, { status: 409, code: 'HELP_DEPTH_EXCEEDED', field: 'parentTaskId' });
    }
    const rootTaskId = parent ? (parent.rootTaskId || parent.taskId) : null;
    const chain = [...(parent?.chain ?? []), targetMemberId];
    if (parent && chain.slice(0, -1).includes(targetMemberId)) {
      throw new EngineError(`求助环路：成员 ${targetMemberId} 已在求助链（${chain.join(' → ')}）中，禁止循环派活`, { status: 409, code: 'HELP_CYCLE', field: 'targetMemberId' });
    }
    if (rootTaskId) {
      const used = [...this.tasks.values()].filter((t) => (t.rootTaskId || t.taskId) === rootTaskId).length;
      if (used >= this.maxHelpCount) {
        throw new EngineError(`同一任务求助次数已达上限 ${this.maxHelpCount}`, { status: 409, code: 'HELP_LIMIT_EXCEEDED', field: 'parentTaskId' });
      }
    }
    // V2.2：任务权限快照（入队时固化）；子任务不得突破父任务的权限边界
    const parentSnapshot = parent ? normalizePermissionSnapshot(parent.permissionSnapshot) : null;
    if (parentSnapshot?.permissions?.canCallAgents === false) {
      throw new EngineError('父任务权限快照不允许再调用其他成员（canCallAgents=false）', { status: 409, code: 'HELP_PERMISSION_DENIED', field: 'parentTaskId' });
    }
    const permissionSnapshot = inheritPermissionSnapshot(parentSnapshot, input.permissionSnapshot, { targetMemberId, parentTaskId });
    const requiresApproval = Boolean(input.requiresApproval);
    const timeoutMs = Number(input.timeoutMs) > 0 ? Math.min(Number(input.timeoutMs), 60 * 60 * 1000) : this.defaultTimeoutMs;
    const maxAttempts = Number(input.maxAttempts) > 0 ? Math.min(Number(input.maxAttempts), 10) : this.defaultMaxAttempts;
    const approvalTimeout = Number(input.approvalTimeoutMs) > 0 ? Number(input.approvalTimeoutMs) : this.approvalTimeoutMs;
    const at = nowIso();
    const initialStatus = requiresApproval ? ENGINE_STATUS.WAITING_APPROVAL : ENGINE_STATUS.QUEUED;
    const taskId = `ft-${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`;
    const promptSha256 = createHash('sha256').update(`${prompt.slice(0, 20000)}\n${targetMemberId}`).digest('hex');
    const approvalNonce = requiresApproval ? this.#newApprovalNonce() : null;
    const task = {
      taskId,
      version: 1,
      idempotencyKey,
      requesterId: String(input.requesterId ?? 'unknown').slice(0, 120),
      sessionId: input.sessionId ? String(input.sessionId).slice(0, 80) : null,
      targetMemberId,
      targetRoleId: input.targetRoleId ? String(input.targetRoleId).slice(0, 80) : null,
      parentTaskId,
      helpDepth,
      chain,
      requiresApproval,
      approval: requiresApproval ? { status: 'pending', requestedAt: at, decidedAt: null, expiresAt: new Date(Date.now() + approvalTimeout).toISOString(), by: null, note: null, nonce: approvalNonce, binding: { taskId, targetMemberId, promptSha256, nonce: approvalNonce } } : null,
      title,
      prompt: prompt.slice(0, 20000),
      promptSha256,
      context: input.context != null ? asText(input.context).slice(0, 20000) : null,
      permissionSnapshot,
      status: initialStatus,
      attempts: 0,
      maxAttempts,
      timeoutMs,
      createdAt: at,
      updatedAt: at,
      startedAt: null,
      finishedAt: null,
      error: null,
      result: null,
      history: [{ at, from: null, to: initialStatus, by: task_actor(input), version: 1 }],
    };
    task.rootTaskId = rootTaskId ?? task.taskId;
    this.tasks.set(task.taskId, task);
    if (initialStatus === ENGINE_STATUS.QUEUED) this.queue.push(task.taskId);
    if (requiresApproval) {
      const t = setTimeout(() => { try { this.expireApprovals(); } catch { /* ignore */ } }, approvalTimeout + 5);
      t.unref?.();
      this.timers.add(t);
    }
    this.#persist();
    this.#audit({ action: 'ask', taskId: task.taskId, version: task.version, idempotencyKey, requesterId: task.requesterId, targetMemberId, sessionId: task.sessionId, status: task.status, parentTaskId, rootTaskId: task.rootTaskId, helpDepth, requiresApproval, promptSha256, permissionRoleId: permissionSnapshot?.roleId ?? null, permissionInheritedFrom: permissionSnapshot?.inheritedFromParentTaskId ?? null });
    if (initialStatus === ENGINE_STATUS.WAITING_APPROVAL) {
      try {
        this.onEvent?.({
          type: 'task.approval_requested', taskId: task.taskId, title: task.title,
          requesterId: task.requesterId, targetMemberId: task.targetMemberId, sessionId: task.sessionId,
          expiresAt: task.approval?.expiresAt ?? null,
        });
      } catch { /* 审批通知失败不影响任务创建 */ }
    }
    if (initialStatus === ENGINE_STATUS.QUEUED) this.#schedule();
    return { task: clone(task), deduplicated: false };
  }

  /* ---------------- 状态迁移 ---------------- */
  #assertVersion(task, expectedVersion) {
    if (expectedVersion === undefined || expectedVersion === null) return;
    const cur = Number(task.version) || 1;
    if (Number(expectedVersion) !== cur) {
      throw new EngineError(`任务版本冲突：期望 ${expectedVersion}，当前 ${cur}`, { status: 409, code: 'VERSION_CONFLICT', field: 'expectedVersion' });
    }
  }

  #transition(task, to, { by = 'engine', note = null, error = null, result = undefined } = {}) {
    const from = task.status;
    if (!(TRANSITIONS[from] ?? []).includes(to)) {
      throw new EngineError(`非法状态迁移：${from} → ${to}`, { status: 409, code: 'BAD_TRANSITION' });
    }
    const at = nowIso();
    const fromVersion = Number(task.version) || 1;
    task.version = fromVersion + 1;
    task.status = to;
    task.updatedAt = at;
    if (to === ENGINE_STATUS.RUNNING) task.startedAt = at;
    if (TERMINAL_STATUSES.has(to)) task.finishedAt = at;
    if (error !== null) task.error = error;
    if (result !== undefined) task.result = result;
    task.history = task.history ?? [];
    task.history.push({ at, from, to, by, note, version: task.version });
    this.#persist();
    this.#audit({
      action: 'transition', taskId: task.taskId, version: task.version, fromVersion, from, to, by, note,
      error: error?.code ?? null, requesterId: task.requesterId, targetMemberId: task.targetMemberId,
      sessionId: task.sessionId, parentTaskId: task.parentTaskId ?? null, rootTaskId: task.rootTaskId ?? null,
      helpDepth: task.helpDepth ?? 0, attempts: task.attempts ?? 0, approvalStatus: task.approval?.status ?? null,
    });
    if (this.onEvent) {
      try { this.onEvent({ type: 'task.transition', taskId: task.taskId, from, to, by, error: error?.code ?? null, targetMemberId: task.targetMemberId, sessionId: task.sessionId, title: task.title }); } catch { /* 事件回调失败不影响状态机 */ }
    }
    return task;
  }

  /* ---------------- 调度 ---------------- */
  #schedule() {
    if (!this.dispatcher) return;
    while (this.running.size < this.concurrency) {
      const idx = this.queue.findIndex((id) => {
        const t = this.tasks.get(id);
        return t && t.status === ENGINE_STATUS.QUEUED && !this.memberBusy.has(t.targetMemberId);
      });
      if (idx < 0) return;
      const [taskId] = this.queue.splice(idx, 1);
      const task = this.tasks.get(taskId);
      this.#start(task);
    }
  }

  async #start(task) {
    const controller = new AbortController();
    let cancelReject = null;
    const cancelPromise = new Promise((_, reject) => { cancelReject = reject; });
    cancelPromise.catch(() => {});
    this.running.set(task.taskId, { controller, cancel: (reason) => cancelReject(new EngineError(reason ?? '任务被取消', { status: 409, code: 'TASK_CANCELLED' })) });
    this.memberBusy.add(task.targetMemberId);
    task.attempts = (task.attempts ?? 0) + 1;
    task.cancelRequested = false;
    try {
      this.#transition(task, ENGINE_STATUS.RUNNING, { by: 'engine', note: `attempt ${task.attempts}` });
    } catch (e) {
      this.running.delete(task.taskId);
      this.memberBusy.delete(task.targetMemberId);
      return;
    }

    let timer = null;
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new EngineError(`任务超时（${Math.round(task.timeoutMs / 1000)}s）`, { status: 408, code: 'TASK_TIMEOUT' })), task.timeoutMs);
      timer.unref?.();
      this.timers.add(timer);
    });
    timeoutPromise.catch(() => {});

    const snapshot = clone(task);
    try {
      const raw = await Promise.race([
        Promise.resolve().then(() => this.dispatcher(snapshot, { signal: controller.signal })),
        timeoutPromise,
        cancelPromise,
      ]);
      const normalized = normalizeResult(raw);
      this.#transition(task, ENGINE_STATUS.SUCCEEDED, { by: 'engine', result: this.#storeResult(task, normalized) });
    } catch (err) {
      const code = err?.code ?? 'DISPATCH_ERROR';
      const message = err?.message ?? String(err);
      const current = this.tasks.get(task.taskId);
      if (code === 'TASK_CANCELLED' || current.cancelRequested) {
        try { this.#transition(current, ENGINE_STATUS.CANCELLED, { by: 'engine', note: message, error: { code: 'CANCELLED', message } }); } catch { /* 已终态 */ }
      } else if (code === 'TASK_TIMEOUT') {
        try { controller.abort(); } catch { /* ignore */ }
        try { this.#transition(current, ENGINE_STATUS.TIMEOUT, { by: 'engine', error: { code: 'TIMEOUT', message } }); } catch { /* 已终态 */ }
      } else {
        try { this.#transition(current, ENGINE_STATUS.FAILED, { by: 'engine', error: { code, message } }); } catch { /* 已终态 */ }
      }
    } finally {
      if (timer) { clearTimeout(timer); this.timers.delete(timer); }
      this.running.delete(task.taskId);
      this.memberBusy.delete(task.targetMemberId);
      this.#schedule();
    }
  }

  #storeResult(task, normalized) {
    mkdirSync(this.resultsDir, { recursive: true });
    const resultPath = join(this.resultsDir, `${task.taskId}.txt`);
    writeFileSync(resultPath, normalized.output, 'utf8');
    const summary = normalized.summary || normalized.output.slice(0, SUMMARY_CHARS);
    return {
      summary: summary.slice(0, SUMMARY_CHARS),
      truncated: true,
      outputLength: normalized.output.length,
      resultPath,
      artifacts: normalized.artifacts,
      meta: normalized.meta,
      storedAt: nowIso(),
    };
  }

  #cancelDescendants(parentId, { by = 'requester', note = null } = {}) {
    const done = [];
    const kids = [...this.tasks.values()].filter((t) => t.parentTaskId === parentId);
    for (const kid of kids) {
      if (TERMINAL_STATUSES.has(kid.status)) {
        if (kid.status === ENGINE_STATUS.CANCELLED) done.push(...this.#cancelDescendants(kid.taskId, { by, note }));
        continue;
      }
      try {
        if (kid.status === ENGINE_STATUS.WAITING_APPROVAL) {
          if (kid.approval) kid.approval = { ...kid.approval, status: 'cancelled', decidedAt: nowIso(), by };
          this.#transition(kid, ENGINE_STATUS.CANCELLED, { by, note: note || 'parent cancelled' });
          done.push(kid.taskId);
        } else if (kid.status === ENGINE_STATUS.QUEUED) {
          this.queue = this.queue.filter((id) => id !== kid.taskId);
          this.#transition(kid, ENGINE_STATUS.CANCELLED, { by, note: note || 'parent cancelled' });
          done.push(kid.taskId);
        } else if (kid.status === ENGINE_STATUS.RUNNING) {
          kid.cancelRequested = true;
          const entry = this.running.get(kid.taskId);
          try { entry?.controller.abort(); } catch { /* ignore */ }
          try { entry?.cancel('父任务已取消'); } catch { /* ignore */ }
          done.push(kid.taskId);
        }
        done.push(...this.#cancelDescendants(kid.taskId, { by, note }));
      } catch { /* 单个子任务取消失败不阻塞其余 */ }
    }
    return done;
  }

  /* ---------------- 取消 / 重试 ---------------- */
  cancel(taskId, { by = 'requester', note = null, expectedVersion } = {}) {
    const task = this.tasks.get(String(taskId ?? ''));
    if (!task) throw new EngineError(`任务不存在：${taskId}`, { status: 404, code: 'TASK_NOT_FOUND', field: 'taskId' });
    this.#assertVersion(task, expectedVersion);
    if (task.status === ENGINE_STATUS.CANCELLED) {
      const cascaded = this.#cancelDescendants(task.taskId, { by, note: note || 'parent cancelled' });
      return { task: this.get(task.taskId), changed: false, ...(cascaded.length ? { cascaded } : {}) };
    }
    if (task.status === ENGINE_STATUS.WAITING_APPROVAL) {
      if (task.approval) task.approval = { ...task.approval, status: 'cancelled', decidedAt: nowIso(), by };
      this.#transition(task, ENGINE_STATUS.CANCELLED, { by, note: note || 'cancelled while waiting approval' });
      const cascaded = this.#cancelDescendants(task.taskId, { by, note: note || 'parent cancelled' });
      return { task: this.get(task.taskId), changed: true, ...(cascaded.length ? { cascaded } : {}) };
    }
    if (task.status === ENGINE_STATUS.QUEUED) {
      this.queue = this.queue.filter((id) => id !== task.taskId);
      this.#transition(task, ENGINE_STATUS.CANCELLED, { by, note: note || 'cancelled while queued' });
      const cascaded = this.#cancelDescendants(task.taskId, { by, note: note || 'parent cancelled' });
      return { task: this.get(task.taskId), changed: true, ...(cascaded.length ? { cascaded } : {}) };
    }
    if (task.status === ENGINE_STATUS.RUNNING) {
      task.cancelRequested = true;
      const entry = this.running.get(task.taskId);
      try { entry?.controller.abort(); } catch { /* ignore */ }
      try { entry?.cancel('任务被取消'); } catch { /* ignore */ }
      const cascaded = this.#cancelDescendants(task.taskId, { by, note: note || 'parent cancelled' });
      return { task: this.get(task.taskId), changed: true, note: '取消请求已发出', ...(cascaded.length ? { cascaded } : {}) };
    }
    throw new EngineError(`任务已是终态（${task.status}），不能取消`, { status: 409, code: 'ALREADY_TERMINAL', field: 'taskId' });
  }

  retry(taskId, { by = 'requester', expectedVersion, allowSideEffects = false } = {}) {
    const task = this.tasks.get(String(taskId ?? ''));
    if (!task) throw new EngineError(`任务不存在：${taskId}`, { status: 404, code: 'TASK_NOT_FOUND', field: 'taskId' });
    this.#assertVersion(task, expectedVersion);
    if (!RETRYABLE.has(task.status)) throw new EngineError(`只有失败/超时的任务可以重试（当前 ${task.status}）`, { status: 409, code: 'NOT_RETRYABLE', field: 'taskId' });
    if (task.attempts >= task.maxAttempts) throw new EngineError(`已达到最大尝试次数（${task.maxAttempts}）`, { status: 409, code: 'MAX_ATTEMPTS', field: 'taskId' });
    // V2.2：已实际派发过的任务重试可能重复产生副作用，必须由调用方显式确认
    if (task.startedAt && task.attempts >= 1 && allowSideEffects !== true) {
      throw new EngineError(`该任务已实际派发过（attempts=${task.attempts}），重试可能重复产生副作用；确认后传 allowSideEffects=true`, { status: 409, code: 'RETRY_SIDE_EFFECT_RISK', field: 'allowSideEffects' });
    }
    this.#transition(task, ENGINE_STATUS.QUEUED, { by, note: `retry after ${task.status}${allowSideEffects === true ? ' (allowSideEffects)' : ''}` });
    task.error = null;
    task.startedAt = null;
    this.queue.push(task.taskId);
    this.#persist();
    this.#audit({ action: 'retry', taskId: task.taskId, version: task.version, by, allowSideEffects: allowSideEffects === true, attempts: task.attempts });
    this.#schedule();
    return { task: this.get(task.taskId) };
  }

  /** 审批等待超时：超时的 waiting_approval 自动取消（错误码 APPROVAL_TIMEOUT），惰性检查 + 定时器双保险 */
  expireApprovals(now = Date.now()) {
    const expired = [];
    for (const task of this.tasks.values()) {
      if (task.status !== ENGINE_STATUS.WAITING_APPROVAL) continue;
      const exp = Date.parse(task.approval?.expiresAt || 0);
      if (Number.isFinite(exp) && exp <= now) {
        if (task.approval) task.approval = { ...task.approval, status: 'expired', decidedAt: nowIso(), by: 'engine' };
        try {
          this.#transition(task, ENGINE_STATUS.CANCELLED, { by: 'engine', note: 'approval timeout', error: { code: 'APPROVAL_TIMEOUT', message: '等待人工批准超时，任务已取消' } });
          expired.push(task.taskId);
        } catch { /* 已被并发处理 */ }
      }
    }
    return expired;
  }

  /** 人工审批：approve → 进入队列执行；reject → 取消（APPROVAL_REJECTED） */
  approve(taskId, { decision, by = 'user', note = null, expectedVersion } = {}) {
    this.expireApprovals();
    const task = this.tasks.get(String(taskId ?? ''));
    if (!task) throw new EngineError(`任务不存在：${taskId}`, { status: 404, code: 'TASK_NOT_FOUND', field: 'taskId' });
    this.#assertVersion(task, expectedVersion);
    if (task.status !== ENGINE_STATUS.WAITING_APPROVAL) throw new EngineError(`任务不在等待批准状态（当前 ${task.status}）`, { status: 409, code: 'NOT_WAITING_APPROVAL', field: 'taskId' });
    // 防自审自批：发起者不能审批自己发起的任务
    if (by && task.requesterId && String(by) === String(task.requesterId)) {
      throw new EngineError('发起者不能审批自己发起的任务', { status: 409, code: 'SELF_APPROVAL_FORBIDDEN', field: 'by' });
    }
    const at = nowIso();
    const binding = task.approval?.binding ?? null;
    const digest = (kind) => (binding ? createHash('sha256').update(JSON.stringify({ ...binding, kind, by: String(by ?? ''), note: String(note ?? ''), at })).digest('hex') : null);
    if (decision === 'approve' || decision === true || decision === 'approved') {
      task.approval = { ...(task.approval || {}), status: 'approved', decidedAt: at, by, note, bindingDigest: digest('approve') };
      this.#transition(task, ENGINE_STATUS.QUEUED, { by, note: 'approved' });
      this.queue.push(task.taskId);
      this.#persist();
      this.#schedule();
      return { task: this.get(task.taskId), approved: true };
    }
    if (decision === 'reject' || decision === false || decision === 'rejected') {
      task.approval = { ...(task.approval || {}), status: 'rejected', decidedAt: at, by, note, bindingDigest: digest('reject') };
      this.#transition(task, ENGINE_STATUS.CANCELLED, { by, note: 'rejected', error: { code: 'APPROVAL_REJECTED', message: note || '人工审批拒绝，任务已取消' } });
      return { task: this.get(task.taskId), approved: false };
    }
    throw new EngineError('decision 只能是 approve 或 reject', { status: 400, code: 'BAD_DECISION', field: 'decision' });
  }

  /**
   * 记录审批通知/确认通道的投递元数据（不改变任务状态与 version）。
   * 供飞书消息确认码等外部通道在任务对象上留下可追溯记录。
   */
  recordApprovalChannel(taskId, info = {}) {
    const task = this.tasks.get(String(taskId ?? ''));
    if (!task || !task.approval) return null;
    const allowed = ['channel', 'status', 'messageId', 'chatId', 'sentAt', 'error', 'decision', 'confirmedBy', 'confirmMessageId', 'confirmedAt'];
    const patch = {};
    for (const k of allowed) {
      if (info[k] !== undefined && info[k] !== null) patch[k] = String(info[k]).slice(0, 300);
    }
    if (!patch.channel) patch.channel = 'feishu';
    task.approval.feishu = { ...(task.approval.feishu ?? {}), ...patch };
    task.updatedAt = nowIso();
    this.#persist();
    this.#audit({ action: 'approval.notify', taskId: task.taskId, ...patch });
    return this.get(task.taskId);
  }

  /**
   * V2.2：回写机器验收/独立审查结果到任务结果 meta（不改变任务状态与 version）。
   * 仅接受布尔白名单 formatValid/contentMatchesGoal/reviewTrusted；无证据就不写，保持 null。
   */
  recordQualityEvidence(taskId, patch = {}, { by = 'system', source = null } = {}) {
    const task = this.tasks.get(String(taskId ?? ''));
    if (!task) throw new EngineError(`任务不存在：${taskId}`, { status: 404, code: 'TASK_NOT_FOUND', field: 'taskId' });
    const allowed = ['formatValid', 'contentMatchesGoal', 'reviewTrusted'];
    const updates = {};
    if (patch && typeof patch === 'object' && !Array.isArray(patch)) {
      for (const k of allowed) if (typeof patch[k] === 'boolean') updates[k] = patch[k];
    }
    if (!Object.keys(updates).length) {
      throw new EngineError('至少提供一个布尔证据项（formatValid/contentMatchesGoal/reviewTrusted）', { status: 400, code: 'NO_QUALITY_EVIDENCE', field: 'patch' });
    }
    if (task.status !== ENGINE_STATUS.SUCCEEDED || !task.result) {
      throw new EngineError(`只有已成功且有结果的任务可回写质量证据（当前 ${task.status}）`, { status: 409, code: 'NO_RESULT_TO_EVIDENCE', field: 'taskId' });
    }
    const meta = task.result.meta && typeof task.result.meta === 'object' && !Array.isArray(task.result.meta) ? { ...task.result.meta } : {};
    const evidence = meta.qualityEvidence && typeof meta.qualityEvidence === 'object' && !Array.isArray(meta.qualityEvidence) ? { ...meta.qualityEvidence } : {};
    const at = nowIso();
    for (const [k, v] of Object.entries(updates)) {
      meta[k] = v;
      evidence[k] = { value: v, by: String(by ?? 'system').slice(0, 120), source: source ? String(source).slice(0, 120) : null, at };
    }
    meta.qualityEvidence = evidence;
    task.result.meta = meta;
    task.updatedAt = at;
    this.#persist();
    this.#audit({ action: 'quality.evidence', taskId: task.taskId, by: String(by ?? '').slice(0, 120), source: source ? String(source).slice(0, 120) : null, ...updates });
    return { task: this.get(task.taskId), updated: updates };
  }

  /** 成员忙闲与队列长度（阶段 4 成员排队/忙闲检测） */
  stats() {
    this.expireApprovals();
    const members = {};
    for (const t of this.tasks.values()) {
      const m = members[t.targetMemberId] ?? (members[t.targetMemberId] = { memberId: t.targetMemberId, busy: false, runningTaskId: null, queued: 0, waitingApproval: 0 });
      if (t.status === ENGINE_STATUS.RUNNING) { m.busy = true; m.runningTaskId = t.taskId; }
      if (t.status === ENGINE_STATUS.QUEUED) m.queued += 1;
      if (t.status === ENGINE_STATUS.WAITING_APPROVAL) m.waitingApproval += 1;
    }
    return { concurrency: this.concurrency, running: this.running.size, queueLength: this.queue.length, members: Object.values(members), limits: { maxHelpDepth: this.maxHelpDepth, maxHelpCount: this.maxHelpCount } };
  }

  /** 取结果：摘要 + 分页正文（智谱 P1-5：不让大结果撑爆队长上下文） */
  getResult(taskId, { offset = 0, limit = 4000 } = {}) {
    const task = this.tasks.get(String(taskId ?? ''));
    if (!task) throw new EngineError(`任务不存在：${taskId}`, { status: 404, code: 'TASK_NOT_FOUND', field: 'taskId' });
    const out = {
      taskId: task.taskId, status: task.status, title: task.title, targetMemberId: task.targetMemberId,
      attempts: task.attempts, createdAt: task.createdAt, updatedAt: task.updatedAt, finishedAt: task.finishedAt,
      error: task.error ?? null, artifacts: task.result?.artifacts ?? [], meta: task.result?.meta ?? null,
      permissionSnapshot: task.permissionSnapshot ?? null,
    };
    if (task.status !== ENGINE_STATUS.SUCCEEDED || !task.result) {
      const quality = computeResultQuality(task, { fullReadable: false, fullLength: 0 });
      return { ...out, quality, summary: null, output: null, total: 0, offset: 0, truncated: false, nextOffset: null, resultPath: null };
    }
    let full = '';
    let fullReadable = true;
    try { full = readFileSync(task.result.resultPath, 'utf8'); } catch { full = ''; fullReadable = false; }
    const quality = computeResultQuality(task, { fullReadable, fullLength: full.length });
    const off = Math.max(0, Number(offset) || 0);
    const lim = Math.max(1, Math.min(Number(limit) || 4000, 20000));
    const slice = full.slice(off, off + lim);
    const next = off + slice.length < full.length ? off + slice.length : null;
    return {
      ...out,
      quality,
      summary: task.result.summary,
      output: slice,
      total: full.length,
      offset: off,
      truncated: next !== null,
      nextOffset: next,
      resultPath: task.result.resultPath,
    };
  }

  /** 等待任务进入终态；超时只返回当前快照，不改变任务状态 */
  async waitFor(taskId, { timeoutMs = 60000 } = {}) {
    const started = Date.now();
    const interval = this.pollIntervalMs;
    for (;;) {
      const t = this.get(taskId);
      if (!t) throw new EngineError(`任务不存在：${taskId}`, { status: 404, code: 'TASK_NOT_FOUND', field: 'taskId' });
      if (TERMINAL_STATUSES.has(t.status)) return t;
      if (Date.now() - started >= timeoutMs) return t;
      await new Promise((r) => setTimeout(r, interval));
    }
  }

  /** 清理所有计时器（测试/关闭用） */
  close() {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }
}

function task_actor(input) {
  return String(input.requesterId ?? 'requester').slice(0, 120) || 'requester';
}

function normalizeResult(raw) {
  let output = '';
  let artifacts = [];
  let meta = null;
  let summary = '';
  if (typeof raw === 'string') output = raw;
  else if (raw && typeof raw === 'object') {
    output = String(raw.output ?? raw.text ?? raw.pageTail ?? raw.message ?? '').trim();
    artifacts = Array.isArray(raw.artifacts) ? raw.artifacts : (raw.artifactPath ? [raw.artifactPath] : []);
    meta = raw.meta ?? null;
    summary = String(raw.summary ?? '');
  }
  if (!output) output = '（成员未返回正文）';
  return { output, artifacts, meta, summary };
}