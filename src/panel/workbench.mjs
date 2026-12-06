#!/usr/bin/env node
/**
 * S1 工作台后端 —— 派单入口、SSE 事件 bus、全局 GUI 派单锁、产物读取。
 *
 * 边界（HANDOVER-S1 §5）：
 *  - 不碰编排核心：这里只做「校验 → 建会话 → 拿锁 → 后台 controller.run」，
 *    执行/路由/验收/批准全部仍是 CollabController 的原逻辑；
 *  - HTTP 不 await 整个 run：GUI 一单 38~60s，接口必须同步返回 sessionId；
 *  - SSE 只推事件不做业务：某个连接写不动就丢弃该连接，绝不反压 controller；
 *  - GUI 锁是工作台自己兜的并发闸（config 的 maxConcurrent 只管单成员内部）：
 *    任一时刻只允许一个 kind 属于 doubao / workbuddy 的派单在跑，mock 不受限。
 *
 * 锁的口径：按「派单请求时的路由预览」判定是否涉及 GUI 成员。预览说 mock 但
 * 运行中途 GUI 成员探活翻绿导致真派给 GUI 的极端情况，由 ledger 钩子记
 * gui-lock-conflict 告警（不静默），见 docs/S1-REPORT.md 的已知限制。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { extname, isAbsolute, join, resolve, sep } from 'node:path';
import { normalizeTask, TaskProtocolError } from '../protocol/task.mjs';
import { createSessionDir } from '../controller/CollabController.mjs';

/** GUI 附着成员的 kind（占用真人桌面）。workbuddy-cli 是子进程路线，不占桌面。 */
export const GUI_KINDS = new Set(['doubao', 'workbuddy', 'dsh']);

const ARTIFACT_LIMIT = 256 * 1024;
const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.pdf',
  '.zip', '.gz', '.tar', '.7z', '.rar', '.exe', '.dll', '.so', '.dylib',
  '.woff', '.woff2', '.ttf', '.otf', '.mp3', '.mp4', '.wav', '.avi', '.mov',
]);

function readJsonSafe(path, fallback = null) {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
}

function inside(child, root) {
  const c = resolve(child);
  const r = resolve(root);
  return c === r || c.startsWith(r + sep);
}

/** 能力资格（忽略瞬态负载/探活）：任务每条需求的硬门槛都满足才算能接。 */
function capabilityEligible(driver, task) {
  const caps = driver.capabilities;
  for (const req of task.requiredCapabilities ?? []) {
    const level = Array.isArray(caps)
      ? (caps.includes(req.id) ? 1 : 0)
      : Number(caps?.[req.id] ?? 0);
    if (!(level >= (req.minLevel ?? 0))) return false;
  }
  return true;
}

// ------------------------------------------------------------------ GUI 派单锁

/**
 * 全局 GUI 派单锁。落盘到 sessionsRoot/.gui-lock.json（隐藏文件，listSessions 只认目录，不会混进会话列表）。
 * 启动时清理死进程留下的陈旧锁：pid 不存在或就是本 pid 的上一世 → 视为陈旧。
 * 别的活进程持有 → 保留（多面板实例时仍然互斥）。
 */
export class GuiLock {
  constructor(lockPath, { pid = process.pid, log = () => {}, onChange = () => {} } = {}) {
    this.lockPath = lockPath;
    this.pid = pid;
    this.log = log;
    this.onChange = onChange;
    this.state = null;
  }

  init() {
    const saved = readJsonSafe(this.lockPath);
    if (!saved || typeof saved !== 'object') return;
    if (saved.pid === this.pid) {
      this.state = null; // 同 pid 不可能活两次，必是陈旧残留
    } else {
      let alive = false;
      try { process.kill(saved.pid, 0); alive = true; } catch { alive = false; }
      this.state = alive ? saved : null;
    }
    if (!this.state) this.#persist();
  }

  snapshot() {
    return this.state
      ? { busy: true, driverId: this.state.driverId, sessionId: this.state.sessionId, busySince: this.state.busySince, pid: this.state.pid }
      : { busy: false };
  }

  acquire({ driverId, sessionId }) {
    if (this.state) {
      return { ok: false, blockedBy: this.state.driverId, busySince: this.state.busySince, sessionId: this.state.sessionId };
    }
    this.state = { driverId, sessionId, busySince: new Date().toISOString(), pid: this.pid };
    this.#persist();
    this.onChange(this.snapshot());
    return { ok: true };
  }

  /** 只释放自己持有的锁：别的会话结束不能误放当前占用。 */
  release(sessionId) {
    if (this.state && this.state.sessionId === sessionId) {
      this.state = null;
      this.#persist();
      this.onChange(this.snapshot());
    }
  }

  /** 面板进程退出时释放本进程的锁，避免留下死锁文件。 */
  releaseProcess() {
    if (this.state && this.state.pid === this.pid) {
      this.state = null;
      this.#persist();
      this.onChange(this.snapshot());
    }
  }

  #persist() {
    // 落盘失败不毁掉内存锁：互斥仍然成立，只是跨重启查询降级，记日志如实报。
    try {
      const tmp = `${this.lockPath}.tmp-${this.pid}`;
      writeFileSync(tmp, JSON.stringify(this.state ?? null, null, 2), 'utf8');
      renameSync(tmp, this.lockPath);
    } catch (error) {
      this.log({ at: new Date().toISOString(), action: 'gui-lock-persist-failed', error: error.message });
    }
  }
}

// ------------------------------------------------------------------ SSE 事件 bus

/**
 * 只推三类事件：ledger.append / job.phase / session.updated。
 * 心跳 15s 一次 `: ping`；客户端断开即清理；写缓冲超上限的连接直接丢弃，
 * 保证「某个连接卡住」不会反压到 controller 的派单路径。
 */
export class SseHub {
  constructor({ pingMs = 15000, maxBuffered = 1024 * 1024, log = () => {} } = {}) {
    this.pingMs = pingMs;
    this.maxBuffered = maxBuffered;
    this.log = log;
    this.clients = new Set();
    this.timer = null;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      for (const res of [...this.clients]) this.#write(res, ': ping\n\n');
    }, this.pingMs);
    this.timer.unref?.();
  }

  add(req, res) {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    this.clients.add(res);
    const drop = () => this.remove(res);
    req.on('close', drop);
    res.on('close', drop);
    res.on('error', drop);
  }

  remove(res) {
    if (!this.clients.delete(res)) return;
    try { res.end(); } catch { /* 已断开 */ }
  }

  broadcast(type, payload) {
    const frame = `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of [...this.clients]) this.#write(res, frame);
  }

  #write(res, frame) {
    if (res.writableLength > this.maxBuffered) {
      this.log({ at: new Date().toISOString(), action: 'sse-client-dropped', reason: 'backpressure' });
      this.clients.delete(res);
      try { res.destroy(); } catch { /* 已断开 */ }
      return;
    }
    try { res.write(frame); } catch { this.remove(res); }
  }

  close() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const res of [...this.clients]) this.remove(res);
  }

  get size() { return this.clients.size; }
}

// ------------------------------------------------------------------ 派单任务登记

/** 后台 run 的生命周期登记：前端顶栏/看板靠它知道「谁在跑、跑完没」。 */
export class JobRegistry {
  constructor(hub) {
    this.hub = hub;
    this.jobs = new Map();
    this.taskIndex = new Map(); // taskId -> sessionId（controller 的 task.* 事件不带 sessionId）
  }

  start({ sessionId, dir, taskCount, taskIds, gui, driverId }) {
    const rec = {
      sessionId, dir, taskCount, gui, driverId,
      phase: 'running', startedAt: new Date().toISOString(), endedAt: null,
      error: null, pendingApprovals: 0,
    };
    this.jobs.set(sessionId, rec);
    for (const id of taskIds ?? []) this.taskIndex.set(id, sessionId);
    this.hub.broadcast('job.phase', rec);
    return rec;
  }

  finish(sessionId, { ok, error = null, pendingApprovals = 0 }) {
    const rec = this.jobs.get(sessionId);
    if (!rec) return null;
    rec.phase = ok ? 'done' : 'failed';
    rec.endedAt = new Date().toISOString();
    rec.error = error;
    rec.pendingApprovals = pendingApprovals;
    this.hub.broadcast('job.phase', rec);
    this.hub.broadcast('session.updated', { sessionId });
    return rec;
  }

  sessionOfTask(taskId) { return this.taskIndex.get(taskId) ?? null; }
  get(sessionId) { return this.jobs.get(sessionId) ?? null; }
  list() { return [...this.jobs.values()]; }
}

// ------------------------------------------------------------------ 派单

/**
 * 校验 → 预览路由判 GUI → 拿锁 → 建会话写 tasks.json → 后台 run。
 * 同步返回 {status, payload}；run 的 promise 在内部接住，绝不冒泡成未处理拒绝。
 * 校验/拿锁失败时不建会话目录，不留空骨架。
 */
export function dispatch({ controller, sessionsRoot, lock, jobs, hub, log }, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { status: 400, payload: { error: '请求体必须是对象', field: 'root' } };
  }
  if (!Array.isArray(body.tasks) || !body.tasks.length) {
    return { status: 400, payload: { error: 'tasks 必须是非空数组', field: 'tasks' } };
  }
  if (body.objective != null && typeof body.objective !== 'string') {
    return { status: 400, payload: { error: 'objective 必须是字符串', field: 'objective' } };
  }
  const objective = String(body.objective ?? '').trim() || '工作台派单';
  const label = typeof body.sessionLabel === 'string' && body.sessionLabel.trim()
    ? body.sessionLabel.trim().slice(0, 20) : 'workbench';

  // 先算会话 id 但不建目录：normalizeTask 的越界校验是纯函数，不需要目录存在。
  const session = createSessionDir(sessionsRoot, label, { create: false });
  const artifactsDir = join(session.dir, 'artifacts');

  const tasks = [];
  for (let i = 0; i < body.tasks.length; i++) {
    const raw = body.tasks[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { status: 400, payload: { error: `tasks[${i}] 必须是对象`, field: 'root', index: i } };
    }
    const taskId = String(raw.taskId ?? `task-${i + 1}`);
    let outputPath = String(raw.outputPath ?? '').trim();
    if (!outputPath) {
      outputPath = join(artifactsDir, `${taskId}.md`);
    } else if (!isAbsolute(outputPath)) {
      // 相对路径只允许落在本会话 artifacts 内（文件名/子目录），防穿越
      if (outputPath.includes(':')) {
        return { status: 400, payload: { error: `tasks[${i}].outputPath 相对路径不能带盘符：${outputPath}`, field: 'outputPath', index: i } };
      }
      const resolved = resolve(artifactsDir, outputPath);
      if (!inside(resolved, artifactsDir)) {
        return { status: 400, payload: { error: `tasks[${i}].outputPath 相对路径越界：${outputPath}`, field: 'outputPath', index: i } };
      }
      outputPath = resolved;
    }
    try {
      tasks.push(normalizeTask({ ...raw, taskId, outputPath }, { workspaceRoot: session.dir, strictAbsolute: true }));
    } catch (error) {
      if (error instanceof TaskProtocolError) {
        return { status: 400, payload: { error: error.message, field: error.field ?? 'root', index: i } };
      }
      throw error;
    }
  }

  // 路由预览判定是否涉及 GUI 成员：涉及才拿锁，mock 单不受限。
  // 预览无赢家（并发满/探活挂等瞬态硬约束淘汰）时不能判「不涉及 GUI」：
  // 运行开始时会重新路由，瞬态约束解除后 GUI 成员仍可能接单 → 按能力资格兜底判定。
  let gui = false;
  let guiDriver = null;
  for (const task of tasks) {
    const decision = controller.previewRoute(task);
    const kind = decision.picked?.driver?.kind;
    if (kind && GUI_KINDS.has(kind)) { gui = true; guiDriver = decision.picked.driver.id; break; }
    if (!decision.picked) {
      const elig = controller.drivers.find((d) => GUI_KINDS.has(d.kind) && capabilityEligible(d, task));
      if (elig) { gui = true; guiDriver = elig.id; break; }
    }
  }
  if (gui) {
    const acq = lock.acquire({ driverId: guiDriver, sessionId: session.id });
    if (!acq.ok) {
      return {
        status: 409,
        payload: {
          error: `桌面正被 ${acq.blockedBy} 占用（会话 ${acq.sessionId}），GUI 派单串行`,
          code: 'gui-busy', blockedBy: acq.blockedBy, busySince: acq.busySince,
        },
      };
    }
  }

  mkdirSync(artifactsDir, { recursive: true });
  writeFileSync(join(session.dir, 'tasks.json'), JSON.stringify(tasks, null, 2), 'utf8');
  jobs.start({
    sessionId: session.id, dir: session.dir, taskCount: tasks.length,
    taskIds: tasks.map((t) => t.taskId), gui, driverId: guiDriver,
  });
  hub.broadcast('session.updated', { sessionId: session.id });
  log({ at: new Date().toISOString(), action: 'dispatch', sessionId: session.id, taskCount: tasks.length, gui });

  // 纪律：不 await。run 的结果/异常都在这里接住并释放锁。
  controller.run({
    objective,
    tasks,
    session,
    skipDiscussion: body.skipDiscussion ?? true,
    approveIrreversible: false,
  }).then((result) => {
    jobs.finish(session.id, { ok: result.ok, pendingApprovals: result.pendingApprovals?.length ?? 0 });
    lock.release(session.id);
  }).catch((error) => {
    jobs.finish(session.id, { ok: false, error: error.message });
    lock.release(session.id);
    log({ at: new Date().toISOString(), action: 'dispatch-run-failed', sessionId: session.id, error: error.message });
  });

  return { status: 200, payload: { sessionId: session.id, taskCount: tasks.length } };
}

/**
 * controller.onEvent 的工作台侧转发：只映射成 SSE 三类事件，不做业务。
 * GUI 冲突告警：预览说 mock、运行中却派给 GUI 且锁被别人持有 → 显式 warning，不静默。
 */
export function forwardEvent(evt, { controller, jobs, hub, lock, log }) {
  if (!evt || typeof evt !== 'object') return;
  if (evt.type === 'ledger.append') {
    hub.broadcast('ledger.append', { sessionId: evt.sessionId, entry: evt.entry });
    if (evt.entry?.step === 'task.assigned') {
      // ledger.append 的 driver 在 entry 里；顶层 evt.driver 仅旧式 task.assigned 事件有
      const driverId = evt.driver ?? evt.entry?.driver;
      const kind = controller.drivers.find((d) => d.id === driverId)?.kind;
      const snap = lock.snapshot();
      if (kind && GUI_KINDS.has(kind) && snap.busy && snap.sessionId !== evt.sessionId) {
        hub.broadcast('job.phase', {
          sessionId: evt.sessionId, phase: 'warning', reason: 'gui-lock-conflict', driverId,
        });
        log({ at: new Date().toISOString(), action: 'gui-lock-conflict', sessionId: evt.sessionId, driverId });
      }
    }
    return;
  }
  if (evt.type === 'session') {
    hub.broadcast('session.updated', { sessionId: String(evt.dir).split(/[\\/]/).pop() });
    return;
  }
  const sessioned = ['task.verified', 'task.pending', 'task.rejected', 'task.failed', 'approval.decided'];
  if (sessioned.includes(evt.type)) {
    const sessionId = jobs.sessionOfTask(evt.taskId);
    if (sessionId) hub.broadcast('session.updated', { sessionId });
  }
}

// ------------------------------------------------------------------ 产物读取

/**
 * 读会话内任务产物文本。越界 403、二进制 415、超 256KB 截断并带 X-Truncated: 1。
 * 返回 {status, headers?, body?, payload?}：200 走 headers+body，其余走 payload JSON。
 */
export function readArtifactFile(sessionDir, taskId) {
  if (typeof taskId !== 'string' || !taskId) {
    return { status: 400, payload: { error: '需要 taskId 参数', field: 'taskId' } };
  }
  const tasks = readJsonSafe(join(sessionDir, 'tasks.json')) ?? [];
  const raw = tasks.find((t) => t.taskId === taskId);
  if (!raw) return { status: 404, payload: { error: `会话里没有任务 ${taskId}` } };
  const file = resolve(String(raw.outputPath ?? ''));
  if (!inside(file, sessionDir)) {
    return { status: 403, payload: { error: `产物路径越界：${raw.outputPath}`, code: 'path-escape' } };
  }
  if (!existsSync(file) || !statSync(file).isFile()) {
    return { status: 404, payload: { error: `产物不存在：${raw.outputPath}` } };
  }
  const ext = extname(file).toLowerCase();
  if (BINARY_EXTS.has(ext)) {
    return { status: 415, payload: { error: `二进制产物（${ext}）本阶段不支持在线读取`, code: 'binary-unsupported' } };
  }
  const buf = readFileSync(file);
  if (buf.subarray(0, 8192).includes(0)) {
    return { status: 415, payload: { error: '产物含 NUL 字节，判为二进制，本阶段不支持在线读取', code: 'binary-unsupported' } };
  }
  const truncated = buf.length > ARTIFACT_LIMIT;
  return {
    status: 200,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      ...(truncated ? { 'x-truncated': '1' } : {}),
    },
    body: buf.subarray(0, ARTIFACT_LIMIT).toString('utf8'),
  };
}