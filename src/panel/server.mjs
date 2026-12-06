#!/usr/bin/env node
/**
 * 面板后端 —— 把 CLI 里那几个动作变成可点的东西。
 *
 * 为什么要有面板：P2 的批准队列落在 approvals.json 里，只能靠 `cli approvals <目录>`
 * 一处处翻。真正要人做决策的时候，「哪几条在等我、批了会发生什么、谁会接单」
 * 必须在一屏里看完，否则人工闸门会被绕过（大家都嫌麻烦直接 --approve）。
 *
 * 设计取舍：
 *  - 零依赖：只用 node:http，不引入 express/vite。这个项目的定位是「随手能跑起来的验证件」，
 *    多一个依赖就多一个装不上的理由；
 *  - 只读优先：除派单、批准、方案与进度的写接口之外全部是 GET，decide 必须显式带 sessionId + taskIds；
 *  - 来源校验：写请求只收 application/json；带 Origin 的请求，Origin 必须是本机面板地址（checkRequestSource）；
 *  - 路径防护：sessionId 只允许 [0-9A-Za-z_-]，解析后还要再校验落在 sessionsRoot 内，
 *    防止 /api/session?dir=../../ 把任意目录的 approvals.json 读出来；
 *  - 同一会话串行：resume 会真派单，双击按钮不能跑两遍，用一个 Promise 锁挡住；
 *  - 前端是同目录 index.html，同源 fetch，不需要 CORS。
 */
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TASK_STATUS } from '../protocol/task.mjs';
import { ApprovalStore, APPROVAL_STATUS } from '../controller/approvals.mjs';
import { normalizeTask } from '../protocol/task.mjs';
import { embeddedAsset } from '../assets.mjs';
import { GuiLock, SseHub, JobRegistry, dispatch, forwardEvent, readArtifactFile, readTaskDiff, rolePreferenceOfTask } from './workbench.mjs';
import { PresetStore, PresetError, expandPlan, evaluateGates, ROLES } from './presets.mjs';
import { AgentTaskStore } from './agentTasks.mjs';
import { ActivityTracker, appendActivity, readActivity, withSummary } from './activity.mjs';
import { AutoReviewer } from './autoReview.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ID_PATTERN = /^[0-9A-Za-z_-]{1,80}$/;
const MAX_BODY = 1024 * 1024;

// ------------------------------------------------------------------ 接口清单与来源校验

/**
 * 接口自描述：`GET /api` 原样返回，给只会走接口的调用方（脚本、agent）自己找路用。
 * 新增或删除路由时同步改这里；tests/panel-api-index.mjs 会和实际路由逐条比对。
 */
const API_ROUTES = [
  { method: 'GET', path: '/api', desc: '接口清单（就是本响应）。query、body 列出该接口用到的参数名' },
  { method: 'GET', path: '/api/health', desc: '存活探测：进程号、会话根目录、桌面锁快照' },
  { method: 'GET', path: '/api/sessions', desc: '会话摘要列表。每条带 job：本面板进程登记过的执行阶段，没有则为 null' },
  { method: 'GET', path: '/api/session', query: ['id', 'tail'], desc: '单个会话：任务、结果、批准记录、账本尾部、总结、讨论终稿、动态 activity（谁分派、谁改了哪些文件、受阻或失败、留言、人工决定）、autoReview（执行通过后自动派审查单的状态，没有要求自动审查时为 null）' },
  { method: 'POST', path: '/api/session/notes', body: ['sessionId', 'text', 'by', 'taskId'], desc: '给会话写一条留言。人和 agent 都能写；署名只是提示，不代表身份。下一位成员接单时会在指令开头看到' },
  { method: 'GET', path: '/api/job', query: ['id'], desc: '一张单跑到哪一步。phase 取 running、done、failed、interrupted 之一；pendingApprovals 是等待人工批准的数量' },
  { method: 'GET', path: '/api/approvals', desc: '所有会话里等待批准的任务' },
  { method: 'GET', path: '/api/route', query: ['id', 'taskId'], desc: '路由预览：这张任务会派给谁，其他成员为什么被淘汰' },
  { method: 'GET', path: '/api/drivers', desc: '成员列表与探活结果，每项带 circuit（是否熔断、何时恢复、是不是手动熔断）' },
  { method: 'POST', path: '/api/drivers/circuit', body: ['driverId', 'action', 'reason', 'cooldownMs'], desc: '手动熔断或解除某个成员。action 取 trip（熔断）或 reset（解除）' },
  { method: 'GET', path: '/api/lock', desc: '桌面占用情况' },
  { method: 'GET', path: '/api/stream', desc: '事件流（SSE）：ledger.append、job.phase、session.updated、agentTasks.updated' },
  { method: 'GET', path: '/api/artifact', query: ['id', 'taskId', 'mode'], desc: '读取任务产物的文本（256KB 截断）；mode=diff 时返回该任务改动相对 git HEAD 的统一 diff（非 git 目录明确返回无基线）' },
  { method: 'POST', path: '/api/dispatch', body: ['objective', 'tasks', 'planId', 'teamId', 'sessionLabel', 'driverId', 'excludeMocks', 'skipDiscussion', 'workspace', 'allowedPaths', 'autoReview'], desc: '派单。请求返回时执行已在后台开始，进度用 /api/job 查。默认不派给模拟成员，演练时传 excludeMocks:false。workspace 是要改的项目目录（绝对路径），allowedPaths 是允许改动的相对路径，两者都可写在单条任务里；任务结束后会记录改了哪些文件。单条任务可以写 role（由哪个位置做：decide、execute、review），位置对应的成员取自所选方案。选了方案且方案有审查成员时，执行全部通过后自动另发一张审查单；传 autoReview:false 关闭' },
  { method: 'POST', path: '/api/decide', body: ['sessionId', 'taskIds', 'decision', 'decidedBy', 'note', 'resume'], desc: '批准或拒绝任务。resume 不是 false 时，等后续跑结束才返回；同一会话已有续跑在执行时返回 409，code 为 resume-in-progress' },
  { method: 'GET', path: '/api/agent-tasks', query: ['id'], desc: '助手自己的任务拆解与进度' },
  { method: 'POST', path: '/api/agent-tasks', body: ['id', 'title', 'note', 'tasks'], desc: '新建或合并一个进度批次' },
  { method: 'POST', path: '/api/agent-tasks/status', body: ['runId', 'taskId', 'status', 'detail'], desc: '更新一条进度的状态' },
  { method: 'GET', path: '/api/presets', desc: '方案、团队、角色位和已注册的成员' },
  { method: 'GET', path: '/api/teams', desc: '团队列表' },
  { method: 'POST', path: '/api/teams', body: ['id', 'name', 'members'], desc: '新建或修改团队' },
  { method: 'DELETE', path: '/api/teams', query: ['id'], desc: '删除团队' },
  { method: 'GET', path: '/api/plans', desc: '方案列表' },
  { method: 'POST', path: '/api/plans', body: ['id', 'name', 'objective', 'teamId', 'roles', 'rules', 'handoff', 'tasks'], desc: '新建或修改方案' },
  { method: 'DELETE', path: '/api/plans', query: ['id'], desc: '删除方案' },
  { method: 'POST', path: '/api/plans/clone', body: ['srcId', 'id', 'name'], desc: '复制方案' },
  { method: 'GET', path: '/api/plan-preview', query: ['id'], desc: '方案展开预览：会下发成哪些任务，不建会话。gates 给出每条就绪门槛是否通过' },
  { method: 'POST', path: '/api/gates/confirm', body: ['planId', 'gateId', 'by'], desc: '确认方案的一条就绪门槛已满足（用于系统查不出来的项目，例如积分余额）' },
  { method: 'DELETE', path: '/api/gates/confirm', query: ['planId', 'gateId'], desc: '取消一条门槛确认' },
];

const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/;

/**
 * 请求来源校验。目的只有一个：浏览器里的其他网页不能对本机面板发写请求。
 * 本机脚本（curl、Node、PowerShell）不受影响。三条规则：
 *  1. Host 必须是本机地址。别的网站把域名解析到 127.0.0.1 再来请求时，Host 是它自己的域名；
 *  2. 带 Origin 的请求，Origin 必须等于本机面板地址。浏览器发的跨站请求一定带 Origin，
 *     本机脚本不带，所以「不带就放行」放行的只有脚本；
 *  3. 写请求只收 application/json。网页表单不经预检就能发出的类型里没有它。
 * 通过返回 null；不通过返回 {status, payload}。
 */
export function checkRequestSource(req) {
  const host = String(req.headers.host ?? '');
  if (!LOCAL_HOST.test(host)) {
    return { status: 403, payload: { error: `Host 不是本机地址：${host}`, code: 'host-not-local' } };
  }
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== `http://${host}`) {
    return { status: 403, payload: { error: '请求来源不是本机面板', code: 'origin-mismatch', origin: String(origin).slice(0, 200) } };
  }
  if (req.headers['sec-fetch-site'] === 'cross-site') {
    return { status: 403, payload: { error: '不接受跨站请求', code: 'cross-site' } };
  }
  if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
    const type = String(req.headers['content-type'] ?? '').trim();
    if (!/^application\/json(\s*;|$)/i.test(type)) {
      return {
        status: 415,
        payload: { error: '写请求只接受 application/json', code: 'content-type', received: type.slice(0, 100) || '(未带 content-type)' },
      };
    }
  }
  return null;
}

// ------------------------------------------------------------------ 会话读取

/** 安全解析会话目录：id 白名单 + 落在 root 内，双重校验。 */
export function resolveSessionDir(sessionsRoot, id) {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    const err = new Error(`非法会话 id：${id}`);
    err.status = 400;
    err.code = 'bad-session-id';
    throw err;
  }
  const root = resolve(sessionsRoot);
  const dir = resolve(root, id);
  if (dir !== root && !dir.startsWith(root + sep)) {
    const err = new Error(`会话目录越界：${id}`);
    err.status = 400;
    err.code = 'path-escape';
    throw err;
  }
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    const err = new Error(`会话不存在：${id}`);
    err.status = 404;
    err.code = 'not-found';
    throw err;
  }
  return dir;
}

function readJsonSafe(path, fallback = null) {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
}

/** 读账本尾部 N 行（账本会一直长，全量读进来没必要）。 */
export function readLedgerTail(dir, limit = 80) {
  const path = join(dir, 'ledger.jsonl');
  if (!existsSync(path)) return [];
  const text = readFileSync(path, 'utf8');
  const lines = text.split('\n').filter(Boolean);
  return lines.slice(-limit).map((line) => {
    try {
      return JSON.parse(line);
    } catch {
      return { step: 'unparsable', raw: line.slice(0, 200) };
    }
  });
}

/** 会话摘要：列表页要的字段，避免为每一行读全量 results。 */
export function summarizeSession(dir) {
  const meta = readJsonSafe(join(dir, 'meta.json')) ?? {};
  const results = readJsonSafe(join(dir, 'results.json')) ?? [];
  const approvals = readJsonSafe(join(dir, 'approvals.json')) ?? [];
  const counts = {
    total: results.length,
    accepted: results.filter((r) => r.accepted).length,
    pending: results.filter((r) => r.status === TASK_STATUS.PENDING).length,
    // 阻塞单列：它是「成员说卡住了」，不该混进 failed 让人以为做坏了。
    blocked: results.filter((r) => r.status === TASK_STATUS.BLOCKED).length,
    failed: results.filter((r) => !r.accepted
      && r.status !== TASK_STATUS.PENDING
      && r.status !== TASK_STATUS.BLOCKED).length,
  };
  const pending = approvals.filter((a) => a.status === APPROVAL_STATUS.PENDING);
  return {
    id: dir.split(/[\\/]/).pop(),
    dir,
    objective: meta.objective ?? null,
    templateId: meta.templateId ?? null,
    startedAt: meta.startedAt ?? null,
    discussion: meta.discussion ?? null,
    counts,
    pendingApprovals: pending.length,
    hasSummary: existsSync(join(dir, 'summary.md')),
    // 有产物但没 results.json 说明还在跑（或中断），前端据此显示「运行中/未完成」
    running: results.length === 0,
  };
}

/**
 * 一张单的执行阶段。
 * 面板进程没重启过时，阶段来自内存里的登记；重启后登记会丢，
 * 只能按会话文件和桌面锁推断，这时 source 写 inferred，让调用方知道是推断的。
 */
export function describeJob(sessionsRoot, jobs, lock, id) {
  const dir = resolveSessionDir(sessionsRoot, id);
  const sessionId = dir.split(/[\\/]/).pop();
  const rec = jobs.get(sessionId);
  if (rec) {
    const { dir: _dir, ...rest } = rec;
    return { ...rest, source: 'memory' };
  }
  const meta = readJsonSafe(join(dir, 'meta.json')) ?? {};
  const tasks = readJsonSafe(join(dir, 'tasks.json')) ?? [];
  const results = readJsonSafe(join(dir, 'results.json'));
  const approvals = readJsonSafe(join(dir, 'approvals.json')) ?? [];
  const snap = lock.snapshot();
  const lockedHere = Boolean(snap.busy && snap.sessionId === sessionId);
  const settled = Array.isArray(results) && results.length > 0;
  return {
    sessionId,
    phase: settled ? (results.every((r) => r.accepted) ? 'done' : 'failed') : (lockedHere ? 'running' : 'interrupted'),
    source: 'inferred',
    startedAt: meta.startedAt ?? null,
    endedAt: null,
    error: null,
    pendingApprovals: approvals.filter((a) => a.status === APPROVAL_STATUS.PENDING).length,
    taskCount: tasks.length,
    gui: null,
    driverId: lockedHere ? snap.driverId : null,
    note: '面板重启后执行登记会丢失，这里的阶段是按会话文件推断的',
  };
}

/**
 * 把派单会话的账本事件翻译成进度批次里对应任务的状态。
 * 批次 id 与 workbench.dispatch 生成批次时用的规则一致：`dispatch-<会话号>`。
 */
export function syncProgressFromLedger(agentTasks, sessionId, entry) {
  if (!agentTasks || !entry || typeof entry.taskId !== 'string' || !entry.taskId) return false;
  let status;
  let detail;
  switch (entry.step) {
    case 'task.assigned': status = 'in_progress'; detail = `成员 ${entry.driver}`; break;
    case 'task.pending': status = 'in_progress'; detail = '等待人工批准'; break;
    case 'task.unroutable':
      status = 'blocked';
      detail = `无人接单：${(entry.rejected ?? []).map((r) => `${r.driverId}（${r.reason}）`).join('；') || '没有可用成员'}`;
      break;
    case 'task.assign-failed': status = 'blocked'; detail = `派单失败：${entry.error ?? ''}`; break;
    case 'task.failed': status = 'blocked'; detail = entry.timeout ? '执行超时' : `执行失败：${entry.detail ?? ''}`; break;
    case 'task.blocked': status = 'blocked'; detail = `成员声明受阻：${entry.reason ?? ''}`; break;
    case 'task.verified':
      if (entry.ok) { status = 'completed'; detail = entry.verdict ?? '验收通过'; }
      else { status = 'blocked'; detail = `验收不通过：${entry.verdict ?? ''}`; }
      break;
    default: return false;
  }
  agentTasks.setStatus(`dispatch-${sessionId}`, entry.taskId, status, String(detail).slice(0, 300));
  return true;
}

export function listSessions(sessionsRoot) {
  if (!existsSync(sessionsRoot)) return [];
  return readdirSync(sessionsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && ID_PATTERN.test(d.name))
    .map((d) => join(sessionsRoot, d.name))
    .map(summarizeSession)
    .sort((a, b) => String(b.startedAt ?? '').localeCompare(String(a.startedAt ?? '')));
}

/** 跨会话待审批队列：面板首屏就是这一坨。 */
export function listPendingApprovals(sessionsRoot) {
  const out = [];
  for (const s of listSessions(sessionsRoot)) {
    const store = new ApprovalStore(s.dir);
    for (const a of store.pending()) {
      out.push({
        sessionId: s.id,
        sessionDir: s.dir,
        objective: s.objective,
        ...a,
      });
    }
  }
  return out.sort((a, b) => String(a.requestedAt ?? '').localeCompare(String(b.requestedAt ?? '')));
}

// ------------------------------------------------------------------ HTTP 工具

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) {
      const err = new Error('请求体过大');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const err = new Error('请求体不是合法 JSON');
    err.status = 400;
    throw err;
  }
}

// ------------------------------------------------------------------ 服务

/**
 * @param {object} opts
 * @param {import('../controller/CollabController.mjs').CollabController} opts.controller
 * @param {string} opts.sessionsRoot
 * @param {(msg: object) => void} [opts.log]
 */
export function createPanelServer(opts) {
  const { controller, sessionsRoot } = opts;
  const log = opts.log ?? (() => {});
  /** 同一会话的 resume 串行锁：双击「批准并续跑」不能跑两遍。 */
  const locks = new Map();
  /** 正在续跑的会话目录。与 locks 的区别：locks 让后来的排队，这里让后来的直接 409。 */
  const resuming = new Set();

  // ---- 方案 / 团队预设。落盘位置默认跟会话根走，CLI 会显式指到 config/presets.json。
  const driverKindOf = (id) => controller.drivers.find((d) => d.id === id)?.kind ?? null;
  const presets = new PresetStore(opts.presetsPath ?? join(sessionsRoot, '.presets.json'), { log, driverKindOf });

  // ---- S1 工作台：GUI 派单锁 / SSE bus / 后台任务登记（编排核心零改动）
  const hub = new SseHub({ pingMs: opts.ssePingMs ?? 15000, log });
  const lock = new GuiLock(join(sessionsRoot, '.gui-lock.json'), {
    log,
    onChange: (snap) => hub.broadcast('job.phase', { sessionId: snap.sessionId ?? null, phase: snap.busy ? 'lock' : 'unlock', lock: snap }),
  });
  lock.init();
  const jobs = new JobRegistry(hub, { log });
  hub.start();
  // 豆包自己的执行步骤进度（与派给成员的 session 任务是两回事，分开存）
  const agentTasks = new AgentTaskStore(opts.agentTasksPath ?? join(sessionsRoot, '.agent-tasks.json'), {
    log,
    onChange: (run) => hub.broadcast('agentTasks.updated', { runId: run.id, progress: run.progress }),
  });
  // 包一层 onEvent：原有回调（CLI 打印等）照常先跑，工作台只追加转发，不改核心。
  const prevEvent = controller.onEvent;
  controller.onEvent = (evt) => {
    prevEvent(evt);
    forwardEvent(evt, { controller, jobs, hub, lock, log });
    // 进度只是给人看的附属信息：同步失败只记日志，不能影响上面两步
    if (evt?.type === 'ledger.append' && typeof evt.sessionId === 'string') {
      try { syncProgressFromLedger(agentTasks, evt.sessionId, evt.entry); }
      catch (error) { log({ at: new Date().toISOString(), action: 'progress-sync-failed', sessionId: evt.sessionId, error: error?.message ?? String(error) }); }
    }
  };

  function withLock(key, fn) {
    const prev = locks.get(key) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    // 记住结果链条但不让异常冒泡成未处理拒绝
    locks.set(key, next.catch(() => {}));
    return next;
  }

  /**
   * 任务动态的挂钩：成员接单前把进度摘要放到指令前面，任务结束后采集改动。
   * 每次派单或续跑各建一个采集器，互不串状态。
   */
  function activityHooks() {
    const tracker = new ActivityTracker({ log });
    const hooks = {
      beforeAssign: async (ctx) => withSummary(ctx.task, await tracker.beforeAssign(ctx)),
      // 控制核心不等待这个挂钩，这里的拒绝必须在内部接住，不能变成未处理拒绝
      afterTask: (ctx) => { tracker.settle(ctx).catch((error) => log({ at: new Date().toISOString(), action: 'activity-settle-failed', error: error?.message ?? String(error) })); },
    };
    // 采集器挂在挂钩上：收尾后要读改动记录的调用方（自动派审查单）用它等快照做完
    hooks.tracker = tracker;
    return hooks;
  }

  /**
   * 执行通过后自动派审查单。审查单是另一个会话，在执行会话收尾、桌面锁释放之后才派，
   * 所以挂在 dispatch 的 onSettled 上，不在任务事件里派（那时桌面锁还没释放，会被 409 挡住）。
   */
  const autoReview = new AutoReviewer({
    dispatch: async (body) => {
      await controller.probeDrivers();
      return dispatch({ controller, sessionsRoot, lock, jobs, hub, log, agentTasks }, body, activityHooks());
    },
    pickPreview: (task, driverId) => controller.previewRoute(task, ['mock'], driverId)?.picked?.driver?.id ?? null,
    readSession: (sessionId) => {
      const dir = resolveSessionDir(sessionsRoot, sessionId);
      if (!existsSync(join(dir, 'tasks.json'))) return null;
      const file = join(dir, 'auto-review.json');
      let config = null;
      try { config = JSON.parse(readFileSync(file, 'utf8')); } catch { /* 没有要求自动审查 */ }
      return {
        dir,
        objective: (readJsonSafe(join(dir, 'meta.json')) ?? {}).objective ?? '',
        tasks: readJsonSafe(join(dir, 'tasks.json')) ?? [],
        results: readJsonSafe(join(dir, 'results.json')) ?? [],
        activity: readActivity(dir),
        autoReview: config,
      };
    },
    note: (dir, record) => appendActivity(dir, record),
    log,
  });

  async function handleApi(req, res, url) {
    const { pathname } = url;
    const q = url.searchParams;

    if (req.method === 'GET' && pathname === '/api/health') {
      // pid 供启动器做存活校验：只认端口指纹会在进程将死时误判（复审 Q6）。
      return sendJson(res, 200, { ok: true, pid: process.pid, sessionsRoot, at: new Date().toISOString(), lock: lock.snapshot() });
    }

    if (req.method === 'GET' && pathname === '/api/lock') {
      return sendJson(res, 200, lock.snapshot());
    }

    if (req.method === 'GET' && pathname === '/api/job') {
      return sendJson(res, 200, describeJob(sessionsRoot, jobs, lock, q.get('id')));
    }

    if (req.method === 'GET' && pathname === '/api/stream') {
      hub.add(req, res);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/artifact') {
      const dir = resolveSessionDir(sessionsRoot, q.get('id'));
      if (q.get('mode') === 'diff') {
        const r = await readTaskDiff(dir, q.get('taskId'));
        return sendJson(res, r.status, r.payload);
      }
      const r = readArtifactFile(dir, q.get('taskId'));
      if (r.headers) {
        res.writeHead(r.status, r.headers);
        return res.end(r.body);
      }
      return sendJson(res, r.status, r.payload);
    }

    // ---- 任务执行进度（豆包自己的拆解与完成状态） -------------------------
    if (req.method === 'GET' && pathname === '/api/agent-tasks') {
      const id = q.get('id');
      if (id) {
        const run = agentTasks.getRun(id);
        if (!run) return sendJson(res, 404, { error: `批次不存在：${id}` });
        return sendJson(res, 200, { run });
      }
      return sendJson(res, 200, { runs: agentTasks.listRuns(), current: agentTasks.currentRun() });
    }
    if (req.method === 'POST' && pathname === '/api/agent-tasks') {
      const body = await readBody(req);
      const run = agentTasks.push(body);
      log({ at: new Date().toISOString(), action: 'agent-tasks-push', runId: run.id, percent: run.progress.percent });
      return sendJson(res, 200, { ok: true, run });
    }
    if (req.method === 'POST' && pathname === '/api/agent-tasks/status') {
      const body = await readBody(req);
      const run = agentTasks.setStatus(String(body.runId ?? ''), String(body.taskId ?? ''), body.status, body.detail);
      return sendJson(res, 200, { ok: true, run });
    }

    // ---- 方案 / 团队预设 -------------------------------------------------
    if (req.method === 'GET' && pathname === '/api/presets') {
      return sendJson(res, 200, {
        teams: presets.listTeams(),
        plans: presets.listPlans(),
        roles: ROLES,
        // 前端「选产品」下拉的可选项：只列真实注册进来的成员，不硬编码
        products: controller.drivers.map((d) => ({ id: d.id, kind: d.kind })),
        presetsPath: presets.path,
        // 就绪门槛的人工确认记录：{ 方案 id: { 门槛 id: { by, at } } }
        gateConfirms: presets.gateConfirms(),
      });
    }

    // ---- 就绪门槛的人工确认 -----------------------------------------------
    if (req.method === 'POST' && pathname === '/api/gates/confirm') {
      const body = await readBody(req);
      const confirm = presets.confirmGate(String(body.planId ?? ''), String(body.gateId ?? ''), body.by);
      log({ at: new Date().toISOString(), action: 'gate-confirmed', planId: String(body.planId), gateId: String(body.gateId), by: confirm.by });
      try { hub.broadcast('presets.changed', { reason: 'gate-confirmed' }); } catch { /* 通知失败不影响结果 */ }
      return sendJson(res, 200, { ok: true, confirm });
    }
    if (req.method === 'DELETE' && pathname === '/api/gates/confirm') {
      presets.unconfirmGate(String(q.get('planId') ?? ''), String(q.get('gateId') ?? ''));
      try { hub.broadcast('presets.changed', { reason: 'gate-unconfirmed' }); } catch { /* 同上 */ }
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'GET' && pathname === '/api/teams') {
      return sendJson(res, 200, { teams: presets.listTeams() });
    }
    if (req.method === 'POST' && pathname === '/api/teams') {
      const body = await readBody(req);
      const team = presets.upsertTeam(body);
      log({ at: new Date().toISOString(), action: 'team-saved', teamId: team.id });
      return sendJson(res, 200, { ok: true, team });
    }
    if (req.method === 'DELETE' && pathname === '/api/teams') {
      const gone = presets.deleteTeam(q.get('id'));
      if (!gone) return sendJson(res, 404, { error: `团队不存在：${q.get('id')}` });
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'GET' && pathname === '/api/plans') {
      return sendJson(res, 200, { plans: presets.listPlans() });
    }
    if (req.method === 'POST' && pathname === '/api/plans') {
      const body = await readBody(req);
      const plan = presets.upsertPlan(body);
      log({ at: new Date().toISOString(), action: 'plan-saved', planId: plan.id });
      return sendJson(res, 200, { ok: true, plan });
    }
    if (req.method === 'DELETE' && pathname === '/api/plans') {
      const gone = presets.deletePlan(q.get('id'));
      if (!gone) return sendJson(res, 404, { error: `方案不存在：${q.get('id')}` });
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && pathname === '/api/plans/clone') {
      const body = await readBody(req);
      const plan = presets.clonePlan(String(body.srcId ?? ''), String(body.id ?? ''), body.name);
      return sendJson(res, 200, { ok: true, plan });
    }

    /** 展开预览：让人在派单前看清「这份方案会下发成什么」，不建会话、不派单。 */
    if (req.method === 'GET' && pathname === '/api/plan-preview') {
      const plan = presets.getPlan(q.get('id'));
      if (!plan) return sendJson(res, 404, { error: `方案不存在：${q.get('id')}` });
      const team = plan.teamId ? presets.getTeam(plan.teamId) : null;
      // 没有模板任务时也要能预览：用户点预览就是想看「会注入什么」，
      // 这时候报错等于把唯一想看的东西藏起来。用一条示例任务兜底并显式标注。
      const sample = !plan.tasks?.length;
      const seed = sample
        ? { tasks: [{ title: '（示例任务）', brief: '（这里换成你派单时填的指令）' }] }
        : {};
      const out = expandPlan(plan, team, seed, { driverKindOf });
      // 就绪门槛：探活类看成员当前能不能连上，人工确认类看有没有人确认过
      const probes = Object.fromEntries((await controller.probeDrivers()).map((p) => [p.id, p]));
      const gates = evaluateGates(plan, { health: probes, confirms: presets.gateConfirms() });
      return sendJson(res, 200, { planId: plan.id, teamId: team?.id ?? null, sample, gates, ...out });
    }

    if (req.method === 'POST' && pathname === '/api/dispatch') {
      let body = await readBody(req);
      // 选了方案就先展开成任务契约，再走原有派单链路。
      // 展开在这里做而不是塞进 workbench.dispatch：派单核心一行不改，减少与待合并修复的冲突面。
      if (body && typeof body === 'object' && body.planId) {
        const plan = presets.getPlan(String(body.planId));
        if (!plan) return sendJson(res, 404, { error: `方案不存在：${body.planId}`, field: 'planId' });
        const teamId = body.teamId ?? plan.teamId;
        const team = teamId ? presets.getTeam(String(teamId)) : null;
        if (teamId && !team) return sendJson(res, 404, { error: `团队不存在：${teamId}`, field: 'teamId' });
        try {
          body = { ...expandPlan(plan, team, body, { driverKindOf }), sessionLabel: body.sessionLabel };
        } catch (error) {
          if (error instanceof PresetError) return sendJson(res, 400, { error: error.message, field: error.field });
          throw error;
        }
        log({ at: new Date().toISOString(), action: 'dispatch-plan', planId: plan.id, teamId: team?.id ?? null });
      }
      // 派单前强制探活一轮：health 缓存为空时路由按「未探活可用」只降权 0.75，
      // cost 最低的未校准成员仍会胜出（2026-12-06 实测 dsh 跑一半报选择器未校准）。
      // 这里先探活，让不合格成员落到「探活失败」硬约束上被真淘汰。
      await controller.probeDrivers();
      const hooks = activityHooks();
      const r = dispatch({ controller, sessionsRoot, lock, jobs, hub, log, agentTasks }, body, {
        ...hooks,
        onSettled: (sessionId, opts) => { autoReview.onSettled(sessionId, opts, { tracker: hooks.tracker }); },
      });
      return sendJson(res, r.status, r.payload);
    }

    if (req.method === 'GET' && pathname === '/api/sessions') {
      const sessions = listSessions(sessionsRoot).map((s) => ({
        ...s,
        // 文件推不出的「现在是否在跑」由执行登记补上；登记只在本次面板进程内有效
        job: jobs.get(s.id) ? { phase: jobs.get(s.id).phase, pendingApprovals: jobs.get(s.id).pendingApprovals } : null,
      }));
      return sendJson(res, 200, { sessions });
    }

    if (req.method === 'GET' && pathname === '/api/approvals') {
      return sendJson(res, 200, { pending: listPendingApprovals(sessionsRoot) });
    }

    if (req.method === 'GET' && pathname === '/api/drivers') {
      const probes = await controller.probeDrivers();
      return sendJson(res, 200, { drivers: probes });
    }

    // ---- 手动熔断 / 解除 ---------------------------------------------------
    if (req.method === 'POST' && pathname === '/api/drivers/circuit') {
      const body = await readBody(req);
      const driverId = String(body.driverId ?? '');
      if (!controller.drivers.some((d) => d.id === driverId)) {
        return sendJson(res, 400, { error: `没有这个成员：${driverId || '(空)'}`, field: 'driverId' });
      }
      const action = body.action === 'trip' || body.action === 'reset' ? body.action : null;
      // 动作写错时不能默认成熔断：一个拼写错误不该把成员挡掉
      if (!action) return sendJson(res, 400, { error: 'action 只能是 trip（熔断）或 reset（解除）', field: 'action' });
      let circuit;
      if (action === 'reset') {
        controller.circuit.reset(driverId);
        circuit = controller.circuit.describe(driverId);
      } else {
        circuit = controller.circuit.trip(driverId, body.reason, body.cooldownMs);
      }
      log({
        at: new Date().toISOString(), action: action === 'reset' ? 'circuit-reset' : 'circuit-trip',
        driverId, by: String(body.by ?? '').slice(0, 80) || null, reason: body.reason ?? null,
      });
      try { hub.broadcast('drivers.changed', { driverId, action, circuit }); } catch { /* 通知失败不影响操作结果 */ }
      return sendJson(res, 200, { ok: true, action, driverId, circuit });
    }

    if (req.method === 'GET' && pathname === '/api/session') {
      const dir = resolveSessionDir(sessionsRoot, q.get('id'));
      const meta = readJsonSafe(join(dir, 'meta.json')) ?? {};
      const store = new ApprovalStore(dir);
      const approvals = store.list();
      const tasks = readJsonSafe(join(dir, 'tasks.json')) ?? [];
      return sendJson(res, 200, {
        ...summarizeSession(dir),
        meta,
        tasks,
        // 依赖边由 tasks.json 现算，不另存文件：老会话没有 dependsOn 就是空数组
        dependencies: tasks.flatMap((t) => (Array.isArray(t.dependsOn) ? t.dependsOn : [])
          .map((from) => ({ from, to: t.taskId }))),
        results: readJsonSafe(join(dir, 'results.json')) ?? [],
        approvals,
        pending: approvals.filter((a) => a.status === APPROVAL_STATUS.PENDING),
        ledger: readLedgerTail(dir, Number(q.get('tail') ?? 80)),
        summary: readTextSafe(join(dir, 'summary.md')),
        plan: readTextSafe(join(dir, 'plan.md')),
        activity: readActivity(dir),
        autoReview: readJsonSafe(join(dir, 'auto-review.json')),
      });
    }

    // ---- 任务动态：留言 ------------------------------------------------------
    if (req.method === 'POST' && pathname === '/api/session/notes') {
      const body = await readBody(req);
      const text = String(body.text ?? '').trim();
      if (!text) return sendJson(res, 400, { error: '留言内容不能为空', field: 'text' });
      if (text.length > 2000) return sendJson(res, 400, { error: '留言最多 2000 字', field: 'text' });
      const dir = resolveSessionDir(sessionsRoot, body.sessionId);
      const taskId = typeof body.taskId === 'string' ? body.taskId.slice(0, 80) : null;
      if (taskId) {
        const tasks = readJsonSafe(join(dir, 'tasks.json')) ?? [];
        if (!tasks.some((t) => t.taskId === taskId)) return sendJson(res, 404, { error: `会话里没有任务 ${taskId}`, field: 'taskId' });
      }
      const note = appendActivity(dir, {
        kind: 'note',
        taskId: taskId || null,
        // 署名只作提示：本机的调用方共用一个面板，面板分不出是谁写的
        actor: String(body.by ?? '').trim().slice(0, 40) || '未署名',
        summary: text,
      });
      log({ at: new Date().toISOString(), action: 'session-note', sessionId: body.sessionId, taskId: note.taskId, by: note.actor });
      try { hub.broadcast('session.updated', { sessionId: body.sessionId }); } catch { /* 通知失败不影响结果 */ }
      return sendJson(res, 200, { ok: true, note });
    }

    if (req.method === 'GET' && pathname === '/api/route') {
      const dir = resolveSessionDir(sessionsRoot, q.get('id'));
      const taskId = q.get('taskId');
      const tasks = readJsonSafe(join(dir, 'tasks.json')) ?? [];
      const raw = tasks.find((t) => t.taskId === taskId);
      if (!raw) return sendJson(res, 404, { error: `会话里没有任务 ${taskId}` });
      const task = normalizeTask(raw, { workspaceRoot: dir, strictAbsolute: true });
      const decision = controller.previewRoute(task);
      return sendJson(res, 200, {
        taskId,
        picked: decision.picked
          ? {
              driverId: decision.picked.driver.id,
              score: decision.picked.score,
              fit: decision.picked.fit,
              availability: decision.picked.availability,
              cost: decision.picked.cost,
              healthOk: decision.picked.health?.ok ?? null,
              healthDetail: decision.picked.health?.detail ?? null,
            }
          : null,
        ranked: decision.ranked,
        rejected: decision.rejected,
      });
    }

    if (req.method === 'POST' && pathname === '/api/decide') {
      const body = await readBody(req);
      const dir = resolveSessionDir(sessionsRoot, body.sessionId);
      const taskIds = Array.isArray(body.taskIds) ? body.taskIds.filter((t) => typeof t === 'string') : [];
      const decision = body.decision === 'reject' ? 'reject' : 'approve';
      if (!taskIds.length) return sendJson(res, 400, { error: '需要至少一个 taskId' });

      // 只批准、不续跑：给「我不想现在跑，先把决定记下来」留个出口
      if (body.resume === false) {
        const store = new ApprovalStore(dir);
        const tasks = readJsonSafe(join(dir, 'tasks.json')) ?? [];
        const applied = [];
        for (const taskId of taskIds) {
          const task = tasks.find((t) => t.taskId === taskId);
          applied.push(store.decide(taskId, {
            decision,
            note: body.note ?? null,
            decidedBy: body.decidedBy ?? 'panel',
            task,
          }));
        }
        log({ at: new Date().toISOString(), action: 'decide-only', dir, taskIds, decision });
        for (const taskId of taskIds) {
          appendActivity(dir, {
            kind: 'decision', taskId, decision,
            actor: String(body.decidedBy ?? 'panel').slice(0, 40),
            summary: typeof body.note === 'string' && body.note ? body.note.slice(0, 500) : '',
          });
        }
        return sendJson(res, 200, { ok: true, resumed: false, applied });
      }

      // 同一会话同一时刻只允许一次续跑。以前后来的请求会排队，调用方超时后重试，
      // 就会在第一轮结束后再跑一轮；现在直接 409，进度让调用方用 /api/job 查。
      // 检查与登记之间没有 await，两个同时到达的请求不会都通过。
      if (resuming.has(dir)) {
        return sendJson(res, 409, {
          error: '这个会话已有一次续跑在执行，等它结束再提交；进度用 GET /api/job 查询',
          code: 'resume-in-progress',
          sessionId: body.sessionId,
        });
      }
      resuming.add(dir);
      const resumeSessionId = dir.split(/[\\/]/).pop();
      try {
        // 续跑也登记为一次执行，/api/job 才看得到「批准之后又在跑」
        jobs.start({ sessionId: resumeSessionId, dir, taskCount: taskIds.length, taskIds, gui: null, driverId: null });
        // 任务写了「由哪个位置做」时，续跑沿用派单时的位置对应关系，批准后重跑不换人
        const sessionTasks = readJsonSafe(join(dir, 'tasks.json')) ?? [];
        const hasRole = sessionTasks.some((t) => t?.role);
        const resumeHooks = activityHooks();
        const result = await withLock(dir, () => controller.resume({
          sessionDir: dir,
          decisions: taskIds.map((taskId) => ({
            taskId,
            decision,
            decidedBy: body.decidedBy ?? 'panel',
            note: body.note ?? null,
          })),
          hooks: resumeHooks,
          ...(hasRole ? { driverId: rolePreferenceOfTask } : {}),
        }));
        // 决定落定之后再记：续跑抛错时有没有生效说不清，不能先记成「已批准」
        for (const taskId of taskIds) {
          appendActivity(dir, {
            kind: 'decision', taskId, decision,
            actor: String(body.decidedBy ?? 'panel').slice(0, 40),
            summary: typeof body.note === 'string' && body.note ? body.note.slice(0, 500) : '',
          });
        }
        log({ at: new Date().toISOString(), action: 'decide+resume', dir, taskIds, decision });

        const pendingApprovals = result.pendingApprovals?.length ?? 0;
        jobs.finish(resumeSessionId, { ok: result.ok, pendingApprovals });
        // 续跑后全部通过的，同样走「自动派审查单」。不等待：它的重试可能要一分钟
        autoReview.onSettled(resumeSessionId, { ok: result.ok, pendingApprovals }, { tracker: resumeHooks.tracker });
        return sendJson(res, 200, {
          ok: result.ok,
          resumed: true,
          session: { id: result.session.id, dir: result.session.dir },
          results: (result.results ?? []).map((r) => ({
            taskId: r.task.taskId,
            title: r.task.title,
            status: r.status,
            accepted: r.accepted,
            reason: r.reason,
            driverId: r.driverId ?? null,
            routing: r.routing ?? null,
          })),
          pendingApprovals,
          summaryPath: result.summaryPath,
        });
      } catch (error) {
        try { jobs.abort(resumeSessionId, { error: error?.message ?? String(error) }); }
        catch (e) { log({ at: new Date().toISOString(), action: 'resume-abort-failed', error: e?.message ?? String(e) }); }
        throw error;
      } finally {
        resuming.delete(dir);
      }
    }

    return sendJson(res, 404, { error: `未知接口 ${req.method} ${pathname}` });
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        const blocked = checkRequestSource(req);
        if (blocked) return sendJson(res, blocked.status, blocked.payload);
      }
      if (req.method === 'GET' && url.pathname === '/api') {
        return sendJson(res, 200, {
          ok: true,
          note: '写请求只接受 application/json；带 Origin 的请求，Origin 必须是本机面板地址',
          routes: API_ROUTES,
        });
      }
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      return await serveStatic(req, res, url);
    } catch (error) {
      const status = error.status ?? 500;
      if (status >= 500) log({ at: new Date().toISOString(), error: error.message, path: url.pathname });
      return sendJson(res, status, { error: error.message, code: error.code ?? null, field: error.field ?? null });
    }
  });

  async function serveStatic(req, res, url) {
    const name = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    // 静态文件同样做白名单：只允许 panel 目录下的已知文件
    if (!/^[\w.-]+$/.test(name)) {
      return sendJson(res, 400, { error: '非法路径' });
    }
    const file = join(HERE, name);
    const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' }[extname(name)] ?? 'application/octet-stream';
    if (!file.startsWith(resolve(HERE)) || !existsSync(file) || !statSync(file).isFile()) {
      // 单文件分发时磁盘上没有 panel 目录，回退内嵌页（白名单校验已在上面做过）
      const emb = embeddedAsset(`panel/${name}`);
      if (emb == null) return sendJson(res, 404, { error: `未找到 ${name}` });
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
      return res.end(emb);
    }
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
    createReadStream(file).pipe(res);
  }

  return {
    server,
    sessionsRoot,
    /** S1 工作台组件暴露给测试/冒烟：锁快照、SSE 连接数、后台任务登记。 */
    workbench: { hub, lock, jobs, presets, agentTasks },
    /** @param {number} [port] 0 表示随机端口（测试用） */
    listen(port = 7788, host = '127.0.0.1') {
      return new Promise((ok, fail) => {
        server.once('error', fail);
        server.listen(port, host, () => {
          server.removeListener('error', fail);
          const { port: actual } = server.address();
          ok({ port: actual, url: `http://${host}:${actual}` });
        });
      });
    },
    close() {
      return new Promise((ok) => {
        hub.close();
        lock.releaseProcess();
        server.close(() => ok());
      });
    },
  };
}

function readTextSafe(path) {
  if (!existsSync(path)) return '';
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}
